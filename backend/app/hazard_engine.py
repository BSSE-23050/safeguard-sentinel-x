from datetime import datetime, timezone
import logging
from typing import Optional
import uuid

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models import AlertEvent, Device, DeviceStatus, SensorReading, SystemSetting
from app.schemas import AlertEventOut, DeviceStatusOut, SensorReadingOut, TelemetryPayload

logger = logging.getLogger(__name__)


def parse_device_timestamp(raw_ts: Optional[str]) -> Optional[datetime]:
    """Validate and parse an ISO-8601 timestamp string from a device."""
    if not raw_ts:
        return None
    try:
        cleaned = raw_ts.strip().replace("Z", "+00:00")
        dt = datetime.fromisoformat(cleaned)
        if dt.tzinfo is None:
            dt = dt.replace(tzinfo=timezone.utc)
        # Reject clearly invalid pre-2020 timestamps (e.g., ESP32 without NTP sync)
        if dt.year < 2024:
            return None
        return dt
    except Exception:
        return None


class HazardEngine:
    """
    Central backend hazard evaluation, debounce/hysteresis, sensor-fault validation,
    and episode-based alert deduplication engine.
    """

    def __init__(self) -> None:
        # Tracks currently active hazard types per device to prevent duplicate alert spam
        # while still creating a new alert event if a hazard resolves and re-occurs later.
        self._active_hazards: dict[str, set[str]] = {}
        # Tracks duplicate message timestamps to drop identical retransmissions
        self._last_signature: dict[str, tuple[Optional[str], int, bool, Optional[float]]] = {}

    def reset_device(self, device_id: str) -> None:
        self._active_hazards.pop(device_id, None)
        self._last_signature.pop(device_id, None)

    async def ensure_device_records(
        self, db: AsyncSession, device_id: str
    ) -> tuple[Device, DeviceStatus, SystemSetting]:
        res_dev = await db.execute(select(Device).where(Device.device_id == device_id))
        device = res_dev.scalar_one_or_none()
        if not device:
            device = Device(
                device_id=device_id,
                name=f"Sentinel Unit ({device_id})",
                model="ESP32-S3 N8R2 V1.3",
                location="Monitored Zone",
                dht_model="DHT22",
            )
            db.add(device)
            await db.flush()

        res_status = await db.execute(
            select(DeviceStatus).where(DeviceStatus.device_id == device_id)
        )
        status_row = res_status.scalar_one_or_none()
        if not status_row:
            status_row = DeviceStatus(device_id=device_id)
            db.add(status_row)
            await db.flush()

        res_settings = await db.execute(
            select(SystemSetting).where(SystemSetting.device_id == device_id)
        )
        settings_row = res_settings.scalar_one_or_none()
        if not settings_row:
            settings_row = SystemSetting(device_id=device_id)
            db.add(settings_row)
            await db.flush()

        return device, status_row, settings_row

    async def process_telemetry(
        self,
        db: AsyncSession,
        payload: TelemetryPayload,
        topic: str,
    ) -> dict:
        now = datetime.now(timezone.utc)
        device, status_row, dev_settings = await self.ensure_device_records(db, payload.device_id)

        # Duplicate-message protection: skip exact repeated device timestamp + identical payload
        sig = (payload.timestamp, payload.gas_raw, payload.flame_detected, payload.temperature)
        if payload.timestamp and self._last_signature.get(payload.device_id) == sig:
            logger.debug("Skipping duplicate telemetry message for %s at %s", payload.device_id, payload.timestamp)
            return {"duplicate": True}
        self._last_signature[payload.device_id] = sig

        # Validate sensor readings
        faults: list[str] = []
        gas_raw = payload.gas_raw
        gas_fault = gas_raw < 0 or gas_raw > 4095 or payload.gas_level == "FAULT"
        if gas_fault:
            faults.append(f"MQ-2 ADC out of range / disconnected ({gas_raw})")

        temp = payload.temperature
        hum = payload.humidity
        dht_fault = False
        if temp is None or hum is None:
            dht_fault = True
            faults.append("DHT temperature/humidity unavailable")
        else:
            if temp < -40.0 or temp > 125.0:
                dht_fault = True
                faults.append(f"Temperature out of range ({temp}°C)")
                temp = None
            if hum < 0.0 or hum > 100.0:
                dht_fault = True
                faults.append(f"Humidity out of range ({hum}%)")
                hum = None

        if payload.sensor_fault and payload.sensor_fault_detail:
            faults.append(payload.sensor_fault_detail)

        any_fault = bool(faults) or bool(payload.sensor_fault)

        # Evaluate hazard thresholds with hysteresis
        active_set = self._active_hazards.setdefault(payload.device_id, set())

        gas_was_active = "GAS_SMOKE_WARNING" in active_set
        gas_trigger = dev_settings.gas_threshold
        gas_clear = max(0, dev_settings.gas_threshold - dev_settings.gas_hysteresis)
        gas_warning = (not gas_fault) and (
            gas_raw >= gas_clear if gas_was_active else gas_raw >= gas_trigger
        )

        temp_was_active = "HIGH_TEMPERATURE_WARNING" in active_set
        temp_trigger = dev_settings.temp_threshold
        temp_clear = max(0.0, dev_settings.temp_threshold - dev_settings.temp_hysteresis)
        temp_warning = (temp is not None) and (
            temp >= temp_clear if temp_was_active else temp >= temp_trigger
        )

        flame_critical = bool(payload.flame_detected)

        # Determine relative gas level label (never uncalibrated ppm!)
        if gas_fault:
            gas_level = "FAULT"
        elif gas_warning:
            gas_level = "WARNING"
        elif gas_raw >= int(gas_trigger * 0.75):
            gas_level = "ELEVATED"
        else:
            gas_level = "NORMAL"

        # Highest severity precedence: CRITICAL_FLAME > GAS_SMOKE > HIGH_TEMP > SENSOR_ERROR > SAFE
        if flame_critical:
            hazard_status = "CRITICAL_FLAME_DETECTED"
        elif gas_warning:
            hazard_status = "GAS_SMOKE_WARNING"
        elif temp_warning:
            hazard_status = "HIGH_TEMPERATURE_WARNING"
        elif any_fault:
            hazard_status = "SENSOR_ERROR"
        else:
            hazard_status = "SAFE"

        # Track newly active conditions for episode-based alert creation
        current_conditions: set[str] = set()
        if flame_critical:
            current_conditions.add("CRITICAL_FLAME_DETECTED")
        if gas_warning:
            current_conditions.add("GAS_SMOKE_WARNING")
        if temp_warning:
            current_conditions.add("HIGH_TEMPERATURE_WARNING")
        if any_fault:
            current_conditions.add("SENSOR_ERROR")

        newly_triggered = current_conditions - active_set
        cleared_conditions = active_set - current_conditions
        self._active_hazards[payload.device_id] = current_conditions

        device_ts = parse_device_timestamp(payload.timestamp)

        reading = SensorReading(
            device_id=payload.device_id,
            gas_raw=max(0, min(4095, gas_raw)) if not gas_fault else gas_raw,
            gas_level=gas_level,
            flame_detected=flame_critical,
            temperature=round(temp, 2) if temp is not None else None,
            humidity=round(hum, 2) if hum is not None else None,
            hazard_status=hazard_status,
            data_source=payload.data_source,
            device_timestamp=device_ts,
            recorded_at=now,
        )
        db.add(reading)

        # Update device status
        status_row.is_online = True
        status_row.mqtt_connected = True
        status_row.availability = "online"
        status_row.data_source = payload.data_source
        status_row.hazard_status = hazard_status
        status_row.last_message_at = now
        status_row.last_sensor_update_at = now
        status_row.last_heartbeat = now
        status_row.last_mqtt_topic = topic
        status_row.sensor_fault = any_fault
        status_row.sensor_fault_detail = "; ".join(faults) if faults else None
        if payload.wifi_rssi is not None:
            status_row.wifi_rssi = payload.wifi_rssi
        if payload.uptime_seconds is not None:
            status_row.uptime_seconds = payload.uptime_seconds
        if payload.firmware_version:
            device.firmware_version = payload.firmware_version

        # Create alert events only for newly triggered hazards
        created_alerts: list[AlertEvent] = []
        for condition in newly_triggered:
            if condition == "CRITICAL_FLAME_DETECTED":
                alert = AlertEvent(
                    alert_uid=str(uuid.uuid4()),
                    device_id=payload.device_id,
                    alert_type="CRITICAL_FLAME_DETECTED",
                    severity="CRITICAL",
                    description="Infrared flame sensor detected open flame / IR fire signature.",
                    triggered_value="FLAME DETECTED",
                    threshold_value="Active Low Trigger",
                    data_source=payload.data_source,
                    created_at=now,
                )
            elif condition == "GAS_SMOKE_WARNING":
                alert = AlertEvent(
                    alert_uid=str(uuid.uuid4()),
                    device_id=payload.device_id,
                    alert_type="GAS_SMOKE_WARNING",
                    severity="WARNING",
                    description=(
                        f"MQ-2 relative gas/smoke ADC reading ({gas_raw}) exceeded "
                        f"configured threshold ({gas_trigger})."
                    ),
                    triggered_value=f"{gas_raw} ADC",
                    threshold_value=f"{gas_trigger} ADC",
                    data_source=payload.data_source,
                    created_at=now,
                )
            elif condition == "HIGH_TEMPERATURE_WARNING":
                alert = AlertEvent(
                    alert_uid=str(uuid.uuid4()),
                    device_id=payload.device_id,
                    alert_type="HIGH_TEMPERATURE_WARNING",
                    severity="WARNING",
                    description=(
                        f"Ambient temperature ({temp:.1f}°C) exceeded "
                        f"configured limit ({temp_trigger:.1f}°C)."
                    ),
                    triggered_value=f"{temp:.1f} °C",
                    threshold_value=f"{temp_trigger:.1f} °C",
                    data_source=payload.data_source,
                    created_at=now,
                )
            else:
                alert = AlertEvent(
                    alert_uid=str(uuid.uuid4()),
                    device_id=payload.device_id,
                    alert_type="SENSOR_ERROR",
                    severity="WARNING",
                    description="; ".join(faults) or "Sensor read validation failure.",
                    triggered_value="FAULT",
                    threshold_value="Valid sensor range",
                    data_source=payload.data_source,
                    created_at=now,
                )
            db.add(alert)
            created_alerts.append(alert)

        await db.commit()
        await db.refresh(reading)
        await db.refresh(status_row)
        for alert in created_alerts:
            await db.refresh(alert)

        return {
            "duplicate": False,
            "reading": SensorReadingOut.model_validate(reading).model_dump(mode="json"),
            "device_status": DeviceStatusOut.model_validate(status_row).model_dump(mode="json"),
            "alerts": [AlertEventOut.model_validate(a).model_dump(mode="json") for a in created_alerts],
            "cleared_conditions": list(cleared_conditions),
        }


hazard_engine = HazardEngine()
