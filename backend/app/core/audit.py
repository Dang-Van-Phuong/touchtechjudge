from __future__ import annotations

from sqlalchemy.ext.asyncio import AsyncSession

from app.models.user import AuditLog, User


async def write_audit_log(
    db: AsyncSession,
    *,
    action: str,
    resource_type: str,
    message: str,
    user: User | None = None,
    contest_id: str | None = None,
    resource_id: str | None = None,
    detail_json: dict | None = None,
    ip_address: str | None = None,
    severity: str = "info",
) -> AuditLog:
    entry = AuditLog(
        user_id=user.id if user else None,
        username=user.username if user else "system",
        role=user.role if user else "system",
        contest_id=contest_id,
        action=action,
        resource_type=resource_type,
        resource_id=resource_id,
        message=message,
        detail_json=detail_json,
        ip_address=ip_address,
        severity=severity,
    )
    db.add(entry)
    await db.flush()
    return entry
