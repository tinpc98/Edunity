# 07 — XÁC MINH GIAO DIỆN THEO VAI TRÒ (UI VERIFICATION)

## 1. Phạm vi giao diện đã triển khai & kiểm chứng

1. **Học sinh ([StudentEnrollmentsPage.tsx](file:///d:/D%E1%BB%B1%20%C3%81n/Edunity/FrontEnd/src/features/student/enrollments/StudentEnrollmentsPage.tsx) & [StudentCancellationChoiceModal.tsx](file:///d:/D%E1%BB%B1%20%C3%81n/Edunity/FrontEnd/src/features/student/enrollments/StudentCancellationChoiceModal.tsx)):**
   - Hiển thị thông báo chuẩn tiếng Việt: *"Lớp học chưa đủ số lượng học sinh để khai giảng. Bạn có thể chuyển sang lớp học phù hợp hoặc yêu cầu hoàn trả học phí trong vòng 48 giờ."* kèm đồng hồ đếm ngược đồng bộ `serverNow` (`data-testid="choice-countdown-timer"`).
   - Hai nút hành động chính: **Chọn lớp học khác** & **Yêu cầu hoàn trả** (tự động khóa khi quá hạn hoặc đã xử lý).
   - Modal so sánh lớp đích hiển thị lớp đủ điều kiện khai giảng trước, tên giáo viên, lịch học, ngày khai giảng, sĩ số (`Đã xác nhận`), số chỗ trống, và bước xác nhận hai lớp ghi rõ *"Không cần thanh toán thêm"*.
   - Tab/màn hoàn trả hiển thị tách bạch tiền thực trả, học bổng khôi phục, người nhận hoàn tiền gốc (phụ huynh hoặc học sinh), và thông báo không cần phụ huynh duyệt lại `WAITING_PARENT`. Tuyệt đối không lộ enum kỹ thuật `PENDING_CHOICE`/`REFUND_SELECTED` lên giao diện và không báo *"Đã hoàn tiền"* nếu `RefundCase.status !== "COMPLETED"`.
2. **Phụ huynh ([ParentChildrenPage.tsx](file:///d:/D%E1%BB%B1%20%C3%81n/Edunity/FrontEnd/src/features/family/ParentChildrenPage.tsx) & [ParentPaymentsPage.tsx](file:///d:/D%E1%BB%B1%20%C3%81n/Edunity/FrontEnd/src/features/family/ParentPaymentsPage.tsx)):**
   - Card `Lớp hủy thiếu sĩ số & Lựa chọn 48 giờ của con` hiển thị trạng thái, đếm ngược, lớp mới đã chuyển hoặc tiến độ hồ sơ hoàn tiền. Phụ huynh **không có nút xác nhận chuyển lớp thay con** và bị ẩn liên kết hồ sơ hoàn tiền nếu do phụ huynh khác thanh toán.
   - Bảng giao dịch học phí (`/parent/children/:studentId/payments`) hiển thị nhãn `Đã chuyển sang: <tên lớp đích>` trên đúng giao dịch gốc, không cộng trùng học phí.
3. **Giáo viên ([ClassEnrollmentPolicyCard.tsx](file:///d:/D%E1%BB%B1%20%C3%81n/Edunity/FrontEnd/src/components/common/ClassEnrollmentPolicyCard.tsx) & [TeacherRevenuePage.tsx](file:///d:/D%E1%BB%B1%20%C3%81n/Edunity/FrontEnd/src/features/teacher/revenue/TeacherRevenuePage.tsx)):**
   - Thống kê rõ sĩ số tại thời điểm chốt, thời điểm hủy, hạn cửa sổ 48h và tổng hợp số lượng học viên đang chờ / đã chuyển / đã chọn hoàn; không cho giáo viên xác nhận chuyển lớp hoặc xem thông tin ngân hàng hoàn tiền của học sinh/phụ huynh.
   - Doanh thu đang tạm giữ 48h (`heldSettlement`) được cộng vào nhóm chờ giải ngân minh bạch và loại khỏi số dư khả dụng rút tiền.
4. **Admin ([AdminRefundsPage.tsx](file:///d:/D%E1%BB%B1%20%C3%81n/Edunity/FrontEnd/src/features/admin/finance/AdminRefundsPage.tsx) & [AdminTransferMonitoringPanel.tsx](file:///d:/D%E1%BB%B1%20%C3%81n/Edunity/FrontEnd/src/features/admin/finance/AdminTransferMonitoringPanel.tsx)):**
   - Tích hợp tab **Giám sát chuyển lớp & Hủy 48h** ngay trong `/admin/refunds` (không thêm mục sidebar gây phình menu): hiển thị 4 KPI (`Lớp hủy thiếu sĩ số V4`, `Đang chờ lựa chọn (48h)`, `Đã chuyển sang lớp mới`, `Chọn / Hết hạn hoàn tiền` kèm chi tiết `Cần đối soát thanh toán muộn`), bảng lọc trạng thái và nút **Mở hồ sơ** liên kết trực tiếp vào modal xử lý `RefundCase` 4 mắt hiện có.

---

## 2. Kết quả Build & Kiểm thử Trình duyệt thực tế

| Kiểm tra | Lệnh thực thi | Kết quả |
|---|---|---|
| Lint & Static Analysis | `FrontEnd: npm run lint` (`oxlint` trên `409` file) | **0 errors**, `11` warnings pre-existing ở các file ngoài phạm vi V4 (**0 warnings** ở toàn bộ file V4). |
| TypeScript Build & Bundle | `FrontEnd: npx tsc -b && npm run build` | **PASS** (`0` lỗi TS, Vite build `3519` modules trong `9.89s`). |
| Playwright E2E Suite V4 | `npx playwright test e2e/v4-transfer-refund.spec.ts e2e/v4-enrollment-policy.spec.ts` | **7/7 PASS** (`19.9s`) — gồm 4 ca Prompt 02 và 3 ca Prompt 03 (Học sinh, Phụ huynh, Admin). |
| Kiểm thử trình duyệt cô lập full-stack (Chromium thật + `FrontEnd/dist` + `BackEnd/src/app` + MongoDB Replica Set) | Script cô lập kiểm tra xuyên luồng Teacher -> Student A & B đăng ký & PayOS -> Cắt mốc & Hủy V4 -> HS A chuyển lớp UI -> HS B chọn hoàn UI -> Phụ huynh theo dõi -> Admin tab giám sát mở `RefundCase` | **PASS (`ok: true`, `22s`)** — Số liệu DB trước/sau: `payments: 2 -> 2`, `ENROLLMENT_PAYMENT: 2 -> 2`, `activeOrPendingEarnings: 2 -> 1`, `heldEarnings: 0`, `cancelledEarnings: 2`, `refundCases: 0 -> 1`, `transferRequests: 2 COMPLETED`. |
