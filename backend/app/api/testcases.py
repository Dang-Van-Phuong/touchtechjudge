from __future__ import annotations

import hashlib
import shutil
import tempfile
from pathlib import Path
from typing import Any

from fastapi import APIRouter, Depends, File, Form, HTTPException, Request, UploadFile, status
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import get_client_ip, require_teacher
from app.config import get_settings
from app.core.audit import write_audit_log
from app.core.zip_security import ZipSecurityError, safe_extract_zip
from app.database import get_db
from app.models import Contest, Problem, Submission, Subtask, TestCase, User
from app.schemas.common import (
    BulkTestCaseConfig,
    GenerateTestsRequest,
    SubtaskCreate,
    SubtaskOut,
    SubtaskUpdate,
    TestCaseCreate,
    TestCaseOut,
    TestCaseUpdate,
)
from app.services.testcase_gen import (
    generate_outputs_from_standard_solution,
    generate_test_inputs_with_generator,
    validate_standard_solution,
)
from app.services.themis_import import import_themis_tasks_dir

router = APIRouter(prefix="/api/contests/{contest_id}/testcases", tags=["Quản lý Bộ test"])
settings = get_settings()


def _tc_to_out(tc: TestCase) -> TestCaseOut:
    out = TestCaseOut.model_validate(tc)
    out.has_input = bool(tc.input_path and Path(tc.input_path).exists())
    out.has_output = bool(tc.output_path and Path(tc.output_path).exists())
    return out


async def _mark_problem_stale(db: AsyncSession, problem: Problem) -> None:
    problem.test_version += 1
    problem.config_hash = problem.compute_config_hash()
    subs = (await db.execute(select(Submission).where(Submission.problem_id == problem.id))).scalars().all()
    for s in subs:
        if s.status not in ("Pending", "NS"):
            s.is_stale = True


@router.get("/problems/{problem_id}")
async def list_problem_testcases(
    contest_id: str,
    problem_id: str,
    _user: User = Depends(require_teacher),
    db: AsyncSession = Depends(get_db),
) -> dict[str, Any]:
    prob = (
        await db.execute(select(Problem).where(Problem.id == problem_id, Problem.contest_id == contest_id))
    ).scalar_one_or_none()
    if not prob:
        raise HTTPException(status_code=404, detail="Không tìm thấy bài thi.")

    tcs = list(
        (
            await db.execute(
                select(TestCase).where(TestCase.problem_id == problem_id).order_by(TestCase.display_order, TestCase.name)
            )
        ).scalars().all()
    )
    subtasks = list(
        (
            await db.execute(select(Subtask).where(Subtask.problem_id == problem_id).order_by(Subtask.display_order))
        ).scalars().all()
    )

    tc_outs = [_tc_to_out(tc) for tc in tcs]
    total_test_score = round(sum(tc.score for tc in tcs), 4)
    score_mismatch = abs(total_test_score - prob.max_score) > 1e-3 if tcs else False

    # Detect duplicate inputs & missing IO
    seen: dict[str, str] = {}
    duplicates: list[str] = []
    missing_io: list[str] = []
    for tc in tcs:
        if not tc.input_path or not Path(tc.input_path).exists():
            missing_io.append(f"{tc.name} (thiếu Input)")
        if not tc.output_path or not Path(tc.output_path).exists():
            missing_io.append(f"{tc.name} (thiếu Output)")
        if tc.input_hash:
            if tc.input_hash in seen:
                duplicates.append(f"{tc.name} trùng Input với {seen[tc.input_hash]}")
            else:
                seen[tc.input_hash] = tc.name

    return {
        "problem": {
            "id": prob.id,
            "code": prob.code,
            "title": prob.title,
            "max_score": prob.max_score,
            "time_limit_ms": prob.time_limit_ms,
            "memory_limit_mb": prob.memory_limit_mb,
            "io_mode": prob.io_mode,
            "input_filename": prob.input_filename,
            "output_filename": prob.output_filename,
            "test_version": prob.test_version,
        },
        "total_test_score": total_test_score,
        "score_mismatch": score_mismatch,
        "duplicates": duplicates,
        "missing_io": missing_io,
        "subtasks": [SubtaskOut.model_validate(s) for s in subtasks],
        "test_cases": tc_outs,
    }


@router.post("/problems/{problem_id}", response_model=TestCaseOut, status_code=status.HTTP_201_CREATED)
async def create_testcase(
    contest_id: str,
    problem_id: str,
    payload: TestCaseCreate,
    request: Request,
    user: User = Depends(require_teacher),
    db: AsyncSession = Depends(get_db),
) -> TestCaseOut:
    prob = (
        await db.execute(select(Problem).where(Problem.id == problem_id, Problem.contest_id == contest_id))
    ).scalar_one_or_none()
    if not prob:
        raise HTTPException(status_code=404, detail="Không tìm thấy bài thi.")

    name = payload.name.strip()
    dup = (
        await db.execute(select(TestCase).where(TestCase.problem_id == problem_id, TestCase.name == name))
    ).scalar_one_or_none()
    if dup:
        raise HTTPException(status_code=409, detail=f"Test '{name}' đã tồn tại.")

    tdir = settings.storage_path / "testcases" / contest_id / problem_id / name
    tdir.mkdir(parents=True, exist_ok=True)
    in_name = prob.input_filename.strip() or (f"{prob.code}.INP" if prob.io_mode == "file" else "input.txt")
    out_name = prob.output_filename.strip() or (f"{prob.code}.OUT" if prob.io_mode == "file" else "output.txt")

    in_path = tdir / in_name
    out_path = tdir / out_name
    in_bytes = payload.input_content.encode("utf-8")
    out_bytes = payload.output_content.encode("utf-8")
    in_path.write_bytes(in_bytes)
    out_path.write_bytes(out_bytes)

    tc = TestCase(
        problem_id=problem_id,
        subtask_id=payload.subtask_id,
        name=name,
        input_path=str(in_path),
        output_path=str(out_path),
        input_size=len(in_bytes),
        output_size=len(out_bytes),
        input_hash=hashlib.sha256(in_bytes).hexdigest(),
        output_hash=hashlib.sha256(out_bytes).hexdigest(),
        score=payload.score,
        time_limit_ms=payload.time_limit_ms,
        memory_limit_mb=payload.memory_limit_mb,
        is_sample=payload.is_sample,
        is_hidden=payload.is_hidden,
        display_order=payload.display_order,
    )
    db.add(tc)
    await _mark_problem_stale(db, prob)
    await write_audit_log(
        db, user=user, contest_id=contest_id, action="testcase.create", resource_type="test_case", resource_id=tc.id,
        message=f"Thêm test '{name}' cho bài {prob.code}.", ip_address=get_client_ip(request)
    )
    await db.commit()
    return _tc_to_out(tc)


@router.get("/problems/{problem_id}/{tc_id}/io")
async def view_testcase_io(
    contest_id: str,
    problem_id: str,
    tc_id: str,
    max_bytes: int = 32768,
    _user: User = Depends(require_teacher),
    db: AsyncSession = Depends(get_db),
) -> dict[str, Any]:
    tc = (
        await db.execute(select(TestCase).where(TestCase.id == tc_id, TestCase.problem_id == problem_id))
    ).scalar_one_or_none()
    if not tc:
        raise HTTPException(status_code=404, detail="Không tìm thấy test case.")

    def read_limited(path_str: str | None) -> tuple[str, bool]:
        if not path_str or not Path(path_str).exists():
            return "", False
        data = Path(path_str).read_bytes()
        truncated = len(data) > max_bytes
        return data[:max_bytes].decode("utf-8", errors="replace"), truncated

    inp_text, inp_trunc = read_limited(tc.input_path)
    out_text, out_trunc = read_limited(tc.output_path)
    return {
        "id": tc.id,
        "name": tc.name,
        "input_content": inp_text,
        "input_truncated": inp_trunc,
        "input_size": tc.input_size,
        "output_content": out_text,
        "output_truncated": out_trunc,
        "output_size": tc.output_size,
    }


@router.patch("/problems/{problem_id}/{tc_id}", response_model=TestCaseOut)
async def update_testcase(
    contest_id: str,
    problem_id: str,
    tc_id: str,
    payload: TestCaseUpdate,
    request: Request,
    user: User = Depends(require_teacher),
    db: AsyncSession = Depends(get_db),
) -> TestCaseOut:
    prob = (
        await db.execute(select(Problem).where(Problem.id == problem_id, Problem.contest_id == contest_id))
    ).scalar_one_or_none()
    tc = (
        await db.execute(select(TestCase).where(TestCase.id == tc_id, TestCase.problem_id == problem_id))
    ).scalar_one_or_none()
    if not prob or not tc:
        raise HTTPException(status_code=404, detail="Không tìm thấy test case.")

    data = payload.model_dump(exclude_unset=True)
    if "input_content" in data and data["input_content"] is not None:
        tdir = settings.storage_path / "testcases" / contest_id / problem_id / tc.name
        tdir.mkdir(parents=True, exist_ok=True)
        in_p = Path(tc.input_path) if tc.input_path else (tdir / (prob.input_filename or "input.txt"))
        b = data["input_content"].encode("utf-8")
        in_p.write_bytes(b)
        tc.input_path = str(in_p)
        tc.input_size = len(b)
        tc.input_hash = hashlib.sha256(b).hexdigest()
    if "output_content" in data and data["output_content"] is not None:
        tdir = settings.storage_path / "testcases" / contest_id / problem_id / tc.name
        tdir.mkdir(parents=True, exist_ok=True)
        out_p = Path(tc.output_path) if tc.output_path else (tdir / (prob.output_filename or "output.txt"))
        b = data["output_content"].encode("utf-8")
        out_p.write_bytes(b)
        tc.output_path = str(out_p)
        tc.output_size = len(b)
        tc.output_hash = hashlib.sha256(b).hexdigest()

    for field in ("name", "score", "time_limit_ms", "memory_limit_mb", "subtask_id", "is_sample", "is_hidden", "display_order"):
        if field in data:
            setattr(tc, field, data[field])

    await _mark_problem_stale(db, prob)
    await write_audit_log(
        db, user=user, contest_id=contest_id, action="testcase.update", resource_type="test_case", resource_id=tc.id,
        message=f"Cập nhật test '{tc.name}' của bài {prob.code}.", ip_address=get_client_ip(request)
    )
    await db.commit()
    return _tc_to_out(tc)


@router.delete("/problems/{problem_id}/{tc_id}")
async def delete_testcase(
    contest_id: str,
    problem_id: str,
    tc_id: str,
    request: Request,
    user: User = Depends(require_teacher),
    db: AsyncSession = Depends(get_db),
) -> dict[str, str]:
    prob = (
        await db.execute(select(Problem).where(Problem.id == problem_id, Problem.contest_id == contest_id))
    ).scalar_one_or_none()
    tc = (
        await db.execute(select(TestCase).where(TestCase.id == tc_id, TestCase.problem_id == problem_id))
    ).scalar_one_or_none()
    if not prob or not tc:
        raise HTTPException(status_code=404, detail="Không tìm thấy test case.")
    name = tc.name
    await db.delete(tc)
    await _mark_problem_stale(db, prob)
    await write_audit_log(
        db, user=user, contest_id=contest_id, action="testcase.delete", resource_type="test_case", resource_id=tc_id,
        message=f"Xóa test '{name}' của bài {prob.code}.", ip_address=get_client_ip(request), severity="warning"
    )
    await db.commit()
    return {"message": f"Đã xóa test {name}."}


@router.post("/problems/{problem_id}/bulk-config")
async def bulk_configure_testcases(
    contest_id: str,
    problem_id: str,
    payload: BulkTestCaseConfig,
    request: Request,
    user: User = Depends(require_teacher),
    db: AsyncSession = Depends(get_db),
) -> dict[str, Any]:
    prob = (
        await db.execute(select(Problem).where(Problem.id == problem_id, Problem.contest_id == contest_id))
    ).scalar_one_or_none()
    if not prob:
        raise HTTPException(status_code=404, detail="Không tìm thấy bài thi.")

    q = select(TestCase).where(TestCase.problem_id == problem_id)
    if payload.test_ids:
        q = q.where(TestCase.id.in_(payload.test_ids))
    tcs = list((await db.execute(q)).scalars().all())
    if not tcs:
        return {"updated": 0}

    even_score = round(prob.max_score / len(tcs), 4) if payload.distribute_evenly else None
    for tc in tcs:
        if even_score is not None:
            tc.score = even_score
        elif payload.score is not None:
            tc.score = payload.score
        if payload.time_limit_ms is not None:
            tc.time_limit_ms = payload.time_limit_ms if payload.time_limit_ms > 0 else None
        if payload.memory_limit_mb is not None:
            tc.memory_limit_mb = payload.memory_limit_mb if payload.memory_limit_mb > 0 else None
        if payload.is_hidden is not None:
            tc.is_hidden = payload.is_hidden
        if payload.subtask_id is not None:
            tc.subtask_id = payload.subtask_id if payload.subtask_id != "" else None

    await _mark_problem_stale(db, prob)
    await write_audit_log(
        db, user=user, contest_id=contest_id, action="testcase.bulk_config", resource_type="problem", resource_id=prob.id,
        message=f"Áp dụng cấu hình chung cho {len(tcs)} test của bài {prob.code}.", ip_address=get_client_ip(request)
    )
    await db.commit()
    return {"updated": len(tcs)}


# --- Subtasks ---
@router.post("/problems/{problem_id}/subtasks", response_model=SubtaskOut, status_code=status.HTTP_201_CREATED)
async def create_subtask(
    contest_id: str,
    problem_id: str,
    payload: SubtaskCreate,
    _user: User = Depends(require_teacher),
    db: AsyncSession = Depends(get_db),
) -> SubtaskOut:
    st = Subtask(
        problem_id=problem_id,
        code=payload.code.strip().upper(),
        name=payload.name.strip(),
        points=payload.points,
        scoring_mode=payload.scoring_mode,
        display_order=payload.display_order,
    )
    db.add(st)
    await db.commit()
    return SubtaskOut.model_validate(st)


@router.patch("/problems/{problem_id}/subtasks/{subtask_id}", response_model=SubtaskOut)
async def update_subtask(
    contest_id: str,
    problem_id: str,
    subtask_id: str,
    payload: SubtaskUpdate,
    _user: User = Depends(require_teacher),
    db: AsyncSession = Depends(get_db),
) -> SubtaskOut:
    st = (
        await db.execute(select(Subtask).where(Subtask.id == subtask_id, Subtask.problem_id == problem_id))
    ).scalar_one_or_none()
    if not st:
        raise HTTPException(status_code=404, detail="Không tìm thấy subtask.")
    for k, v in payload.model_dump(exclude_unset=True).items():
        setattr(st, k, v)
    await db.commit()
    return SubtaskOut.model_validate(st)


@router.delete("/problems/{problem_id}/subtasks/{subtask_id}")
async def delete_subtask(
    contest_id: str,
    problem_id: str,
    subtask_id: str,
    _user: User = Depends(require_teacher),
    db: AsyncSession = Depends(get_db),
) -> dict[str, str]:
    st = (
        await db.execute(select(Subtask).where(Subtask.id == subtask_id, Subtask.problem_id == problem_id))
    ).scalar_one_or_none()
    if not st:
        raise HTTPException(status_code=404, detail="Không tìm thấy subtask.")
    await db.delete(st)
    await db.commit()
    return {"message": "Đã xóa subtask."}


# --- Themis ZIP & Folder Import ---
@router.post("/import-zip")
async def import_themis_tests_zip(
    contest_id: str,
    request: Request,
    file: UploadFile = File(...),
    problem_id: str | None = Form(default=None),
    user: User = Depends(require_teacher),
    db: AsyncSession = Depends(get_db),
) -> dict[str, Any]:
    contest = (await db.execute(select(Contest).where(Contest.id == contest_id))).scalar_one_or_none()
    if not contest:
        raise HTTPException(status_code=404, detail="Không tìm thấy kỳ thi.")
    if contest.is_locked:
        raise HTTPException(status_code=423, detail="Kỳ thi đang bị khóa.")

    tmp_zip = Path(tempfile.mktemp(suffix=".zip"))
    tmp_dir = Path(tempfile.mkdtemp(prefix="ttj_tasks_zip_"))
    try:
        with open(tmp_zip, "wb") as f:
            shutil.copyfileobj(file.file, f)
        safe_extract_zip(tmp_zip, tmp_dir)
        report = await import_themis_tasks_dir(db, contest, tmp_dir, target_problem_id=problem_id or None)
        await write_audit_log(
            db, user=user, contest_id=contest_id, action="testcase.import_zip", resource_type="contest", resource_id=contest_id,
            message=f"Nhập bộ test ZIP '{file.filename}': {report['tests_imported']} test.",
            detail_json=report, ip_address=get_client_ip(request),
        )
        await db.commit()
        return report
    except ZipSecurityError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    finally:
        tmp_zip.unlink(missing_ok=True)
        shutil.rmtree(tmp_dir, ignore_errors=True)


@router.post("/import-folder")
async def import_themis_tests_folder(
    contest_id: str,
    request: Request,
    files: list[UploadFile] = File(...),
    relative_paths: list[str] = Form(default=[]),
    problem_id: str | None = Form(default=None),
    user: User = Depends(require_teacher),
    db: AsyncSession = Depends(get_db),
) -> dict[str, Any]:
    contest = (await db.execute(select(Contest).where(Contest.id == contest_id))).scalar_one_or_none()
    if not contest:
        raise HTTPException(status_code=404, detail="Không tìm thấy kỳ thi.")

    tmp_dir = Path(tempfile.mkdtemp(prefix="ttj_tasks_dir_"))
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
        report = await import_themis_tasks_dir(db, contest, tmp_dir, target_problem_id=problem_id or None)
        await write_audit_log(
            db, user=user, contest_id=contest_id, action="testcase.import_folder", resource_type="contest", resource_id=contest_id,
            message=f"Nhập thư mục bộ test ({len(files)} tệp): {report['tests_imported']} test.",
            ip_address=get_client_ip(request),
        )
        await db.commit()
        return report
    finally:
        shutil.rmtree(tmp_dir, ignore_errors=True)


# --- Generator & Standard Solution Validation ---
@router.post("/problems/{problem_id}/generate")
async def generate_tests(
    contest_id: str,
    problem_id: str,
    payload: GenerateTestsRequest,
    request: Request,
    user: User = Depends(require_teacher),
    db: AsyncSession = Depends(get_db),
) -> dict[str, Any]:
    prob = (
        await db.execute(select(Problem).where(Problem.id == problem_id, Problem.contest_id == contest_id))
    ).scalar_one_or_none()
    if not prob:
        raise HTTPException(status_code=404, detail="Không tìm thấy bài thi.")
    res = await generate_test_inputs_with_generator(
        db,
        problem=prob,
        generator_code=payload.generator_code,
        generator_lang=payload.generator_lang,
        count=payload.count,
        name_prefix=payload.name_prefix,
        start_index=payload.start_index,
        score_per_test=payload.score_per_test,
        auto_generate_outputs=payload.auto_generate_outputs,
    )
    await write_audit_log(
        db, user=user, contest_id=contest_id, action="testcase.generate", resource_type="problem", resource_id=prob.id,
        message=f"Sinh {payload.count} test bằng chương trình tạo dữ liệu cho bài {prob.code}.",
        ip_address=get_client_ip(request),
    )
    await db.commit()
    return res


@router.post("/problems/{problem_id}/generate-outputs")
async def generate_outputs_std(
    contest_id: str,
    problem_id: str,
    request: Request,
    user: User = Depends(require_teacher),
    db: AsyncSession = Depends(get_db),
) -> dict[str, Any]:
    prob = (
        await db.execute(select(Problem).where(Problem.id == problem_id, Problem.contest_id == contest_id))
    ).scalar_one_or_none()
    if not prob:
        raise HTTPException(status_code=404, detail="Không tìm thấy bài thi.")
    res = await generate_outputs_from_standard_solution(db, problem=prob)
    await write_audit_log(
        db, user=user, contest_id=contest_id, action="testcase.generate_outputs", resource_type="problem", resource_id=prob.id,
        message=f"Sinh Output từ lời giải chuẩn cho bài {prob.code}.", ip_address=get_client_ip(request)
    )
    await db.commit()
    return res


@router.post("/problems/{problem_id}/validate-standard")
async def validate_std_solution(
    contest_id: str,
    problem_id: str,
    _user: User = Depends(require_teacher),
    db: AsyncSession = Depends(get_db),
) -> dict[str, Any]:
    prob = (
        await db.execute(select(Problem).where(Problem.id == problem_id, Problem.contest_id == contest_id))
    ).scalar_one_or_none()
    if not prob:
        raise HTTPException(status_code=404, detail="Không tìm thấy bài thi.")
    return await validate_standard_solution(db, problem=prob)
