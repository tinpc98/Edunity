# Bằng chứng kiểm thử sau tiếp quản

## Môi trường cô lập

- Backend dùng Express trong Jest và MongoDB `MongoMemoryReplSet` 7.0.14 trên loopback. `EDUNITY_TEST_MONGO_TMP` trỏ thư mục tạm, dùng binary có sẵn và tắt tải binary trong lúc kiểm thử.
- Frontend build với `VITE_API_BASE_URL=/api`. Các test Chrome phục vụ `FrontEnd/dist` và API từ cùng Express loopback trên cổng cấp động. Tài khoản, ghi danh, liên kết phụ huynh, điểm, dữ liệu thời gian và quyền mở khóa thuộc fixture.

## Backend

Lệnh tại `BackEnd` sau khi cấu hình MongoDB kiểm thử ở trên.

```powershell
node node_modules/jest/bin/jest.js --runInBand --runTestsByPath tests/gradebook.test.js tests/assignments.test.js tests/assessments.test.js tests/authorization.test.js tests/sessionEvaluations.test.js tests/migrationPreflight.test.js tests/schemaInventory.test.js --silent
```

```text
Test Suites: 7 passed, 7 total
Tests:       113 passed, 113 total
Snapshots:   0 total
Time:        64.302 s
```

`gradebook.test.js` xác minh điểm mặc định 8,6/10, trạng thái điểm thiếu, điểm nguồn đã lưu trữ, trạng thái `GRADED`, kiểm tra có nhiều lượt, bản nháp nhận xét, khóa tại cả API đơn lẻ lẫn hàng loạt, Admin mở quyền, bảo toàn snapshot 9,0 và cập nhật kết quả đã sửa thành 9,5 kèm lịch sử và thông báo.

## Frontend

```text
npm.cmd run lint    exit 0, 11 warnings có sẵn, 0 errors
npm.cmd run build   exit 0, tsc -b và Vite production build
Vite               3546 modules transformed, built in 5.63 s
```

Vite báo cảnh báo bundle lớn và `auth.service.ts` có cả import động lẫn tĩnh.

## Chrome Full-Stack

Trong `BackEnd`, đặt `EDUNITY_GRADEBOOK_TEST_DIST`, `EDUNITY_ASSIGNMENT_TEST_DIST` và `EDUNITY_ASSESSMENT_TEST_DIST` cùng trỏ `FrontEnd/dist` để chạy lần đầu. Lần chạy lại riêng bảng điểm chỉ cần biến `EDUNITY_GRADEBOOK_TEST_DIST`.

```powershell
node node_modules/jest/bin/jest.js --runInBand --runTestsByPath tests/gradebook.browser.test.js tests/assignments.browser.test.js tests/assessments.browser.test.js --silent --verbose
node node_modules/jest/bin/jest.js --runInBand --runTestsByPath tests/gradebook.browser.test.js --silent
```

```text
Lần đầu        2 suite PASS, 1 suite FAIL, 3 test PASS, 1 test FAIL, 173.025 s
Chạy lại       1 suite PASS, 1 test PASS, 0 FAIL, 0 SKIP, 71.48 s
```

Lần đầu, Playwright tìm thấy option của bản nháp trong vùng ẩn do Ant Design Select dựng cho danh sách ảo. Lần chạy lại chọn nhãn hiển thị trong danh sách và giữ kiểm tra giá trị bản nháp cùng toàn bộ assertion công bố.

| Vai trò | Thao tác xác minh trên Chrome |
| --- | --- |
| Giáo viên | Mở bảng điểm 8,6/10, đổi trọng số 50/50 về 8,5/10, lưu và mở lại bản nháp nhận xét định kỳ, công bố nhận xét và tổng kết, tải Excel `.xlsx` |
| Học sinh | Đọc tổng kết chính thức và nhận xét định kỳ đã công bố trên trang lớp |
| Phụ huynh | Đọc cùng kết quả đã công bố trên trang tiến độ của con liên kết |
| Admin | Mở quyền sửa điểm cho lớp đã quá bảy ngày bằng lý do và xác minh thời hạn mới trên giao diện |

`git diff --check` và kiểm tra cú pháp Node trên tám tệp Backend/test trong đợt tiếp quản đều thành công. Git ghi cảnh báo chuyển đổi xuống dòng LF/CRLF đã có ở `syllabusService.js`.
