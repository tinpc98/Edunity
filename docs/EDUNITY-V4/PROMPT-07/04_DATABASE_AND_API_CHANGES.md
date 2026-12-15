# 04. THAY ĐỔI CƠ SỞ DỮ LIỆU VÀ API CONTRACT

## 1. Models & Indexes mới
1. **`Assessment`** (`assessments`, soft-delete):
   - Khóa liên kết: `classId`, `courseId`, `teacherId`, `curriculumUnitId`, `sessionId`, `originalSessionId`, `objectiveIds`, `targetSkills`.
   - Cấu hình: `assessmentType`, `openAt`, `closeAt`, `durationMinutes` (5–180), `maxAttempts` (1–5), `scoringMethod` (`LATEST`), `showResultPolicy`, `showAnswersPolicy` (`AFTER_CLOSE`), `totalPoints`, `questionCount`, `hasManualQuestions`, `status`, `versionNumber`, `clonedFromAssessmentId`, `lockedForEditAt`, `isDemo`.
   - Indexes: `{ classId: 1, status: 1, openAt: -1 }`, `{ classId: 1, sessionId: 1 }`, `{ teacherId: 1, status: 1 }`.
2. **`AssessmentQuestion`** (`assessmentquestions`, soft-delete):
   - Các trường bí mật (`correctAnswerKey`, `sampleAnswerGuide`, `explanation`) đặt `select: false`.
   - Unique partial index: `{ assessmentId: 1, order: 1 }` với `isDeleted: false`.
3. **`AssessmentAttempt`** (`assessmentattempts`, hard-lifecycle / không soft-delete):
   - Unique index: `{ assessmentId: 1, studentId: 1, attemptNumber: 1 }`.
   - Unique partial index: `{ assessmentId: 1, studentId: 1 }` với `status: "IN_PROGRESS"`.
   - Cron sweep index: `{ status: 1, serverExpiresAt: 1 }`.
   - Gradebook helper index: `{ classId: 1, assessmentId: 1, status: 1 }`.
4. **Tái sử dụng `GradeHistory`:** Hỗ trợ sẵn `entityType: "ASSESSMENT_ATTEMPT"`, không tạo collection lịch sử mới.

## 2. Migration Preflight
- `BackEnd/scripts/migrationPreflight.js` bổ sung 3 unique index specs cho `assessmentquestions` và `assessmentattempts` (nâng tổng số lên **42 specs**).
- Thêm tùy chọn CLI `--assessment-dry-run` (kiểm tra trùng `attemptNumber`, trùng `IN_PROGRESS`, câu hỏi mồ côi, điểm bất thường; chỉ đọc, không sửa dữ liệu).

## 3. Danh sách API đã triển khai (`/api`)

### Teacher (`/api/teacher/*` — chỉ role `TEACHER`)
- `GET /api/teacher/classes/:classId/assessments`
- `POST /api/teacher/classes/:classId/assessments`
- `GET /api/teacher/assessments/:assessmentId`
- `PATCH /api/teacher/assessments/:assessmentId`
- `DELETE /api/teacher/assessments/:assessmentId`
- `POST /api/teacher/assessments/:assessmentId/questions`
- `PATCH /api/teacher/assessments/:assessmentId/questions/:questionId`
- `DELETE /api/teacher/assessments/:assessmentId/questions/:questionId`
- `PUT /api/teacher/assessments/:assessmentId/questions/reorder`
- `POST /api/teacher/assessments/:assessmentId/publish` (`action: PUBLISH | CLOSE | ARCHIVE | CLONE_NEW_VERSION`)
- `GET /api/teacher/assessments/:assessmentId/attempts`
- `POST /api/teacher/attempts/:attemptId/grade` (`action: SAVE_DRAFT | PUBLISH`)
- `POST /api/teacher/assessments/:assessmentId/publish-results`
- `GET /api/teacher/assessments/:assessmentId/grade-history`

### Admin Read-Only (`/api/admin/*` — chỉ role `ADMIN`)
- `GET /api/admin/classes/:classId/assessments`
- `GET /api/admin/assessments/:assessmentId`
- `GET /api/admin/assessments/:assessmentId/attempts`
- `GET /api/admin/assessments/:assessmentId/grade-history`

### Student (`/api/student/*` — `STUDENT` + `student.learning`)
- `GET /api/student/assessments`
- `GET /api/student/assessments/:assessmentId`
- `POST /api/student/assessments/:assessmentId/attempts`
- `PUT /api/student/attempts/:attemptId/answers`
- `POST /api/student/attempts/:attemptId/submit`
- `GET /api/student/attempts/:attemptId/result`

### Parent (`/api/parent/*` — `PARENT` + `parent.children` + `parent.learning` + `assertLinkedChild`)
- `GET /api/parent/children/:studentId/assessments`
