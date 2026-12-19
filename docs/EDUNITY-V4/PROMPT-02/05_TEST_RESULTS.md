# 05 — KẾT QUẢ KIỂM THỬ THỰC TẾ (TEST RESULTS — PROMPT 02)

Tất cả kiểm thử được chạy sau chỉnh sửa mã nguồn cuối cùng trên môi trường MongoDB Replica Set kiểm thử cô lập (`MongoMemoryReplSet 7.0.14`) và bản build FrontEnd mới nhất. Không xóa test, không skip test mới, không nới lỏng assertion.

---

## 1. Bộ kiểm thử chuyên biệt Prompt 02 (`BackEnd/tests/v4EnrollmentPolicy.test.js`)

**Lệnh chạy:** `npx jest tests/v4EnrollmentPolicy.test.js --runInBand`
**Kết quả:** **PASS — 1/1 suite, 9/9 test blocks PASS (0 FAIL, 0 SKIP, ~12.0s–13.1s)** — Bao phủ đủ `TC-ENROLL-01`..`TC-ENROLL-06` và toàn bộ 24 tình huống bắt buộc:

| Nhóm kiểm thử trong `v4EnrollmentPolicy.test.js` | Tình huống bao phủ | Kết quả |
|---|---|---|
| Test Block 1 | `PAID` `4`/`21` bị từ chối (`V4_CAPACITY_OUT_OF_RANGE`), `5`/`20` đạt; `FREE` `4`/`36` bị từ chối, `5`/`35` đạt (`TC-ENROLL-01`). | **PASS** |
| Test Block 2 | Đổi `FREE (30) -> PAID` bị chặn (`400 V4_CAPACITY_OUT_OF_RANGE`), hạ về `20 -> PAID` đạt; sửa `minimumEnrollment = 1/3` bị chặn (`V4_MINIMUM_LOCKED`); giả mạo `isDemo`/`enrollmentPolicyVersion` bị chặn (`403`). | **PASS** |
| Test Block 3 | Lớp nháp `V3` (`DRAFT`/`NEED_CHANGES`) không bị sửa ngầm, bị chặn nộp duyệt nếu chưa đạt `V4`, nộp duyệt được sau khi nâng cấp; lớp `V3` `PENDING_APPROVAL`/`OPEN` trước đó vẫn giữ nguyên chính sách cũ (`TC-ENROLL-06`). | **PASS** |
| Test Block 4 | Lớp Demo (`isDemo: true`) miễn trừ giới hạn `V4`; tắt cờ `V4_ENROLLMENT_POLICY_ENABLED=false` không làm mất/hạ chuẩn lớp `V4` đã lưu, lớp mới quay lại `V3`. | **PASS** |
| Test Block 5 | `4 CONFIRMED + 2 PENDING_PAYMENT` => `confirmedCount: 4, reservedCount: 2, occupiedCount: 6, availableCount: 14, isReadyToStart: false, canContinue: false`; giữ chỗ hết hạn được giải phóng; đủ `5 CONFIRMED` đạt `READY_TO_START` (`TC-ENROLL-02`). | **PASS** |
| Test Block 6 | Concurrency trên ReplSet: `10` học sinh đồng thời tranh `2` chỗ cuối (`capacity = 7`) => đúng `2` thành công (`201`), `8` `409 CLASS_FULL`, `enrolledCount = 7`; đăng ký trùng tài khoản `CONFIRMED` trả `409 DUPLICATE_ENROLLMENT` (`TC-ENROLL-04`). | **PASS** |
| Test Block 7 | Học bổng `100% SCHOLARSHIP` xác nhận ngay; `MIXED` (học bổng + tiền mặt) giữ chỗ trước webhook và xác nhận sau PayOS webhook; phụ huynh thanh toán thay học sinh liên kết `LINKED` xác nhận đúng vào `confirmedCount` (`TC-ENROLL-03`). | **PASS** |
| Test Block 8 | Đăng ký sau hạn chốt trả `400 ENROLLMENT_CLOSED`; lớp `< 5` bị chặn khai giảng (`409 V4_UNDERFILLED_CANNOT_START`), chặn `CONTINUE` (`409 V4_FORCE_CONTINUE_DISABLED`), chặn `CANCEL` qua cổng cờ (`409 V4_AUTO_CANCEL_DISABLED`), chặn `RESCHEDULE` sau chốt; chặn đăng ký thật khi `V4_AUTO_CANCEL_48H_ENABLED=false` (`409 V4_ENROLLMENT_NOT_READY`); cron không tự hủy/tạo refund cho lớp `V4` mà phát hiện chính xác qua `evaluateUnderfilledV4Classes` (`TC-ENROLL-05`). | **PASS** |
| Test Block 9 | `GET /api/admin/classes/enrollment-monitoring` trả `403` cho `STUDENT`/`TEACHER`, trả đúng `summary` & bộ lọc cho `ADMIN`; `/classes/:id` và `/teacher/classes/enrollment-policy` khớp số liệu; `runV4MigrationPreflight({ dryRun: true })` không sửa dữ liệu thật. | **PASS** |

---

## 2. Hồi quy toàn bộ BackEnd Jest (`npx jest --runInBand`)

**Tổng hợp thực tế toàn repo (`112` files test):**
- **Test Suites:** `104 passed`, `7 failed (pre-existing)`, `1 skipped (pre-existing)` (`111 of 112` + `1 skipped`).
- **Tests:** `1938 passed`, `12 failed (pre-existing)`, `2 skipped (pre-existing)` (`1952 total`).
- **Tất cả test liên quan trực tiếp đến lớp học, chính sách tuyển sinh `V3`, đăng ký công khai, đề xuất lớp, cổng tạo lớp, chế độ Demo, doanh thu/settlement/hoàn tiền phụ huynh đều PASS**, gồm:
  - `tests/v4EnrollmentPolicy.test.js`: **PASS (9/9)**
  - `tests/teacherClassFlow02.test.js`: **PASS (69/69)**
  - `tests/classEnrollmentPolicy.test.js`: **PASS**
  - `tests/publicClassRegistration.test.js`: **PASS**
  - `tests/p2ClassRecommendation.test.js`: **PASS**
  - `tests/demoMode.test.js`: **PASS**
  - `tests/cur10ClassCreationGate.test.js`: **PASS**
  - `tests/familyRefundPermissions.test.js`: **PASS**
  - `tests/studentTuitionRefund.test.js`: **PASS**

### Ghi nhận minh bạch 7 test suite FAIL có sẵn từ các commit trước Prompt 02
Các lỗi dưới đây tồn tại sẵn trên nhánh `feature/teacher-admin` từ commit trước (đặc biệt `e75eed1` — chuyển lịch sử thanh toán sang phụ huynh & bổ sung 5 model mới), **không phải do mã nguồn Prompt 02 gây ra**:
1. `tests/enrollment.test.js` (1 failed): test cũ kỳ vọng `409 DUPLICATE_ENROLLMENT` khi trùng hold `PENDING_PAYMENT`, trong khi `e75eed1` trả về hold hiện tại (`201`) để không chặn học viên quay lại trang thanh toán.
2. `tests/schemaInventory.test.js` (1 failed): danh sách cứng `EXPECTED_MODELS` = `70` nhưng nhánh hiện tại đã có `75` models sau khi thêm `FamilyInvite`, `FamilyInviteAttempt`, `FamilyLink`, `RolePermission`, `ScheduleRefundRequest`.
3. `tests/authorization.test.js` (3 failed): các endpoint `/api/me/payments` và `/api/enrollments/:id/payments` từ commit `e75eed1` trả `403` khi gọi bằng `STUDENT`, cộng với cấu trúc router layer tại `declaredRoutes()`.
4. `tests/catalogSearch.test.js` (1 failed): test kiểm tra `GET /api/me/payments` bằng tài khoản `STUDENT` bị `403` từ thay đổi quyền phụ huynh ở commit `e75eed1`.
5. `tests/smartClassroomAndIncidents.test.js` (1 failed): assertion `SessionRefundReview` bị thay đổi bởi luồng `ScheduleRefundRequest`/`RefundCase` ở commit trước.
6. `tests/payment.test.js` (4 failed): test đơn vị `PAY-OWNERSHIP` giả lập controller bị ảnh hưởng từ thay đổi phân quyền/môi trường `e75eed1`.
7. `tests/adminReconciliationResolutionV3.test.js` (1 failed): assertion trạng thái đối soát `"RESOLVED_REFUNDED"` vs `"IN_REVIEW"` có sẵn trước Prompt 02.

---

## 3. Kiểm tra FrontEnd Static Build & Trình duyệt Chromium Playwright

- `npm run lint` (`oxlint`): **0 errors** (11 warnings có sẵn ở các file cũ ngoài phạm vi Prompt 02; toàn bộ file mới/sửa của Prompt 02 có 0 warnings).
- `npx tsc -b`: **0 errors**.
- `npm run build` (`vite build`): **PASS** (`9.23s`).
- `npx playwright test e2e/v4-enrollment-policy.spec.ts`: **4 passed / 0 failed / 0 skipped (15.5s)** trên Chromium thật (`Teacher Create Form`, `Teacher Class Detail`, `Student Discovery & Registration Card`, `Admin Enrollment Monitoring`).
