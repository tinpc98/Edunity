# Edunity V4 · Kết quả kiểm thử hợp nhất

Ngày kiểm tra 13/12/2026, giờ Việt Nam.

## Kết quả cuối

| Kiểm tra | PASS | FAIL | SKIP |
| --- | ---: | ---: | ---: |
| Jest trọng tâm, 27 suite | 490 | 0 | 0 |
| Playwright trọng tâm, 5 spec | 26 | 0 | 0 |
| Smoke Chrome với Backend thật, ngoài Jest | 5 | 0 | 0 |
| Khởi động `server.js` trên MongoDB replica set fixture | 1 | 0 | 0 |
| Frontend lint, TypeScript và build | 3 | 0 | 0 |

Jest được tổng hợp theo tên suite từ lần chạy 27 suite, kết quả chạy lại sáu suite sau sửa fixture và lần chạy cuối ba suite Chrome với build mới nhất. Mỗi ca chỉ tính một lần. Playwright cuối và smoke dùng build `dist/merge-final` với API cùng origin `/api`.

## Backend

| Nhóm suite | PASS |
| --- | ---: |
| AI Chat, Assist và tính năng AI | 35 |
| Authorization | 68 |
| Kiểm kê schema và migration preflight | 34 |
| Đề cử học bổng, dossier, kết quả học bổng và phân công xác minh | 112 |
| Thanh toán, đối soát hoàn tiền, maintenance và tài chính | 123 |
| Chính sách tuyển sinh, chuyển lớp và hoàn tiền | 14 |
| FamilyLink V4 | 10 |
| Đề cương, bài tập, kiểm tra, đánh giá, bảng điểm, tiến độ, quản lý lớp và ba ca Chrome | 94 |

`node --check` đạt trên các tệp JavaScript đã sửa. `server.js` khởi động qua kết nối DB, khởi tạo FamilyLink index và các lời gọi đăng ký job trước khi lắng nghe HTTP. Harness giới hạn socket vào loopback và gọi `POST /api/ai/chat` chưa đăng nhập, nhận HTTP 401. Collection FamilyLink có 7 index trong fixture startup, bao gồm index mặc định của MongoDB.

Các suite AI dùng sandbox và mock SDK. Các suite thanh toán, hoàn tiền, giải ngân và chuyển lớp dùng fixture cục bộ. Toàn bộ Jest và Playwright nằm trong kế hoạch hồi quy tiếp theo.

### Các lỗi ghi nhận trong lúc hợp nhất

| Lượt | Kết quả quan sát | Xử lý |
| --- | --- | --- |
| Jest trước khi cập nhật dependency local | 3 suite PASS, 20 suite lỗi lúc import, 86 ca đã chạy PASS | Cài `@anthropic-ai/sdk` theo lockfile. |
| Jest 27 suite sau khi cài dependency | 26 suite PASS, 1 suite FAIL. 487 PASS, 3 FAIL, 0 SKIP | Đồng bộ index trong fixture đề cử trước transaction. Chạy lại 6 suite đạt 45/45. |
| Smoke Chrome trước khi sửa widget | 4 PASS, 1 FAIL | Sửa hiệu ứng cuộn chat và thêm assertion hồi quy vào ca Chrome hiện có. Smoke cuối 5/5, ba suite Chrome chạy lại 3/3. |

## API, model và database

- Đối chiếu Express trên 29 router theo phương thức và mẫu đường dẫn khi đã chuẩn hóa tên tham số. Có 692 tổ hợp, 0 tổ hợp trùng. Các cụm đề cử tổ chức, hạn mức chiến dịch, AI Chat, AI Assist và LMS đều còn đăng ký. Các tuyến cùng tiền tố có phương thức hoặc mẫu đường dẫn riêng.
- Registry và schema inventory đều có 89 model. Bộ preflight khớp 46/46 đặc tả unique index trong schema và DB fixture, trong đó 15 index có điều kiện partial. Index ghép của `AiFlag` được bổ sung vào kiểm tra duplicate.
- Fixture tương thích chạy dry-run đề cương, bài tập, kiểm tra, đánh giá, bảng điểm, FamilyLink và kiểm kê tuyển sinh V4. Năm mode LMS và FamilyLink đều trả mã 0, với 11/11 mục index ở FamilyLink sẵn sàng. Preflight chung có 0 mục trùng, mồ côi, lệch schema hoặc blocker.
- Fixture cố ý tạo dữ liệu lỗi khiến năm mode LMS và FamilyLink trả mã 2. Preflight chung báo 6 mục trùng, 2 mục mồ côi và 2 blocker. FamilyLink báo 7 blocker.
- Fingerprint tài liệu và index của hai fixture giữ nguyên qua các lượt dry-run. Kiểm tra đã giới hạn trong DB replica set cục bộ.

## Frontend và trình duyệt

- `npm run lint` mã 0, có 11 cảnh báo. `npx tsc -b` và `npm run build` mã 0. Build cuối xử lý 3.558 module. Không còn lỗi Vite Encountered diff marker. Quét marker trên các loại tệp mã và cấu hình Git theo dõi hoặc chưa theo dõi không tìm thấy marker ở đầu dòng.
- Playwright trên Chrome, với response API được mô phỏng trong spec. Tạo và xuất bản chiến dịch 4/4, tổ chức xác minh 6/6, thanh toán và tài chính 9/9, chính sách tuyển sinh V4 4/4, chuyển lớp và hoàn tiền V4 3/3.
- Chrome full-stack trong Jest kiểm tra đề cương, tổng quan giảng dạy và tiến độ. Ca tiến độ đi qua hai môn, chi phí ròng, gửi và nhận AI sandbox, thu hồi liên kết và đổi tài khoản phụ huynh.
- Smoke Chrome full-stack gồm Admin mở các phần LMS và gọi rà soát chất lượng AI HTTP 200, giáo viên thấy các tab LMS và công cụ AI buổi học, phụ huynh đọc chi phí và nhận SSE sandbox, học sinh mobile tới đúng dashboard, khách truy cập mở chi tiết chiến dịch và thấy lời mời tài trợ.

Cảnh báo build còn lại liên quan đến dung lượng bundle và cách import `auth.service`. Các bước kiểm chứng trên staging và luồng provider thực được ghi trong `03_REMAINING_ISSUES.md`.
