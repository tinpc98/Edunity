# API phụ huynh theo số điện thoại

Các route có tiền tố `/api`. Thành công trả `{ success, data }`. OTP, link, mật khẩu và hồ sơ gia đình dùng phản hồi private, no-store.

| Phạm vi | Phương thức và đường dẫn |
| --- | --- |
| Đăng ký Student | `POST /auth/register/student` hoặc `POST /auth/register` với role STUDENT. Payload có `dateOfBirth`, `schoolGrade` và `parent: { phone, relationship, fullName? }`. |
| Đăng nhập | `POST /auth/parent/request-otp`, `/verify-otp`, `/login` theo tiền tố `/auth/parent`. |
| Mật khẩu | `POST /auth/parent/setup-password`, `/forgot-password`, `/verify-reset`, `/reset-password`. Thiết lập lần đầu yêu cầu phiên PARENT và proof. |
| Đổi số | `POST /auth/parent/phone/{new,current}/{request-otp,verify-otp}` và `POST /auth/parent/phone/change`. |
| Xác nhận lời mời | `POST /parent-links/invitation/{preview,request-otp,verify-otp,accept,reject}`. Trước OTP trả số đã che. Accept yêu cầu proof và lựa chọn `notifications`. |
| Yêu cầu website | `GET /parent/link-requests`, `POST /parent/link-requests/:id/{accept,reject}`. Một lần xác nhận theo từng hồ sơ. |
| Tùy chọn | `GET/PATCH /parent/notification-preferences`, hỗ trợ chọn kênh chung và consent mỗi liên kết. |
| Student | `GET/POST /student/parent-links`, `PUT /student/parent-links/:id`, `POST /student/parent-links/:id/{resend,change-request}`. |
| Admin | `GET /admin/parent-links`, `GET /admin/parent-links/:id/history`, `POST /admin/parent-links/:id/{resend,review}`. Thao tác có lý do và audit log. |

Yêu cầu OTP hợp lệ nhận `challengeId`, `expiresAt` và `resendAfterSeconds`. Gửi `challengeId` và `code` khi xác thực. Các proof sử dụng ngắn hạn qua request body. Lỗi tiêu biểu gồm `PARENT_OTP_INVALID`, `PARENT_OTP_RATE_LIMITED`, `PARENT_PHONE_CONFLICT` và `PARENT_DELIVERY_UNAVAILABLE`. API học tập và hoàn tiền hiện tại tiếp tục kiểm tra vai trò, quyền và liên kết khi đọc dữ liệu.
