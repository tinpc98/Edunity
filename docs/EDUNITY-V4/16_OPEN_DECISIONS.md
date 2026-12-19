# 16 — SỔ QUYẾT ĐỊNH NGHIỆP VỤ & KỸ THUẬT EDUNITY V4 (`OD-01` – `OD-10`)

> **Trạng thái tài liệu:** Toàn bộ 10 quyết định từ `OD-01` đến `OD-10` đã được **chốt chính thức tại Prompt 01.1** và đồng bộ xuyên suốt cả 17 tài liệu trong `docs/EDUNITY-V4/`. Dưới đây ghi rõ **quyết định cuối cùng**, **tác động kiến trúc** và **các điểm kỹ thuật cần xác minh khi triển khai**.

---

## Bảng tổng hợp Trạng thái Quyết định (`OD-01` -> `OD-10`)

| Mã | Chủ đề | Trạng thái | Phương án chốt cuối cùng | Prompt thực thi chính |
|---|---|---|---|---|
| `OD-01` | Sĩ số & Lớp `DRAFT`/`NEED_CHANGES` | **ĐÃ CHỐT (A)** | Paid 5–20, Free 5–35, min=5; `DRAFT`/`NEED_CHANGES` nâng chuẩn V4 trước submit; bảo toàn lớp cũ đã nộp/đang hoạt động; Demo riêng | Prompt 02 (+ gating từ Prompt 03) |
| `OD-02` | Trạng thái `Enrollment` trong cửa sổ 48h | **ĐÃ CHỐT (A)** | Tách `enrollmentStatus` (`CANCELLED`) & `cancellationChoiceStatus` (`PENDING_CHOICE` -> ...); tách chọn hoàn vs `RefundCase.status` | Prompt 03 |
| `OD-03` | Chủ thể xác nhận Chuyển lớp | **ĐÃ CHỐT (A)** | Chỉ `STUDENT` xác nhận chuyển lớp; `PARENT` xem & nhận thông báo; bảo toàn `payerUserId` gốc | Prompt 03 |
| `OD-04` | Thời hạn 48h & Lớp đích hợp lệ | **ĐÃ CHỐT (B)** | Cố định **48h, không gia hạn**; nhắc 12h & 2h; cùng khóa + cùng đúng mức học phí; BE check hạn trực tiếp | Prompt 03 |
| `OD-05` | Liên kết Gia đình, Giới hạn & Tuổi | **ĐÃ CHỐT (Tùy chỉnh)** | Tối đa **2 PH `LINKED`** cho liên kết mới; 1 PH nhiều con; giữ toàn bộ liên kết cũ; QR HS -> PH -> HS duyệt; không đòi CCCD xem học tập; tách quyền học tập khỏi nghĩa vụ tài chính đang xử lý; Admin hỗ trợ tranh chấp; chưa áp rule tuổi | Prompt 04 |
| `OD-06` | Quyền xem tài chính nhiều Phụ huynh | **ĐÃ CHỐT (A + Điều chỉnh)** | Xem 5 chỉ số tài chính (học phí, học bổng, đã trả, đã hoàn, thực trả), không cộng trùng; **cấm xem số tài khoản NH/chứng từ của PH khác kể cả khi `financialVerified`** | Prompt 04 & 10 |
| `OD-07` | Thang điểm, Trọng số & Thiếu bài | **ĐÃ CHỐT (A)** | Thang 10; cùng nhóm ngang nhau; mặc định 40% BT / 60% KT; chuyên cần tách riêng; `missingPolicy: EXCLUDE_WITH_FLAG`; điểm tạm tính kèm % hoàn thành; `ZERO_AFTER_DEADLINE` phải công bố trước, cấm hồi tố | Prompt 09 |
| `OD-08` | Nộp muộn & Sửa điểm sau Tổng kết | **ĐÃ CHỐT (Tùy chỉnh)** | Không tự trừ điểm nộp muộn; sửa 7 ngày sau tổng kết (lý do + `GradeHistory`); >7 ngày Admin mở quyền sửa cho GV (không sửa thay); cập nhật tổng kết & báo HS/PH; tách rời doanh thu | Prompt 06 & 09 |
| `OD-09` | Cron Jobs, `JobLock` & Settlement | **ĐÃ CHỐT (Tùy chỉnh)** | Dùng `JobLock`; auto-submit 1 phút; hết hạn 48h & nhắc đánh giá 5 phút; BE check hạn trực tiếp; nhắc hạn chống trùng; **không tự bật `financialSettlementJob`** | Prompt 03, 07, 08 |
| `OD-10` | Chuyển tiếp V3 & Tàn dư LMS cũ | **ĐÃ CHỐT (Tùy chỉnh)** | Giữ request cũ `PENDING` 7 ngày; giữ 100% liên kết hợp lệ; **không xóa/sửa tùy tiện** `Message.js`, `StudentPaymentsPage.tsx` nếu chưa xác minh đủ dependency/route/hồi quy | Prompt 04 & 05 |

---

## Chi tiết từng Quyết định & Điểm Kỹ thuật còn cần Xác minh

### `OD-01`: Quy tắc Sĩ số & Lớp `DRAFT` / `NEED_CHANGES`
- **Trạng thái:** **ĐÃ CHỐT — Chọn Phương án A**.
- **Quyết định cuối cùng:**
  - Lớp trả học phí (`PAID`): sĩ số `5–20`, lớp miễn phí (`FREE`): `5–35`, `minimumEnrollment = 5` cố định.
  - Lớp đang ở `DRAFT` hoặc `NEED_CHANGES` bắt buộc đáp ứng chính sách V4 trước khi nộp duyệt (`submit`).
  - Bảo toàn chính sách `"V3"` của lớp cũ đã nộp duyệt (`PENDING_APPROVAL`) hoặc đang hoạt động/hoàn thành (`OPEN`, `IN_PROGRESS`, `COMPLETED`). Lớp Demo (`isDemo: true`) xử lý riêng.
  - **Cổng an toàn phụ thuộc:** Không kích hoạt tự động hủy lớp V4 khi quy trình chuyển lớp & hoàn tiền tương ứng (Prompt 03) chưa sẵn sàng.
- **Điểm kỹ thuật cần xác minh khi triển khai:** Kiểm kê trước số lượng lớp hiện đang ở `DRAFT`/`NEED_CHANGES` trong staging/production DB để thông báo UI mượt mà khi giáo viên mở lại bản nháp chỉnh sửa.

---

### `OD-02`: Tách trạng thái `Enrollment` và `cancellationChoiceStatus`
- **Trạng thái:** **ĐÃ CHỐT — Chọn Phương án A**.
- **Quyết định cuối cùng:**
  - Tách rạch ròi `enrollmentStatus = "CANCELLED"` (đóng ngay quyền tham gia lớp hủy) và `cancellationChoiceStatus = "PENDING_CHOICE"` (mở cửa sổ lựa chọn 48 giờ).
  - Phân biệt rõ trạng thái chọn hoàn tiền (`REFUND_SELECTED` / `EXPIRED_AUTO_REFUND`) với trạng thái xử lý hoàn tiền thực tế (`RefundCase.status`).
  - Đảm bảo chuyển lớp (`TRANSFERRED`) và hoàn tiền loại trừ lẫn nhau bằng MongoDB transaction, khóa đồng thời (CAS) và idempotency; không làm mất quyền lợi học bổng.
- **Điểm kỹ thuật cần xác minh:** Rà soát kỹ các query ở `StudentEnrollmentsPage` & `StudentClassSessionsPage` để học sinh có `enrollmentStatus: "CANCELLED"` + `cancellationChoiceStatus: "PENDING_CHOICE"` vẫn nhìn thấy banner lựa chọn 48h ở trang Đăng ký dù không vào được phòng học lớp hủy.

---

### `OD-03`: Quyền xác nhận Chuyển lớp 48h
- **Trạng thái:** **ĐÃ CHỐT — Chọn Phương án A**.
- **Quyết định cuối cùng:**
  - Chỉ **`STUDENT`** mới được quyền xác nhận chuyển lớp hoặc chọn hoàn tiền.
  - **`PARENT`** chỉ xem trạng thái lựa chọn/hoàn tiền và nhận thông báo theo quyền `parent.children`.
  - Bảo toàn tuyệt đối thông tin người thanh toán ban đầu (`Payment.payerUserId`, `RefundCase.recipientUserId`).
- **Điểm kỹ thuật cần xác minh:** Đảm bảo luồng thông báo nhắc nhở hướng đúng tới tài khoản `STUDENT` để học sinh thao tác kịp hạn, đồng thời hiển thị rõ thông báo trạng thái cho `PARENT` biết ai đang giữ quyền thao tác.

---

### `OD-04`: Cửa sổ cố định 48h, Nhắc hạn & Lớp đích hợp lệ
- **Trạng thái:** **ĐÃ CHỐT — Chọn Phương án B (không gia hạn)**.
- **Quyết định cuối cùng:**
  - Giữ thời hạn cố định **48 giờ**, **không gia hạn** dưới mọi hình thức (kể cả khi gặp lỗi hết chỗ phút cuối).
  - Nhắc trước **12 giờ** và trước **2 giờ** (dùng `dedupeKey` chống gửi trùng).
  - Hết hạn tự động chốt `EXPIRED_AUTO_REFUND`, tạo `RefundCase` hoặc hoàn trả `ScholarshipUsage` phù hợp.
  - Chỉ chuyển sang lớp **cùng `courseId`**, **cùng đúng mức học phí đã ghi nhận (`price === tuitionAmount`)**, còn tuyển sinh (`enrollmentEnd > now`) và còn chỗ (`enrolledCount < capacity`). Không thu thêm và không hoàn phần chênh lệch.
  - Backend **kiểm tra trực tiếp thời hạn `now < cancellationChoiceDeadlineAt`** trên từng API request, tuyệt đối không phụ thuộc vào thời điểm cron đã chạy hay chưa.
- **Điểm kỹ thuật cần xác minh:** Kiểm tra đồng bộ múi giờ UTC trên MongoDB & `APP_TZ_OFFSET_MINUTES` (`420`) khi hiển thị mốc hết hạn 48h và thời điểm gửi thông báo nhắc 12h/2h.

---

### `OD-05`: Đảo chiều Liên kết Gia đình, Giới hạn 2 Phụ huynh & Xử lý tranh chấp
- **Trạng thái:** **ĐÃ CHỐT — Phương án Tùy chỉnh chính thức**.
- **Quyết định cuối cùng:**
  - Giới hạn tối đa **2 phụ huynh `LINKED`** cho mỗi học sinh đối với **liên kết mới**; 1 phụ huynh được liên kết với nhiều con.
  - **Không tự động xóa** các liên kết hợp lệ cũ (kể cả khi dữ liệu cũ có > 2 phụ huynh).
  - Học sinh tạo QR/mã -> Phụ huynh quét/nhập -> Học sinh xác nhận. Không bắt xác minh CCCD (`financialVerified`) để xem kết quả học tập.
  - Tách quyền truy cập dữ liệu học tập khỏi nghĩa vụ tài chính đang xử lý.
  - Có cơ chế Admin (`admin.family`, `resolve-dispute`) hỗ trợ khi có tranh chấp hoặc cần bảo vệ học sinh.
  - **Chưa áp đặt quy tắc hủy liên kết theo tuổi** trong giai đoạn V4 vì dữ liệu tuổi (`studentProfile.dateOfBirth`) và tư cách giám hộ hợp pháp chưa được xác minh đầy đủ.
- **Điểm kỹ thuật cần xác minh:** Xác định chính xác tiêu chí/quy trình Admin xác minh tranh chấp trước khi thu hồi liên kết (ví dụ yêu cầu bằng chứng hoặc nhật ký chat/đối chất trước khi gọi `resolve-dispute`).

---

### `OD-06`: Quyền xem thông tin Tài chính & Bảo mật Ngân hàng giữa nhiều Phụ huynh
- **Trạng thái:** **ĐÃ CHỐT — Chọn Phương án A có điều chỉnh**.
- **Quyết định cuối cùng:**
  - Phụ huynh có liên kết `LINKED` và quyền `parent.learning` + `parent.payment` được xem đầy đủ **5 chỉ số**: **tổng học phí**, **học bổng**, **số tiền đã thanh toán**, **số tiền đã hoàn**, **chi phí thực trả** (không cộng trùng khi chuyển lớp).
  - **Không xem thông tin tài khoản ngân hàng hoặc chứng từ riêng tư của phụ huynh khác.**
  - **`financialVerified: true` KHÔNG mặc nhiên cấp quyền xem dữ liệu ngân hàng hay chứng từ của người khác.**
- **Điểm kỹ thuật cần xác minh:** Kiểm tra lại toàn bộ API tài chính hiện hành (`paymentService.getPaymentById`, `listChildPayments`, `refundPortalService`) xem có chỗ nào vô tình trả trường ngân hàng / chứng từ / mã tham chiếu cho phụ huynh không phải `payerUserId`/`recipientUserId` hay không để đồng bộ chính sách bảo mật này.

---

### `OD-07`: Chuẩn hóa Thang điểm, Trọng số 40/60, Điểm tạm tính & `EXCLUDE_WITH_FLAG`
- **Trạng thái:** **ĐÃ CHỐT — Chọn Phương án A**.
- **Quyết định cuối cùng:**
  - Chuẩn hóa điểm về **thang 10**; các bài trong cùng nhóm mặc định **hệ số ngang nhau**.
  - Trọng số mặc định **Bài tập 40% – Kiểm tra 60%** (tổng 100%, giáo viên cấu hình theo lớp); **Chuyên cần thống kê riêng**.
  - `missingPolicy` mặc định là **`EXCLUDE_WITH_FLAG`**. Phân biệt rạch ròi: **chưa nộp**, **quá hạn**, **vắng**, **chờ chấm**, **chưa công bố**, và **điểm `0` thật**.
  - **Điểm tạm tính** hiển thị kèm **tỷ lệ hoàn thành**; **không chốt kết quả Tổng kết chính thức (`FINAL_SUMMARY`) khi chưa đáp ứng điều kiện tổng kết**.
  - Nếu hỗ trợ `ZERO_AFTER_DEADLINE`, chính sách phải **công bố trước khi mở bài** và **tuyệt đối không áp dụng hồi tố tùy tiện**.
- **Điểm kỹ thuật cần xác minh:** Xác định bộ điều kiện tối thiểu cụ thể cho nút "Chốt tổng kết khóa" trên UI (ví dụ: không còn bài nộp/lượt thi ở trạng thái `SUBMITTED_PENDING_GRADE`/`PENDING_MANUAL_GRADE`/`GRADED` nháp và lớp có tối thiểu 1 cột điểm hoặc 100% bài đã mở đã qua hạn/chấm).

---

### `OD-08`: Không tự trừ điểm Nộp muộn, Cửa sổ sửa điểm 7 ngày & Admin mở khóa quyền
- **Trạng thái:** **ĐÃ CHỐT — Phương án Tùy chỉnh chính thức**.
- **Quyết định cuối cùng:**
  - **Không** tự động trừ điểm nộp muộn.
  - Giáo viên được sửa điểm trong vòng **7 ngày** kể từ khi công bố tổng kết (`FINAL_SUMMARY`), bắt buộc ghi **lý do** và `GradeHistory`.
  - Sau thời hạn 7 ngày, Admin hỗ trợ **mở quyền chỉnh sửa tạm thời (`gradebook-unlock`)**, **không** trực tiếp sửa điểm thay giáo viên.
  - Hệ thống tự động cập nhật `StudentProgressReview` tương ứng và **thông báo cho Học sinh + Phụ huynh**. Tuyệt đối không gắn với nghiệp vụ giải ngân doanh thu (`TeacherEarning`/`Payout`).
- **Điểm kỹ thuật cần xác minh:** Thời lượng mặc định của cửa sổ gia hạn khi Admin mở khóa (ví dụ 24h hay 48h cho phép giáo viên chỉnh sửa xong rồi tự đóng lại).

---

### `OD-09`: Cron Jobs, `JobLock` & Giữ nguyên `financialSettlementJob`
- **Trạng thái:** **ĐÃ CHỐT — Phương án Tùy chỉnh chính thức**.
- **Quyết định cuối cùng:**
  - Tận dụng `JobLock` chống chạy trùng tác vụ trên mọi node.
  - Auto-submit bài kiểm tra chạy **mỗi 1 phút**; kiểm tra hết hạn lựa chọn chuyển lớp 48h và nhắc đánh giá sau 24h chạy **mỗi 5 phút** (`maintenanceJob`).
  - Backend vẫn **kiểm tra trực tiếp deadline trên từng request** ngay lúc nhận yêu cầu.
  - Toàn bộ thông báo nhắc hạn dùng `dedupeKey` chống gửi trùng.
  - **Không tự ý kích hoạt `financialSettlementJob` hoặc sửa cơ chế giải ngân doanh thu** trong V4; cần xác minh riêng với nhóm BackEnd trước khi thay đổi bất kỳ hành vi nào của settlement/payout.
- **Điểm kỹ thuật cần xác minh:** Trao đổi riêng với nhóm BackEnd về lịch chạy hiện tại (manual trigger vs external scheduler) của `financialSettlementJob` để không xung đột hạ tầng vận hành thật.

---

### `OD-10`: Chuyển tiếp Liên kết Gia đình 7 ngày & Bảo toàn Tàn dư LMS cũ
- **Trạng thái:** **ĐÃ CHỐT — Phương án Tùy chỉnh chính thức**.
- **Quyết định cuối cùng:**
  - Duy trì các yêu cầu liên kết gia đình V3 cũ đang `PENDING` trong **7 ngày chuyển tiếp**; bảo toàn toàn bộ liên kết `LINKED` hợp lệ.
  - **Chỉ dọn tàn dư LMS cũ sau khi xác minh đầy đủ dependency, import, route và kiểm thử hồi quy thành công.** Tuyệt đối **không xóa hoặc sửa tùy tiện** `BackEnd/src/models/Message.js`, `FrontEnd/src/features/student/payments/StudentPaymentsPage.tsx` hoặc các file liên quan.
- **Điểm kỹ thuật cần xác minh:** Chạy kiểm tra tham chiếu chéo toàn repo (kể cả test helper và script clone/preflight) đối với `MESSAGE_MODERATION_STATUSES` trong `Message.js` trước khi đụng vào file này ở Prompt 05.
