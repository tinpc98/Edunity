# 08. Hồi quy và Tương thích hệ thống

- **Đổi lịch, học bù và tái lập buổi học:**
  - Trong `sessionIncidentService.reviewRescheduleRequest` (cùng transaction đổi lịch), các bài tập `DRAFT`/`PUBLISHED` gắn buổi gốc được tự động cập nhật `sessionId` sang buổi học bù (`MAKEUP`) và lưu `originalSessionId` để truy vết.
  - Trong `sessionService.replanSessions` (lớp `DRAFT`/`NEED_CHANGES`), bài tập được ánh xạ theo thứ tự sang buổi mới hoặc giữ ở cấp `classId` (`sessionId = null`) nếu buổi bị bỏ — tuyệt đối không xóa bài tập hay bài nộp.
- **Lớp hoàn thành, lớp hủy và chuyển lớp:**
  - Lớp đã `COMPLETED` hoặc `CANCELLED` chặn nộp bài mới (`409 CLASS_NOT_ACCEPTING_SUBMISSIONS`) nhưng vẫn bảo toàn lịch sử bài nộp và điểm đã công bố.
  - Khi học sinh chuyển lớp (`TRANSFERRED`), không sao chép bài nộp hay điểm số sang lớp đích; roster bài tập lớp cũ vẫn giữ các học sinh đã từng nộp bài để không làm sai lệch mẫu số lịch sử.
- **Cô lập lớp Demo (`isDemo`):**
  - Mọi `Assignment` và `AssignmentSubmission` của lớp demo đều gắn `isDemo: true`.
  - Danh sách bài tập tổng hợp của học sinh (`/api/student/assignments`), góc nhìn phụ huynh (`/api/parent/children/:studentId/assignments`), job nhắc hạn (`sendAssignmentDeadlineReminders`) và helper tổng hợp điểm (`getPublishedAssignmentScores`) đều loại trừ `isDemo: true`.
- **Thông báo & Chống gửi trùng:**
  - Tái sử dụng `notificationService.notify` và `notifyLinkedParents` với `dedupeKey` cho 5 sự kiện: `ASSIGNMENT_PUBLISHED`, `ASSIGNMENT_DUE_SOON`, `ASSIGNMENT_RETURNED`, `ASSIGNMENT_GRADED`, `ASSIGNMENT_GRADE_UPDATED` (cùng `ASSIGNMENT_SUBMITTED` tới giáo viên).
  - Tác vụ nhắc hạn trước 24 giờ được tích hợp vào `maintenanceJob.js` chạy dưới `JobLock` sẵn có.
- **Bảo toàn các phân hệ hiện có (Prompt 02–05 & Tài chính):**
  - Không thay đổi PayOS, thanh toán, học bổng, hoàn tiền, đối soát, doanh thu giáo viên, LiveKit, điểm danh, cơ chế giải ngân (`financialSettlementJob`) hay các feature flag vận hành.
