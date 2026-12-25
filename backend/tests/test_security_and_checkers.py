from __future__ import annotations

import stat
import tempfile
import zipfile
from pathlib import Path

import pytest

from app.core.zip_security import ZipSecurityError, safe_extract_zip
from app.judge.checkers import compare_outputs
from app.judge.sandbox import run_in_sandbox


def test_zip_slip_blocked(tmp_path: Path) -> None:
    zpath = tmp_path / "slip.zip"
    with zipfile.ZipFile(zpath, "w") as zf:
        zf.writestr("../../etc/evil.txt", "pwned")
    with pytest.raises(ZipSecurityError, match="Zip Slip"):
        safe_extract_zip(zpath, tmp_path / "out")


def test_zip_symlink_blocked(tmp_path: Path) -> None:
    zpath = tmp_path / "sym.zip"
    with zipfile.ZipFile(zpath, "w") as zf:
        info = zipfile.ZipInfo("Tasks/BAI1/link.txt")
        info.create_system = 3
        info.external_attr = (stat.S_IFLNK | 0o777) << 16
        zf.writestr(info, "/etc/passwd")
    with pytest.raises(ZipSecurityError, match="symlink"):
        safe_extract_zip(zpath, tmp_path / "out")


def test_zip_bomb_ratio_blocked(tmp_path: Path) -> None:
    zpath = tmp_path / "bomb.zip"
    with zipfile.ZipFile(zpath, "w", compression=zipfile.ZIP_DEFLATED) as zf:
        zf.writestr("big.txt", b"A" * (5 * 1024 * 1024))
    with pytest.raises(ZipSecurityError, match="Zip Bomb"):
        safe_extract_zip(zpath, tmp_path / "out", max_ratio=50)


def test_sandbox_isolates_filesystem_and_network(tmp_path: Path) -> None:
    work = tmp_path / "work"
    work.mkdir()
    probe = work / "probe.py"
    probe.write_text(
        """import os, socket
# 1. Host workspace /home/antigravity must NOT be accessible
assert not os.path.exists('/home/antigravity/touchtechjudge/.env'), 'LEAKED_ENV'
# 2. Environment variables must be scrubbed
assert 'DATABASE_URL' not in os.environ, 'LEAKED_DB_VAR'
# 3. Network must be unreachable in --unshare-net
blocked = False
try:
    s = socket.create_connection(('1.1.1.1', 53), timeout=1.0)
    s.close()
except OSError:
    blocked = True
assert blocked, 'NETWORK_NOT_BLOCKED'
print('ISOLATION_VERIFIED')
""",
        encoding="utf-8",
    )
    out_p = tmp_path / "out.txt"
    err_p = tmp_path / "err.txt"
    res = run_in_sandbox(
        cmd=["/usr/bin/python3", "-I", "/work/probe.py"],
        workdir=work,
        stdout_path=out_p,
        stderr_path=err_p,
        time_limit_ms=2000,
        memory_limit_mb=256,
    )
    assert res.status == "OK", f"Sandbox failed: {res}"
    assert "ISOLATION_VERIFIED" in res.stdout_preview


def test_sandbox_enforces_tle(tmp_path: Path) -> None:
    work = tmp_path / "work"
    work.mkdir()
    (work / "loop.py").write_text("while True: pass\n", encoding="utf-8")
    res = run_in_sandbox(
        cmd=["/usr/bin/python3", "-I", "/work/loop.py"],
        workdir=work,
        stdout_path=tmp_path / "out.txt",
        stderr_path=tmp_path / "err.txt",
        time_limit_ms=400,
        memory_limit_mb=128,
    )
    assert res.status == "TLE"


def test_all_builtin_checkers(tmp_path: Path) -> None:
    exp = tmp_path / "exp.txt"
    act = tmp_path / "act.txt"

    # Exact & PE
    exp.write_text("1 2 3\n", encoding="utf-8")
    act.write_text("1  2 3\n", encoding="utf-8")
    assert compare_outputs(checker_type="exact", checker_config={}, expected_path=exp, actual_path=act).verdict == "PE"
    assert compare_outputs(checker_type="token", checker_config={}, expected_path=exp, actual_path=act).verdict == "AC"

    # Ignore whitespace
    exp.write_text("hello world\n", encoding="utf-8")
    act.write_text("helloworld", encoding="utf-8")
    assert compare_outputs(checker_type="ignore_whitespace", checker_config={}, expected_path=exp, actual_path=act).verdict == "AC"

    # Case insensitive
    exp.write_text("YES\n", encoding="utf-8")
    act.write_text("yes\n", encoding="utf-8")
    assert compare_outputs(checker_type="case_insensitive", checker_config={}, expected_path=exp, actual_path=act).verdict == "AC"

    # Float abs & rel
    exp.write_text("3.1415926\n", encoding="utf-8")
    act.write_text("3.14159\n", encoding="utf-8")
    assert compare_outputs(checker_type="float_abs", checker_config={"epsilon": 1e-4}, expected_path=exp, actual_path=act).verdict == "AC"
    assert compare_outputs(checker_type="float_abs", checker_config={"epsilon": 1e-7}, expected_path=exp, actual_path=act).verdict == "WA"

    # Binary
    exp.write_bytes(b"\x00\x01\x02\xff")
    act.write_bytes(b"\x00\x01\x02\xff")
    assert compare_outputs(checker_type="binary", checker_config={}, expected_path=exp, actual_path=act).verdict == "AC"

    # Partial scoring by line
    exp.write_text("A\nB\nC\nD\n", encoding="utf-8")
    act.write_text("A\nX\nC\nY\n", encoding="utf-8")
    r = compare_outputs(checker_type="line", checker_config={"partial_scoring": True}, expected_path=exp, actual_path=act)
    assert r.verdict == "PC"
    assert abs(r.ratio - 0.5) < 1e-6
