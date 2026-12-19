# 09. BÀN GIAO CHO PROMPT 08 & PROMPT 09

## 1. Các thành phần sẵn sàng tái sử dụng
1. **Nguồn dữ liệu điểm cho Prompt 09 (Bảng điểm tổng kết):**
   - `assessmentService.getPublishedAssessmentScores(classId, { studentId })`:
     - Trả về đúng 1 điểm chính thức (`PUBLISHED`) cho mỗi cặp `(assessmentId, studentId)` theo `scoringMethod: "LATEST"`.
     - Bao gồm đầy đủ: `classId`, `studentId`, `enrollmentId`, `assessmentId`, `assessmentTitle`, `attemptId`, `attemptNumber`, `score`, `maxScore`, `normalizedScore10`, `published`, `publishedAt`, `objectiveIds`, `targetSkills`.
     - **Bảo toàn điểm của đề `ARCHIVED`** và **loại trừ hoàn toàn lớp `isDemo: true`**.
   - `assignmentService.getPublishedAssignmentScores(classId, { studentId })`:
     - Đã được rà soát và cập nhật trong Prompt 07 để **bảo toàn điểm đã công bố của bài tập `ARCHIVED`** (có test chứng minh trong `BackEnd/tests/assignments.test.js`).
2. **Lịch sử điểm thống nhất:**
   - `GradeHistory` đã hoạt động cho cả `ASSIGNMENT_SUBMISSION` (Prompt 06) và `ASSESSMENT_ATTEMPT` (Prompt 07). Prompt 09 có thể tái sử dụng trực tiếp cho `GRADEBOOK_CONFIG` / `FINAL_SUMMARY`.
3. **Nền tảng phân quyền & học thuật:**
   - Tách route `/api/teacher/*` (chỉ `TEACHER`) và `/api/admin/*` (chỉ `ADMIN`) đã được xác minh bởi `authorization.test.js` — Prompt 08 (Đánh giá từng buổi học) cần tuân thủ tuyệt đối quy tắc này.
   - `classLearningService.getCurriculumOverview` đã đếm `assessmentsCount` theo từng buổi học; Prompt 08 có thể gắn trạng thái đánh giá buổi học (`SessionEvaluation`) tương tự.

## 2. Lưu ý và vấn đề tồn đọng cho giai đoạn sau
- **Không tự bật `financialSettlementJob`:** Vẫn giữ nguyên cấu hình mặc định, không đụng chạm luồng tài chính/PayOS/học bổng.
- **Playwright E2E pre-existing (7/61):** 7 test cũ ở `verification-organization.spec.ts` (×5), `class-enrollment-policy.spec.ts` (×1), `class-schedule-picker.spec.ts` (×1) vẫn tồn tại từ trước Prompt 05–07 do thay đổi copy/fixture ngoài phạm vi LMS. Không ảnh hưởng đến Prompt 07.
- **Chưa triển khai trong Prompt 07 (đúng phạm vi):** `SessionEvaluation` và nhắc giáo viên thiếu đánh giá sau 24 giờ (Prompt 08); `GradebookConfig`, trọng số 40/60 và bảng điểm tổng kết đa môn (Prompt 09).
