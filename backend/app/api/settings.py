from __future__ import annotations

import os
from typing import Any

from fastapi import APIRouter, Depends, HTTPException, Request
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import get_client_ip, get_current_user, require_contest_admin
from app.config import get_settings
from app.core.audit import write_audit_log
from app.database import get_db
from app.judge.languages import detect_compiler_version
from app.judge.sandbox import is_bwrap_available
from app.models import LanguageConfig, User
from app.schemas.common import LanguageConfigOut, LanguageConfigUpdate
from app.services.queue import get_queue_status

router = APIRouter(prefix="/api/settings", tags=["Cài đặt Hệ thống"])
settings = get_settings()


@router.get("/languages", response_model=list[LanguageConfigOut])
async def list_languages(
    _user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> list[LanguageConfigOut]:
    langs = (await db.execute(select(LanguageConfig).order_by(LanguageConfig.code))).scalars().all()
    out = []
    for lg in langs:
        item = LanguageConfigOut.model_validate(lg)
        item.detected_version = detect_compiler_version(lg.version_cmd)
        out.append(item)
    return out


@router.patch("/languages/{code}", response_model=LanguageConfigOut)
async def update_language(
    code: str,
    payload: LanguageConfigUpdate,
    request: Request,
    user: User = Depends(require_contest_admin),
    db: AsyncSession = Depends(get_db),
) -> LanguageConfigOut:
    lg = (await db.execute(select(LanguageConfig).where(LanguageConfig.code == code))).scalar_one_or_none()
    if not lg:
        raise HTTPException(status_code=404, detail="Không tìm thấy cấu hình ngôn ngữ.")

    data = payload.model_dump(exclude_unset=True)
    for k, v in data.items():
        setattr(lg, k, v)

    await write_audit_log(
        db, user=user, action="settings.language_update", resource_type="language", resource_id=lg.code,
        message=f"Cập nhật cấu hình trình biên dịch '{lg.name}' ({lg.code}).",
        detail_json=data, ip_address=get_client_ip(request),
    )
    await db.commit()
    item = LanguageConfigOut.model_validate(lg)
    item.detected_version = detect_compiler_version(lg.version_cmd)
    return item


@router.get("/system")
async def get_system_diagnostics(
    _user: User = Depends(get_current_user),
) -> dict[str, Any]:
    queue = await get_queue_status()
    return {
        "app_name": settings.app_name,
        "version": settings.app_version,
        "sandbox_mode": settings.sandbox_mode,
        "bwrap_available": is_bwrap_available(),
        "cpu_count": os.cpu_count() or 1,
        "compile_timeout_sec": settings.compile_timeout_sec,
        "compile_memory_mb": settings.compile_memory_mb,
        "max_output_mb": settings.max_output_bytes // (1024 * 1024),
        "max_upload_size_mb": settings.max_upload_size_mb,
        "queue": queue,
    }
