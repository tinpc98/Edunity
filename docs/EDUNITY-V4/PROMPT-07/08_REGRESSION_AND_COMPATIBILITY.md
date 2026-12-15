# 08. HỒI QUY VÀ TƯƠNG THÍCH HỆ THỐNG

## 1. Bảo toàn các phân hệ hiện có (Prompt 02 – Prompt 06 & Core)
- **Tài chính, PayOS, hoàn tiền, doanh thu giáo viên, học bổng:** Không chỉnh sửa bất kỳ model/service tài chính nào, không tự kích hoạt `financialSettlementJob`. Toàn bộ bộ test tài chính, đối soát, hoàn tiền, chuyển lớp 48h đều **PASS** trong lần chạy Full Backend Jest (116/116 suite active PASS, 0 FAIL).
- **Liên kết gia đình (Prompt 04):** Tận dụng nguyên vẹn `FamilyLink` + `assertLinkedChild` + `notifyLinkedParents`. Thu hồi `FamilyLink` lập tức chấm dứt quyền xem kết quả kiểm tra của phụ huynh ở request tiếp theo (`404`), đã xác minh ở cả API test và Chrome E2E.
- **Đề cương & Nội dung buổi học (Prompt 05):** `classLearningService.getCurriculumOverview` bổ sung `assessmentsCount` an toàn theo buổi học; đổi lịch/học bù (`sessionIncidentService`) và `replanSessions` (`sessionService`) bảo toàn đề kiểm tra và bài làm.
- **Bài tập về nhà & Chấm điểm (Prompt 06):** Tái sử dụng `GradeHistory` (`entityType: "ASSESSMENT_ATTEMPT"`) và `normalizeScore10`. Đã nâng cấp `assignmentService.getPublishedAssignmentScores` để không làm mất điểm khi giáo viên lưu trữ bài tập (`ARCHIVED`), kèm kiểm thử hồi quy `assignments.test.js` + `assignments.browser.test.js` PASS.
- **Phân quyền route (`authorization.test.js`):** Tuân thủ nghiêm tách `/api/teacher/*` (chỉ `TEACHER`) và `/api/admin/*` (chỉ `ADMIN`), toàn bộ `authorization.test.js` PASS.

## 2. Tương thích dữ liệu & Migration
- 3 collection mới (`assessments`, `assessmentquestions`, `assessmentattempts`) không làm thay đổi schema hay xóa dữ liệu của các collection cũ.
- `migrationPreflight.js` (42 unique index specs) + `--assessment-dry-run` đã chạy sạch trên `MongoMemoryReplSet` cô lập, không đụng chạm database vận hành.
- Lớp `isDemo: true` được tách riêng khỏi thống kê tổng hợp `getPublishedAssessmentScores` và danh sách kiểm tra tổng hợp của học sinh/phụ huynh.
