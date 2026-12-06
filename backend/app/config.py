from typing import Literal

from pydantic import AliasChoices, Field
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=".env", env_file_encoding="utf-8")

    # 优先读平台注入的 PGDATABASE_URL（Coze 平台数据库），其次 DATABASE_URL，最后本地 SQLite
    database_url: str = Field(
        default="sqlite:///./experiment.db",
        validation_alias=AliasChoices("PGDATABASE_URL", "DATABASE_URL"),
    )
    deepseek_api_key: str = ""
    deepseek_model: str = "deepseek-chat"
    deepseek_base_url: str = "https://api.deepseek.com"
    deepseek_timeout_seconds: float = 60.0
    deepseek_disable_thinking: bool = True
    admin_password: str = "anger-admin-2025"
    cors_origins: str = "http://localhost:5173"

    @property
    def cors_origin_list(self) -> list[str]:
        return [origin.strip() for origin in self.cors_origins.split(",") if origin.strip()]


settings = Settings()
