# 02. Kết quả kiểm thử Prompt 12A

| Kiểm thử | Suite PASS / FAIL / SKIP | Test PASS / FAIL / SKIP |
| --- | --- | --- |
| Playwright bản nền, ba spec | 2 / 1 / 0 | 7 / 1 / 0 |
| Playwright sau sửa, ba spec | 3 / 0 / 0 | 8 / 0 / 0 |
| Playwright hồi quy trực tiếp tuyển sinh và chuyển lớp | 3 / 0 / 0 | 9 / 0 / 0 |
| Jest tuyển sinh, chuyển lớp và hoàn học phí | 3 / 0 / 0 | 28 / 0 / 0 |
| Jest học tập | 6 / 0 / 0 | 18 / 0 / 0 |
| Jest đối tác xác minh và Chrome tích hợp API | 4 / 0 / 0 | 63 / 0 / 0 |
| **Tổng Jest trọng tâm** | **13 / 0 / 0** | **109 / 0 / 0** |

## Bảy lỗi tồn đọng

| Spec | Ca | Trước | Sau |
| --- | --- | --- | --- |
| `verification-organization.spec.ts` | Admin xem trạng thái và mở chi tiết | FAIL | PASS |
| `verification-organization.spec.ts` | Admin mở biểu mẫu tạo đối tác | PASS | PASS |
| `verification-organization.spec.ts` | Verifier xem tổng quan | PASS | PASS |
| `verification-organization.spec.ts` | Trưởng nhóm xem đơn vị và nhân sự | PASS | PASS |
| `verification-organization.spec.ts` | Kích hoạt lời mời trên mobile | PASS | PASS |
| `class-enrollment-policy.spec.ts` | Học sinh phản hồi, phụ huynh quyết định và xem hồ sơ | PASS | PASS |
| `class-schedule-picker.spec.ts` | Giáo viên chọn giờ, phút và lưu nháp | PASS | PASS |

Ca hồi quy bổ sung STAFF bị chặn khi vào danh sách nhân sự qua ở cả hai lượt. Chi tiết lỗi fixture ở [báo cáo xử lý](01_DEFECT_RESOLUTION.md).

## Tuyển sinh và chuyển lớp

- `classEnrollmentPolicy.test.js`, `v4EnrollmentPolicy.test.js` và `v4EnrollmentTransferRefund.test.js` đối chiếu ngưỡng tối thiểu 5, sức chứa trả phí 5–20 và miễn phí 5–35, bảo toàn lớp V3 và demo, thời hạn chốt 24 giờ và giữ chỗ 10 phút. Chỉ lượt ghi danh đã xác nhận được tính vào sĩ số khai giảng.
- `class-enrollment-window.spec.ts` xác nhận V4 đóng tại đúng `enrollmentEnd`, V3 còn nhận tại đúng mốc và đóng ngay sau đó. Giao diện khóa đăng ký trên cả danh sách công khai và trang chi tiết khi đã hết hạn. Jest kiểm tra lượt bảo trì tại đúng hạn và xử lý đua giữa duyệt dời lịch với quyết định tự hủy.
- Các ca V4 đối chiếu chặn dời lịch sau hạn để né sĩ số, hành vi khi cờ tự hủy tắt, tự hủy lớp thiếu sĩ số khi đủ điều kiện, thời hạn lựa chọn 48 giờ, từ chối lựa chọn trễ và xử lý một lần khi có yêu cầu đồng thời.
- Spec dời lịch chạy trình duyệt ở UTC và kiểm tra buổi `17:30Z` được hiển thị thành `00:30` ngày kế tiếp tại Việt Nam. Spec chọn ca chạy ở `Asia/Tokyo` tại thời điểm đã sang ngày Tokyo và còn trong ngày Việt Nam. Cả hai xác nhận lịch, ngày và payload theo giờ Việt Nam.

## Nghiệp vụ học tập

| Bất biến | Bằng chứng kiểm thử hoặc đối chiếu |
| --- | --- |
| Đề cương cố định theo phiên bản. Dời lịch, học bù và lập lại lịch nháp bảo toàn dữ liệu đã công bố | `classLearning.test.js`, `assignments.test.js`, `assessments.test.js` |
| Học sinh đến muộn được loại khỏi các buổi đã kết thúc trước khi ghi danh. Bằng chứng điểm danh hoặc đánh giá lịch sử đã lưu được giữ theo quy tắc hiện hành | `gradebook.test.js`, `learningProgress.test.js`, đối chiếu truy vấn phạm vi tại `sessionEvaluationService.js` |
| Bài tập và đề lưu trữ giữ điểm đã công bố. Nộp lại dùng bản ghi chính thức và không cộng lặp. Nhiều lượt kiểm tra dùng `LATEST` hoặc `HIGHEST` theo đề | `assignments.test.js`, `assessments.test.js`, `gradebook.test.js` |
| Điểm 0, chưa nộp, chưa chấm, chưa công bố và vắng mặt được phân biệt. Bảng điểm mặc định 40/60 chuẩn hóa về thang 10 | `assignments.test.js`, `sessionEvaluations.test.js`, `gradebook.test.js`, `learningProgress.test.js` |
| Dashboard và bảng điểm thật loại lớp demo. Điểm thuộc lớp nguồn khi chuyển lớp | `gradebook.test.js`, `learningProgress.test.js`, `v4EnrollmentTransferRefund.test.js` và đối chiếu bước tạo ghi danh đích trong `enrollmentTransferService.js` |
| Snapshot công bố giữ nguyên sau thay đổi điểm nguồn. Giáo viên xác nhận công bố lại kèm lý do và ghi lịch sử | `gradebook.test.js`, `learningProgress.test.js` |
| Cửa sổ sửa điểm 7 ngày theo từng học sinh. Admin mở quyền có thời hạn, còn thao tác sửa điểm thuộc giáo viên | `gradebook.test.js`, `teachingOverview.browser.test.js` |
| Nhắc đánh giá 24 giờ có ngưỡng triển khai và chống gửi trùng. Buổi kết thúc trước ngưỡng bị loại | `sessionEvaluations.test.js` |

## Giao diện, điều hướng và quyền

| Vai trò | Luồng đã kiểm tra |
| --- | --- |
| Admin desktop | Trạng thái, bảng, liên kết chi tiết, biểu mẫu và trạng thái nhật ký rỗng của đối tác. Lọc lớp, giám sát tuyển sinh, theo dõi lựa chọn 48 giờ và mở việc học tập cần xử lý |
| Giáo viên desktop | Chọn ca và phút, cảnh báo ca sai, lưu nháp, kiểm tra sức chứa V4, mở bài nộp và buổi học từ việc cần xử lý |
| Học sinh desktop và mobile | Xem giờ dời lịch, phản hồi và trạng thái chờ phụ huynh. Mở đúng đề và nhận xét từ thông báo. Chuyển lớp và theo dõi thời hạn 48 giờ |
| Phụ huynh mobile và desktop | Đổi giữa hai con, xem tiến độ và chi phí đúng phạm vi. Xem yêu cầu, xác nhận và mở chi tiết hoàn tiền. Thu hồi liên kết làm mất quyền học tập ở lần truy vấn kế tiếp, có kiểm tra riêng quyền của người trả gốc |
| Verifier desktop và người được mời mobile | Tổng quan rỗng, liên kết danh sách, hồ sơ đơn vị, quyền xem nhân sự của trưởng nhóm, chặn STAFF và trang kích hoạt |

Cache đổi con được kiểm tra trên trình duyệt. Cache đổi tài khoản được đối chiếu mã nguồn tại `auth.store.ts` và khóa truy vấn theo người xem, học sinh tại `LearningProgressDashboard.tsx`. Luồng Chrome thực thi điều hướng, trạng thái rỗng, lỗi từ chối quyền và nội dung sau tải trong các màn hình kể trên. Kiểm tra đầy đủ trạng thái lỗi mạng và tổ hợp responsive của mọi màn hình thuộc hồi quy Prompt 12C.

## Môi trường và giới hạn nghiệm thu

Jest dùng MongoDB 7.0.14 replica set cô lập trên loopback. Playwright dùng Chrome và bản production với `VITE_API_BASE_URL=/api`, với mock API cho các spec và nguồn phông bên ngoài bị chặn ở lượt nền kiểm tra lại và các lượt sau sửa. Bốn ca Chrome tích hợp dùng Express và API fixture thật qua các suite Jest. Hai lượt nền ghi cùng kết quả 7 PASS, 1 FAIL, 0 SKIP. Trình chạy nền bị treo khi dừng preview trên Windows. Hai tiến trình preview do lượt này khởi tạo đã được dừng, và các lượt sau dùng vòng đời preview riêng với mã thoát 0.

| Kiểm tra Frontend | PASS / FAIL / SKIP | Kết quả |
| --- | --- | --- |
| `npm.cmd run lint` | 1 / 0 / 0 | Mã thoát 0, 0 lỗi, 11 cảnh báo nền |
| `tsc -b` | 1 / 0 / 0 | Qua trong lệnh production build |
| Vite production build | 1 / 0 / 0 | Mã thoát 0, 3.549 module, 6,15 giây. HTML và tám tài nguyên có cùng SHA-256 với bản đã dùng để chạy Chrome |

Cả bảy ca tồn đọng đã qua lần xác minh cuối. Gói chính vẫn có cảnh báo kích thước và cảnh báo import `auth.service.ts`. Hồi quy toàn bộ Jest và Playwright thuộc Prompt 12C. Xác minh trạng thái cờ vận hành và đối soát tài chính được bàn giao tại [Prompt 12B](03_HANDOVER_TO_PROMPT_12B.md).
