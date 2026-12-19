# 02. QUY TRÌNH TẠO ĐỀ KIỂM TRA VÀ QUẢN LÝ CÂU HỎI

## 1. Phân loại đề kiểm tra và phạm vi
- **Phạm vi chính:** `classId` (độc lập lịch học). `sessionId` là liên kết bổ sung tùy chọn (có lưu `originalSessionId` khi đổi lịch/học bù).
- **5 hình thức kiểm tra dùng chung model `Assessment`:**
  - `DIAGNOSTIC_PRE` — Kiểm tra đầu khóa
  - `MID_SESSION` — Kiểm tra giữa buổi
  - `POST_SESSION` — Kiểm tra cuối buổi
  - `UNIT_QUIZ` — Kiểm tra theo chuyên đề
  - `FINAL_EXAM` — Kiểm tra cuối khóa
- **Liên kết học thuật:** Chỉ chấp nhận `curriculumUnitId`, `objectiveIds`, `skillIds` hợp lệ thuộc đề cương/phiên bản/môn học của lớp (`validateAcademicLinks`), không hardcode môn học hay kỹ năng.

## 2. Quản lý câu hỏi
- Hỗ trợ 3 dạng câu hỏi trong giai đoạn Prompt 07:
  1. `SINGLE_CHOICE` (Trắc nghiệm một đáp án đúng): 2–8 phương án `{ key, text }`, 1 `correctAnswerKey` hợp lệ, chấm tự động (`gradingMode: "AUTO"`).
  2. `TRUE_FALSE` (Đúng / Sai): tự chuẩn hóa phương án `TRUE` (Đúng) / `FALSE` (Sai), chấm tự động (`gradingMode: "AUTO"`).
  3. `SHORT_ANSWER` (Trả lời ngắn / Tự luận): học sinh nhập văn bản, giáo viên chấm thủ công (`gradingMode: "MANUAL"`), có `sampleAnswerGuide` gợi ý chấm.
- Tổng điểm `totalPoints` và `questionCount` được tự động đồng bộ sau mỗi thao tác thêm/sửa/xóa câu hỏi (`syncAssessmentQuestionTotals`).
- Cho phép sắp xếp lại thứ tự câu hỏi (`PUT /api/teacher/assessments/:assessmentId/questions/reorder`) khi đề ở trạng thái `DRAFT`.

## 3. Vòng đời đề kiểm tra và cơ chế khóa chỉnh sửa
- Trạng thái: `DRAFT` -> `PUBLISHED` -> `CLOSED` -> `ARCHIVED`.
- **Ràng buộc công bố:** Bắt buộc có ít nhất 1 câu hỏi và `totalPoints > 0` (nếu không trả `409 ASSESSMENT_NO_QUESTIONS`).
- **Khóa sửa sau khi có lượt làm bài:** Ngay khi học sinh đầu tiên bắt đầu làm bài, hệ thống ghi `lockedForEditAt` và khóa chỉnh sửa câu hỏi, đáp án, điểm số, thời lượng, số lượt tối đa (`409 ASSESSMENT_LOCKED_AFTER_ATTEMPT`), đồng thời cấm xóa đề (`409 ASSESSMENT_HAS_ATTEMPTS`).
- **Nhân bản phiên bản mới (`CLONE_NEW_VERSION`):** Cho phép giáo viên nhân bản đề kèm toàn bộ câu hỏi sang một bản `DRAFT` mới (`versionNumber + 1`, `clonedFromAssessmentId`) mà không làm ảnh hưởng lịch sử điểm của đề cũ.
- **Lưu trữ (`ARCHIVE`):** Đóng đề khỏi luồng làm bài mới nhưng bảo toàn 100% điểm số đã công bố trong `getPublishedAssessmentScores`.
