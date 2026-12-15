#!/usr/bin/env bash
set -euo pipefail

# Generates Mosquitto password file using credentials from .env or defaults
PWFILE="$(dirname "$0")/config/pwfile"
BACKEND_USER="${MQTT_BACKEND_USERNAME:-backend_service}"
BACKEND_PASS="${MQTT_BACKEND_PASSWORD:-SentinelBackendMqtt2026!}"
DEVICE_USER="${MQTT_DEVICE_USERNAME:-device01}"
DEVICE_PASS="${MQTT_DEVICE_PASSWORD:-SentinelDevice01Mqtt2026!}"
SIM_USER="simulator_client"
SIM_PASS="${MQTT_SIMULATOR_PASSWORD:-SentinelSimMqtt2026!}"

rm -f "$PWFILE"
mosquitto_passwd -b -c "$PWFILE" "$BACKEND_USER" "$BACKEND_PASS"
mosquitto_passwd -b "$PWFILE" "$DEVICE_USER" "$DEVICE_PASS"
mosquitto_passwd -b "$PWFILE" "$SIM_USER" "$SIM_PASS"
chmod 600 "$PWFILE" 2>/dev/null || true

echo "Generated Mosquitto pwfile at $PWFILE for users: $BACKEND_USER, $DEVICE_USER, $SIM_USER"
