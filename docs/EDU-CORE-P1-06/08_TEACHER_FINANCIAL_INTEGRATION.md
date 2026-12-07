# Doanh thu, quyết toán và hoàn tiền

Thu học phí đã áp dụng tạo ledger `ENROLLMENT_PAYMENT`. Khoản đến sau khi hủy nằm trong `UNAPPLIED_TUITION_RECEIPT`. Doanh thu thực thu, đang chờ hoàn, đã hoàn và còn lại được tách với thù lao sau phí, khoản chờ quyết toán và số dư khả dụng để rút.

Khi hủy đăng ký theo chính sách, transaction ghi trạng thái chặn trên thù lao và giữ quyết toán. Lệnh rút đã gắn khoản chưa xác nhận chuyển được chuyển sang chờ rà soát. Nếu tiền đã được giải ngân, audit trail ghi yêu cầu đối soát `RECOVERY_REQUIRED`. Khoản đã chi trả được đối soát theo chứng từ và lịch sử của lệnh rút hiện hành.

Chỉ khi hồ sơ hoàn tiền đối soát thành công, nghĩa vụ `REFUND` mới chuyển `COMPLETED`. Khi chuyển khoản cần xử lý lại, số tiền vẫn thuộc khoản chờ hoàn.

API tổng hợp của giáo viên chỉ đọc theo lớp thuộc giáo viên đăng nhập. Giao diện hiển thị số tiền tổng hợp, số dư theo quyết toán hiện hành và lịch sử thù lao. Thông tin thụ hưởng và minh chứng dùng riêng trong luồng hoàn tiền.
