from __future__ import annotations

import os
import stat
import zipfile
from dataclasses import dataclass
from pathlib import Path

from app.config import get_settings

settings = get_settings()


class ZipSecurityError(ValueError):
    """Raised when a ZIP archive violates Zip Slip, Zip Bomb, or symlink security rules."""


@dataclass
class ExtractedEntry:
    rel_path: str
    full_path: Path
    size: int


def _is_symlink(info: zipfile.ZipInfo) -> bool:
    mode = info.external_attr >> 16
    return stat.S_ISLNK(mode)


def _normalize_member_path(name: str) -> str:
    # Normalize Windows backslashes and strip leading slashes carefully
    cleaned = name.replace("\\", "/")
    if cleaned.startswith("/") or (len(cleaned) >= 2 and cleaned[1] == ":"):
        raise ZipSecurityError(f"Đường dẫn tuyệt đối không được phép trong file ZIP: {name}")
    parts = [p for p in cleaned.split("/") if p not in ("", ".")]
    if any(p == ".." for p in parts):
        raise ZipSecurityError(f"Phát hiện đường dẫn vượt thư mục (Zip Slip): {name}")
    return "/".join(parts)


def safe_extract_zip(
    zip_path: Path,
    dest_dir: Path,
    max_files: int | None = None,
    max_total_bytes: int | None = None,
    max_single_file_bytes: int | None = None,
    max_ratio: int | None = None,
) -> list[ExtractedEntry]:
    """
    Safely extract a ZIP archive with protection against:
    - Zip Slip (path traversal / absolute paths)
    - Symlink attacks
    - Zip Bomb (file count, single file size, total uncompressed size, compression ratio)
    - Header spoofing (actual streamed byte counting)
    """
    max_files = max_files or settings.max_zip_files
    max_total_bytes = max_total_bytes or settings.max_zip_uncompressed_bytes
    max_single_file_bytes = max_single_file_bytes or settings.max_zip_single_file_bytes
    max_ratio = max_ratio or settings.max_zip_compression_ratio

    dest_root = dest_dir.resolve()
    dest_root.mkdir(parents=True, exist_ok=True)

    if not zipfile.is_zipfile(zip_path):
        raise ZipSecurityError("Tệp tải lên không phải là file ZIP hợp lệ.")

    extracted: list[ExtractedEntry] = []
    total_written = 0
    file_count = 0

    with zipfile.ZipFile(zip_path, "r") as zf:
        infos = zf.infolist()
        if len(infos) > max_files * 2:
            raise ZipSecurityError(f"Số lượng mục trong file ZIP vượt quá giới hạn cho phép ({max_files}).")

        for info in infos:
            if _is_symlink(info):
                raise ZipSecurityError(f"Phát hiện liên kết mềm (symlink) nguy hiểm trong ZIP: {info.filename}")

            rel_path = _normalize_member_path(info.filename)
            if not rel_path:
                continue

            # Skip macOS metadata clutter safely
            if rel_path.startswith("__MACOSX/") or os.path.basename(rel_path) in (".DS_Store", "Thumbs.db"):
                continue

            target = (dest_root / rel_path).resolve()
            if not (target == dest_root or str(target).startswith(str(dest_root) + os.sep)):
                raise ZipSecurityError(f"Đường dẫn đích nằm ngoài thư mục cho phép: {info.filename}")

            if info.is_dir() or info.filename.endswith("/"):
                target.mkdir(parents=True, exist_ok=True)
                continue

            file_count += 1
            if file_count > max_files:
                raise ZipSecurityError(f"Số lượng tệp trong ZIP vượt giới hạn tối đa ({max_files}).")

            if info.file_size > max_single_file_bytes:
                raise ZipSecurityError(
                    f"Tệp '{rel_path}' vượt kích thước tối đa ({max_single_file_bytes // (1024 * 1024)} MB)."
                )

            if info.compress_size > 0 and info.file_size > 1024 * 1024:
                ratio = info.file_size / info.compress_size
                if ratio > max_ratio:
                    raise ZipSecurityError(
                        f"Phát hiện nghi vấn Zip Bomb tại '{rel_path}' (tỉ lệ nén {ratio:.1f}x > {max_ratio}x)."
                    )

            target.parent.mkdir(parents=True, exist_ok=True)
            written = 0
            with zf.open(info, "r") as src, open(target, "wb") as dst:
                while True:
                    chunk = src.read(65536)
                    if not chunk:
                        break
                    written += len(chunk)
                    total_written += len(chunk)
                    if written > max_single_file_bytes:
                        dst.close()
                        target.unlink(missing_ok=True)
                        raise ZipSecurityError(f"Tệp '{rel_path}' vượt giới hạn kích thước giải nén thực tế.")
                    if total_written > max_total_bytes:
                        dst.close()
                        target.unlink(missing_ok=True)
                        raise ZipSecurityError("Tổng dung lượng giải nén ZIP vượt giới hạn cho phép (Zip Bomb).")
                    dst.write(chunk)

            extracted.append(ExtractedEntry(rel_path=rel_path, full_path=target, size=written))

    return extracted
