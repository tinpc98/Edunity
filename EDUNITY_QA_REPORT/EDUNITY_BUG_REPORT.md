# BÁO CÁO LỖI HỆ THỐNG EDUNITY (EDUNITY BUG REPORT)

Mọi lỗi dưới đây đều được ghi nhận từ kết quả chạy thực tế mã nguồn, test tự động, kịch bản E2E cô lập và kiểm tra trình duyệt Playwright. Tuyệt đối không đưa giá trị secret hay thông tin cá nhân nhạy cảm vào mô tả lỗi.

---

## Tổng hợp Số lượng Lỗi Theo Mức độ

| Mức độ | Số lượng | Mã lỗi |
| --- | ---: | --- |
| **CRITICAL** | 0 | *(Không ghi nhận lỗi sập server 500, mất dữ liệu DB, overbooking hay bypass bảo mật trực tiếp khi cấu hình đầy đủ)* |
| **HIGH** | 6 | `BUG-CFG-001`, `BUG-JOB-001`, `BUG-UI-001`, `BUG-UI-002`, `BUG-FE-001`, `BUG-DB-001` |
| **MEDIUM** | 5 | `BUG-UI-003`, `BUG-E2E-001`, `BUG-TEST-001`, `BUG-CFG-002`, `BUG-FE-002` |
| **LOW** | 3 | `BUG-UI-004`, `BUG-BE-001`, `BUG-FE-003` |
| **Tổng** | **14** | |

---

## Chi tiết Các Lỗi Mức độ HIGH (Cần ưu tiên xử lý trước nghiệm thu)

### 1. `BUG-CFG-001` — Chính sách hoa hồng chưa được cấu hình phê duyệt trong `.env` làm kẹt Settlement trả tiền Giáo viên
- **Mức độ:** `HIGH` (Release Blocker nếu không set trước khi vận hành)
- **Vị trí:** [settings.js](file:///d:/Dự%20Án/Edunity/BackEnd/src/utils/settings.js#L109-L156), [settlementService.js](file:///d:/Dự%20Án/Edunity/BackEnd/src/services/settlementService.js#L87), `BackEnd/.env`
- **Tái hiện:** Chạy `POST /api/admin/settlements/evaluate` trên DB không có `PlatformSetting` override và với `BackEnd/.env` hiện tại (vốn không khai báo `COMMISSION_RATE`, `COMMISSION_POLICY_VERSION`, `COMMISSION_POLICY_APPROVED`).
- **Kết quả thực tế:** `resolveCommissionPolicy()` rơi về fallback `DEV_TEST_UNAPPROVED_FALLBACK` với `isApproved: false`, khiến `evaluateEarningSettlement` luôn trả blocker `["POLICY_BLOCKED"]` và giữ nguyên `TeacherEarning.status = "PENDING"` ngay cả khi lớp đã hoàn thành quá 7 ngày.
- **Minh chứng:** `evidence/api/qa_e2e_concurrency_results.json` (lần chạy trước khi inject runtime policy trong harness QA ghi nhận `blockers: ["POLICY_BLOCKED"]`).
- **Khuyến nghị:** Khai báo đầy đủ `COMMISSION_RATE`, `COMMISSION_POLICY_VERSION`, `COMMISSION_POLICY_APPROVED=true` trong `.env` / cấu hình Admin Settings khi nghiệm thu.

### 2. `BUG-JOB-001` — `financialSettlementJob.js` chưa được mount vào quy trình khởi động Server hay `maintenanceJob.js`
- **Mức độ:** `HIGH`
- **Vị trí:** [financialSettlementJob.js](file:///d:/Dự%20Án/Edunity/BackEnd/src/jobs/financialSettlementJob.js), [server.js](file:///d:/Dự%20Án/Edunity/BackEnd/src/server.js#L33-L35), [maintenanceJob.js](file:///d:/Dự%20Án/Edunity/BackEnd/src/jobs/maintenanceJob.js)
- **Tái hiện:** Kiểm tra toàn bộ mã nguồn `BackEnd/src/**/*.js` với từ khóa `startFinancialSettlementJob` và `financialSettlementJob`.
- **Kết quả thực tế:** Hàm `startFinancialSettlementJob` được định nghĩa hoàn chỉnh (yêu cầu `ENABLE_FINANCIAL_SETTLEMENT_JOB=true`) nhưng **không được import hay gọi ở bất kỳ tệp runtime nào** (`server.js` chỉ gọi `expireEnrollmentsJob`, `startSessionLifecycleJob`, `startMaintenanceJob`). Biến `ENABLE_FINANCIAL_SETTLEMENT_JOB` cũng thiếu trong `.env` và `.env.example`. Coverage của `financialSettlementJob.js` chỉ đạt `48.43%` lines (`15.15%` branches).
- **Ảnh hưởng:** Tiền thu nhập giáo viên sau 7 ngày hold sẽ không tự động chuyển sang `AVAILABLE` theo chu kỳ nền nếu không có tác vụ lifecycle khác hoặc Admin kích hoạt thủ công `/admin/settlements/evaluate`.

### 3. `BUG-UI-001` — Trang chủ (`/`) trên Mobile 390px và Trang Chiến dịch (`/campaigns`) trên Tablet 768px bị tràn ngang
- **Mức độ:** `HIGH` (UI Responsive)
- **Vị trí:** `FrontEnd/src/features/home/HomePage.tsx`, `FrontEnd/src/features/campaign/CampaignsPage.tsx`
- **Tái hiện:** Mở `/` tại viewport `390x844` và `/campaigns` tại `768x1024`.
- **Kết quả thực tế:**
  - Trên `/` (`390x844`): khối danh mục bên trái và Hero Banner vẫn nằm cạnh nhau theo chiều ngang làm banner và 4 thẻ tính năng bị cắt mép phải (`overflowPx: 22`).
  - Trên `/campaigns` (`768x1024`): tràn ngang `overflowPx: 81`.
- **Minh chứng:** [UI_PUBLIC_HOME_390.png](file:///d:/Dự%20Án/Edunity/EDUNITY_QA_REPORT/evidence/screenshots/UI_PUBLIC_HOME_390.png), `evidence/e2e/ui_responsive_audit.json`.

### 4. `BUG-UI-002` — `StudentLayout` giữ Sidebar cố định trên Mobile 390px làm vỡ bố cục các trang Học sinh
- **Mức độ:** `HIGH` (UI Responsive)
- **Vị trí:** `FrontEnd/src/components/layout/StudentLayout.tsx`
- **Tái hiện:** Đăng nhập vai trò `STUDENT`, truy cập `/student` và `/student/schedule` ở viewport `390x844`.
- **Kết quả thực tế:** Sidebar bên trái chiếm ~240px cố định không thu gọn thành Drawer như `AdminLayout` / `VerifierLayout` / `TeacherLayout`, chỉ chừa ~150px cho nội dung chính, khiến tiêu đề và thẻ lớp học bị ép cột dọc và tràn ngang (`overflowPx: 88` tại `/student`, `overflowPx: 128` tại `/student/schedule`).
- **Minh chứng:** [UI_STUDENT_HOME_390.png](file:///d:/Dự%20Án/Edunity/EDUNITY_QA_REPORT/evidence/screenshots/UI_STUDENT_HOME_390.png), `evidence/e2e/ui_responsive_audit.json`.

### 5. `BUG-FE-001` — Thiếu giao diện Học sinh xác nhận đề xuất dời lịch học (`respondToRescheduleAsStudent`)
- **Mức độ:** `HIGH` (Incomplete UI wiring)
- **Vị trí:** [session.service.ts](file:///d:/Dự%20Án/Edunity/FrontEnd/src/services/session.service.ts#L316-L324), [teachingRoutes.js](file:///d:/Dự%20Án/Edunity/BackEnd/src/routes/teachingRoutes.js#L62)
- **Tái hiện:** Tìm kiếm toàn bộ thư mục `FrontEnd/src` với từ khóa `respondToRescheduleAsStudent` và `reschedule`.
- **Kết quả thực tế:** Backend đã hỗ trợ endpoint `POST /api/student/reschedule-requests/:id/respond`, Frontend service `session.service.ts` đã khai báo hàm `respondToRescheduleAsStudent`, nhưng **không có bất kỳ màn hình nào trong `FrontEnd/src/features/student/` gọi hàm này**. Học sinh không thể thao tác chấp nhận / không thể tham gia dời lịch từ giao diện.

### 6. `BUG-DB-001` — Lệch định nghĩa Unique Index `scholarshipapplications.studentId_1_campaignId_1` trong `migrationPreflight.js`
- **Mức độ:** `HIGH` (DB Migration / Index Parity)
- **Vị trí:** [phase0ReplSet.test.js](file:///d:/Dự%20Án/Edunity/BackEnd/tests/phase0ReplSet.test.js#L465), `BackEnd/scripts/migrationPreflight.js`
- **Tái hiện:** Chạy `reconcileIndexes(db, UNIQUE_INDEX_SPECS)` trên `MongoMemoryReplSet` sau `syncIndexes()`.
- **Kết quả thực tế:** `parity.allIndexesPresent` trả `false` (`missingCount: 1`) vì `UNIQUE_INDEX_SPECS` kỳ vọng `partialFilterExpression.status.$in` cũ `["DRAFT", "SUBMITTED", "NEED_MORE_INFORMATION", "DOSSIER_VERIFIED", "APPROVED"]` không còn khớp hoàn toàn với index trên `ScholarshipApplication` hiện hành.
- **Minh chứng:** Kết quả chạy `phase0ReplSet.test.js` trong `evidence/logs/jest_summary.json` và lệnh kiểm tra trực tiếp.

---

## Chi tiết Các Lỗi Mức độ MEDIUM

### 7. `BUG-UI-003` — 4 ảnh avatar Giáo viên trong dữ liệu Demo bị thiếu file vật lý gây lỗi `broken image` trên `/` và `/teachers`
- **Vị trí:** `BackEnd/uploads/avatar/` (thiếu file), `FrontEnd` Home/Teacher cards
- **Kết quả thực tế:** 4 URL ảnh (`/uploads/avatar/9f823a57-a90d-4f96-b99e-9ec6ed2a565b.png`, `a129c966-...png`, `b1ed76b3-...jpg`, `9ac84f38-...jpg`) không tồn tại trên đĩa (`exists_uploads=False`), trả lỗi tải ảnh (`naturalWidth === 0`) và thẻ `<img>` không có `onError` fallback sang avatar chữ cái.
- **Minh chứng:** `evidence/e2e/ui_responsive_audit.json` (`brokenImgCount: 2` tại `/`, `brokenImgCount: 4` tại `/teachers`).

### 8. `BUG-E2E-001` — Bộ Playwright E2E `verification-organization.spec.ts` thất bại 4/6 test sau cập nhật FIX 12 và FIX 14
- **Vị trí:** `FrontEnd/e2e/verification-organization.spec.ts` (các dòng 206, 250, 279, 295)
- **Kết quả thực tế:**
  - Test 1 (`:246`): Tìm `"VO-202611-001"` trên bảng danh sách Đối tác nhưng FIX 12 đã đưa mã đơn vị vào trang chi tiết.
  - Test 2 (`:273`): Tìm text `"Thiết lập đối tác xác minh mới"` không còn khớp giao diện mới.
  - Test 3 (`:285`): Kỳ vọng `h1` là `"Xin chào, Nguyễn Văn Cán Bộ!"`, thực tế FIX 14 đổi thành `"Tổng quan xác minh"`.
  - Test 4 (`:305`): Kỳ vọng `h1` là `"Nhân sự nội bộ"`, thực tế FIX 14 đổi thành `"Nhân sự đơn vị"`.
- **Minh chứng:** `evidence/logs/fe_playwright_e2e.log`, `evidence/e2e/playwright_failures/`.

### 9. `BUG-TEST-001` — 7 Jest Suite Backend cũ bị lỗi đồng bộ với quy tắc nghiệp vụ V3 (17 assertions)
- **Vị trí & Nguyên nhân cụ thể từng suite:**
  1. `schemaInventory.test.js` (1 fail): Kỳ vọng `51` model trong `models/index.js`, thực tế hệ thống đã mở rộng lên `65` models.
  2. `platform.test.js` (6 fail): Vẫn test đăng ký/quyên góp bằng vai trò `SPONSOR` đã bị loại bỏ (`400 SPONSOR_REGISTRATION_RETIRED`), dẫn tới chuỗi test tiếp theo undefined id.
  3. `payment.test.js` (1 fail — `PAY-03.5`): Mock unit test gọi `contributionService.processWebhook` khi chưa kết nối Mongoose nên lỗi `Cannot call scholarshipcampaigns.findOne() before initial connection is complete` (`bufferCommands=false`).
  4. `payosSafetyHardening.pr5.test.js` (1 fail — Scenario 25): Tạo 2 `Scholarship` cho cùng `(campaignId, studentId)` vi phạm unique compound index `campaignId_1_studentId_1`.
  5. `payosCheckoutUi.pr4.test.js` (1 fail — TC-19): Kiểm tra tĩnh file `CampaignDetailPage.tsx` tìm chuỗi `kind="CAMPAIGN_CLOSED"` không còn khớp do refactor component.
  6. `aidDossierReplSet.test.js` (4 fail) & `phase3ReplSet.test.js` (3 fail): Dữ liệu test gửi lên `/submit` / `/dossiers` thiếu các trường bắt buộc mới của luồng `ORGANIZATION_BASED` (`applicantInfo.fullName`, `residenceProvinceCode`, `residenceWardCode`, `permanentAddress`, `phone`) nên API trả `400` đúng quy tắc nghiệp vụ.
- **Minh chứng:** `evidence/logs/jest_summary.json`.

### 10. `BUG-CFG-002` — Trùng lặp khóa `LIVEKIT_*` trong `BackEnd/.env` và thiếu biến Production / `.env.example` chưa đồng bộ
- **Vị trí:** `BackEnd/.env` (dòng 5–7 vs dòng 51–53), `BackEnd/.env.example`, [env.js](file:///d:/Dự%20Án/Edunity/BackEnd/src/config/env.js)
- **Kết quả thực tế:** `BackEnd/.env` khai báo 2 lần không comment các biến `LIVEKIT_URL`, `LIVEKIT_API_KEY`, `LIVEKIT_API_SECRET` với 2 độ dài secret khác nhau (96 ký tự ở dòng 7 và 44 ký tự ở dòng 53; `dotenv` giữ bản ghi đầu tiên). Ngoài ra `BackEnd/.env.example` thiếu mô tả `PII_ENCRYPTION_KEY` (dù `env.js` bắt buộc khi Production) và `ENABLE_FINANCIAL_SETTLEMENT_JOB`.

### 11. `BUG-FE-002` — Kích thước bundle Frontend chưa tách chunk theo route (`4.39 MB`)
- **Vị trí:** Kết quả `vite build` (`dist/assets/index-BVaxHVZ0.js`) & cảnh báo `INEFFECTIVE_DYNAMIC_IMPORT`
- **Kết quả thực tế:** Toàn bộ ứng dụng gộp vào 1 chunk JS `4,390.26 kB` (`gzip: 1,189.66 kB`) do chưa cấu hình lazy `React.lazy()` theo cổng (Public/Student/Teacher/Admin/Verifier) và `auth.service.ts` vừa bị import tĩnh vừa import động.

---

## Chi tiết Các Lỗi Mức độ LOW

### 12. `BUG-UI-004` — 31 cảnh báo deprecated của Ant Design v6 trên Console trình duyệt
- **Vị trí:** Các trang sử dụng `<Progress trailColor>`, `<Modal destroyOnClose>` / `maskClosable`, `<Alert message/description>`, `<Card bodyStyle>`, `<InputNumber addonAfter>`, `<Statistic valueStyle>`, và `<Descriptions>` lệch tổng `span` trên `/admin/verification-organizations/:id`.
- **Ảnh hưởng:** Không gây lỗi chức năng hay crash runtime, nhưng cần nâng cấp prop về chuẩn AntD v6 (`railColor`, `destroyOnHidden`, `styles.*`, `title`).

### 13. `BUG-BE-001` — Cảnh báo Mongoose `{ new: true }` & 1 route cũ `/sponsor/campaigns/:id/stories` còn mở với role `SPONSOR`
- **Vị trí:** 4 service (`campaignService.js`, `dossierVerificationService.js`, `teacherSubjectAuthorizationService.js`, `verificationReviewService.js`) dùng `{ new: true }` thay cho `{ returnDocument: 'after' }`; [scholarshipPrivacyRoutes.js](file:///d:/Dự%20Án/Edunity/BackEnd/src/routes/scholarshipPrivacyRoutes.js#L34-L38) vẫn giữ `requireRole("SPONSOR")` trong khi `authController.login` đã khóa đăng nhập vai trò này.

### 14. `BUG-FE-003` — 8 cảnh báo React Hooks trong `npm run lint` (`oxlint`)
- **Vị trí:** `oxlint` báo 0 lỗi nhưng còn 8 warnings (ví dụ cảnh báo dependency thay đổi liên tục tại `useEffect(..., [activityImages])`).
