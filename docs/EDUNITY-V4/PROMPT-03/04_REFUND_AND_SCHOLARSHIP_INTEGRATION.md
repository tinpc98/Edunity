# 04 — QUY TRÌNH HOÀN TIỀN, KHÔI PHỤC HỌC BỔNG & THANH TOÁN ĐẾN MUỘN

## 1. Hai đường dẫn hoàn trả từ cửa sổ 48 giờ (`resolveCancellationToRefund`)

Cài đặt tại [enrollmentTransferService.js](file:///d:/D%E1%BB%B1%20%C3%81n/Edunity/BackEnd/src/services/enrollmentTransferService.js#L881-L1146):

1. **Học sinh chủ động chọn hoàn tiền (`POST /api/student/enrollments/:enrollmentId/cancellation-refund`):**
   - Kiểm tra quyền sở hữu `STUDENT` và hạn `cancellationChoiceDeadlineAt > now` trực tiếp ở BackEnd (từ chối `409 CHOICE_DEADLINE_EXPIRED` kể cả khi cron 5 phút chưa kịp chạy).
   - CAS cập nhật `cancellationChoiceStatus: "PENDING_CHOICE" -> "REFUND_SELECTED"`, `cancellationChosenAt = now`.
2. **Tự động hoàn sau 48 giờ (`processExpiredCancellationChoices(now)` trong `maintenanceJob`):**
   - Quét mọi đăng ký `CANCELLED` + `PENDING_CHOICE` có `cancellationChoiceDeadlineAt <= now`.
   - CAS cập nhật `cancellationChoiceStatus: "PENDING_CHOICE" -> "EXPIRED_AUTO_REFUND"`, `cancellationChosenAt = now`.
   - Tuyệt đối không gia hạn tự động thêm giờ và không tự động chuyển sang lớp khác (`OD-04`).

---

## 2. Xử lý theo từng nguồn thanh toán (Không tạo `Payment` giả, không biến học bổng thành tiền mặt)

| Nguồn (`paymentSource`) | Khi đang `PENDING_CHOICE` (0–48h) | Khi `TRANSFERRED` (chuyển lớp) | Khi `REFUND_SELECTED` hoặc `EXPIRED_AUTO_REFUND` |
|---|---|---|---|
| `FREE` | Không tạo `Payment`, `RefundCase`, `TeacherEarning`. | Tạo `Enrollment(CONFIRMED)` lớp đích, `tuitionAmount = 0`. | Kết thúc đơn (`REFUND_SELECTED` / `EXPIRED_AUTO_REFUND`), **không tạo `RefundCase`**, ghi `EnrollmentTransferRequest(COMPLETED)`. |
| `DIRECT_PAYMENT` (HS tự trả) | Giữ nguyên `Payment`, khóa `TeacherEarning -> HELD`, chưa tạo `RefundCase`. | Tạo `Enrollment` đích trỏ `sourcePaymentId`, giữ `recipient = studentId`, hủy `TeacherEarning` cũ (`TRANSFERRED_OUT`), tạo `TeacherEarning` đích. | Gọi `queueClassCancellationRefund`: tạo `RefundCase` (`originKey = "class-tuition:<payment._id>"`, `recipientUserId = payment.payerUserId`), khóa `TeacherEarning -> CANCELLED`. |
| `DIRECT_PAYMENT` (Phụ huynh trả thay) | Bảo toàn `payment.payerUserId = parentId` và `tuitionPayerParentId`. | `Enrollment` đích giữ `tuitionPayerParentId = parentId` & `sourcePaymentId`. Quyền nhận hoàn tiền luôn gắn với `payment.payerUserId` (ngay cả khi `FamilyLink` đã hủy). | Tạo `RefundCase` với `recipientUserId = payment.payerUserId` (phụ huynh), không đổi về học sinh. |
| `SCHOLARSHIP` | Giữ `ScholarshipUsage(CONFIRMED)`, khóa `TeacherEarning -> HELD`, chưa hoàn học bổng. | Giữ `ScholarshipUsage(CONFIRMED)`, cập nhật `enrollmentId/classId`, thêm `transferHistory` (vẫn chuyển được nếu học bổng đã hết hạn sau khi tiêu dùng miễn học bổng không `REVOKED` và lớp đích đúng `scope`). | Gọi `restoreConsumedScholarship`: đánh dấu `ScholarshipUsage.isReverted = true`, cộng trả `Scholarship.remainingAmount`. Nếu đã hết hạn (`expiresAt <= now`), chuyển `Scholarship.status -> "EXPIRED"` và trừ `ScholarshipCampaign.allocatedAmount`; phần tiền thực trả = `0` nên **không tạo `RefundCase` tiền mặt**. |
| `MIXED` (Tiền + Học bổng) | Khóa `TeacherEarning(gross = full tuition) -> HELD`; giữ cả `Payment` lẫn `ScholarshipUsage`. | Chuyển cả `sourcePaymentId` lẫn `ScholarshipUsage(CONFIRMED)` sang `Enrollment` đích với `amountPaidViaPayment` & `amountPaidViaScholarship` giữ nguyên. | Hoàn trả song song: (a) `restoreConsumedScholarship` khôi phục phần học bổng, **và** (b) `queueClassCancellationRefund` tạo **đúng 1 `RefundCase`** cho phần tiền thực trả (`payment.amount`). |

---

## 3. Tích hợp `RefundCase` & Khác biệt với quy trình tự rút lớp (`OD-02`, `OD-06`)

Tại [refundService.js](file:///d:/D%E1%BB%B1%20%C3%81n/Edunity/BackEnd/src/services/refundService.js#L125-L178):

1. **Bỏ qua bước `WAITING_PARENT` khi hệ thống hủy lớp thiếu sĩ số:**
   - Do lớp hủy bởi hệ thống (`reason: "CLASS_CANCELLED_LOW_ENROLLMENT"`), `queueTuitionRefund` tạo `RefundCase` ở trạng thái `NEEDS_REVIEW` (nếu đã đối soát được tài khoản nguồn gốc qua `BankTransferEvent`/`sourceAccount`) hoặc `WAITING_SOURCE_ACCOUNT` (nếu chưa có thông tin tài khoản nguồn).
   - Quy trình hoàn tiền tự nguyện của học sinh ([studentTuitionRefundService.js](file:///d:/D%E1%BB%B1%20%C3%81n/Edunity/BackEnd/src/services/studentTuitionRefundService.js)) vẫn giữ nguyên bước phụ huynh xác nhận (`WAITING_PARENT` / `FamilyLink`) như thiết kế V3 hiện tại.
2. **Bảo toàn kiểm soát 4 mắt & Xác minh người nhận (`sourceAccountRequired = true`):**
   - Kế toán/Admin vẫn phải đi qua toàn bộ quy trình kiểm duyệt (`IN_REVIEW -> APPROVED -> PROOF -> 4-eyes VERIFY -> COMPLETED`).
   - Trạng thái lựa chọn trên `Enrollment` (`REFUND_SELECTED` / `EXPIRED_AUTO_REFUND`) được phân tách rạch ròi với trạng thái hoàn tiền thực tế từ `RefundCase` (`NEEDS_REVIEW`, `WAITING_SOURCE_ACCOUNT`, `COMPLETED`...). Giao diện không bao giờ hiển thị "Đã hoàn tiền" trước khi `RefundCase.status === "COMPLETED"`.
3. **Quyền riêng tư giữa nhiều phụ huynh & Hủy liên kết (`OD-05`, `OD-06`):**
   - Trong [refundPortalService.js](file:///d:/D%E1%BB%B1%20%C3%81n/Edunity/BackEnd/src/services/refundPortalService.js#L199-L256) và `getParentChildrenCancellationChoices`, nếu phụ huynh A xem lịch sử hoàn tiền của con nhưng khoản tiền do phụ huynh B thanh toán (`recipientUserId = parentB`), thông tin `beneficiary` (ngân hàng/số tài khoản che) và `paymentId` / `refundCase.id` bị ẩn (`null`); chỉ người thanh toán thực tế (`parentB`) hoặc học sinh mới thấy chi tiết chứng từ/tài khoản hoàn của mình.
   - Nếu phụ huynh trả tiền sau đó `FamilyLink` bị hủy (`UNLINKED`), `RefundCase.recipientUserId` vẫn bảo toàn `payment.payerUserId`, và phụ huynh vẫn xem được giao dịch/hồ sơ hoàn tiền do chính mình thanh toán tại `/parent/payments` / `/api/refunds/my`.

---

## 4. Nhắc hạn 12h / 2h & Thanh toán PayOS đến muộn

1. **Nhắc hạn không gửi trùng (`dedupeKey`):** `processExpiredCancellationChoices` gửi thông báo khi còn `<= 12h` (`choice-reminder:<enrollmentId>:12H`) và `<= 2h` (`choice-reminder:<enrollmentId>:2H`) tới học sinh (`CHOICE_WINDOW_REMINDER`) và phụ huynh liên kết (`FAMILY_CHOICE_WINDOW_REMINDER`). Unique partial index `{ userId: 1, dedupeKey: 1 }` trên `Notification` bảo đảm cron chạy mỗi 5 phút không bao giờ gửi trùng.
2. **Webhook PayOS đến muộn sau khi lớp đã bị hủy:**
   - Được bảo vệ trên **cả 2 đường nhận webhook**: [financialDispatchService.js](file:///d:/D%E1%BB%B1%20%C3%81n/Edunity/BackEnd/src/services/financialDispatchService.js) (PayOS webhook thực có `BankTransferEvent`) và [paymentService.js](file:///d:/D%E1%BB%B1%20%C3%81n/Edunity/BackEnd/src/services/paymentService.js) (`processWebhook` sandbox).
   - Khi khoản tiền đến cho một `Enrollment` đang giữ chỗ của lớp `CANCELLED` (dù `holdExpiresAt` chưa hay đã hết hạn tại thời điểm webhook tới):
     - **Không** xác nhận `Enrollment -> CONFIRMED`, **không** mở lại lớp `CANCELLED`, **không** tăng `enrolledCount`, **không** tạo `TeacherEarning`.
     - Ghi nhận `Transaction` `UNAPPLIED_TUITION_RECEIPT` (`COMPLETED`) + `REFUND` (`PENDING`), tạo/liên kết `PaymentReconciliation` (`reason: "LATE_PAYMENT_REVIEW"`), và lập `RefundCase` (`originKey: "late-tuition:<eventId>"`, `reason: "LATE_PAYMENT_AFTER_CANCELLATION"`), giữ nguyên `recipientUserId = payment.payerUserId`.
     - Xử lý lặp lại webhook cho kết quả idempotent (`IDEMPOTENT` hoặc `idempotent: true`), không tạo `RefundCase` thứ hai.
