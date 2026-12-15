# 01 — TỔNG KẾT TRIỂN KHAI PROMPT 03: TỰ ĐỘNG HỦY LỚP, CHUYỂN LỚP & HOÀN TIỀN 48 GIỜ

**Nhánh Git:** `feature/teacher-admin` (dựa trên commit `c50411a`; không chỉnh `.env`, không thao tác DB vận hành, không commit/push).

**Trạng thái sẵn sàng phát hành:** **`RELEASE_READY`** (đủ điều kiện mở cờ sau khi hoàn thành checklist preflight; hiện tại hai cờ `V4_ENROLLMENT_POLICY_ENABLED` và `V4_AUTO_CANCEL_48H_ENABLED` vẫn **mặc định `false`** theo đúng quy định an toàn vận hành).

---

## 1. Danh sách file thêm mới và chỉnh sửa trong Prompt 03

### 1.1. BackEnd — Thêm mới (`3` file)
- [BackEnd/src/models/EnrollmentTransferRequest.js](file:///d:/D%E1%BB%B1%20%C3%81n/Edunity/BackEnd/src/models/EnrollmentTransferRequest.js) — Model bản ghi lựa chọn chuyển lớp / hoàn tiền 48h với `financialSnapshot` và 3 unique index (`transferCode`, partial `sourceEnrollmentId` khi `status: "COMPLETED"`, `(studentId, idempotencyKey)`).
- [BackEnd/src/services/enrollmentTransferService.js](file:///d:/D%E1%BB%B1%20%C3%81n/Edunity/BackEnd/src/services/enrollmentTransferService.js) — Service triển khai `getTransferOptions`, `confirmTransfer`, `requestCancellationRefund`, `resolveCancellationToRefund`, `processExpiredCancellationChoices` (nhắc hạn 12h/2h + tự động hoàn sau 48h + crash recovery), `getParentChildrenCancellationChoices`, `listAdminEnrollmentTransfers`.
- [BackEnd/tests/v4EnrollmentTransferRefund.test.js](file:///d:/D%E1%BB%B1%20%C3%81n/Edunity/BackEnd/tests/v4EnrollmentTransferRefund.test.js) — Bộ test tích hợp & concurrency chạy trên MongoDB Replica Set bao phủ 40 kịch bản (`TC-XFER-01 .. TC-XFER-08` và các biến thể nguồn tiền/phân quyền/đến muộn).

### 1.2. BackEnd — Chỉnh sửa (`18` file nghiệp vụ/cấu hình + `8` file test kế thừa)
- Models & Index Registry:
  - [BackEnd/src/models/index.js](file:///d:/D%E1%BB%B1%20%C3%81n/Edunity/BackEnd/src/models/index.js) (đăng ký `EnrollmentTransferRequest`, tổng 76 model)
  - [BackEnd/src/models/Class.js](file:///d:/D%E1%BB%B1%20%C3%81n/Edunity/BackEnd/src/models/Class.js) (`enrollmentCancellation.choiceWindowHours`, `choiceDeadlineAt`, `mode`)
  - [BackEnd/src/models/Enrollment.js](file:///d:/D%E1%BB%B1%20%C3%81n/Edunity/BackEnd/src/models/Enrollment.js) (`cancellationChoiceStatus`, timeline chuyển/hoàn, chuỗi `transferRootEnrollmentId`/`In`/`Out`, `sourcePaymentId`, `cancellationRefundCaseId`, 3 index)
  - [BackEnd/src/models/TeacherEarning.js](file:///d:/D%E1%BB%B1%20%C3%81n/Edunity/BackEnd/src/models/TeacherEarning.js) (`"HELD"` enum, `sourcePaymentId`, `transferredFromEnrollmentId`, `transferredFromEarningId`)
  - [BackEnd/src/models/ScholarshipUsage.js](file:///d:/D%E1%BB%B1%20%C3%81n/Edunity/BackEnd/src/models/ScholarshipUsage.js) (`originalEnrollmentId`, `originalClassId`, `lastTransferredAt`, `transferHistory`)
- Services, Controllers, Routes, Jobs & Preflight:
  - [BackEnd/src/services/classEnrollmentService.js](file:///d:/D%E1%BB%B1%20%C3%81n/Edunity/BackEnd/src/services/classEnrollmentService.js) (`cancelUnderfilledV4Class`, gỡ `V4_DEFERRED`/`V4_TRANSFER_WORKFLOW_REQUIRED` khi bật cờ, vòng quét crash recovery, `describeEnrollmentPolicy.choiceSummary`)
  - [BackEnd/src/jobs/maintenanceJob.js](file:///d:/D%E1%BB%B1%20%C3%81n/Edunity/BackEnd/src/jobs/maintenanceJob.js) (tích hợp `processExpiredCancellationChoices` dưới `JobLock`)
  - [BackEnd/src/services/refundService.js](file:///d:/D%E1%BB%B1%20%C3%81n/Edunity/BackEnd/src/services/refundService.js) (`confirmedTuition` truy vết chuỗi `transferRootEnrollmentId`/`sourcePaymentId`, `holdV4ChoiceWindowEarning`, `restoreConsumedScholarship` xử lý học bổng hết hạn)
  - [BackEnd/src/services/settlementService.js](file:///d:/D%E1%BB%B1%20%C3%81n/Edunity/BackEnd/src/services/settlementService.js) (Rule 2 & 9 + `issueSessionRefund` + `getTeacherSettlementSummary` tách `HELD` & `CANCELLED`)
  - [BackEnd/src/services/financeService.js](file:///d:/D%E1%BB%B1%20%C3%81n/Edunity/BackEnd/src/services/financeService.js) (`getTeacherEarnings` tách `HELD` & `CANCELLED`)
  - [BackEnd/src/services/studentTuitionRefundService.js](file:///d:/D%E1%BB%B1%20%C3%81n/Edunity/BackEnd/src/services/studentTuitionRefundService.js) (`context` & `linkedStudentForPayment` lần chuỗi chuyển lớp)
  - [BackEnd/src/services/scholarshipPaymentService.js](file:///d:/D%E1%BB%B1%20%C3%81n/Edunity/BackEnd/src/services/scholarshipPaymentService.js) (chặn tiêu học bổng vào lớp không ở trạng thái `OPEN`)
  - [BackEnd/src/services/financialDispatchService.js](file:///d:/D%E1%BB%B1%20%C3%81n/Edunity/BackEnd/src/services/financialDispatchService.js) & [BackEnd/src/services/paymentService.js](file:///d:/D%E1%BB%B1%20%C3%81n/Edunity/BackEnd/src/services/paymentService.js) (đối soát `LATE_PAYMENT_AFTER_CANCELLATION`, sửa lazy-require sau `resetModules()`, bảo toàn thống kê `listChildPayments` không cộng trùng)
  - [BackEnd/src/services/enrollmentService.js](file:///d:/D%E1%BB%B1%20%C3%81n/Edunity/BackEnd/src/services/enrollmentService.js), [BackEnd/src/services/teacherClassService.js](file:///d:/D%E1%BB%B1%20%C3%81n/Edunity/BackEnd/src/services/teacherClassService.js), [BackEnd/src/services/refundPortalService.js](file:///d:/D%E1%BB%B1%20%C3%81n/Edunity/BackEnd/src/services/refundPortalService.js)
  - [BackEnd/src/controllers/enrollmentController.js](file:///d:/D%E1%BB%B1%20%C3%81n/Edunity/BackEnd/src/controllers/enrollmentController.js), [BackEnd/src/controllers/paymentController.js](file:///d:/D%E1%BB%B1%20%C3%81n/Edunity/BackEnd/src/controllers/paymentController.js) (controller role guard `PARENT`)
  - [BackEnd/src/routes/enrollmentRoutes.js](file:///d:/D%E1%BB%B1%20%C3%81n/Edunity/BackEnd/src/routes/enrollmentRoutes.js), [BackEnd/src/routes/familyRoutes.js](file:///d:/D%E1%BB%B1%20%C3%81n/Edunity/BackEnd/src/routes/familyRoutes.js), [BackEnd/src/routes/financeRoutes.js](file:///d:/D%E1%BB%B1%20%C3%81n/Edunity/BackEnd/src/routes/financeRoutes.js)
  - [BackEnd/scripts/v4EnrollmentPreflight.js](file:///d:/D%E1%BB%B1%20%C3%81n/Edunity/BackEnd/scripts/v4EnrollmentPreflight.js), [BackEnd/scripts/migrationPreflight.js](file:///d:/D%E1%BB%B1%20%C3%81n/Edunity/BackEnd/scripts/migrationPreflight.js)
- Kiểm thử kế thừa được kiểm chứng & cập nhật hợp lệ theo nghiệp vụ mới:
  - `schemaInventory.test.js`, `migrationPreflight.test.js`, `enrollment.test.js`, `smartClassroomAndIncidents.test.js`, `adminReconciliationResolutionV3.test.js`, `authorization.test.js`, `catalogSearch.test.js`, `payment.test.js`.

### 1.3. FrontEnd — Thêm mới (`3` file) & Chỉnh sửa (`15` file trong phạm vi Prompt 03)
- Thêm mới:
  - [FrontEnd/src/features/student/enrollments/StudentCancellationChoiceModal.tsx](file:///d:/D%E1%BB%B1%20%C3%81n/Edunity/FrontEnd/src/features/student/enrollments/StudentCancellationChoiceModal.tsx)
  - [FrontEnd/src/features/admin/finance/AdminTransferMonitoringPanel.tsx](file:///d:/D%E1%BB%B1%20%C3%81n/Edunity/FrontEnd/src/features/admin/finance/AdminTransferMonitoringPanel.tsx)
  - [FrontEnd/e2e/v4-transfer-refund.spec.ts](file:///d:/D%E1%BB%B1%20%C3%81n/Edunity/FrontEnd/e2e/v4-transfer-refund.spec.ts)
- Chỉnh sửa:
  - Types & Adapters & Services: [FrontEnd/src/types/enrollment.ts](file:///d:/D%E1%BB%B1%20%C3%81n/Edunity/FrontEnd/src/types/enrollment.ts), [FrontEnd/src/types/class.ts](file:///d:/D%E1%BB%B1%20%C3%81n/Edunity/FrontEnd/src/types/class.ts), [FrontEnd/src/types/payment.ts](file:///d:/D%E1%BB%B1%20%C3%81n/Edunity/FrontEnd/src/types/payment.ts), [FrontEnd/src/api/enrollmentAdapters.ts](file:///d:/D%E1%BB%B1%20%C3%81n/Edunity/FrontEnd/src/api/enrollmentAdapters.ts), [FrontEnd/src/api/paymentAdapters.ts](file:///d:/D%E1%BB%B1%20%C3%81n/Edunity/FrontEnd/src/api/paymentAdapters.ts), [FrontEnd/src/services/enrollment.service.ts](file:///d:/D%E1%BB%B1%20%C3%81n/Edunity/FrontEnd/src/services/enrollment.service.ts), [FrontEnd/src/services/finance.service.ts](file:///d:/D%E1%BB%B1%20%C3%81n/Edunity/FrontEnd/src/services/finance.service.ts), [FrontEnd/src/utils/apiErrorMap.ts](file:///d:/D%E1%BB%B1%20%C3%81n/Edunity/FrontEnd/src/utils/apiErrorMap.ts), [FrontEnd/src/features/family/familyApi.ts](file:///d:/D%E1%BB%B1%20%C3%81n/Edunity/FrontEnd/src/features/family/familyApi.ts), [FrontEnd/src/features/notifications/notificationRoute.ts](file:///d:/D%E1%BB%B1%20%C3%81n/Edunity/FrontEnd/src/features/notifications/notificationRoute.ts).
  - Giao diện theo vai trò: [StudentEnrollmentsPage.tsx](file:///d:/D%E1%BB%B1%20%C3%81n/Edunity/FrontEnd/src/features/student/enrollments/StudentEnrollmentsPage.tsx), [ParentChildrenPage.tsx](file:///d:/D%E1%BB%B1%20%C3%81n/Edunity/FrontEnd/src/features/family/ParentChildrenPage.tsx), [ParentPaymentsPage.tsx](file:///d:/D%E1%BB%B1%20%C3%81n/Edunity/FrontEnd/src/features/family/ParentPaymentsPage.tsx), [ClassEnrollmentPolicyCard.tsx](file:///d:/D%E1%BB%B1%20%C3%81n/Edunity/FrontEnd/src/components/common/ClassEnrollmentPolicyCard.tsx), [TeacherRevenuePage.tsx](file:///d:/D%E1%BB%B1%20%C3%81n/Edunity/FrontEnd/src/features/teacher/revenue/TeacherRevenuePage.tsx), [AdminRefundsPage.tsx](file:///d:/D%E1%BB%B1%20%C3%81n/Edunity/FrontEnd/src/features/admin/finance/AdminRefundsPage.tsx).
