# 02. Luồng nghiệp vụ Giao bài tập (Assignment Workflow)

## 1. Phạm vi sở hữu & Liên kết học thuật

- `classId` là phạm vi chính (primary scope) của mọi `Assignment`. `sessionId` là liên kết ngữ cảnh tùy chọn tới buổi học cụ thể trong cùng lớp (lưu thêm `originalSessionId` để truy vết khi buổi học bị đổi lịch/học bù).
- `curriculumUnitId` được xác thực thuộc đúng `Class.syllabusVersionId`.
- `objectiveIds` được xác thực thuộc danh sách `CurriculumUnit.objectives[]._id` trong phiên bản đề cương của lớp.
- `targetSkills` được chọn từ `Subject.learningSkills` của môn học gắn với `Class.courseId` (lưu `{ skillId, name }`), tuyệt đối không hardcode tên môn học hay kỹ năng.
- `isDemo` được kế thừa tự động từ `Class.isDemo` tại Backend, không cho client tự gán.

## 2. Vòng đời trạng thái bài tập (`Assignment.status`)

| Trạng thái | Mô tả & Chuyển đổi |
| --- | --- |
| `DRAFT` | Bản nháp chỉ giáo viên phụ trách và Admin thấy; có thể sửa toàn bộ trường hoặc xóa mềm nếu chưa có bài nộp. |
| `PUBLISHED` | Công bố cho học sinh `CONFIRMED`/`COMPLETED` của lớp (hiển thị khi `publishAt == null` hoặc `publishAt <= now`). Khi công bố, gửi thông báo `ASSIGNMENT_PUBLISHED` (chống trùng `dedupeKey`) cho học sinh và phụ huynh liên kết. |
| `CLOSED` | Đóng nhận bài mới; học sinh vẫn xem được đề và kết quả đã công bố. Giáo viên có thể mở lại (`PUBLISH`) hoặc lưu trữ (`ARCHIVE`). |
| `ARCHIVED` | Lưu trữ, ẩn khỏi danh sách cần làm của học sinh, giữ nguyên lịch sử bài nộp và điểm số. |

## 3. Khóa bảo vệ sau khi phát sinh bài nộp

- Ngay khi bài nộp đầu tiên được tạo trong transaction, hệ thống ghi `Assignment.lockedForEditAt = now`.
- Khi đã có bài nộp (`lockedForEditAt != null`):
  - Cấm thay đổi `maxScore` (`409 ASSIGNMENT_SCORE_LOCKED`).
  - Cấm thay đổi `title`, `description`, `instructions`, `attachments`, `objectiveIds`, `targetSkills` (`409 ASSIGNMENT_CONTENT_LOCKED`).
  - Cấm xóa bài tập (`409 ASSIGNMENT_HAS_SUBMISSIONS`) — chỉ cho phép chuyển `ARCHIVED`.
  - Vẫn cho phép điều chỉnh hành chính không hồi tố (gia hạn `dueAt`, bật `allowLateSubmission`/`lateUntil`, điều chỉnh `maxAttempts`) và tăng `contentRevision`.
