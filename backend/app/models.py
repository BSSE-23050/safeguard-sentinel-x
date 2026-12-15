import uuid
from datetime import datetime
from typing import Optional

from sqlalchemy import (
    BigInteger,
    Boolean,
    DateTime,
    Float,
    ForeignKey,
    Index,
    Integer,
    String,
    Text,
    func,
)
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.database import Base


class User(Base):
    __tablename__ = "users"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    username: Mapped[str] = mapped_column(String(64), unique=True, index=True, nullable=False)
    email: Mapped[str] = mapped_column(String(255), unique=True, index=True, nullable=False)
    full_name: Mapped[Optional[str]] = mapped_column(String(128), nullable=True)
    role: Mapped[str] = mapped_column(String(32), default="admin", nullable=False)
    hashed_password: Mapped[str] = mapped_column(String(255), nullable=False)
    is_active: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)
    theme_preference: Mapped[str] = mapped_column(String(16), default="dark", nullable=False)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), nullable=False
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), onupdate=func.now(), nullable=False
    )

    notification_preferences: Mapped[Optional["NotificationPreference"]] = relationship(
        back_populates="user", uselist=False, cascade="all, delete-orphan"
    )


class Device(Base):
    __tablename__ = "devices"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    device_id: Mapped[str] = mapped_column(String(64), unique=True, index=True, nullable=False)
    name: Mapped[str] = mapped_column(String(128), nullable=False)
    model: Mapped[str] = mapped_column(String(64), default="ESP32-S3 N8R2 V1.3", nullable=False)
    location: Mapped[str] = mapped_column(String(128), default="Monitoring Zone A", nullable=False)
    firmware_version: Mapped[Optional[str]] = mapped_column(String(32), nullable=True)
    dht_model: Mapped[str] = mapped_column(String(16), default="DHT22", nullable=False)
    is_active: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), nullable=False
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), onupdate=func.now(), nullable=False
    )

    status: Mapped[Optional["DeviceStatus"]] = relationship(
        back_populates="device", uselist=False, cascade="all, delete-orphan"
    )
    settings: Mapped[Optional["SystemSetting"]] = relationship(
        back_populates="device", uselist=False, cascade="all, delete-orphan"
    )


class DeviceStatus(Base):
    __tablename__ = "device_status"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    device_id: Mapped[str] = mapped_column(
        String(64), ForeignKey("devices.device_id", ondelete="CASCADE"), unique=True, index=True
    )
    is_online: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    mqtt_connected: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    availability: Mapped[str] = mapped_column(String(16), default="offline", nullable=False)
    data_source: Mapped[str] = mapped_column(String(16), default="offline", nullable=False)
    hazard_status: Mapped[str] = mapped_column(String(32), default="DEVICE_OFFLINE", nullable=False)
    wifi_rssi: Mapped[Optional[int]] = mapped_column(Integer, nullable=True)
    ip_address: Mapped[Optional[str]] = mapped_column(String(64), nullable=True)
    uptime_seconds: Mapped[Optional[int]] = mapped_column(BigInteger, nullable=True)
    last_heartbeat: Mapped[Optional[datetime]] = mapped_column(DateTime(timezone=True), nullable=True)
    last_message_at: Mapped[Optional[datetime]] = mapped_column(DateTime(timezone=True), nullable=True)
    last_sensor_update_at: Mapped[Optional[datetime]] = mapped_column(
        DateTime(timezone=True), nullable=True
    )
    last_mqtt_topic: Mapped[Optional[str]] = mapped_column(String(128), nullable=True)
    sensor_fault: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    sensor_fault_detail: Mapped[Optional[str]] = mapped_column(String(255), nullable=True)
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), onupdate=func.now(), nullable=False
    )

    device: Mapped["Device"] = relationship(back_populates="status")


class SensorReading(Base):
    __tablename__ = "sensor_readings"

    id: Mapped[int] = mapped_column(BigInteger, primary_key=True, autoincrement=True)
    device_id: Mapped[str] = mapped_column(
        String(64), ForeignKey("devices.device_id", ondelete="CASCADE"), nullable=False
    )
    gas_raw: Mapped[int] = mapped_column(Integer, nullable=False)
    gas_level: Mapped[str] = mapped_column(String(32), nullable=False)
    flame_detected: Mapped[bool] = mapped_column(Boolean, nullable=False)
    temperature: Mapped[Optional[float]] = mapped_column(Float, nullable=True)
    humidity: Mapped[Optional[float]] = mapped_column(Float, nullable=True)
    hazard_status: Mapped[str] = mapped_column(String(32), nullable=False)
    data_source: Mapped[str] = mapped_column(String(16), default="hardware", nullable=False)
    device_timestamp: Mapped[Optional[datetime]] = mapped_column(
        DateTime(timezone=True), nullable=True
    )
    recorded_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), nullable=False
    )

    __table_args__ = (
        Index("ix_sensor_readings_device_recorded", "device_id", "recorded_at"),
        Index("ix_sensor_readings_source_recorded", "data_source", "recorded_at"),
    )


class AlertEvent(Base):
    __tablename__ = "alert_events"

    id: Mapped[int] = mapped_column(BigInteger, primary_key=True, autoincrement=True)
    alert_uid: Mapped[str] = mapped_column(
        String(36), unique=True, index=True, default=lambda: str(uuid.uuid4()), nullable=False
    )
    device_id: Mapped[str] = mapped_column(
        String(64), ForeignKey("devices.device_id", ondelete="CASCADE"), index=True, nullable=False
    )
    alert_type: Mapped[str] = mapped_column(String(64), index=True, nullable=False)
    severity: Mapped[str] = mapped_column(String(16), index=True, nullable=False)
    description: Mapped[str] = mapped_column(Text, nullable=False)
    triggered_value: Mapped[Optional[str]] = mapped_column(String(64), nullable=True)
    threshold_value: Mapped[Optional[str]] = mapped_column(String(64), nullable=True)
    data_source: Mapped[str] = mapped_column(String(16), default="hardware", nullable=False)
    acknowledged: Mapped[bool] = mapped_column(Boolean, default=False, index=True, nullable=False)
    acknowledged_by: Mapped[Optional[int]] = mapped_column(
        Integer, ForeignKey("users.id", ondelete="SET NULL"), nullable=True
    )
    acknowledged_at: Mapped[Optional[datetime]] = mapped_column(
        DateTime(timezone=True), nullable=True
    )
    resolved: Mapped[bool] = mapped_column(Boolean, default=False, index=True, nullable=False)
    resolved_by: Mapped[Optional[int]] = mapped_column(
        Integer, ForeignKey("users.id", ondelete="SET NULL"), nullable=True
    )
    resolved_at: Mapped[Optional[datetime]] = mapped_column(DateTime(timezone=True), nullable=True)
    resolution_note: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), index=True, nullable=False
    )

    __table_args__ = (
        Index("ix_alert_events_device_resolved_type", "device_id", "resolved", "alert_type"),
    )


class SystemSetting(Base):
    __tablename__ = "system_settings"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    device_id: Mapped[str] = mapped_column(
        String(64), ForeignKey("devices.device_id", ondelete="CASCADE"), unique=True, index=True
    )
    gas_threshold: Mapped[int] = mapped_column(Integer, default=1800, nullable=False)
    gas_hysteresis: Mapped[int] = mapped_column(Integer, default=150, nullable=False)
    temp_threshold: Mapped[float] = mapped_column(Float, default=45.0, nullable=False)
    temp_hysteresis: Mapped[float] = mapped_column(Float, default=3.0, nullable=False)
    sample_interval_ms: Mapped[int] = mapped_column(Integer, default=2000, nullable=False)
    buzzer_enabled: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)
    offline_timeout_sec: Mapped[int] = mapped_column(Integer, default=30, nullable=False)
    mq2_r0_baseline: Mapped[Optional[float]] = mapped_column(Float, nullable=True)
    mq2_clean_air_raw: Mapped[Optional[int]] = mapped_column(Integer, nullable=True)
    dht_model: Mapped[str] = mapped_column(String(16), default="DHT22", nullable=False)
    last_synced_at: Mapped[Optional[datetime]] = mapped_column(
        DateTime(timezone=True), nullable=True
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), onupdate=func.now(), nullable=False
    )

    device: Mapped["Device"] = relationship(back_populates="settings")


class NotificationPreference(Base):
    __tablename__ = "notification_preferences"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    user_id: Mapped[int] = mapped_column(
        Integer, ForeignKey("users.id", ondelete="CASCADE"), unique=True, index=True
    )
    in_app_alerts: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)
    audible_dashboard_alarm: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)
    notify_on_warning: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)
    notify_on_critical: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)
    notify_on_offline: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)
    notify_on_recovery: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), onupdate=func.now(), nullable=False
    )

    user: Mapped["User"] = relationship(back_populates="notification_preferences")
