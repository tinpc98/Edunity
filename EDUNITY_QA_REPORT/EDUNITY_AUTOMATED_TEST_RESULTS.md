# BÁO CÁO KẾT QUẢ KIỂM THỬ TỰ ĐỘNG (AUTOMATED TEST RESULTS)

---

## 1. Backend Automated Tests (Jest + MongoMemoryReplSet v7.0.14)

- **Lệnh thực thi:** `npx jest --maxWorkers=2 --coverage --coverageDirectory=... --json` (trên `BackEnd`, `NODE_ENV="test"`, cô lập 100% khỏi Demo DB thông qua `BackEnd/tests/helpers/db.js`).
- **Tổng thời gian chạy:** `19 phút 34 giây`
- **File kết quả:** [jest_results.json](file:///d:/Dự%20Án/Edunity/EDUNITY_QA_REPORT/evidence/coverage/jest_results.json), [jest_summary.json](file:///d:/Dự%20Án/Edunity/EDUNITY_QA_REPORT/evidence/logs/jest_summary.json), [jest_full_run.log](file:///d:/Dự%20Án/Edunity/EDUNITY_QA_REPORT/evidence/logs/jest_full_run.log)

### 1.1. Thống kê Pass / Fail
- **Test Suites:** `97` PASS / `105` tổng (**`8` FAIL**, `0` pending) -> **92.38%**
- **Individual Tests (Assertions):** `1,852` PASS / `1,870` tổng (**`18` FAIL**, `0` skipped) -> **99.04%**

### 1.2. Độ phủ Mã nguồn (Code Coverage — 222 tệp trong `BackEnd/src/`)
- **Lines:** `82.18%` (`18,860 / 22,949`)
- **Statements:** `79.82%` (`19,943 / 24,982`)
- **Functions:** `83.55%` (`2,353 / 2,816`)
- **Branches:** `64.22%` (`13,498 / 21,016`)
- **2 tệp có độ phủ dòng dưới 50%:**
  - `src/services/paperDossierService.js`: `45.77%` lines (`168 / 367`), `33.63%` branches
  - `src/jobs/financialSettlementJob.js`: `48.43%` lines (`31 / 64`), `15.15%` branches *(do job này chưa được mount trong `server.js`)*

### 1.3. Phân tích 8 Jest Suite Bị Lỗi (`18` assertions)

| Tên Suite | Số Fail | Nguyên nhân Thực tế Quan sát Được | Phân loại |
| --- | ---: | --- | --- |
| `tests/aidDossierReplSet.test.js` | 4 | Gọi `/submit` & `/dossiers` thiếu trường bắt buộc mới của luồng `ORGANIZATION_BASED` (`applicantInfo.fullName`, cư trú theo QĐ 19, SĐT) -> trả `400` thay vì `200/201` | Test cũ lệch spec V3 (`BUG-TEST-001`) |
| `tests/platform.test.js` | 6 | Test Stage 1 cũ vẫn kỳ vọng tự đăng ký role `SPONSOR` (`201`, nay `400 SPONSOR_REGISTRATION_RETIRED`) & cơ chế đóng góp/học bổng cũ | Test cũ lệch spec (`BUG-TEST-001`) |
| `tests/phase3ReplSet.test.js` | 3 | Thiếu trường bắt buộc V3 khi nộp dossier / đổi trạng thái (`400` / `409`) | Test cũ lệch spec (`BUG-TEST-001`) |
| `tests/phase0ReplSet.test.js` | 1 | `reconcileIndexes(db, UNIQUE_INDEX_SPECS)` phát hiện thiếu khớp index `scholarshipapplications.studentId_1_campaignId_1` | Lệch Preflight Spec (`BUG-DB-001`) |
| `tests/payosSafetyHardening.pr5.test.js` | 1 | Scenario 25 tạo 2 `Scholarship` cho cùng `(campaignId, studentId)` vi phạm unique index `campaignId_1_studentId_1` | Fixture test trùng key (`BUG-TEST-001`) |
| `tests/payment.test.js` | 1 | `PAY-03.5` unit mock chạy `contributionService.processWebhook` khi chưa kết nối Mongo làm query `ScholarshipCampaign.findById` lỗi `bufferCommands = false` | Mock unit thiếu stub (`BUG-TEST-001`) |
| `tests/payosCheckoutUi.pr4.test.js` | 1 | TC-19 grep chuỗi tĩnh `kind="CAMPAIGN_CLOSED"` trong `CampaignDetailPage.tsx` không còn khớp sau khi refactor UI | Test grep chuỗi cũ (`BUG-TEST-001`) |
| `tests/schemaInventory.test.js` | 1 | G0-02.1.1 kỳ vọng mảng models độ dài `51`, thực tế dự án hiện có `65` Mongoose models | Hằng số test cũ (`BUG-TEST-001`) |

---

## 2. Frontend Static Checks (`Lint`, `TypeCheck`, `Vite Build`)

- **Log thực thi:** [fe_checks.log](file:///d:/Dự%20Án/Edunity/EDUNITY_QA_REPORT/evidence/logs/fe_checks.log)
- **Oxlint (`npm run lint`):** **PASS** — `0` errors, `8` warnings trong `998ms` trên `374` files (116 rules).
- **TypeScript + Vite Production Build (`npm run build`):** **PASS** — `tsc -b` 0 lỗi, `vite build` xử lý `3,483` modules trong `9.57s`.
  - Cảnh báo bundle lớn: `dist/assets/index-BVaxHVZ0.js` đạt `4,390.26 kB` (`gzip: 1,189.66 kB`) kèm cảnh báo `INEFFECTIVE_DYNAMIC_IMPORT` tại `src/services/auth.service.ts` (`BUG-FE-002`).

---

## 3. Frontend Playwright E2E Suite (Mocked API)

- **Lệnh thực thi:** `npx playwright test --reporter=list,json`
- **Log & JSON:** [fe_playwright_e2e.log](file:///d:/Dự%20Án/Edunity/EDUNITY_QA_REPORT/evidence/logs/fe_playwright_e2e.log), [fe_playwright_results.json](file:///d:/Dự%20Án/Edunity/EDUNITY_QA_REPORT/evidence/e2e/fe_playwright_results.json)
- **Kết quả tổng:** **`49 / 53` PASS**, **`4` FAIL**, `0` skipped, tổng thời gian `54.23s`.

| File Spec | PASS | FAIL | Ghi chú |
| --- | ---: | ---: | --- |
| `e2e/attendance-corrections.spec.ts` | 1 | 0 | Duyệt sửa điểm danh từ menu Vận hành |
| `e2e/campaign-create-publish.spec.ts` | 4 | 0 | Lưu nháp, validate publish, schedule modal |
| `e2e/class-enrollment-window.spec.ts` | 2 | 0 | Khóa nút đăng ký ngoài khung giờ |
| `e2e/class-schedule-picker.spec.ts` | 1 | 0 | Chọn lịch tuần tạo lớp học |
| `e2e/notification-route.spec.ts` | 26 | 0 | Pure routing map 26 loại thông báo |
| `e2e/password-recovery.spec.ts` | 1 | 0 | Quên & đặt lại mật khẩu |
| `e2e/payment-finance.spec.ts` | 9 | 0 | VietQR Tuition, Donation, Finance Overview, Recon, Refunds |
| `e2e/teacher-revenue.spec.ts` | 3 | 0 | Doanh thu, bank lock 3 ngày, fail-safe corrupted timestamp |
| `e2e/verification-organization.spec.ts` | 2 | **4** | Tests 1, 2, 3, 4 fail do selector cũ chưa cập nhật theo FIX 12 / FIX 14 (`BUG-E2E-001`) |

---

## 4. Playwright UI & Responsive Audit (6 Vai trò x 4 Viewports)

- **Báo cáo chi tiết:** [ui_responsive_audit.json](file:///d:/Dự%20Án/Edunity/EDUNITY_QA_REPORT/evidence/e2e/ui_responsive_audit.json)
- **Minh chứng hình ảnh:** `64` ảnh chụp PNG trong `evidence/screenshots/` cho Desktop (`1920x1080`), Laptop (`1366x768`), Tablet (`768x1024`) và Mobile (`390x844`).
- **Kết quả tổng:** **`80 / 85` checks PASS** (`0` JS page crashes, `0` lỗi HTTP 5xx hoặc 4xx ngoài mong muốn).
- **Phát hiện thực tế:**
  - `4` lỗi tràn ngang (`scrollWidth > innerWidth`): `/campaigns` Tablet `768px` (`+81px`), `/` Mobile `390px` (`+22px`), `/student` Mobile `390px` (`+88px`), `/student/schedule` Mobile `390px` (`+128px`).
  - `1` check script URL string `/verifier` vs `/verifier/dashboard` đối với `STAFF` (hệ thống redirect đúng về Trang tổng quan `/verifier` và ẩn đúng mục `Nhân sự đơn vị` khỏi sidebar cũng như chặn truy cập trực tiếp tại `/verifier/members`).
  - `4` ảnh avatar giáo viên demo bị lỗi thiếu file vật lý trên `/`, `/teachers`.
  - `31` Ant Design v6 deprecation console warnings.
