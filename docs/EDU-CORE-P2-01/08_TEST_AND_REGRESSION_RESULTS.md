# 08 — Kiểm thử và hồi quy

Ngày chạy: 2026-12-01. Backend chạy với `NODE_ENV=test`, `MONGODB_URI`/`MONGO_URI` trỏ tới cổng chết (`mongodb://127.0.0.1:1/disabled`); mọi suite dùng MongoMemoryReplSet (`tests/helpers/db.js`), không chạm DB thật.

## Lệnh và kết quả

| # | Lệnh | Kết quả |
|---|---|---|
| 1 | `npx jest tests/p2ClassRecommendation.test.js` | **PASS** 13/13 |
| 2 | `npx jest tests/p2ClassRecommendation.test.js tests/catalogSearch.test.js` (sau chỉnh sửa cuối) | **PASS** 54/54 |
| 3 | `npx jest` (toàn bộ Backend) | 84/96 suite PASS; 1596/1616 test PASS; 20 FAIL — xem bên dưới |
| 4 | `npx jest tests/authorization.test.js` sau khi thêm route mới vào allowlist công khai | 67/68 PASS; 1 FAIL có sẵn |
| 5 | 11 suite lỗi chạy lại trên worktree sạch tại `HEAD` (`dd957a4`, không có thay đổi P2-01) | 19 FAIL — **trùng khớp từng test** với lần chạy 3 |
| 6 | `authorization.test.js -t "every non-public"` trên `HEAD` | FAIL giống hệt (`GET /api/campaigns/:id/recipients -> 404`) |
| 7 | `npx tsc --noEmit -p tsconfig.app.json` (FrontEnd) | **PASS** (exit 0) |
| 8 | `npx oxlint` (FrontEnd) | **PASS** (exit 0); 7 cảnh báo đều ở file không thuộc P2-01 |
| 9 | `npm run build` (FrontEnd) | **PASS** (exit 0); chỉ cảnh báo kích thước chunk có sẵn |

## 20 lỗi có sẵn (không do P2-01)

Có trên baseline `HEAD`: `payment` (PAY-03.5), `phase3ReplSet` (3), `payosWebhook.pr2` (1), `platform` (5: vòng đời lớp — submit trả 400, học bổng), `payosDispatch.pr3` (1), `payosSafetyHardening.pr5` (1), `refundReconciliation.pr8` (D29), `phase0ReplSet` (QA-07 backup), `schemaInventory` (G0-02.1.1), `phase2ReplSet` (1), `cronLockIdempotency` (3, timeout 600 giây), `authorization` (route campaign recipients). Lần chạy 3 ban đầu có thêm 1 lỗi route-matrix do route mới `GET /api/classes/recommended` chưa nằm trong allowlist công khai — đã sửa (lệnh 4).

## Đối chiếu checklist P2-01G

### Thuật toán (test tự động trong `p2ClassRecommendation.test.js`)

| Mục | Kết quả |
|---|---|
| Tổng 0–100, thành phần chuẩn hóa | PASS |
| Nhiều đánh giá tốt > một đánh giá 5 sao | PASS (cả đơn vị và API Home/giáo viên) |
| Giáo viên mới không chia 0, vẫn xuất hiện, không hiện điểm giả | PASS |
| Gần hết hạn → urgency cao; hết hạn bị loại trước | PASS |
| Gần đủ sĩ số được hỗ trợ; đủ sĩ số = 0; lớp cũ không có min = 0 | PASS |
| Freshness: mới mở cao; `updatedAt` không ảnh hưởng | PASS |
| Hòa điểm ổn định | PASS |
| Không xếp theo học phí | PASS (lớp 1.000đ xếp trên lớp 5.000.000đ nhờ need) |

### Điều kiện hiển thị (test tự động)

Chưa duyệt, hết hạn (cũ + P1-06), hết chỗ, đã khai giảng (IN_PROGRESS và quá `startDate`), đã hủy, đã xóa, chưa mở tuyển sinh, không lịch, khóa học ngừng, giáo viên bị đình chỉ, yêu cầu hủy → đều không xuất hiện; lớp thiếu sĩ số vẫn xuất hiện; sắp xếp trước phân trang; tối đa 2 lớp/giáo viên, tối đa 8 — **PASS**. Đánh giá ẩn/enrollment bị hủy bị loại khỏi uy tín — **PASS**. Sort mặc định catalog không đổi — **PASS**. Phân quyền trạng thái giáo viên (403 với giáo viên khác), 3 trạng thái và `TEACHER_LIMIT` — **PASS**.

"Lớp dời khai giảng dùng lịch đã duyệt": **không có test riêng**; dựa trên việc P1-06 ghi lịch đã duyệt vào `startDate/enrollmentEnd/schedule` (đã có test trong bộ P1-06) và P2-01 chỉ đọc các trường đó.

### Frontend và hồi quy thủ công

**BLOCKED / chưa chạy**: không mở trình duyệt và không chạy dev server trong phiên này (dev server Backend dùng DB chung). Các mục vị trí section, responsive, tab lọc, điều hướng "Xem lớp", lỗi API không làm hỏng Home, cùng hồi quy thủ công (đăng nhập/không, tìm kiếm, FREE/PAID, thanh toán, tạo/duyệt/hủy/dời lớp, đánh giá, hồ sơ giáo viên) cần thực hiện ở UAT theo 09. Luồng đăng ký, thanh toán, duyệt, hủy, dời lịch, đánh giá **không bị sửa code**; các suite Backend tương ứng (enrollment, publicClassRegistration, classEnrollmentPolicy, classLifecycleRegression, adminReviewCommentModeration...) đều PASS trong lần chạy 3.
