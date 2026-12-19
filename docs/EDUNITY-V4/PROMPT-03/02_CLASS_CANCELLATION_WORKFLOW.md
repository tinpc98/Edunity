# 02 — QUY TRÌNH TỰ ĐỘNG HỦY LỚP THIẾU SĨ SỐ V4 (48H CHOICE WINDOW)

## 1. Điều kiện kích hoạt hủy lớp V4

Tại [classEnrollmentService.js](file:///d:/D%E1%BB%B1%20%C3%81n/Edunity/BackEnd/src/services/classEnrollmentService.js), hàm `cancelUnderfilledClasses(now)` và nhánh giáo viên chọn hủy sau hạn chốt trong `chooseEnrollmentPlan(teacherId, classId, { action: "CANCEL" }, now)` thực hiện hủy lớp theo cơ chế V4 **chỉ khi** đáp ứng đủ toàn bộ điều kiện:

1. Lớp thuộc chính sách V4 không phải demo: `isV4Class(cls) === true` (`!cls.isDemo && cls.enrollmentPolicyVersion === "V4"`).
2. Lớp đang `OPEN`, chưa bắt đầu giảng dạy (`beforeTeaching === true`, có buổi học dự kiến đầu tiên và chưa có buổi nào ở trạng thái `IN_PROGRESS | COMPLETED | INTERRUPTED` hoặc `actualStartAt !== null`).
3. Đã đến hoặc quá hạn chốt tuyển sinh: `cls.enrollmentEnd <= now`.
4. Không có xác nhận dời lịch đang chờ (`cls.scheduleVersion > 0 && ClassScheduleConsent PENDING` không tồn tại).
5. Cờ phát hành `isV4AutoCancelEnabled() === true` (`V4_AUTO_CANCEL_48H_ENABLED === "true"`). Nếu cờ chưa bật, `cancelUnderfilledClasses` trả `"V4_DEFERRED"` (giữ nguyên trạng thái lớp, không hủy theo luồng V3) và `chooseEnrollmentPlan({ action: "CANCEL" })` trả `409 V4_AUTO_CANCEL_DISABLED`.
6. Số đăng ký đủ điều kiện khai giảng `confirmedCount < 5` (`V4_MINIMUM_ENROLLMENT = 5` — chỉ đếm `Enrollment` ở trạng thái `CONFIRMED`, không tính `PENDING_PAYMENT`).

---

## 2. Bảo toàn lớp V3 cũ, lớp Demo và chống khai giảng thiếu sĩ số

- **Lớp V3 cũ (`enrollmentPolicyVersion !== "V4"`):** tiếp tục đi qua nhánh `canContinue(cls, count)` và `cancelClass(...)` với `enrollmentCancellation.mode = "IMMEDIATE_REFUND"`; không bị áp dụng ngưỡng `5` học sinh hay luồng 48 giờ.
- **Lớp Demo (`isDemo: true`):** luôn bị loại khỏi truy vấn ứng viên (`isDemo: { $ne: true }`) và `readClassState`, không bao giờ bị tự hủy thiếu sĩ số.
- **Chặn lách luật V4:**
  - Giáo viên gửi `action: "CONTINUE"` trên lớp V4 bị từ chối với `409 V4_FORCE_CONTINUE_DISABLED`.
  - Bắt đầu giảng dạy (`assertClassCanStart`) kiểm tra `confirmedCount >= 5` và `now >= enrollmentEnd`, nếu thiếu trả `409 V4_UNDERFILLED_CANNOT_START`.
  - Dời buổi học qua `syncCutoffAfterSessionReschedule` sau khi đã qua `enrollmentEnd` bị chặn nếu làm kéo dài hạn chốt tuyển sinh.

---

## 3. Các bước nguyên tử trong `cancelUnderfilledV4Class`

Toàn bộ bước sau chạy trong một MongoDB transaction (`runInTransaction`) tại [classEnrollmentService.js](file:///d:/D%E1%BB%B1%20%C3%81n/Edunity/BackEnd/src/services/classEnrollmentService.js#L219-L315):

```mermaid
flowchart TD
    A[Hạn chốt enrollmentEnd <= now & confirmedCount < 5] --> B[CAS cập nhật Class -> CANCELLED, mode=CHOICE_WINDOW, deadline=+48h, enrolledCount=0]
    B --> C[Hủy các Session chưa diễn ra & ClassScheduleConsent PENDING & supersede ScheduleRefundRequest]
    C --> D{Duyệt Enrollment đang hoạt động}
    D -->|PENDING_PAYMENT| E[releaseReservation CANCELLED, ghi cancellationReason=CLASS_CANCELLED_LOW_ENROLLMENT, nhả ScholarshipUsage chờ]
    D -->|CONFIRMED| F[CAS Enrollment -> CANCELLED, cancellationChoiceStatus=PENDING_CHOICE, choiceDeadlineAt=+48h, gắn sourcePaymentId]
    F --> G[holdV4ChoiceWindowEarning: khóa TeacherEarning -> HELD với blocker V4_CHOICE_WINDOW_PENDING]
    G --> H[Giữ nguyên Payment & ScholarshipUsage CONFIRMED, KHÔNG tạo RefundCase/hoàn học bổng trong 48h]
    E --> I[Thông báo Student / Parent liên kết / Teacher & AuditLog]
    H --> I
```

Chi tiết bất biến:
1. **Khóa lớp nguyên tử (`saveClass`):** kiểm tra `status: "OPEN"` và `updatedAt: cls.updatedAt` (CAS lạc quan). Thiết lập `enrollmentCancellation.mode = "CHOICE_WINDOW"`, `choiceWindowHours = 48`, `choiceDeadlineAt = now + 48h`, `confirmedCount`, `enrolledCount = 0`. Nếu `enrollmentPlan.status === "PENDING"`, đánh dấu `EXPIRED`.
2. **Đóng buổi học và yêu cầu lịch cũ:** gọi `adminClassService.cancelUnstartedSessions`, đóng `ClassScheduleConsent PENDING -> CANCELLED`, và gọi `scheduleRefundService.supersede`.
3. **Giải phóng giữ chỗ (`PENDING_PAYMENT`):** gọi `releaseReservation(enrollment._id, "CANCELLED", { session })` (chuyển sang `CANCELLED` và nhả `ScholarshipUsage` đang ở trạng thái `PENDING` nếu có — không biến thành tiền hoàn/đã tiêu), ghi `cancellationReason = "CLASS_CANCELLED_LOW_ENROLLMENT"`.
4. **Mở cửa sổ 48h cho `CONFIRMED`:**
   - Cập nhật `enrollmentStatus = "CANCELLED"` ngay lập tức (đóng quyền vào lớp/buổi học mới và chặn đăng ký trùng).
   - Đặt `cancellationChoiceStatus = "PENDING_CHOICE"`, `cancellationChoiceOpenedAt = now`, `cancellationChoiceDeadlineAt = now + 48h`.
   - Gắn `sourcePaymentId` (qua `confirmedTuition(enrollment, session)`) để bảo toàn truy vết khi thanh toán nằm ở đơn gốc trước đó (trong chuỗi chuyển lớp `A -> B`).
   - Gọi `holdV4ChoiceWindowEarning` chuyển `TeacherEarning` sang `HELD` với blocker `V4_CHOICE_WINDOW_PENDING` và `CLASS_CANCELLED_LOW_ENROLLMENT`.
   - **Tuyệt đối không** tạo `RefundCase` và **không** hoàn trả `ScholarshipUsage CONFIRMED` trong lúc `PENDING_CHOICE`.
5. **Thông báo & Kiểm toán:** gửi `Notification` có `dedupeKey` cho học sinh (`CLASS_CANCELLED_LOW_ENROLLMENT`), phụ huynh liên kết (`FAMILY_CLASS_CANCELLED_48H`), giáo viên (`CLASS_CANCELLED_LOW_ENROLLMENT`), và ghi `AuditLog` (`CLASS_CANCELLED_LOW_ENROLLMENT_V4_CHOICE`).

---

## 4. Phục hồi sau sự cố (Crash Recovery) & Lịch chạy Job

1. **Vòng quét phục hồi trong `cancelUnderfilledClasses(now)`:** quét mọi lớp `Class` có `status: "CANCELLED"`, `enrollmentPolicyVersion: "V4"`, `enrollmentCancellation.mode: "CHOICE_WINDOW"` mà còn tồn tại `Enrollment` bị kẹt ở `CONFIRMED` hoặc `PENDING_PAYMENT`, rồi xử lý lại an toàn trong transaction (giải phóng `PENDING_PAYMENT` hoặc mở `PENDING_CHOICE` dùng đúng `enrollmentCancellation.choiceDeadlineAt` gốc của lớp và đưa `enrolledCount = 0`).
2. **Tích hợp `maintenanceJob` ([maintenanceJob.js](file:///d:/D%E1%BB%B1%20%C3%81n/Edunity/BackEnd/src/jobs/maintenanceJob.js)):** chạy cả `underfilledClasses: () => cancelUnderfilledClasses(now)` lẫn `cancellationChoices: () => processExpiredCancellationChoices(now)` dưới khóa `JobLock` (heartbeat + fencing token).
3. **Không gia hạn cửa sổ 48 giờ (`OD-04`):** `choiceDeadlineAt` cố định `48h`; mọi endpoint lựa chọn và cron tự hoàn kiểm tra trực tiếp `cancellationChoiceDeadlineAt` so với thời gian máy chủ hiện tại `now`.
