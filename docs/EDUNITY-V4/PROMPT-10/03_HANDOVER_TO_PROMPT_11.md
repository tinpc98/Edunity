# 03. Bàn giao sang Prompt 11

## Chức năng và điều kiện giữ khi tích hợp

- Trang Học tập dùng chung phép tính bảng điểm với Prompt 09. Cổng phụ huynh giữ đường dẫn hiện tại và thêm bộ chọn con. Đường dẫn bài tập và kiểm tra dùng mã đích, vẫn kiểm tra quyền người học ở API chi tiết.
- Khi hiển thị điểm khóa đã tổng kết, dùng snapshot của bản công bố gần nhất, kể cả khi `needsUpdate` đang bật. Giữ cửa sổ sửa điểm 7 ngày và quyền Admin mở tạm của Prompt 09 khi bổ sung luồng mới.
- Dashboard học tập chỉ liệt kê lớp hợp lệ và ghi danh `CONFIRMED` hoặc `COMPLETED`. Điểm của lớp cũ vẫn thuộc lớp gốc. Cần đánh giá riêng chính sách nếu sau này muốn cho người học xem lịch sử sau khi rời lớp.
- Chi phí đọc dữ liệu giao dịch ở chế độ tổng hợp. Chứng từ, ngân hàng và quyền của người thanh toán gốc tiếp tục đi qua tuyến tài chính hiện hành. Tổng quan không dùng `financialVerified` làm điều kiện cấp quyền học tập.

## Nghiệm thu và hồi quy Prompt 12

- Chạy toàn bộ Jest và Playwright sau khi hợp nhất các Prompt. Bảy lỗi nền gồm `verification-organization.spec.ts` ×5, `class-enrollment-policy.spec.ts` ×1 và `class-schedule-picker.spec.ts` ×1.
- Kiểm tra snapshot và cửa sổ 7 ngày của Prompt 09 ở các ca chỉnh sửa liên tiếp, đồng thời có học sinh hoàn thành, học sinh chuyển lớp và phụ huynh bị thu hồi liên kết. Đối chiếu quyền lịch sử của lớp đã hủy và ghi danh mất hiệu lực theo chính sách.
- Kiểm tra trình bày tại desktop và mobile với nhiều lớp, lớp không có dữ liệu, nhiều điểm công bố cùng ngày và phụ huynh nhiều con. Đo thời gian trả API với hồ sơ học tập dài. Kiểm tra dữ liệu chi phí có nhiều lần hoàn một phần và lịch sử thiếu tham chiếu nguồn.
- Đối chiếu PayOS, hoàn trả, học bổng, doanh thu và quyền người thanh toán khi chạy hồi quy tài chính tổng thể.
