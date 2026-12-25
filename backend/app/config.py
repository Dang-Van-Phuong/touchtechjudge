from __future__ import annotations

import os
from functools import lru_cache
from pathlib import Path
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=("/home/antigravity/touchtechjudge/.env", ".env"),
        env_file_encoding="utf-8",
        extra="ignore",
    )

    app_name: str = "TouchTechJudge"
    app_version: str = "1.0.0"

    database_url: str = "postgresql+asyncpg://ttj_user:ttj_secure_pass_2026@127.0.0.1:5432/touchtechjudge"
    redis_url: str = "redis://127.0.0.1:6379/0"
    storage_dir: str = "/home/antigravity/touchtechjudge/data/storage"

    jwt_secret_key: str = "touchtechjudge-dev-secret-change-in-production-2026"
    jwt_algorithm: str = "HS256"
    jwt_expire_minutes: int = 720

    super_admin_username: str = "admin"
    super_admin_password: str = "Admin@2026"
    super_admin_email: str = "admin@touchtech.vn"
    super_admin_name: str = "Quản trị viên hệ thống"

    sandbox_mode: str = "bwrap"  # bwrap | strict_rlimit
    worker_concurrency: int = 2
    cors_origins: str = "http://localhost:3000,http://127.0.0.1:3000"

    max_upload_size_mb: int = 256
    max_zip_files: int = 5000
    max_zip_uncompressed_bytes: int = 1024 * 1024 * 1024  # 1 GB
    max_zip_single_file_bytes: int = 128 * 1024 * 1024    # 128 MB
    max_zip_compression_ratio: int = 100

    compile_timeout_sec: int = 15
    compile_memory_mb: int = 1024
    max_output_bytes: int = 64 * 1024 * 1024  # 64 MB OLE limit

    @property
    def sync_database_url(self) -> str:
        return self.database_url.replace("+asyncpg", "")

    @property
    def storage_path(self) -> Path:
        p = Path(self.storage_dir)
        p.mkdir(parents=True, exist_ok=True)
        return p

    @property
    def cors_origin_list(self) -> list[str]:
        return [o.strip() for o in self.cors_origins.split(",") if o.strip()]


@lru_cache
def get_settings() -> Settings:
    return Settings()
