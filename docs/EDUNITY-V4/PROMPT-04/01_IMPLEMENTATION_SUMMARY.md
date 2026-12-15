# 01. Tổng hợp triển khai Prompt 04

Ngày nghiệm thu nội bộ 11/12/2026 (Asia/Saigon). Nhánh `feature/teacher-admin`, commit nền `c50411a147c0145acd3c025d0c8d140bfcc53090`. Working tree có sẵn thay đổi từ Prompt 02–03 và các tài liệu QA. Phần triển khai này được chồng lên working tree đó, kể cả các route và giao diện chuyển lớp đã được chỉnh ở Prompt 03.

Học sinh cấp QR và mã số. Phụ huynh kiểm tra danh tính đã che rồi gửi yêu cầu. Học sinh quyết định có thiết lập liên kết hay không. Backend giới hạn tối đa hai phụ huynh được liên kết, xử lý trùng và đồng thời bằng transaction, giữ lịch sử và cắt quyền khi thu hồi. Cổng phụ huynh hiện tại có lịch sử giao dịch đã trả và đường dẫn đến hồ sơ hoàn tiền thuộc giao dịch đó.

## File thay đổi trong Prompt 04

- Backend, model và nghiệp vụ `FamilyInvite.js`, `FamilyLink.js`, `Payment.js`, `familyLinkService.js`, `paymentService.js`, `refundPortalService.js`, `studentService.js`, `rolePermissionService.js`, `auditService.js`.
- Backend, API và lịch xử lý `familyRoutes.js`, `paymentRoutes.js`, `paymentController.js`, `studentController.js`, `maintenanceJob.js`.
- Kiểm kê và migration `BackEnd/scripts/migrationPreflight.js`, `BackEnd/scripts/familyV4Preflight.js` (mới), `BackEnd/tests/schemaInventory.test.js`, `BackEnd/docs/schema-inventory-g0-02.md`.
- Frontend `StudentFamilyPage.tsx`, `ParentJoinFamilyModal.tsx` (mới), `ParentChildrenPage.tsx`, `ParentPaymentsPage.tsx`, `ParentPortal.tsx`, `AdminFamilyPage.tsx`, `familyApi.ts`, `StudentPaymentHistoryPage.tsx`, `StudentLayout.tsx`, `notificationRoute.ts`, `apiErrorMap.ts`.
- Kiểm thử `BackEnd/tests/familyLinkV4.test.js`, `BackEnd/tests/familyLinkV4.browser.test.js` (mới), `FrontEnd/e2e/payment-finance.spec.ts` (fixture bật V4 cho ca lịch sử học phí).
- Đặc tả `08_DATABASE_DESIGN.md`, `09_API_CONTRACT.md`, `12_MIGRATION_COMPATIBILITY.md`, cùng bộ báo cáo `PROMPT-04/` và ZIP nghiệm thu.

Trạng thái kiểm thử và danh sách tồn đọng nằm trong [08. Kết quả kiểm thử](08_TEST_RESULTS.md). Trạng thái Git cuối là working tree có thay đổi trên cùng nhánh và commit nền. Không có commit, push, chuyển nhánh hoặc thay đổi `.env` trong Prompt 04.
