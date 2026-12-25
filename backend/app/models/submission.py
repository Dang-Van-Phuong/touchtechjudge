from __future__ import annotations

from datetime import datetime
from sqlalchemy import Boolean, DateTime, Float, ForeignKey, Index, Integer, String, Text
from sqlalchemy.orm import Mapped, mapped_column

from app.database import Base
from app.models.user import new_uuid, utcnow


class Submission(Base):
    __tablename__ = "submissions"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=new_uuid)
    contest_id: Mapped[str] = mapped_column(
        String(36), ForeignKey("contests.id", ondelete="CASCADE"), index=True, nullable=False
    )
    contestant_id: Mapped[str] = mapped_column(
        String(36), ForeignKey("contestants.id", ondelete="CASCADE"), index=True, nullable=False
    )
    problem_id: Mapped[str] = mapped_column(
        String(36), ForeignKey("problems.id", ondelete="CASCADE"), index=True, nullable=False
    )

    language_code: Mapped[str] = mapped_column(String(32), nullable=False)
    original_filename: Mapped[str] = mapped_column(String(255), nullable=False)
    stored_path: Mapped[str] = mapped_column(String(512), nullable=False)
    source_hash: Mapped[str] = mapped_column(String(64), index=True, nullable=False)
    source_size: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    source_type: Mapped[str] = mapped_column(
        String(32), default="themis_import", nullable=False
    )  # themis_import | zip_import | online_upload | online_editor

    is_selected_for_grading: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)

    # Standard verdicts: AC, WA, TLE, MLE, RE, CE, PE, OLE, IE, PC, NS, Pending, Judging, Cancelled
    status: Mapped[str] = mapped_column(String(24), default="Pending", index=True, nullable=False)
    latest_run_id: Mapped[str | None] = mapped_column(String(36), nullable=True)

    score: Mapped[float] = mapped_column(Float, default=0.0, nullable=False)
    max_score: Mapped[float] = mapped_column(Float, default=0.0, nullable=False)
    passed_tests: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    total_tests: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    max_time_ms: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    max_memory_kb: Mapped[int] = mapped_column(Integer, default=0, nullable=False)

    is_stale: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    problem_config_hash: Mapped[str] = mapped_column(String(64), default="", nullable=False)

    submitted_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, index=True, nullable=False)
    created_by: Mapped[str | None] = mapped_column(String(36), ForeignKey("users.id", ondelete="SET NULL"), nullable=True)

    __table_args__ = (
        Index("ix_submission_contest_contestant_problem", "contest_id", "contestant_id", "problem_id"),
    )


class JudgeRun(Base):
    __tablename__ = "judge_runs"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=new_uuid)
    submission_id: Mapped[str] = mapped_column(
        String(36), ForeignKey("submissions.id", ondelete="CASCADE"), index=True, nullable=False
    )
    contest_id: Mapped[str] = mapped_column(String(36), index=True, nullable=False)
    problem_id: Mapped[str] = mapped_column(String(36), index=True, nullable=False)
    contestant_id: Mapped[str] = mapped_column(String(36), index=True, nullable=False)

    run_number: Mapped[int] = mapped_column(Integer, default=1, nullable=False)
    trigger_reason: Mapped[str] = mapped_column(String(32), default="initial", nullable=False)
    worker_id: Mapped[str | None] = mapped_column(String(128), nullable=True)

    problem_config_hash: Mapped[str] = mapped_column(String(64), default="", nullable=False)
    problem_test_version: Mapped[int] = mapped_column(Integer, default=1, nullable=False)

    status: Mapped[str] = mapped_column(String(24), default="Pending", nullable=False)
    verdict: Mapped[str] = mapped_column(String(24), default="Pending", nullable=False)
    score: Mapped[float] = mapped_column(Float, default=0.0, nullable=False)
    max_score: Mapped[float] = mapped_column(Float, default=0.0, nullable=False)
    passed_tests: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    total_tests: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    max_time_ms: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    max_memory_kb: Mapped[int] = mapped_column(Integer, default=0, nullable=False)

    compile_status: Mapped[str] = mapped_column(String(24), default="pending", nullable=False)  # ok | error | skipped | pending
    compile_output: Mapped[str] = mapped_column(Text, default="", nullable=False)
    system_error: Mapped[str] = mapped_column(Text, default="", nullable=False)

    started_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    finished_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)


class TestCaseResult(Base):
    __tablename__ = "test_case_results"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=new_uuid)
    judge_run_id: Mapped[str] = mapped_column(
        String(36), ForeignKey("judge_runs.id", ondelete="CASCADE"), index=True, nullable=False
    )
    test_case_id: Mapped[str | None] = mapped_column(
        String(36), ForeignKey("test_cases.id", ondelete="SET NULL"), nullable=True
    )
    test_name: Mapped[str] = mapped_column(String(128), nullable=False)
    subtask_id: Mapped[str | None] = mapped_column(String(36), nullable=True)

    verdict: Mapped[str] = mapped_column(String(24), nullable=False)
    score: Mapped[float] = mapped_column(Float, default=0.0, nullable=False)
    max_score: Mapped[float] = mapped_column(Float, default=0.0, nullable=False)
    time_ms: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    memory_kb: Mapped[int] = mapped_column(Integer, default=0, nullable=False)

    exit_code: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    signal: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    checker_message: Mapped[str] = mapped_column(Text, default="", nullable=False)
    actual_output_preview: Mapped[str] = mapped_column(Text, default="", nullable=False)
    stderr_preview: Mapped[str] = mapped_column(Text, default="", nullable=False)
    is_system_error: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    display_order: Mapped[int] = mapped_column(Integer, default=0, nullable=False)


class JudgeWorkerNode(Base):
    __tablename__ = "judge_workers"

    worker_id: Mapped[str] = mapped_column(String(128), primary_key=True)
    hostname: Mapped[str] = mapped_column(String(128), nullable=False)
    status: Mapped[str] = mapped_column(String(24), default="online", nullable=False)  # online | busy | paused | offline
    current_job_id: Mapped[str | None] = mapped_column(String(64), nullable=True)
    jobs_completed: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    jobs_failed: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    cpu_count: Mapped[int] = mapped_column(Integer, default=1, nullable=False)
    memory_total_mb: Mapped[int] = mapped_column(Integer, default=1024, nullable=False)
    sandbox_mode: Mapped[str] = mapped_column(String(32), default="bwrap", nullable=False)
    last_heartbeat: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)
