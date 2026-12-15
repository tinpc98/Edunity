# BÁO CÁO XÁC MINH TRIỂN KHAI, CẤU HÌNH & AN TOÀN DỮ LIỆU (DEPLOYMENT VERIFICATION)

> **Quy tắc bảo mật báo cáo:** Tuyệt đối không ghi giá trị bí mật (secrets, passwords, API keys, checksum keys, JWT, số tài khoản, CCCD hoặc chuỗi URI MongoDB) vào tài liệu này. Chỉ ghi tên biến và trạng thái kiểm tra cấu hình.

---

## 1. Kiểm tra Biến Môi trường (`.env` vs `.env.example` vs `src/config/env.js`)

### 1.1. Backend (`BackEnd/.env`)
Kiểm tra cấu trúc key trong `BackEnd/.env` so với yêu cầu kiểm định khi khởi động Production trong [env.js](file:///d:/Dự%20Án/Edunity/BackEnd/src/config/env.js) và mẫu `BackEnd/.env.example`:

| Nhóm Cấu hình | Biến Đã Khai báo trong `BackEnd/.env` | Trạng thái / Phát hiện Quan trọng | Mức độ Rủi ro |
| --- | --- | --- | --- |
| **Core Server & DB** | `PORT`, `NODE_ENV`, `MONGODB_URI` | Có đủ cho chạy dev local; `NODE_ENV=development` | Đạt (Dev) |
| **Production Security Secrets** | *(Chưa khai báo trong `.env`)* | Thiếu hoàn toàn `JWT_SECRET`, `FILE_URL_SECRET`, `PAYMENT_WEBHOOK_SECRET`, `PII_ENCRYPTION_KEY` (>=32 ký tự khác nhau), `CORS_ORIGIN`, `TRUST_PROXY`. Nếu chuyển `NODE_ENV=production`, `env.js` sẽ từ chối khởi động server | **HIGH (Blocker Prod)** |
| **Commission Policy (Quyết toán GV)** | *(Chưa khai báo trong `.env`)* | Thiếu `COMMISSION_RATE`, `COMMISSION_POLICY_VERSION`, `COMMISSION_POLICY_APPROVED`. Dẫn đến `resolveCommissionPolicy()` trả `isApproved: false` -> `evaluateSettlements` chặn toàn bộ với `POLICY_BLOCKED` (`BUG-CFG-001`) | **HIGH** |
| **LiveKit Classroom** | `LIVEKIT_URL`, `LIVEKIT_API_KEY`, `LIVEKIT_API_SECRET` (khai báo 2 lần!), `RECORDING_REQUIRED` | **Lỗi hygiene (`BUG-CFG-002`):** Các biến `LIVEKIT_*` bị khai báo trùng **2 lần không comment** tại dòng 5–7 (secret dài 96 ký tự) và dòng 51–53 (secret dài 44 ký tự). `dotenv` giữ bản ghi đầu tiên. | **MEDIUM** |
| **PayOS 2 Kênh Độc lập** | `PAYOS_ENABLED`, `PAYOS_TUITION_ENABLED`, `PAYOS_DONATION_ENABLED`, `PAYOS_TIMEOUT_MS`, `PAYOS_TUITION_*` (ID, API Key, Checksum Key, Return/Cancel URL), `PAYOS_DONATION_*` (ID, API Key, Checksum Key, Return/Cancel URL), `PAYOS_RETURN_URL`, `PAYOS_CANCEL_URL` | Đủ cặp cấu hình phân tách 2 kênh `TUITION` & `DONATION`; tuy nhiên URL return/cancel đang trỏ `localhost`, chưa nhận được inbound webhook từ server PayOS bên ngoài | Đạt (Local Sandbox/Dev) |
| **Background Settlement Job** | *(Không có trong `.env` và `.env.example`)* | Biến `ENABLE_FINANCIAL_SETTLEMENT_JOB` bị thiếu và `startFinancialSettlementJob` chưa được mount trong `server.js` (`BUG-JOB-001`) | **HIGH** |
| **Template `.env.example`** | Đầy đủ nhóm chuẩn hơn `.env`, nhưng thiếu `PII_ENCRYPTION_KEY` và `ENABLE_FINANCIAL_SETTLEMENT_JOB` | Cần đồng bộ bổ sung `PII_ENCRYPTION_KEY` vào `.env.example` | **MEDIUM** |

### 1.2. Frontend (`FrontEnd/.env` & `FrontEnd/.env.example`)
- Cả 2 file chỉ khai báo `VITE_API_BASE_URL` (trỏ `http://localhost:3000/api`). Không có secret lộ ở biến `VITE_*`.

---

## 2. Xác minh Cơ sở Dữ liệu & An toàn Dữ liệu Demo (`edunity_demo_scholarship`)

- **Kiến trúc cô lập kiểm thử đã kiểm chứng:**
  - 100% file test dưới `BackEnd/tests/*.test.js` sử dụng cơ sở dữ liệu gọi thông qua [tests/helpers/db.js](file:///d:/Dự%20Án/Edunity/BackEnd/tests/helpers/db.js), vốn ép `NODE_ENV === "test"`, kiểm tra `ownsConnection()`, và khởi chạy `MongoMemoryReplSet` (`7.0.14`, WiredTiger) trên loopback `127.0.0.1`.
  - Toàn bộ kiểm thử E2E/Concurrency/UI Role có ghi dữ liệu của đợt QA đều chạy trên **Express + `MongoMemoryReplSet` cô lập tại cổng `127.0.0.1:3099`**.
  - Kiểm thử UI Public tại `http://localhost:5173` chỉ thực hiện các thao tác đọc (`GET`, không đăng nhập, không bấm tạo/sửa/xóa).
- **Đối chiếu Snapshot `edunity_demo_scholarship` (Trước và Sau QA):**
  - Snapshot trước QA (`11:06 UTC`): **`69` collections, `6,648` documents**
  - Snapshot sau QA (`11:44 UTC`): **`69` collections, `6,663` documents** ([demo_db_baseline_after.json](file:///d:/Dự%20Án/Edunity/EDUNITY_QA_REPORT/evidence/database/demo_db_baseline_after.json))
  - Chênh lệch `+15` documents phát sinh tự động từ các tác vụ cron nền (`maintenanceJob`, `sessionLifecycleJob`, `auditlogs`/`notifications`/`joblocks`) của tiến trình dev Backend đang mở sẵn ở cổng `3000` (PID 22172); toàn bộ các bảng dữ liệu nghiệp vụ (`users=68`, `courses=67`, `classes=54`, `sessions=440`, `enrollments=45`, `scholarshipcampaigns=2`, `scholarshipapplications=26`, `scholarships=21`, `payouts=3`, `reports=3`, `reviews=6`) đều **nguyên vẹn 100%**.

---

## 3. Checklist Chuẩn bị Trước Khi Triển khai Production / Demo Bảo vệ

1. **Cho buổi Demo Bảo vệ Tốt nghiệp (Localhost):**
   - [ ] Dọn dòng trùng `LIVEKIT_*` trong `BackEnd/.env` để giữ đúng 1 bộ key khớp với LiveKit project đang dùng.
   - [ ] Bổ sung `COMMISSION_RATE=0.1`, `COMMISSION_POLICY_VERSION=2026.1`, `COMMISSION_POLICY_APPROVED=true` vào `BackEnd/.env` (nếu trình diễn thao tác quyết toán thu nhập giáo viên).
   - [ ] Khắc phục 4 ảnh avatar giáo viên bị mất file trong `BackEnd/uploads/avatar/` (hoặc cập nhật đường dẫn DB về file hợp lệ / thêm fallback UI).
2. **Cho Triển khai Môi trường Production / Staging:**
   - [ ] Bắt buộc cấu hình `NODE_ENV=production`, `EDUNITY_RUNNING_SERVER=true`, `CORS_ORIGIN=<domain thực>`, `TRUST_PROXY=1`.
   - [ ] Sinh 4 khóa bí mật riêng biệt (>= 32 ký tự ngẫu nhiên) cho `JWT_SECRET`, `FILE_URL_SECRET`, `PAYMENT_WEBHOOK_SECRET`, `PII_ENCRYPTION_KEY` (tuyệt đối không dùng lại khóa mẫu).
   - [ ] Mount `startFinancialSettlementJob` vào `server.js` (nếu sử dụng chế độ auto-release định kỳ) và cập nhật `UNIQUE_INDEX_SPECS` trong `scripts/migrationPreflight.js`.
   - [ ] Sử dụng URL HTTPS công khai cho PayOS Return/Cancel/Webhook và LiveKit Cloud Webhook.
