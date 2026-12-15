from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from app.auth import get_current_user
from app.database import get_db
from app.models import Device, User
from app.mqtt_service import mqtt_service
from app.schemas import DeviceOut, DeviceUpdateRequest

router = APIRouter(prefix="/api/devices", tags=["Device Management"])


@router.get("", response_model=list[DeviceOut])
async def list_devices(
    _: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> list[DeviceOut]:
    res = await db.execute(select(Device).options(selectinload(Device.status)).order_by(Device.id))
    return [DeviceOut.model_validate(d) for d in res.scalars().all()]


@router.get("/{device_id}", response_model=DeviceOut)
async def get_device(
    device_id: str,
    _: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> DeviceOut:
    res = await db.execute(
        select(Device).options(selectinload(Device.status)).where(Device.device_id == device_id)
    )
    device = res.scalar_one_or_none()
    if not device:
        raise HTTPException(status_code=404, detail="Device not found.")
    return DeviceOut.model_validate(device)


@router.put("/{device_id}", response_model=DeviceOut)
async def update_device(
    device_id: str,
    payload: DeviceUpdateRequest,
    _: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> DeviceOut:
    res = await db.execute(
        select(Device).options(selectinload(Device.status)).where(Device.device_id == device_id)
    )
    device = res.scalar_one_or_none()
    if not device:
        raise HTTPException(status_code=404, detail="Device not found.")

    if payload.name is not None:
        device.name = payload.name.strip()
    if payload.location is not None:
        device.location = payload.location.strip()
    if payload.dht_model is not None:
        device.dht_model = payload.dht_model

    await db.commit()
    await db.refresh(device)
    return DeviceOut.model_validate(device)


@router.get("/{device_id}/diagnostics")
async def get_device_diagnostics(
    device_id: str,
    _: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> dict:
    res = await db.execute(
        select(Device).options(selectinload(Device.status)).where(Device.device_id == device_id)
    )
    device = res.scalar_one_or_none()
    if not device:
        raise HTTPException(status_code=404, detail="Device not found.")

    return {
        "device": DeviceOut.model_validate(device).model_dump(mode="json"),
        "mqtt_broker": mqtt_service.diagnostics(),
    }
