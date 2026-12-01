# Hủy lớp và dời khai giảng

1. Giáo viên xem sĩ số, số còn thiếu và hạn chốt ở chi tiết lớp rồi chọn tiếp tục, dời lịch hoặc hủy nếu vẫn thiếu lúc chốt.
2. **Tiếp tục dạy** lưu quyết định và thông báo cho học viên hợp lệ đang có. Lịch và học phí giữ theo phương án đã công bố. Hệ thống kiểm tra lại khi chốt và khi bắt đầu buổi đầu.
3. **Dời lịch** lưu giờ khai giảng mới, hạn tuyển sinh mới và lý do. Giáo viên đề xuất dịch các buổi cùng một khoảng thời gian, giữ thời lượng từng buổi. Admin xem lịch dự kiến, kiểm tra trùng lịch và quyết định trước hạn chốt cũ. Yêu cầu đang chờ không thay đổi hạn chốt.
4. **Hủy lớp** diễn ra tại hạn chốt hoặc khi giáo viên thao tác đúng điều kiện. Lớp và buổi chưa diễn ra chuyển `CANCELLED`. Đăng ký được hủy hoặc giải phóng giữ chỗ. Lịch sử, thanh toán và lý do được lưu. Khoản thực thu đủ điều kiện đưa vào hàng đợi hoàn tiền.

Cron dùng transaction và kiểm tra lại trạng thái, sĩ số, phiên bản lịch và giờ chốt. Khi lớp đã đủ sĩ số, lịch khai giảng tiếp tục. Lớp đã bắt đầu giảng dạy được xử lý theo quy trình vòng đời hiện hành. Hủy lớp do thiếu sĩ số được ghi nhận là hủy theo chính sách.
