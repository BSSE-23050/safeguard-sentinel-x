from datetime import datetime
from typing import Any, Literal, Optional

from pydantic import BaseModel, ConfigDict, EmailStr, Field, field_validator


# --- Authentication ---
class LoginRequest(BaseModel):
    username: str = Field(min_length=2, max_length=64)
    password: str = Field(min_length=4, max_length=128)


class UserOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    username: str
    email: str
    full_name: Optional[str] = None
    role: str
    is_active: bool
    theme_preference: str
    created_at: datetime


class TokenResponse(BaseModel):
    access_token: str
    token_type: str = "bearer"
    expires_in: int
    user: UserOut


class UserUpdate(BaseModel):
    full_name: Optional[str] = Field(default=None, max_length=128)
    email: Optional[EmailStr] = None
    theme_preference: Optional[Literal["dark", "light"]] = None


class PasswordChangeRequest(BaseModel):
    current_password: str = Field(min_length=4, max_length=128)
    new_password: str = Field(min_length=8, max_length=128)


# --- MQTT Incoming Payloads ---
class TelemetryPayload(BaseModel):
    device_id: str = Field(min_length=2, max_length=64)
    gas_raw: int
    gas_level: str = Field(default="NORMAL", max_length=32)
    flame_detected: bool
    temperature: Optional[float] = None
    humidity: Optional[float] = None
    hazard_status: str = Field(default="SAFE", max_length=32)
    timestamp: Optional[str] = None
    data_source: Literal["hardware", "simulator"] = "hardware"
    wifi_rssi: Optional[int] = None
    uptime_seconds: Optional[int] = None
    firmware_version: Optional[str] = None
    sensor_fault: Optional[bool] = False
    sensor_fault_detail: Optional[str] = None

    @field_validator("device_id")
    @classmethod
    def clean_device_id(cls, v: str) -> str:
        return v.strip()


class DeviceStatusPayload(BaseModel):
    device_id: str = Field(min_length=2, max_length=64)
    availability: Literal["online", "offline"] = "online"
    wifi_rssi: Optional[int] = None
    ip_address: Optional[str] = None
    firmware_version: Optional[str] = None
    uptime_seconds: Optional[int] = None
    dht_model: Optional[str] = None
    gas_threshold: Optional[int] = None
    temp_threshold: Optional[float] = None
    data_source: Literal["hardware", "simulator"] = "hardware"
    timestamp: Optional[str] = None


class MqttAlertPayload(BaseModel):
    device_id: str
    alert_type: str
    severity: Literal["CRITICAL", "WARNING", "INFO"] = "WARNING"
    description: str
    triggered_value: Optional[str] = None
    threshold_value: Optional[str] = None
    data_source: Literal["hardware", "simulator"] = "hardware"
    timestamp: Optional[str] = None


# --- Sensor Readings & Analytics ---
class SensorReadingOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    device_id: str
    gas_raw: int
    gas_level: str
    flame_detected: bool
    temperature: Optional[float] = None
    humidity: Optional[float] = None
    hazard_status: str
    data_source: str
    device_timestamp: Optional[datetime] = None
    recorded_at: datetime


class AnalyticsStatsOut(BaseModel):
    total_readings: int
    gas_min: Optional[int] = None
    gas_max: Optional[int] = None
    gas_avg: Optional[float] = None
    temp_min: Optional[float] = None
    temp_max: Optional[float] = None
    temp_avg: Optional[float] = None
    humidity_min: Optional[float] = None
    humidity_max: Optional[float] = None
    humidity_avg: Optional[float] = None
    flame_events_count: int
    hazard_distribution: dict[str, int]
    alert_severity_distribution: dict[str, int]
    daily_breakdown: list[dict[str, Any]]


# --- Alerts ---
class AlertEventOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    alert_uid: str
    device_id: str
    alert_type: str
    severity: str
    description: str
    triggered_value: Optional[str] = None
    threshold_value: Optional[str] = None
    data_source: str
    acknowledged: bool
    acknowledged_by: Optional[int] = None
    acknowledged_at: Optional[datetime] = None
    resolved: bool
    resolved_by: Optional[int] = None
    resolved_at: Optional[datetime] = None
    resolution_note: Optional[str] = None
    created_at: datetime


class AlertResolveRequest(BaseModel):
    resolution_note: Optional[str] = Field(default=None, max_length=500)


# --- Devices ---
class DeviceStatusOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    device_id: str
    is_online: bool
    mqtt_connected: bool
    availability: str
    data_source: str
    hazard_status: str
    wifi_rssi: Optional[int] = None
    ip_address: Optional[str] = None
    uptime_seconds: Optional[int] = None
    last_heartbeat: Optional[datetime] = None
    last_message_at: Optional[datetime] = None
    last_sensor_update_at: Optional[datetime] = None
    last_mqtt_topic: Optional[str] = None
    sensor_fault: bool
    sensor_fault_detail: Optional[str] = None
    updated_at: datetime


class DeviceOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    device_id: str
    name: str
    model: str
    location: str
    firmware_version: Optional[str] = None
    dht_model: str
    is_active: bool
    created_at: datetime
    status: Optional[DeviceStatusOut] = None


class DeviceUpdateRequest(BaseModel):
    name: Optional[str] = Field(default=None, min_length=2, max_length=128)
    location: Optional[str] = Field(default=None, min_length=2, max_length=128)
    dht_model: Optional[Literal["DHT11", "DHT22"]] = None


# --- Settings & Preferences ---
class SystemSettingOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    device_id: str
    gas_threshold: int
    gas_hysteresis: int
    temp_threshold: float
    temp_hysteresis: float
    sample_interval_ms: int
    buzzer_enabled: bool
    offline_timeout_sec: int
    mq2_r0_baseline: Optional[float] = None
    mq2_clean_air_raw: Optional[int] = None
    dht_model: str
    last_synced_at: Optional[datetime] = None
    updated_at: datetime


class SystemSettingUpdate(BaseModel):
    gas_threshold: Optional[int] = Field(default=None, ge=300, le=4095)
    gas_hysteresis: Optional[int] = Field(default=None, ge=20, le=1000)
    temp_threshold: Optional[float] = Field(default=None, ge=15.0, le=100.0)
    temp_hysteresis: Optional[float] = Field(default=None, ge=0.5, le=20.0)
    sample_interval_ms: Optional[int] = Field(default=None, ge=500, le=60000)
    buzzer_enabled: Optional[bool] = None
    offline_timeout_sec: Optional[int] = Field(default=None, ge=10, le=600)
    mq2_r0_baseline: Optional[float] = Field(default=None, gt=0.0, le=1000.0)
    mq2_clean_air_raw: Optional[int] = Field(default=None, ge=1, le=4095)
    dht_model: Optional[Literal["DHT11", "DHT22"]] = None


class NotificationPreferenceOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    in_app_alerts: bool
    audible_dashboard_alarm: bool
    notify_on_warning: bool
    notify_on_critical: bool
    notify_on_offline: bool
    notify_on_recovery: bool
    updated_at: datetime


class NotificationPreferenceUpdate(BaseModel):
    in_app_alerts: Optional[bool] = None
    audible_dashboard_alarm: Optional[bool] = None
    notify_on_warning: Optional[bool] = None
    notify_on_critical: Optional[bool] = None
    notify_on_offline: Optional[bool] = None
    notify_on_recovery: Optional[bool] = None


# --- Reports ---
class ReportSummaryOut(BaseModel):
    period: str
    start_time: datetime
    end_time: datetime
    device_id: str
    total_readings: int
    total_alerts: int
    critical_alerts: int
    warning_alerts: int
    acknowledged_alerts: int
    resolved_alerts: int
    avg_gas_raw: Optional[float] = None
    max_gas_raw: Optional[int] = None
    avg_temperature: Optional[float] = None
    max_temperature: Optional[float] = None
    min_temperature: Optional[float] = None
    avg_humidity: Optional[float] = None
    flame_detections: int
    uptime_health_pct: float
