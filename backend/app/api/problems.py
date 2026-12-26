from __future__ import annotations

import shutil
from pathlib import Path
from typing import Any

from fastapi import APIRouter, Depends, File, HTTPException, Request, UploadFile, status
from fastapi.responses import FileResponse
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import get_client_ip, get_current_user, require_teacher
from app.config import get_settings
from app.core.audit import write_audit_log
from app.database import get_db
from app.models import Contest, Problem, Submission, TestCase, User
from app.schemas.common import ProblemCreate, ProblemOut, ProblemUpdate

router = APIRouter(prefix="/api/contests/{contest_id}/problems", tags=["Quản lý Đề thi"])
settings = get_settings()


async def _enrich_problem(db: AsyncSession, p: Problem, hide_secret: bool = False) -> ProblemOut:
    tc_stats = (
        await db.execute(
            select(func.count(TestCase.id), func.coalesce(func.sum(TestCase.score), 0.0)).where(
                TestCase.problem_id == p.id
            )
        )
    ).one()
    out = ProblemOut.model_validate(p)
    out.test_count = int(tc_stats[0] or 0)
    out.total_test_score = round(float(tc_stats[1] or 0.0), 2)
    if hide_secret:
        out.standard_solution_code = ""
        out.checker_config = {}
    return out


@router.get("", response_model=list[ProblemOut])
async def list_problems(
    contest_id: str,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> list[ProblemOut]:
    q = select(Problem).where(Problem.contest_id == contest_id)
    if user.role == "contestant":
        q = q.where(Problem.is_active == True)  # noqa: E712
    probs = (await db.execute(q.order_by(Problem.display_order, Problem.code))).scalars().all()
    hide = user.role == "contestant"
    return [await _enrich_problem(db, p, hide_secret=hide) for p in probs]


@router.get("/{problem_id}", response_model=ProblemOut)
async def get_problem(
    contest_id: str,
    problem_id: str,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> ProblemOut:
    p = (
        await db.execute(select(Problem).where(Problem.id == problem_id, Problem.contest_id == contest_id))
    ).scalar_one_or_none()
    if not p:
        raise HTTPException(status_code=404, detail="Không tìm thấy bài thi.")
    return await _enrich_problem(db, p, hide_secret=(user.role == "contestant"))


@router.post("", response_model=ProblemOut, status_code=status.HTTP_201_CREATED)
async def create_problem(
    contest_id: str,
    payload: ProblemCreate,
    request: Request,
    user: User = Depends(require_teacher),
    db: AsyncSession = Depends(get_db),
) -> ProblemOut:
    contest = (await db.execute(select(Contest).where(Contest.id == contest_id))).scalar_one_or_none()
    if not contest:
        raise HTTPException(status_code=404, detail="Không tìm thấy kỳ thi.")
    if contest.is_locked:
        raise HTTPException(status_code=423, detail="Kỳ thi đang bị khóa.")

    code = payload.code.strip().upper()
    dup = (
        await db.execute(select(Problem).where(Problem.contest_id == contest_id, Problem.code == code))
    ).scalar_one_or_none()
    if dup:
        raise HTTPException(status_code=409, detail=f"Mã bài '{code}' đã tồn tại trong kỳ thi này.")

    default_checker = {
        "epsilon": 1e-6,
        "case_sensitive": True,
        "custom_checker_path": None,
        "custom_checker_lang": "cpp",
        "custom_checker_code": "",
        "partial_scoring": False,
        **payload.checker_config,
    }
    in_name = payload.input_filename.strip() or (f"{code}.INP" if payload.io_mode == "file" else "")
    out_name = payload.output_filename.strip() or (f"{code}.OUT" if payload.io_mode == "file" else "")

    p = Problem(
        contest_id=contest_id,
        code=code,
        title=payload.title.strip(),
        statement_md=payload.statement_md,
        input_desc=payload.input_desc,
        output_desc=payload.output_desc,
        constraints_md=payload.constraints_md,
        sample_io=payload.sample_io,
        max_score=payload.max_score,
        time_limit_ms=payload.time_limit_ms,
        memory_limit_mb=payload.memory_limit_mb,
        io_mode=payload.io_mode,
        input_filename=in_name,
        output_filename=out_name,
        checker_type=payload.checker_type,
        checker_config=default_checker,
        allowed_languages=payload.allowed_languages,
        standard_solution_code=payload.standard_solution_code,
        standard_solution_lang=payload.standard_solution_lang,
        is_active=payload.is_active,
        display_order=payload.display_order,
    )
    p.config_hash = p.compute_config_hash()
    db.add(p)
    await db.flush()
    await write_audit_log(
        db, user=user, contest_id=contest_id, action="problem.create", resource_type="problem", resource_id=p.id,
        message=f"Thêm bài thi '{p.code} - {p.title}'.", ip_address=get_client_ip(request)
    )
    await db.commit()
    return await _enrich_problem(db, p)


@router.patch("/{problem_id}", response_model=ProblemOut)
async def update_problem(
    contest_id: str,
    problem_id: str,
    payload: ProblemUpdate,
    request: Request,
    user: User = Depends(require_teacher),
    db: AsyncSession = Depends(get_db),
) -> ProblemOut:
    contest = (await db.execute(select(Contest).where(Contest.id == contest_id))).scalar_one_or_none()
    if contest and contest.is_locked:
        raise HTTPException(status_code=423, detail="Kỳ thi đang bị khóa.")

    p = (
        await db.execute(select(Problem).where(Problem.id == problem_id, Problem.contest_id == contest_id))
    ).scalar_one_or_none()
    if not p:
        raise HTTPException(status_code=404, detail="Không tìm thấy bài thi.")

    old_hash = p.config_hash
    data = payload.model_dump(exclude_unset=True)
    for k, v in data.items():
        if k == "code" and v:
            setattr(p, k, v.strip().upper())
        elif k == "checker_config" and isinstance(v, dict):
            p.checker_config = {**(p.checker_config or {}), **v}
        else:
            setattr(p, k, v)

    new_hash = p.compute_config_hash()
    p.config_hash = new_hash

    # Mark previously graded submissions stale if grading-affecting config changed
    if new_hash != old_hash:
        subs = (await db.execute(select(Submission).where(Submission.problem_id == p.id))).scalars().all()
        for s in subs:
            if s.status not in ("Pending", "NS"):
                s.is_stale = True

    await write_audit_log(
        db, user=user, contest_id=contest_id, action="problem.update", resource_type="problem", resource_id=p.id,
        message=f"Cập nhật bài thi '{p.code}'." + (" (Cấu hình chấm thay đổi — đánh dấu cần chấm lại)" if new_hash != old_hash else ""),
        ip_address=get_client_ip(request),
    )
    await db.commit()
    return await _enrich_problem(db, p)


@router.post("/{problem_id}/clone", response_model=ProblemOut)
async def clone_problem(
    contest_id: str,
    problem_id: str,
    request: Request,
    user: User = Depends(require_teacher),
    db: AsyncSession = Depends(get_db),
) -> ProblemOut:
    src = (
        await db.execute(select(Problem).where(Problem.id == problem_id, Problem.contest_id == contest_id))
    ).scalar_one_or_none()
    if not src:
        raise HTTPException(status_code=404, detail="Không tìm thấy bài thi.")

    new_code = f"{src.code}_COPY"
    i = 2
    while (
        await db.execute(select(Problem).where(Problem.contest_id == contest_id, Problem.code == new_code))
    ).scalar_one_or_none():
        new_code = f"{src.code}_COPY{i}"
        i += 1

    np = Problem(
        contest_id=contest_id,
        code=new_code,
        title=f"{src.title} (Bản sao)",
        statement_md=src.statement_md,
        input_desc=src.input_desc,
        output_desc=src.output_desc,
        constraints_md=src.constraints_md,
        sample_io=list(src.sample_io or []),
        max_score=src.max_score,
        time_limit_ms=src.time_limit_ms,
        memory_limit_mb=src.memory_limit_mb,
        io_mode=src.io_mode,
        input_filename=f"{new_code}.INP" if src.io_mode == "file" else "",
        output_filename=f"{new_code}.OUT" if src.io_mode == "file" else "",
        checker_type=src.checker_type,
        checker_config=dict(src.checker_config or {}),
        allowed_languages=list(src.allowed_languages or []),
        standard_solution_code=src.standard_solution_code,
        standard_solution_lang=src.standard_solution_lang,
        is_active=src.is_active,
        display_order=src.display_order + 1,
    )
    np.config_hash = np.compute_config_hash()
    db.add(np)
    await db.flush()
    await write_audit_log(
        db, user=user, contest_id=contest_id, action="problem.clone", resource_type="problem", resource_id=np.id,
        message=f"Sao chép bài '{src.code}' thành '{np.code}'.", ip_address=get_client_ip(request)
    )
    await db.commit()
    return await _enrich_problem(db, np)


@router.delete("/{problem_id}")
async def delete_problem(
    contest_id: str,
    problem_id: str,
    request: Request,
    user: User = Depends(require_teacher),
    db: AsyncSession = Depends(get_db),
) -> dict[str, str]:
    p = (
        await db.execute(select(Problem).where(Problem.id == problem_id, Problem.contest_id == contest_id))
    ).scalar_one_or_none()
    if not p:
        raise HTTPException(status_code=404, detail="Không tìm thấy bài thi.")
    code = p.code
    await db.delete(p)
    await write_audit_log(
        db, user=user, contest_id=contest_id, action="problem.delete", resource_type="problem", resource_id=problem_id,
        message=f"Xóa bài thi '{code}'.", ip_address=get_client_ip(request), severity="warning"
    )
    await db.commit()
    return {"message": f"Đã xóa bài thi {code}."}


@router.post("/{problem_id}/pdf", response_model=ProblemOut)
async def upload_problem_pdf(
    contest_id: str,
    problem_id: str,
    file: UploadFile = File(...),
    user: User = Depends(require_teacher),
    db: AsyncSession = Depends(get_db),
) -> ProblemOut:
    p = (
        await db.execute(select(Problem).where(Problem.id == problem_id, Problem.contest_id == contest_id))
    ).scalar_one_or_none()
    if not p:
        raise HTTPException(status_code=404, detail="Không tìm thấy bài thi.")
    if not (file.filename or "").lower().endswith(".pdf"):
        raise HTTPException(status_code=400, detail="Chỉ chấp nhận tệp định dạng PDF.")

    pdf_dir = settings.storage_path / "pdfs" / contest_id
    pdf_dir.mkdir(parents=True, exist_ok=True)
    dest = pdf_dir / f"{p.code}_{p.id[:8]}.pdf"
    with open(dest, "wb") as f:
        shutil.copyfileobj(file.file, f)
    p.pdf_path = str(dest)
    await db.commit()
    return await _enrich_problem(db, p)


@router.get("/{problem_id}/pdf")
async def download_problem_pdf(
    contest_id: str,
    problem_id: str,
    inline: bool = False,
    _user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> FileResponse:
    p = (
        await db.execute(select(Problem).where(Problem.id == problem_id, Problem.contest_id == contest_id))
    ).scalar_one_or_none()
    if not p or not p.pdf_path or not Path(p.pdf_path).exists():
        raise HTTPException(status_code=404, detail="Bài thi chưa có tệp đề PDF đính kèm.")
    disposition = "inline" if inline else "attachment"
    return FileResponse(
        path=p.pdf_path,
        media_type="application/pdf",
        headers={"Content-Disposition": f'{disposition}; filename="{p.code}.pdf"'},
    )


@router.get("/{problem_id}/export-json")
async def export_problem_json(
    contest_id: str,
    problem_id: str,
    _user: User = Depends(require_teacher),
    db: AsyncSession = Depends(get_db),
) -> dict[str, Any]:
    p = (
        await db.execute(select(Problem).where(Problem.id == problem_id, Problem.contest_id == contest_id))
    ).scalar_one_or_none()
    if not p:
        raise HTTPException(status_code=404, detail="Không tìm thấy bài thi.")
    return {
        "code": p.code,
        "title": p.title,
        "statement_md": p.statement_md,
        "input_desc": p.input_desc,
        "output_desc": p.output_desc,
        "constraints_md": p.constraints_md,
        "sample_io": p.sample_io,
        "max_score": p.max_score,
        "time_limit_ms": p.time_limit_ms,
        "memory_limit_mb": p.memory_limit_mb,
        "io_mode": p.io_mode,
        "input_filename": p.input_filename,
        "output_filename": p.output_filename,
        "checker_type": p.checker_type,
        "checker_config": p.checker_config,
        "allowed_languages": p.allowed_languages,
        "standard_solution_code": p.standard_solution_code,
        "standard_solution_lang": p.standard_solution_lang,
    }
