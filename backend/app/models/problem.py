from __future__ import annotations

import hashlib
import json
from datetime import datetime
from sqlalchemy import Boolean, DateTime, Float, ForeignKey, Integer, String, Text, UniqueConstraint
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import Mapped, mapped_column

from app.database import Base
from app.models.user import new_uuid, utcnow


class Problem(Base):
    __tablename__ = "problems"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=new_uuid)
    contest_id: Mapped[str] = mapped_column(
        String(36), ForeignKey("contests.id", ondelete="CASCADE"), index=True, nullable=False
    )
    code: Mapped[str] = mapped_column(String(64), nullable=False)
    title: Mapped[str] = mapped_column(String(200), nullable=False)

    statement_md: Mapped[str] = mapped_column(Text, default="", nullable=False)
    input_desc: Mapped[str] = mapped_column(Text, default="", nullable=False)
    output_desc: Mapped[str] = mapped_column(Text, default="", nullable=False)
    constraints_md: Mapped[str] = mapped_column(Text, default="", nullable=False)
    sample_io: Mapped[list[dict]] = mapped_column(JSONB, default=list, nullable=False)
    pdf_path: Mapped[str | None] = mapped_column(String(512), nullable=True)

    max_score: Mapped[float] = mapped_column(Float, default=5.0, nullable=False)
    time_limit_ms: Mapped[int] = mapped_column(Integer, default=1000, nullable=False)
    memory_limit_mb: Mapped[int] = mapped_column(Integer, default=256, nullable=False)

    io_mode: Mapped[str] = mapped_column(String(16), default="file", nullable=False)  # file | stdio
    input_filename: Mapped[str] = mapped_column(String(128), default="", nullable=False)
    output_filename: Mapped[str] = mapped_column(String(128), default="", nullable=False)

    checker_type: Mapped[str] = mapped_column(
        String(32), default="token", nullable=False
    )  # exact | ignore_whitespace | token | line | case_insensitive | float_abs | float_rel | binary | custom | output_only
    checker_config: Mapped[dict] = mapped_column(
        JSONB,
        default=lambda: {
            "epsilon": 1e-6,
            "case_sensitive": True,
            "custom_checker_path": None,
            "custom_checker_lang": "cpp",
            "custom_checker_code": "",
            "partial_scoring": False,
        },
        nullable=False,
    )

    allowed_languages: Mapped[list[str]] = mapped_column(
        JSONB, default=lambda: ["c", "cpp", "python3", "pascal", "java"], nullable=False
    )
    standard_solution_code: Mapped[str] = mapped_column(Text, default="", nullable=False)
    standard_solution_lang: Mapped[str] = mapped_column(String(32), default="cpp", nullable=False)

    is_active: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)
    test_version: Mapped[int] = mapped_column(Integer, default=1, nullable=False)
    config_hash: Mapped[str] = mapped_column(String(64), default="", nullable=False)
    display_order: Mapped[int] = mapped_column(Integer, default=0, nullable=False)

    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=utcnow, onupdate=utcnow, nullable=False
    )

    __table_args__ = (
        UniqueConstraint("contest_id", "code", name="uq_problem_contest_code"),
    )

    def compute_config_hash(self) -> str:
        payload = {
            "max_score": self.max_score,
            "time_limit_ms": self.time_limit_ms,
            "memory_limit_mb": self.memory_limit_mb,
            "io_mode": self.io_mode,
            "input_filename": self.input_filename,
            "output_filename": self.output_filename,
            "checker_type": self.checker_type,
            "checker_config": self.checker_config,
            "test_version": self.test_version,
        }
        raw = json.dumps(payload, sort_keys=True, ensure_ascii=False).encode("utf-8")
        return hashlib.sha256(raw).hexdigest()[:16]


class Subtask(Base):
    __tablename__ = "subtasks"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=new_uuid)
    problem_id: Mapped[str] = mapped_column(
        String(36), ForeignKey("problems.id", ondelete="CASCADE"), index=True, nullable=False
    )
    code: Mapped[str] = mapped_column(String(64), nullable=False)
    name: Mapped[str] = mapped_column(String(160), nullable=False)
    points: Mapped[float] = mapped_column(Float, default=0.0, nullable=False)
    scoring_mode: Mapped[str] = mapped_column(
        String(32), default="all_or_nothing", nullable=False
    )  # all_or_nothing | sum_of_tests | min_ratio
    display_order: Mapped[int] = mapped_column(Integer, default=0, nullable=False)

    __table_args__ = (
        UniqueConstraint("problem_id", "code", name="uq_subtask_problem_code"),
    )


class TestCase(Base):
    __tablename__ = "test_cases"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=new_uuid)
    problem_id: Mapped[str] = mapped_column(
        String(36), ForeignKey("problems.id", ondelete="CASCADE"), index=True, nullable=False
    )
    subtask_id: Mapped[str | None] = mapped_column(
        String(36), ForeignKey("subtasks.id", ondelete="SET NULL"), nullable=True
    )
    name: Mapped[str] = mapped_column(String(128), nullable=False)

    input_path: Mapped[str | None] = mapped_column(String(512), nullable=True)
    output_path: Mapped[str | None] = mapped_column(String(512), nullable=True)
    input_size: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    output_size: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    input_hash: Mapped[str] = mapped_column(String(64), default="", nullable=False)
    output_hash: Mapped[str] = mapped_column(String(64), default="", nullable=False)

    score: Mapped[float] = mapped_column(Float, default=1.0, nullable=False)
    time_limit_ms: Mapped[int | None] = mapped_column(Integer, nullable=True)
    memory_limit_mb: Mapped[int | None] = mapped_column(Integer, nullable=True)

    is_sample: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    is_hidden: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)
    display_order: Mapped[int] = mapped_column(Integer, default=0, nullable=False)

    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)

    __table_args__ = (
        UniqueConstraint("problem_id", "name", name="uq_testcase_problem_name"),
    )
