# Edunity V4 · Xử lý xung đột sau stash pop

Ngày kiểm tra 13/12/2026, giờ Việt Nam.

## Đầu vào Git và sao lưu

| Thành phần | Giá trị |
| --- | --- |
| Nhánh làm việc | `feature/teacher-admin` |
| HEAD sau cập nhật | `e526340d3ccaa45cf74ee62df06a9deec0332ba8`, cùng commit với ref cục bộ `origin/dev` |
| Nhánh theo dõi | `origin/feature/teacher-admin` tại `42e22f3b7cb689a309e47bc9433bb95991487ba8`. Nhánh làm việc đi trước 8 commit theo ref cục bộ. |
| Stash đã áp dụng | `stash@{0}`, `3d99156405050e34b5f0ac09e14b820d5589fdf5` |
| Base của stash | `c50411a147c0145acd3c025d0c8d140bfcc53090` |
| Parent chứa index của stash | `22250fcfd067bb109d00216333274c65ad0c4a66` |

Đối chiếu 12 blob cho bốn tệp. Stage 1 trùng base của stash, stage 2 trùng HEAD và stage 3 trùng cây của `stash@{0}`. Snapshot trước sửa tại `%TEMP%/edunity-merge-e526340-omB9LB` chứa 913 tệp mã nguồn, cấu hình và test, 12 blob xung đột cùng bản kiểm kê Git ban đầu. Snapshot bỏ qua `.env`, Git nội bộ và dependency đã cài.

## Bốn tệp đã hợp nhất

| Tệp | Phần ghép |
| --- | --- |
| `BackEnd/src/server.js` | Giữ kiểm tra cấu hình, kết nối MongoDB, khởi tạo index FamilyLink, job hết hạn tuyển sinh, vòng đời buổi học và maintenance. Gọi `startAiJobs()` và `startAssessmentAutoSubmitJob()` mỗi hàm một lần sau hai bước khởi tạo DB. Các job AI định kỳ giữ cài đặt mặc định của upstream. |
| `FrontEnd/src/features/admin/classes/AdminClassDetailPage.tsx` | Ghép công cụ AI rà soát chất lượng lớp vào màn hình có đề cương, bài tập, kiểm tra, đánh giá, bảng điểm và giám sát học tập. Giữ các điều kiện quyền của V4. |
| `FrontEnd/src/features/family/ParentPortal.tsx` | Giữ trợ lý AI cùng cơ chế hủy cache tiến độ sau khi thu hồi liên kết. Giữ dashboard đa môn, route liên kết mới, quyền theo vai trò, thanh toán thay, hoàn tiền và chi phí. |
| `FrontEnd/src/features/teacher/classes/detail/TeacherClassDetailPage.tsx` | Ghép soạn giáo án, tóm tắt buổi học và nhận xét AI cùng đề cương, buổi học, học viên, bài tập, kiểm tra, đánh giá, bảng điểm và quản lý lớp, sĩ số, tuyển sinh. |

`financialSettlementJob` vẫn theo cơ chế kích hoạt hiện có. Không thêm lời gọi từ `server.js`.

## Các đường tích hợp đã rà soát

- `app.js` giữ đăng ký AI Chat, AI Assist, học bổng, đề cử và các router Assignment, Assessment, SessionEvaluation, Gradebook. Danh sách phương thức và path chuẩn hóa tham số được đối chiếu trong báo cáo kiểm thử.
- `models/index.js`, `authorization.test.js` và `schemaInventory.test.js` bao phủ bộ model, route và quyền hợp nhất. Registry có 89 model gồm bốn model AI mới là `AiUsageLog`, `AiSetting`, `AiFlag` và `AiHandoff`.
- Luồng đối tác xác minh đề cử và điều kiện `SELF_APPLY_DISABLED` của upstream tiếp tục áp dụng trên app chính. Fixture lịch sử tự nộp hồ sơ gọi app riêng cho kiểm thử.
- `router.tsx`, `routePaths.ts` và `StudentLayout.tsx` giữ route học tập, đề cử và đối tác xác minh. Menu học sinh trên mobile phân biệt **Lớp học của tôi** và **Tổng quan học tập**, trước đó cả hai liên kết trùng nhãn.
- Đã rà `paymentService`, `scholarshipPaymentService`, `financeService`, `financialDispatchService`, `refundService`, `enrollmentService`, `rolePermissionService`, `notificationService` và `maintenanceJob`. Các luồng thanh toán học phí bằng học bổng, đối soát, hoàn tiền và chuyển lớp giữ các quy tắc hiện có. Kiểm thử trọng tâm xác minh các tình huống ghi nhận và quyền trong phạm vi báo cáo.
- `migrationPreflight.js` bổ sung phát hiện trùng `sourceType + sourceId` theo unique index của `AiFlag`. Test preflight tăng số đặc tả unique index cần kiểm tra lên 46 và xác nhận đặc tả mới.
- Suite đề cử gặp lỗi khóa MongoDB khi transaction seed chạy cùng lúc với quá trình tạo index. Fixture dùng `syncIndexes()` sau khi kết nối và trước khi seed. Quy trình nghiệp vụ và các assertion đề cử được giữ.
- Chrome tái hiện cổng phụ huynh rơi vào màn hình lỗi ngay khi gửi tin nhắn AI. `scrollIntoView()` trả về giá trị có `.then()` trong Chrome được kiểm thử. Khi trạng thái chat đổi, React cố gọi giá trị đó như hàm dọn dẹp. Hiệu ứng trong `AiChatWidget.tsx` giờ thực hiện cuộn và trả về `undefined`. Ca Chrome của dashboard phụ huynh kiểm tra gửi câu hỏi và hiển thị phản hồi SSE sandbox cùng với kiểm tra chi phí và thu hồi liên kết hiện có.

## AI và dependency

`@anthropic-ai/sdk` khai báo `^1.20.0` và lock ở `1.20.0`. Đã cài dependency thiếu trong môi trường local theo manifest và lockfile hiện có.

| Tên cấu hình | Vai trò |
| --- | --- |
| `AI_ENABLED` | Bật provider thực khi được cấu hình. Môi trường phát triển và test có sandbox phản hồi mẫu khi cờ tắt. |
| `ANTHROPIC_API_KEY` | Khóa do bên vận hành cấp cho provider thực. |
| `AI_MODEL` | Tùy chọn chọn model. |
| `ANTHROPIC_BASE_URL` | Tùy chọn endpoint tương thích. |

Thiết lập theo tính năng qua `AiSetting` được giữ. Moderation, bản tin phụ huynh và cảm ơn nhà tài trợ định kỳ mặc định tắt. Kiểm thử dùng sandbox và mock SDK. Các lệnh của đợt hợp nhất giữ nguyên `.env` và dùng DB fixture cô lập.

## Trạng thái kết thúc

`git diff --name-only --diff-filter=U` và `git ls-files -u` đều rỗng. Chỉ bốn tệp conflict ở bảng trên được thêm vào staging trong lượt này. Các sửa tích hợp ngoài bốn tệp và báo cáo mới nằm trong working tree. Cả bốn stash còn trong danh sách và HEAD vẫn ở `e526340`.
