from __future__ import annotations

import re
import shlex
import shutil
import subprocess
from dataclasses import dataclass
from pathlib import Path

from app.config import get_settings
from app.judge.sandbox import run_in_sandbox
from app.models.contest import LanguageConfig

settings = get_settings()

EXT_TO_LANG = {
    ".cpp": "cpp",
    ".cc": "cpp",
    ".cxx": "cpp",
    ".c": "c",
    ".py": "python3",
    ".pas": "pascal",
    ".pp": "pascal",
    ".java": "java",
    ".txt": "output_only",
    ".out": "output_only",
}


@dataclass
class CompileResult:
    success: bool
    binary_or_entry: str  # Path inside /work (e.g. /work/solution or Main)
    output: str
    main_class: str = "Main"
    source_name: str = ""
    is_system_error: bool = False


def detect_language_from_filename(filename: str) -> str | None:
    ext = Path(filename).suffix.lower()
    return EXT_TO_LANG.get(ext)


def detect_compiler_version(version_cmd: str) -> str:
    if not version_cmd.strip():
        return "Không áp dụng"
    try:
        parts = shlex.split(version_cmd)
        if not shutil.which(parts[0]):
            return "Chưa cài đặt"
        res = subprocess.run(parts, capture_output=True, text=True, timeout=3)
        out = (res.stdout or res.stderr).strip().splitlines()
        return out[0][:120] if out else "Đã cài đặt"
    except Exception:
        return "Không xác định"


def _detect_java_main_class(source_code: str) -> str:
    match = re.search(r"public\s+class\s+([A-Za-z_][A-Za-z0-9_]*)", source_code)
    if match:
        return match.group(1)
    match2 = re.search(r"class\s+([A-Za-z_][A-Za-z0-9_]*)", source_code)
    if match2:
        return match2.group(1)
    return "Main"


def compile_source(
    *,
    source_path: Path,
    language_code: str,
    lang_cfg: LanguageConfig | None,
    build_dir: Path,
) -> CompileResult:
    """Compile source code inside an isolated Bubblewrap sandbox."""
    build_dir.mkdir(parents=True, exist_ok=True)
    code_bytes = source_path.read_bytes()

    if language_code == "output_only":
        dst = build_dir / "output.txt"
        dst.write_bytes(code_bytes)
        return CompileResult(True, "/work/output.txt", "Chế độ Output-only (không cần biên dịch).", source_name="output.txt")

    if language_code == "python3":
        dst = build_dir / "solution.py"
        dst.write_bytes(code_bytes)
        # Syntax check using py_compile inside sandbox
        stderr_p = build_dir / "compile.err"
        stdout_p = build_dir / "compile.out"
        res = run_in_sandbox(
            cmd=["/usr/bin/python3", "-I", "-m", "py_compile", "/work/solution.py"],
            workdir=build_dir,
            stdout_path=stdout_p,
            stderr_path=stderr_p,
            time_limit_ms=settings.compile_timeout_sec * 1000,
            memory_limit_mb=settings.compile_memory_mb,
            enforce_as_limit=False,
            is_compile=True,
        )
        if res.is_system_error:
            return CompileResult(False, "", res.error_message, is_system_error=True)
        if res.status != "OK":
            msg = (res.stderr_preview or res.stdout_preview or res.error_message).strip()
            return CompileResult(False, "", f"Lỗi cú pháp Python:\n{msg}")
        return CompileResult(True, "/work/solution.py", "Kiểm tra cú pháp Python 3 thành công.", source_name="solution.py")

    if language_code == "cpp":
        dst = build_dir / "solution.cpp"
        dst.write_bytes(code_bytes)
        compiler = (lang_cfg.compiler_cmd if lang_cfg and lang_cfg.compiler_cmd else "/usr/bin/g++")
        flags = shlex.split(lang_cfg.compile_flags) if lang_cfg and lang_cfg.compile_flags else ["-O2", "-std=c++17", "-pipe"]
        cmd = [compiler, *flags, "/work/solution.cpp", "-o", "/work/solution"]
        return _run_compiler(cmd, build_dir, "/work/solution", "solution.cpp")

    if language_code == "c":
        dst = build_dir / "solution.c"
        dst.write_bytes(code_bytes)
        compiler = (lang_cfg.compiler_cmd if lang_cfg and lang_cfg.compiler_cmd else "/usr/bin/gcc")
        flags = shlex.split(lang_cfg.compile_flags) if lang_cfg and lang_cfg.compile_flags else ["-O2", "-std=c11", "-pipe"]
        # Ensure -lm is placed after source file for GCC linker
        link_flags = [f for f in flags if f.startswith("-l")]
        other_flags = [f for f in flags if not f.startswith("-l")]
        cmd = [compiler, *other_flags, "/work/solution.c", "-o", "/work/solution", *link_flags]
        return _run_compiler(cmd, build_dir, "/work/solution", "solution.c")

    if language_code == "pascal":
        dst = build_dir / "solution.pas"
        dst.write_bytes(code_bytes)
        compiler = (lang_cfg.compiler_cmd if lang_cfg and lang_cfg.compiler_cmd else "/usr/bin/fpc")
        flags = shlex.split(lang_cfg.compile_flags) if lang_cfg and lang_cfg.compile_flags else ["-O2", "-XS", "-v0"]
        cmd = [compiler, *flags, "-o/work/solution", "/work/solution.pas"]
        return _run_compiler(cmd, build_dir, "/work/solution", "solution.pas")

    if language_code == "java":
        text = code_bytes.decode("utf-8", errors="replace")
        main_class = _detect_java_main_class(text)
        fname = f"{main_class}.java"
        dst = build_dir / fname
        dst.write_bytes(code_bytes)
        compiler = (lang_cfg.compiler_cmd if lang_cfg and lang_cfg.compiler_cmd else "/usr/bin/javac")
        flags = shlex.split(lang_cfg.compile_flags) if lang_cfg and lang_cfg.compile_flags else ["-encoding", "UTF-8"]
        cmd = [compiler, *flags, f"/work/{fname}"]
        res = _run_compiler(cmd, build_dir, main_class, fname)
        res.main_class = main_class
        return res

    # Generic extensible compiled/interpreted language support from LanguageConfig
    if lang_cfg:
        ext = lang_cfg.extensions[0] if lang_cfg.extensions else ".src"
        src_name = f"solution{ext}"
        dst = build_dir / src_name
        dst.write_bytes(code_bytes)
        if not lang_cfg.is_compiled or not lang_cfg.compiler_cmd:
            return CompileResult(True, f"/work/{src_name}", "Ngôn ngữ thông dịch sẵn sàng.", source_name=src_name)
        flags = shlex.split(lang_cfg.compile_flags) if lang_cfg.compile_flags else []
        cmd = [lang_cfg.compiler_cmd, *flags, f"/work/{src_name}", "-o", "/work/solution"]
        return _run_compiler(cmd, build_dir, "/work/solution", src_name)

    return CompileResult(False, "", f"Ngôn ngữ '{language_code}' chưa được hỗ trợ.")


def _run_compiler(cmd: list[str], build_dir: Path, entry: str, source_name: str) -> CompileResult:
    stdout_p = build_dir / "compile.out"
    stderr_p = build_dir / "compile.err"
    res = run_in_sandbox(
        cmd=cmd,
        workdir=build_dir,
        stdout_path=stdout_p,
        stderr_path=stderr_p,
        time_limit_ms=settings.compile_timeout_sec * 1000,
        memory_limit_mb=settings.compile_memory_mb,
        enforce_as_limit=False,  # Compilers (especially javac/g++/fpc) require higher virtual memory
        is_compile=True,
    )
    combined = "\n".join(filter(None, [res.stdout_preview.strip(), res.stderr_preview.strip()])).strip()
    if res.is_system_error:
        return CompileResult(False, "", res.error_message, source_name=source_name, is_system_error=True)
    if res.status != "OK":
        return CompileResult(False, "", combined or res.error_message, source_name=source_name)
    return CompileResult(True, entry, combined or "Biên dịch thành công.", source_name=source_name)


def build_execution_command(
    *,
    language_code: str,
    compile_res: CompileResult,
    lang_cfg: LanguageConfig | None,
    memory_limit_mb: int,
) -> tuple[list[str], bool]:
    """
    Return (command_in_sandbox, enforce_rlimit_as).
    Java requires JVM heap flag -Xmx instead of tight RLIMIT_AS.
    """
    if language_code in ("cpp", "c", "pascal"):
        return ["/work/solution"], True
    if language_code == "python3":
        return ["/usr/bin/python3", "-I", "/work/solution.py"], True
    if language_code == "java":
        heap_mb = max(64, memory_limit_mb)
        return [
            "/usr/bin/java",
            f"-Xmx{heap_mb}m",
            "-Xss64m",
            "-XX:+UseSerialGC",
            "-cp",
            "/work",
            compile_res.main_class,
        ], False
    if lang_cfg and lang_cfg.run_cmd:
        formatted = lang_cfg.run_cmd.format(
            binary="/work/solution",
            source=f"/work/{compile_res.source_name}",
            workdir="/work",
            main_class=compile_res.main_class,
            memory_mb=memory_limit_mb,
        )
        return shlex.split(formatted), True
    return ["/work/solution"], True
