from functools import lru_cache
from pathlib import Path
from typing import List

from pydantic_settings import BaseSettings, SettingsConfigDict

ROOT_ENV = Path(__file__).resolve().parents[2] / ".env"


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=str(ROOT_ENV) if ROOT_ENV.exists() else ".env",
        env_file_encoding="utf-8",
        extra="ignore",
    )

    APP_NAME: str = "SAFEGUARD SENTINEL-X"
    APP_VERSION: str = "1.0.0"

    DATABASE_URL: str = (
        "postgresql+asyncpg://safeguard_user:SentinelPostgres2026!@127.0.0.1:5432/safeguard_sentinel"
    )

    BACKEND_HOST: str = "0.0.0.0"
    BACKEND_PORT: int = 8000
    CORS_ORIGINS: str = "http://localhost:5173,http://localhost:3000,http://127.0.0.1:5173"

    JWT_SECRET_KEY: str = "change-me-in-env"
    JWT_ALGORITHM: str = "HS256"
    JWT_EXPIRE_MINUTES: int = 720

    ADMIN_USERNAME: str = "admin"
    ADMIN_EMAIL: str = "admin@safeguard-sentinel.io"
    ADMIN_PASSWORD: str = "SentinelX@2026!"

    MQTT_BROKER_HOST: str = "127.0.0.1"
    MQTT_BROKER_PORT: int = 1883
    MQTT_USE_TLS: bool = False
    MQTT_TLS_CA_CERT: str = ""
    MQTT_BACKEND_USERNAME: str = "backend_service"
    MQTT_BACKEND_PASSWORD: str = "SentinelBackendMqtt2026!"
    MQTT_TOPIC_PREFIX: str = "safeguard"
    MQTT_ENABLED: bool = True

    DEVICE_OFFLINE_TIMEOUT_SECONDS: int = 30
    DEFAULT_GAS_THRESHOLD: int = 1800
    DEFAULT_GAS_HYSTERESIS: int = 150
    DEFAULT_TEMP_THRESHOLD: float = 45.0
    DEFAULT_TEMP_HYSTERESIS: float = 3.0

    @property
    def cors_origin_list(self) -> List[str]:
        return [o.strip() for o in self.CORS_ORIGINS.split(",") if o.strip()]


@lru_cache
def get_settings() -> Settings:
    return Settings()
