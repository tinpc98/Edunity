# 03. LÀM BÀI TRỰC TUYẾN, TỰ ĐỘNG NỘP BÀI VÀ CHẤM ĐIỂM

## 1. Quy trình làm bài trực tuyến của học sinh
1. Kiểm tra quyền `student.learning`, ghi danh `CONFIRMED` và lớp đang hoạt động (`OPEN` / `IN_PROGRESS`).
2. Kiểm tra cửa sổ mở đề `[openAt, closeAt)` và giới hạn `maxAttempts` tại Backend.
3. Tạo `AssessmentAttempt` với:
   - `questionSnapshot`: chụp nguyên trạng danh sách câu hỏi, phương án và thang điểm tại thời điểm bắt đầu (không chứa `correctAnswerKey`/`explanation`/`sampleAnswerGuide`).
   - `serverExpiresAt = min(startedAt + durationMinutes, closeAt)` tính hoàn toàn bằng đồng hồ server.
   - Ràng buộc partial unique index `{ assessmentId: 1, studentId: 1 }` với `status: "IN_PROGRESS"` ngăn mở hai lượt làm bài đồng thời.
4. **Tự động lưu & khôi phục sau reload:** `PUT /api/student/attempts/:attemptId/answers` lưu câu trả lời + cờ xem lại (`flaggedForReview`), trả `serverNow` và `remainingSeconds`. Khi reload trình duyệt và bấm **Tiếp tục làm bài**, `startOrResumeAttempt` trả về chính lượt `IN_PROGRESS` kèm `savedAnswers` và giữ nguyên `serverExpiresAt`.
5. **Nộp bài chống trùng:** `POST /api/student/attempts/:attemptId/submit` hỗ trợ `Idempotency-Key` và cập nhật nguyên tử CAS `{ _id, status: "IN_PROGRESS" }`.

## 2. Tự động nộp bài khi hết giờ
- **Kiểm tra deadline trực tiếp trên mọi request:** Nếu `now >= serverExpiresAt` khi học sinh gọi lưu bài hoặc nộp bài, Backend lập tức chốt nộp bài dựa trên câu trả lời đã lưu hợp lệ trước đó (`ATTEMPT_TIME_EXPIRED_AUTO_SUBMITTED` cho request lưu muộn, tránh nhận đáp án quá giờ).
- **Cron 1 phút (`assessmentAutoSubmitJob.js`):** Quét các lượt `IN_PROGRESS` có `serverExpiresAt <= now` dưới khóa độc quyền `JobLock` (`runExclusive("assessment-auto-submit", 55_000, ...)`). Mỗi lượt hết hạn được chốt bằng transaction + CAS nên an toàn tuyệt đối khi trùng thời điểm học sinh bấm nộp hoặc khi cron chạy lại.

## 3. Chấm điểm, công bố và lịch sử sửa điểm
- **Tự động chấm (MCQ / Đúng-Sai):** Đúng cộng đúng `points`, sai hoặc bỏ trống nhận `0` (không trừ âm).
- **Chấm thủ công (Tự luận / Trả lời ngắn):** Bài có câu `MANUAL` chuyển sang `PENDING_MANUAL_GRADE`. Giáo viên nhập điểm từng câu trong `[0, q.points]` và nhận xét. Không thể công bố khi còn câu tự luận chưa chấm (`409 ASSESSMENT_HAS_UNGRADED_ESSAYS`).
- **Chuẩn hóa thang 10:** `totalScore = autoScore + manualScore`, `normalizedScore10 = normalizeScore10(totalScore, maxScoreSnapshot)` (VD `16/20 -> 8/10`).
- **Tách điểm nháp và điểm công bố:** Trạng thái `GRADED` là điểm nháp của giáo viên — tuyệt đối không trả điểm hay nhận xét nháp cho Học sinh hoặc Phụ huynh. Hỗ trợ công bố từng bài (`PUBLISH`) và công bố hàng loạt (`POST /api/teacher/assessments/:assessmentId/publish-results`).
- **Tách quyền xem điểm và xem đáp án:** Mặc định `showAnswersPolicy = "AFTER_CLOSE"` — học sinh chỉ xem được đáp án/lời giải sau khi đề đóng và không còn lượt `IN_PROGRESS`.
- **Chính sách nhiều lượt (`scoringMethod: "LATEST"`):** Lượt hợp lệ đã công bố sau cùng là điểm chính thức duy nhất của học sinh cho đề đó (không cộng trùng, không tự động lấy điểm cao nhất).
- **Lịch sử sửa điểm (`GradeHistory`):** Mọi lần công bố và chỉnh sửa điểm sau công bố (bắt buộc nhập `reason`) đều ghi `GradeHistory` với `entityType: "ASSESSMENT_ATTEMPT"`, `action: "INITIAL_PUBLISH" | "SCORE_UPDATED"`.
