from __future__ import annotations

from typing import Any

from fastapi import APIRouter, Depends, Query
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import require_teacher
from app.database import get_db
from app.models import AuditLog, User

router = APIRouter(prefix="/api/logs", tags=["Nhật ký Hệ thống"])


@router.get("")
async def list_audit_logs(
    contest_id: str | None = Query(default=None),
    severity: str | None = Query(default=None),
    action: str | None = Query(default=None),
    search: str = Query(default=""),
    limit: int = Query(default=100, ge=1, le=500),
    offset: int = Query(default=0, ge=0),
    _user: User = Depends(require_teacher),
    db: AsyncSession = Depends(get_db),
) -> dict[str, Any]:
    q = select(AuditLog)
    if contest_id:
        q = q.where((AuditLog.contest_id == contest_id) | (AuditLog.contest_id.is_(None)))
    if severity:
        q = q.where(AuditLog.severity == severity)
    if action:
        q = q.where(AuditLog.action.ilike(f"%{action}%"))

    rows = list((await db.execute(q.order_by(AuditLog.created_at.desc()))).scalars().all())
    if search.strip():
        s = search.strip().lower()
        rows = [
            r for r in rows
            if s in r.message.lower() or s in r.username.lower() or s in r.action.lower()
        ]

    total = len(rows)
    page = rows[offset : offset + limit]
    return {
        "total": total,
        "items": [
            {
                "id": r.id,
                "username": r.username,
                "role": r.role,
                "contest_id": r.contest_id,
                "action": r.action,
                "resource_type": r.resource_type,
                "resource_id": r.resource_id,
                "message": r.message,
                "detail_json": r.detail_json,
                "ip_address": r.ip_address,
                "severity": r.severity,
                "created_at": r.created_at.isoformat(),
            }
            for r in page
        ],
    }
