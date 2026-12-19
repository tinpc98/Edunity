# 03. Hiệu năng và kết quả kiểm thử

## Cách đo

Đo HTTP qua Express loopback, xác thực JWT bằng tài khoản fixture, MongoDB 7.0.14 replica set, Node v22.16.0. Mỗi endpoint mỗi cấu hình có 4 lượt làm nóng, **24 request đo, mức đồng thời 2**. Lấy p50 và p95 theo thứ hạng mẫu. Thời gian gồm đọc hết phản hồi và parse JSON. Dung lượng lấy trung bình body JSON chưa nén.

Đếm thao tác collection từ callback debug của Mongoose, gồm các lần đọc phục vụ xác thực và quyền. Số đếm bao phủ lệnh đi từ Mongoose trong các request đo. Server-side work của một aggregation và lệnh driver nội bộ nằm ngoài số đếm.

| Dữ liệu | Nhỏ | Nhiều lịch sử |
| --- | ---: | ---: |
| Lớp / môn / tài khoản | 7 / 2 / 7 | 55 / 6 / 29 |
| Ghi danh / buổi | 8 / 6 | 987 / 790 |
| Điểm danh / đánh giá | 4 / 2 | 11.764 / 7.842 |
| Bài tập / bài nộp | 6 / 4 | 398 / 4.708 |
| Đề / lượt làm | 2 / 2 | 198 / 2.354 |
| Nhận xét và snapshot | 3 | 199 |

Fixture mở rộng thêm 48 lớp trên bốn giáo viên, sáu môn và 20 học sinh mỗi lớp mở rộng. Cùng một học sinh có lịch sử trong 52 lớp hiện diện trên dashboard. Lớp bảng điểm dùng cùng lớp ở hai lượt, mở rộng từ 1 lên 20 học sinh.

## Kết quả đo trên bản nền

| API | Nhỏ p50 / p95, ms | Mở rộng p50 / p95, ms | Nhỏ → mở rộng, byte | Thao tác DB/request |
| --- | ---: | ---: | ---: | ---: |
| Dashboard học sinh | 34,37 / 43,32 | 169,54 / 204,83 | 5.649 → 218.881 | 17 |
| Dashboard phụ huynh | 37,34 / 65,01 | 157,22 / 190,28 | 5.731 → 218.963 | 21 |
| Chi phí phụ huynh | 33,27 / 53,54 | 36,51 / 42,56 | 1.649 → 13.169 | 14 |
| Dashboard giáo viên | 33,96 / 38,56 | 199,07 / 287,24 | 2.324 → 9.381 | 13 |
| Giám sát học tập Admin | 27,89 / 31,41 | 397,11 / 523,24 | 3.671 → 20.574 | 13 |
| Bảng điểm lớp | 24,21 / 34,45 | 65,47 / 74,46 | 5.841 → 121.056 | 14 |

Lượng truy vấn giữ nguyên giữa hai quy mô ở cả sáu API. Không thấy mẫu truy vấn N+1 theo môn, lớp hoặc học sinh trong phép đo. Tải tăng ở khối lượng dữ liệu quét, xử lý tổng hợp và JSON. Admin tính tổng hợp cho toàn bộ lớp khớp rồi cắt trang. Khi yêu cầu `options=true`, danh sách bộ lọc tăng lên 52 mục. Ở fixture lớn, Admin có 52 lớp, giáo viên có 27 lớp có việc. Trang 1 và trang 2 cùng giới hạn 10, không trùng dòng. Dashboard học sinh/phụ huynh và bảng điểm trả toàn bộ kết quả đã chọn.

## Đo lại sau sửa phép tính tiền thực trả

| API | Nhỏ p50 / p95, ms | Mở rộng p50 / p95, ms |
| --- | ---: | ---: |
| Dashboard học sinh | 42,93 / 62,03 | 170,70 / 224,89 |
| Dashboard phụ huynh | 50,59 / 54,81 | 166,61 / 257,31 |
| Chi phí phụ huynh | 31,63 / 40,51 | 31,19 / 36,97 |
| Dashboard giáo viên | 28,77 / 35,36 | 195,78 / 235,69 |
| Giám sát học tập Admin | 44,64 / 58,04 | 385,38 / 466,71 |
| Bảng điểm lớp | 33,99 / 43,93 | 51,73 / 62,33 |

Đo lại 144 request cho mỗi quy mô. Dung lượng JSON, số thao tác DB, số hàng và kết quả phân trang giống lượt nền. Các mốc thời gian dao động giữa hai lượt. Thay đổi tập trung vào tính đúng số tiền, còn tối ưu và đo tải staging được bàn giao sang nghiệm thu sau.

## Bundle Frontend

Bản build mới từ TypeScript và Vite 8.3.0 qua 3.549 module. Gói chính **4.021,11 kB**, gzip **1.040,63 kB**. Cảnh báo chunk vượt 500 kB còn tồn tại. `auth.service.ts` vừa được import tĩnh bởi tuyến đăng nhập và một số layout, vừa được import động bởi Header, DashboardShell và các layout Admin/Sponsor. Cùng module vẫn nằm trên đường tải tĩnh. Tuyến tiến độ học tập đã có lazy loading riêng. Prompt 12B giữ mã Frontend và cách chia bundle hiện tại.

Kết quả local mô tả điểm nghẽn tương đối. Cần đo lại trên staging với dữ liệu đại diện và ngân sách latency đã thống nhất trước khi chốt khả năng chịu tải thực tế.

## Jest và Chrome

| Nhóm Jest ban đầu | Suite PASS / FAIL / SKIP | Test PASS / FAIL / SKIP |
| --- | --- | --- |
| Thanh toán, hoàn tiền, học bổng và doanh thu | 9 / 0 / 0 | 261 / 0 / 0 |
| Tuyển sinh, chuyển lớp và quyền tài chính gia đình | 4 / 0 / 0 | 29 / 0 / 0 |
| Phân quyền và LMS | 10 / 0 / 0 | 193 / 0 / 0 |
| Preflight và inventory | 2 / 0 / 0 | 34 / 0 / 0 |

| Lượt bổ sung hoặc xác minh lại | Suite PASS / FAIL / SKIP | Test PASS / FAIL / SKIP |
| --- | --- | --- |
| Học bổng và quyên góp mở rộng | 1 / 0 / 0 | 62 / 0 / 0 |
| Hồi quy CLI, hoàn nhiều lần và kiểm tra ưu tiên sổ | 3 / 0 / 0 | 73 / 0 / 0 |
| Chrome gia đình và lần đầu kiểm tra đổi tài khoản | 1 / 1 / 0 | 2 / 1 / 0 |
| Chrome xác minh lại sau khi thu hẹp locator | 1 / 0 / 0 | 1 / 0 / 0 |
| Tái hiện bỏ sót tiền đến muộn trước sửa | 0 / 1 / 0 | 2 / 1 / 0 |
| Sau sửa, API chi phí, Chrome và chuyển lớp | 3 / 0 / 0 | 8 / 0 / 0 |
| **Kết quả cuối theo suite/test duy nhất** | **28 / 0 / 0** | **584 / 0 / 0** |

Một lượt dựng fixture tiền đến muộn ban đầu cần thêm hai trường bắt buộc của sự kiện ngân hàng. Sau khi fixture hợp lệ, lỗi số tiền tái hiện đúng. Hai lượt Chrome thử thêm bước đổi tài khoản gặp locator trùng nhãn ở danh sách con và màn hình đăng nhập. Sau khi thu hẹp locator vào thanh điều hướng và header, ca qua trên cùng tài liệu SPA với kiểm tra `performance.timeOrigin`.

Không đổi mã Frontend. TypeScript và production build được chạy lại để đối chiếu bundle. Chrome chạy trong các suite Jest, nên số Chrome đã nằm trong 584 ca cuối. Lint Frontend lấy mốc 12A cho nguồn Frontend cùng phiên bản. Toàn bộ Jest và Playwright được dành cho Prompt 12C. [Bằng chứng đã lược dữ liệu](evidence/01_SANITIZED_VERIFICATION.md)
