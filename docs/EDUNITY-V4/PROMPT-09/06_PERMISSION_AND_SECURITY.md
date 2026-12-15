# 06. PHÂN QUYỀN, BẢO MẬT VÀ CHỐNG FORMULA INJECTION

## 1. Phân quyền theo vai trò & tách tuyến
- **Tách rạch ròi `/api/teacher/*` và `/api/admin/*`:** Giữ trọn bất biến của `authorization.test.js`. Admin gọi `/api/teacher/*` nhận `403`. Admin chỉ xem bảng điểm/lịch sử/xuất Excel qua `/api/admin/*` và mở quyền sửa điểm tạm thời (`POST /api/admin/learning/classes/:classId/gradebook-unlock`), không có API sửa điểm trực tiếp.
- **TEACHER:** Tuyến bảng điểm kiểm tra `teacher.gradebook` và quyền sở hữu lớp. Thao tác ghi yêu cầu thêm `getVerifiedTeacher`. Giáo viên lớp khác nhận `403`.
- **STUDENT:** Kiểm tra `student.learning` + `authorizeLearning`. Học sinh chỉ xem điểm đã công bố của chính mình (`studentIdFilter: req.user.id`), không bao giờ xem được bảng điểm của học sinh khác hay điểm nháp. Học sinh ngoài lớp nhận `403`.
- **PARENT:** Kiểm tra `parent.children`, `parent.learning`, `assertLinkedChild` và kiểm tra ghi danh hợp lệ tại lớp (`ACTIVE_ENROLLMENT`, loại trừ lớp `isDemo`). Thu hồi `FamilyLink` lập tức chặn ở request tiếp theo (`404` chống IDOR).
- **PUBLIC / VERIFIER:** Request thiếu/sai token nhận `401`.
- **Cache-Control:** Tất cả route đặt `Cache-Control: private, no-store`.

## 2. Chống Spreadsheet Formula Injection khi xuất Excel (`.xlsx`)
- `BackEnd/src/utils/xlsxBuilder.js` áp dụng `sanitizeSpreadsheetCell` cho mọi ô dữ liệu chuỗi: tự động thêm dấu nháy đơn `'` trước mọi giá trị bắt đầu bằng `=`, `+`, `-`, `@`, `\t`, `\r` (ví dụ `=SUM(A1:A2)` -> `'=SUM(A1:A2)`), đã kiểm thử tự động trong `tests/gradebook.test.js`.
