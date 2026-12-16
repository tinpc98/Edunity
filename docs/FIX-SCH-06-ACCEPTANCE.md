# FIX-SCH-06 — Báo cáo nghiệm thu

Ngày cập nhật: 15/12/2026  
Nhánh: `feature/teacher-admin`

## Trạng thái FIX-SCH

| Hạng mục | Trạng thái |
| --- | --- |
| FIX-SCH-01 — giới hạn vai trò và luồng trường đề cử | Đã có trên working tree; giữ nguyên. |
| FIX-SCH-02 — ngân sách, danh sách đề cử, tài khoản và phạm vi học bổng | Đã có trên working tree; giữ nguyên. |
| FIX-SCH-03 — cổng MANAGER và quy trình gửi danh sách | Đã có trên working tree; giữ nguyên. |
| FIX-SCH-04 — quản lý chiến dịch phía Admin | Đã có trên working tree; giữ nguyên. |
| FIX-SCH-05 — chốt và cấp đồng loạt | Đã có trên working tree; giữ nguyên. Test batch, concurrency và privacy liên quan đều chạy trong lượt này. |
| FIX-SCH-06 — minh bạch, AI, đường dẫn và seed demo | Đã triển khai phần mã; chưa nạp dữ liệu vào database và cần nghiệm thu giao diện thực tế. |

## Review 16

- **BUG-SCH-P1-03 — đã xử lý:** AuditLog của lưu nháp, công bố và ẩn báo cáo ghi `actorAdminId`; test xác nhận actor đúng Admin.
- **BUG-SCH-P1-04 — đã xử lý:** API minh bạch tính hạn mức, số đề cử, số hồ sơ được Admin chấp nhận, số suất trả lại, ngày gửi và trạng thái theo từng trường từ `nominationQuotas`, `VerificationBatch`, hồ sơ và báo cáo xác minh hiện có. Không thêm collection thống kê. Số đã cấp chỉ xuất hiện sau batch toàn chiến dịch hoàn tất.
- **BUG-SCH-P1-07 — còn quyết định nghiệp vụ:** Đóng/mở lại và đối soát gây quỹ hiện có; chưa có chính sách hủy riêng cho chiến dịch đề cử. Cần chủ nghiệp vụ xác định: trường hợp nào được hủy trước/sau khi nhận tiền; ai phê duyệt và chứng từ nào cần có; cách xử lý quyên góp đã ghi nhận, khoản hoàn đang chờ, học bổng đã cấp/đã sử dụng và số dư chưa dùng; có cho mở lại sau khi đã phân bổ hoặc gửi đề cử không. Không tự đặt quy tắc hoàn tiền trong FIX-SCH-06.
- **BUG-SCH-P2-03 — đã xử lý:** Knowledge của AI hướng dẫn quy trình trường đề cử, phân biệt nghiệm thu với cấp học bổng và không hướng dẫn hồ sơ tự ứng tuyển, STAFF, chấm điểm hoặc xếp hạng. Hướng dẫn Sponsor chuyển về trang chiến dịch công khai.
- **BUG-SCH-P2-04 — đã xử lý:** Seed không tự tạo Scholarship. Mode `awarded` dùng `scholarshipAwardService` và kiểm tra kết quả có `benefitScope: CAMPAIGN_SCOPE`.
- **V3/Sponsor — đã dọn đường dẫn giao diện:** Cổng `/sponsor/*` điều hướng về chiến dịch công khai; bỏ menu lịch sử đóng góp trong cổng riêng. Route callback PayOS được giữ để không làm hỏng luồng quyên góp hiện có. Dữ liệu lịch sử không bị xóa.

## Thay đổi chính

- Trang công khai nhận dữ liệu tiến độ từng trường cùng số tiền đã gây quỹ, suất chính thức, tổng giá trị đã cấp/đã sử dụng và ngân sách còn lại từ API hiện có. Kết quả đã cấp và trạng thái báo cáo công khai bị ẩn cho chiến dịch nhà trường trước khi batch cấp toàn chiến dịch hoàn tất.
- Bảng tiến độ công khai không đưa định danh học sinh ra ngoài. Danh sách người nhận vẫn dùng endpoint và bộ lọc consent/k-ẩn danh hiện có; không xuất hồ sơ minh chứng, CCCD hay thông tin ngân hàng.
- Học viên xem lịch sử dùng/hoàn lại/chuyển lớp lấy từ `ScholarshipUsage`; phụ huynh dùng endpoint riêng có `parent.payment` và xác thực liên kết con, cùng nguồn số dư và lịch sử này. Cổng MANAGER và Admin tiếp tục đọc từ Scholarship và hồ sơ đề cử hiện có.
- Seed demo có bốn mode `ready-to-nominate`, `ready-to-review`, `ready-to-award`, `awarded`; một MANAGER mỗi trường, không tạo STAFF; chạy khô mặc định, giới hạn URI vào MongoDB local và tên database demo/test. Award dùng service giao dịch hiện có.
- Đã chỉnh fixture minh bạch cũ sang `LEGACY_DIRECT` để các test lịch sử V3 thể hiện đúng loại chiến dịch; không bỏ test hoặc giảm assertion.

## Kiểm thử

- Jest gộp một lượt bằng `--runInBand`: 10 suite gồm family permission, minh bạch, nomination award, award/disbursement, concurrency, nomination, `fixSch02BudgetSecurityFinance`, payment, V4 transfer/refund và `refundReconciliation.pr8` — **10 suite, 227/227 PASS** trong 67.354 giây.
- Lượt gộp dùng MongoMemoryReplSet và thư mục tạm trong workspace; không tái hiện timeout MongoMemory. Lượt thử đầu bị lỗi do thiếu import `VerificationBatch` trong phần API mới; đã sửa, không bỏ test/assertion.
- Seed: chạy khô cả bốn mode với URI `127.0.0.1/edunity_demo`; chỉ in kế hoạch, không kết nối hoặc ghi database.
- Frontend lint: hoàn tất với 18 cảnh báo. TypeScript `tsc -b` và production build: PASS. Vite còn cảnh báo chunk lớn và dynamic import `auth.service.ts`.
- Không chạy toàn bộ Jest, không gọi PayOS, không nạp seed vào database vận hành.

## Hướng dẫn dữ liệu demo

Mở PowerShell tại thư mục `BackEnd`. Ví dụ dưới đây mặc định chỉ chạy dry-run:

```powershell
node scripts/seedScholarshipNominationDemo.js --uri=mongodb://127.0.0.1:27017/edunity_demo
node scripts/seedScholarshipNominationDemo.js --uri=mongodb://127.0.0.1:27017/edunity_demo --mode=ready-to-nominate
node scripts/seedScholarshipNominationDemo.js --uri=mongodb://127.0.0.1:27017/edunity_demo --mode=ready-to-review
node scripts/seedScholarshipNominationDemo.js --uri=mongodb://127.0.0.1:27017/edunity_demo --mode=ready-to-award
node scripts/seedScholarshipNominationDemo.js --uri=mongodb://127.0.0.1:27017/edunity_demo --mode=awarded
```

Chỉ sau khi chủ sở hữu môi trường chọn một MongoDB local dùng riêng cho demo mới thêm `--confirm`. Script từ chối URI remote/Atlas và database không có tên `demo` hoặc `test`; không dùng URI từ `.env`. `ready-to-award` xác nhận liên kết tài khoản bằng service hiện có trước khi nghiệm thu; mode `awarded` dùng service cấp đồng loạt. Bản ghi đóng góp được gắn nhãn dữ liệu demo; script không gọi PayOS.

## Checklist nghiệm thu thủ công

- **Admin:** xem số tiền thực nhận và suất chính thức; xem tiến độ từng trường; nghiệm thu/yêu cầu sửa; xác nhận chưa có kết quả trao trước khi batch hoàn tất; sau cấp xem danh sách toàn chiến dịch, số dư và báo cáo công khai.
- **MANAGER:** xem đúng hạn mức trường; nhập tay/CSV; lưu và sửa nháp; đính kèm, mở xem công văn; gửi đủ, thiếu hoặc 0 học sinh; xác nhận danh sách bị khóa sau gửi và chỉ mở khi Admin yêu cầu.
- **Học sinh:** tài khoản được liên kết xem học bổng, số dư, hạn dùng, phạm vi; thanh toán học phí; kiểm tra hoàn tiền/chuyển lớp V4 không nhân đôi số dư hoặc lượt sử dụng.
- **Phụ huynh:** chỉ xem quyền lợi của con đã liên kết theo quyền hiện có.
- **Công khai/nhà tài trợ:** đóng góp không cần đăng nhập; xem khoản đóng góp theo consent; trước khi cấp không có danh sách hoặc tổng số liệu trao; sau cấp xem tiến độ, trường, kết quả đã được phép và báo cáo tác động; thử hồ sơ không consent để xác nhận ẩn danh.

## Hạn chế chưa xác minh

- Chưa chạy seed `--confirm`, chưa tạo các tài khoản demo trong MongoDB local và chưa kiểm tra đăng nhập thật cho từng vai trò.
- Chưa thực hiện E2E UI/PayOS thực tế; kiểm thử thanh toán và hoàn tiền dùng suite hiện có, không dùng cổng thật.
- Quyết định chính sách hủy chiến dịch/hoàn tiền đang chờ chủ nghiệp vụ như liệt kê tại BUG-SCH-P1-07.
- Cần kiểm tra tay cache trình duyệt, consent người đóng góp/người nhận và nội dung bảng trên màn hình nhỏ.
