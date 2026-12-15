# 07 — BÀN GIAO CHO PROMPT 03 (CHUYỂN LỚP & HOÀN TIỀN 48 GIỜ)

---

## 1. Trạng thái sẵn sàng từ Prompt 02

Prompt 02 đã hoàn thiện lớp nền tảng cho Nhóm 1:
- **Mô hình & phiên bản:** `Class.enrollmentPolicyVersion` (`"V3" | "V4"`), chuẩn `minimumEnrollment = 5`, `PAID 5..20`, `FREE 5..35`, cô lập `V3` và `isDemo: true`.
- **Chỉ số & phát hiện thiếu sĩ số:** `computeSeatMetrics`, `getBatchSeatMetrics`, và đặc biệt **`evaluateUnderfilledV4Classes(now)`** tại [BackEnd/src/services/classEnrollmentService.js](file:///d:/D%E1%BB%B1%20%C3%81n/Edunity/BackEnd/src/services/classEnrollmentService.js) xác định chính xác mọi lớp `V4` đang `OPEN`, `!isDemo`, đã qua `enrollmentEnd`, và có `confirmedCount < 5`.
- **Cổng an toàn đang ĐÓNG:** Cờ `V4_AUTO_CANCEL_48H_ENABLED` mặc định `false`, `cancelUnderfilledClasses` bỏ qua `V4` (`V4_DEFERRED`) để không bao giờ chạy luồng hoàn tiền `V3` cho lớp `V4`, và `chooseEnrollmentPlan({ action: "CANCEL" })` trả `409 V4_AUTO_CANCEL_DISABLED` / `409 V4_TRANSFER_WORKFLOW_REQUIRED`.

---

## 2. Danh sách việc cần triển khai tại Prompt 03 trước khi mở cờ V4

1. **Mở rộng `Enrollment`, `TeacherEarning` & tạo model `EnrollmentTransferRequest` (theo `08_DATABASE_DESIGN.md`):**
   - Tách `enrollmentStatus = "CANCELLED"` (khóa quyền vào lớp/buổi học ngay) và `cancellationChoiceStatus` (`"NONE" | "PENDING_CHOICE" | "TRANSFERRED" | "REFUND_SELECTED" | "EXPIRED_AUTO_REFUND"`), `cancellationChoiceDeadlineAt = now + 48h` (cố định 48h, không gia hạn theo `OD-04`).
2. **Thay nhánh `V4_DEFERRED` trong `cancelUnderfilledClasses(now)`:**
   - Khi `isV4AutoCancelEnabled() === true`, thay cho việc bỏ qua: khóa nguyên tử `Class -> CANCELLED` với `enrollmentCancellation.mode = "CHOICE_WINDOW"`, `choiceDeadlineAt = now + 48h`; giải phóng ngay các giữ chỗ `PENDING_PAYMENT`; chuyển các `Enrollment` từng `CONFIRMED` sang `enrollmentStatus = "CANCELLED"` + `cancellationChoiceStatus = "PENDING_CHOICE"`; giữ `TeacherEarning` ở trạng thái `"HELD"`; **chưa** gọi `queueClassCancellationRefund` / `restoreConsumedScholarship` cho đến khi học sinh chọn hoặc hết hạn 48h.
3. **Bật hành vi `CANCEL` sau cutoff (hoặc quy trình 48h) cho giáo viên V4 (nếu cho phép hủy chủ động trước/sau chốt):**
   - Thay thông báo `V4_TRANSFER_WORKFLOW_REQUIRED` trong `chooseEnrollmentPlan` bằng quy trình tạo `CHOICE_WINDOW` 48h giống cron khi `isV4AutoCancelEnabled() === true`.
4. **Xây dựng luồng API & UI cho `STUDENT` và `PARENT` (`OD-02`, `OD-03`, `OD-04`):**
   - Chỉ `STUDENT` sở hữu enrollment được gọi `POST /api/student/enrollments/:enrollmentId/transfer` (gợi ý lớp cùng khóa học, cùng mức học phí, đang mở và còn chỗ, ưu tiên `confirmedCount >= 5`) hoặc `POST .../cancellation-refund`.
   - `PARENT` chỉ xem và nhận thông báo; bảo toàn `payerUserId` ban đầu và quyền lợi học bổng.
   - Bỏ qua bước `WAITING_PARENT` khi hoàn tiền do hệ thống hủy lớp thiếu sĩ số (vẫn giữ bước xác minh người thụ hưởng); giữ nguyên luồng phê duyệt phụ huynh khi học sinh tự xin rút.
5. **Cron 5 phút xử lý hết hạn 48h & Nhắc hạn 12h / 2h (`OD-09`):**
   - Tận dụng `JobLock` và `dedupeKey` trên `Notification`; kiểm tra hạn `now < cancellationChoiceDeadlineAt` trực tiếp ở BackEnd trong mọi endpoint chuyển lớp/chọn hoàn.

---

## 3. Các điểm khóa đồng thời & thanh toán cần đồng bộ khi bật hủy lớp V4 ở Prompt 03

1. **Giữ chỗ `PENDING_PAYMENT` vắt ngang mốc chốt `enrollmentEnd`:**
   - Khi `cancelUnderfilledClasses(now)` chuyển lớp `V4` sang `CANCELLED` ở `cutoff`, cần giải phóng tất cả `PENDING_PAYMENT` đang giữ chỗ trong cùng transaction, đồng thời kiểm tra trong `scholarshipPaymentService.payWithScholarship` và `paymentService.createTuitionPaymentIntent` để từ chối nếu `cls.status !== "OPEN"` (tránh xác nhận học bổng khi lớp vừa chuyển `CANCELLED`).
2. **Webhook PayOS đến muộn ngay lúc lớp chuyển `CANCELLED` (`PAY-04`):**
   - Hiện `payosWebhookService.settleVerifiedTransfer` kiểm tra `isPolicyCancelledEnrollment` (`cls.status === "CANCELLED" && enrollmentCancellation.reason === "LOW_ENROLLMENT"`) và đã tự chuyển sang biên nhận `UNAPPLIED_TUITION_RECEIPT` + hồ sơ hoàn tiền.
   - Cần kiểm thử tích hợp thêm case: Webhook đến muộn của học sinh trước đó đang `PENDING_PAYMENT` ở lớp `V4` vừa bị `cancelUnderfilledClasses` giải phóng để đảm bảo không cộng trùng doanh thu giáo viên và không mất tiền học viên.
   - Đồng thời giữ nguyên `paymentService.processWebhook` cập nhật điều kiện `Enrollment` sao cho khi lớp đã `CANCELLED` thì không xác nhận `CONFIRMED` nhầm vào lớp đã hủy.

---

## 4. Lộ trình bật cờ an toàn sau nghiệm thu Prompt 03

- Chỉ sau khi **Prompt 03** hoàn tất và pass toàn bộ `TC-XFER-01 .. TC-XFER-08` trên Replica Set + E2E trình duyệt:
  1. Kiểm tra lại kết quả `BackEnd/scripts/v4EnrollmentPreflight.js --dry-run`.
  2. Chạy `BackEnd/scripts/v4EnrollmentPreflight.js --apply-backfill-v3` (nếu cần gắn tường minh `"V3"` cho dữ liệu legacy).
  3. Kích hoạt đồng thời `V4_ENROLLMENT_POLICY_ENABLED=true` và `V4_AUTO_CANCEL_48H_ENABLED=true`.
  4. **Tuyệt đối vẫn giữ tắt `financialSettlementJob`** cho đến khi có xác minh riêng với nhóm BackEnd (`OD-09`).
