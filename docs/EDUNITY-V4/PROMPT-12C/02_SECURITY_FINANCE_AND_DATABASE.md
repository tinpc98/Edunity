# 02. BẢO MẬT, TÀI CHÍNH VÀ CƠ SỞ DỮ LIỆU

## 1. Kiểm tra Tài chính, PayOS, Học bổng, Hoàn tiền & Doanh thu
- **PayOS & Đối soát:** Toàn bộ suite tài chính trong lượt Jest 129/129 (`payment.test.js`, `payosUnifiedIntent.pr1.test.js`, `payosDispatch.pr3.test.js`, `payosSafetyHardening.pr5.test.js`, `refundReconciliation.pr8.test.js`, `teacherSettlement.pr7.test.js`, `studentTuitionRefund.test.js`, `v4EnrollmentTransferRefund.test.js`) đều **PASS** (0 lỗi).
- **Bảo toàn nguyên tắc tài chính:**
  - `ENABLE_FINANCIAL_SETTLEMENT_JOB` vẫn tắt mặc định; không tự kích hoạt giải ngân.
  - Chuyển lớp 48h không tạo giao dịch PayOS giả, không cộng trùng học phí (`transferRootEnrollmentId`), bảo toàn `payerUserId` cho phụ huynh thanh toán thay.
  - Đánh giá buổi học (Prompt 08) và tổng kết khóa học (Prompt 09) hoàn toàn tách rời khỏi khóa doanh thu/giải ngân giáo viên.

## 2. Kiểm tra Bảo mật, Phân quyền, TTL 300s & Thu hồi quyền
- **RBAC & Tách tuyến (`/api/teacher/*` vs `/api/admin/*`):** Toàn bộ `authorization.test.js`, `finalSecurityGate.pr10.test.js`, `fourEyesHardening.pr10.test.js`, `familyRefundPermissions.test.js` và các suite LMS/Progress đều **PASS**.
- **TTL 300 giây & Thu hồi quyền truy cập:**
  - 3 suite (`classLearning.test.js`, `teacherClassFlow02.test.js`, `classLearning.browser.test.js`) xác minh **75/75 test PASS**: signed URL tài liệu riêng tư có TTL 300 giây, từ chối URL hết hạn/sai chữ ký, không rò rỉ tài liệu nháp, và thu hồi `FamilyLink` hoặc đổi con/tài khoản trong SPA lập tức chặn truy cập từ request tiếp theo.
- **Chống lỗ hổng nghiệp vụ V4:** Khóa sửa điểm 7 ngày sau tổng kết (`OD-08`), tách điểm nháp khỏi Học sinh/Phụ huynh, ẩn đáp án kiểm tra đến khi đóng đề, và làm sạch formula injection (`=`, `+`, `-`, `@`, `\t`, `\r`) khi xuất `.xlsx`.

## 3. Kiểm tra Database, Schema, Index & Migration Dry-Run
- **Kiểm kê Schema & Index:** `schemaInventory.test.js` và `migrationPreflight.test.js` xác nhận **85 Mongoose models** và **45/45 unique index specs** (gồm 15 partial unique indexes) khớp 100% giữa schema định nghĩa và MongoDB 7.0.14 replica set (`mismatches: []`).
- **Migration Dry-Run (7 chế độ trên compatible & incompatible fixtures):**
  - Fixture tương thích: 7/7 chế độ (`v4EnrollmentPreflight`, `familyV4Preflight`, `--learning-dry-run`, `--assignment-dry-run`, `--assessment-dry-run`, `--evaluation-dry-run`, `--gradebook-dry-run`) đều trả mã `0`, không thay đổi dữ liệu và không phát hiện blocker.
  - Fixture bất tương thích: 7/7 chế độ đều phát hiện chính xác các bản ghi vi phạm (trùng lặp, mồ côi, thiếu index, sai trọng số) và thoát mã `2` an toàn.
