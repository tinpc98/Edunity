# BÁO CÁO KIỂM THỬ END-TO-END, BẢO MẬT & ĐỒNG THỜI (E2E & CONCURRENCY)

Mọi kịch bản dưới đây được thực thi thông qua giao thức **HTTP thực (`http://127.0.0.1:3099/api/*`)** gọi vào Express Application (`BackEnd/src/app.js`) kết nối **`MongoMemoryReplSet` v7.0.14 (WiredTiger)** nhằm bảo toàn tuyệt đối dữ liệu Demo DB `edunity_demo_scholarship`.

- **Tập kết quả gốc:** [qa_e2e_concurrency_results.json](file:///d:/Dự%20Án/Edunity/EDUNITY_QA_REPORT/evidence/api/qa_e2e_concurrency_results.json)
- **Log thực thi:** [qa_e2e_concurrency.log](file:///d:/Dự%20Án/Edunity/EDUNITY_QA_REPORT/evidence/logs/qa_e2e_concurrency.log)

---

## 1. Kết quả 5 Luồng Nghiệp vụ End-to-End (E2E-01 .. E2E-05)

| Mã E2E | Tên Kịch Bản Nghiệp Vụ | Chuỗi API & Chuyển đổi Trạng thái Đã Thực thi | Kết quả Thực tế | Trạng thái |
| --- | --- | --- | --- | :---: |
| **E2E-01** | Lớp học trả phí -> PayOS Webhook -> Phòng học Live -> Quyết toán -> Rút tiền GV | `POST /teacher/classes` (201) -> `/submit` (200) -> `POST /admin/classes/:id/approve` (200) -> `POST /classes/:id/enrollments` (201) -> `POST /enrollments/:id/payments` (201) -> Signed `POST /payments/webhooks/payos/tuition` (200, `Enrollment=CONFIRMED`) -> `POST /sessions/:id/join` (200) -> `connect` spoof check (403) -> LiveKit interval + `heartbeat` (200) -> `start` (200) -> `end` (200) -> `POST /admin/settlements/evaluate` (200, `AVAILABLE`) -> `POST /teacher/payouts` Mon (201) -> `approve` (200) -> `complete` Fri + `bankReference` (200, `PAID_OUT`) | Hoàn tất toàn trình; `TeacherEarning` net `900,000đ` -> `PAID_OUT`; `Payout=COMPLETED`. *(Lưu ý: cần policy hoa hồng được duyệt — xem `BUG-CFG-001`)* | **PASS** |
| **E2E-02** | Ủng hộ công khai -> Chiến dịch -> Nộp hồ sơ -> Đối tác xác minh -> Xét chọn & Trao -> Công khai kết quả | `POST /admin/campaigns` (201) -> `publish` (200) -> `POST /public/campaigns/:id/contributions` 10M (201) -> Signed `POST /payments/webhooks/payos/donation` (200, `fundedAmount=10M`) -> 2 SV nộp dossier (1 có `consented:true`, 1 `false`) -> `POST /admin/campaigns/:id/assignments/bulk` (201) -> Manager `bulk-receive` & `bulk-assign-staff` (200) -> Staff cập nhật 6 tab hồ sơ + `submit-for-review` (200) -> Manager `approve` & `batches/submit` (`isConfirmed:true`) -> Admin `bulk-accept` -> `awards/batches` LOCK (201) -> `schedule` (200) -> early `execute` bị chặn (400) -> `execute` đúng hẹn (200) -> `transparency/publish` -> `GET /public/campaigns/:id/results` | Sinh 2 `Scholarship ACTIVE`; công khai hiển thị đúng `"Nguyễn Khánh An"` + trường học, còn SV chưa đồng ý hiển thị `"Học sinh ẩn danh"`, không rò CCCD | **PASS** |
| **E2E-03** | Thanh toán PayOS lệch số tiền -> Hàng đợi Đối soát -> Admin Xử lý | Tạo Enrollment + Payment 1,000,000đ -> Gửi Signed PayOS TUITION Webhook với số tiền `900,000đ` (200) -> `GET /admin/reconciliations` -> `POST /admin/reconciliations/:id/resolve` (`outcome="RESOLVED_REFUNDED"`) | Hệ thống tự động giữ Enrollment ở `PENDING_PAYMENT`, tạo `PaymentReconciliation` và Admin giải quyết thành công (200) | **PASS** |
| **E2E-04** | Đề xuất Sửa điểm danh -> Admin duyệt -> Học sinh gửi Khiếu nại -> Admin giải quyết | `POST /teacher/sessions/:id/attendance/:attId/corrections` (201) -> `POST /admin/attendance-corrections/:attId/:reqId/review` (200) -> `POST /api/reports` (201) -> `PATCH /api/admin/reports/:id` (`RESOLVED`, 200) | Điểm danh cập nhật thành `EXCUSED` kèm lịch sử; khiếu nại chuyển `RESOLVED` | **PASS** |
| **E2E-05** | Học sinh sử dụng Học bổng đã cấp thanh toán học phí lớp mới | Học sinh có `Scholarship` `2,000,000đ` đăng ký lớp học phí `1,500,000đ` -> `POST /enrollments/:id/scholarship-payment` | `Enrollment=CONFIRMED`, `Scholarship.remainingAmount` trừ chính xác còn `500,000đ` | **PASS** |

---

## 2. Kết quả Kiểm thử Bảo mật & Chống Vượt quyền (`SEC-01 .. SEC-11`)

| Mã Probe | Kịch bản Kiểm thử | Kỳ vọng | Thực tế | Trạng thái |
| --- | --- | --- | --- | :---: |
| **SEC-01** | Truy cập `GET /api/admin/overview` không có token (ở non-test runtime) | `401` | `401` | **PASS** |
| **SEC-02** | Tài khoản `STUDENT` gọi `GET /api/admin/users` | `403` | `403` | **PASS** |
| **SEC-03** | Đăng ký mới với `role: "SPONSOR"` (đã ngừng hỗ trợ) | `400` | `400` | **PASS** |
| **SEC-04** | Gọi route cũ `GET /api/sponsor/contributions` | `403` | `403` | **PASS** |
| **SEC-05** | `VERIFIER STAFF` gọi `GET /verifier/reviews` & `GET /verifier/organization/members` | `403 & 403` | `403 / 403` | **PASS** |
| **SEC-06** | Sử dụng Bearer JWT giả mạo / sai chữ ký | `401` | `401` | **PASS** |
| **SEC-07** | Gửi PayOS Webhook với `signature` giả mạo | `400/401/403` | `401 UNAUTHORIZED` | **PASS** |
| **SEC-08** | Đăng nhập -> Rotate Refresh Token -> Logout -> Tái sử dụng Refresh Token cũ | `200 -> 200 -> 401` | `200 / 200 / 401` | **PASS** |
| **SEC-09** | Cấp LiveKit HS256 JWT (`HOST` vs `PARTICIPANT`) và cơ chế fallback `EDUNITY_DEV` | HOST `roomAdmin=true`, STUDENT `false` | `LIVEKIT` & `EDUNITY_DEV` khớp | **PASS** |
| **SEC-10** | IDOR: `Student 2` đọc `GET /api/enrollments/:student1EnrollmentId` | `403/404` | `404` | **PASS** |
| **SEC-11** | Cross-Org IDOR: Verifier của `Org B` đọc hồ sơ được giao cho `Org A` | `403` | `403` | **PASS** |

---

## 3. Kết quả Kiểm thử Đồng thời (Concurrency Races) & Tải Nhẹ (Latency Burst)

| Mã Test | Kịch bản Áp lực Song song | Kết quả DB & Nghiệp vụ | Độ trễ (ms) Min / Avg / P95 / Max | Trạng thái |
| --- | --- | --- | --- | :---: |
| **CONC-01** | Lớp sĩ số `capacity=2`, bắn **10 request đăng ký đồng thời** (`Promise.all`) | Đúng `2` request trả 201 (`enrolledCount=2`, `dbEnr=2`), **0 overbooking** | `250.71 / 299.47 / 317.98 / 317.98` | **PASS** |
| **CONC-02** | Bắn **5 webhook PayOS DONATION trùng lặp đồng thời** cho 1 khoản `500,000đ` | `fundedAmount` chỉ tăng đúng `+500,000đ` (idempotent) | `112.06 / 113.15 / 114.04 / 114.04` | **PASS** |
| **CONC-03** | Giáo viên gửi **5 lệnh rút tiền `900,000đ` đồng thời** trên cùng số dư `900,000đ` | Đúng `1` lệnh tạo Payout (201), 4 lệnh còn lại bị chặn (0 âm số dư) | `140.02 / 156.30 / 161.72 / 161.72` | **PASS** |
| **CONC-04** | Học sinh chi tiêu đồng thời 2 lớp `400,000đ` từ học bổng còn `500,000đ` | Đúng `1` lớp thành công, `remainingAmount = 100,000đ` (không double-spend) | `74.28 / 93.77 / 113.25 / 113.25` | **PASS** |
| **LOAD-01** | **30 request đồng thời** vào `GET /api/classes` | `0` lỗi (`0%` error rate) | `156.55 / 168.67 / 174.73 / 174.82` | **PASS** |
| **LOAD-02** | **20 request đồng thời** vào `GET /api/public/campaigns/:id/results` | `0` lỗi (`0%` error rate) | `196.35 / 198.52 / 201.09 / 201.09` | **PASS** |

---

## 4. Giới hạn Khách quan Ngoài Tầm Tự động (External Boundaries)

1. **Thanh toán Ngân hàng Thật qua PayOS (`PAY-007`):** Môi trường local dùng `localhost` nên máy chủ PayOS bên ngoài không gọi inbound webhook trực tiếp về máy dev, và QA không thực hiện chuyển tiền VND thật. Quy trình mã hóa/xác thực chữ ký `@payos/node` HMAC-SHA256, dispatch giao dịch, xử lý lệch số tiền và idempotency đã được kiểm chứng đầy đủ qua HTTP API cục bộ.
2. **Phần cứng WebRTC Media / Recording Egress LiveKit (`CLS-LIVE-006`):** Đã kiểm chứng sinh token JWT LiveKit chuẩn (`roomAdmin`, `canPublish`, `room`), kiểm chứng chống giả mạo presence (`403`), luồng heartbeat (`200`) và render UI Pre-Join trên Chromium; chưa kiểm tra chất lượng âm thanh/hình ảnh WebRTC trực tiếp giữa nhiều thiết bị vật lý có camera/mic thật hoặc recording MP4 egress trên LiveKit Cloud.
