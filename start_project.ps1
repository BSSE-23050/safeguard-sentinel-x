<#
.SYNOPSIS
    Starts all SAFEGUARD SENTINEL-X local services (PostgreSQL, Mosquitto, Backend API, Frontend UI).
    Pass -WithSimulator to also run the MQTT hardware simulator.
#>
param(
    [switch]$WithSimulator
)

$Root = Split-Path -Parent $MyInvocation.MyCommand.Path
Write-Host "Starting SAFEGUARD SENTINEL-X from $Root..." -ForegroundColor Cyan

# 1. Start PostgreSQL & Mosquitto inside WSL2 and keep a lightweight background shell alive
Start-Process -WindowStyle Hidden -FilePath "wsl.exe" -ArgumentList "-d", "Ubuntu-24.04", "-u", "root", "--", "bash", "-c", "service postgresql start && service mosquitto start && exec tail -f /dev/null"
Start-Sleep -Seconds 2

# 1b. Start LAN TCP relay so physical ESP32-S3 devices on Wi-Fi can reach Mosquitto on port 1883
$lanIp = (Get-NetIPAddress -AddressFamily IPv4 | Where-Object { $_.InterfaceAlias -match 'Wi-Fi|Ethernet' -and $_.IPAddress -notmatch '^169\.254\.' } | Select-Object -First 1 -ExpandProperty IPAddress)
if ($lanIp) {
    Start-Process -WindowStyle Minimized -WorkingDirectory "$Root\mosquitto" -FilePath "$Root\backend\.venv\Scripts\python.exe" -ArgumentList "lan_mqtt_relay.py", $lanIp
}

# 2. Run Alembic migrations
Push-Location "$Root\backend"
.\.venv\Scripts\alembic.exe upgrade head
Pop-Location

# 3. Start FastAPI Backend
Start-Process -WindowStyle Minimized -WorkingDirectory "$Root\backend" -FilePath "$Root\backend\.venv\Scripts\uvicorn.exe" -ArgumentList "app.main:app", "--host", "0.0.0.0", "--port", "8000"

# 4. Start Vite Frontend
Start-Process -WindowStyle Minimized -WorkingDirectory "$Root\frontend" -FilePath "npm.cmd" -ArgumentList "run", "dev"

# 5. Optional Simulator
if ($WithSimulator) {
    Start-Process -WindowStyle Minimized -WorkingDirectory "$Root\simulator" -FilePath "$Root\backend\.venv\Scripts\python.exe" -ArgumentList "mqtt_simulator.py", "--mode", "cycle", "--interval", "3"
}

Write-Host ""
Write-Host "SAFEGUARD SENTINEL-X is starting!" -ForegroundColor Green
Write-Host "  Dashboard : http://localhost:5173"
Write-Host "  API Docs  : http://localhost:8000/docs"
Write-Host "  Login     : admin / SentinelX@2026!"
