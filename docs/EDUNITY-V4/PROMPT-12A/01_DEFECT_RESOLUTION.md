# 01. Xử lý lỗi tồn đọng Prompt 12A

Đầu vào bàn giao gồm năm lỗi trong `verification-organization.spec.ts`, một trong `class-enrollment-policy.spec.ts` và một trong `class-schedule-picker.spec.ts`. Bản nền dùng mã workspace tại `c50411a` trước khi sửa. Ba spec có tám ca, trong đó có ca STAFF bị chặn vốn thuộc phạm vi hồi quy của spec đối tác.

| Ca trong báo cáo tồn đọng | Kết quả trên bản nền | Phân loại và xử lý |
| --- | --- | --- |
| Admin xem bảng đối tác và mở chi tiết | FAIL | Fixture dùng một phản hồi phân trang cho cả danh sách thành viên và nhật ký. API `GET /admin/verification-organizations/:id/audit-logs` trả mảng. Fixture trả đối tượng khiến trang gọi `.map()` trên sai kiểu và rơi vào giao diện lỗi. |
| Admin mở biểu mẫu tạo đối tác và tài khoản phụ trách | PASS | Các locator hộp thoại, mục thông tin và trường biểu mẫu khớp giao diện hiện hành. Báo cáo cũ chỉ nêu nguyên nhân theo nhóm, nên ca này được đóng bằng chạy lại. |
| Verifier mở tổng quan | PASS | Fixture dữ liệu rỗng và locator lời chào khớp giao diện hiện hành. Kiểm tra KPI, thông báo chưa có hồ sơ và liên kết đến danh sách đã qua. |
| Trưởng nhóm mở hồ sơ đơn vị và danh sách nhân sự | PASS | Tiêu đề, phạm vi phụ trách và danh sách đọc được khớp giao diện hiện hành. Kiểm tra ẩn thao tác mời mới đã qua. |
| Người được mời mở trang kích hoạt trên mobile | PASS | Mock xác thực lời mời, tiêu đề, trường mật khẩu và nút kích hoạt khớp giao diện hiện hành. |
| Học sinh phản hồi dời lịch, phụ huynh có quyền xác nhận và xem hoàn học phí | PASS | Timeout điều hướng ghi trong báo cáo cũ không tái hiện. Fixture đã cố định thời gian và đối chiếu ngày tại Việt Nam. Luồng xác nhận phụ huynh và hạn chế dữ liệu phía học sinh đều qua. |
| Giáo viên chọn giờ, phút và lưu nháp lớp | PASS | Thiếu khóa học trong fixture cũ không tái hiện. Workspace hiện có khóa học, quyền dạy theo khối, hợp đồng và đồng hồ cố định. Ca này qua đến bước xác nhận payload. |

Nguồn đối chiếu lỗi lịch sử là [kết quả Prompt 05](../PROMPT-05/08_TEST_RESULTS.md) và [bàn giao Prompt 11](../PROMPT-11/03_HANDOVER_TO_PROMPT_12.md). Bản bàn giao ghi số lỗi theo spec và không có log đầy đủ của từng ca. Kết quả bản nền nêu trên đến từ lần chạy Prompt 12A.

## Thay đổi

- `FrontEnd/e2e/verification-organization.spec.ts` mock riêng thành viên theo đường dẫn và giữ dữ liệu phân trang. Nhật ký hoạt động có phản hồi mảng rỗng theo đúng hợp đồng API.
- Ca Admin kiểm tra URL chi tiết, tiêu đề và mã đơn vị trong tab thông tin. Ca này cũng mở tab nhật ký và kiểm tra trạng thái rỗng, qua đó xác nhận fixture nhật ký đi qua đúng màn hình.
- Đối chiếu hợp đồng tại `BackEnd/src/controllers/verificationOrganizationController.js`, `FrontEnd/src/services/verificationOrganization.service.ts` và `FrontEnd/src/features/admin/verificationOrganizations/VerificationOrganizationDetailPage.tsx`. Phần chỉnh sửa chỉ nằm trong Playwright. Toàn bộ test và ngưỡng timeout gốc được giữ.

Trước sửa, ca Admin thất bại khi tìm mã đơn vị và giao diện ghi lỗi `.map is not a function`. Sau sửa, cả tám ca của ba spec qua trong 25,9 giây. Xem [bằng chứng đã lược dữ liệu](evidence/01_SANITIZED_TEST_RESULTS.md).
