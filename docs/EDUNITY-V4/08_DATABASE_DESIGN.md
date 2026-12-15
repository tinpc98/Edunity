# 08 — THIẾT KẾ CƠ SỞ DỮ LIỆU EDUNITY V4 (DATABASE DESIGN)

> **Lưu ý Prompt 01:** Chỉ đặc tả thiết kế; **tuyệt đối không** tạo file model thật, không sửa collection vận hành và không chạy migration trong giai đoạn này.

---

## 1. Tổng quan chiến lược dữ liệu

Từ kết quả khảo sát **75 model Mongoose** hiện tại (`BackEnd/src/models/index.js`) + 1 model inline (`VerificationOrgSequence`) và đối chiếu lịch sử gỡ LMS cũ (`docs/audits/chau-remove-lms/`):
- **Không khôi phục model thừa:** Không tạo `LearningResource` (tận dụng `Session.contents` + `storageService`), không tạo `PlacementResult` hoặc AI draft/audit, không tạo bảng `Grade` tách rời dễ gây lệch với bài làm gốc.
- **Mở rộng có kiểm soát `7` model hiện có:** `Class`, `Enrollment`, `FamilyInvite`, `FamilyLink`, `Session`, `TeacherEarning`, `RolePermission`.
- **Đề xuất mới `10` model V4:**
  1. `EnrollmentTransferRequest` (Nhóm 2 — giao dịch chuyển lớp & khóa đồng thời)
  2. `Assignment` (Nhóm 5 — bài tập về nhà)
  3. `AssignmentSubmission` (Nhóm 5 — bài nộp có phiên bản & kết quả chấm)
  4. `Assessment` (Nhóm 6 — đề kiểm tra trực tuyến)
  5. `AssessmentQuestion` (Nhóm 6 — câu hỏi & đáp án tách bảo mật `select: false`)
  6. `AssessmentAttempt` (Nhóm 6 — lượt làm bài kiểm soát thời gian server)
  7. `SessionEvaluation` (Nhóm 7 — đánh giá bắt buộc từng buổi học, tách khỏi `Review`)
  8. `GradebookConfig` (Nhóm 8 — cấu hình trọng số bảng điểm lớp)
  9. `GradeHistory` (Nhóm 5/6/8 — lịch sử kiểm toán bất biến mọi thay đổi điểm/trọng số)
  10. `StudentProgressReview` (Nhóm 8/9 — nhận xét định kỳ & tổng kết khóa học)

---

## 2. Sơ đồ quan hệ thực thể tổng thể (ERD)

```mermaid
erDiagram
    User ||--o{ Class : "teaches"
    User ||--o{ Enrollment : "enrolls"
    User ||--o{ FamilyInvite : "creates_or_claims"
    User ||--o{ FamilyLink : "parent_or_student"
    Course ||--o{ SyllabusVersion : "has_versions"
    SyllabusVersion ||--o{ CurriculumUnit : "contains_units"
    Course ||--o{ Class : "instantiates"
    SyllabusVersion ||--o{ Class : "snapshot_v4"

    Class ||--o{ Session : "schedules"
    CurriculumUnit ||--o{ Session : "maps_unit"
    Class ||--o{ Enrollment : "accepts"
    Enrollment ||--o| Payment : "paid_via"
    Enrollment ||--o{ ScholarshipUsage : "funded_by"
    Enrollment ||--o| TeacherEarning : "generates"
    Enrollment ||--o| RefundCase : "refunded_by"
    Enrollment ||--o{ EnrollmentTransferRequest : "source_or_target"

    Session ||--o{ SessionAttendance : "tracks"
    Session ||--o{ SessionEvaluation : "evaluates"
    Enrollment ||--o{ SessionEvaluation : "evaluates_student"

    Class ||--o{ Assignment : "assigns"
    CurriculumUnit ||--o{ Assignment : "targets_unit"
    Session ||--o{ Assignment : "optional_session"
    Assignment ||--o{ AssignmentSubmission : "receives"
    Enrollment ||--o{ AssignmentSubmission : "student_submits"

    Class ||--o{ Assessment : "tests"
    CurriculumUnit ||--o{ Assessment : "tests_unit"
    Session ||--o{ Assessment : "optional_session"
    Assessment ||--o{ AssessmentQuestion : "contains"
    Assessment ||--o{ AssessmentAttempt : "attempted_by"
    Enrollment ||--o{ AssessmentAttempt : "student_attempts"

    Class ||--|| GradebookConfig : "configures_weights"
    Class ||--o{ GradeHistory : "audits_changes"
    Class ||--o{ StudentProgressReview : "summarizes"
    Enrollment ||--o{ StudentProgressReview : "student_summary"
```

---

## 3. Đặc tả mở rộng `7` Model hiện có

### 3.1. `Class` (`BackEnd/src/models/Class.js`)
- **Trường bổ sung:**
  - `enrollmentPolicyVersion`: `String`, enum `["V3", "V4"]`, default `"V3"` (API tạo mới V4 set `"V4"`).
  - `enrollmentCancellation.mode`: `String`, enum `["IMMEDIATE", "CHOICE_WINDOW"]`, default `"IMMEDIATE"`.
  - `enrollmentCancellation.choiceWindowHours`: `Number`, default `48`.
  - `enrollmentCancellation.choiceDeadlineAt`: `Date`, default `null`.
- **Validation mới cho `enrollmentPolicyVersion === "V4"` (không áp cho `isDemo: true`):**
  - `minimumEnrollment === 5` (cố định).
  - Nếu `classType === "PAID"`: `capacity` trong `[5, 20]`.
  - Nếu `classType === "FREE"`: `capacity` trong `[5, 35]`.
- **Tương thích cũ (`OD-01`):** Lớp đang ở `DRAFT` hoặc `NEED_CHANGES` bắt buộc đạt chuẩn V4 trước khi giáo viên bấm nộp duyệt (`submit`). Các lớp cũ đã nộp duyệt (`PENDING_APPROVAL`) hoặc đang hoạt động/đã xong (`OPEN`, `IN_PROGRESS`, `COMPLETED`) giữ nguyên `"V3"`. Lớp demo (`isDemo: true`) xử lý tách biệt hoàn toàn.

### 3.2. `Enrollment` (`BackEnd/src/models/Enrollment.js`)
- **Trường bổ sung:**
  - `cancellationChoiceStatus`: `String`, enum `[null, "PENDING_CHOICE", "TRANSFERRED", "REFUND_SELECTED", "EXPIRED_AUTO_REFUND"]`, default `null`.
  - `cancellationChoiceDeadlineAt`: `Date`, default `null`.
  - `cancellationChosenAt`: `Date`, default `null`.
  - `transferInFromEnrollmentId`: `ObjectId (ref Enrollment)`, default `null`.
  - `transferOutToEnrollmentId`: `ObjectId (ref Enrollment)`, default `null`.
  - `transferRootEnrollmentId`: `ObjectId (ref Enrollment)`, default `null` (trỏ tới đăng ký đầu tiên khởi nguồn dòng tiền để không đếm trùng khi chuyển nhiều lần).
  - `sourcePaymentId`: `ObjectId (ref Payment)`, default `null` (tham chiếu nhanh Payment gốc khi chuyển lớp).
- **Index mới:** `{ cancellationChoiceStatus: 1, cancellationChoiceDeadlineAt: 1 }` (phục vụ cron quét hết hạn 48h không full scan).
- **Tương thích cũ (`OD-02`):** Tài liệu cũ có `cancellationChoiceStatus: null`, toàn bộ index `{ studentId: 1, classId: 1 }` (`PENDING_PAYMENT|CONFIRMED|COMPLETED`) giữ nguyên. Khi lớp hủy thiếu sĩ số, `Enrollment` tách rạch ròi `enrollmentStatus: "CANCELLED"` (đóng quyền tham gia lớp) và `cancellationChoiceStatus: "PENDING_CHOICE"` (mở chọn 48h cố định, không gia hạn), đồng thời tách trạng thái chọn hoàn tiền (`REFUND_SELECTED` / `EXPIRED_AUTO_REFUND`) khỏi trạng thái hoàn tiền thực tế trên `RefundCase.status`. Khi `TRANSFERRED`, `Enrollment` mới ở lớp đích là `CONFIRMED` nên không đụng partial unique index.

### 3.3. `FamilyInvite` (`BackEnd/src/models/FamilyInvite.js`)
- **Trường bổ sung:**
  - `initiatorRole`: `String`, enum `["PARENT", "STUDENT"]`, required, default `"PARENT"`.
  - `studentId`: `ObjectId (ref User)`, default `null` (bắt buộc khi `initiatorRole === "STUDENT"`).
  - `revokedAt`: `Date`, default `null` (học sinh thu hồi mã mời chủ động).
  - `revokedBy`: `ObjectId (ref User)`, default `null`.
  - `expiresAt` tiếp tục 10 phút; `parentId` thành optional (`required: false` khi `initiatorRole === "STUDENT"`).
- **Index bổ sung:** `{ studentId: 1, consumed: 1, revokedAt: 1, expiresAt: 1 }` để truy vấn mã đang hoạt động của học sinh.

### 3.4. `FamilyLink` (`BackEnd/src/models/FamilyLink.js`)
- **Trường bổ sung:**
  - `initiatedByRole`: `String`, enum `["STUDENT_CLAIM", "PARENT_CLAIM"]`, default `"STUDENT_CLAIM"`.
  - `cancelledBy`: `ObjectId (ref User)`, default `null` (ghi nhận phụ huynh tự hủy request `PENDING`).
  - `unlinkedReason`: `String` (`trim, maxlength: 300`), default `null`.
  - `requestExpiresAt`: Hạn 7 ngày tính từ lúc phụ huynh gửi yêu cầu V4. `closedReason` ghi `EXPIRED` hoặc `FLOW_MIGRATED` khi chuyển sang `CANCELLED`. `linkedAt` giữ thời điểm đồng ý khi liên kết được thu hồi.
  - **Index Prompt 04:** `{ studentId: 1, status: 1 }` cho kiểm tra giới hạn theo học sinh và `{ status: 1, requestExpiresAt: 1 }` cho đóng yêu cầu hết hạn. Index `{ payerUserId: 1, createdAt: -1, _id: -1 }` trên `Payment` phục vụ lịch sử thuộc người trả.
- **Giữ nguyên index & `financialVerified`:** Partial unique `{ studentId: 1, parentId: 1 }` (`status ∈ ["PENDING", "LINKED"]`) giữ nguyên; `financialVerified` chỉ dùng cho `parent.refund`, **không** chặn xem học tập.

### 3.5. `Session` (`BackEnd/src/models/Session.js`)

**Triển khai Prompt 05.** `Session.learningDraft` và `Session.publishedLearning` lưu hai ảnh chụp biên tập và công bố, gồm `curriculumUnitId`, tiêu đề, nội dung, chuẩn bị và ôn tập. `learningRevision` kiểm tra cập nhật đồng thời. `Session.contents` lưu tài liệu với cờ nháp cho các tệp mới từ trình soạn nội dung. Các trường ảnh chụp được loại khỏi truy vấn `Session` mặc định.

`CurriculumUnit` bổ sung chương, số buổi dự kiến, mục tiêu có ID và ảnh chụp kỹ năng có `skillId`. `Subject.learningSkills` sở hữu ID kỹ năng tái sử dụng giữa các chuyên đề và khóa cùng môn. Khi nhân bản phiên bản, mục tiêu có sẵn giữ ID. Tài liệu `LearningPath` hiện hành vẫn tổ chức khóa học theo lộ trình.
- **Trường bổ sung:**
  - `curriculumUnitId`: `ObjectId (ref CurriculumUnit)`, default `null`.
  - `curriculumUnitOrder`: `Number`, min `1`, default `null`.
  - `learningObjectivesSnapshot`: `String`, maxlength `1000`, default `""`.
  - `evaluationRequired`: `Boolean`, default `false` (đặt `true` cho lớp V4 và `!isDemo`).
  - `evaluationStats`: `{ eligibleCount: Number, completedCount: Number, absentCount: Number, lastReminderAt: Date }`.
- **Index mới:** `{ status: 1, evaluationRequired: 1, actualEndAt: 1 }` (hỗ trợ job nhắc đánh giá sau 24h).

### 3.6. `TeacherEarning` (`BackEnd/src/models/TeacherEarning.js`)
- **Trường bổ sung:**
  - `transferredFromEnrollmentId`: `ObjectId (ref Enrollment)`, default `null`.
  - `transferredFromEarningId`: `ObjectId (ref TeacherEarning)`, default `null`.
  - `sourcePaymentId`: `ObjectId (ref Payment)`, default `null` (đối soát nguồn tiền gốc khi chuyển lớp).
- **Tương thích:** Unique `enrollmentId` giữ nguyên vì mỗi `Enrollment` tại lớp mới sinh 1 `TeacherEarning` mới, trong khi `TeacherEarning` ở lớp hủy cũ bắt buộc chuyển `CANCELLED` (`reason: "TRANSFERRED_OUT"`).

### 3.7. `RolePermission` (`BackEnd/src/models/RolePermission.js`)
- Mở rộng danh sách `definitions` trong `rolePermissionService.js` thêm các quyền V4:
  - `student.learning` (STUDENT)
  - `parent.learning` (PARENT — mặc định bật `true` trừ khi Admin tắt `false`, tương thích ngược `parent.children`)
  - `teacher.evaluation` (TEACHER)
  - `teacher.gradebook` (TEACHER)
  - `admin.learning` (ADMIN)
  - *(Cập nhật nhãn `student.invite`/`parent.link_request` hoặc giữ tương thích key cũ theo lộ trình ở `10_PERMISSION_MATRIX.md` và `12_MIGRATION_COMPATIBILITY.md`).*

---

## 4. Đặc tả chi tiết `10` Model V4 mới

### Model 1: `EnrollmentTransferRequest` (Nhóm 2 — Chuyển lớp & Chọn hoàn tiền)
- **Mục đích:** Ghi nhận, khóa chống race/trùng thao tác và truy vết đầy đủ yêu cầu chuyển lớp hoặc chọn hoàn tiền trong cửa sổ 48h.
- **Trường dữ liệu:**
  - `studentId` (`ObjectId User`, req), `requestedBy` (`ObjectId User`, req), `requestedByRole` (`["STUDENT", "SYSTEM"]`, req).
  - `sourceClassId` (`ObjectId Class`, req), `sourceEnrollmentId` (`ObjectId Enrollment`, req).
  - `targetClassId` (`ObjectId Class`, default `null`), `targetEnrollmentId` (`ObjectId Enrollment`, default `null`).
  - `transferRootEnrollmentId` (`ObjectId Enrollment`, req).
  - `choiceMode` (`["MANUAL_TRANSFER", "MANUAL_REFUND", "AUTO_TIMEOUT_REFUND"]`, req).
  - `status` (`["INITIATED", "COMPLETED", "FAILED_TARGET_FULL", "CANCELLED"]`, req, default `"INITIATED"`).
  - `idempotencyKey` (`String`, trim, maxlength 128, default `null`).
  - `financialSnapshot`: `{ classType, tuitionAmount: Decimal128, amountPaidViaPayment: Decimal128, amountPaidViaScholarship: Decimal128, sourcePaymentId, sourceScholarshipUsageId }` (req).
  - `failureReason` (`String`, default `""`), `completedAt` (`Date`, default `null`).
- **Timestamps:** `true`.
- **Indexes:**
  - `{ sourceEnrollmentId: 1 }` (**unique**, `partialFilterExpression: { status: "COMPLETED" }`) — đảm bảo **1 nguồn = tối đa 1 kết quả thành công**.
  - `{ studentId: 1, idempotencyKey: 1 }` (**unique**, `partialFilterExpression: { idempotencyKey: { $type: "string" } }`).
  - `{ sourceClassId: 1, createdAt: -1 }`, `{ targetClassId: 1, status: 1 }`.
- **Phân quyền & Audit:** Student tạo cho chính mình; System tạo khi hết 48h; Admin xem toàn bộ; ghi `AuditLog` (`ENROLLMENT_TRANSFERRED` / `ENROLLMENT_CANCELLATION_AUTO_REFUND`).
- **Transaction boundary:** Chạy trọn vẹn trong `mongoose.startSession()` + `withTransaction` cùng cập nhật `Enrollment` cũ, `Class.enrolledCount` mới, `Enrollment` mới, `ScholarshipUsage`, `TeacherEarning`.

---

### Model 2: `Assignment` (Nhóm 5 — Bài tập về nhà)
- **Mục đích:** Định nghĩa bài tập do giáo viên giao trong phạm vi lớp (`classId`).
- **Trường dữ liệu:**
  - `classId` (`ObjectId Class`, req), `courseId` (`ObjectId Course`, req), `teacherId` (`ObjectId User`, req).
  - `curriculumUnitId` (`ObjectId CurriculumUnit`, default `null`), `sessionId` (`ObjectId Session`, default `null`), `originalSessionId` (`ObjectId Session`, default `null`).
  - `title` (`String`, req, trim, maxlength 200), `description` (`String`, req, maxlength 10000), `instructions` (`String`, default `""`, maxlength 5000).
  - `targetSkills` (`[String]`, default `[]`, tối đa 10 tag chuẩn hóa).
  - `attachments`: `[{ storageKey: String, fileName: String, mimeType: String, size: Number }]` (max 5 file, `ASSIGNMENT_ATTACHMENT`).
  - `maxScore` (`Number`, req, default `10`, min `1`, max `1000`).
  - `publishAt` (`Date`, default `null`), `dueAt` (`Date`, req).
  - `allowLateSubmission` (`Boolean`, default `false`), `allowResubmission` (`Boolean`, default `true`), `maxAttempts` (`Number`, default `3`, min `1`, max `10`).
  - `status` (`["DRAFT", "PUBLISHED", "CLOSED", "ARCHIVED"]`, req, default `"DRAFT"`).
  - `publishedAt` (`Date`, default `null`), `closedAt` (`Date`, default `null`), `isDemo` (`Boolean`, default `false`).
  - `isDeleted` + `softDeletePlugin` (`deletedAt`, `deletedBy`, `deleteReason`).
- **Validation:** `dueAt > publishAt` (nếu có `publishAt`); không cho giảm `maxScore` khi đã có bài nộp chấm điểm (`409`).
- **Indexes:** `{ classId: 1, status: 1, dueAt: 1 }`, `{ sessionId: 1, isDeleted: 1 }`, `{ teacherId: 1, status: 1 }`, `{ isDemo: 1, isDeleted: 1 }`.
- **Phân quyền & Lưu trữ:** Teacher quản lý bài lớp mình; Student lớp `CONFIRMED|COMPLETED` xem khi `PUBLISHED|CLOSED` & `now >= publishAt`; Parent xem theo `FamilyLink` `LINKED`. Soft-delete chỉ cho phép khi chưa có bài nộp hoặc chuyển `ARCHIVED`.

---

### Model 3: `AssignmentSubmission` (Nhóm 5 — Nộp bài & Chấm điểm)
- **Mục đích:** Lưu bài làm theo từng phiên bản nộp và trạng thái/kết quả chấm duy nhất cho cặp `(assignmentId, studentId)`.
- **Trường dữ liệu:**
  - `assignmentId` (`ObjectId Assignment`, req), `classId` (`ObjectId Class`, req), `studentId` (`ObjectId User`, req), `enrollmentId` (`ObjectId Enrollment`, req).
  - `workStatus` (`["SUBMITTED", "RESUBMITTED", "RETURNED_FOR_REVISION", "GRADED", "PUBLISHED"]`, req, default `"SUBMITTED"`).
  - `activeVersionNumber` (`Number`, req, min `1`, default `1`).
  - `versions`: `[{ versionNumber: Number, submittedAt: Date, isLate: Boolean, lateMinutes: Number, textContent: String, attachments: [{ storageKey, fileName, mimeType, size }], studentNote: String }]` (max 10 phần tử).
  - `isLateLatest` (`Boolean`, default `false`), `latestSubmittedAt` (`Date`, req).
  - `score` (`Number`, default `null`, min `0`), `maxScoreSnapshot` (`Number`, req).
  - `teacherFeedback` (`String`, default `""`, maxlength `4000`), `returnReason` (`String`, default `""`, maxlength `1000`).
  - `gradedBy` (`ObjectId User`, default `null`), `gradedAt` (`Date`, default `null`), `publishedBy` (`ObjectId User`, default `null`), `publishedAt` (`Date`, default `null`).
  - `version` (`Number`, default `0` — optimistic lock chống chấm/nộp đè nhau), `isDemo` (`Boolean`, default `false`).
- **Indexes:**
  - `{ assignmentId: 1, studentId: 1 }` (**unique**).
  - `{ classId: 1, studentId: 1, workStatus: 1 }`.
  - `{ assignmentId: 1, workStatus: 1, isLateLatest: 1 }`.
- **Audit & Transaction:** Chấm/sửa điểm sau `PUBLISHED` chạy trong transaction kèm `GradeHistory`; HS nộp bài kiểm tra CAS `versions.length < assignment.maxAttempts` & `workStatus !== "PUBLISHED"` (trừ khi trả làm lại `RETURNED_FOR_REVISION`).

---

### Model 4: `Assessment` (Nhóm 6 — Đề kiểm tra trực tuyến)
- **Mục đích:** Quản lý thông tin, khung giờ và chính sách công bố bài kiểm tra trong lớp.
- **Trường dữ liệu:**
  - `classId` (`ObjectId Class`, req), `courseId` (`ObjectId Course`, req), `teacherId` (`ObjectId User`, req).
  - `curriculumUnitId` (`ObjectId CurriculumUnit`, default `null`), `sessionId` (`ObjectId Session`, default `null`), `originalSessionId` (`ObjectId Session`, default `null`).
  - `assessmentType` (`["DIAGNOSTIC_PRE", "MID_SESSION", "POST_SESSION", "UNIT_QUIZ", "FINAL_EXAM"]`, req).
  - `title` (`String`, req, trim, maxlength 200), `instructions` (`String`, default `""`, maxlength 5000).
  - `openAt` (`Date`, req), `closeAt` (`Date`, req), `durationMinutes` (`Number`, req, min `5`, max `180`).
  - `maxAttempts` (`Number`, req, default `1`, min `1`, max `5`).
  - `scoringMethod` (`["HIGHEST", "LATEST"]`, default `"HIGHEST"`).
  - `showResultPolicy` (`["IMMEDIATE_AFTER_SUBMIT", "AFTER_CLOSE", "AFTER_GRADE_PUBLISH"]`, req, default `"AFTER_GRADE_PUBLISH"`).
  - `totalPoints` (`Number`, req, default `0`, min `0` — tổng hợp từ `AssessmentQuestion`).
  - `questionCount` (`Number`, req, default `0`), `hasManualQuestions` (`Boolean`, default `false`).
  - `status` (`["DRAFT", "PUBLISHED", "CLOSED", "ARCHIVED"]`, req, default `"DRAFT"`).
  - `versionNumber` (`Number`, req, default `1`), `lockedForEditAt` (`Date`, default `null`), `resultsPublishedAt` (`Date`, default `null`), `isDemo` (`Boolean`, default `false`).
  - `softDeletePlugin`.
- **Validation:** `closeAt > openAt`; publish yêu cầu `questionCount >= 1` và `totalPoints > 0`; khi `lockedForEditAt !== null` cấm sửa câu hỏi/điểm/thời lượng (`409`).
- **Indexes:** `{ classId: 1, status: 1, openAt: 1 }`, `{ status: 1, closeAt: 1 }`, `{ sessionId: 1 }`.

---

### Model 5: `AssessmentQuestion` (Nhóm 6 — Câu hỏi đề kiểm tra)
- **Mục đích:** Lưu từng câu hỏi và đáp án bảo mật của `Assessment`.
- **Trường dữ liệu:**
  - `assessmentId` (`ObjectId Assessment`, req), `classId` (`ObjectId Class`, req).
  - `order` (`Number`, req, min `1`).
  - `questionType` (`["SINGLE_CHOICE", "TRUE_FALSE", "SHORT_ANSWER"]`, req).
  - `prompt` (`String`, req, trim, maxlength `5000`).
  - `options`: `[{ key: String, text: String }]` (bắt buộc `>= 2` options với `SINGLE_CHOICE`, auto `["TRUE","FALSE"]` với `TRUE_FALSE`, rỗng với `SHORT_ANSWER`).
  - **`correctAnswerKey`**: `String`, **`select: false`** (cấm trả ra query mặc định; `null` với `SHORT_ANSWER`).
  - `sampleAnswerGuide`: `String`, **`select: false`** (gợi ý chấm cho giáo viên câu `SHORT_ANSWER`).
  - `explanation`: `String`, **`select: false`** (chỉ trả khi được phép xem đáp án).
  - `points` (`Number`, req, min `0.25`, max `100`).
  - `targetSkills` (`[String]`, default `[]`), `gradingMode` (`["AUTO", "MANUAL"]`, req).
  - `softDeletePlugin`.
- **Indexes:** `{ assessmentId: 1, order: 1 }` (**unique**, `partialFilterExpression: { isDeleted: false }`).

---

### Model 6: `AssessmentAttempt` (Nhóm 6 — Lượt làm bài & Kết quả)
- **Mục đích:** Quản lý lượt làm bài thi theo thời gian server, lưu nháp auto-save, bản chụp câu hỏi và kết quả chấm tự động + thủ công.
- **Trường dữ liệu:**
  - `assessmentId` (`ObjectId Assessment`, req), `classId` (`ObjectId Class`, req), `studentId` (`ObjectId User`, req), `enrollmentId` (`ObjectId Enrollment`, req).
  - `attemptNumber` (`Number`, req, min `1`).
  - `questionSnapshot`: `[{ questionId: ObjectId, order: Number, questionType: String, prompt: String, options: [{ key, text }], points: Number, targetSkills: [String], gradingMode: String }]` (chụp lúc bắt đầu làm bài, KHÔNG nhúng `correctAnswerKey` để chống rò rỉ kể cả nếu dump object!).
  - `answers`: `[{ questionId: ObjectId, selectedKey: String, textAnswer: String, autoScore: Number, manualScore: Number, teacherComment: String, isCorrect: Boolean, savedAt: Date }]`.
  - `startedAt` (`Date`, req), `serverExpiresAt` (`Date`, req), `submittedAt` (`Date`, default `null`), `autoSubmitted` (`Boolean`, default `false`).
  - `status` (`["IN_PROGRESS", "SUBMITTED", "AUTO_SUBMITTED", "PENDING_MANUAL_GRADE", "GRADED", "PUBLISHED"]`, req, default `"IN_PROGRESS"`).
  - `autoScore` (`Number`, default `0`), `manualScore` (`Number`, default `0`), `totalScore` (`Number`, default `null`), `maxScoreSnapshot` (`Number`, req).
  - `gradedBy` (`ObjectId User`, default `null`), `gradedAt` (`Date`, default `null`), `publishedAt` (`Date`, default `null`).
  - `version` (`Number`, default `0`), `isDemo` (`Boolean`, default `false`).
- **Indexes:**
  - `{ assessmentId: 1, studentId: 1, attemptNumber: 1 }` (**unique**).
  - `{ assessmentId: 1, studentId: 1 }` (**unique**, `partialFilterExpression: { status: "IN_PROGRESS" }`) — **tuyệt đối chống mở 2 lượt `IN_PROGRESS` đồng thời**.
  - `{ status: 1, serverExpiresAt: 1 }` — phục vụ cron auto-submit đúng hạn.
  - `{ classId: 1, studentId: 1, status: 1 }`.
- **Transaction boundary:** Start attempt cập nhật `Assessment.lockedForEditAt` + tạo `AssessmentAttempt` trong `withTransaction`; submit kiểm tra CAS `status: "IN_PROGRESS"` để tránh double-submit/auto-submit race.

---

### Model 7: `SessionEvaluation` (Nhóm 7 — Đánh giá bắt buộc sau từng buổi học)
- **Mục đích:** Lưu nhận xét chuyên môn bắt buộc của giáo viên cho từng học sinh sau mỗi buổi học kết thúc (tách rời hoàn toàn khỏi bảng `Review`).
- **Trường dữ liệu:**
  - `sessionId` (`ObjectId Session`, req), `classId` (`ObjectId Class`, req), `teacherId` (`ObjectId User`, req).
  - `studentId` (`ObjectId User`, req), `enrollmentId` (`ObjectId Enrollment`, req), `curriculumUnitId` (`ObjectId CurriculumUnit`, default `null`).
  - `attendanceStatusSnapshot` (`["PRESENT", "LATE", "ABSENT", "EXCUSED", "NOT_EVALUATED"]`, req).
  - `status` (`["PENDING", "DRAFT", "PUBLISHED", "NOT_EVALUATED_ABSENT", "EXCUSED_TRANSFER_OUT"]`, req).
  - `masteryLevel` (`[null, "GOOD", "ACHIEVED", "PARTIAL", "NOT_ACHIEVED"]`, default `null`).
  - `skillsAchieved` (`[String]`, default `[]`), `improvementAreas` (`[String]`, default `[]`).
  - `personalComment` (`String`, default `""`, maxlength `2000`), `nextPracticeContent` (`String`, default `""`, maxlength `1000`).
  - `draftSavedAt` (`Date`, default `null`), `publishedAt` (`Date`, default `null`), `publishedBy` (`ObjectId User`, default `null`).
  - `editHistory`: `[{ editedBy: ObjectId, editedAt: Date, reason: String, previousMasteryLevel: String, previousComment: String }]`.
  - `isDemo` (`Boolean`, default `false`).
- **Indexes:**
  - `{ sessionId: 1, studentId: 1 }` (**unique**).
  - `{ classId: 1, studentId: 1, status: 1 }`.
  - `{ teacherId: 1, status: 1, sessionId: 1 }`.
- **Validation:** Nếu `status === "PUBLISHED"` và `attendanceStatusSnapshot ∈ ["PRESENT", "LATE"]`, bắt buộc `masteryLevel !== null`. Nếu `attendanceStatusSnapshot ∈ ["ABSENT", "EXCUSED"]`, bắt buộc `status === "NOT_EVALUATED_ABSENT"` và `masteryLevel === null`.

---

### Model 8: `GradebookConfig` (Nhóm 8 — Cấu hình bảng điểm lớp)
- **Mục đích:** Quản lý trọng số và quy tắc làm tròn cho từng lớp.
- **Trường dữ liệu:**
  - `classId` (`ObjectId Class`, req, unique), `teacherId` (`ObjectId User`, req).
  - `assignmentWeight` (`Number`, req, default `40`, min `0`, max `100`).
  - `testWeight` (`Number`, req, default `60`, min `0`, max `100`).
  - `attendanceWeight` (`Number`, req, default `0`, exact `0` ở V4 — chuyên cần tách riêng).
  - `scaleMax` (`Number`, req, default `10`), `roundingDecimals` (`Number`, default `2`, min `1`, max `2`).
  - `missingPolicy` (`["EXCLUDE_WITH_FLAG", "ZERO_AFTER_DEADLINE"]`, default `"EXCLUDE_WITH_FLAG"`).
  - `multipleAttemptPolicy` (`["HIGHEST", "LATEST"]`, default `"HIGHEST"`).
  - `postFinalizeEditWindowDays` (`Number`, default `7` — cửa sổ giáo viên tự sửa điểm sau công bố tổng kết).
  - `editUnlockUntil` (`Date`, default `null` — mốc hết hạn tạm thời do Admin mở quyền chỉnh sửa sau 7 ngày, không bao giờ cấp quyền Admin sửa trực tiếp).
  - `editUnlockReason` (`String`, trim, maxlength `500`, default `""`), `editUnlockedBy` (`ObjectId User`, default `null`).
  - `isFinalized` (`Boolean`, default `false`), `finalizedAt` (`Date`, default `null`), `finalizedBy` (`ObjectId User`, default `null`).
  - `version` (`Number`, default `1`), `updatedBy` (`ObjectId User`).
- **Validation (`pre("validate")`):** `assignmentWeight + testWeight === 100` và `attendanceWeight === 0`. Chính sách `ZERO_AFTER_DEADLINE` (nếu bật) không được phép kích hoạt hồi tố cho bài đã công bố/qua hạn (`GradeHistory` & `AuditLog`).
- **Indexes:** `{ classId: 1 }` (**unique**).

---

### Model 9: `GradeHistory` (Nhóm 5, 6, 8 — Lịch sử sửa điểm & trọng số)
- **Mục đích:** Nhật ký append-only kiểm toán mọi lần chấm, sửa điểm sau công bố hoặc thay đổi trọng số bảng điểm.
- **Trường dữ liệu:**
  - `classId` (`ObjectId Class`, req), `studentId` (`ObjectId User`, default `null` — `null` khi sửa `GRADEBOOK_CONFIG`).
  - `entityType` (`["ASSIGNMENT_SUBMISSION", "ASSESSMENT_ATTEMPT", "GRADEBOOK_CONFIG", "PROGRESS_REVIEW"]`, req).
  - `entityId` (`ObjectId`, req).
  - `action` (`["INITIAL_PUBLISH", "SCORE_UPDATED", "WEIGHT_CHANGED", "FINAL_SUMMARY_ADJUSTED", "ADMIN_EDIT_UNLOCKED"]`, req).
  - `actorId` (`ObjectId User`, req), `actorRole` (`["TEACHER", "ADMIN"]`, req).
  - `previousValue` (`Mixed`, req), `newValue` (`Mixed`, req), `reason` (`String`, trim, maxlength `500`, default `""`).
- **Timestamps:** `{ createdAt: true, updatedAt: false }` (bất biến như `Transaction.js`).
- **Indexes:** `{ classId: 1, createdAt: -1 }`, `{ classId: 1, studentId: 1, createdAt: -1 }`, `{ entityType: 1, entityId: 1, createdAt: -1 }`.

---

### Model 10: `StudentProgressReview` (Nhóm 8 & 9 — Nhận xét định kỳ & Tổng kết khóa)
- **Mục đích:** Lưu nhận xét định kỳ và bản chốt tổng kết khóa học của từng học sinh trong lớp.
- **Trường dữ liệu:**
  - `classId` (`ObjectId Class`, req), `studentId` (`ObjectId User`, req), `enrollmentId` (`ObjectId Enrollment`, req), `teacherId` (`ObjectId User`, req).
  - `reviewType` (`["PERIODIC", "FINAL_SUMMARY"]`, req).
  - `periodLabel` (`String`, trim, maxlength `100`), `periodStart` (`Date`), `periodEnd` (`Date`).
  - `status` (`["DRAFT", "PUBLISHED", "REVISED"]`, req, default `"DRAFT"`).
  - `metricsSnapshot`: `{ assignmentAverage10: Number, testAverage10: Number, finalScore10: Number, completedAssignments: Number, totalAssignments: Number, completedAssessments: Number, totalAssessments: Number, attendanceRate: Number, weightsSnapshot: { assignmentWeight: Number, testWeight: Number } }`.
  - `teacherComment` (`String`, req, maxlength `3000`), `strengths` (`[String]`), `areasToImprove` (`[String]`), `practicePlan` (`String`, maxlength `1500`).
  - `needsSupportFlag` (`Boolean`, default `false`), `needsSupportReasons` (`[String]`, default `[]`).
  - `publishedAt` (`Date`, default `null`), `isFinalized` (`Boolean`, default `false`), `finalizedAt` (`Date`, default `null`).
  - `isDemo` (`Boolean`, default `false`).
- **Indexes:**
  - `{ classId: 1, studentId: 1 }` (**unique**, `partialFilterExpression: { reviewType: "FINAL_SUMMARY" }`) — mỗi học sinh tối đa 1 bản Tổng kết khóa cho 1 lớp.
  - `{ classId: 1, studentId: 1, reviewType: 1, createdAt: -1 }`.
  - `{ studentId: 1, status: 1, publishedAt: -1 }`.

---

## 5. Chính sách lưu trữ, Xóa & Bảo toàn giao dịch

| Nhóm dữ liệu | Cơ chế xóa | Thời hạn lưu trữ & Toàn vẹn |
|---|---|---|
| `Assignment`, `Assessment`, `AssessmentQuestion` | Soft delete (`softDeletePlugin`) khi chưa có bài nộp/lượt làm; khi đã có bài làm chỉ cho `ARCHIVED` | Giữ trọn lịch sử học tập & điểm của học sinh kể cả khi giáo viên ngừng sử dụng |
| `AssignmentSubmission`, `AssessmentAttempt`, `SessionEvaluation` | **Cấm xóa cứng** | Bảo toàn chứng cứ chuyên môn, tái lập bảng điểm và đối soát phụ huynh |
| `GradeHistory`, `EnrollmentTransferRequest` | **Append-only / Không xóa** | Kiểm toán vĩnh viễn giống `Transaction` và `AuditLog` |
| File bài tập & bài nộp (`storageService`) | Private storage cục bộ (`uploads/private/...`) | Phát Signed URL TTL `300s`; `FAMILY_REFUND_IDENTITY` vẫn giữ luật cấm signed URL |
