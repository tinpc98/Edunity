# 08. Kết quả kiểm thử

Môi trường dùng MongoDB 8.2.6 Replica Set cô lập, Express trên loopback và Chrome cài sẵn. `VITE_API_BASE_URL=/api` dùng khi build. Các ca gia đình V3, V4 và hoàn tiền lấy dữ liệu từ fixture. PayOS được giả lập trong ca checkout. Kết quả dùng ngày 11/12/2026 theo Asia/Saigon.

## Kết quả theo bộ kiểm thử

| Bộ kiểm thử | PASS | FAIL | SKIP |
| --- | ---: | ---: | ---: |
| Jest toàn Backend, lượt đầu | 1.834 | 130 | 2 |
| Jest chạy lại toàn bộ 24 suite thất bại và hai suite gia đình | 203 | 0 | 0 |
| `npm run lint`, `npx tsc -b`, `npm run build` | 3 lệnh | 0 | 0 |
| Jest family V4, Chrome full-stack V4 và schema inventory | 29 | 0 | 0 |
| Jest tích hợp có điều kiện `familyLinkV4.browser.test.js`, `familyBrowser.test.js`, `studentTuitionRefund.test.js` | 7 | 0 | 0 |
| Chrome chạy lại sau khi thêm kiểm tra quyền ở tab tiến độ đang mở | 2 | 0 | 0 |
| Jest gia đình, phân quyền, thanh toán, tuyển sinh và chuyển lớp/hoàn tiền V4 | 143 | 0 | 0 |
| Jest chạy lại chính sách lớp V3 và gia đình V4 sau chỉnh sửa quyền xem hồ sơ đã che | 24 | 0 | 0 |
| Playwright đối chứng Prompt 03 trên Chrome | 51 | 10 | 0 |
| Playwright Prompt 04 trên Chrome | 52 | 9 | 0 |

Lint ghi nhận 11 cảnh báo ngoài phần thay đổi Prompt 04. Build có cảnh báo dynamic import và kích thước bundle. Bản Playwright mặc định thử Chromium đi kèm nhưng môi trường này không khởi chạy được executable mặc định. Đối chứng và kiểm thử lại dùng cùng Chrome cài sẵn và cùng tập 61 ca.

Lượt Jest toàn bộ ghi nhận 89 suite PASS, 24 suite FAIL, 1 suite có điều kiện SKIP. Trong 24 suite thất bại, 21 suite bị ảnh hưởng khi ổ tạm Windows cạn dung lượng và MongoDB báo 0 byte trống hoặc không khởi động. Ba suite còn lại phát hiện hai hồi quy của Prompt 04. `classEnrollmentPolicy.test.js` mất hiển thị thông tin đối soát của học sinh đã che trong V3. `cur10ClassCreationGate.test.js` và `courseLifecycleCur12.test.js` dùng mock `AuditLog.create` không trả tài liệu, trong khi helper mới đọc ID vô điều kiện. Đã sửa hai hồi quy, dọn riêng fixture thử nghiệm sinh trong phiên này và chuyển lượt kiểm lại sang thư mục tạm riêng.

Lượt kiểm lại đạt 26/26 suite, gồm toàn bộ 24 suite từng thất bại và hai suite gia đình. Hai ca bỏ qua có điều kiện ở lượt toàn bộ đã chạy thành công trong lượt tích hợp Chrome. Bảng giữ lại số liệu theo từng lượt chạy để phân biệt lỗi môi trường và kết quả xác minh sau sửa.

## Ánh xạ ca nghiệm thu

| Nhóm ca | Nội dung và bằng chứng |
| --- | --- |
| `TC-FAM-01` và ca 1–7 | API kiểm tra vai trò, mã 6 số, HMAC, 1 mã hoạt động, thu hồi, hết hạn và replay. Chrome giải mã canvas QR và kiểm tra QR chỉ chứa đúng phiên bản, loại và token. |
| `TC-FAM-02` và ca 31 | 10 lần thử và lần thứ 11 bị chặn, dùng chung bộ đếm của preview và gửi yêu cầu. |
| `TC-FAM-03` và ca 8–15 | Preview che thông tin, `PENDING` chặn đọc, xác nhận/từ chối/hủy, thử lại, phát hiện trùng, IDOR và yêu cầu V4 bị chặn ở route duyệt V3. |
| `TC-FAM-04` và ca 16–22 | Trần hai phụ huynh kiểm trên `LINKED`, một phụ huynh nhiều học sinh, nhiều lần duyệt/gửi đồng thời, hủy cạnh tranh duyệt, tương thích trên hai liên kết cũ, mã V3 hết hạn gốc và cutoff chính xác 7 ngày. |
| `TC-FAM-05` và ca 23–26, 30, 32 | Thu hồi và RBAC tại Backend, lịch sử thanh toán của chủ giao dịch, hồ sơ hoàn tiền, che ngân hàng người khác, audit Admin, dedupe thông báo và thông báo phát sau thu hồi. |
| Ca 27–29 | Checkout và xử lý hoàn tiền trong các suite hồi quy, ca trình duyệt học phí có điều kiện và các ca V4 chuyển lớp/hoàn tiền kế thừa Prompt 03. |

## Đối chứng 10 ca thất bại của Prompt 03

| Nhóm | Ca | Phân loại từ ảnh ngữ cảnh và lỗi thật |
| --- | ---: | --- |
| `payment-finance.spec.ts` | 1 | Hồi quy liên quan Prompt 04. Trang lịch sử học sinh không có bảng và nút thử lại ở bản đối chứng. Sau khi áp dụng lịch sử đọc V4, ca gốc xác nhận lỗi, nút thử lại và phân trang tới giao dịch thứ 102 được giữ nguyên. |
| `class-enrollment-policy.spec.ts` | 1 | Bước cuối chờ dòng hồ sơ hoàn tiền và nút **Chi tiết** trên `/student/payments`. Màn hiện hành dành quyền thao tác hồ sơ cho phụ huynh, nên locator của luồng V3 không khớp. |
| `class-enrollment-window.spec.ts` | 2 | Một bất đồng quy tắc tại đúng `enrollmentEnd`, với `Đã đóng tuyển sinh` thay cho kỳ vọng vẫn mở. Ca trình duyệt cùng nhóm tìm nhãn đóng tuyển sinh cũ. Cả hai đã xuất hiện trước Prompt 04. |
| `class-schedule-picker.spec.ts` | 1 | Fixture tạo lớp và locator cũ không đưa tùy chọn khóa học vào bước chọn. Thất bại trước khi kiểm tra lưu thời gian. |
| `verification-organization.spec.ts` | 5 | Hai ca Admin không tìm được hàng dữ liệu hoặc tiêu đề modal theo mock cũ. Hai ca Verifier nhận tiêu đề hiện hành khác locator cũ. Ca trang kích hoạt không hiện tiêu đề với fixture token cũ. |

**Bằng chứng full-stack.** [Bản ghi đã lọc](evidence/FULL_STACK_VALIDATION.md) tóm tắt kiểm tra tại từng bước. Báo cáo dùng tên ca và mã trạng thái, loại bỏ token, mã QR, khóa, cookie, tên tài khoản, dữ liệu ngân hàng và bản ghi fixture chi tiết.
