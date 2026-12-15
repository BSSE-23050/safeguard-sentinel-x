from collections import defaultdict
from datetime import datetime, timedelta, timezone
from typing import Optional

from fastapi import APIRouter, Depends, Query
from sqlalchemy import desc, func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.auth import get_current_user
from app.database import get_db
from app.models import AlertEvent, SensorReading, User
from app.schemas import AnalyticsStatsOut, SensorReadingOut

router = APIRouter(prefix="/api/telemetry", tags=["Telemetry & Analytics"])

WINDOW_DELTAS = {
    "15m": timedelta(minutes=15),
    "1h": timedelta(hours=1),
    "24h": timedelta(hours=24),
    "7d": timedelta(days=7),
}


@router.get("/latest", response_model=Optional[SensorReadingOut])
async def get_latest_reading(
    device_id: str = Query(default="device01"),
    _: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> Optional[SensorReadingOut]:
    res = await db.execute(
        select(SensorReading)
        .where(SensorReading.device_id == device_id)
        .order_by(desc(SensorReading.recorded_at), desc(SensorReading.id))
        .limit(1)
    )
    row = res.scalar_one_or_none()
    return SensorReadingOut.model_validate(row) if row else None


@router.get("/history", response_model=list[SensorReadingOut])
async def get_reading_history(
    device_id: str = Query(default="device01"),
    window: Optional[str] = Query(default="1h"),
    start: Optional[datetime] = Query(default=None),
    end: Optional[datetime] = Query(default=None),
    limit: int = Query(default=500, ge=1, le=5000),
    _: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> list[SensorReadingOut]:
    now = datetime.now(timezone.utc)
    if start is None and window in WINDOW_DELTAS:
        start = now - WINDOW_DELTAS[window]
    if end is None:
        end = now

    stmt = select(SensorReading).where(SensorReading.device_id == device_id)
    if start is not None:
        stmt = stmt.where(SensorReading.recorded_at >= start)
    if end is not None:
        stmt = stmt.where(SensorReading.recorded_at <= end)

    stmt = stmt.order_by(desc(SensorReading.recorded_at), desc(SensorReading.id)).limit(limit)
    res = await db.execute(stmt)
    rows = list(reversed(res.scalars().all()))
    return [SensorReadingOut.model_validate(r) for r in rows]


@router.get("/analytics", response_model=AnalyticsStatsOut)
async def get_analytics(
    device_id: str = Query(default="device01"),
    start: Optional[datetime] = Query(default=None),
    end: Optional[datetime] = Query(default=None),
    days: int = Query(default=7, ge=1, le=90),
    _: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> AnalyticsStatsOut:
    now = datetime.now(timezone.utc)
    start_dt = start or (now - timedelta(days=days))
    end_dt = end or now

    agg_res = await db.execute(
        select(
            func.count(SensorReading.id),
            func.min(SensorReading.gas_raw),
            func.max(SensorReading.gas_raw),
            func.avg(SensorReading.gas_raw),
            func.min(SensorReading.temperature),
            func.max(SensorReading.temperature),
            func.avg(SensorReading.temperature),
            func.min(SensorReading.humidity),
            func.max(SensorReading.humidity),
            func.avg(SensorReading.humidity),
        ).where(
            SensorReading.device_id == device_id,
            SensorReading.recorded_at >= start_dt,
            SensorReading.recorded_at <= end_dt,
        )
    )
    (
        total_readings,
        gas_min,
        gas_max,
        gas_avg,
        temp_min,
        temp_max,
        temp_avg,
        hum_min,
        hum_max,
        hum_avg,
    ) = agg_res.one()

    flame_count_res = await db.execute(
        select(func.count(SensorReading.id)).where(
            SensorReading.device_id == device_id,
            SensorReading.recorded_at >= start_dt,
            SensorReading.recorded_at <= end_dt,
            SensorReading.flame_detected.is_(True),
        )
    )
    flame_events_count = flame_count_res.scalar_one() or 0

    hazard_res = await db.execute(
        select(SensorReading.hazard_status, func.count(SensorReading.id))
        .where(
            SensorReading.device_id == device_id,
            SensorReading.recorded_at >= start_dt,
            SensorReading.recorded_at <= end_dt,
        )
        .group_by(SensorReading.hazard_status)
    )
    hazard_distribution = {row[0]: int(row[1]) for row in hazard_res.all()}

    alert_sev_res = await db.execute(
        select(AlertEvent.severity, func.count(AlertEvent.id))
        .where(
            AlertEvent.device_id == device_id,
            AlertEvent.created_at >= start_dt,
            AlertEvent.created_at <= end_dt,
        )
        .group_by(AlertEvent.severity)
    )
    alert_severity_distribution = {row[0]: int(row[1]) for row in alert_sev_res.all()}

    readings_res = await db.execute(
        select(
            SensorReading.recorded_at,
            SensorReading.gas_raw,
            SensorReading.temperature,
            SensorReading.humidity,
            SensorReading.hazard_status,
        )
        .where(
            SensorReading.device_id == device_id,
            SensorReading.recorded_at >= start_dt,
            SensorReading.recorded_at <= end_dt,
        )
        .order_by(SensorReading.recorded_at.asc())
    )

    buckets: dict[str, dict] = defaultdict(
        lambda: {"gas": [], "temp": [], "hum": [], "hazards": 0, "count": 0}
    )
    for rec_at, g, t, h, hz in readings_res.all():
        day_key = rec_at.astimezone(timezone.utc).strftime("%Y-%m-%d")
        b = buckets[day_key]
        b["count"] += 1
        b["gas"].append(g)
        if t is not None:
            b["temp"].append(t)
        if h is not None:
            b["hum"].append(h)
        if hz != "SAFE":
            b["hazards"] += 1

    daily_breakdown = []
    for day_key in sorted(buckets.keys()):
        b = buckets[day_key]
        daily_breakdown.append(
            {
                "date": day_key,
                "readings": b["count"],
                "hazards": b["hazards"],
                "avg_gas": round(sum(b["gas"]) / len(b["gas"]), 1) if b["gas"] else None,
                "max_gas": max(b["gas"]) if b["gas"] else None,
                "avg_temp": round(sum(b["temp"]) / len(b["temp"]), 2) if b["temp"] else None,
                "max_temp": round(max(b["temp"]), 2) if b["temp"] else None,
                "avg_humidity": round(sum(b["hum"]) / len(b["hum"]), 2) if b["hum"] else None,
            }
        )

    return AnalyticsStatsOut(
        total_readings=int(total_readings or 0),
        gas_min=int(gas_min) if gas_min is not None else None,
        gas_max=int(gas_max) if gas_max is not None else None,
        gas_avg=round(float(gas_avg), 1) if gas_avg is not None else None,
        temp_min=round(float(temp_min), 2) if temp_min is not None else None,
        temp_max=round(float(temp_max), 2) if temp_max is not None else None,
        temp_avg=round(float(temp_avg), 2) if temp_avg is not None else None,
        humidity_min=round(float(hum_min), 2) if hum_min is not None else None,
        humidity_max=round(float(hum_max), 2) if hum_max is not None else None,
        humidity_avg=round(float(hum_avg), 2) if hum_avg is not None else None,
        flame_events_count=int(flame_events_count),
        hazard_distribution=hazard_distribution,
        alert_severity_distribution=alert_severity_distribution,
        daily_breakdown=daily_breakdown,
    )
