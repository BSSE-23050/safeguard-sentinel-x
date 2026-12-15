# SAFEGUARD SENTINEL-X

**An IoT-Enabled Multi-Sensor Safety and Hazard Detection System**

SAFEGUARD SENTINEL-X is a complete end-to-end industrial safety monitoring platform built around an **ESP32-S3 N8R2 V1.3** microcontroller, **Eclipse Mosquitto MQTT**, **FastAPI (Python)**, **PostgreSQL 16**, and a responsive **React + TypeScript** command-centre dashboard.

---

## Core Architecture

```text
Physical Sensors (MQ-2, IR Flame, DHT11/DHT22)
        │
        ▼
ESP32-S3 N8R2 V1.3  ──(Local Safety FSM: LEDs + HW-508 Buzzer work offline!)
        │  Wi-Fi + MQTT (QoS 1 + LWT)
        ▼
Eclipse Mosquitto Broker (Auth + Topic ACLs + Optional TLS)
        │
        ▼
FastAPI Backend & Hazard Engine (Validation, Hysteresis, Alert Deduplication)
        │
        ├──► PostgreSQL 16 (7 tables, Alembic migrations)
        └──► WebSocket (/ws/live) ──► React + TypeScript Dashboard
```

---

## Project Structure

```text
safeguard-sentinel-x/
├── backend/            # FastAPI app, SQLAlchemy models, Alembic migrations, MQTT & WS services, pytest suite
├── frontend/           # React + TypeScript + Tailwind + Recharts + Framer Motion web application
├── firmware/           # ESP32-S3 PlatformIO/Arduino firmware with centralized config.h & secrets template
├── mosquitto/          # Mosquitto config, ACL rules, password generator
├── database/           # PostgreSQL initialization SQL
├── simulator/          # Standalone MQTT simulator (explicitly tagged data_source="simulator")
├── docs/               # Wiring guide, API/MQTT contract, calibration workflow, setup guide
├── docker-compose.yml  # Full containerized stack (Postgres, Mosquitto, Backend, Frontend)
└── .env.example        # Environment configuration template
```

---

## Key Features

- **Autonomous Local Safety Alarm**: ESP32-S3 continuously polls the IR flame sensor (`100 ms`), MQ-2 gas/smoke ADC, and DHT11/DHT22 sensor, driving the Green/Red LEDs and HW-508 buzzer independently of Wi-Fi or cloud availability.
- **Data Integrity & Source Transparency**: Clearly displays **`LIVE HARDWARE DATA`**, **`SIMULATED DATA`**, or **`DEVICE OFFLINE`**—never substituting fake numbers when hardware disconnects.
- **PostgreSQL Persistence & Alembic Migrations**: 7 normalized tables (`users`, `devices`, `device_status`, `sensor_readings`, `alert_events`, `system_settings`, `notification_preferences`) with composite indexes and foreign keys.
- **Episode-Based Alert Deduplication**: Prevents duplicate alert flooding during sustained hazards while ensuring every distinct incident is logged, acknowledgeable, and resolvable.
- **Remote Configuration Sync**: Threshold updates in the web dashboard persist to PostgreSQL and sync immediately to the ESP32-S3 via `safeguard/{device_id}/config` (persisted to ESP32 NVS flash).
- **Industrial Command-Centre UI**: Dark & Light themes, collapsible sidebar, live WebSocket charts with selectable windows (`15m`, `1h`, `24h`, `7d`, custom), historical analytics, device diagnostics, and PDF/CSV reporting.

---

## Quick Start

1. **Read the Hardware & Setup Docs first**:
   - [Hardware Wiring & Safety Guide](docs/HARDWARE_WIRING_GUIDE.md)
   - [Setup, Deployment & Troubleshooting](docs/SETUP_AND_DEPLOYMENT.md)
   - [API & MQTT Specification](docs/API_DOCUMENTATION.md)
   - [MQ-2 Calibration Workflow](docs/CALIBRATION_WORKFLOW.md)
2. **Configure environment**: copy `.env.example` to `.env` and update secrets.
3. **Run via Docker Compose** (`docker compose up -d --build`) or run locally using the backend venv, Vite dev server, and WSL/native Mosquitto + PostgreSQL.
4. **Verify without hardware first** using `simulator/mqtt_simulator.py --mode cycle`.
5. **Flash ESP32-S3**: copy `firmware/safeguard_sentinel_x/include/secrets.h.example` to `secrets.h` with your Wi-Fi and PC LAN IP, confirm pinout/DHT model in `config.h`, and upload.
