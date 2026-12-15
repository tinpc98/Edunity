# Bản ghi nghiệm thu Full-Stack Prompt 05

Ngày 11/12/2026 theo Asia/Saigon. Môi trường kiểm thử cô lập gồm Chrome headless, Express HTTP trên loopback `127.0.0.1` và MongoDB 7.0.14 Replica Set tạm (khai báo `EDUNITY_TEST_MONGO_TMP` trên ổ đĩa tạm đủ dung lượng). Bản build giao diện kiểm thử dùng `VITE_API_BASE_URL=/api` trong thư mục tạm và không ghi đè `.env` hay database vận hành.

## 1. Kết quả kiểm thử Chrome Full-Stack với MongoDB Replica Set

Chạy tập 4 suite tích hợp Chrome thật (`EDUNITY_LEARNING_TEST_DIST`, `EDUNITY_FAMILY_TEST_DIST`, `EDUNITY_TUITION_TEST_DIST`):

- `tests/classLearning.browser.test.js`: PASS (`31.327 s`) — kiểm chứng luồng thực tế Admin quản lý đề cương/kỹ năng và gắn snapshot lớp, giáo viên soạn nháp/công bố nội dung và tài liệu buổi học, học sinh đọc tài liệu qua endpoint bảo vệ, và phụ huynh bị cắt quyền xem nội dung/tài liệu ngay khi liên kết gia đình bị thu hồi.
- `tests/familyLinkV4.browser.test.js`: PASS (`53.047 s`) — kiểm chứng hồi quy luồng QR gia đình V4 trên desktop (`manual code`) và mobile (`QR camera stream`).
- `tests/familyBrowser.test.js`: PASS (`79.553 s`) — kiểm chứng cổng phụ huynh theo từng học sinh, hộp thư hai chiều và thông báo.
- `tests/studentTuitionRefund.test.js`: PASS (`17.221 s`) — kiểm chứng thanh toán checkout của học sinh và quy trình hoàn tiền gắn phụ huynh.
- Tổng kết lượt chạy Chrome full-stack: **4 passed, 4 total suite; 8 passed, 8 total test (`0 failed, 0 skipped`)**.

## 2. Kết quả kiểm thử Preflight CLI Read-Only

Chạy trực tiếp trên bản `MongoMemoryReplSet` cô lập:

```powershell
node scripts/migrationPreflight.js --learning-dry-run
```

Kết quả JSON:

```json
{
  "dryRun": true,
  "legacyClasses": 0,
  "invalidClassSnapshots": 0,
  "invalidSessionUnits": 0
}
```

Xác nhận lệnh chạy chế độ chỉ đọc (`dryRun: true`), không tạo index mới và không ghi thay đổi dữ liệu.

## 3. Kiểm tra giao diện Frontend & Playwright E2E

- `npm run lint` (`oxlint`): **0 errors**, `11 warnings` (cảnh báo tồn tại sẵn ở các màn hình cũ; không có lỗi hay cảnh báo nào trong `FrontEnd/src/features/learning/` hoặc các tệp chỉnh sửa thuộc Prompt 05).
- `npx tsc -b` và `npm run build` (`vite build`): exit code `0`, build hoàn tất (`3524 modules transformed`).
- `npx playwright test --workers=3`: **53 passed, 8 failed** trong tổng số 61 ca E2E dùng route mock.
  - Toàn bộ các spec V4 và luồng liên quan (`v4-enrollment-policy.spec.ts`, `v4-transfer-refund.spec.ts`, `class-enrollment-window.spec.ts`, `payment-finance.spec.ts`, `notification-route.spec.ts`, `attendance-corrections.spec.ts`, `password-recovery.spec.ts`, `teacher-revenue.spec.ts`, cùng 3/4 ca `campaign-create-publish.spec.ts` và 1/6 ca `verification-organization.spec.ts`) đều **PASS**.
  - 8 ca thất bại đều nằm ở các spec/fixture tồn đọng từ các giai đoạn trước và không liên quan tới thay đổi Prompt 05 (`verification-organization.spec.ts` ×5, `campaign-create-publish.spec.ts` ca 4 ×1, `class-enrollment-policy.spec.ts` ×1, `class-schedule-picker.spec.ts` ×1).

Báo cáo đã loại bỏ toàn bộ token, khóa ký, dữ liệu cá nhân, URL nội bộ chứa bí mật và kết quả fixture nhạy cảm.
