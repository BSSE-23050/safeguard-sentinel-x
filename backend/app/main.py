import asyncio
from contextlib import asynccontextmanager
from datetime import datetime, timedelta, timezone
import logging
from pathlib import Path
import uuid

from fastapi import FastAPI, Query, WebSocket, WebSocketDisconnect
from fastapi.middleware.cors import CORSMiddleware
from fastapi.staticfiles import StaticFiles
from sqlalchemy import select

from app.auth import decode_access_token
from app.config import get_settings
from app.database import AsyncSessionLocal, engine
from app.hazard_engine import hazard_engine
from app.models import AlertEvent, DeviceStatus, SystemSetting
from app.mqtt_service import mqtt_service
from app.routers import (
    alerts_router,
    auth_router,
    devices_router,
    reports_router,
    settings_router,
    telemetry_router,
)
from app.schemas import AlertEventOut, DeviceStatusOut
from app.seed import seed_initial_data
from app.ws_manager import ws_manager

logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s | %(levelname)s | %(name)s | %(message)s",
)
logger = logging.getLogger("safeguard.main")
settings = get_settings()


async def device_offline_watchdog() -> None:
    """
    Periodically verifies whether online devices have exceeded their heartbeat/telemetry
    timeout (in case a clean LWT offline message was not received).
    """
    while True:
        try:
            await asyncio.sleep(5)
            now = datetime.now(timezone.utc)
            async with AsyncSessionLocal() as db:
                res = await db.execute(select(DeviceStatus).where(DeviceStatus.is_online.is_(True)))
                online_statuses = res.scalars().all()
                for st in online_statuses:
                    res_set = await db.execute(
                        select(SystemSetting).where(SystemSetting.device_id == st.device_id)
                    )
                    dev_set = res_set.scalar_one_or_none()
                    timeout_sec = (
                        dev_set.offline_timeout_sec
                        if dev_set
                        else settings.DEVICE_OFFLINE_TIMEOUT_SECONDS
                    )
                    last_seen = st.last_message_at or st.last_heartbeat or st.updated_at
                    if last_seen and (now - last_seen) > timedelta(seconds=timeout_sec):
                        st.is_online = False
                        st.mqtt_connected = False
                        st.availability = "offline"
                        st.data_source = "offline"
                        st.hazard_status = "DEVICE_OFFLINE"
                        hazard_engine.reset_device(st.device_id)

                        alert = AlertEvent(
                            alert_uid=str(uuid.uuid4()),
                            device_id=st.device_id,
                            alert_type="DEVICE_OFFLINE",
                            severity="WARNING",
                            description=(
                                f"No telemetry or heartbeat received from {st.device_id} "
                                f"for over {timeout_sec}s."
                            ),
                            triggered_value="TIMEOUT",
                            threshold_value=f"{timeout_sec}s",
                            data_source="hardware",
                            created_at=now,
                        )
                        db.add(alert)
                        await db.commit()
                        await db.refresh(st)
                        await db.refresh(alert)

                        await ws_manager.broadcast(
                            "device_status",
                            DeviceStatusOut.model_validate(st).model_dump(mode="json"),
                        )
                        await ws_manager.broadcast(
                            "alert", AlertEventOut.model_validate(alert).model_dump(mode="json")
                        )
                        logger.warning("Watchdog marked device %s OFFLINE", st.device_id)
        except asyncio.CancelledError:
            break
        except Exception as exc:
            logger.exception("Offline watchdog error: %s", exc)


@asynccontextmanager
async def lifespan(app: FastAPI):
    async with AsyncSessionLocal() as db:
        await seed_initial_data(db)

    loop = asyncio.get_running_loop()
    mqtt_service.start(loop)
    watchdog_task = asyncio.create_task(device_offline_watchdog())
    yield
    watchdog_task.cancel()
    try:
        await watchdog_task
    except asyncio.CancelledError:
        pass
    mqtt_service.stop()
    await engine.dispose()


app = FastAPI(
    title="SAFEGUARD SENTINEL-X API",
    version=settings.APP_VERSION,
    description="IoT-Enabled Multi-Sensor Safety and Hazard Detection Platform API",
    lifespan=lifespan,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=[
        *settings.cors_origin_list,
        "capacitor://localhost",
        "ionic://localhost",
        "https://localhost",
        "http://localhost",
    ],
    allow_origin_regex=r"^https?://(localhost|127\.0\.0\.1|192\.168\.\d+\.\d+|10\.\d+\.\d+\.\d+|172\.(1[6-9]|2\d|3[0-1])\.\d+\.\d+)(:\d+)?$",
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

app.include_router(auth_router.router)
app.include_router(telemetry_router.router)
app.include_router(alerts_router.router)
app.include_router(devices_router.router)
app.include_router(settings_router.router)
app.include_router(reports_router.router)

MOBILE_DIST = Path(__file__).resolve().parents[2] / "mobile" / "dist"
if MOBILE_DIST.exists():
    app.mount("/mobile", StaticFiles(directory=str(MOBILE_DIST), html=True), name="mobile_app")


@app.get("/api/health", tags=["Health"])
async def health_check() -> dict:
    return {
        "status": "ok",
        "service": settings.APP_NAME,
        "version": settings.APP_VERSION,
        "mqtt_connected": mqtt_service.connected,
        "ws_clients": ws_manager.active_count,
    }


@app.websocket("/ws/live")
async def websocket_live(websocket: WebSocket, token: str = Query(default="")) -> None:
    if not token:
        await websocket.close(code=4001, reason="Authentication token required")
        return
    try:
        decode_access_token(token)
    except Exception:
        await websocket.close(code=4001, reason="Invalid or expired token")
        return

    await ws_manager.connect(websocket)
    try:
        while True:
            # Keep connection alive and handle client pings
            msg = await websocket.receive_text()
            if msg == "ping":
                await websocket.send_text('{"type":"pong"}')
    except WebSocketDisconnect:
        await ws_manager.disconnect(websocket)
    except Exception:
        await ws_manager.disconnect(websocket)
