# Xác thực và mật khẩu phụ huynh

1. Phụ huynh vào `/login/parent`, nhập số và yêu cầu OTP. Backend xử lý yêu cầu theo số hợp lệ và hạn mức, chưa tra cứu hay tiết lộ học sinh đã liên kết.
2. OTP hợp lệ tạo proof một lần. Backend dùng số đã xác thực để tìm liên hệ hoặc kích hoạt User phụ huynh trong transaction. Trạng thái tài khoản gốc được kiểm tra khi cấp phiên đăng nhập.
3. Backend cấp JWT và refresh token bằng service xác thực hiện có. Những liên kết đã được chính số đó đồng ý mới xuất hiện trên web. Các yêu cầu còn chờ xuất hiện riêng.
4. Lần đăng nhập OTP mà tài khoản chưa có mật khẩu, backend cấp proof riêng cho thao tác thiết lập lần đầu. Phụ huynh có thể bỏ qua. Thiết lập lại sau khi đăng nhập bằng OTP được hỗ trợ.
5. Quên mật khẩu dùng mục đích OTP riêng. Đổi mật khẩu xong thu hồi refresh token cũ và tăng phiên bản token.
6. Đổi hoặc bổ sung số cần xác thực số mới và mật khẩu hiện tại. Nếu tài khoản chỉ dùng OTP, cần xác thực thêm số cũ. Đổi số thu hồi phiên cũ, hủy lời mời đang chờ của số cũ và yêu cầu bật lại consent SMS.

Đăng nhập bằng email và quên mật khẩu qua email tiếp tục xử lý bằng endpoint hiện tại. Xử lý xung đột số điện thoại cần chứng minh quyền truy cập tài khoản gốc. Quyền truy cập học tập của từng con vẫn dựa trên liên kết đã đồng ý.

Mã dùng một lần, hết hạn và bị giới hạn lần thử. Mục đích đăng nhập, khôi phục và xác nhận giao dịch có phạm vi tách biệt. [OWASP Forgot Password](https://cheatsheetseries.owasp.org/cheatsheets/Forgot_Password_Cheat_Sheet.html) · [OWASP MFA](https://cheatsheetseries.owasp.org/cheatsheets/Multifactor_Authentication_Cheat_Sheet.html)
