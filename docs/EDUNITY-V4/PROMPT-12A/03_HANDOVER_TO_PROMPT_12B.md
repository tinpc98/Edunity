# 03. Bàn giao sang Prompt 12B

## Kết quả bàn giao

- Bảy ca Playwright tồn đọng đã qua kiểm tra. Sáu ca đã qua trên bản nền hiện tại. Ca còn lại đã sửa mock nhật ký đối tác và xác minh trạng thái rỗng sau điều hướng. Đợt này sửa một file test.
- Playwright qua 8 ca bắt buộc và 9 ca hồi quy trực tiếp. Jest qua 109 ca trên MongoDB replica set cô lập. Lint, TypeScript và build qua. Xem [kết quả nghiệm thu](02_TEST_AND_ACCEPTANCE.md).
- Nhánh `feature/teacher-admin`, HEAD `c50411a147c0145acd3c025d0c8d140bfcc53090`, ahead 2 so với upstream tại thời điểm kiểm tra. Index trống. Các thay đổi V4 tiếp tục nằm trong workspace.

## Tài chính và bảo mật cần đối chiếu

- Đối soát PayOS, webhook lặp hoặc đến muộn, học bổng và nguồn thanh toán hỗn hợp, hoàn tiền đủ hoặc một phần, `TeacherEarning`, số dư và audit. Đối chiếu người trả gốc, chuỗi chuyển A → B → C, tình huống mất tham chiếu cũ và thu hồi liên kết sau thanh toán.
- Fixture Prompt 10 có chênh lệch **5.000 đồng**. Học phí niêm yết 130.000 đồng gồm 100.000 ghi trên ghi danh và biên nhận tiền mặt cùng 30.000 học bổng. Bút toán tiền mặt hoàn tất ghi 95.000 đồng. Dashboard theo sổ báo ròng 75.000 đồng sau hoàn thành công 20.000 đồng, và hiển thị riêng 10.000 đồng đang chờ hoàn. Đối chiếu 5.000 đồng với dữ liệu biên nhận và quy tắc ưu tiên sổ trong `BackEnd/tests/helpers/learningProgressFixture.js` và `BackEnd/src/services/learningCostService.js` trước khi chốt quy tắc đối soát. [Bằng chứng Prompt 10](../PROMPT-10/02_TEST_AND_ACCEPTANCE.md)
- Rà soát quyền theo vai trò, phạm vi đơn vị Verifier, chủ lớp và ghi danh, khóa đáp án và điểm nháp, demo và phân quyền Admin đối với bảng điểm. Đối chiếu quyền xem giao dịch, chứng từ và ngân hàng của phụ huynh với quyền học tập, cả trước và sau thu hồi liên kết.

## Migration và điều kiện phát hành

- Trên bản sao cô lập, đối chiếu dữ liệu V3 và demo, lớp `DRAFT` hoặc `NEED_CHANGES` cần đạt ngưỡng V4 và bản ghi cần gắn phiên bản. Chạy `v4EnrollmentPreflight.js` và `familyV4Preflight.js` ở chế độ đọc. Đối chiếu trùng lặp và 45 đặc tả unique index trong bàn giao Prompt 09 trước khi áp dụng.
- Với `migrationPreflight.js`, kiểm tra các chế độ `--learning-dry-run`, `--assignment-dry-run`, `--assessment-dry-run`, `--evaluation-dry-run` và `--gradebook-dry-run`. Xác minh ràng buộc môi trường, kết quả dry-run, phương án quay lui và số liệu đối soát trước rollout. [Bàn giao Prompt 11](../PROMPT-11/03_HANDOVER_TO_PROMPT_12.md)

| Cờ hoặc cấu hình | Điều kiện phát hành cần xác nhận |
| --- | --- |
| `V4_ENROLLMENT_POLICY_ENABLED` | Chốt preflight lớp legacy và ngưỡng lớp mới. Xác minh phiên bản đã lưu và chính sách tương thích |
| `V4_AUTO_CANCEL_48H_ENABLED` | Nghiệm thu đồng thời tự hủy, chặn vượt hạn, giữ chỗ, chuyển lớp và hoàn tiền trước mở luồng ghi danh V4 |
| `FAMILY_LINK_V4_ACTIVATED_AT` | Chốt một mốc UTC nhất quán giữa các instance và xác minh cửa sổ chuyển tiếp 7 ngày |
| `FAMILY_LINK_V4_PAUSED` | Diễn tập tạm dừng phát mã, giữ mốc chuyển đổi và quyền xử lý yêu cầu đang có |
| `SESSION_EVALUATION_ROLLOUT_AT` | Chốt mốc UTC và xác nhận chỉ gửi nhắc cho các buổi trong phạm vi đã phát hành |
| `ENABLE_FINANCIAL_SETTLEMENT_JOB` | Xác nhận cấu hình theo kế hoạch tài chính riêng. Job không được bật trong Prompt 12A |

Phát hành sau khi các bước dry-run, kiểm tra dữ liệu lịch sử, đối soát tài chính, phân quyền và hồi quy nhiều vai trò đạt trên staging. Prompt 12A giữ nguyên `.env`, dữ liệu vận hành và cấu hình phát hành.

## Hiệu năng và hồi quy Prompt 12C

- Đo p50/p95, dung lượng phản hồi và phân trang dashboard Admin, Giáo viên và Học tập trên bộ dữ liệu nhiều lớp, nhiều môn, nhiều con và hồ sơ dài. Kết quả 12A chỉ xác nhận hành vi với fixture chức năng.
- Theo dõi gói chính 4.021,11 kB sau minify, 1.040,63 kB gzip, cảnh báo chunk lớn hơn 500 kB và import tĩnh/động `auth.service.ts`. Đối chiếu thời gian tải desktop và mobile trong đợt nghiệm thu tổng.
- Sau khi chốt mã nguồn, chạy toàn bộ Jest trên replica set cô lập, toàn bộ Playwright và các suite Chrome tích hợp API. Bao phủ lớp V3/V4/demo, thời hạn và đổi ngày, thay đổi phiên bản đề cương, LiveKit, điểm danh và học bù, nộp/chấm/công bố, snapshot, chuyển lớp và hoàn tiền, học bổng, PayOS, doanh thu, thông báo và quyền gia đình. Kiểm tra cache khi đổi tài khoản cùng phiên browser, trạng thái lỗi và responsive của các vai trò, kể cả Verifier.
