# 02. Luồng liên kết gia đình

1. Học sinh mở **Gia đình → Mời phụ huynh**. Mã dùng một lần, có hiệu lực 10 phút. Tạo lại sẽ thu hồi mã cũ chưa dùng. Học sinh có thể thu hồi mã đang hoạt động.
2. Phụ huynh mở **Con đã liên kết → Quét mã của con**. Phụ huynh có thể quét bằng camera hoặc nhập sáu chữ số và xem tên, email đã che.
3. Gửi yêu cầu chuyển mã sang đã dùng và tạo `FamilyLink.PENDING` trong cùng transaction. Học sinh nhận thông báo đến mục Gia đình. Yêu cầu đang chờ chỉ cung cấp thông tin nhận diện tối thiểu.
4. Học sinh đồng ý để chuyển sang `LINKED` hoặc từ chối sang `DECLINED`. Phụ huynh có thể hủy yêu cầu của mình khi còn `PENDING`, chuyển sang `CANCELLED`. Hồ sơ đang chờ sau bảy ngày được hiển thị hết hạn và được job cập nhật sang `CANCELLED`.
5. Khi một bên thu hồi liên kết, `FamilyLink` chuyển `REMOVED`. Hiệu lực học tập kết thúc tại Backend, cả hai bên nhận thông báo và thao tác được ghi vào lịch sử. Nếu cần hỗ trợ, Admin có thể ghi chú hoặc thu hồi với lý do bắt buộc.

Yêu cầu đã từ chối hoặc hủy có thể gửi lại bằng mã mới. Lần bấm đồng ý hoặc từ chối lặp lại trả kết quả đã ghi nhận cho cùng quyết định. Khi đồng ý đồng thời với hủy, chỉ một thao tác chuyển được yêu cầu khỏi `PENDING`. Khi có nhiều lời mời đủ điều kiện, giới hạn tính trên số phụ huynh `LINKED` tại thời điểm duyệt.
