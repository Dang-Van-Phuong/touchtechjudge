from __future__ import annotations

import pytest
from sqlalchemy import select

from app.core.seed import ensure_seed_data
from app.database import AsyncSessionLocal
from app.judge.engine import judge_submission
from app.models import Contest, Contestant, Problem, Submission
from app.services.testcase_gen import (
    generate_test_inputs_with_generator,
    validate_standard_solution,
)


@pytest.mark.asyncio
async def test_standard_solution_validation_and_custom_checker_in_sandbox() -> None:
    async with AsyncSessionLocal() as db:
        await ensure_seed_data(db)
        contest = (await db.execute(select(Contest).where(Contest.code == "HSG_TIN_2026"))).scalar_one()
        prob = (
            await db.execute(select(Problem).where(Problem.contest_id == contest.id, Problem.code == "TONGDAY"))
        ).scalar_one()

        # 1. Validate standard solution against all testcases of TONGDAY
        val = await validate_standard_solution(db, problem=prob)
        assert val["ok"] is True, val
        assert val["passed"] == val["total"] and val["total"] >= 4

        # 2. Create a temporary problem with a Python Custom Checker (Themis C7External partial score format)
        custom_prob = Problem(
            contest_id=contest.id,
            code="TMP_CUSTOM",
            title="Test Custom Checker Sandbox",
            max_score=10.0,
            time_limit_ms=1000,
            memory_limit_mb=256,
            io_mode="stdio",
            checker_type="custom",
            checker_config={
                "custom_checker_lang": "python3",
                "custom_checker_code": (
                    "import sys\n"
                    "act = int(open(sys.argv[2]).read().strip())\n"
                    "exp = int(open(sys.argv[3]).read().strip())\n"
                    "if act == exp:\n"
                    "    print('Exact match')\n"
                    "    print('1.0')\n"
                    "elif abs(act - exp) <= 1:\n"
                    "    print('Off by one - half credit')\n"
                    "    print('0.5')\n"
                    "else:\n"
                    "    print('Wrong')\n"
                    "    print('0.0')\n"
                ),
            },
            standard_solution_lang="python3",
            standard_solution_code="n = int(input())\nprint(n * 2)\n",
        )
        custom_prob.config_hash = custom_prob.compute_config_hash()
        db.add(custom_prob)
        await db.flush()

        # 3. Generate 2 tests using sandboxed generator + auto standard outputs
        gen_res = await generate_test_inputs_with_generator(
            db,
            problem=custom_prob,
            generator_code="import sys\nprint(int(sys.argv[1]) * 5)\n",
            generator_lang="python3",
            count=2,
            name_prefix="G",
            start_index=1,
            score_per_test=5.0,
            auto_generate_outputs=True,
        )
        assert gen_res["ok"] is True, gen_res
        assert gen_res["created_count"] == 2

        # 4. Judge a submission that outputs (2*n + 1) -> should get 0.5 partial ratio = 5.0 / 10.0 (PC)
        contestant = (
            await db.execute(select(Contestant).where(Contestant.contest_id == contest.id).limit(1))
        ).scalar_one()

        from app.config import get_settings
        import hashlib

        code = "n = int(input())\nprint(n * 2 + 1)\n"
        sub = Submission(
            contest_id=contest.id,
            contestant_id=contestant.id,
            problem_id=custom_prob.id,
            language_code="python3",
            original_filename="TMP_CUSTOM.py",
            stored_path="",
            source_hash=hashlib.sha256(code.encode()).hexdigest(),
            source_size=len(code),
            source_type="online_editor",
            status="Pending",
            max_score=10.0,
        )
        db.add(sub)
        await db.flush()
        pdir = get_settings().storage_path / "submissions_raw" / contest.id / sub.id
        pdir.mkdir(parents=True, exist_ok=True)
        fpath = pdir / "TMP_CUSTOM.py"
        fpath.write_text(code, encoding="utf-8")
        sub.stored_path = str(fpath)
        await db.commit()

        run = await judge_submission(db, sub.id, worker_id="pytest-custom")
        assert run.verdict == "PC", f"Expected PC from custom checker, got {run.verdict} ({run.system_error})"
        assert abs(run.score - 5.0) < 1e-4

        # Clean up temporary problem
        await db.delete(custom_prob)
        await db.commit()
