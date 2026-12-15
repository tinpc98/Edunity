# Bằng chứng kiểm thử đã lược dữ liệu

Trích kết quả từ reporter Playwright, tổng kết Jest và lệnh Frontend của Prompt 12A. Nội dung giữ tên spec, số ca, loại lỗi và thời gian. Danh tính, token, đường dẫn tạm, request, ảnh và trace được lược khỏi bản đóng gói.

## Playwright trước khi sửa

Hai lượt trên bản build nền trả cùng kết quả theo JSON reporter.

```text
expected = 7
unexpected = 1
skipped = 0
flaky = 0
```

Lỗi duy nhất ở `verification-organization.spec.ts`, ca Admin mở chi tiết đối tác. Trang hiển thị `Không thể tải trang` và `.map is not a function`. Hai lượt lần lượt dừng ở assertion mã đơn vị và tiêu đề. Cả hai biểu hiện xảy ra sau khi fixture con trả sai kiểu dữ liệu cho nhật ký. Lượt nền đứng ở khi dừng preview, nên thời lượng kết thúc của reporter gồm thời gian chờ dừng tiến trình.

## Playwright sau khi sửa

| Spec | PASS | FAIL | SKIP |
| --- | --- | --- | --- |
| `verification-organization.spec.ts` | 6 | 0 | 0 |
| `class-enrollment-policy.spec.ts` | 1 | 0 | 0 |
| `class-schedule-picker.spec.ts` | 1 | 0 | 0 |
| `class-enrollment-window.spec.ts` | 2 | 0 | 0 |
| `v4-enrollment-policy.spec.ts` | 4 | 0 | 0 |
| `v4-transfer-refund.spec.ts` | 3 | 0 | 0 |

Ba spec bắt buộc chạy trong 25,9 giây. Ba spec hồi quy trực tiếp chạy trong 18,8 giây. Hai lượt có mã thoát 0 và 0 ca flaky.

## Jest

| Nhóm | Suite | Ca PASS / FAIL / SKIP | Thời gian |
| --- | --- | --- | --- |
| Tuyển sinh và chuyển lớp | `classEnrollmentPolicy.test.js`, `v4EnrollmentPolicy.test.js`, `v4EnrollmentTransferRefund.test.js` | 28 / 0 / 0 | 51,65 giây |
| Học tập | `classLearning.test.js`, `assignments.test.js`, `assessments.test.js`, `gradebook.test.js`, `sessionEvaluations.test.js`, `learningProgress.test.js` | 18 / 0 / 0 | 56,50 giây |
| Quyền đối tác và Chrome với API | `verificationOrganization.test.js`, `teachingOverview.browser.test.js`, `learningProgress.browser.test.js`, `familyLinkV4.browser.test.js` | 63 / 0 / 0 | 71,95 giây |

Mỗi nhóm dùng `--maxWorkers=2 --runTestsByPath ... --silent`. Tất cả test chạy trên fixture. Các suite DB sử dụng MongoDB replica set 7.0.14 ở loopback. Chrome tích hợp dùng build production phục vụ cùng Express origin.

## Frontend và trạng thái làm việc

- `npm.cmd run lint` trả mã 0 với 11 cảnh báo. `npm.cmd run build -- --outDir dist/prompt12a-final` chạy `tsc -b` và Vite với mã 0, 3.549 module, 6,15 giây cho Vite.
- Gói chính 4.021,11 kB sau minify và 1.040,63 kB gzip. Vite cảnh báo chunk lớn hơn 500 kB và import tĩnh cùng import động cho `auth.service.ts`.
- Trước khi chạy, ổ tạm C còn khoảng 10,20 GiB và ổ workspace D còn 18,56 GiB. Sau kiểm thử, C còn khoảng 10,24 GiB và D còn 18,56 GiB.
- HEAD `c50411a147c0145acd3c025d0c8d140bfcc53090`, nhánh `feature/teacher-admin` ahead 2, index trống. Thay đổi của 12A là fixture và xác nhận Playwright, thư mục báo cáo, ZIP. `git diff --check` trên file test trả mã 0.
