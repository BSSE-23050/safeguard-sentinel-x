import csv
from datetime import datetime, timedelta, timezone
import io
from typing import Literal, Optional

from fastapi import APIRouter, Depends, Query
from fastapi.responses import Response, StreamingResponse
from fpdf import FPDF
from sqlalchemy import desc, func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.auth import get_current_user
from app.database import get_db
from app.models import AlertEvent, SensorReading, User
from app.schemas import ReportSummaryOut

router = APIRouter(prefix="/api/reports", tags=["Reports & Exports"])

PERIOD_DELTAS = {
    "daily": timedelta(days=1),
    "weekly": timedelta(days=7),
    "monthly": timedelta(days=30),
}


def _resolve_range(
    period: str, start: Optional[datetime], end: Optional[datetime]
) -> tuple[datetime, datetime]:
    now = datetime.now(timezone.utc)
    end_dt = end or now
    start_dt = start or (end_dt - PERIOD_DELTAS.get(period, timedelta(days=1)))
    return start_dt, end_dt


async def _compute_report_summary(
    db: AsyncSession, device_id: str, period: str, start_dt: datetime, end_dt: datetime
) -> ReportSummaryOut:
    agg_res = await db.execute(
        select(
            func.count(SensorReading.id),
            func.avg(SensorReading.gas_raw),
            func.max(SensorReading.gas_raw),
            func.avg(SensorReading.temperature),
            func.max(SensorReading.temperature),
            func.min(SensorReading.temperature),
            func.avg(SensorReading.humidity),
        ).where(
            SensorReading.device_id == device_id,
            SensorReading.recorded_at >= start_dt,
            SensorReading.recorded_at <= end_dt,
        )
    )
    total_readings, avg_gas, max_gas, avg_t, max_t, min_t, avg_h = agg_res.one()

    flame_count = (
        await db.execute(
            select(func.count(SensorReading.id)).where(
                SensorReading.device_id == device_id,
                SensorReading.recorded_at >= start_dt,
                SensorReading.recorded_at <= end_dt,
                SensorReading.flame_detected.is_(True),
            )
        )
    ).scalar_one() or 0

    safe_count = (
        await db.execute(
            select(func.count(SensorReading.id)).where(
                SensorReading.device_id == device_id,
                SensorReading.recorded_at >= start_dt,
                SensorReading.recorded_at <= end_dt,
                SensorReading.hazard_status == "SAFE",
            )
        )
    ).scalar_one() or 0

    alerts_res = await db.execute(
        select(AlertEvent).where(
            AlertEvent.device_id == device_id,
            AlertEvent.created_at >= start_dt,
            AlertEvent.created_at <= end_dt,
        )
    )
    alerts = alerts_res.scalars().all()
    total_alerts = len(alerts)
    critical_alerts = sum(1 for a in alerts if a.severity == "CRITICAL")
    warning_alerts = sum(1 for a in alerts if a.severity == "WARNING")
    acknowledged_alerts = sum(1 for a in alerts if a.acknowledged)
    resolved_alerts = sum(1 for a in alerts if a.resolved)

    total_r = int(total_readings or 0)
    health_pct = round((safe_count / total_r) * 100.0, 1) if total_r > 0 else 100.0

    return ReportSummaryOut(
        period=period,
        start_time=start_dt,
        end_time=end_dt,
        device_id=device_id,
        total_readings=total_r,
        total_alerts=total_alerts,
        critical_alerts=critical_alerts,
        warning_alerts=warning_alerts,
        acknowledged_alerts=acknowledged_alerts,
        resolved_alerts=resolved_alerts,
        avg_gas_raw=round(float(avg_gas), 1) if avg_gas is not None else None,
        max_gas_raw=int(max_gas) if max_gas is not None else None,
        avg_temperature=round(float(avg_t), 2) if avg_t is not None else None,
        max_temperature=round(float(max_t), 2) if max_t is not None else None,
        min_temperature=round(float(min_t), 2) if min_t is not None else None,
        avg_humidity=round(float(avg_h), 2) if avg_h is not None else None,
        flame_detections=int(flame_count),
        uptime_health_pct=health_pct,
    )


@router.get("/summary", response_model=ReportSummaryOut)
async def get_report_summary(
    period: Literal["daily", "weekly", "monthly"] = Query(default="daily"),
    device_id: str = Query(default="device01"),
    start: Optional[datetime] = Query(default=None),
    end: Optional[datetime] = Query(default=None),
    _: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> ReportSummaryOut:
    start_dt, end_dt = _resolve_range(period, start, end)
    return await _compute_report_summary(db, device_id, period, start_dt, end_dt)


@router.get("/export/csv")
async def export_readings_csv(
    device_id: str = Query(default="device01"),
    start: Optional[datetime] = Query(default=None),
    end: Optional[datetime] = Query(default=None),
    limit: int = Query(default=5000, ge=1, le=50000),
    _: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> StreamingResponse:
    start_dt, end_dt = _resolve_range("weekly", start, end)
    res = await db.execute(
        select(SensorReading)
        .where(
            SensorReading.device_id == device_id,
            SensorReading.recorded_at >= start_dt,
            SensorReading.recorded_at <= end_dt,
        )
        .order_by(desc(SensorReading.recorded_at))
        .limit(limit)
    )
    rows = res.scalars().all()

    buf = io.StringIO()
    writer = csv.writer(buf)
    writer.writerow(
        [
            "ID",
            "Device ID",
            "Recorded At (UTC)",
            "Gas Raw (ADC)",
            "Gas Level",
            "Flame Detected",
            "Temperature (C)",
            "Humidity (%)",
            "Hazard Status",
            "Data Source",
        ]
    )
    for r in rows:
        writer.writerow(
            [
                r.id,
                r.device_id,
                r.recorded_at.isoformat(),
                r.gas_raw,
                r.gas_level,
                r.flame_detected,
                r.temperature if r.temperature is not None else "",
                r.humidity if r.humidity is not None else "",
                r.hazard_status,
                r.data_source,
            ]
        )

    buf.seek(0)
    filename = f"safeguard_{device_id}_telemetry_{datetime.now(timezone.utc).strftime('%Y%m%d_%H%M%S')}.csv"
    return StreamingResponse(
        iter([buf.getvalue()]),
        media_type="text/csv",
        headers={"Content-Disposition": f'attachment; filename="{filename}"'},
    )


@router.get("/export/alerts-csv")
async def export_alerts_csv(
    device_id: str = Query(default="device01"),
    start: Optional[datetime] = Query(default=None),
    end: Optional[datetime] = Query(default=None),
    _: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> StreamingResponse:
    start_dt, end_dt = _resolve_range("monthly", start, end)
    res = await db.execute(
        select(AlertEvent)
        .where(
            AlertEvent.device_id == device_id,
            AlertEvent.created_at >= start_dt,
            AlertEvent.created_at <= end_dt,
        )
        .order_by(desc(AlertEvent.created_at))
    )
    rows = res.scalars().all()

    buf = io.StringIO()
    writer = csv.writer(buf)
    writer.writerow(
        [
            "Alert UID",
            "Device ID",
            "Created At (UTC)",
            "Alert Type",
            "Severity",
            "Triggered Value",
            "Threshold",
            "Acknowledged",
            "Resolved",
            "Data Source",
            "Description",
        ]
    )
    for a in rows:
        writer.writerow(
            [
                a.alert_uid,
                a.device_id,
                a.created_at.isoformat(),
                a.alert_type,
                a.severity,
                a.triggered_value or "",
                a.threshold_value or "",
                a.acknowledged,
                a.resolved,
                a.data_source,
                a.description,
            ]
        )

    buf.seek(0)
    filename = f"safeguard_{device_id}_alerts_{datetime.now(timezone.utc).strftime('%Y%m%d_%H%M%S')}.csv"
    return StreamingResponse(
        iter([buf.getvalue()]),
        media_type="text/csv",
        headers={"Content-Disposition": f'attachment; filename="{filename}"'},
    )


@router.get("/export/pdf")
async def export_pdf_report(
    period: Literal["daily", "weekly", "monthly"] = Query(default="daily"),
    device_id: str = Query(default="device01"),
    start: Optional[datetime] = Query(default=None),
    end: Optional[datetime] = Query(default=None),
    _: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> Response:
    start_dt, end_dt = _resolve_range(period, start, end)
    summary = await _compute_report_summary(db, device_id, period, start_dt, end_dt)

    alerts_res = await db.execute(
        select(AlertEvent)
        .where(
            AlertEvent.device_id == device_id,
            AlertEvent.created_at >= start_dt,
            AlertEvent.created_at <= end_dt,
        )
        .order_by(desc(AlertEvent.created_at))
        .limit(25)
    )
    recent_alerts = alerts_res.scalars().all()

    pdf = FPDF()
    pdf.set_auto_page_break(auto=True, margin=15)
    pdf.add_page()

    # Header banner
    pdf.set_fill_color(15, 23, 42)
    pdf.rect(0, 0, 210, 34, style="F")
    pdf.set_text_color(248, 250, 252)
    pdf.set_font("Helvetica", "B", 18)
    pdf.set_xy(12, 8)
    pdf.cell(0, 9, "SAFEGUARD SENTINEL-X", new_x="LMARGIN", new_y="NEXT")
    pdf.set_font("Helvetica", "", 10)
    pdf.set_xy(12, 18)
    pdf.cell(
        0,
        6,
        f"Environmental Safety & Hazard Audit Report ({period.upper()}) | Device: {device_id}",
        new_x="LMARGIN",
        new_y="NEXT",
    )

    pdf.set_text_color(30, 41, 59)
    pdf.set_xy(12, 40)
    pdf.set_font("Helvetica", "", 9)
    pdf.cell(
        0,
        6,
        f"Reporting Window (UTC): {start_dt.strftime('%Y-%m-%d %H:%M')} to {end_dt.strftime('%Y-%m-%d %H:%M')}",
        new_x="LMARGIN",
        new_y="NEXT",
    )
    pdf.cell(
        0,
        6,
        f"Generated At (UTC): {datetime.now(timezone.utc).strftime('%Y-%m-%d %H:%M:%S')}",
        new_x="LMARGIN",
        new_y="NEXT",
    )

    pdf.ln(4)
    pdf.set_font("Helvetica", "B", 12)
    pdf.cell(0, 8, "1. Executive Telemetry Summary", new_x="LMARGIN", new_y="NEXT")
    pdf.set_font("Helvetica", "", 10)

    metrics = [
        ("Total Sensor Samples", str(summary.total_readings)),
        ("Safe Condition Rate", f"{summary.uptime_health_pct}%"),
        ("Gas / Smoke ADC (Avg / Max)", f"{summary.avg_gas_raw or 'N/A'} / {summary.max_gas_raw or 'N/A'} ADC"),
        (
            "Temperature (Min / Avg / Max)",
            f"{summary.min_temperature or 'N/A'} / {summary.avg_temperature or 'N/A'} / {summary.max_temperature or 'N/A'} C",
        ),
        ("Average Humidity", f"{summary.avg_humidity or 'N/A'} %"),
        ("Flame Detections", str(summary.flame_detections)),
        ("Total Alert Events", f"{summary.total_alerts} (Critical: {summary.critical_alerts}, Warning: {summary.warning_alerts})"),
        ("Resolved / Acknowledged", f"{summary.resolved_alerts} resolved / {summary.acknowledged_alerts} acknowledged"),
    ]

    for label, val in metrics:
        pdf.set_font("Helvetica", "B", 9.5)
        pdf.cell(72, 7, label, border=1)
        pdf.set_font("Helvetica", "", 9.5)
        pdf.cell(112, 7, val, border=1, new_x="LMARGIN", new_y="NEXT")

    pdf.ln(6)
    pdf.set_font("Helvetica", "B", 12)
    pdf.cell(0, 8, "2. Recent Alert & Hazard Events (Up to 25)", new_x="LMARGIN", new_y="NEXT")

    if not recent_alerts:
        pdf.set_font("Helvetica", "I", 10)
        pdf.cell(0, 7, "No alert events recorded during this reporting window.", new_x="LMARGIN", new_y="NEXT")
    else:
        pdf.set_font("Helvetica", "B", 8.5)
        pdf.set_fill_color(241, 245, 249)
        pdf.cell(36, 7, "Timestamp (UTC)", border=1, fill=True)
        pdf.cell(48, 7, "Alert Type", border=1, fill=True)
        pdf.cell(22, 7, "Severity", border=1, fill=True)
        pdf.cell(28, 7, "Value", border=1, fill=True)
        pdf.cell(50, 7, "Status", border=1, fill=True, new_x="LMARGIN", new_y="NEXT")

        pdf.set_font("Helvetica", "", 8)
        for a in recent_alerts:
            status_txt = "Resolved" if a.resolved else ("Acknowledged" if a.acknowledged else "Active")
            pdf.cell(36, 6.5, a.created_at.strftime("%Y-%m-%d %H:%M:%S"), border=1)
            pdf.cell(48, 6.5, a.alert_type[:26], border=1)
            pdf.cell(22, 6.5, a.severity, border=1)
            pdf.cell(28, 6.5, (a.triggered_value or "-")[:16], border=1)
            pdf.cell(50, 6.5, f"{status_txt} ({a.data_source})", border=1, new_x="LMARGIN", new_y="NEXT")

    pdf_bytes = bytes(pdf.output())
    filename = f"safeguard_{device_id}_{period}_report.pdf"
    return Response(
        content=pdf_bytes,
        media_type="application/pdf",
        headers={"Content-Disposition": f'attachment; filename="{filename}"'},
    )
