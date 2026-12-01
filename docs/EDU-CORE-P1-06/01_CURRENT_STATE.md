# Hiện trạng trước khi triển khai P1-06

Đối chiếu nhánh `BE-2` tại `0f42133` và phần xử lý thiếu sĩ số đang có trong working tree. Bản nháp có ngưỡng mặc định, chốt đăng ký, đề nghị dời theo số ngày và hủy bằng transaction. Phiên bản đó đếm toàn bộ `CONFIRMED` sau dời lịch, giữ lớp khi đề nghị còn chờ duyệt và chưa có xác nhận theo học viên.

| Khu vực | Nguồn đang dùng | Phần tái sử dụng |
|---|---|---|
| Tạo lớp và lịch | `Class`, `Session`, `teacherClassService`, `adminClassService`, `sessionService`, `sessionIncidentService` | Wizard 4 bước, quyền dạy, hợp đồng, ngưỡng giá, khóa lịch theo giáo viên và LiveKit |
| Tuyển sinh | `Enrollment`, `enrollmentService`, `reservationService` | Giữ chỗ, giới hạn sức chứa, gia hạn giữ chỗ theo hạn tuyển sinh và kiểm tra trạng thái thanh toán |
| Thanh toán | `Payment`, `payosService`, `payosWebhookService`, `financialDispatchService` | Xác thực PayOS, khử trùng sự kiện, outbox, ledger khoản thu và đối soát |
| Hoàn phí | `RefundCase`, `refundService`, `financeRoutes`, `BankProofRegistry` | Hàng đợi Admin, chuyển khoản thủ công, lưu chứng từ và xác minh độc lập |
| Thu nhập | `TeacherEarning`, `TeacherSettlement`, `Payout`, `settlementService`, `payoutService` | Khoản khả dụng dựa trên thù lao đủ điều kiện và chưa gắn lệnh rút |
| Vận hành | `maintenanceJob`, `sessionLifecycleJob`, `notificationService` | Cron hiện hành, thông báo trong ứng dụng và thử lại tác vụ chưa ghi được |
| Giao diện | Chi tiết lớp giáo viên, quản lý lớp Admin, trang đăng ký lớp, Đơn đăng ký của tôi, Thanh toán & Hoàn tiền, Doanh thu giáo viên | Các điểm điều hướng hiện hành và React Query |

Quy trình đổi một buổi học trong lớp đã bắt đầu vẫn do `SessionRescheduleRequest` xử lý. Đổi giờ khai giảng của lớp áp dụng chính sách cần phiên bản lịch cấp lớp và xác nhận riêng.
