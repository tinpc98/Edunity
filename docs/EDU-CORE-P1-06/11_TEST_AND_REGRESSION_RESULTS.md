# Kết quả kiểm thử

## Tích hợp backend

Nhóm hồi quy chọn lọc đạt **204/204** trên MongoDB replica set riêng do bộ test dựng. Các suite gồm `classEnrollmentPolicy`, `teacherClassFlow02`, `classLifecycleRegression`, `enrollment`, `adminRefundManagementV2`, `adminTeacherPayoutWorkflowV3`, `teacherSettlement.pr7`, `smartClassroomAndIncidents`, `sessionAttendanceBaseline` và `cur09EnrollmentSnapshotFinance`. Sau khi bổ sung kiểm tra lịch cá nhân, chạy lại ba suite P1-06, enrollment và điểm danh trong nhóm mở rộng, cả ba đều qua.

- Sĩ số và lịch gồm mặc định, chỉnh nháp, vượt sức chứa, hạn chốt từ buổi đầu, lịch trùng, chặn dời lần nữa, lớp cũ và lớp đã bắt đầu, đề nghị chưa duyệt tại hạn và hai lần nhắc.
- Xác nhận và đồng thời gồm từ chối lặp, hết hạn lặp, lịch cá nhân trước và sau khi đồng ý, phản hồi đúng thời điểm hết hạn, đăng ký phiên bản cũ và đăng ký hoặc phê duyệt đồng thời với tác vụ chốt.
- Hoàn tiền gồm hủy miễn phí, hủy có học phí, căn cứ hoàn từng phần, nộp chứng từ riêng tư, hai Admin duyệt hoặc nhận xử lý đồng thời, xử lý lại bởi Admin khác và hồ sơ học viên che số tài khoản.
- Quyết toán gồm khoản rút đã gắn thù lao bị giữ khi phát sinh hủy, yêu cầu rút đồng thời với hoàn tiền, thông tin tổng hợp chỉ cho chủ lớp và giữ lịch sử ledger. Thao tác tạo hồ sơ thủ công chạy cùng cron chỉ ghi một hồ sơ cho cùng số tiền.
- Webhook của tình huống mới dùng sự kiện đã xác thực giả lập ở biên xử lý PayOS. Test kiểm tra một biên nhận và một hồ sơ sau khi gửi lặp.
- Dry-run chạy hàm thống kê trên dữ liệu test và kiểm tra lớp cũ không bị đổi.

## Hồi quy PayOS và thanh toán cũ

Bốn lỗi dưới đây đã được tái hiện khi chạy bản `0f42133` trong bản sao tạm có cùng dependency và biến môi trường test. Chúng nằm ngoài ca kiểm thử P1-06 mới.

| Suite | Hiện tượng trên baseline |
|---|---|
| `payosDispatch.pr3` | Test QR tài trợ hết hạn nhận `DISPATCHED` thay vì `EXPIRED_PAYMENT` |
| `payosWebhook.pr2` | Test QR học phí hết hạn nhận `READY_FOR_DISPATCH` thay vì `EXPIRED_PAYMENT` |
| `payosSafetyHardening.pr5` | Fixture tạo hai học bổng thiếu `code`, lỗi unique index |
| `payment` | Test mock webhook tài trợ gọi collection khi kết nối MongoDB chưa được thiết lập |

Baseline đạt 108 và lỗi 4 ca trong nhóm này. Lần chạy mở rộng cuối đạt 149 và lỗi đúng 4 ca đó khi chạy cùng các suite P1-06, enrollment và điểm danh. Dữ liệu giao dịch và lịch sử staging dùng cho demo cần được kiểm tra riêng.

## Frontend

`npm run build` chạy TypeScript và Vite thành công, có cảnh báo kích thước bundle và import động của Vite. `npm run lint` chạy Oxlint thành công với 7 cảnh báo trong các màn hình chiến dịch và học bổng. Kiểm tra cú pháp JavaScript các file Backend thay đổi và `git diff --check` đều qua.

Hai ca E2E Chrome dùng API fixture đều qua. Ca wizard kiểm tra mặc định 3, sửa ngưỡng, lịch và hạn chốt. Ca học viên kiểm tra xem ca dời, xác nhận từ chối và mở timeline hoàn tiền trên trang đang được router sử dụng.

Thanh toán qua PayOS thật, chuyển khoản ngân hàng thật, kiểm thử toàn bộ báo cáo tài chính trên dữ liệu staging và đánh giá một lệnh rút trực tiếp cùng lúc với webhook thật vẫn cần được nghiệm thu.
