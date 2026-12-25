from __future__ import annotations

import hashlib
import shutil
import tempfile
from pathlib import Path
from typing import Any

from fastapi import APIRouter, Depends, File, Form, HTTPException, Query, Request, UploadFile, status
from fastapi.responses import FileResponse
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import get_client_ip, get_current_user, require_teacher
from app.config import get_settings
from app.core.audit import write_audit_log
from app.core.security import rate_limiter
from app.core.zip_security import ZipSecurityError, safe_extract_zip
from app.database import get_db
from app.judge.languages import detect_language_from_filename
from app.models import Contest, Contestant, JudgeRun, Problem, Submission, TestCase, TestCaseResult, User
from app.schemas.common import OnlineSubmitRequest
from app.services.queue import enqueue_submission
from app.services.themis_import import import_themis_contestants_dir

router = APIRouter(prefix="/api/submissions", tags=["Quản lý Bài nộp"])
settings = get_settings()


async def _resolve_contestant_for_user(db: AsyncSession, contest_id: str, user: User) -> Contestant | None:
    return (
        await db.execute(
            select(Contestant).where(
                Contestant.contest_id == contest_id,
                (Contestant.user_id == user.id) | (Contestant.sbd == (user.contestant_sbd or "__none__")),
            )
        )
    ).scalar_one_or_none()


@router.get("")
async def list_submissions(
    contest_id: str = Query(...),
    problem_id: str | None = Query(default=None),
    contestant_id: str | None = Query(default=None),
    status_filter: str | None = Query(default=None),
    language_code: str | None = Query(default=None),
    search: str = Query(default=""),
    selected_only: bool = Query(default=False),
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> list[dict[str, Any]]:
    q = select(Submission).where(Submission.contest_id == contest_id)
    if user.role == "contestant":
        c_rec = await _resolve_contestant_for_user(db, contest_id, user)
        if not c_rec:
            return []
        q = q.where(Submission.contestant_id == c_rec.id)
    elif contestant_id:
        q = q.where(Submission.contestant_id == contestant_id)

    if problem_id:
        q = q.where(Submission.problem_id == problem_id)
    if status_filter:
        q = q.where(Submission.status == status_filter)
    if language_code:
        q = q.where(Submission.language_code == language_code)
    if selected_only:
        q = q.where(Submission.is_selected_for_grading == True)  # noqa: E712

    subs = list((await db.execute(q.order_by(Submission.submitted_at.desc()))).scalars().all())
    contestants = {
        c.id: c
        for c in (await db.execute(select(Contestant).where(Contestant.contest_id == contest_id))).scalars().all()
    }
    problems = {
        p.id: p
        for p in (await db.execute(select(Problem).where(Problem.contest_id == contest_id))).scalars().all()
    }

    # Count duplicates by source_hash across submissions
    hash_counts: dict[str, int] = {}
    for s in subs:
        hash_counts[s.source_hash] = hash_counts.get(s.source_hash, 0) + 1

    out = []
    q_low = search.strip().lower()
    for s in subs:
        c = contestants.get(s.contestant_id)
        p = problems.get(s.problem_id)
        sbd = c.sbd if c else "?"
        cname = c.full_name if c else "?"
        pcode = p.code if p else "?"
        ptitle = p.title if p else "?"
        if q_low and not (
            q_low in sbd.lower()
            or q_low in cname.lower()
            or q_low in pcode.lower()
            or q_low in s.original_filename.lower()
        ):
            continue
        out.append(
            {
                "id": s.id,
                "contest_id": s.contest_id,
                "contestant_id": s.contestant_id,
                "sbd": sbd,
                "contestant_name": cname,
                "problem_id": s.problem_id,
                "problem_code": pcode,
                "problem_title": ptitle,
                "language_code": s.language_code,
                "original_filename": s.original_filename,
                "source_hash": s.source_hash[:12],
                "source_size": s.source_size,
                "source_type": s.source_type,
                "is_selected_for_grading": s.is_selected_for_grading,
                "is_duplicate_hash": hash_counts.get(s.source_hash, 0) > 1,
                "status": s.status,
                "score": round(s.score, 2),
                "max_score": s.max_score,
                "passed_tests": s.passed_tests,
                "total_tests": s.total_tests,
                "max_time_ms": s.max_time_ms,
                "max_memory_kb": s.max_memory_kb,
                "is_stale": s.is_stale,
                "latest_run_id": s.latest_run_id,
                "submitted_at": s.submitted_at.isoformat(),
            }
        )
    return out


@router.get("/{submission_id}/detail")
async def get_submission_detail(
    submission_id: str,
    run_id: str | None = Query(default=None),
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> dict[str, Any]:
    sub = (await db.execute(select(Submission).where(Submission.id == submission_id))).scalar_one_or_none()
    if not sub:
        raise HTTPException(status_code=404, detail="Không tìm thấy bài nộp.")

    contest = (await db.execute(select(Contest).where(Contest.id == sub.contest_id))).scalar_one_or_none()
    contestant = (await db.execute(select(Contestant).where(Contestant.id == sub.contestant_id))).scalar_one_or_none()
    problem = (await db.execute(select(Problem).where(Problem.id == sub.problem_id))).scalar_one_or_none()

    # Strict RBAC: contestants can ONLY view their own submissions
    is_contestant = user.role == "contestant"
    if is_contestant:
        c_rec = await _resolve_contestant_for_user(db, sub.contest_id, user)
        if not c_rec or c_rec.id != sub.contestant_id:
            raise HTTPException(status_code=403, detail="Bạn chỉ được xem bài làm của chính mình.")

    vis = (contest.contestant_visibility if contest else {}) or {}
    allow_hidden_io = not is_contestant or bool(vis.get("show_hidden_tests", False))
    allow_sample_io = not is_contestant or bool(vis.get("show_sample_io", True))

    source_code = ""
    if sub.stored_path and Path(sub.stored_path).exists():
        source_code = Path(sub.stored_path).read_text(encoding="utf-8", errors="replace")

    runs = list(
        (
            await db.execute(
                select(JudgeRun).where(JudgeRun.submission_id == sub.id).order_by(JudgeRun.run_number.desc())
            )
        ).scalars().all()
    )
    selected_run = next((r for r in runs if r.id == run_id), runs[0] if runs else None)

    tc_results_out = []
    if selected_run:
        t_rows = list(
            (
                await db.execute(
                    select(TestCaseResult)
                    .where(TestCaseResult.judge_run_id == selected_run.id)
                    .order_by(TestCaseResult.display_order)
                )
            ).scalars().all()
        )
        tc_ids = [tr.test_case_id for tr in t_rows if tr.test_case_id]
        tc_map = {
            tc.id: tc
            for tc in (await db.execute(select(TestCase).where(TestCase.id.in_(tc_ids)))).scalars().all()
        } if tc_ids else {}

        for tr in t_rows:
            tc = tc_map.get(tr.test_case_id) if tr.test_case_id else None
            is_hidden = tc.is_hidden if tc else True
            is_sample = tc.is_sample if tc else False
            can_see_io = allow_hidden_io or (is_sample and allow_sample_io and not is_hidden)

            inp_prev = ""
            exp_prev = ""
            if can_see_io and tc:
                if tc.input_path and Path(tc.input_path).exists():
                    inp_prev = Path(tc.input_path).read_bytes()[:4096].decode("utf-8", errors="replace")
                if tc.output_path and Path(tc.output_path).exists():
                    exp_prev = Path(tc.output_path).read_bytes()[:4096].decode("utf-8", errors="replace")

            tc_results_out.append(
                {
                    "id": tr.id,
                    "test_case_id": tr.test_case_id,
                    "test_name": tr.test_name,
                    "verdict": tr.verdict,
                    "score": round(tr.score, 2),
                    "max_score": round(tr.max_score, 2),
                    "time_ms": tr.time_ms,
                    "memory_kb": tr.memory_kb,
                    "exit_code": tr.exit_code,
                    "signal": tr.signal,
                    "checker_message": tr.checker_message if can_see_io else (
                        "Đạt" if tr.verdict == "AC" else "Không đạt (test ẩn)"
                    ),
                    "is_system_error": tr.is_system_error,
                    "is_hidden": is_hidden,
                    "can_view_io": can_see_io,
                    "input_preview": inp_prev if can_see_io else None,
                    "expected_output_preview": exp_prev if can_see_io else None,
                    "actual_output_preview": tr.actual_output_preview if can_see_io else None,
                    "stderr_preview": tr.stderr_preview if can_see_io else None,
                }
            )

    return {
        "submission": {
            "id": sub.id,
            "contest_id": sub.contest_id,
            "sbd": contestant.sbd if contestant else "?",
            "contestant_name": contestant.full_name if contestant else "?",
            "problem_id": sub.problem_id,
            "problem_code": problem.code if problem else "?",
            "problem_title": problem.title if problem else "?",
            "language_code": sub.language_code,
            "original_filename": sub.original_filename,
            "source_code": source_code,
            "source_size": sub.source_size,
            "status": sub.status,
            "score": round(sub.score, 2),
            "max_score": sub.max_score,
            "passed_tests": sub.passed_tests,
            "total_tests": sub.total_tests,
            "max_time_ms": sub.max_time_ms,
            "max_memory_kb": sub.max_memory_kb,
            "is_stale": sub.is_stale,
            "is_selected_for_grading": sub.is_selected_for_grading,
            "submitted_at": sub.submitted_at.isoformat(),
        },
        "runs": [
            {
                "id": r.id,
                "run_number": r.run_number,
                "trigger_reason": r.trigger_reason,
                "worker_id": r.worker_id,
                "verdict": r.verdict,
                "score": round(r.score, 2),
                "max_score": r.max_score,
                "passed_tests": r.passed_tests,
                "total_tests": r.total_tests,
                "max_time_ms": r.max_time_ms,
                "max_memory_kb": r.max_memory_kb,
                "compile_status": r.compile_status,
                "compile_output": r.compile_output,
                "system_error": r.system_error,
                "started_at": r.started_at.isoformat() if r.started_at else None,
                "finished_at": r.finished_at.isoformat() if r.finished_at else None,
            }
            for r in runs
        ],
        "active_run_id": selected_run.id if selected_run else None,
        "test_results": tc_results_out,
    }


@router.get("/{submission_id}/download")
async def download_submission_source(
    submission_id: str,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> FileResponse:
    sub = (await db.execute(select(Submission).where(Submission.id == submission_id))).scalar_one_or_none()
    if not sub or not sub.stored_path or not Path(sub.stored_path).exists():
        raise HTTPException(status_code=404, detail="Không tìm thấy tệp bài nộp.")
    if user.role == "contestant":
        c_rec = await _resolve_contestant_for_user(db, sub.contest_id, user)
        if not c_rec or c_rec.id != sub.contestant_id:
            raise HTTPException(status_code=403, detail="Bạn không có quyền tải bài làm này.")
    return FileResponse(path=sub.stored_path, filename=sub.original_filename, media_type="text/plain")


@router.post("/{submission_id}/select")
async def select_submission_for_grading(
    submission_id: str,
    request: Request,
    user: User = Depends(require_teacher),
    db: AsyncSession = Depends(get_db),
) -> dict[str, Any]:
    sub = (await db.execute(select(Submission).where(Submission.id == submission_id))).scalar_one_or_none()
    if not sub:
        raise HTTPException(status_code=404, detail="Không tìm thấy bài nộp.")

    siblings = (
        await db.execute(
            select(Submission).where(
                Submission.contest_id == sub.contest_id,
                Submission.contestant_id == sub.contestant_id,
                Submission.problem_id == sub.problem_id,
            )
        )
    ).scalars().all()
    for s in siblings:
        s.is_selected_for_grading = s.id == sub.id

    await write_audit_log(
        db, user=user, contest_id=sub.contest_id, action="submission.select", resource_type="submission", resource_id=sub.id,
        message=f"Chọn bài nộp {sub.original_filename} làm bài tính điểm chính thức.", ip_address=get_client_ip(request)
    )
    await db.commit()
    return {"selected_submission_id": sub.id}


@router.post("/online", status_code=status.HTTP_201_CREATED)
async def submit_online(
    payload: OnlineSubmitRequest,
    request: Request,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> dict[str, Any]:
    allowed, retry_after = rate_limiter.check(f"submit:{user.id}", limit=15, window_seconds=60)
    if not allowed:
        raise HTTPException(
            status_code=429, detail=f"Bạn nộp bài quá nhanh. Vui lòng chờ {retry_after} giây."
        )

    contest = (await db.execute(select(Contest).where(Contest.id == payload.contest_id))).scalar_one_or_none()
    if not contest:
        raise HTTPException(status_code=404, detail="Không tìm thấy kỳ thi.")
    if contest.is_locked:
        raise HTTPException(status_code=423, detail="Kỳ thi đã bị khóa, không nhận thêm bài nộp.")

    problem = (
        await db.execute(select(Problem).where(Problem.id == payload.problem_id, Problem.contest_id == contest.id))
    ).scalar_one_or_none()
    if not problem:
        raise HTTPException(status_code=404, detail="Không tìm thấy bài thi.")

    # Resolve contestant
    if user.role == "contestant":
        contestant = await _resolve_contestant_for_user(db, contest.id, user)
        if not contestant:
            # Auto-register linked contestant profile if missing
            sbd = user.contestant_sbd or user.username
            contestant = Contestant(
                contest_id=contest.id,
                sbd=sbd,
                full_name=user.full_name,
                user_id=user.id,
                status="active",
            )
            db.add(contestant)
            await db.flush()
    else:
        if not payload.contestant_id:
            raise HTTPException(status_code=400, detail="Vui lòng chọn thí sinh nộp bài.")
        contestant = (
            await db.execute(
                select(Contestant).where(Contestant.id == payload.contestant_id, Contestant.contest_id == contest.id)
            )
        ).scalar_one_or_none()
        if not contestant:
            raise HTTPException(status_code=404, detail="Không tìm thấy thí sinh.")

    ext_map = {"cpp": ".cpp", "c": ".c", "python3": ".py", "pascal": ".pas", "java": ".java", "output_only": ".txt"}
    fname = payload.filename or f"{problem.code}{ext_map.get(payload.language_code, '.txt')}"
    code_bytes = payload.source_code.encode("utf-8")
    src_hash = hashlib.sha256(code_bytes).hexdigest()

    # Deselect older selected submissions for last_submission policy (preserving all history!)
    prev_subs = (
        await db.execute(
            select(Submission).where(
                Submission.contest_id == contest.id,
                Submission.contestant_id == contestant.id,
                Submission.problem_id == problem.id,
                Submission.is_selected_for_grading == True,  # noqa: E712
            )
        )
    ).scalars().all()
    for ps in prev_subs:
        ps.is_selected_for_grading = False

    sub = Submission(
        contest_id=contest.id,
        contestant_id=contestant.id,
        problem_id=problem.id,
        language_code=payload.language_code,
        original_filename=fname,
        stored_path="",
        source_hash=src_hash,
        source_size=len(code_bytes),
        source_type="online_editor",
        is_selected_for_grading=True,
        status="Pending",
        max_score=problem.max_score,
        problem_config_hash=problem.config_hash,
        created_by=user.id,
    )
    db.add(sub)
    await db.flush()

    sub_dir = settings.storage_path / "submissions_raw" / contest.id / sub.id
    sub_dir.mkdir(parents=True, exist_ok=True)
    fpath = sub_dir / fname
    fpath.write_bytes(code_bytes)
    sub.stored_path = str(fpath)

    await write_audit_log(
        db, user=user, contest_id=contest.id, action="submission.online", resource_type="submission", resource_id=sub.id,
        message=f"Thí sinh {contestant.sbd} nộp bài {problem.code} ({payload.language_code}) trực tuyến.",
        ip_address=get_client_ip(request),
    )
    await db.commit()

    if payload.auto_judge:
        await enqueue_submission(sub.id, contest.id, trigger_reason="initial", priority=1)

    return {"id": sub.id, "status": sub.status, "queued": payload.auto_judge}


@router.post("/import-zip")
async def import_submissions_zip(
    request: Request,
    contest_id: str = Form(...),
    file: UploadFile = File(...),
    user: User = Depends(require_teacher),
    db: AsyncSession = Depends(get_db),
) -> dict[str, Any]:
    contest = (await db.execute(select(Contest).where(Contest.id == contest_id))).scalar_one_or_none()
    if not contest:
        raise HTTPException(status_code=404, detail="Không tìm thấy kỳ thi.")
    if contest.is_locked:
        raise HTTPException(status_code=423, detail="Kỳ thi đang bị khóa.")

    tmp_zip = Path(tempfile.mktemp(suffix=".zip"))
    tmp_dir = Path(tempfile.mkdtemp(prefix="ttj_subs_zip_"))
    try:
        with open(tmp_zip, "wb") as f:
            shutil.copyfileobj(file.file, f)
        safe_extract_zip(tmp_zip, tmp_dir)
        report = await import_themis_contestants_dir(
            db, contest, tmp_dir, source_type="zip_import", uploaded_by=user.id
        )
        await write_audit_log(
            db, user=user, contest_id=contest_id, action="submission.import_zip", resource_type="contest", resource_id=contest_id,
            message=f"Nhập bài làm ZIP '{file.filename}': {report['submissions_imported']} bài nộp.",
            ip_address=get_client_ip(request),
        )
        await db.commit()
        return report
    except ZipSecurityError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    finally:
        tmp_zip.unlink(missing_ok=True)
        shutil.rmtree(tmp_dir, ignore_errors=True)


@router.post("/import-folder")
async def import_submissions_folder(
    request: Request,
    contest_id: str = Form(...),
    files: list[UploadFile] = File(...),
    relative_paths: list[str] = Form(default=[]),
    user: User = Depends(require_teacher),
    db: AsyncSession = Depends(get_db),
) -> dict[str, Any]:
    contest = (await db.execute(select(Contest).where(Contest.id == contest_id))).scalar_one_or_none()
    if not contest:
        raise HTTPException(status_code=404, detail="Không tìm thấy kỳ thi.")

    tmp_dir = Path(tempfile.mkdtemp(prefix="ttj_subs_dir_"))
    try:
        for idx, up in enumerate(files):
            rel = relative_paths[idx] if idx < len(relative_paths) else (up.filename or f"file_{idx}")
            rel = rel.replace("\\", "/").lstrip("/")
            if ".." in rel.split("/"):
                raise HTTPException(status_code=400, detail=f"Đường dẫn không hợp lệ: {rel}")
            dest = (tmp_dir / rel).resolve()
            if not str(dest).startswith(str(tmp_dir.resolve())):
                raise HTTPException(status_code=400, detail="Đường dẫn vượt phạm vi cho phép.")
            dest.parent.mkdir(parents=True, exist_ok=True)
            with open(dest, "wb") as f:
                shutil.copyfileobj(up.file, f)
        report = await import_themis_contestants_dir(
            db, contest, tmp_dir, source_type="themis_import", uploaded_by=user.id
        )
        await write_audit_log(
            db, user=user, contest_id=contest_id, action="submission.import_folder", resource_type="contest", resource_id=contest_id,
            message=f"Nhập thư mục bài làm ({len(files)} tệp): {report['submissions_imported']} bài nộp.",
            ip_address=get_client_ip(request),
        )
        await db.commit()
        return report
    finally:
        shutil.rmtree(tmp_dir, ignore_errors=True)
