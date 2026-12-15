# 10. BÀN GIAO CHO PROMPT 10 (DASHBOARD TIẾN ĐỘ ĐA MÔN & PHÂN TÍCH PHỤ HUYNH / HỌC SINH)

## 1. Các helper tổng hợp sẵn sàng cho Prompt 10
1. **`gradebookService.getStudentClassSummaryForProgress(classId, studentId)`:**
   - Trả về đầy đủ chỉ số tổng hợp của một học sinh trong một lớp thực (loại trừ `isDemo: true`): `assignmentAverage10`, `testAverage10`, `finalScore10`, `isProvisional`, `assignmentCompletion`, `assessmentCompletion`, `attendance` (`attendanceRate`, số buổi có mặt/muộn/vắng/chưa ghi nhận), và `finalSummary`.
2. **`sessionEvaluationService.getPublishedSessionEvaluations(classId, { studentId })`:**
   - Nguồn dữ liệu mục tiêu kiến thức (`objectiveAssessments`) và kỹ năng (`skillsAchieved`, `skillAssessments`) đã công bố theo từng buổi học để Prompt 10 tổng hợp xu hướng kỹ năng (chỉ tính `trend` khi `samples >= 2` cùng kỹ năng & thang đo).
3. **`assignmentService.getPublishedAssignmentScores` & `assessmentService.getPublishedAssessmentScores`:**
   - Nguồn điểm chuẩn thang 10 chính thức, bảo toàn bài `ARCHIVED`, loại trừ `isDemo: true`.

## 2. Lưu ý bàn giao cho Prompt 10
- **Tài chính đa môn cho Phụ huynh (`OD-06`):** Chống cộng trùng học phí theo `transferRootEnrollmentId`/`sourcePaymentId` và tuyệt đối ẩn thông tin tài khoản ngân hàng/chứng từ của phụ huynh khác (`payerUserId !== req.user.id`), kể cả khi `financialVerified: true`.
- **Giữ nguyên bất biến bảo mật:** Tách `/api/teacher/*` và `/api/admin/*`, `assertLinkedChild` trên mọi request Phụ huynh, không yêu cầu `financialVerified` để xem tiến độ học tập.
- **Playwright E2E pre-existing (7/61):** Giữ nguyên theo dõi 7 test tồn tại từ trước ngoài phạm vi LMS, không xóa/skip/nới lỏng assertion.

## 3. Cập nhật sau tiếp quản Codex

- Các chỉ số đầu bảng trong `getStudentClassSummaryForProgress` phản ánh dữ liệu nguồn hiện tại. Khi cần kết quả chính thức, dùng `finalSummary.metricsSnapshot` của bản đã công bố. `needsUpdate` báo có thay đổi chờ xác nhận và `revisionHistory` lưu các phiên bản trước.
- Giữ quyền `teacher.gradebook` tại tuyến Teacher và kiểm tra lại `parent.children`, `parent.learning`, `FamilyLink` khi mở dữ liệu của từng học sinh. Các điểm và nhận xét giữ theo `classId` nơi phát sinh. Luồng xem lớp của học sinh và phụ huynh vẫn dùng điều kiện ghi danh hiện tại.
- Đưa lần chạy toàn bộ Jest và bảy lỗi Playwright nền vào hồi quy Prompt 12. Xem [báo cáo nghiệm thu Codex](11_CODEX_ACCEPTANCE.md) và [bằng chứng kiểm thử](evidence/CODEX_VERIFICATION.md).
