# 08. Kết quả kiểm thử Prompt 05

Ngày 11/12/2026 (Asia/Saigon). Toàn bộ kiểm thử chạy trong môi trường cô lập (MongoDB 7.0.14 `MongoMemoryReplSet` tạm tại ổ `C:`, loopback Express HTTP và Chrome cài sẵn). Không chỉnh sửa `.env`, không kết nối hay thay đổi database vận hành.

## 1. Tổng hợp kết quả theo lượt chạy

| Hạng mục kiểm thử | PASS | FAIL | SKIP | Ghi chú xác minh |
| --- | ---: | ---: | ---: | --- |
| Jest mục tiêu Prompt 02–05 (`classLearning`, `schemaInventory`, `migrationPreflight`, `familyLinkV4`, `v4EnrollmentPolicy`, `v4EnrollmentTransferRefund`) | 57 | 0 | 0 | 6/6 suite đạt (`180.454 s`). |
| Jest toàn Backend — lượt đầu (trước khi sửa mock `courseLifecycleCur12`) | 1968 | 2 | 5 | 113 suite đạt, 1 suite lỗi (`courseLifecycleCur12.test.js`), 3 suite browser bỏ qua có điều kiện khi thiếu biến môi trường dist. |
| Jest mục tiêu sau khi sửa mock `courseLifecycleCur12.test.js` (`courseLifecycleCur12`, `courseCurriculum`, `syllabusVersion`, `classLearning`) | 84 | 0 | 0 | 4/4 suite đạt (`36.049 s`). |
| **Jest toàn Backend — lượt cuối sau chỉnh sửa cuối cùng** (`npx jest --runInBand`) | **1970** | **0** | **5** | **114/114 suite thực thi đạt (`0` suite fail)**, 3 suite browser có điều kiện (`5` test) được chạy riêng ở lượt Chrome ngay dưới (`1259.706 s`). |
| **Jest Chrome Full-Stack cô lập** (`classLearning.browser`, `familyLinkV4.browser`, `familyBrowser`, `studentTuitionRefund` với build `VITE_API_BASE_URL=/api`) | **8** | **0** | **0** | **4/4 suite đạt (`182.583 s`)**. Xác minh đủ tất cả ca từng skip có điều kiện ở lượt toàn bộ. |
| `node scripts/migrationPreflight.js --learning-dry-run` (MongoMemoryReplSet cô lập) | 1 lệnh | 0 | 0 | Trả về `{ dryRun: true, legacyClasses: 0, invalidClassSnapshots: 0, invalidSessionUnits: 0 }`. |
| Frontend `npm run lint` (`oxlint`), `npx tsc -b`, `npm run build` | 3 lệnh | 0 | 0 | 0 lỗi; 11 cảnh báo `oxlint` tồn tại sẵn ngoài các tệp Prompt 05; build hoàn tất (`3524 modules`). |
| Playwright E2E (`FrontEnd/playwright.config.ts`, `npx playwright test --workers=3`) | 53 | 8 | 0 | Toàn bộ spec V4 & thanh toán/thông báo đạt; 8 ca fail là fixture/locator cũ ngoài phạm vi Prompt 05. |

## 2. Chi tiết các suite trọng tâm trong lượt Jest toàn Backend cuối cùng

| Suite | Trạng thái | Tests PASS | Tests SKIP | Thời gian |
| --- | --- | ---: | ---: | ---: |
| `tests/classLearning.test.js` | PASS | 4 | 0 | 9.064 s |
| `tests/courseLifecycleCur12.test.js` | PASS | 29 | 0 | 1.854 s |
| `tests/syllabusVersion.test.js` | PASS | 30 | 0 | 12.217 s |
| `tests/courseCurriculum.test.js` | PASS | 21 | 0 | 10.721 s |
| `tests/schemaInventory.test.js` | PASS | 18 | 0 | 8.092 s |
| `tests/migrationPreflight.test.js` | PASS | 12 | 0 | 2.627 s |
| `tests/familyLinkV4.test.js` | PASS | 10 | 0 | 9.663 s |
| `tests/v4EnrollmentPolicy.test.js` | PASS | 9 | 0 | 11.914 s |
| `tests/v4EnrollmentTransferRefund.test.js` | PASS | 4 | 0 | 18.222 s |
| `tests/authorization.test.js` | PASS | 68 | 0 | 23.505 s |
| `tests/payment.test.js` | PASS | 52 | 0 | 8.591 s |
| `tests/enrollment.test.js` | PASS | 13 | 0 | 9.451 s |
| `tests/adminReconciliationResolutionV3.test.js` | PASS | 10 | 0 | 7.954 s |

Các test bị skip ở lượt Jest mặc định (`5 tests` / `3 pendingSuites` tại tầng runner):
1. `tests/classLearning.browser.test.js` (1 test) — yêu cầu `EDUNITY_LEARNING_TEST_DIST`. Đã chạy và **PASS** (`31.327 s`) ở lượt Chrome full-stack.
2. `tests/familyLinkV4.browser.test.js` (2 tests) — yêu cầu `EDUNITY_FAMILY_TEST_DIST`. Đã chạy và **PASS** (`53.047 s`) ở lượt Chrome full-stack.
3. `tests/familyBrowser.test.js` (1 test) — yêu cầu `EDUNITY_FAMILY_TEST_DIST`. Đã chạy và **PASS** (`79.553 s`) ở lượt Chrome full-stack.
4. `tests/studentTuitionRefund.test.js` (1 test trình duyệt skip khi chạy mặc định; các test API không trình duyệt vẫn chạy) — yêu cầu `EDUNITY_TUITION_TEST_DIST`. Đã chạy đầy đủ kể cả ca Chrome và **PASS** (`17.221 s`) ở lượt Chrome full-stack.

## 3. Phân tích hồi quy phát hiện và đã khắc phục khi tiếp quản Prompt 05

Ở lượt Jest toàn Backend đầu tiên (`113 passed, 1 failed`), phát hiện **1 suite thất bại duy nhất**: `BackEnd/tests/courseLifecycleCur12.test.js` với 2 ca (`CUR-12.4` cho lớp `DRAFT` và `CUR-12.8` cho lớp `PENDING_APPROVAL` / `REJECTED`), đều mong đợi HTTP `200` cho giáo viên phụ trách lớp nhưng nhận HTTP `403`.

- **Nguyên nhân gốc rễ:**
  1. `beforeEach` trong `courseLifecycleCur12.test.js` mock `User.findById` chỉ nhận diện `adminId` và `teacherId`, mọi ID khác (gồm `teacherOwnerId` và `otherTeacherId` tự tạo mới trong `CUR-12.4` và `CUR-12.8`) bị fallback thành `{ role: "STUDENT" }`. `authMiddleware` trong chế độ test ưu tiên `User.findById` hơn header `x-user-role`. Hàm `syllabusService.getClassSyllabus` cũ không kiểm tra `user.role === "TEACHER"`, còn `learningAccess.isClassTeacher` mới kiểm tra chặt cả vai trò `TEACHER` lẫn `cls.teacherId`, nên đã từ chối một user đang mang role `STUDENT`.
  2. Ngoài ra, hai ca test trên cũng gắn nhầm `status: "DRAFT"` lên mock `SyllabusVersion` trả về dù snapshot gắn vào lớp trong thiết kế thật phải là phiên bản đã công bố (`PUBLISHED`) hoặc lưu trữ (`ARCHIVED`), và `readClassSnapshot` mới chủ động chặn `version.status === "DRAFT"` để không rò rỉ bản nháp đề cương.
- **Cách xử lý:** Sửa fixture mock trong `BackEnd/tests/courseLifecycleCur12.test.js` (`CUR-12.4` và `CUR-12.8`) để `teacherOwnerId` ánh xạ đúng `teacherId` (`role: "TEACHER"`), `otherTeacherId` cũng có `role: "TEACHER"`, và mock `SyllabusVersion` dùng `status: "PUBLISHED"`. Giữ nguyên toàn bộ assertion HTTP status (`401`/`403`/`200`) và giữ nguyên kiểm tra bảo mật ở `learningAccess.js` và `syllabusService.js`.

## 4. Phân loại 8 ca Playwright E2E thất bại (ngoài phạm vi Prompt 05)

| File spec | Số ca fail | Nguyên nhân xác minh |
| --- | ---: | --- |
| `e2e/verification-organization.spec.ts` | 5 | Locator/fixture cũ (`Xin chào...`, `Nhân sự nội bộ`, `VO-202611-001`, tiêu đề kích hoạt verifier) không khớp UI hiện hành đã đổi ở các giai đoạn trước. |
| `e2e/campaign-create-publish.spec.ts` | 1 | Ca 4 (`/admin/campaigns/draft-camp-777`) không tìm thấy heading theo mock/route cũ; 3 ca tạo/phát hành còn lại pass. |
| `e2e/class-enrollment-policy.spec.ts` | 1 | Timeout điều hướng `/student/enrollments` trên spec dòng hoàn tiền V3 cũ trước đây. |
| `e2e/class-schedule-picker.spec.ts` | 1 | Thiếu dữ liệu mock lựa chọn khóa học `'Toán lớp 8'` ở `/teacher/classes/create`. |

**Bằng chứng Full-Stack:** [Bản ghi xác minh Full-Stack](evidence/FULL_STACK_VALIDATION.md).
