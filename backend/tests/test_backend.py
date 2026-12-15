import asyncio
import json
import os
import time
import uuid

from fastapi.testclient import TestClient
import paho.mqtt.client as mqtt
import pytest
from sqlalchemy import text

from app.config import get_settings
from app.database import AsyncSessionLocal, engine
from app.hazard_engine import hazard_engine
from app.main import app
from app.mqtt_service import mqtt_service

settings = get_settings()


@pytest.fixture(scope="module")
def client():
    with TestClient(app) as tc:
        # Give MQTT client a brief moment to connect to Mosquitto
        deadline = time.time() + 5.0
        while not mqtt_service.connected and time.time() < deadline:
            time.sleep(0.1)
        yield tc


@pytest.fixture(scope="module")
def auth_headers(client: TestClient) -> dict[str, str]:
    resp = client.post(
        "/api/auth/login",
        json={"username": settings.ADMIN_USERNAME, "password": settings.ADMIN_PASSWORD},
    )
    assert resp.status_code == 200, resp.text
    token = resp.json()["access_token"]
    return {"Authorization": f"Bearer {token}"}


@pytest.mark.asyncio
async def test_01_database_connectivity_and_tables():
    async with AsyncSessionLocal() as db:
        res = await db.execute(
            text(
                "SELECT tablename FROM pg_tables WHERE schemaname = 'public' ORDER BY tablename"
            )
        )
        tables = {row[0] for row in res.all()}
    await engine.dispose()

    expected = {
        "users",
        "devices",
        "device_status",
        "sensor_readings",
        "alert_events",
        "system_settings",
        "notification_preferences",
        "alembic_version",
    }
    assert expected.issubset(tables)


def test_02_health_and_mqtt_broker_connected(client: TestClient):
    resp = client.get("/api/health")
    assert resp.status_code == 200
    body = resp.json()
    assert body["status"] == "ok"
    assert body["mqtt_connected"] is True


def test_03_auth_protection_and_login(client: TestClient, auth_headers: dict[str, str]):
    # Protected endpoint rejects unauthenticated requests
    unauth = client.get("/api/devices")
    assert unauth.status_code == 401

    # Bad credentials fail cleanly
    bad = client.post(
        "/api/auth/login",
        json={"username": settings.ADMIN_USERNAME, "password": "wrong-password"},
    )
    assert bad.status_code == 401

    me = client.get("/api/auth/me", headers=auth_headers)
    assert me.status_code == 200
    assert me.json()["username"] == settings.ADMIN_USERNAME


def test_04_mqtt_publish_subscribe_to_postgres_and_ws(client: TestClient, auth_headers: dict[str, str]):
    token = auth_headers["Authorization"].split(" ", 1)[1]
    test_device = "device01"
    hazard_engine.reset_device(test_device)

    unique_ts = f"2026-12-06T12:30:{int(time.time()) % 60:02d}.{uuid.uuid4().hex[:4]}Z"

    with client.websocket_connect(f"/ws/live?token={token}") as ws:
        pub = mqtt.Client(callback_api_version=mqtt.CallbackAPIVersion.VERSION2)
        pub.username_pw_set("simulator_client", "SentinelSimMqtt2026!")
        pub.connect(settings.MQTT_BROKER_HOST, settings.MQTT_BROKER_PORT, 30)
        pub.loop_start()

        payload = {
            "device_id": test_device,
            "gas_raw": 920,
            "gas_level": "NORMAL",
            "flame_detected": False,
            "temperature": 26.8,
            "humidity": 55.4,
            "hazard_status": "SAFE",
            "data_source": "simulator",
            "wifi_rssi": -52,
            "uptime_seconds": 120,
            "timestamp": unique_ts,
        }
        info = pub.publish(f"{settings.MQTT_TOPIC_PREFIX}/{test_device}/telemetry", json.dumps(payload), qos=1)
        info.wait_for_publish(timeout=3)
        pub.loop_stop()
        pub.disconnect()

        # Verify WebSocket receives the live telemetry frame
        received_types = set()
        for _ in range(4):
            msg = ws.receive_json()
            received_types.add(msg["type"])
            if msg["type"] == "telemetry":
                assert msg["data"]["gas_raw"] == 920
                assert msg["data"]["data_source"] == "simulator"
                break
        assert "telemetry" in received_types

    latest = client.get(f"/api/telemetry/latest?device_id={test_device}", headers=auth_headers)
    assert latest.status_code == 200
    assert latest.json()["gas_raw"] == 920


def test_05_hazard_alert_deduplication_and_ack_resolve(client: TestClient, auth_headers: dict[str, str]):
    test_device = "device01"
    hazard_engine.reset_device(test_device)

    before_alerts = client.get(f"/api/alerts?device_id={test_device}", headers=auth_headers).json()
    before_count = len(before_alerts)

    pub = mqtt.Client(callback_api_version=mqtt.CallbackAPIVersion.VERSION2)
    pub.username_pw_set("simulator_client", "SentinelSimMqtt2026!")
    pub.connect(settings.MQTT_BROKER_HOST, settings.MQTT_BROKER_PORT, 30)
    pub.loop_start()

    # Publish 3 consecutive gas warning packets -> should create ONLY 1 alert event
    for i in range(3):
        pkt = {
            "device_id": test_device,
            "gas_raw": 2400 + i * 10,
            "gas_level": "WARNING",
            "flame_detected": False,
            "temperature": 28.0,
            "humidity": 50.0,
            "hazard_status": "GAS_SMOKE_WARNING",
            "data_source": "simulator",
            "timestamp": f"2026-12-06T12:40:{10 + i:02d}.{uuid.uuid4().hex[:3]}Z",
        }
        pub.publish(f"{settings.MQTT_TOPIC_PREFIX}/{test_device}/telemetry", json.dumps(pkt), qos=1).wait_for_publish(3)
        time.sleep(0.15)

    time.sleep(0.5)
    after_alerts = client.get(f"/api/alerts?device_id={test_device}", headers=auth_headers).json()
    assert len(after_alerts) == before_count + 1
    created_alert = after_alerts[0]
    assert created_alert["alert_type"] == "GAS_SMOKE_WARNING"
    assert created_alert["severity"] == "WARNING"

    # Acknowledge & Resolve alert
    ack = client.post(f"/api/alerts/{created_alert['id']}/acknowledge", headers=auth_headers)
    assert ack.status_code == 200
    assert ack.json()["acknowledged"] is True

    res = client.post(
        f"/api/alerts/{created_alert['id']}/resolve",
        json={"resolution_note": "Verified in automated pytest"},
        headers=auth_headers,
    )
    assert res.status_code == 200
    assert res.json()["resolved"] is True

    # Trigger critical flame & invalid sensor reading
    flame_pkt = {
        "device_id": test_device,
        "gas_raw": 1100,
        "gas_level": "NORMAL",
        "flame_detected": True,
        "temperature": 999.0,  # out-of-range DHT reading
        "humidity": -10.0,
        "hazard_status": "CRITICAL_FLAME_DETECTED",
        "data_source": "simulator",
        "timestamp": f"2026-12-06T12:41:00.{uuid.uuid4().hex[:3]}Z",
    }
    pub.publish(f"{settings.MQTT_TOPIC_PREFIX}/{test_device}/telemetry", json.dumps(flame_pkt), qos=1).wait_for_publish(3)
    time.sleep(0.4)

    latest = client.get(f"/api/telemetry/latest?device_id={test_device}", headers=auth_headers).json()
    assert latest["flame_detected"] is True
    assert latest["hazard_status"] == "CRITICAL_FLAME_DETECTED"
    # Invalid out-of-range temp/humidity sanitized to None
    assert latest["temperature"] is None
    assert latest["humidity"] is None

    # Test LWT / availability offline detection
    pub.publish(f"{settings.MQTT_TOPIC_PREFIX}/{test_device}/availability", "offline", qos=1).wait_for_publish(3)
    time.sleep(0.4)
    pub.loop_stop()
    pub.disconnect()

    dev = client.get(f"/api/devices/{test_device}", headers=auth_headers).json()
    assert dev["status"]["is_online"] is False
    assert dev["status"]["hazard_status"] == "DEVICE_OFFLINE"


def test_06_settings_mqtt_sync_and_reports(client: TestClient, auth_headers: dict[str, str]):
    upd = client.put(
        "/api/settings?device_id=device01",
        json={"gas_threshold": 1950, "temp_threshold": 46.5, "buzzer_enabled": True},
        headers=auth_headers,
    )
    assert upd.status_code == 200
    assert upd.json()["settings"]["gas_threshold"] == 1950
    assert upd.json()["mqtt_published"] is True

    # Reset back to default 1800 / 45.0
    client.put(
        "/api/settings?device_id=device01",
        json={"gas_threshold": 1800, "temp_threshold": 45.0},
        headers=auth_headers,
    )

    analytics = client.get("/api/telemetry/analytics?device_id=device01&days=7", headers=auth_headers)
    assert analytics.status_code == 200
    assert analytics.json()["total_readings"] >= 1

    summary = client.get("/api/reports/summary?period=daily&device_id=device01", headers=auth_headers)
    assert summary.status_code == 200

    csv_resp = client.get("/api/reports/export/csv?device_id=device01", headers=auth_headers)
    assert csv_resp.status_code == 200
    assert "Gas Raw (ADC)" in csv_resp.text

    pdf_resp = client.get("/api/reports/export/pdf?period=daily&device_id=device01", headers=auth_headers)
    assert pdf_resp.status_code == 200
    assert pdf_resp.content.startswith(b"%PDF-")
