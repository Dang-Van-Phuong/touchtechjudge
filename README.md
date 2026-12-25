# TouchTechJudge – Hệ thống chấm bài lập trình tự động

> **Slogan:** Chính xác – Công bằng – Hiệu quả  
> Thuộc hệ sinh thái **TouchTechVN** & **TouchTechLab**.

TouchTechJudge là hệ thống chấm bài lập trình tự động nền tảng web (Online & Offline LAN), kế thừa trọn vẹn nghiệp vụ chấm thi Học sinh giỏi Tin học của Themis và nâng cấp kiến trúc đa máy chấm, sandbox cách ly Linux Bubblewrap, quản lý đề thi Markdown/LaTeX/PDF, Subtask và báo cáo thống kê chuyên sâu.

---

## 1. Kiến trúc & Công nghệ

- **Frontend:** Next.js 15, React 19, TypeScript, Tailwind CSS v4 (Warm Minimalism Design System), Lucide Icons, Recharts, KaTeX.
- **Backend API:** Python 3.12, FastAPI (async), SQLAlchemy 2.0, Alembic migrations, JWT + RBAC 4 vai trò.
- **Database:** PostgreSQL 16.
- **Queue & Real-time:** Redis 7 + Server-Sent Events (SSE).
- **Judge Engine & Sandbox:** Tiến trình Judge Worker độc lập sử dụng **Bubblewrap (`bwrap`)** Linux Namespaces (`--unshare-net`, `--unshare-pid`, `--unshare-ipc`, `--unshare-uts`, `--ro-bind`, `--clearenv`) + POSIX `setrlimit`.
- **Ngôn ngữ mặc định:** C (`gcc`), C++ (`g++`), Python 3 (`python3`), Free Pascal (`fpc`), Java (`OpenJDK 21`), hỗ trợ cả `stdio` và đọc/ghi tệp `.INP`/`.OUT`.

Xem chi tiết tại:
- [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md)
- [`docs/SECURITY_SANDBOX.md`](docs/SECURITY_SANDBOX.md)
- [`docs/DESIGN_SYSTEM.md`](docs/DESIGN_SYSTEM.md)

---

## 2. Khởi chạy nhanh bằng Docker Compose

```bash
cp .env.example .env
docker compose up -d --build
```

Mở rộng số lượng máy chấm Judge Worker:
```bash
WORKER_REPLICAS=4 docker compose up -d --scale worker=4
```

---

## 3. Khởi chạy phát triển cục bộ (Development)

```bash
# 1. Khởi chạy PostgreSQL và Redis
docker compose up -d postgres redis

# 2. Chạy migration và Backend API
cd backend
python3 -m venv .venv
.venv/bin/pip install -r requirements.txt
.venv/bin/alembic upgrade head
.venv/bin/uvicorn app.main:app --host 0.0.0.0 --port 8000

# 3. Khởi chạy 1 hoặc nhiều Judge Worker (terminal khác)
cd backend
.venv/bin/python -m app.judge.worker

# 4. Khởi chạy Frontend Next.js (terminal khác)
cd frontend
npm install
npm run dev
```

---

## 4. Tài khoản khởi tạo mặc định (Seed)

| Vai trò | Tên đăng nhập | Mật khẩu |
|---|---|---|
| Super Admin | `admin` | `Admin@2026` |
| Quản trị viên kỳ thi | `contestadmin` | `Contest@2026` |
| Giáo viên / Giám khảo | `giaovien` | `Teacher@2026` |
| Thí sinh mẫu | `SBD001` | `Student@2026` |

> **Lưu ý bảo mật:** Hãy đổi mật khẩu mặc định và `JWT_SECRET_KEY` trước khi đưa vào kỳ thi chính thức.

---

## 5. Chạy kiểm thử tự động

```bash
# Backend unit, sandbox security, 5-language judge, RBAC & export tests
cd backend
PYTHONPATH=. .venv/bin/pytest -v tests

# Frontend TypeScript & production build check
cd frontend
npm run typecheck
npm run build
```
