# 06. PHÂN QUYỀN VÀ BẢO MẬT

## 1. Phân tách tuyến và kiểm tra quyền trên từng request
- **Tách route `/api/teacher/*` và `/api/admin/*`:** Giữ nguyên bất biến của `authorization.test.js`. Mọi endpoint `/api/teacher/*` chỉ chấp nhận `requireRole("TEACHER")`; Admin gọi `/api/teacher/*` nhận `403`. Admin chỉ giám sát qua `/api/admin/*` và không có bất kỳ endpoint viết/sửa nhận xét thay giáo viên nào.
- **TEACHER:** Xác minh giáo viên đã được xác minh (`getVerifiedTeacher`) và đúng chủ sở hữu lớp (`isClassTeacher({ id: teacherId, role: "TEACHER" }, cls)`). Giáo viên lớp khác nhận `403`. Kiểm tra `studentId` nằm trong roster thực tế của buổi học (`400 STUDENT_NOT_IN_SESSION`).
- **STUDENT:** Kiểm tra `student.learning` và quyền học tập lớp (`authorizeLearning`). Học sinh ngoài lớp nhận `403`. Chỉ trả nhận xét `PUBLISHED` hoặc `NOT_EVALUATED_ABSENT` của chính `req.user.id`.
- **PARENT:** Kiểm tra đồng thời `parent.children`, `parent.learning` và `assertLinkedChild(parentId, studentId)` ở mọi request (không yêu cầu `financialVerified`). Khi `FamilyLink` bị thu hồi (`REMOVED`), request tiếp theo bị chặn ngay với `404` (chống IDOR).
- **PUBLIC / VERIFIER:** Không có route công khai; request thiếu/sai token nhận `401`.
- **Cache-Control:** Toàn bộ endpoint đặt `Cache-Control: private, no-store`.

## 2. Bảo vệ bản nháp & tính toàn vẹn dữ liệu
- Tuyệt đối không trả bản `DRAFT`, `draftRevision` hay điểm nháp bài tập/kiểm tra xuống cho Học sinh hoặc Phụ huynh.
- Khi chỉnh sửa đánh giá đã công bố dưới dạng `SAVE_DRAFT`, bản công bố trước đó vẫn được giữ nguyên cho Học sinh/Phụ huynh cho tới khi giáo viên bấm công bố lại.
- Hỗ trợ khóa đồng thời lạc quan (`version` -> `409 EVALUATION_VERSION_CONFLICT`) và unique index `{ sessionId: 1, studentId: 1 }` chống tạo đánh giá trùng.
