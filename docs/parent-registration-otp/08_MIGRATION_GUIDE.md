# Bảo toàn dữ liệu và chuyển chỉ mục email

Các tài khoản hiện có có thể tiếp tục đăng nhập bằng email. Hồ sơ và liên kết QR hiện tại giữ quy trình riêng. Học sinh cũ không có phụ huynh thấy mục bổ sung trong Gia đình. Chủ tài khoản phụ huynh cũ có thể dùng mật khẩu hiện có và OTP số mới để gắn số.

Chạy kiểm tra từ `BackEnd` bằng URI chỉ định rõ. Script không tự đọc MongoDB của ứng dụng.

```powershell
npm.cmd run migrate:parent-phone -- --dry-run
npm.cmd run migrate:parent-phone -- --verify
```

Biến đích là `EDUNITY_PARENT_MIGRATION_URI`. Dry-run trả số học sinh chưa có liên kết, số phụ huynh cũ chưa gắn số, số nhóm email và số điện thoại cũ xung đột, cùng tình trạng các index email. Báo cáo không in email, số điện thoại hay URI.

Sau khi đối chiếu đúng database và xử lý xung đột, lệnh chủ động `npm.cmd run migrate:parent-phone -- --apply --db=<tên-db>` tạo index mới và xác nhận ràng buộc unique trước khi bỏ đúng index email cũ. Lệnh không cập nhật tài khoản hay collection dữ liệu. Trường hợp cấu hình lạ dừng có chủ đích và trả thống kê để Admin xem xét.

Phiên triển khai này kiểm tra migration trên replica set test với tài khoản có sẵn. Database người dùng thật không chạy migration ghi, backfill xác minh hoặc gửi lời mời hàng loạt.
