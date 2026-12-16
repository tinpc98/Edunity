# Liên kết phụ huynh

Đăng ký Student đi qua hai bước. Bước thứ hai có số điện thoại bắt buộc, quan hệ bắt buộc và tên tùy chọn. Kết quả trả về số đã che và trạng thái chờ. Học sinh được dùng tài khoản trong khi chờ xác nhận.

Lời mời chứa token ngẫu nhiên trong URL fragment. Trang chỉ hiện số đã che khi mở. Sau OTP, hệ thống hiện tên, lớp đang học và quan hệ để người nhận đồng ý hoặc từ chối. Đồng ý nhận SMS là tùy chọn riêng. Một phụ huynh nhận tin nhắn có thể hoàn thành xác nhận mà chưa kích hoạt User.

Mỗi liên kết cần một quyết định riêng. Khi phụ huynh kích hoạt web, các liên kết đã đồng ý được đưa vào danh sách con hiện tại. Tài khoản đăng nhập email có thể gắn số qua xác thực số mới và chứng minh quyền truy cập tài khoản hiện tại. Dữ liệu theo số, QR/PIN và quyền tài chính dùng cùng cổng web.

Học sinh quản lý lời mời tại `/student/parents`. Lời mời chờ có thể gửi lại theo hạn mức hoặc sửa nhầm số. Sửa số làm hết hiệu lực URL cũ. Liên kết đã xác nhận cần yêu cầu hỗ trợ khi học sinh muốn đổi thông tin.

Admin xem hồ sơ ở `/admin/family`, có lọc trạng thái, lịch sử, gửi lại theo hạn mức và đình chỉ. Trường hợp không có smartphone được hỗ trợ bằng hướng dẫn, gửi lại và ghi nhận chứng cứ theo quy trình do Edunity phê duyệt. Thao tác trên trang Admin không cấp quyền dựa vào ghi chú.

OTP chứng minh quyền kiểm soát số tại thời điểm xác thực. Hoàn tiền tiếp tục yêu cầu quy trình danh tính, quan hệ và phê duyệt tài chính hiện có.
