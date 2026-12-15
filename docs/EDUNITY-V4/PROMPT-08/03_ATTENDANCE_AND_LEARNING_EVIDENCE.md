# 03. ĐIỂM DANH, HỌC SINH VẮNG VÀ CHỨNG CỨ HỌC TẬP

## 1. Xử lý điểm danh và học sinh vắng
- **Không mặc định thiếu dữ liệu là vắng:** Nếu chưa có bản ghi `SessionAttendance` cho học sinh ở buổi học đó, hệ thống gán `attendanceStatusSnapshot: "UNRECORDED"` (*Chưa có dữ liệu điểm danh*), tách biệt hoàn toàn với `ABSENT` (*Vắng mặt*) và `EXCUSED` (*Vắng có phép*).
- **Phân loại đầy đủ:** `PRESENT` (Có mặt), `LATE` (Đi muộn), `PARTIAL_ATTENDANCE` (Tham gia một phần khi `0 < attendancePercentage < 80`), `ABSENT`, `EXCUSED`, `NOT_EVALUATED` (Điểm danh chưa hoàn tất), `UNRECORDED`.
- **Học sinh vắng mặt:** Tự động hiển thị trạng thái `NOT_EVALUATED_ABSENT` (*Vắng – chưa đánh giá*) với `masteryLevel: null`. Nếu có yêu cầu gán mức đánh giá tiếp thu cho học sinh vắng, Backend từ chối với `409 ABSENT_STUDENT_CANNOT_BE_GRADED`. Tuyệt đối không gán 0 điểm hay `NOT_ACHIEVED`.

## 2. Điều chỉnh điểm danh sau khi đã công bố nhận xét
- Trong `attendanceCorrectionService.reviewCorrection`, khi Admin phê duyệt điều chỉnh điểm danh (`MANUAL` hoặc `LIVEKIT`), hệ thống tự động gọi `sessionEvaluationService.handleAttendanceCorrected`:
  - Cập nhật `attendanceStatusSnapshot` (không ghi đè nhận xét hay mức đánh giá đã công bố của giáo viên).
  - Bật cờ `needsReview: true`, ghi `needsReviewReason` và `needsReviewFlaggedAt`.
  - Gửi thông báo `SESSION_EVALUATION_REVIEW_REQUIRED` tới giáo viên để chủ động rà soát và chỉnh sửa có lưu lịch sử (`editHistory`).

## 3. Tổng hợp dữ liệu chứng cứ hỗ trợ giáo viên
- Màn hình đánh giá truy vấn trực tiếp (chỉ đọc, không sao chép thành nguồn điểm độc lập) từ:
  - `Assignment` + `AssignmentSubmission` (Prompt 06) gắn với `sessionId` hoặc `originalSessionId`.
  - `Assessment` + `AssessmentAttempt` (Prompt 07) gắn với `sessionId` hoặc `originalSessionId`.
- Phân biệt rõ: `Chưa nộp`, `Quá hạn chưa nộp`, `Đã nộp – chờ chấm`, `Đã chấm (chưa công bố)`, `Vắng kiểm tra`, `Đã công bố điểm` và `điểm 0`.
- Điểm nháp (`GRADED_DRAFT` / `GRADED`) chỉ hiển thị riêng cho giáo viên kèm nhãn rõ ràng `(nháp chưa công bố)`, tuyệt đối không đưa vào payload trả về cho Học sinh hoặc Phụ huynh.
- Buổi học không có bài tập hoặc bài kiểm tra vẫn đánh giá bình thường.
