# 04. Thay đổi Database, Index và API Contract

## 1. Models mới & Index

| Model | Collection | Soft-delete | Indexes chính |
| --- | --- | --- | --- |
| `Assignment` | `assignments` | Có (`softDeletePlugin`, chỉ cho xóa khi chưa có bài nộp) | `{ classId: 1, status: 1, dueAt: 1 }`, `{ sessionId: 1, isDeleted: 1 }`, `{ teacherId: 1, status: 1 }`, `{ isDemo: 1, isDeleted: 1 }` |
| `AssignmentSubmission` | `assignmentsubmissions` | Không (bảo toàn lịch sử nộp & chấm) | `{ assignmentId: 1, studentId: 1 }` (**unique**), `{ classId: 1, studentId: 1, workStatus: 1 }`, `{ assignmentId: 1, workStatus: 1, isLateLatest: 1 }` |
| `GradeHistory` | `gradehistories` | Không (append-only, `createdAt` only) | `{ classId: 1, createdAt: -1 }`, `{ classId: 1, studentId: 1, createdAt: -1 }`, `{ entityType: 1, entityId: 1, createdAt: -1 }` |

- Mở rộng `storageService.PRIVATE_PURPOSES`: thêm `ASSIGNMENT_ATTACHMENT` (tối đa 20 MB, chỉ `TEACHER` đã xác minh) và `SUBMISSION_FILE` (tối đa 10 MB, chỉ `STUDENT` có `student.learning`), định dạng ảnh/PDF/Word/PowerPoint kèm kiểm tra magic-byte thực tế.
- Cả hai purpose mới đều bị chặn tạo Signed URL công khai tại `fileController.createSignedUrl` và `storageService.resolveSignedDownload`.

## 2. Danh sách API đã triển khai (`BackEnd/src/routes/assignmentRoutes.js`)

| Method & Endpoint | Quyền | Chức năng |
| --- | --- | --- |
| `GET /api/teacher/classes/:classId/assignments` | `TEACHER` (owner) | Danh sách bài tập kèm thống kê nộp/chấm |
| `POST /api/teacher/classes/:classId/assignments` | `TEACHER` (owner) | Tạo bài tập nháp hoặc công bố ngay |
| `GET /api/teacher/assignments/:assignmentId` | `TEACHER` (owner) | Chi tiết bài tập |
| `PATCH /api/teacher/assignments/:assignmentId` | `TEACHER` (owner) | Cập nhật bài tập (khóa đề/điểm khi đã có bài nộp) |
| `DELETE /api/teacher/assignments/:assignmentId` | `TEACHER` (owner) | Xóa mềm bài tập nháp chưa có bài nộp |
| `POST /api/teacher/assignments/:assignmentId/publish` | `TEACHER` (owner) | Chuyển trạng thái `PUBLISH` / `CLOSE` / `ARCHIVE` |
| `GET /api/teacher/assignments/:assignmentId/submissions` | `TEACHER` (owner) | Roster toàn bộ học sinh lớp + bài nộp & lọc trạng thái |
| `GET /api/teacher/assignments/:assignmentId/grade-history` | `TEACHER` (owner) | Lịch sử chấm/sửa điểm của bài tập |
| `POST /api/teacher/submissions/:submissionId/grade` | `TEACHER` (owner) | Lưu nháp (`SAVE_DRAFT`), trả bài (`PUBLISH`) hoặc yêu cầu làm lại (`RETURN_FOR_REVISION`) |
| `POST /api/teacher/assignments/:assignmentId/publish-grades` | `TEACHER` (owner) | Công bố hàng loạt các bài đã chấm nháp |
| `GET /api/admin/classes/:classId/assignments` | `ADMIN` | Giám sát danh sách bài tập lớp (chỉ đọc) |
| `GET /api/admin/assignments/:assignmentId` | `ADMIN` | Giám sát chi tiết bài tập (chỉ đọc) |
| `GET /api/admin/assignments/:assignmentId/submissions` | `ADMIN` | Giám sát danh sách bài nộp (chỉ đọc) |
| `GET /api/admin/assignments/:assignmentId/grade-history` | `ADMIN` | Giám sát lịch sử chấm/sửa điểm (chỉ đọc) |
| `GET /api/student/assignments` | `STUDENT` (`student.learning`) | Tổng hợp bài tập đa lớp (loại trừ lớp demo) |
| `GET /api/student/classes/:classId/assignments` | `STUDENT` (`student.learning`) | Danh sách bài tập trong một lớp |
| `GET /api/student/assignments/:assignmentId` | `STUDENT` (`student.learning`) | Chi tiết bài tập, lịch sử nộp và điểm đã công bố |
| `PUT /api/student/assignments/:assignmentId/draft` | `STUDENT` (`student.learning`) | Lưu nháp bài làm |
| `POST /api/student/assignments/:assignmentId/submissions` | `STUDENT` (`student.learning`) | Nộp / nộp lại bài (hỗ trợ `Idempotency-Key`) |
| `GET /api/parent/children/:studentId/assignments` | `PARENT` (`parent.children`, `parent.learning`) | Theo dõi bài tập và điểm đã công bố của con |
| `GET /api/parent/children/:studentId/assignments/:assignmentId` | `PARENT` (`parent.children`, `parent.learning`) | Chi tiết bài tập của con (chỉ đọc) |
| `GET /api/assignments/:assignmentId/attachments/:attachmentId/download` | `ADMIN` / `TEACHER` / `STUDENT` / `PARENT` | Tải tệp đề bài có kiểm tra quyền trực tiếp |
| `GET /api/submissions/:submissionId/attachments/:attachmentId/download` | `ADMIN` / `TEACHER` / `STUDENT` / `PARENT` | Tải tệp bài nộp có kiểm tra quyền trực tiếp |

## 3. Migration & Preflight

- Đã bổ sung spec `assignmentsubmissions` (`assignmentId_1_studentId_1`) vào `UNIQUE_INDEX_SPECS` (39 specs) trong `BackEnd/scripts/migrationPreflight.js`.
- Đã bổ sung `runAssignmentPreflight` và cờ CLI read-only `node scripts/migrationPreflight.js --assignment-dry-run` (chỉ đọc, idempotent, không tạo index hay ghi dữ liệu).
