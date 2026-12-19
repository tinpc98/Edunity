# 09 — ĐÁNH GIÁ BẢO MẬT, PHÂN QUYỀN & KIỂM SOÁT ĐỒNG THỜI

## 1. Kiểm soát phân quyền & Chống IDOR

| Bề mặt | Cơ chế bảo vệ | Mã nguồn xác nhận |
|---|---|---|
| Chuyển lớp / Chọn hoàn trả 48h | Kiểm tra middleware `authMiddleware` -> `requireRole("STUDENT")` -> `requirePermission("student.schedule" | "student.refund")`, đồng thời controller kiểm tra `req.user.role === "STUDENT"` và service lọc `{ _id: enrollmentId, studentId }`. Phụ huynh gọi trực tiếp API chuyển lớp nhận `403 FORBIDDEN`. Học sinh khác gọi nhận `404 ENROLLMENT_NOT_FOUND`. | [enrollmentRoutes.js](file:///d:/D%E1%BB%B1%20%C3%81n/Edunity/BackEnd/src/routes/enrollmentRoutes.js), [enrollmentController.js](file:///d:/D%E1%BB%B1%20%C3%81n/Edunity/BackEnd/src/controllers/enrollmentController.js), [enrollmentTransferService.js](file:///d:/D%E1%BB%B1%20%C3%81n/Edunity/BackEnd/src/services/enrollmentTransferService.js) |
| Phụ huynh theo dõi lựa chọn của con | `parentChildren = [auth, role("PARENT"), requirePermission("parent.children")]`, trong service gọi `assertLinkedChild(parentId, studentId)` (chỉ cho phép `FamilyLink` đang `LINKED`). Phụ huynh A không thể xem chứng từ ngân hàng hay `refundCase.id` của khoản do phụ huynh B thanh toán (`payerIsOtherParent`). | [familyRoutes.js](file:///d:/D%E1%BB%B1%20%C3%81n/Edunity/BackEnd/src/routes/familyRoutes.js), [enrollmentTransferService.js](file:///d:/D%E1%BB%B1%20%C3%81n/Edunity/BackEnd/src/services/enrollmentTransferService.js), [refundPortalService.js](file:///d:/D%E1%BB%B1%20%C3%81n/Edunity/BackEnd/src/services/refundPortalService.js) |
| Lịch sử thanh toán theo đơn (`GET /api/enrollments/:id/payments`) | Ngoài route middleware `requireRole("PARENT")`, `paymentController.getPaymentHistory` đã được bổ sung thêm role guard ở tầng controller nhằm chặn `TEACHER` hoặc `STUDENT` gọi trực tiếp (cùng với kiểm tra `family.assertLinkedChild` trong `paymentService.getPaymentHistory`). | [paymentController.js](file:///d:/D%E1%BB%B1%20%C3%81n/Edunity/BackEnd/src/controllers/paymentController.js), [authorization.test.js](file:///d:/D%E1%BB%B1%20%C3%81n/Edunity/BackEnd/tests/authorization.test.js) |
| Lớp hủy phía Giáo viên & Admin | `describeEnrollmentPolicy` lọc bỏ `requestedBy` khỏi `enrollmentCancellation`. Giáo viên chỉ xem trạng thái `cancellationChoiceStatus` của lớp mình phụ trách qua `teacherClassService.getClassStudents`; hoàn toàn không truy cập được số tài khoản/chứng từ hoàn tiền. Admin dùng quyền `admin.refund` xem `GET /api/admin/enrollment-transfers`. | [classEnrollmentService.js](file:///d:/D%E1%BB%B1%20%C3%81n/Edunity/BackEnd/src/services/classEnrollmentService.js), [financeRoutes.js](file:///d:/D%E1%BB%B1%20%C3%81n/Edunity/BackEnd/src/routes/financeRoutes.js) |

---

## 2. Xử lý đồng thời (Concurrency) & Race Conditions đã kiểm chứng

1. **Nhiều học sinh tranh 1 chỗ cuối khi chuyển lớp (`3` học sinh tranh `1` chỗ cuối):**
   - Bên trong MongoDB transaction, `Class.findOneAndUpdate({ _id: targetClass._id, status: "OPEN", isDeleted: { $ne: true }, enrollmentEnd: { $gt: now }, $expr: { $lt: ["$enrolledCount", "$capacity"] } }, { $inc: { enrolledCount: 1 } })` bảo đảm tối đa `1` giao dịch chiếm được chỗ. `2` giao dịch còn lại nhận `409 TARGET_CLASS_FULL`, rollback hoàn toàn (CAS trên `sourceEnrollment` quay về `PENDING_CHOICE`), và học sinh giữ nguyên quyền chọn lớp dự phòng hoặc hoàn tiền.
2. **Đua giữa Chuyển lớp và Chọn hoàn tiền / Cron hết hạn 48h:**
   - Cả `confirmTransfer` và `resolveCancellationToRefund` dùng CAS `cancellationChoiceStatus: "PENDING_CHOICE"` (kèm điều kiện `cancellationChoiceDeadlineAt > now` cho lựa chọn thủ công và `<= now` cho cron hết hạn) và chèn `EnrollmentTransferRequest` với unique partial index `{ sourceEnrollmentId: 1 }` (`status: "COMPLETED"`). Thực thi song song trên MongoDB Replica Set chứng minh duy nhất `1` lựa chọn thắng.
3. **Vượt quá hạn 48h khi Cron chưa chạy (`OD-04`):**
   - `confirmTransfer` và `requestCancellationRefund` kiểm tra trực tiếp `cancellationChoiceDeadlineAt <= now` -> trả `409 CHOICE_DEADLINE_EXPIRED` ngay lập tức, không phụ thuộc chu kỳ cron 5 phút.
4. **Thanh toán đến muộn đồng thời / sau khi lớp V4 đã hủy:**
   - Khi `cancelUnderfilledV4Class` đóng lớp `CANCELLED` và giải phóng giữ chỗ `PENDING_PAYMENT`, cả `payWithScholarship` (kiểm tra `cls.status !== "OPEN"`), `financialDispatchService`, và `paymentService.processWebhook` đều chặn xác nhận `CONFIRMED`, chuyển về đối soát `LATE_PAYMENT_REVIEW` và hoàn tiền `LATE_PAYMENT_AFTER_CANCELLATION`.
5. **Khôi phục sau sự cố giữa chừng (Crash Recovery):**
   - `cancelUnderfilledClasses(now)` quét phục hồi các lớp `CANCELLED` chế độ `CHOICE_WINDOW` còn sót `Enrollment` `CONFIRMED`/`PENDING_PAYMENT`.
   - `processExpiredCancellationChoices(now)` quét phục hồi các đơn `REFUND_SELECTED` / `EXPIRED_AUTO_REFUND` thiếu bản ghi `EnrollmentTransferRequest` `COMPLETED`.
   - `AuditLog.actorType` tuân thủ enum `["ADMIN", "VERIFIER", "SYSTEM"]` để tránh lỗi validation rollback không mong muốn trong transaction.
