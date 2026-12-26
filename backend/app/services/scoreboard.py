from __future__ import annotations

import csv
import io
from pathlib import Path
from typing import Any

from openpyxl import Workbook
from openpyxl.styles import Alignment, Border, Font, PatternFill, Side
from reportlab.lib import colors
from reportlab.lib.pagesizes import A4, landscape
from reportlab.lib.styles import ParagraphStyle
from reportlab.pdfbase import pdfmetrics
from reportlab.pdfbase.ttfonts import TTFont
from reportlab.platypus import Paragraph, SimpleDocTemplate, Spacer, Table, TableStyle
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models import Contest, Contestant, Problem, Submission

_FONT_REGISTERED = False


def _ensure_pdf_font() -> str:
    global _FONT_REGISTERED
    font_candidates = [
        "/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf",
        "/usr/share/fonts/truetype/liberation/LiberationSans-Regular.ttf",
    ]
    bold_candidates = [
        "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf",
        "/usr/share/fonts/truetype/liberation/LiberationSans-Bold.ttf",
    ]
    if not _FONT_REGISTERED:
        reg = next((p for p in font_candidates if Path(p).exists()), None)
        bld = next((p for p in bold_candidates if Path(p).exists()), None)
        if reg:
            pdfmetrics.registerFont(TTFont("TTJUnicode", reg))
            pdfmetrics.registerFont(TTFont("TTJUnicode-Bold", bld or reg))
            _FONT_REGISTERED = True
    return "TTJUnicode" if _FONT_REGISTERED else "Helvetica"


async def build_scoreboard(
    db: AsyncSession,
    contest: Contest,
    *,
    search: str = "",
    school: str = "",
    class_name: str = "",
    organization: str = "",
) -> dict[str, Any]:
    problems = list(
        (
            await db.execute(
                select(Problem)
                .where(Problem.contest_id == contest.id, Problem.is_active == True)  # noqa: E712
                .order_by(Problem.display_order, Problem.code)
            )
        ).scalars().all()
    )
    contestants = list(
        (
            await db.execute(
                select(Contestant)
                .where(Contestant.contest_id == contest.id)
                .order_by(Contestant.sbd)
            )
        ).scalars().all()
    )
    submissions = list(
        (
            await db.execute(
                select(Submission)
                .where(Submission.contest_id == contest.id)
                .order_by(Submission.submitted_at.asc())
            )
        ).scalars().all()
    )

    # Group submissions by (contestant_id, problem_id)
    grouped: dict[tuple[str, str], list[Submission]] = {}
    for s in submissions:
        grouped.setdefault((s.contestant_id, s.problem_id), []).append(s)

    def pick_submission(subs: list[Submission]) -> Submission | None:
        if not subs:
            return None
        if contest.scoring_policy == "best_submission":
            return max(subs, key=lambda x: (x.score, x.passed_tests, -x.max_time_ms, x.submitted_at.timestamp()))
        # last_submission: prefer explicitly selected, otherwise latest
        selected = [x for x in subs if x.is_selected_for_grading]
        return selected[-1] if selected else subs[-1]

    rows: list[dict[str, Any]] = []
    stale_count = 0

    for c in contestants:
        total_score = 0.0
        total_passed = 0
        total_tests = 0
        total_time_ms = 0
        submitted_count = 0
        pending_count = 0
        has_stale = False
        cells: dict[str, dict[str, Any]] = {}

        for p in problems:
            sub = pick_submission(grouped.get((c.id, p.id), []))
            if not sub:
                cells[p.id] = {
                    "problem_id": p.id,
                    "problem_code": p.code,
                    "submission_id": None,
                    "verdict": "NS",
                    "score": 0.0,
                    "max_score": p.max_score,
                    "passed_tests": 0,
                    "total_tests": 0,
                    "time_ms": 0,
                    "memory_kb": 0,
                    "language_code": None,
                    "is_stale": False,
                }
            else:
                submitted_count += 1
                if sub.status in ("Pending", "Judging"):
                    pending_count += 1
                if sub.is_stale:
                    has_stale = True
                    stale_count += 1
                total_score += sub.score
                total_passed += sub.passed_tests
                total_tests += sub.total_tests
                total_time_ms += sub.max_time_ms
                cells[p.id] = {
                    "problem_id": p.id,
                    "problem_code": p.code,
                    "submission_id": sub.id,
                    "verdict": sub.status,
                    "score": round(sub.score, 2),
                    "max_score": p.max_score,
                    "passed_tests": sub.passed_tests,
                    "total_tests": sub.total_tests,
                    "time_ms": sub.max_time_ms,
                    "memory_kb": sub.max_memory_kb,
                    "language_code": sub.language_code,
                    "is_stale": sub.is_stale,
                }

        if submitted_count == 0:
            grading_status = "NS"
        elif pending_count > 0:
            grading_status = "Pending"
        else:
            grading_status = "Done"

        bonus_pts = round(float(getattr(c, "bonus_points", 0.0) or 0.0), 2)
        bonus_reason = getattr(c, "bonus_reason", "") or ""
        problem_total = round(total_score, 2)
        grand_total = round(problem_total + bonus_pts, 2)

        rows.append(
            {
                "rank": 0,
                "contestant_id": c.id,
                "sbd": c.sbd,
                "full_name": c.full_name,
                "class_name": c.class_name,
                "school": c.school,
                "organization": c.organization,
                "exam_room": c.exam_room,
                "contestant_status": c.status,
                "problem_score": problem_total,
                "bonus_points": bonus_pts,
                "bonus_reason": bonus_reason,
                "total_score": grand_total,
                "max_total_score": round(sum(p.max_score for p in problems), 2),
                "passed_tests": total_passed,
                "total_tests": total_tests,
                "total_time_ms": total_time_ms,
                "grading_status": grading_status,
                "has_stale": has_stale,
                "problems": cells,
            }
        )

    # Sort according to tie_break_rule
    rule = contest.tie_break_rule
    if rule == "score_then_time":
        rows.sort(key=lambda r: (-r["total_score"], r["total_time_ms"], -r["passed_tests"], r["sbd"]))
    elif rule == "score_then_sbd":
        rows.sort(key=lambda r: (-r["total_score"], r["sbd"]))
    else:
        # score_then_ac_tests
        rows.sort(key=lambda r: (-r["total_score"], -r["passed_tests"], r["total_time_ms"], r["sbd"]))

    # Assign standard competition ranking (ties share rank)
    for idx, row in enumerate(rows):
        if idx == 0:
            row["rank"] = 1
        else:
            prev = rows[idx - 1]
            same = prev["total_score"] == row["total_score"]
            if rule == "score_then_ac_tests":
                same = same and prev["passed_tests"] == row["passed_tests"]
            elif rule == "score_then_time":
                same = same and prev["total_time_ms"] == row["total_time_ms"]
            row["rank"] = prev["rank"] if same else idx + 1

    # Filter options collected before filtering
    schools = sorted({r["school"] for r in rows if r["school"]})
    classes = sorted({r["class_name"] for r in rows if r["class_name"]})
    organizations = sorted({r["organization"] for r in rows if r["organization"]})

    # Apply filters after ranking so global rank stays accurate
    filtered = rows
    if search.strip():
        q = search.strip().lower()
        filtered = [r for r in filtered if q in r["sbd"].lower() or q in r["full_name"].lower()]
    if school.strip():
        filtered = [r for r in filtered if r["school"] == school]
    if class_name.strip():
        filtered = [r for r in filtered if r["class_name"] == class_name]
    if organization.strip():
        filtered = [r for r in filtered if r["organization"] == organization]

    return {
        "contest_id": contest.id,
        "contest_name": contest.name,
        "is_locked": contest.is_locked,
        "is_published": contest.is_published,
        "scoring_policy": contest.scoring_policy,
        "tie_break_rule": contest.tie_break_rule,
        "stale_submissions_count": stale_count,
        "problems": [
            {"id": p.id, "code": p.code, "title": p.title, "max_score": p.max_score}
            for p in problems
        ],
        "filters": {
            "schools": schools,
            "classes": classes,
            "organizations": organizations,
        },
        "rows": filtered,
        "total_contestants": len(rows),
    }


def export_scoreboard_csv(scoreboard: dict[str, Any]) -> bytes:
    buf = io.StringIO()
    writer = csv.writer(buf)
    probs = scoreboard["problems"]
    header = ["Hạng", "SBD", "Họ và tên", "Lớp", "Trường", "Đơn vị"]
    header.extend([f"{p['code']} ({p['max_score']})" for p in probs])
    header.extend(["Tổng điểm", "Test đạt", "Trạng thái"])
    writer.writerow(header)

    for row in scoreboard["rows"]:
        line = [
            row["rank"],
            row["sbd"],
            row["full_name"],
            row["class_name"],
            row["school"],
            row["organization"],
        ]
        for p in probs:
            cell = row["problems"].get(p["id"], {})
            line.append(cell.get("score", 0.0) if cell.get("verdict") != "NS" else "NS")
        line.extend([row["total_score"], f"{row['passed_tests']}/{row['total_tests']}", row["grading_status"]])
        writer.writerow(line)

    # UTF-8 BOM so Microsoft Excel displays Vietnamese cleanly
    return ("\ufeff" + buf.getvalue()).encode("utf-8")


def export_scoreboard_excel(scoreboard: dict[str, Any]) -> bytes:
    wb = Workbook()
    ws = wb.active
    ws.title = "Bảng điểm tổng hợp"

    header_fill = PatternFill(start_color="9B3F26", end_color="9B3F26", fill_type="solid")
    soft_fill = PatternFill(start_color="F8F7F2", end_color="F8F7F2", fill_type="solid")
    border = Border(
        left=Side(style="thin", color="DED9CE"),
        right=Side(style="thin", color="DED9CE"),
        top=Side(style="thin", color="DED9CE"),
        bottom=Side(style="thin", color="DED9CE"),
    )

    ws.merge_cells("A1:J1")
    ws["A1"] = f"BẢNG ĐIỂM KỲ THI: {scoreboard['contest_name']}"
    ws["A1"].font = Font(name="Calibri", size=14, bold=True, color="9B3F26")
    ws["A2"] = f"Hệ thống chấm bài tự động TouchTechJudge — Quy tắc đồng điểm: {scoreboard['tie_break_rule']}"
    ws["A2"].font = Font(name="Calibri", size=10, italic=True, color="78716C")

    probs = scoreboard["problems"]
    headers = ["Hạng", "Số báo danh", "Họ và tên", "Lớp", "Trường", "Đơn vị"]
    headers.extend([f"{p['code']}\n(/{p['max_score']})" for p in probs])
    headers.extend(["Tổng điểm", "Số test đạt", "Trạng thái"])

    start_row = 4
    for col_idx, h in enumerate(headers, start=1):
        cell = ws.cell(row=start_row, column=col_idx, value=h)
        cell.fill = header_fill
        cell.font = Font(bold=True, color="FFFFFF")
        cell.alignment = Alignment(horizontal="center", vertical="center", wrap_text=True)
        cell.border = border

    for r_idx, row in enumerate(scoreboard["rows"], start=start_row + 1):
        vals: list[Any] = [
            row["rank"],
            row["sbd"],
            row["full_name"],
            row["class_name"],
            row["school"],
            row["organization"],
        ]
        for p in probs:
            c = row["problems"].get(p["id"], {})
            vals.append(c.get("score", 0.0) if c.get("verdict") != "NS" else "NS")
        vals.extend([row["total_score"], f"{row['passed_tests']}/{row['total_tests']}", row["grading_status"]])
        for col_idx, v in enumerate(vals, start=1):
            cell = ws.cell(row=r_idx, column=col_idx, value=v)
            cell.border = border
            if r_idx % 2 == 1:
                cell.fill = soft_fill
            if col_idx in (1, 2) or col_idx >= 7:
                cell.alignment = Alignment(horizontal="center")
            if col_idx == len(vals) - 2:
                cell.font = Font(bold=True, color="9B3F26")

    from openpyxl.utils import get_column_letter

    for col_idx, col in enumerate(ws.columns, start=1):
        col_letter = get_column_letter(col_idx)
        max_len = max((len(str(c.value or "")) for c in col if c.row >= start_row), default=10)
        ws.column_dimensions[col_letter].width = min(max(max_len + 4, 12), 34)

    out = io.BytesIO()
    wb.save(out)
    return out.getvalue()


def export_scoreboard_pdf(scoreboard: dict[str, Any]) -> bytes:
    font_name = _ensure_pdf_font()
    bold_font = f"{font_name}-Bold" if font_name == "TTJUnicode" else "Helvetica-Bold"
    buf = io.BytesIO()
    doc = SimpleDocTemplate(buf, pagesize=landscape(A4), leftMargin=24, rightMargin=24, topMargin=28, bottomMargin=28)

    title_style = ParagraphStyle("Title", fontName=bold_font, fontSize=14, textColor=colors.HexColor("#9B3F26"), leading=18)
    sub_style = ParagraphStyle("Sub", fontName=font_name, fontSize=9.5, textColor=colors.HexColor("#78716C"), leading=13)
    cell_style = ParagraphStyle("Cell", fontName=font_name, fontSize=8.5, textColor=colors.HexColor("#292524"), leading=11)

    elements: list[Any] = [
        Paragraph(f"BẢNG ĐIỂM KỲ THI: {scoreboard['contest_name']}", title_style),
        Spacer(1, 4),
        Paragraph("TouchTechJudge – Hệ thống chấm bài lập trình tự động (Chính xác – Công bằng – Hiệu quả)", sub_style),
        Spacer(1, 12),
    ]

    probs = scoreboard["problems"]
    header = ["Hạng", "SBD", "Họ và tên", "Trường"] + [p["code"] for p in probs] + ["Tổng điểm", "Test đạt"]
    table_data = [header]
    for r in scoreboard["rows"]:
        line = [
            str(r["rank"]),
            r["sbd"],
            Paragraph(r["full_name"], cell_style),
            Paragraph(r["school"] or "-", cell_style),
        ]
        for p in probs:
            c = r["problems"].get(p["id"], {})
            line.append(f"{c['score']:.2f}" if c.get("verdict") != "NS" else "NS")
        line.extend([f"{r['total_score']:.2f}", f"{r['passed_tests']}/{r['total_tests']}"])
        table_data.append(line)

    tbl = Table(table_data, repeatRows=1)
    tbl.setStyle(
        TableStyle(
            [
                ("BACKGROUND", (0, 0), (-1, 0), colors.HexColor("#9B3F26")),
                ("TEXTCOLOR", (0, 0), (-1, 0), colors.white),
                ("FONTNAME", (0, 0), (-1, 0), bold_font),
                ("FONTNAME", (0, 1), (-1, -1), font_name),
                ("FONTSIZE", (0, 0), (-1, -1), 8.5),
                ("GRID", (0, 0), (-1, -1), 0.5, colors.HexColor("#DED9CE")),
                ("ROWBACKGROUNDS", (0, 1), (-1, -1), [colors.white, colors.HexColor("#F8F7F2")]),
                ("ALIGN", (0, 0), (1, -1), "CENTER"),
                ("ALIGN", (4, 0), (-1, -1), "CENTER"),
                ("VALIGN", (0, 0), (-1, -1), "MIDDLE"),
                ("TOPPADDING", (0, 0), (-1, -1), 5),
                ("BOTTOMPADDING", (0, 0), (-1, -1), 5),
            ]
        )
    )
    elements.append(tbl)
    doc.build(elements)
    return buf.getvalue()
