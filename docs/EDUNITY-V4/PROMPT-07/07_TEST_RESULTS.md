# 07. KẾT QUẢ KIỂM THỬ — EDUNITY V4 PROMPT 07

> Tất cả kết quả dưới đây được chạy **sau lần chỉnh sửa mã nguồn cuối cùng**, báo cáo tách biệt từng lần chạy và **không cộng dồn trùng** giữa bộ Jest toàn hệ thống với các bộ Chrome có điều kiện.

## 1. Bảng tổng hợp kết quả từng lần chạy

| Hạng mục kiểm thử | Lệnh / Phạm vi | Suites PASS / FAIL / SKIP | Tests PASS / FAIL / SKIP | Trạng thái |
|---|---|---:|---:|---|
| Prompt 07 Backend Unit & Integration | `npx jest tests/assessments.test.js --runInBand` | 1 / 0 / 0 | 3 / 0 / 0 | **PASS** |
| Prompt 07 Chrome Full-Stack E2E (isolated `/api` dist) | `EDUNITY_ASSESSMENT_TEST_DIST=... npx jest tests/assessments.browser.test.js --runInBand` | 1 / 0 / 0 | 2 / 0 / 0 | **PASS** |
| Chrome Full-Stack Regression (Prompt 04–06) | `assignments.browser`, `classLearning.browser`, `familyLinkV4.browser`, `familyBrowser` | 4 / 0 / 0 | 5 / 0 / 0 | **PASS** |
| **Full Backend Jest Regression Suite** | `npx jest --runInBand --json` (toàn bộ 121 suite) | **116 / 0 / 5** | **1,979 / 0 / 8** | **PASS (0 FAIL)** |
| Migration Preflight Dry-Run | `node scripts/migrationPreflight.js --assessment-dry-run` (trên `MongoMemoryReplSet`) | — | `duplicateAttempts=0`, `duplicateInProgress=0`, `orphanQuestions=0`, `invalidScores=0` | **PASS** |
| FrontEnd ESLint (`oxlint`) | `npm run lint` | — | 0 errors, 11 pre-existing warnings (0 warnings ở file Prompt 07) | **PASS** |
| FrontEnd TypeScript & Production Build | `npx tsc -b && npm run build` | — | 0 errors, 3,536 modules | **PASS** |
| FrontEnd Playwright E2E | `npx playwright test --workers=3` (61 test) | — | 54 PASS / 7 FAIL (pre-existing ngoài phạm vi Prompt 07) / 0 SKIP | **Baseline giữ nguyên** |

## 2. Giải thích các mục SKIP và FAIL pre-existing
- **5 suite / 8 test SKIP trong Full Backend Jest:** Là 5 bộ kiểm thử Chrome có điều kiện (`assessments.browser.test.js`, `assignments.browser.test.js`, `classLearning.browser.test.js`, `familyLinkV4.browser.test.js`, `familyBrowser.test.js`) cộng 1 test trình duyệt có điều kiện trong `studentTuitionRefund.test.js`. Toàn bộ 5 bộ Chrome đã được chạy riêng ở bảng trên và đều **PASS 100%**.
- **7 test FAIL trong FrontEnd Playwright E2E:** Giữ nguyên đúng 7 test tồn tại từ trước Prompt 05–07 (`verification-organization.spec.ts` ×5 do đổi tiêu đề/copy UI, `class-enrollment-policy.spec.ts` ×1, `class-schedule-picker.spec.ts` ×1). Không có bất kỳ hồi quy mới nào từ Prompt 07.

## 3. Các lỗi thực tế đã phát hiện và khắc phục trong quá trình kiểm thử
1. **`getPublishedAssessmentScores` thiếu trường `status` trong `.select(...)`:** Khiến `pickOfficialPublishedAttempt` lọc bỏ lượt đã công bố. Đã sửa và xác minh bằng test `Multi-attempt LATEST` + `ARCHIVED`.
2. **Rà soát `getPublishedAssignmentScores` (Prompt 06):** Đã cập nhật giữ điểm của bài tập `ARCHIVED` và chứng minh bằng test trong `tests/assignments.test.js`.
3. **3 fixture sau 23:00 giờ VN trong `tests/classEnrollmentPolicy.test.js`:** Đã cố định giờ kiểm thử tương lai về 10:00 sáng VN (`safeFutureMorning`) mà không sửa logic production — giúp `classEnrollmentPolicy.test.js` PASS ổn định ở mọi khung giờ.
