# 10. Bàn giao cho Prompt 06

- `classId` là phạm vi chính cho tài nguyên học tập. `Session._id` gắn tài nguyên với slot khi cần. Đề cương cố định của lớp xác định tập chuyên đề được phép. Bảng so sánh dùng `skillId` hoặc ID mục tiêu, kèm phạm vi môn và phiên bản.
- Dùng `learningAccess` cho quyền theo vai trò và ghi danh. Phụ huynh luôn kiểm tra quyền động và `FamilyLink` hiện tại. Dùng route tải có ủy quyền cho dữ liệu cần thu hồi tức thì.
- Khi triển khai bài tập, dùng `rescheduleMetadata.rescheduledFromSessionId` và `rescheduledToSessionId` để tra lịch sử đổi lịch. Tài nguyên đã có bài nộp, lượt làm hoặc điểm cần giữ khóa sở hữu theo lớp và không được xóa khi thay slot. Chỉ chuyển tham chiếu giữa các buổi cùng lớp nếu có quy tắc nghiệp vụ cụ thể.
- `SessionLearningPanel` và `CurriculumOverviewPanel` là vị trí tích hợp bài tập đã công bố trong các prompt sau. Tách chuyên cần khỏi mức độ nắm kiến thức. Bỏ dữ liệu lớp demo khỏi các thước đo chính thức.
- Chờ nghiệm thu Prompt 05 trước khi triển khai giao bài và nộp bài.
