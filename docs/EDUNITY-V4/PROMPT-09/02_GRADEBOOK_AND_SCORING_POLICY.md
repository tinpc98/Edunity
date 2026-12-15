# 02. CÔNG THỨC TÍNH ĐIỂM, TRỌNG SỐ VÀ CHÍNH SÁCH THIẾU ĐIỂM

## 1. Quy tắc chuẩn hóa và tính điểm chính thức tại Backend
- **Chuẩn hóa từng đầu điểm về thang 10:** `rawNormalized10 = (score / maxScore) * 10` (chỉ lấy nguồn đã `PUBLISHED` từ Prompt 06 và Prompt 07, không lấy điểm nháp, bảo toàn điểm của bài tập/đề kiểm tra `ARCHIVED`).
- **Hệ số trong cùng nhóm:** Các bài trong cùng nhóm Bài tập hoặc cùng nhóm Kiểm tra có hệ số ngang nhau; không làm tròn từng bước trung gian.
- **Trọng số mặc định:** Bài tập `40%`, Kiểm tra `60%`, Chuyên cần `0%` (tách riêng, không đưa vào công thức điểm). Tổng `assignmentWeight + testWeight` bắt buộc bằng `100%` (nếu sai trả `400 INVALID_WEIGHT_SUM`).
- **Công thức tổng hợp:**
  $$\text{finalScore10} = \text{round}_2\left(\text{assignmentAvgRaw} \times \frac{w_{\text{BT}}}{100} + \text{testAvgRaw} \times \frac{w_{\text{KT}}}{100}\right)$$
- **Ví dụ đối chiếu (đã kiểm thử tự động trong `gradebook.test.js` và `gradebook.browser.test.js`):**
  - Bài tập 1: `16/20` -> chuẩn hóa `8,0/10` (dù bài tập ở trạng thái `ARCHIVED`).
  - Kiểm tra 1: `18/20` -> chuẩn hóa `9,0/10`.
  - Trọng số `40/60`: `8 × 0.4 + 9 × 0.6 = 3.2 + 5.4 = 8.6/10`.
  - Đổi trọng số sang `50/50`: `8 × 0.5 + 9 × 0.5 = 8.5/10`.

## 2. Xử lý điểm thiếu (`OD-07`)
- **Mặc định `EXCLUDE_WITH_FLAG`:**
  - Phân biệt rạch ròi 8 trạng thái: `Chưa nộp`, `Quá hạn chưa nộp`, `Đã nộp, chờ chấm`, `Đã chấm, chưa công bố`, `Chưa làm kiểm tra`, `Vắng kiểm tra`, `Điểm 0 thực tế` và `Đã công bố`.
  - Không mặc định biến bài chưa nộp hoặc vắng kiểm tra thành 0 điểm.
  - Nếu một nhóm có trọng số `> 0%` nhưng chưa có đầu điểm hợp lệ nào: trả `finalScore10: null`, `isProvisional: true` kèm giải thích rõ ràng (`provisionalReason`), tuyệt đối không âm thầm gán nhóm thiếu bằng `0`.
  - Nếu giáo viên đặt trọng số `0%` cho một nhóm (VD `100/0`): nhóm `0%` được loại khỏi công thức và hệ thống vẫn tính điểm tổng hợp hợp lệ cho nhóm `100%`.
- **Chính sách `ZERO_AFTER_DEADLINE`:** Chỉ áp dụng cho bài công bố sau mốc `missingPolicyEffectiveFrom`, gắn cờ `policyZero: true` để phân biệt với điểm 0 do chấm bài, và **cấm áp dụng hồi tố** (`409 RETROACTIVE_POLICY_FORBIDDEN`).
