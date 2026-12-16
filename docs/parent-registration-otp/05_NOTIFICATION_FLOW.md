# Thông báo và báo cáo học tập

- Lời mời chỉ có văn bản chung và đường dẫn xác nhận. Hệ thống tạo bản ghi trước khi gửi. Tiến trình worker lưu `SENT` sau khi nhà cung cấp nhận yêu cầu và trả mã tin nhắn. Inbox trong Edunity dùng `DELIVERED` khi ghi thành công.
- Tại thời điểm gửi, worker xác minh liên kết, tài khoản, số đã kiểm tra, consent theo con và tùy chọn thông báo. Phụ huynh chưa mở tài khoản web vẫn nhận SMS nếu đủ điều kiện. Tùy chọn in-app cũng áp dụng cho các thông báo học tập tùy chọn do luồng Gia đình hiện có phát.
- Bộ thu sự kiện đọc dữ liệu hiện có từ ghi danh, thanh toán, lịch, điểm danh đã chốt, bài chưa nộp, thông báo điểm công bố, đánh giá giáo viên, tổng kết và yêu cầu hoàn tiền. Cảnh báo vắng/muộn chạy sau khi điểm danh được chốt từ buổi thực sự đã mở.
- Báo cáo hàng tuần mặc định Chủ nhật 20:00 giờ Việt Nam. Số buổi, bài đã làm và điểm theo tuần lấy từ nguồn học tập. Mức chênh lệch chỉ hiện khi có điểm công bố cả hai tuần. Các con cùng số được tổng hợp trong một tin theo kênh.
- Tin cuối khóa chỉ được tạo từ `FINAL_SUMMARY` đã công bố, của lớp hoàn thành. Tin SMS tóm tắt và dẫn tới cổng phụ huynh. Bảng điểm, nhận xét và lịch học đầy đủ nằm trong hồ sơ được phân quyền.
- Bộ thu đánh giá AI kiểm tra kết quả và quyền công bố khi model `FinalReportAiEvaluation` có mặt trong ứng dụng. Phiên bản hiện tại có nhận xét giáo viên với tùy chọn trợ lý AI viết nháp. Nguồn AI cuối khóa độc lập chưa có trong nhánh này.
- Lần bật job đầu đặt mốc thời gian hiện tại. Sau đó bộ thu xử lý cửa sổ tối đa một ngày để phù hợp với thông báo ngắn hạn. Job gắn khóa duy nhất theo liên kết, sự kiện, nguồn và kênh, với báo cáo tuần gắn theo hồ sơ liên hệ.
- Timeout hoặc mất tiến trình sau khi gửi được đánh dấu giao nhận chưa rõ. Worker giữ trạng thái này để tránh gửi trùng. Tin thất bại xác định do cấu hình thiếu hoặc bị nhà cung cấp giới hạn có số lần thử hữu hạn.
