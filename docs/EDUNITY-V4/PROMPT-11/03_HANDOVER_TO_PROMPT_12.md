# 03. Bàn giao nghiệm thu và phát hành Prompt 12

## Các ca chưa nghiệm thu toàn diện từ Prompt 02–11

| Prompt | Hồi quy và điều kiện nghiệm thu |
| --- | --- |
| 02 | Đối chiếu sĩ số tối thiểu 5 và sức chứa 5–20 lớp trả phí, 5–35 lớp miễn phí. Kiểm tra bản ghi lớp cũ, hạn tuyển sinh, giữ chỗ cuối, quyết định trong 24 giờ và luồng dời lịch |
| 03 | Kiểm tra hủy lớp thiếu sĩ số, lựa chọn 48 giờ, chọn và hết hạn đồng thời, chuyển A → B → C, từ chối lớp hết chỗ, hoàn tiền đủ và một phần, hoàn trả học bổng đúng một lần, giữ và mở khoản doanh thu liên quan |
| 04 | Nghiệm thu mốc đổi chiều mã và QR, thời gian chuyển tiếp 7 ngày, liên kết cũ vượt hai phụ huynh, xác nhận học sinh, tranh chấp và thu hồi. Kiểm tra quyền học tập độc lập xác minh tài chính và quyền giao dịch của người trả gốc |
| 05 | Đề cương cố định, phiên bản lịch sử và lịch bù, khóa quyền xem nháp, cấp và thu hồi quyền tài liệu, bảo toàn điểm danh, LiveKit và bản ghi. Đối chiếu lớp demo với lớp thật |
| 06 | Nộp lại, nộp muộn, giới hạn lượt, trạng thái làm lại, tải tệp theo quyền và công bố điểm. Kiểm tra lịch sử giữa lần ghi danh cũ và lớp chuyển tới |
| 07 | Kiểm tra lên lịch mở, đồng hồ máy chủ, tự nộp, chống gửi trùng, nhiều lượt, điểm chính thức `LATEST` và `HIGHEST`, công bố tự luận và quyền xem đáp án |
| 08 | Đánh giá buổi học, công bố và sửa bản nháp, rà soát khi sửa điểm danh, học sinh vào muộn, học sinh vắng hoặc chuyển lớp, nhắc 24 giờ và ngưỡng triển khai |
| 09 | Đối chiếu snapshot lịch sử, giữ điểm đã công bố khi điểm nguồn đổi, lý do công bố lại, khóa 7 ngày riêng mỗi học sinh, phạm vi Admin cấp quyền và audit. Kiểm tra xuất Excel, xử lý điểm thiếu và lịch sử khi ghi danh mất hiệu lực |
| 10 | Nhiều môn và nhiều lớp, xu hướng đủ hoặc thiếu mẫu, snapshot cần cập nhật, hồ sơ dài, bộ lọc thời gian và desktop/mobile. Đối soát chi phí theo chuỗi chuyển lớp, giao dịch thiếu tham chiếu cũ, hoàn một phần, và quyền chứng từ của người trả gốc |
| 11 | Kiểm tra đủ bốn vai trò cùng Verifier, link thông báo cũ và mới, thao tác qua desktop/mobile, tắt quyền từng nhóm, thu hồi liên kết ở phiên khác, kiểm toán Admin, bộ lọc và phân trang khi số lớp lớn |

Chạy toàn bộ Jest và Playwright sau khi chốt mã nghiệm thu. Bảy lỗi Playwright nền đã ghi nhận từ các Prompt trước gồm `verification-organization.spec.ts` ×5, `class-enrollment-policy.spec.ts` ×1 và `class-schedule-picker.spec.ts` ×1. Đối chiếu trên cùng fixture trước khi phân loại hồi quy mới.

## Feature flag và migration cần xác nhận

- Tuyển sinh và tự hủy dùng `V4_ENROLLMENT_POLICY_ENABLED` và `V4_AUTO_CANCEL_48H_ENABLED`. Đối chiếu trạng thái hiện hành và kế hoạch phát hành đã duyệt. Rà soát lớp `DRAFT` hoặc `NEED_CHANGES` cần sửa sĩ số và lớp legacy cần gắn phiên bản trước khi mở luồng V4.
- Gia đình dùng `FAMILY_LINK_V4_ACTIVATED_AT` với một mốc UTC giống nhau ở mọi instance. Kịch bản tạm dừng dùng `FAMILY_LINK_V4_PAUSED` và giữ mốc đã phát hành để bảo toàn chiều phê duyệt. Dùng `familyV4Preflight.js` kiểm tra liên kết, invite và index trên môi trường nghiệm thu.
- Đánh giá dùng `SESSION_EVALUATION_ROLLOUT_AT` để giới hạn phạm vi lịch sử của nhắc 24 giờ. Cron bảo trì hiện tại có thêm bước thông báo đề đã mở. `ENABLE_FINANCIAL_SETTLEMENT_JOB` giữ cấu hình được duyệt và tách khỏi LMS.
- Trên bản sao cô lập, chạy `v4EnrollmentPreflight.js` ở chế độ đọc và `migrationPreflight.js` cho các chế độ `--learning-dry-run`, `--assignment-dry-run`, `--assessment-dry-run`, `--evaluation-dry-run` và `--gradebook-dry-run`. Đối chiếu bộ 45 đặc tả unique index ở bàn giao Prompt 09 và dữ liệu trùng trước khi áp dụng. `Notification.classId` là trường tùy chọn và hai khóa RolePermission mới sử dụng dữ liệu mặc định, nên mã Prompt 11 không cần backfill cho các trường này.

## Bảo mật, tài chính và điều kiện phát hành

- Xác minh toàn bộ RolePermission, ẩn điểm nháp và đáp án, hạn chế xem lớp theo sở hữu và ghi danh, cô lập demo và chặn truy cập chéo Parent. Kiểm tra lại dữ liệu riêng của người trả và bằng chứng hoàn tiền cả khi `financialVerified` đã bật.
- Đối soát PayOS, webhook trùng, chi trả, học bổng, hoàn học phí, TeacherEarning, số dư và nhật ký. So sánh với số liệu nền trước rollout và kiểm tra trạng thái giao dịch sau chuyển lớp. Kiểm thử hồi quy lịch học, LiveKit và điểm danh song song.
- Nghiệm thu trên staging trước khi mở dần quyền hoặc cờ. Hoàn thành dry-run, đối soát tài chính, hồi quy nhiều vai trò, kiểm tra dữ liệu lịch sử và xác nhận phương án quay lui. Theo dõi lỗi, dung lượng phản hồi và thời gian tổng hợp trên tập nhiều lớp. Cảnh báo bundle lớn và import động/tĩnh của `auth.service.ts` còn cần theo dõi.
- Bản nghiệm thu Prompt 11 dùng môi trường cô lập và không cung cấp bằng chứng cho trạng thái cờ, chỉ mục hoặc dữ liệu ở môi trường vận hành.

Tài liệu liên quan gồm [kế hoạch phát hành Prompt 03](../PROMPT-03/10_RELEASE_READINESS_AND_ROLLBACK.md), [tương thích liên kết gia đình](../PROMPT-04/05_LEGACY_COMPATIBILITY.md), [bằng chứng Prompt 09](../PROMPT-09/08_TEST_RESULTS.md) và [bàn giao Prompt 10](../PROMPT-10/03_HANDOVER_TO_PROMPT_11.md).
