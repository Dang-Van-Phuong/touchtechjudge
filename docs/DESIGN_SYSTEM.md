# TouchTechJudge — Design System (Warm Minimalism)

## 1. Hệ thống màu thương hiệu (Brand Tokens — Bắt buộc chính xác)

Toàn bộ màu sắc được khai báo tập trung tại `frontend/src/app/globals.css` dưới dạng CSS Variables và Tailwind v4 `@theme` tokens:

| Token | Giá trị Hex | Mục đích sử dụng |
|---|---|---|
| `--tt-bg` | `#F8F7F2` | Nền chính toàn ứng dụng (Warm Ivory) |
| `--tt-surface` | `#FFFFFF` | Nền Card, Drawer, Table, Input |
| `--tt-primary` | `#9B3F26` | Nút hành động chính, nhấn thương hiệu (Terracotta) |
| `--tt-primary-hover` | `#80331F` | Trạng thái hover của Primary |
| `--tt-primary-soft` | `#F3E5DD` | Mục menu đang chọn, badge nhẹ, vùng highlight |
| `--tt-text-primary` | `#292524` | Văn bản chính, tiêu đề (Warm Stone 800) |
| `--tt-text-secondary` | `#78716C` | Nhãn phụ, metadata, placeholder (Warm Stone 500) |
| `--tt-border` | `#DED9CE` | Đường viền card, bảng, phân cách |
| `--tt-success` | `#16A34A` | AC, Online, Hoàn thành, Trạng thái tốt |
| `--tt-info` | `#2563EB` | Judging, Đang xử lý, Thông tin |
| `--tt-warning` | `#D97706` | TLE, MLE, PE, PC, Cảnh báo lệch cấu hình |
| `--tt-danger` | `#DC2626` | WA, RE, CE, OLE, IE, Lỗi hệ thống, Xóa |

## 2. Typography & Spacing
- **Font chữ chính**: `Inter` (Google Font / fallback system sans-serif).
- **Font mã nguồn**: `JetBrains Mono` / `ui-monospace`.
- **Tiêu đề trang (H1)**: `26px–28px`, `font-weight: 700`, `letter-spacing: -0.02em`.
- **Nội dung chính (Body)**: `15px–16px`, `line-height: 1.55`.
- **Bảng dữ liệu (Table)**: `14px–15px`, dùng `tabular-nums` cho điểm số, thời gian, bộ nhớ, SBD.
- **Bo góc**: `8px` cho nút/input/badge, `10px–12px` cho card/drawer.
- **Đổ bóng**: Hạn chế tối đa (chỉ dùng viền `1px solid #DED9CE`, shadow rất nhẹ cho drawer/dropdown nổi). Không lạm dụng gradient.

## 3. Quy chuẩn Layout & Tương tác
- **Sidebar thu gọn/mở rộng**: 11 phân hệ cố định, trạng thái chọn dùng nền `#F3E5DD` + chữ/icon `#9B3F26`.
- **Active Contest Bar**: Thanh chọn kỳ thi hiện hành ở header đồng bộ toàn bộ 11 phân hệ.
- **Drawer ưu tiên thay cho Modal**: Xem chi tiết kết quả chấm, cấu hình test, sửa thông tin nhanh mở dạng Drawer bên phải (không chồng nhiều popup).
- **Bảng dữ liệu chuẩn**: Tìm kiếm, lọc, sắp xếp, phân trang, cố định tiêu đề cột (`sticky top-0`), cố định cột SBD & Họ tên ở Bảng điểm.
- **Đầy đủ 4 trạng thái**: Loading (skeleton), Empty (minh họa rõ + CTA), Error (thông báo rõ + nút thử lại), Toast thông báo thao tác.
