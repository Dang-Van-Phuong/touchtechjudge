from __future__ import annotations

from pathlib import Path
from typing import Any

from fastapi import APIRouter, Depends, HTTPException, Query, Request
from fastapi.responses import StreamingResponse
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import get_client_ip, get_current_user, require_teacher
from app.core.audit import write_audit_log
from app.core.events import publish_event, subscribe_events
from app.database import get_db
from app.judge.engine import run_single_test_preview
from app.models import Contest, Problem, Submission, TestCase, User
from app.schemas.common import JudgeTriggerRequest, SingleTestRunRequest
from app.services.queue import (
    cancel_contest_queue,
    enqueue_batch,
    get_queue_status,
    set_queue_paused,
)

router = APIRouter(prefix="/api/judging", tags=["Chấm bài & Hàng đợi"])


@router.post("/trigger")
async def trigger_judging(
    payload: JudgeTriggerRequest,
    request: Request,
    user: User = Depends(require_teacher),
    db: AsyncSession = Depends(get_db),
) -> dict[str, Any]:
    contest = (await db.execute(select(Contest).where(Contest.id == payload.contest_id))).scalar_one_or_none()
    if not contest:
        raise HTTPException(status_code=404, detail="Không tìm thấy kỳ thi.")

    q = select(Submission).where(Submission.contest_id == contest.id)

    if payload.mode == "submissions" and payload.submission_ids:
        q = q.where(Submission.id.in_(payload.submission_ids))
    else:
        # Normally judge selected submissions unless explicit submission_ids are given
        q = q.where(Submission.is_selected_for_grading == True)  # noqa: E712
        if payload.mode == "ungraded":
            q = q.where(Submission.status.in_(["Pending", "Cancelled"]))
        elif payload.mode == "ie_errors":
            q = q.where(Submission.status == "IE")
        elif payload.mode == "stale":
            q = q.where(Submission.is_stale == True)  # noqa: E712
        elif payload.mode == "contestants" and payload.contestant_ids:
            q = q.where(Submission.contestant_id.in_(payload.contestant_ids))
        elif payload.mode == "problems" and payload.problem_ids:
            q = q.where(Submission.problem_id.in_(payload.problem_ids))

    subs = list((await db.execute(q)).scalars().all())
    if not subs:
        return {"enqueued": 0, "message": "Không có bài nộp nào phù hợp để đưa vào hàng đợi chấm."}

    for s in subs:
        s.status = "Pending"
    await db.flush()

    items = [(s.id, s.contest_id) for s in subs]
    enqueued = await enqueue_batch(items, trigger_reason=payload.reason or payload.mode)

    await write_audit_log(
        db,
        user=user,
        contest_id=contest.id,
        action="judge.trigger",
        resource_type="contest",
        resource_id=contest.id,
        message=f"Kích hoạt chấm {enqueued} bài nộp (chế độ: {payload.mode}).",
        detail_json={"mode": payload.mode, "count": enqueued},
        ip_address=get_client_ip(request),
    )
    await db.commit()
    await publish_event(
        "queue_updated",
        {"contest_id": contest.id, "enqueued": enqueued, "mode": payload.mode},
    )
    return {"enqueued": enqueued, "submission_ids": [s.id for s in subs]}


@router.get("/status")
async def get_judging_status(
    contest_id: str | None = Query(default=None),
    _user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> dict[str, Any]:
    queue = await get_queue_status()
    summary = {"total": 0, "pending": 0, "judging": 0, "done": 0, "ie": 0, "stale": 0, "cancelled": 0}
    if contest_id:
        subs = (
            await db.execute(
                select(Submission).where(
                    Submission.contest_id == contest_id,
                    Submission.is_selected_for_grading == True,  # noqa: E712
                )
            )
        ).scalars().all()
        summary["total"] = len(subs)
        summary["pending"] = sum(1 for s in subs if s.status == "Pending")
        summary["judging"] = sum(1 for s in subs if s.status == "Judging")
        summary["ie"] = sum(1 for s in subs if s.status == "IE")
        summary["cancelled"] = sum(1 for s in subs if s.status == "Cancelled")
        summary["stale"] = sum(1 for s in subs if s.is_stale)
        summary["done"] = sum(
            1 for s in subs if s.status not in ("Pending", "Judging", "NS", "Cancelled")
        )
    return {"queue": queue, "progress": summary}


@router.post("/pause")
async def pause_or_resume_queue(
    paused: bool,
    request: Request,
    user: User = Depends(require_teacher),
    db: AsyncSession = Depends(get_db),
) -> dict[str, Any]:
    state = await set_queue_paused(paused)
    await write_audit_log(
        db, user=user, action="judge.pause" if paused else "judge.resume", resource_type="queue",
        message=f"{'Tạm dừng' if paused else 'Tiếp tục'} tiếp nhận bài mới từ hàng đợi chấm.",
        ip_address=get_client_ip(request),
    )
    await db.commit()
    await publish_event("queue_paused", {"is_paused": state})
    return {"is_paused": state}


@router.post("/cancel")
async def cancel_judging(
    contest_id: str,
    request: Request,
    submission_ids: list[str] | None = None,
    user: User = Depends(require_teacher),
    db: AsyncSession = Depends(get_db),
) -> dict[str, Any]:
    removed = await cancel_contest_queue(contest_id, submission_ids=submission_ids)
    q = select(Submission).where(
        Submission.contest_id == contest_id,
        Submission.status == "Pending",
    )
    if submission_ids:
        q = q.where(Submission.id.in_(submission_ids))
    pending_subs = (await db.execute(q)).scalars().all()
    for s in pending_subs:
        s.status = "Cancelled"

    await write_audit_log(
        db, user=user, contest_id=contest_id, action="judge.cancel", resource_type="queue",
        message=f"Hủy {max(removed, len(pending_subs))} tác vụ chấm đang chờ trong hàng đợi.",
        ip_address=get_client_ip(request), severity="warning",
    )
    await db.commit()
    await publish_event("queue_cancelled", {"contest_id": contest_id, "cancelled": max(removed, len(pending_subs))})
    return {"cancelled": max(removed, len(pending_subs))}


@router.post("/single-test")
async def run_single_test(
    payload: SingleTestRunRequest,
    _user: User = Depends(require_teacher),
    db: AsyncSession = Depends(get_db),
) -> dict[str, Any]:
    prob = (await db.execute(select(Problem).where(Problem.id == payload.problem_id))).scalar_one_or_none()
    tc = (
        await db.execute(select(TestCase).where(TestCase.id == payload.test_case_id, TestCase.problem_id == payload.problem_id))
    ).scalar_one_or_none()
    if not prob or not tc:
        raise HTTPException(status_code=404, detail="Không tìm thấy bài thi hoặc test case.")

    source_code = payload.source_code
    lang = payload.language_code
    if payload.submission_id:
        sub = (await db.execute(select(Submission).where(Submission.id == payload.submission_id))).scalar_one_or_none()
        if not sub or not sub.stored_path or not Path(sub.stored_path).exists():
            raise HTTPException(status_code=404, detail="Không tìm thấy mã nguồn bài nộp.")
        source_code = Path(sub.stored_path).read_text(encoding="utf-8", errors="replace")
        lang = sub.language_code

    if not source_code or not lang:
        raise HTTPException(status_code=400, detail="Thiếu mã nguồn hoặc ngôn ngữ lập trình để chạy thử.")

    return await run_single_test_preview(db, problem=prob, tc=tc, source_code=source_code, language_code=lang)


@router.get("/stream")
async def stream_judge_events(
    contest_id: str | None = Query(default=None),
    _user: User = Depends(get_current_user),
) -> StreamingResponse:
    return StreamingResponse(
        subscribe_events(contest_id=contest_id),
        media_type="text/event-stream",
        headers={
            "Cache-Control": "no-cache",
            "Connection": "keep-alive",
            "X-Accel-Buffering": "no",
        },
    )
