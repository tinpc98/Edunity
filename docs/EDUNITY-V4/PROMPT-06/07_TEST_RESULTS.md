# 07. Kết quả kiểm thử Prompt 06

Ngày 11/12/2026 (Asia/Saigon). Toàn bộ kiểm thử Backend chạy trên `MongoMemoryReplSet` 7.0.14 cô lập với biến môi trường `EDUNITY_TEST_MONGO_TMP` trỏ sang thư mục tạm trên ổ `C:` (`12.64 GB` trống). Không chỉnh sửa `.env`, không kết nối hay thay đổi database vận hành. Số lượng test của các lượt chạy được báo cáo tách biệt, không cộng trùng.

## 1. Bảng tổng hợp kết quả theo lượt chạy

| Hạng mục kiểm thử | PASS | FAIL | SKIP | Ghi chú |
| --- | ---: | ---: | ---: | --- |
| Jest toàn Backend (`npx jest --runInBand`, 119 suite) | 1971 | 4 | 6 | `113` suite PASS, `2` suite FAIL (`authorization.test.js` ×1 đã sửa xong và pass lại bên dưới; `classEnrollmentPolicy.test.js` ×3 do đặc thù mốc 23:00–23:59 VN của fixture cũ), `4` suite browser skip có điều kiện (`1376.294 s`). |
| **Jest xác minh sau lần sửa cuối** (`assignments`, `authorization`, `schemaInventory`, `migrationPreflight`, `classLearning`, `familyLinkV4`, `v4EnrollmentPolicy`, `v4EnrollmentTransferRefund`) | **130** | **0** | **0** | **8/8 suite PASS** (`159.808 s`). Xác nhận fix tách `/api/teacher/*` và `/api/admin/*` đạt 100% và không hồi quy Prompt 02–05. |
| **Chrome Full-Stack Prompt 06** (`tests/assignments.browser.test.js` với build `/api` cô lập) | **1** | **0** | **0** | **1/1 suite PASS** (`22.23 s`). Kiểm chứng trọn luồng GV -> HS -> Trả làm lại -> Nộp lại -> Chấm & Công bố -> PH xem -> Thu hồi liên kết. |
| **Chrome Full-Stack hồi quy Prompt 03–05** (`classLearning.browser`, `familyLinkV4.browser`, `familyBrowser`, `studentTuitionRefund`) | **8** | **0** | **0** | **4/4 suite PASS**. Xác minh đầy đủ các ca skip có điều kiện của Prompt 03–05. |
| Preflight CLI (`node scripts/migrationPreflight.js --assignment-dry-run`) | 1 lệnh | 0 | 0 | `{ dryRun: true, duplicateSubmissions: 0, orphanAssignments: 0, orphanSubmissions: 0, invalidScoreSubmissions: 0 }`. |
| Frontend `npm run lint`, `npx tsc -b`, `npm run build` | 3 lệnh | 0 | 0 | `oxlint`: `0 errors`, `11 warnings` (toàn bộ cảnh báo sẵn có ngoài tệp Prompt 06 trên 420 file); `vite build`: `3530 modules transformed`. |
| Playwright E2E (`FrontEnd/playwright.config.ts`, `npx playwright test --workers=3`) | 54 | 7 | 0 | Giảm từ 8 xuống 7 ca tồn đọng (0 hồi quy mới từ Prompt 06). |

## 2. Chi tiết xử lý các lỗi phát hiện trong quá trình kiểm thử

1. **Tách route giám sát Admin khỏi `/api/teacher/*` (`authorization.test.js`):**
   - Lượt Jest toàn Backend phát hiện `authorization.test.js` yêu cầu mọi route dưới `/api/teacher/*` chỉ cấp cho vai trò `TEACHER` (`403` cho `ADMIN` và các role khác).
   - Đã thu hẹp toàn bộ `/api/teacher/*` trong `assignmentRoutes.js` về `requireRole("TEACHER")`, bổ sung 4 route chỉ đọc cho Admin dưới `/api/admin/*` (`GET /api/admin/classes/:classId/assignments`, `GET /api/admin/assignments/:assignmentId`, `GET /api/admin/assignments/:assignmentId/submissions`, `GET /api/admin/assignments/:assignmentId/grade-history`) và cập nhật `AdminClassAssignmentsCard.tsx` gọi đúng `/api/admin/...`.
   - Sau chỉnh sửa, `authorization.test.js` và toàn bộ 8 suite trọng tâm đạt **130/130 tests PASS**.
2. **Trùng DOM `id="description"` giữa 2 modal trên trang chi tiết lớp giáo viên:**
   - Lượt Chrome Full-Stack `assignments.browser.test.js` phát hiện modal chỉnh sửa lớp ẩn (`forceRender`) và modal tạo bài tập cùng sinh `id="description"`.
   - Đã bổ sung `name="assignment-editor"` cho `<Form>` trong `TeacherAssignmentsTab.tsx` để cô lập hoàn toàn DOM id và `assignments.browser.test.js` PASS hoàn toàn.
3. **3 ca `classEnrollmentPolicy.test.js` trả `400` khi chạy sau 23:00 giờ Việt Nam (tồn đọng ngoài phạm vi Prompt 06):**
   - `seedClass` trong `classEnrollmentPolicy.test.js` đặt `first = Date.now() + 2 * 24h` và `endDatetime = first + 1h`. Khi chạy trong khung `23:00–23:59` (UTC+7), `endDatetime` vắt sang `00:xx` ngày hôm sau nên bị validator lịch học trong ngày của `classEnrollmentService.reviewEnrollmentPlan` từ chối `400`. Prompt 06 không sửa `classEnrollmentService.js` và không chỉnh sửa test cũ ngoài phạm vi.

## 3. Đối chứng 7 ca Playwright E2E tồn đọng (từ 8 ca của Prompt 05)

- `e2e/campaign-create-publish.spec.ts` ca 4 đã **PASS** trong lượt chạy Prompt 06 (tổng đạt `54/61` so với `53/61` ở Prompt 05).
- 7 ca thất bại còn lại đều là fixture/locator cũ ngoài phạm vi Prompt 06:
  - `e2e/verification-organization.spec.ts` (5 ca): lệch tiêu đề/mock cũ (`Xin chào...`, `Nhân sự nội bộ`, `VO-202611-001`, kích hoạt verifier).
  - `e2e/class-enrollment-policy.spec.ts` (1 ca): timeout màn hình hoàn tiền V3 cũ.
  - `e2e/class-schedule-picker.spec.ts` (1 ca): thiếu mock lựa chọn khóa học `'Toán lớp 8'`.

**Bằng chứng Full-Stack đã lọc dữ liệu nhạy cảm:** [FULL_STACK_VALIDATION.md](evidence/FULL_STACK_VALIDATION.md).
