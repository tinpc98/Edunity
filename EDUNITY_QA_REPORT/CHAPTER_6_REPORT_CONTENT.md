# CHƯƠNG 6: KIỂM THỬ VÀ ĐÁNH GIÁ HỆ THỐNG (NỘI DUNG BÁO CÁO TỐT NGHIỆP)

> *Ghi chú phương pháp lập bảng:* Do tệp `Edunity_Bao_cao_cap_nhat_Chuong_5_6.docx` không có mặt trong phạm vi dự án tại thời điểm kiểm thử (tệp `Edunity_Bao_cao_hoan_thien_chuong_5.docx` hiện lưu mẫu cũ), toàn bộ **120 Test Case** dưới đây được chuẩn hóa theo đúng 15 nhóm nghiệp vụ hiện hành của phiên bản nghiệm thu Edunity và đối chiếu trực tiếp với kết quả thực thi thực tế ngày 06/12/2026.

---

## 6.1. Mục tiêu và Phạm vi Kiểm thử

Quá trình kiểm thử hệ thống Website kết nối học tập **Edunity** được thực hiện nhằm đánh giá toàn diện trên 5 khía cạnh:
1. **Tính đúng đắn chức năng:** Xác minh đầy đủ 15 phân hệ nghiệp vụ cho 6 nhóm đối tượng sử dụng (`Public/Khách`, `Học sinh`, `Giáo viên`, `Quản trị viên`, `Trưởng nhóm Đối tác Xác minh - Manager`, `Chuyên viên Đối tác Xác minh - Staff`).
2. **Toàn vẹn giao dịch & dòng tiền:** Kiểm chứng tách bạch hai kênh thanh toán **PayOS Tuition** (học phí) và **PayOS Donation** (tài trợ học bổng), đối soát sai lệch số tiền, tạm giữ 7 ngày trước quyết toán giáo viên, khóa đổi tài khoản ngân hàng và quy trình giải ngân học bổng đồng loạt.
3. **An toàn thông tin & phân quyền (RBAC/PII):** Ngăn chặn truy cập trái phép (401/403/404), mã hóa dữ liệu nhạy cảm (CCCD, số tài khoản ngân hàng), ẩn danh người nhận học bổng khi chưa có đồng thuận công khai, và chống giả mạo điểm danh phòng học.
4. **Xử lý đồng thời (Concurrency Safety):** Đảm bảo không vượt sĩ số lớp học, không ghi nhận trùng webhook thanh toán, không rút tiền âm số dư, và không chi tiêu trùng số dư học bổng khi nhiều yêu cầu đến đồng thời.
5. **Giao diện đa thiết bị (UI/Responsive):** Kiểm tra thực tế bằng trình duyệt Chromium qua Playwright trên 4 độ phân giải (`1920x1080`, `1366x768`, `768x1024`, `390x844`).

---

## 6.2. Môi trường và Công cụ Kiểm thử

| Thành phần | Công cụ / Phiên bản Thực tế | Mục đích |
| --- | --- | --- |
| **Runtime Backend** | Node.js `v22.16.0`, Express `5.2.1` | Thực thi API và middleware kiểm soát |
| **Database Cô lập** | `MongoMemoryReplSet` v7.0.14 (WiredTiger) | Hỗ trợ giao dịch đa tài liệu (ACID Transaction) mà không ảnh hưởng dữ liệu Demo trên MongoDB Atlas |
| **Kiểm thử Tự động Backend** | Jest `30.5.2` + Supertest `7.2.2` | Chạy `105` test suites (`1,870` assertions) và đo độ phủ mã nguồn |
| **Kiểm thử Frontend & E2E** | Oxlint, TypeScript `tsc -b`, Vite `8.3.0`, Playwright (Chromium Headless) | Kiểm tra tĩnh mã nguồn, đóng gói production, 53 E2E mocked flows và 85 lần kiểm tra UI 6 vai trò |

---

## 6.3. Kết quả Kiểm thử Tự động (Automated Tests & Code Coverage)

### 6.3.1. Kết quả Bộ Kiểm thử Backend (Jest)
- **Tổng số suite đã thực thi:** `105` suite — **`97` suite PASS**, `8` suite FAIL (`92.38%`).
- **Tổng số test case (assertions):** `1,870` — **`1,852` PASS**, `18` FAIL, `0` skipped (**`99.04%` tỷ lệ thành công**).
- **Tổng thời gian chạy:** `19 phút 34 giây`.
- **Độ phủ mã nguồn trên `222` tệp nguồn `BackEnd/src/`:**
  - **Lines:** `82.18%` (`18,860 / 22,949`)
  - **Statements:** `79.82%` (`19,943 / 24,982`)
  - **Functions:** `83.55%` (`2,353 / 2,816`)
  - **Branches:** `64.22%` (`13,498 / 21,016`)
- **Phân tích lỗi ở 8 suite:** `7` suite (`17` assertions) thất bại do mã test ở các giai đoạn trước chưa được cập nhật theo thay đổi nghiệp vụ mới nhất của phiên bản V3 (như ngừng đăng ký tài khoản `SPONSOR`, bổ sung trường cư trú bắt buộc khi nộp hồ sơ học bổng tổ chức, tăng từ 51 lên 65 Mongoose models); `1` suite (`phase0ReplSet.test.js`) phát hiện lệch khai báo unique index trong `migrationPreflight.js` so với model `ScholarshipApplication` (`BUG-DB-001`).

### 6.3.2. Kết quả Kiểm thử Mã nguồn & Giao diện Tự động Frontend
- **Phân tích tĩnh (`oxlint`):** `0` lỗi (`8` cảnh báo tối ưu React Hook) trên `374` tệp trong `998ms`.
- **Biên dịch TypeScript & Đóng gói (`tsc -b && vite build`):** Thành công với `0` lỗi (`3,483` modules trong `9.57s`).
- **Playwright E2E (`53` kịch bản trên `9` file `.spec.ts`):** **`49 / 53` PASS (`92.45%`)**, `4` FAIL đều nằm tại `verification-organization.spec.ts` do selector văn bản cũ trước khi áp dụng cải tiến giao diện FIX 12 và FIX 14.

---

## 6.4. Kết quả Kiểm thử Chức năng theo 15 Nhóm Nghiệp vụ (120 Test Cases)

*(Chi tiết từng test case được lưu trong phụ lục [EDUNITY_TEST_CASE_RESULTS.xlsx](file:///d:/Dự%20Án/Edunity/EDUNITY_QA_REPORT/EDUNITY_TEST_CASE_RESULTS.xlsx).)*

| Mã Nhóm | Phân hệ Nghiệp vụ | Tổng TC | PASS | FAIL | PARTIAL | BLOCKED | N/A | Tỷ lệ PASS (hợp lệ) |
| :---: | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| **GRP-01** | Xác thực, Phân quyền & Quản lý Người dùng | 9 | 9 | 0 | 0 | 0 | 0 | 100.0% |
| **GRP-02** | Hồ sơ Giáo viên, Xác minh KYC, Hợp đồng & Quyền Giảng dạy | 8 | 8 | 0 | 0 | 0 | 0 | 100.0% |
| **GRP-03** | Danh mục, Môn học & Địa giới Hành chính | 8 | 8 | 0 | 0 | 0 | 0 | 100.0% |
| **GRP-04** | Khóa học, Đề xuất Khóa học & Giáo trình | 8 | 7 | 0 | 0 | 0 | 1 | 100.0% |
| **GRP-05** | Mở Lớp học, Kiểm duyệt, Sinh Lịch & Vòng đời Lớp | 8 | 8 | 0 | 0 | 0 | 0 | 100.0% |
| **GRP-06** | Đăng ký Học (Enrollment), Giữ chỗ & Chống vượt Sĩ số | 8 | 8 | 0 | 0 | 0 | 0 | 100.0% |
| **GRP-07** | Phòng học Trực tuyến (LiveKit), Hiện diện & Điểm danh | 8 | 6 | 1 | 1 | 0 | 0 | 75.0% |
| **GRP-08** | Thanh toán Học phí, PayOS VietQR, Webhook & Đối soát | 8 | 6 | 1 | 0 | 1 | 0 | 85.7% |
| **GRP-09** | Doanh thu Giáo viên, Settlement 7 ngày & Rút tiền | 8 | 6 | 2 | 0 | 0 | 0 | 75.0% |
| **GRP-10** | Sửa Điểm danh, Sự cố Lớp học & Dời lịch | 8 | 7 | 1 | 0 | 0 | 0 | 87.5% |
| **GRP-11** | Chiến dịch Học bổng, Đóng góp Công khai & Minh bạch | 8 | 7 | 1 | 0 | 0 | 0 | 87.5% |
| **GRP-12** | Hồ sơ Học bổng, Đối tác Xác minh & Thẩm định 8 Tab | 8 | 5 | 2 | 1 | 0 | 0 | 62.5% |
| **GRP-13** | Xét chọn Học bổng, Giải ngân & Kết quả Công khai | 8 | 8 | 0 | 0 | 0 | 0 | 100.0% |
| **GRP-14** | Khiếu nại, Đánh giá, Nhắn tin, Thông báo & Thùng rác | 8 | 6 | 2 | 0 | 0 | 0 | 75.0% |
| **GRP-15** | Bảo mật, Chống IDOR/Leak PII, Sao lưu & Cấu hình Triển khai | 8 | 6 | 1 | 1 | 0 | 0 | 75.0% |
| **TỔNG** | **Toàn bộ 15 phân hệ hệ thống** | **120** | **104** | **11** | **3** | **1** | **1** | **88.9%** *(104/117 thực thi)* |

---

## 6.5. Kết quả Kiểm thử Luồng Nghiệp vụ End-to-End, Đồng thời & Hiệu năng

### 6.5.1. Kiểm thử 5 Luồng End-to-End Toàn trình (`E2E-01 .. E2E-05`)
Tất cả **5 / 5** kịch bản E2E được thực thi thực tế qua HTTP API trên `MongoMemoryReplSet` đều **ĐẠT (PASS)**:
- **E2E-01:** Tạo lớp -> Duyệt lớp -> Mở lớp -> Học sinh đăng ký & xác thực PayOS Tuition Webhook (`CONFIRMED`) -> Phòng học trực tuyến (kiểm tra chặn spoof `403`, LiveKit interval + heartbeat `200`, chốt điểm danh) -> Settlement (khi cấu hình policy được duyệt) -> Yêu cầu rút tiền Thứ Hai -> Admin chi trả Thứ Sáu (`PAID_OUT`).
- **E2E-02:** Tạo & Công bố chiến dịch -> Đóng góp công khai + PayOS Donation Webhook (`+10,000,000đ`) -> 2 Học sinh nộp hồ sơ -> Admin phân công tới Đối tác -> Manager nhận & giao Staff -> Staff thẩm định & nộp -> Manager duyệt & bàn giao Batch -> Admin nghiệm thu -> Khóa đợt trao & Giải ngân đồng loạt -> Công khai kết quả hiển thị tên + trường cho học sinh đồng ý, hiển thị `"Học sinh ẩn danh"` cho học sinh chưa đồng ý và không lộ CCCD.
- **E2E-03:** Xác thực PayOS Webhook lệch số tiền (`900,000đ` / `1,000,000đ`) -> Tự động tạo `PaymentReconciliation` -> Admin tra cứu và giải quyết (`RESOLVED_REFUNDED`).
- **E2E-04:** Đề xuất sửa điểm danh -> Admin duyệt (`EXCUSED`) + Học sinh gửi khiếu nại -> Admin giải quyết (`RESOLVED`).
- **E2E-05:** Học sinh áp dụng học bổng `2,000,000đ` thanh toán lớp mới `1,500,000đ` -> Ghi danh `CONFIRMED`, số dư học bổng còn đúng `500,000đ`.

### 6.5.2. Kiểm thử An toàn Phân quyền (`11 / 11` PASS) & Đồng thời / Áp lực Tải (`6 / 6` PASS)
- **Bảo mật (`SEC-01..11`):** 100% truy cập trái phép trả đúng `401`/`403`/`404` (chặn Guest vào Admin, chặn Student đọc đơn của nhau, chặn Staff vào màn hình/API duyệt báo cáo của Manager, chặn Đối tác B xem hồ sơ Đối tác A, từ chối HMAC PayOS giả mạo, vô hiệu Refresh Token sau đăng xuất).
- **Đồng thời (`CONC-01..04`):**
  - 10 học sinh đăng ký song song vào lớp `capacity=2`: Chỉ đúng 2 người thành công, `0` overbooking (`p95 = 317.98ms`).
  - 5 PayOS webhook DONATION trùng lặp bắn song song: Quỹ chỉ tăng đúng 1 lần (`+500,000đ`, `p95 = 114.04ms`).
  - 5 yêu cầu rút tiền song song từ 1 giáo viên: Chỉ đúng 1 Payout được tạo (`201`), 4 lệnh trùng bị chặn (`p95 = 161.72ms`).
  - 2 giao dịch dùng cùng học bổng `500,000đ` cho 2 lớp `400,000đ` đồng thời: Chỉ 1 lớp thanh toán thành công, số dư còn `100,000đ` (`p95 = 113.25ms`).
- **Độ trễ tải nhẹ (`LOAD-01..02`):** `30` request song song `GET /api/classes` đạt `0%` lỗi (`avg = 168.67ms`, `p95 = 174.73ms`); `20` request song song `GET /public/campaigns/:id/results` đạt `0%` lỗi (`avg = 198.52ms`, `p95 = 201.09ms`).

---

## 6.6. Kết quả Kiểm thử Giao diện (6 Vai trò x 4 Kích thước Màn hình)

Playwright đã kiểm tra **85 lượt tải trang** kết hợp across **6 vai trò** (`Public`, `Student`, `Teacher`, `Admin`, `Manager`, `Staff`) trên **4 độ phân giải** (`1920x1080`, `1366x768`, `768x1024`, `390x844`) kèm `64` ảnh chụp minh chứng:
- **Tính ổn định kỹ thuật:** `0` lỗi crash JavaScript (`pageerror`), `0` lỗi máy chủ HTTP 5xx. Giao diện Admin Tài chính (FIX 13), Cổng Đối tác Xác minh (FIX 14), và Bảng Đối tác / Kết quả Công khai (FIX 11.1 / FIX 12) hiển thị đồng bộ, sạch sẽ trên Desktop và Laptop.
- **Hạn chế giao diện cần chỉnh sửa:** Phát hiện `4` điểm tràn ngang trên thiết bị nhỏ (`StudentLayout` chưa thu gọn sidebar ở `390px` gây tràn `+88px`/`+128px`, Hero Trang chủ tràn `+22px` ở `390px`, trang Chiến dịch tràn `+81px` ở `768px`), cùng `4` ảnh avatar giáo viên demo thiếu file vật lý và `31` cảnh báo prop cũ của thư viện Ant Design v6 trên console.

---

## 6.7. Đánh giá Chung & Khuyến nghị Trước Nghiệm thu

Hệ thống **Edunity** đạt mức hoàn thiện cao về kiến trúc phân quyền, an toàn giao dịch tài chính và cơ chế chống tranh chấp đồng thời trên cơ sở dữ liệu MongoDB Replica Set (`99.04%` unit/integration tests pass, `5/5` E2E pass, `4/4` race tests pass). Để đạt trạng thái hoàn chỉnh nhất cho buổi bảo vệ tốt nghiệp và triển khai thực tế, nhóm phát triển cần thực hiện 4 khắc phục ưu tiên:
1. Bổ sung biến chính sách hoa hồng (`COMMISSION_RATE`, `COMMISSION_POLICY_VERSION`, `COMMISSION_POLICY_APPROVED=true`) vào `.env` và gắn `financialSettlementJob.js` vào `server.js`.
2. Dọn bỏ khai báo trùng `LIVEKIT_*` trong `BackEnd/.env` và chuẩn hóa các biến bí mật cho môi trường Production theo `src/config/env.js`.
3. Chuyển `StudentLayout` sang dạng ngăn kéo (Drawer) trên màn hình di động `<768px` và xếp chồng Hero Banner trang chủ trên màn hình `390px`.
4. Cập nhật lại bộ test cũ (`verification-organization.spec.ts` và 7 Jest suite lỗi test-drift) cùng `UNIQUE_INDEX_SPECS` trong `migrationPreflight.js` để đạt trạng thái xanh 100% toàn bộ pipeline CI.
