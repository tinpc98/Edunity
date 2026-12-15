# 03 — THAY ĐỔI CƠ SỞ DỮ LIỆU, PREFLIGHT & API CONTRACT (PROMPT 02)

---

## 1. Thay đổi Schema & Tương thích dữ liệu ([BackEnd/src/models/Class.js](file:///d:/D%E1%BB%B1%20%C3%81n/Edunity/BackEnd/src/models/Class.js))

Không tạo model mới và không drop index/collection cũ trong Prompt 02 (tuân thủ `schemaInventory` + giữ an toàn dữ liệu vận hành):

- Thêm trường trên `Class`:
  - `enrollmentPolicyVersion`: `String`, `enum: ["V3", "V4"]`, `default: "V3"`.
- Bổ sung validator ở cấp document Mongoose (`pre-save`/field `validate`) chỉ khi `enrollmentPolicyVersion === "V4" && !isDemo`:
  - `capacity`: bắt buộc trong `[5, 20]` (`PAID`) hoặc `[5, 35]` (`FREE`).
  - `minimumEnrollment`: bắt buộc đúng bằng `5`.
- Thêm trường tùy chọn trong `approvedEnrollmentPolicy`:
  - `policyVersion`: `String`, `enum: ["V3", "V4"]`.

---

## 2. Script Preflight / Migration không phá hủy ([BackEnd/scripts/v4EnrollmentPreflight.js](file:///d:/D%E1%BB%B1%20%C3%81n/Edunity/BackEnd/scripts/v4EnrollmentPreflight.js))

- **Idempotent & mặc định `--dry-run`:** Không chạy lên DB vận hành; chỉ khi truyền cờ CLI `--apply-backfill-v3` mới thực hiện backfill an toàn đặt `enrollmentPolicyVersion = "V3"` cho các document cũ thiếu trường này, tuyệt đối không đổi học phí, sức chứa, sĩ số tối thiểu hay trạng thái lớp.
- Báo cáo kiểm tra gồm: `demoClasses`, `missingPolicyVersionField`, `v3ProtectedClasses`, `v4Classes`, `editableDraftsCompatibleWithV4`, `editableDraftsRequiringTeacherUpdateBeforeSubmit`, `v4OpenUnderfilledPastCutoff`, `v3OpenBelowMinimum`.

---

## 3. Thay đổi và Bổ sung API Endpoints

| Method & Endpoint | Phân quyền | Thay đổi / Nghiệp vụ chính | Mã lỗi chính |
|---|---|---|---|
| `GET /api/teacher/classes/enrollment-policy` *(Mới)* | `TEACHER` | Trả về cấu hình chính sách hiệu lực (`policyVersion`, `v4PolicyEnabled`, `v4AutoCancelEnabled`, `cutoffHours`, `holdMinutes`, giới hạn `PAID` `5..20` và `FREE` `5..35`, `minimumEnrollment`) cho form tạo/sửa lớp. | `401`, `403` |
| `POST /api/teacher/classes` *(Cập nhật)* | `TEACHER` (đã verified + contract) | Khi `V4_ENROLLMENT_POLICY_ENABLED=true`: gán `V4`, khóa `minimumEnrollment = 5`, kiểm tra `5..20`/`5..35`; chặn spoofing `isDemo`/`enrollmentPolicyVersion`. | `400 V4_MINIMUM_LOCKED`, `400 V4_CAPACITY_OUT_OF_RANGE`, `403 FORBIDDEN` |
| `PATCH /api/teacher/classes/:id` *(Cập nhật)* | `TEACHER` (owner) | Kiểm tra `V4` khi đổi `classType` (`FREE -> PAID` khi `capacity > 20`), khóa `minimumEnrollment = 5`, chặn spoofing; không sửa ngầm nháp cũ nếu GV chưa chạm vào trường sĩ số. | `400 V4_MINIMUM_LOCKED`, `400 V4_CAPACITY_OUT_OF_RANGE`, `403`, `409 CLASS_NOT_EDITABLE` |
| `POST /api/teacher/classes/:id/submit` & `GET /readiness` *(Cập nhật)* | `TEACHER` (owner) / `ADMIN` | Chạy `evaluateClass` thêm bước `CLASS_ENROLLMENT_POLICY` khi `shouldEnforceV4OnClass(cls)` -> buộc `DRAFT`/`NEED_CHANGES` đạt chuẩn `V4` trước khi nộp duyệt; giữ nguyên lớp `V3` đã nộp (`PENDING_APPROVAL`). | `400 CLASS_CHECK_FAILED` (`V4_*`) |
| `POST /api/teacher/classes/:id/enrollment-plan` *(Cập nhật)* | `TEACHER` (owner; + `teacher.schedule` nếu `RESCHEDULE`) | Với lớp `V4`: chặn `CONTINUE` (`409 V4_FORCE_CONTINUE_DISABLED`); chặn `CANCEL` qua cổng `V4_AUTO_CANCEL_48H_ENABLED` (`409 V4_AUTO_CANCEL_DISABLED` / `409 V4_TRANSFER_WORKFLOW_REQUIRED`); chặn `RESCHEDULE` sau hạn chốt. | `409 V4_FORCE_CONTINUE_DISABLED`, `409 V4_AUTO_CANCEL_DISABLED`, `409 CLASS_ENROLLMENT_PLAN_UNAVAILABLE` |
| `POST /api/classes/:classId/enrollments` *(Cập nhật)* | `STUDENT` | Cổng an toàn chặn đăng ký vào lớp `V4` nếu `V4_AUTO_CANCEL_48H_ENABLED` chưa bật (`409 V4_ENROLLMENT_NOT_READY`); giữ chỗ `10` phút; giải phóng giữ chỗ quá hạn; `$inc enrolledCount` nguyên tử chống vượt trần đồng thời. | `409 V4_ENROLLMENT_NOT_READY`, `409 CLASS_FULL`, `409 DUPLICATE_ENROLLMENT`, `400 ENROLLMENT_CLOSED` |
| `GET /api/classes/:classId/availability`, `GET /api/classes`, `GET /api/classes/:id`, `GET /api/classes/recommended`, `GET /api/courses/:id/classes` *(Cập nhật)* | Public | Tính bằng aggregation một lượt (`getBatchSeatMetrics`) trả đủ `confirmedCount`, `reservedCount`, `occupiedCount`, `availableCount`, `minimumEnrollment`, `missingToMinimum`, `isReadyToStart`, `isFull`, `enrollmentOpen`, `enrollmentState`, `v4EnrollmentBlocked`. | `404 CLASS_NOT_FOUND` |
| `GET /api/admin/classes/enrollment-monitoring` *(Mới)* | `ADMIN` | Trả về `items`, `summary` (`totalOpen`, `readyToStartCount`, `underfilledCount`, `closingSoonCount`, `fullCount`, `atRiskCount`, `cancelledLowEnrollmentCount`, `v4OpenCount`, `v4UnderfilledPastCutoffCount`) và `teachers`; hỗ trợ lọc `search`, `classType`, `status`, `seatStatus`, `teacherId`, `deadlineWindow`, `enrollmentEndFrom/To`, `filter`. | `403 FORBIDDEN`, `400 VALIDATION_ERROR` |
