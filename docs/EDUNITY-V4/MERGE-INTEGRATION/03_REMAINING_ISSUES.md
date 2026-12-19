# Edunity V4 · Vấn đề còn mở và kiểm kê staging

Ngày kiểm tra 13/12/2026, giờ Việt Nam.

## Phạm vi nghiệm thu tiếp theo

1. Chạy toàn bộ Jest và Playwright trên một snapshot của mã hợp nhất sau khi xem xét các thay đổi còn ở working tree. Bao phủ các hành trình PayOS, LiveKit, điểm danh, lớp demo, xác minh giáo viên, dữ liệu lịch sử, quyền, thông báo và hồi quy đa thiết bị.
2. Kiểm tra staging riêng với dữ liệu mô phỏng tương đương vận hành. Đối soát thanh toán học phí bằng học bổng, hoàn tiền 48 giờ, rút tiền, webhook lặp, outbox và quỹ học bổng theo sổ giao dịch. Chạy preflight ở chế độ đọc trước khi lập kế hoạch migration. Migration áp dụng và giao dịch thực nằm ngoài lượt hợp nhất này.
3. Nếu nghiệm thu AI với provider thực, cấp cấu hình trên staging theo tài liệu tích hợp. Xác minh SSE qua proxy, giới hạn sử dụng, lỗi provider và ba nhóm job định kỳ theo từng cờ. Đợt merge hiện dùng sandbox và mock.
4. Frontend còn 11 cảnh báo lint. Bundle chính 4.033,68 kB, gzip 1.048,66 kB. Vite cũng báo import đồng thời theo hai cách của `auth.service`. Những mục này nên theo dõi trong hồi quy hiệu năng.

## Đề xuất xử lý file đã staged

Git liệt kê 438 đường dẫn staged sau khi đánh dấu resolved, gồm 124 đường dẫn đã sửa và 314 đường dẫn mới. Bốn tệp conflict nằm trong nhóm mã nguồn. Có 34 đường dẫn từng bị xóa trong working tree trước lượt sửa, gồm 19 đường dẫn chỉ bị xóa ở working tree và 15 đường dẫn đang thêm trong index nhưng vắng mặt ở working tree. Trạng thái này được giữ để chủ dự án đối chiếu.

| Nhóm | Số tệp | Đề xuất |
| --- | ---: | --- |
| Mã nguồn và script | 170 | Giữ cùng thay đổi triển khai tương ứng. |
| Test và fixture | 40 | Giữ để kiểm thử hành vi sau hợp nhất. |
| Thiết kế, chính sách và kiểm kê kỹ thuật | 54 | Giữ các tài liệu mô tả hợp đồng, dữ liệu, chính sách, phân quyền hoặc migration. |
| Báo cáo QA, nghiệm thu, bàn giao và dữ liệu minh chứng | 96 | Rà soát bản cần lưu trong Git. Ưu tiên kho nội bộ có kiểm soát truy cập cho log và kết quả thô. |
| ZIP báo cáo | 14 | Chuyển sang nơi lưu artefact có kiểm soát truy cập trước khi chuẩn bị commit. |
| Ảnh chụp và minh chứng giao diện | 64 | Lưu cùng artefact QA sau khi kiểm tra nội dung. |

### File cần rà soát dữ liệu trước khi chia sẻ

- Quét tên file trong index chưa thấy `.env`, private key hay đuôi dump DB. Quét văn bản staged trong `BackEnd/`, `FrontEnd/` và `docs/` theo mẫu private key, URI MongoDB có thông tin xác thực, token JWT và khóa Anthropic tìm thấy mẫu URI trong hai fixture `BackEnd/tests/academicSeedIdempotent.test.js` và `BackEnd/tests/seedScholarshipDemo.test.js`. Các chuỗi này được truyền vào hàm kiểm tra an toàn seed. Danh sách ghi tên fixture và bỏ qua giá trị chuỗi.
- Ưu tiên rà soát `EDUNITY_QA_REPORT/EDUNITY_TEST_CASE_RESULTS.xlsx`, các bản `demo_db_baseline_*.json`, dữ liệu Playwright và log trong `EDUNITY_QA_REPORT/evidence/`. Các file này là đầu ra QA. Kiểm tra tài khoản, mã mời, định danh và đường dẫn nội bộ trước khi lưu artefact.
- Kiểm kê theo tên chưa xác nhận được dữ liệu bên trong 14 ZIP và 64 ảnh. Các file này thuộc nhóm cần rà soát nội dung. Báo cáo hợp nhất chỉ liệt kê đường dẫn, không đính kèm ZIP, ảnh hoặc đầu ra QA staged.

### Danh sách theo đường dẫn

`M` là sửa tệp đã theo dõi và `A` là thêm tệp mới. Các dòng sau lấy từ staging ở cuối lượt hợp nhất.

<details>
<summary>Mã nguồn và script (170)</summary>

- `A` `BackEnd/scripts/familyV4Preflight.js`
- `M` `BackEnd/scripts/migrationPreflight.js`
- `A` `BackEnd/scripts/v4EnrollmentPreflight.js`
- `M` `BackEnd/src/app.js`
- `A` `BackEnd/src/controllers/assessmentController.js`
- `A` `BackEnd/src/controllers/assignmentController.js`
- `M` `BackEnd/src/controllers/courseCatalogController.js`
- `M` `BackEnd/src/controllers/enrollmentController.js`
- `M` `BackEnd/src/controllers/fileController.js`
- `A` `BackEnd/src/controllers/gradebookController.js`
- `M` `BackEnd/src/controllers/paymentController.js`
- `A` `BackEnd/src/controllers/sessionEvaluationController.js`
- `M` `BackEnd/src/controllers/studentController.js`
- `M` `BackEnd/src/controllers/teachingController.js`
- `A` `BackEnd/src/jobs/assessmentAutoSubmitJob.js`
- `M` `BackEnd/src/jobs/maintenanceJob.js`
- `A` `BackEnd/src/models/Assessment.js`
- `A` `BackEnd/src/models/AssessmentAttempt.js`
- `A` `BackEnd/src/models/AssessmentQuestion.js`
- `A` `BackEnd/src/models/Assignment.js`
- `A` `BackEnd/src/models/AssignmentSubmission.js`
- `M` `BackEnd/src/models/Class.js`
- `M` `BackEnd/src/models/CurriculumUnit.js`
- `M` `BackEnd/src/models/Enrollment.js`
- `A` `BackEnd/src/models/EnrollmentTransferRequest.js`
- `M` `BackEnd/src/models/FamilyInvite.js`
- `M` `BackEnd/src/models/FamilyLink.js`
- `A` `BackEnd/src/models/GradeHistory.js`
- `A` `BackEnd/src/models/GradebookConfig.js`
- `M` `BackEnd/src/models/Notification.js`
- `M` `BackEnd/src/models/Payment.js`
- `M` `BackEnd/src/models/ScholarshipUsage.js`
- `M` `BackEnd/src/models/Session.js`
- `A` `BackEnd/src/models/SessionEvaluation.js`
- `A` `BackEnd/src/models/StudentProgressReview.js`
- `M` `BackEnd/src/models/Subject.js`
- `M` `BackEnd/src/models/TeacherEarning.js`
- `M` `BackEnd/src/models/index.js`
- `A` `BackEnd/src/routes/assessmentRoutes.js`
- `A` `BackEnd/src/routes/assignmentRoutes.js`
- `M` `BackEnd/src/routes/courseCatalogRoutes.js`
- `M` `BackEnd/src/routes/enrollmentRoutes.js`
- `M` `BackEnd/src/routes/familyRoutes.js`
- `M` `BackEnd/src/routes/financeRoutes.js`
- `A` `BackEnd/src/routes/gradebookRoutes.js`
- `M` `BackEnd/src/routes/paymentRoutes.js`
- `A` `BackEnd/src/routes/sessionEvaluationRoutes.js`
- `M` `BackEnd/src/routes/teachingRoutes.js`
- `M` `BackEnd/src/server.js`
- `M` `BackEnd/src/services/adminClassService.js`
- `A` `BackEnd/src/services/assessmentService.js`
- `A` `BackEnd/src/services/assignmentService.js`
- `M` `BackEnd/src/services/attendanceCorrectionService.js`
- `M` `BackEnd/src/services/auditService.js`
- `M` `BackEnd/src/services/catalogService.js`
- `M` `BackEnd/src/services/classCreationGateService.js`
- `M` `BackEnd/src/services/classEnrollmentService.js`
- `A` `BackEnd/src/services/classLearningService.js`
- `M` `BackEnd/src/services/classRecommendationService.js`
- `M` `BackEnd/src/services/courseCatalogService.js`
- `M` `BackEnd/src/services/enrollmentService.js`
- `A` `BackEnd/src/services/enrollmentTransferService.js`
- `M` `BackEnd/src/services/familyLinkService.js`
- `M` `BackEnd/src/services/financeService.js`
- `M` `BackEnd/src/services/financialDispatchService.js`
- `A` `BackEnd/src/services/gradebookService.js`
- `A` `BackEnd/src/services/learningAccess.js`
- `A` `BackEnd/src/services/learningCostService.js`
- `A` `BackEnd/src/services/learningProgressService.js`
- `M` `BackEnd/src/services/notificationService.js`
- `M` `BackEnd/src/services/paymentService.js`
- `M` `BackEnd/src/services/refundPortalService.js`
- `M` `BackEnd/src/services/refundService.js`
- `M` `BackEnd/src/services/rolePermissionService.js`
- `M` `BackEnd/src/services/scholarshipPaymentService.js`
- `A` `BackEnd/src/services/sessionEvaluationService.js`
- `M` `BackEnd/src/services/sessionIncidentService.js`
- `M` `BackEnd/src/services/sessionService.js`
- `M` `BackEnd/src/services/settlementService.js`
- `M` `BackEnd/src/services/storageService.js`
- `M` `BackEnd/src/services/studentService.js`
- `M` `BackEnd/src/services/studentTuitionRefundService.js`
- `M` `BackEnd/src/services/syllabusService.js`
- `M` `BackEnd/src/services/teacherClassService.js`
- `A` `BackEnd/src/services/teachingOverviewService.js`
- `M` `BackEnd/src/utils/classEnrollmentPolicy.js`
- `A` `BackEnd/src/utils/xlsxBuilder.js`
- `M` `FrontEnd/src/api/classAdapters.ts`
- `M` `FrontEnd/src/api/communicationAdapters.ts`
- `M` `FrontEnd/src/api/enrollmentAdapters.ts`
- `M` `FrontEnd/src/api/paymentAdapters.ts`
- `M` `FrontEnd/src/app/router.tsx`
- `M` `FrontEnd/src/components/common/ClassEnrollmentPolicyCard.tsx`
- `M` `FrontEnd/src/components/common/SessionMaterials.tsx`
- `M` `FrontEnd/src/components/layout/StudentLayout.tsx`
- `M` `FrontEnd/src/features/admin/catalog/AdminCoursesPage.tsx`
- `M` `FrontEnd/src/features/admin/classes/AdminClassDetailPage.tsx`
- `M` `FrontEnd/src/features/admin/classes/AdminClassesPage.tsx`
- `M` `FrontEnd/src/features/admin/finance/AdminRefundsPage.tsx`
- `A` `FrontEnd/src/features/admin/finance/AdminTransferMonitoringPanel.tsx`
- `M` `FrontEnd/src/features/admin/home/AdminHomePage.tsx`
- `M` `FrontEnd/src/features/class/components/ClassCard.tsx`
- `M` `FrontEnd/src/features/class/components/ClassCurriculumTab.tsx`
- `M` `FrontEnd/src/features/class/components/ClassRegistrationCard.tsx`
- `M` `FrontEnd/src/features/family/AdminFamilyPage.tsx`
- `M` `FrontEnd/src/features/family/ParentChildrenPage.tsx`
- `A` `FrontEnd/src/features/family/ParentJoinFamilyModal.tsx`
- `M` `FrontEnd/src/features/family/ParentPaymentsPage.tsx`
- `M` `FrontEnd/src/features/family/ParentPortal.tsx`
- `M` `FrontEnd/src/features/family/StudentFamilyPage.tsx`
- `M` `FrontEnd/src/features/family/familyApi.ts`
- `A` `FrontEnd/src/features/family/parentLearningCache.ts`
- `M` `FrontEnd/src/features/home/components/ClassCard.tsx`
- `M` `FrontEnd/src/features/home/hooks/useHomeData.ts`
- `A` `FrontEnd/src/features/learning/AdminClassAssessmentsCard.tsx`
- `A` `FrontEnd/src/features/learning/AdminClassAssignmentsCard.tsx`
- `A` `FrontEnd/src/features/learning/AdminClassEvaluationsCard.tsx`
- `A` `FrontEnd/src/features/learning/AdminClassGradebookCard.tsx`
- `A` `FrontEnd/src/features/learning/AdminSyllabusPanel.tsx`
- `A` `FrontEnd/src/features/learning/CurriculumPanel.tsx`
- `A` `FrontEnd/src/features/learning/LearningProgressDashboard.tsx`
- `A` `FrontEnd/src/features/learning/ParentAssessmentsSection.tsx`
- `A` `FrontEnd/src/features/learning/ParentAssignmentsSection.tsx`
- `A` `FrontEnd/src/features/learning/ParentClassGradebookCard.tsx`
- `A` `FrontEnd/src/features/learning/ParentEvaluationsSection.tsx`
- `A` `FrontEnd/src/features/learning/SessionLearningPanel.tsx`
- `A` `FrontEnd/src/features/learning/StudentAssessmentsPage.tsx`
- `A` `FrontEnd/src/features/learning/StudentAssessmentsPanel.tsx`
- `A` `FrontEnd/src/features/learning/StudentAssignmentsPage.tsx`
- `A` `FrontEnd/src/features/learning/StudentAssignmentsPanel.tsx`
- `A` `FrontEnd/src/features/learning/StudentClassGradebookCard.tsx`
- `A` `FrontEnd/src/features/learning/StudentSessionEvaluationCard.tsx`
- `A` `FrontEnd/src/features/learning/TeacherAssessmentsTab.tsx`
- `A` `FrontEnd/src/features/learning/TeacherAssignmentsTab.tsx`
- `A` `FrontEnd/src/features/learning/TeacherEvaluationsTab.tsx`
- `A` `FrontEnd/src/features/learning/TeacherGradebookTab.tsx`
- `A` `FrontEnd/src/features/learning/TeachingOverview.tsx`
- `A` `FrontEnd/src/features/learning/assessmentApi.ts`
- `A` `FrontEnd/src/features/learning/assignmentApi.ts`
- `A` `FrontEnd/src/features/learning/gradebookApi.ts`
- `A` `FrontEnd/src/features/learning/learningApi.ts`
- `A` `FrontEnd/src/features/learning/progressApi.ts`
- `A` `FrontEnd/src/features/learning/sessionEvaluationApi.ts`
- `M` `FrontEnd/src/features/notifications/notificationRoute.ts`
- `M` `FrontEnd/src/features/student/classes/StudentClassSessionsPage.tsx`
- `M` `FrontEnd/src/features/student/classes/components/SessionDetailModal.tsx`
- `A` `FrontEnd/src/features/student/enrollments/StudentCancellationChoiceModal.tsx`
- `M` `FrontEnd/src/features/student/enrollments/StudentEnrollmentsPage.tsx`
- `M` `FrontEnd/src/features/student/enrollments/StudentScheduleConfirmations.tsx`
- `M` `FrontEnd/src/features/student/payment/StudentPaymentHistoryPage.tsx`
- `M` `FrontEnd/src/features/teacher/classes/components/ClassConfigForm.tsx`
- `M` `FrontEnd/src/features/teacher/classes/components/classConfigFormLogic.ts`
- `M` `FrontEnd/src/features/teacher/classes/create/CreateTeacherClassPage.tsx`
- `M` `FrontEnd/src/features/teacher/classes/detail/TeacherClassDetailPage.tsx`
- `M` `FrontEnd/src/features/teacher/home/TeacherHomePage.tsx`
- `M` `FrontEnd/src/features/teacher/revenue/TeacherRevenuePage.tsx`
- `M` `FrontEnd/src/routes/routePaths.ts`
- `M` `FrontEnd/src/services/class.service.ts`
- `M` `FrontEnd/src/services/enrollment.service.ts`
- `M` `FrontEnd/src/services/finance.service.ts`
- `M` `FrontEnd/src/services/session.service.ts`
- `M` `FrontEnd/src/types/class.ts`
- `M` `FrontEnd/src/types/classDiscovery.ts`
- `M` `FrontEnd/src/types/communication.ts`
- `M` `FrontEnd/src/types/enrollment.ts`
- `M` `FrontEnd/src/types/home.ts`
- `M` `FrontEnd/src/types/payment.ts`
- `M` `FrontEnd/src/utils/apiErrorMap.ts`
- `M` `FrontEnd/src/utils/classEnrollmentWindow.ts`
- `M` `FrontEnd/src/utils/classForm.ts`

</details>

<details>
<summary>Test và fixture (40)</summary>

- `M` `BackEnd/tests/adminReconciliationResolutionV3.test.js`
- `A` `BackEnd/tests/assessments.browser.test.js`
- `A` `BackEnd/tests/assessments.test.js`
- `A` `BackEnd/tests/assignments.browser.test.js`
- `A` `BackEnd/tests/assignments.test.js`
- `M` `BackEnd/tests/authorization.test.js`
- `M` `BackEnd/tests/catalogSearch.test.js`
- `M` `BackEnd/tests/classEnrollmentPolicy.test.js`
- `A` `BackEnd/tests/classLearning.browser.test.js`
- `A` `BackEnd/tests/classLearning.test.js`
- `M` `BackEnd/tests/courseLifecycleCur12.test.js`
- `M` `BackEnd/tests/enrollment.test.js`
- `A` `BackEnd/tests/familyLinkV4.browser.test.js`
- `A` `BackEnd/tests/familyLinkV4.test.js`
- `A` `BackEnd/tests/gradebook.browser.test.js`
- `A` `BackEnd/tests/gradebook.test.js`
- `M` `BackEnd/tests/helpers/db.js`
- `A` `BackEnd/tests/helpers/learningProgressFixture.js`
- `A` `BackEnd/tests/helpers/teachingOverviewFixture.js`
- `A` `BackEnd/tests/learningProgress.browser.test.js`
- `A` `BackEnd/tests/learningProgress.test.js`
- `M` `BackEnd/tests/migrationPreflight.test.js`
- `M` `BackEnd/tests/payment.test.js`
- `M` `BackEnd/tests/refundReconciliation.pr8.test.js`
- `M` `BackEnd/tests/schemaInventory.test.js`
- `A` `BackEnd/tests/sessionEvaluations.browser.test.js`
- `A` `BackEnd/tests/sessionEvaluations.test.js`
- `M` `BackEnd/tests/smartClassroomAndIncidents.test.js`
- `M` `BackEnd/tests/teacherClassFlow02.test.js`
- `A` `BackEnd/tests/teachingOverview.browser.test.js`
- `A` `BackEnd/tests/teachingOverview.test.js`
- `A` `BackEnd/tests/v4EnrollmentPolicy.test.js`
- `A` `BackEnd/tests/v4EnrollmentTransferRefund.test.js`
- `M` `FrontEnd/e2e/class-enrollment-policy.spec.ts`
- `M` `FrontEnd/e2e/class-enrollment-window.spec.ts`
- `M` `FrontEnd/e2e/class-schedule-picker.spec.ts`
- `M` `FrontEnd/e2e/payment-finance.spec.ts`
- `A` `FrontEnd/e2e/v4-enrollment-policy.spec.ts`
- `A` `FrontEnd/e2e/v4-transfer-refund.spec.ts`
- `M` `FrontEnd/e2e/verification-organization.spec.ts`

</details>

<details>
<summary>Thiết kế, chính sách và kiểm kê kỹ thuật (54)</summary>

- `M` `BackEnd/docs/schema-inventory-g0-02.md`
- `A` `EDUNITY_DATABASE_AUDIT.md`
- `A` `docs/EDUNITY-V4/01_CURRENT_SYSTEM_AUDIT.md`
- `A` `docs/EDUNITY-V4/02_GAP_ANALYSIS.md`
- `A` `docs/EDUNITY-V4/03_BUSINESS_REQUIREMENTS.md`
- `A` `docs/EDUNITY-V4/04_TEACHER_STUDENT_PARENT_WORKFLOWS.md`
- `A` `docs/EDUNITY-V4/05_ENROLLMENT_TRANSFER_REFUND_POLICY.md`
- `A` `docs/EDUNITY-V4/06_FAMILY_LINK_POLICY.md`
- `A` `docs/EDUNITY-V4/07_LEARNING_ASSESSMENT_POLICY.md`
- `A` `docs/EDUNITY-V4/08_DATABASE_DESIGN.md`
- `A` `docs/EDUNITY-V4/09_API_CONTRACT.md`
- `A` `docs/EDUNITY-V4/10_PERMISSION_MATRIX.md`
- `A` `docs/EDUNITY-V4/11_UI_UX_DESIGN.md`
- `A` `docs/EDUNITY-V4/12_MIGRATION_COMPATIBILITY.md`
- `A` `docs/EDUNITY-V4/13_SECURITY_AND_RISK_ANALYSIS.md`
- `A` `docs/EDUNITY-V4/14_TEST_AND_ACCEPTANCE_PLAN.md`
- `A` `docs/EDUNITY-V4/15_IMPLEMENTATION_ROADMAP.md`
- `A` `docs/EDUNITY-V4/16_OPEN_DECISIONS.md`
- `A` `docs/EDUNITY-V4/17_EXECUTIVE_SUMMARY.md`
- `A` `docs/EDUNITY-V4/PROMPT-02/03_DATABASE_AND_API_CHANGES.md`
- `A` `docs/EDUNITY-V4/PROMPT-03/02_CLASS_CANCELLATION_WORKFLOW.md`
- `A` `docs/EDUNITY-V4/PROMPT-03/03_ENROLLMENT_TRANSFER_WORKFLOW.md`
- `A` `docs/EDUNITY-V4/PROMPT-03/06_DATABASE_AND_API_CHANGES.md`
- `A` `docs/EDUNITY-V4/PROMPT-03/10_RELEASE_READINESS_AND_ROLLBACK.md`
- `A` `docs/EDUNITY-V4/PROMPT-04/02_FAMILY_LINK_WORKFLOW.md`
- `A` `docs/EDUNITY-V4/PROMPT-04/03_DATABASE_AND_API_CHANGES.md`
- `A` `docs/EDUNITY-V4/PROMPT-04/05_LEGACY_COMPATIBILITY.md`
- `A` `docs/EDUNITY-V4/PROMPT-05/05_LMS_PERMISSION_AND_SECURITY.md`
- `A` `docs/EDUNITY-V4/PROMPT-05/06_DATABASE_AND_API_CHANGES.md`
- `A` `docs/EDUNITY-V4/PROMPT-05/09_REGRESSION_AND_COMPATIBILITY.md`
- `A` `docs/EDUNITY-V4/PROMPT-06/02_ASSIGNMENT_WORKFLOW.md`
- `A` `docs/EDUNITY-V4/PROMPT-06/03_SUBMISSION_AND_GRADING.md`
- `A` `docs/EDUNITY-V4/PROMPT-06/04_DATABASE_AND_API_CHANGES.md`
- `A` `docs/EDUNITY-V4/PROMPT-06/05_PERMISSION_AND_SECURITY.md`
- `A` `docs/EDUNITY-V4/PROMPT-06/08_REGRESSION_AND_COMPATIBILITY.md`
- `A` `docs/EDUNITY-V4/PROMPT-07/02_ASSESSMENT_AND_QUESTION_WORKFLOW.md`
- `A` `docs/EDUNITY-V4/PROMPT-07/03_ATTEMPT_AUTOSUBMIT_AND_GRADING.md`
- `A` `docs/EDUNITY-V4/PROMPT-07/04_DATABASE_AND_API_CHANGES.md`
- `A` `docs/EDUNITY-V4/PROMPT-07/05_PERMISSION_AND_SECURITY.md`
- `A` `docs/EDUNITY-V4/PROMPT-07/08_REGRESSION_AND_COMPATIBILITY.md`
- `A` `docs/EDUNITY-V4/PROMPT-08/02_SESSION_EVALUATION_WORKFLOW.md`
- `A` `docs/EDUNITY-V4/PROMPT-08/03_ATTENDANCE_AND_LEARNING_EVIDENCE.md`
- `A` `docs/EDUNITY-V4/PROMPT-08/04_PUBLICATION_AND_REMINDER_POLICY.md`
- `A` `docs/EDUNITY-V4/PROMPT-08/05_DATABASE_AND_API_CHANGES.md`
- `A` `docs/EDUNITY-V4/PROMPT-08/06_PERMISSION_AND_SECURITY.md`
- `A` `docs/EDUNITY-V4/PROMPT-08/09_REGRESSION_AND_COMPATIBILITY.md`
- `A` `docs/EDUNITY-V4/PROMPT-09/02_GRADEBOOK_AND_SCORING_POLICY.md`
- `A` `docs/EDUNITY-V4/PROMPT-09/03_PROGRESS_REVIEW_WORKFLOW.md`
- `A` `docs/EDUNITY-V4/PROMPT-09/05_DATABASE_AND_API_CHANGES.md`
- `A` `docs/EDUNITY-V4/PROMPT-09/06_PERMISSION_AND_SECURITY.md`
- `A` `docs/EDUNITY-V4/PROMPT-09/09_REGRESSION_AND_COMPATIBILITY.md`
- `A` `docs/EDUNITY-V4/PROMPT-12B/02_DATABASE_MIGRATION_AND_RELEASE.md`
- `A` `docs/EDUNITY-V4/PROMPT-12B/03_PERFORMANCE_AND_TEST_RESULTS.md`
- `A` `docs/EDUNITY-V4/PROMPT-12C/02_SECURITY_FINANCE_AND_DATABASE.md`

</details>

<details>
<summary>Báo cáo QA, nghiệm thu, bàn giao và dữ liệu minh chứng (96)</summary>

- `A` `EDUNITY_QA_REPORT/CHAPTER_6_REPORT_CONTENT.md`
- `A` `EDUNITY_QA_REPORT/EDUNITY_AUTOMATED_TEST_RESULTS.md`
- `A` `EDUNITY_QA_REPORT/EDUNITY_BUG_REPORT.md`
- `A` `EDUNITY_QA_REPORT/EDUNITY_DEPLOYMENT_VERIFICATION.md`
- `A` `EDUNITY_QA_REPORT/EDUNITY_E2E_RESULTS.md`
- `A` `EDUNITY_QA_REPORT/EDUNITY_TEST_CASE_RESULTS.xlsx`
- `A` `EDUNITY_QA_REPORT/EDUNITY_TEST_MAPPING.json`
- `A` `EDUNITY_QA_REPORT/EDUNITY_TEST_SUMMARY.md`
- `A` `EDUNITY_QA_REPORT/evidence/api/qa_e2e_concurrency_results.json`
- `A` `EDUNITY_QA_REPORT/evidence/database/demo_db_baseline_after.json`
- `A` `EDUNITY_QA_REPORT/evidence/database/demo_db_baseline_before.json`
- `A` `EDUNITY_QA_REPORT/evidence/e2e/fe_playwright_results.json`
- `A` `EDUNITY_QA_REPORT/evidence/e2e/playwright_failures/.last-run.json`
- `A` `EDUNITY_QA_REPORT/evidence/e2e/playwright_failures/FrontEnd-e2e-verification--2b266--and-verifies-3-step-wizard/error-context.md`
- `A` `EDUNITY_QA_REPORT/evidence/e2e/playwright_failures/FrontEnd-e2e-verification--4e6c9-and-internal-Members-roster/error-context.md`
- `A` `EDUNITY_QA_REPORT/evidence/e2e/playwright_failures/FrontEnd-e2e-verification--5d866-ation-page-with-valid-token/error-context.md`
- `A` `EDUNITY_QA_REPORT/evidence/e2e/playwright_failures/FrontEnd-e2e-verification--96d95-nd-views-Verifier-Dashboard/error-context.md`
- `A` `EDUNITY_QA_REPORT/evidence/e2e/playwright_failures/FrontEnd-e2e-verification--d3ce3-tions-and-views-stats-table/error-context.md`
- `A` `EDUNITY_QA_REPORT/evidence/e2e/playwright_failures/verification-organization--636c4-tions-and-views-stats-table/error-context.md`
- `A` `EDUNITY_QA_REPORT/evidence/e2e/playwright_failures/verification-organization--89c87--and-verifies-3-step-wizard/error-context.md`
- `A` `EDUNITY_QA_REPORT/evidence/e2e/playwright_failures/verification-organization--be1e0-nd-views-Verifier-Dashboard/error-context.md`
- `A` `EDUNITY_QA_REPORT/evidence/e2e/playwright_failures/verification-organization--ff412-and-internal-Members-roster/error-context.md`
- `A` `EDUNITY_QA_REPORT/evidence/e2e/ui_responsive_audit.json`
- `A` `EDUNITY_QA_REPORT/evidence/logs/jest_summary.json`
- `A` `docs/EDUNITY-V4/PROMPT-02/01_IMPLEMENTATION_SUMMARY.md`
- `A` `docs/EDUNITY-V4/PROMPT-02/02_ENROLLMENT_POLICY_RULES.md`
- `A` `docs/EDUNITY-V4/PROMPT-02/04_UI_VERIFICATION.md`
- `A` `docs/EDUNITY-V4/PROMPT-02/05_TEST_RESULTS.md`
- `A` `docs/EDUNITY-V4/PROMPT-02/06_REGRESSION_AND_SECURITY_REVIEW.md`
- `A` `docs/EDUNITY-V4/PROMPT-02/07_HANDOVER_TO_PROMPT_03.md`
- `A` `docs/EDUNITY-V4/PROMPT-03/01_IMPLEMENTATION_SUMMARY.md`
- `A` `docs/EDUNITY-V4/PROMPT-03/04_REFUND_AND_SCHOLARSHIP_INTEGRATION.md`
- `A` `docs/EDUNITY-V4/PROMPT-03/05_FINANCIAL_INVARIANTS_AND_RECONCILIATION.md`
- `A` `docs/EDUNITY-V4/PROMPT-03/07_UI_VERIFICATION.md`
- `A` `docs/EDUNITY-V4/PROMPT-03/08_TEST_RESULTS.md`
- `A` `docs/EDUNITY-V4/PROMPT-03/09_SECURITY_AND_CONCURRENCY_REVIEW.md`
- `A` `docs/EDUNITY-V4/PROMPT-03/11_HANDOVER_TO_PROMPT_04.md`
- `A` `docs/EDUNITY-V4/PROMPT-04/01_IMPLEMENTATION_SUMMARY.md`
- `A` `docs/EDUNITY-V4/PROMPT-04/04_PERMISSION_AND_SECURITY_REVIEW.md`
- `A` `docs/EDUNITY-V4/PROMPT-04/06_FINANCIAL_REGRESSION_REVIEW.md`
- `A` `docs/EDUNITY-V4/PROMPT-04/07_UI_VERIFICATION.md`
- `A` `docs/EDUNITY-V4/PROMPT-04/08_TEST_RESULTS.md`
- `A` `docs/EDUNITY-V4/PROMPT-04/09_HANDOVER_TO_PROMPT_05.md`
- `A` `docs/EDUNITY-V4/PROMPT-04/evidence/FULL_STACK_VALIDATION.md`
- `A` `docs/EDUNITY-V4/PROMPT-05/01_IMPLEMENTATION_SUMMARY.md`
- `A` `docs/EDUNITY-V4/PROMPT-05/02_CURRICULUM_AND_SYLLABUS.md`
- `A` `docs/EDUNITY-V4/PROMPT-05/03_SESSION_LEARNING_CONTENT.md`
- `A` `docs/EDUNITY-V4/PROMPT-05/04_LEARNING_OBJECTIVES_AND_SKILLS.md`
- `A` `docs/EDUNITY-V4/PROMPT-05/07_UI_VERIFICATION.md`
- `A` `docs/EDUNITY-V4/PROMPT-05/08_TEST_RESULTS.md`
- `A` `docs/EDUNITY-V4/PROMPT-05/10_HANDOVER_TO_PROMPT_06.md`
- `A` `docs/EDUNITY-V4/PROMPT-05/evidence/FULL_STACK_VALIDATION.md`
- `A` `docs/EDUNITY-V4/PROMPT-06/01_IMPLEMENTATION_SUMMARY.md`
- `A` `docs/EDUNITY-V4/PROMPT-06/06_UI_VERIFICATION.md`
- `A` `docs/EDUNITY-V4/PROMPT-06/07_TEST_RESULTS.md`
- `A` `docs/EDUNITY-V4/PROMPT-06/09_HANDOVER_TO_PROMPT_07.md`
- `A` `docs/EDUNITY-V4/PROMPT-06/evidence/FULL_STACK_VALIDATION.md`
- `A` `docs/EDUNITY-V4/PROMPT-07/01_IMPLEMENTATION_SUMMARY.md`
- `A` `docs/EDUNITY-V4/PROMPT-07/06_UI_VERIFICATION.md`
- `A` `docs/EDUNITY-V4/PROMPT-07/07_TEST_RESULTS.md`
- `A` `docs/EDUNITY-V4/PROMPT-07/09_HANDOVER_TO_PROMPT_08.md`
- `A` `docs/EDUNITY-V4/PROMPT-07/evidence/FULL_STACK_VALIDATION.md`
- `A` `docs/EDUNITY-V4/PROMPT-08/01_IMPLEMENTATION_SUMMARY.md`
- `A` `docs/EDUNITY-V4/PROMPT-08/07_UI_VERIFICATION.md`
- `A` `docs/EDUNITY-V4/PROMPT-08/08_TEST_RESULTS.md`
- `A` `docs/EDUNITY-V4/PROMPT-08/10_HANDOVER_TO_PROMPT_09.md`
- `A` `docs/EDUNITY-V4/PROMPT-08/evidence/FULL_STACK_VALIDATION.md`
- `A` `docs/EDUNITY-V4/PROMPT-09/01_IMPLEMENTATION_SUMMARY.md`
- `A` `docs/EDUNITY-V4/PROMPT-09/04_FINAL_SUMMARY_AND_GRADE_REVISION.md`
- `A` `docs/EDUNITY-V4/PROMPT-09/07_UI_VERIFICATION.md`
- `A` `docs/EDUNITY-V4/PROMPT-09/08_TEST_RESULTS.md`
- `A` `docs/EDUNITY-V4/PROMPT-09/10_HANDOVER_TO_PROMPT_10.md`
- `A` `docs/EDUNITY-V4/PROMPT-09/11_CODEX_ACCEPTANCE.md`
- `A` `docs/EDUNITY-V4/PROMPT-09/evidence/CODEX_VERIFICATION.md`
- `A` `docs/EDUNITY-V4/PROMPT-09/evidence/FULL_STACK_VALIDATION.md`
- `A` `docs/EDUNITY-V4/PROMPT-10/01_IMPLEMENTATION_SUMMARY.md`
- `A` `docs/EDUNITY-V4/PROMPT-10/02_TEST_AND_ACCEPTANCE.md`
- `A` `docs/EDUNITY-V4/PROMPT-10/03_HANDOVER_TO_PROMPT_11.md`
- `A` `docs/EDUNITY-V4/PROMPT-11/01_IMPLEMENTATION_SUMMARY.md`
- `A` `docs/EDUNITY-V4/PROMPT-11/02_TEST_AND_ACCEPTANCE.md`
- `A` `docs/EDUNITY-V4/PROMPT-11/03_HANDOVER_TO_PROMPT_12.md`
- `A` `docs/EDUNITY-V4/PROMPT-12A/01_DEFECT_RESOLUTION.md`
- `A` `docs/EDUNITY-V4/PROMPT-12A/02_TEST_AND_ACCEPTANCE.md`
- `A` `docs/EDUNITY-V4/PROMPT-12A/03_HANDOVER_TO_PROMPT_12B.md`
- `A` `docs/EDUNITY-V4/PROMPT-12A/evidence/01_SANITIZED_TEST_RESULTS.md`
- `A` `docs/EDUNITY-V4/PROMPT-12B/01_FINANCIAL_AND_SECURITY_AUDIT.md`
- `A` `docs/EDUNITY-V4/PROMPT-12B/04_HANDOVER_TO_PROMPT_12C.md`
- `A` `docs/EDUNITY-V4/PROMPT-12B/evidence/01_SANITIZED_VERIFICATION.md`
- `A` `docs/EDUNITY-V4/PROMPT-12C/00_PROGRESS.md`
- `A` `docs/EDUNITY-V4/PROMPT-12C/01_FINAL_ACCEPTANCE_REPORT.md`
- `A` `docs/EDUNITY-V4/PROMPT-12C/03_DEPLOYMENT_AND_ROLLBACK_GUIDE.md`
- `A` `docs/EDUNITY-V4/PROMPT-12C/04_FINAL_HANDOVER.md`
- `A` `docs/EDUNITY-V4/PROMPT-12C/evidence/01_SANITIZED_VERIFICATION.md`
- `A` `docs/EDUNITY-V4/PROMPT-12C/evidence/02_SOURCE_INVENTORY.md`
- `A` `docs/EDUNITY-V4/PROMPT-12C/evidence/03_API_AND_INDEX_INVENTORY.md`
- `A` `docs/EDUNITY-V4/PROMPT-12C/evidence/FULL_STACK_VALIDATION.md`

</details>

<details>
<summary>ZIP báo cáo (14)</summary>

- `A` `EDUNITY_QA_REPORT.zip`
- `A` `EDUNITY_SOURCE_REVIEW.zip`
- `A` `EDUNITY_V4_ARCHITECTURE_REVIEW.zip`
- `A` `EDUNITY_V4_PROMPT_04_REPORT.zip`
- `A` `EDUNITY_V4_PROMPT_05_REPORT.zip`
- `A` `EDUNITY_V4_PROMPT_06_REPORT.zip`
- `A` `EDUNITY_V4_PROMPT_07_REPORT.zip`
- `A` `EDUNITY_V4_PROMPT_08_REPORT.zip`
- `A` `EDUNITY_V4_PROMPT_09_REPORT.zip`
- `A` `EDUNITY_V4_PROMPT_10_REPORT.zip`
- `A` `EDUNITY_V4_PROMPT_11_REPORT.zip`
- `A` `EDUNITY_V4_PROMPT_12A_REPORT.zip`
- `A` `EDUNITY_V4_PROMPT_12B_REPORT.zip`
- `A` `EDUNITY_V4_PROMPT_12C_REPORT.zip`

</details>

<details>
<summary>Ảnh chụp và minh chứng giao diện (64)</summary>

- `A` `EDUNITY_QA_REPORT/evidence/screenshots/UI_ADMIN_ATT_CORRECTIONS_1920.png`
- `A` `EDUNITY_QA_REPORT/evidence/screenshots/UI_ADMIN_CAMPAIGNS_1920.png`
- `A` `EDUNITY_QA_REPORT/evidence/screenshots/UI_ADMIN_CAMPAIGN_DETAIL_1920.png`
- `A` `EDUNITY_QA_REPORT/evidence/screenshots/UI_ADMIN_CLASSES_1920.png`
- `A` `EDUNITY_QA_REPORT/evidence/screenshots/UI_ADMIN_FINANCE_390.png`
- `A` `EDUNITY_QA_REPORT/evidence/screenshots/UI_ADMIN_FINANCE_OVERVIEW_1920.png`
- `A` `EDUNITY_QA_REPORT/evidence/screenshots/UI_ADMIN_HOME_1920.png`
- `A` `EDUNITY_QA_REPORT/evidence/screenshots/UI_ADMIN_PAYOUTS_1920.png`
- `A` `EDUNITY_QA_REPORT/evidence/screenshots/UI_ADMIN_RECONCILIATIONS_1920.png`
- `A` `EDUNITY_QA_REPORT/evidence/screenshots/UI_ADMIN_REFUNDS_1920.png`
- `A` `EDUNITY_QA_REPORT/evidence/screenshots/UI_ADMIN_REPORTS_1920.png`
- `A` `EDUNITY_QA_REPORT/evidence/screenshots/UI_ADMIN_REVIEWS_1920.png`
- `A` `EDUNITY_QA_REPORT/evidence/screenshots/UI_ADMIN_SCHOLARSHIP_APPS_1920.png`
- `A` `EDUNITY_QA_REPORT/evidence/screenshots/UI_ADMIN_TEACHER_VERIFS_1920.png`
- `A` `EDUNITY_QA_REPORT/evidence/screenshots/UI_ADMIN_TRANSACTIONS_1920.png`
- `A` `EDUNITY_QA_REPORT/evidence/screenshots/UI_ADMIN_USERS_1920.png`
- `A` `EDUNITY_QA_REPORT/evidence/screenshots/UI_ADMIN_VERIF_ORGS_1920.png`
- `A` `EDUNITY_QA_REPORT/evidence/screenshots/UI_ADMIN_VERIF_ORGS_768.png`
- `A` `EDUNITY_QA_REPORT/evidence/screenshots/UI_ADMIN_VERIF_ORG_DETAIL_1920.png`
- `A` `EDUNITY_QA_REPORT/evidence/screenshots/UI_MANAGER_APPS_1920.png`
- `A` `EDUNITY_QA_REPORT/evidence/screenshots/UI_MANAGER_APPS_390.png`
- `A` `EDUNITY_QA_REPORT/evidence/screenshots/UI_MANAGER_DASHBOARD_1920.png`
- `A` `EDUNITY_QA_REPORT/evidence/screenshots/UI_MANAGER_MEMBERS_1920.png`
- `A` `EDUNITY_QA_REPORT/evidence/screenshots/UI_MANAGER_ORG_1920.png`
- `A` `EDUNITY_QA_REPORT/evidence/screenshots/UI_MANAGER_PROFILE_1920.png`
- `A` `EDUNITY_QA_REPORT/evidence/screenshots/UI_PUBLIC_CAMPAIGNS_1920.png`
- `A` `EDUNITY_QA_REPORT/evidence/screenshots/UI_PUBLIC_CAMPAIGNS_390.png`
- `A` `EDUNITY_QA_REPORT/evidence/screenshots/UI_PUBLIC_CAMPAIGN_DETAIL_1920.png`
- `A` `EDUNITY_QA_REPORT/evidence/screenshots/UI_PUBLIC_CAMPAIGN_DETAIL_390.png`
- `A` `EDUNITY_QA_REPORT/evidence/screenshots/UI_PUBLIC_CLASSES_1920.png`
- `A` `EDUNITY_QA_REPORT/evidence/screenshots/UI_PUBLIC_COURSES_1920.png`
- `A` `EDUNITY_QA_REPORT/evidence/screenshots/UI_PUBLIC_HOME_1366.png`
- `A` `EDUNITY_QA_REPORT/evidence/screenshots/UI_PUBLIC_HOME_1920.png`
- `A` `EDUNITY_QA_REPORT/evidence/screenshots/UI_PUBLIC_HOME_390.png`
- `A` `EDUNITY_QA_REPORT/evidence/screenshots/UI_PUBLIC_HOME_768.png`
- `A` `EDUNITY_QA_REPORT/evidence/screenshots/UI_PUBLIC_LOGIN_1920.png`
- `A` `EDUNITY_QA_REPORT/evidence/screenshots/UI_PUBLIC_REGISTER_1920.png`
- `A` `EDUNITY_QA_REPORT/evidence/screenshots/UI_PUBLIC_TEACHERS_1920.png`
- `A` `EDUNITY_QA_REPORT/evidence/screenshots/UI_STAFF_APPS_1920.png`
- `A` `EDUNITY_QA_REPORT/evidence/screenshots/UI_STAFF_APPS_390.png`
- `A` `EDUNITY_QA_REPORT/evidence/screenshots/UI_STAFF_DASHBOARD_1920.png`
- `A` `EDUNITY_QA_REPORT/evidence/screenshots/UI_STAFF_MEMBERS_BLOCKED_1920.png`
- `A` `EDUNITY_QA_REPORT/evidence/screenshots/UI_STAFF_ORG_1920.png`
- `A` `EDUNITY_QA_REPORT/evidence/screenshots/UI_STUDENT_CLASSES_1920.png`
- `A` `EDUNITY_QA_REPORT/evidence/screenshots/UI_STUDENT_CLASSROOM_1920.png`
- `A` `EDUNITY_QA_REPORT/evidence/screenshots/UI_STUDENT_CLASS_SESSIONS_1920.png`
- `A` `EDUNITY_QA_REPORT/evidence/screenshots/UI_STUDENT_ENROLLMENTS_1920.png`
- `A` `EDUNITY_QA_REPORT/evidence/screenshots/UI_STUDENT_HOME_1920.png`
- `A` `EDUNITY_QA_REPORT/evidence/screenshots/UI_STUDENT_HOME_390.png`
- `A` `EDUNITY_QA_REPORT/evidence/screenshots/UI_STUDENT_PAYMENTS_1920.png`
- `A` `EDUNITY_QA_REPORT/evidence/screenshots/UI_STUDENT_PROFILE_1920.png`
- `A` `EDUNITY_QA_REPORT/evidence/screenshots/UI_STUDENT_SCHEDULE_1920.png`
- `A` `EDUNITY_QA_REPORT/evidence/screenshots/UI_STUDENT_SCHOLARSHIPS_1920.png`
- `A` `EDUNITY_QA_REPORT/evidence/screenshots/UI_STUDENT_SCHOLARSHIP_APPS_1920.png`
- `A` `EDUNITY_QA_REPORT/evidence/screenshots/UI_STUDENT_SCHOLARSHIP_EXPLORE_1920.png`
- `A` `EDUNITY_QA_REPORT/evidence/screenshots/UI_TEACHER_CLASSES_1920.png`
- `A` `EDUNITY_QA_REPORT/evidence/screenshots/UI_TEACHER_CLASSES_390.png`
- `A` `EDUNITY_QA_REPORT/evidence/screenshots/UI_TEACHER_CLASS_DETAIL_1920.png`
- `A` `EDUNITY_QA_REPORT/evidence/screenshots/UI_TEACHER_CREATE_CLASS_1920.png`
- `A` `EDUNITY_QA_REPORT/evidence/screenshots/UI_TEACHER_HOME_1920.png`
- `A` `EDUNITY_QA_REPORT/evidence/screenshots/UI_TEACHER_PROFILE_1920.png`
- `A` `EDUNITY_QA_REPORT/evidence/screenshots/UI_TEACHER_REVENUE_1920.png`
- `A` `EDUNITY_QA_REPORT/evidence/screenshots/UI_TEACHER_REVIEWS_1920.png`
- `A` `EDUNITY_QA_REPORT/evidence/screenshots/UI_TEACHER_SCHEDULE_1920.png`

</details>
