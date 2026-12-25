from __future__ import annotations

import os
import resource
import shutil
import signal
import subprocess
import threading
import time
from dataclasses import dataclass
from pathlib import Path

from app.config import get_settings

settings = get_settings()

BWRAP_PATH = shutil.which("bwrap")


@dataclass
class SandboxResult:
    status: str  # OK | TLE | MLE | OLE | RE | IE
    exit_code: int
    signal_num: int
    time_ms: int
    wall_time_ms: int
    memory_kb: int
    stdout_preview: str
    stderr_preview: str
    error_message: str = ""
    is_system_error: bool = False


def is_bwrap_available() -> bool:
    return BWRAP_PATH is not None


def _build_bwrap_cmd(
    cmd: list[str],
    workdir: Path,
    ro_binds: list[tuple[Path, str]] | None = None,
) -> list[str]:
    assert BWRAP_PATH is not None
    bwrap_cmd: list[str] = [BWRAP_PATH]

    # Minimal read-only OS runtime mounts — host /home, /data, /etc/shadow, .env are NEVER visible
    system_ro_paths = [
        "/usr",
        "/lib",
        "/lib64",
        "/bin",
        "/sbin",
        "/etc/alternatives",
        "/etc/ld.so.cache",
        "/etc/ld.so.conf",
        "/etc/ld.so.conf.d",
        "/etc/fpc.cfg",
        "/etc/fpc-3.2.2.cfg",
        "/etc/java-21-openjdk",
        "/etc/ssl/certs",
    ]
    for p in system_ro_paths:
        if os.path.exists(p):
            bwrap_cmd.extend(["--ro-bind", p, p])

    if ro_binds:
        for host_path, sandbox_path in ro_binds:
            if host_path.exists():
                bwrap_cmd.extend(["--ro-bind", str(host_path), sandbox_path])

    bwrap_cmd.extend(
        [
            "--dev", "/dev",
            "--proc", "/proc",
            "--tmpfs", "/tmp",
            "--bind", str(workdir.resolve()), "/work",
            "--chdir", "/work",
            "--unshare-pid",
            "--unshare-net",
            "--unshare-ipc",
            "--unshare-uts",
            "--die-with-parent",
            "--new-session",
            "--clearenv",
            "--setenv", "PATH", "/usr/bin:/bin",
            "--setenv", "HOME", "/work",
            "--setenv", "TMPDIR", "/tmp",
            "--setenv", "LANG", "C.UTF-8",
            "--setenv", "LC_ALL", "C.UTF-8",
            "--",
        ]
    )
    bwrap_cmd.extend(cmd)
    return bwrap_cmd


def _read_preview(path: Path | None, max_bytes: int = 8192) -> str:
    if not path or not path.exists():
        return ""
    try:
        with open(path, "rb") as f:
            data = f.read(max_bytes + 1)
        text = data[:max_bytes].decode("utf-8", errors="replace")
        if len(data) > max_bytes:
            text += "\n... [đã rút gọn hiển thị]"
        return text
    except Exception:
        return ""


def run_in_sandbox(
    *,
    cmd: list[str],
    workdir: Path,
    stdin_path: Path | None = None,
    stdout_path: Path | None = None,
    stderr_path: Path | None = None,
    ro_binds: list[tuple[Path, str]] | None = None,
    time_limit_ms: int = 1000,
    memory_limit_mb: int = 256,
    max_output_bytes: int | None = None,
    max_procs: int = 32,
    enforce_as_limit: bool = True,
    is_compile: bool = False,
) -> SandboxResult:
    """
    Execute an untrusted program (or compiler/custom checker) inside an isolated
    Bubblewrap (bwrap) Linux namespace sandbox with strict POSIX resource limits.
    """
    max_out = max_output_bytes if max_output_bytes is not None else settings.max_output_bytes
    workdir.mkdir(parents=True, exist_ok=True)

    use_bwrap = settings.sandbox_mode == "bwrap" and is_bwrap_available()
    if settings.sandbox_mode == "bwrap" and not is_bwrap_available():
        return SandboxResult(
            status="IE",
            exit_code=-1,
            signal_num=0,
            time_ms=0,
            wall_time_ms=0,
            memory_kb=0,
            stdout_preview="",
            stderr_preview="",
            error_message="Bubblewrap (bwrap) không khả dụng trên máy chấm.",
            is_system_error=True,
        )

    full_cmd = _build_bwrap_cmd(cmd, workdir, ro_binds=ro_binds) if use_bwrap else cmd

    cpu_limit_sec = max(1, int((time_limit_ms + 999) // 1000) + 1)
    wall_timeout_sec = max(1.2, (time_limit_ms / 1000.0) * 1.5 + 0.5)
    if is_compile:
        wall_timeout_sec = max(float(settings.compile_timeout_sec), time_limit_ms / 1000.0)

    mem_limit_bytes = int(memory_limit_mb) * 1024 * 1024
    # Give bwrap + glibc shared libs a small virtual address overhead when enforcing RLIMIT_AS
    as_limit_bytes = mem_limit_bytes + (128 * 1024 * 1024)

    def _apply_rlimits() -> None:
        os.setsid()
        try:
            resource.setrlimit(resource.RLIMIT_CPU, (cpu_limit_sec, cpu_limit_sec + 1))
        except Exception:
            pass
        try:
            resource.setrlimit(resource.RLIMIT_FSIZE, (max_out, max_out))
        except Exception:
            pass
        try:
            resource.setrlimit(resource.RLIMIT_CORE, (0, 0))
        except Exception:
            pass
        try:
            nofile = 256 if is_compile else 64
            resource.setrlimit(resource.RLIMIT_NOFILE, (nofile, nofile))
        except Exception:
            pass
        if enforce_as_limit:
            try:
                resource.setrlimit(resource.RLIMIT_AS, (as_limit_bytes, as_limit_bytes))
            except Exception:
                pass
        # Note: RLIMIT_NPROC is per-UID on Linux, so only enforce high enough not to block sibling workers
        if not is_compile and max_procs > 0:
            try:
                soft, hard = resource.getrlimit(resource.RLIMIT_NPROC)
                target = min(hard, max(soft, max_procs)) if hard > 0 else soft
                if target > 0:
                    resource.setrlimit(resource.RLIMIT_NPROC, (target, hard))
            except Exception:
                pass

    stdin_f = open(stdin_path, "rb") if stdin_path and stdin_path.exists() else subprocess.DEVNULL
    stdout_f = open(stdout_path, "wb") if stdout_path else subprocess.DEVNULL
    stderr_f = open(stderr_path, "wb") if stderr_path else subprocess.DEVNULL

    timed_out = threading.Event()
    start_wall = time.monotonic()

    try:
        proc = subprocess.Popen(
            full_cmd,
            cwd=str(workdir) if not use_bwrap else None,
            stdin=stdin_f,
            stdout=stdout_f,
            stderr=stderr_f,
            preexec_fn=_apply_rlimits,
            close_fds=True,
        )

        def _watchdog() -> None:
            timed_out.set()
            try:
                os.killpg(os.getpgid(proc.pid), signal.SIGKILL)
            except Exception:
                try:
                    proc.kill()
                except Exception:
                    pass

        timer = threading.Timer(wall_timeout_sec, _watchdog)
        timer.daemon = True
        timer.start()
        try:
            _, wait_status, rusage = os.wait4(proc.pid, 0)
        finally:
            timer.cancel()

        wall_ms = int((time.monotonic() - start_wall) * 1000)
        cpu_ms = int((rusage.ru_utime + rusage.ru_stime) * 1000)
        peak_rss_kb = int(rusage.ru_maxrss)
        measured_time_ms = max(cpu_ms, min(wall_ms, time_limit_ms + 50)) if not timed_out.is_set() else wall_ms

        sig_num = os.WTERMSIG(wait_status) if os.WIFSIGNALED(wait_status) else 0
        exit_code = os.WEXITSTATUS(wait_status) if os.WIFEXITED(wait_status) else (-sig_num)

    except Exception as exc:
        return SandboxResult(
            status="IE",
            exit_code=-1,
            signal_num=0,
            time_ms=0,
            wall_time_ms=int((time.monotonic() - start_wall) * 1000),
            memory_kb=0,
            stdout_preview="",
            stderr_preview="",
            error_message=f"Lỗi khởi chạy sandbox: {exc}",
            is_system_error=True,
        )
    finally:
        for fh in (stdin_f, stdout_f, stderr_f):
            if fh is not subprocess.DEVNULL and hasattr(fh, "close"):
                try:
                    fh.close()
                except Exception:
                    pass

    stdout_prev = _read_preview(stdout_path)
    stderr_prev = _read_preview(stderr_path)

    # Check output limit exceeded
    out_size = stdout_path.stat().st_size if stdout_path and stdout_path.exists() else 0
    if sig_num == signal.SIGXFSZ or out_size >= max_out:
        return SandboxResult(
            status="OLE",
            exit_code=exit_code,
            signal_num=sig_num,
            time_ms=measured_time_ms,
            wall_time_ms=wall_ms,
            memory_kb=peak_rss_kb,
            stdout_preview=stdout_prev,
            stderr_preview=stderr_prev,
            error_message=f"Vượt quá giới hạn dung lượng đầu ra ({max_out // (1024 * 1024)} MB).",
        )

    # Check time limit exceeded
    if timed_out.is_set() or sig_num == signal.SIGXCPU or measured_time_ms > time_limit_ms:
        return SandboxResult(
            status="TLE",
            exit_code=exit_code,
            signal_num=sig_num,
            time_ms=max(measured_time_ms, time_limit_ms),
            wall_time_ms=wall_ms,
            memory_kb=peak_rss_kb,
            stdout_preview=stdout_prev,
            stderr_preview=stderr_prev,
            error_message=f"Vượt quá giới hạn thời gian ({time_limit_ms} ms).",
        )

    # Check memory limit exceeded
    mem_limit_kb = memory_limit_mb * 1024
    lower_err = stderr_prev.lower()
    if (
        peak_rss_kb > mem_limit_kb
        or "memoryerror" in lower_err
        or "outofmemoryerror" in lower_err
        or "std::bad_alloc" in lower_err
    ):
        return SandboxResult(
            status="MLE",
            exit_code=exit_code,
            signal_num=sig_num,
            time_ms=measured_time_ms,
            wall_time_ms=wall_ms,
            memory_kb=peak_rss_kb,
            stdout_preview=stdout_prev,
            stderr_preview=stderr_prev,
            error_message=f"Vượt quá giới hạn bộ nhớ ({memory_limit_mb} MB).",
        )

    # Check runtime error
    if sig_num != 0 or exit_code != 0:
        msg = f"Chương trình dừng bất thường (mã thoát {exit_code}"
        if sig_num:
            msg += f", tín hiệu {sig_num}"
        msg += ")."
        return SandboxResult(
            status="RE",
            exit_code=exit_code,
            signal_num=sig_num,
            time_ms=measured_time_ms,
            wall_time_ms=wall_ms,
            memory_kb=peak_rss_kb,
            stdout_preview=stdout_prev,
            stderr_preview=stderr_prev,
            error_message=msg,
        )

    return SandboxResult(
        status="OK",
        exit_code=0,
        signal_num=0,
        time_ms=measured_time_ms,
        wall_time_ms=wall_ms,
        memory_kb=peak_rss_kb,
        stdout_preview=stdout_prev,
        stderr_preview=stderr_prev,
    )
