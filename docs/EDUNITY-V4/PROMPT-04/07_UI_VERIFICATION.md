# 07. Kiểm tra giao diện

- Học sinh dùng trang **Gia đình** cho phụ huynh đã liên kết, yêu cầu đang chờ, lịch sử và modal QR/mã nhập tay. Mã đang hoạt động được hiển thị sau khi tạo, có hạn dùng, sao chép, tạo lại và thu hồi.
- Phụ huynh dùng cổng **Con đã liên kết** để xem trước đã che, gửi/hủy yêu cầu và theo dõi trạng thái. Modal hỗ trợ camera và nhập tay, có thông báo lỗi và hướng dẫn dùng mã mới. Mục **Thanh toán & Hoàn tiền** có lịch sử thuộc người trả, hoạt động sau khi thu hồi liên kết.
- Admin dùng màn hình xác minh phụ huynh hiện tại, thêm bộ lọc trạng thái, lịch sử và thao tác hỗ trợ. Các màn chọn dùng bảng hoặc danh sách cho phép xuống dòng với viewport hẹp.
- Kiểm tra trình duyệt dùng Chrome với viewport desktop `1366×900` và mobile `390×844`. Mobile dùng video từ canvas chứa QR tổng hợp để chạy bộ quét QR trong trình duyệt. Bằng chứng kiểm thử được ghi trong [08. Kết quả kiểm thử](08_TEST_RESULTS.md).
- Khi học sinh thu hồi, request mới đọc tiến độ trả 404 ngay. Tab tiến độ đang mở tự quay về mục Con đã liên kết khi kiểm tra quyền định kỳ, với chu kỳ 10 giây.
