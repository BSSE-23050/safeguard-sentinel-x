import asyncio
from datetime import datetime, timezone
import json
import logging
import ssl
from typing import Any, Optional
import uuid

import paho.mqtt.client as mqtt
from pydantic import ValidationError

from app.config import get_settings
from app.database import AsyncSessionLocal
from app.hazard_engine import hazard_engine
from app.models import AlertEvent
from app.schemas import (
    AlertEventOut,
    DeviceStatusOut,
    DeviceStatusPayload,
    MqttAlertPayload,
    TelemetryPayload,
)
from app.ws_manager import ws_manager

logger = logging.getLogger(__name__)
settings = get_settings()


class MQTTService:
    """Manages Eclipse Mosquitto MQTT connection, subscriptions, validation, and config sync."""

    def __init__(self) -> None:
        self._client: Optional[mqtt.Client] = None
        self._loop: Optional[asyncio.AbstractEventLoop] = None
        self.connected: bool = False
        self.last_connected_at: Optional[datetime] = None
        self.last_message_at: Optional[datetime] = None
        self.last_error: Optional[str] = None
        self.messages_received: int = 0
        self.messages_invalid: int = 0

    def start(self, loop: asyncio.AbstractEventLoop) -> None:
        self._loop = loop
        if not settings.MQTT_ENABLED:
            logger.info("MQTT service disabled via configuration.")
            return

        client_id = f"safeguard-backend-{uuid.uuid4().hex[:8]}"
        client = mqtt.Client(
            callback_api_version=mqtt.CallbackAPIVersion.VERSION2,
            client_id=client_id,
            protocol=mqtt.MQTTv311,
        )
        client.username_pw_set(settings.MQTT_BACKEND_USERNAME, settings.MQTT_BACKEND_PASSWORD)
        client.reconnect_delay_set(min_delay=1, max_delay=30)

        if settings.MQTT_USE_TLS:
            if settings.MQTT_TLS_CA_CERT:
                client.tls_set(ca_certs=settings.MQTT_TLS_CA_CERT, tls_version=ssl.PROTOCOL_TLSv1_2)
            else:
                client.tls_set(tls_version=ssl.PROTOCOL_TLSv1_2)

        client.on_connect = self._on_connect
        client.on_disconnect = self._on_disconnect
        client.on_message = self._on_message

        self._client = client
        try:
            client.connect_async(settings.MQTT_BROKER_HOST, settings.MQTT_BROKER_PORT, keepalive=30)
            client.loop_start()
            logger.info(
                "MQTT client started; connecting to %s:%d",
                settings.MQTT_BROKER_HOST,
                settings.MQTT_BROKER_PORT,
            )
        except Exception as exc:
            self.last_error = str(exc)
            logger.error("Failed to start MQTT client: %s", exc)

    def stop(self) -> None:
        if self._client:
            try:
                self._client.loop_stop()
                self._client.disconnect()
            except Exception as exc:
                logger.warning("Error stopping MQTT client: %s", exc)
            finally:
                self.connected = False

    def _on_connect(
        self,
        client: mqtt.Client,
        userdata: Any,
        flags: Any,
        reason_code: mqtt.ReasonCode,
        properties: Any = None,
    ) -> None:
        if reason_code == 0 or str(reason_code) == "Success":
            self.connected = True
            self.last_connected_at = datetime.now(timezone.utc)
            self.last_error = None
            prefix = settings.MQTT_TOPIC_PREFIX
            topics = [
                (f"{prefix}/+/telemetry", 1),
                (f"{prefix}/+/status", 1),
                (f"{prefix}/+/alerts", 1),
                (f"{prefix}/+/availability", 1),
            ]
            client.subscribe(topics)
            logger.info("MQTT connected and subscribed to %s/+/*", prefix)
        else:
            self.connected = False
            self.last_error = f"MQTT connection rejected: {reason_code}"
            logger.error(self.last_error)

    def _on_disconnect(
        self,
        client: mqtt.Client,
        userdata: Any,
        disconnect_flags: Any,
        reason_code: mqtt.ReasonCode,
        properties: Any = None,
    ) -> None:
        self.connected = False
        if reason_code != 0:
            self.last_error = f"Unexpected MQTT disconnect: {reason_code}"
            logger.warning(self.last_error)
        else:
            logger.info("MQTT client disconnected cleanly.")

    def _on_message(self, client: mqtt.Client, userdata: Any, msg: mqtt.MQTTMessage) -> None:
        self.messages_received += 1
        self.last_message_at = datetime.now(timezone.utc)
        if not self._loop:
            return
        payload_str = msg.payload.decode("utf-8", errors="replace")
        asyncio.run_coroutine_threadsafe(
            self.handle_message(msg.topic, payload_str), self._loop
        )

    async def handle_message(self, topic: str, payload_str: str) -> None:
        parts = topic.split("/")
        if len(parts) < 3 or parts[0] != settings.MQTT_TOPIC_PREFIX:
            logger.debug("Ignoring unrecognized topic: %s", topic)
            return

        topic_device_id = parts[1]
        channel = parts[2]

        try:
            async with AsyncSessionLocal() as db:
                if channel == "telemetry":
                    raw = json.loads(payload_str)
                    if "device_id" not in raw:
                        raw["device_id"] = topic_device_id
                    payload = TelemetryPayload.model_validate(raw)
                    result = await hazard_engine.process_telemetry(db, payload, topic)
                    if not result.get("duplicate"):
                        await ws_manager.broadcast("telemetry", result["reading"])
                        await ws_manager.broadcast("device_status", result["device_status"])
                        for alert in result["alerts"]:
                            await ws_manager.broadcast("alert", alert)

                elif channel == "status":
                    raw = json.loads(payload_str)
                    if "device_id" not in raw:
                        raw["device_id"] = topic_device_id
                    status_payload = DeviceStatusPayload.model_validate(raw)
                    device, status_row, _ = await hazard_engine.ensure_device_records(
                        db, status_payload.device_id
                    )
                    now = datetime.now(timezone.utc)
                    is_online = status_payload.availability == "online"
                    status_row.is_online = is_online
                    status_row.mqtt_connected = is_online
                    status_row.availability = status_payload.availability
                    status_row.data_source = status_payload.data_source if is_online else "offline"
                    status_row.last_heartbeat = now
                    status_row.last_message_at = now
                    status_row.last_mqtt_topic = topic
                    if status_payload.wifi_rssi is not None:
                        status_row.wifi_rssi = status_payload.wifi_rssi
                    if status_payload.ip_address:
                        status_row.ip_address = status_payload.ip_address
                    if status_payload.uptime_seconds is not None:
                        status_row.uptime_seconds = status_payload.uptime_seconds
                    if status_payload.firmware_version:
                        device.firmware_version = status_payload.firmware_version
                    if status_payload.dht_model in ("DHT11", "DHT22"):
                        device.dht_model = status_payload.dht_model
                    if not is_online:
                        status_row.hazard_status = "DEVICE_OFFLINE"
                        hazard_engine.reset_device(status_payload.device_id)
                    await db.commit()
                    await db.refresh(status_row)
                    await ws_manager.broadcast(
                        "device_status",
                        DeviceStatusOut.model_validate(status_row).model_dump(mode="json"),
                    )

                elif channel == "availability":
                    cleaned = payload_str.strip()
                    data_source = "hardware"
                    if cleaned.startswith("{"):
                        parsed = json.loads(cleaned)
                        avail = str(parsed.get("availability", "offline")).lower()
                        data_source = parsed.get("data_source", "hardware")
                    else:
                        avail = cleaned.lower()

                    if avail not in ("online", "offline"):
                        raise ValueError(f"Invalid availability value: {avail}")

                    _, status_row, _ = await hazard_engine.ensure_device_records(db, topic_device_id)
                    now = datetime.now(timezone.utc)
                    was_online = status_row.is_online
                    is_online = avail == "online"
                    status_row.is_online = is_online
                    status_row.mqtt_connected = is_online
                    status_row.availability = avail
                    status_row.last_message_at = now
                    status_row.last_mqtt_topic = topic
                    if is_online:
                        status_row.last_heartbeat = now
                        status_row.data_source = data_source
                        if status_row.hazard_status == "DEVICE_OFFLINE":
                            status_row.hazard_status = "SAFE"
                    else:
                        status_row.data_source = "offline"
                        status_row.hazard_status = "DEVICE_OFFLINE"
                        hazard_engine.reset_device(topic_device_id)

                    created_alert = None
                    if was_online and not is_online:
                        created_alert = AlertEvent(
                            alert_uid=str(uuid.uuid4()),
                            device_id=topic_device_id,
                            alert_type="DEVICE_OFFLINE",
                            severity="WARNING",
                            description=f"Device {topic_device_id} disconnected unexpectedly (MQTT LWT offline).",
                            triggered_value="OFFLINE",
                            threshold_value="Heartbeat / MQTT LWT",
                            data_source="hardware",
                            created_at=now,
                        )
                        db.add(created_alert)

                    await db.commit()
                    await db.refresh(status_row)
                    await ws_manager.broadcast(
                        "device_status",
                        DeviceStatusOut.model_validate(status_row).model_dump(mode="json"),
                    )
                    if created_alert:
                        await db.refresh(created_alert)
                        await ws_manager.broadcast(
                            "alert",
                            AlertEventOut.model_validate(created_alert).model_dump(mode="json"),
                        )

                elif channel == "alerts":
                    raw = json.loads(payload_str)
                    if "device_id" not in raw:
                        raw["device_id"] = topic_device_id
                    alert_payload = MqttAlertPayload.model_validate(raw)
                    await hazard_engine.ensure_device_records(db, alert_payload.device_id)
                    # Record explicit device alert only if not already tracked in active hazards
                    active = hazard_engine._active_hazards.setdefault(alert_payload.device_id, set())
                    if alert_payload.alert_type not in active:
                        active.add(alert_payload.alert_type)
                        alert = AlertEvent(
                            alert_uid=str(uuid.uuid4()),
                            device_id=alert_payload.device_id,
                            alert_type=alert_payload.alert_type,
                            severity=alert_payload.severity,
                            description=alert_payload.description,
                            triggered_value=alert_payload.triggered_value,
                            threshold_value=alert_payload.threshold_value,
                            data_source=alert_payload.data_source,
                        )
                        db.add(alert)
                        await db.commit()
                        await db.refresh(alert)
                        await ws_manager.broadcast(
                            "alert",
                            AlertEventOut.model_validate(alert).model_dump(mode="json"),
                        )

        except (json.JSONDecodeError, ValidationError, ValueError) as exc:
            self.messages_invalid += 1
            logger.warning("Invalid MQTT payload on %s: %s", topic, exc)
        except Exception as exc:
            logger.exception("Error processing MQTT message on %s: %s", topic, exc)

    def publish_device_config(self, device_id: str, config_payload: dict[str, Any]) -> bool:
        if not self._client or not self.connected:
            logger.warning("Cannot publish config to %s: MQTT client not connected", device_id)
            return False
        topic = f"{settings.MQTT_TOPIC_PREFIX}/{device_id}/config"
        body = json.dumps(config_payload)
        info = self._client.publish(topic, body, qos=1, retain=True)
        return info.rc == mqtt.MQTT_ERR_SUCCESS

    def diagnostics(self) -> dict[str, Any]:
        return {
            "broker_host": settings.MQTT_BROKER_HOST,
            "broker_port": settings.MQTT_BROKER_PORT,
            "tls_enabled": settings.MQTT_USE_TLS,
            "connected": self.connected,
            "last_connected_at": self.last_connected_at.isoformat() if self.last_connected_at else None,
            "last_message_at": self.last_message_at.isoformat() if self.last_message_at else None,
            "last_error": self.last_error,
            "messages_received": self.messages_received,
            "messages_invalid": self.messages_invalid,
            "topic_prefix": settings.MQTT_TOPIC_PREFIX,
        }


mqtt_service = MQTTService()
