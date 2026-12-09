from pydantic import field_validator
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    # Database & Auth
    DATABASE_URL: str
    JWT_SECRET: str
    JWT_ALG: str = "HS256"
    JWT_EXPIRE_MINUTES: int = 720
    SMS_MASTER_PSK: str
    CORS_ORIGINS: str = "http://localhost:5173"
    LOG_LEVEL: str = "INFO"

    # DHIS2 Configuration (WHO Demo Server)
    DHIS2_URL: str = "https://dhis2.smrwho.org"
    DHIS2_USERNAME: str = "demo_en"
    DHIS2_PASSWORD: str = "Test@123"

    DHIS2_TRACKER_PROGRAM_UID: str = "rcjxtpRhxmv"
    DHIS2_TRACKER_ORG_UNIT_UID: str = "YSpnlhKsHy"

    model_config = SettingsConfigDict(env_file=".env", case_sensitive=False)

    @field_validator("DATABASE_URL", mode="before")
    @classmethod
    def _ensure_async_driver(cls, v: str) -> str:
        if isinstance(v, str) and v.startswith("postgresql://") and "+asyncpg" not in v:
            return v.replace("postgresql://", "postgresql+asyncpg://", 1)
        return v

    @property
    def cors_list(self) -> list[str]:
        return [o.strip() for o in self.CORS_ORIGINS.split(",") if o.strip()]


settings = Settings()  # type: ignore