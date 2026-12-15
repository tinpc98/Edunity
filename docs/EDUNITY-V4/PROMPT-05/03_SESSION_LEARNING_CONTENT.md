# 03. Nội dung học theo buổi

Giáo viên mở **Nội dung và tài liệu** ở danh sách buổi học. Tiêu đề giảng dạy, chuyên đề, phần kiến thức, chuẩn bị và ôn tập được lưu trong `learningDraft`. Khi công bố, Backend chép sang `publishedLearning` và chuyển các tài liệu nháp hiện diện sang trạng thái đọc được. Các sửa đổi sau đó vẫn nằm trong bản nháp đến lần công bố tiếp theo.

`learningRevision` chặn thao tác ghi đè từ màn hình cũ. Việc sửa nội dung dùng lại endpoint giáo viên với payload `learning`, độc lập với patch lịch. Batch gắn chuyên đề cập nhật bản nháp và kiểm tra tất cả buổi thuộc lớp mục tiêu. Tài liệu dùng lại `Session.contents`, lưu file qua `storageService` và tải qua endpoint được ủy quyền.

Màn học sinh và phụ huynh hiển thị nội dung công bố. Buổi đã diễn ra được xác định từ `Session.status`. Chuyên cần lấy từ `SessionAttendance` đã chốt của đúng học sinh và hiển thị riêng. Thành phần nội dung buổi học có thể đặt cùng các phần bài tập, kiểm tra và nhận xét ở prompt tiếp theo.
