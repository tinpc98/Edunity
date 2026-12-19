# 05. PHÂN QUYỀN, BẢO MẬT VÀ CHỐNG GIAN LẬN

## 1. Phân tách tuyến và kiểm soát truy cập theo vai trò
- **Tách route `/api/teacher/*` và `/api/admin/*`:** Tuân thủ tuyệt đối bất biến của `authorization.test.js` — toàn bộ endpoint `/api/teacher/*` chỉ chấp nhận `requireRole("TEACHER")`; Admin gọi `/api/teacher/*` nhận `403`. Admin giám sát chỉ xem qua `/api/admin/*`, không có quyền tạo lượt làm bài hoặc chấm/sửa điểm thay giáo viên.
- **TEACHER:** Mọi thao tác CRUD đề, câu hỏi, chấm bài, công bố điểm đều xác minh giáo viên đã được xác minh (`getVerifiedTeacher`) và là giáo viên phụ trách đúng `classId` (`isClassTeacher`). Giáo viên lớp khác nhận `403`.
- **STUDENT:** Kiểm tra `student.learning` + ghi danh `CONFIRMED` (hoặc `COMPLETED` cho xem lại) trên từng request. Không cho học sinh ngoài lớp bắt đầu/xem đề (`403`), không cho xem kết quả lượt làm bài của học sinh khác (`403`).
- **PARENT:** Kiểm tra đồng thời `parent.children`, `parent.learning` và `assertLinkedChild(parentId, studentId)` trên từng request (không yêu cầu `financialVerified`). Không cho phụ huynh làm bài thay học sinh (`403`). Khi `FamilyLink` bị thu hồi (`REMOVED`), request ngay tiếp theo bị chặn lập tức (`404` chống IDOR).
- **PUBLIC / VERIFIER:** Không có bất kỳ route công khai nào cho đề kiểm tra, câu hỏi hay lượt làm bài; request thiếu/sai token nhận `401`.
- **Cache-Control:** Tất cả route đặt `Cache-Control: private, no-store`.

## 2. Chống lộ đáp án và chống gian lận thời gian/lượt làm bài
- **Chống lộ đáp án ở tầng Schema:** `correctAnswerKey`, `sampleAnswerGuide`, `explanation` đều đặt `select: false` trên `AssessmentQuestion`. Snapshot trong `AssessmentAttempt` không lưu đáp án đúng hay lời giải.
- **Chính sách mở đáp án tách biệt với mở điểm:** Mặc định `showAnswersPolicy: "AFTER_CLOSE"`. Khi đề đang mở hoặc học sinh còn lượt `IN_PROGRESS`, `getStudentAttemptResult` không trả đáp án/lời giải ngay cả khi điểm đã được công bố.
- **Đồng hồ server là nguồn chân lý duy nhất:** `startedAt` và `serverExpiresAt` do Backend ghi; mọi request `PUT /answers` và `POST /submit` đều kiểm tra `clock.getNow() >= attempt.serverExpiresAt` tại Backend, không tin đồng hồ Frontend.
- **Chống mở nhiều lượt song song & nộp trùng:** Partial unique index `(assessmentId, studentId)` với `status: "IN_PROGRESS"` + transaction + CAS `{ _id, status: "IN_PROGRESS" }` + `Idempotency-Key`.
- **Không lộ điểm nháp:** Trạng thái `GRADED` luôn hiển thị như "Đã nộp / Chờ công bố" và ẩn `totalScore`, `normalizedScore10`, `teacherFeedback` với cả Học sinh và Phụ huynh cho đến khi chuyển sang `PUBLISHED`.
