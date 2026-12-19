# Bản ghi nghiệm thu Full-Stack Prompt 04

Ngày 11/12/2026, Chrome headless, Express HTTP trên loopback và MongoDB 8.2.6 Replica Set riêng cho test. Hai ca chạy cùng bản build giao diện, đăng nhập qua UI và gọi API thật của ứng dụng trên database kiểm thử.

| Điểm xác minh | Desktop 1366×900 | Mobile 390×844 |
| --- | --- | --- |
| Mở modal mời phụ huynh, hiện canvas QR và mã 6 chữ số | PASS | PASS |
| QR giải mã đúng ba trường và token 32 ký tự base64url | PASS | PASS |
| Nhập tay hoặc quét camera bằng nguồn video QR tổng hợp | PASS, nhập tay | PASS, quét nguồn video |
| Preview che họ tên, chỉ thấy yêu cầu chờ sau khi gửi | PASS | PASS |
| API tiến độ trước xác nhận | HTTP 404 | HTTP 404 |
| Thông báo yêu cầu tới đúng tài khoản học sinh | 1 bản ghi | 1 bản ghi |
| Học sinh đồng ý, cổng phụ huynh mở đúng con | PASS, HTTP 200 | PASS, HTTP 200 |
| Học sinh thu hồi, request mới đọc tiến độ | HTTP 404 | HTTP 404 |
| Tab tiến độ đang mở tự quay lại trang con ở lần kiểm tra quyền tiếp theo | PASS | PASS |
| Phụ huynh xem lịch sử đã trả và mở hồ sơ hoàn tiền thuộc giao dịch đó | PASS | PASS |

Jest ghi nhận `29 passed, 29 total` cho ba suite `familyLinkV4.browser.test.js`, `familyLinkV4.test.js` và `schemaInventory.test.js`. Lần chạy kết hợp với `EDUNITY_FAMILY_TEST_DIST` và `EDUNITY_TUITION_TEST_DIST` hiện hành ghi nhận `3 passed, 3 total` suite và `7 passed, 7 total` ca, gồm bốn ca Chrome. Hai suite kế thừa `familyBrowser.test.js` và `studentTuitionRefund.test.js` kiểm tra luồng gia đình V3 và checkout/hoàn tiền hiện có.

Lượt Chrome cuối trên build mới chạy đủ hai viewport, kiểm tra thêm tab tiến độ đang mở sau thu hồi, kết quả `2 passed, 2 total` trong 61,443 giây.
