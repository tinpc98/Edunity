# 02. Kết quả kiểm thử và bằng chứng nghiệm thu

Các lần chạy dùng MongoDB replica set 7.0.14 trên loopback, tài khoản và lớp fixture. Chrome chạy Frontend production tại cùng Express origin với `/api`. Bản build sau cùng dùng `VITE_API_BASE_URL=/api` và được phục vụ từ `FrontEnd/dist/prompt11-final`.

| Hạng mục | Suite PASS / FAIL / SKIP | Test hoặc lệnh PASS / FAIL / SKIP |
| --- | --- | --- |
| Jest API theo phạm vi Prompt 11 | 8 / 0 / 0 | 93 / 0 / 0 |
| Jest đánh giá sau bản sửa cuối, bảo trì và kiểm kê schema | 3 / 0 / 0 | 34 / 0 / 0 |
| Chrome lần đầu | 4 / 1 / 0 | 5 / 1 / 0 |
| Chrome trên bản build cuối | 4 / 0 / 0 | 6 / 0 / 0 |
| Kiểm tra cache React Query | — | 1 / 0 / 0 |
| Frontend lint | — | 1 / 0 / 0 |
| TypeScript và production build sau cùng | — | 1 / 0 / 0 |
| Toàn bộ Jest và Playwright | — | 0 / 0 / 2 lượt, bàn giao Prompt 12 |

## Backend và cache

```powershell
node node_modules/jest/bin/jest.js --maxWorkers=2 --runTestsByPath tests/teachingOverview.test.js tests/gradebook.test.js tests/assignments.test.js tests/assessments.test.js tests/sessionEvaluations.test.js tests/learningProgress.test.js tests/familyLinkV4.test.js tests/authorization.test.js --silent
node node_modules/jest/bin/jest.js --maxWorkers=2 --runTestsByPath tests/sessionEvaluations.test.js tests/maintenanceAndFinance.test.js tests/schemaInventory.test.js --silent
```

- Dashboard kiểm tra số liệu thật, phân trang và các bộ lọc. Lớp demo, người dùng ngoài lớp, Verifier, Admin đã bị thu hồi quyền học tập và giáo viên không có quyền đánh giá đều được kiểm tra theo vai trò.
- Hai học sinh trong cùng lớp có mốc tổng kết riêng. Ca chấm điểm và công bố hàng loạt sau hạn bị chặn với học sinh đã hết quyền. Ca còn hạn của học sinh thứ hai vẫn lưu được. Sau mở khóa, sửa điểm nguồn giữ kết quả 9,0 đã công bố. Lần xác nhận công bố lại tạo 9,5, giữ phiên bản cũ, ghi audit và gửi thông báo. Khi quyền tạm hết hạn, thao tác lại bị chặn.
- Thông báo đề lên lịch chạy hai lần chỉ tạo một thông báo mỗi người nhận. Phụ huynh đã thu hồi liên kết và phụ huynh thiếu quyền học tập không có thông báo mới.
- Kiểm tra trực tiếp React Query xóa 10 mục cache liên quan đến con bị thu hồi, giữ 4 mục không liên quan gồm con khác, tài khoản khác và thanh toán riêng.

## Frontend và Chrome

- Lint trả mã 0, 0 lỗi và 11 cảnh báo nền. `tsc -b` và Vite production build qua 3.548 module trong 8,89 giây. Gói `TeachingOverview` 6,91 kB và `LearningProgressDashboard` 23,27 kB tải riêng. Gói chính khoảng 4,03 MB sau minify và còn cảnh báo bundle lớn cùng cảnh báo import động/tĩnh của `auth.service.ts`.
- Chrome lần đầu qua các luồng bảng điểm, đa môn và nhiều con, đánh giá sau buổi học và đề cương. Ca Prompt 11 đã mở đúng URL từ thông báo đánh giá, nhưng phép tìm nguyên văn trên giao diện không tách nhãn “Nhận xét cá nhân” khỏi nội dung. Nội dung nhận xét được đặt trong phần tử riêng để kiểm tra đúng trong hộp thoại chi tiết.

Lượt cuối bật `EDUNITY_OVERVIEW_TEST_DIST`, `EDUNITY_EVALUATION_TEST_DIST`, `EDUNITY_ASSIGNMENT_TEST_DIST` và `EDUNITY_ASSESSMENT_TEST_DIST` cùng trỏ bản build xác minh.

```powershell
node node_modules/jest/bin/jest.js --maxWorkers=2 --runTestsByPath tests/teachingOverview.browser.test.js tests/sessionEvaluations.browser.test.js tests/assignments.browser.test.js tests/assessments.browser.test.js --silent
```

```text
Test Suites: 4 passed, 4 total
Tests:       6 passed, 6 total
Time:        138.71 s
```

| Vai trò | Bằng chứng Chrome |
| --- | --- |
| Admin desktop | Lọc lớp trong Giám sát học tập, thấy số bài chờ chấm và mở đúng khu vực bài tập chỉ xem |
| Giáo viên desktop | Mở đúng bài nộp từ Công việc cần xử lý và công bố điểm. Mở đúng buổi từ việc quá hạn, điền và công bố nhận xét |
| Học sinh mobile | Mở đúng đề kiểm tra từ thông báo đề đã mở, mở đúng buổi từ thông báo nhận xét mới và đọc nhận xét đã công bố. Luồng Prompt 10 mở bài tập và kiểm tra từ dashboard cũng qua |
| Phụ huynh mobile | Chuyển giữa hai con, đọc tiến độ và chi phí được phép, mất quyền vào hai API từ lần gọi kế tiếp sau thu hồi liên kết |

Tính theo test duy nhất, 125 test Jest Backend thuộc 10 suite và 9 test Chrome thuộc 7 suite có kết quả PASS. Các kết quả này gồm các lượt hồi quy và lượt chạy lại những ca bị ảnh hưởng. Ca Chrome lỗi ở lượt đầu đã qua trên bản build cuối.

## Trạng thái nghiệm thu

- Bảy lỗi Playwright nền, hồi quy toàn hệ thống và đo tải trên nhiều lớp nằm trong [bàn giao Prompt 12](03_HANDOVER_TO_PROMPT_12.md).
- Nhánh `feature/teacher-admin`, HEAD `c50411a147c0145acd3c025d0c8d140bfcc53090`, ahead 2. Index trống và phần triển khai nằm trong workspace chờ nghiệm thu.
