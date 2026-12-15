# Bằng chứng nghiệm thu đã lược dữ liệu

Chỉ giữ tên bộ kiểm thử, số lượng, mã kết quả và loại sai lệch. Payload, token, seed account cụ thể, dữ liệu ngân hàng và nhật ký dài nằm ngoài bản đóng gói.

## Frontend và Playwright

| Lượt | Kết quả |
| --- | --- |
| Lint | Mã 0, 11 cảnh báo và 0 lỗi |
| TypeScript | `npx.cmd --no-install tsc -b`, mã 0 |
| Production build | Mã 0, 3.549 module, 23,12 giây. Gói chính 4.021,11 kB, gzip 1.040,63 kB |
| Playwright lượt đầu | 57 PASS, 4 FAIL. Ba ca HTTP 404 do preview bắt đầu trong lúc asset đang được build. Một ca widget GV nhận mảng rỗng vì mock thiếu API KPI |
| Playwright trên bản đã build | 12 spec, 61 PASS, 0 FAIL, 0 SKIP, 0 flaky. Gồm 6 ca đối tác xác minh, 1 ca phản hồi dời lịch/hoàn học phí và 1 ca chọn ca học |

Bản Frontend production có cùng nội dung tám tệp asset theo SHA-256 với bản 12B. Kiểm thử Playwright dùng API mock và Chrome trên loopback.

## Bằng chứng TTL

- Trước sửa, ca `classLearning.test.js` yêu cầu từ chối URL ký còn hạn sau thu hồi. Kết quả thực tế 200, mong đợi 403. Tuyến xác thực đã từ chối theo quyền hiện tại.
- Sau sửa, cùng URL ký nhận 403. Cấp URL ký cho tài liệu buổi học trả 404. Hai tài khoản được phép tải qua tuyến kiểm quyền trước thu hồi. Sau gỡ liên kết, hủy ghi danh và đình chỉ, lần lượt nhận 404, 403 và 403. Tệp quản lý qua UI giữ tên tải và MIME.
- Ba suite `classLearning.test.js`, `teacherClassFlow02.test.js`, `classLearning.browser.test.js` qua 75 test, 0 FAIL, 0 SKIP. Lượt này chuẩn bị dữ liệu lớp và người dùng trước các bước chạy Chrome.

## Database

85 model, 45/45 unique index khớp, 15 partial unique và 11/11 index family trên fixture phù hợp. Hai dataset tương thích và chủ động gieo sai được chạy lại. Snapshot SHA-256 chọn dữ liệu và cấu hình index khớp trước/sau dry-run. Xem các chế độ và kết quả ở [báo cáo database](../02_SECURITY_FINANCE_AND_DATABASE.md).
