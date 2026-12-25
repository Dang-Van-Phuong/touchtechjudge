from __future__ import annotations

import io
from typing import Any

from fastapi import APIRouter, Depends, HTTPException, Query, Request
from fastapi.responses import StreamingResponse
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import get_client_ip, get_current_user, require_contest_admin, require_teacher
from app.core.audit import write_audit_log
from app.database import get_db
from app.models import Contest, User
from app.services.scoreboard import (
    build_scoreboard,
    export_scoreboard_csv,
    export_scoreboard_excel,
    export_scoreboard_pdf,
)

router = APIRouter(prefix="/api/contests/{contest_id}/scoreboard", tags=["Bảng điểm"])


@router.get("")
async def get_scoreboard(
    contest_id: str,
    search: str = Query(default=""),
    school: str = Query(default=""),
    class_name: str = Query(default=""),
    organization: str = Query(default=""),
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> dict[str, Any]:
    contest = (await db.execute(select(Contest).where(Contest.id == contest_id))).scalar_one_or_none()
    if not contest:
        raise HTTPException(status_code=404, detail="Không tìm thấy kỳ thi.")

    if user.role == "contestant":
        vis = contest.contestant_visibility or {}
        if not contest.is_published and not vis.get("show_scoreboard", False):
            raise HTTPException(
                status_code=403, detail="Bảng điểm kỳ thi này chưa được công bố cho thí sinh."
            )

    return await build_scoreboard(
        db, contest, search=search, school=school, class_name=class_name, organization=organization
    )


@router.post("/publish")
async def publish_scoreboard(
    contest_id: str,
    published: bool,
    request: Request,
    user: User = Depends(require_contest_admin),
    db: AsyncSession = Depends(get_db),
) -> dict[str, Any]:
    contest = (await db.execute(select(Contest).where(Contest.id == contest_id))).scalar_one_or_none()
    if not contest:
        raise HTTPException(status_code=404, detail="Không tìm thấy kỳ thi.")
    contest.is_published = published
    await write_audit_log(
        db, user=user, contest_id=contest.id, action="scoreboard.publish" if published else "scoreboard.unpublish",
        resource_type="contest", resource_id=contest.id,
        message=f"{'Công bố' if published else 'Ẩn'} bảng điểm kỳ thi '{contest.name}'.",
        ip_address=get_client_ip(request),
    )
    await db.commit()
    return {"is_published": contest.is_published}


@router.get("/export/{fmt}")
async def export_scoreboard(
    contest_id: str,
    fmt: str,
    request: Request,
    user: User = Depends(require_teacher),
    db: AsyncSession = Depends(get_db),
) -> StreamingResponse:
    contest = (await db.execute(select(Contest).where(Contest.id == contest_id))).scalar_one_or_none()
    if not contest:
        raise HTTPException(status_code=404, detail="Không tìm thấy kỳ thi.")

    sb = await build_scoreboard(db, contest)
    await write_audit_log(
        db, user=user, contest_id=contest.id, action=f"scoreboard.export_{fmt}", resource_type="contest", resource_id=contest.id,
        message=f"Xuất bảng điểm kỳ thi '{contest.name}' định dạng {fmt.upper()}.",
        ip_address=get_client_ip(request),
    )
    await db.commit()

    if fmt == "csv":
        data = export_scoreboard_csv(sb)
        return StreamingResponse(
            io.BytesIO(data),
            media_type="text/csv; charset=utf-8",
            headers={"Content-Disposition": f'attachment; filename="BangDiem_{contest.code}.csv"'},
        )
    if fmt == "excel":
        data = export_scoreboard_excel(sb)
        return StreamingResponse(
            io.BytesIO(data),
            media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
            headers={"Content-Disposition": f'attachment; filename="BangDiem_{contest.code}.xlsx"'},
        )
    if fmt == "pdf":
        data = export_scoreboard_pdf(sb)
        return StreamingResponse(
            io.BytesIO(data),
            media_type="application/pdf",
            headers={"Content-Disposition": f'attachment; filename="BangDiem_{contest.code}.pdf"'},
        )
    raise HTTPException(status_code=400, detail="Định dạng xuất không hỗ trợ (chọn csv, excel hoặc pdf).")
