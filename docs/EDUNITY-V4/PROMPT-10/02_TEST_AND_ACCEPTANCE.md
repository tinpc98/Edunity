# 02. Kết quả kiểm thử và bằng chứng nghiệm thu

Các test dùng MongoDB replica set 7.0.14 cô lập trên loopback, thư mục tạm và tài khoản fixture. Chrome chạy với Express cùng origin `/api` và bản Vite production. Các số liệu chi phí bên dưới thuộc fixture.

| Hạng mục | Suite PASS / FAIL / SKIP | Test hoặc lệnh PASS / FAIL / SKIP |
| --- | --- | --- |
| Jest API theo phạm vi thay đổi | 7 / 0 / 0 | 27 / 0 / 0 |
| Frontend lint | — | 1 / 0 / 0 |
| Frontend TypeScript và production build | — | 1 / 0 / 0 |
| Chrome Full-Stack lần đầu | 5 / 3 / 0 | 8 / 3 / 0 |
| Chrome chạy lại từ thư mục `.cache` | 0 / 4 / 0 | 0 / 5 / 0, lỗi phục vụ bản build của môi trường chạy |
| Chrome chạy lại từ bản production phục vụ trên `/api` | 4 / 0 / 0 | 5 / 0 / 0 |
| Hồi quy toàn bộ Jest và Playwright | — | 0 / 0 / 2 lần chạy, bàn giao Prompt 12 |

## Kiểm thử Backend

```powershell
node node_modules/jest/bin/jest.js --maxWorkers=2 --runTestsByPath tests/learningProgress.test.js tests/gradebook.test.js tests/assignments.test.js tests/assessments.test.js tests/sessionEvaluations.test.js tests/familyLinkV4.test.js tests/v4EnrollmentTransferRefund.test.js --silent
```

```text
Test Suites: 7 passed, 7 total
Tests:       27 passed, 27 total
Time:        123.928 s
```

- Học tập gồm hai môn, nhiều lớp trong cùng môn, điểm `0` đã công bố, điểm nguồn thiếu hoặc đang nháp, lớp đã hoàn thành và snapshot có cờ chờ cập nhật. Ca vào lớp muộn xác minh các buổi, bài tập đã kết thúc trước ghi danh không vào mẫu số khi thiếu bằng chứng. Lớp demo và lớp chuyển đi nằm ngoài phạm vi dashboard học tập.
- Một kỹ năng có hai mẫu định tính hợp lệ được nhận định tiến bộ. Kỹ năng có một mẫu giữ thông báo thiếu dữ liệu. Backend loại dữ liệu nháp và nội dung bài nộp khỏi phản hồi tổng quan.
- Kiểm tra phụ huynh nhiều con, chặn truy cập chéo tài khoản, thiếu quyền `student.learning` hoặc `parent.payment`, và thu hồi liên kết. Ca A → B → C ghi một lần học phí 130.000đ, tiền mặt theo sổ 95.000đ, học bổng 30.000đ, hoàn thành công 20.000đ, đang chờ hoàn 10.000đ và ròng 75.000đ. Kiểm tra phản hồi tổng hợp không chứa dữ liệu nhận diện người trả, ngân hàng hoặc chứng từ. Người trả gốc vẫn truy cập được giao dịch sau thu hồi liên kết.
- Lần chạy API ban đầu có một assertion mới dự kiến trả `403` cho phụ huynh liên kết đọc giao dịch của người khác. Tuyến cũ cho phép trạng thái và số tiền đã lược bỏ dữ liệu riêng. Ca nghiệm thu sau đó xác minh trực tiếp trường bị che và quyền riêng của người trả gốc, kể cả sau thu hồi liên kết.

## Frontend

```text
npm.cmd run lint   exit 0, 0 lỗi, 11 cảnh báo nền
npm.cmd run build -- --outDir node_modules/.cache/edunity-prompt-10-verified
tsc -b và Vite production build PASS, 3.546 module, Vite 6.00 s
```

Build dùng `VITE_API_BASE_URL=/api`. Vite còn cảnh báo bundle lớn và import động/tĩnh của `auth.service.ts`.

## Chrome Full-Stack

- Lần đầu chạy tám suite Chrome, gồm dashboard mới, bảng điểm, đánh giá buổi học, đề cương, bài tập, kiểm tra và hai suite gia đình. Tóm tắt Jest ghi 5 suite qua, 3 suite lỗi, 8 test qua và 3 test lỗi trong 353,4 giây.
- Ca dashboard trỏ vào hai vị trí có cùng khoản tiền, được sửa locator để xác minh đúng giá trị ròng ở thẻ tổng hợp. Ca kiểm tra phát hiện nhãn đề trùng trong danh sách biểu đồ còn đóng. Danh sách điểm chi tiết chỉ gắn vào DOM khi mở. Ca bài tập phát hiện thao tác mở bài thông thường để lại mã trong URL, khiến modal tự mở lại sau reload. Mở bài trong danh sách trở về trạng thái cục bộ, còn liên kết từ dashboard vẫn mở trực tiếp.
- Lần chạy lại từ đường dẫn `.cache` gặp Express `404` ở `/login` trước bước đăng nhập. Kiểm tra HTTP độc lập xác nhận cùng bản build trả `200` cho trang và script sau khi sao chép sang `FrontEnd/dist/prompt10-verified`.

Lần nghiệm thu Chrome dùng `EDUNITY_PROGRESS_TEST_DIST`, `EDUNITY_ASSIGNMENT_TEST_DIST`, `EDUNITY_ASSESSMENT_TEST_DIST` và `EDUNITY_LEARNING_TEST_DIST` cùng trỏ `FrontEnd/dist/prompt10-verified`. Nội dung tám tệp build được đối chiếu hash trước khi chạy.

```powershell
node node_modules/jest/bin/jest.js --maxWorkers=2 --runTestsByPath tests/learningProgress.browser.test.js tests/assignments.browser.test.js tests/assessments.browser.test.js tests/classLearning.browser.test.js --silent
```

```text
Test Suites: 4 passed, 4 total
Tests:       5 passed, 5 total
Time:        125.425 s
```

| Suite Chrome | Bằng chứng lần nghiệm thu |
| --- | --- |
| `learningProgress.browser.test.js` | Desktop học sinh mở hai môn, thấy snapshot chính thức 7,6 và trạng thái chờ cập nhật, mở trực tiếp bài tập và kiểm tra. Mobile phụ huynh thấy nhận xét đã công bố và chi phí ròng 75.000đ, đổi sang con thứ hai, rồi cả hai API học tập và chi phí trả 404 ngay sau khi thu hồi liên kết của con thứ nhất |
| `assignments.browser.test.js` | Luồng nộp bài, làm lại, công bố điểm, phụ huynh đọc phản hồi và thu hồi liên kết qua đủ |
| `assessments.browser.test.js` | Hai ca kiểm tra và tự nộp khi hết giờ qua đủ, gồm phụ huynh đọc điểm và phản hồi đã công bố |
| `classLearning.browser.test.js` | Luồng mở đề cương, buổi học, tải tài liệu và thu hồi quyền qua đủ |

Tính theo test duy nhất ở các suite Chrome đã kiểm tra, 11 test thuộc 8 suite có kết quả PASS. Lỗi trong quá trình nghiệm thu ở trên đã được chạy lại. Chưa phát hiện lỗi còn mở trong các ca mục tiêu đã chạy.

## Trạng thái Git và phạm vi còn lại

- Kiểm thử hồi quy đầy đủ, tải lớn theo số lượng lớp và bảy lỗi Playwright nền từ Prompt 09 được bàn giao Prompt 12. Xem [03_HANDOVER_TO_PROMPT_11.md](03_HANDOVER_TO_PROMPT_11.md).
- Nhánh `feature/teacher-admin`, HEAD `c50411a147c0145acd3c025d0c8d140bfcc53090`, ahead 2. Các thay đổi trong workspace cần được nghiệm thu, index trống.
