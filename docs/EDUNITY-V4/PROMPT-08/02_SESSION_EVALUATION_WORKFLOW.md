# 02. QUY TRÌNH ĐÁNH GIÁ HỌC SINH SAU BUỔI HỌC

## 1. Điều kiện buổi học được đánh giá
- Chỉ áp dụng cho buổi học đã kết thúc hợp lệ (`session.status === "COMPLETED"`).
- Buổi học bị hủy (`CANCELLED`), chưa diễn ra (`SCHEDULED`), hoặc đang diễn ra (`IN_PROGRESS`) trả `409 SESSION_NOT_COMPLETED` và không tạo yêu cầu đánh giá.
- **Tương thích dữ liệu cũ:** Cơ chế nhắc 24 giờ chỉ quét các buổi hoàn thành trong cửa sổ triển khai (`SESSION_EVALUATION_ROLLOUT_AT` nếu cấu hình, hoặc cửa sổ 30 ngày gần nhất), không gây ngập cảnh báo đối với buổi học lịch sử trước khi ra mắt tính năng.

## 2. Xác định danh sách học sinh buổi học (`resolveSessionRoster`)
- Tổng hợp hợp nhất từ:
  1. Học sinh có `Enrollment` đang hiệu lực (`CONFIRMED`, `COMPLETED`) của lớp.
  2. Học sinh đã có bản ghi `SessionAttendance` hoặc `SessionEvaluation` ở chính `sessionId` đó (để bảo toàn lịch sử khi học sinh chuyển lớp hoặc thay đổi ghi danh sau buổi học).

## 3. Nội dung đánh giá & thang đo định tính
- **Thang mức độ kiến thức / mục tiêu / thái độ (`MASTERY_LEVELS`):**
  - `GOOD` — Tốt
  - `ACHIEVED` — Đạt
  - `PARTIAL` — Đạt một phần
  - `NOT_ACHIEVED` — Chưa đạt
  - `NOT_EVALUATED` — Chưa đánh giá (bắt buộc nhập `notEvaluatedReason`)
- **Nội dung bắt buộc trước khi công bố (với học sinh có tham gia):**
  - Chọn `masteryLevel` hợp lệ.
  - Nếu `masteryLevel !== "NOT_EVALUATED"`: bắt buộc có `personalComment` và (`nextPracticeContent` hoặc ít nhất 1 mục trong `improvementAreas`).
  - Không quy đổi mức đánh giá định tính thành điểm số, không tự sinh nhận xét giả.
- **Liên kết học thuật (Prompt 05):** `objectiveIds`, `skillsAchieved`, `objectiveAssessments`, `skillAssessments` chỉ chấp nhận định danh hợp lệ thuộc `CurriculumUnit` và `Subject.learningSkills` của lớp.
