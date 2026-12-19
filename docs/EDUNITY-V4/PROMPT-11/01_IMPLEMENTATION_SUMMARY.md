# 01. Quản trị, thông báo và đồng bộ giao diện Edunity V4

## Quản trị và công việc giáo viên

- Dashboard Admin có mục **Giám sát học tập**, mở được từ trang quản lý lớp. Mục này hiển thị mười chỉ số theo phạm vi lớp hợp lệ, có bộ lọc giáo viên, môn, lớp, trạng thái và ngày. Danh sách lớp phân trang và mở thẳng khu vực bài tập, kiểm tra, đánh giá hoặc bảng điểm trong trang chi tiết. Admin có thể xem lịch sử chỉnh sửa và cấp quyền sửa tạm theo quyền `admin.learning`.
- Trang chủ giáo viên có **Công việc cần xử lý**. Link mở đúng bài nộp, đề kiểm tra, buổi cần đánh giá hoặc tab bảng điểm. Trang chi tiết có các tab tổng quan, đề cương, buổi học, học viên, bài tập, kiểm tra, đánh giá và bảng điểm. Đường dẫn lưu tab và mã đích. Quyền sở hữu lớp và quyền `teacher.evaluation` hoặc `teacher.gradebook` được áp dụng ở tuyến tương ứng.
- Hai API đọc mới là `GET /api/admin/learning/overview` và `GET /api/teacher/learning/work-items`. API Admin phân trang theo lớp. API giáo viên suy ra chủ sở hữu từ phiên đăng nhập. Thống kê đọc các bộ dữ liệu gốc theo lô, chỉ chiếu trường cần thiết và nhóm số bài chờ chấm trong MongoDB. Mục đánh giá dùng chung cách lọc học sinh vào muộn và dữ liệu điểm danh có sẵn với trang lớp. Các bộ lọc ngày dùng múi giờ Việt Nam, áp dụng ngày giao bài, giờ mở đề và thời điểm kết thúc buổi. Tổng kết còn thiếu tính trên ghi danh hợp lệ của lớp hoàn thành.

## Học sinh và phụ huynh

- Học sinh mở tổng quan hoặc **Kết quả học tập** từ cùng dashboard. Các điểm, nhiệm vụ, buổi học và chi tiết đã công bố sử dụng API được bảo vệ theo ghi danh. Phụ huynh tiếp tục dùng cổng hiện có với link Tiến độ, Lịch học và Chi phí học tập. Chi phí cần quyền thanh toán cùng quyền xem học tập.
- Bộ chọn con khởi tạo lại dashboard theo mã học sinh. Khi hủy liên kết hoặc API trả 404 cho con đã mất quyền, ứng dụng gỡ cache tiến độ, chi phí, bài tập, kiểm tra, bảng điểm và chi tiết học tập tương ứng. Theo dõi danh sách liên kết từ cổng phụ huynh xử lý cả thu hồi ở phiên khác. Quyền tài chính gốc của người đứng tên thanh toán theo cơ chế hiện có.

## Thông báo và tổng kết

- Dùng bộ thông báo hiện hữu và `dedupeKey`. Sự kiện học tập có thể lưu thêm `classId` cùng `sessionId` để định tuyến trực tiếp. Thông báo cũ thiếu định danh dùng trang có dữ liệu liên quan. Đề đã được lên lịch phát sinh thông báo mở khi tới giờ trong chu kỳ bảo trì hiện có. Quyền phụ huynh được kiểm tra cùng liên kết đang hiệu lực. Thông báo về lớp hủy và chuyển lớp tiếp tục mở trang ghi danh hoặc con tương ứng.
- Sửa điểm nguồn giữ snapshot và phiên bản đã công bố, chỉ đánh dấu `needsUpdate`. Giáo viên xác nhận công bố lại kèm lý do. Cửa sổ 7 ngày của từng học sinh lấy từ lần công bố tổng kết đầu tiên của học sinh đó. Thay đổi trọng số dùng cửa sổ toàn lớp. Mở quyền lớp có thời hạn và ghi hạn cũ, hạn mới, lý do vào lịch sử và audit. Điểm vẫn gắn với lớp phát sinh, kể cả khi người học đã chuyển lớp.
- Giao diện giữ phong cách Jade và dùng nhãn tiếng Việt cho nhóm thông báo, tình trạng và thao tác. Biểu đồ của Prompt 10 dùng dữ liệu công bố. Dashboard học tập và giám sát tách thành các gói tải theo nhu cầu. Các số xu hướng cố định trên dashboard Admin đã được bỏ.

## Tệp thay đổi theo nhóm

| Nhóm | Tệp |
| --- | --- |
| Giám sát và quyền | `BackEnd/src/services/teachingOverviewService.js`, `sessionEvaluationService.js`, `rolePermissionService.js`, `BackEnd/src/routes/sessionEvaluationRoutes.js`, `assignmentRoutes.js`, `assessmentRoutes.js`, `gradebookRoutes.js` |
| Điểm và thông báo | `BackEnd/src/services/gradebookService.js`, `assignmentService.js`, `assessmentService.js`, `familyLinkService.js`, `notificationService.js`, `BackEnd/src/models/Notification.js`, `BackEnd/src/jobs/maintenanceJob.js` |
| Giao diện quản trị và giáo viên | `AdminHomePage.tsx`, `AdminClassesPage.tsx`, `AdminClassDetailPage.tsx`, `TeacherHomePage.tsx`, `TeacherClassDetailPage.tsx`, `TeachingOverview.tsx`, `TeacherAssignmentsTab.tsx`, `TeacherAssessmentsTab.tsx`, `TeacherEvaluationsTab.tsx`, `TeacherGradebookTab.tsx`, `AdminClassGradebookCard.tsx`, `gradebookApi.ts` |
| Giao diện học sinh, phụ huynh và điều hướng | `router.tsx`, `StudentLayout.tsx`, `LearningProgressDashboard.tsx`, `StudentSessionEvaluationCard.tsx`, `ParentPortal.tsx`, `ParentChildrenPage.tsx`, `parentLearningCache.ts`, `ParentAssignmentsSection.tsx`, `ParentAssessmentsSection.tsx`, `notificationRoute.ts`, `communicationAdapters.ts`, `communication.ts` |
| Kiểm thử | `BackEnd/tests/gradebook.test.js`, `BackEnd/tests/teachingOverview.test.js`, `BackEnd/tests/teachingOverview.browser.test.js`, `BackEnd/tests/helpers/teachingOverviewFixture.js` |

Xem [kết quả kiểm thử](02_TEST_AND_ACCEPTANCE.md) và [bàn giao toàn bộ Prompt 02–11](03_HANDOVER_TO_PROMPT_12.md).
