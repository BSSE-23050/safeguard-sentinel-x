from datetime import datetime, timezone

from fastapi import APIRouter, Depends, Query
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.auth import get_current_user
from app.database import get_db
from app.hazard_engine import hazard_engine
from app.models import NotificationPreference, SystemSetting, User
from app.mqtt_service import mqtt_service
from app.schemas import (
    NotificationPreferenceOut,
    NotificationPreferenceUpdate,
    SystemSettingOut,
    SystemSettingUpdate,
)
from app.ws_manager import ws_manager

router = APIRouter(prefix="/api/settings", tags=["Settings"])


@router.get("", response_model=SystemSettingOut)
async def get_system_settings(
    device_id: str = Query(default="device01"),
    _: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> SystemSettingOut:
    _, _, dev_settings = await hazard_engine.ensure_device_records(db, device_id)
    await db.commit()
    return SystemSettingOut.model_validate(dev_settings)


@router.put("")
async def update_system_settings(
    payload: SystemSettingUpdate,
    device_id: str = Query(default="device01"),
    _: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> dict:
    device, _, dev_settings = await hazard_engine.ensure_device_records(db, device_id)

    for field, value in payload.model_dump(exclude_unset=True).items():
        setattr(dev_settings, field, value)
        if field == "dht_model":
            device.dht_model = value

    mqtt_payload = {
        "device_id": device_id,
        "gas_threshold": dev_settings.gas_threshold,
        "gas_hysteresis": dev_settings.gas_hysteresis,
        "temp_threshold": dev_settings.temp_threshold,
        "temp_hysteresis": dev_settings.temp_hysteresis,
        "sample_interval_ms": dev_settings.sample_interval_ms,
        "buzzer_enabled": dev_settings.buzzer_enabled,
        "dht_model": dev_settings.dht_model,
        "updated_at": datetime.now(timezone.utc).isoformat(),
    }
    synced = mqtt_service.publish_device_config(device_id, mqtt_payload)
    if synced:
        dev_settings.last_synced_at = datetime.now(timezone.utc)

    await db.commit()
    await db.refresh(dev_settings)

    out = SystemSettingOut.model_validate(dev_settings).model_dump(mode="json")
    await ws_manager.broadcast("settings_synced", {"settings": out, "mqtt_published": synced})
    return {"settings": out, "mqtt_published": synced}


@router.get("/notifications", response_model=NotificationPreferenceOut)
async def get_notification_preferences(
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> NotificationPreferenceOut:
    res = await db.execute(
        select(NotificationPreference).where(NotificationPreference.user_id == current_user.id)
    )
    prefs = res.scalar_one_or_none()
    if not prefs:
        prefs = NotificationPreference(user_id=current_user.id)
        db.add(prefs)
        await db.commit()
        await db.refresh(prefs)
    return NotificationPreferenceOut.model_validate(prefs)


@router.put("/notifications", response_model=NotificationPreferenceOut)
async def update_notification_preferences(
    payload: NotificationPreferenceUpdate,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> NotificationPreferenceOut:
    res = await db.execute(
        select(NotificationPreference).where(NotificationPreference.user_id == current_user.id)
    )
    prefs = res.scalar_one_or_none()
    if not prefs:
        prefs = NotificationPreference(user_id=current_user.id)
        db.add(prefs)
        await db.flush()

    for field, value in payload.model_dump(exclude_unset=True).items():
        setattr(prefs, field, value)

    await db.commit()
    await db.refresh(prefs)
    return NotificationPreferenceOut.model_validate(prefs)


@router.get("/mqtt-diagnostics")
async def get_mqtt_diagnostics(_: User = Depends(get_current_user)) -> dict:
    return mqtt_service.diagnostics()
