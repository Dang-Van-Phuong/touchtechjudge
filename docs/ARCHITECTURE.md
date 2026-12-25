# TouchTechJudge — Kiến trúc Hệ thống & Phân tích Nghiệp vụ

> **Sản phẩm:** TouchTechJudge – Hệ thống chấm bài lập trình tự động (hệ sinh thái TouchTechVN & TouchTechLab)  
> **Slogan:** Chính xác – Công bằng – Hiệu quả

---

## 1. Phân tích nghiệp vụ & Đối chiếu Themis

### 1.1. Quy trình chấm thi truyền thống của Themis tại Việt Nam
Trong các kỳ thi Học sinh giỏi Tin học (cấp Trường, Tỉnh/Thành phố, Quốc gia VOI, Olympic 30/4, Tin học trẻ), Themis hoạt động xoay quanh hai thư mục chuẩn:
- **`Tasks/`**: Mỗi bài thi là một thư mục con theo mã bài (`BAI1`, `BAI2`, ...), chứa các thư mục test (`TEST01`, `TEST02`, ...) và có thể chứa `settings.cfg`, trình chấm ngoài (`CHECK.*` / `*.exe`). Trong mỗi thư mục test có cặp file dữ liệu `BAI1.INP` / `BAI1.OUT` (không phân biệt hoa/thường tên file).
- **`Contestants/`**: Mỗi thí sinh là một thư mục con đặt tên theo Số báo danh (`SBD001`, `SBD002`, ...), chứa các file mã nguồn `BAI1.cpp`, `BAI2.py`, `BAI3.pas`, `BAI4.java`, ...

### 1.2. Đánh giá tương thích file `.contest` của Themis (đã xác minh)
Dựa trên tài liệu kỹ thuật chính thức của Themis:
- **File `.contest` thực chất là một tệp nén định dạng ZIP chuẩn** (có thể giải nén trực tiếp khi mở bằng thư viện ZIP).
- Khi giải nén, gói `.contest` chứa thư mục `Tasks/` (dữ liệu bài thi và test), `Contestants/` (bài làm thí sinh), và các tệp cấu hình/kết quả chấm của Themis.
- **Giới hạn tuân thủ (Không giả định mù):** Các tệp nhị phân/tuần tự hóa nội bộ kiểu Delphi của Themis (như `settings.cfg` dạng binary hoặc tệp kết quả `.log`/`.res` đặc thù phiên bản Windows) có cấu trúc không công bố chuẩn hóa đầy đủ giữa các phiên bản. Do đó, TouchTechJudge:
  1. **Hỗ trợ nhập trực tiếp** file `.contest` (như một file ZIP được kiểm tra bảo mật Zip Slip/Zip Bomb) để trích xuất chính xác `Tasks/` và `Contestants/` theo cấu trúc đã xác minh.
  2. **Đọc cấu hình dạng văn bản/INI/JSON nếu có** trong `settings.cfg` (ví dụ cặp khóa rõ ràng `TimeLimit`, `MemoryLimit`, `InputFile`, `OutputFile`), đồng thời **báo cáo minh bạch** cho giáo viên nếu gặp file `settings.cfg` dạng nhị phân không rõ định dạng để giáo viên xác nhận lại thông số, tuyệt đối không đoán mò gây sai lệch điểm.
  3. **Lưu trữ gói TouchTechJudge Archive (`.ttj.zip`)** chuẩn hóa gồm `manifest.json` (JSON Schema tường minh) + `Tasks/` + `Contestants/` + `results.json` để sao lưu, khôi phục và chia sẻ không mất dữ liệu.

### 1.3. Điểm cải tiến so với Themis
| Hạn chế của Themis truyền thống | Giải pháp của TouchTechJudge |
|---|---|
| Phần mềm Windows desktop, phụ thuộc NTFS ACL | Nền tảng Web (Next.js + FastAPI), chạy đa nền tảng Linux/LAN/Cloud |
| Khó theo dõi đồng thời nhiều giám khảo / thí sinh | Phân quyền 4 vai trò (RBAC backend), đa người dùng, cập nhật real-time SSE |
| Không có lịch sử chấm rõ ràng khi đổi bộ test | Phát hiện lệch phiên bản bộ test/cấu hình (`config_hash` / `test_version`), cảnh báo `stale`, lưu đầy đủ lịch sử `JudgeRun` |
| Hạn chế về Subtask, thống kê sâu và quản trị đề thi | Hỗ trợ Subtask/nhóm test, soạn đề Markdown + LaTeX (KaTeX) + PDF, biểu đồ phân tích và xuất Excel/CSV/PDF |
| Khó mở rộng hàng trăm thí sinh đồng thời | Kiến trúc Queue (Redis) + nhiều Judge Worker độc lập + Sandbox Linux Bubblewrap |

---

## 2. Kiến trúc kỹ thuật tổng thể

```
┌──────────────────────────────┐        HTTPS / REST / SSE        ┌──────────────────────────────┐
│   Web App (Next.js 15 + TS)  │ ◄──────────────────────────────► │   Backend API (FastAPI)      │
│   Tailwind CSS + Lucide      │                                  │   RBAC + Validation + Export │
│   Warm Minimalism Tokens     │                                  └──────────┬──────────┬────────┘
└──────────────────────────────┘                                             │          │
                                                                             │          │ Enqueue / PubSub
                                                                 PostgreSQL 16 (SQL)   Redis 7 (Queue + SSE)
                                                                             │          │
                                                                             └────┬─────┘
                                                                                  │
                                                          ┌───────────────────────▼───────────────────────┐
                                                          │        Judge Worker Pool (1..N workers)       │
                                                          │  Compiler (gcc/g++/py3/fpc/javac)             │
                                                          │  Sandbox (Bubblewrap unshare-net/pid/mnt)     │
                                                          │  Checkers (Exact/Token/Line/Float/Custom/...) │
                                                          └───────────────────────┬───────────────────────┘
                                                                                  │
                                                                  Shared/Isolated Storage Volume
                                                                  (tasks/, submissions/, pdfs/, backups/)
```

### Tách biệt thành phần
1. **Web Application (`frontend/`)**: Next.js App Router, React, TypeScript, Tailwind CSS v4, Lucide Icons, KaTeX, Recharts. Có thể triển khai lên Vercel hoặc phục vụ nội bộ qua Docker.
2. **Backend API (`backend/app/api/`)**: Python FastAPI async, Pydantic v2, SQLAlchemy 2.0 async, Alembic migrations, JWT + RBAC, rate limiting, audit log.
3. **Database**: PostgreSQL 16 (lưu trữ toàn bộ kỳ thi, đề thi, bộ test metadata, thí sinh, bài nộp, lịch sử chấm, kết quả từng test, nhật ký).
4. **Job Queue & Pub/Sub**: Redis 7 (hàng đợi tác vụ chấm ưu tiên, trạng thái tạm dừng/hủy, heartbeat của từng Judge Worker, kênh SSE real-time).
5. **Judge Engine & Workers (`backend/app/judge/`)**: Tiến trình Python độc lập hoàn toàn với Backend API, có thể chạy 1 hoặc N worker song song trên cùng máy hoặc nhiều máy chủ chấm.
6. **File Storage**: Cấu trúc phân vùng rõ ràng, tách biệt tuyệt đối giữa thư mục gốc (`submissions_raw/` chỉ đọc sau khi nạp, không ghi đè), thư mục bộ test (`testcases/`), và thư mục tạm thực thi sandbox (`sandbox_tmp/` được xóa sạch ngay sau mỗi test).

---

## 3. Thiết kế Database Schema (PostgreSQL)

### 3.1. Quản lý người dùng & Nhật ký
- **`users`**: `id`, `username` (unique), `email` (unique), `full_name`, `password_hash`, `role` (`super_admin`, `contest_admin`, `teacher`, `contestant`), `is_active`, `contestant_code`, `created_at`, `updated_at`.
- **`audit_logs`**: `id`, `user_id`, `username`, `role`, `contest_id`, `action`, `resource_type`, `resource_id`, `detail_json`, `ip_address`, `severity` (`info`, `warning`, `error`), `created_at`.

### 3.2. Kỳ thi & Cấu hình
- **`contests`**: `id`, `code` (unique), `name`, `description`, `start_time`, `end_time`, `total_score`, `mode` (`offline`, `online`, `hybrid`), `status` (`draft`, `active`, `locked`, `archived`), `is_locked`, `is_published`, `scoring_policy` (`last_submission`, `best_submission`), `tie_break_rule` (`score_then_time`, `score_then_ac_tests`, `score_then_sbd`), `allowed_languages` (JSONB), `contestant_visibility` (JSONB: xem điểm, xem trạng thái, xem test mẫu, ẩn test chấm), `config_version`, `created_by`, `created_at`, `updated_at`.
- **`language_configs`**: `id`, `code` (unique: `c`, `cpp`, `python3`, `pascal`, `java`), `name`, `extensions` (JSONB), `compiler_cmd`, `compile_flags`, `run_cmd`, `version_cmd`, `is_enabled`, `time_multiplier`, `memory_bonus_mb`, `updated_at`.

### 3.3. Đề thi, Subtask & Bộ test
- **`problems`**: `id`, `contest_id`, `code`, `title`, `statement_md`, `input_desc`, `output_desc`, `constraints_md`, `sample_io` (JSONB), `pdf_path`, `max_score`, `time_limit_ms`, `memory_limit_mb`, `io_mode` (`stdio`, `file`), `input_filename`, `output_filename`, `checker_type` (`exact`, `ignore_whitespace`, `token`, `line`, `case_insensitive`, `float_abs`, `float_rel`, `binary`, `custom`, `output_only`), `checker_config` (JSONB: epsilon, custom_checker_path, custom_checker_lang, scoring_mode), `allowed_languages` (JSONB), `standard_solution_code`, `standard_solution_lang`, `is_active`, `test_version`, `config_hash`, `display_order`, `created_at`, `updated_at`.
- **`subtasks`**: `id`, `problem_id`, `name`, `code`, `points`, `scoring_mode` (`all_or_nothing`, `sum_of_tests`, `min_ratio`), `display_order`.
- **`test_cases`**: `id`, `problem_id`, `subtask_id` (nullable), `name` (vd `TEST01`), `input_path`, `output_path`, `input_size`, `output_size`, `input_hash`, `output_hash`, `score`, `time_limit_ms` (override nullable), `memory_limit_mb` (override nullable), `is_sample`, `is_hidden`, `display_order`, `created_at`.

### 3.4. Thí sinh
- **`contestants`**: `id`, `contest_id`, `sbd` (unique per contest), `full_name`, `dob`, `class_name`, `school`, `organization`, `exam_room`, `status` (`active`, `disqualified`, `absent`), `user_id` (nullable link to online login), `created_at`, `updated_at`.

### 3.5. Bài nộp & Lịch sử chấm (Không ghi đè bài gốc và kết quả cũ)
- **`submissions`**: `id`, `contest_id`, `contestant_id`, `problem_id`, `language_code`, `original_filename`, `stored_path`, `source_hash`, `source_size`, `source_type` (`themis_import`, `zip_import`, `online_upload`, `online_editor`), `is_selected_for_grading`, `status` (`Pending`, `Judging`, `AC`, `WA`, `TLE`, `MLE`, `RE`, `CE`, `PE`, `OLE`, `IE`, `PC`, `NS`, `Cancelled`), `latest_run_id`, `score`, `max_score`, `passed_tests`, `total_tests`, `max_time_ms`, `max_memory_kb`, `is_stale`, `submitted_at`, `created_by`.
- **`judge_runs`**: `id`, `submission_id`, `contest_id`, `problem_id`, `contestant_id`, `run_number`, `trigger_reason` (`initial`, `rejudge`, `config_changed`, `manual_single`, `worker_retry`), `worker_id`, `problem_config_hash`, `problem_test_version`, `status`, `verdict`, `score`, `max_score`, `passed_tests`, `total_tests`, `max_time_ms`, `max_memory_kb`, `compile_status`, `compile_output`, `system_error`, `started_at`, `finished_at`, `created_at`.
- **`test_case_results`**: `id`, `judge_run_id`, `test_case_id`, `test_name`, `subtask_id`, `verdict`, `score`, `max_score`, `time_ms`, `memory_kb`, `exit_code`, `signal`, `checker_message`, `actual_output_preview`, `stderr_preview`, `is_system_error`.
- **`judge_workers`**: `worker_id` (PK), `hostname`, `status` (`online`, `busy`, `paused`, `offline`), `current_job_id`, `jobs_completed`, `jobs_failed`, `cpu_count`, `memory_total_mb`, `sandbox_mode`, `last_heartbeat`.

---

## 4. Kế hoạch triển khai 7 giai đoạn

1. **Giai đoạn 1:** Kiến trúc, phân tích nghiệp vụ Themis, đánh giá bảo mật Sandbox, cấu trúc thư mục, Docker Compose (PostgreSQL + Redis), Design System TouchTech.
2. **Giai đoạn 2:** Backend FastAPI + Alembic migrations + Auth/RBAC + CRUD Kỳ thi, Đề thi, Thí sinh + Audit Log + Seed dữ liệu chuẩn.
3. **Giai đoạn 3:** Quản lý Bộ test (nhập cấu trúc Themis `Tasks/`, ZIP an toàn, phát hiện lỗi/trùng, Subtask, xem IO, sinh test, sinh output từ lời giải chuẩn, kiểm thử lời giải chuẩn) & Nhập bài nộp (`Contestants/`, ZIP, nộp trực tuyến, lịch sử).
4. **Giai đoạn 4:** Judge Engine thực tế + Bubblewrap Sandbox + 5 ngôn ngữ (C, C++, Python 3, Pascal, Java) + 10+ loại Checker (kể cả Custom Checker trong sandbox) + Redis Worker Queue + SSE real-time.
5. **Giai đoạn 5:** Bảng điểm (xếp hạng, đồng điểm, khóa/công bố), Chi tiết bài chấm, Chấm lại & cảnh báo lệch cấu hình, Báo cáo & xuất Excel/CSV/PDF, Sao lưu/khôi phục ZIP.
6. **Giai đoạn 6:** Toàn bộ giao diện Next.js Warm Minimalism (11 phân hệ đồng bộ theo kỳ thi đang chọn, sidebar thu gọn, drawer, bảng dữ liệu chuẩn, real-time SSE, nộp bài trực tuyến cho thí sinh, quản trị phân quyền).
7. **Giai đoạn 7:** Kiểm thử đơn vị, kiểm thử tích hợp, kiểm thử bảo mật sandbox & ZIP, kiểm thử trình duyệt thực tế, sửa toàn bộ lỗi build/TS/runtime.
