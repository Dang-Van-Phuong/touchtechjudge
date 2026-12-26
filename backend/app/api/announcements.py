from __future__ import annotations

from typing import Any

from fastapi import APIRouter, Depends, HTTPException, Query, Request, status
from pydantic import BaseModel, Field
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import get_client_ip, get_current_user, require_teacher
from app.core.audit import write_audit_log
from app.database import get_db
from app.models import Announcement, Contest, Contestant, Problem, Submission, User

router = APIRouter(prefix="/api/announcements", tags=["Trang chủ & Thông báo"])


class AnnouncementCreate(BaseModel):
    title: str = Field(min_length=2, max_length=240)
    content: str = ""
    is_pinned: bool = False


class AnnouncementUpdate(BaseModel):
    title: str | None = Field(default=None, min_length=2, max_length=240)
    content: str | None = None
    is_pinned: bool | None = None


@router.get("")
async def list_announcements(
    _user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> list[dict[str, Any]]:
    rows = (
        await db.execute(
            select(Announcement).order_by(Announcement.is_pinned.desc(), Announcement.created_at.desc())
        )
    ).scalars().all()
    return [
        {
            "id": r.id,
            "title": r.title,
            "content": r.content,
            "is_pinned": r.is_pinned,
            "author_name": r.author_name,
            "author_role": r.author_role,
            "created_at": r.created_at.isoformat(),
            "updated_at": r.updated_at.isoformat(),
        }
        for r in rows
    ]


@router.post("", status_code=status.HTTP_201_CREATED)
async def create_announcement(
    payload: AnnouncementCreate,
    request: Request,
    user: User = Depends(require_teacher),
    db: AsyncSession = Depends(get_db),
) -> dict[str, Any]:
    ann = Announcement(
        title=payload.title.strip(),
        content=payload.content.strip(),
        is_pinned=payload.is_pinned,
        author_id=user.id,
        author_name=user.full_name,
        author_role=user.role,
    )
    db.add(ann)
    await db.flush()
    await write_audit_log(
        db,
        user=user,
        action="announcement.create",
        resource_type="announcement",
        resource_id=ann.id,
        message=f"Đăng thông báo mới: '{ann.title}'" + (" (Đã ghim)" if ann.is_pinned else ""),
        ip_address=get_client_ip(request),
    )
    await db.commit()
    return {
        "id": ann.id,
        "title": ann.title,
        "content": ann.content,
        "is_pinned": ann.is_pinned,
        "author_name": ann.author_name,
        "author_role": ann.author_role,
        "created_at": ann.created_at.isoformat(),
        "updated_at": ann.updated_at.isoformat(),
    }


@router.patch("/{ann_id}")
async def update_announcement(
    ann_id: str,
    payload: AnnouncementUpdate,
    request: Request,
    user: User = Depends(require_teacher),
    db: AsyncSession = Depends(get_db),
) -> dict[str, Any]:
    ann = (await db.execute(select(Announcement).where(Announcement.id == ann_id))).scalar_one_or_none()
    if not ann:
        raise HTTPException(status_code=404, detail="Không tìm thấy thông báo.")
    data = payload.model_dump(exclude_unset=True)
    for k, v in data.items():
        setattr(ann, k, v.strip() if isinstance(v, str) else v)
    await write_audit_log(
        db,
        user=user,
        action="announcement.update",
        resource_type="announcement",
        resource_id=ann.id,
        message=f"Cập nhật thông báo '{ann.title}'.",
        ip_address=get_client_ip(request),
    )
    await db.commit()
    return {
        "id": ann.id,
        "title": ann.title,
        "content": ann.content,
        "is_pinned": ann.is_pinned,
        "author_name": ann.author_name,
        "author_role": ann.author_role,
        "created_at": ann.created_at.isoformat(),
        "updated_at": ann.updated_at.isoformat(),
    }


@router.delete("/{ann_id}")
async def delete_announcement(
    ann_id: str,
    request: Request,
    user: User = Depends(require_teacher),
    db: AsyncSession = Depends(get_db),
) -> dict[str, str]:
    ann = (await db.execute(select(Announcement).where(Announcement.id == ann_id))).scalar_one_or_none()
    if not ann:
        raise HTTPException(status_code=404, detail="Không tìm thấy thông báo.")
    title = ann.title
    await db.delete(ann)
    await write_audit_log(
        db,
        user=user,
        action="announcement.delete",
        resource_type="announcement",
        resource_id=ann_id,
        message=f"Xóa thông báo '{title}'.",
        ip_address=get_client_ip(request),
        severity="warning",
    )
    await db.commit()
    return {"message": f"Đã xóa thông báo '{title}'."}


@router.get("/student-progress")
async def get_student_progress(
    contest_id: str | None = Query(default=None),
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> dict[str, Any]:
    """Return student completion & score progress (personal for contestant, summary list for teacher/admin)."""
    contest: Contest | None = None
    if contest_id:
        contest = (await db.execute(select(Contest).where(Contest.id == contest_id))).scalar_one_or_none()
    if not contest:
        contest = (await db.execute(select(Contest).order_by(Contest.updated_at.desc()).limit(1))).scalar_one_or_none()

    if not contest:
        return {"contest": None, "my_progress": None, "students": []}

    problems = list(
        (
            await db.execute(
                select(Problem).where(Problem.contest_id == contest.id, Problem.is_active == True)  # noqa: E712
            )
        ).scalars().all()
    )
    contestants = list(
        (await db.execute(select(Contestant).where(Contestant.contest_id == contest.id).order_by(Contestant.sbd))).scalars().all()
    )
    subs = list(
        (await db.execute(select(Submission).where(Submission.contest_id == contest.id))).scalars().all()
    )

    total_problems = len(problems)
    max_total = round(sum(p.max_score for p in problems), 2)

    # Best score per (contestant_id, problem_id)
    by_cp: dict[tuple[str, str], list[Submission]] = {}
    for s in subs:
        by_cp.setdefault((s.contestant_id, s.problem_id), []).append(s)

    student_rows = []
    my_progress = None

    for c in contestants:
        attempted = 0
        solved_ac = 0
        prob_score = 0.0
        for p in problems:
            c_subs = by_cp.get((c.id, p.id), [])
            if not c_subs:
                continue
            attempted += 1
            best = max(c_subs, key=lambda x: x.score)
            prob_score += best.score
            if any(x.status == "AC" for x in c_subs):
                solved_ac += 1
        bonus = round(float(c.bonus_points or 0.0), 2)
        total = round(prob_score + bonus, 2)
        row = {
            "contestant_id": c.id,
            "sbd": c.sbd,
            "full_name": c.full_name,
            "class_name": c.class_name,
            "school": c.school,
            "attempted_problems": attempted,
            "solved_problems": solved_ac,
            "total_problems": total_problems,
            "problem_score": round(prob_score, 2),
            "bonus_points": bonus,
            "total_score": total,
            "max_total_score": max_total,
        }
        student_rows.append(row)
        if user.role == "contestant" and (c.user_id == user.id or c.sbd == user.contestant_sbd):
            my_progress = row

    student_rows.sort(key=lambda r: (-r["total_score"], -r["solved_problems"], r["sbd"]))

    return {
        "contest": {"id": contest.id, "code": contest.code, "name": contest.name},
        "my_progress": my_progress,
        "students": student_rows if user.role != "contestant" else ([my_progress] if my_progress else []),
    }
