import logging

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.auth import hash_password
from app.config import get_settings
from app.models import Device, DeviceStatus, NotificationPreference, SystemSetting, User

logger = logging.getLogger(__name__)
settings = get_settings()


async def seed_initial_data(db: AsyncSession) -> None:
    """
    Seeds the initial admin account, primary device01 registration, default thresholds,
    and notification preferences. Never seeds fake sensor readings.
    """
    res_user = await db.execute(select(User).where(User.username == settings.ADMIN_USERNAME))
    admin = res_user.scalar_one_or_none()
    if not admin:
        admin = User(
            username=settings.ADMIN_USERNAME,
            email=settings.ADMIN_EMAIL,
            full_name="System Administrator",
            role="admin",
            hashed_password=hash_password(settings.ADMIN_PASSWORD),
            theme_preference="dark",
            is_active=True,
        )
        db.add(admin)
        await db.flush()
        logger.info("Seeded default admin user: %s", settings.ADMIN_USERNAME)

    res_prefs = await db.execute(
        select(NotificationPreference).where(NotificationPreference.user_id == admin.id)
    )
    if not res_prefs.scalar_one_or_none():
        db.add(NotificationPreference(user_id=admin.id))

    res_dev = await db.execute(select(Device).where(Device.device_id == "device01"))
    device = res_dev.scalar_one_or_none()
    if not device:
        device = Device(
            device_id="device01",
            name="Sentinel-X Primary Unit",
            model="ESP32-S3 N8R2 V1.3",
            location="Primary Safety Zone",
            firmware_version="1.0.0",
            dht_model="DHT22",
            is_active=True,
        )
        db.add(device)
        await db.flush()
        logger.info("Seeded default hardware device record: device01")

    res_status = await db.execute(
        select(DeviceStatus).where(DeviceStatus.device_id == "device01")
    )
    if not res_status.scalar_one_or_none():
        db.add(
            DeviceStatus(
                device_id="device01",
                is_online=False,
                mqtt_connected=False,
                availability="offline",
                data_source="offline",
                hazard_status="DEVICE_OFFLINE",
            )
        )

    res_sys = await db.execute(
        select(SystemSetting).where(SystemSetting.device_id == "device01")
    )
    if not res_sys.scalar_one_or_none():
        db.add(
            SystemSetting(
                device_id="device01",
                gas_threshold=settings.DEFAULT_GAS_THRESHOLD,
                gas_hysteresis=settings.DEFAULT_GAS_HYSTERESIS,
                temp_threshold=settings.DEFAULT_TEMP_THRESHOLD,
                temp_hysteresis=settings.DEFAULT_TEMP_HYSTERESIS,
                sample_interval_ms=2000,
                buzzer_enabled=True,
                offline_timeout_sec=settings.DEVICE_OFFLINE_TIMEOUT_SECONDS,
                dht_model="DHT22",
            )
        )

    await db.commit()
