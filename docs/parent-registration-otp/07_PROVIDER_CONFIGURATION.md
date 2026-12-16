# Cấu hình SMS và kiểm thử cục bộ

Mặc định `PARENT_NOTIFICATION_MODE=off`, `PARENT_SMS_ENABLED=false`, `PARENT_LEARNING_NOTIFICATIONS_ENABLED=false`.

## OTP đăng nhập qua terminal trên local

Đặt `NODE_ENV=development` và `PARENT_LOGIN_OTP_MODE=terminal` trong cấu hình backend. Chạy backend trong terminal tương tác. API sẽ lắng nghe trên `127.0.0.1`. Tại `/login/parent`, nhập số đã khai báo trong cơ sở dữ liệu đang dùng và bấm **Nhận mã OTP**. Terminal hiện mã và bốn chữ số cuối của điện thoại. Nhập mã đó trên trang rồi bấm **Xác thực**.

Chế độ này không cần nhà cung cấp SMS. Mã có thời hạn và dùng một lần. API và giao diện chỉ báo nơi nhận mã. Các luồng xác nhận liên kết, đổi số và đặt lại mật khẩu vẫn dùng cấu hình gửi riêng của chúng.

## Hộp thư OTP cục bộ

```powershell
$env:NODE_ENV = 'development'
$env:PARENT_PHONE_DEMO_URI = 'mongodb://127.0.0.1:27852/edunity_dev_parent_otp'
npm.cmd run demo:parent-phone -- plan
npm.cmd run demo:parent-phone -- seed
npm.cmd run demo:parent-phone -- verify
```

Chạy từ `BackEnd` và dùng replica set cục bộ. Script chọn chế độ `local`, gửi vào tệp trong `BackEnd/storage/parent-phone-demo/<database>/inbox` rồi trả danh sách hồ sơ để kiểm tra. Mật khẩu mẫu được tạo ngẫu nhiên và lưu trong tệp `demo.password`. Tệp chứa nội dung OTP chỉ nằm trong hộp thư local, ngoài Git. Không có HTTP endpoint đọc inbox.

Để hiện mã OTP ngay tại `/login/parent`, chạy backend development với `PARENT_LOGIN_OTP_MODE=sandbox`, `PARENT_NOTIFICATION_MODE=local` và `MONGODB_URI` trỏ đến replica set cục bộ `edunity_dev_parent_otp`. Đặt `PARENT_LOCAL_INBOX_DIR` trỏ đến hộp thư trên và `PARENT_INVITE_BASE_URL` trỏ đến frontend cục bộ. Nếu chạy API ở cổng riêng, trỏ `VITE_API_BASE_URL` đến cổng đó và thêm origin của frontend vào `CORS_ORIGIN` của API. Chọn **Nhận mã OTP**. Giao diện hiển thị và điền sẵn mã để bấm **Xác thực**. Có thể dùng số demo `0987000272` để xem một học sinh đã liên kết.

Phụ huynh dùng được OTP sandbox với mọi số di động Việt Nam đã khai báo khi đăng ký học sinh trong cơ sở dữ liệu demo, kể cả số vừa đăng ký và đang chờ xác nhận liên kết. Phụ huynh có thể đăng nhập trước rồi xác nhận từng liên kết trong cổng phụ huynh để xem thông tin học tập. Sandbox chỉ cấp mã đăng nhập cho yêu cầu localhost. Mã xác nhận qua lời mời, đổi số và đặt lại mật khẩu ở chế độ local vẫn lấy từ hộp thư.

## Twilio

Đặt `PARENT_NOTIFICATION_MODE=twilio`, `PARENT_SMS_ENABLED=true`, `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN`, `TWILIO_FROM_NUMBER`, `PARENT_OTP_HMAC_SECRET` riêng và `PARENT_INVITE_BASE_URL` HTTPS. Quản lý ngân sách bằng `PARENT_SMS_DAILY_LIMIT`. Bật `PARENT_LEARNING_NOTIFICATIONS_ENABLED` khi đã xác minh cấu hình và consent. Kết quả chấp nhận gửi dùng Message SID. [Twilio Messages API](https://www.twilio.com/docs/messaging/api/message-resource)

Thêm `PARENT_SUPPORT_CONTACT` để hiện kênh hỗ trợ trên trang lời mời. Các biến TTL, số lần thử, gửi lại và lịch báo cáo có ví dụ trong `BackEnd/.env.example`.

## Zalo

Cổng chọn vận chuyển hiện có adapter local và Twilio. Tích hợp Zalo cần tài khoản dịch vụ hợp lệ, template đã duyệt, quyền gửi, thông tin phát hành token và môi trường test. Xác nhận SMS hai chiều cần cấu hình inbound của nhà cung cấp. Hai luồng này đang **BLOCKED** do thiếu cấu hình và tài liệu dịch vụ được chọn.
