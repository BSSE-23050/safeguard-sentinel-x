<#
.SYNOPSIS
    Stops SAFEGUARD SENTINEL-X local Python/Node processes (uvicorn, vite, mqtt_simulator).
#>
Get-CimInstance Win32_Process | Where-Object {
    $_.CommandLine -match 'uvicorn\.exe.*app\.main:app' -or
    $_.CommandLine -match 'mqtt_simulator\.py' -or
    ($_.Name -eq 'node.exe' -and $_.CommandLine -match 'vite')
} | ForEach-Object {
    Write-Host "Stopping $($_.Name) (PID $($_.ProcessId))..."
    Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue
}
Write-Host "Stopped backend, frontend, and simulator processes." -ForegroundColor Yellow
