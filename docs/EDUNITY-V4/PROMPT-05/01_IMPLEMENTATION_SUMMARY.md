# 01. Tổng hợp triển khai Prompt 05

Ngày 11/12/2026 theo Asia/Saigon. Nhánh `feature/teacher-admin`, nền `c50411a147c0145acd3c025d0c8d140bfcc53090`. Working tree đã chứa thay đổi của Prompt 02–04 và các báo cáo trước. Các thay đổi Prompt 05 được áp dụng trên trạng thái đó.

Đề cương công khai đọc snapshot của lớp. Admin tiếp tục dùng trang khóa học để quản lý phiên bản, chuyên đề và kỹ năng, và có thể gắn phiên bản đã công bố cho lớp cũ còn thiếu. Giáo viên mở chi tiết buổi học để soạn nháp, gắn chuyên đề và công bố cùng tài liệu. Học sinh xem nội dung đã công bố. Phụ huynh xem đề cương, buổi học, nội dung và chuyên cần qua tiến độ của con.

## Phân công thực hiện (Codex & Antigravity)

- **Phần Codex đã triển khai trước khi chạm giới hạn:**
  - Backend model: `CurriculumUnit.js`, `Subject.js`, `Session.js`.
  - Backend service, controller và route: `classLearningService.js`, `learningAccess.js` (mới), `syllabusService.js`, `courseCatalogService.js`, `sessionService.js`, `sessionIncidentService.js`, `studentService.js`, `familyLinkService.js`, `rolePermissionService.js`, `courseCatalogController.js`, `teachingController.js`, `courseCatalogRoutes.js`, `teachingRoutes.js`.
  - Preflight, kiểm kê và test mới: `BackEnd/scripts/migrationPreflight.js`, `BackEnd/tests/schemaInventory.test.js`, `BackEnd/tests/helpers/db.js`, `BackEnd/docs/schema-inventory-g0-02.md`, `BackEnd/tests/classLearning.test.js`, `BackEnd/tests/classLearning.browser.test.js`.
  - Frontend học tập & tích hợp: `FrontEnd/src/features/learning/{learningApi.ts, CurriculumPanel.tsx, SessionLearningPanel.tsx, AdminSyllabusPanel.tsx}`, tích hợp vào `ClassCurriculumTab.tsx`, `SessionMaterials.tsx`, `StudentClassSessionsPage.tsx`, `SessionDetailModal.tsx`, `TeacherClassDetailPage.tsx`, `ParentChildrenPage.tsx`, `AdminClassDetailPage.tsx`, `AdminCoursesPage.tsx` và `session.service.ts`.
  - Đối chiếu mốc tuyển sinh và tài liệu nền: `classEnrollmentWindow.ts`, `classAdapters.ts`, `classDiscovery.ts`, `FrontEnd/e2e/class-enrollment-window.spec.ts`, `docs/EDUNITY-V4/08_DATABASE_DESIGN.md`, `docs/EDUNITY-V4/09_API_CONTRACT.md`, và các tài liệu nháp `01`–`07`, `09`, `10` trong `docs/EDUNITY-V4/PROMPT-05/`.
- **Phần Antigravity tiếp quản, hoàn thiện và nghiệm thu:**
  - Rà soát toàn bộ diff, kiểm tra tuân thủ kiến trúc V4, đối chiếu `docs/audits/chau-remove-lms/`, dọn tệp tạm không thuộc sản phẩm (`FrontEnd/.playwright-p05.config.ts`, thư mục `FrontEnd/test-results/`).
  - Chạy bộ hồi quy Jest toàn Backend (phát hiện lỗi hồi quy ở `BackEnd/tests/courseLifecycleCur12.test.js` ca `CUR-12.4` và `CUR-12.8` do mock `User.findById` rơi về `STUDENT` và mock `SyllabusVersion` mang trạng thái `DRAFT` trái với `learningAccess.isClassTeacher` và `readClassSnapshot` mới).
  - Sửa đúng fixture mock trong `BackEnd/tests/courseLifecycleCur12.test.js` không làm yếu assertion hay nới lỏng bảo mật, chạy lại toàn bộ 117 suite Jest (`114 passed, 0 failed, 3 pending browser suites`), chạy riêng toàn bộ 4 suite trình duyệt Chrome thật (`4/4 suite, 8/8 tests PASS`), kiểm chứng CLI `migrationPreflight.js --learning-dry-run`, `FrontEnd` lint/typecheck/build và Playwright E2E.
  - Hoàn thiện `08_TEST_RESULTS.md`, `evidence/FULL_STACK_VALIDATION.md`, cập nhật bản tổng hợp này và đóng gói `EDUNITY_V4_PROMPT_05_REPORT.zip`.

## File thay đổi chính thuộc Prompt 05

- Backend: `CurriculumUnit.js`, `Subject.js`, `Session.js`, `classLearningService.js`, `learningAccess.js`, `syllabusService.js`, `courseCatalogService.js`, `sessionService.js`, `sessionIncidentService.js`, `studentService.js`, `familyLinkService.js`, `rolePermissionService.js`, `courseCatalogController.js`, `teachingController.js`, `courseCatalogRoutes.js`, `teachingRoutes.js`.
- Kiểm kê & Test Backend: `BackEnd/scripts/migrationPreflight.js`, `BackEnd/tests/schemaInventory.test.js`, `BackEnd/tests/helpers/db.js`, `BackEnd/docs/schema-inventory-g0-02.md`, `BackEnd/tests/classLearning.test.js`, `BackEnd/tests/classLearning.browser.test.js`, `BackEnd/tests/courseLifecycleCur12.test.js`.
- Frontend: `FrontEnd/src/features/learning/*`, `ClassCurriculumTab.tsx`, `SessionMaterials.tsx`, `StudentClassSessionsPage.tsx`, `SessionDetailModal.tsx`, `TeacherClassDetailPage.tsx`, `ParentChildrenPage.tsx`, `AdminClassDetailPage.tsx`, `AdminCoursesPage.tsx`, `session.service.ts`, `classEnrollmentWindow.ts`, `classAdapters.ts`, `classDiscovery.ts`, `FrontEnd/e2e/class-enrollment-window.spec.ts`.
- Tài liệu: `08_DATABASE_DESIGN.md`, `09_API_CONTRACT.md`, bộ báo cáo `docs/EDUNITY-V4/PROMPT-05/` và `EDUNITY_V4_PROMPT_05_REPORT.zip`.

Chỉ dùng database và browser fixture cô lập khi xác minh. Nhánh, commit nền và `.env` giữ nguyên; không có commit hay push Git trong Prompt 05. Xem chi tiết tại [kết quả kiểm thử](08_TEST_RESULTS.md).
