from __future__ import annotations

import hashlib
import math
import re
from dataclasses import dataclass
from pathlib import Path
from typing import Any


@dataclass
class CheckResult:
    verdict: str  # AC | WA | PE | PC | IE
    ratio: float  # 0.0 .. 1.0
    message: str


def _read_text(path: Path) -> str:
    return path.read_text(encoding="utf-8", errors="replace")


def _parse_float(token: str) -> float | None:
    try:
        val = float(token)
        if math.isnan(val) or math.isinf(val):
            return None
        return val
    except ValueError:
        return None


def compare_outputs(
    *,
    checker_type: str,
    checker_config: dict[str, Any],
    expected_path: Path,
    actual_path: Path,
) -> CheckResult:
    """Built-in deterministic output checkers supporting all Themis & OI comparison modes."""
    if not expected_path.exists():
        return CheckResult("IE", 0.0, "Thiếu file đáp án chuẩn (Expected Output).")
    if not actual_path.exists():
        return CheckResult("WA", 0.0, "Chương trình không tạo ra file kết quả đầu ra.")

    if checker_type == "binary":
        exp_bytes = expected_path.read_bytes()
        act_bytes = actual_path.read_bytes()
        if hashlib.sha256(exp_bytes).digest() == hashlib.sha256(act_bytes).digest():
            return CheckResult("AC", 1.0, "Khớp nhị phân tuyệt đối.")
        return CheckResult("WA", 0.0, f"Khác biệt nhị phân (đáp án {len(exp_bytes)}B, thực tế {len(act_bytes)}B).")

    exp_text = _read_text(expected_path)
    act_text = _read_text(actual_path)
    case_sensitive = checker_config.get("case_sensitive", True)
    if checker_type == "case_insensitive":
        case_sensitive = False

    def norm_case(s: str) -> str:
        return s if case_sensitive else s.lower()

    if checker_type == "exact":
        exp_n = norm_case(exp_text.replace("\r\n", "\n"))
        act_n = norm_case(act_text.replace("\r\n", "\n"))
        if exp_n == act_n:
            return CheckResult("AC", 1.0, "Khớp chính xác tuyệt đối.")
        if exp_n.split() == act_n.split():
            return CheckResult("PE", 0.0, "Đúng nội dung nhưng sai khoảng trắng/định dạng (Presentation Error).")
        return CheckResult("WA", 0.0, "Kết quả không khớp chính xác với đáp án.")

    if checker_type == "ignore_whitespace":
        exp_s = norm_case(re.sub(r"\s+", "", exp_text))
        act_s = norm_case(re.sub(r"\s+", "", act_text))
        if exp_s == act_s:
            return CheckResult("AC", 1.0, "Khớp kết quả (bỏ qua khoảng trắng).")
        return CheckResult("WA", 0.0, "Kết quả sai sau khi bỏ qua khoảng trắng.")

    if checker_type == "line":
        exp_lines = [norm_case(l.rstrip()) for l in exp_text.replace("\r\n", "\n").split("\n")]
        act_lines = [norm_case(l.rstrip()) for l in act_text.replace("\r\n", "\n").split("\n")]
        while exp_lines and exp_lines[-1] == "":
            exp_lines.pop()
        while act_lines and act_lines[-1] == "":
            act_lines.pop()
        if exp_lines == act_lines:
            return CheckResult("AC", 1.0, f"Khớp chính xác {len(exp_lines)} dòng.")
        if checker_config.get("partial_scoring") and exp_lines:
            matched = sum(1 for a, b in zip(exp_lines, act_lines) if a == b)
            if matched > 0:
                ratio = matched / len(exp_lines)
                return CheckResult("PC", ratio, f"Đúng {matched}/{len(exp_lines)} dòng ({ratio * 100:.1f}%).")
        for i, (e, a) in enumerate(zip(exp_lines, act_lines), start=1):
            if e != a:
                return CheckResult("WA", 0.0, f"Sai tại dòng {i}: kỳ vọng '{e[:60]}', nhận '{a[:60]}'.")
        return CheckResult("WA", 0.0, f"Số dòng không khớp: kỳ vọng {len(exp_lines)}, nhận {len(act_lines)}.")

    if checker_type in ("float_abs", "float_rel"):
        eps = float(checker_config.get("epsilon", 1e-6))
        exp_tokens = exp_text.split()
        act_tokens = act_text.split()
        if len(exp_tokens) != len(act_tokens):
            return CheckResult(
                "WA", 0.0, f"Số lượng giá trị không khớp: kỳ vọng {len(exp_tokens)}, nhận {len(act_tokens)}."
            )
        for i, (et, at) in enumerate(zip(exp_tokens, act_tokens), start=1):
            ef = _parse_float(et)
            af = _parse_float(at)
            if ef is not None and af is not None:
                diff = abs(af - ef)
                if checker_type == "float_abs":
                    ok = diff <= eps
                else:
                    ok = diff <= eps * max(1.0, abs(ef))
                if not ok:
                    return CheckResult(
                        "WA", 0.0, f"Sai số vượt ngưỡng tại vị trí #{i}: kỳ vọng {et}, nhận {at} (sai số {diff:.2e} > {eps:.2e})."
                    )
            else:
                if norm_case(et) != norm_case(at):
                    return CheckResult("WA", 0.0, f"Sai tại token #{i}: kỳ vọng '{et[:40]}', nhận '{at[:40]}'.")
        return CheckResult("AC", 1.0, f"Khớp số thực trong sai số cho phép ({eps:.1e}).")

    # Default: token / case_insensitive / output_only
    exp_tokens = [norm_case(t) for t in exp_text.split()]
    act_tokens = [norm_case(t) for t in act_text.split()]
    if exp_tokens == act_tokens:
        return CheckResult("AC", 1.0, f"Đúng hoàn toàn ({len(exp_tokens)} token).")
    if checker_config.get("partial_scoring") and exp_tokens:
        matched = sum(1 for a, b in zip(exp_tokens, act_tokens) if a == b)
        if matched > 0:
            ratio = matched / len(exp_tokens)
            return CheckResult("PC", ratio, f"Đúng một phần {matched}/{len(exp_tokens)} token ({ratio * 100:.1f}%).")
    for i, (e, a) in enumerate(zip(exp_tokens, act_tokens), start=1):
        if e != a:
            return CheckResult("WA", 0.0, f"Sai tại token #{i}: kỳ vọng '{e[:50]}', nhận '{a[:50]}'.")
    return CheckResult("WA", 0.0, f"Số lượng token không khớp: kỳ vọng {len(exp_tokens)}, nhận {len(act_tokens)}.")
