# 09. HỒI QUY VÀ TƯƠNG THÍCH HỆ THỐNG

## 1. Bảo toàn toàn bộ phân hệ hiện có (Prompt 02 – Prompt 07 & Core)
- **Tài chính, PayOS, hoàn tiền, doanh thu giáo viên, học bổng:** Không thay đổi bất kỳ model/service tài chính nào, không tự kích hoạt `financialSettlementJob`, không khóa doanh thu hay rút tiền khi giáo viên chưa hoàn thành đánh giá buổi học. Toàn bộ test tài chính, đối soát, chuyển lớp 48h và `studentTuitionRefund.test.js` (bao gồm cả browser test với `EDUNITY_TUITION_TEST_DIST`) đều **PASS**.
- **Điểm danh & điều chỉnh điểm danh:** Giữ nguyên toàn bộ luồng `SessionAttendance` và `attendanceCorrectionService`, chỉ gắn thêm hook không phá vỡ (`handleAttendanceCorrected`) để gắn cờ `needsReview` cho `SessionEvaluation` đã công bố khi Admin duyệt điều chỉnh điểm danh.
- **Liên kết gia đình (Prompt 04):** Tận dụng nguyên vẹn `FamilyLink`, `assertLinkedChild` và `notifyLinkedParents`. Thu hồi `FamilyLink` lập tức chấm dứt quyền xem nhận xét buổi học của phụ huynh ở request tiếp theo (`404`).
- **Đề cương (Prompt 05), Bài tập (Prompt 06), Kiểm tra (Prompt 07):** Tái sử dụng trực tiếp dữ liệu điểm danh, mục tiêu, kỹ năng, điểm bài tập và điểm kiểm tra đã công bố mà không tạo bản sao điểm độc lập. Toàn bộ 7 bộ Chrome E2E và 117/117 suite Jest active đều **PASS**.
- **Phân quyền tuyến (`authorization.test.js`):** Tuân thủ nghiêm tách `/api/teacher/*` (chỉ `TEACHER`) và `/api/admin/*` (chỉ `ADMIN`), 100% PASS.

## 2. Tương thích dữ liệu & Migration
- Collection mới `sessionevaluations` không làm thay đổi hay xóa dữ liệu lịch sử.
- `migrationPreflight.js` (43 unique index specs) + `--evaluation-dry-run` đã xác minh sạch trên `MongoMemoryReplSet` cô lập.
- Lớp `isDemo: true` bị loại khỏi thống kê tuân thủ Admin, cron nhắc 24 giờ và helper `getPublishedSessionEvaluations`.
