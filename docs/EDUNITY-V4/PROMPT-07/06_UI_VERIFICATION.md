# 06. XÁC MINH GIAO DIỆN (UI/UX JADE)

## 1. Phạm vi giao diện đã triển khai
Tất cả thành phần bám sát phong cách Jade hiện tại của Edunity (`teal-*`, thẻ bo góc `rounded-2xl`, responsive desktop & mobile, 100% tiếng Việt, không hiển thị enum kỹ thuật):

1. **Giáo viên:**
   - Tab **Kiểm tra** trong `TeacherClassDetailPage.tsx` (`TeacherAssessmentsTab.tsx`): danh sách đề kiểm tra, lọc trạng thái, thống kê số học viên đã làm / chờ chấm tự luận / đã chấm nháp / đã công bố, nút tạo/sửa/nhân bản/công bố/đóng/lưu trữ/xóa nháp đề.
   - Modal **Quản lý câu hỏi**: thêm/sửa/xóa/sắp xếp lên-xuống 3 dạng câu hỏi (`Trắc nghiệm một đáp án`, `Đúng / Sai`, `Trả lời ngắn / Tự luận`), tự cập nhật tổng điểm đề.
   - Modal **Chấm bài & Kết quả**: bảng danh sách học viên (bao gồm học viên chưa làm bài), màn chấm chi tiết từng câu tự luận, lưu chấm nháp, công bố điểm từng học viên, công bố hàng loạt, sửa điểm đã công bố kèm lý do bắt buộc, và tab **Lịch sử điểm**.
   - Nút **Tạo bài kiểm tra** trực tiếp trong `SessionLearningPanel.tsx` gắn sẵn `defaultSessionId`.
   - Mọi `<Form>` trong modal dùng `name` riêng (`assessment-editor`, `question-editor`) để không trùng DOM ID với modal chỉnh sửa lớp (`forceRender`) trên `TeacherClassDetailPage`.

2. **Học sinh:**
   - Trang tổng hợp `/student/assessments` (`StudentAssessmentsPage.tsx`), gắn vào sidebar desktop & menu mobile của `StudentLayout.tsx` với tên **Kiểm tra**.
   - Nhúng `StudentAssessmentsPanel.tsx` vào chi tiết lớp (`StudentClassSessionsPage.tsx`) và chi tiết buổi học (`SessionDetailModal.tsx`).
   - Màn hình làm bài trực tuyến (`AssessmentTakerModal`): đồng hồ đếm ngược đồng bộ server, bộ điều hướng câu hỏi (đã trả lời / chưa trả lời / đánh dấu xem lại), tự động lưu debounced + nút **Lưu nháp** kèm trạng thái thời gian lưu, khôi phục trọn vẹn sau khi tải lại trang (**Tiếp tục làm bài**), hộp thoại xác nhận nộp bài báo số câu chưa trả lời, và modal **Xem kết quả** hiển thị điểm thang 10, nhận xét và đáp án theo chính sách.

3. **Phụ huynh:**
   - Khu vực **Bài kiểm tra và kết quả đã công bố của con** (`ParentAssessmentsSection.tsx`) nhúng tại `ParentChildProgressPage` (`ParentChildrenPage.tsx`): hiển thị tổng số đề, số bài đã hoàn thành, chưa làm, đã có điểm, điểm gốc + thang 10 và nhận xét giáo viên.

4. **Quản trị viên (Admin):**
   - Thẻ **Giám sát bài kiểm tra trực tuyến (Chỉ xem)** (`AdminClassAssessmentsCard.tsx`) nhúng tại `AdminClassDetailPage.tsx`, gọi `/api/admin/classes/:classId/assessments`.

## 2. Xác minh biên dịch và kiểm thử trên Chrome thật
- `npm run lint`: **0 errors**, **0 warnings** trong các file Prompt 07 (11 cảnh báo tổng thể đều là pre-existing ở file cũ).
- `npx tsc -b`: **0 errors**.
- `npm run build` (`vite build`): **PASS** (3,536 modules).
- Kiểm thử toàn trình trên Chrome thật (`BackEnd/tests/assessments.browser.test.js`): **2/2 PASS**, xác minh trực tiếp giao diện Giáo viên -> Học sinh (làm bài + reload khôi phục + nộp bài) -> Giáo viên chấm tự luận & công bố -> Học sinh & Phụ huynh xem điểm -> Thu hồi `FamilyLink` -> và kịch bản hết giờ tự động nộp bài.
