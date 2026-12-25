from __future__ import annotations

import shutil
import tempfile
from dataclasses import dataclass
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.config import get_settings
from app.core.events import publish_event
from app.judge.checkers import CheckResult, compare_outputs
from app.judge.languages import CompileResult, build_execution_command, compile_source
from app.judge.sandbox import run_in_sandbox
from app.models import (
    Contest,
    LanguageConfig,
    Problem,
    Submission,
    Subtask,
    TestCase,
    JudgeRun,
    TestCaseResult,
)

settings = get_settings()


def _find_case_insensitive_file(directory: Path, target_name: str) -> Path | None:
    direct = directory / target_name
    if direct.exists():
        return direct
    lower_target = target_name.lower()
    for p in directory.iterdir():
        if p.is_file() and p.name.lower() == lower_target:
            return p
    return None


def _copy_compiled_artifacts(build_dir: Path, run_dir: Path, language_code: str) -> None:
    if language_code in ("cpp", "c", "pascal"):
        src = build_dir / "solution"
        if src.exists():
            shutil.copy2(src, run_dir / "solution")
    elif language_code == "python3":
        src = build_dir / "solution.py"
        if src.exists():
            shutil.copy2(src, run_dir / "solution.py")
    elif language_code == "java":
        for cls in build_dir.glob("*.class"):
            shutil.copy2(cls, run_dir / cls.name)
    elif language_code == "output_only":
        src = build_dir / "output.txt"
        if src.exists():
            shutil.copy2(src, run_dir / "output.txt")
    else:
        for item in build_dir.iterdir():
            if item.is_file() and item.name not in ("compile.out", "compile.err"):
                shutil.copy2(item, run_dir / item.name)


def _run_custom_checker_in_sandbox(
    *,
    checker_build_dir: Path,
    checker_lang: str,
    checker_compile_res: CompileResult,
    input_path: Path,
    expected_path: Path,
    actual_path: Path,
    test_dir_original: Path,
    output_filename: str,
) -> CheckResult:
    """
    Execute a teacher-supplied Custom Checker inside Bubblewrap sandbox with
    read-only test files and no network access.
    Supports:
      1) Standard CLI: checker /test_ro/input /act_ro/actual /test_ro/expected
      2) Themis C7External style: stdout lines with last line float 0.0..1.0
    """
    tmp_root = Path(tempfile.mkdtemp(prefix="ttj_chk_"))
    try:
        work_dir = tmp_root / "work"
        work_dir.mkdir(parents=True, exist_ok=True)
        _copy_compiled_artifacts(checker_build_dir, work_dir, checker_lang)

        # Stage read-only copies of single test's input, expected, actual
        test_ro = tmp_root / "test_ro"
        test_ro.mkdir(parents=True, exist_ok=True)
        act_ro = tmp_root / "act_ro"
        act_ro.mkdir(parents=True, exist_ok=True)

        in_name = input_path.name
        exp_name = expected_path.name
        out_name = output_filename or exp_name

        if input_path.exists():
            shutil.copy2(input_path, test_ro / in_name)
        if expected_path.exists():
            shutil.copy2(expected_path, test_ro / exp_name)
        if actual_path.exists():
            shutil.copy2(actual_path, act_ro / out_name)

        # Provide Themis C7External stdin (2 lines: test dir, contestant dir)
        chk_stdin = tmp_root / "checker.in"
        chk_stdin.write_text("/test_ro\n/act_ro\n", encoding="utf-8")
        chk_stdout = tmp_root / "checker.out"
        chk_stderr = tmp_root / "checker.err"

        base_cmd, enforce_as = build_execution_command(
            language_code=checker_lang,
            compile_res=checker_compile_res,
            lang_cfg=None,
            memory_limit_mb=512,
        )
        full_cmd = [
            *base_cmd,
            f"/test_ro/{in_name}",
            f"/act_ro/{out_name}",
            f"/test_ro/{exp_name}",
        ]

        res = run_in_sandbox(
            cmd=full_cmd,
            workdir=work_dir,
            stdin_path=chk_stdin,
            stdout_path=chk_stdout,
            stderr_path=chk_stderr,
            ro_binds=[(test_ro, "/test_ro"), (act_ro, "/act_ro")],
            time_limit_ms=5000,
            memory_limit_mb=512,
            enforce_as_limit=enforce_as,
        )
        if res.is_system_error:
            return CheckResult("IE", 0.0, f"Lỗi sandbox khi chạy Custom Checker: {res.error_message}")
        if res.status == "TLE":
            return CheckResult("IE", 0.0, "Custom Checker vượt quá giới hạn thời gian (5s).")
        if res.status == "MLE":
            return CheckResult("IE", 0.0, "Custom Checker vượt quá giới hạn bộ nhớ.")

        out_lines = [l.strip() for l in res.stdout_preview.splitlines() if l.strip()]
        err_msg = res.stderr_preview.strip()

        # Check Themis C7External / score-on-last-line float format
        if out_lines:
            try:
                ratio = float(out_lines[-1])
                if 0.0 <= ratio <= 1.0:
                    comment = " | ".join(out_lines[:-1]) or err_msg or "Đánh giá bởi Custom Checker."
                    if ratio >= 1.0 - 1e-9:
                        return CheckResult("AC", 1.0, comment)
                    if ratio <= 1e-9:
                        return CheckResult("WA", 0.0, comment)
                    return CheckResult("PC", ratio, comment)
            except ValueError:
                pass

        # Standard exit code convention (testlib / CLI)
        if res.exit_code == 0:
            return CheckResult("AC", 1.0, err_msg or " ".join(out_lines) or "Custom Checker chấp nhận kết quả.")
        if res.exit_code == 1:
            return CheckResult("WA", 0.0, err_msg or " ".join(out_lines) or "Custom Checker báo sai kết quả.")
        if res.exit_code == 2:
            return CheckResult("PE", 0.0, err_msg or " ".join(out_lines) or "Custom Checker báo sai định dạng.")
        return CheckResult("IE", 0.0, f"Custom Checker thoát mã lỗi {res.exit_code}: {err_msg}")
    finally:
        shutil.rmtree(tmp_root, ignore_errors=True)


def _execute_single_test(
    *,
    problem: Problem,
    tc: TestCase,
    language_code: str,
    lang_cfg: LanguageConfig | None,
    build_dir: Path,
    compile_res: CompileResult,
    checker_build_dir: Path | None = None,
    checker_lang: str = "cpp",
    checker_compile_res: CompileResult | None = None,
) -> dict[str, Any]:
    """Run one test case in a completely fresh ephemeral directory and clean up immediately."""
    run_tmp = Path(tempfile.mkdtemp(prefix="ttj_run_"))
    try:
        work_dir = run_tmp / "work"
        work_dir.mkdir(parents=True, exist_ok=True)
        _copy_compiled_artifacts(build_dir, work_dir, language_code)

        input_path = Path(tc.input_path) if tc.input_path else None
        expected_path = Path(tc.output_path) if tc.output_path else None

        if not expected_path or not expected_path.exists():
            return {
                "verdict": "IE",
                "ratio": 0.0,
                "score": 0.0,
                "time_ms": 0,
                "memory_kb": 0,
                "exit_code": 0,
                "signal": 0,
                "checker_message": "Test thiếu file đáp án (Expected Output).",
                "actual_output_preview": "",
                "stderr_preview": "",
                "is_system_error": True,
            }

        # Output-only mode skips program execution
        if problem.checker_type == "output_only" or language_code == "output_only":
            actual_path = work_dir / "output.txt"
            chk = compare_outputs(
                checker_type="token",
                checker_config=problem.checker_config or {},
                expected_path=expected_path,
                actual_path=actual_path,
            )
            preview = actual_path.read_text(encoding="utf-8", errors="replace")[:4096] if actual_path.exists() else ""
            return {
                "verdict": chk.verdict,
                "ratio": chk.ratio,
                "score": round(tc.score * chk.ratio, 4),
                "time_ms": 0,
                "memory_kb": 0,
                "exit_code": 0,
                "signal": 0,
                "checker_message": chk.message,
                "actual_output_preview": preview,
                "stderr_preview": "",
                "is_system_error": chk.verdict == "IE",
            }

        if not input_path or not input_path.exists():
            return {
                "verdict": "IE",
                "ratio": 0.0,
                "score": 0.0,
                "time_ms": 0,
                "memory_kb": 0,
                "exit_code": 0,
                "signal": 0,
                "checker_message": "Test thiếu file dữ liệu vào (Input).",
                "actual_output_preview": "",
                "stderr_preview": "",
                "is_system_error": True,
            }

        # Calculate effective limits (per-test override + language multiplier/bonus)
        base_tl = tc.time_limit_ms if tc.time_limit_ms is not None else problem.time_limit_ms
        base_ml = tc.memory_limit_mb if tc.memory_limit_mb is not None else problem.memory_limit_mb
        time_mult = lang_cfg.time_multiplier if lang_cfg else 1.0
        mem_bonus = lang_cfg.memory_bonus_mb if lang_cfg else 0
        eff_tl = max(100, int(base_tl * time_mult))
        eff_ml = max(32, int(base_ml + mem_bonus))

        stdout_file = run_tmp / "prog.stdout"
        stderr_file = run_tmp / "prog.stderr"

        # Prepare I/O (both File .INP/.OUT and Stdio supported)
        stdin_for_proc: Path | None = None
        if problem.io_mode == "file":
            in_fname = problem.input_filename.strip() or f"{problem.code}.INP"
            shutil.copy2(input_path, work_dir / in_fname)
            # Also copy lowercase alias just in case contestant uses lowercase filename on Linux
            if in_fname.lower() != in_fname:
                shutil.copy2(input_path, work_dir / in_fname.lower())
            stdin_for_proc = input_path  # Also attach stdin as convenience fallback
        else:
            stdin_for_proc = input_path

        cmd, enforce_as = build_execution_command(
            language_code=language_code,
            compile_res=compile_res,
            lang_cfg=lang_cfg,
            memory_limit_mb=eff_ml,
        )

        exec_res = run_in_sandbox(
            cmd=cmd,
            workdir=work_dir,
            stdin_path=stdin_for_proc,
            stdout_path=stdout_file,
            stderr_path=stderr_file,
            time_limit_ms=eff_tl,
            memory_limit_mb=eff_ml,
            enforce_as_limit=enforce_as,
        )

        if exec_res.status != "OK":
            return {
                "verdict": exec_res.status,
                "ratio": 0.0,
                "score": 0.0,
                "time_ms": exec_res.time_ms,
                "memory_kb": exec_res.memory_kb,
                "exit_code": exec_res.exit_code,
                "signal": exec_res.signal_num,
                "checker_message": exec_res.error_message,
                "actual_output_preview": exec_res.stdout_preview[:4096],
                "stderr_preview": exec_res.stderr_preview[:4096],
                "is_system_error": exec_res.is_system_error,
            }

        # Locate actual output
        if problem.io_mode == "file":
            out_fname = problem.output_filename.strip() or f"{problem.code}.OUT"
            actual_path = _find_case_insensitive_file(work_dir, out_fname)
            if actual_path is None:
                return {
                    "verdict": "WA",
                    "ratio": 0.0,
                    "score": 0.0,
                    "time_ms": exec_res.time_ms,
                    "memory_kb": exec_res.memory_kb,
                    "exit_code": exec_res.exit_code,
                    "signal": exec_res.signal_num,
                    "checker_message": f"Không tìm thấy tệp đầu ra '{out_fname}'.",
                    "actual_output_preview": exec_res.stdout_preview[:4096],
                    "stderr_preview": exec_res.stderr_preview[:4096],
                    "is_system_error": False,
                }
        else:
            actual_path = stdout_file

        actual_preview = actual_path.read_text(encoding="utf-8", errors="replace")[:4096]

        # Run checker
        if problem.checker_type == "custom":
            if not checker_build_dir or not checker_compile_res or not checker_compile_res.success:
                chk = CheckResult("IE", 0.0, "Custom Checker chưa được biên dịch hợp lệ.")
            else:
                chk = _run_custom_checker_in_sandbox(
                    checker_build_dir=checker_build_dir,
                    checker_lang=checker_lang,
                    checker_compile_res=checker_compile_res,
                    input_path=input_path,
                    expected_path=expected_path,
                    actual_path=actual_path,
                    test_dir_original=input_path.parent,
                    output_filename=problem.output_filename.strip() or expected_path.name,
                )
        else:
            chk = compare_outputs(
                checker_type=problem.checker_type,
                checker_config=problem.checker_config or {},
                expected_path=expected_path,
                actual_path=actual_path,
            )

        return {
            "verdict": chk.verdict,
            "ratio": chk.ratio,
            "score": round(tc.score * chk.ratio, 4),
            "time_ms": exec_res.time_ms,
            "memory_kb": exec_res.memory_kb,
            "exit_code": exec_res.exit_code,
            "signal": exec_res.signal_num,
            "checker_message": chk.message,
            "actual_output_preview": actual_preview,
            "stderr_preview": exec_res.stderr_preview[:4096],
            "is_system_error": chk.verdict == "IE",
        }
    finally:
        shutil.rmtree(run_tmp, ignore_errors=True)


def _aggregate_scores(
    test_cases: list[TestCase],
    subtasks: list[Subtask],
    results_by_tc_id: dict[str, dict[str, Any]],
    problem_max_score: float,
) -> tuple[float, str, int]:
    """
    Compute total score (handling Subtask all_or_nothing / min_ratio / sum_of_tests)
    and overall verdict.
    """
    passed = sum(1 for r in results_by_tc_id.values() if r["verdict"] == "AC")
    total_tests = len(test_cases)

    if not subtasks:
        total_score = sum(r["score"] for r in results_by_tc_id.values())
    else:
        subtask_map = {s.id: s for s in subtasks}
        grouped: dict[str | None, list[TestCase]] = {}
        for tc in test_cases:
            grouped.setdefault(tc.subtask_id, []).append(tc)

        total_score = 0.0
        for st_id, tcs in grouped.items():
            if st_id is None or st_id not in subtask_map:
                total_score += sum(results_by_tc_id[tc.id]["score"] for tc in tcs if tc.id in results_by_tc_id)
                continue
            st = subtask_map[st_id]
            ratios = [results_by_tc_id[tc.id]["ratio"] for tc in tcs if tc.id in results_by_tc_id]
            if not ratios:
                continue
            if st.scoring_mode == "all_or_nothing":
                if all(r >= 1.0 - 1e-9 for r in ratios):
                    total_score += st.points
            elif st.scoring_mode == "min_ratio":
                total_score += st.points * min(ratios)
            else:
                # sum_of_tests
                total_score += sum(results_by_tc_id[tc.id]["score"] for tc in tcs if tc.id in results_by_tc_id)

    total_score = round(min(total_score, problem_max_score) if problem_max_score > 0 else total_score, 4)

    verdicts = [r["verdict"] for r in results_by_tc_id.values()]
    if any(v == "IE" for v in verdicts):
        overall = "IE"
    elif passed == total_tests and total_tests > 0:
        overall = "AC"
    elif total_score > 0:
        overall = "PC"
    else:
        # First failing verdict priority
        for prio in ("TLE", "MLE", "OLE", "RE", "PE", "WA"):
            if prio in verdicts:
                overall = prio
                break
        else:
            overall = "WA"

    return total_score, overall, passed


async def judge_submission(
    db: AsyncSession,
    submission_id: str,
    *,
    worker_id: str = "local-worker",
    trigger_reason: str = "initial",
) -> JudgeRun:
    """
    Full 15-step real judging pipeline.
    Never modifies original source files; appends an immutable JudgeRun history record.
    """
    sub = (await db.execute(select(Submission).where(Submission.id == submission_id))).scalar_one_or_none()
    if not sub:
        raise ValueError(f"Không tìm thấy bài nộp {submission_id}")

    problem = (await db.execute(select(Problem).where(Problem.id == sub.problem_id))).scalar_one_or_none()
    if not problem:
        raise ValueError(f"Không tìm thấy bài thi {sub.problem_id}")

    contest = (await db.execute(select(Contest).where(Contest.id == sub.contest_id))).scalar_one_or_none()
    lang_cfg = (
        await db.execute(select(LanguageConfig).where(LanguageConfig.code == sub.language_code))
    ).scalar_one_or_none()

    test_cases = list(
        (
            await db.execute(
                select(TestCase)
                .where(TestCase.problem_id == problem.id)
                .order_by(TestCase.display_order, TestCase.name)
            )
        ).scalars().all()
    )
    subtasks = list(
        (
            await db.execute(
                select(Subtask).where(Subtask.problem_id == problem.id).order_by(Subtask.display_order)
            )
        ).scalars().all()
    )

    prev_runs = (
        await db.execute(select(func.count(JudgeRun.id)).where(JudgeRun.submission_id == sub.id))
    ).scalar() or 0

    run = JudgeRun(
        submission_id=sub.id,
        contest_id=sub.contest_id,
        problem_id=problem.id,
        contestant_id=sub.contestant_id,
        run_number=prev_runs + 1,
        trigger_reason=trigger_reason,
        worker_id=worker_id,
        problem_config_hash=problem.config_hash,
        problem_test_version=problem.test_version,
        status="Judging",
        verdict="Judging",
        max_score=problem.max_score,
        total_tests=len(test_cases),
        started_at=datetime.now(timezone.utc),
    )
    db.add(run)
    sub.status = "Judging"
    sub.latest_run_id = run.id
    await db.commit()

    await publish_event(
        "judge_started",
        {
            "contest_id": sub.contest_id,
            "submission_id": sub.id,
            "judge_run_id": run.id,
            "worker_id": worker_id,
            "problem_code": problem.code,
        },
    )

    build_dir = Path(tempfile.mkdtemp(prefix="ttj_build_"))
    checker_build_dir: Path | None = None

    try:
        # Step 1: Validate source file & allowed languages
        source_path = Path(sub.stored_path)
        if not source_path.exists():
            run.status = "IE"
            run.verdict = "IE"
            run.compile_status = "error"
            run.system_error = f"Không tìm thấy tệp mã nguồn gốc tại {sub.stored_path}."
            return await _finalize_run(db, sub, run)

        allowed = problem.allowed_languages or (contest.allowed_languages if contest else [])
        if allowed and sub.language_code != "output_only" and sub.language_code not in allowed:
            run.status = "CE"
            run.verdict = "CE"
            run.compile_status = "error"
            run.compile_output = f"Ngôn ngữ '{sub.language_code}' không được phép sử dụng cho bài thi {problem.code}."
            return await _finalize_run(db, sub, run)

        if not test_cases:
            run.status = "IE"
            run.verdict = "IE"
            run.compile_status = "skipped"
            run.system_error = f"Bài thi {problem.code} chưa có bộ test nào để chấm."
            return await _finalize_run(db, sub, run)

        # Step 2: Compile submission in sandbox
        comp = compile_source(
            source_path=source_path,
            language_code=sub.language_code,
            lang_cfg=lang_cfg,
            build_dir=build_dir,
        )
        run.compile_output = comp.output
        if comp.is_system_error:
            run.status = "IE"
            run.verdict = "IE"
            run.compile_status = "error"
            run.system_error = comp.output
            return await _finalize_run(db, sub, run)
        if not comp.success:
            run.status = "CE"
            run.verdict = "CE"
            run.compile_status = "error"
            return await _finalize_run(db, sub, run)
        run.compile_status = "ok"

        # Step 3: Compile Custom Checker if configured
        checker_compile_res: CompileResult | None = None
        checker_lang = "cpp"
        if problem.checker_type == "custom":
            cfg = problem.checker_config or {}
            checker_lang = cfg.get("custom_checker_lang", "cpp")
            checker_code = cfg.get("custom_checker_code", "")
            checker_path_str = cfg.get("custom_checker_path")
            checker_build_dir = Path(tempfile.mkdtemp(prefix="ttj_chk_build_"))
            chk_src: Path | None = None
            if checker_path_str and Path(checker_path_str).exists():
                chk_src = Path(checker_path_str)
            elif checker_code.strip():
                ext = ".py" if checker_lang == "python3" else ".cpp"
                chk_src = checker_build_dir / f"checker_src{ext}"
                chk_src.write_text(checker_code, encoding="utf-8")
            if not chk_src:
                run.status = "IE"
                run.verdict = "IE"
                run.system_error = "Bài thi chọn Custom Checker nhưng chưa có mã nguồn trình chấm."
                return await _finalize_run(db, sub, run)

            checker_compile_res = compile_source(
                source_path=chk_src,
                language_code=checker_lang,
                lang_cfg=None,
                build_dir=checker_build_dir,
            )
            if not checker_compile_res.success:
                run.status = "IE"
                run.verdict = "IE"
                run.system_error = f"Biên dịch Custom Checker thất bại:\n{checker_compile_res.output}"
                return await _finalize_run(db, sub, run)

        # Step 4: Execute each test case in isolated ephemeral sandbox
        results_by_tc_id: dict[str, dict[str, Any]] = {}
        max_time = 0
        max_mem = 0
        stop_early = bool((contest.grading_rules or {}).get("stop_on_first_failure", False)) if contest else False

        for idx, tc in enumerate(test_cases, start=1):
            t_res = _execute_single_test(
                problem=problem,
                tc=tc,
                language_code=sub.language_code,
                lang_cfg=lang_cfg,
                build_dir=build_dir,
                compile_res=comp,
                checker_build_dir=checker_build_dir,
                checker_lang=checker_lang,
                checker_compile_res=checker_compile_res,
            )
            results_by_tc_id[tc.id] = t_res
            max_time = max(max_time, t_res["time_ms"])
            max_mem = max(max_mem, t_res["memory_kb"])

            db.add(
                TestCaseResult(
                    judge_run_id=run.id,
                    test_case_id=tc.id,
                    test_name=tc.name,
                    subtask_id=tc.subtask_id,
                    verdict=t_res["verdict"],
                    score=t_res["score"],
                    max_score=tc.score,
                    time_ms=t_res["time_ms"],
                    memory_kb=t_res["memory_kb"],
                    exit_code=t_res["exit_code"],
                    signal=t_res["signal"],
                    checker_message=t_res["checker_message"],
                    actual_output_preview=t_res["actual_output_preview"],
                    stderr_preview=t_res["stderr_preview"],
                    is_system_error=t_res["is_system_error"],
                    display_order=idx,
                )
            )
            if stop_early and t_res["verdict"] != "AC":
                break

        # Step 5: Aggregate score & verdict
        total_score, overall_verdict, passed = _aggregate_scores(
            test_cases=test_cases,
            subtasks=subtasks,
            results_by_tc_id=results_by_tc_id,
            problem_max_score=problem.max_score,
        )
        run.score = total_score
        run.max_score = problem.max_score
        run.passed_tests = passed
        run.total_tests = len(test_cases)
        run.max_time_ms = max_time
        run.max_memory_kb = max_mem
        run.status = overall_verdict
        run.verdict = overall_verdict

        return await _finalize_run(db, sub, run)
    except Exception as exc:
        run.status = "IE"
        run.verdict = "IE"
        run.system_error = f"Lỗi hệ thống trong quá trình chấm: {exc}"
        return await _finalize_run(db, sub, run)
    finally:
        shutil.rmtree(build_dir, ignore_errors=True)
        if checker_build_dir:
            shutil.rmtree(checker_build_dir, ignore_errors=True)


async def _finalize_run(db: AsyncSession, sub: Submission, run: JudgeRun) -> JudgeRun:
    run.finished_at = datetime.now(timezone.utc)
    sub.status = run.verdict
    sub.score = run.score
    sub.max_score = run.max_score
    sub.passed_tests = run.passed_tests
    sub.total_tests = run.total_tests
    sub.max_time_ms = run.max_time_ms
    sub.max_memory_kb = run.max_memory_kb
    sub.latest_run_id = run.id
    sub.is_stale = False
    sub.problem_config_hash = run.problem_config_hash
    await db.commit()

    await publish_event(
        "judge_completed",
        {
            "contest_id": sub.contest_id,
            "submission_id": sub.id,
            "judge_run_id": run.id,
            "verdict": run.verdict,
            "score": run.score,
            "max_score": run.max_score,
            "passed_tests": run.passed_tests,
            "total_tests": run.total_tests,
            "worker_id": run.worker_id,
        },
    )
    return run


async def run_single_test_preview(
    db: AsyncSession,
    *,
    problem: Problem,
    tc: TestCase,
    source_code: str,
    language_code: str,
) -> dict[str, Any]:
    """Run one submission or code snippet on a single test case without overwriting contest scores."""
    lang_cfg = (
        await db.execute(select(LanguageConfig).where(LanguageConfig.code == language_code))
    ).scalar_one_or_none()
    build_dir = Path(tempfile.mkdtemp(prefix="ttj_single_"))
    try:
        ext = ".cpp"
        if language_code == "python3":
            ext = ".py"
        elif language_code == "c":
            ext = ".c"
        elif language_code == "pascal":
            ext = ".pas"
        elif language_code == "java":
            ext = ".java"
        src = build_dir / f"single{ext}"
        src.write_text(source_code, encoding="utf-8")

        comp = compile_source(
            source_path=src,
            language_code=language_code,
            lang_cfg=lang_cfg,
            build_dir=build_dir,
        )
        if not comp.success:
            return {
                "verdict": "IE" if comp.is_system_error else "CE",
                "compile_output": comp.output,
                "score": 0.0,
                "max_score": tc.score,
                "time_ms": 0,
                "memory_kb": 0,
                "checker_message": "Biên dịch thất bại.",
                "actual_output_preview": "",
                "stderr_preview": "",
            }

        res = _execute_single_test(
            problem=problem,
            tc=tc,
            language_code=language_code,
            lang_cfg=lang_cfg,
            build_dir=build_dir,
            compile_res=comp,
        )
        res["compile_output"] = comp.output
        res["max_score"] = tc.score
        res["test_name"] = tc.name
        return res
    finally:
        shutil.rmtree(build_dir, ignore_errors=True)
