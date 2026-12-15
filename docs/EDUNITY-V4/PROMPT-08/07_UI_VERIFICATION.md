# 07. XÁC MINH GIAO DIỆN (UI/UX JADE)

## 1. Các giao diện đã triển khai (Jade UI, 100% tiếng Việt, không lộ enum)
1. **Giáo viên:**
   - Tab **Đánh giá** trong `TeacherClassDetailPage.tsx` (`TeacherEvaluationsTab.tsx`): thống kê số buổi kết thúc, tỷ lệ hoàn thành, số lượt còn thiếu, banner cảnh báo đỏ khi có buổi quá hạn 24 giờ, bảng tiến độ từng buổi học và nút **Đánh giá học sinh**.
   - Nút **Đánh giá học sinh** trong `SessionLearningPanel.tsx` xuất hiện trực tiếp khi buổi học ở trạng thái `COMPLETED`.
   - Màn hình đánh giá toàn lớp (`SessionEvaluationWorkspaceModal`): nhập nhận xét trực tiếp từng dòng học sinh (không cần mở từng hồ sơ), hiển thị trạng thái điểm danh + bằng chứng điểm bài tập/kiểm tra (ghi rõ bản nháp nếu chưa công bố), bộ lọc *Tất cả / Chưa công bố / Cần rà soát*, mẫu nhận xét nhanh có thể chỉnh sửa, lưu nháp/công bố từng dòng và lưu nháp cả lớp / công bố hàng loạt, hiển thị lịch sử chỉnh sửa nhận xét.
2. **Học sinh:**
   - Khu vực **Nhận xét của giáo viên** (`StudentSessionEvaluationCard.tsx`) trong `SessionDetailModal.tsx` khi buổi học kết thúc: hiển thị mức độ tiếp thu, đạt mục tiêu, thái độ, kỹ năng đạt được, nhận xét cá nhân, nội dung cần cải thiện và hướng dẫn luyện tập (chỉ bản đã công bố, hoặc nhãn *Vắng – chưa đánh giá*).
3. **Phụ huynh:**
   - Khu vực **Nhận xét sau từng buổi học của con** (`ParentEvaluationsSection.tsx`) trong `ParentChildProgressPage` (`ParentChildrenPage.tsx`): hỗ trợ lọc theo lớp, hiển thị tên giáo viên, ngày công bố, mức độ tiếp thu, kỹ năng đạt được, nhận xét, nội dung cần cải thiện và hướng dẫn luyện tập.
4. **Quản trị viên (Admin):**
   - Thẻ **Giám sát đánh giá sau buổi học (Chỉ xem)** (`AdminClassEvaluationsCard.tsx`) trong `AdminClassDetailPage.tsx`: hiển thị tỷ lệ hoàn thành, số lượt đã công bố/còn thiếu và số buổi quá hạn 24 giờ qua `/api/admin/classes/:classId/evaluations/summary`.

## 2. Kết quả biên dịch & xác minh trên Chrome thật
- `npm run lint`: **0 errors**, **0 warnings** ở toàn bộ file Prompt 08 (11 cảnh báo tổng thể đều là pre-existing).
- `npx tsc -b && npm run build`: **PASS** (0 errors, 3,541 modules).
- Chrome Full-Stack E2E (`tests/sessionEvaluations.browser.test.js`): **2/2 PASS** — xác minh trực tiếp toàn bộ luồng Giáo viên (chứng cứ -> lưu nháp -> công bố -> sửa kèm lý do & lịch sử) -> Học sinh -> Phụ huynh -> Thu hồi `FamilyLink`, và luồng cảnh báo quá hạn 24 giờ.
