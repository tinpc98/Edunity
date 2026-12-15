# 05. THAY ĐỔI CƠ SỞ DỮ LIỆU VÀ API CONTRACT

## 1. Model mới: `SessionEvaluation` (`sessionevaluations`)
- **Kiểu vòng đời:** Hard-lifecycle (không dùng `softDeletePlugin`, tương tự `AssignmentSubmission` và `AssessmentAttempt` để bảo toàn chứng cứ chuyên môn).
- **Trường chính:** `sessionId`, `classId`, `teacherId`, `studentId`, `enrollmentId`, `curriculumUnitId`, `attendanceStatusSnapshot`, `attendanceDurationSeconds`, `attendancePercentageSnapshot`, `status`, `masteryLevel`, `objectiveCompletionLevel`, `attitudeLevel`, `notEvaluatedReason`, `objectiveIds`, `skillsAchieved`, `objectiveAssessments`, `skillAssessments`, `improvementAreas`, `personalComment`, `nextPracticeContent`, `draftRevision`, `needsReview`, `needsReviewReason`, `needsReviewFlaggedAt`, `draftSavedAt`, `publishedAt`, `publishedBy`, `editHistory`, `version`, `isDemo`.
- **Indexes:**
  - `{ sessionId: 1, studentId: 1 }` (**unique** — đúng 1 hồ sơ đánh giá cho mỗi cặp buổi học & học sinh).
  - `{ classId: 1, studentId: 1, status: 1 }`.
  - `{ teacherId: 1, status: 1, sessionId: 1 }`.
  - `{ classId: 1, sessionId: 1, status: 1 }`.

## 2. Migration Preflight
- `BackEnd/scripts/migrationPreflight.js` bổ sung spec unique index `sessionevaluations.sessionId_1_studentId_1` (nâng tổng số `UNIQUE_INDEX_SPECS` lên **43**).
- Thêm tùy chọn CLI `--evaluation-dry-run` (kiểm tra trùng `(sessionId, studentId)`, học sinh vắng bị gán `masteryLevel`, đánh giá mồ côi không có buổi học; chỉ đọc, không chạy trên database vận hành).

## 3. Danh sách API đã triển khai (`/api`)

### Teacher (`/api/teacher/*` — chỉ role `TEACHER`)
- `GET /api/teacher/sessions/:sessionId/evaluations` — Màn hình đánh giá toàn lớp (roster + điểm danh + chứng cứ bài tập/kiểm tra + mục tiêu/kỹ năng).
- `PUT /api/teacher/sessions/:sessionId/evaluations` — Lưu nháp hoặc công bố (đơn lẻ hoặc hàng loạt).
- `PATCH /api/teacher/session-evaluations/:evaluationId` — Chỉnh sửa đánh giá (hỗ trợ `SAVE_DRAFT` vào `draftRevision` hoặc `PUBLISH` kèm `editReason` bắt buộc).
- `GET /api/teacher/classes/:classId/evaluations/summary` — Tổng hợp tiến độ đánh giá và cảnh báo quá hạn 24h theo từng buổi của lớp.

### Admin Read-Only (`/api/admin/*` — chỉ role `ADMIN`)
- `GET /api/admin/classes/:classId/evaluations/summary` — Giám sát tỷ lệ hoàn thành đánh giá của lớp.
- `GET /api/admin/sessions/:sessionId/evaluations` — Xem chi tiết tiến độ đánh giá của buổi học (không trả điểm nháp).
- `GET /api/admin/learning/evaluation-compliance` — Giám sát tuân thủ đánh giá toàn nền tảng (lọc `overdueOnly`, `teacherId`, loại trừ `isDemo`).

### Student (`/api/student/*` — `STUDENT` + `student.learning`)
- `GET /api/student/classes/:classId/evaluations` — Danh sách nhận xét đã công bố của bản thân trong lớp.
- `GET /api/student/sessions/:sessionId/evaluation` — Nhận xét đã công bố của bản thân cho buổi học.

### Parent (`/api/parent/*` — `PARENT` + `parent.children` + `parent.learning` + `assertLinkedChild`)
- `GET /api/parent/children/:studentId/evaluations` — Danh sách nhận xét đã công bố của đúng con mình (lọc `classId`, `from`, `to`, loại trừ lớp demo).
