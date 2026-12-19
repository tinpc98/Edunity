# 14 — KẾ HOẠCH KIỂM THỬ & TIÊU CHÍ NGHIỆM THU (TEST & ACCEPTANCE PLAN)

---

## 1. Chiến lược kiểm thử đa tầng (Kế thừa hạ tầng sẵn có)

Hệ thống hiện có **111 suite BackEnd Jest** (bao gồm `phase*ReplSet.test.js` kiểm thử giao dịch MongoDB Replica Set thật, `schemaInventory.test.js`, `migrationPreflight.test.js`, `finalSecurityGate.pr10.test.js`) và **10 Playwright E2E spec** (`FrontEnd/e2e/*.spec.ts`). Chiến lược kiểm thử Edunity V4 chia làm 4 tầng bắt buộc:

1. **Tầng 1 — Unit & Validation Tests:** Kiểm thử quy tắc thuần túy (`classEnrollmentPolicy`, công thức thang 10 & trọng số 40/60, làm tròn 2 chữ số, luật xu hướng kỹ năng `>= 2` điểm đo, masking PII trong preview QR, escape Excel Injection).
2. **Tầng 2 — MongoDB Replica Set Transaction & Concurrency Tests (`*ReplSet.test.js`):** Kiểm thử đồng thời thật với WiredTiger `withTransaction`:
   - 20 học sinh đồng thời đăng ký vào 5 suất cuối (`capacity = 20` PAID / `35` FREE).
   - 5 học sinh lớp hủy đồng thời chuyển vào lớp đích còn 1 suất cuối.
   - Đua giữa người dùng bấm `Chuyển lớp` vs Cron `Hết hạn 48h tự hoàn tiền` vs `Chọn hoàn tiền`.
   - Đua giữa `Student submit` vs Cron `Auto-submit` bài kiểm tra trực tuyến.
   - Race tạo 2 `AssessmentAttempt` `IN_PROGRESS` cùng lúc.
3. **Tầng 3 — Security, RBAC & Anti-IDOR Integration Tests:** Kiểm thử phân quyền `RolePermission`, chặn rò rỉ đáp án, chặn `VERIFIER`/`SPONSOR`, cắt quyền tức thì khi gỡ `FamilyLink`.
4. **Tầng 4 — Playwright E2E Browser Tests (`FrontEnd/e2e/`):** Kiểm thử giao diện Jade trên Desktop (1280px+) và Mobile (375px) cho luồng GV–HS–PH–Admin.

---

## 2. Danh mục Test Case Bắt buộc theo 9 Nhóm Nghiệp vụ

### Nhóm 1 — Sĩ số & Tuyển sinh (`TC-ENROLL`)
- `TC-ENROLL-01`: Tạo lớp `PAID` V4 cho phép `capacity ∈ [5, 20]`, từ chối `< 5` hoặc `> 20`; lớp `FREE` cho phép `[5, 35]`, từ chối `> 35`; `minimumEnrollment` khóa = `5`.
- `TC-ENROLL-02`: Giữ chỗ 10 phút (`PENDING_PAYMENT`) được tính vào trần `capacity`, nhưng **không** tính vào điều kiện đạt sĩ số khai giảng `>= 5` (`confirmedCount`).
- `TC-ENROLL-03`: Học sinh dùng học bổng 100% (`CONFIRMED`) hoặc `MIXED` (đã trả phần dư) được tính vào `confirmedCount >= 5`.
- `TC-ENROLL-04`: Concurrency: 10 request đăng ký đồng thời vào lớp còn 2 chỗ -> chỉ đúng 2 thành công, 8 nhận `CLASS_FULL (409)`, `enrolledCount <= capacity`.
- `TC-ENROLL-05`: Cron ở mốc 24h trước khai giảng: lớp V4 có `4` `CONFIRMED` + `2` `PENDING_PAYMENT` -> bắt buộc tự hủy `CANCELLED` (cấm GV chọn `CONTINUE`), **chỉ chạy khi flag tự hủy V4 + luồng xử lý học phí Prompt 03 đã bật sẵn sàng**.
- `TC-ENROLL-06`: Lớp V3 vẫn ở `DRAFT`/`NEED_CHANGES` phải nâng chuẩn `V4` (`5..20`/`5..35`, `min=5`) trước khi `submit`; lớp V3 đã nộp/đang mở (`PENDING_APPROVAL`/`OPEN`) và Lớp Demo (`isDemo: true`, `capacity: 100`) không bị thay đổi hoặc tự hủy.

### Nhóm 2 — Chuyển lớp & Hoàn tiền 48h (`TC-XFER`)
- `TC-XFER-01`: Lớp hủy đóng ngay quyền học (`enrollmentStatus: "CANCELLED"`) và mở `cancellationChoiceStatus: "PENDING_CHOICE"` 48h cố định, tách trạng thái chọn hoàn với `RefundCase.status`, **chưa** tạo `RefundCase`, **chưa** hoàn `Scholarship`.
- `TC-XFER-02`: Danh sách lớp gợi ý hiển thị đúng tiêu chí (**cùng `courseId`, cùng đúng mức học phí**, đang `OPEN`, còn chỗ), sắp xếp lớp `confirmedCount >= 5` lên trước. Chỉ `STUDENT` xác nhận được (`PARENT` gọi POST transfer bị `403`).
- `TC-XFER-03`: Chuyển lớp thành công cho cả 5 loại nguồn: `DIRECT_PAYMENT` (HS trả), `PARENT` trả thay, `SCHOLARSHIP` 100%, `MIXED`, `FREE`. Verify: bảo toàn người thanh toán ban đầu (`payerUserId`), `Payment` không nhân đôi, không tạo PayOS giả, `TeacherEarning` lớp cũ `CANCELLED` (`TRANSFERRED_OUT`), `TeacherEarning` lớp mới đúng 1 bản ghi, `Scholarship.remainingAmount` bảo toàn.
- `TC-XFER-04`: Học sinh đã chọn Hoàn tiền (`REFUND_SELECTED`) -> gọi API chuyển lớp trả `409 CHOICE_ALREADY_FINALIZED`.
- `TC-XFER-05`: Concurrency: 3 học sinh chuyển vào lớp đích còn 1 chỗ -> 1 thành công, 2 nhận `409 TARGET_CLASS_FULL` (tiếp tục chọn lớp khác nếu còn giờ; **không** gia hạn thêm quá 48h).
- `TC-XFER-06`: Kiểm tra hạn trực tiếp & Cron 5p: request gửi ở giây `48h + 1s` (khi cron chưa kịp chạy) bị BE từ chối `409 CHOICE_WINDOW_EXPIRED` ngay; cron 5 phút chốt `EXPIRED_AUTO_REFUND`; thông báo nhắc trước **12h** & **2h** không gửi trùng (`dedupeKey`).
- `TC-XFER-07`: Thanh toán PayOS webhook về muộn sau khi lớp đã bị hủy -> tạo `UNAPPLIED_TUITION_RECEIPT` + `RefundCase (LATE_PAYMENT_AFTER_CANCELLATION)`, không mở lại chỗ.
- `TC-XFER-08`: Lớp đích B sau khi chuyển tiếp tục bị hủy thiếu sĩ số -> mở lại 48h mới, truy vết `transferRootEnrollmentId` & `paymentId` gốc, chống tạo 2 `RefundCase`.

### Nhóm 3 — Đảo chiều Liên kết Gia đình (`TC-FAM`)
- `TC-FAM-01`: HS tạo mã QR & mã 6 số -> mã chứa token ngẫu nhiên, **không chứa SĐT/Email/CCCD** khi giải mã QR ở client.
- `TC-FAM-02`: PH quét/nhập mã sai quá 10 lần trong 10 phút -> `429 FAMILY_INVITE_RATE_LIMIT`.
- `TC-FAM-03`: PH preview nhận tên/email che một phần; gửi request -> `PENDING`; PH hủy request `PENDING` thành công; PH khác dùng lại mã đã claim -> `404 FAMILY_INVITE_UNAVAILABLE`.
- `TC-FAM-04`: HS đồng ý (`LINKED`) -> PH xem được học tập ngay dù `financialVerified: false` và bất kể có nghĩa vụ tài chính đang xử lý. Giới hạn tối đa **2 PH `LINKED`** cho liên kết mới (`409 FAMILY_PARENT_LIMIT_REACHED`), vẫn bảo toàn các liên kết hợp lệ cũ (> 2 PH nếu có) & giữ request V3 `PENDING` trong 7 ngày.
- `TC-FAM-05`: HS gỡ liên kết (không áp đặt khóa theo tuổi) -> request kế tiếp từ tab đang mở của PH lập tức trả `404/403`; kiểm tra Admin `resolve-dispute` xử lý tranh chấp kèm `AuditLog`; kiểm tra `parent.payment` cho PH A không trả số tài khoản NH/chứng từ của PH B kể cả khi PH A đã `financialVerified: true`.

### Nhóm 4 — Đề cương & Đổi lịch/Học bù (`TC-CUR`)
- `TC-CUR-01`: `ClassDetailPage`, `TeacherClassDetailPage`, `StudentClassSessionsPage` hiển thị đúng chương, chuyên đề và mục tiêu từ `GET /api/classes/:id/syllabus` & `curriculum-overview` (loại bỏ alert lỗi giả ở `ClassCurriculumTab`).
- `TC-CUR-02`: Đổi lịch buổi học 3 -> tạo `MAKEUP` Session #3 mới (`rescheduledToSessionId`): bài tập, bài nộp, bài kiểm tra gắn với buổi cũ được chuyển tiếp tham chiếu mượt mà, không mất bài nộp hay điểm.
- `TC-CUR-03`: Dữ liệu lớp `isDemo: true` không xuất hiện trong báo cáo tiến độ thật hay bảng điểm thật.

### Nhóm 5 — Bài tập về nhà (`TC-HW`)
- `TC-HW-01`: GV tạo nháp, upload file đính kèm `ASSIGNMENT_ATTACHMENT`, công bố bài -> gửi notification cho HS & PH.
- `TC-HW-02`: HS nộp file (`SUBMISSION_FILE`), nộp lại lần 2 -> giữ cả `version 1` và `version 2`; nộp muộn bị chặn khi `allowLateSubmission: false` (`409`), nếu cho phép nộp muộn thì ghi `isLate: true` và **không tự trừ điểm**.
- `TC-HW-03`: GV chấm nháp (`GRADED`) -> HS/PH kiểm tra API không thấy điểm nháp; GV nhấn Trả làm lại -> HS nộp version 3; GV Công bố -> điểm hiển thị & sửa điểm sau công bố sinh `GradeHistory`.
- `TC-HW-04`: Kiểm tra signed URL: HS lớp khác hoặc `VERIFIER` yêu cầu signed URL file bài nộp -> `403 FORBIDDEN`.

### Nhóm 6 — Kiểm tra trực tuyến (`TC-QUIZ`)
- `TC-QUIZ-01`: Chống lộ đáp án: `GET /student/assessments/:id`, `POST /attempts`, `PUT /answers` tuyệt đối không chứa `correctAnswerKey` hay `explanation` trong JSON response.
- `TC-QUIZ-02`: Khóa sửa đề: sau khi HS 1 bắt đầu làm bài, GV cố sửa đáp án đúng / đổi điểm câu hỏi / xóa câu hỏi -> `409 ASSESSMENT_LOCKED_AFTER_ATTEMPT`.
- `TC-QUIZ-03`: Auto-save & F5 recovery: HS chọn 5 câu, tải lại trang -> gọi lại `POST /attempts` trả lại nguyên trạng `IN_PROGRESS` + 5 đáp án đã lưu + `remainingSeconds` đúng đồng hồ server.
- `TC-QUIZ-04`: Đồng hồ Server & Auto-submit: hết `serverExpiresAt + grace`, `PUT /answers` bị từ chối `409`; cron auto-submit chốt `AUTO_SUBMITTED` + chấm đúng MCQ & True/False; GV chấm tiếp `SHORT_ANSWER` -> công bố.

### Nhóm 7 — Đánh giá sau buổi học (`TC-EVAL`)
- `TC-EVAL-01`: Kết thúc buổi học không phải demo: HS `PRESENT`/`LATE` tạo `PENDING`; HS `ABSENT`/`EXCUSED` tự đặt `NOT_EVALUATED_ABSENT` (*"Vắng – chưa đánh giá"*), không ghi 0đ.
- `TC-EVAL-02`: Điều chỉnh điểm danh `ABSENT -> PRESENT` sau buổi -> `SessionEvaluation` tự chuyển `PENDING` cho GV đánh giá bổ sung.
- `TC-EVAL-03`: Sửa đánh giá sau khi đã `PUBLISHED` bắt buộc lý do & ghi `editHistory`.
- `TC-EVAL-04`: Nhắc nhở sau 24h nhưng **tuyệt đối không** khóa `TeacherEarning` / `Payout` và tách biệt khỏi bảng `Review`.

### Nhóm 8 & 9 — Bảng điểm, Tổng kết & Tiến độ đa môn (`TC-GRADE`, `TC-PROG`)
- `TC-GRADE-01`: Trọng số 40/60 chuẩn hóa thang 10, cùng nhóm hệ số ngang nhau, chính xác 2 chữ số thập phân; `assignmentWeight + testWeight !== 100` trả `400`; `missingPolicy` mặc định `EXCLUDE_WITH_FLAG` và cấm bật `ZERO_AFTER_DEADLINE` hồi tố.
- `TC-GRADE-02`: Phân biệt rõ chưa nộp / quá hạn / vắng / chờ chấm / chưa công bố / `0 điểm thật`; điểm tạm tính kèm % hoàn thành và chặn chốt `FINAL_SUMMARY` khi chưa đủ điều kiện; trong 7 ngày sau tổng kết GV sửa được kèm lý do (`GradeHistory` + thông báo HS/PH), quá 7 ngày bị khóa -> Admin mở quyền chỉnh sửa (`gradebook-unlock`) chứ Admin không sửa thay GV. Không ảnh hưởng `TeacherEarning` và không tự bật `financialSettlementJob`.
- `TC-GRADE-03`: Xuất Excel `.xlsx` escape công thức độc hại (`=HYPERLINK...` -> `'=HYPERLINK...`).
- `TC-PROG-01`: Cờ HS cần hỗ trợ kích hoạt minh bạch theo đúng 4 ngưỡng.
- `TC-PROG-02`: Xu hướng kỹ năng có `< 2` kết quả cùng kỹ năng/thang đo -> trả `INSUFFICIENT_DATA` (cấm vẽ trend giả); khi `>= 2` kết quả cùng kỹ năng/thang đo -> trả chuỗi dữ liệu và xu hướng chính xác.
- `TC-PROG-03`: Báo cáo tài chính đa môn 5 chỉ số cho PH khi có HS chuyển từ Lớp A sang Lớp B -> không cộng trùng `paidCash`/`netPaid` và ẩn số tài khoản NH/chứng từ của PH khác dù `financialVerified: true`.

---

## 3. Tiêu chí Nghiệm thu Tổng thể (Definition of Done cho Toàn Dự án V4)

1. `npm test` toàn bộ **111 suite cũ + toàn bộ suite V4 mới** (bao gồm `ReplSet` concurrency tests và `schemaInventory.test.js`) đạt **100% PASS, 0 skipped**.
2. `Playwright E2E` cho luồng Đảo chiều QR, Tuyển sinh V4, Chuyển lớp 48h, Làm kiểm tra có auto-save/F5, Bảng đánh giá nhanh buổi học, Bảng điểm & Tiến độ đa môn Phụ huynh đạt **PASS** trên Desktop & Mobile viewport.
3. Không phát sinh hồi quy đối với bất kỳ luồng PayOS, Refund 4-eyes, BankProofRegistry, Scholarship, LiveKit Attendance, Teacher Settlement hay Demo Mode nào.
4. `migrationPreflight.js` pass 100% kiểm tra index trên staging clone trước khi ra production.
