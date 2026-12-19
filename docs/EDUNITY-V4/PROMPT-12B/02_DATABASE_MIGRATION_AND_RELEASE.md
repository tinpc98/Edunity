# 02. Database, migration và phát hành

## Kiểm kê và đối chiếu chỉ mục

- Registry `BackEnd/src/models/index.js` có 85 model Mongoose. Đối chiếu 45 đặc tả bàn giao trong `migrationPreflight.js` với schema và `listIndexes` của MongoDB 7.0.14 replica set.
- 45/45 khớp tên, thứ tự khóa và tùy chọn unique, sparse hoặc bộ lọc có điều kiện. Có 15 đặc tả partial unique và 0 tên đặc tả trùng trong cùng collection. `familyV4Preflight.js` xác nhận riêng 11/11 index liên kết, gồm TTL, unique có điều kiện và index bổ sung. `schemaInventory.test.js` và `migrationPreflight.test.js` qua 34 ca.
- Fixture tương thích có lịch sử V3 thiếu trường chính sách tuyển sinh, hai lớp cần sửa cấu hình trước khi nộp duyệt, lớp V4 thiếu sĩ số, lớp demo, liên kết và mã mời legacy thiếu hướng, bài tập/đề lưu trữ, điểm công bố, đánh giá và snapshot tổng kết. Hai ghi danh đã hủy cùng cặp học sinh/lớp vẫn tồn tại cạnh ghi danh đang hoạt động, phù hợp điều kiện partial unique.
- Fixture bất tương thích để trống index chủ đích và gieo dữ liệu trùng, tham chiếu mồ côi, điểm ngoài thang và trọng số sai. Kiểm tra chung tìm 6 nhóm vi phạm duplicate, 2 nhóm orphan và 2 điều kiện dừng. Kiểm tra family báo 7 index bắt buộc thiếu và thoát mã 2.

## Dry-run

Mỗi chế độ chạy hai lần cùng fixture. Kết quả phân loại ổn định. SHA-256 tính từ BSON được tuần tự hóa của dữ liệu, danh sách collection và cấu hình index khớp trước và sau trên cả hai fixture. Báo cáo chỉ giữ số lượng.

| CLI hoặc chế độ | Fixture tương thích | Fixture bất tương thích |
| --- | --- | --- |
| `v4EnrollmentPreflight.js --dry-run` và mặc định | Mã 0, thay đổi 0. Thấy 5 lớp gồm 3 V3, 1 V4, 1 demo, 3 bản ghi non-demo thiếu phiên bản, 2 nháp cần cập nhật và 1 lớp V4 thiếu sĩ số đã qua hạn | Không áp dụng trong lượt này |
| `familyV4Preflight.js` mặc định | Mã 0, hỗ trợ transaction, 11/11 index, 1 link và 1 invite thiếu trường hướng V3 | Mã 2, 7 index bắt buộc thiếu |
| `migrationPreflight.js --learning-dry-run` | Mã 0, 4 lớp thật dùng fallback legacy | Mã 2, 1 snapshot lớp tham chiếu sai |
| `--assignment-dry-run` | Mã 0, bộ đếm sai lệch bằng 0 | Mã 2, phát hiện trùng bài nộp, bài tập/bài nộp thiếu đích và điểm ngoài thang |
| `--assessment-dry-run` | Mã 0, bộ đếm sai lệch bằng 0 | Mã 2, phát hiện lượt trùng/lượt đang làm trùng, câu hỏi mồ côi và điểm sai |
| `--evaluation-dry-run` | Mã 0, bộ đếm sai lệch bằng 0 | Mã 2, phát hiện đánh giá trùng, mức thành thạo gán cho người vắng và phiên không tồn tại |
| `--gradebook-dry-run` | Mã 0, bộ đếm sai lệch bằng 0 | Mã 2, phát hiện cấu hình/tổng kết trùng và tổng trọng số sai |

CLI tuyển sinh trước sửa trả mã 1 với `connectDB is not a function`. Nó phân rã named export từ module export trực tiếp hàm. Sau sửa, CLI dùng `mongoose.connect` và `mongoose.disconnect`, yêu cầu `MONGODB_URI` khai báo trong môi trường tiến trình và tắt `autoIndex` cùng `autoCreate`. `--dry-run` vẫn là mặc định. Chế độ ghi được bảo vệ bằng guard migration đang dùng trong repo. Đợt đối chiếu CLI chỉ gọi chế độ đọc.

Chưa có bản sao staging hoặc production đại diện. Dữ liệu, phiên bản MongoDB, index hiệu dụng và cấu hình trên môi trường phát hành cần xác minh riêng. Luồng V3 có cả dữ liệu cũ cần đối chiếu thủ công khi báo cáo preflight dừng vì tham chiếu tài chính.

## Cấu hình

| Cấu hình | Mặc định trong code | Hành vi bật, tắt và điều kiện chuyển | Dữ liệu V3, rollback và nghĩa vụ hiện hữu |
| --- | --- | --- | --- |
| `V4_ENROLLMENT_POLICY_ENABLED` | Tắt khi thiếu | Bật áp dụng chuẩn tạo/nộp lớp V4. Kiểm tra nháp và chuẩn bị cờ tự hủy cùng đợt | Lớp V3 đã duyệt và bản ghi đã lưu phiên bản giữ chính sách. Tắt để ngừng mở mới theo V4, giữ phiên bản và lịch sử đã tạo |
| `V4_AUTO_CANCEL_48H_ENABLED` | Tắt khi thiếu | Bật tự hủy V4 thiếu sĩ số và mở cổng ghi danh an toàn. Khi tắt, cổng ghi danh V4 từ chối | V3 và demo giữ quy tắc riêng. Tắt dừng hủy tự động ở lớp V4 mới đến hạn. Giữ worker phục hồi và hết hạn 48 giờ cho hồ sơ đã phát sinh. Ca chuyển A → B → C xác nhận nghĩa vụ vẫn xử lý khi tắt cả hai cờ |
| `FAMILY_LINK_V4_ACTIVATED_AT` | Rỗng, giữ luồng V3 | Mốc UTC cố định có hậu tố `Z` trên mọi instance. Luồng mới từ đúng mốc, luồng cũ chuyển tiếp 7 ngày | Giữ liên kết cũ và trạng thái đơn theo hướng được sinh ra. Khi tạm dừng, giữ nguyên mốc đã phát hành để bảo toàn hạn và người có quyền phê duyệt |
| `FAMILY_LINK_V4_PAUSED` | Tắt khi thiếu | Giá trị `true` chặn phát mã và tiếp nhận yêu cầu V4 mới | Giữ quyền xử lý yêu cầu đã có, các liên kết đang hiệu lực và quyền của người trả gốc. Mở lại sau khi xác minh staging |
| `SESSION_EVALUATION_ROLLOUT_AT` | Nếu thiếu, quét giới hạn 30 ngày gần nhất | Đặt mốc UTC có hậu tố `Z` trước khi chạy nhắc. Ca thử xác nhận bỏ buổi trước mốc, bao gồm đúng mốc và chống gửi lặp | Giữ nội dung đánh giá lịch sử. Để tạm ngưng gửi, giữ mốc và vô hiệu quyền đánh giá/luồng nhắc theo vận hành đã duyệt. Tránh xóa mốc vì sẽ quay về cửa sổ 30 ngày |
| `ENABLE_FINANCIAL_SETTLEMENT_JOB` | Tắt khi thiếu | Bật theo quyết định tài chính riêng sau đối soát, quyền giải ngân và diễn tập rollback | Tắt lịch chạy định kỳ, giữ bút toán và hồ sơ đang chờ để xử lý qua quy trình tài chính đã duyệt. Không bật ở 12B |

## Thứ tự phát hành và quay lui

1. Trên bản sao staging có quyền truy cập đã duyệt, chốt số liệu nền tài chính, dữ liệu lớp và các hồ sơ đang dở. Chạy lại toàn bộ kiểm tra đọc và so sánh index. Đóng các sai lệch trước khi áp dụng thay đổi dữ liệu.
2. Triển khai phiên bản ứng dụng tương thích khi cờ tạo V4 và tự hủy còn tắt. Xác minh hai cờ cùng quy trình chuyển, hoàn và worker phục hồi trước khi mở đăng ký V4. Kích hoạt hai cờ theo cùng đợt thay đổi đã duyệt.
3. Xác nhận mốc UTC gia đình và đánh giá trên mọi instance. Diễn tập quyền legacy, thu hồi sau 7 ngày chuyển tiếp, gửi nhắc qua mốc và tạm dừng phát mã. Giữ quyết định kích hoạt settlement ở luồng tài chính riêng.
4. Khi quay lui, dừng nhận phát sinh mới bằng các cờ tương ứng, giữ dữ liệu V4, phiên bản lớp và mốc gia đình. Dùng phiên bản tương thích để hoàn tất lựa chọn 48 giờ, refund và các tác vụ đang chờ. Rà soát lớp V4 đang mở khi tự hủy tạm dừng. Đối chiếu lại tiền và audit trước khi mở lại. Phương án khôi phục dữ liệu phải được xác minh trên staging trước rollout.
