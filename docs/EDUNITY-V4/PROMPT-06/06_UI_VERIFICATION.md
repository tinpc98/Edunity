# 06. Xác minh Giao diện người dùng (UI Verification)

Toàn bộ giao diện giữ phong cách Jade (`teal`/`emerald`/`slate`) của Edunity, Việt hóa đầy đủ, responsive desktop/mobile và không hiển thị mã enum kỹ thuật cho người dùng cuối.

1. **Giáo viên (`TeacherClassDetailPage.tsx`, `TeacherAssignmentsTab.tsx`, `SessionLearningPanel.tsx`):**
   - Bổ sung tab **Bài tập** trong chi tiết lớp học với bộ lọc trạng thái (`Tất cả trạng thái`, `Bản nháp`, `Đã công bố`, `Đã đóng nhận bài`, `Lưu trữ`), thẻ thống kê (`Đã nộp`, `Chưa nộp`, `Chờ chấm`, `Đã trả bài`, `Nộp muộn`) và nút **Giao bài tập**.
   - Bổ sung nút **Giao bài tập cho buổi này** ngay trong `SessionLearningPanel` khi giáo viên biên tập nội dung buổi học.
   - Modal tạo/sửa bài tập nạp động danh sách buổi học, chuyên đề, mục tiêu kiến thức và kỹ năng từ đề cương của lớp; tự khóa các trường đề bài và điểm tối đa khi đã có bài nộp.
   - Modal **Xem & Chấm bài** hiển thị roster đầy đủ (kể cả học sinh chưa nộp), hỗ trợ nút chuyển học sinh trước/sau ngay trên màn chấm bài, tải tệp qua Bearer token, lưu điểm nháp, trả bài/công bố từng bài hoặc hàng loạt, yêu cầu làm lại kèm lý do/hạn nộp lại và tab **Lịch sử sửa điểm**.
2. **Học sinh (`StudentAssignmentsPage.tsx`, `StudentAssignmentsPanel.tsx`, `StudentLayout.tsx`, `StudentClassSessionsPage.tsx`, `SessionDetailModal.tsx`):**
   - Bổ sung mục **Bài tập** (`/student/assignments`) trong thanh điều hướng học sinh với 4 thẻ tổng hợp (`Cần hoàn thành`, `Quá hạn chưa nộp`, `Đang chờ chấm`, `Đã trả bài`) và bộ lọc nhanh.
   - Hiển thị danh sách bài tập ngay trong chi tiết lớp (`StudentClassSessionsPage`) và chi tiết buổi học (`SessionDetailModal`).
   - Modal làm bài hỗ trợ lưu nháp, nhập văn bản, đính kèm ảnh/PDF/Word, xác nhận nộp bài với `Idempotency-Key`, xem lịch sử phiên bản đã nộp, lý do yêu cầu làm lại và kết quả đã công bố.
3. **Phụ huynh (`ParentChildrenPage.tsx`, `ParentAssignmentsSection.tsx`):**
   - Tích hợp khối **Bài tập và kết quả đã công bố của con** ngay trong trang Tiến độ học tập của con (`ParentChildProgressPage`), hiển thị các chỉ số (`Được giao`, `Đã nộp`, `Chưa nộp`, `Quá hạn`, `Đã có điểm`), điểm quy đổi thang 10 và nhận xét đã công bố (chỉ đọc, không có nút nộp bài).
4. **Admin (`AdminClassDetailPage.tsx`, `AdminClassAssignmentsCard.tsx`):**
   - Tích hợp thẻ **Giám sát bài tập lớp học (Chỉ đọc)** ngay trong chi tiết lớp để theo dõi tổng số bài tập và tiến độ nộp/trả bài mà không tạo phân hệ quản trị phức tạp hay cho phép sửa điểm thay giáo viên.

Chi tiết kiểm thử trình duyệt Chrome thật và Playwright xem tại [07. Kết quả kiểm thử](07_TEST_RESULTS.md).
