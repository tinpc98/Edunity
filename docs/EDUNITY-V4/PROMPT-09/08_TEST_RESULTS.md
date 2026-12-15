# 08. KẾT QUẢ KIỂM THỬ — EDUNITY V4 PROMPT 09

> Mục 1–3 ghi kết quả của Antigravity sau lần sửa cuối trước bàn giao, bao gồm bản sửa `enrolledAt`. Kết quả sau các thay đổi của Codex nằm ở mục 4 và được thống kê riêng theo từng lần chạy.

## 1. Bảng tổng hợp kết quả từng lần chạy

| Hạng mục kiểm thử | Lệnh / Phạm vi | Suites PASS / FAIL / SKIP | Tests PASS / FAIL / SKIP | Trạng thái |
|---|---|---:|---:|---|
| Prompt 08 & 09 Backend Targeted Suites | `npx jest tests/sessionEvaluations.test.js tests/gradebook.test.js --runInBand` | 2 / 0 / 0 | 3 / 0 / 0 | **PASS** |
| **8 Bộ Chrome Full-Stack E2E (isolated `/api` dist)** | `gradebook.browser`, `sessionEvaluations.browser`, `assessments.browser`, `assignments.browser`, `classLearning.browser`, `familyLinkV4.browser`, `familyBrowser`, `studentTuitionRefund` | **8 / 0 / 0** | **14 / 0 / 0** | **PASS (100%)** |
| **Full Backend Jest Regression Suite** | `npx jest --maxWorkers=2 --json` (toàn bộ 125 suite) | **118 / 0 / 7** | **1,984 / 0 / 11** | **PASS (0 FAIL)** |
| Migration Preflight Dry-Run | `node scripts/migrationPreflight.js --gradebook-dry-run` (trên `MongoMemoryReplSet`) | — | `duplicateConfigs=0`, `duplicateFinalSummaries=0`, `invalidWeightConfigs=0` | **PASS** |
| FrontEnd ESLint (`oxlint`) | `npm run lint` | — | 0 errors, 11 pre-existing warnings (0 warnings ở file Prompt 09) | **PASS** |
| FrontEnd TypeScript & Production Build | `npx tsc -b && npm run build` | — | 0 errors, 3,546 modules | **PASS** |
| FrontEnd Playwright E2E | `npx playwright test --workers=3` (61 test) | — | 54 PASS / 7 FAIL (pre-existing ngoài phạm vi Prompt 09) / 0 SKIP | **Baseline giữ nguyên** |

## 2. Giải thích các mục SKIP & FAIL pre-existing
- **7 suite / 11 test SKIP trong Full Backend Jest:** Chính là 7 bộ kiểm thử Chrome có điều kiện (`gradebook.browser.test.js`, `sessionEvaluations.browser.test.js`, `assessments.browser.test.js`, `assignments.browser.test.js`, `classLearning.browser.test.js`, `familyLinkV4.browser.test.js`, `familyBrowser.test.js`) cùng 1 test Chrome có điều kiện trong `studentTuitionRefund.test.js`. **Toàn bộ 8 suite này (14/14 test) đều đã được chạy riêng ở bảng trên và đạt PASS 100%**.
- **7 test FAIL trong FrontEnd Playwright E2E:** Giữ nguyên đúng 7 test tồn tại từ trước Prompt 05–09 (`verification-organization.spec.ts` ×5, `class-enrollment-policy.spec.ts` ×1, `class-schedule-picker.spec.ts` ×1), không có hồi quy mới.

## 3. Lỗi phát hiện và khắc phục trong quá trình kiểm thử Prompt 09
- **Phát hiện khi chạy Full Jest:** Model `Enrollment` lưu mốc ghi danh tại `enrolledAt` chứ không có `confirmedAt`. Trong `resolveSessionRoster` (`sessionEvaluationService.js`) và `computeClassGradebookData` (`gradebookService.js`), việc đọc `confirmedAt || createdAt` khiến học sinh thiếu điểm danh bị loại nhầm khi `insertMany` không lưu `confirmedAt`. Đã sửa sang `enrolledAt || createdAt`, xác minh lại toàn bộ `sessionEvaluations.test.js`, `gradebook.test.js`, 8 bộ Chrome E2E và Full Jest (0 FAIL).

## 4. Kết quả chạy của Codex

| Hạng mục | PASS | FAIL | SKIP | Ghi nhận |
| --- | ---: | ---: | ---: | --- |
| Jest Backend theo phạm vi thay đổi | 113 | 0 | 0 | 7 suite gồm bảng điểm, bài tập, kiểm tra, đánh giá buổi học, phân quyền và preflight/schema |
| Chrome Full-Stack Bài tập và Kiểm tra | 3 | 0 | 0 | 2 suite trên bản production cùng origin `/api` |
| Chrome Full-Stack Bảng điểm, lần đầu | 0 | 1 | 0 | Locator trỏ vào tùy chọn ẩn của Ant Design Select. Chỉnh locator để dùng mục đang hiển thị và giữ các assertion nghiệp vụ |
| Chrome Full-Stack Bảng điểm, chạy lại | 1 | 0 | 0 | Luồng nhận xét nháp, tổng kết, tải Excel, học sinh, phụ huynh và mở quyền Admin |
| Frontend lint | 1 | 0 | 0 | 0 lỗi, 11 cảnh báo có sẵn |
| Frontend TypeScript và production build | 1 | 0 | 0 | `tsc -b && vite build`, 3.546 module |
| Full Backend Jest và toàn bộ Frontend Playwright | — | — | 2 lần chạy | Kết quả nền ở mục 1, chạy hồi quy phiên bản mới ở Prompt 12 |

Chi tiết lệnh, phạm vi và bằng chứng Full-Stack sau tiếp quản ở [evidence/CODEX_VERIFICATION.md](evidence/CODEX_VERIFICATION.md).
