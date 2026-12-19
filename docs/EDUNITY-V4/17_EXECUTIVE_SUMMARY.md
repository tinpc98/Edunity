# 17 — TÓM TẮT ĐIỀU HÀNH KIẾN TRÚC EDUNITY V4 (EXECUTIVE SUMMARY)

> **Tài liệu tóm tắt dành cho Nhóm phát triển & phản biện kiến trúc** (trích xuất từ kết quả khảo sát trực tiếp mã nguồn thật tại nhánh `feature/teacher-admin`, commit `c50411a147c0145acd3c025d0c8d140bfcc53090`, chỉ thực hiện thiết kế trong Prompt 01).

---

## 1. Bức tranh hiện tại & Nền tảng có thể tái sử dụng ngay

Edunity hiện sở hữu nền tảng vận hành lớp học trực tuyến và tài chính rất chặt chẽ:
- **Quy mô mã nguồn:** **75 model Mongoose** (+ 1 model inline), **23 controllers**, **82 services**, **22 route modules**, **6 job modules** dùng chung `JobLock` + fencing token, **111 Jest tests** (kèm MongoDB Replica Set tests), **21 FrontEnd feature modules** theo design system **Jade** (`#0D9488`/`#0F766E`/`#F5FAF9`/`#163B40`) và **10 Playwright E2E specs**.
- **Thành phần tái sử dụng trực tiếp cho V4:**
  1. **Giữ chỗ 10 phút & Hạn chốt 24h:** `enrollmentService.js`, `expireEnrollmentsJob.js`, `reservationService.js`, `classEnrollmentPolicy.js`.
  2. **PayOS Webhook, Hoàn tiền 4-eyes & Học bổng `MIXED`:** `payosWebhookService.js`, `financialDispatchService.js`, `refundService.js` (`originKey` bỏ qua `WAITING_PARENT` khi hệ thống hủy lớp), `BankProofRegistry.js`, `restoreConsumedScholarship`, `TeacherEarning`/`TeacherSettlement`.
  3. **Liên kết Gia đình & Phân quyền động:** `FamilyInvite`, `FamilyLink`, `FamilyInviteAttempt`, `familyRefundVerificationService.js`, `RolePermission` (16 keys, mặc định `true` trừ khi bị override `false`) và thư viện quét QR **`jsqr`** đã có sẵn trong `FrontEnd/package.json`.
  4. **Đề cương, Tài liệu & Điểm danh:** `SyllabusVersion`, `CurriculumUnit`, `LearningPath`, `GET /api/classes/:id/syllabus` (BE đã có, FE chưa nối), `Session.contents` + `storageService` (magic-byte check + signed URL 300s), `SessionAttendance` + `attendanceCorrectionService`.
  5. **Lớp Demo (`isDemo: true`) & `Review` (đánh giá giáo viên):** Đã tách biệt rõ ràng để V4 cô lập hoàn toàn không làm hỏng.

---

## 2. Những điểm Xung đột & Khoảng trống cốt lõi cần giải quyết ở V4

1. **Sĩ số & Hủy lớp (`Nhóm 1` — `OD-01`):** Hệ thống hiện đặt `DEFAULT_MINIMUM_ENROLLMENT = 3`, chưa có trần `20/35`, và `canContinue` cho phép giáo viên ép mở lớp dù `< 3` người. V4 bắt buộc nâng lên `5` (cố định), áp trần `PAID 5..20 / FREE 5..35`, bắt buộc lớp `DRAFT`/`NEED_CHANGES` đạt chuẩn V4 trước khi nộp duyệt, bảo toàn lớp cũ đã nộp/đang chạy (`"V3"`) và tách riêng `isDemo: true`. *(Lưu ý: chỉ bật tự động hủy lớp V4 sau khi Prompt 03 hoàn tất xử lý chuyển lớp & hoàn học phí).*
2. **Hoàn tiền tức thì vs Cửa sổ 48h Chuyển lớp (`Nhóm 2` — `OD-02`, `OD-03`, `OD-04`):** Tách `enrollmentStatus = "CANCELLED"` (đóng quyền tham gia lớp) và `cancellationChoiceStatus = "PENDING_CHOICE"` trong **48h cố định (không gia hạn, nhắc 12h & 2h, BE check hạn trực tiếp)**. Chỉ `STUDENT` xác nhận chuyển lớp cùng khóa/cùng học phí; tách trạng thái chọn hoàn với `RefundCase.status`; bảo toàn người thanh toán gốc & học bổng không cộng trùng doanh thu.
3. **Đảo chiều Gia đình (`Nhóm 3` — `OD-05`, `OD-06`):** Đảo chiều sang *Học sinh tạo QR -> Phụ huynh quét -> Học sinh xác nhận*, giới hạn tối đa **2 PH `LINKED`** cho liên kết mới (giữ nguyên liên kết hợp lệ cũ & giữ pending cũ 7 ngày); tách quyền xem học tập (`parent.learning`) khỏi CCCD & nghĩa vụ tài chính; chưa áp rule tuổi; Admin hỗ trợ tranh chấp; PH xem 5 chỉ số tài chính nhưng **cấm xem số tài khoản NH/chứng từ của PH khác kể cả khi `financialVerified`**.
4. **Đề cương & Neo dữ liệu khi Đổi lịch (`Nhóm 4`):** `ClassCurriculumTab.tsx` đang bị bỏ rời với thông báo sai rằng BE thiếu API. Hơn nữa khi đổi lịch 1 buổi, hệ thống tạo một **`MAKEUP` `Session` mới**. Vì vậy toàn bộ thực thể LMS mới phải lấy **`classId` làm gốc** và có cơ chế chuyển tiếp `sessionId` sang buổi bù.
5. **Toàn bộ Phân hệ LMS Mới (`Nhóm 5–9`):** Các module LMS/AI cũ (`~7.200 LOC`) đã bị xóa sạch ở đợt audit trước (`docs/audits/chau-remove-lms/`). V4 xây dựng lại sạch sẽ theo chuẩn hiện tại (không dùng lại mô hình `Grade` tách rời, không AI chấm bài, tách biệt hoàn toàn `SessionEvaluation` với `Review` và tách khỏi chặn rút tiền giáo viên).

---

## 3. Kiến trúc & Quy mô phát triển dự kiến

```text
  [Class (V4: 5..20/35)] ---> [Enrollment + 48h Choice] ---> [EnrollmentTransferRequest] ---> [RefundCase / Settlement]
         |                               |
         +-- [SyllabusVersion / CurriculumUnit] <--- [Session (curriculumUnitId + MAKEUP sync)]
         |
         +-- [Assignment] -------> [AssignmentSubmission (versions + GradeHistory)]
         +-- [Assessment] -------> [AssessmentQuestion (select:false)] ---> [AssessmentAttempt (Server Timer)]
         +-- [SessionEvaluation]   (Tied to SessionAttendance; Remind >24h; NO lock TeacherEarning)
         +-- [GradebookConfig (40/60)] + [StudentProgressReview] ---> [Student Hub & Multi-Subject Parent Portal]
```

- **Quy mô Database đề xuất:** Mở rộng có kiểm soát **`7` model hiện có** (`Class`, `Enrollment`, `FamilyInvite`, `FamilyLink`, `Session`, `TeacherEarning`, `RolePermission`) + Tạo mới **`10` model V4** (`EnrollmentTransferRequest`, `Assignment`, `AssignmentSubmission`, `Assessment`, `AssessmentQuestion`, `AssessmentAttempt`, `SessionEvaluation`, `GradebookConfig`, `GradeHistory`, `StudentProgressReview`). Tổng cộng **85 model + 1 inline**.
- **Quy mô API đề xuất:** **`66` endpoint mới + `11` endpoint hiện có mở rộng/điều chỉnh = `77` điểm tích hợp API**, bổ sung **`5` permission keys** vào `RolePermission` (tổng 21 keys).
- **Lộ trình triển khai & Cổng phụ thuộc:** Chia làm **12 giai đoạn (Prompt 01 -> Prompt 12)**; **khóa cổng không kích hoạt tự hủy lớp V4 ở Prompt 02 trước khi Prompt 03 sẵn sàng**; giữ nguyên `financialSettlementJob` (`OD-09`) và không xóa tùy tiện `Message.js` / `StudentPaymentsPage.tsx` (`OD-10`).

---

## 4. Top 5 Rủi ro lớn nhất & Tổng hợp 10 Quyết định Đã Chốt (`OD-01..OD-10`)

### Top 5 Rủi ro kỹ thuật & nghiệp vụ
1. **Nhân đôi `TeacherEarning` hoặc Hoàn tiền kép** khi học sinh chuyển lớp nhiều lần / lớp đích lại bị hủy / PayOS webhook đến muộn.
2. **Kích hoạt tự hủy V4 sớm trước khi có luồng hoàn/chuyển học phí** hoặc tranh chấp slot cuối / hết hạn 48h không gia hạn.
3. **Rò rỉ đáp án đề kiểm tra** hoặc sửa đề sau khi đã có thí sinh làm bài; sửa điểm sau 7 ngày không kiểm soát.
4. **Đánh giá buổi học làm hỏng `endSession`/LiveKit Attendance** hoặc làm đứt gãy dữ liệu khi đổi lịch `MAKEUP`.
5. **Lộ thông tin ngân hàng giữa các phụ huynh**, cộng trùng học phí khi chuyển lớp hoặc ngộ nhận xu hướng kỹ năng khi `< 2` điểm đo.

### Các quyết định đã được chốt chính thức (`16_OPEN_DECISIONS.md`)
- `OD-01` (Chọn **A**): Lớp `PAID 5–20`, `FREE 5–35`; lớp `DRAFT`/`NEED_CHANGES` nâng chuẩn V4 trước submit; bảo toàn lớp cũ đã nộp/đang chạy & Demo.
- `OD-02` (Chọn **A**): Tách `enrollmentStatus = "CANCELLED"` & `cancellationChoiceStatus = "PENDING_CHOICE"`; tách chọn hoàn vs `RefundCase.status`.
- `OD-03` (Chọn **A**): Chỉ `STUDENT` xác nhận chuyển lớp; `PARENT` xem & nhận thông báo; bảo toàn `payerUserId` gốc.
- `OD-04` (Chọn **B**): Cố định **48h không gia hạn**, nhắc **12h & 2h**; chỉ chuyển cùng khóa/cùng mức học phí; BE kiểm tra hạn trực tiếp.
- `OD-05`: Tối đa **2 PH `LINKED`** mới/học sinh; bảo toàn liên kết cũ; tách học tập khỏi CCCD & nghĩa vụ tài chính; Admin hỗ trợ tranh chấp; chưa áp rule tuổi.
- `OD-06` (Chọn **A có điều chỉnh**): PH xem 5 chỉ số tài chính (không đếm trùng), **cấm xem tài khoản NH/chứng từ người khác kể cả khi `financialVerified`**.
- `OD-07` (Chọn **A**): Thang 10, cùng nhóm ngang nhau, 40/60 mặc định, chuyên cần tách riêng, `EXCLUDE_WITH_FLAG`, điểm tạm tính kèm % hoàn thành, cấm `ZERO_AFTER_DEADLINE` hồi tố.
- `OD-08`: Không tự trừ điểm nộp muộn; sửa 7 ngày sau tổng kết có lý do/`GradeHistory`; >7 ngày Admin mở khóa quyền sửa (không sửa thay GV); không gắn doanh thu.
- `OD-09`: Tận dụng `JobLock`, auto-submit 1p, hết hạn 48h & nhắc đánh giá 5p, check hạn trực tiếp BE, nhắc hạn không trùng, **không tự bật `financialSettlementJob`**.
- `OD-10`: Giữ pending gia đình cũ 7 ngày; **không xóa tùy tiện** `Message.js`, `StudentPaymentsPage.tsx` khi chưa kiểm chứng đầy đủ dependency & hồi quy.

---

## 5. Danh mục 17 Tài liệu trong `docs/EDUNITY-V4/`

| STT | Tên tài liệu | Nội dung chính |
|---|---|---|
| 01 | `01_CURRENT_SYSTEM_AUDIT.md` | Khảo sát hiện trạng mã nguồn, test, LMS đã gỡ và bằng chứng code |
| 02 | `02_GAP_ANALYSIS.md` | Ma trận khoảng trống 9 nhóm & 7 xung đột trực tiếp với nghiệp vụ hiện tại |
| 03 | `03_BUSINESS_REQUIREMENTS.md` | Đặc tả chuẩn hóa bộ yêu cầu `BR-*` cho 9 nhóm nghiệp vụ V4 |
| 04 | `04_TEACHER_STUDENT_PARENT_WORKFLOWS.md` | Luồng nghiệp vụ & sơ đồ tuần tự Giáo viên, Học sinh, Phụ huynh, Admin |
| 05 | `05_ENROLLMENT_TRANSFER_REFUND_POLICY.md` | Chính sách sĩ số 5/20/35, phân phiên bản V3/V4, 48h chuyển lớp & 10 case tài chính |
| 06 | `06_FAMILY_LINK_POLICY.md` | Đảo chiều QR gia đình, tối đa 2 PH mới, Admin tranh chấp & bảo mật NH |
| 07 | `07_LEARNING_ASSESSMENT_POLICY.md` | Đề cương, đổi lịch `MAKEUP`, bài tập, kiểm tra, đánh giá buổi, bảng điểm & xu hướng |
| 08 | `08_DATABASE_DESIGN.md` | Thiết kế 7 model mở rộng + 10 model mới, index, transaction & Mermaid ERD |
| 09 | `09_API_CONTRACT.md` | Đặc tả chi tiết 66 API mới + 11 API cập nhật kèm error codes & concurrency |
| 10 | `10_PERMISSION_MATRIX.md` | Ma trận phân quyền 6 roles + Guest & tích hợp 21 keys vào `RolePermission` |
| 11 | `11_UI_UX_DESIGN.md` | Điều hướng, wireframe & đặc tả màn hình đồng bộ giao diện Jade |
| 12 | `12_MIGRATION_COMPATIBILITY.md` | Tương thích dữ liệu V3->V4, `migrationPreflight`, backfill & rollback |
| 13 | `13_SECURITY_AND_RISK_ANALYSIS.md` | Bảo mật chống IDOR/lộ đáp án/race tài chính & phân tích hồi quy 15 phân hệ |
| 14 | `14_TEST_AND_ACCEPTANCE_PLAN.md` | Chiến lược 4 tầng & bộ test case ReplSet, Security, E2E cho 9 nhóm |
| 15 | `15_IMPLEMENTATION_ROADMAP.md` | Kế hoạch 12 Prompt chi tiết, cổng an toàn Prompt 02->03 & tiêu chí nghiệm thu |
| 16 | `16_OPEN_DECISIONS.md` | Sổ chốt chính thức 10 quyết định (`OD-01..OD-10`) & điểm kỹ thuật cần xác minh |
| 17 | `17_EXECUTIVE_SUMMARY.md` | Tóm tắt điều hành toàn bộ kiến trúc phục vụ nghiệm thu & phản biện |
