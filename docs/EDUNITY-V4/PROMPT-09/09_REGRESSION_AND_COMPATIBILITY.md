# 09. HỒI QUY VÀ TƯƠNG THÍCH HỆ THỐNG

## 1. Bảo toàn toàn bộ phân hệ hiện có (Prompt 02 – Prompt 08 & Core)
- **Tài chính, PayOS, hoàn tiền, doanh thu giáo viên, học bổng:** Không thay đổi bất kỳ model/service tài chính nào, không tự kích hoạt `financialSettlementJob`, không gắn tổng kết học tập làm điều kiện giải ngân doanh thu. Toàn bộ test tài chính, đối soát, chuyển lớp 48h và `studentTuitionRefund.test.js` (bao gồm browser test) đều **PASS**.
- **Liên kết gia đình (Prompt 04):** Tận dụng nguyên vẹn `FamilyLink`, `assertLinkedChild` và `notifyLinkedParents`. Thu hồi `FamilyLink` lập tức chấm dứt quyền xem bảng điểm của phụ huynh ở request tiếp theo (`404`).
- **Đề cương (Prompt 05), Bài tập (Prompt 06), Kiểm tra (Prompt 07), Đánh giá buổi học (Prompt 08):**
  - Nguồn điểm bài tập và kiểm tra `ARCHIVED` được bảo toàn 100% trong bảng điểm.
  - Sửa phạm vi học sinh vào muộn ở `resolveSessionRoster` dùng đúng `enrolledAt || createdAt`, bảo toàn lịch sử buổi học cũ.
  - Ràng buộc cửa sổ sửa điểm 7 ngày (`assertGradeEditAllowed`) chỉ kích hoạt khi lớp đã có `firstFinalizedAt`, không cản trở các lớp chưa tổng kết.
  - Toàn bộ 8 bộ Chrome E2E (14/14 test) và 118/118 suite Jest active (1,984/1,984 test) đều **PASS**.
- **Phân quyền tuyến (`authorization.test.js`):** Tuân thủ nghiêm tách `/api/teacher/*` (chỉ `TEACHER`) và `/api/admin/*` (chỉ `ADMIN`), 100% PASS.

## 2. Tương thích dữ liệu & Migration
- Các lớp cũ chưa có `GradebookConfig` tự động dùng cấu hình mặc định `40/60`, `EXCLUDE_WITH_FLAG`, `LATEST`.
- `migrationPreflight.js` (45 unique index specs) + `--gradebook-dry-run` đã xác minh sạch trên `MongoMemoryReplSet` cô lập.
- Lớp `isDemo: true` bị loại khỏi helper tổng hợp `getStudentClassSummaryForProgress` và giao diện phụ huynh.
