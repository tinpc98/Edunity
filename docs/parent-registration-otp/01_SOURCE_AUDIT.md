# Kiểm tra mã nguồn trước triển khai

Workspace `BE-2` bắt đầu ở commit `cf5e81c8` với cây làm việc sạch. Backend dùng Express, MongoDB/Mongoose, JWT ngắn và refresh token lưu hash. Frontend dùng React, Ant Design và TanStack Query.

| Luồng | Mã đang sở hữu nghiệp vụ | Hiện trạng |
| --- | --- | --- |
| Đăng ký, đăng nhập và mật khẩu | `authController`, `authTokenService`, `passwordResetService`, `User` | Tất cả đăng ký cũ dùng email và mật khẩu. Email có unique index thông thường. Quên mật khẩu dùng email. Đăng ký học sinh hiện có kích hoạt tài khoản ngay. |
| Gia đình | `FamilyInvite`, `FamilyLink`, `familyLinkService`, `learningAccess` | QR/PIN có phiên bản, xác nhận riêng và kiểm tra link hoạt động khi tải dữ liệu con. `FamilyLink` hiện yêu cầu cả User phụ huynh và invite. |
| Hoàn tiền | `familyRefundVerificationService`, `scheduleRefundService`, `studentTuitionRefundService` | Giấy tờ, OTP và duyệt tài chính có mức xác minh riêng. Hệ thống phải kiểm tra quyền theo từng con. |
| SMS, email, lịch chạy | `smsService`, `passwordResetService`, `aiJobs`, `jobLock` | Twilio đã có cho mã hoàn tiền. Email reset dùng Resend. Chưa có adapter Zalo và chưa có OTP đăng nhập/mời theo số điện thoại. |
| Học tập | `SessionAttendance`, `AssignmentSubmission`, `AssessmentAttempt`, `gradebookService`, `learningProgressService`, `StudentProgressReview` | Có kết quả công bố, mẫu tổng kết, lịch sử và truy cập theo ghi danh. |
| AI | `aiAssistService`, `AiCourseCommentButton` | Có AI hỗ trợ giáo viên viết nhận xét. Commit làm việc chưa có model hoặc endpoint đánh giá AI cuối khóa độc lập. |
| Thông báo | `Notification`, `notificationService`, `notifyLinkedParents` | Có inbox web và chống trùng theo khóa. Chưa có outbox SMS dùng cho người chưa kích hoạt web. |
| Giao diện | `RegisterPage`, `LoginPage`, `StudentFamilyPage`, `ParentChildrenPage`, `ParentAccountPage`, `AdminFamilyPage` | Có các điểm vào để gắn xác nhận theo số điện thoại và giữ bố cục cổng phụ huynh, giáo viên, học sinh hiện hành. |
