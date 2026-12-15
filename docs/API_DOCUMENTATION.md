# API & MQTT Interface Documentation — SAFEGUARD SENTINEL-X

Base URL (local development): `http://localhost:8000`
Interactive OpenAPI Docs (FastAPI Swagger UI): `http://localhost:8000/docs`

---

## 1. MQTT Topic & Payload Specification

Topic prefix: `safeguard` (configurable via `MQTT_TOPIC_PREFIX`).

| Topic | Direction | QoS | Retain | Description |
|---|---|---|---|---|
| `safeguard/{device_id}/telemetry` | Device → Broker → Backend | 1 | `false` | Periodic sensor telemetry |
| `safeguard/{device_id}/status` | Device → Broker → Backend | 1 | `false` | Heartbeat, RSSI, IP, firmware version, uptime |
| `safeguard/{device_id}/alerts` | Device → Broker → Backend | 1 | `false` | Immediate local hazard transition burst |
| `safeguard/{device_id}/availability` | Device → Broker → Backend | 1 | `true` | `"online"` on connect, `"offline"` via LWT |
| `safeguard/{device_id}/config` | Backend → Broker → Device | 1 | `true` | Remote threshold & sampling config sync |

### Telemetry JSON Schema (`safeguard/device01/telemetry`)

```json
{
  "device_id": "device01",
  "gas_raw": 1250,
  "gas_level": "NORMAL",
  "flame_detected": false,
  "temperature": 27.5,
  "humidity": 58.0,
  "hazard_status": "SAFE",
  "data_source": "hardware",
  "wifi_rssi": -58,
  "uptime_seconds": 3600,
  "firmware_version": "1.0.0",
  "sensor_fault": false,
  "timestamp": "2026-12-06T12:00:00Z"
}
```

### Remote Config JSON Schema (`safeguard/device01/config`)

```json
{
  "device_id": "device01",
  "gas_threshold": 1800,
  "gas_hysteresis": 150,
  "temp_threshold": 45.0,
  "temp_hysteresis": 3.0,
  "sample_interval_ms": 2000,
  "buzzer_enabled": true,
  "dht_model": "DHT22",
  "updated_at": "2026-12-06T12:05:00Z"
}
```

---

## 2. REST API Endpoints

All endpoints except `POST /api/auth/login` and `GET /api/health` require `Authorization: Bearer <JWT>`.

### Authentication
- `POST /api/auth/login` — Authenticate and receive JWT access token.
- `POST /api/auth/logout` — Logout notification.
- `GET /api/auth/me` — Get active user profile.
- `PUT /api/auth/profile` — Update full name, email, and `theme_preference`.
- `PUT /api/auth/password` — Change operator password.

### Telemetry & Analytics
- `GET /api/telemetry/latest?device_id=device01` — Latest PostgreSQL sensor reading.
- `GET /api/telemetry/history?device_id=device01&window=1h&limit=500` — Time-windowed readings (`15m`, `1h`, `24h`, `7d`, or custom `start`/`end` ISO timestamps).
- `GET /api/telemetry/analytics?device_id=device01&days=7` — Aggregated min/avg/max, hazard frequencies, alert distributions, daily breakdown.

### Alerts & Events
- `GET /api/alerts` — Filter by `device_id`, `severity`, `status` (`active|unacknowledged|acknowledged|resolved`), `search`, `start`, `end`.
- `GET /api/alerts/counts?device_id=device01` — Active, critical active, and unacknowledged counters.
- `POST /api/alerts/{id}/acknowledge` — Acknowledge an alert.
- `POST /api/alerts/{id}/resolve` — Resolve an alert with optional `resolution_note`.

### Devices
- `GET /api/devices` — List devices with live `DeviceStatus`.
- `GET /api/devices/{device_id}` — Single device + status.
- `PUT /api/devices/{device_id}` — Update `name`, `location`, `dht_model`.
- `GET /api/devices/{device_id}/diagnostics` — Device + Mosquitto broker diagnostics.

### Settings & Notifications
- `GET /api/settings?device_id=device01` — Retrieve threshold settings.
- `PUT /api/settings?device_id=device01` — Save thresholds to PostgreSQL and sync to ESP32 via MQTT.
- `GET /api/settings/notifications` — Get user notification preferences.
- `PUT /api/settings/notifications` — Update notification preferences.
- `GET /api/settings/mqtt-diagnostics` — Live Mosquitto connection telemetry.

### Reports & Exports
- `GET /api/reports/summary?period=daily|weekly|monthly&device_id=device01` — Summary statistics.
- `GET /api/reports/export/csv?device_id=device01` — Download telemetry CSV.
- `GET /api/reports/export/alerts-csv?device_id=device01` — Download alert history CSV.
- `GET /api/reports/export/pdf?period=daily|weekly|monthly&device_id=device01` — Download formatted PDF safety report.

---

## 3. WebSocket Live Stream

Connect to: `ws://localhost:8000/ws/live?token=<JWT>`

Server-pushed JSON frames:
- `{"type": "telemetry", "data": { ...SensorReadingOut... }}`
- `{"type": "device_status", "data": { ...DeviceStatusOut... }}`
- `{"type": "alert", "data": { ...AlertEventOut... }}`
- `{"type": "alert_updated", "data": { ...AlertEventOut... }}`
- `{"type": "settings_synced", "data": { "settings": {...}, "mqtt_published": true }}`
