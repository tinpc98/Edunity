# 09. Hồi quy và tương thích

- Khi tạo lại lịch lớp nháp, nội dung, mục tiêu và tài liệu chuyển theo thứ tự sang các slot kế tiếp. Nếu bỏ slot còn dữ liệu, bản ghi được giữ trạng thái hủy để bảo toàn lịch sử. Lịch đã khóa tiếp tục dùng quy trình đổi giờ và học bù hiện có.
- Buổi học bù nhận nội dung và tài liệu từ buổi nguồn, gồm phần công bố. Progress tính slot hiệu lực, bỏ buổi bị hủy hoặc đã thay thế. Dữ liệu demo được loại khỏi tiến độ chính thức.
- Lớp hoàn thành và ghi danh `COMPLETED` tiếp tục đọc tài liệu đã công bố. Không sao chép hoàn thành, điểm danh hoặc nội dung sang lớp đích khi chuyển lớp. Thanh toán, chuyển lớp, hoàn tiền, học bổng và giải ngân tiếp tục theo các service hiện hành.
- Mốc V3 cho phép đăng ký đúng tại `enrollmentEnd` và đóng từ thời điểm kế tiếp. V4 đóng ngay tại `enrollmentEnd`. Frontend mang `enrollmentPolicyVersion` từ dữ liệu lớp và áp dụng cùng điều kiện với Backend. Hợp đồng thanh toán và cờ vận hành không thay đổi.
- Rà tàn dư LMS theo `docs/audits/chau-remove-lms`. `ClassCurriculumTab` được sửa vì chỉ hiện cảnh báo cố định. `Message.js` và `StudentPaymentsPage.tsx` giữ nguyên phạm vi hiện có. `StudentPaymentHistoryPage` và `/me/payments` từ Prompt 04 tiếp tục hoạt động.
