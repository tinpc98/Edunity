# 15 — LỘ TRÌNH TRIỂN KHAI CHI TIẾT (IMPLEMENTATION ROADMAP)

---

## 1. Đánh giá Thứ tự Triển khai (Architecture Ordering Review)

So với danh sách 12 prompt đề xuất ban đầu (Prompt 01 -> 12):
- **Rà soát phụ thuộc trọng yếu giữa Prompt 02 và Prompt 03 (`CRITICAL RELEASE GATE`):**
  - **Không kích hoạt chính sách tự động hủy lớp V4 khi quy trình chuyển lớp & xử lý hoàn/chuyển học phí tương ứng ở Prompt 03 chưa sẵn sàng!**
  - Cụ thể: Ở **Prompt 02**, triển khai toàn bộ quy tắc giới hạn sĩ số mới (`PAID 5..20`, `FREE 5..35`, `minimumEnrollment = 5`), yêu cầu `DRAFT`/`NEED_CHANGES` đạt chuẩn V4 trước khi nộp duyệt, và vô hiệu hóa `CONTINUE` cho lớp V4; **nhưng** cờ kích hoạt job tự hủy lớp V4 (`V4_AUTO_CANCEL_48H_ENABLED`) **bắt buộc giữ `false`** (hoặc chỉ đồng thời kích hoạt trên staging/production sau khi **Prompt 03** hoàn thiện xong cơ chế 48h `PENDING_CHOICE`, chuyển lớp nguyên tử và hoàn trả học phí/học bổng). Việc gộp nghiệm thu chung cổng bật tự hủy sau Prompt 03 giúp không bao giờ xảy ra trạng thái lớp V4 bị tự hủy mà thiếu luồng xử lý học phí 48h!
- **Các phụ thuộc kiến trúc khác:**
  - **Prompt 04 (Đảo chiều Gia đình)** độc lập về mã nguồn nhưng nên hoàn thành trước Nhóm 5–9 để `FamilyLink` giới hạn 2 PH mới và quyền `parent.learning` sẵn sàng.
  - **Prompt 05 (Nền tảng LMS & Đề cương)** là móng cho **Prompts 06–10** (định nghĩa neo `classId` + `CurriculumUnit`, cô lập `isDemo`, sửa `ClassCurriculumTab.tsx`, chuẩn bị `GradeHistory.js` & `RolePermission`).
  - **Lưu ý bảo toàn tác vụ nền (`OD-09`) & tàn dư LMS cũ (`OD-10`):** Tuyệt đối không tự ý bật `financialSettlementJob` hay sửa cơ chế payout (phải xác minh riêng với nhóm BackEnd), và **không chỉnh sửa hay xóa tùy tiện** `Message.js`, `StudentPaymentsPage.tsx` nếu chưa kiểm chứng đầy đủ dependency, import, route và kiểm thử hồi quy.

---

## 2. Chi tiết Kế hoạch từng Giai đoạn (Prompt 01 – Prompt 12)

### Prompt 01 — Khảo sát và Đặc tả Kiến trúc *(Hiện tại)*
- **Phạm vi:** Đọc mã nguồn thực tế, lập 17 tài liệu trong `docs/EDUNITY-V4/` và đóng gói `EDUNITY_V4_ARCHITECTURE_REVIEW.zip`. Tuyệt đối không sửa code/DB.
- **Tiêu chí nghiệm thu:** `git diff` mã nguồn sạch 0 thay đổi; 17 tài liệu đủ bằng chứng mã nguồn thật, tách rõ open decisions.

### Prompt 02 — Quy tắc Sĩ số & Chuẩn bị Chính sách V4 (Nhóm 1)
- **Phạm vi:** `enrollmentPolicyVersion: "V4"`, PAID `5..20`, FREE `5..35`, khóa `minimumEnrollment = 5`, bắt buộc `DRAFT`/`NEED_CHANGES` đạt chuẩn V4 trước khi nộp duyệt (`OD-01`), vô hiệu hóa `CONTINUE` cho V4, bảo toàn lớp cũ đã nộp/đang chạy & `isDemo`. **Giữ cờ tự hủy V4 chưa bật thực thi tự động trên production cho tới khi Prompt 03 hoàn tất.**
- **File dự kiến sửa:** `BackEnd/src/models/Class.js`, `BackEnd/src/utils/classEnrollmentPolicy.js`, `BackEnd/src/services/teacherClassService.js`, `BackEnd/src/services/adminClassService.js`, `BackEnd/src/services/classEnrollmentService.js`, `BackEnd/src/services/enrollmentService.js`; FrontEnd `ClassConfigForm.tsx`, `classConfigFormLogic.ts`, `ClassEnrollmentPolicyCard`, `AdminClassesPage`.
- **Model & API:** Cập nhật `Class`; 4 API cập nhật + 1 API mới (`GET /api/admin/classes/enrollment-monitoring`).
- **Phụ thuộc:** Đã chốt `OD-01`; phụ thuộc Prompt 03 trước khi kích hoạt tự động hủy lớp V4.
- **Rủi ro:** Hồi quy `isDemo`, ép nhầm lớp V3 đang `OPEN`, hoặc kích hoạt hủy lớp sớm khi chưa có hoàn/chuyển học phí.
- **Test bắt buộc:** `TC-ENROLL-01` -> `TC-ENROLL-06` (gồm concurrency test 10 người vào 2 slot).
- **Rollback:** Bật flag `V4_ENROLLMENT_POLICY_ENABLED=false` (tạo lớp quay lại rule V3, không phá dữ liệu đã lưu).

### Prompt 03 — Chuyển lớp & Hoàn tiền 48 giờ + Kích hoạt Tự hủy V4 (Nhóm 2)
- **Phạm vi:** Tách `enrollmentStatus = "CANCELLED"` & `cancellationChoiceStatus = "PENDING_CHOICE"` 48h cố định (không gia hạn, nhắc trước 12h & 2h chống gửi trùng); kiểm tra hạn trực tiếp ở Backend + cron 5p (`JobLock`); chỉ `STUDENT` xác nhận chuyển lớp (`OD-03`); cùng khóa, cùng học phí; chuyển lớp nguyên tử bảo toàn `payerUserId`/PayOS/`ScholarshipUsage`/`TeacherEarning`; hoàn tiền hủy lớp bỏ `WAITING_PARENT`; **chính thức bật `V4_AUTO_CANCEL_48H_ENABLED` sau khi kiểm thử thông luồng**.
- **File dự kiến thêm/sửa:** Model mới `EnrollmentTransferRequest.js`; sửa `Enrollment.js`, `TeacherEarning.js`, `classEnrollmentService.js`, `refundService.js`, `maintenanceJob.js`, mới `enrollmentTransferService.js`, `enrollmentRoutes.js`, `familyRoutes.js`; FE `StudentEnrollmentsPage.tsx`, mới `TransferClassModal.tsx`, `AdminEnrollmentTransfersPage.tsx`.
- **Phụ thuộc:** Prompt 02; đã chốt `OD-02`, `OD-03`, `OD-04`, `OD-09`. (**Không** chạm `financialSettlementJob`).
- **Rủi ro:** Race condition slot cuối / race cron 48h; trùng `TeacherEarning`; hoàn tiền kép; gửi trùng thông báo nhắc hạn.
- **Test bắt buộc:** `TC-XFER-01` -> `TC-XFER-08` trên MongoDB ReplSet + full E2E kích hoạt tự hủy V4.
- **Rollback:** Tắt UI chuyển lớp & flag tự hủy V4 + chuyển batch `PENDING_CHOICE` sang `queueClassCancellationRefund` chuẩn V3 (an toàn tiền học viên).

### Prompt 04 — Đảo chiều Liên kết Phụ huynh – Học sinh (Nhóm 3)
- **Phạm vi:** HS tạo QR/mã 6 số (thu hồi được, QR không chứa PII); PH quét QR (`jsqr`) xem thông tin đã che & gửi request; HS đồng ý (`<= 2` PH `LINKED` mới)/từ chối; PH hủy `PENDING`; bảo toàn liên kết cũ (kể cả >2 PH) & giữ pending request cũ 7 ngày (`OD-10`); tách quyền xem học tập khỏi `financialVerified` & nghĩa vụ tài chính đang xử lý; chưa áp rule tuổi; bổ sung cơ chế Admin `resolve-dispute`; ẩn thông tin ngân hàng/chứng từ của PH khác (`OD-06`).
- **File dự kiến sửa:** `FamilyInvite.js`, `FamilyLink.js`, `familyLinkService.js`, `familyRoutes.js`, `rolePermissionService.js`, `utils/pii.js`; FE `StudentFamilyPage.tsx`, `ParentChildrenPage.tsx`, `AdminFamilyPage.tsx`, `familyApi.ts`.
- **Phụ thuộc:** Đã chốt `OD-05`, `OD-06`, `OD-10`.
- **Rủi ro:** Gãy pending link cũ trong 7 ngày chuyển tiếp; lộ thông tin ngân hàng PH khác khi nhiều PH cùng liên kết; đoán mã brute-force.
- **Test bắt buộc:** `TC-FAM-01` -> `TC-FAM-05`, test migration dữ liệu cũ.
- **Rollback:** Giữ endpoint legacy respond 7 ngày có guard để khôi phục nếu cần, không mất liên kết `LINKED`.

### Prompt 05 — Hoàn thiện Đề cương & Nền tảng LMS (Nhóm 4 + Hạ tầng dùng chung)
- **Phạm vi:** Mở khóa & hiển thị `CurriculumUnit` qua `GET /classes/:id/syllabus` & `curriculum-overview` trên Public/Teacher/Student/Parent; nối/nâng cấp `ClassCurriculumTab.tsx`; thêm `Session.curriculumUnitId`, `evaluationRequired`, cơ chế đồng bộ neo khi đổi lịch `MAKEUP`; thêm `RolePermission` keys mới (`student.learning`, `parent.learning`, `teacher.evaluation`, `teacher.gradebook`, `admin.learning`); tạo trước `GradeHistory.js` & cô lập `isDemo`. *(Chỉ rà soát dependency/import/route và chỉ dọn tàn dư LMS cũ như `Message.js`/`StudentPaymentsPage.tsx` nếu đã xác minh đầy đủ và qua kiểm thử hồi quy; không xóa tùy tiện.)*
- **File dự kiến thêm/sửa:** Model `GradeHistory.js`; sửa `Session.js`, `RolePermission`, `syllabusService.js`, `sessionIncidentService.js`, `storageService.js` (thêm purpose file LMS); FE `ClassDetailPage.tsx`, `ClassCurriculumTab.tsx`, `TeacherClassDetailPage.tsx`, `StudentClassSessionsPage.tsx`, `StudentLayout.tsx` (bổ sung `Học tập` & `Đăng ký` lên sidebar desktop).
- **Test bắt buộc:** `TC-CUR-01` -> `TC-CUR-03`, `schemaInventory.test.js`, `migrationPreflight.test.js`.
- **Rollback:** Tắt permission keys LMS mới qua `AdminPermissionsPage`; rollback UI tab Đề cương độc lập.

### Prompt 06 — Bài tập về nhà, Nộp bài & Chấm điểm (Nhóm 5)
- **Phạm vi:** `Assignment`, `AssignmentSubmission` (versions nộp lại, nộp muộn gắn nhãn không tự trừ điểm, nháp/công bố, trả làm lại, sửa điểm trong 7 ngày tổng kết có `GradeHistory`, thông báo & signed URL).
- **File dự kiến thêm/sửa:** `Assignment.js`, `AssignmentSubmission.js`, `assignmentService.js`, `assignmentController.js`, `learningRoutes.js`; FE Teacher `AssignmentsTab`, Submission grader modal; Student `AssignmentList`/`Detail`/`SubmitModal`; Parent view.
- **Phụ thuộc:** Prompt 05; đã chốt `OD-08`.
- **Rủi ro:** Lộ điểm nháp; lộ file bài làm qua signed URL nếu thiếu check quyền lớp.
- **Test bắt buộc:** `TC-HW-01` -> `TC-HW-04`.
- **Rollback:** Tắt `student.learning` & `parent.learning` tạm thời qua `RolePermission`.

### Prompt 07 — Kiểm tra trực tuyến (Nhóm 6)
- **Phạm vi:** `Assessment`, `AssessmentQuestion` (`select: false` đáp án), `AssessmentAttempt`; 5 loại kiểm tra; 3 dạng câu hỏi (tự động MCQ/Đúng-Sai, chấm tay tự luận ngắn); đồng hồ server kiểm tra trực tiếp trên request + auto-save F5 recovery + cron `JobLock` auto-submit mỗi **1 phút** + khóa sửa đề sau lượt làm đầu.
- **File dự kiến thêm/sửa:** 3 model mới, `assessmentService.js`, `assessmentAutoSubmitJob` (trong `jobs/`), controller & routes; FE Trình soạn đề, Màn hình thi toàn màn hình có đồng hồ, Màn hình chấm tự luận & công bố.
- **Phụ thuộc:** Prompt 05 & 06 (`GradeHistory`, `storageService`, `OD-09`).
- **Rủi ro:** Rò rỉ đáp án qua API payload, double submit, lệch thời gian client/server.
- **Test bắt buộc:** `TC-QUIZ-01` -> `TC-QUIZ-04` (bao gồm ReplSet concurrency test submit vs cron auto-submit).
- **Rollback:** Đóng các `Assessment` đang mở hoặc tắt `student.learning`, bảo toàn lượt đã nộp.

### Prompt 08 — Đánh giá bắt buộc sau từng buổi học (Nhóm 7)
- **Phạm vi:** `SessionEvaluation`; hook sau `endSession` & `attendanceCorrectionService` đồng bộ `PRESENT`/`LATE` <-> `ABSENT` (*Vắng – chưa đánh giá*, không ghi 0đ); bảng đánh giá nhanh toàn lớp + mẫu nhận xét; sửa sau công bố có lịch sử; cron `maintenanceJob` 5 phút nhắc sau 24h chống gửi trùng (không khóa `TeacherEarning`).
- **File dự kiến thêm/sửa:** `SessionEvaluation.js`, `sessionEvaluationService.js`, cập nhật `sessionService.js` (try/catch an toàn không ảnh hưởng chốt attendance), `attendanceCorrectionService.js`, `maintenanceJob.js`; FE bảng đánh giá nhanh trên `TeacherClassDetailPage` & `SessionDetailModal`.
- **Phụ thuộc:** Prompt 05 & `OD-09`.
- **Rủi ro:** Làm sập `endSession` khi lỗi phụ; nhầm lẫn với `Review` cũ.
- **Test bắt buộc:** `TC-EVAL-01` -> `TC-EVAL-04`.
- **Rollback:** Vô hiệu `teacher.evaluation` qua `RolePermission`, `endSession` vẫn hoạt động độc lập.

### Prompt 09 — Bảng điểm & Tổng kết khóa học (Nhóm 8)
- **Phạm vi:** `GradebookConfig` (thang 10, cùng nhóm ngang nhau, 40/60, tổng 100%, chuyên cần tách riêng, `missingPolicy` mặc định `EXCLUDE_WITH_FLAG`, `ZERO_AFTER_DEADLINE` phải công bố trước và không hồi tố), điểm tạm tính kèm % hoàn thành, khóa chốt `FINAL_SUMMARY` nếu thiếu điều kiện, cửa sổ 7 ngày sửa điểm + API Admin `gradebook-unlock` mở khóa sau 7 ngày (Admin không tự sửa điểm), xuất Excel `.xlsx` an toàn, không gắn giải ngân doanh thu.
- **File dự kiến thêm/sửa:** `GradebookConfig.js`, `StudentProgressReview.js`, `gradebookService.js` (gồm Excel export), `POST /api/admin/learning/classes/:classId/gradebook-unlock`, routes; FE `GradebookTab`, Config modal, `StudentProgressReview` modal, Student/Parent class grade view, Admin nút mở khóa chỉnh sửa.
- **Phụ thuộc:** Prompt 06, 07, 08 & đã chốt `OD-07`, `OD-08`.
- **Rủi ro:** Lệch công thức tính TB; Formula Injection trên Excel xuất ra; bật `ZERO_AFTER_DEADLINE` hồi tố.
- **Test bắt buộc:** `TC-GRADE-01` -> `TC-GRADE-03`.
- **Rollback:** Tắt `teacher.gradebook`, điểm gốc vẫn nằm nguyên tại `AssignmentSubmission` & `AssessmentAttempt`.

### Prompt 10 — Theo dõi Tiến độ học tập đa môn của Học sinh & Phụ huynh (Nhóm 9)
- **Phạm vi:** Trang `Học tập` tổng hợp của Học sinh (`/student/learning`), cờ cảnh báo HS cần hỗ trợ phía Giáo viên, nâng cấp `ParentChildProgressPage` thành bảng đa môn có filter khoảng thời gian, xu hướng kỹ năng chặt chẽ (`>= 2` điểm đo cùng kỹ năng/thang đo, cấm nội suy), bóc tách tài chính chống đếm trùng chuyển lớp.
- **File dự kiến thêm/sửa:** `learningAnalyticsService.js`, cập nhật `familyLinkService.childProgress` (giữ backward compatibility); FE `StudentLearningPage.tsx`, nâng cấp `ParentChildProgressPage` & Teacher `ProgressAnalyticsPanel`.
- **Phụ thuộc:** Prompt 03 (logic chống trùng chuyển lớp), 06, 07, 08, 09.
- **Rủi ro:** Sai lệch số học phí khi HS chuyển lớp nhiều lần; vẽ biểu đồ kỹ năng sai khi thiếu mẫu.
- **Test bắt buộc:** `TC-PROG-01` -> `TC-PROG-03`.
- **Rollback:** Giữ `GET /parent/children/:id/progress` trả nguyên trường cũ nếu tắt `parent.learning`.

### Prompt 11 — Quản trị, Thông báo & Đồng bộ UI/UX Jade
- **Phạm vi:** Hoàn thiện màn hình Admin giám sát tuyển sinh/hủy lớp/chuyển lớp/tuân thủ đánh giá >24h/`GradeHistory` audit/tổng quan LMS; đồng bộ responsive desktop–tablet–mobile toàn hệ thống theo Jade theme; chuẩn hóa toàn bộ thông báo `Notification` + `dedupeKey` (nhắc hạn BT, mở kiểm tra, đánh giá 24h, hết hạn chuyển lớp 48h).
- **Phụ thuộc:** Prompts 02–10.
- **Test bắt buộc:** Audit responsive mobile/tablet/desktop, `AdminPermissionsPage` 21 keys, E2E Admin workflows.

### Prompt 12 — Kiểm thử Toàn diện & Nghiệm thu (Full QA & Release Readiness)
- **Phạm vi:** Chạy toàn bộ 111+ unit/integration tests + các suite V4 ReplSet mới + security gate tests (`IDOR`, `AnswerLeak`, `FourEyes`, `CrossRole`) + full Playwright E2E + `migrationPreflight.js` + lập báo cáo nghiệm thu phát hành.
- **Tiêu chí:** 100% pass, zero regression trên 15 phân hệ hiện tại.
