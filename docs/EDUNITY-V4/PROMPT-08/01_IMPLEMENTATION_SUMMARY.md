# 01. TỔNG KẾT TRIỂN KHAI — EDUNITY V4 PROMPT 08 (ĐÁNH GIÁ HỌC SINH SAU TỪNG BUỔI HỌC)

## 1. Thông tin chung
- **Dự án:** Website kết nối học tập — Edunity
- **Workspace:** `D:\Dự Án\Edunity`
- **Nhánh Git:** `feature/teacher-admin` (base commit `c50411a147c0145acd3c025d0c8d140bfcc53090`)
- **Phạm vi Prompt 08:** Nghiệp vụ giáo viên đánh giá bắt buộc từng học sinh sau mỗi buổi học kết thúc hợp lệ (`SessionEvaluation`), tổng hợp dữ liệu điểm danh + bài tập (Prompt 06) + kiểm tra (Prompt 07) + mục tiêu kiến thức và kỹ năng (Prompt 05), xử lý học sinh vắng (`Vắng – chưa đánh giá`), phân biệt thiếu dữ liệu điểm danh (`UNRECORDED`), đánh giá hàng loạt + lưu nháp tách biệt với bản công bố + lịch sử sửa nhận xét, nhắc giáo viên sau 24 giờ qua `maintenanceJob`/`JobLock`, đánh dấu `needsReview` khi điểm danh bị điều chỉnh sau công bố, xem nhận xét đã công bố cho Học sinh & Phụ huynh, và giám sát chỉ xem cho Admin.
- **Giới hạn tuân thủ:** Không triển khai `GradebookConfig` / trọng số 40–60 (Prompt 09) hay dashboard tiến độ đa môn (Prompt 10), không tích hợp AI đánh giá tự động, không sửa `.env`, không đụng chạm database vận hành, không bật `financialSettlementJob`, không `commit`/`push`/`reset`/`stash`.

## 2. Các tệp tạo mới & cập nhật chính

### Backend
- `BackEnd/src/models/SessionEvaluation.js` (mới) & `BackEnd/src/models/index.js` (export)
- `BackEnd/src/services/sessionEvaluationService.js` (mới): toàn bộ nghiệp vụ đánh giá, tổng hợp chứng cứ học tập, công bố hàng loạt, lịch sử chỉnh sửa, `handleAttendanceCorrected`, `sendSessionEvaluationReminders`, và helper `getPublishedSessionEvaluations` cho Prompt 09–10.
- `BackEnd/src/controllers/sessionEvaluationController.js` (mới) & `BackEnd/src/routes/sessionEvaluationRoutes.js` (mới, tách rạch ròi `/api/teacher/*` và `/api/admin/*`)
- `BackEnd/src/app.js`: mount `sessionEvaluationRoutes`
- `BackEnd/src/jobs/maintenanceJob.js`: bổ sung bước `sessionEvaluationReminders` chạy mỗi 5 phút dưới `JobLock`
- `BackEnd/src/services/attendanceCorrectionService.js`: gắn hook `handleAttendanceCorrected` khi Admin phê duyệt điều chỉnh điểm danh
- `BackEnd/scripts/migrationPreflight.js`: thêm unique index spec `sessionevaluations.sessionId_1_studentId_1` (tổng 43 specs) và cờ `--evaluation-dry-run`
- `BackEnd/tests/schemaInventory.test.js`, `BackEnd/tests/migrationPreflight.test.js`, `BackEnd/tests/sessionEvaluations.test.js` (mới), `BackEnd/tests/sessionEvaluations.browser.test.js` (mới)

### Frontend (Jade UI, 100% tiếng Việt)
- `FrontEnd/src/features/learning/sessionEvaluationApi.ts` (mới)
- `FrontEnd/src/features/learning/TeacherEvaluationsTab.tsx` (mới) — tab **Đánh giá** trong `TeacherClassDetailPage.tsx` và modal `SessionEvaluationWorkspaceModal` mở trực tiếp từ `SessionLearningPanel.tsx`
- `FrontEnd/src/features/learning/StudentSessionEvaluationCard.tsx` (mới) — nhúng trong `SessionDetailModal.tsx`
- `FrontEnd/src/features/learning/ParentEvaluationsSection.tsx` (mới) — nhúng trong `ParentChildProgressPage` (`ParentChildrenPage.tsx`)
- `FrontEnd/src/features/learning/AdminClassEvaluationsCard.tsx` (mới) — nhúng trong `AdminClassDetailPage.tsx`
- `FrontEnd/src/features/notifications/notificationRoute.ts` & `FrontEnd/src/utils/apiErrorMap.ts`
