# Bàn giao P1-06

**GO để chạy demo và UAT trên staging. NO-GO triển khai tài chính production** cho đến khi nghiệm thu luồng với cấu hình PayOS, sao kê và quyền Admin vận hành trên staging, đồng thời phân loại và xử lý các lỗi hồi quy đã tái hiện trên baseline.

| Hạng mục | Trạng thái trong workspace |
|---|---|
| P1-06A | Đã triển khai ngưỡng mặc định, giới hạn sức chứa, bản chụp khi duyệt và công bố trên trang đăng ký |
| P1-06B | Đã triển khai nhắc, tiếp tục dạy, dời một lần trước hạn, hủy và cron |
| P1-06C | Đã triển khai lịch theo phiên bản, xác nhận từng đăng ký và tác vụ hết hạn |
| P1-06D | Đã triển khai khởi tạo RefundCase, khấu trừ khoản đã hoàn/đã giữ và biên nhận đến muộn |
| P1-06E | Đã triển khai hàng đợi, tài khoản nhận tiền, nhận xử lý, chứng từ riêng tư, đối soát độc lập và xử lý lại |
| P1-06F | Đã triển khai hồ sơ và timeline trong Thanh toán & Hoàn tiền |
| P1-06G | Đã triển khai tổng hợp học phí, giữ thù lao và lệnh rút chưa chuyển. Trường hợp đã chuyển dùng audit đối soát |
| P1-06H | Đã chạy kiểm thử tích hợp, hồi quy, frontend và dry-run trên dữ liệu test. Nghiệm thu PayOS/ngân hàng thật còn chờ |

## Cấu hình và quyết định nghiệp vụ

- Thiết lập mặc định trong `BackEnd/src/utils/classEnrollmentPolicy.js`. Chỉ lớp có chính sách được đưa vào cron. Hẹn dời tối đa một lần và 7 ngày. Phản hồi 48 giờ. Hành vi đăng ký chỉ tính `CONFIRMED` đúng phiên bản.
- Bản đầu dời các ca cùng khoảng thời gian, kiểm tra trùng lịch và giữ tổng số buổi. Một đơn vị giáo trình đã công bố tương ứng một buổi khi khóa có cấu trúc phiên bản. Khóa cũ thiếu dữ liệu chuẩn tiếp tục lập lịch theo số buổi nhập.
- Đăng ký đang giữ chỗ theo lịch cũ được giải phóng khi lịch mới công bố. Học viên đã trả tiền có thời gian lựa chọn. Khi đã duyệt hồ sơ hoàn tiền, cập nhật tài khoản bị khóa để bảo toàn bản chụp chuyển tiền.
- Luồng tài chính dùng guard Admin, PayOS hiện hành và kho riêng tư. Staging cần tối thiểu hai Admin để thử quy trình xác minh độc lập. Quyền tài chính chi tiết theo nhóm Admin vẫn cần quyết định ở cấp hệ thống nếu muốn tách khỏi role Admin hiện hành.
- Đối soát dữ liệu nguồn không rõ hoặc khoản lệnh rút đã giải ngân theo lịch sử tài chính hiện có. Thu hồi tiền đã giải ngân cần quyết định của người phụ trách tài chính.

## Hướng dẫn kiểm thử theo vai trò

1. **Giáo viên** đăng nhập với quyền dạy và hợp đồng hợp lệ. Tạo lớp, kiểm tra ngưỡng 3, thử vượt sức chứa và xem hạn chốt từ lịch. Tạo thêm lớp thử để chọn tiếp tục dạy với học viên hợp lệ hoặc đề xuất dời, xem lịch và phản hồi từ Admin.
2. **Admin lớp** duyệt mở lớp và xem khối sĩ số. Vào **Quản lý lớp học**, lọc **Chờ duyệt dời lịch**. Thử từ chối, lịch chồng giờ và duyệt lịch còn đủ 48 giờ cho học viên. Kiểm tra số buổi và học phí.
3. **Học viên** đăng ký theo lịch ban đầu. Sau khi dời, mở **Đơn đăng ký của tôi** trên hai tài khoản đã xác nhận. Một tài khoản đồng ý, tài khoản còn lại từ chối hoặc để hết hạn. Xác nhận tài khoản thứ nhất giữ đăng ký và tài khoản còn lại thấy hồ sơ hoàn phí.
4. **Admin tài chính** mở **Quản lý hoàn tiền**, yêu cầu tài khoản nếu cần, duyệt, nhận xử lý và nộp file chứng từ với mã giao dịch. Admin độc lập đối chiếu chứng từ trong bài UAT. Kiểm tra trường hợp chưa chuyển có căn cứ trước khi đưa hồ sơ về hàng chờ.
5. **Giáo viên** mở **Doanh thu** để đối chiếu thực thu, khoản chờ hoàn, đã hoàn và số dư khả dụng. Dùng dữ liệu staging hoặc fixture, tránh gửi lệnh chuyển thực khi chưa được phê duyệt.

## Tài liệu kèm theo

[Hiện trạng](01_CURRENT_STATE.md), [chính sách](02_MINIMUM_ENROLLMENT_POLICY.md), [hủy và dời lớp](03_CLASS_CANCELLATION_AND_RESCHEDULE.md), [xác nhận lịch](04_STUDENT_SCHEDULE_CONFIRMATION.md), [hoàn phí](05_REFUND_WORKFLOW.md), [Admin](06_ADMIN_REFUND_MANAGEMENT.md), [học viên](07_STUDENT_REFUND_TRACKING.md), [thù lao](08_TEACHER_FINANCIAL_INTEGRATION.md), [API](09_API_CONTRACT_FOR_FRONTEND.md), [migration](10_SCHEMA_AND_MIGRATION.md) và [kiểm thử](11_TEST_AND_REGRESSION_RESULTS.md).

## File thay đổi trong workspace

### Backend và kiểm thử tích hợp

- `BackEnd/scripts/classEnrollmentPreflight.js`
- `BackEnd/src/controllers/enrollmentController.js`
- `BackEnd/src/controllers/fileController.js`
- `BackEnd/src/controllers/teachingController.js`
- `BackEnd/src/jobs/maintenanceJob.js`
- `BackEnd/src/jobs/sessionLifecycleJob.js`
- `BackEnd/src/models/Class.js`
- `BackEnd/src/models/ClassScheduleChange.js`
- `BackEnd/src/models/ClassScheduleConsent.js`
- `BackEnd/src/models/Enrollment.js`
- `BackEnd/src/models/index.js`
- `BackEnd/src/models/Payment.js`
- `BackEnd/src/models/RefundCase.js`
- `BackEnd/src/models/Session.js`
- `BackEnd/src/routes/enrollmentRoutes.js`
- `BackEnd/src/routes/financeRoutes.js`
- `BackEnd/src/routes/teachingRoutes.js`
- `BackEnd/src/services/adminClassService.js`
- `BackEnd/src/services/catalogService.js`
- `BackEnd/src/services/classEnrollmentService.js`
- `BackEnd/src/services/classScheduleConsentService.js`
- `BackEnd/src/services/enrollmentService.js`
- `BackEnd/src/services/financeService.js`
- `BackEnd/src/services/financialDispatchService.js`
- `BackEnd/src/services/payosWebhookService.js`
- `BackEnd/src/services/refundPortalService.js`
- `BackEnd/src/services/refundService.js`
- `BackEnd/src/services/sessionIncidentService.js`
- `BackEnd/src/services/sessionPresenceService.js`
- `BackEnd/src/services/sessionService.js`
- `BackEnd/src/services/storageService.js`
- `BackEnd/src/services/studentService.js`
- `BackEnd/src/services/teacherClassService.js`
- `BackEnd/src/utils/classEnrollmentPolicy.js`
- `BackEnd/src/utils/publicView.js`
- `BackEnd/tests/classEnrollmentPolicy.test.js`
- `BackEnd/tests/teacherClassFlow02.test.js`

### Frontend và kiểm thử trình duyệt

- `FrontEnd/e2e/class-enrollment-policy.spec.ts`
- `FrontEnd/e2e/class-schedule-picker.spec.ts`
- `FrontEnd/src/api/classAdapters.ts`
- `FrontEnd/src/api/enrollmentAdapters.ts`
- `FrontEnd/src/components/common/ClassEnrollmentPolicyCard.tsx`
- `FrontEnd/src/components/layout/StudentLayout.tsx`
- `FrontEnd/src/features/admin/classes/AdminClassDetailPage.tsx`
- `FrontEnd/src/features/admin/classes/AdminClassesPage.tsx`
- `FrontEnd/src/features/admin/finance/AdminRefundsPage.tsx`
- `FrontEnd/src/features/class/components/ClassRegistrationCard.tsx`
- `FrontEnd/src/features/class/components/EnrollmentConfirmModal.tsx`
- `FrontEnd/src/features/class/hooks/useClassEnrollment.tsx`
- `FrontEnd/src/features/notifications/notificationRoute.ts`
- `FrontEnd/src/features/student/classes/StudentClassSessionsPage.tsx`
- `FrontEnd/src/features/student/enrollments/StudentEnrollmentsPage.tsx`
- `FrontEnd/src/features/student/enrollments/StudentScheduleConfirmations.tsx`
- `FrontEnd/src/features/student/payment/StudentPaymentHistoryPage.tsx`
- `FrontEnd/src/features/student/payment/StudentRefunds.tsx`
- `FrontEnd/src/features/teacher/classes/components/ClassConfigForm.tsx`
- `FrontEnd/src/features/teacher/classes/components/classConfigFormLogic.ts`
- `FrontEnd/src/features/teacher/classes/create/CreateTeacherClassPage.tsx`
- `FrontEnd/src/features/teacher/classes/detail/TeacherClassDetailPage.tsx`
- `FrontEnd/src/features/teacher/revenue/TeacherRevenuePage.tsx`
- `FrontEnd/src/services/class.service.ts`
- `FrontEnd/src/services/enrollment.service.ts`
- `FrontEnd/src/services/finance.service.ts`
- `FrontEnd/src/services/studentClassPolicy.service.ts`
- `FrontEnd/src/types/class.ts`
- `FrontEnd/src/types/classDiscovery.ts`
- `FrontEnd/src/types/enrollment.ts`
- `FrontEnd/src/types/payment.ts`

### Tài liệu

- `docs/EDU-CORE-P1-06/01_CURRENT_STATE.md`
- `docs/EDU-CORE-P1-06/02_MINIMUM_ENROLLMENT_POLICY.md`
- `docs/EDU-CORE-P1-06/03_CLASS_CANCELLATION_AND_RESCHEDULE.md`
- `docs/EDU-CORE-P1-06/04_STUDENT_SCHEDULE_CONFIRMATION.md`
- `docs/EDU-CORE-P1-06/05_REFUND_WORKFLOW.md`
- `docs/EDU-CORE-P1-06/06_ADMIN_REFUND_MANAGEMENT.md`
- `docs/EDU-CORE-P1-06/07_STUDENT_REFUND_TRACKING.md`
- `docs/EDU-CORE-P1-06/08_TEACHER_FINANCIAL_INTEGRATION.md`
- `docs/EDU-CORE-P1-06/09_API_CONTRACT_FOR_FRONTEND.md`
- `docs/EDU-CORE-P1-06/10_SCHEMA_AND_MIGRATION.md`
- `docs/EDU-CORE-P1-06/11_TEST_AND_REGRESSION_RESULTS.md`
- `docs/EDU-CORE-P1-06/12_FINAL_HANDOVER.md`
