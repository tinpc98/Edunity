# 03. Luồng Nộp bài, Quản lý phiên bản và Chấm điểm

## 1. Quản lý phiên bản bài nộp (`AssignmentSubmission`)

- Mỗi cặp `(assignmentId, studentId)` có duy nhất 1 bản ghi (`unique index`).
- Học sinh có thể lưu bản nháp (`PUT /api/student/assignments/:assignmentId/draft`) với `workStatus = "DRAFT"` và `activeVersionNumber = 0`; bản nháp không được tính là đã nộp.
- Khi nộp bài (`POST /api/student/assignments/:assignmentId/submissions`), transaction kiểm tra:
  - Lớp ở trạng thái `OPEN` hoặc `IN_PROGRESS` và học sinh có ghi danh `CONFIRMED`.
  - Bài tập đang `PUBLISHED` và `publishAt <= now`.
  - Chống nộp trùng bằng `Idempotency-Key` (nếu trùng `lastIdempotencyKey` hoặc `versions[].idempotencyKey` trả về kết quả cũ với `deduplicated: true`).
  - Kiểm tra thời gian tại Backend: sau `dueAt`, chỉ cho nộp nếu `allowLateSubmission === true` (và chưa quá `lateUntil`) hoặc đang ở trạng thái `RETURNED_FOR_REVISION` trong hạn `resubmitDueAt`; nếu không trả `409 ASSIGNMENT_DEADLINE_PASSED`.
  - Ghi nhận `isLate`, `lateMinutes` trên từng phiên bản trong mảng `versions[]` (tối đa 10 phiên bản) mà không ghi đè mất lịch sử cũ.
  - Khi bài đã ở trạng thái `GRADED` hoặc `PUBLISHED`, học sinh không được tự ghi đè (`409 SUBMISSION_LOCKED_FOR_GRADING`) cho đến khi giáo viên gửi `RETURN_FOR_REVISION`.

## 2. Trạng thái hiển thị chính thức do Backend tính (`computeDisplayState`)

| Mã trạng thái (`displayState.code`) | Nhãn hiển thị UI | Quy tắc hiển thị |
| --- | --- | --- |
| `NOT_SUBMITTED` | Chưa nộp | Chưa có phiên bản nộp và `now <= dueAt`. `score = null` (không mặc định `0`). |
| `OVERDUE` | Quá hạn chưa nộp | Chưa có phiên bản nộp và `now > dueAt`. `score = null`. |
| `SUBMITTED_PENDING_GRADE` | Chờ chấm / Nộp muộn · Chờ chấm | Đã nộp hoặc đang chấm nháp (đối với góc nhìn Học sinh/Phụ huynh). |
| `GRADED_DRAFT` | Đã chấm, chưa công bố | Chỉ hiển thị cho Giáo viên/Admin; ẩn tuyệt đối điểm & nhận xét nháp với Học sinh/Phụ huynh. |
| `RETURNED_FOR_REVISION` | Yêu cầu làm lại | Kèm `returnReason` bắt buộc và `resubmitDueAt` (nếu có); lưu snapshot điểm cũ vào `versions[].gradeSnapshot`. |
| `PUBLISHED` | Đã trả bài | Công bố `score`, `maxScoreSnapshot`, `normalizedScore10` và `teacherFeedback` tới Học sinh & Phụ huynh. |

## 3. Quy tắc chấm điểm & Lịch sử sửa điểm (`GradeHistory`)

- Khoảng điểm hợp lệ: `0 <= score <= maxScoreSnapshot` (điểm `0` hợp lệ và phân biệt rạch ròi với chưa nộp/quá hạn). Ngoài khoảng trả `400 SCORE_OUT_OF_RANGE`.
- **Không tự động trừ điểm nộp muộn:** Chỉ hiển thị `isLate` và `lateMinutes` để giáo viên tự quyết định.
- **Công thức quy đổi thang 10:** `normalizedScore10 = round2((score / maxScoreSnapshot) * 10)`.
- **Xác định điểm chính thức:** Lấy đúng điểm `score` của phiên bản `gradedVersionNumber` đã được giáo viên công bố (`workStatus === "PUBLISHED"`). Nếu học sinh nộp lại sau `RETURN_FOR_REVISION`, điểm cũ chỉ lưu trong `versions[].gradeSnapshot`, không cộng trùng và không tự lấy điểm cao nhất.
- **Sửa điểm sau công bố:** Bắt buộc nhập `reason` và ghi nhật ký bất biến vào `GradeHistory` (`INITIAL_PUBLISH` khi công bố lần đầu, `SCORE_UPDATED` khi sửa điểm đã công bố), kèm kiểm soát đồng thời bằng `version` (`409 GRADE_VERSION_CONFLICT`).
- **Tách rời tài chính:** Chấm điểm và sửa điểm không tác động đến học phí, doanh thu giáo viên (`TeacherEarning`) hay học bổng.
