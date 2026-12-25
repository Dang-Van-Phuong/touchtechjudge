from __future__ import annotations

import shutil
import tempfile
from pathlib import Path
from typing import Any

from fastapi import APIRouter, Depends, File, HTTPException, Request, UploadFile, status
from fastapi.responses import FileResponse
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import get_client_ip, get_current_user, require_contest_admin, require_teacher
from app.core.audit import write_audit_log
from app.core.zip_security import ZipSecurityError
from app.database import get_db
from app.models import Contest, Problem, Subtask, TestCase, User
from app.schemas.common import ContestCreate, ContestOut, ContestUpdate
from app.services.themis_import import export_contest_zip, import_themis_contest_archive

router = APIRouter(prefix="/api/contests", tags=["Quản lý Kỳ thi"])


@router.get("", response_model=list[ContestOut])
async def list_contests(
    include_archived: bool = True,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> list[ContestOut]:
    q = select(Contest)
    if not include_archived or user.role == "contestant":
        q = q.where(Contest.status != "archived")
    contests = (await db.execute(q.order_by(Contest.created_at.desc()))).scalars().all()
    return [ContestOut.model_validate(c) for c in contests]


@router.get("/{contest_id}", response_model=ContestOut)
async def get_contest(
    contest_id: str,
    _user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> ContestOut:
    c = (await db.execute(select(Contest).where(Contest.id == contest_id))).scalar_one_or_none()
    if not c:
        raise HTTPException(status_code=404, detail="Không tìm thấy kỳ thi.")
    return ContestOut.model_validate(c)


@router.post("", response_model=ContestOut, status_code=status.HTTP_201_CREATED)
async def create_contest(
    payload: ContestCreate,
    request: Request,
    user: User = Depends(require_contest_admin),
    db: AsyncSession = Depends(get_db),
) -> ContestOut:
    dup = (await db.execute(select(Contest).where(Contest.code == payload.code.strip()))).scalar_one_or_none()
    if dup:
        raise HTTPException(status_code=409, detail=f"Mã kỳ thi '{payload.code}' đã tồn tại.")

    default_rules = {
        "allow_late_submission": False,
        "max_submissions_per_problem": 0,
        "stop_on_first_failure": False,
        "score_precision": 2,
        **payload.grading_rules,
    }
    default_vis = {
        "show_score": True,
        "show_verdict": True,
        "show_sample_io": True,
        "show_hidden_tests": False,
        "show_scoreboard": False,
        **payload.contestant_visibility,
    }

    contest = Contest(
        code=payload.code.strip().upper(),
        name=payload.name.strip(),
        description=payload.description,
        start_time=payload.start_time,
        end_time=payload.end_time,
        total_score=payload.total_score,
        mode=payload.mode,
        status=payload.status,
        scoring_policy=payload.scoring_policy,
        tie_break_rule=payload.tie_break_rule,
        allowed_languages=payload.allowed_languages,
        grading_rules=default_rules,
        contestant_visibility=default_vis,
        created_by=user.id,
    )
    db.add(contest)
    await db.flush()
    await write_audit_log(
        db,
        user=user,
        contest_id=contest.id,
        action="contest.create",
        resource_type="contest",
        resource_id=contest.id,
        message=f"Tạo kỳ thi '{contest.name}' ({contest.code}).",
        ip_address=get_client_ip(request),
    )
    await db.commit()
    return ContestOut.model_validate(contest)


@router.patch("/{contest_id}", response_model=ContestOut)
async def update_contest(
    contest_id: str,
    payload: ContestUpdate,
    request: Request,
    user: User = Depends(require_contest_admin),
    db: AsyncSession = Depends(get_db),
) -> ContestOut:
    contest = (await db.execute(select(Contest).where(Contest.id == contest_id))).scalar_one_or_none()
    if not contest:
        raise HTTPException(status_code=404, detail="Không tìm thấy kỳ thi.")

    data = payload.model_dump(exclude_unset=True)
    if contest.is_locked and not (set(data.keys()) <= {"is_locked", "is_published", "status"}):
        raise HTTPException(status_code=423, detail="Kỳ thi đang bị khóa. Vui lòng mở khóa trước khi chỉnh sửa.")

    for k, v in data.items():
        if k in ("grading_rules", "contestant_visibility") and isinstance(v, dict):
            merged = {**(getattr(contest, k) or {}), **v}
            setattr(contest, k, merged)
        else:
            setattr(contest, k, v)
    contest.config_version += 1

    await write_audit_log(
        db,
        user=user,
        contest_id=contest.id,
        action="contest.update",
        resource_type="contest",
        resource_id=contest.id,
        message=f"Cập nhật kỳ thi '{contest.name}'.",
        detail_json=data,
        ip_address=get_client_ip(request),
    )
    await db.commit()
    return ContestOut.model_validate(contest)


@router.post("/{contest_id}/clone", response_model=ContestOut)
async def clone_contest(
    contest_id: str,
    request: Request,
    user: User = Depends(require_contest_admin),
    db: AsyncSession = Depends(get_db),
) -> ContestOut:
    src = (await db.execute(select(Contest).where(Contest.id == contest_id))).scalar_one_or_none()
    if not src:
        raise HTTPException(status_code=404, detail="Không tìm thấy kỳ thi nguồn.")

    base_code = f"{src.code}_COPY"
    new_code = base_code
    idx = 2
    while (await db.execute(select(Contest).where(Contest.code == new_code))).scalar_one_or_none():
        new_code = f"{base_code}_{idx}"
        idx += 1

    cloned = Contest(
        code=new_code,
        name=f"{src.name} (Bản sao)",
        description=src.description,
        start_time=src.start_time,
        end_time=src.end_time,
        total_score=src.total_score,
        mode=src.mode,
        status="draft",
        is_locked=False,
        is_published=False,
        scoring_policy=src.scoring_policy,
        tie_break_rule=src.tie_break_rule,
        allowed_languages=list(src.allowed_languages or []),
        grading_rules=dict(src.grading_rules or {}),
        contestant_visibility=dict(src.contestant_visibility or {}),
        created_by=user.id,
    )
    db.add(cloned)
    await db.flush()

    # Copy problems, subtasks, and testcases metadata
    src_probs = (await db.execute(select(Problem).where(Problem.contest_id == src.id))).scalars().all()
    for p in src_probs:
        np = Problem(
            contest_id=cloned.id,
            code=p.code,
            title=p.title,
            statement_md=p.statement_md,
            input_desc=p.input_desc,
            output_desc=p.output_desc,
            constraints_md=p.constraints_md,
            sample_io=list(p.sample_io or []),
            pdf_path=p.pdf_path,
            max_score=p.max_score,
            time_limit_ms=p.time_limit_ms,
            memory_limit_mb=p.memory_limit_mb,
            io_mode=p.io_mode,
            input_filename=p.input_filename,
            output_filename=p.output_filename,
            checker_type=p.checker_type,
            checker_config=dict(p.checker_config or {}),
            allowed_languages=list(p.allowed_languages or []),
            standard_solution_code=p.standard_solution_code,
            standard_solution_lang=p.standard_solution_lang,
            is_active=p.is_active,
            display_order=p.display_order,
        )
        np.config_hash = np.compute_config_hash()
        db.add(np)
        await db.flush()

        st_map: dict[str, str] = {}
        for st in (await db.execute(select(Subtask).where(Subtask.problem_id == p.id))).scalars().all():
            nst = Subtask(
                problem_id=np.id,
                code=st.code,
                name=st.name,
                points=st.points,
                scoring_mode=st.scoring_mode,
                display_order=st.display_order,
            )
            db.add(nst)
            await db.flush()
            st_map[st.id] = nst.id

        for tc in (await db.execute(select(TestCase).where(TestCase.problem_id == p.id))).scalars().all():
            db.add(
                TestCase(
                    problem_id=np.id,
                    subtask_id=st_map.get(tc.subtask_id) if tc.subtask_id else None,
                    name=tc.name,
                    input_path=tc.input_path,
                    output_path=tc.output_path,
                    input_size=tc.input_size,
                    output_size=tc.output_size,
                    input_hash=tc.input_hash,
                    output_hash=tc.output_hash,
                    score=tc.score,
                    time_limit_ms=tc.time_limit_ms,
                    memory_limit_mb=tc.memory_limit_mb,
                    is_sample=tc.is_sample,
                    is_hidden=tc.is_hidden,
                    display_order=tc.display_order,
                )
            )

    await write_audit_log(
        db,
        user=user,
        contest_id=cloned.id,
        action="contest.clone",
        resource_type="contest",
        resource_id=cloned.id,
        message=f"Sao chép kỳ thi '{src.name}' thành '{cloned.name}'.",
        ip_address=get_client_ip(request),
    )
    await db.commit()
    return ContestOut.model_validate(cloned)


@router.post("/{contest_id}/archive", response_model=ContestOut)
async def archive_contest(
    contest_id: str,
    request: Request,
    user: User = Depends(require_contest_admin),
    db: AsyncSession = Depends(get_db),
) -> ContestOut:
    c = (await db.execute(select(Contest).where(Contest.id == contest_id))).scalar_one_or_none()
    if not c:
        raise HTTPException(status_code=404, detail="Không tìm thấy kỳ thi.")
    c.status = "archived"
    c.is_locked = True
    await write_audit_log(
        db, user=user, contest_id=c.id, action="contest.archive", resource_type="contest", resource_id=c.id,
        message=f"Lưu trữ kỳ thi '{c.name}'.", ip_address=get_client_ip(request)
    )
    await db.commit()
    return ContestOut.model_validate(c)


@router.post("/{contest_id}/reopen", response_model=ContestOut)
async def reopen_contest(
    contest_id: str,
    request: Request,
    user: User = Depends(require_contest_admin),
    db: AsyncSession = Depends(get_db),
) -> ContestOut:
    c = (await db.execute(select(Contest).where(Contest.id == contest_id))).scalar_one_or_none()
    if not c:
        raise HTTPException(status_code=404, detail="Không tìm thấy kỳ thi.")
    c.status = "active"
    c.is_locked = False
    await write_audit_log(
        db, user=user, contest_id=c.id, action="contest.reopen", resource_type="contest", resource_id=c.id,
        message=f"Mở lại kỳ thi '{c.name}'.", ip_address=get_client_ip(request)
    )
    await db.commit()
    return ContestOut.model_validate(c)


@router.post("/{contest_id}/lock", response_model=ContestOut)
async def toggle_lock_contest(
    contest_id: str,
    locked: bool,
    request: Request,
    user: User = Depends(require_contest_admin),
    db: AsyncSession = Depends(get_db),
) -> ContestOut:
    c = (await db.execute(select(Contest).where(Contest.id == contest_id))).scalar_one_or_none()
    if not c:
        raise HTTPException(status_code=404, detail="Không tìm thấy kỳ thi.")
    c.is_locked = locked
    if locked and c.status == "active":
        c.status = "locked"
    elif not locked and c.status == "locked":
        c.status = "active"
    await write_audit_log(
        db, user=user, contest_id=c.id, action="contest.lock" if locked else "contest.unlock",
        resource_type="contest", resource_id=c.id,
        message=f"{'Khóa' if locked else 'Mở khóa'} kỳ thi '{c.name}'.",
        ip_address=get_client_ip(request),
    )
    await db.commit()
    return ContestOut.model_validate(c)


@router.delete("/{contest_id}")
async def delete_contest(
    contest_id: str,
    request: Request,
    user: User = Depends(require_contest_admin),
    db: AsyncSession = Depends(get_db),
) -> dict[str, str]:
    c = (await db.execute(select(Contest).where(Contest.id == contest_id))).scalar_one_or_none()
    if not c:
        raise HTTPException(status_code=404, detail="Không tìm thấy kỳ thi.")
    name = c.name
    await db.delete(c)
    await write_audit_log(
        db, user=user, action="contest.delete", resource_type="contest", resource_id=contest_id,
        message=f"Xóa kỳ thi '{name}'.", ip_address=get_client_ip(request), severity="warning"
    )
    await db.commit()
    return {"message": f"Đã xóa kỳ thi '{name}'."}


@router.get("/{contest_id}/export-zip")
async def download_contest_zip(
    contest_id: str,
    request: Request,
    user: User = Depends(require_teacher),
    db: AsyncSession = Depends(get_db),
) -> FileResponse:
    c = (await db.execute(select(Contest).where(Contest.id == contest_id))).scalar_one_or_none()
    if not c:
        raise HTTPException(status_code=404, detail="Không tìm thấy kỳ thi.")
    zip_path = await export_contest_zip(db, c)
    await write_audit_log(
        db, user=user, contest_id=c.id, action="contest.export_zip", resource_type="contest", resource_id=c.id,
        message=f"Xuất toàn bộ gói ZIP kỳ thi '{c.name}'.", ip_address=get_client_ip(request)
    )
    await db.commit()
    return FileResponse(path=str(zip_path), filename=zip_path.name, media_type="application/zip")


@router.post("/{contest_id}/import-archive")
async def import_contest_archive(
    contest_id: str,
    request: Request,
    file: UploadFile = File(...),
    user: User = Depends(require_contest_admin),
    db: AsyncSession = Depends(get_db),
) -> dict[str, Any]:
    """Import a verified Themis .contest file (ZIP) or TouchTechJudge backup ZIP."""
    c = (await db.execute(select(Contest).where(Contest.id == contest_id))).scalar_one_or_none()
    if not c:
        raise HTTPException(status_code=404, detail="Không tìm thấy kỳ thi.")
    if c.is_locked:
        raise HTTPException(status_code=423, detail="Kỳ thi đang bị khóa.")

    tmp_file = Path(tempfile.mktemp(suffix=".zip"))
    try:
        with open(tmp_file, "wb") as f:
            shutil.copyfileobj(file.file, f)
        report = await import_themis_contest_archive(db, c, tmp_file, uploaded_by=user.id)
        await write_audit_log(
            db, user=user, contest_id=c.id, action="contest.import_archive", resource_type="contest", resource_id=c.id,
            message=f"Nhập gói lưu trữ '{file.filename}' vào kỳ thi '{c.name}'.",
            detail_json={"filename": file.filename, "files_extracted": report["files_extracted"]},
            ip_address=get_client_ip(request),
        )
        await db.commit()
        return report
    except ZipSecurityError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    finally:
        tmp_file.unlink(missing_ok=True)
