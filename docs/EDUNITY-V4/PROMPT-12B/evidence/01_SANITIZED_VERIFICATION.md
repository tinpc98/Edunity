# Bằng chứng kiểm thử đã lược dữ liệu

Trang này giữ số ca, số tiền fixture, tên suite và phân loại kết quả. Payload, token, thông tin ngân hàng, khóa chữ ký, URI và nội dung tài khoản được lược khỏi bản đóng gói.

## Bằng chứng trước và sau

| Ca | Bản nền | Sau chỉnh sửa |
| --- | --- | --- |
| CLI rà soát V4 chạy trực tiếp | Mã 1, `connectDB is not a function` | Mã 0 với cả mặc định và `--dry-run`. `modifiedCount=0`. Ca Jest dùng cùng entry point qua |
| Hai bút toán tiền vào có cùng Payment | API trả `paidCash=95000`, `netPaidCost=75000` dù có thêm một khoản đến muộn đã ghi sổ | API trả `paidCash=195000`, `netPaidCost=175000` và đúng một dòng chi phí có tiền trong chuỗi |
| Chênh lệch fixture 5.000 đồng | Bút toán tiền đến 95.000 và Payment 100.000 | Test mới kiểm tra cả chênh 5.000 lẫn ưu tiên bút toán. Phản hồi vẫn là 95.000 tiền thực trả, 20.000 hoàn, 10.000 chờ, 30.000 học bổng và ròng 75.000 |
| Hoàn từng phần cùng Payment | Bằng chứng cũ kiểm tra hoàn toàn phần và chặn một yêu cầu vượt mức | Ca mới hoàn 400.000 và 600.000 đồng, cùng biên nhận, chặn vượt 1 đồng ở bước hai và chặn yêu cầu khi hết số dư |
| Đổi tài khoản phụ huynh | Hai lượt mở rộng ca Chrome bắt gặp nhóm locator trùng | Ca Chrome qua sau khi khóa locator vào nav/header. Cùng tài liệu SPA, tài khoản mới đọc đúng con và không thấy dữ liệu con của tài khoản trước |

## Suite trọng tâm

| Nhóm | Suite chính |
| --- | --- |
| Thanh toán, hoàn và doanh thu | `payment`, `payosWebhook.pr2`, `payosDispatch.pr3`, `payosSafetyHardening.pr5`, `refundReconciliation.pr8`, `adminReconciliationResolutionV3`, `tuitionReconciliationAdminRefund`, `teacherSettlement.pr7`, `scholarshipAwardConcurrencyAndHardening` |
| Chuyển lớp, quyền tài chính gia đình | `v4EnrollmentTransferRefund`, `v4EnrollmentPolicy`, `learningProgress`, `familyRefundPermissions` |
| Bảo mật và LMS | `familyLinkV4`, `authorization`, `verificationOrganization`, `verificationAssignmentWorkflow`, `classLearning`, `assignments`, `assessments`, `gradebook`, `sessionEvaluations`, `teachingOverview` |
| Database | `schemaInventory`, `migrationPreflight` |
| Học bổng mở rộng | `scholarshipFullPillarsV2` |
| Chrome tích hợp | `learningProgress.browser`, `familyLinkV4.browser` |

Kết quả cuối 28 suite, 584 ca PASS, 0 FAIL, 0 SKIP. Chạy theo các nhóm `--runTestsByPath` với 2 worker. Lượt xác minh Chrome riêng và lượt tái hiện bút toán dùng 1 worker.

## Database và tải local

- 85 model đăng ký. 45/45 đặc tả khớp model và index thực tế, gồm 15 partial unique. Family 11/11 index trên fixture tương thích. Trên fixture bất tương thích, năm chế độ migration và family trả mã 2 theo thiết kế.
- Mỗi chế độ kiểm tra lặp hai lượt. Dấu vân tay dữ liệu, collection và index giống trước/sau. Chỉ gọi CLI dry-run.
- 288 request đo ở mỗi lượt benchmark, chia đều sáu API và hai cấu hình, đồng thời 2. Xem bảng p50/p95, độ lớn và thao tác DB ở [báo cáo hiệu năng](../03_PERFORMANCE_AND_TEST_RESULTS.md).
- TypeScript và build trả mã 0. Vite xử lý 3.549 module trong 11,16 giây. Bundle chính 4.021,11 kB, gzip 1.040,63 kB và hai cảnh báo build đã ghi.
- Dung lượng đầu lượt C còn 10,23 GiB, D còn 18,55 GiB. Sau kiểm thử C khoảng 10,22 GiB, D 18,54 GiB.
