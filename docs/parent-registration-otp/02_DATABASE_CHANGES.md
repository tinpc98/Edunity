# Model và chỉ mục

| Model | Thay đổi |
| --- | --- |
| `User` | Bổ sung lớp đang học, liên hệ điện thoại tùy chọn và lưu đăng ký đang hoàn tất ở chế độ standalone. Tài khoản phụ huynh gắn số đã xác thực có thể thiếu email và mật khẩu. Các vai trò khác giữ ràng buộc. |
| `ParentContact` | Số chuẩn E.164 được mã hóa bằng cơ chế PII hiện có, HMAC tra cứu duy nhất và bốn số cuối để che khi hiển thị. Lưu thời điểm OTP, lựa chọn kênh và tham chiếu User nếu đã kích hoạt. |
| `ParentPhoneLink` | Lời mời, quyền theo từng học sinh, quyết định, trạng thái, consent SMS, yêu cầu hỗ trợ và tham chiếu `FamilyLink` khi có tài khoản web. Chỉ mục chống trùng theo học sinh và số, giới hạn một hồ sơ đăng ký hiện hành. |
| `FamilyLink` | Trường tham chiếu tùy chọn đến liên kết qua số điện thoại. Dữ liệu QR cũ đọc như trước. |
| `ParentOtp` và `ParentPhoneQuota` | Challenge có hash, thời hạn, số lần thử, phạm vi, mã phiên dùng một lần và hạn mức gửi. Chỉ mục TTL dọn dữ liệu OTP/hạn mức đã hết hạn. |
| `ParentNotificationOutbox` | Bản ghi gửi riêng, khóa chống trùng, lease, số lần thử, thời gian gửi, mã phía nhà cung cấp và trạng thái thất bại. |

Replica set ghi đăng ký và các tham chiếu trong transaction. Standalone giữ Student ở `PENDING` với payload mã hóa đến khi hoàn tất đủ hồ sơ và outbox. Gửi lại cùng email và mật khẩu gốc tiếp tục bước còn thiếu. Các thao tác xác nhận và bảo mật nhiều collection cần replica set, theo convention đang dùng của Edunity.

Unique index mới trên email chỉ bao gồm giá trị chuỗi. Thứ tự chuyển index bảo toàn ràng buộc email liên tục. [MongoDB Partial Indexes](https://www.mongodb.com/docs/manual/core/index-partial/)
