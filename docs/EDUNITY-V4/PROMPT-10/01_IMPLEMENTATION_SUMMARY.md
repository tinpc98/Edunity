# 01. Dashboard tiến độ học tập đa môn

## Chức năng

- Học sinh mở **Tổng quan học tập** từ thanh điều hướng. Phụ huynh dùng **Tiến độ học tập** trong cổng hiện tại và chọn từng con liên kết từ cùng trang.
- Thẻ theo môn và lớp hiển thị tiến độ buổi học, chuyên cần, tỷ lệ hoàn thành bài tập và kiểm tra, lịch sắp tới, việc cần làm và nhận xét đã công bố. Bộ lọc theo môn, lớp, trạng thái và ngày. Học sinh mở bài tập, bài kiểm tra và chi tiết lớp từ liên kết trực tiếp. Phụ huynh mở đề cương, tài liệu và chi tiết buổi học qua thành phần hiện có.
- Biểu đồ điểm dùng từng điểm đã công bố theo ngày và từng lớp. Tiến độ kiến thức và kỹ năng dùng chuỗi mức định tính. Trạng thái tải, trống, lỗi và nhãn nghiệp vụ hiển thị tiếng Việt. Bố cục đổi cột theo chiều rộng màn hình.
- Phụ huynh đủ quyền thấy học phí, tiền mặt đã thanh toán, học bổng, khoản hoàn thành công, khoản đang chờ hoàn và chi phí thực trả ròng. Chi tiết cho biết lớp nào trong chuỗi chuyển lớp mang số tiền tổng hợp.

## API và phân quyền

| Tuyến | Quyền và kết quả |
| --- | --- |
| `GET /api/student/learning/overview` | `STUDENT` + `student.learning`. Chỉ lấy học sinh từ phiên đăng nhập |
| `GET /api/parent/children/:studentId/learning-summary` | `PARENT` + `parent.children` + `parent.learning` + liên kết `LINKED`. Trả tiến độ của một con |
| `GET /api/parent/children/:studentId/financial-summary` | Các quyền xem học tập ở trên và `parent.payment`. Trả số tiền tổng hợp cùng thông tin lớp |
| `GET /api/parent/children/:studentId/progress` | Giữ trường cũ của `student` và `classes`, bổ sung `learningSummary` |
| `GET /api/student/assessments?assessmentId=…` | Tuyến kiểm tra có sẵn lọc một đề thuộc phạm vi ghi danh của học sinh |

Các tuyến tiến độ nhận `subjectId`, `classId`, `status`, `from`, `to`. Ngày `YYYY-MM-DD` được tính theo múi giờ Việt Nam và bao gồm cả ngày kết thúc. Khoảng ngày áp dụng cho lịch, nhiệm vụ, điểm đã công bố và nhận xét, còn điểm hiện tại và các tỷ lệ dùng toàn bộ kỳ ghi danh. Khoản chi phí lọc theo ngày ghi danh gốc để giao dịch và hoàn trả cùng chuỗi được tính chung. Các tuyến mới đặt `Cache-Control: private, no-store` và kiểm tra lại học quyền, liên kết trên từng request. Xem học tập độc lập với `financialVerified`.

## Quy tắc tính và tương thích

- Bảng điểm dùng phép tính hiện hữu qua truy vấn theo lô, kể cả điểm `ARCHIVED`, lượt kiểm tra chính thức và điểm `0` đã công bố. Cột thiếu giữ `null` theo `EXCLUDE_WITH_FLAG`. Kết quả chính thức đọc `finalSummary.metricsSnapshot` và hiện cờ chờ cập nhật khi `needsUpdate` có giá trị `true`. Điểm được trình bày từng lớp.
- Tiến độ chương trình tính theo số buổi đủ điều kiện đã diễn ra trên tổng số buổi đã diễn ra và đã lên lịch cho học sinh. Tỷ lệ nộp bài và hoàn thành kiểm tra tính theo lượt đã nộp trên các bài thuộc phạm vi ghi danh. Loại các buổi, bài tập và kiểm tra kết thúc trước ngày ghi danh khi thiếu bằng chứng học tập của học sinh. Quy tắc lớp hoàn thành giữ kết quả đúng lớp. Lớp bị hủy, ghi danh mất hiệu lực và lớp demo không nằm trong dashboard học tập.
- Xu hướng kỹ năng và kiến thức dùng ít nhất hai buổi có cùng mã chuẩn và cùng kiểu mức đánh giá. So mức đầu với mức cuối theo thứ tự `NOT_ACHIEVED`, `PARTIAL`, `ACHIEVED`, `GOOD`. `NOT_EVALUATED` không phải mẫu đo. Đường điểm chỉ có các chấm dữ liệu thật theo ngày công bố.
- Chi phí gộp chuỗi theo `transferRootEnrollmentId`, liên kết chuyển lớp và `sourcePaymentId`. Ưu tiên số tiền từ sổ giao dịch đã hoàn tất, sau đó đến khoản thanh toán đã thu và trường lịch sử của ghi danh. Dùng số học bổng đã xác nhận hoặc snapshot tương thích, tách khỏi tiền mặt. Chi phí ròng bằng tiền mặt thực tế trừ hoàn tiền đã hoàn tất. Khoản đang chờ hoàn hiển thị riêng. Phản hồi tổng hợp chỉ chọn trường cần hiển thị, kể cả khi phụ huynh đã xác minh tài chính.
- Tổng hợp học tập dùng số lượng truy vấn cố định theo lô lớp và phần tính toán trong bộ nhớ. Bảng tổng quan lấy trạng thái, điểm, lịch và nhận xét từ các nguồn gốc. Chi tiết đề cương được tải khi mở và các trình bày có sẵn được tái sử dụng.

## Tệp triển khai

| Nhóm | Tệp |
| --- | --- |
| Backend | `BackEnd/src/routes/familyRoutes.js`, `BackEnd/src/services/learningProgressService.js`, `learningCostService.js`, `gradebookService.js`, `familyLinkService.js`, `sessionEvaluationService.js`, `assignmentService.js`, `assessmentService.js` |
| Frontend | `FrontEnd/src/features/learning/LearningProgressDashboard.tsx`, `progressApi.ts`, `ParentAssignmentsSection.tsx`, `assignmentApi.ts`, `StudentAssignmentsPage.tsx`, `StudentAssessmentsPage.tsx`, `StudentAssessmentsPanel.tsx`, `assessmentApi.ts`, `FrontEnd/src/features/family/ParentChildrenPage.tsx`, `FrontEnd/src/features/student/classes/StudentClassSessionsPage.tsx`, `FrontEnd/src/components/layout/StudentLayout.tsx`, `FrontEnd/src/routes/routePaths.ts`, `FrontEnd/src/app/router.tsx` |
| Kiểm thử | `BackEnd/tests/learningProgress.test.js`, `BackEnd/tests/learningProgress.browser.test.js`, `BackEnd/tests/helpers/learningProgressFixture.js` |

Kết quả chạy, phạm vi kiểm thử và bằng chứng Chrome nằm trong [02_TEST_AND_ACCEPTANCE.md](02_TEST_AND_ACCEPTANCE.md).
