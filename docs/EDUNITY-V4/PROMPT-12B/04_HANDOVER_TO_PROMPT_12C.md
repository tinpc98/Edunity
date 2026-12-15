# 04. Bàn giao sang Prompt 12C

**READY_FOR_12C**

584 ca Jest trọng tâm qua, gồm ba ca Chrome tích hợp. Đã xử lý hai lỗi mức MEDIUM được tái hiện. Chưa có phát hiện tài chính hoặc bảo mật CRITICAL/HIGH chưa xử lý trong phạm vi nghiệm thu. Đã đối chiếu 45 unique index và xác minh dry-run lặp lại với fixture tương thích và bất tương thích. Các điều kiện triển khai staging và rollback ở [báo cáo database và phát hành](02_DATABASE_MIGRATION_AND_RELEASE.md).

## Thay đổi của Prompt 12B

| Tệp | Nội dung |
| --- | --- |
| `BackEnd/scripts/v4EnrollmentPreflight.js` | Sửa CLI kết nối, yêu cầu URI tường minh, tắt tự tạo index/collection trong kết nối, giữ dry-run mặc định |
| `BackEnd/src/services/learningCostService.js` | Cộng các bút toán tiền vào khác sự kiện cùng Payment và giữ ưu tiên sổ |
| `BackEnd/tests/v4EnrollmentPolicy.test.js` | Chạy CLI trên replica set thử nghiệm và kiểm chứng lớp legacy giữ nguyên |
| `BackEnd/tests/learningProgress.test.js` và `BackEnd/tests/helpers/learningProgressFixture.js` | Khóa chênh fixture 5.000 đồng theo nguồn có thẩm quyền và hồi quy khoản đến muộn |
| `BackEnd/tests/refundReconciliation.pr8.test.js` | Xác minh hai lần hoàn phần trên cùng Payment, số tiền cộng dồn và chặn quá hạn mức |
| `BackEnd/tests/learningProgress.browser.test.js` | Xác minh thay tài khoản trong cùng phiên SPA sau khi đổi con và thu hồi quyền |
| `docs/EDUNITY-V4/PROMPT-12B/`, `EDUNITY_V4_PROMPT_12B_REPORT.zip` | Bốn báo cáo và bằng chứng đã lược dữ liệu |

## Giới hạn và điều kiện phát hành

- Môi trường 12B dùng fixture loopback và PayOS giả lập. Chưa có bản sao staging/production đại diện, dữ liệu ngân hàng hoặc kết quả ở điều kiện tải thực tế. Phát hành cần tái đối soát môi trường mục tiêu, chạy dry-run trên bản sao được cấp quyền và diễn tập quay lui.
- Dashboard Admin là điểm chậm nhất trong phép đo mở rộng local, p95 466,71 ms ở lượt cuối. Dashboard học sinh/phụ huynh trả khoảng 219 kB JSON với 52 lớp. Gói JavaScript chính vẫn 4.021,11 kB, gzip 1.040,63 kB. Việc đo tải và đánh giá ngưỡng trên staging còn mở.
- Thời hạn của link đã cấp là giới hạn còn theo dõi. Kiểm tra XSS, NoSQL injection, mass assignment và giảm dữ liệu trong 12B giới hạn ở các đường dẫn V4 trực tiếp. Bao phủ theo luồng và rà soát trên môi trường phát hành vẫn cần thực hiện.

## Hồi quy Prompt 12C

- Chạy toàn bộ Jest trên MongoDB replica set cô lập. Ưu tiên theo dõi PayOS tuition/donation, hoàn tiền, payout và audit, học bổng, chuyển lớp A → B → C, khả năng hồi phục khi cờ tắt, dữ liệu legacy, preflight và schema inventory.
- Chạy toàn bộ Playwright và các suite Chrome tích hợp. Bao phủ ADMIN, giáo viên, học sinh, phụ huynh, Verifier MANAGER/STAFF, PUBLIC, cache đổi người dùng/con, quyền theo tài khoản và màn hình desktop/mobile.
- Đối chiếu LiveKit, lịch học, điểm danh, LMS, chính sách cũ và mới, thông báo qua mốc UTC. Chạy lint, TypeScript, production build và so lại kích thước bundle ở mã cuối. Chốt trạng thái phát hành sau các cổng staging đã ghi.

## Git

Nhánh `feature/teacher-admin`, HEAD `c50411a147c0145acd3c025d0c8d140bfcc53090`, ahead 2, behind 0 với upstream đang lưu local. Index trống. Workspace mang các thay đổi V4 trước đó và các tệp liệt kê ở trên. Không có thao tác commit hoặc push trong 12B.
