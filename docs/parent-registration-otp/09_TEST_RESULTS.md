# Kết quả kiểm thử ngày 16/12/2026

| Trạng thái | Phạm vi | Kết quả |
| --- | --- | --- |
| PASS | Backend chức năng mới | 9 bài kiểm thử đăng ký đồng thời, chuẩn hóa và dùng chung số, mời, OTP một lần và sai mục đích, xác nhận riêng, từ chối, email cũ, thay đổi số, mật khẩu, thu hồi phiên và quyền xem, outbox, điểm danh, điểm công bố, báo cáo tuần và migration. |
| PASS | Chromium với backend và MongoDB test | 1 bài end-to-end qua đăng ký hai bước, quay lại giữ dữ liệu form, xác nhận lời mời trên mobile, đăng nhập OTP, thiết lập mật khẩu, xem đúng con đã liên kết và đăng nhập lại bằng số. Tin nhắn dùng inbox local. |
| PASS | Hồi quy API | 216 bài trong 15 suite về đăng nhập và phân quyền, QR, xác minh và hoàn tiền, chính sách ghi danh, thanh toán sandbox, điểm danh, bài kiểm tra, gradebook, bảng tiến độ và AI hiện có. |
| PASS | Standalone | Đăng nhập trước phục hồi bị từ chối. Gửi lại với thông tin gốc hoàn tất đúng một tài khoản, một liên kết và một job. Worker giữ lời mời khi tài khoản còn chờ và gửi đúng một lần sau khi phục hồi. |
| PASS | Demo replica set | Tạo và xác minh 5 hồ sơ liên hệ, 6 học sinh, 6 liên kết, 2 tài khoản phụ huynh web. Chạy seed lại cho kết quả tương đương, số tin trong inbox giữ nguyên 12. |
| PASS | API demo đang chạy | Đăng nhập bằng số và mật khẩu trả đúng hai con. Kiểm tra cả hai liên kết chưa có quyền hoàn tiền. |
| PASS | Build frontend | `npm run build` gồm TypeScript và Vite. `npm run lint` không có lỗi, còn cảnh báo sẵn có. |
| PASS | Kiểm tra backend | Import Express app, `node --check` tệp mới và thay đổi. Repository không khai báo script build backend riêng. |
| NOT RUN | Twilio thật | Adapter được kiểm tra theo hợp đồng API và test giả lập lỗi. Không gửi SMS thật. |
| BLOCKED | Zalo và SMS hai chiều | Thiếu cấu hình dịch vụ, template, quyền gửi hoặc webhook chiều vào. |
| BLOCKED | Tích hợp AI độc lập thực tế | Bản source đang làm việc chưa có module lưu và công bố đánh giá AI cuối khóa độc lập. Bộ thu đã được kiểm thử với bản ghi fixture có và chưa công bố. |
| NOT RUN | Toàn bộ regression | Kết quả ở trên là các suite được chọn. LiveKit và PayOS với dịch vụ thật ngoài phạm vi kiểm thử cục bộ lần này. |

Mọi thao tác ghi sử dụng MongoDB test hoặc database demo riêng `edunity_dev_parent_otp`. Bài kiểm thử index so sánh tài khoản email trước/sau và xác nhận dữ liệu nguyên vẹn. Tin nhắn chỉ vào hộp thư cục bộ. Các tình huống gửi lỗi giữ nguyên tài khoản học sinh.

Ảnh Chromium nằm tại `BackEnd/storage/parent-phone-tests/screenshots`. Ảnh trường OTP được chụp trước khi nhập mã.

## Chạy lại chức năng và trình duyệt

```powershell
Set-Location FrontEnd
$env:VITE_API_BASE_URL = '/api'
npm.cmd run build
npm.cmd run lint
Set-Location ../BackEnd
$env:EDUNITY_PARENT_BROWSER_DIST = (Resolve-Path ../FrontEnd/dist).Path
npm.cmd test -- --runInBand tests/parentPhoneRegistration.test.js tests/parentPhoneRegistration.browser.test.js
```

Có thể dùng `EDUNITY_TEST_MONGO_TMP` trỏ thư mục có quyền ghi cho MongoDB test trên Windows, dùng `MONGOMS_SYSTEM_BINARY` nếu binary có sẵn và `EDUNITY_PARENT_BROWSER_SCREENSHOTS` để lưu ảnh.
