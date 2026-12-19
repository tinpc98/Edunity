# Bàn giao FIX-SCH-02

Ngày 15/12/2026 · Nhánh feature/teacher-admin

## A. Trạng thái khi tiếp quản

Working tree có 44 file đã sửa, 4 file mới chưa theo dõi và vùng staged trống. Antigravity đã có helper ngân sách, đề cử theo đơn vị, cơ chế kích hoạt, đối soát DONATION, hồ sơ hoàn tiền khách vãng lai, helper trả quyền lợi học bổng và quyền xem công văn theo đơn vị. Phần FIX-SCH-01 có các thay đổi chặn STAFF, tự ứng tuyển và luồng V3 cũ.

Lượt kiểm thử đầu xác nhận hai tình huống cạnh tranh khi phân bổ và đề cử, cùng quyền xem công văn của MANAGER kế nhiệm. Hai ca chưa chạy đúng vì fixture dùng mã lý do ngoài enum và đăng ký cùng học sinh vào cùng lớp hai lần. Rà soát phát hiện thêm bước duyệt công văn tự đánh dấu xác minh tài khoản, luồng kích hoạt chưa có trang, chuyển lớp V4 dùng điều kiện phạm vi riêng và khoản thu chưa nhập quỹ có thể bị tính vào nghĩa vụ hoàn của chiến dịch.

## B. Các hạng mục đã xử lý

| Hạng mục | Ban đầu | Phần Codex bổ sung | Trạng thái cuối |
| --- | --- | --- | --- |
| A · Ngân sách | PARTIAL | Sửa trừ lặp khoản hoàn đã duyệt khi đối soát quỹ. Kiểm tra số suất thực, số suất đã cam kết, phiên bản quota và khóa sau khi có đợt cấp hoặc học bổng. | DONE |
| B · Đề cử | PARTIAL | Khóa bằng phiên bản chiến dịch khi thêm hồ sơ. Đồng nhất cách đếm, kiểm tra tổ chức, chống trùng và giới hạn thông tin trả về khi trùng. | DONE |
| C · Tài khoản | FAILED | Tách xác nhận hồ sơ khỏi quyền sở hữu tài khoản. Thêm trang kích hoạt, danh sách chờ xác nhận dành cho học sinh và ràng buộc liên kết kích hoạt với tài khoản được tạo cho chính đề cử. | DONE |
| D · PayOS | PARTIAL | Đối chiếu đúng biên nhận, ghi bút toán một lần, cập nhật quỹ và số suất, lưu audit trong transaction. | DONE |
| E · Hoàn tiền khách vãng lai | FAILED | Phân biệt khoản đã vào quỹ với khoản thu chưa hạch toán. Bổ sung xác minh lại tài khoản nguồn và theo dõi tới khi chứng từ hoàn tiền được xác minh độc lập. | DONE |
| F · Quyền lợi học bổng | FAILED | Theo dõi số tiền đã dùng theo từng học bổng. Hoàn trả nguyên tử, giữ trạng thái hết hạn và nhất quán giữa các luồng thanh toán, hủy đăng ký và hoàn tiền. | DONE |
| G · Công văn | PARTIAL | Giới hạn quyền truy cập theo đơn vị sở hữu công văn. Giữ quyền đọc file tải lên bởi MANAGER tiền nhiệm và kiểm soát ngoại lệ dành cho bản nháp. | DONE |
| H · Phạm vi sử dụng | PARTIAL | Dùng cùng điều kiện ở thanh toán và chuyển lớp V4. Giữ cách áp dụng phạm vi của học bổng LEGACY_DIRECT. | DONE |

## C. Kết quả Review 16

- **BUG-SCH-P0-02** · Quota theo quỹ thực, chốt sau gây quỹ, có audit và khóa giao dịch.
- **BUG-SCH-P0-03** · Hai yêu cầu tranh một suất được tuần tự hóa. CSV trả lỗi trùng hoặc vượt quota theo từng dòng.
- **BUG-SCH-P0-05** · Email và hồ sơ cũ chỉ dùng để xác định trường hợp phải xác minh. Tài khoản hiện hữu do học sinh đăng nhập xác nhận. Tài khoản mới chỉ đủ điều kiện xét cấp sau khi kích hoạt.
- **BUG-SCH-P0-06** · Admin và PayOS dùng cùng bản ghi đóng góp và bút toán. Một khoản chuyển riêng đến sau khi đóng góp đã ghi sổ được chuyển đối soát.
- **BUG-SCH-P1-01** · Nhả khoản giữ chỗ và trả quyền lợi đã dùng cập nhật các số dư riêng. Chuyển lớp V4 giữ lần sử dụng và bút toán gốc.
- **BUG-SCH-P1-06** · Việc cấp URL ký dựa trên MANAGER đang hoạt động và phạm vi sở hữu công văn. URL của file tư được cấp qua luồng kiểm tra quyền hiện có.

## D. Công thức và cơ chế

- Quỹ ròng đủ điều kiện bằng max(0, fundedAmount − refundedAmount − hoàn đã duyệt đang xử lý).
- Quỹ còn phân bổ bằng max(0, quỹ ròng đủ điều kiện − allocatedAmount). Phần usedAmount đã nằm trong allocatedAmount. Tiền chờ PayOS và hồ sơ mới chờ duyệt hoàn được theo dõi riêng.
- Số suất theo quỹ bằng floor(quỹ ròng đủ điều kiện / giá trị mỗi suất), giới hạn theo expectedSlots khi chiến dịch không cho mở rộng. Quota còn phải nằm trong giới hạn chính thức và số suất chưa cam kết. Với 23 triệu đồng và 1,5 triệu đồng mỗi suất, tối đa 15 suất, dư 500.000 đồng.
- Admin có thể rà soát xung đột tài khoản qua API xác minh. Khi Admin chỉ định tài khoản hiện hữu, chủ tài khoản vẫn phải đăng nhập xác nhận. MANAGER chỉ phát hành được liên kết một lần cho tài khoản mới do chính đề cử tạo.
- Hồ sơ hoàn tiền khách vãng lai có thể đi qua kiểm tra chứng cứ và phê duyệt mà không cần recipientUserId. refundedAmount chỉ tăng khi xác minh hoàn tất một khoản đã hạch toán vào chiến dịch. Hồ sơ đã duyệt chờ chuyển khoản được tính vào nghĩa vụ đang xử lý.
- Khi học bổng hết hạn, khoản quyền lợi hoàn trả trở về quỹ khả dụng. ScholarshipUsage giữ dấu hoàn trả, cùng bút toán gốc để tra soát.

## E. Danh sách file

### Có thay đổi khi tiếp quản, Codex tiếp tục sửa (21)

- `BackEnd/src/controllers/fileController.js`
- `BackEnd/src/controllers/scholarshipNominationController.js`
- `BackEnd/src/models/User.js`
- `BackEnd/src/routes/scholarshipNominationRoutes.js`
- `BackEnd/src/services/campaignService.js`
- `BackEnd/src/services/financeService.js`
- `BackEnd/src/services/refundService.js`
- `BackEnd/src/services/scholarshipAwardService.js`
- `BackEnd/src/services/scholarshipNominationService.js`
- `BackEnd/src/services/scholarshipPaymentService.js`
- `BackEnd/src/services/settlementService.js`
- `BackEnd/src/services/verificationBatchService.js`
- `BackEnd/src/services/verificationOrganizationService.js`
- `BackEnd/tests/scholarshipNomination.test.js`
- `FrontEnd/src/app/router.tsx`
- `FrontEnd/src/features/student/scholarships/StudentScholarshipsPage.tsx`
- `FrontEnd/src/features/verifier/VerifierNominationsPage.tsx`
- `FrontEnd/src/services/scholarshipNomination.service.ts`
- `BackEnd/src/services/campaignBudgetService.js`
- `BackEnd/src/services/scholarshipBalanceService.js`
- `BackEnd/tests/fixSch02BudgetSecurityFinance.test.js`

### Có thay đổi khi tiếp quản (27)

- `BackEnd/src/controllers/verificationOrganizationController.js`
- `BackEnd/src/middlewares/verifierOrgMiddleware.js`
- `BackEnd/src/models/RefundCase.js`
- `BackEnd/src/models/ScholarshipApplication.js`
- `BackEnd/src/models/VerificationOrganizationMember.js`
- `BackEnd/src/routes/scholarshipRoutes.js`
- `BackEnd/src/routes/verificationAssignmentRoutes.js`
- `BackEnd/src/routes/verificationOrganizationRoutes.js`
- `BackEnd/src/services/aiChatKnowledge.js`
- `BackEnd/src/services/dossierVerificationService.js`
- `BackEnd/src/services/paperDossierService.js`
- `BackEnd/src/services/refundSourceAccount.js`
- `BackEnd/src/services/reservationService.js`
- `BackEnd/src/services/scholarshipExpiryService.js`
- `BackEnd/src/services/scholarshipService.js`
- `BackEnd/src/services/verificationAssignmentService.js`
- `FrontEnd/src/components/layout/Header.tsx`
- `FrontEnd/src/components/layout/StudentLayout.tsx`
- `FrontEnd/src/components/layout/VerifierLayout.tsx`
- `FrontEnd/src/components/layout/admin/AdminSidebar.tsx`
- `FrontEnd/src/features/admin/home/components/ScholarshipOverview.tsx`
- `FrontEnd/src/features/admin/verificationOrganizations/VerificationOrganizationDetailPage.tsx`
- `FrontEnd/src/features/admin/verificationOrganizations/VerificationOrganizationsPage.tsx`
- `FrontEnd/src/features/home/components/ScholarshipSection.tsx`
- `FrontEnd/src/features/sponsor/contributions/SponsorContributionsPage.tsx`
- `FrontEnd/src/services/verificationOrganization.service.ts`
- `BackEnd/tests/fixSch01StaffAndSelfApply.test.js`

### Codex sửa thêm (16)

- `BackEnd/src/models/Scholarship.js`
- `BackEnd/src/services/enrollmentTransferService.js`
- `BackEnd/src/services/financialDispatchService.js`
- `BackEnd/src/services/refundPortalService.js`
- `BackEnd/src/services/studentTuitionRefundService.js`
- `BackEnd/tests/campaignTimelineRules.test.js`
- `BackEnd/tests/campaignTransparencyWorkflow.test.js`
- `BackEnd/tests/classEnrollmentPolicy.test.js`
- `BackEnd/tests/scholarshipAwardAndDisbursementWorkflow.test.js`
- `BackEnd/tests/scholarshipAwardConcurrencyAndHardening.test.js`
- `BackEnd/tests/v4EnrollmentTransferRefund.test.js`
- `BackEnd/tests/verificationOrganization.test.js`
- `FrontEnd/src/features/admin/campaigns/components/NominationQuotaSection.tsx`
- `FrontEnd/src/features/admin/finance/AdminRefundsPage.tsx`
- `FrontEnd/src/features/auth/PasswordRecoveryPage.tsx`
- `docs/FIX-SCH-02-HANDOVER.md`

## F. Kiểm thử

Phạm vi gồm FIX-SCH-01/02, quota, đề cử, tài khoản, công văn, gây quỹ công khai, privacy, timeline, công bố, luồng cấp học bổng hiện hữu, đối soát, refund, lớp V4 và quyết toán giáo viên. Dùng MongoMemoryReplSet trên loopback với thư mục dữ liệu cô lập. Lượt đầu bị chặn tại thư mục tạm mặc định trên Windows. Các lượt sau dùng thư mục trong workspace.

Lint frontend trả mã 0 với 19 cảnh báo. Lệnh npm run build chạy qua TypeScript và Vite production.

**Lượt chạy gộp cuối cùng: 17/17 suite, 377 PASS, 0 FAIL.** Lượt gộp trước bị lỗi ghi tạm thời khi MongoDB thay đổi catalog. Luồng khóa ngân sách và ghi kết quả cấp hiện dùng retry transaction; các suite được chạy lại chung.

| Suite | PASS | FAIL |
| --- | ---: | ---: |
| `adminReconciliationResolutionV3.test.js` | 10 | 0 |
| `adminRefundManagementV2.test.js` | 5 | 0 |
| `campaignTimelineRules.test.js` | 13 | 0 |
| `campaignTransparencyWorkflow.test.js` | 23 | 0 |
| `classEnrollmentPolicy.test.js` | 14 | 0 |
| `fixSch01StaffAndSelfApply.test.js` | 9 | 0 |
| `fixSch02BudgetSecurityFinance.test.js` | 12 | 0 |
| `publicDonationWorkflow.test.js` | 46 | 0 |
| `refundReconciliation.pr8.test.js` | 61 | 0 |
| `scholarshipAwardAndDisbursementWorkflow.test.js` | 25 | 0 |
| `scholarshipAwardConcurrencyAndHardening.test.js` | 13 | 0 |
| `scholarshipNomination.test.js` | 8 | 0 |
| `scholarshipPrivacy.test.js` | 9 | 0 |
| `teacherSettlement.pr7.test.js` | 60 | 0 |
| `tuitionReconciliationAdminRefund.test.js` | 6 | 0 |
| `v4EnrollmentTransferRefund.test.js` | 4 | 0 |
| `verificationOrganization.test.js` | 59 | 0 |

Các ca cạnh tranh đã xác nhận hai Admin phân bổ cùng phiên bản, hai yêu cầu đề cử tranh suất cuối, duyệt PayOS lặp, xử lý PayOS song song với Admin và chuyển lớp V4 không tạo bút toán trùng.

## G. Giới hạn xác minh

- Kiểm thử gồm fixture 28 hồ sơ cũ thiếu nguồn đề cử. Số lượng hồ sơ, 3 tài khoản STAFF và 1 học bổng nêu trong bàn giao chưa được đối chiếu trực tiếp trên cơ sở dữ liệu vận hành.
- Học sinh mới nhận liên kết một lần qua nhà trường. Đường dẫn kích hoạt và xác nhận đã được nối với API. Trải nghiệm giao nhận liên kết cần kiểm tra tay bằng tài khoản thử nghiệm.
- Hồ sơ nháp cần sửa định danh có thể được xóa và lập lại. Hồ sơ đã gửi cần Admin xử lý xác minh.
- Giao diện xem công văn thuộc FIX-SCH-03. Quy trình chốt và cấp đồng loạt chính thức, cùng thiết lập benefitScope khi phát hành, thuộc FIX-SCH-05. Việc kiểm thử bao phủ các đường dẫn đã có.
