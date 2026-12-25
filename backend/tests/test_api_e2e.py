from __future__ import annotations

import io
import zipfile
import pytest
from httpx import ASGITransport, AsyncClient
from sqlalchemy import select

from app.core.seed import ensure_seed_data
from app.database import AsyncSessionLocal
from app.judge.engine import judge_submission
from app.main import app
from app.models import Contest, Submission


@pytest.mark.asyncio
async def test_full_api_rbac_grading_and_exports() -> None:
    async with AsyncSessionLocal() as db:
        await ensure_seed_data(db)

    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://test") as client:
        # 1. Admin login
        r = await client.post("/api/auth/login", json={"username": "admin", "password": "Admin@2026"})
        assert r.status_code == 200, r.text
        admin_token = r.json()["access_token"]
        admin_hdr = {"Authorization": f"Bearer {admin_token}"}

        # 2. Contestant login & RBAC verification
        r_st = await client.post("/api/auth/login", json={"username": "SBD001", "password": "Student@2026"})
        assert r_st.status_code == 200, r_st.text
        student_hdr = {"Authorization": f"Bearer {r_st.json()['access_token']}"}

        # Contestant MUST be forbidden from listing users or creating contests
        assert (await client.get("/api/auth/users", headers=student_hdr)).status_code == 403
        assert (
            await client.post(
                "/api/contests",
                json={"code": "HACK", "name": "Hack Contest"},
                headers=student_hdr,
            )
        ).status_code == 403

        # 3. Get seeded contest & judge all seeded submissions via real Judge Engine
        contests = (await client.get("/api/contests", headers=admin_hdr)).json()
        assert len(contests) >= 1
        contest_id = next(c["id"] for c in contests if c["code"] == "HSG_TIN_2026")

        async with AsyncSessionLocal() as db:
            subs = (
                await db.execute(select(Submission).where(Submission.contest_id == contest_id))
            ).scalars().all()
            assert len(subs) >= 7
            for s in subs:
                await judge_submission(db, s.id, worker_id="pytest-worker", trigger_reason="test")

        # 4. Verify scoreboard scores are REAL & accurate
        sb_resp = await client.get(f"/api/contests/{contest_id}/scoreboard", headers=admin_hdr)
        assert sb_resp.status_code == 200
        sb = sb_resp.json()
        rows_by_sbd = {row["sbd"]: row for row in sb["rows"]}
        assert rows_by_sbd["SBD001"]["total_score"] == 20.0  # AC C++ + AC Python
        assert rows_by_sbd["SBD002"]["total_score"] == 17.0  # PC 7/10 (32-bit overflow on TEST03!) + AC 10/10
        assert rows_by_sbd["SBD003"]["total_score"] == 15.0  # Pascal AC 10/10 + C++ int-cast passes TEST01 & TEST03 (5/10)
        assert rows_by_sbd["SBD004"]["total_score"] == 0.0   # C++ CE 0/10

        # 5. Verify contestant CANNOT view hidden test IO on their own submission
        st_subs = (await client.get(f"/api/submissions?contest_id={contest_id}", headers=student_hdr)).json()
        assert len(st_subs) >= 1
        st_detail = (await client.get(f"/api/submissions/{st_subs[0]['id']}/detail", headers=student_hdr)).json()
        hidden_tests = [t for t in st_detail["test_results"] if t["is_hidden"]]
        assert hidden_tests
        assert all(t["input_preview"] is None and t["expected_output_preview"] is None for t in hidden_tests)

        # Teacher CAN view hidden test IO
        ad_detail = (await client.get(f"/api/submissions/{st_subs[0]['id']}/detail", headers=admin_hdr)).json()
        ad_hidden = [t for t in ad_detail["test_results"] if t["is_hidden"]]
        assert all(t["input_preview"] is not None for t in ad_hidden)

        # 6. Test Themis ZIP test import & Contest ZIP export
        zip_buf = io.BytesIO()
        with zipfile.ZipFile(zip_buf, "w") as zf:
            zf.writestr("Tasks/DEMO_IMP/TEST01/DEMO_IMP.INP", "2 3\n")
            zf.writestr("Tasks/DEMO_IMP/TEST01/DEMO_IMP.OUT", "5\n")
            zf.writestr("Tasks/DEMO_IMP/settings.cfg", "TimeLimit=1.5\nMemoryLimit=256\nMaxScore=10\n")
        zip_buf.seek(0)

        imp_r = await client.post(
            f"/api/contests/{contest_id}/testcases/import-zip",
            files={"file": ("themis_tasks.zip", zip_buf.getvalue(), "application/zip")},
            headers=admin_hdr,
        )
        assert imp_r.status_code == 200, imp_r.text
        assert imp_r.json()["tests_imported"] == 1

        # Clean up temporary imported problem so demo contest stays clean
        probs = (await client.get(f"/api/contests/{contest_id}/problems", headers=admin_hdr)).json()
        demo_p = next((p for p in probs if p["code"] == "DEMO_IMP"), None)
        if demo_p:
            del_r = await client.delete(f"/api/contests/{contest_id}/problems/{demo_p['id']}", headers=admin_hdr)
            assert del_r.status_code == 200

        # 7. Test CSV, Excel, PDF exports and Contest ZIP backup
        for fmt in ("csv", "excel", "pdf"):
            ex_r = await client.get(f"/api/contests/{contest_id}/scoreboard/export/{fmt}", headers=admin_hdr)
            assert ex_r.status_code == 200
            assert len(ex_r.content) > 100

        for fmt in ("excel", "pdf"):
            rep_r = await client.get(f"/api/contests/{contest_id}/reports/export/{fmt}", headers=admin_hdr)
            assert rep_r.status_code == 200
            assert len(rep_r.content) > 100

        zip_exp = await client.get(f"/api/contests/{contest_id}/export-zip", headers=admin_hdr)
        assert zip_exp.status_code == 200
        assert zipfile.is_zipfile(io.BytesIO(zip_exp.content))
