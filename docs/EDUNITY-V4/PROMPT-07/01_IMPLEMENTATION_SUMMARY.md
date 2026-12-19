# 01. TỔNG KẾT TRIỂN KHAI — EDUNITY V4 PROMPT 07 (KIỂM TRA TRỰC TUYẾN VÀ CHẤM ĐIỂM)

## 1. Thông tin chung
- **Dự án:** Website kết nối học tập — Edunity
- **Workspace:** `D:\Dự Án\Edunity`
- **Nhánh Git:** `feature/teacher-admin` (base commit `c50411a147c0145acd3c025d0c8d140bfcc53090`)
- **Phạm vi Prompt 07:** Kiểm tra trực tuyến (Assessment), quản lý câu hỏi (trắc nghiệm một đáp án, đúng/sai, trả lời ngắn/tự luận), làm bài trực tuyến có đếm ngược theo server và tự động lưu, tự động nộp bài khi hết giờ bằng cron 1 phút (`JobLock`), chấm tự động câu khách quan + giáo viên chấm tự luận, công bố kết quả/đáp án theo chính sách, lịch sử sửa điểm `GradeHistory`, nền tảng điểm kiểm tra `getPublishedAssessmentScores` cho Prompt 09, theo dõi của phụ huynh và giám sát chỉ xem của Admin.
- **Tài nguyên không đụng chạm:** Không chỉnh sửa `.env`, không thay đổi database vận hành, không bật `financialSettlementJob`, không triển khai `SessionEvaluation` (Prompt 08) hay `GradebookConfig`/trọng số 40–60 (Prompt 09), không thực hiện `git commit`/`push`/`reset`/`stash`/`pull`/`merge`.

## 2. Các hạng mục đã triển khai

### 2.1. Backend Models, Services, Routes, Cron & Migration Preflight
- **Models mới:**
  - `BackEnd/src/models/Assessment.js` (soft-delete, `classId` phạm vi chính, `sessionId`/`originalSessionId`, `assessmentType` 5 loại, `showResultPolicy`, `showAnswersPolicy` mặc định `AFTER_CLOSE`, `scoringMethod` mặc định `LATEST`, `lockedForEditAt`, `versionNumber`, `clonedFromAssessmentId`, `isDemo`).
  - `BackEnd/src/models/AssessmentQuestion.js` (soft-delete, `SINGLE_CHOICE` / `TRUE_FALSE` / `SHORT_ANSWER`, `correctAnswerKey` / `sampleAnswerGuide` / `explanation` đặt `select: false` chống lộ đáp án).
  - `BackEnd/src/models/AssessmentAttempt.js` (append-only lifecycle, unique `(assessmentId, studentId, attemptNumber)` và unique partial `(assessmentId, studentId)` với `status: "IN_PROGRESS"`, `questionSnapshot`, `serverExpiresAt`, `autoSubmitted`, `autoScore`/`manualScore`/`totalScore`/`normalizedScore10`, `version`).
  - Export 3 model trong `BackEnd/src/models/index.js`.
  - Tái sử dụng `GradeHistory` (`entityType: "ASSESSMENT_ATTEMPT"`) và `normalizeScore10` từ Prompt 06.
- **Service, Controller, Routes, Job:**
  - `BackEnd/src/services/assessmentService.js`: trọn bộ nghiệp vụ Giáo viên, Học sinh, Phụ huynh, Admin (chỉ xem), `autoSubmitExpiredAttempts`, và `getPublishedAssessmentScores(classId, { studentId })`.
  - `BackEnd/src/controllers/assessmentController.js` & `BackEnd/src/routes/assessmentRoutes.js` (tách rạch ròi `/api/teacher/*` chỉ `TEACHER` và `/api/admin/*` chỉ `ADMIN` read-only).
  - `BackEnd/src/jobs/assessmentAutoSubmitJob.js`: cron 1 phút dùng `runExclusive("assessment-auto-submit", 55_000, ...)`, gắn khởi động trong `BackEnd/src/server.js`.
- **Tích hợp hệ thống hiện có:**
  - `BackEnd/src/app.js`: mount `assessmentRoutes`.
  - `BackEnd/src/services/sessionIncidentService.js` & `BackEnd/src/services/sessionService.js`: đổi lịch / học bù / replan cập nhật `Assessment.sessionId` nhưng bảo toàn `originalSessionId`, không làm mất đề hay bài làm.
  - `BackEnd/src/services/classLearningService.js`: trả `assessmentsCount` theo buổi học trong `curriculumOverview`.
  - `BackEnd/scripts/migrationPreflight.js`: bổ sung 3 unique index specs (tổng 42 specs) và cờ CLI `--assessment-dry-run`.

### 2.2. Khắc phục liên quan từ Prompt 06 & Fixture thời gian
- **`BackEnd/src/services/assignmentService.js`:** Cập nhật `getPublishedAssignmentScores` giữ nguyên điểm đã công bố của bài tập `ARCHIVED` (`status: { $in: ["PUBLISHED", "CLOSED", "ARCHIVED"] }`), bổ sung test chứng minh trong `BackEnd/tests/assignments.test.js`.
- **`BackEnd/tests/classEnrollmentPolicy.test.js`:** Sửa 3 fixture dời lịch dùng `safeFutureMorning(2)` (10:00 giờ VN) để không vượt qua nửa đêm khi chạy sau 23:00 VN, không thay đổi logic production.

### 2.3. Frontend (Jade UI, 100% tiếng Việt, không lộ enum kỹ thuật)
- `FrontEnd/src/features/learning/assessmentApi.ts`: typed client + nhãn tiếng Việt.
- `FrontEnd/src/features/learning/TeacherAssessmentsTab.tsx`: Tab **Kiểm tra** trong `TeacherClassDetailPage.tsx` (tạo/sửa/nhân bản/công bố/đóng/lưu trữ đề, quản lý câu hỏi & sắp xếp thứ tự, danh sách bài làm, chấm tự luận, lưu nháp/công bố/công bố hàng loạt, sửa điểm kèm lý do, tab Lịch sử điểm) + nút **Tạo bài kiểm tra** trong `SessionLearningPanel.tsx`.
- `FrontEnd/src/features/learning/StudentAssessmentsPanel.tsx` & `StudentAssessmentsPage.tsx`: trang `/student/assessments` (đã thêm vào `StudentLayout.tsx` desktop + mobile), nhúng trong `StudentClassSessionsPage.tsx` và `SessionDetailModal.tsx`; màn hình làm bài trực tuyến có đồng hồ đồng bộ server, bộ điều hướng câu hỏi, cờ xem lại, tự động lưu, khôi phục khi reload, xác nhận nộp bài kèm số câu chưa trả lời, và xem kết quả/đáp án theo chính sách.
- `FrontEnd/src/features/learning/ParentAssessmentsSection.tsx`: nhúng vào `ParentChildProgressPage` (`ParentChildrenPage.tsx`), chỉ hiển thị tình trạng và điểm/nhận xét đã công bố.
- `FrontEnd/src/features/learning/AdminClassAssessmentsCard.tsx`: nhúng vào `AdminClassDetailPage.tsx`, gọi `/api/admin/classes/:classId/assessments` (chỉ xem).
- Cập nhật điều hướng thông báo `FrontEnd/src/features/notifications/notificationRoute.ts` và ánh xạ mã lỗi tiếng Việt `FrontEnd/src/utils/apiErrorMap.ts`.
