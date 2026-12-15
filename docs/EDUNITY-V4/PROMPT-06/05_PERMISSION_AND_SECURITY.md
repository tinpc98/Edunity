# 05. Phân quyền và Bảo mật Bài tập

- **Tái sử dụng `learningAccess` và `RolePermission`:** Mọi endpoint đều gắn `Cache-Control: private, no-store`, xác thực JWT (`authMiddleware`), kiểm tra role (`requireRole`) và quyền động (`student.learning`, `parent.children`, `parent.learning`).
- **TEACHER:** Phải là giáo viên đã xác minh (`getVerifiedTeacher`) và là chủ sở hữu `Class.teacherId` mới được tạo, sửa, công bố, xem bài nộp và chấm điểm. Giáo viên lớp khác bị chặn `403`.
- **STUDENT:** Phải có `student.learning` và ghi danh hợp lệ (`CONFIRMED`/`COMPLETED` để xem, bắt buộc `CONFIRMED` và lớp `OPEN`/`IN_PROGRESS` để nộp). Không thấy bài tập `DRAFT`, không thấy điểm/nhận xét nháp (`GRADED`), không truy cập bài nộp hay tệp của học sinh khác (`403`).
- **PARENT:** Kiểm tra trực tiếp `parent.children`, `parent.learning`, `assertLinkedChild(parentId, studentId)` và ghi danh của con trên mọi request, kể cả khi tải tệp. Không yêu cầu `financialVerified`. Không thể nộp bài hay chấm bài thay học sinh (`403`). Khi `FamilyLink` bị thu hồi (`REMOVED`), mọi truy cập bị chặn ngay ở request kế tiếp (`404`).
- **ADMIN:** Được giám sát danh sách bài tập, bài nộp và lịch sử sửa điểm theo quyền đọc; bị chặn trực tiếp ở `POST /api/teacher/submissions/:submissionId/grade` (`403`), không chấm hoặc sửa điểm thay giáo viên.
- **PUBLIC & VERIFIER:** Bị chặn hoàn toàn (`401`/`403`) trên mọi API bài tập, bài nộp, điểm số và tải tệp.
- **Bảo mật tệp tải lên & tải xuống:**
  - `storageService` kiểm tra MIME type, dung lượng tối đa (20MB đề bài / 10MB bài nộp) và magic-byte thực tế của nội dung file.
  - `sanitizeAttachments` xác minh `parsed.ownerId === req.user.id` và đúng `purpose` (`ASSIGNMENT_ATTACHMENT` / `SUBMISSION_FILE`), ngăn gắn chéo `storageKey` của người dùng khác (`403 FILE_OWNERSHIP_INVALID`).
  - Không phát Signed URL cho tệp bài tập/bài nộp; toàn bộ việc tải file đi qua endpoint có Bearer token và kiểm tra quyền trực tiếp.
