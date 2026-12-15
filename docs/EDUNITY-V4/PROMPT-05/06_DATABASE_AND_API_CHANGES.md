# 06. Thay đổi database và API

| Model | Thay đổi additive |
| --- | --- |
| `Session` | `learningDraft`, `publishedLearning`, `learningRevision`. Cờ `draft` và `learningMaterial` trên `contents` dùng cho tài liệu mới. |
| `CurriculumUnit` | `chapter`, `expectedSessions`, `objectives` có ID, `skills` có `skillId` và nhãn tại phiên bản. |
| `Subject` | Danh sách `learningSkills` có ID tái sử dụng. |
| `Class`, `Enrollment`, `SessionAttendance`, `SyllabusVersion`, `LearningPath`, `RolePermission` | Tái sử dụng cấu trúc hiện hành. Quyền `student.learning` được đăng ký trong service phân quyền. |

| Endpoint | Sử dụng |
| --- | --- |
| `GET /api/classes/:id/syllabus` | Đọc snapshot đề cương. Giữ trường trả về hiện hành và bổ sung thông tin phiên bản. |
| `GET /api/classes/:id/curriculum-overview` | Đề cương, nhóm buổi, buổi chưa gắn, tiến độ và điểm danh của học sinh trong phạm vi quyền. |
| `PATCH /api/teacher/sessions/:id` | Payload riêng `learning` có revision và tùy chọn công bố. |
| `PUT /api/teacher/classes/:id/session-unit-mapping` | Cập nhật gắn chuyên đề nháp theo transaction. |
| `GET /api/sessions/:id/learning-content` | Đọc nội dung buổi học theo quyền. |
| `GET /api/sessions/:id/materials` và `GET /api/sessions/:id/materials/:materialId/download` | Danh sách theo vai trò, tải file được bảo vệ. |
| `PATCH /api/admin/subjects/:id` và `PUT /api/admin/classes/:id/syllabus` | Thêm kỹ năng vào môn và điền snapshot còn thiếu. |

Giữ tập collection và index hiện tại. Kiểm kê schema kiểm tra các trường mới. Chạy thử read-only qua `node scripts/migrationPreflight.js --learning-dry-run` với `MONGODB_URI` được cấp rõ cho môi trường cần kiểm tra. Lệnh đếm lớp legacy và tham chiếu sai mà không tạo index hoặc ghi dữ liệu. Dữ liệu cũ không cần backfill bắt buộc.
