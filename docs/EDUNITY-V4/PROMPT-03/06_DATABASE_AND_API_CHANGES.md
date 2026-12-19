# 06 — THAY ĐỔI CƠ SỞ DỮ LIỆU & HỢP ĐỒNG API (PROMPT 03)

## 1. Model mới & Mở rộng Schema MongoDB

### 1.1. Model mới: `EnrollmentTransferRequest` ([EnrollmentTransferRequest.js](file:///d:/D%E1%BB%B1%20%C3%81n/Edunity/BackEnd/src/models/EnrollmentTransferRequest.js))
Đăng ký tại [models/index.js](file:///d:/D%E1%BB%B1%20%C3%81n/Edunity/BackEnd/src/models/index.js) (tổng hệ thống **76 models** được xác thực trong `schemaInventory.test.js`):
- `transferCode`: `String` (`required: true`, `unique: true`, format `XFER-YYYYMMDD-XXXXXX`)
- `sourceEnrollmentId`, `targetEnrollmentId`, `transferRootEnrollmentId`, `sourceClassId`, `targetClassId`, `studentId`, `requestedByUserId`, `refundCaseId`: `ObjectId`
- `choiceMode`: `enum ["TRANSFER", "REFUND", "EXPIRED_AUTO_REFUND"]`
- `status`: `enum ["PENDING", "COMPLETED", "FAILED", "CANCELLED"]`
- `idempotencyKey`: `String` (`required: true`)
- `deadlineAt`: `Date` (`required: true`), `resolvedAt`: `Date`
- `failureReason`: `String`
- `financialSnapshot`: `{ tuitionAmount, paidViaPayment, paidViaScholarship, paymentSource ("FREE" | "DIRECT_PAYMENT" | "SCHOLARSHIP" | "MIXED"), sourcePaymentId, originalPayerUserId }`
- **Unique & Performance Indexes (`3` unique index đồng bộ vào [migrationPreflight.js](file:///d:/D%E1%BB%B1%20%C3%81n/Edunity/BackEnd/scripts/migrationPreflight.js) — nâng `UNIQUE_INDEX_SPECS` từ `35` lên `38`):**
  1. `{ transferCode: 1 }` (`unique: true`)
  2. `{ sourceEnrollmentId: 1 }` (`unique: true`, `partialFilterExpression: { status: "COMPLETED" }`) — khóa bất biến một kết cục duy nhất cho mỗi đơn bị hủy.
  3. `{ studentId: 1, idempotencyKey: 1 }` (`unique: true`) — chống gửi trùng thao tác.
  4. `{ status: 1, createdAt: -1 }`, `{ transferRootEnrollmentId: 1 }`, `{ sourceClassId: 1, createdAt: -1 }`.

### 1.2. Mở rộng các Model hiện có
1. **[Class.js](file:///d:/D%E1%BB%B1%20%C3%81n/Edunity/BackEnd/src/models/Class.js):** bổ sung trong `enrollmentCancellation`:
   - `choiceWindowHours: Number` (`default: null`)
   - `choiceDeadlineAt: Date` (`default: null`)
   - `mode: enum ["IMMEDIATE_REFUND", "CHOICE_WINDOW"]` (`default: null`)
2. **[Enrollment.js](file:///d:/D%E1%BB%B1%20%C3%81n/Edunity/BackEnd/src/models/Enrollment.js):** bổ sung `9` trường & `3` index:
   - `cancellationChoiceStatus: enum ["NONE", "PENDING_CHOICE", "TRANSFERRED", "REFUND_SELECTED", "EXPIRED_AUTO_REFUND"]` (`default: "NONE"`)
   - `cancellationChoiceOpenedAt`, `cancellationChoiceDeadlineAt`, `cancellationChosenAt`
   - `transferRootEnrollmentId`, `transferInFromEnrollmentId`, `transferOutToEnrollmentId`
   - `sourcePaymentId`, `cancellationRefundCaseId`
   - Indexes: `{ cancellationChoiceStatus: 1, cancellationChoiceDeadlineAt: 1 }`, `{ sourcePaymentId: 1 }`, `{ transferRootEnrollmentId: 1 }`
3. **[TeacherEarning.js](file:///d:/D%E1%BB%B1%20%C3%81n/Edunity/BackEnd/src/models/TeacherEarning.js):**
   - Bổ sung `"HELD"` vào `status` enum (`["PENDING", "AVAILABLE", "PAID_OUT", "CANCELLED", "HELD"]`)
   - Bổ sung `sourcePaymentId`, `transferredFromEnrollmentId`, `transferredFromEarningId`
4. **[ScholarshipUsage.js](file:///d:/D%E1%BB%B1%20%C3%81n/Edunity/BackEnd/src/models/ScholarshipUsage.js):**
   - Bổ sung `originalEnrollmentId`, `originalClassId`, `lastTransferredAt`, `transferHistory: [{ fromEnrollmentId, toEnrollmentId, fromClassId, toClassId, transferredAt }]`

---

## 2. Các API đã triển khai (5 Endpoint chính + Mở rộng payload)

| Method & Endpoint | Phân quyền & Middleware | Controller / Service | Hành vi & Lỗi chính |
|---|---|---|---|
| `GET /api/student/enrollments/:enrollmentId/transfer-options` | `STUDENT` + `student.schedule` + ownership check | `enrollmentController.getTransferOptions` -> `enrollmentTransferService.getTransferOptions` | Trả thông tin lớp hủy, số liệu tài chính, hạn 48h + `serverNow`, danh sách lớp đích hợp lệ ưu tiên `isReadyToStart`. Lỗi `404 ENROLLMENT_NOT_FOUND`, `409 INVALID_TRANSFER_STATE`. |
| `POST /api/student/enrollments/:enrollmentId/transfer` | `STUDENT` + `student.schedule` + ownership check + `Idempotency-Key` | `enrollmentController.confirmTransfer` -> `enrollmentTransferService.confirmTransfer` | Xác nhận chuyển lớp nguyên tử. Lỗi `400 VALIDATION_ERROR` / `TARGET_CLASS_INVALID`, `404 TARGET_CLASS_NOT_FOUND`, `409 TARGET_CLASS_FULL` / `CHOICE_DEADLINE_EXPIRED` / `CHOICE_ALREADY_RESOLVED` / `TARGET_CLASS_COURSE_MISMATCH` / `TARGET_CLASS_POLICY_INCOMPATIBLE` / `TARGET_CLASS_FEE_MISMATCH` / `TARGET_CLASS_CLOSED` / `CLASS_OUT_OF_SCHOLARSHIP_SCOPE` / `DUPLICATE_ENROLLMENT` / `IDEMPOTENCY_CONFLICT`. |
| `POST /api/student/enrollments/:enrollmentId/cancellation-refund` | `STUDENT` + `student.refund` + ownership check + `Idempotency-Key` | `enrollmentController.requestCancellationRefund` -> `enrollmentTransferService.requestCancellationRefund` | Khóa lựa chọn sang `REFUND_SELECTED`, khôi phục học bổng, tạo `RefundCase` (`NEEDS_REVIEW` hoặc `WAITING_SOURCE_ACCOUNT`, bỏ `WAITING_PARENT`). |
| `GET /api/parent/children/:studentId/cancellation-choices` | `PARENT` + `parent.children` + `assertLinkedChild` | `enrollmentController.getParentChildrenCancellationChoices` -> `enrollmentTransferService.getParentChildrenCancellationChoices` | Trả trạng thái hủy & lựa chọn 48h read-only (`canConfirmTransfer: false`); ẩn `refundCase.id` & thông tin chứng từ nếu người trả tiền là phụ huynh khác (`OTHER_PARENT`). |
| `GET /api/admin/enrollment-transfers` | `ADMIN` + `admin.refund` | `enrollmentController.getAdminEnrollmentTransfers` -> `enrollmentTransferService.listAdminEnrollmentTransfers` | Trả 8 KPI thống kê (`stats`) và danh sách phân trang có lọc trạng thái lựa chọn 48h cho tab giám sát hoàn tiền/chuyển lớp. |

**Mở rộng API hiện có (tương thích ngược):**
- `GET /api/me/enrollments` ([enrollmentService.js](file:///d:/D%E1%BB%B1%20%C3%81n/Edunity/BackEnd/src/services/enrollmentService.js)): bổ sung `cancellationChoiceStatus`, `cancellationChoiceDeadlineAt`, `cancellationChosenAt`, `transferredToClass`, `cancellationRefundSummary`, `serverNow`.
- `GET /api/parent/children/:studentId/payments` ([paymentService.js](file:///d:/D%E1%BB%B1%20%C3%81n/Edunity/BackEnd/src/services/paymentService.js)): bổ sung `transferredToClassName`, `effectiveEnrollmentStatus`, `cancellationChoiceStatus`.
- `GET /api/teacher/classes/:id` & `GET /api/teacher/classes/:id/students` ([classEnrollmentService.js](file:///d:/D%E1%BB%B1%20%C3%81n/Edunity/BackEnd/src/services/classEnrollmentService.js), [teacherClassService.js](file:///d:/D%E1%BB%B1%20%C3%81n/Edunity/BackEnd/src/services/teacherClassService.js)): bổ sung `enrollmentCancellation` (đã ẩn `requestedBy`), `choiceSummary`, và trạng thái lựa chọn của học viên.
- `GET /api/teacher/earnings` & `GET /api/teacher/settlements` ([financeService.js](file:///d:/D%E1%BB%B1%20%C3%81n/Edunity/BackEnd/src/services/financeService.js), [settlementService.js](file:///d:/D%E1%BB%B1%20%C3%81n/Edunity/BackEnd/src/services/settlementService.js)): bổ sung `held` / `heldSettlement` & `cancelledAmount`.
