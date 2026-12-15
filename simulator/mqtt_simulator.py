#!/usr/bin/env python3
"""
SAFEGUARD SENTINEL-X - MQTT Hardware Telemetry Simulator

Publishes realistic sensor telemetry, status heartbeats, and availability messages
tagged explicitly with `"data_source": "simulator"` so the UI always distinguishes
simulated test runs from live physical ESP32-S3 hardware telemetry.

Usage examples:
  python mqtt_simulator.py --mode normal
  python mqtt_simulator.py --mode cycle --interval 2
  python mqtt_simulator.py --mode gas-warning
  python mqtt_simulator.py --mode flame-critical
  python mqtt_simulator.py --mode high-temp
  python mqtt_simulator.py --mode sensor-fault
  python mqtt_simulator.py --mode offline-test
"""

import argparse
from datetime import datetime, timezone
import json
import math
import os
from pathlib import Path
import random
import signal
import sys
import time

from dotenv import load_dotenv
import paho.mqtt.client as mqtt

ROOT_ENV = Path(__file__).resolve().parents[1] / ".env"
if ROOT_ENV.exists():
    load_dotenv(ROOT_ENV)

DEFAULT_HOST = os.getenv("MQTT_BROKER_HOST", "127.0.0.1")
DEFAULT_PORT = int(os.getenv("MQTT_BROKER_PORT", "1883"))
DEFAULT_USER = os.getenv("MQTT_SIMULATOR_USERNAME", "simulator_client")
DEFAULT_PASS = os.getenv("MQTT_SIMULATOR_PASSWORD", "SentinelSimMqtt2026!")
TOPIC_PREFIX = os.getenv("MQTT_TOPIC_PREFIX", "safeguard")


class SimulatorRunner:
    def __init__(self, args: argparse.Namespace) -> None:
        self.args = args
        self.running = True
        self.tick = 0
        self.gas_threshold = int(os.getenv("DEFAULT_GAS_THRESHOLD", "1800"))
        self.temp_threshold = float(os.getenv("DEFAULT_TEMP_THRESHOLD", "45.0"))
        self.client = mqtt.Client(
            callback_api_version=mqtt.CallbackAPIVersion.VERSION2,
            client_id=f"safeguard-sim-{args.device_id}",
        )
        self.client.username_pw_set(args.username, args.password)
        self.client.will_set(
            f"{TOPIC_PREFIX}/{args.device_id}/availability",
            payload="offline",
            qos=1,
            retain=True,
        )
        self.client.on_connect = self.on_connect
        self.client.on_message = self.on_message

    def on_connect(self, client, userdata, flags, reason_code, properties=None) -> None:
        print(f"[SIM] Connected to Mosquitto {self.args.host}:{self.args.port} ({reason_code})")
        client.publish(
            f"{TOPIC_PREFIX}/{self.args.device_id}/availability",
            json.dumps({"availability": "online", "data_source": "simulator"}),
            qos=1,
            retain=True,
        )
        client.subscribe(f"{TOPIC_PREFIX}/{self.args.device_id}/config", qos=1)
        self.publish_status()

    def on_message(self, client, userdata, msg) -> None:
        try:
            cfg = json.loads(msg.payload.decode("utf-8"))
            if "gas_threshold" in cfg:
                self.gas_threshold = int(cfg["gas_threshold"])
            if "temp_threshold" in cfg:
                self.temp_threshold = float(cfg["temp_threshold"])
            print(
                f"[SIM] Synced remote config -> gas_threshold={self.gas_threshold}, "
                f"temp_threshold={self.temp_threshold}"
            )
        except Exception as exc:
            print(f"[SIM] Ignored config message: {exc}")

    def publish_status(self) -> None:
        payload = {
            "device_id": self.args.device_id,
            "availability": "online",
            "wifi_rssi": -54 + random.randint(-4, 4),
            "ip_address": "192.168.1.199 (SIM)",
            "firmware_version": "1.0.0-sim",
            "uptime_seconds": self.tick * self.args.interval,
            "dht_model": "DHT22",
            "gas_threshold": self.gas_threshold,
            "temp_threshold": self.temp_threshold,
            "data_source": "simulator",
            "timestamp": datetime.now(timezone.utc).isoformat(),
        }
        self.client.publish(
            f"{TOPIC_PREFIX}/{self.args.device_id}/status",
            json.dumps(payload),
            qos=1,
        )

    def build_sample(self) -> dict:
        mode = self.args.mode
        if mode == "cycle":
            phase = self.tick % 20
            if phase < 8:
                mode = "normal"
            elif phase < 12:
                mode = "gas-warning"
            elif phase < 15:
                mode = "high-temp"
            elif phase < 18:
                mode = "flame-critical"
            else:
                mode = "normal"

        wave = math.sin(self.tick * 0.4)
        gas_raw = int(850 + wave * 120 + random.randint(-30, 30))
        flame_detected = False
        temp = round(26.5 + wave * 1.4 + random.uniform(-0.3, 0.3), 2)
        humidity = round(54.0 - wave * 2.0 + random.uniform(-0.8, 0.8), 2)
        sensor_fault = False
        sensor_fault_detail = None

        if mode == "gas-warning":
            gas_raw = self.gas_threshold + random.randint(250, 650)
        elif mode == "flame-critical":
            flame_detected = True
            gas_raw = self.gas_threshold + 180
            temp = round(self.temp_threshold + 4.5, 2)
        elif mode == "high-temp":
            temp = round(self.temp_threshold + random.uniform(2.0, 6.0), 2)
        elif mode == "sensor-fault":
            temp = None
            humidity = None
            sensor_fault = True
            sensor_fault_detail = "Simulated DHT22 read timeout / NaN"

        if flame_detected:
            hazard_status = "CRITICAL_FLAME_DETECTED"
        elif gas_raw >= self.gas_threshold:
            hazard_status = "GAS_SMOKE_WARNING"
        elif temp is not None and temp >= self.temp_threshold:
            hazard_status = "HIGH_TEMPERATURE_WARNING"
        elif sensor_fault:
            hazard_status = "SENSOR_ERROR"
        else:
            hazard_status = "SAFE"

        gas_level = (
            "WARNING"
            if gas_raw >= self.gas_threshold
            else ("ELEVATED" if gas_raw >= int(self.gas_threshold * 0.75) else "NORMAL")
        )

        return {
            "device_id": self.args.device_id,
            "gas_raw": gas_raw,
            "gas_level": gas_level,
            "flame_detected": flame_detected,
            "temperature": temp,
            "humidity": humidity,
            "hazard_status": hazard_status,
            "data_source": "simulator",
            "wifi_rssi": -54 + random.randint(-3, 3),
            "uptime_seconds": self.tick * self.args.interval,
            "firmware_version": "1.0.0-sim",
            "sensor_fault": sensor_fault,
            "sensor_fault_detail": sensor_fault_detail,
            "timestamp": datetime.now(timezone.utc).isoformat(),
        }

    def run(self) -> None:
        self.client.connect(self.args.host, self.args.port, keepalive=20)
        self.client.loop_start()
        time.sleep(0.5)

        if self.args.mode == "offline-test":
            sample = self.build_sample()
            self.client.publish(
                f"{TOPIC_PREFIX}/{self.args.device_id}/telemetry", json.dumps(sample), qos=1
            )
            time.sleep(1.0)
            print("[SIM] Publishing LWT/availability offline for offline-detection test...")
            self.client.publish(
                f"{TOPIC_PREFIX}/{self.args.device_id}/availability", "offline", qos=1, retain=True
            )
            time.sleep(0.5)
            self.client.loop_stop()
            self.client.disconnect()
            return

        count = 0
        try:
            while self.running:
                sample = self.build_sample()
                self.client.publish(
                    f"{TOPIC_PREFIX}/{self.args.device_id}/telemetry",
                    json.dumps(sample),
                    qos=1,
                )
                print(
                    f"[SIM #{self.tick:03d}] gas={sample['gas_raw']} ({sample['gas_level']}) | "
                    f"flame={sample['flame_detected']} | T={sample['temperature']}C | "
                    f"H={sample['humidity']}% | hazard={sample['hazard_status']}"
                )
                self.tick += 1
                count += 1
                if self.tick % 5 == 0:
                    self.publish_status()
                if self.args.count and count >= self.args.count:
                    break
                time.sleep(self.args.interval)
        finally:
            self.client.publish(
                f"{TOPIC_PREFIX}/{self.args.device_id}/availability", "offline", qos=1, retain=True
            )
            time.sleep(0.3)
            self.client.loop_stop()
            self.client.disconnect()
            print("[SIM] Stopped cleanly and marked simulator offline.")


def main() -> None:
    parser = argparse.ArgumentParser(description="SAFEGUARD SENTINEL-X MQTT Simulator")
    parser.add_argument("--host", default=DEFAULT_HOST)
    parser.add_argument("--port", type=int, default=DEFAULT_PORT)
    parser.add_argument("--username", default=DEFAULT_USER)
    parser.add_argument("--password", default=DEFAULT_PASS)
    parser.add_argument("--device-id", default="device01")
    parser.add_argument(
        "--mode",
        choices=["normal", "cycle", "gas-warning", "flame-critical", "high-temp", "sensor-fault", "offline-test"],
        default="normal",
    )
    parser.add_argument("--interval", type=int, default=2, help="Seconds between telemetry samples")
    parser.add_argument("--count", type=int, default=0, help="Stop after N samples (0 = infinite)")
    args = parser.parse_args()

    runner = SimulatorRunner(args)

    def handle_sig(signum, frame):
        runner.running = False

    signal.signal(signal.SIGINT, handle_sig)
    signal.signal(signal.SIGTERM, handle_sig)
    runner.run()


if __name__ == "__main__":
    main()
