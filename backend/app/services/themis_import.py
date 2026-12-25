from __future__ import annotations

import hashlib
import json
import re
import shutil
import tempfile
import zipfile
from pathlib import Path
from typing import Any

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.config import get_settings
from app.core.zip_security import safe_extract_zip
from app.judge.languages import detect_language_from_filename
from app.models import Contest, Contestant, Problem, Submission, TestCase

settings = get_settings()

INPUT_EXTS = {".inp", ".in", ".input"}
OUTPUT_EXTS = {".out", ".ans", ".output", ".ok"}


def _sha256_file(path: Path) -> str:
    h = hashlib.sha256()
    with open(path, "rb") as f:
        while chunk := f.read(65536):
            h.update(chunk)
    return h.hexdigest()


def _parse_settings_cfg(path: Path) -> tuple[dict[str, Any], str | None]:
    """
    Parse settings.cfg ONLY if it is plain UTF-8/ASCII text (INI/key=value/JSON).
    If it is binary/serialized Delphi data (Themis native binary format), do NOT guess;
    return empty config with a clear Vietnamese warning for the teacher.
    """
    raw = path.read_bytes()
    # Heuristic: check for NUL bytes or high ratio of non-printable control chars
    if b"\x00" in raw[:512]:
        return {}, (
            f"Tệp '{path.name}' ở định dạng nhị phân nội bộ của Themis. "
            "Hệ thống không tự suy đoán thông số nhị phân — vui lòng kiểm tra lại giới hạn thời gian/bộ nhớ/điểm."
        )
    try:
        text = raw.decode("utf-8")
    except UnicodeDecodeError:
        return {}, f"Tệp '{path.name}' không phải văn bản UTF-8 hợp lệ, đã bỏ qua phân tích tự động."

    parsed: dict[str, Any] = {}
    # Try JSON first
    try:
        obj = json.loads(text)
        if isinstance(obj, dict):
            return obj, None
    except Exception:
        pass

    # Try plain key=value / INI lines
    for line in text.splitlines():
        line = line.strip()
        if not line or line.startswith("#") or line.startswith(";") or line.startswith("["):
            continue
        if "=" in line:
            k, v = line.split("=", 1)
            k_low = k.strip().lower()
            v_str = v.strip().strip('"').strip("'")
            if k_low in ("timelimit", "time_limit", "time_limit_ms"):
                try:
                    num = float(v_str)
                    parsed["time_limit_ms"] = int(num * 1000) if num <= 60 else int(num)
                except ValueError:
                    pass
            elif k_low in ("memorylimit", "memory_limit", "memory_limit_mb"):
                try:
                    parsed["memory_limit_mb"] = int(float(v_str))
                except ValueError:
                    pass
            elif k_low in ("inputfile", "input_file", "input_filename"):
                parsed["input_filename"] = v_str
            elif k_low in ("outputfile", "output_file", "output_filename"):
                parsed["output_filename"] = v_str
            elif k_low in ("maxscore", "max_score", "score"):
                try:
                    parsed["max_score"] = float(v_str)
                except ValueError:
                    pass

    if not parsed:
        return {}, f"Không trích xuất được thông số cấu hình chuẩn từ '{path.name}', sử dụng cấu hình mặc định."
    return parsed, None


def _find_io_pair(test_dir: Path, problem_code: str) -> tuple[Path | None, Path | None]:
    files = [f for f in test_dir.iterdir() if f.is_file()]
    inp_file: Path | None = None
    out_file: Path | None = None
    for f in sorted(files, key=lambda x: x.name.lower()):
        ext = f.suffix.lower()
        if ext in INPUT_EXTS and inp_file is None:
            inp_file = f
        elif ext in OUTPUT_EXTS and out_file is None:
            out_file = f
    # Fallback by stem containing inp/out
    if inp_file is None:
        for f in files:
            if "inp" in f.name.lower() and f != out_file:
                inp_file = f
                break
    if out_file is None:
        for f in files:
            if ("out" in f.name.lower() or "ans" in f.name.lower()) and f != inp_file:
                out_file = f
                break
    return inp_file, out_file


async def import_themis_tasks_dir(
    db: AsyncSession,
    contest: Contest,
    tasks_root: Path,
    target_problem_id: str | None = None,
) -> dict[str, Any]:
    """
    Import testcases from an extracted directory matching Themis Tasks/ layout:
      Tasks/BAI1/TEST01/BAI1.INP + BAI1.OUT
    Also handles direct single-problem folder (TEST01/, TEST02/) when target_problem_id is given.
    """
    report: dict[str, Any] = {
        "problems_created": 0,
        "problems_updated": 0,
        "tests_imported": 0,
        "warnings": [],
        "duplicate_tests": [],
        "missing_io_tests": [],
    }

    # Unwrap top-level single wrapper folder or Tasks/ folder
    root = tasks_root
    subdirs = [d for d in root.iterdir() if d.is_dir() and not d.name.startswith("__")]
    if len(subdirs) == 1 and subdirs[0].name.lower() in ("tasks", "themiscontest", "tests", "bo_test"):
        root = subdirs[0]
        subdirs = [d for d in root.iterdir() if d.is_dir() and not d.name.startswith("__")]
        if len(subdirs) == 1 and subdirs[0].name.lower() == "tasks":
            root = subdirs[0]
            subdirs = [d for d in root.iterdir() if d.is_dir() and not d.name.startswith("__")]

    # Detect if root directly contains TEST01/TEST02 (single problem mode)
    def looks_like_test_dir(d: Path) -> bool:
        in_f, out_f = _find_io_pair(d, d.name)
        return in_f is not None or out_f is not None

    problem_dirs: list[tuple[str, Path]] = []
    if target_problem_id:
        prob = (
            await db.execute(
                select(Problem).where(Problem.id == target_problem_id, Problem.contest_id == contest.id)
            )
        ).scalar_one_or_none()
        if not prob:
            raise ValueError("Không tìm thấy bài thi đích trong kỳ thi hiện tại.")
        if subdirs and all(looks_like_test_dir(d) for d in subdirs):
            problem_dirs.append((prob.code, root))
        elif len(subdirs) == 1:
            problem_dirs.append((prob.code, subdirs[0]))
        else:
            # Look for matching folder by problem code
            matched = [d for d in subdirs if d.name.upper() == prob.code.upper()]
            if matched:
                problem_dirs.append((prob.code, matched[0]))
            else:
                problem_dirs.append((prob.code, root))
    else:
        for d in sorted(subdirs, key=lambda x: x.name.lower()):
            child_dirs = [c for c in d.iterdir() if c.is_dir()]
            if child_dirs and any(looks_like_test_dir(c) for c in child_dirs):
                problem_dirs.append((d.name.upper(), d))
            elif looks_like_test_dir(d):
                # Flat TEST folders without problem wrapper -> attach to default/imported problem
                problem_dirs.append(("IMPORTED", root))
                break

    if not problem_dirs:
        report["warnings"].append("Không phát hiện cấu trúc thư mục bài thi / bộ test hợp lệ.")
        return report

    for prob_code, pdir in problem_dirs:
        prob = (
            await db.execute(
                select(Problem).where(Problem.contest_id == contest.id, Problem.code == prob_code)
            )
        ).scalar_one_or_none()

        # Check settings.cfg if present
        cfg_data: dict[str, Any] = {}
        cfg_file = next((f for f in pdir.iterdir() if f.is_file() and f.name.lower() == "settings.cfg"), None)
        if cfg_file:
            cfg_data, warn = _parse_settings_cfg(cfg_file)
            if warn:
                report["warnings"].append(f"[{prob_code}] {warn}")

        if not prob:
            prob = Problem(
                contest_id=contest.id,
                code=prob_code,
                title=f"Bài thi {prob_code}",
                max_score=float(cfg_data.get("max_score", 5.0)),
                time_limit_ms=int(cfg_data.get("time_limit_ms", 1000)),
                memory_limit_mb=int(cfg_data.get("memory_limit_mb", 256)),
                io_mode="file",
                input_filename=cfg_data.get("input_filename", f"{prob_code}.INP"),
                output_filename=cfg_data.get("output_filename", f"{prob_code}.OUT"),
                checker_type="token",
            )
            prob.config_hash = prob.compute_config_hash()
            db.add(prob)
            await db.flush()
            report["problems_created"] += 1
        else:
            if cfg_data:
                if "time_limit_ms" in cfg_data:
                    prob.time_limit_ms = int(cfg_data["time_limit_ms"])
                if "memory_limit_mb" in cfg_data:
                    prob.memory_limit_mb = int(cfg_data["memory_limit_mb"])
                if "input_filename" in cfg_data:
                    prob.input_filename = cfg_data["input_filename"]
                if "output_filename" in cfg_data:
                    prob.output_filename = cfg_data["output_filename"]
            report["problems_updated"] += 1

        test_dirs = sorted([c for c in pdir.iterdir() if c.is_dir()], key=lambda x: x.name.lower())
        existing_tcs = {
            tc.name: tc
            for tc in (await db.execute(select(TestCase).where(TestCase.problem_id == prob.id))).scalars().all()
        }
        seen_hashes: dict[str, str] = {}
        imported_tcs: list[TestCase] = []

        for idx, tdir in enumerate(test_dirs, start=1):
            in_src, out_src = _find_io_pair(tdir, prob_code)
            if in_src is None and out_src is None:
                continue
            if in_src is None or out_src is None:
                missing_what = "Input" if in_src is None else "Output"
                report["missing_io_tests"].append(f"{prob_code}/{tdir.name} (thiếu {missing_what})")
                report["warnings"].append(f"[{prob_code}/{tdir.name}] Thiếu file {missing_what}.")

            dest_tdir = settings.storage_path / "testcases" / contest.id / prob.id / tdir.name
            dest_tdir.mkdir(parents=True, exist_ok=True)

            in_dest: Path | None = None
            out_dest: Path | None = None
            in_hash = ""
            out_hash = ""
            in_size = 0
            out_size = 0

            if in_src:
                in_dest = dest_tdir / in_src.name
                shutil.copy2(in_src, in_dest)
                in_hash = _sha256_file(in_dest)
                in_size = in_dest.stat().st_size
                if not prob.input_filename:
                    prob.input_filename = in_src.name
                if in_hash in seen_hashes:
                    report["duplicate_tests"].append(f"{prob_code}/{tdir.name} trùng Input với {seen_hashes[in_hash]}")
                else:
                    seen_hashes[in_hash] = tdir.name

            if out_src:
                out_dest = dest_tdir / out_src.name
                shutil.copy2(out_src, out_dest)
                out_hash = _sha256_file(out_dest)
                out_size = out_dest.stat().st_size
                if not prob.output_filename:
                    prob.output_filename = out_src.name

            tc = existing_tcs.get(tdir.name)
            if not tc:
                tc = TestCase(
                    problem_id=prob.id,
                    name=tdir.name,
                    display_order=idx,
                )
                db.add(tc)
            tc.input_path = str(in_dest) if in_dest else None
            tc.output_path = str(out_dest) if out_dest else None
            tc.input_size = in_size
            tc.output_size = out_size
            tc.input_hash = in_hash
            tc.output_hash = out_hash
            tc.display_order = idx
            imported_tcs.append(tc)
            report["tests_imported"] += 1

        # Evenly distribute problem max_score across newly imported tests if scores were default
        if imported_tcs and prob.max_score > 0:
            per_test = round(prob.max_score / len(imported_tcs), 4)
            for tc in imported_tcs:
                tc.score = per_test

        # Bump problem test_version & mark existing submissions stale
        prob.test_version += 1
        prob.config_hash = prob.compute_config_hash()
        old_subs = (
            await db.execute(select(Submission).where(Submission.problem_id == prob.id))
        ).scalars().all()
        for s in old_subs:
            if s.status not in ("Pending", "NS"):
                s.is_stale = True

    await db.commit()
    return report


async def import_themis_contestants_dir(
    db: AsyncSession,
    contest: Contest,
    contestants_root: Path,
    *,
    source_type: str = "themis_import",
    uploaded_by: str | None = None,
) -> dict[str, Any]:
    """
    Import submissions from Themis Contestants/ folder layout:
      Contestants/SBD001/BAI1.cpp
      Contestants/SBD002/BAI1.py
    NEVER overwrites original source files; detects missing/wrong filenames & duplicate code hashes.
    """
    report: dict[str, Any] = {
        "contestants_created": 0,
        "submissions_imported": 0,
        "duplicates_detected": [],
        "warnings": [],
        "unmatched_files": [],
    }

    root = contestants_root
    subdirs = [d for d in root.iterdir() if d.is_dir() and not d.name.startswith("__")]
    if len(subdirs) == 1 and subdirs[0].name.lower() in ("contestants", "themiscontest", "bailam", "submissions"):
        root = subdirs[0]
        subdirs = [d for d in root.iterdir() if d.is_dir() and not d.name.startswith("__")]
        if len(subdirs) == 1 and subdirs[0].name.lower() == "contestants":
            root = subdirs[0]
            subdirs = [d for d in root.iterdir() if d.is_dir() and not d.name.startswith("__")]

    problems = {
        p.code.upper(): p
        for p in (await db.execute(select(Problem).where(Problem.contest_id == contest.id))).scalars().all()
    }
    contestants_by_sbd = {
        c.sbd.upper(): c
        for c in (await db.execute(select(Contestant).where(Contestant.contest_id == contest.id))).scalars().all()
    }
    existing_hashes = {
        (s.contestant_id, s.problem_id, s.source_hash)
        for s in (await db.execute(select(Submission).where(Submission.contest_id == contest.id))).scalars().all()
    }

    for cdir in sorted(subdirs, key=lambda x: x.name.lower()):
        sbd = cdir.name.strip()
        if not sbd:
            continue
        contestant = contestants_by_sbd.get(sbd.upper())
        if not contestant:
            contestant = Contestant(
                contest_id=contest.id,
                sbd=sbd,
                full_name=f"Thí sinh {sbd}",
                status="active",
            )
            db.add(contestant)
            await db.flush()
            contestants_by_sbd[sbd.upper()] = contestant
            report["contestants_created"] += 1

        files = [f for f in cdir.rglob("*") if f.is_file() and not f.name.startswith(".")]
        found_prob_codes: set[str] = set()
        for f in sorted(files, key=lambda x: x.name.lower()):
            stem = f.stem.upper()
            lang = detect_language_from_filename(f.name)
            if not lang:
                report["unmatched_files"].append(f"{sbd}/{f.name} (định dạng không hỗ trợ)")
                continue
            prob = problems.get(stem)
            if not prob:
                report["unmatched_files"].append(f"{sbd}/{f.name} (không khớp mã bài thi)")
                report["warnings"].append(f"Tệp '{sbd}/{f.name}' không khớp với mã bài thi nào trong kỳ thi.")
                continue

            found_prob_codes.add(prob.code.upper())
            src_hash = _sha256_file(f)
            if (contestant.id, prob.id, src_hash) in existing_hashes:
                report["duplicates_detected"].append(f"{sbd}/{f.name} (nội dung trùng lặp)")
                continue

            # Deselect previous submissions for this contestant+problem if policy is last_submission
            prev_subs = (
                await db.execute(
                    select(Submission).where(
                        Submission.contest_id == contest.id,
                        Submission.contestant_id == contestant.id,
                        Submission.problem_id == prob.id,
                        Submission.is_selected_for_grading == True,  # noqa: E712
                    )
                )
            ).scalars().all()
            for ps in prev_subs:
                ps.is_selected_for_grading = False

            sub = Submission(
                contest_id=contest.id,
                contestant_id=contestant.id,
                problem_id=prob.id,
                language_code=lang,
                original_filename=f.name,
                stored_path="",
                source_hash=src_hash,
                source_size=f.stat().st_size,
                source_type=source_type,
                is_selected_for_grading=True,
                status="Pending",
                max_score=prob.max_score,
                problem_config_hash=prob.config_hash,
                created_by=uploaded_by,
            )
            db.add(sub)
            await db.flush()

            dest_dir = settings.storage_path / "submissions_raw" / contest.id / sub.id
            dest_dir.mkdir(parents=True, exist_ok=True)
            dest_file = dest_dir / f.name
            shutil.copy2(f, dest_file)
            sub.stored_path = str(dest_file)

            existing_hashes.add((contestant.id, prob.id, src_hash))
            report["submissions_imported"] += 1

        # Warn about missing problem submissions for this contestant
        for pcode in problems:
            if pcode not in found_prob_codes:
                report["warnings"].append(f"Thí sinh {sbd} chưa có bài nộp cho mã bài {pcode}.")

    await db.commit()
    return report


async def import_themis_contest_archive(
    db: AsyncSession,
    contest: Contest,
    archive_path: Path,
    *,
    uploaded_by: str | None = None,
) -> dict[str, Any]:
    """
    Import a verified Themis .contest file (ZIP archive) or TouchTechJudge backup ZIP.
    Extracts safely via zip_security, imports Tasks/ and Contestants/ if present,
    and reports any unverified internal Themis files transparently.
    """
    tmp = Path(tempfile.mkdtemp(prefix="ttj_contest_imp_"))
    try:
        entries = safe_extract_zip(archive_path, tmp)
        summary: dict[str, Any] = {
            "files_extracted": len(entries),
            "tasks_report": None,
            "contestants_report": None,
            "unverified_files": [],
            "notes": [
                "Đã giải nén gói .contest/.zip an toàn qua bộ kiểm tra Zip Slip, Zip Bomb và Symlink."
            ],
        }

        # Locate Tasks/ and Contestants/ anywhere up to depth 2
        tasks_dir: Path | None = None
        contestants_dir: Path | None = None
        for d in [tmp, *tmp.rglob("*")]:
            if not d.is_dir():
                continue
            low = d.name.lower()
            if low == "tasks" and tasks_dir is None:
                tasks_dir = d
            elif low == "contestants" and contestants_dir is None:
                contestants_dir = d

        # Check for TouchTechJudge manifest.json
        manifest_path = tmp / "manifest.json"
        if manifest_path.exists():
            try:
                manifest = json.loads(manifest_path.read_text(encoding="utf-8"))
                summary["notes"].append(
                    f"Phát hiện tệp manifest TouchTechJudge (phiên bản {manifest.get('format_version', '1.0')})."
                )
            except Exception:
                pass

        if tasks_dir:
            summary["tasks_report"] = await import_themis_tasks_dir(db, contest, tasks_dir)
        if contestants_dir:
            summary["contestants_report"] = await import_themis_contestants_dir(
                db, contest, contestants_dir, source_type="zip_import", uploaded_by=uploaded_by
            )

        # Report any extra top-level files not recognized as standard Tasks/ or Contestants/
        for item in tmp.iterdir():
            if item.is_file() and item.name != "manifest.json":
                summary["unverified_files"].append(item.name)

        if summary["unverified_files"]:
            summary["notes"].append(
                "Một số tệp nội bộ đặc thù của Themis không được tự suy đoán cấu trúc: "
                + ", ".join(summary["unverified_files"][:10])
            )
        return summary
    finally:
        shutil.rmtree(tmp, ignore_errors=True)


async def export_contest_zip(db: AsyncSession, contest: Contest) -> Path:
    """Export entire contest (manifest, Tasks/, Contestants/, contestants metadata, scores) as a ZIP."""
    problems = list(
        (await db.execute(select(Problem).where(Problem.contest_id == contest.id).order_by(Problem.display_order))).scalars().all()
    )
    contestants = list(
        (await db.execute(select(Contestant).where(Contestant.contest_id == contest.id).order_by(Contestant.sbd))).scalars().all()
    )
    submissions = list(
        (await db.execute(select(Submission).where(Submission.contest_id == contest.id))).scalars().all()
    )

    c_map = {c.id: c for c in contestants}
    p_map = {p.id: p for p in problems}

    export_dir = settings.storage_path / "exports"
    export_dir.mkdir(parents=True, exist_ok=True)
    safe_code = re.sub(r"[^A-Za-z0-9_-]", "_", contest.code)
    zip_out = export_dir / f"{safe_code}_backup.zip"

    manifest = {
        "format": "TouchTechJudge-Contest-Archive",
        "format_version": "1.0",
        "contest": {
            "code": contest.code,
            "name": contest.name,
            "description": contest.description,
            "total_score": contest.total_score,
            "mode": contest.mode,
            "scoring_policy": contest.scoring_policy,
            "tie_break_rule": contest.tie_break_rule,
            "allowed_languages": contest.allowed_languages,
        },
        "problems": [
            {
                "code": p.code,
                "title": p.title,
                "max_score": p.max_score,
                "time_limit_ms": p.time_limit_ms,
                "memory_limit_mb": p.memory_limit_mb,
                "io_mode": p.io_mode,
                "input_filename": p.input_filename,
                "output_filename": p.output_filename,
                "checker_type": p.checker_type,
                "checker_config": p.checker_config,
            }
            for p in problems
        ],
        "contestants": [
            {
                "sbd": c.sbd,
                "full_name": c.full_name,
                "dob": c.dob,
                "class_name": c.class_name,
                "school": c.school,
                "organization": c.organization,
                "exam_room": c.exam_room,
                "status": c.status,
            }
            for c in contestants
        ],
    }

    with zipfile.ZipFile(zip_out, "w", compression=zipfile.ZIP_DEFLATED) as zf:
        zf.writestr("manifest.json", json.dumps(manifest, ensure_ascii=False, indent=2))

        for p in problems:
            tcs = (
                await db.execute(
                    select(TestCase).where(TestCase.problem_id == p.id).order_by(TestCase.display_order)
                )
            ).scalars().all()
            cfg_lines = [
                f"TimeLimit={p.time_limit_ms / 1000:.3f}",
                f"MemoryLimit={p.memory_limit_mb}",
                f"MaxScore={p.max_score}",
                f"InputFile={p.input_filename}",
                f"OutputFile={p.output_filename}",
            ]
            zf.writestr(f"Tasks/{p.code}/settings.cfg", "\n".join(cfg_lines) + "\n")
            for tc in tcs:
                if tc.input_path and Path(tc.input_path).exists():
                    zf.write(tc.input_path, f"Tasks/{p.code}/{tc.name}/{Path(tc.input_path).name}")
                if tc.output_path and Path(tc.output_path).exists():
                    zf.write(tc.output_path, f"Tasks/{p.code}/{tc.name}/{Path(tc.output_path).name}")

        for s in submissions:
            if not s.is_selected_for_grading:
                continue
            c = c_map.get(s.contestant_id)
            p = p_map.get(s.problem_id)
            if c and p and s.stored_path and Path(s.stored_path).exists():
                zf.write(s.stored_path, f"Contestants/{c.sbd}/{s.original_filename}")

    return zip_out
