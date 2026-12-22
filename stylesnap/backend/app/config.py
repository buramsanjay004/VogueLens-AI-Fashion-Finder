"""Environment configuration loaded via pydantic-settings."""

from functools import lru_cache
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=".env",
        env_file_encoding="utf-8",
        extra="ignore",
    )

    host: str = "127.0.0.1"
    port: int = 8000
    allowed_origins: str = "chrome-extension://*,http://localhost:8000,http://127.0.0.1:8000"
    max_image_bytes: int = 8 * 1024 * 1024  # 8 MB hard limit

    # Vision APIs
    gemini_api_key: str = ""
    gemini_model: str = "gemini-3.5-flash"
    google_cloud_vision_api_key: str = ""

    # Product / Visual Search APIs
    serpapi_key: str = ""
    imgbb_api_key: str = ""

    default_vision_provider: str = "auto"
    default_search_provider: str = "auto"
    default_region: str = "in"
    default_currency: str = "INR"

    # Optional PostgreSQL URL (disabled when empty)
    database_url: str = ""

    @property
    def cors_origin_list(self) -> list[str]:
        return [origin.strip() for origin in self.allowed_origins.split(",") if origin.strip()]

    @property
    def has_gemini(self) -> bool:
        return bool(self.gemini_api_key.strip())

    @property
    def has_cloud_vision(self) -> bool:
        return bool(self.google_cloud_vision_api_key.strip())

    @property
    def has_serpapi(self) -> bool:
        return bool(self.serpapi_key.strip())

    @property
    def has_imgbb(self) -> bool:
        return bool(self.imgbb_api_key.strip())

    @property
    def has_database(self) -> bool:
        return bool(self.database_url.strip())


@lru_cache(maxsize=1)
def get_settings() -> Settings:
    return Settings()
