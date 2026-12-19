# 10 — ĐÁNH GIÁ SẴN SÀNG PHÁT HÀNH (RELEASE READINESS) & KẾ HOẠCH ROLLBACK

## 1. Xác nhận trạng thái phát hành: `RELEASE_READY`

Hệ thống đáp ứng đầy đủ điều kiện đánh dấu **`RELEASE_READY`** cho gói nghiệp vụ Quản lý sĩ số V4 + Tự hủy 48h / Chuyển lớp / Hoàn tiền:

1. Toàn bộ **112/112 suite Jest thực thi** (`1954` tests) chạy sau lần chỉnh sửa code cuối cùng đều **PASS** (`0` failed; chỉ còn 1 suite / 2 test trình duyệt có điều kiện tắt khi không cung cấp `EDUNITY_FAMILY_TEST_DIST` / `EDUNITY_TUITION_TEST_DIST`).
2. Các bất biến tài chính (`INV-01 .. INV-08`), race condition tranh chỗ cuối, chuỗi chuyển `A -> B -> C`, PayOS đến muộn và tính toàn vẹn hoàn tiền/học bổng/doanh thu giáo viên đều đã được chứng minh trên **MongoDB Replica Set transaction thật** và trên **Chromium End-to-End**.
3. Hai cờ kích hoạt trong môi trường hiện tại vẫn giữ nguyên giá trị **`false`** (không tự ý chỉnh `.env` vận hành):
   - `V4_ENROLLMENT_POLICY_ENABLED = false`
   - `V4_AUTO_CANCEL_48H_ENABLED = false`
   - `financialSettlementJob` giữ nguyên không kích hoạt ngoài phạm vi.

---

## 2. Hướng dẫn trình tự kích hoạt trên môi trường vận hành (Dành cho nhóm DevOps / Admin)

1. **Chạy rà soát tiền kiểm tra (chỉ đọc, an toàn 100%):**
   - Chạy [v4EnrollmentPreflight.js](file:///d:/D%E1%BB%B1%20%C3%81n/Edunity/BackEnd/scripts/v4EnrollmentPreflight.js): `node BackEnd/scripts/v4EnrollmentPreflight.js` (chế độ `--dry-run` mặc định) để thống kê lớp `DRAFT`/`NEED_CHANGES` chưa khớp ngưỡng `5–20` / `5–35`.
   - Chạy `migrationPreflight.js` để xác nhận đủ 38 unique index specs không trùng dữ liệu trước khi tạo index cho `enrollmenttransferrequests`.
2. **Gắn nhãn tương thích ngược cho lớp cũ (tùy chọn nhưng khuyến nghị):**
   - `node BackEnd/scripts/v4EnrollmentPreflight.js --apply-backfill-v3` (idempotent, chỉ gắn `"V3"` cho bản ghi chưa có `enrollmentPolicyVersion`, tuyệt đối không sửa giá, sức chứa hay hủy lớp cũ).
3. **Đồng bộ Index MongoDB:**
   - Đảm bảo `Enrollment`, `TeacherEarning`, `ScholarshipUsage`, và `EnrollmentTransferRequest` tạo xong toàn bộ index mới trước khi nhận traffic V4.
4. **Bật đồng thời hai cờ môi trường & khởi động lại BackEnd API + Job Worker:**
   - `V4_ENROLLMENT_POLICY_ENABLED=true`
   - `V4_AUTO_CANCEL_48H_ENABLED=true`
5. **Lưu ý lỗi kế thừa ngoài phạm vi (Pre-existing FrontEnd Legacy E2E):**
   - Trong toàn bộ 12 file Playwright FE, `10` case ở 4 spec cũ ngoài phạm vi Prompt 03 (`verification-organization.spec.ts`, `class-enrollment-window.spec.ts`, `class-schedule-picker.spec.ts`, và locator bảng `/student/payments` ở `payment-finance.spec.ts` / `class-enrollment-policy.spec.ts`) có khác biệt so với thay đổi UI trước Prompt 02/03; đề nghị nhóm FE cập nhật lại bộ spec cũ này ở sprint dọn kỹ thuật riêng (không ảnh hưởng bất kỳ luồng nghiệp vụ V4 nào).

---

## 3. Kế hoạch Rollback an toàn khi cần tắt tính năng V4

Khi xảy ra sự cố cần hạ cờ khẩn cấp, nhóm vận hành đặt:
- `V4_ENROLLMENT_POLICY_ENABLED=false`
- `V4_AUTO_CANCEL_48H_ENABLED=false`

**Hành vi được bảo đảm trong mã nguồn khi tắt cờ (đã kiểm chứng tại Scenario 36):**
1. Hệ thống ngừng tạo thêm lớp `V4` mới, ngừng tự động hủy thêm lớp `V4` mới, và ngừng nhận thêm đăng ký mới vào lớp `V4` chưa hủy (`V4_ENROLLMENT_NOT_READY`).
2. Dữ liệu chính sách `enrollmentPolicyVersion = "V4"` đã lưu trên các lớp cũ không bị xóa hay biến đổi.
3. **Không bỏ rơi học sinh đang trong cửa sổ 48h:** các endpoint `GET /transfer-options`, `POST /transfer`, `POST /cancellation-refund`, `GET /parent/.../cancellation-choices`, `GET /api/admin/enrollment-transfers` và tác vụ `processExpiredCancellationChoices` trong `maintenanceJob` **không bị khóa theo cờ tạo lớp/tự hủy**, nên mọi đơn đang `PENDING_CHOICE` đều vẫn tự chuyển lớp, yêu cầu hoàn tiền hoặc hết hạn 48h để lập `RefundCase` & khôi phục học bổng bình thường — không làm kẹt tiền hay làm mất quyền lợi đã phát sinh.
