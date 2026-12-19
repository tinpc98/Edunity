# 03. CHUYÊN CẦN, NHẬN XÉT ĐỊNH KỲ VÀ RÀ SOÁT DỮ LIỆU LỊCH SỬ

## 1. Tổng hợp chuyên cần & đánh giá buổi học
- Tổng hợp trực tiếp từ `SessionAttendance` và `SessionEvaluation` (Prompt 08) theo đúng phạm vi ghi danh của từng học sinh:
  - Phân tách rõ: `sessionsCompleted`, `present`, `late`, `partial`, `absent`, `excused`, `unrecorded` và `attendanceRate` (tính trên các buổi đã có dữ liệu điểm danh, không quy `unrecorded` thành vắng).
  - Hiển thị số buổi đã công bố đánh giá, số buổi còn thiếu và số buổi đang có cờ `needsReview` sau điều chỉnh điểm danh.

## 2. Quy trình nhận xét định kỳ (`StudentProgressReview`, `reviewType: "PERIODIC"`)
- Giáo viên tạo nhận xét định kỳ theo tuần/tháng/giai đoạn gồm: `academicKnowledge`, `taskCompletion`, `studyAttitude`, `progressSummary`, `teacherComment`, `strengths`, `areasToImprove`, `practicePlan`.
- Hỗ trợ lưu nháp (`DRAFT`), công bố (`PUBLISHED`), và chỉnh sửa sau công bố (`REVISED` kèm `reason` bắt buộc + lưu `revisionHistory` + ghi `GradeHistory`).
- Nếu chỉnh sửa bản đã công bố dưới dạng nháp (`publishNow: false`), thay đổi lưu vào `draftRevision` để giữ nguyên bản công bố gần nhất cho Học sinh và Phụ huynh.

## 3. Rà soát dữ liệu lịch sử từ Prompt 06–08 (Mục XI)
- **Khắc phục phạm vi học sinh vào muộn trong `sessionEvaluationService.resolveSessionRoster`:** Trước Prompt 09, hàm đưa mọi `Enrollment` đang `CONFIRMED` vào các buổi đã kết thúc trước khi học sinh ghi danh. Đã cập nhật loại trừ học sinh có `(enrolledAt || createdAt) > sessionEndedAt` (trừ khi học sinh đã có bản ghi điểm danh hoặc đánh giá ở buổi đó), đồng bộ cùng logic tính chuyên cần trong `gradebookService.js` — đã chứng minh bằng test `lateStudent` trong `tests/gradebook.test.js`.
- **Bảo toàn điểm bài tập/kiểm tra `ARCHIVED`:** Cả `assignmentService`, `assessmentService` và `gradebookService` đều bảo toàn điểm của bài đã lưu trữ.
- **Bảo toàn dữ liệu học sinh chuyển lớp/hoàn thành lớp:** Không chuyển điểm sang lớp đích; giữ nguyên lịch sử tại lớp gốc.
- **Nhắc đánh giá buổi học (`SESSION_EVALUATION_ROLLOUT_AT`):** Giới hạn cửa sổ triển khai hoặc 30 ngày gần nhất để không phát sinh nhắc hàng loạt cho buổi lịch sử.
