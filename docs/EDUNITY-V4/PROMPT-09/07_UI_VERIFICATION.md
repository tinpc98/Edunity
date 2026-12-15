# 07. XÁC MINH GIAO DIỆN (UI/UX JADE)

## 1. Các giao diện đã triển khai (Jade UI, 100% tiếng Việt, không lộ enum)
1. **Giáo viên (`TeacherGradebookTab.tsx` — tab *Bảng điểm* trong `TeacherClassDetailPage.tsx`):**
   - **Bảng điểm chi tiết:** Bảng cuộn ngang cố định cột tên học viên (`fixed: "left"`), lọc theo tên/email và trạng thái tổng kết, hiển thị từng cột bài tập/kiểm tra (thang 10), điểm TB Bài tập, TB Kiểm tra, Điểm tổng hợp (phân biệt Tạm tính vs Đã tổng kết), tỷ lệ hoàn thành & chuyên cần, nút **Xuất Excel (.xlsx)**, và bấm ô điểm để xem nguồn điểm/lịch sử mà không cho nhập điểm đè mất đồng bộ.
   - **Cấu hình trọng số:** Chỉnh trọng số Bài tập / Kiểm tra (tự kiểm tra tổng = 100%, Chuyên cần 0%), chọn chính sách bài thiếu, nhập lý do bắt buộc, hiển thị cảnh báo hết hạn 7 ngày sửa điểm nếu áp dụng.
   - **Nhận xét định kỳ & Tổng kết:** Modal tạo/lưu nháp/công bố kèm checklist điều kiện tổng kết và lý do chỉnh sửa khi cập nhật bản đã công bố.
   - **Lịch sử điểm & trọng số:** Bảng kiểm toán từ `GradeHistory`.
2. **Học sinh (`StudentClassGradebookCard.tsx` trong `StudentClassSessionsPage.tsx`):**
   - Hiển thị kết quả cá nhân, phân biệt rõ *Kết quả tạm tính* và *Kết quả chính thức*, trọng số, điểm từng bài, chuyên cần, nhận xét định kỳ và tổng kết khóa học đã công bố.
3. **Phụ huynh (`ParentClassGradebookCard.tsx` theo từng lớp trong `ParentChildProgressPage`):**
   - Hiển thị bảng điểm cá nhân, trọng số, chuyên cần và nhận xét tổng kết đã công bố của đúng con mình.
4. **Admin (`AdminClassGradebookCard.tsx` trong `AdminClassDetailPage.tsx`):**
   - Giám sát tỷ lệ tổng kết, xuất Excel chỉ xem, và modal **Mở quyền sửa điểm** có thời hạn + lý do bắt buộc (không trực tiếp sửa điểm).

## 2. Xác minh biên dịch & trên Chrome thật
- `npm run lint`: **0 errors**, **0 warnings** ở file Prompt 09 (11 cảnh báo pre-existing).
- `npx tsc -b && npm run build`: **PASS** (0 errors, 3,546 modules).
- Chrome Full-Stack E2E (`tests/gradebook.browser.test.js`): **PASS** — Giáo viên xem bảng điểm `8.6/10` -> đổi trọng số `50/50` (`8.5/10`) -> công bố tổng kết -> xuất file `.xlsx` -> Học sinh & Phụ huynh xem kết quả chính thức.
