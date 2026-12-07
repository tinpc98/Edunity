# Chính sách sĩ số tối thiểu

| Điều kiện | Thiết lập |
|---|---|
| Sĩ số tối thiểu | Mặc định 3. Giáo viên chọn số nguyên dương trong sức chứa khi chuẩn bị lớp |
| Hạn chốt | Trước buổi học đầu tiên ít nhất 24 giờ |
| Nhắc giáo viên | Trước buổi đầu 48 và 36 giờ khi còn thiếu sĩ số |
| Dời lịch do thiếu sĩ số | Tối đa 1 lần, trong vòng 7 ngày kể từ giờ khai giảng ban đầu |
| Xác nhận lịch mới | 48 giờ kể từ lúc Admin duyệt, kết thúc trước hoặc đúng hạn chốt mới |

`classEnrollmentPolicy.js` chứa mặc định chung. Khi Admin mở lớp, `Class.approvedEnrollmentPolicy` lưu bản chụp ngưỡng, sức chứa, giờ buổi đầu và các giới hạn. Thao tác sửa lớp chỉ khả dụng trước khi mở tuyển sinh và hạn chốt mặc định được tính từ các buổi đã sinh.

Đăng ký hợp lệ có trạng thái `CONFIRMED` và đúng phiên bản lịch hiện hành nếu lớp từng dời lịch. Đăng ký chờ thanh toán và học viên chưa đồng ý lịch mới sử dụng chỗ theo trạng thái giữ chỗ nhưng không tăng sĩ số hợp lệ. Khi chọn tiếp tục dạy với sĩ số thấp, lớp cần ít nhất một học viên hợp lệ.

Wizard và bước gửi duyệt dùng số đơn vị trong giáo trình đã công bố làm số buổi khi khóa có cấu trúc giáo trình phiên bản. Khóa cũ chỉ có đề cương văn bản hoặc chưa có đơn vị giáo trình dùng số buổi đã lập trên lớp. Khi dời lịch, hệ thống giữ đúng tập buổi đang lên lịch.
