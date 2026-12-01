# Schema và dry-run

Các trường mới là tùy chọn hoặc có mặc định an toàn. Lớp có `minimumEnrollment` trống tiếp tục được nhận diện là lớp cũ. `scheduleVersion` mặc định 0. Tạo riêng `ClassScheduleChange` và `ClassScheduleConsent`, có khóa duy nhất theo lớp hoặc đăng ký và phiên bản. `RefundCase.originKey` dùng unique sparse để bảo toàn hồ sơ cũ thiếu khóa.

`Payment.refundRevision` là điểm khóa ghi cho tạo và duyệt hoàn phí theo khoản thu. Lần xử lý đầu tự bổ sung trường nếu giao dịch cũ chưa có.

Khi chuẩn bị staging, dùng tài khoản MongoDB chỉ đọc với biến `P106_PREFLIGHT_MONGO_URI`, rồi chạy `node scripts/classEnrollmentPreflight.js` từ Backend. Script trả số lượng lớp có hoặc chưa có chính sách, lớp đang tuyển sinh thiếu hạn chốt, lớp chưa có bản chụp và số bản ghi lịch, xác nhận, hoàn phí. Script tắt tự tạo collection và index.

1. Lưu kết quả preflight trước rollout. Xem các dòng bất thường trong staging và đối chiếu với nguồn đã biết.
2. Quản lý index mới qua quy trình DB hiện có, giữ các ràng buộc ledger và thanh toán đang dùng.
3. Chạy lại preflight sau rollout và xác nhận lớp cũ vẫn không được gắn ngưỡng, không có hồ sơ hoàn tiền do rollout tự sinh.
4. Thử một lớp mới trong staging. Đối chiếu Enrollment, biên nhận, hồ sơ hoàn phí và log.

Không cần cập nhật hàng loạt dữ liệu cũ. Chọn phạm vi và xác minh dữ liệu trước khi áp chính sách cho lớp đã mở. Sao lưu theo quy trình hiện hành trước khi triển khai thay đổi index.
