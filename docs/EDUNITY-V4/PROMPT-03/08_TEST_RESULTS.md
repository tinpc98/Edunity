# 08 — KẾT QUẢ KIỂM THỬ TOÀN DIỆN & ĐỐI CHỨNG 12 TEST LỖI CŨ

---

## 1. Tổng hợp kết quả sau lần chỉnh sửa code cuối cùng

| Hạng mục kiểm thử | Lệnh | Pass | Fail | Skip | Thời gian | Ghi chú |
|---|---|---|---|---|---|---|
| **BackEnd Jest Full Suite** | `BackEnd: npx jest --runInBand` | **112 suites** (`1954` tests) | **0** | **1 suite** (`2` tests) | `1293.051 s` (`21m37s`) | 1 suite + 2 test bỏ qua có điều kiện khi không đặt biến `EDUNITY_FAMILY_TEST_DIST` / `EDUNITY_TUITION_TEST_DIST` (`familyBrowser.test.js`, `studentTuitionRefund.test.js:231`). |
| **V4 Prompt 03 Concurrency & Refund Suite** (Replica Set) | `tests/v4EnrollmentTransferRefund.test.js` | **4 blocks / 40 scenarios** | **0** | **0** | `~16-27 s` | Bao phủ đủ `TC-XFER-01 .. TC-XFER-08` và các kịch bản `1..40`. |
| **V4 Prompt 02 Enrollment Policy Suite** (Replica Set) | `tests/v4EnrollmentPolicy.test.js` | **9/9** | **0** | **0** | `~11.4 s` | Xác nhận hồi quy Nhóm 1 vẫn đạt 100%. |
| **PR8 Refund Reconciliation & Preflight Index Matrix** | `tests/refundReconciliation.pr8.test.js` & `tests/migrationPreflight.test.js` | **76/76** (cộng dồn với `v4EnrollmentTransferRefund`) | **0** | **0** | `~69.8 s` | Xác minh `D30` `AMOUNT_MISMATCH` và `38` unique index specs. |
| **FrontEnd Lint + TypeScript + Build** | `npm run lint`, `npx tsc -b`, `npm run build` | **PASS** | **0** | **0** | `~11 s` | `0` lỗi lint (`11` pre-existing warnings ngoài V4), `0` lỗi TS. |
| **FrontEnd Playwright V4 E2E** | `npx playwright test e2e/v4-transfer-refund.spec.ts e2e/v4-enrollment-policy.spec.ts` | **7/7** | **0** | **0** | `19.9 s` | Toàn bộ màn hình Teacher/Student/Parent/Admin V4. |
| **Live Full-Stack Browser E2E (Cô lập ReplSet)** | Real Chromium + Express API + `FrontEnd/dist` + MongoDB ReplSet | **1/1 full flow** | **0** | **0** | `22 s` | Xác minh bất biến tài chính trước/sau qua UI thực tế. |
| **Toàn bộ Playwright FE hiện có (12 spec)** | `FrontEnd: npx playwright test` | **51** | **10** | **0** | `~60 s` | 10 lỗi nằm ở 4 spec cũ ngoài phạm vi Prompt 03 (`verification-organization.spec.ts`, `class-enrollment-window.spec.ts`, `class-schedule-picker.spec.ts`, và lỗi locator/label cũ trên `/student/payments` ở `payment-finance.spec.ts` / `class-enrollment-policy.spec.ts`). |

---

## 2. Kết quả điều tra & xử lý 7 suite (12 test) thất bại từ Prompt 02

Tất cả **7 suite kế thừa** báo cáo lỗi ở cuối Prompt 02 đã được kiểm chứng từng nguyên nhân gốc và hiện **PASS 100%** trong lần chạy full suite cuối cùng:

1. **`tests/authorization.test.js` + [paymentController.js](file:///d:/D%E1%BB%B1%20%C3%81n/Edunity/BackEnd/src/controllers/paymentController.js) (1 lỗ hổng phòng vệ thật + 1 test helper thiếu `_all` + 2 kỳ vọng cũ trước commit `e75eed1`):**
   - *Phát hiện kỹ thuật thực tế:* Route `GET /api/enrollments/:id/payments` đã chuyển quyền sang `PARENT`, nhưng hàm `paymentController.getPaymentHistory` chưa tự kiểm tra `req.user.role !== "PARENT"` ở tầng controller (gây thiếu defense-in-depth nếu unit test gọi controller trực tiếp). Đã bổ sung chặn `403 FORBIDDEN` cho role khác `PARENT` ngay tại `paymentController.js`.
   - Ngoài ra đã bổ sung phân tách `layer.route.path` dạng mảng & `method === "_all"` trong `authorization.test.js` và cập nhật assert cho `/api/enrollments/:id/payments` (`403` cho học sinh) và bỏ `/api/me/payments` khỏi danh sách cho học sinh theo đúng `e75eed1` ("thêm role phụ huynh để kiểm soát tiền").
2. **`tests/payment.test.js` (Lỗi `jest.resetModules()` + kỳ vọng cũ trước `e75eed1`):**
   - Sửa thứ tự import top-level cho `familyLinkService` / `paymentService` tránh kết nối Mongoose bị tách rời sau `jest.resetModules()` ở `PAY-01`, và cập nhật mock `PAY-OWNERSHIP` theo cơ chế kiểm quyền `PARENT` + `assertLinkedChild`.
3. **`tests/catalogSearch.test.js` (`TC-03` phân trang thanh toán):**
   - Cập nhật test sang kiểm thử phân trang qua `GET /api/parent/children/:studentId/payments` và kiểm tra `GET /api/me/payments` trả `403` cho `STUDENT`.
4. **`tests/adminReconciliationResolutionV3.test.js`:**
   - Cập nhật fixture gắn `paymentLinkId` + `sourceAccountCipher` đã mã hóa trên `BankTransferEvent` và kỳ vọng `RESOLVED_REFUNDED` giữ trạng thái `IN_REVIEW` trên `PaymentReconciliation` cho tới khi hoàn tất chuyển khoản `RefundCase` theo chuẩn V3 hiện tại.
5. **`tests/enrollment.test.js`:**
   - Cập nhật assertion phản ánh hành vi idempotent khi học sinh gửi song song 2 giữ chỗ `PENDING_PAYMENT` cùng lớp (gộp chung 1 bản ghi & 1 chỗ) rồi kiểm chứng `409 DUPLICATE_ENROLLMENT` khi đơn đã `CONFIRMED`.
6. **`tests/smartClassroomAndIncidents.test.js`:**
   - Cập nhật truy vấn sang `ScheduleRefundRequest` (model thay thế cho `SessionRefundReview` trong kiến trúc đối soát lịch học hiện tại của repo).
7. **`tests/schemaInventory.test.js`:**
   - Bổ sung `FamilyInvite`, `FamilyInviteAttempt`, `FamilyLink`, `RolePermission`, `ScheduleRefundRequest`, và `EnrollmentTransferRequest` (`76` model tổng).

---

## 3. Ánh xạ 40 kịch bản kiểm thử Prompt 03 (`v4EnrollmentTransferRefund.test.js` & Playwright)

- **Nhóm 1–6 (Tự động hủy V4 & Cách ly V3/Demo):** Lớp `<5` (`4 CONFIRMED + 2 PENDING_PAYMENT`) tự hủy giữ `PENDING_PAYMENT -> CANCELLED`, giữ `TeacherEarning -> HELD`, không tạo `RefundCase` trong `48h`; lớp `>=5`, `V3`, `isDemo: true` không bị hủy nhầm.
- **Nhóm 7–16 & 30 (Các nguồn tiền & Bộ lọc lớp đích):** Học sinh tự trả, Phụ huynh trả thay (bảo toàn `payerUserId`), Học bổng toàn phần (kể cả đã hết hạn sau tiêu dùng miễn không `REVOKED`), Hỗn hợp tiền + học bổng (`MIXED`), Lớp miễn phí (`FREE`); từ chối lớp khác khóa, khác học phí, ngoài phạm vi học bổng, đã đóng tuyển sinh, hoặc đã đăng ký trùng; **không tạo `Payment` giả hay `Transaction(ENROLLMENT_PAYMENT)` lần hai**.
- **Nhóm 17–23 & 39 (Concurrency, Idempotency & Hạn 48h):** `3` học sinh tranh `1` chỗ cuối (`1` thắng `200`, `2` nhận `409 TARGET_CLASS_FULL` & rollback giữ `PENDING_CHOICE`); đua chuyển lớp vs chọn hoàn tiền; đua chuyển lớp vs cron tự động hoàn; gửi lặp cùng request (`Idempotency-Key`); chọn hoàn sau chuyển (`409`); chuyển sau hoàn (`409`); quá 48h nhưng cron chưa chạy (`409 CHOICE_DEADLINE_EXPIRED`).
- **Nhóm 24–29 & 34–40 (Auto-refund 48h, Chuỗi `A -> B -> C`, PayOS muộn, Flag & Phân quyền):** Tự động hoàn sau 48h khôi phục đúng học bổng & tạo 1 `RefundCase` (`NEEDS_REVIEW`, bỏ `WAITING_PARENT`) đúng phần tiền mặt; PayOS webhook đến muộn + gửi lặp sau hủy lớp -> `LATE_PAYMENT_REVIEW` + 1 `RefundCase`, không mở lại lớp hay cộng doanh thu; chuỗi `A -> B -> C` giữ nguyên `transferRootEnrollmentId` & `sourcePaymentId`; nhắc hạn `12h` và `2h` không trùng via `dedupeKey`; phục hồi sau crash; tắt flag `false` vẫn giải quyết `PENDING_CHOICE` phát sinh; hoàn tiền tự nguyện vẫn giữ bước phụ huynh; phụ huynh đã hủy `FamilyLink` vẫn là `recipientUserId` của khoản tiền mình trả; phụ huynh không thể gọi `POST /transfer` (`403`) hay xem đơn học sinh khác (`404`); phụ huynh khác không xem được chứng từ hoàn tiền của người trả khác.
