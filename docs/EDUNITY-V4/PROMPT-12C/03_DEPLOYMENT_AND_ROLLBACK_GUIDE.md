# 03. HƯỚNG DẪN PHÁT HÀNH, FEATURE FLAG VÀ ROLLBACK

## 1. Bảng Feature Flags & Cấu hình triển khai (xác minh trong mã nguồn)

| Biến môi trường | Mặc định | Mục đích & Hành vi | Quy tắc bật / tắt an toàn |
|---|---|---|---|
| `V4_ENROLLMENT_POLICY_ENABLED` | Tắt (`false`) | Bật quy tắc sĩ số V4 (PAID 5–20, FREE 5–35, chốt 24h, giữ chỗ 10p) cho lớp mới và kiểm tra nháp nộp duyệt | Bật cùng đợt với `V4_AUTO_CANCEL_48H_ENABLED` sau khi kiểm tra preflight trên staging. Tắt để ngừng mở lớp V4 mới, vẫn bảo toàn lớp đã ghi nhận `V4`. |
| `V4_AUTO_CANCEL_48H_ENABLED` | Tắt (`false`) | Bật tự động hủy lớp V4 thiếu sĩ số và mở luồng chọn chuyển lớp/hoàn tiền 48 giờ | Không bật khi quy trình xử lý hoàn/chuyển chưa sẵn sàng. Khi tắt, vẫn giữ worker phục hồi cho hồ sơ 48h đã phát sinh. |
| `FAMILY_LINK_V4_ACTIVATED_AT` | Rỗng (giữ V3) | Mốc UTC ISO-8601 (có hậu tố `Z`) kích hoạt luồng đảo chiều liên kết gia đình (học sinh tạo QR) + giai đoạn chuyển tiếp 7 ngày | Cấu hình đồng nhất một mốc UTC `Z` trên tất cả instance Backend. |
| `FAMILY_LINK_V4_PAUSED` | Tắt (`false`) | Đặt `true` để tạm ngưng phát mã và nhận yêu cầu liên kết V4 mới khi có sự cố | Vẫn cho phép xử lý yêu cầu chờ và giữ nguyên các `FamilyLink` đã liên kết. |
| `SESSION_EVALUATION_ROLLOUT_AT` | Rỗng (30 ngày) | Mốc UTC `Z` giới hạn phạm vi gửi nhắc giáo viên thiếu đánh giá sau 24 giờ | Đặt rõ mốc UTC `Z` trước khi chạy `maintenanceJob` trên staging/production; không xóa mốc sau khi đã đặt để tránh quét lùi 30 ngày. |
| `ENABLE_FINANCIAL_SETTLEMENT_JOB` | Tắt (`false`) | Bật job giải ngân định kỳ (`financialSettlementJob.js`) | **Giữ tắt** trong đợt phát hành LMS V4; chỉ bật theo quy trình tài chính và đối soát riêng. |
| `ENABLE_FINANCIAL_OUTBOX_WORKER` | Tắt nếu thiếu | Bật worker phục hồi outbox tài chính trong `maintenanceJob` | Chỉ bật theo cấu hình vận hành tài chính đã duyệt. |

## 2. Trình tự triển khai khuyến nghị lên Staging -> Production
1. **Sao lưu & Preflight (chỉ đọc):** Chụp snapshot database mục tiêu, chạy toàn bộ CLI preflight ở chế độ `--dry-run` (`v4EnrollmentPreflight.js`, `familyV4Preflight.js`, `migrationPreflight.js` với `--learning-dry-run`, `--assignment-dry-run`, `--assessment-dry-run`, `--evaluation-dry-run`, `--gradebook-dry-run`). Chỉ tiếp tục khi không còn blocker.
2. **Đồng bộ Index:** Áp dụng các index mới trước hoặc trong cửa sổ bảo trì theo quy trình migration đã duyệt (45 unique specs + 15 partial specs).
3. **Triển khai mã nguồn tương thích:** Deploy Backend + Frontend với `V4_ENROLLMENT_POLICY_ENABLED=false` và `V4_AUTO_CANCEL_48H_ENABLED=false`, xác minh các luồng V3/LMS/PlayOS/LiveKit hoạt động bình thường.
4. **Kích hoạt theo đợt:** Đặt `SESSION_EVALUATION_ROLLOUT_AT` và `FAMILY_LINK_V4_ACTIVATED_AT` (định dạng UTC `Z`), sau đó bật đồng thời `V4_ENROLLMENT_POLICY_ENABLED=true` và `V4_AUTO_CANCEL_48H_ENABLED=true`.

## 3. Quy trình Rollback an toàn
- **Rollback tức thời bằng Feature Flag (không mất dữ liệu):**
  - Đặt `V4_ENROLLMENT_POLICY_ENABLED=false` và `V4_AUTO_CANCEL_48H_ENABLED=false` để ngừng phát sinh lớp V4 mới và tạm dừng auto-cancel mới, trong khi vẫn giữ nguyên dữ liệu lớp đã tạo và quyền xử lý các hồ sơ 48h đang mở.
  - Đặt `FAMILY_LINK_V4_PAUSED=true` nếu cần tạm dừng nhận yêu cầu liên kết gia đình V4 mới (giữ nguyên `FAMILY_LINK_V4_ACTIVATED_AT` và các liên kết hợp lệ).
  - Giữ nguyên `SESSION_EVALUATION_ROLLOUT_AT` và `ENABLE_FINANCIAL_SETTLEMENT_JOB=false`.
- **Rollback phiên bản ứng dụng:** Quay về tag/commit trước đó khi cần, nhưng **không xóa collection/index** của Prompt 04–11 và đối chiếu lại số dư, `RefundCase`, `AuditLog` trước khi mở lại lưu lượng.
