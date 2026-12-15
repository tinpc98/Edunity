# 01. Tổng hợp triển khai Prompt 06 — Giao bài tập, Nộp bài và Chấm điểm

Ngày 11/12/2026 (Asia/Saigon). Nhánh `feature/teacher-admin`, commit nền `c50411a147c0145acd3c025d0c8d140bfcc53090`. Toàn bộ thay đổi Prompt 06 được xây dựng trực tiếp trên nền tảng LMS của Prompt 05 mà không phá vỡ các nghiệp vụ Prompt 02–05, tài chính, thanh toán, học bổng, LiveKit hay liên kết gia đình.

## Phạm vi nghiệp vụ đã hoàn thành

- **Giáo viên giao bài tập:** Tạo, lưu nháp, chỉnh sửa, công bố, đóng nhận bài, lưu trữ và xóa nháp bài tập theo phạm vi `classId` (tùy chọn gắn `sessionId`, `curriculumUnitId`, `objectiveIds`, `targetSkills` lấy động từ đề cương/môn học của lớp). Khóa sửa đề/điểm tối đa và cấm xóa khi đã có bài nộp.
- **Học sinh làm và nộp bài:** Xem danh sách bài tập theo lớp, theo buổi và trang tổng hợp `/student/assignments`; lưu bài làm nháp; nộp văn bản, ảnh/PDF/Word/PowerPoint; kiểm soát hạn nộp/nộp muộn tại Backend; chống nộp trùng bằng `Idempotency-Key`; bảo toàn toàn bộ lịch sử phiên bản `versions[]` khi nộp lại hoặc làm lại theo yêu cầu giáo viên.
- **Giáo viên chấm điểm, nhận xét và trả bài:** Roster đầy đủ gồm cả học sinh chưa nộp; hỗ trợ chuyển nhanh giữa học sinh; chấm điểm trong `[0, maxScore]` (gồm điểm `0`, tách biệt hoàn toàn với chưa nộp/quá hạn); không tự động trừ điểm nộp muộn; lưu điểm nháp ẩn tuyệt đối với học sinh/phụ huynh; công bố từng bài hoặc công bố hàng loạt; yêu cầu làm lại kèm lý do và hạn nộp lại; sửa điểm đã công bố bắt buộc có lý do và ghi `GradeHistory` append-only.
- **Phụ huynh & Admin:** Phụ huynh có `FamilyLink LINKED` + `parent.children` + `parent.learning` (không yêu cầu `financialVerified`) xem trạng thái bài tập, điểm và nhận xét đã công bố của đúng con mình, không nộp hộ; thu hồi liên kết cắt quyền ngay ở request kế tiếp. Admin giám sát số lượng bài tập và tiến độ chỉ đọc trong chi tiết lớp, không chấm/sửa điểm thay giáo viên.

## Danh sách file thêm mới và chỉnh sửa

- **Backend Models (mới):** `BackEnd/src/models/Assignment.js`, `BackEnd/src/models/AssignmentSubmission.js`, `BackEnd/src/models/GradeHistory.js`, xuất khẩu tại `BackEnd/src/models/index.js`.
- **Backend Services, Controller, Routes & Storage:** `BackEnd/src/services/assignmentService.js` (mới), `BackEnd/src/controllers/assignmentController.js` (mới), `BackEnd/src/routes/assignmentRoutes.js` (mới), `BackEnd/src/app.js`, `BackEnd/src/services/storageService.js`, `BackEnd/src/controllers/fileController.js`.
- **Backend Hooks (Đổi lịch, Đề cương, Nhắc hạn, Preflight):** `BackEnd/src/services/sessionIncidentService.js`, `BackEnd/src/services/sessionService.js`, `BackEnd/src/services/classLearningService.js`, `BackEnd/src/jobs/maintenanceJob.js`, `BackEnd/scripts/migrationPreflight.js`.
- **Backend Tests:** `BackEnd/tests/assignments.test.js` (mới), `BackEnd/tests/assignments.browser.test.js` (mới), `BackEnd/tests/schemaInventory.test.js`, `BackEnd/tests/migrationPreflight.test.js`.
- **Frontend (mới):** `FrontEnd/src/features/learning/assignmentApi.ts`, `TeacherAssignmentsTab.tsx`, `StudentAssignmentsPanel.tsx`, `StudentAssignmentsPage.tsx`, `ParentAssignmentsSection.tsx`, `AdminClassAssignmentsCard.tsx`.
- **Frontend tích hợp:** `routePaths.ts`, `router.tsx`, `StudentLayout.tsx`, `TeacherClassDetailPage.tsx`, `SessionLearningPanel.tsx`, `StudentClassSessionsPage.tsx`, `SessionDetailModal.tsx`, `ParentChildrenPage.tsx`, `AdminClassDetailPage.tsx`, `notificationRoute.ts`, `apiErrorMap.ts`.

Chi tiết kết quả kiểm thử xem tại [07. Kết quả kiểm thử](07_TEST_RESULTS.md). Không sửa `.env`, không thay đổi database vận hành, không commit/push Git.
