from __future__ import annotations

import hashlib
import shutil
import tempfile
from pathlib import Path
from typing import Any

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.config import get_settings
from app.judge.engine import _copy_compiled_artifacts, _execute_single_test, _find_case_insensitive_file
from app.judge.languages import build_execution_command, compile_source
from app.judge.sandbox import run_in_sandbox
from app.models import LanguageConfig, Problem, Submission, TestCase

settings = get_settings()


async def generate_test_inputs_with_generator(
    db: AsyncSession,
    *,
    problem: Problem,
    generator_code: str,
    generator_lang: str,
    count: int,
    name_prefix: str = "TEST",
    start_index: int = 1,
    score_per_test: float = 1.0,
    auto_generate_outputs: bool = True,
) -> dict[str, Any]:
    """Compile and run a data generator inside Bubblewrap sandbox to produce N test inputs."""
    build_dir = Path(tempfile.mkdtemp(prefix="ttj_gen_"))
    try:
        ext = ".py" if generator_lang == "python3" else (".c" if generator_lang == "c" else ".cpp")
        src = build_dir / f"gen{ext}"
        src.write_text(generator_code, encoding="utf-8")

        comp = compile_source(source_path=src, language_code=generator_lang, lang_cfg=None, build_dir=build_dir)
        if not comp.success:
            return {"ok": False, "error": f"Lỗi biên dịch chương trình sinh test:\n{comp.output}"}

        cmd_base, enforce_as = build_execution_command(
            language_code=generator_lang,
            compile_res=comp,
            lang_cfg=None,
            memory_limit_mb=512,
        )

        created_names: list[str] = []
        in_fname = problem.input_filename.strip() or (f"{problem.code}.INP" if problem.io_mode == "file" else "input.txt")

        for i in range(count):
            test_num = start_index + i
            tname = f"{name_prefix}{test_num:02d}"
            run_tmp = Path(tempfile.mkdtemp(prefix="ttj_gen_run_"))
            try:
                work_dir = run_tmp / "work"
                work_dir.mkdir(parents=True, exist_ok=True)
                _copy_compiled_artifacts(build_dir, work_dir, generator_lang)
                out_p = run_tmp / "gen.out"
                err_p = run_tmp / "gen.err"
                res = run_in_sandbox(
                    cmd=[*cmd_base, str(test_num)],
                    workdir=work_dir,
                    stdout_path=out_p,
                    stderr_path=err_p,
                    time_limit_ms=5000,
                    memory_limit_mb=512,
                    enforce_as_limit=enforce_as,
                )
                if res.status != "OK":
                    return {
                        "ok": False,
                        "error": f"Sinh {tname} thất bại ({res.status}): {res.stderr_preview or res.error_message}",
                        "created": created_names,
                    }

                dest_dir = settings.storage_path / "testcases" / problem.contest_id / problem.id / tname
                dest_dir.mkdir(parents=True, exist_ok=True)
                in_dest = dest_dir / in_fname
                shutil.copy2(out_p, in_dest)
                data = in_dest.read_bytes()

                tc = (
                    await db.execute(
                        select(TestCase).where(TestCase.problem_id == problem.id, TestCase.name == tname)
                    )
                ).scalar_one_or_none()
                if not tc:
                    tc = TestCase(
                        problem_id=problem.id,
                        name=tname,
                        score=score_per_test,
                        display_order=test_num,
                    )
                    db.add(tc)
                tc.input_path = str(in_dest)
                tc.input_size = len(data)
                tc.input_hash = hashlib.sha256(data).hexdigest()
                created_names.append(tname)
            finally:
                shutil.rmtree(run_tmp, ignore_errors=True)

        problem.test_version += 1
        problem.config_hash = problem.compute_config_hash()
        await db.commit()

        out_gen_report = None
        if auto_generate_outputs and problem.standard_solution_code.strip():
            out_gen_report = await generate_outputs_from_standard_solution(db, problem=problem)

        return {
            "ok": True,
            "created_count": len(created_names),
            "created": created_names,
            "outputs_report": out_gen_report,
        }
    finally:
        shutil.rmtree(build_dir, ignore_errors=True)


async def generate_outputs_from_standard_solution(
    db: AsyncSession,
    *,
    problem: Problem,
) -> dict[str, Any]:
    """Run the problem's standard solution in Bubblewrap sandbox to generate expected outputs."""
    if not problem.standard_solution_code.strip():
        return {"ok": False, "error": "Bài thi chưa có chương trình giải chuẩn."}

    lang = problem.standard_solution_lang or "cpp"
    lang_cfg = (await db.execute(select(LanguageConfig).where(LanguageConfig.code == lang))).scalar_one_or_none()
    tcs = list(
        (
            await db.execute(
                select(TestCase).where(TestCase.problem_id == problem.id).order_by(TestCase.display_order, TestCase.name)
            )
        ).scalars().all()
    )
    if not tcs:
        return {"ok": False, "error": "Bài thi chưa có bộ test nào."}

    build_dir = Path(tempfile.mkdtemp(prefix="ttj_std_"))
    try:
        ext = {"python3": ".py", "c": ".c", "pascal": ".pas", "java": ".java"}.get(lang, ".cpp")
        src = build_dir / f"std{ext}"
        src.write_text(problem.standard_solution_code, encoding="utf-8")

        comp = compile_source(source_path=src, language_code=lang, lang_cfg=lang_cfg, build_dir=build_dir)
        if not comp.success:
            return {"ok": False, "error": f"Biên dịch lời giải chuẩn thất bại:\n{comp.output}"}

        out_fname = problem.output_filename.strip() or (f"{problem.code}.OUT" if problem.io_mode == "file" else "output.txt")
        in_fname = problem.input_filename.strip() or f"{problem.code}.INP"

        generated = 0
        errors: list[str] = []

        for tc in tcs:
            if not tc.input_path or not Path(tc.input_path).exists():
                errors.append(f"{tc.name}: thiếu file Input.")
                continue
            run_tmp = Path(tempfile.mkdtemp(prefix="ttj_std_run_"))
            try:
                work_dir = run_tmp / "work"
                work_dir.mkdir(parents=True, exist_ok=True)
                _copy_compiled_artifacts(build_dir, work_dir, lang)

                inp = Path(tc.input_path)
                if problem.io_mode == "file":
                    shutil.copy2(inp, work_dir / in_fname)
                    if in_fname.lower() != in_fname:
                        shutil.copy2(inp, work_dir / in_fname.lower())

                stdout_p = run_tmp / "std.out"
                stderr_p = run_tmp / "std.err"
                cmd, enforce_as = build_execution_command(
                    language_code=lang,
                    compile_res=comp,
                    lang_cfg=lang_cfg,
                    memory_limit_mb=max(256, problem.memory_limit_mb + (lang_cfg.memory_bonus_mb if lang_cfg else 0)),
                )
                res = run_in_sandbox(
                    cmd=cmd,
                    workdir=work_dir,
                    stdin_path=inp,
                    stdout_path=stdout_p,
                    stderr_path=stderr_p,
                    time_limit_ms=max(2000, int(problem.time_limit_ms * (lang_cfg.time_multiplier if lang_cfg else 1.0))),
                    memory_limit_mb=max(256, problem.memory_limit_mb + (lang_cfg.memory_bonus_mb if lang_cfg else 0)),
                    enforce_as_limit=enforce_as,
                )
                if res.status != "OK":
                    errors.append(f"{tc.name}: lời giải chuẩn gặp {res.status} ({res.error_message})")
                    continue

                if problem.io_mode == "file":
                    produced = _find_case_insensitive_file(work_dir, out_fname)
                    if not produced:
                        errors.append(f"{tc.name}: lời giải chuẩn không tạo tệp '{out_fname}'.")
                        continue
                else:
                    produced = stdout_p

                dest_dir = Path(tc.input_path).parent
                out_dest = dest_dir / out_fname
                shutil.copy2(produced, out_dest)
                data = out_dest.read_bytes()
                tc.output_path = str(out_dest)
                tc.output_size = len(data)
                tc.output_hash = hashlib.sha256(data).hexdigest()
                generated += 1
            finally:
                shutil.rmtree(run_tmp, ignore_errors=True)

        problem.test_version += 1
        problem.config_hash = problem.compute_config_hash()
        old_subs = (await db.execute(select(Submission).where(Submission.problem_id == problem.id))).scalars().all()
        for s in old_subs:
            if s.status not in ("Pending", "NS"):
                s.is_stale = True
        await db.commit()
        return {"ok": len(errors) == 0, "generated": generated, "total": len(tcs), "errors": errors}
    finally:
        shutil.rmtree(build_dir, ignore_errors=True)


async def validate_standard_solution(
    db: AsyncSession,
    *,
    problem: Problem,
) -> dict[str, Any]:
    """Run the standard solution against all testcases to verify 100% AC before contest use."""
    if not problem.standard_solution_code.strip():
        return {"ok": False, "error": "Bài thi chưa có chương trình giải chuẩn."}

    lang = problem.standard_solution_lang or "cpp"
    lang_cfg = (await db.execute(select(LanguageConfig).where(LanguageConfig.code == lang))).scalar_one_or_none()
    tcs = list(
        (
            await db.execute(
                select(TestCase).where(TestCase.problem_id == problem.id).order_by(TestCase.display_order, TestCase.name)
            )
        ).scalars().all()
    )
    if not tcs:
        return {"ok": False, "error": "Bài thi chưa có bộ test nào để kiểm thử."}

    build_dir = Path(tempfile.mkdtemp(prefix="ttj_val_"))
    try:
        ext = {"python3": ".py", "c": ".c", "pascal": ".pas", "java": ".java"}.get(lang, ".cpp")
        src = build_dir / f"std{ext}"
        src.write_text(problem.standard_solution_code, encoding="utf-8")

        comp = compile_source(source_path=src, language_code=lang, lang_cfg=lang_cfg, build_dir=build_dir)
        if not comp.success:
            return {"ok": False, "compile_output": comp.output, "error": "Biên dịch lời giải chuẩn thất bại.", "results": []}

        results = []
        passed = 0
        for tc in tcs:
            r = _execute_single_test(
                problem=problem,
                tc=tc,
                language_code=lang,
                lang_cfg=lang_cfg,
                build_dir=build_dir,
                compile_res=comp,
            )
            if r["verdict"] == "AC":
                passed += 1
            results.append(
                {
                    "test_id": tc.id,
                    "test_name": tc.name,
                    "verdict": r["verdict"],
                    "score": r["score"],
                    "max_score": tc.score,
                    "time_ms": r["time_ms"],
                    "memory_kb": r["memory_kb"],
                    "message": r["checker_message"],
                }
            )

        return {
            "ok": passed == len(tcs),
            "passed": passed,
            "total": len(tcs),
            "compile_output": comp.output,
            "results": results,
        }
    finally:
        shutil.rmtree(build_dir, ignore_errors=True)
