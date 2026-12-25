export type UserRole = "super_admin" | "contest_admin" | "teacher" | "contestant";

export interface User {
  id: string;
  username: string;
  email: string;
  full_name: string;
  role: UserRole;
  is_active: boolean;
  contestant_sbd?: string | null;
  created_at: string;
}

export interface Contest {
  id: string;
  code: string;
  name: string;
  description: string;
  start_time: string | null;
  end_time: string | null;
  total_score: number;
  mode: "offline" | "online" | "hybrid";
  status: "draft" | "active" | "locked" | "archived";
  is_locked: boolean;
  is_published: boolean;
  scoring_policy: "last_submission" | "best_submission";
  tie_break_rule: "score_then_ac_tests" | "score_then_time" | "score_then_sbd";
  allowed_languages: string[];
  grading_rules: Record<string, unknown>;
  contestant_visibility: Record<string, boolean>;
  config_version: number;
  created_at: string;
  updated_at: string;
}

export interface Problem {
  id: string;
  contest_id: string;
  code: string;
  title: string;
  statement_md: string;
  input_desc: string;
  output_desc: string;
  constraints_md: string;
  sample_io: Array<{ input: string; output: string }>;
  pdf_path: string | null;
  max_score: number;
  time_limit_ms: number;
  memory_limit_mb: number;
  io_mode: "file" | "stdio";
  input_filename: string;
  output_filename: string;
  checker_type: string;
  checker_config: Record<string, unknown>;
  allowed_languages: string[];
  standard_solution_code: string;
  standard_solution_lang: string;
  is_active: boolean;
  test_version: number;
  config_hash: string;
  display_order: number;
  test_count: number;
  total_test_score: number;
}

export interface Subtask {
  id: string;
  problem_id: string;
  code: string;
  name: string;
  points: number;
  scoring_mode: "all_or_nothing" | "sum_of_tests" | "min_ratio";
  display_order: number;
}

export interface TestCase {
  id: string;
  problem_id: string;
  subtask_id: string | null;
  name: string;
  input_size: number;
  output_size: number;
  input_hash: string;
  output_hash: string;
  has_input: boolean;
  has_output: boolean;
  score: number;
  time_limit_ms: number | null;
  memory_limit_mb: number | null;
  is_sample: boolean;
  is_hidden: boolean;
  display_order: number;
}

export interface Contestant {
  id: string;
  contest_id: string;
  sbd: string;
  full_name: string;
  dob: string;
  class_name: string;
  school: string;
  organization: string;
  exam_room: string;
  status: "active" | "disqualified" | "absent";
  user_id: string | null;
  created_at: string;
}

export interface SubmissionItem {
  id: string;
  contest_id: string;
  contestant_id: string;
  sbd: string;
  contestant_name: string;
  problem_id: string;
  problem_code: string;
  problem_title: string;
  language_code: string;
  original_filename: string;
  source_hash: string;
  source_size: number;
  source_type: string;
  is_selected_for_grading: boolean;
  is_duplicate_hash: boolean;
  status: string;
  score: number;
  max_score: number;
  passed_tests: number;
  total_tests: number;
  max_time_ms: number;
  max_memory_kb: number;
  is_stale: boolean;
  latest_run_id: string | null;
  submitted_at: string;
}

export interface SubmissionDetail {
  submission: {
    id: string;
    contest_id: string;
    sbd: string;
    contestant_name: string;
    problem_id: string;
    problem_code: string;
    problem_title: string;
    language_code: string;
    original_filename: string;
    source_code: string;
    source_size: number;
    status: string;
    score: number;
    max_score: number;
    passed_tests: number;
    total_tests: number;
    max_time_ms: number;
    max_memory_kb: number;
    is_stale: boolean;
    is_selected_for_grading: boolean;
    submitted_at: string;
  };
  runs: Array<{
    id: string;
    run_number: number;
    trigger_reason: string;
    worker_id: string | null;
    verdict: string;
    score: number;
    max_score: number;
    passed_tests: number;
    total_tests: number;
    max_time_ms: number;
    max_memory_kb: number;
    compile_status: string;
    compile_output: string;
    system_error: string;
    started_at: string | null;
    finished_at: string | null;
  }>;
  active_run_id: string | null;
  test_results: Array<{
    id: string;
    test_case_id: string | null;
    test_name: string;
    verdict: string;
    score: number;
    max_score: number;
    time_ms: number;
    memory_kb: number;
    exit_code: number;
    signal: number;
    checker_message: string;
    is_system_error: boolean;
    is_hidden: boolean;
    can_view_io: boolean;
    input_preview: string | null;
    expected_output_preview: string | null;
    actual_output_preview: string | null;
    stderr_preview: string | null;
  }>;
}

export interface WorkerInfo {
  worker_id: string;
  hostname: string;
  status: "online" | "busy" | "paused" | "offline";
  current_job_id: string | null;
  jobs_completed: number;
  jobs_failed: number;
  cpu_count: number;
  sandbox_mode: string;
  last_heartbeat: string;
}

export interface LanguageConfig {
  id: string;
  code: string;
  name: string;
  extensions: string[];
  compiler_cmd: string;
  compile_flags: string;
  run_cmd: string;
  version_cmd: string;
  is_compiled: boolean;
  is_enabled: boolean;
  time_multiplier: number;
  memory_bonus_mb: number;
  detected_version: string;
}
