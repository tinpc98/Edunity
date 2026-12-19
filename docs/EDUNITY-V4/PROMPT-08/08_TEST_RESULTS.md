# 08. KẾT QUẢ KIỂM THỬ — EDUNITY V4 PROMPT 08

> Toàn bộ kết quả dưới đây được chạy **sau lần chỉnh sửa mã nguồn cuối cùng**, báo cáo tách biệt từng lần chạy và **không cộng dồn trùng** giữa bộ Jest toàn hệ thống với các bộ Chrome có điều kiện.

## 1. Bảng tổng hợp kết quả từng lần chạy

| Hạng mục kiểm thử | Lệnh / Phạm vi | Suites PASS / FAIL / SKIP | Tests PASS / FAIL / SKIP | Trạng thái |
|---|---|---:|---:|---|
| Prompt 08 Backend Unit & Integration | `npx jest tests/sessionEvaluations.test.js --runInBand` | 1 / 0 / 0 | 2 / 0 / 0 | **PASS** |
| **7 Bộ Chrome Full-Stack E2E (isolated `/api` dist)** | `sessionEvaluations.browser`, **`studentTuitionRefund.test.js` (với `EDUNITY_TUITION_TEST_DIST`)**, `assessments.browser`, `assignments.browser`, `classLearning.browser`, `familyLinkV4.browser`, `familyBrowser` | **7 / 0 / 0** | **13 / 0 / 0** | **PASS (100%)** |
| **Full Backend Jest Regression Suite** | `npx jest --runInBand --json` (toàn bộ 123 suite) | **117 / 0 / 6** | **1,982 / 0 / 10** | **PASS (0 FAIL)** |
| Migration Preflight Dry-Run | `node scripts/migrationPreflight.js --evaluation-dry-run` (trên `MongoMemoryReplSet`) | — | `duplicateEvaluations=0`, `invalidAbsentMastery=0`, `orphanEvaluations=0` | **PASS** |
| FrontEnd ESLint (`oxlint`) | `npm run lint` | — | 0 errors, 11 pre-existing warnings (0 warnings ở file Prompt 08) | **PASS** |
| FrontEnd TypeScript & Production Build | `npx tsc -b && npm run build` | — | 0 errors, 3,541 modules | **PASS** |
| FrontEnd Playwright E2E | `npx playwright test --workers=3` (61 test) | — | 54 PASS / 7 FAIL (pre-existing ngoài phạm vi Prompt 08) / 0 SKIP | **Baseline giữ nguyên** |

## 2. Giải thích các mục SKIP & FAIL pre-existing
- **6 suite / 10 test SKIP trong Full Backend Jest:** Chính là 6 bộ kiểm thử Chrome có điều kiện (`sessionEvaluations.browser.test.js`, `assessments.browser.test.js`, `assignments.browser.test.js`, `classLearning.browser.test.js`, `familyLinkV4.browser.test.js`, `familyBrowser.test.js`) cùng 1 test Chrome có điều kiện trong `studentTuitionRefund.test.js`. **Toàn bộ 7 suite này (13/13 test) đều đã được chạy riêng ở bảng trên và đạt PASS 100%**, bao gồm bằng chứng `studentTuitionRefund.test.js` còn thiếu ở Prompt 07.
- **7 test FAIL trong FrontEnd Playwright E2E:** Giữ nguyên đúng 7 test tồn tại từ trước Prompt 05–08 (`verification-organization.spec.ts` ×5, `class-enrollment-policy.spec.ts` ×1, `class-schedule-picker.spec.ts` ×1), không có hồi quy mới.
