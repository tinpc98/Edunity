# 04. BÀN GIAO NGHIỆM THU CUỐI CÙNG — EDUNITY V4

## 1. Trạng thái bàn giao
- **Kết luận:** **`LOCAL_ACCEPTED`**
- **Nhánh Git:** `feature/teacher-admin`
- **Base commit:** `c50411a147c0145acd3c025d0c8d140bfcc53090` (ahead 2, behind 0 theo upstream local; không thực hiện `commit`, `push`, `reset`, `stash`, `pull` hay `merge`).
- **Tài nguyên không đụng chạm:** `.env`, database vận hành, và `financialSettlementJob` hoàn toàn nguyên vẹn.

## 2. Danh sách báo cáo & gói nghiệm thu tại `docs/EDUNITY-V4/PROMPT-12C/`
- `00_PROGRESS.md` — Nhật ký tiến độ tiếp quản từ Codex và trạng thái hoàn thành.
- `01_FINAL_ACCEPTANCE_REPORT.md` — Báo cáo nghiệm thu cuối cùng và bảng kết quả kiểm thử không cộng trùng.
- `02_SECURITY_FINANCE_AND_DATABASE.md` — Xác minh tài chính, bảo mật, phân quyền, TTL 300s và database/index/migration dry-run.
- `03_DEPLOYMENT_AND_ROLLBACK_GUIDE.md` — Bảng feature flag thực tế, thứ tự phát hành staging/production và quy trình rollback.
- `04_FINAL_HANDOVER.md` — Tài liệu bàn giao cuối cùng.
- `evidence/FULL_STACK_VALIDATION.md` — Bằng chứng kiểm thử đã làm sạch thông tin nhạy cảm.
- Gói ZIP nghiệm thu: `D:\Dự Án\Edunity\EDUNITY_V4_PROMPT_12C_REPORT.zip`.

## 3. Điều kiện tiên quyết để chuyển từ `LOCAL_ACCEPTED` sang `RELEASE_READY`
1. Chạy lại toàn bộ 7 chế độ preflight `--dry-run` và kiểm tra index trên bản sao **staging đại diện** của database vận hành.
2. Diễn tập kịch bản PayOS thật (sandbox/staging webhook), thu hồi quyền gia đình, mốc UTC `Z` và quy trình rollback bằng feature flag trên staging.
3. Đo tải thực tế cho Admin Dashboard và đánh giá kích thước bundle Frontend (`4.021,11 kB` / gzip `1.040,63 kB`) trên hạ tầng mục tiêu.
4. Thực hiện review diff, commit và phê duyệt phát hành theo quy trình quản trị mã nguồn của đội ngũ.
