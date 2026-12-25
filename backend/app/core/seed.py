from __future__ import annotations

import hashlib
from pathlib import Path
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.config import get_settings
from app.core.security import hash_password
from app.models import Contest, Contestant, LanguageConfig, Problem, Submission, Subtask, TestCase, User

settings = get_settings()

DEFAULT_LANGUAGES = [
    {
        "code": "cpp",
        "name": "C++ (GCC 17/20)",
        "extensions": [".cpp", ".cc", ".cxx"],
        "compiler_cmd": "/usr/bin/g++",
        "compile_flags": "-O2 -std=c++17 -pipe -s",
        "run_cmd": "{binary}",
        "version_cmd": "/usr/bin/g++ --version",
        "is_compiled": True,
        "is_enabled": True,
        "time_multiplier": 1.0,
        "memory_bonus_mb": 0,
    },
    {
        "code": "c",
        "name": "C (GCC 11)",
        "extensions": [".c"],
        "compiler_cmd": "/usr/bin/gcc",
        "compile_flags": "-O2 -std=c11 -pipe -lm",
        "run_cmd": "{binary}",
        "version_cmd": "/usr/bin/gcc --version",
        "is_compiled": True,
        "is_enabled": True,
        "time_multiplier": 1.0,
        "memory_bonus_mb": 0,
    },
    {
        "code": "python3",
        "name": "Python 3",
        "extensions": [".py"],
        "compiler_cmd": "",
        "compile_flags": "",
        "run_cmd": "/usr/bin/python3 -I {source}",
        "version_cmd": "/usr/bin/python3 --version",
        "is_compiled": False,
        "is_enabled": True,
        "time_multiplier": 2.0,
        "memory_bonus_mb": 64,
    },
    {
        "code": "pascal",
        "name": "Free Pascal (FPC)",
        "extensions": [".pas", ".pp"],
        "compiler_cmd": "/usr/bin/fpc",
        "compile_flags": "-O2 -XS -v0",
        "run_cmd": "{binary}",
        "version_cmd": "/usr/bin/fpc -iV",
        "is_compiled": True,
        "is_enabled": True,
        "time_multiplier": 1.0,
        "memory_bonus_mb": 0,
    },
    {
        "code": "java",
        "name": "Java (OpenJDK 21)",
        "extensions": [".java"],
        "compiler_cmd": "/usr/bin/javac",
        "compile_flags": "-encoding UTF-8",
        "run_cmd": "/usr/bin/java -Xmx{memory_mb}m -Xss64m -cp {workdir} {main_class}",
        "version_cmd": "/usr/bin/javac -version",
        "is_compiled": True,
        "is_enabled": True,
        "time_multiplier": 2.0,
        "memory_bonus_mb": 128,
    },
]


async def ensure_seed_data(db: AsyncSession) -> None:
    # 1. Default language configs
    for lang in DEFAULT_LANGUAGES:
        res = await db.execute(select(LanguageConfig).where(LanguageConfig.code == lang["code"]))
        if not res.scalar_one_or_none():
            db.add(LanguageConfig(**lang))

    # 2. Default users (Super Admin, Contest Admin, Teacher, Sample Contestant)
    default_users = [
        ("admin", "admin@touchtech.vn", "Quản trị viên hệ thống", "Admin@2026", "super_admin", None),
        ("contestadmin", "qlkythi@touchtech.vn", "Trưởng ban Tổ chức", "Contest@2026", "contest_admin", None),
        ("giaovien", "giaovien@touchtech.vn", "Thầy Nguyễn Minh Tuấn", "Teacher@2026", "teacher", None),
        ("SBD001", "sbd001@touchtech.vn", "Nguyễn Hoàng Anh", "Student@2026", "contestant", "SBD001"),
    ]
    admin_user: User | None = None
    student_user: User | None = None
    for username, email, full_name, password, role, sbd in default_users:
        res = await db.execute(select(User).where(User.username == username))
        user = res.scalar_one_or_none()
        if not user:
            user = User(
                username=username,
                email=email,
                full_name=full_name,
                password_hash=hash_password(password),
                role=role,
                contestant_sbd=sbd,
                is_active=True,
            )
            db.add(user)
            await db.flush()
        if username == settings.super_admin_username:
            admin_user = user
        if username == "SBD001":
            student_user = user

    # 3. Seed one realistic HSG Tin học contest if no contests exist
    existing_contest = (await db.execute(select(Contest).limit(1))).scalar_one_or_none()
    if existing_contest:
        await db.commit()
        return

    contest = Contest(
        code="HSG_TIN_2026",
        name="Kỳ thi Chọn Học sinh giỏi Tin học Cấp Tỉnh 2026",
        description="Kỳ thi mẫu chuẩn nghiệp vụ Themis gồm 2 bài thi (TỔNG DÃY SỐ và ĐẾM CẶP SỐ NGUYÊN TỐ), bộ test thật và bài nộp đa ngôn ngữ để kiểm thử trực tiếp trên Judge Engine.",
        total_score=20.0,
        mode="hybrid",
        status="active",
        is_locked=False,
        is_published=True,
        scoring_policy="last_submission",
        tie_break_rule="score_then_ac_tests",
        allowed_languages=["c", "cpp", "python3", "pascal", "java"],
        created_by=admin_user.id if admin_user else None,
    )
    db.add(contest)
    await db.flush()

    # Problem 1: TONGDAY (File I/O Themis style)
    p1_std_cpp = """#include <bits/stdc++.h>
using namespace std;
int main() {
    ios::sync_with_stdio(false);
    cin.tie(nullptr);
    freopen("TONGDAY.INP", "r", stdin);
    freopen("TONGDAY.OUT", "w", stdout);
    int n;
    if (!(cin >> n)) return 0;
    long long s = 0, x;
    for (int i = 0; i < n; ++i) {
        cin >> x;
        s += x;
    }
    cout << s << "\\n";
    return 0;
}
"""
    p1 = Problem(
        contest_id=contest.id,
        code="TONGDAY",
        title="Tổng dãy số nguyên",
        statement_md="Cho dãy số nguyên gồm $N$ phần tử $a_1, a_2, \\dots, a_N$.\n\n**Yêu cầu:** Tính tổng $S = \\sum_{i=1}^{N} a_i$.",
        input_desc="Dọc từ tệp `TONGDAY.INP`:\n- Dòng 1 chứa số nguyên dương $N$ ($1 \\le N \\le 10^5$).\n- Dòng 2 chứa $N$ số nguyên $a_i$ ($|a_i| \\le 10^9$).",
        output_desc="Ghi ra tệp `TONGDAY.OUT` một số nguyên duy nhất là tổng $S$.",
        constraints_md="- Subtask 1 (40%): $N \\le 10^3, |a_i| \\le 10^4$\n- Subtask 2 (60%): $N \\le 10^5, |a_i| \\le 10^9$",
        sample_io=[{"input": "5\n1 2 3 4 5\n", "output": "15\n"}],
        max_score=10.0,
        time_limit_ms=1000,
        memory_limit_mb=256,
        io_mode="file",
        input_filename="TONGDAY.INP",
        output_filename="TONGDAY.OUT",
        checker_type="token",
        standard_solution_code=p1_std_cpp,
        standard_solution_lang="cpp",
        display_order=1,
    )
    p1.config_hash = p1.compute_config_hash()
    db.add(p1)
    await db.flush()

    st1 = Subtask(problem_id=p1.id, code="SUB1", name="Subtask 1 (N <= 1000)", points=4.0, scoring_mode="sum_of_tests", display_order=1)
    st2 = Subtask(problem_id=p1.id, code="SUB2", name="Subtask 2 (N <= 10^5)", points=6.0, scoring_mode="sum_of_tests", display_order=2)
    db.add_all([st1, st2])
    await db.flush()

    p1_tests = [
        ("TEST01", "5\n1 2 3 4 5\n", "15\n", 2.0, st1.id, True, False),
        ("TEST02", "4\n-10 25 -5 30\n", "40\n", 2.0, st1.id, False, True),
        ("TEST03", "3\n1000000000 1000000000 1000000000\n", "3000000000\n", 3.0, st2.id, False, True),
        ("TEST04", "6\n-1000000000 500000000 500000000 123456789 -123456789 42\n", "42\n", 3.0, st2.id, False, True),
    ]
    for idx, (tname, inp, out, sc, st_id, is_sample, is_hidden) in enumerate(p1_tests, start=1):
        tdir = settings.storage_path / "testcases" / contest.id / p1.id / tname
        tdir.mkdir(parents=True, exist_ok=True)
        in_file = tdir / "TONGDAY.INP"
        out_file = tdir / "TONGDAY.OUT"
        in_file.write_text(inp, encoding="utf-8")
        out_file.write_text(out, encoding="utf-8")
        db.add(
            TestCase(
                problem_id=p1.id,
                subtask_id=st_id,
                name=tname,
                input_path=str(in_file),
                output_path=str(out_file),
                input_size=len(inp.encode("utf-8")),
                output_size=len(out.encode("utf-8")),
                input_hash=hashlib.sha256(inp.encode("utf-8")).hexdigest(),
                output_hash=hashlib.sha256(out.encode("utf-8")).hexdigest(),
                score=sc,
                is_sample=is_sample,
                is_hidden=is_hidden,
                display_order=idx,
            )
        )

    # Problem 2: SOTHUC (Stdio + Float abs checker)
    p2_std_py = """import sys
data = sys.stdin.read().split()
if data:
    n = int(data[0])
    nums = list(map(float, data[1:n+1]))
    print(f"{sum(nums)/n:.6f}")
"""
    p2 = Problem(
        contest_id=contest.id,
        code="TRUNGBINH",
        title="Trung bình cộng dãy số thực",
        statement_md="Cho $N$ số thực $x_1, x_2, \\dots, x_N$. Hãy tính giá trị trung bình cộng $\\bar{x} = \\frac{1}{N}\\sum_{i=1}^N x_i$.\n\nKết quả được chấp nhận nếu sai số tuyệt đối không vượt quá $10^{-4}$.",
        input_desc="Đọc từ luồng vào chuẩn (`stdin`): Dòng 1 là $N$, dòng 2 là $N$ số thực.",
        output_desc="Ghi ra luồng ra chuẩn (`stdout`) giá trị trung bình cộng.",
        constraints_md="- $1 \\le N \\le 10^5$",
        sample_io=[{"input": "4\n1.5 2.5 3.0 5.0\n", "output": "3.000000\n"}],
        max_score=10.0,
        time_limit_ms=1000,
        memory_limit_mb=256,
        io_mode="stdio",
        input_filename="",
        output_filename="",
        checker_type="float_abs",
        checker_config={"epsilon": 1e-4, "case_sensitive": True, "partial_scoring": False},
        standard_solution_code=p2_std_py,
        standard_solution_lang="python3",
        display_order=2,
    )
    p2.config_hash = p2.compute_config_hash()
    db.add(p2)
    await db.flush()

    p2_tests = [
        ("TEST01", "4\n1.5 2.5 3.0 5.0\n", "3.000000\n", 2.5, True, False),
        ("TEST02", "3\n1 2 2\n", "1.666667\n", 2.5, False, True),
        ("TEST03", "5\n-2.5 0.0 2.5 10.0 15.0\n", "5.000000\n", 2.5, False, True),
        ("TEST04", "2\n0.123456 0.876544\n", "0.500000\n", 2.5, False, True),
    ]
    for idx, (tname, inp, out, sc, is_sample, is_hidden) in enumerate(p2_tests, start=1):
        tdir = settings.storage_path / "testcases" / contest.id / p2.id / tname
        tdir.mkdir(parents=True, exist_ok=True)
        in_file = tdir / "input.txt"
        out_file = tdir / "output.txt"
        in_file.write_text(inp, encoding="utf-8")
        out_file.write_text(out, encoding="utf-8")
        db.add(
            TestCase(
                problem_id=p2.id,
                name=tname,
                input_path=str(in_file),
                output_path=str(out_file),
                input_size=len(inp.encode("utf-8")),
                output_size=len(out.encode("utf-8")),
                input_hash=hashlib.sha256(inp.encode("utf-8")).hexdigest(),
                output_hash=hashlib.sha256(out.encode("utf-8")).hexdigest(),
                score=sc,
                is_sample=is_sample,
                is_hidden=is_hidden,
                display_order=idx,
            )
        )

    # 4. Seed 4 realistic Vietnamese contestants
    c_rows = [
        ("SBD001", "Nguyễn Hoàng Anh", "2009-04-12", "11 Tin", "THPT Chuyên Lê Hồng Phong", "Sở GD&ĐT TP.HCM", "Phòng 01", student_user.id if student_user else None),
        ("SBD002", "Trần Minh Khôi", "2009-08-21", "12 Tin", "THPT Chuyên Hà Nội - Amsterdam", "Sở GD&ĐT Hà Nội", "Phòng 01", None),
        ("SBD003", "Lê Thảo Vy", "2010-01-15", "10 Tin", "THPT Chuyên Quốc Học", "Sở GD&ĐT Thừa Thiên Huế", "Phòng 02", None),
        ("SBD004", "Phạm Gia Bảo", "2009-11-03", "11A1", "THPT Chuyên Lê Quý Đôn", "Sở GD&ĐT Đà Nẵng", "Phòng 02", None),
    ]
    contestants: dict[str, Contestant] = {}
    for sbd, name, dob, cls, school, org, room, uid in c_rows:
        c = Contestant(
            contest_id=contest.id,
            sbd=sbd,
            full_name=name,
            dob=dob,
            class_name=cls,
            school=school,
            organization=org,
            exam_room=room,
            status="active",
            user_id=uid,
        )
        db.add(c)
        contestants[sbd] = c
    await db.flush()

    # 5. Seed real source code submissions (Pending — ready to be graded by real Judge Engine!)
    sample_subs = [
        # SBD001: C++ AC on TONGDAY, Python AC on TRUNGBINH
        ("SBD001", p1, "cpp", "TONGDAY.cpp", p1_std_cpp),
        ("SBD001", p2, "python3", "TRUNGBINH.py", p2_std_py),
        # SBD002: C++ 32-bit int overflow on TONGDAY (passes TEST01, TEST02 -> PC 4/10!), Python AC on TRUNGBINH
        (
            "SBD002",
            p1,
            "cpp",
            "TONGDAY.cpp",
            """#include <bits/stdc++.h>
using namespace std;
int main() {
    freopen("TONGDAY.INP", "r", stdin);
    freopen("TONGDAY.OUT", "w", stdout);
    int n, s = 0, x;
    cin >> n;
    for (int i = 0; i < n; ++i) { cin >> x; s += x; }
    cout << s << "\\n";
    return 0;
}
""",
        ),
        ("SBD002", p2, "python3", "TRUNGBINH.py", p2_std_py),
        # SBD003: Pascal AC on TONGDAY, C++ WA on TRUNGBINH
        (
            "SBD003",
            p1,
            "pascal",
            "TONGDAY.pas",
            """program TongDay;
var
  f1, f2: text;
  n, i: longint;
  x, s: int64;
begin
  assign(f1, 'TONGDAY.INP'); reset(f1);
  assign(f2, 'TONGDAY.OUT'); rewrite(f2);
  readln(f1, n);
  s := 0;
  for i := 1 to n do
  begin
    read(f1, x);
    s := s + x;
  end;
  writeln(f2, s);
  close(f1);
  close(f2);
end.
""",
        ),
        (
            "SBD003",
            p2,
            "cpp",
            "TRUNGBINH.cpp",
            """#include <iostream>
using namespace std;
int main() {
    int n; cin >> n;
    double x, s = 0;
    for (int i = 0; i < n; ++i) { cin >> x; s += x; }
    cout << (int)(s / n) << "\\n";
}
""",
        ),
        # SBD004: C++ CE on TONGDAY
        (
            "SBD004",
            p1,
            "cpp",
            "TONGDAY.cpp",
            """#include <iostream>
using namespace std;
int main() {
    int n
    cin >> n;
    cout << n << endl;
}
""",
        ),
    ]

    for sbd, prob, lang, fname, code in sample_subs:
        sub = Submission(
            contest_id=contest.id,
            contestant_id=contestants[sbd].id,
            problem_id=prob.id,
            language_code=lang,
            original_filename=fname,
            stored_path="",
            source_hash=hashlib.sha256(code.encode("utf-8")).hexdigest(),
            source_size=len(code.encode("utf-8")),
            source_type="themis_import",
            is_selected_for_grading=True,
            status="Pending",
            max_score=prob.max_score,
            total_tests=4,
            problem_config_hash=prob.config_hash,
            created_by=admin_user.id if admin_user else None,
        )
        db.add(sub)
        await db.flush()
        sub_dir = settings.storage_path / "submissions_raw" / contest.id / sub.id
        sub_dir.mkdir(parents=True, exist_ok=True)
        fpath = sub_dir / fname
        fpath.write_text(code, encoding="utf-8")
        sub.stored_path = str(fpath)

    await db.commit()
