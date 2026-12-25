# TouchTechJudge — Đánh giá Bảo mật Sandbox & An toàn Hệ thống

## 1. Mô hình mối đe dọa (Threat Model)
Mã nguồn thí sinh nộp là **untrusted code** (mã không đáng tin cậy). Các mối đe dọa chính cần ngăn chặn:
1. **Đánh cắp bộ test/đáp án hoặc bài làm thí sinh khác**: đọc file ngoài thư mục chạy (`/etc/passwd`, thư mục `testcases/`, thư mục `submissions/`, biến môi trường chứa `DATABASE_URL`/`JWT_SECRET`).
2. **Tấn công tài nguyên (DoS)**: vòng lặp vô hạn (CPU), cấp phát bộ nhớ ồ ạt (RAM bomb), fork bomb (`while(1) fork()`), ghi file hàng GB vào ổ đĩa (disk fill / OLE), mở quá nhiều file descriptors.
3. **Tấn công mạng**: mở socket gửi dữ liệu bài thi ra ngoài, tấn công mạng LAN/metadata service (`169.254.169.254`), quét cổng Redis/PostgreSQL nội bộ.
4. **Tấn công trình chấm ngoài (Custom Checker)**: checker lỗi hoặc độc hại chạy vô hạn hoặc truy cập sai phạm vi.
5. **Tấn công tệp tải lên (ZIP/Themis import)**: Zip Slip (`../../etc/cron.d/...`), Zip Bomb (file nén 1MB bung ra 10GB), Symlink Attack (symlink trỏ tới `/etc/shadow` hoặc tệp đáp án).
6. **Leo thang đặc quyền (Privilege Escalation)**: khai thác Docker socket hoặc chạy tiến trình bằng quyền `root`.

---

## 2. So sánh & Đánh giá cơ chế Sandbox

| Cơ chế | Ưu điểm | Hạn chế / Rủi ro | Khuyến nghị trong TouchTechJudge |
|---|---|---|---|
| **Plain Docker container** | Dễ đóng gói môi trường | **KHÔNG ĐỦ AN TOÀN nếu dùng mặc định**: chia sẻ kernel, rủi ro container escape, không được mount Docker socket vào worker, chi phí khởi tạo container cho mỗi test chậm (~300-800ms). | Chỉ dùng làm lớp đóng gói dịch vụ hạ tầng; **tuyệt đối không mount `/var/run/docker.sock`** cho Judge Worker. |
| **Bubblewrap (`bwrap`) + Linux Namespaces + `prlimit`/`setrlimit`** | Không cần quyền `root` (user namespaces); tách biệt tuyệt đối Mount (`--ro-bind`, `--tmpfs`), PID (`--unshare-pid`), Network (`--unshare-net`), IPC (`--unshare-ipc`), UTS (`--unshare-uts`); khởi chạy rất nhanh (~5-15ms/test); môi trường rỗng `--clearenv`; tự hủy `--die-with-parent`. | Cần nhân Linux hỗ trợ unprivileged user namespaces; để đo bộ nhớ chính xác tuyệt đối với multi-process nên kết hợp thêm cgroups v2 khi triển khai production. | **Lớp sandbox mặc định được triển khai thực tế trong TouchTechJudge** (kết hợp `RLIMIT_CPU`, `RLIMIT_AS`, `RLIMIT_FSIZE`, `RLIMIT_NPROC`, `RLIMIT_NOFILE`, tường lửa namespace mạng, xóa sạch `env`, dọn sạch thư mục làm việc tạm sau mỗi test). |
| **IOI `isolate` (cgroups v2 + namespaces)** | Chuẩn vàng của IOI/VOI/VNOJ, đo CPU/wall-time/memory qua cgroups chính xác cấp kernel, chặn fork-bomb qua `pids.max`. | Yêu cầu quyền `CAP_SYS_ADMIN` / `setuid` trên máy chủ Linux bare-metal hoặc VM có quyền cgroup v2 delegation. | **Kiến trúc `SandboxRunner` trừu tượng sẵn sàng cắm `IsolateSandbox`** khi triển khai kỳ thi cấp Tỉnh/Quốc gia trên VPS/máy chủ vật lý chuyên dụng. |

### Đánh giá rủi ro tồn dư (Residual Risk) & Biện pháp giảm thiểu
- **Khi chạy trong container/VM không có cgroups v2 delegation**: `RLIMIT_AS` giới hạn bộ nhớ ảo từng tiến trình, nhưng Java JVM cần không gian địa chỉ ảo lớn hơn heap thực tế; do đó Java được cấp `-Xmx<limit>m` kết hợp hệ số `memory_bonus_mb` và giám sát RSS qua `ru_maxrss` + `/proc`.
- **Biên dịch (Compilation) cũng có rủi ro**: Mã C++ có thể khai thác `#include "/etc/shadow"` hoặc template metaprogramming bomb (chiếm RAM/CPU khi biên dịch). Do đó **bước biên dịch cũng phải chạy trong sandbox tách biệt**, giới hạn thời gian biên dịch (mặc định 15s), bộ nhớ biên dịch (1024MB), kích thước file thực thi đầu ra (64MB) và không có mạng.
- **Custom Checker**: Cũng được biên dịch và thực thi bên trong Bubblewrap sandbox với thư mục test gắn chế độ **read-only** (`--ro-bind`), không có quyền mạng, không có biến môi trường nhạy cảm, có giới hạn thời gian/bộ nhớ riêng.

---

## 3. Các biện pháp bảo vệ bổ sung
1. **Bảo vệ ZIP (`backend/app/core/zip_security.py`)**:
   - Kiểm tra từng entry trước khi giải nén: chặn đường dẫn tuyệt đối (`/`) và path traversal (`..`).
   - Kiểm tra `external_attr` để phát hiện và từ chối **symlink** (`stat.S_ISLNK`).
   - Giới hạn số lượng tệp tối đa (mặc định 5.000 file/gói), kích thước từng tệp giải nén (mặc định 128MB), tổng kích thước giải nén (mặc định 1GB), và tỷ lệ nén tối đa (`compression_ratio <= 100`) để chống **Zip Bomb**.
   - Giải nén streaming từng khối (chunk) đếm byte thực tế chứ không tin hoàn toàn vào header `file_size` của ZIP.
2. **Xác thực & Phân quyền Backend**:
   - Mật khẩu băm bằng `bcrypt` / `pbkdf2_sha256` (passlib/bcrypt).
   - JWT ký bằng HS256 với secret cấu hình qua biến môi trường, thời hạn rõ ràng.
   - Mọi API endpoint đều gắn dependency kiểm tra role (`super_admin`, `contest_admin`, `teacher`, `contestant`) và kiểm tra phạm vi dữ liệu (thí sinh tuyệt đối không truy vấn được input/output test ẩn, bài làm thí sinh khác, hay bảng điểm khi chưa công bố).
3. **Rate Limiting & Audit Log**:
   - Giới hạn tần suất đăng nhập và nộp bài trực tuyến theo người dùng/IP.
   - Ghi nhận mọi thao tác nhạy cảm (đăng nhập, tạo/sửa/xóa/khóa kỳ thi, thay đổi bộ test, chấm lại, công bố điểm, xuất dữ liệu) vào bảng `audit_logs`.
4. **Toàn vẹn dữ liệu bài làm**:
   - Bài làm gốc được lưu theo `submission_id` bất biến, lưu SHA-256 checksum, không bao giờ bị ghi đè hoặc xóa khi nạp trùng hay chấm lại.
