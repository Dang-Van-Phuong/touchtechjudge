from __future__ import annotations

import io
from typing import Any

from fastapi import APIRouter, Depends, HTTPException, Request
from fastapi.responses import StreamingResponse
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import get_client_ip, require_teacher
from app.core.audit import write_audit_log
from app.database import get_db
from app.models import Contest, User
from app.services.reports import build_contest_report, export_report_excel, export_report_pdf

router = APIRouter(prefix="/api/contests/{contest_id}/reports", tags=["Báo cáo & Thống kê"])


@router.get("")
async def get_contest_report(
    contest_id: str,
    _user: User = Depends(require_teacher),
    db: AsyncSession = Depends(get_db),
) -> dict[str, Any]:
    contest = (await db.execute(select(Contest).where(Contest.id == contest_id))).scalar_one_or_none()
    if not contest:
        raise HTTPException(status_code=404, detail="Không tìm thấy kỳ thi.")
    return await build_contest_report(db, contest)


@router.get("/export/{fmt}")
async def export_contest_report(
    contest_id: str,
    fmt: str,
    request: Request,
    user: User = Depends(require_teacher),
    db: AsyncSession = Depends(get_db),
) -> StreamingResponse:
    contest = (await db.execute(select(Contest).where(Contest.id == contest_id))).scalar_one_or_none()
    if not contest:
        raise HTTPException(status_code=404, detail="Không tìm thấy kỳ thi.")

    report = await build_contest_report(db, contest)
    await write_audit_log(
        db, user=user, contest_id=contest.id, action=f"report.export_{fmt}", resource_type="contest", resource_id=contest.id,
        message=f"Xuất báo cáo tổng hợp kỳ thi '{contest.name}' định dạng {fmt.upper()}.",
        ip_address=get_client_ip(request),
    )
    await db.commit()

    if fmt == "excel":
        data = export_report_excel(report)
        return StreamingResponse(
            io.BytesIO(data),
            media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
            headers={"Content-Disposition": f'attachment; filename="BaoCao_{contest.code}.xlsx"'},
        )
    if fmt == "pdf":
        data = export_report_pdf(report)
        return StreamingResponse(
            io.BytesIO(data),
            media_type="application/pdf",
            headers={"Content-Disposition": f'attachment; filename="BienBan_{contest.code}.pdf"'},
        )
    raise HTTPException(status_code=400, detail="Định dạng báo cáo không hỗ trợ (chọn excel hoặc pdf).")
