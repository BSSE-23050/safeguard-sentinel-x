from datetime import datetime, timezone
from typing import Optional

from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy import desc, func, or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.auth import get_current_user
from app.database import get_db
from app.models import AlertEvent, User
from app.schemas import AlertEventOut, AlertResolveRequest
from app.ws_manager import ws_manager

router = APIRouter(prefix="/api/alerts", tags=["Alerts & Events"])


@router.get("", response_model=list[AlertEventOut])
async def list_alerts(
    device_id: Optional[str] = Query(default=None),
    severity: Optional[str] = Query(default=None),
    status_filter: Optional[str] = Query(default=None, alias="status"),
    search: Optional[str] = Query(default=None),
    start: Optional[datetime] = Query(default=None),
    end: Optional[datetime] = Query(default=None),
    limit: int = Query(default=100, ge=1, le=1000),
    offset: int = Query(default=0, ge=0),
    _: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> list[AlertEventOut]:
    stmt = select(AlertEvent)
    if device_id:
        stmt = stmt.where(AlertEvent.device_id == device_id)
    if severity and severity.upper() != "ALL":
        stmt = stmt.where(AlertEvent.severity == severity.upper())

    if status_filter == "active":
        stmt = stmt.where(AlertEvent.resolved.is_(False))
    elif status_filter == "acknowledged":
        stmt = stmt.where(AlertEvent.acknowledged.is_(True), AlertEvent.resolved.is_(False))
    elif status_filter == "unacknowledged":
        stmt = stmt.where(AlertEvent.acknowledged.is_(False), AlertEvent.resolved.is_(False))
    elif status_filter == "resolved":
        stmt = stmt.where(AlertEvent.resolved.is_(True))

    if search:
        term = f"%{search.strip()}%"
        stmt = stmt.where(
            or_(
                AlertEvent.alert_type.ilike(term),
                AlertEvent.description.ilike(term),
                AlertEvent.device_id.ilike(term),
            )
        )

    if start:
        stmt = stmt.where(AlertEvent.created_at >= start)
    if end:
        stmt = stmt.where(AlertEvent.created_at <= end)

    stmt = stmt.order_by(desc(AlertEvent.created_at), desc(AlertEvent.id)).limit(limit).offset(offset)
    res = await db.execute(stmt)
    return [AlertEventOut.model_validate(row) for row in res.scalars().all()]


@router.get("/counts")
async def get_alert_counts(
    device_id: Optional[str] = Query(default=None),
    _: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> dict:
    base = select(func.count(AlertEvent.id))
    if device_id:
        base = base.where(AlertEvent.device_id == device_id)

    active_total = (await db.execute(base.where(AlertEvent.resolved.is_(False)))).scalar_one()
    critical_active = (
        await db.execute(
            base.where(AlertEvent.resolved.is_(False), AlertEvent.severity == "CRITICAL")
        )
    ).scalar_one()
    unacked = (
        await db.execute(
            base.where(AlertEvent.resolved.is_(False), AlertEvent.acknowledged.is_(False))
        )
    ).scalar_one()

    return {
        "active": int(active_total or 0),
        "critical_active": int(critical_active or 0),
        "unacknowledged": int(unacked or 0),
    }


@router.post("/{alert_id}/acknowledge", response_model=AlertEventOut)
async def acknowledge_alert(
    alert_id: int,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> AlertEventOut:
    res = await db.execute(select(AlertEvent).where(AlertEvent.id == alert_id))
    alert = res.scalar_one_or_none()
    if not alert:
        raise HTTPException(status_code=404, detail="Alert event not found.")

    alert.acknowledged = True
    alert.acknowledged_by = current_user.id
    alert.acknowledged_at = datetime.now(timezone.utc)
    await db.commit()
    await db.refresh(alert)

    out = AlertEventOut.model_validate(alert)
    await ws_manager.broadcast("alert_updated", out.model_dump(mode="json"))
    return out


@router.post("/{alert_id}/resolve", response_model=AlertEventOut)
async def resolve_alert(
    alert_id: int,
    payload: AlertResolveRequest = AlertResolveRequest(),
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> AlertEventOut:
    res = await db.execute(select(AlertEvent).where(AlertEvent.id == alert_id))
    alert = res.scalar_one_or_none()
    if not alert:
        raise HTTPException(status_code=404, detail="Alert event not found.")

    now = datetime.now(timezone.utc)
    if not alert.acknowledged:
        alert.acknowledged = True
        alert.acknowledged_by = current_user.id
        alert.acknowledged_at = now
    alert.resolved = True
    alert.resolved_by = current_user.id
    alert.resolved_at = now
    alert.resolution_note = payload.resolution_note or "Resolved by operator."
    await db.commit()
    await db.refresh(alert)

    out = AlertEventOut.model_validate(alert)
    await ws_manager.broadcast("alert_updated", out.model_dump(mode="json"))
    return out
