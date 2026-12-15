# 09. Bàn giao cho Prompt 05

- Đề cương, tài liệu học tập và tiến độ dành cho phụ huynh phải kiểm tra `parent.children`, `parent.learning` và `assertLinkedChild` trên từng request. Với URL ký mới, kiểm tra liên kết trước khi cấp URL và khi tải qua endpoint được bảo vệ. Tránh giao quyền học tập dựa trên `financialVerified`.
- Giữ bản ghi `PENDING`, `LINKED`, `DECLINED`, `CANCELLED`, `REMOVED` và kiểm tra thời hạn từ Backend. Luồng gửi thông báo tới người liên kết dùng `notifyLinkedParents` và khóa chống gửi trùng.
- Các thay đổi học tập ở Prompt 05 chỉ nên sử dụng danh tính liên kết. Giữ đường tài chính theo giao dịch gốc và các cờ lớp của Prompt 02–03.
- Điều kiện bàn giao gồm nghiệm thu kết quả [08](08_TEST_RESULTS.md), đối chiếu lỗi đã tồn tại từ Prompt 03 và xác nhận mốc kích hoạt riêng. Dừng tại Prompt 04 để người dùng nghiệm thu.
