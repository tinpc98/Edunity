# Bàn giao EDUNITY-PARENT-02

Đăng ký Student mới có bước khai báo phụ huynh. Backend chuẩn hóa số Việt Nam, tạo hồ sơ liên hệ, lời mời và outbox. Phụ huynh có thể xác nhận qua OTP và đồng ý theo từng học sinh, sau đó nhận tin hoặc kích hoạt tài khoản web. Tài khoản web hỗ trợ OTP, mật khẩu, khôi phục và đổi số. Liên kết web làm việc với dashboard gia đình và quyền học tập hiện có.

## Demo

Phiên test sử dụng `http://127.0.0.1:4181/login/parent` và MongoDB riêng `edunity_dev_parent_otp`.

| Số demo | Trạng thái khi bàn giao |
| --- | --- |
| `0987000271` | Đã đồng ý nhận thông báo cho một con, chưa kích hoạt web |
| `0987000272` | Có tài khoản OTP, một con, chưa đặt mật khẩu |
| `0987000273` | Có tài khoản mật khẩu và hai con |
| `0987000274` | Đang chờ xác nhận, lời mời nằm trong inbox local |
| `0987000275` | Đã từ chối |

Tài khoản học sinh mẫu dùng domain `@edunity.example`. Script in đầy đủ email theo từng tình huống. Mật khẩu ở `BackEnd/storage/parent-phone-demo/edunity_dev_parent_otp/demo.password`. OTP và lời mời gửi vào `BackEnd/storage/parent-phone-demo/edunity_dev_parent_otp/inbox`. Các route chính gồm `/register`, `/login/parent`, `/student/parents`, `/parent/children`, `/parent/account` và `/admin/family`.

**PASS** với 225 bài kiểm thử backend, 1 bài Chromium, build và lint frontend. Đã xác minh phục hồi đăng ký trên standalone và chạy seed lặp lại trên replica set demo. [Kết quả kiểm thử](09_TEST_RESULTS.md)

## Tệp bàn giao

- Backend API và xác thực gồm `src/routes/parentPhoneRoutes.js`, `src/routes/authRoutes.js`, `src/controllers/authController.js`, `src/services/parentPhoneAuthService.js` và `src/services/parentOtpService.js`.
- Backend liên kết, vận chuyển và lịch ảnh hưởng trực tiếp gồm `src/services/parentPhoneLinkService.js`, `src/services/parentNotificationService.js`, `src/services/parentDeliveryProvider.js`, `src/services/familyLinkService.js`, `src/services/familyRefundVerificationService.js`, `src/services/smsService.js`, `src/utils/vietnameseMobile.js`, `src/jobs/parentNotificationJobs.js`, `src/app.js`, `src/server.js` và `src/config/env.js`.
- Model và script gồm `src/models/parentRegistrationModels.js`, `User.js`, `FamilyLink.js`, `index.js`, `scripts/migrateParentPhoneIndex.js`, `scripts/seedParentPhoneDemo.js`, `.env.example` và `package.json`. [Chi tiết cơ sở dữ liệu](02_DATABASE_CHANGES.md)
- Frontend có `src/features/auth/ParentPhoneAccessPage.tsx`, `RegisterPage.tsx`, `LoginPage.tsx`, `src/features/family/ParentOtpFields.tsx`, `ParentPhonePanels.tsx`, `ParentPhoneSettings.tsx`, `parentPhoneApi.ts`, `StudentFamilyPage.tsx`, `ParentChildrenPage.tsx`, `ParentAccountPage.tsx`, `AdminFamilyPage.tsx`, `familyApi.ts`, `src/app/router.tsx` và `src/types/auth.ts`.
- Kiểm thử mới nằm ở `BackEnd/tests/parentPhoneRegistration.test.js` và `parentPhoneRegistration.browser.test.js`. Các fixture đăng ký hợp lệ được cập nhật trong `platform.test.js` và `security.test.js`, nhóm route public được đánh dấu trong `authorization.test.js`. [Kết quả kiểm thử](09_TEST_RESULTS.md)

## Phạm vi còn lại

- **NOT RUN** với gửi SMS Twilio thật hay trạng thái giao nhận từ callback thật. Nhà cung cấp cần thông tin gửi được phê duyệt và ngân sách vận hành. [Cấu hình nhà cung cấp](07_PROVIDER_CONFIGURATION.md)
- **BLOCKED** với Zalo, xác nhận SMS hai chiều và sự kiện đánh giá AI cuối khóa độc lập. Việc cấp quyền thủ công cho trường hợp không có smartphone cần quy trình chứng cứ được Edunity phê duyệt. [Luồng thông báo](05_NOTIFICATION_FLOW.md)
- Email hiện có của phụ huynh được giữ và hiển thị. Việc thêm một email mới chưa có luồng xác thực email trong trang cài đặt.
- Xác nhận qua SMS chỉ chứng minh quyền kiểm soát số, nên quyền tài chính vẫn do luồng xác minh hiện có kiểm tra. Migration và demo mới chỉ được chạy trên MongoDB cô lập. [Hướng dẫn migration](08_MIGRATION_GUIDE.md)
