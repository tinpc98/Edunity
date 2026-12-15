# 03 — QUY TRÌNH GỢI Ý & XÁC NHẬN CHUYỂN LỚP TRONG 48 GIỜ

## 1. Kiểm soát quyền & Gợi ý lớp đích (`getTransferOptions`)

Cài đặt tại [enrollmentTransferService.js](file:///d:/D%E1%BB%B1%20%C3%81n/Edunity/BackEnd/src/services/enrollmentTransferService.js#L226-L428) và exposed qua `GET /api/student/enrollments/:enrollmentId/transfer-options`:

- **Phân quyền (`OD-03`):** Chỉ tài khoản `STUDENT` sở hữu `enrollment.studentId` có quyền truy vấn gợi ý và thực hiện chuyển lớp. Tài khoản `PARENT` hoặc `TEACHER` hoặc học sinh khác bị từ chối ở middleware/controller (`403 FORBIDDEN`) hoặc trả `404 ENROLLMENT_NOT_FOUND`.
- **Bộ lọc lớp đích hợp lệ:**
  1. `candidate._id !== enrollment.classId` (không tự chuyển lại chính lớp vừa hủy).
  2. Cùng `courseId` với đăng ký nguồn và `Course` nguồn đang `ACTIVE`, chưa xóa mềm.
  3. Cùng `classType` (`PAID`/`FREE`) và **đúng bằng mức học phí đã ghi nhận** `toNum(candidate.price) === toNum(sourceEnrollment.tuitionAmount)` (giai đoạn đầu không thu thêm hoặc hoàn chênh lệch — `OD-04`).
  4. `status === "OPEN"`, `isDemo !== true`, chưa xóa mềm (`isDeleted !== true`).
  5. Nếu lớp nguồn là `V4`, **lớp đích bắt buộc phải là `V4`** (`enrollmentPolicyVersion: "V4"`) để bảo toàn toàn vẹn chuỗi bảo vệ khi lớp đích tiếp tục bị hủy (`A -> B -> C`).
  6. Thời hạn mở tuyển sinh: `enrollmentEnd > now` và `(enrollmentStart == null || enrollmentStart <= now)`.
  7. Còn chỗ trống thực tế qua `getBatchSeatMetrics`: `metrics.availableCount > 0`.
  8. Học sinh chưa có đơn đăng ký đang hoạt động (`CONFIRMED | COMPLETED`, hoặc `PENDING_PAYMENT` còn hạn `holdExpiresAt > now`) tại lớp đích.
  9. Nếu đơn nguồn có sử dụng học bổng (`SCHOLARSHIP` hoặc `MIXED`): xác thực `Scholarship.status !== "REVOKED"` và lớp đích nằm trong phạm vi chiến dịch (`Scholarship.benefitScope === "ALL_COURSES"` hoặc `isClassInCampaignScope(campaign, candidate)`).

- **Thứ tự ưu tiên hiển thị:**
  1. Ưu tiên lớp **đã đủ điều kiện khai giảng** (`isReadyToStart: true`, tức `confirmedCount >= 5` với V4).
  2. Ngày khai giảng `startDate` tăng dần.
  3. `confirmedCount` giảm dần.
  4. Tên lớp `className` theo bảng chữ cái.

---

## 2. Xác nhận chuyển lớp nguyên tử (`confirmTransfer`)

Cài đặt tại [enrollmentTransferService.js](file:///d:/D%E1%BB%B1%20%C3%81n/Edunity/BackEnd/src/services/enrollmentTransferService.js#L430-L879) cho `POST /api/student/enrollments/:enrollmentId/transfer`:

```mermaid
sequenceDiagram
    actor S as Học sinh (STUDENT)
    participant API as Controller / Service
    participant TX as MongoDB Transaction (ReplSet)
    participant DB as Collections

    S->>API: POST /transfer { targetClassId, Idempotency-Key }
    API->>TX: withTransaction
    TX->>DB: Kiểm tra idempotencyKey hoặc TRANSFERRED trước đó
    TX->>DB: Kiểm tra PENDING_CHOICE, deadline > now, điều kiện lớp đích, RefundCase xung đột, phạm vi Scholarship
    TX->>DB: CAS Enrollment nguồn: PENDING_CHOICE -> TRANSFERRED (khi deadline > now)
    TX->>DB: Atomic Class đích: findOneAndUpdate(enrolledCount < capacity) -> $inc 1
    alt Lớp đích hết chỗ (occupiedTarget === null)
        TX-->>API: Abort & rollback hoàn toàn (source giữ PENDING_CHOICE)
        API-->>S: 409 TARGET_CLASS_FULL
    else Giữ chỗ thành công
        TX->>DB: Create Enrollment đích (CONFIRMED, holdExpiresAt=null, link root/in/sourcePayment)
        TX->>DB: Link sourceEnrollment.transferOutToEnrollmentId
        TX->>DB: Chuyển ScholarshipUsage sang targetEnrollment + đẩy transferHistory
        TX->>DB: Chuyển TeacherEarning nguồn -> CANCELLED (TRANSFERRED_OUT), tạo earning đích
        TX->>DB: Tạo EnrollmentTransferRequest (COMPLETED) & AuditLog & Notification
        TX-->>API: Commit
        API-->>S: 200 OK (không thu tiền lại, không tạo Payment/Transaction mới)
    end
```

### Bảo vệ chống thao tác trùng và tranh chấp chỗ (`Concurrency`)
1. **Idempotency:** Hỗ trợ header `Idempotency-Key` hoặc body `idempotencyKey`; nếu gọi lại đúng cùng cặp `(studentId, idempotencyKey)` cho cùng `sourceEnrollmentId` + `targetClassId` đã `COMPLETED`, trả lại kết quả cũ với `idempotent: true`. Dùng cùng key cho thao tác khác trả `409 IDEMPOTENCY_CONFLICT`. Gọi lại cùng yêu cầu chuyển đúng lớp đích sau khi đơn đã `TRANSFERRED` (kể cả không gửi key) vẫn trả kết quả idempotent `200`; đổi sang phương án khác hoặc hoàn tiền trả `409 CHOICE_ALREADY_RESOLVED`.
2. **CAS đơn nguồn + Unique Partial Index:** Chỉ cập nhật được nếu `cancellationChoiceStatus === "PENDING_CHOICE"` và `cancellationChoiceDeadlineAt > now`; đồng thời `EnrollmentTransferRequest` có unique partial index trên `{ sourceEnrollmentId: 1 }` (`status: "COMPLETED"`), bảo đảm hai luồng song song (ví dụ chọn chuyển lớp đồng thời với chọn hoàn tiền hoặc cron hết hạn 48h) chỉ có **tối đa 1 giao dịch commit thành công**.
3. **CAS sức chứa lớp đích:** `Class.findOneAndUpdate({ _id: targetClassId, status: "OPEN", isDeleted: { $ne: true }, enrollmentEnd: { $gt: now }, $expr: { $lt: ["$enrolledCount", "$capacity"] } }, { $inc: { enrolledCount: 1 } })`. Nếu vừa có một giữ chỗ `PENDING_PAYMENT` quá hạn tại lớp đích của chính học sinh đó, transaction chủ động gọi `releaseReservation(..., "EXPIRED", { session })` trước khi chiếm chỗ mới.
4. **Rollback an toàn khi `TARGET_CLASS_FULL`:** Nếu lớp đích hết chỗ hoặc đụng unique index đăng ký hoạt động của `Enrollment`, toàn bộ transaction rollback -> `sourceEnrollment` vẫn giữ nguyên `PENDING_CHOICE`, tiền/học bổng/doanh thu giữ nguyên để học sinh chọn lớp khác hoặc hoàn tiền nếu còn trong hạn 48 giờ.

---

## 3. Chuỗi chuyển lớp nhiều chặng (`A -> B -> C`)

- Đơn đầu tiên ở lớp `A` đặt `transferRootEnrollmentId = enrollmentA._id`.
- Khi chuyển `A -> B`, `enrollmentB` được tạo với:
  - `transferRootEnrollmentId: enrollmentA._id`
  - `transferInFromEnrollmentId: enrollmentA._id`
  - `sourcePaymentId: paymentA._id` (giữ liên kết tới `Payment` gốc duy nhất)
  - `tuitionPayerParentId`: kế thừa từ `fin.originalPayerUserId` / `enrollmentA.tuitionPayerParentId`
- Khi lớp `B` tiếp tục bị hủy thiếu sĩ số, `enrollmentB` nhận cửa sổ `48h` mới với `PENDING_CHOICE` và học sinh có thể chuyển tiếp `B -> C` (hoặc chọn hoàn tiền/hết hạn 48h tại `B` hay `C`).
- Mọi truy vấn tài chính (`confirmedTuition`, `resolveSourceFinancials`, `settlementService` Rules 2 & 9, `studentTuitionRefundService`, `paymentService.listChildPayments`) đều truy vết theo `[enrollment._id, enrollment.transferRootEnrollmentId]` và `enrollment.sourcePaymentId`, đảm bảo:
  - Không tạo `Payment` mới, không tạo `Transaction(ENROLLMENT_PAYMENT)` lần hai.
  - Tổng chi phí phụ huynh/học sinh không bị cộng trùng qua nhiều chặng chuyển lớp.
  - Chuỗi lịch sử `ScholarshipUsage.transferHistory` ghi nhận tuần tự từng chặng `A -> B -> C` với `originalEnrollmentId` và `originalClassId` bất biến.
