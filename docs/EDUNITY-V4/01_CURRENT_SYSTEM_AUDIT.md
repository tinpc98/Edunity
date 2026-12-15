# 01 — KHẢO SÁT HỆ THỐNG HIỆN TẠI (CURRENT SYSTEM AUDIT)

> **Phạm vi:** Tài liệu ghi nhận hiện trạng thực tế của dự án Edunity tại thời điểm khảo sát (chỉ đọc mã nguồn, không thay đổi code/database).  
> **Trạng thái đối chiếu:** Mọi nhận định đều gắn bằng chứng file, hàm, model hoặc route đã đọc trực tiếp trong workspace `D:\Dự Án\Edunity`.

---

## 1. Thông tin Git & Phiên bản mã nguồn đã khảo sát

| Thuộc tính | Giá trị thực tế quan sát được | Nguồn kiểm chứng |
|---|---|---|
| **Nhánh Git hiện tại** | `feature/teacher-admin` (`ahead 2` so với `origin/feature/teacher-admin`) | `git branch --show-current`, `git status -sb` |
| **Commit HEAD** | `c50411a147c0145acd3c025d0c8d140bfcc53090` (`2026-12-10 15:57:34 +0700`) | `git log -n 3` — *"Merge pull request #49 from tinpc98/BE-2"* |
| **Commit nghiệp vụ gần nhất** | `e75eed1a4f40b49239e2ab02e434e7be7be58e01` (`2026-12-10 15:56:32 +0700`) | *"thêm role phụ huynh để kiểm soát tiền"* |
| **Các file untracked sẵn có trước khảo sát** | `EDUNITY_DATABASE_AUDIT.md`, `EDUNITY_QA_REPORT/`, `EDUNITY_QA_REPORT.zip`, `EDUNITY_SOURCE_REVIEW.zip` | `git status -sb` |
| **Stack BackEnd** | Node.js, Express `^5.2.1`, Mongoose `^9.10.1`, `@payos/node@^2.0.5`, `livekit-server-sdk@^2.19.1`, `node-cron@^4.6.0` | `BackEnd/package.json` |
| **Stack FrontEnd** | React `^19.2.8`, Ant Design `^6.6.4`, TanStack Query `^5.103.1`, Zustand `^5.0.15`, `jsqr`, `docx-preview`, Playwright | `FrontEnd/package.json` |

---

## 2. Quy mô kiến trúc hiện tại

| Thành phần | Số lượng thực tế | Ghi chú kiểm chứng |
|---|---|---|
| **BackEnd Models** | **78 file** trong `BackEnd/src/models/` | **75** model export tại `BackEnd/src/models/index.js` + 1 model inline `VerificationOrgSequence` (`verificationOrganizationService.js`) + `constants.js`, `index.js`, `plugins.js` |
| **BackEnd Controllers** | **23 controller** | `BackEnd/src/controllers/*.js` |
| **BackEnd Services** | **82 service** | `BackEnd/src/services/*.js` |
| **BackEnd Routes** | **22 route file** | Gắn dưới `/api` tại `BackEnd/src/app.js` |
| **BackEnd Middlewares** | **5 middleware** | `authMiddleware.js`, `rateLimit.js`, `requireRole.js`, `upload.js`, `verifierOrgMiddleware.js` |
| **BackEnd Cron/Workers** | **6 module** trong `BackEnd/src/jobs/` | `expireEnrollmentsJob`, `maintenanceJob`, `sessionLifecycleJob`, `financialOutboxWorker`, `financialSettlementJob`, `jobLock` |
| **BackEnd Tests** | **111** `.test.js` + **5** test helper | `BackEnd/tests/` & `BackEnd/tests/helpers/` |
| **FrontEnd Feature Modules** | **21 thư mục** | `FrontEnd/src/features/` |
| **FrontEnd E2E Tests** | **10** `.spec.ts` | `FrontEnd/e2e/` |
| **Tài liệu nội bộ `docs/`** | **361** file `.md` (trước khi tạo V4) | Gồm các audit sprint, QA v3 và `docs/audits/chau-remove-lms/` |

---

## 3. Phân tích chi tiết từng phân hệ cốt lõi (Có dẫn chiếu mã nguồn)

### 3.1. Quản lý Lớp học, Tuyển sinh, Giữ chỗ & Chính sách sĩ số
- **Đã tồn tại và có bằng chứng trong code:**
  - `Class` (`BackEnd/src/models/Class.js`): quản lý `status` (`DRAFT`, `PENDING_APPROVAL`, `OPEN`, `NEED_CHANGES`, `REJECTED`, `IN_PROGRESS`, `COMPLETED`, `CANCELLED`), `classType` (`FREE`, `PAID`), `capacity`, `minimumEnrollment`, `enrolledCount`, `approvedEnrollmentPolicy`, `scheduleVersion`, `enrollmentDecisionRevision`, `enrollmentPlan`, `enrollmentCancellation`, `syllabusVersionId`, `syllabusVersionNumber`, `isDemo` (partial unique index).
  - Chính sách tuyển sinh (`BackEnd/src/utils/classEnrollmentPolicy.js`):
    - `DEFAULT_MINIMUM_ENROLLMENT = 3` (xung đột với V4 yêu cầu 5).
    - `DEFAULT_ENROLLMENT_POLICY = { cutoffHours: 24, reminderHours: [48, 36], maxReschedules: 1, maxDelayDays: 7, responseHours: 48 }`.
  - Tạo/cập nhật lớp giáo viên (`BackEnd/src/services/teacherClassService.js`): chỉ kiểm tra `capacity >= 1` và `minimumEnrollment >= 1` (mặc định `3`), **chưa có** trần `20` (trả phí) / `35` (miễn phí) và **chưa khóa** sàn `5`.
  - Giữ chỗ 10 phút (`BackEnd/src/services/enrollmentService.js`): `createEnrollment` tạo `PENDING_PAYMENT` với `holdExpiresAt = now + 10 * 60 * 1000` cho lớp `PAID`, tăng `Class.enrolledCount` nguyên tử qua `$expr: { $lt: ["$enrolledCount", "$capacity"] }`. Lớp `FREE` xác nhận `CONFIRMED` ngay. Partial unique index `{ studentId: 1, classId: 1 }` cho phép retry tự động giải phóng hold hết hạn nếu gặp duplicate.
  - Hủy giữ chỗ hết hạn (`BackEnd/src/jobs/expireEnrollmentsJob.js`, `BackEnd/src/services/reservationService.js`): cron mỗi phút quét tới 100 bản ghi `PENDING_PAYMENT` hết hạn, gọi `releaseReservation` để đặt `EXPIRED`, giảm `enrolledCount`, giải phóng `ScholarshipUsage` (`PENDING -> RELEASED`) và hoàn trả số dư `Scholarship`.
  - Xử lý thiếu sĩ số tại hạn chốt (`BackEnd/src/services/classEnrollmentService.js`, `BackEnd/src/jobs/maintenanceJob.js`): `maintenanceJob` chạy mỗi 5 phút gọi `cancelUnderfilledClasses(now)`. Tuy nhiên `canContinue(cls, count)` cho phép giáo viên chọn `enrollmentPlan.action = "CONTINUE"` dù sĩ số `< minimumEnrollment`, hoặc `RESCHEDULE` (dời khai giảng kèm `ClassScheduleConsent`), hoặc `CANCEL`. Khi `cancelClass` chạy, hệ thống **hủy ngay toàn bộ** `CONFIRMED`/`PENDING_PAYMENT`, hoàn trả học bổng và tạo ngay `RefundCase`.
  - Chế độ Demo (`BackEnd/src/services/demoModeService.js`, `BackEnd/src/services/demoAccess.js`, `BackEnd/src/models/DemoConfiguration.js`): tồn tại duy nhất một `Class` có `isDemo: true`, `classType: "FREE"`, `capacity: 100`, `status: "DRAFT"`, `minimumEnrollment: null`; học sinh vào phòng demo thông qua `demoAccess.studentEligible` (không tạo document `Enrollment`).
- **Chưa tồn tại:** Giới hạn `5..20` (`PAID`) / `5..35` (`FREE`), `enrollmentPolicyVersion` phân tách lớp cũ/mới, tự động hủy bắt buộc khi `< 5` ở mốc 24h (bỏ quyền giáo viên chọn `CONTINUE`), cửa sổ 48h cho học sinh chọn **Chuyển lớp hoặc Hoàn tiền**.

### 3.2. Tài chính, PayOS, Học bổng & Hoàn tiền
- **Đã tồn tại và có bằng chứng trong code:**
  - `Payment.js`: hỗ trợ `purpose/channelKey` (`TUITION | DONATION`), `provider` (`PAYOS | SANDBOX`), `paymentStatus` (`PENDING | COMPLETED | FAILED | REFUNDED`), `amount` (`Decimal128`), partial unique index 1 intent `PENDING` cho mỗi `enrollmentId`.
  - Thanh toán PayOS & Webhook (`payosService.js`, `payosWebhookService.js`, `financialDispatchService.js`, `paymentService.js`): kiểm tra HMAC webhook, đối chiếu tài khoản nhận thật chống alias injection (`isReceiverAccountMatch`), chống dùng trùng `BankTransferEvent` bằng `fingerprint` & `providerReference`, xử lý thanh toán đến muộn sau khi giữ chỗ hết hạn hoặc lớp đã bị hủy bằng cặp bút toán `UNAPPLIED_TUITION_RECEIPT` + `REFUND` (`PENDING`) + `PaymentReconciliation` (`LATE_PAYMENT_REVIEW`) và gọi `refundService.queueTuitionRefund` (`LATE_PAYMENT_AFTER_CANCELLATION`).
  - Học bổng & Đồng chi trả (`scholarshipPaymentService.js`, `settlementService.js`, `refundService.js`): hỗ trợ thanh toán 100% bằng `SCHOLARSHIP` hoặc kết hợp `MIXED` (`ScholarshipUsage` giữ `PENDING`, thanh toán PayOS phần chênh lệch, xác nhận `CONFIRMED` và ghi nhận `TeacherEarning` trên toàn bộ học phí). Hàm `restoreConsumedScholarship` hoàn lại `remainingAmount` và `ScholarshipCampaign.usedAmount` khi hủy.
  - Quy trình hoàn tiền 4 mắt (`RefundCase.js`, `refundService.js`, `refundPortalService.js`, `refundSourceAccount.js`, `BankProofRegistry.js`):
    - Phân biệt `studentRequested` (`WAITING_PARENT` chờ phụ huynh duyệt tại `studentTuitionRefundService.js`) và `originKey` (chính sách/hủy lớp, tự tra tài khoản gốc từ `BankTransferEvent` hoặc `getPaymentLinkInfo`, nếu chưa có vào `WAITING_SOURCE_ACCOUNT`).
    - Quy trình chuyển tiền có state `PENDING_BANK_TRANSFER -> TRANSFER_IN_PROGRESS -> AWAITING_BANK_VERIFICATION -> COMPLETED` (kèm `TRANSFER_FAILED` & retry bởi admin khác, `BankProofRegistry` chống trùng mã giao dịch liên kênh `PAYOUT`/`REFUND`, và `verifyAndCompleteRefund` bắt buộc Four-Eyes Principle `DUAL_VERIFICATION_REQUIRED`).
  - Doanh thu & Bồi hoàn giáo viên (`TeacherEarning.js`, `TeacherSettlement.js`, `settlementService.js`, `payoutService.js`): hold 7 ngày và 12 nhóm blocker (`UNFINISHED_SESSIONS`, `PENDING_RESCHEDULE_REQUESTS`, `PENDING_REFUND_REVIEWS`, `ACTIVE_DISPUTES`, v.v.). Khi lớp/enrollment bị hủy, `holdCancelledEnrollmentEarning` chuyển `TeacherEarning` thành `CANCELLED` (hoặc ghi `RECOVERY_REQUIRED` nếu đã `PAID_OUT`). **Lưu ý phát hiện vận hành:** `financialSettlementJob.startFinancialSettlementJob` **chưa được gọi tự động** trong `BackEnd/src/server.js` hay `maintenanceJob.js` (chủ yếu chạy qua trigger thủ công/admin `financeController.evaluateSettlements`).
- **Chưa tồn tại:** Cơ chế chuyển tiếp khoản thanh toán/học bổng/TeacherEarning sang lớp đích khi học sinh chọn **Chuyển lớp** (`TRANSFER`) mà không hoàn tiền và không ghi nhận doanh thu 2 lần.

### 3.3. Liên kết Gia đình & Phân quyền động
- **Đã tồn tại và có bằng chứng trong code:**
  - Chiều liên kết hiện tại (`BackEnd/src/services/familyLinkService.js`, `BackEnd/src/routes/familyRoutes.js`, `FamilyInvite.js`, `FamilyLink.js`, `FamilyInviteAttempt.js`):
    1. **Phụ huynh** gọi `POST /api/parent/family/invites` (`createInvite`, 6 số + token 24 bytes, hạn 10 phút).
    2. **Học sinh** quét/nhập mã qua `POST /api/student/family/invite/preview` (chặn brute-force bằng `FamilyInviteAttempt`: tối đa 10 lần/10 phút) rồi gọi `POST /api/student/family/requests` để tạo `FamilyLink` trạng thái `PENDING`.
    3. **Phụ huynh** gọi `POST /api/parent/family/requests/:id/respond` để chấp nhận `LINKED` hoặc từ chối `DECLINED`.
  - Xác minh tài chính cho hoàn tiền (`BackEnd/src/services/familyRefundVerificationService.js`): dựa trên eKYC ảnh CCCD (`FAMILY_REFUND_IDENTITY`, chặn signed URL tuyệt đối), OTP SMS, đối chiếu với hồ sơ người giám hộ đã duyệt của `ScholarshipApplication` (nếu có) và admin duyệt (`financialVerified: true`). Tối đa 1 phụ huynh nắm quyền xác minh hoàn tiền cho một học sinh tại một thời điểm (`authorityProofFilter`).
  - Thanh toán & kiểm soát học sinh (`StudentController.getMyPayments` trả `403`, `/api/student/refunds*` trả `403`), **tuy nhiên** `POST /api/enrollments/:id/payments` và `GET /api/payments/:id` (`paymentRoutes.js`, `paymentService.js:820-839`) hiện vẫn cho phép cả `STUDENT` và `PARENT` liên kết thực hiện/xem giao dịch thanh toán đang chờ.
  - Phân quyền động (`BackEnd/src/services/rolePermissionService.js`, `RolePermission.js`): quản lý 16 permission keys qua 6 roles (`ADMIN`, `STUDENT`, `PARENT`, `TEACHER`, `SPONSOR`, `VERIFIER`). Mọi permission cấu hình được mặc định là `true` trừ khi Admin ghi đè `false` (`overrides?.[key] !== false`). Các UI portal có `usePermissions()` polling 10 giây và `<PermissionGate>`.
- **Chưa tồn tại:**
  - Luồng liên kết **đảo chiều** (Học sinh tạo mã QR/6 số -> Phụ huynh quét -> Phụ huynh xem thông tin che một phần -> Phụ huynh gửi yêu cầu -> Học sinh xác nhận; Phụ huynh hủy yêu cầu chờ).
  - Permission keys cho học tập (`parent.learning`, `teacher.evaluation`, v.v.).

### 3.4. Đề cương, Buổi học, Điểm danh & Kho tài liệu
- **Đã tồn tại và có bằng chứng trong code:**
  - Đề cương phiên bản hóa (`SyllabusVersion.js`, `CurriculumUnit.js`, `syllabusService.js`) & Lộ trình (`LearningPath.js`, `learningPathService.js`): BackEnd có đầy đủ API (`GET /api/courses/:id/syllabus`, `GET /api/classes/:id/syllabus`, `/api/learning-paths`, CRUD Admin tại `courseCatalogRoutes.js`).
  - **Đã tồn tại nhưng chưa hoàn thiện trên FrontEnd:**
    - `FrontEnd/src/features/class/ClassDetailPage.tsx` chỉ hiển thị 3 tab (`sessions`, `teacher`, `reviews`), hoàn toàn không nhúng `ClassCurriculumTab.tsx`.
    - `FrontEnd/src/features/class/components/ClassCurriculumTab.tsx` là component mồ côi (không được import ở đâu) và đang hiển thị thông báo sai lệch `"Backend chưa cung cấp API lấy snapshot theo Class"` mặc dù `GET /api/classes/:id/syllabus` đã tồn tại.
    - Chưa có UI hiển thị `CurriculumUnit` cho Học sinh/Phụ huynh/Giáo viên, và `LearningPath` chưa có giao diện FrontEnd nào gọi tới.
    - `ClassConfigForm` / `CreateTeacherClassPage` mới gọi `GET /courses/:id/syllabus` để lấy duy nhất `units.length` khóa số buổi học chuẩn.
  - Quản lý buổi học & đổi lịch (`Session.js`, `sessionService.js`, `sessionIncidentService.js`):
    - Khi đổi lịch 1 buổi (`SessionRescheduleRequest`), BackEnd tạo một document `Session` **mới** (`scheduleSource: "MAKEUP"`, `rescheduleMetadata.isMakeupSession: true`), còn buổi gốc giữ nguyên với `lifecycleState: "RESCHEDULED"`, `rescheduledToSessionId` trỏ tới buổi bù (`sessionIncidentService.js:181`).
    - Khi lớp còn `DRAFT`/`REJECTED`, `teacherClassService` cho phép tạo lại/xóa buổi học (`deleteSession`).
    - Vì vậy, mọi thực thể LMS nếu neo cứng vào `sessionId` đơn lẻ sẽ bị đứt gãy khi đổi lịch/học bù.
  - Tài liệu buổi học (`Session.contents` tại `Session.js:9-24`, `storageService.js`, `fileController.js`, `FrontEnd/src/components/common/SessionMaterials.tsx`): đã hỗ trợ upload private có magic-byte check, `SESSION_MATERIAL` tối đa 20MB (PDF, ảnh, Word, PowerPoint), lưu tối đa 10 file/buổi, phát signed URL 300 giây qua HMAC-SHA256. **Lưu ý:** `Session.contents.type` vẫn giữ chuỗi `"ASSIGNMENT"` trong enum `["LESSON", "MATERIAL", "ASSIGNMENT"]`.
  - Điểm danh & hiện diện (`SessionAttendance.js`, `sessionPresenceService.js`, `sessionPresenceCheckService.js`, `attendanceCorrectionService.js`, `sessionEarlyEndService.js`): tính toán overlap thời gian thực qua LiveKit webhook + heartbeat + presence checks; hỗ trợ chốt `PRESENT`, `LATE`, `ABSENT`, `EXCUSED`, `NOT_EVALUATED`; hỗ trợ giáo viên gửi yêu cầu điều chỉnh điểm danh và Admin phê duyệt (`correctionRequest` -> `correctionAppliedAt`).

### 3.5. Học tập, Kiểm tra, Đánh giá, Bảng điểm & Theo dõi Tiến độ
- **Chưa tồn tại (hoàn toàn thiếu ở cả BackEnd và FrontEnd hiện hành):**
  - Bài tập về nhà, nộp bài, nộp lại theo phiên bản, chấm bài, trả bài làm lại.
  - Bài kiểm tra trực tuyến (đề, ngân hàng câu hỏi gắn với đề, lượt làm bài có đồng hồ server, lưu nháp tự động, nộp bài, tự động kết thúc hết giờ, chấm tự động MCQ/True-False + chấm tay tự luận ngắn, bảo mật giấu đáp án trước giờ công bố).
  - Đánh giá bắt buộc học sinh sau từng buổi học (nhấn mạnh: `Review.js` hiện tại là **học sinh đánh giá lớp/giáo viên** 1–5 sao, hoàn toàn khác với đánh giá học sinh của giáo viên).
  - Bảng điểm lớp, cấu hình trọng số (40/60), quy đổi thang 10, `GradeHistory`, xuất Excel bảng điểm.
  - Tiến độ đa môn của Học sinh và Phụ huynh: `ParentChildProgressPage` và `familyLinkService.childProgress` hiện **chỉ** thống kê số buổi `completed`, `upcoming` và 5 bộ đếm điểm danh (`PRESENT`, `LATE`, `ABSENT`, `EXCUSED`, `NOT_EVALUATED`), chưa có điểm bài tập, điểm kiểm tra, kỹ năng, nhận xét học tập hay bảng đối soát tài chính thực trả/học bổng/hoàn tiền.

---

## 4. Kết quả khảo sát lịch sử gỡ LMS cũ (`docs/audits/chau-remove-lms/`)

Dựa trên kiểm tra trực tiếp 8 tài liệu trong `docs/audits/chau-remove-lms/` và quét mã nguồn hiện tại:

### 4.1. Các thành phần LMS/AI cũ đã bị xóa vĩnh viễn (~7.200 LOC, 33 file BackEnd)
- **Models đã xóa (14):** `PlacementResult`, `LearningResource`, `Assignment`, `Submission`, `Grade`, `GradeHistory`, `Assessment`, `Question`, `Attempt`, `SessionReview`, `StudentProgressReview`, `MessageModerationReport`, `AiAuditLog`, `AiGeneratedDraft`.
- **Services đã xóa (9):** `placementService`, `learningResourceService`, `assignmentService`, `gradeService`, `assessmentService`, `studentProgressReviewService`, `learningProgressService`, `aiGovernanceService`, `aiUseCaseService`.
- **Controllers đã xóa (2):** `lmsController`, `aiController`.
- **Route/UI đã hủy (6 task UI FE `LMS-02, 04, 06, 09, 11, 15`):** toàn bộ route `/student/placement*`, `/teaching/assignments*`, `/teaching/assessments*`, `/teaching/classes/:id/gradebook`, `/account/sessions/:id/review`, `/student/progress-dashboard` đều đã bị gỡ sạch.

### 4.2. Tàn dư kỹ thuật còn sót lại trong mã nguồn hiện tại
| Vị trí | Hiện tượng quan sát được | Tác động với V4 |
|---|---|---|
| `BackEnd/src/models/Message.js` & `constants.js` | `Message.js` import `MESSAGE_MODERATION_STATUSES` từ `./constants`, nhưng hằng số này **đã bị xóa** khỏi `constants.js` (nếu validator chạy enum `undefined` có thể gây lỗi tiềm ẩn nếu không gán mặc định) | Không dùng lại mô hình moderation chat lớp cũ; **không chỉnh sửa hay xóa tùy tiện** trước khi xác minh đầy đủ dependency, import, route và kiểm thử hồi quy |
| `BackEnd/src/models/constants.js` & `Conversation.js` & `migrationPreflight.js` | `CONVERSATION_CHANNEL_TYPES` vẫn có `"CLASS"`; `Conversation.js` vẫn giữ schema `moderation` và index `channelType_1_classId_1` trong khi `messagingService.js` luôn filter `{ $ne: "CLASS" }` | Giữ nguyên chat 1–1 hiện tại; không tự ý mở lại chat nhóm nếu V4 không yêu cầu |
| `BackEnd/src/services/teachingQualityReportService.js:377` | Giữ `const sessionReviews = []` để tương thích cấu trúc trả về cho báo cáo chất lượng Admin (`SPO-07`) | **Cảnh báo:** V4 phải tách biệt hoàn toàn khái niệm `SessionEvaluation` (GV đánh giá HS) với `SessionReview` (học sinh đánh giá buổi học đã xóa) |
| `BackEnd/src/models/Session.js:12` & `FrontEnd/src/types/session.ts:13` | `SessionContentType` còn giá trị `"ASSIGNMENT"` và `seedDemo.js:442` có seed `{ title: "Phiếu bài tập về nhà", type: "ASSIGNMENT" }` | Tận dụng cho tài liệu đính kèm buổi học hoặc phân biệt rạch ròi với module `Assignment` chính thức của V4 |
| `FrontEnd/src/features/class/components/ClassCurriculumTab.tsx` | Component mồ côi chứa thông báo cũ sai thực tế | Cần nối lại hoặc thay thế bằng tab Đề cương thực sự dùng `GET /api/classes/:id/syllabus` |
| `FrontEnd/src/features/student/payments/StudentPaymentsPage.tsx` | File cũ không nối router gọi `GET /api/me/payments` (API trả `403`) | Route thật đang dùng `StudentPaymentHistoryPage.tsx`; không dùng file cũ và **không xóa tùy tiện** trước khi kiểm chứng dependency, route và hồi quy |

### 4.3. Bài học kiến trúc — Tại sao không khôi phục nguyên xi LMS cũ
1. LMS cũ được thiết kế **trước** khi hệ thống bổ sung `PARENT` role, `FamilyLink`, `RolePermission`, `DemoConfiguration`, `CoursePricingPolicy`, `SyllabusVersion`/`CurriculumUnit`, và cơ chế đổi lịch tạo buổi học bù `MAKEUP` (`SessionRescheduleRequest`).
2. Mô hình cũ lưu `Grade` như một bảng riêng tách khỏi `Submission`/`Attempt`, dễ gây lệch nguồn dữ liệu gốc (điều V4 yêu cầu **cấm lưu trùng gây sai lệch**).
3. LMS cũ chưa tích hợp phân quyền động `RolePermission`, chưa bảo vệ dữ liệu học sinh theo `FamilyLink` tại thời điểm truy cập, và chưa có cơ chế cô lập `isDemo`.

---

## 5. Danh sách phân loại tổng hợp theo trạng thái tồn tại

| Trạng thái | Thành phần cụ thể (đã đối chiếu code) |
|---|---|
| **Đã tồn tại và có bằng chứng trong code** | `Class`/`Session`/`Enrollment`/`SessionAttendance`; giữ chỗ 10 phút + `expireEnrollmentsJob`; PayOS webhook & đối soát (`BankTransferEvent`, `PaymentReconciliation`); `RefundCase` 4-eyes & `BankProofRegistry`; `Scholarship` + `MIXED` + `restoreConsumedScholarship`; `TeacherEarning`/`TeacherSettlement`; `FamilyInvite`/`FamilyLink` (chiều PH mời -> HS nhận); `familyRefundVerificationService`; `SyllabusVersion`/`CurriculumUnit` BE API; `LearningPath` BE API; `Session.contents` + `storageService` signed URL; `RolePermission` 16 quyền; `DemoMode`; Jade Theme tokens (`publicThemeConfig`, `adminThemeConfig`). |
| **Đã tồn tại nhưng chưa hoàn thiện** | `ClassCurriculumTab.tsx` (không được import, sai thông báo API); `LearningPath` (có BE API + DAG validation, 0 FE UI); `Class.enrolledCount` + `minimumEnrollment` (có hạn chốt 24h nhưng min mặc định 3, cho GV vượt quyền chọn `CONTINUE`, chưa có trần 20/35); `ParentChildProgressPage` & `childProgress` (chỉ có buổi học & điểm danh, thiếu điểm/kỹ năng/nhận xét/tài chính); `Student` payment access (bị chặn ở `/api/me/payments` & `/api/student/refunds*`, nhưng `paymentService.createTuitionPaymentIntent` & `getPaymentById` vẫn mở cho `STUDENT`); `financialSettlementJob` chưa tự khởi chạy trong `server.js`. |
| **Chưa tồn tại** | Tự động hủy bắt buộc `< 5` học sinh; cơ chế 48h chọn **Chuyển lớp vs Hoàn tiền** & bảo toàn thanh toán/học bổng khi chuyển lớp; đảo chiều **Học sinh tạo QR -> Phụ huynh yêu cầu -> Học sinh duyệt**; `Assignment` & `AssignmentSubmission` có phiên bản; `Assessment`, `AssessmentQuestion`, `AssessmentAttempt` có đồng hồ server & khóa lộ đáp án; `SessionEvaluation` bắt buộc sau buổi học; `GradebookConfig`, `GradeHistory`, xuất Excel bảng điểm thang 10 trọng số 40/60; `StudentProgressReview` tổng kết & cảnh báo học sinh cần hỗ trợ; đa môn & xu hướng kỹ năng có điều kiện đủ mẫu `>= 2`. |
| **Đề xuất phát triển mới** | Mở rộng 7 model hiện có + bổ sung 10 model V4 (`EnrollmentTransferRequest`, `Assignment`, `AssignmentSubmission`, `Assessment`, `AssessmentQuestion`, `AssessmentAttempt`, `SessionEvaluation`, `GradebookConfig`, `GradeHistory`, `StudentProgressReview`); mở rộng `RolePermission` (`parent.learning`, v.v.); 66 API mới + 11 API cập nhật; các tab GV/HS/PH/Admin đồng bộ theme Jade. |
| **Chưa xác minh được** | Tác động dữ liệu thực tế trong production DB (vì không kết nối/query DB vận hành theo giới hạn Prompt 01); kết quả chạy full test suite hiện tại ở môi trường MongoDB Replica Set (không chạy test/seed làm thay đổi dữ liệu). |
