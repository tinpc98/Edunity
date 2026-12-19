# 02. Đề cương và chương trình

`ClassCurriculumTab` trước đây dùng thông báo cố định cho rằng Backend chưa có API. Màn hình hiện đọc `GET /api/classes/:id/syllabus` và hiển thị tên phiên bản, chương, thứ tự chuyên đề, chủ đề, nội dung kiến thức, mục tiêu, kỹ năng và số buổi dự kiến khi có dữ liệu.

`Class.syllabusVersionId` và `syllabusVersionNumber` định danh phiên bản của lớp. Bộ đọc kiểm tra khóa học và số phiên bản trước khi trả các `CurriculumUnit` theo thứ tự. Phiên bản lưu trữ vẫn đọc được khi một lớp đã gắn phiên bản đó. Con trỏ phiên bản mới nhất của khóa không được dùng để thay thế ảnh chụp của lớp.

Admin dùng lại API draft, clone, cập nhật chuyên đề, công bố và lưu trữ. Một lớp chưa có snapshot hiển thị trạng thái riêng. Admin chọn đúng khóa và phiên bản từng công bố để điền snapshot một lần. `LearningPath` tiếp tục mô tả thứ tự khóa học. Tiến độ của lớp lấy từ slot thực tế trong API tổng hợp.
