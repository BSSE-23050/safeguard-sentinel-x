# Setup, Deployment & Troubleshooting Guide — SAFEGUARD SENTINEL-X

---

## Option A: Docker Compose Deployment (Recommended for Portability)

1. Copy `.env.example` to `.env` and update all passwords & JWT secret:
   ```bash
   cp .env.example .env
   ```
2. Generate Mosquitto password file (`mosquitto/config/pwfile`):
   ```bash
   bash mosquitto/generate_passwords.sh
   ```
   *(Or on Windows with Docker: run `mosquitto_passwd` inside the container or WSL).*
3. Start all 4 services (PostgreSQL 16, Eclipse Mosquitto 2.0, FastAPI Backend, React Nginx Frontend):
   ```bash
   docker compose up -d --build
   ```
4. Access the application:
   - **Web Dashboard**: `http://localhost:3000`
   - **Backend API & Swagger Docs**: `http://localhost:8000/docs`
   - **Mosquitto MQTT Broker**: `localhost:1883`

---

## Option B: Local Development on Windows + WSL2 (PostgreSQL + Mosquitto)

### 1. Database & MQTT Broker (WSL2 Ubuntu-24.04)
- PostgreSQL 16 runs on `127.0.0.1:5432` (database `safeguard_sentinel`, user `safeguard_user`).
- Eclipse Mosquitto 2.0 runs on `0.0.0.0:1883` with `allow_anonymous false`, password file, and topic ACLs.

### 2. Backend (FastAPI)
```powershell
cd backend
.\.venv\Scripts\activate
alembic upgrade head
uvicorn app.main:app --host 0.0.0.0 --port 8000 --reload
```

### 3. Frontend (React + Vite)
```powershell
cd frontend
npm.cmd run dev
```
Open `http://localhost:5173`.

### 4. MQTT Simulator (Before Physical Hardware Is Connected)
```powershell
cd simulator
..\backend\.venv\Scripts\python.exe mqtt_simulator.py --mode cycle --interval 2
```
Available modes: `normal`, `cycle`, `gas-warning`, `flame-critical`, `high-temp`, `sensor-fault`, `offline-test`.

---

## Connecting Physical ESP32-S3 Hardware to Local Mosquitto

> **CRITICAL**: Do **NOT** set `MQTT_BROKER_HOST` to `localhost` or `127.0.0.1` in ESP32 firmware! On the ESP32-S3, `localhost` refers to the microcontroller itself.

1. Find your Windows PC's LAN IPv4 address:
   ```powershell
   ipconfig
   ```
   Look for your Wi-Fi adapter's IPv4 address (e.g., `192.168.1.50`).
2. Ensure Windows Firewall allows inbound TCP on port `1883` (and if Mosquitto runs inside WSL2, forward Windows port `1883` to WSL2's IP):
   ```powershell
   # Run in Administrator PowerShell if ESP32 connects to Windows LAN IP while Mosquitto runs in WSL2:
   $wslIp = (wsl -d Ubuntu-24.04 -- hostname -I).Trim().Split(" ")[0]
   netsh interface portproxy add v4tov4 listenport=1883 listenaddress=0.0.0.0 connectport=1883 connectaddress=$wslIp
   New-NetFirewallRule -DisplayName "Mosquitto MQTT 1883" -Direction Inbound -LocalPort 1883 -Protocol TCP -Action Allow
   ```
3. Copy `firmware/safeguard_sentinel_x/include/secrets.h.example` to `firmware/safeguard_sentinel_x/include/secrets.h`:
   - Set `WIFI_SSID` and `WIFI_PASSWORD` (2.4 GHz Wi-Fi).
   - Set `MQTT_BROKER_HOST` to your PC's LAN IP (e.g. `"192.168.1.50"`).
   - Set `MQTT_USERNAME` (`"device01"`) and `MQTT_PASSWORD` matching Mosquitto `pwfile`.
4. Confirm hardware pinout & DHT model in `firmware/safeguard_sentinel_x/include/config.h`.
5. Build and flash via PlatformIO:
   ```powershell
   cd firmware\safeguard_sentinel_x
   ..\.venv\Scripts\pio.exe run -t upload
   ..\.venv\Scripts\pio.exe device monitor
   ```
   *(Or open `src/main.cpp` + `include/config.h` + `include/secrets.h` in Arduino IDE with ESP32-S3 Dev Module board selected and install `PubSubClient`, `ArduinoJson`, `DHT sensor library`, and `Adafruit Unified Sensor`.)*

---

## Troubleshooting Guide

| Symptom | Likely Cause | Fix |
|---|---|---|
| ESP32 serial shows `MQTT Connect failed, rc=-2` | Wrong LAN IP, firewall blocking 1883, or WSL portproxy missing | Verify `ipconfig`, allow TCP 1883 in Windows Defender Firewall, add `netsh portproxy` if using WSL2 |
| `rc=5` (Not Authorized) on MQTT connect | Username/password mismatch in `secrets.h` vs Mosquitto `pwfile` | Regenerate `pwfile` and verify `aclfile` allows `device01` topics |
| DHT readings show `NaN` / `SENSOR_ERROR` | Wrong `DHT_MODEL` (`DHT11` vs `DHT22`) or missing pull-up resistor | Confirm physical sensor model in `config.h` and verify `4.7k–10k` pull-up on GPIO 5 |
| MQ-2 reading stuck near `4095` or `0` | Missing voltage divider, loose ground, or still warming up | Verify 5V->3.3V divider and common ground; allow 15–60s heater warm-up |
| Dashboard shows `DEVICE OFFLINE` | No telemetry/heartbeat received within `offline_timeout_sec` (default 30s) | Check ESP32 Serial Monitor and Mosquitto logs |
