# 04. CHÍNH SÁCH CÔNG BỐ, CHỈNH SỬA VÀ NHẮC NHỞ SAU 24 GIỜ

## 1. Tách biệt bản nháp và bản đã công bố
- **Đánh giá mới:** `SAVE_DRAFT` lưu ở trạng thái `DRAFT` — Học sinh và Phụ huynh hoàn toàn không thấy bản nháp.
- **Công bố hàng loạt (`PUT /api/teacher/sessions/:sessionId/evaluations` với `action: "PUBLISH"`):**
  - Chỉ công bố các dòng đã đủ nội dung bắt buộc; tự động bỏ qua các dòng thiếu nội dung và trả về danh sách `skippedIncomplete` thay vì tự công bố dòng rỗng.
  - Mỗi cặp `(sessionId, studentId)` được ràng buộc bởi unique index `{ sessionId: 1, studentId: 1 }` nên gửi trùng request không tạo bản ghi trùng lặp.
- **Chỉnh sửa sau công bố:**
  - Nếu lưu nháp trên bản đã `PUBLISHED`, nội dung sửa lưu vào `draftRevision`, giữ nguyên bản công bố gần nhất cho Học sinh và Phụ huynh xem cho đến khi giáo viên bấm **Cập nhật công bố**.
  - Khi công bố lại bản sửa, bắt buộc nhập `editReason` (`400 EDIT_REASON_REQUIRED` nếu trống), đồng thời ghi `editHistory` (người sửa, thời điểm, lý do, mức độ trước/sau, nhận xét trước/sau, hướng dẫn luyện tập trước/sau).

## 2. Nhắc giáo viên sau 24 giờ (`maintenanceJob` + `JobLock`)
- Tích hợp bước `sessionEvaluationReminders` vào `BackEnd/src/jobs/maintenanceJob.js` (chạy mỗi 5 phút dưới khóa độc quyền `JobLock`).
- **Điều kiện nhắc:** Buổi học `status === "COMPLETED"`, không thuộc lớp `isDemo`, đã kết thúc `>= 24 giờ` (trong cửa sổ triển khai), và còn ít nhất 1 học sinh thuộc diện đánh giá chưa có bản `PUBLISHED` (hoặc `NOT_EVALUATED_ABSENT`).
- **Chống gửi trùng:** Kiểm tra `Notification.exists({ dedupeKey: "SESSION_EVALUATION_REMINDER:" + sessionId })` và truyền `dedupeKey` cho `notificationService.notify`.
- **Bỏ qua đúng đối tượng:** Không nhắc buổi bị hủy, buổi chưa kết thúc, buổi lớp demo hoặc buổi đã hoàn thành đánh giá.
- **Không tác động tài chính:** Việc quá hạn đánh giá chỉ hiển thị cảnh báo cho Giáo viên và Admin giám sát — **tuyệt đối không khóa lớp, doanh thu, rút tiền hay giải ngân**, và không kích hoạt `financialSettlementJob`.
