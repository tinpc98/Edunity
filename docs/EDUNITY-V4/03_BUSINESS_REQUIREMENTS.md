# 03 — ĐẶC TẢ YÊU CẦU NGHIỆP VỤ EDUNITY V4 (BUSINESS REQUIREMENTS)

Tài liệu đặc tả chuẩn hóa các quy tắc nghiệp vụ cho **9 nhóm chức năng Edunity V4**, phục vụ làm chuẩn đầu vào cho thiết kế cơ sở dữ liệu, API, giao diện và nghiệm thu.

---

## Nhóm 1 — Quản lý sĩ số và Tuyển sinh (`BR-ENROLL`)

- **BR-ENROLL-01 (Giới hạn sĩ số theo loại lớp V4):**
  - Lớp trả học phí (`classType = "PAID"`): `minimumEnrollment = 5`, `capacity ∈ [5, 20]`.
  - Lớp miễn phí (`classType = "FREE"`): `minimumEnrollment = 5`, `capacity ∈ [5, 35]`.
- **BR-ENROLL-02 (Hạn chốt tuyển sinh & Giữ chỗ):**
  - `enrollmentEnd` mặc định bằng `firstSessionStart - 24 giờ`.
  - Thời gian giữ chỗ `PENDING_PAYMENT` mặc định **10 phút** (`10 * 60 * 1000 ms`).
- **BR-ENROLL-03 (Đếm sĩ số hợp lệ):**
  - Chỉ tính các `Enrollment` có `enrollmentStatus === "CONFIRMED"` vào sĩ số khai giảng thực tế (bao gồm học sinh thanh toán bằng tiền, học bổng 100%, đồng chi trả `MIXED`, hoặc lớp `FREE`).
  - Các `PENDING_PAYMENT`, `EXPIRED`, `CANCELLED` **không** được tính vào điều kiện đạt sĩ số tối thiểu (dù `PENDING_PAYMENT` vẫn tạm giữ 1 suất chống bán vượt `capacity`).
- **BR-ENROLL-04 (Kiểm soát trần sĩ số đồng thời):**
  - Khi tổng số `CONFIRMED + PENDING_PAYMENT (còn hiệu lực)` đạt `capacity`, hệ thống từ chối đăng ký mới với mã lỗi `CLASS_FULL (409)`.
  - Phải đảm bảo ràng buộc nguyên tử ở cấp Database (`$inc` kèm điều kiện `$lt: ["$enrolledCount", "$capacity"]` + transaction / giải phóng hold hết hạn trước khi kiểm tra) để nhiều học sinh nhấn đăng ký cùng lúc không bao giờ vượt trần.
- **BR-ENROLL-05 (Tự động hủy lớp thiếu sĩ số ở hạn chốt):**
  - Tại hoặc sau `enrollmentEnd`, nếu `confirmedCount < 5`, hệ thống bắt buộc tự động chuyển lớp V4 sang `CANCELLED` (`reason: "LOW_ENROLLMENT"`), gửi thông báo cho học sinh, phụ huynh liên kết, giáo viên và Admin. **Quy tắc an toàn triển khai:** không kích hoạt tự hủy lớp V4 cho tới khi quy trình chuyển lớp & hoàn trả học phí tương ứng sẵn sàng.
  - Giáo viên **không còn quyền** ép mở lớp với 1–4 học sinh (`action: "CONTINUE"` bị vô hiệu hóa đối với lớp V4).
  - Khi đủ `confirmedCount >= 5`, lớp đủ điều kiện khai giảng bình thường.
- **BR-ENROLL-06 (Phân phiên bản & Cô lập lớp cũ / lớp Demo):**
  - Lớp đang ở trạng thái `DRAFT` hoặc `NEED_CHANGES` bắt buộc phải đáp ứng đầy đủ chính sách V4 (`PAID 5..20`, `FREE 5..35`, `minimumEnrollment = 5`) trước khi giáo viên nộp duyệt (`submit`).
  - Bảo toàn nguyên vẹn chính sách của lớp cũ đã nộp duyệt (`PENDING_APPROVAL`) hoặc đang hoạt động/đã hoàn thành (`OPEN`, `IN_PROGRESS`, `COMPLETED`, `CANCELLED`).
  - Lớp demo (`isDemo = true`) xử lý tách biệt hoàn toàn, miễn nhiễm với quy tắc `min = 5`, `max = 20/35`, chốt 24h và tự hủy.

---

## Nhóm 2 — Chuyển lớp và Hoàn tiền khi lớp hủy (`BR-XFER`)

- **BR-XFER-01 (Cửa sổ lựa chọn cố định 48 giờ — Không gia hạn):**
  - Khi lớp `V4` bị hủy do thiếu sĩ số (kể từ `cancelledAt`), đóng ngay quyền tham gia lớp học bị hủy (`enrollmentStatus = "CANCELLED"`), đồng thời mở `cancellationChoiceStatus = "PENDING_CHOICE"` trong **48 giờ cố định (`cancellationChoiceDeadlineAt = cancelledAt + 48h`, không gia hạn)** cho mọi học sinh từng `CONFIRMED`:
    1. **Chuyển sang lớp học phù hợp** (`TRANSFER`).
    2. **Hủy đăng ký & hoàn tiền** (`REFUND`, hoặc hoàn trả quyền lợi học bổng nếu dùng học bổng).
  - Hệ thống gửi thông báo nhắc hạn trước **12 giờ** và trước **2 giờ** so với mốc hết hạn (chống gửi trùng qua `dedupeKey`).
  - Học sinh với `Enrollment` còn ở `PENDING_PAYMENT` tại thời điểm hủy lớp bị giải phóng giữ chỗ ngay (nếu lỡ thanh toán muộn thành công sau khi lớp hủy -> xem `BR-XFER-06`).
- **BR-XFER-02 (Kiểm tra hạn trực tiếp trên Backend & Tự động chốt hết 48 giờ):**
  - Backend **kiểm tra thời hạn trực tiếp (`now < cancellationChoiceDeadlineAt`)** khi nhận mọi request chuyển lớp/chọn hoàn tiền, tuyệt đối không phụ thuộc vào thời điểm cron đã chạy hay chưa.
  - Hết 48h mà học sinh chưa xác nhận lựa chọn nào, cron định kỳ 5 phút (hoặc xử lý hết hạn trên Backend) tự động chốt `EXPIRED_AUTO_REFUND`, tạo `RefundCase` nếu có khoản thực trả hoặc xử lý hoàn trả `ScholarshipUsage` phù hợp, đồng thời hủy `TeacherEarning`. Phân biệt rạch ròi trạng thái chọn hoàn tiền (`cancellationChoiceStatus`) với trạng thái hoàn tiền thực tế (`RefundCase.status`).
- **BR-XFER-03 (Tiêu chí & ưu tiên lớp đích):**
  - Chỉ đề xuất lớp đang `OPEN`, `status !== "CANCELLED"`, chưa qua hạn chốt `enrollmentEnd > now`, `isDemo !== true`, còn chỗ trống (`enrolledCount < capacity`), học sinh chưa có `Enrollment` hoạt động ở lớp đó và không trùng lịch học hiện tại.
  - Điều kiện bắt buộc: **cùng `courseId`**, **cùng mức học phí đã ghi nhận (`targetClass.price === sourceEnrollment.tuitionAmount`)** — không thu thêm và không hoàn chênh lệch.
  - Ưu tiên lớp đã đạt sĩ số tối thiểu (`confirmedCount >= minimumEnrollment`), hiển thị đầy đủ: tên giáo viên, lịch học tuần, ngày khai giảng, sĩ số hiện tại/tối đa, học phí.
- **BR-XFER-04 (Quyền chủ động của Học sinh & Loại trừ lẫn nhau):**
  - Chỉ **`STUDENT`** được quyền xác nhận chuyển lớp hoặc chọn hoàn tiền (`PARENT` chỉ xem trạng thái và nhận thông báo theo quyền). Không tự động chuyển lớp khi chưa có sự đồng ý của học sinh.
  - Chuyển lớp và hoàn tiền loại trừ lẫn nhau bằng MongoDB transaction, khóa đồng thời và idempotency: một đăng ký chỉ đi tới **đúng 1 kết quả** (`TRANSFERRED` hoặc `REFUND_SELECTED` / `EXPIRED_AUTO_REFUND`). Đã `REFUND_SELECTED` -> khóa chuyển lớp; đã `TRANSFERRED` -> đóng quyền hoàn tiền lớp cũ.
- **BR-XFER-05 (Xử lý hết chỗ đồng thời & Lớp đích tiếp tục bị hủy):**
  - Nhiều học sinh cùng chọn 1 lớp đích có 1 chỗ cuối: transaction DB quyết định đúng 1 người thành công, người thua nhận `409 TARGET_CLASS_FULL` và tiếp tục chọn lớp khác hoặc hoàn tiền **trong thời hạn 48 giờ cố định còn lại (không gia hạn thêm)**.
  - Nếu lớp đích B sau này lại tiếp tục bị hủy thiếu sĩ số: học sinh tiếp tục được mở quyền chọn 48h mới trên `Enrollment` B (truy vết nguồn gốc qua `transferRootEnrollmentId` và `sourcePaymentId` gốc để không tạo PayOS mới hay hoàn tiền trùng).
- **BR-XFER-06 (Bảo toàn người thanh toán gốc & Quy trình hoàn tiền):**
  - Bảo toàn đầy đủ thông tin người thanh toán ban đầu (`Payment.payerUserId`, `RefundCase.recipientUserId`) cho mọi kịch bản (học sinh tự trả, phụ huynh trả thay, toàn bộ tiền, toàn bộ học bổng, kết hợp `MIXED`, lớp `FREE`). Không tạo PayOS giả, không cộng trùng doanh thu, không làm mất quyền lợi học bổng.
  - **Thanh toán đến muộn sau khi lớp đã bị hủy:** chuyển sang `UNAPPLIED_TUITION_RECEIPT` + `RefundCase` (`LATE_PAYMENT_AFTER_CANCELLATION`).
  - **Không cần phụ huynh phê duyệt lại khi hệ thống hủy lớp:** bỏ qua bước `WAITING_PARENT`, giữ nguyên quy trình xác minh tài khoản nhận tiền gốc; khi học sinh **chủ động xin rút** khỏi lớp đang mở/học, vẫn giữ nguyên quy trình phê duyệt của phụ huynh.

---

## Nhóm 3 — Đảo chiều liên kết Phụ huynh và Học sinh (`BR-FAM`)

- **BR-FAM-01 (Luồng liên kết đảo chiều chuẩn):**
  1. Học sinh vào mục **Gia đình**, tạo mã QR và mã nhập tay 6 chữ số có thời hạn (đề xuất 10 phút) và có thể thu hồi bất kỳ lúc nào.
  2. Phụ huynh quét mã QR hoặc nhập mã 6 số.
  3. Hệ thống hiển thị thông tin nhận diện học sinh **đã che một phần** (ví dụ: họ tên đầy đủ hoặc che một phần + email che dạng `n***@g***.com` + khối lớp/ảnh đại diện không nhạy cảm, không lộ SĐT/CCCD/địa chỉ). Mã QR chỉ chứa `token` ngẫu nhiên ký HMAC hoặc mã dùng 1 lần, **không chứa PII thô**.
  4. Phụ huynh xác nhận gửi yêu cầu liên kết (`FamilyLink` trạng thái `PENDING`).
  5. Học sinh nhận thông báo, kiểm tra thông tin phụ huynh và bấm **Đồng ý** (`LINKED`) hoặc **Từ chối** (`DECLINED`).
- **BR-FAM-02 (Tận dụng hạ tầng & Chống tấn công):**
  - Dùng chung `FamilyInvite`, `FamilyInviteAttempt`, `FamilyLink` — **không tạo hệ thống bảng song song**.
  - Giới hạn số lần đoán mã (tái sử dụng `FamilyInviteAttempt`: 10 lần/10 phút trên mỗi `parentId`), mã hash bằng HMAC-SHA256 (`codeDigest`/`tokenDigest`), chống reuse trái phép (`consumed: true` hoặc `revokedAt`), chống gửi yêu cầu trùng (unique index `{ studentId: 1, parentId: 1 }` cho trạng thái hoạt động `PENDING | LINKED`).
  - Phụ huynh được hủy yêu cầu `PENDING` mình vừa gửi (`CANCELLED`).
- **BR-FAM-03 (Quan hệ N–N, Giới hạn tối đa 2 Phụ huynh & Hủy liên kết):**
  - Giới hạn **tối đa `2` phụ huynh ở trạng thái `LINKED`** cho mỗi học sinh đối với **liên kết mới**. Một phụ huynh được liên kết với nhiều con (`N` con).
  - **Không tự động xóa** các liên kết `LINKED` hợp lệ đã tồn tại trước V4 (kể cả nếu > 2). Duy trì các yêu cầu liên kết cũ đang `PENDING` trong **7 ngày chuyển tiếp**.
  - **Chưa áp đặt quy tắc hủy liên kết theo tuổi** trong V4 vì dữ liệu tuổi và tư cách giám hộ chưa được xác minh đầy đủ.
  - **Admin hỗ trợ tranh chấp / bảo vệ học sinh:** Cung cấp cơ chế Admin (`admin.family`) hỗ trợ xử lý khi phát sinh tranh chấp liên kết hoặc cần bảo vệ học sinh (`AuditLog` đầy đủ).
- **BR-FAM-04 (Tách quyền Học tập khỏi Xác minh CCCD & Nghĩa vụ Tài chính):**
  - Bảo toàn 100% liên kết `LINKED` đã tồn tại trước V4.
  - Phụ huynh `LINKED` + có quyền `parent.learning` (và `parent.children`) được xem kết quả học tập đã công bố của đúng con mình **mà không bắt xác minh CCCD (`financialVerified: true`)**, đồng thời **tách quyền truy cập dữ liệu học tập khỏi nghĩa vụ tài chính đang xử lý**.
  - Thu hồi liên kết (`REMOVED`) cắt ngay lập tức mọi quyền xem học tập tại Backend. Giữ nguyên thanh toán thay, hoàn tiền và nhắn tin phụ huynh–giáo viên hiện tại.

---

## Nhóm 4 — Đề cương và Nền tảng Quản lý Học tập (`BR-LMS-BASE`)

- **BR-LMS-01 (Hiển thị đầy đủ Đề cương từ Snapshot):**
  - Màn hình Chi tiết lớp công khai, Lớp của giáo viên và Lớp của học sinh phải hiển thị Chương/Chuyên đề (`CurriculumUnit`), mô tả, mục tiêu học tập (`learningObjectives`), thời lượng dự kiến và chủ đề (`topics`) từ `GET /api/classes/:id/syllabus`.
- **BR-LMS-02 (Phạm vi neo dữ liệu theo `classId` & Liên kết bền vững với `Session`):**
  - `classId` là phạm vi gốc của toàn bộ bài tập, bài kiểm tra, bảng điểm, đánh giá tổng kết và nhận xét buổi học.
  - `curriculumUnitId` liên kết `Session` và bài tập/kiểm tra với mục tiêu kiến thức/kỹ năng trong đề cương.
  - `sessionId` là liên kết tùy chọn hoặc ngữ cảnh buổi học; khi có đổi lịch (`MAKEUP` session) hoặc xóa/tạo lại buổi học khi lớp còn nháp (`DRAFT`/`NEED_CHANGES`), hệ thống **không làm mất** bài tập, bài nộp, điểm kiểm tra hay nhận xét đã tồn tại (xem quy tắc chuyển neo trong `07_LEARNING_ASSESSMENT_POLICY.md`).
- **BR-LMS-03 (Tái sử dụng tài liệu & Phân tách Demo):**
  - Tận dụng `Session.contents` + `storageService` cho tài liệu buổi học, không tạo model `LearningResource` trùng lặp.
  - Mọi dữ liệu LMS (`Assignment`, `Assessment`, `SessionEvaluation`, `StudentProgressReview`, `GradeHistory`) gắn cờ `isDemo` (hoặc chặn ghi dữ liệu thật vào lớp demo, chỉ cho phép xem dữ liệu mẫu cô lập) để không trộn lẫn thống kê tiến độ, bảng điểm hoặc doanh thu thật.

---

## Nhóm 5 — Bài tập về nhà và Chấm bài (`BR-HW`)

- **BR-HW-01 (Thiết lập & Công bố bài tập):** Giáo viên tạo bài tập cho lớp hoặc gắn buổi học/chuyên đề; thiết lập tiêu đề, hướng dẫn, tài liệu đính kèm, mục tiêu kiến thức/kỹ năng, điểm tối đa (> 0), cho phép/cấm nộp muộn, cho phép/giới hạn nộp lại, thời điểm công bố (`publishAt`) và hạn nộp (`dueAt`). Hỗ trợ lưu `DRAFT`, sửa, `PUBLISHED`, `CLOSED`.
- **BR-HW-02 (Nộp bài, Nộp muộn & Phiên bản bài nộp):** Học sinh nộp trong buổi học hoặc ở nhà dưới dạng văn bản, ảnh hoặc file hợp lệ (`storageService`); mỗi lần nộp hoặc nộp lại sinh một phiên bản mới (`versionNumber` tăng dần) giữ nguyên lịch sử bài làm cũ; đánh dấu cờ `isLate = submittedAt > dueAt` (chặn nếu không cho nộp muộn) và **tuyệt đối không tự động trừ điểm nộp muộn**.
- **BR-HW-03 (Trạng thái, Chấm điểm & Quyền sửa điểm 7 ngày):**
  - Phân biệt rõ trạng thái hiển thị phía học sinh/giáo viên: `NOT_SUBMITTED` (chưa nộp), `SUBMITTED_PENDING_GRADE` (chờ chấm), `RETURNED_FOR_REVISION` (yêu cầu làm lại), `GRADED_DRAFT` (đã chấm nháp, chưa công bố), `PUBLISHED` (đã trả/công bố kết quả).
  - Giáo viên xem danh sách đã nộp / chưa nộp / nộp muộn; chấm điểm (`0..maxScore`), nhập nhận xét, trả bài làm lại hoặc công bố điểm; sửa điểm sau công bố ghi `GradeHistory`. Trong **7 ngày** từ khi công bố tổng kết khóa, GV được sửa kèm lý do; quá 7 ngày, Admin hỗ trợ **mở quyền chỉnh sửa tạm thời cho GV** (Admin không trực tiếp sửa điểm thay GV) và tự động cập nhật tổng kết + thông báo HS/PH.
- **BR-HW-04 (Phụ huynh & Bảo mật file):** Phụ huynh chỉ xem bài tập, trạng thái nộp, điểm và nhận xét **sau khi đã công bố**; file đính kèm và bài làm dùng private storage + signed URL 300s kiểm tra quyền sở hữu lớp/học sinh/phụ huynh ở Backend.

---

## Nhóm 6 — Kiểm tra trực tuyến (`BR-QUIZ`)

- **BR-QUIZ-01 (Phạm vi & Cấu trúc đề giai đoạn đầu):** Hỗ trợ 5 mục đích (`DIAGNOSTIC_PRE`, `MID_SESSION`, `POST_SESSION`, `UNIT_QUIZ`, `FINAL_EXAM`); 3 dạng câu hỏi (`SINGLE_CHOICE` – trắc nghiệm 1 đáp án, `TRUE_FALSE` – đúng/sai, `SHORT_ANSWER` – trả lời ngắn/tự luận đơn giản). Không AI chấm bài, không camera giám sát.
- **BR-QUIZ-02 (Chống sửa đề sai lệch lịch sử & Giấu đáp án):**
  - Đáp án đúng (`correctAnswerKey`) và giải thích (`explanation`) không được trả xuống API học sinh/phụ huynh khi chưa tới thời điểm công bố.
  - Khi đề kiểm tra đã phát sinh ít nhất 1 lượt làm bài (`AssessmentAttempt`), khóa không cho thêm/xóa/đổi điểm/đổi đáp án gây sai lệch lịch sử (hoặc phải tạo phiên bản đề mới `versionNumber + 1` nếu muốn phát đề khác).
- **BR-QUIZ-03 (Kiểm soát thời gian Server & Khôi phục bài):**
  - Đồng hồ làm bài do Backend tính toán: `serverExpiresAt = min(startedAt + durationMinutes, closeAt)`.
  - API auto-save lưu câu trả lời liên tục để học sinh tải lại trang không mất bài.
  - Khi hết giờ (học sinh bấm nộp muộn quá grace window nhỏ hoặc job hệ thống quét `serverExpiresAt`), Backend tự động kết thúc và chốt bài (`AUTO_SUBMITTED`), đảm bảo idempotent không tạo kết quả trùng; mặc định `maxAttempts = 1`.
- **BR-QUIZ-04 (Chấm điểm & Công bố):**
  - Trắc nghiệm & Đúng/Sai chấm tự động ngay khi nộp; Trả lời ngắn/Tự luận chờ giáo viên chấm thủ công (`PENDING_MANUAL_GRADE`).
  - Chỉ hiển thị điểm và/hoặc đáp án đúng theo thiết lập công bố (`showResultPolicy` và hành động công bố của giáo viên).

---

## Nhóm 7 — Đánh giá bắt buộc sau từng buổi học (`BR-EVAL`)

- **BR-EVAL-01 (Đối tượng & Phạm vi):**
  - Áp dụng cho mọi buổi học kết thúc (`COMPLETED`, trừ lớp `isDemo`) của lớp theo chính sách V4.
  - Danh sách học viên cần đánh giá lấy từ danh sách `Enrollment` hiệu lực tại buổi học đối chiếu với `SessionAttendance`.
- **BR-EVAL-02 (Phân biệt Có mặt vs Vắng mặt):**
  - Học sinh có mặt (`PRESENT`, `LATE`): giáo viên đánh giá mức độ (`GOOD` – Tốt, `ACHIEVED` – Đạt, `PARTIAL` – Đạt một phần, `NOT_ACHIEVED` – Chưa đạt), kỹ năng đạt được, nội dung còn hạn chế, nhận xét cá nhân và nội dung cần luyện tập trước buổi sau.
  - Học sinh vắng mặt (`ABSENT`, `EXCUSED`): hệ thống tự đặt trạng thái `NOT_EVALUATED_ABSENT` (*"Vắng – chưa đánh giá"*), **không tự ghi 0 điểm** và không bắt giáo viên nhập đánh giá kiến thức.
- **BR-EVAL-03 (Trải nghiệm đánh giá nhanh & Nhắc hạn):**
  - Giao diện bảng lưới (grid) toàn lớp ngay trong chi tiết buổi học; hỗ trợ mẫu nhận xét nhanh có thể chỉnh sửa, lưu nháp (`DRAFT`), bộ đếm `đã đánh giá / còn thiếu`, công bố (`PUBLISHED`), và chỉnh sửa sau công bố có lưu `editHistory`.
  - Nhắc giáo viên sau 24 giờ kể từ lúc buổi học kết thúc nếu vẫn còn học sinh có mặt chưa được đánh giá & công bố.
- **BR-EVAL-04 (Cách ly với `Review` & Tài chính):**
  - Độc lập hoàn toàn với bảng `Review` (học sinh đánh giá lớp/giáo viên).
  - Thiếu đánh giá buổi học **không** tự động khóa `TeacherEarning`, `Payout` hoặc quyền giảng dạy (chỉ nhắc nhở + hiển thị báo cáo tuân thủ cho Admin).
  - Điều chỉnh điểm danh sau buổi (`ABSENT <-> PRESENT`) tự động đồng bộ lại trạng thái `SessionEvaluation` cần đánh giá bổ sung.

---

## Nhóm 8 — Bảng điểm và Tổng kết khóa học (`BR-GRADE`)

- **BR-GRADE-01 (Nguồn điểm gốc duy nhất & Chuẩn hóa thang 10):**
  - Điểm từng cột lấy trực tiếp từ `AssignmentSubmission` và `AssessmentAttempt` đã công bố (không lưu trùng gây lệch).
  - Quy đổi chuẩn hóa về **thang 10**: `score_10 = (rawScore / maxScore) * 10`. Các bài trong cùng nhóm mặc định **hệ số ngang nhau**.
- **BR-GRADE-02 (Trọng số 40/60, Chuyên cần tách riêng & Điểm tạm tính):**
  - Trọng số mặc định: `assignmentWeight = 40%`, `testWeight = 60%`, tổng luôn bằng `100%` (giáo viên được cấu hình). Điểm chuyên cần (`attendanceRate`) thống kê thành cột độc lập (`0%` trọng số).
  - Điểm tạm tính phải **hiển thị cùng tỷ lệ hoàn thành**; **không chốt kết quả Tổng kết chính thức** khi chưa đáp ứng đủ điều kiện tổng kết.
- **BR-GRADE-03 (Chính sách thiếu bài `EXCLUDE_WITH_FLAG`, Làm tròn & Kết xuất):**
  - `missingPolicy` mặc định là **`EXCLUDE_WITH_FLAG`**: phân biệt rạch ròi **chưa nộp**, **quá hạn**, **vắng**, **chờ chấm**, **chưa công bố** và **điểm `0` thật**. Chính sách `ZERO_AFTER_DEADLINE` (nếu hỗ trợ) bắt buộc **công bố trước khi mở bài** và **không áp dụng hồi tố tùy tiện**.
  - Làm tròn nhất quán 2 chữ số thập phân; mọi sửa điểm hoặc đổi trọng số ghi `GradeHistory`; xuất Excel `.xlsx` an toàn; điểm học tập **không** gắn với nghiệp vụ giải ngân doanh thu giáo viên, học phí hay học bổng.

---

## Nhóm 9 — Theo dõi tiến độ học tập đa môn (`BR-PROG`)

- **BR-PROG-01 (Phía Giáo viên):** Thống kê tiến độ cả lớp, điểm/chuyên cần/tỷ lệ nộp bài từng học sinh, tự động gắn cờ **"Học sinh cần hỗ trợ"** theo tiêu chí minh bạch (ví dụ: tỷ lệ chuyên cần `< 75%`, hoặc trung bình `< 5.0/10`, hoặc `>= 2` buổi liền `NOT_ACHIEVED`/`PARTIAL`, hoặc thiếu `>= 2` bài tập quá hạn), kèm nhận xét định kỳ/tổng kết.
- **BR-PROG-02 (Phía Học sinh):** Trang Học tập tổng hợp việc cần làm (bài tập chưa nộp, bài kiểm tra sắp mở), kết quả theo từng lớp, tiến độ theo môn/kỹ năng, nhận xét của giáo viên và nội dung cần ôn luyện từ các buổi học.
- **BR-PROG-03 (Phía Phụ huynh — Đa môn & Xu hướng kỹ năng):**
  - Chọn con đã liên kết, lọc theo khoảng thời gian (`from`, `to`), xem bảng tổng hợp theo từng **Môn học** (mỗi dòng 1 môn), mở xem chi tiết từng lớp, từng buổi và kết quả **đã công bố**.
  - Hiển thị: tỷ lệ tham gia buổi học, tỷ lệ hoàn thành bài tập, điểm kiểm tra, nhận xét GV và **xu hướng tiến bộ theo kỹ năng**.
  - **Quy tắc chống sai lệch xu hướng:** Chỉ vẽ/kết luận xu hướng tăng/giảm/ổn định khi có **tối thiểu 2 kết quả đã công bố**, gắn **cùng 1 kỹ năng** và **cùng thang đo/loại đánh giá so sánh được**; tuyệt đối không nội suy hay bịa điểm khi thiếu dữ liệu.
- **BR-PROG-04 (Phía Phụ huynh — Bóc tách Tài chính chống đếm trùng & Bảo mật riêng tư):**
  - Phụ huynh có liên kết `LINKED` + quyền `parent.learning` và `parent.payment` được xem đầy đủ 5 chỉ số của đúng con mình: **(1) Tổng học phí**, **(2) Học bổng**, **(3) Số tiền đã thanh toán**, **(4) Số tiền đã hoàn**, **(5) Chi phí thực trả**.
  - **Không cộng trùng học phí khi chuyển lớp** (gom theo chuỗi `transferRootEnrollmentId` / `sourcePaymentId`).
  - **Bảo mật riêng tư tài khoản ngân hàng giữa nhiều phụ huynh:** Phụ huynh **không được xem** thông tin tài khoản ngân hàng hoặc chứng từ riêng tư của phụ huynh khác. Việc có **`financialVerified: true` cũng không mặc nhiên cấp quyền** xem dữ liệu ngân hàng hay chứng từ của người khác.
