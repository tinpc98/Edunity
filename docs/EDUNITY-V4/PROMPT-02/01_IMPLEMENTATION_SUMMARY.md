# 01 — TỔNG KẾT TRIỂN KHAI PROMPT 02: QUY TẮC SĨ SỐ & QUẢN LÝ TUYỂN SINH

**Nhánh Git:** `feature/teacher-admin` (dựa trên commit `c50411a`, không chỉnh `.env`, không thao tác DB vận hành, không commit/push).

**Xác nhận cổng an toàn vận hành:** Cơ chế tự động hủy lớp thiếu sĩ số cho chính sách `V4` **CHƯA được kích hoạt** trên hệ thống đang vận hành (`V4_ENROLLMENT_POLICY_ENABLED` và `V4_AUTO_CANCEL_48H_ENABLED` đều mặc định `false`; `financialSettlementJob` không bị bật).

---

## 1. Danh sách file đã thêm hoặc sửa

### 1.1. BackEnd (12 file sửa + 2 file mới)
- Sửa:
  - [BackEnd/src/models/Class.js](file:///d:/D%E1%BB%B1%20%C3%81n/Edunity/BackEnd/src/models/Class.js) — Thêm `enrollmentPolicyVersion` (`"V3" | "V4"`, default `"V3"`), `approvedEnrollmentPolicy.policyVersion`, và validator cấp document cho lớp `V4` không phải demo.
  - [BackEnd/src/utils/classEnrollmentPolicy.js](file:///d:/D%E1%BB%B1%20%C3%81n/Edunity/BackEnd/src/utils/classEnrollmentPolicy.js) — Thêm `V4_MINIMUM_ENROLLMENT = 5`, `V4_CAPACITY_RANGES` (`PAID: 5..20`, `FREE: 5..35`), `V4_HOLD_MINUTES = 10`, reader cờ `isV4EnrollmentPolicyEnabled` / `isV4AutoCancelEnabled`, `validateV4ClassConstraints`, `assertV4ClassConstraints`, `buildTeacherPolicyConfig`, `computeSeatMetrics`, `getBatchSeatMetrics` (giữ nguyên `DEFAULT_MINIMUM_ENROLLMENT = 3` cho `V3`).
  - [BackEnd/src/services/classCreationGateService.js](file:///d:/D%E1%BB%B1%20%C3%81n/Edunity/BackEnd/src/services/classCreationGateService.js) — Thêm nhãn và thông báo gate `CLASS_ENROLLMENT_POLICY`, `V4_MINIMUM_LOCKED`, `V4_CAPACITY_OUT_OF_RANGE`.
  - [BackEnd/src/services/teacherClassService.js](file:///d:/D%E1%BB%B1%20%C3%81n/Edunity/BackEnd/src/services/teacherClassService.js) — Chặn giả mạo `isDemo`/`enrollmentPolicyVersion` (`403 FORBIDDEN`), áp đặt chuẩn `V4` khi tạo/cập nhật/nâng cấp nháp trước khi `submitClass`, gắn `getTeacherEnrollmentPolicyConfig` và làm giàu số liệu sĩ số trong `listMyClasses`/`getMyClass`.
  - [BackEnd/src/services/adminClassService.js](file:///d:/D%E1%BB%B1%20%C3%81n/Edunity/BackEnd/src/services/adminClassService.js) — Lưu `policyVersion` khi `approveClass`, làm giàu số liệu sĩ số cho `listClasses`/`getClassForReview`, và thêm `getEnrollmentMonitoring` cho Admin.
  - [BackEnd/src/services/classEnrollmentService.js](file:///d:/D%E1%BB%B1%20%C3%81n/Edunity/BackEnd/src/services/classEnrollmentService.js) — Tách `confirmedCount` vs `reservedCount` trong `describeEnrollmentPolicy`; cấm `CONTINUE` (`409 V4_FORCE_CONTINUE_DISABLED`) và chặn `CANCEL` thủ công qua cổng an toàn trên lớp `V4`; chặn `assertClassCanStart` khi `confirmedCount < 5` (`409 V4_UNDERFILLED_CANNOT_START`); thêm `evaluateUnderfilledV4Classes` và bảo vệ `cancelUnderfilledClasses` không hủy lớp `V4` theo luồng hoàn tiền `V3`.
  - [BackEnd/src/services/enrollmentService.js](file:///d:/D%E1%BB%B1%20%C3%81n/Edunity/BackEnd/src/services/enrollmentService.js) — Chặn đăng ký thật vào lớp `V4` khi `V4_AUTO_CANCEL_48H_ENABLED` chưa bật (`409 V4_ENROLLMENT_NOT_READY`); giữ chỗ `V4_HOLD_MINUTES = 10` phút; thu hồi giữ chỗ quá hạn khi `CLASS_FULL`; mở rộng `getClassAvailability` với `confirmedCount`, `reservedCount`, `occupiedCount`, `availableCount`, `enrollmentState`.
  - [BackEnd/src/services/catalogService.js](file:///d:/D%E1%BB%B1%20%C3%81n/Edunity/BackEnd/src/services/catalogService.js) — Gắn đồng bộ `getBatchSeatMetrics` cho `getClasses` và `getClassById`.
  - [BackEnd/src/services/courseCatalogService.js](file:///d:/D%E1%BB%B1%20%C3%81n/Edunity/BackEnd/src/services/courseCatalogService.js) — Gắn đồng bộ `getBatchSeatMetrics` cho `getCourseClasses`.
  - [BackEnd/src/services/classRecommendationService.js](file:///d:/D%E1%BB%B1%20%C3%81n/Edunity/BackEnd/src/services/classRecommendationService.js) — Chặn đề xuất trang chủ đối với lớp `V4` khi `V4_AUTO_CANCEL_48H_ENABLED` chưa bật (`V4_ENROLLMENT_NOT_READY`) và gắn đồng bộ seat metrics.
  - [BackEnd/src/controllers/teachingController.js](file:///d:/D%E1%BB%B1%20%C3%81n/Edunity/BackEnd/src/controllers/teachingController.js) — Thêm `getTeacherEnrollmentPolicy` và `getAdminEnrollmentMonitoring`.
  - [BackEnd/src/routes/teachingRoutes.js](file:///d:/D%E1%BB%B1%20%C3%81n/Edunity/BackEnd/src/routes/teachingRoutes.js) — Khai báo `GET /teacher/classes/enrollment-policy` và `GET /admin/classes/enrollment-monitoring` trước các route `:id`.
- Thêm mới:
  - [BackEnd/scripts/v4EnrollmentPreflight.js](file:///d:/D%E1%BB%B1%20%C3%81n/Edunity/BackEnd/scripts/v4EnrollmentPreflight.js) — Script rà soát dữ liệu/migration không phá hủy (`--dry-run` mặc định, idempotent).
  - [BackEnd/tests/v4EnrollmentPolicy.test.js](file:///d:/D%E1%BB%B1%20%C3%81n/Edunity/BackEnd/tests/v4EnrollmentPolicy.test.js) — Bộ kiểm thử tích hợp & concurrency cho toàn bộ `24` kịch bản + `TC-ENROLL-01..06`.

### 1.2. FrontEnd (17 file sửa + 1 file test Playwright mới)
- Sửa:
  - [FrontEnd/src/types/class.ts](file:///d:/D%E1%BB%B1%20%C3%81n/Edunity/FrontEnd/src/types/class.ts), [FrontEnd/src/types/classDiscovery.ts](file:///d:/D%E1%BB%B1%20%C3%81n/Edunity/FrontEnd/src/types/classDiscovery.ts), [FrontEnd/src/types/enrollment.ts](file:///d:/D%E1%BB%B1%20%C3%81n/Edunity/FrontEnd/src/types/enrollment.ts), [FrontEnd/src/types/home.ts](file:///d:/D%E1%BB%B1%20%C3%81n/Edunity/FrontEnd/src/types/home.ts)
  - [FrontEnd/src/api/classAdapters.ts](file:///d:/D%E1%BB%B1%20%C3%81n/Edunity/FrontEnd/src/api/classAdapters.ts)
  - [FrontEnd/src/services/class.service.ts](file:///d:/D%E1%BB%B1%20%C3%81n/Edunity/FrontEnd/src/services/class.service.ts), [FrontEnd/src/services/enrollment.service.ts](file:///d:/D%E1%BB%B1%20%C3%81n/Edunity/FrontEnd/src/services/enrollment.service.ts)
  - [FrontEnd/src/utils/apiErrorMap.ts](file:///d:/D%E1%BB%B1%20%C3%81n/Edunity/FrontEnd/src/utils/apiErrorMap.ts), [FrontEnd/src/utils/classEnrollmentWindow.ts](file:///d:/D%E1%BB%B1%20%C3%81n/Edunity/FrontEnd/src/utils/classEnrollmentWindow.ts)
  - [FrontEnd/src/features/teacher/classes/components/ClassConfigForm.tsx](file:///d:/D%E1%BB%B1%20%C3%81n/Edunity/FrontEnd/src/features/teacher/classes/components/ClassConfigForm.tsx)
  - [FrontEnd/src/features/teacher/classes/create/CreateTeacherClassPage.tsx](file:///d:/D%E1%BB%B1%20%C3%81n/Edunity/FrontEnd/src/features/teacher/classes/create/CreateTeacherClassPage.tsx)
  - [FrontEnd/src/features/teacher/classes/detail/TeacherClassDetailPage.tsx](file:///d:/D%E1%BB%B1%20%C3%81n/Edunity/FrontEnd/src/features/teacher/classes/detail/TeacherClassDetailPage.tsx)
  - [FrontEnd/src/components/common/ClassEnrollmentPolicyCard.tsx](file:///d:/D%E1%BB%B1%20%C3%81n/Edunity/FrontEnd/src/components/common/ClassEnrollmentPolicyCard.tsx)
  - [FrontEnd/src/features/class/components/ClassCard.tsx](file:///d:/D%E1%BB%B1%20%C3%81n/Edunity/FrontEnd/src/features/class/components/ClassCard.tsx), [FrontEnd/src/features/class/components/ClassRegistrationCard.tsx](file:///d:/D%E1%BB%B1%20%C3%81n/Edunity/FrontEnd/src/features/class/components/ClassRegistrationCard.tsx)
  - [FrontEnd/src/features/home/hooks/useHomeData.ts](file:///d:/D%E1%BB%B1%20%C3%81n/Edunity/FrontEnd/src/features/home/hooks/useHomeData.ts), [FrontEnd/src/features/home/components/ClassCard.tsx](file:///d:/D%E1%BB%B1%20%C3%81n/Edunity/FrontEnd/src/features/home/components/ClassCard.tsx)
  - [FrontEnd/src/features/admin/classes/AdminClassesPage.tsx](file:///d:/D%E1%BB%B1%20%C3%81n/Edunity/FrontEnd/src/features/admin/classes/AdminClassesPage.tsx), [FrontEnd/src/features/admin/classes/AdminClassDetailPage.tsx](file:///d:/D%E1%BB%B1%20%C3%81n/Edunity/FrontEnd/src/features/admin/classes/AdminClassDetailPage.tsx)
- Thêm mới:
  - [FrontEnd/e2e/v4-enrollment-policy.spec.ts](file:///d:/D%E1%BB%B1%20%C3%81n/Edunity/FrontEnd/e2e/v4-enrollment-policy.spec.ts)

---

## 2. Kết luận tổng quan

1. Quy tắc sĩ số `V4` (`PAID 5–20`, `FREE 5–35`, `minimumEnrollment = 5`, chốt trước `24h`, giữ chỗ `10 phút`) và phân phiên bản `V3/V4` hoạt động nhất quán trên BackEnd và FrontEnd.
2. Toàn bộ lớp `V3` cũ, lớp Demo, PayOS, học bổng, doanh thu, hoàn tiền, liên kết phụ huynh và LiveKit được bảo toàn nguyên vẹn.
3. Hai cờ `V4_ENROLLMENT_POLICY_ENABLED` và `V4_AUTO_CANCEL_48H_ENABLED` giữ `false` mặc định, sẵn sàng bàn giao cho **Prompt 03 (Chuyển lớp & Hoàn tiền 48 giờ)**.
