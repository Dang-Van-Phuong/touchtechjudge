from __future__ import annotations

from datetime import datetime
from typing import Any
from pydantic import BaseModel, ConfigDict, EmailStr, Field


class ORMBase(BaseModel):
    model_config = ConfigDict(from_attributes=True)


# --- Auth & Users ---
class LoginRequest(BaseModel):
    username: str = Field(min_length=2, max_length=64)
    password: str = Field(min_length=4, max_length=128)


class UserCreate(BaseModel):
    username: str = Field(min_length=2, max_length=64)
    email: EmailStr
    full_name: str = Field(min_length=1, max_length=160)
    password: str = Field(min_length=6, max_length=128)
    role: str = Field(default="teacher")
    contestant_sbd: str | None = None
    is_active: bool = True


class UserUpdate(BaseModel):
    email: EmailStr | None = None
    full_name: str | None = None
    password: str | None = Field(default=None, min_length=6, max_length=128)
    role: str | None = None
    contestant_sbd: str | None = None
    is_active: bool | None = None


class UserOut(ORMBase):
    id: str
    username: str
    email: str
    full_name: str
    role: str
    is_active: bool
    contestant_sbd: str | None = None
    created_at: datetime


class TokenResponse(BaseModel):
    access_token: str
    token_type: str = "bearer"
    user: UserOut


# --- Contests ---
class ContestCreate(BaseModel):
    code: str = Field(min_length=2, max_length=64)
    name: str = Field(min_length=2, max_length=200)
    description: str = ""
    start_time: datetime | None = None
    end_time: datetime | None = None
    total_score: float = Field(default=20.0, gt=0)
    mode: str = Field(default="offline")  # offline | online | hybrid
    status: str = Field(default="active")
    scoring_policy: str = Field(default="last_submission")
    tie_break_rule: str = Field(default="score_then_ac_tests")
    allowed_languages: list[str] = Field(default_factory=lambda: ["c", "cpp", "python3", "pascal", "java"])
    grading_rules: dict[str, Any] = Field(default_factory=dict)
    contestant_visibility: dict[str, Any] = Field(default_factory=dict)


class ContestUpdate(BaseModel):
    code: str | None = None
    name: str | None = None
    description: str | None = None
    start_time: datetime | None = None
    end_time: datetime | None = None
    total_score: float | None = Field(default=None, gt=0)
    mode: str | None = None
    status: str | None = None
    is_locked: bool | None = None
    is_published: bool | None = None
    scoring_policy: str | None = None
    tie_break_rule: str | None = None
    allowed_languages: list[str] | None = None
    grading_rules: dict[str, Any] | None = None
    contestant_visibility: dict[str, Any] | None = None


class ContestOut(ORMBase):
    id: str
    code: str
    name: str
    description: str
    start_time: datetime | None
    end_time: datetime | None
    total_score: float
    mode: str
    status: str
    is_locked: bool
    is_published: bool
    scoring_policy: str
    tie_break_rule: str
    allowed_languages: list[str]
    grading_rules: dict[str, Any]
    contestant_visibility: dict[str, Any]
    config_version: int
    created_at: datetime
    updated_at: datetime


# --- Problems ---
class ProblemCreate(BaseModel):
    code: str = Field(min_length=1, max_length=64)
    title: str = Field(min_length=1, max_length=200)
    statement_md: str = ""
    input_desc: str = ""
    output_desc: str = ""
    constraints_md: str = ""
    sample_io: list[dict[str, str]] = Field(default_factory=list)
    max_score: float = Field(default=5.0, ge=0)
    time_limit_ms: int = Field(default=1000, ge=100, le=30000)
    memory_limit_mb: int = Field(default=256, ge=16, le=2048)
    io_mode: str = Field(default="file")  # file | stdio
    input_filename: str = ""
    output_filename: str = ""
    checker_type: str = Field(default="token")
    checker_config: dict[str, Any] = Field(default_factory=dict)
    allowed_languages: list[str] = Field(default_factory=lambda: ["c", "cpp", "python3", "pascal", "java"])
    standard_solution_code: str = ""
    standard_solution_lang: str = "cpp"
    is_active: bool = True
    display_order: int = 0


class ProblemUpdate(BaseModel):
    code: str | None = None
    title: str | None = None
    statement_md: str | None = None
    input_desc: str | None = None
    output_desc: str | None = None
    constraints_md: str | None = None
    sample_io: list[dict[str, str]] | None = None
    max_score: float | None = Field(default=None, ge=0)
    time_limit_ms: int | None = Field(default=None, ge=100, le=30000)
    memory_limit_mb: int | None = Field(default=None, ge=16, le=2048)
    io_mode: str | None = None
    input_filename: str | None = None
    output_filename: str | None = None
    checker_type: str | None = None
    checker_config: dict[str, Any] | None = None
    allowed_languages: list[str] | None = None
    standard_solution_code: str | None = None
    standard_solution_lang: str | None = None
    is_active: bool | None = None
    display_order: int | None = None


class ProblemOut(ORMBase):
    id: str
    contest_id: str
    code: str
    title: str
    statement_md: str
    input_desc: str
    output_desc: str
    constraints_md: str
    sample_io: list[dict[str, Any]]
    pdf_path: str | None
    max_score: float
    time_limit_ms: int
    memory_limit_mb: int
    io_mode: str
    input_filename: str
    output_filename: str
    checker_type: str
    checker_config: dict[str, Any]
    allowed_languages: list[str]
    standard_solution_code: str
    standard_solution_lang: str
    is_active: bool
    test_version: int
    config_hash: str
    display_order: int
    created_at: datetime
    updated_at: datetime
    test_count: int = 0
    total_test_score: float = 0.0


# --- Subtasks & TestCases ---
class SubtaskCreate(BaseModel):
    code: str = Field(min_length=1, max_length=64)
    name: str = Field(min_length=1, max_length=160)
    points: float = Field(default=0.0, ge=0)
    scoring_mode: str = Field(default="all_or_nothing")
    display_order: int = 0


class SubtaskUpdate(BaseModel):
    name: str | None = None
    points: float | None = Field(default=None, ge=0)
    scoring_mode: str | None = None
    display_order: int | None = None


class SubtaskOut(ORMBase):
    id: str
    problem_id: str
    code: str
    name: str
    points: float
    scoring_mode: str
    display_order: int


class TestCaseCreate(BaseModel):
    name: str = Field(min_length=1, max_length=128)
    input_content: str = ""
    output_content: str = ""
    score: float = Field(default=1.0, ge=0)
    time_limit_ms: int | None = None
    memory_limit_mb: int | None = None
    subtask_id: str | None = None
    is_sample: bool = False
    is_hidden: bool = True
    display_order: int = 0


class TestCaseUpdate(BaseModel):
    name: str | None = None
    input_content: str | None = None
    output_content: str | None = None
    score: float | None = Field(default=None, ge=0)
    time_limit_ms: int | None = None
    memory_limit_mb: int | None = None
    subtask_id: str | None = None
    is_sample: bool | None = None
    is_hidden: bool | None = None
    display_order: int | None = None


class BulkTestCaseConfig(BaseModel):
    score: float | None = Field(default=None, ge=0)
    distribute_evenly: bool = False
    time_limit_ms: int | None = None
    memory_limit_mb: int | None = None
    is_hidden: bool | None = None
    subtask_id: str | None = None
    test_ids: list[str] | None = None


class TestCaseOut(ORMBase):
    id: str
    problem_id: str
    subtask_id: str | None
    name: str
    input_size: int
    output_size: int
    input_hash: str
    output_hash: str
    has_input: bool = False
    has_output: bool = False
    score: float
    time_limit_ms: int | None
    memory_limit_mb: int | None
    is_sample: bool
    is_hidden: bool
    display_order: int
    created_at: datetime


# --- Contestants ---
class ContestantCreate(BaseModel):
    sbd: str = Field(min_length=1, max_length=64)
    full_name: str = Field(min_length=1, max_length=200)
    dob: str = ""
    class_name: str = ""
    school: str = ""
    organization: str = ""
    exam_room: str = ""
    status: str = "active"
    bonus_points: float = 0.0
    bonus_reason: str = ""


class ContestantUpdate(BaseModel):
    sbd: str | None = None
    full_name: str | None = None
    dob: str | None = None
    class_name: str | None = None
    school: str | None = None
    organization: str | None = None
    exam_room: str | None = None
    status: str | None = None
    bonus_points: float | None = None
    bonus_reason: str | None = None


class ContestantOut(ORMBase):
    id: str
    contest_id: str
    sbd: str
    full_name: str
    dob: str
    class_name: str
    school: str
    organization: str
    exam_room: str
    status: str
    bonus_points: float = 0.0
    bonus_reason: str = ""
    user_id: str | None
    created_at: datetime


# --- Submissions & Judging ---
class OnlineSubmitRequest(BaseModel):
    contest_id: str
    problem_id: str
    contestant_id: str | None = None
    language_code: str
    source_code: str = Field(min_length=1, max_length=500000)
    filename: str | None = None
    auto_judge: bool = True


class JudgeTriggerRequest(BaseModel):
    contest_id: str
    mode: str = Field(
        default="all"
    )  # all | ungraded | ie_errors | stale | contestants | problems | submissions
    contestant_ids: list[str] = Field(default_factory=list)
    problem_ids: list[str] = Field(default_factory=list)
    submission_ids: list[str] = Field(default_factory=list)
    reason: str = "rejudge"


class SingleTestRunRequest(BaseModel):
    submission_id: str | None = None
    problem_id: str
    test_case_id: str
    source_code: str | None = None
    language_code: str | None = None


class GenerateTestsRequest(BaseModel):
    generator_code: str = Field(min_length=1)
    generator_lang: str = "python3"
    count: int = Field(default=5, ge=1, le=50)
    name_prefix: str = "TEST"
    start_index: int = Field(default=1, ge=1)
    auto_generate_outputs: bool = True
    score_per_test: float = Field(default=1.0, ge=0)


class LanguageConfigUpdate(BaseModel):
    name: str | None = None
    extensions: list[str] | None = None
    compiler_cmd: str | None = None
    compile_flags: str | None = None
    run_cmd: str | None = None
    version_cmd: str | None = None
    is_enabled: bool | None = None
    time_multiplier: float | None = Field(default=None, gt=0)
    memory_bonus_mb: int | None = Field(default=None, ge=0)


class LanguageConfigOut(ORMBase):
    id: str
    code: str
    name: str
    extensions: list[str]
    compiler_cmd: str
    compile_flags: str
    run_cmd: str
    version_cmd: str
    is_compiled: bool
    is_enabled: bool
    time_multiplier: float
    memory_bonus_mb: int
    detected_version: str = ""
