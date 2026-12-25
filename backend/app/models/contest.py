from __future__ import annotations

from datetime import datetime
from sqlalchemy import Boolean, DateTime, Float, ForeignKey, Integer, String, Text
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import Mapped, mapped_column

from app.database import Base
from app.models.user import new_uuid, utcnow


class Contest(Base):
    __tablename__ = "contests"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=new_uuid)
    code: Mapped[str] = mapped_column(String(64), unique=True, index=True, nullable=False)
    name: Mapped[str] = mapped_column(String(200), nullable=False)
    description: Mapped[str] = mapped_column(Text, default="", nullable=False)

    start_time: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    end_time: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)

    total_score: Mapped[float] = mapped_column(Float, default=20.0, nullable=False)
    mode: Mapped[str] = mapped_column(String(16), default="offline", nullable=False)  # offline | online | hybrid
    status: Mapped[str] = mapped_column(String(16), default="active", nullable=False)  # draft | active | locked | archived

    is_locked: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    is_published: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)

    scoring_policy: Mapped[str] = mapped_column(
        String(32), default="last_submission", nullable=False
    )  # last_submission | best_submission
    tie_break_rule: Mapped[str] = mapped_column(
        String(32), default="score_then_ac_tests", nullable=False
    )  # score_then_ac_tests | score_then_time | score_then_sbd

    allowed_languages: Mapped[list[str]] = mapped_column(
        JSONB, default=lambda: ["c", "cpp", "python3", "pascal", "java"], nullable=False
    )
    grading_rules: Mapped[dict] = mapped_column(
        JSONB,
        default=lambda: {
            "allow_late_submission": False,
            "max_submissions_per_problem": 0,
            "stop_on_first_failure": False,
            "score_precision": 2,
        },
        nullable=False,
    )
    contestant_visibility: Mapped[dict] = mapped_column(
        JSONB,
        default=lambda: {
            "show_score": True,
            "show_verdict": True,
            "show_sample_io": True,
            "show_hidden_tests": False,
            "show_scoreboard": False,
        },
        nullable=False,
    )

    config_version: Mapped[int] = mapped_column(Integer, default=1, nullable=False)
    created_by: Mapped[str | None] = mapped_column(String(36), ForeignKey("users.id", ondelete="SET NULL"), nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=utcnow, onupdate=utcnow, nullable=False
    )


class LanguageConfig(Base):
    __tablename__ = "language_configs"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=new_uuid)
    code: Mapped[str] = mapped_column(String(32), unique=True, index=True, nullable=False)
    name: Mapped[str] = mapped_column(String(80), nullable=False)
    extensions: Mapped[list[str]] = mapped_column(JSONB, default=list, nullable=False)
    compiler_cmd: Mapped[str] = mapped_column(String(255), default="", nullable=False)
    compile_flags: Mapped[str] = mapped_column(String(500), default="", nullable=False)
    run_cmd: Mapped[str] = mapped_column(String(255), nullable=False)
    version_cmd: Mapped[str] = mapped_column(String(255), default="", nullable=False)
    is_compiled: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)
    is_enabled: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)
    time_multiplier: Mapped[float] = mapped_column(Float, default=1.0, nullable=False)
    memory_bonus_mb: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=utcnow, onupdate=utcnow, nullable=False
    )
