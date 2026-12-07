# Hoàn học phí

Hồ sơ dùng chung `RefundCase`. Các nguồn mới là `CLASS_CANCELLED_LOW_ENROLLMENT`, `SCHEDULE_CHANGE_DECLINED`, `SCHEDULE_CHANGE_EXPIRED` và `LATE_PAYMENT_AFTER_CANCELLATION`. Lớp FREE và khoản giữ chỗ chưa thu tiền không phát sinh hồ sơ hoàn học phí.

Mức hoàn dựa trên khoản thu đã xác nhận trừ khoản đã hoàn và khoản đang giữ cho hồ sơ còn hiệu lực. Ledger ghi danh là căn cứ ưu tiên. Khi dữ liệu cũ có một Payment hoàn tất duy nhất gắn với đăng ký và không có biên nhận chưa phân bổ, có thể dùng Payment làm căn cứ. Dữ liệu mơ hồ cần đối soát.

`originKey` duy nhất theo Payment cho khoản thu đã ghi danh và theo BankTransferEvent cho tiền đến sau khi hủy. Kiểm tra số tiền, cập nhật nghĩa vụ và tạo hồ sơ trong transaction. Khoản đến muộn ghi vào `UNAPPLIED_TUITION_RECEIPT` và tạo hồ sơ đối soát. Đăng ký giữ trạng thái đã hủy. Thanh toán hoặc hoàn phí hoàn thành vẫn lưu trên ledger.

Hồ sơ mới đi qua kiểm tra, phê duyệt, nhận xử lý chuyển khoản, nộp chứng từ và xác minh độc lập. Nếu xác minh chưa có ghi nợ, hồ sơ có thể chuyển `TRANSFER_FAILED`. Admin khác xác nhận căn cứ trước khi đưa lại vào hàng chờ. Khoản đang đối soát chứng từ giữ nguyên trạng thái chờ xác minh.
