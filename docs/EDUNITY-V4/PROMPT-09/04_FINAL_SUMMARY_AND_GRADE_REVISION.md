# 04. TỔNG KẾT KHÓA HỌC VÀ CƠ CHẾ CHỈNH SỬA ĐIỂM 7 NGÀY (`OD-08`)

## 1. Điều kiện và quy trình tổng kết cuối khóa (`reviewType: "FINAL_SUMMARY"`)
- **Checklist trước khi tổng kết (`finalizationChecklist`):**
  - Chặn công bố tổng kết chính thức (`409 SCORE_NOT_READY_TO_FINALIZE`) nếu còn bất kỳ bài tập/kiểm tra nào đang chờ chấm (`SUBMITTED`/`PENDING_MANUAL_GRADE`) hoặc đã chấm nhưng chưa công bố (`GRADED_DRAFT`/`GRADED`), hoặc còn đánh giá buổi học gắn cờ `needsReview`.
  - Những bài vắng/chưa nộp được xử lý minh bạch theo chính sách `EXCLUDE_WITH_FLAG` (không ép học sinh phải đạt đủ mọi bài mới được tổng kết).
- **Snapshot theo phiên bản:** Khi công bố `FINAL_SUMMARY`, `metricsSnapshot` lưu điểm thành phần, trọng số, chuyên cần và danh sách nguồn. Khi giáo viên sửa điểm và tổng kết đủ điều kiện, hệ thống đồng bộ sang phiên bản `REVISED`, giữ snapshot đã công bố trước đó trong `revisionHistory`, ghi lý do vào `GradeHistory` và gửi thông báo. Đổi trọng số hoặc sửa điểm khi tổng kết chưa đủ điều kiện giữ bản công bố và gắn cờ `needsUpdate`.
- **Tổng kết hàng loạt (`POST /api/teacher/classes/:classId/gradebook/finalize-bulk`):** Chỉ công bố những học sinh đủ điều kiện; trả về danh sách `skipped` với lý do cụ thể cho các học sinh chưa đủ điều kiện.
- **Không gắn với giải ngân doanh thu:** Tổng kết học tập hoàn toàn độc lập với `TeacherEarning` và `financialSettlementJob`.

## 2. Cơ chế cửa sổ chỉnh sửa 7 ngày và mở khóa của Admin (`OD-08`)
- Lần công bố `FINAL_SUMMARY` đầu tiên trong lớp ghi cố định `GradebookConfig.firstFinalizedAt` (không bao giờ tự gia hạn thêm 7 ngày khi sửa lại).
- **Kiểm soát tập trung tại Backend (`assertGradeEditAllowed`):** Được gọi bắt buộc trong:
  1. `assignmentService.gradeSubmission` và `bulkPublishGrades`
  2. `assessmentService.gradeAttempt` và `bulkPublishResults`
  3. `gradebookService.updateGradebookConfig` (đổi trọng số)
  4. `gradebookService.createOrUpdateProgressReview` & `bulkFinalizeClass` (chỉnh sửa tổng kết)
- Sau 7 ngày kể từ `firstFinalizedAt`, mọi thao tác sửa điểm/trọng số đều bị chặn với `409 GRADE_EDIT_WINDOW_EXPIRED`.
- **Admin mở quyền tạm thời (`POST /api/admin/learning/classes/:classId/gradebook-unlock`):** Admin chỉ cấp `editUnlockUntil` (1–168 giờ) kèm lý do bắt buộc, ghi cả `AuditLog` (`GRADEBOOK_EDIT_UNLOCKED`) lẫn `GradeHistory` (`ADMIN_EDIT_UNLOCKED`) và gửi thông báo cho giáo viên. Admin **không bao giờ trực tiếp sửa điểm thay giáo viên**.
