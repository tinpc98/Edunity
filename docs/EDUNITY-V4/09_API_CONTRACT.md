# 09 — ĐẶC TẢ API & ĐIỀU KIỆN NGHIỆP VỤ (API CONTRACT)

Tài liệu thiết kế đầy đủ **66 endpoint mới** và **11 endpoint hiện có cần mở rộng/điều chỉnh** (= **77 điểm tích hợp API**) cho 9 nhóm nghiệp vụ Edunity V4, tuân thủ chuẩn response envelope `{ success, data, meta }` và error envelope `{ success: false, error, message }` của BackEnd hiện tại (`BackEnd/src/app.js`, `BackEnd/src/utils/http.js`).

---

## 1. Bảng tổng hợp số lượng API theo nhóm

| Nhóm nghiệp vụ | Số API mới | Số API hiện có cập nhật | Ghi chú kiến trúc |
|---|---|---|---|
| **Nhóm 1: Sĩ số & Tuyển sinh V4** | 1 | 4 | Gắn `enrollmentPolicyVersion`, min 5 / max 20–35 |
| **Nhóm 2: Chuyển lớp & Hoàn tiền 48h** | 5 | 0 | Atomic transfer, chống trùng PayOS/hoàn tiền |
| **Nhóm 3: Đảo chiều Liên kết Gia đình** | 8 | 2 | Sinh QR từ HS, PH preview masked & request, max 2 PH mới, Admin tranh chấp |
| **Nhóm 4: Đề cương & Nền tảng LMS** | 3 | 2 | Nối `CurriculumUnit`, `LearningPath`, `MAKEUP` sync |
| **Nhóm 5: Bài tập về nhà & Chấm bài** | 11 | 0 | Versioning bài nộp, nháp/công bố, signed URL |
| **Nhóm 6: Kiểm tra trực tuyến** | 17 | 0 | Đếm giờ server, auto-save, chống lộ đáp án |
| **Nhóm 7: Đánh giá sau từng buổi học** | 7 | 0 | Grid đánh giá nhanh toàn lớp, nhắc 24h |
| **Nhóm 8: Bảng điểm & Tổng kết** | 9 | 0 | Thang 10, trọng số 40/60, Excel export, `GradeHistory`, Admin unlock >7d |
| **Nhóm 9: Tiến độ đa môn & Phân quyền** | 5 | 3 | `childProgress` mở rộng, tài chính tách biệt, `RolePermission` |
| **Tổng cộng** | **66** | **11** | **77 điểm tích hợp API** |

---

## 2. Đặc tả chi tiết API theo từng nhóm

### Nhóm 1 — Quản lý Sĩ số & Tuyển sinh V4 (4 cập nhật + 1 mới)

| Method & Endpoint | Vai trò / Permission | Request chính | Response chính | Điều kiện nghiệp vụ, Sở hữu & Concurrency | Error Codes chính |
|---|---|---|---|---|---|
| `POST /api/teacher/classes` *(Cập nhật)* | `TEACHER` (đã verified + contract) | `{ courseId, className, classType, capacity, minimumEnrollment?, schedule, startDate, endDate, price }` | `Class` kèm `enrollmentPolicyVersion: "V4"` | Gán `minimumEnrollment = 5`, `capacity ∈ [5, 20]` (`PAID`) hoặc `[5, 35]` (`FREE`). Loại trừ `isDemo`. | `VALIDATION_ERROR`, `V4_CAPACITY_OUT_OF_RANGE`, `V4_MINIMUM_LOCKED` (400) |
| `PATCH /api/teacher/classes/:id` *(Cập nhật)* | `TEACHER` (owner) | `{ capacity?, classType?, ... }` | `Class` | Lớp `DRAFT`/`NEED_CHANGES` phải nâng chuẩn V4 (`5..20`/`5..35`, `min=5`) trước khi `submit`; lớp cũ đã nộp/đang chạy giữ V3; lớp `OPEN`+ khóa sửa. | `FORBIDDEN`, `V4_CAPACITY_OUT_OF_RANGE`, `CLASS_NOT_EDITABLE` (409) |
| `POST /api/teacher/classes/:id/enrollment-plan` *(Cập nhật)* | `TEACHER` (owner; `teacher.schedule` nếu `RESCHEDULE`) | `{ action: "RESCHEDULE" | "CANCEL", ... }` | `{ class, enrollmentPlan }` | Với lớp `V4`, **từ chối `action === "CONTINUE"`** (`409 V4_FORCE_CONTINUE_DISABLED`). Lớp `V3` giữ nguyên. | `FORBIDDEN`, `V4_FORCE_CONTINUE_DISABLED` (409), `RESCHEDULE_LIMIT_REACHED` |
| `POST /api/classes/:classId/enrollments` *(Cập nhật)* | `STUDENT` | `{ scheduleVersion }` | `{ enrollment, holdExpiresAt }` | Hold 10 phút (`PAID`) hoặc `CONFIRMED` (`FREE`). Atomic `$inc enrolledCount` với `$lt: capacity`, không cho vượt trần khi đồng thời. | `CLASS_FULL` (409), `ENROLLMENT_WINDOW_CLOSED` (409), `DUPLICATE_ENROLLMENT` (409) |
| `GET /api/admin/classes/enrollment-monitoring` *(Mới)* | `ADMIN` | Query `{ filter: "AT_RISK" | "CANCELLED" | "CHOICE_PENDING", page, pageSize }` | `{ items, summary }` | Liệt kê lớp V4 sắp chốt < 24h chưa đủ 5, lớp đã hủy và tỷ lệ lựa chọn 48h. | `FORBIDDEN` (403) |

---

### Nhóm 2 — Chuyển lớp & Hoàn tiền khi hủy lớp (5 mới)

| Method & Endpoint | Vai trò / Permission | Request chính | Response chính | Điều kiện nghiệp vụ, Sở hữu & Concurrency | Error Codes chính |
|---|---|---|---|---|---|
| `GET /api/student/enrollments/:enrollmentId/transfer-options` | `STUDENT` (owner enrollment) | Query `{ sort? }` | `{ sourceEnrollment, cancellationChoiceStatus, refundCaseStatus?, choiceDeadlineAt, eligibleClasses: [...] }` | Chỉ `STUDENT` sở hữu. Backend **kiểm tra trực tiếp `now < cancellationChoiceDeadlineAt`** (cố định 48h, không gia hạn). Lọc lớp cùng `courseId`, **cùng đúng mức học phí** (`price === tuitionAmount`), `OPEN`, còn slot, ưu tiên `confirmedCount >= 5`. | `ENROLLMENT_NOT_FOUND` (404), `CHOICE_WINDOW_EXPIRED` (409), `CHOICE_ALREADY_FINALIZED` (409) |
| `POST /api/student/enrollments/:enrollmentId/transfer` | `STUDENT` (owner) | `{ targetClassId, scheduleVersion }` + Header `Idempotency-Key` | `{ sourceEnrollment, targetEnrollment, transferRequest }` | Chỉ `STUDENT` (`OD-03`). Backend check trực tiếp `now < deadline` (`OD-04`). `withTransaction`: CAS `PENDING_CHOICE -> TRANSFERRED`, atomic `targetClass` (`enrolledCount < capacity`), verify `price === tuitionAmount` (không thu thêm/hoàn chênh lệch), bảo toàn `payerUserId` gốc & học bổng, `TeacherEarning` cũ `CANCELLED`. | `CHOICE_ALREADY_FINALIZED` (409), `CHOICE_WINDOW_EXPIRED` (409), `TARGET_CLASS_FULL` (409), `TARGET_CLASS_UNAVAILABLE` (409), `PRICE_MISMATCH` (409), `SCHOLARSHIP_OUT_OF_SCOPE` (409) |
| `POST /api/student/enrollments/:enrollmentId/cancellation-refund` | `STUDENT` (owner) | `{ reasonNote? }` + Header `Idempotency-Key` | `{ enrollment, cancellationChoiceStatus: "REFUND_SELECTED", refundCase, restoredScholarship }` | Chỉ `STUDENT`, check trực tiếp `now < deadline`. Transaction: CAS `PENDING_CHOICE -> REFUND_SELECTED`, tách trạng thái chọn hoàn với `refundCase.status`, gọi `restoreConsumedScholarship` & `queueClassCancellationRefund` (bỏ qua `WAITING_PARENT`, giữ `payerUserId`/`recipientUserId` gốc), `TeacherEarning` `CANCELLED`. | `CHOICE_ALREADY_FINALIZED` (409), `CHOICE_WINDOW_EXPIRED` (409) |
| `GET /api/parent/children/:studentId/cancellation-choices` | `PARENT` (`parent.children`) | Params `{ studentId }` | `{ items: [{ enrollmentId, sourceClass, cancellationChoiceStatus, refundStatus, deadlineAt, refundCaseId }] }` | `assertLinkedChild` (`LINKED`). Chỉ đọc & nhận thông báo, phân biệt chọn hoàn vs trạng thái hoàn tiền thực tế, không tự xác nhận chuyển lớp thay HS. | `NOT_FOUND` (404), `FORBIDDEN` (403) |
| `GET /api/admin/enrollment-transfers` | `ADMIN` (`admin.refund` or `admin.schedule`) | Query `{ status, sourceClassId, page }` | `{ items, total }` | Giám sát ca chuyển lớp, thất bại do đầy chỗ và tự động hoàn tiền sau 48h. | `FORBIDDEN` (403) |

---

### Nhóm 3 — Đảo chiều Liên kết Phụ huynh & Học sinh (8 mới + 2 cập nhật)

| Method & Endpoint | Vai trò / Permission | Request chính | Response chính | Điều kiện nghiệp vụ, Sở hữu & Concurrency | Error Codes chính |
|---|---|---|---|---|---|
| `POST /api/student/family/invites` *(Mới)* | `STUDENT` (`student.link`) | `{}` | `{ inviteId, code, qrToken, expiresAt }` | Sinh mã 6 số + token 24 bytes (hạn 10p), HMAC hash lưu `FamilyInvite` (`initiatorRole: "STUDENT"`), vô hiệu hóa mã chưa dùng cũ của chính HS. QR chỉ mang `qrToken`, zero PII. | `FORBIDDEN` (403), `FAMILY_INVITE_CREATE_CONFLICT` (409) |
| `GET /api/student/family/invites` *(Mới)* | `STUDENT` (`student.link`) | - | `{ activeInvite }` | Trả trạng thái mã còn hạn của bản thân (ẩn digest, chỉ báo còn hiệu lực/hạn). | `FORBIDDEN` (403) |
| `DELETE /api/student/family/invites/:id` *(Mới)* | `STUDENT` (owner) | - | `{ revoked: true }` | Đánh dấu `revokedAt = now` với mã thuộc chính HS đó. | `NOT_FOUND` (404) |
| `POST /api/parent/family/invite/preview` *(Mới)* | `PARENT` (`parent.invite` / `parent.children`) | `{ code }` hoặc `{ token }` (XOR) | `{ studentPreview: { fullNameMasked, emailMasked, gradeLevel, avatarUrl }, expiresAt }` | Kiểm tra `FamilyInviteAttempt` (`parentId`, max 10 lần/10p -> `429`), check `initiatorRole === "STUDENT"`, `!consumed`, `!revokedAt`, `expiresAt > now`. Che PII học sinh bằng `utils/pii`. | `FAMILY_INVITE_RATE_LIMIT` (429), `FAMILY_INVITE_UNAVAILABLE` (404) |
| `POST /api/parent/family/requests` *(Mới)* | `PARENT` (`parent.invite`) | `{ code }` hoặc `{ token }`, `{ relationshipHint? }` | `{ link }` (`status: "PENDING"`) | Transaction: atomically claim `FamilyInvite` (`consumed: true`), kiểm tra chưa tồn tại `FamilyLink` `PENDING|LINKED`, kiểm tra HS chưa đạt trần `2` phụ huynh `LINKED` (cho liên kết mới), tạo `FamilyLink` (`initiatedByRole: "PARENT_CLAIM"`), gửi `Notification` cho HS. | `FAMILY_LINK_CONFLICT` (409), `FAMILY_PARENT_LIMIT_REACHED` (409), `FAMILY_INVITE_UNAVAILABLE` (404) |
| `DELETE /api/parent/family/requests/:id` *(Mới)* | `PARENT` (owner) | - | `{ status: "CANCELLED" }` | Chỉ cho phép hủy khi `link.parentId === req.user.id` và `status === "PENDING"`. | `NOT_FOUND` (404), `FAMILY_LINK_CONFLICT` (409) |
| `POST /api/student/family/requests/:id/respond` *(Mới)* | `STUDENT` (owner) | `{ decision: "LINKED" | "DECLINED" }` | `{ link }` | Kiểm tra `link.studentId === req.user.id`, `status === "PENDING"`, `PARENT` active. Nếu `LINKED`: kiểm tra số `FamilyLink` `LINKED` hiện tại `< 2` (`FAMILY_PARENT_LIMIT_REACHED` 409). CAS cập nhật & thông báo phụ huynh. | `NOT_FOUND` (404), `FAMILY_LINK_CONFLICT` (409), `FAMILY_PARENT_LIMIT_REACHED` (409) |
| `POST /api/admin/family/links/:id/resolve-dispute` *(Mới)* | `ADMIN` (`admin.family`) | `{ action: "REVOKE_LINK" | "RECORD_NOTE", reason }` | `{ link, auditLogId }` | Cơ chế Admin hỗ trợ xử lý tranh chấp hoặc bảo vệ học sinh (`OD-05`). Ghi `AuditLog` + thông báo các bên, không xóa tự động liên kết hợp lệ cũ khi không có tranh chấp. | `NOT_FOUND` (404), `VALIDATION_ERROR` (400) |
| `DELETE /api/student/family/links/:id` *(Cập nhật)* | `STUDENT` (owner) | `{ reason? }` | `{ status: "REMOVED" }` | Không áp đặt rule tuổi (`OD-05`). Chuyển `REMOVED`, reset `financialVerified: false`, gọi `lockStudentRefunds` tách quyền học tập khỏi nghĩa vụ tài chính đang xử lý mà vẫn giữ toàn vẹn snapshot thanh toán/hoàn tiền, ghi `AuditLog`. | `NOT_FOUND` (404), `FAMILY_LINK_CONFLICT` (409) |
| `DELETE /api/parent/family/links/:id` *(Cập nhật)* | `PARENT` (owner) | - | `{ status: "REMOVED" }` | Cắt quyền xem học tập ngay lập tức; giữ nguyên dữ liệu đối soát/ngân hàng lịch sử của giao dịch đã phát sinh. | `FAMILY_LINK_CONFLICT` (409) |

`GET /api/family/flow` trả chế độ hiện tại và thời hạn chuyển tiếp cho STUDENT/PARENT. `GET /api/student/family` và `GET /api/parent/family` tiếp tục dùng để đọc trạng thái liên kết và yêu cầu. `CANCELLED` có `closedReason` để phân biệt hết hạn với hủy chủ động. Preview trả tên và email đã che. Hồ sơ học sinh hiện tại chưa có trường khối lớp đáng tin cậy và ảnh đại diện được giữ trong hồ sơ liên kết.

`GET /api/admin/family/links?status=ALL` hỗ trợ thống kê theo trạng thái và `GET /api/admin/family/links/:id/history` trả lịch sử hỗ trợ, thu hồi qua `admin.family`. `GET /api/parent/payments` trả trang giao dịch học phí đã trả của tài khoản và các hồ sơ hoàn tiền theo `sourcePaymentId`. Học sinh dùng `GET /api/me/payments?page=1&pageSize=10` để xem lịch sử đọc khi luồng V4 được kích hoạt.

---

### Nhóm 4 — Đề cương & Nền tảng LMS (3 mới + 2 cập nhật)

| Method & Endpoint | Vai trò / Permission | Request chính | Response chính | Điều kiện nghiệp vụ, Sở hữu & Concurrency | Error Codes chính |
|---|---|---|---|---|---|
| `GET /api/classes/:id/syllabus` *(Cập nhật)* | Public (OPEN) / `TEACHER` / `STUDENT` / `PARENT` / `ADMIN` | - | `{ source, version, units }` | Mở rộng `syllabusService.getClassSyllabus`: cho phép `PARENT` có `FamilyLink LINKED` + `parent.children`/`parent.learning` xem đề cương lớp con đang học (kể cả khi lớp đã `COMPLETED`/`CANCELLED`). | `CLASS_SYLLABUS_SNAPSHOT_NOT_FOUND` (404), `FORBIDDEN` (403) |
| `PATCH /api/teacher/sessions/:id` *(Cập nhật)* | `TEACHER` (owner) | `{ title?, ..., curriculumUnitId? }` | `Session` | Cho phép gắn/cập nhật `curriculumUnitId` thuộc đúng `SyllabusVersion` của lớp ngay cả khi lịch buổi học đã khóa (`OPEN`/`IN_PROGRESS`) vì không đổi thời gian học. | `CURRICULUM_UNIT_MISMATCH` (400), `FORBIDDEN` (403) |
| `GET /api/classes/:id/curriculum-overview` *(Mới)* | `ADMIN` / `TEACHER` / enrolled `STUDENT` / linked `PARENT` | - | `{ syllabusVersion, units: [{ ...unit, sessions: [{ _id, sessionNumber, status, materialsCount, assignmentsCount, assessmentsCount }] }], unmappedSessions, isDemo }` | Tổng hợp đề cương gắn liền buổi học + tài liệu + số lượng bài tập/kiểm tra theo `classId`, hỗ trợ riêng cờ `isDemo`. | `FORBIDDEN` (403), `NOT_FOUND` (404) |
| `PUT /api/teacher/classes/:id/session-unit-mapping` *(Mới)* | `TEACHER` (owner) | `{ mappings: [{ sessionId, curriculumUnitId }] }` | `{ updatedCount }` | Verify mọi `sessionId` thuộc `classId` và `curriculumUnitId` thuộc `class.syllabusVersionId`. | `VALIDATION_ERROR` (400), `FORBIDDEN` (403) |

Trong Prompt 05, `PATCH /api/teacher/sessions/:id` nhận `{ learning: { revision, title, curriculumUnitId, content, preparation, review, publish } }`. Các patch lịch dùng hợp đồng hiện có. Gắn hàng loạt cập nhật bản nháp và cần công bố để người học thấy thay đổi. `GET /api/sessions/:id/learning-content` trả nội dung theo vai trò cùng kết quả điểm danh đã chốt của học sinh được chọn. `GET /api/sessions/:id/materials/:materialId/download` kiểm tra quyền khi tải. Request phụ huynh dùng `studentId` cho dữ liệu riêng. `PUT /api/admin/classes/:id/syllabus` chỉ điền phiên bản cùng khóa cho lớp thiếu đề cương. `PATCH /api/admin/subjects/:id` nhận `addLearningSkill` để cấp ID kỹ năng trong môn. Đây là API nền trước khi có bài tập, kiểm tra và chấm điểm.
| `GET /api/student/learning-paths` *(Mới)* | `STUDENT` | Query `{ categoryId?, subjectId?, page }` | `{ items: [{ ...path, steps: [{ ...step, enrollmentStatus }] }] }` | Trả lộ trình `PUBLISHED` kèm trạng thái HS đã hoàn thành/đang học các khóa học thành phần. | `FORBIDDEN` (403) |

---

### Nhóm 5 — Bài tập về nhà & Chấm bài (11 mới)

| Method & Endpoint | Vai trò / Permission | Request chính | Response chính | Điều kiện nghiệp vụ, Sở hữu & Concurrency | Error Codes chính |
|---|---|---|---|---|---|
| `GET /api/teacher/classes/:classId/assignments` | `TEACHER` (owner) / `ADMIN` | Query `{ status?, sessionId?, page }` | `{ items, stats }` | Kiểm tra GV sở hữu lớp (hoặc Admin đọc). Kèm đếm `submittedCount`, `pendingGradeCount`, `missingCount`. | `FORBIDDEN` (403) |
| `POST /api/teacher/classes/:classId/assignments` | `TEACHER` (owner) | `{ title, description, curriculumUnitId?, sessionId?, attachments?, targetSkills?, maxScore, publishAt?, dueAt, allowLateSubmission, allowResubmission, maxAttempts?, publishNow? }` | `Assignment` | Verify file `ASSIGNMENT_ATTACHMENT` thuộc `teacherId`, `dueAt > now` (khi công bố), gắn `isDemo = cls.isDemo`. | `VALIDATION_ERROR` (400), `FORBIDDEN` (403) |
| `PATCH /api/teacher/assignments/:assignmentId` | `TEACHER` (owner) | Fields cập nhật | `Assignment` | Nếu đã có bài nộp chấm điểm -> cấm sửa `maxScore`. | `ASSIGNMENT_SCORE_LOCKED` (409), `FORBIDDEN` (403) |
| `POST /api/teacher/assignments/:assignmentId/publish` | `TEACHER` (owner) | `{ action: "PUBLISH" | "CLOSE" | "ARCHIVE" }` | `Assignment` | CAS đổi trạng thái; nếu `PUBLISH`, gửi `Notification` tới HS `CONFIRMED` & phụ huynh liên kết. | `INVALID_ASSIGNMENT_STATUS` (409) |
| `GET /api/teacher/assignments/:assignmentId/submissions` | `TEACHER` (owner) | Query `{ filter: "ALL" | "SUBMITTED" | "NOT_SUBMITTED" | "LATE" | "PENDING_GRADE" | "PUBLISHED" }` | `{ roster: [{ student, submission, displayState }] }` | Ghép toàn bộ roster HS `CONFIRMED|COMPLETED` của lớp với `AssignmentSubmission` để hiển thị đủ người **chưa nộp**. | `FORBIDDEN` (403), `NOT_FOUND` (404) |
| `POST /api/teacher/submissions/:submissionId/grade` | `TEACHER` (owner) | `{ action: "SAVE_DRAFT" | "PUBLISH" | "RETURN_FOR_REVISION", score?, teacherFeedback, returnReason?, reason?, version? }` | `AssignmentSubmission` | Transaction: verify `0 <= score <= maxScoreSnapshot`; kiểm tra optimistic `version`; nếu đã chốt `FINAL_SUMMARY`, kiểm tra đang trong hạn `7 ngày` hoặc trong `editUnlockUntil` do Admin mở (`GRADE_EDIT_WINDOW_EXPIRED` 409). Ghi `GradeHistory`, cập nhật `StudentProgressReview` (nếu có) & thông báo HS + PH; **không** tác động giải ngân doanh thu. | `GRADE_VERSION_CONFLICT` (409), `SCORE_OUT_OF_RANGE` (400), `GRADE_EDIT_WINDOW_EXPIRED` (409) |
| `POST /api/teacher/assignments/:assignmentId/publish-grades` | `TEACHER` (owner) | `{ submissionIds?: [...] }` | `{ publishedCount }` | Công bố hàng loạt các bài đã `GRADED` nháp của bài tập đó, ghi `GradeHistory` & thông báo. | `FORBIDDEN` (403) |
| `GET /api/student/assignments` | `STUDENT` (`student.learning`) | Query `{ classId?, statusFilter?, page }` | `{ items, summary }` | Chỉ lấy từ các lớp HS có `Enrollment` `CONFIRMED|COMPLETED` (trừ lớp hủy), trạng thái `PUBLISHED|CLOSED` & `publishAt <= now`. | `FORBIDDEN` (403) |
| `GET /api/student/classes/:classId/assignments` | `STUDENT` (`student.learning`) | Query `{ page }` | `{ items: [{ assignment, myDisplayState, myScoreIfPublished, isLate }] }` | Verify enrollment hợp lệ tại `classId`. **Không** trả `score` khi `workStatus === "GRADED"` (chưa `PUBLISHED`). | `NOT_ENROLLED` (403) |
| `GET /api/student/assignments/:assignmentId` | `STUDENT` (`student.learning`) | - | `{ assignment, submission (versions, published grade/feedback) }` | Verify enrollment ở `assignment.classId`; ẩn điểm/nhận xét nháp nếu chưa `PUBLISHED`. | `FORBIDDEN` (403), `NOT_FOUND` (404) |
| `POST /api/student/assignments/:assignmentId/submissions` | `STUDENT` (`student.learning`) | `{ textContent, attachments?: [...], studentNote? }` | `AssignmentSubmission` | Verify enrollment `CONFIRMED` tại `classId`, `assignment.status === "PUBLISHED"`, check `dueAt` vs `allowLateSubmission`, check `versions.length < maxAttempts` (trừ trường hợp vừa `RETURNED_FOR_REVISION` theo policy); verify file `SUBMISSION_FILE` thuộc `studentId`; thông báo GV có bài nộp mới. | `ASSIGNMENT_DEADLINE_PASSED` (409), `MAX_ATTEMPTS_REACHED` (409), `FILE_OWNERSHIP_INVALID` (403) |
| `GET /api/parent/children/:studentId/assignments` | `PARENT` (`parent.learning`) | Query `{ classId?, status?, from?, to?, page }` | `{ items }` | `assertLinkedChild` (`LINKED`). Chỉ trả bài tập và điểm/nhận xét **đã `PUBLISHED`**; tuyệt đối không có action nộp thay. | `NOT_FOUND` (404), `FORBIDDEN` (403) |

*(Nhóm 5 gồm 7 API Teacher + 3 API Student [nếu dùng `GET /api/student/assignments?classId=...` lọc chung và riêng từng lớp] + 1 API Parent = **11 endpoint mới**; bảng trên trình bày tách dòng `/student/classes/:classId/assignments` để minh họa URL đầy đủ theo từng ngữ cảnh màn hình.)*

---

### Nhóm 6 — Kiểm tra trực tuyến (17 mới)

| Method & Endpoint | Vai trò / Permission | Request chính | Response chính | Điều kiện nghiệp vụ, Sở hữu & Concurrency | Error Codes chính |
|---|---|---|---|---|---|
| `GET /api/teacher/classes/:classId/assessments` | `TEACHER` (owner) / `ADMIN` | Query `{ type?, status? }` | `{ items }` | Kèm thống kê số lượt làm, số bài chờ chấm tự luận. | `FORBIDDEN` (403) |
| `POST /api/teacher/classes/:classId/assessments` | `TEACHER` (owner) | `{ title, assessmentType, curriculumUnitId?, sessionId?, instructions, openAt, closeAt, durationMinutes, maxAttempts, scoringMethod, showResultPolicy }` | `Assessment` | Validate `openAt < closeAt`, `durationMinutes ∈ [5, 180]`, `maxAttempts` mặc định `1`. | `VALIDATION_ERROR` (400) |
| `PATCH /api/teacher/assessments/:assessmentId` | `TEACHER` (owner) | Fields cấu hình | `Assessment` | Nếu `lockedForEditAt !== null`: chặn sửa `durationMinutes`, `maxAttempts`, `openAt` đã mở (`ASSESSMENT_LOCKED_AFTER_ATTEMPT` 409). | `ASSESSMENT_LOCKED_AFTER_ATTEMPT` (409) |
| `POST /api/teacher/assessments/:assessmentId/questions` | `TEACHER` (owner) | `{ questionType, prompt, options, correctAnswerKey, sampleAnswerGuide?, explanation?, points, targetSkills }` | `AssessmentQuestion` | Chặn nếu `lockedForEditAt !== null`. Validate option keys & `correctAnswerKey` (trừ `SHORT_ANSWER`). Cập nhật `totalPoints`, `questionCount`, `hasManualQuestions`. | `ASSESSMENT_LOCKED_AFTER_ATTEMPT` (409), `VALIDATION_ERROR` (400) |
| `PATCH /api/teacher/assessments/:assessmentId/questions/:questionId` | `TEACHER` (owner) | Fields câu hỏi | `AssessmentQuestion` | Chặn sửa `points`, `correctAnswerKey`, `questionType` nếu `lockedForEditAt !== null`. | `ASSESSMENT_LOCKED_AFTER_ATTEMPT` (409) |
| `DELETE /api/teacher/assessments/:assessmentId/questions/:questionId` | `TEACHER` (owner) | - | `{ deleted: true }` | Chặn nếu `lockedForEditAt !== null` hoặc `status === "PUBLISHED"` (phải về DRAFT khi chưa có lượt làm). | `ASSESSMENT_LOCKED_AFTER_ATTEMPT` (409) |
| `POST /api/teacher/assessments/:assessmentId/publish` | `TEACHER` (owner) | `{ action: "PUBLISH" | "CLOSE" | "CLONE_NEW_VERSION" }` | `Assessment` | `PUBLISH` đòi `questionCount >= 1 && totalPoints > 0`. `CLONE_NEW_VERSION` tạo đề bản mới `versionNumber + 1` ở `DRAFT` để sửa đề sau khi đề cũ đã có thí sinh làm. | `ASSESSMENT_NO_QUESTIONS` (409) |
| `GET /api/teacher/assessments/:assessmentId/attempts` | `TEACHER` (owner) | Query `{ status?, page }` | `{ items, summary }` | Trả toàn bộ lượt làm bài + danh sách học sinh chưa làm bài. | `FORBIDDEN` (403) |
| `POST /api/teacher/attempts/:attemptId/grade` | `TEACHER` (owner) | `{ manualGrades: [{ questionId, score, teacherComment? }], publishNow?: Boolean, reason? }` | `AssessmentAttempt` | Validate từng câu `SHORT_ANSWER` `0 <= score <= question.points`; cộng `totalScore = autoScore + manualScore`; ghi `GradeHistory`. | `SCORE_OUT_OF_RANGE` (400), `ATTEMPT_NOT_SUBMITTED` (409) |
| `POST /api/teacher/assessments/:assessmentId/publish-results` | `TEACHER` (owner) | `{}` | `{ publishedCount }` | Đánh dấu `resultsPublishedAt = now` & chuyển các attempt `GRADED -> PUBLISHED`, gửi thông báo HS & PH. | `ASSESSMENT_HAS_UNGRADED_ESSAYS` (409) |
| `GET /api/student/assessments` | `STUDENT` (`student.learning`) | Query `{ classId?, status?, page }` | `{ items: [{ assessment, myAttemptsCount, inProgressAttemptId, bestScoreIfPublished }] }` | Chỉ thuộc lớp `CONFIRMED|COMPLETED`, trạng thái `PUBLISHED|CLOSED`. **Không** trả câu hỏi/đáp án. | `FORBIDDEN` (403) |
| `GET /api/student/assessments/:assessmentId` | `STUDENT` (`student.learning`) | - | `{ assessment, myAttempts }` | Kiểm tra enrollment ở `classId`. **Không** trả `correctAnswerKey`/`explanation`. | `NOT_ENROLLED` (403), `NOT_FOUND` (404) |
| `POST /api/student/assessments/:assessmentId/attempts` | `STUDENT` (`student.learning`) | Header `Idempotency-Key` | `{ attemptId, status, startedAt, serverExpiresAt, remainingSeconds, questions, savedAnswers }` | Nếu có attempt `IN_PROGRESS` (còn giờ) -> trả lại luôn để **khôi phục**. Nếu hết giờ rồi -> auto-submit attempt cũ trước khi kiểm tra `maxAttempts`. Transaction: set `Assessment.lockedForEditAt ||= now`, chèn `AssessmentAttempt` với `questionSnapshot` **không chứa đáp án**. | `ASSESSMENT_NOT_OPEN` (409), `MAX_ATTEMPTS_REACHED` (409) |
| `POST /api/student/attempts/:attemptId/answers` -> *(giữ nguyên `PUT`)* `PUT /api/student/attempts/:attemptId/answers` | `STUDENT` (`student.learning`, owner) | `{ answers: [{ questionId, selectedKey?, textAnswer? }] }` | `{ savedAt, remainingSeconds }` | Backend kiểm tra trực tiếp `now <= serverExpiresAt + GRACE_NETWORK_MS` và `now <= assessment.closeAt + GRACE_NETWORK_MS`, CAS `status === "IN_PROGRESS"`; chỉ nhận `questionId` có trong `questionSnapshot`. | `ATTEMPT_ALREADY_SUBMITTED` (409), `ATTEMPT_TIME_EXPIRED` (409) |
| `POST /api/student/attempts/:attemptId/submit` | `STUDENT` (`student.learning`, owner) | `{}` + Header `Idempotency-Key` | `{ attemptId, status, submittedAt, autoScore, totalScoreIfAllowed }` | CAS `status === "IN_PROGRESS" -> SUBMITTED | PENDING_MANUAL_GRADE | GRADED` (idempotent nếu đã nộp). Chấm tự động ngay `SINGLE_CHOICE`/`TRUE_FALSE` dựa trên lookup `AssessmentQuestion` server-side. | `NOT_FOUND` (404), `ATTEMPT_TIME_EXPIRED_AUTO_SUBMITTED` |
| `GET /api/student/attempts/:attemptId/result` | `STUDENT` (`student.learning`, owner) | - | `{ attempt, breakdown? (correctAnswerKey & explanation only if allowed) }` | **Guard chống lộ đáp án:** chỉ trả `correctAnswerKey` và `explanation` nếu `showResultPolicy` thỏa điều kiện thực tế (ví dụ `AFTER_CLOSE` bắt buộc `now >= assessment.closeAt` và attempt đã nộp!). | `RESULT_NOT_YET_PUBLISHED` (403) |
| `GET /api/parent/children/:studentId/assessments` | `PARENT` (`parent.learning`) | Query `{ classId?, from?, to?, page }` | `{ items }` | `assertLinkedChild` (`LINKED`). Chỉ trả bài kiểm tra có kết quả đã công bố cho HS/PH. | `NOT_FOUND` (404), `FORBIDDEN` (403) |

---

### Nhóm 7 — Đánh giá bắt buộc sau từng buổi học (7 mới)

| Method & Endpoint | Vai trò / Permission | Request chính | Response chính | Điều kiện nghiệp vụ, Sở hữu & Concurrency | Error Codes chính |
|---|---|---|---|---|---|
| `GET /api/teacher/sessions/:sessionId/evaluations` | `TEACHER` (`teacher.evaluation`, owner) | - | `{ session, stats: { eligible, evaluated, pending, absent }, items: [...] }` | Chỉ khả dụng khi `session.status === "COMPLETED"` & `!isDemo`. Tự đồng bộ roster từ `Enrollment` & `SessionAttendance` nếu chưa khởi tạo. | `SESSION_NOT_COMPLETED` (409), `FORBIDDEN` (403) |
| `PUT /api/teacher/sessions/:sessionId/evaluations` | `TEACHER` (`teacher.evaluation`, owner) | `{ action: "SAVE_DRAFT" | "PUBLISH", evaluations: [{ studentId, masteryLevel, skillsAchieved, improvementAreas, personalComment, nextPracticeContent }] }` | `{ updatedCount, publishedCount, stats }` | Bỏ qua học sinh `ABSENT`/`EXCUSED` (`NOT_EVALUATED_ABSENT`), giữ không ghi 0đ. Publish kiểm tra `masteryLevel` hợp lệ. Gửi thông báo HS & PH khi publish lần đầu. | `VALIDATION_ERROR` (400), `ABSENT_STUDENT_CANNOT_BE_GRADED` (409) |
| `PATCH /api/teacher/session-evaluations/:evaluationId` | `TEACHER` (`teacher.evaluation`, owner) | `{ masteryLevel?, ..., editReason }` | `SessionEvaluation` | Sau khi đã `PUBLISHED`, bắt buộc nhập `editReason` để push vào `editHistory`. | `EDIT_REASON_REQUIRED` (400), `FORBIDDEN` (403) |
| `GET /api/teacher/classes/:classId/evaluations/summary` | `TEACHER` (owner) | - | `{ sessions: [{ sessionId, sessionNumber, evaluatedCount, eligibleCount, overdue24h }] }` | Tổng hợp tiến độ hoàn thành đánh giá các buổi trong lớp. | `FORBIDDEN` (403) |
| `GET /api/student/classes/:classId/evaluations` | `STUDENT` (`student.learning`) | Query `{ page }` | `{ items }` | Chỉ trả `SessionEvaluation` thuộc chính `req.user.id` và `status === "PUBLISHED"` (cùng nhãn *"Vắng – chưa đánh giá"* cho buổi vắng). | `NOT_ENROLLED` (403) |
| `GET /api/parent/children/:studentId/evaluations` | `PARENT` (`parent.learning`) | Query `{ classId?, from?, to?, page }` | `{ items }` | `assertLinkedChild` (`LINKED`). Chỉ trả đánh giá `PUBLISHED` (hoặc trạng thái vắng buổi). | `NOT_FOUND` (404), `FORBIDDEN` (403) |
| `GET /api/admin/learning/evaluation-compliance` | `ADMIN` (`admin.learning`) | Query `{ overdueOnly?, teacherId?, page }` | `{ items, overallRate }` | Giám sát buổi kết thúc > 24h còn thiếu đánh giá để nhắc hành chính (không khóa tiền). | `FORBIDDEN` (403) |

---

### Nhóm 8 — Bảng điểm & Tổng kết khóa học (9 mới)

| Method & Endpoint | Vai trò / Permission | Request chính | Response chính | Điều kiện nghiệp vụ, Sở hữu & Concurrency | Error Codes chính |
|---|---|---|---|---|---|
| `GET /api/teacher/classes/:classId/gradebook` | `TEACHER` (`teacher.gradebook`, owner) / `ADMIN` | Query `{ includeDrafts?: Boolean }` | `{ config, columns: [...], rows: [{ student, cells, assignmentAvg10, testAvg10, finalScore10, isProvisional, completionRate, attendanceRate, latestReview }] }` | Tính động từ `AssignmentSubmission` & `AssessmentAttempt` chuẩn thang 10, cùng nhóm hệ số ngang nhau, `missingPolicy` mặc định `EXCLUDE_WITH_FLAG`, điểm tạm tính kèm % hoàn thành. | `FORBIDDEN` (403), `NOT_FOUND` (404) |
| `PUT /api/teacher/classes/:classId/gradebook-config` | `TEACHER` (`teacher.gradebook`, owner) | `{ assignmentWeight, testWeight, missingPolicy?, multipleAttemptPolicy?, reason }` | `GradebookConfig` | Transaction: validate `assignmentWeight + testWeight === 100`, `attendanceWeight === 0`. Cấm bật `ZERO_AFTER_DEADLINE` hồi tố cho bài đã công bố/qua hạn (`RETROACTIVE_POLICY_FORBIDDEN` 409). Ghi `GradeHistory`. | `INVALID_WEIGHT_SUM` (400), `GRADEBOOK_FINALIZED` (409), `RETROACTIVE_POLICY_FORBIDDEN` (409) |
| `GET /api/teacher/classes/:classId/gradebook/export` | `TEACHER` (`teacher.gradebook`, owner) / `ADMIN` | Query `{ format: "xlsx" }` | Binary `.xlsx` (`Content-Disposition: attachment`) | Xuất ma trận bảng điểm chuẩn thang 10 + chuyên cần + nhận xét, escape chống Formula Injection (`=`, `+`, `-`, `@`). | `FORBIDDEN` (403) |
| `GET /api/teacher/classes/:classId/grade-history` | `TEACHER` (owner) / `ADMIN` | Query `{ studentId?, page }` | `{ items }` | Nhật ký bất biến từ `GradeHistory`. | `FORBIDDEN` (403) |
| `POST /api/teacher/classes/:classId/progress-reviews` | `TEACHER` (owner) | `{ studentId, reviewType: "PERIODIC" | "FINAL_SUMMARY", periodLabel?, teacherComment, strengths, areasToImprove, practicePlan, publishNow? }` | `StudentProgressReview` | Nếu `FINAL_SUMMARY` + `publishNow`: chỉ cho chốt khi đủ điều kiện tổng kết (không còn bài đã nộp chờ chấm/chưa công bố, `SCORE_NOT_READY_TO_FINALIZE` 409). Sửa sau >7 ngày cần `editUnlockUntil`. Thông báo HS & PH; không ảnh hưởng `TeacherEarning`. | `DUPLICATE_FINAL_SUMMARY` (409), `SCORE_NOT_READY_TO_FINALIZE` (409), `FORBIDDEN` (403) |
| `POST /api/admin/learning/classes/:classId/gradebook-unlock` *(Mới)* | `ADMIN` (`admin.learning`) | `{ reason, expiresInHours? }` | `{ classId, editUnlockUntil }` | Hỗ trợ **mở quyền chỉnh sửa điểm tạm thời cho GV** sau thời hạn 7 ngày từ tổng kết (`OD-08`), ghi `AuditLog` + `GradeHistory` (`ADMIN_EDIT_UNLOCKED`) + thông báo GV. Admin **không** sửa điểm thay GV. | `VALIDATION_ERROR` (400), `FORBIDDEN` (403) |
| `GET /api/student/classes/:classId/grades` | `STUDENT` (`student.learning`) | - | `{ assignmentAvg10, testAvg10, finalScore10, isProvisional, completionRate, weights, items, attendanceRate, finalReview }` | Chỉ đọc dữ liệu của **chính `req.user.id`** và chỉ tính các cột **đã công bố**. Chống IDOR tuyệt đối không rò rỉ điểm học sinh khác. | `NOT_ENROLLED` (403) |
| `GET /api/parent/children/:studentId/classes/:classId/grades` | `PARENT` (`parent.learning`) | - | Tương tự `/student/.../grades` | `assertLinkedChild` (`LINKED`) + Enrollment tồn tại ở `classId`. Chỉ hiển thị điểm đã công bố. | `NOT_FOUND` (404), `FORBIDDEN` (403) |
| `GET /api/admin/learning/grade-audits` | `ADMIN` (`admin.learning`) | Query `{ classId?, teacherId?, from?, to?, page }` | `{ items }` | Chỉ đọc (Audit) lịch sử chỉnh sửa điểm; Admin **không** có API sửa điểm trực tiếp của giáo viên. | `FORBIDDEN` (403) |

---

### Nhóm 9 — Theo dõi Tiến độ đa môn & Phân quyền (5 mới + 3 cập nhật)

| Method & Endpoint | Vai trò / Permission | Request chính | Response chính | Điều kiện nghiệp vụ, Sở hữu & Concurrency | Error Codes chính |
|---|---|---|---|---|---|
| `GET /api/student/learning/overview` *(Mới)* | `STUDENT` (`student.learning`) | Query `{ subjectId?, from?, to? }` | `{ todoAssignments, upcomingAssessments, subjectSummaries, skillTrends, recentEvaluations, practiceItems }` | Bỏ lớp `isDemo`. Xu hướng kỹ năng chỉ trả `trend` khi `samples.length >= 2` cùng kỹ năng & thang đo; nếu `< 2` trả `trend: "INSUFFICIENT_DATA"`. | `FORBIDDEN` (403) |
| `GET /api/teacher/classes/:classId/progress-analytics` *(Mới)* | `TEACHER` (owner) | - | `{ classSummary, studentsNeedingSupport: [{ student, flags, reasons }], distribution }` | Tính cờ `needsSupport` theo ngưỡng minh bạch (`<75%` chuyên cần, `<5.0` ĐTB, `>=2` buổi chưa đạt/đạt 1 phần, `>=2` BT thiếu quá hạn). | `FORBIDDEN` (403) |
| `GET /api/parent/children/:studentId/learning-summary` *(Mới)* | `PARENT` (`parent.learning`) | Query `{ from?, to?, subjectId? }` | `{ student, dateRange, subjects: [{ subjectName, classes: [...], attendanceRate, homeworkCompletionRate, avgTestScore10, skillTrends, latestComments }], financialOverview }` | `assertLinkedChild` (`LINKED`, **không** cần `financialVerified`). Tổng hợp đa môn theo dòng môn học, tách rõ chưa đủ mẫu kỹ năng (`< 2`). Bóc tách tài chính chống đếm trùng `transferRootEnrollmentId`. | `NOT_FOUND` (404), `FORBIDDEN` (403) |
| `GET /api/parent/children/:studentId/financial-summary` *(Mới)* | `PARENT` (`parent.learning` + `parent.payment`) | Query `{ from?, to? }` | `{ totals: { listedTuition, scholarshipSupported, paidCash, refunded, netPaidCost, pendingRefund }, rowsByEnrollment }` | Deduplicate chuỗi chuyển lớp (`TRANSFERRED`) khỏi tổng chi phí. **Ẩn tuyệt đối thông tin tài khoản ngân hàng & chứng từ riêng tư của phụ huynh khác (`payerUserId !== req.user.id`)**, kể cả khi user gọi đã `financialVerified: true` (`OD-06`). | `NOT_FOUND` (404), `FORBIDDEN` (403) |
| `GET /api/admin/learning/overview` *(Mới)* | `ADMIN` (`admin.learning`) | Query `{ from?, to? }` | `{ classesCount, evaluationsComplianceRate, activeAssignments, activeAssessments, transferStats }` | Báo cáo tổng hợp vận hành học tập toàn nền tảng (loại trừ `isDemo`). | `FORBIDDEN` (403) |
| `GET /api/parent/children/:studentId/progress` *(Cập nhật)* | `PARENT` (`parent.children`) | Query `{ from?, to? }` | Giữ 100% trường cũ `student`, `classes[].{completed, upcoming, attendance}` + thêm `learningSummary` | Đảm bảo **zero breaking change** cho các consumer/test hiện tại của `ParentChildProgressPage`, mở rộng sang bảng đa môn. | `NOT_FOUND` (404), `FORBIDDEN` (403) |
| `GET /api/admin/permissions` *(Cập nhật)* | `ADMIN` (`admin.permissions`) | - | `{ roles, actions (21 actions), version, overrides }` | Thêm `student.learning`, `parent.learning`, `teacher.evaluation`, `teacher.gradebook`, `admin.learning` vào `definitions`. | `FORBIDDEN` (403) |
| `PUT /api/admin/permissions` *(Cập nhật)* | `ADMIN` (`admin.permissions`) | `{ version, overrides }` | `{ roles, actions, version, overrides }` | Giữ khóa optimistic `PERMISSION_VERSION_CONFLICT (409)` và ghi `AuditLog`. | `PERMISSION_VERSION_CONFLICT` (409), `VALIDATION_ERROR` (400) |
