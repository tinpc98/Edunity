# 01. Đối soát tài chính và bảo mật

Kiểm tra trên MongoDB 7.0.14 replica set loopback với tín hiệu ngân hàng, người dùng và giao dịch fixture. PayOS dùng dữ liệu giả lập. Kiểm tra chữ ký đối chiếu hợp đồng HMAC-SHA256 của webhook và hành vi trong suite Backend. [Tài liệu chữ ký webhook payOS](https://payos.vn/docs/tich-hop-webhook/kiem-tra-du-lieu-voi-signature/)

## Bất biến tài chính

| Nghiệp vụ | Bằng chứng kiểm thử |
| --- | --- |
| Học sinh trả, phụ huynh trả thay, học bổng toàn phần, tiền và học bổng kết hợp, lớp miễn phí | `payment.test.js`, `v4EnrollmentPolicy.test.js`, `v4EnrollmentTransferRefund.test.js`. Xác nhận đúng người trả, số tiền và ghi danh. Tiền mặt và giá trị học bổng nằm ở các dòng riêng |
| Webhook hợp lệ, chữ ký sai, lặp, sai kênh, dispatch cạnh tranh | `payosWebhook.pr2.test.js`, `payosDispatch.pr3.test.js`, `payosSafetyHardening.pr5.test.js`. Kiểm tra chữ ký, dedupe giao dịch ngân hàng, idempotency cùng số tiền, liên kết giao dịch gốc và phục hồi event khi worker retry |
| PayOS đến muộn sau hủy lớp | `v4EnrollmentTransferRefund.test.js` và `payosSafetyHardening.pr5.test.js`. Ghi dòng nhận tiền chưa áp dụng và nghĩa vụ hoàn/đối soát. Ghế và doanh thu của lớp đã hủy giữ trạng thái cũ |
| Hoàn toàn phần, hoàn một phần và tổng hoàn nhiều lần | `refundReconciliation.pr8.test.js`, `tuitionReconciliationAdminRefund.test.js`, `adminReconciliationResolutionV3.test.js`. Ca bổ sung hoàn 400.000 rồi 600.000 đồng trên một nguồn 1.000.000 đồng, chặn yêu cầu 600.001 đồng ở lần hai và chặn yêu cầu sau khi hết số dư. Đối chiếu hai bút toán hoàn tất và cùng biên nhận nguồn |
| Audit hoàn tiền, đối soát và giải ngân | `refundReconciliation.pr8.test.js`, `teacherSettlement.pr7.test.js` và `tuitionReconciliationAdminRefund.test.js`. Kiểm tra vai trò, hồ sơ tồn tại, bằng chứng ngân hàng, xác minh bởi admin thứ hai và idempotency phát hành bút toán |
| Doanh thu, số dư và rút tiền giáo viên | `teacherSettlement.pr7.test.js`, `payosSafetyHardening.pr5.test.js` và `v4EnrollmentTransferRefund.test.js`. Cộng doanh thu một lần, loại `HELD` khỏi số dư có thể rút, chặn cạnh tranh vượt số dư và đối chiếu dòng payout |
| Quyên góp qua PayOS và số dư học bổng | `payosDispatch.pr3.test.js`, `payosSafetyHardening.pr5.test.js`, `scholarshipAwardConcurrencyAndHardening.test.js`, `scholarshipFullPillarsV2.test.js`. Xác nhận hạch toán kênh tài trợ, số dư, khôi phục học bổng một lần, hoàn quyên góp nhiều đợt và idempotency khi phát quỹ |

Phê duyệt hoàn là nghĩa vụ đang chờ. `Transaction(REFUND)` chỉ hoàn tất sau xác minh. Kiểm tra khóa bản ghi nguồn, giới hạn tổng đã hoàn/cam kết và điều kiện chuyển trạng thái được thực hiện trong các suite kể trên. Job settlement định kỳ giữ tắt. Ca Jest kiểm tra khóa chạy một tick trực tiếp trên fixture cô lập.

## Đối soát chuyển lớp V4

- `Enrollment` A, B và C giữ liên kết nguồn và lớp đích. `EnrollmentTransferRequest` chỉ có một chuyển hoàn tất trên cùng ghi danh nguồn. Transaction sử dụng CAS `PENDING_CHOICE`, giới hạn ghế đích và chỉ số unique có điều kiện.
- `Payment`, người trả và bút toán `Transaction(ENROLLMENT_PAYMENT)` gốc được giữ qua hai lần chuyển. API danh sách thanh toán phụ huynh và dashboard chi phí hiển thị dòng tiền một lần. `ScholarshipUsage` được chuyển và hoàn nguyên một lần khi kết thúc, với số tiền học bổng tách riêng.
- `TeacherEarning` lớp nguồn được giữ trong cửa sổ lựa chọn và hủy khi chuyển. Lớp đích ghi nhận doanh thu theo ghi danh đích, tham chiếu nguồn. `RefundCase` duy nhất khi hết hạn ở lớp C trả về người thanh toán ban đầu, kể cả sau gỡ `FamilyLink`. Phụ huynh khác vẫn liên kết chỉ thấy dữ liệu được phép.
- Các ca cạnh tranh chuyển/hoàn/hết hạn và tranh ghế cuối chỉ cho một kết quả hợp lệ. Ca phục hồi xử lý ghi danh còn sót sau khi lớp đã hủy. Sau khi tắt cả hai cờ V4, phần xử lý hết hạn 48 giờ vẫn tạo nghĩa vụ còn dở và hoàn nguyên học bổng. Bằng chứng nằm trong bốn ca tổng hợp của `v4EnrollmentTransferRefund.test.js`.

## Chênh lệch 5.000 đồng

Fixture `learningProgressFixture.js` chủ động lưu học phí niêm yết 130.000 đồng, `Payment.amount` 100.000 đồng và `Transaction(ENROLLMENT_PAYMENT, COMPLETED)` 95.000 đồng để kiểm tra thứ tự ưu tiên. Code `learningCostService.js` nhóm A → B → C, ưu tiên bút toán hoàn tất, dùng `Payment` khi thiếu bút toán tương ứng và dùng số tiền ghi danh làm fallback lịch sử cuối.

Khoản hoàn đã xử lý lấy 20.000 đồng từ bút toán `REFUND` riêng, dù hồ sơ ghi duyệt 25.000 đồng. Tiền ròng bằng 95.000 − 20.000 = **75.000 đồng**. Giá trị hoàn đang chờ 10.000 đồng và học bổng 30.000 đồng được trình bày riêng. Test đọc bút toán trực tiếp, xác nhận chênh đúng 5.000 đồng và kiểm tra tổng dashboard bằng giá trị sổ. Các số tiền và mã nghiệp vụ được giữ nguyên.

### Khoản đến muộn cùng Payment

Một đơn có thể gắn hai bút toán tiền vào, gồm khoản đã áp vào học phí và khoản nhận muộn sau khi lớp bị hủy. `financialDispatchService.js` ghi riêng khoản đến muộn theo sự kiện ngân hàng. Fixture hồi quy tái hiện hai sự kiện ngân hàng khác nhau, cùng `Payment`, với 95.000 đồng đã áp và 100.000 đồng đến muộn. Trước sửa, dashboard gộp theo `Payment` và chỉ trả 95.000 đồng. Kết quả ròng báo thiếu 100.000 đồng.

Sửa tổng hợp theo định danh sự kiện ngân hàng, có khóa bút toán dự phòng cho dữ liệu legacy. `Payment.amount` chỉ bổ sung khi không có bút toán tiền vào tương ứng. Hai khoản hợp lệ cộng thành 195.000 đồng và ròng 175.000 đồng sau hoàn thành công 20.000 đồng. Cả chuỗi vẫn chỉ có một dòng chi phí có tiền, còn học phí niêm yết, học bổng và khoản chờ hoàn giữ giá trị gốc. Thay đổi nằm ở phép tổng hợp báo cáo, không ghi lại giao dịch.

## Phân quyền Backend

| Phạm vi | Bằng chứng và kết quả |
| --- | --- |
| ADMIN và TEACHER | `gradebook.test.js`, `teachingOverview.test.js`, `assignments.test.js`, `assessments.test.js` và `classLearning.test.js`. Admin đọc/kiểm toán và cấp thời hạn sửa. Tuyến chấm thuộc giáo viên sở hữu lớp. Truy cập lớp giáo viên khác và quyền đã tắt bị từ chối |
| STUDENT và PUBLIC | `authorization.test.js`, `assignments.test.js`, `assessments.test.js`, `gradebook.test.js`, `classLearning.test.js`. Đọc và ghi theo ghi danh hoặc đối tượng cá nhân. Public dùng mặt cắt đề cương công khai. Điểm nháp, nhận xét nháp, lượt làm và đáp án chưa đủ điều kiện công bố bị giữ lại |
| PARENT | `familyLinkV4.test.js`, `familyRefundPermissions.test.js`, `learningProgress.test.js`. Backend kiểm tra liên kết hiện hành, `parent.learning`, `parent.payment` và quyền người trả gốc. Gỡ liên kết hoặc dùng học sinh ngoài phạm vi trả 404. Tuyến thiếu quyền trả 403. Số tài khoản, người trả, chứng từ và tham chiếu riêng được lược khỏi phản hồi chia sẻ |
| Verifier MANAGER/STAFF | `verificationOrganization.test.js`, `verificationAssignmentWorkflow.test.js`, `teachingOverview.test.js`. Phân vùng hồ sơ/đơn vị, quyền nhân sự theo vai trò và từ chối truy cập LMS |
| QR, token, giới hạn liên kết | `familyLinkV4.test.js`. Digest lưu thay token, ẩn danh tính trước duyệt, giới hạn lượt dùng và tần suất, kiểm soát replay và cạnh tranh tối đa hai liên kết mới. Liên kết cũ được bảo toàn |
| Tệp và thông báo | `assignments.test.js`, `classLearning.test.js`, `teachingOverview.test.js` và `sessionEvaluations.test.js`. Quyền qua upload và cấp link tải, xác minh loại tệp, giới hạn dữ liệu thông báo, loại người đã thu hồi quyền và dedupe |
| Cache | Chrome tích hợp đi qua đổi con, thu hồi liên kết, đăng xuất và đăng nhập phụ huynh khác trên cùng tài liệu SPA. Phụ huynh mới thấy đúng con và số liệu của mình. Dữ liệu con chỉ thuộc tài khoản trước biến mất |
| XSS, NoSQL injection, mass assignment, công thức Excel | Rà soát các đường dẫn V4 trực tiếp. Các màn hình học tập/gia đình chính render chuỗi React. Backend kiểm tra kiểu ID, trạng thái và trường cho phép trước truy vấn/cập nhật. Ca Excel kiểm tra ký tự đầu và builder xuất text ô `inlineStr`. Đây là kiểm tra đích và đọc mã, chưa phải đánh giá bao phủ mọi entry point |

Kiểm thử quyền cấp đối tượng dùng người dùng fixture và dữ liệu ở Backend thật. Cách đối chiếu phạm vi sở hữu theo từng đối tượng theo hướng dẫn OWASP. [OWASP API1 về phân quyền đối tượng](https://api-security.owasp.org/editions/2023/en/0xa1-broken-object-level-authorization/)

## Phát hiện và mức độ

| Mức | Phát hiện, ảnh hưởng và xử lý |
| --- | --- |
| CRITICAL / HIGH | Chưa phát hiện lỗi tồn tại trong phạm vi kiểm thử tài chính và bảo mật nêu trên |
| MEDIUM, đã sửa | Dashboard bỏ sót bút toán tiền mặt thứ hai của cùng `Payment`. Sửa định danh cộng gộp theo bằng chứng ngân hàng và thêm kiểm thử API trên replica set |
| MEDIUM, đã sửa | CLI preflight tuyển sinh V4 lỗi import nên lệnh rà soát chặn ngay trước bước kết nối. Sửa import/kết nối, tắt auto-index/auto-create và thêm hồi quy CLI. Kết quả chi tiết trong [database và migration](02_DATABASE_MIGRATION_AND_RELEASE.md) |
| LOW, giới hạn thiết kế | Link tải tài liệu đã cấp là thông tin xác thực có hạn, mặc định 300 giây. Backend kiểm tra quyền tại lúc cấp link và từ chối cấp lại khi mất quyền. Link đã cấp hết hiệu lực theo TTL, nên rà soát TTL hiệu dụng và quyết định có cần cơ chế thu hồi link tức thời khi triển khai |
