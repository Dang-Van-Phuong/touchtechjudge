from __future__ import annotations

from collections import Counter
from typing import Any

from fastapi import APIRouter, Depends, Query
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import get_current_user
from app.database import get_db
from app.models import AuditLog, Contest, Contestant, Problem, Submission, User
from app.services.queue import get_queue_status
from app.services.scoreboard import build_scoreboard

router = APIRouter(prefix="/api/dashboard", tags=["Tổng quan"])


@router.get("")
async def get_dashboard(
    contest_id: str | None = Query(default=None),
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> dict[str, Any]:
    total_contests = (await db.execute(select(func.count(Contest.id)))).scalar() or 0

    active_contest: Contest | None = None
    if contest_id:
        active_contest = (await db.execute(select(Contest).where(Contest.id == contest_id))).scalar_one_or_none()
    if not active_contest:
        active_contest = (
            await db.execute(select(Contest).order_by(Contest.updated_at.desc()).limit(1))
        ).scalar_one_or_none()

    queue_info = await get_queue_status()

    if not active_contest:
        return {
            "total_contests": total_contests,
            "contest": None,
            "stats": {
                "contestants": 0,
                "problems": 0,
                "total_submissions": 0,
                "pending": 0,
                "judging": 0,
                "graded": 0,
                "completion_rate": 0.0,
                "stale_count": 0,
            },
            "verdict_stats": {},
            "score_distribution": [],
            "recent_activity": [],
            "queue": queue_info,
        }

    cid = active_contest.id
    contestant_count = (await db.execute(select(func.count(Contestant.id)).where(Contestant.contest_id == cid))).scalar() or 0
    problem_count = (await db.execute(select(func.count(Problem.id)).where(Problem.contest_id == cid))).scalar() or 0

    sub_q = select(Submission).where(Submission.contest_id == cid)
    if user.role == "contestant":
        c_rec = (
            await db.execute(
                select(Contestant).where(
                    Contestant.contest_id == cid,
                    (Contestant.user_id == user.id) | (Contestant.sbd == (user.contestant_sbd or "__none__")),
                )
            )
        ).scalar_one_or_none()
        if c_rec:
            sub_q = sub_q.where(Submission.contestant_id == c_rec.id)
        else:
            sub_q = sub_q.where(Submission.id == "__none__")

    subs = list((await db.execute(sub_q)).scalars().all())
    total_subs = len(subs)
    pending = sum(1 for s in subs if s.status == "Pending")
    judging = sum(1 for s in subs if s.status == "Judging")
    graded = sum(1 for s in subs if s.status not in ("Pending", "Judging", "NS", "Cancelled"))
    stale_count = sum(1 for s in subs if s.is_stale)
    completion_rate = round((graded / total_subs) * 100, 1) if total_subs > 0 else 0.0

    verdict_counter = Counter(s.status for s in subs)
    verdict_stats = {
        k: verdict_counter.get(k, 0)
        for k in ["AC", "PC", "WA", "TLE", "MLE", "CE", "RE", "PE", "OLE", "IE", "Pending", "Judging", "Cancelled"]
    }

    # Real score distribution from scoreboard
    sb = await build_scoreboard(db, active_contest)
    scores = [r["total_score"] for r in sb["rows"]]
    max_possible = max((r["max_total_score"] for r in sb["rows"]), default=active_contest.total_score) or 20.0
    step = max_possible / 5.0
    score_dist = []
    for i in range(5):
        lo = round(i * step, 2)
        hi = round((i + 1) * step, 2)
        cnt = sum(1 for sc in scores if (lo <= sc <= hi + 1e-6 if i == 4 else lo <= sc < hi))
        score_dist.append({"range": f"{lo:g}-{hi:g}", "count": cnt})

    log_q = select(AuditLog).where((AuditLog.contest_id == cid) | (AuditLog.contest_id.is_(None)))
    if user.role == "contestant":
        log_q = log_q.where(AuditLog.user_id == user.id)
    logs = (await db.execute(log_q.order_by(AuditLog.created_at.desc()).limit(10))).scalars().all()

    return {
        "total_contests": total_contests,
        "contest": {
            "id": active_contest.id,
            "code": active_contest.code,
            "name": active_contest.name,
            "mode": active_contest.mode,
            "status": active_contest.status,
            "is_locked": active_contest.is_locked,
            "is_published": active_contest.is_published,
            "total_score": active_contest.total_score,
        },
        "stats": {
            "contestants": contestant_count,
            "problems": problem_count,
            "total_submissions": total_subs,
            "pending": pending,
            "judging": judging,
            "graded": graded,
            "completion_rate": completion_rate,
            "stale_count": stale_count,
        },
        "verdict_stats": verdict_stats,
        "score_distribution": score_dist,
        "recent_activity": [
            {
                "id": lg.id,
                "username": lg.username,
                "action": lg.action,
                "message": lg.message,
                "severity": lg.severity,
                "created_at": lg.created_at.isoformat(),
            }
            for lg in logs
        ],
        "queue": queue_info,
    }
