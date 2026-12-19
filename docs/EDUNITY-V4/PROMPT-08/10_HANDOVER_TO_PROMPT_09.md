# 10. BÀN GIAO CHO PROMPT 09 (BẢNG ĐIỂM TỔNG KẾT & NHẬN XÉT ĐỊNH KỲ)

## 1. Ba nguồn dữ liệu học tập đã công bố sẵn sàng cho Prompt 09
1. **Điểm bài tập đã công bố (Prompt 06 + cập nhật Prompt 07):**
   - `assignmentService.getPublishedAssignmentScores(classId, { studentId })`
   - Trả về đúng 1 điểm chính thức (`PUBLISHED`) mỗi bài tập, quy đổi `normalizedScore10`, giữ nguyên điểm của bài `ARCHIVED`, loại trừ `isDemo: true`.
2. **Điểm kiểm tra đã công bố (Prompt 07):**
   - `assessmentService.getPublishedAssessmentScores(classId, { studentId })`
   - Trả về đúng 1 điểm chính thức (`PUBLISHED`, `scoringMethod: "LATEST"`) mỗi bài kiểm tra, quy đổi `normalizedScore10`, giữ nguyên điểm của đề `ARCHIVED`, loại trừ `isDemo: true`.
3. **Đánh giá sau từng buổi học đã công bố (Prompt 08):**
   - `sessionEvaluationService.getPublishedSessionEvaluations(classId, { studentId })`
   - Trả về danh sách `SessionEvaluation` đã `PUBLISHED` (không gồm bản nháp, không gồm lớp `isDemo: true`), kèm `masteryLevel`, `objectiveCompletionLevel`, `attitudeLevel`, `objectiveIds`, `skillsAchieved`, `objectiveAssessments`, `skillAssessments`, `improvementAreas`, `personalComment`, `nextPracticeContent`, `publishedAt`.
   - Lưu ý theo kiến trúc: không tự quy đổi `masteryLevel` định tính thành điểm số trong công thức trọng số 40/60.

## 2. Các nguyên tắc cần duy trì ở Prompt 09
- Tái sử dụng `GradeHistory` cho `GRADEBOOK_CONFIG` và `PROGRESS_REVIEW`.
- Giữ nguyên tách route `/api/teacher/*` (chỉ `TEACHER`) và `/api/admin/*` (chỉ `ADMIN`) để bảo toàn `authorization.test.js`.
- Không tự bật `financialSettlementJob` và không gắn bảng điểm với giải ngân doanh thu.
- Theo dõi 7 lỗi Playwright E2E pre-existing ngoài phạm vi LMS (`verification-organization.spec.ts` ×5, `class-enrollment-policy.spec.ts` ×1, `class-schedule-picker.spec.ts` ×1) — không xóa hoặc nới lỏng assertion.
