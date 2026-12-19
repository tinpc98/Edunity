# 11. Nghiệm thu tiếp quản Prompt 09

## Phần đã có khi tiếp quản

Antigravity đã triển khai model và API bảng điểm, công thức thang 10 mặc định 40/60, chính sách `EXCLUDE_WITH_FLAG`, chuyên cần, nhận xét định kỳ, tổng kết có snapshot, lịch sử, quyền Admin mở khóa, xuất Excel và giao diện bốn vai trò. Tài liệu triển khai, kết quả kiểm thử trước bàn giao và ZIP đã có sẵn tại workspace. Danh sách triển khai ban đầu nằm trong [01_IMPLEMENTATION_SUMMARY.md](01_IMPLEMENTATION_SUMMARY.md).

## Phần Codex hoàn thiện

- Checklist tổng kết chặn khi một nhóm có trọng số dương chưa có điểm hợp lệ, khi bài tập ở trạng thái `GRADED` hoặc khi bài kiểm tra còn lượt chờ xử lý ngay cả khi đã có lượt công bố. Bảng điểm chọn lượt chính thức theo quy tắc của đề kiểm tra, dùng mặc định `LATEST` và tôn trọng đề cấu hình `HIGHEST`.
- Khóa 7 ngày áp dụng cho cả công bố điểm hàng loạt bài tập và kiểm tra. Sau một sửa điểm đã công bố, tổng kết đủ điều kiện được đồng bộ trong cùng giao dịch, lưu nguyên snapshot phiên bản trước, ghi `GradeHistory` và thông báo học sinh cùng phụ huynh đủ quyền. Nếu tổng kết chưa đủ điều kiện, hệ thống giữ bản công bố và đánh dấu `needsUpdate`. Đổi cấu hình trọng số đánh dấu cần cập nhật để giáo viên xác nhận tổng kết theo cấu hình mới.
- Giáo viên có thể mở lại nhận xét định kỳ đã lưu, cập nhật nội dung và công bố có lý do. Bản sửa nháp giữ nguyên nội dung công bố. Phụ huynh xem nhận xét định kỳ đã công bố của đúng học sinh liên kết. Nhóm quyền `teacher.gradebook` thực sự bảo vệ tuyến và tab bảng điểm.
- Xuất Excel có điểm gốc, điểm thang 10, điểm tổng hợp theo dữ liệu hiện tại, điểm tổng kết đã công bố và nhận xét tổng kết. Bảng điểm lớp thực loại dữ liệu demo. Rà soát dữ liệu cũ dùng `enrolledAt` hoặc `createdAt` ở lần truy vấn ghi danh lịch sử và giữ điểm trong lớp phát sinh.

## Tệp Codex thay đổi

| Nhóm | Tệp |
| --- | --- |
| Backend | `BackEnd/src/services/gradebookService.js`, `BackEnd/src/services/assignmentService.js`, `BackEnd/src/services/assessmentService.js`, `BackEnd/src/services/rolePermissionService.js`, `BackEnd/src/routes/gradebookRoutes.js`, `BackEnd/src/models/GradeHistory.js` |
| Frontend | `FrontEnd/src/features/learning/gradebookApi.ts`, `FrontEnd/src/features/learning/TeacherGradebookTab.tsx`, `FrontEnd/src/features/learning/StudentClassGradebookCard.tsx`, `FrontEnd/src/features/learning/ParentClassGradebookCard.tsx`, `FrontEnd/src/features/teacher/classes/detail/TeacherClassDetailPage.tsx` |
| Test | `BackEnd/tests/gradebook.test.js`, `BackEnd/tests/gradebook.browser.test.js` |
| Báo cáo | Các mục cập nhật trong `docs/EDUNITY-V4/PROMPT-09/`, phụ lục nghiệm thu này, bằng chứng Codex và `EDUNITY_V4_PROMPT_09_REPORT.zip` |

## Trạng thái bàn giao

- Nhánh `feature/teacher-admin`, HEAD `c50411a147c0145acd3c025d0c8d140bfcc53090`, ahead 2 so với `origin/feature/teacher-admin`. Workspace có chỉnh sửa và tệp chưa theo dõi từ các Prompt trước khi tiếp quản. Index trống và HEAD giữ nguyên.
- Kiểm thử dùng MongoDB replica set cô lập trên loopback và bản Frontend production cùng origin `/api` trong test Chrome. Tài chính, PayOS, LiveKit, học bổng, hoàn tiền, chuyển lớp, doanh thu, `.env` và database vận hành nằm ngoài các chỉnh sửa của đợt tiếp quản.
- Lỗi locator của lần chạy Chrome bảng điểm đầu tiên đã được sửa, lần chạy lại qua đủ bốn vai trò. Các kiểm thử mục tiêu sau sửa đều thành công.
- Kết quả theo từng lần chạy tại [08_TEST_RESULTS.md](08_TEST_RESULTS.md). Hồi quy toàn diện của phiên bản sau các thay đổi Codex được bàn giao cho Prompt 12. Bảy lỗi Playwright nền do Antigravity ghi nhận cũng được theo dõi ở Prompt 12.
- Điểm đầu vào, snapshot công bố và lưu ý tích hợp ở [10_HANDOVER_TO_PROMPT_10.md](10_HANDOVER_TO_PROMPT_10.md).
