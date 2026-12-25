from __future__ import annotations

import io
from collections import Counter
from statistics import mean, median
from typing import Any

from openpyxl import Workbook
from openpyxl.styles import Alignment, Font, PatternFill
from reportlab.lib import colors
from reportlab.lib.pagesizes import A4
from reportlab.lib.styles import ParagraphStyle
from reportlab.platypus import Paragraph, SimpleDocTemplate, Spacer, Table, TableStyle
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models import Contest, Problem, Submission
from app.services.scoreboard import _ensure_pdf_font, build_scoreboard


async def build_contest_report(db: AsyncSession, contest: Contest) -> dict[str, Any]:
    sb = await build_scoreboard(db, contest)
    rows = sb["rows"]
    probs = sb["problems"]
    submissions = list(
        (await db.execute(select(Submission).where(Submission.contest_id == contest.id))).scalars().all()
    )

    scores = [r["total_score"] for r in rows]
    max_possible = max((r["max_total_score"] for r in rows), default=contest.total_score) or contest.total_score or 20.0

    # Score distribution buckets (5 buckets from 0%..100%)
    step = max_possible / 5.0
    buckets = []
    for i in range(5):
        lo = round(i * step, 2)
        hi = round((i + 1) * step, 2)
        if i == 4:
            cnt = sum(1 for s in scores if lo <= s <= hi + 1e-6)
        else:
            cnt = sum(1 for s in scores if lo <= s < hi)
        buckets.append({"range": f"{lo:g} - {hi:g}", "min": lo, "max": hi, "count": cnt})

    # Per-problem difficulty & statistics
    problem_stats = []
    for p in probs:
        pid = p["id"]
        p_cells = [r["problems"][pid] for r in rows if pid in r["problems"]]
        submitted = [c for c in p_cells if c["verdict"] != "NS"]
        ac_count = sum(1 for c in submitted if c["verdict"] == "AC")
        pc_count = sum(1 for c in submitted if c["verdict"] == "PC")
        avg_sc = round(mean([c["score"] for c in p_cells]), 2) if p_cells else 0.0
        ac_rate = round((ac_count / len(rows)) * 100, 1) if rows else 0.0
        if ac_rate >= 70:
            difficulty = "Dễ"
        elif ac_rate >= 35:
            difficulty = "Trung bình"
        else:
            difficulty = "Khó"
        problem_stats.append(
            {
                "problem_id": pid,
                "code": p["code"],
                "title": p["title"],
                "max_score": p["max_score"],
                "submitted_count": len(submitted),
                "ac_count": ac_count,
                "pc_count": pc_count,
                "ac_rate": ac_rate,
                "avg_score": avg_sc,
                "avg_passed_tests": round(mean([c["passed_tests"] for c in submitted]), 2) if submitted else 0.0,
                "difficulty": difficulty,
            }
        )

    # School / Organization breakdown
    school_groups: dict[str, list[dict[str, Any]]] = {}
    for r in rows:
        key = r["school"] or r["organization"] or "Chưa phân đơn vị"
        school_groups.setdefault(key, []).append(r)

    school_stats = []
    for school_name, members in sorted(school_groups.items()):
        s_scores = [m["total_score"] for m in members]
        school_stats.append(
            {
                "school": school_name,
                "contestant_count": len(members),
                "avg_score": round(mean(s_scores), 2),
                "max_score": round(max(s_scores), 2),
                "min_score": round(min(s_scores), 2),
                "top_rank": min(m["rank"] for m in members),
            }
        )
    school_stats.sort(key=lambda x: (-x["avg_score"], x["top_rank"]))

    verdict_counts = Counter(s.status for s in submissions)
    lang_counts = Counter(s.language_code for s in submissions)

    return {
        "contest_id": contest.id,
        "contest_name": contest.name,
        "summary": {
            "total_contestants": len(rows),
            "total_problems": len(probs),
            "total_submissions": len(submissions),
            "avg_score": round(mean(scores), 2) if scores else 0.0,
            "median_score": round(median(scores), 2) if scores else 0.0,
            "max_score": round(max(scores), 2) if scores else 0.0,
            "min_score": round(min(scores), 2) if scores else 0.0,
            "max_possible_score": max_possible,
        },
        "score_distribution": buckets,
        "problem_stats": problem_stats,
        "school_stats": school_stats,
        "verdict_counts": dict(verdict_counts),
        "language_counts": dict(lang_counts),
        "scoreboard_rows": rows,
    }


def export_report_excel(report: dict[str, Any]) -> bytes:
    wb = Workbook()
    header_fill = PatternFill(start_color="9B3F26", end_color="9B3F26", fill_type="solid")
    header_font = Font(bold=True, color="FFFFFF")

    # Sheet 1: Summary & Problems
    ws1 = wb.active
    ws1.title = "Tổng hợp & Đề thi"
    ws1["A1"] = f"BÁO CÁO KỲ THI: {report['contest_name']}"
    ws1["A1"].font = Font(size=14, bold=True, color="9B3F26")
    s = report["summary"]
    ws1.append([])
    ws1.append(["Thí sinh", "Số bài", "Tổng bài nộp", "Điểm TB", "Trung vị", "Cao nhất", "Thấp nhất"])
    ws1.append([s["total_contestants"], s["total_problems"], s["total_submissions"], s["avg_score"], s["median_score"], s["max_score"], s["min_score"]])

    ws1.append([])
    ws1.append(["Mã bài", "Tên bài", "Điểm tối đa", "Số bài nộp", "Số AC", "Tỉ lệ AC (%)", "Điểm TB", "Độ khó"])
    for c in ws1[6]:
        c.fill = header_fill
        c.font = header_font
    for p in report["problem_stats"]:
        ws1.append([p["code"], p["title"], p["max_score"], p["submitted_count"], p["ac_count"], p["ac_rate"], p["avg_score"], p["difficulty"]])

    # Sheet 2: School Stats
    ws2 = wb.create_sheet("Thống kê Trường - Đơn vị")
    ws2.append(["Trường / Đơn vị", "Số thí sinh", "Điểm trung bình", "Điểm cao nhất", "Điểm thấp nhất", "Hạng cao nhất"])
    for c in ws2[1]:
        c.fill = header_fill
        c.font = header_font
    for sc in report["school_stats"]:
        ws2.append([sc["school"], sc["contestant_count"], sc["avg_score"], sc["max_score"], sc["min_score"], sc["top_rank"]])

    # Sheet 3: Contestant details
    ws3 = wb.create_sheet("Chi tiết thí sinh")
    ws3.append(["Hạng", "SBD", "Họ và tên", "Lớp", "Trường", "Tổng điểm", "Số test đạt"])
    for c in ws3[1]:
        c.fill = header_fill
        c.font = header_font
    for r in report["scoreboard_rows"]:
        ws3.append([r["rank"], r["sbd"], r["full_name"], r["class_name"], r["school"], r["total_score"], f"{r['passed_tests']}/{r['total_tests']}"])

    from openpyxl.utils import get_column_letter

    for ws in (ws1, ws2, ws3):
        for col_idx, col in enumerate(ws.columns, start=1):
            max_len = max((len(str(c.value or "")) for c in col), default=10)
            ws.column_dimensions[get_column_letter(col_idx)].width = min(max(max_len + 4, 12), 36)

    out = io.BytesIO()
    wb.save(out)
    return out.getvalue()


def export_report_pdf(report: dict[str, Any]) -> bytes:
    font_name = _ensure_pdf_font()
    bold_font = f"{font_name}-Bold" if font_name == "TTJUnicode" else "Helvetica-Bold"
    buf = io.BytesIO()
    doc = SimpleDocTemplate(buf, pagesize=A4, leftMargin=28, rightMargin=28, topMargin=28, bottomMargin=28)

    h1 = ParagraphStyle("H1", fontName=bold_font, fontSize=14, textColor=colors.HexColor("#9B3F26"), leading=18)
    h2 = ParagraphStyle("H2", fontName=bold_font, fontSize=11, textColor=colors.HexColor("#292524"), leading=15)
    body = ParagraphStyle("Body", fontName=font_name, fontSize=9.5, textColor=colors.HexColor("#292524"), leading=13)

    s = report["summary"]
    elements: list[Any] = [
        Paragraph(f"BIÊN BẢN & BÁO CÁO KỲ THI: {report['contest_name']}", h1),
        Spacer(1, 6),
        Paragraph(
            f"Tổng thí sinh: <b>{s['total_contestants']}</b> | Số bài thi: <b>{s['total_problems']}</b> | "
            f"Bài nộp: <b>{s['total_submissions']}</b> | Điểm TB: <b>{s['avg_score']}</b> | "
            f"Cao nhất: <b>{s['max_score']}</b> | Thấp nhất: <b>{s['min_score']}</b>",
            body,
        ),
        Spacer(1, 12),
        Paragraph("1. Thống kê theo bài thi", h2),
        Spacer(1, 4),
    ]

    p_rows = [["Mã bài", "Tên bài", "Điểm tối đa", "Bài nộp", "AC", "Tỉ lệ AC", "Điểm TB", "Độ khó"]]
    for p in report["problem_stats"]:
        p_rows.append([p["code"], p["title"][:28], str(p["max_score"]), str(p["submitted_count"]), str(p["ac_count"]), f"{p['ac_rate']}%", str(p["avg_score"]), p["difficulty"]])
    t1 = Table(p_rows, repeatRows=1)
    t1.setStyle(
        TableStyle(
            [
                ("BACKGROUND", (0, 0), (-1, 0), colors.HexColor("#9B3F26")),
                ("TEXTCOLOR", (0, 0), (-1, 0), colors.white),
                ("FONTNAME", (0, 0), (-1, 0), bold_font),
                ("FONTNAME", (0, 1), (-1, -1), font_name),
                ("FONTSIZE", (0, 0), (-1, -1), 8.5),
                ("GRID", (0, 0), (-1, -1), 0.5, colors.HexColor("#DED9CE")),
                ("ALIGN", (2, 0), (-1, -1), "CENTER"),
            ]
        )
    )
    elements.extend([t1, Spacer(1, 14), Paragraph("2. Thống kê theo Trường / Đơn vị", h2), Spacer(1, 4)])

    sc_rows = [["Trường / Đơn vị", "Thí sinh", "Điểm TB", "Cao nhất", "Thấp nhất", "Hạng cao nhất"]]
    for sc in report["school_stats"]:
        sc_rows.append([sc["school"][:36], str(sc["contestant_count"]), str(sc["avg_score"]), str(sc["max_score"]), str(sc["min_score"]), f"#{sc['top_rank']}"])
    t2 = Table(sc_rows, repeatRows=1)
    t2.setStyle(
        TableStyle(
            [
                ("BACKGROUND", (0, 0), (-1, 0), colors.HexColor("#9B3F26")),
                ("TEXTCOLOR", (0, 0), (-1, 0), colors.white),
                ("FONTNAME", (0, 0), (-1, 0), bold_font),
                ("FONTNAME", (0, 1), (-1, -1), font_name),
                ("FONTSIZE", (0, 0), (-1, -1), 8.5),
                ("GRID", (0, 0), (-1, -1), 0.5, colors.HexColor("#DED9CE")),
                ("ALIGN", (1, 0), (-1, -1), "CENTER"),
            ]
        )
    )
    elements.append(t2)
    doc.build(elements)
    return buf.getvalue()
