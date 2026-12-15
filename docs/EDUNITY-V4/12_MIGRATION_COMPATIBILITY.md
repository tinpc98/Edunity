# 12 — KHẢ NĂNG TƯƠNG THÍCH & KẾ HOẠCH MIGRATION DỮ LIỆU (MIGRATION & COMPATIBILITY)

> **Nguyên tắc Prompt 01:** Không chạy migration, seed hoặc đụng database trong giai đoạn khảo sát. Tài liệu này định nghĩa kế hoạch chuyển đổi không gián đoạn (Zero-Downtime Backfill & Cutover Plan) sẽ thực thi ở các Prompt triển khai tương ứng (chủ yếu Prompt 02, 03, 04, 05).

---

## 1. Chiến lược tương thích ngược theo từng phân hệ

### 1.1. Chính sách Lớp học V3 vs V4, Điều kiện bật Tự hủy & Lớp Demo (Prompt 02 -> Prompt 03)
- **Hiện trạng dữ liệu:** Các `Class` hiện tại chưa có trường `enrollmentPolicyVersion`, đa số dùng `minimumEnrollment: 3` (hoặc tùy chỉnh >= 1), `capacity` không bị giới hạn 20/35; có 1 lớp `isDemo: true` với `capacity: 100, status: "DRAFT", minimumEnrollment: null`.
- **Chiến lược tương thích (`OD-01`):**
  - Khi deploy code V4: mọi lớp đang ở `DRAFT` hoặc `NEED_CHANGES` bắt buộc phải chuyển/đáp ứng chuẩn V4 (`PAID 5..20`, `FREE 5..35`, `min=5`) trước khi giáo viên bấm nộp duyệt (`submit`). Các lớp cũ đã ở trạng thái `PENDING_APPROVAL`, `OPEN`, `IN_PROGRESS`, `COMPLETED`, `CANCELLED` tiếp tục bảo toàn chính sách `"V3"`.
  - **Cổng an toàn triển khai (Critical Release Gate):** Tuyệt đối **không kích hoạt chính sách tự động hủy lớp V4** khi quy trình chuyển lớp & xử lý hoàn/chuyển học phí tương ứng ở Prompt 03 chưa sẵn sàng và chưa qua kiểm thử tích hợp.
  - **Lớp Demo (`isDemo: true`):** Luôn đánh dấu bỏ qua toàn bộ rule min/max/24h/LMS trong `classEnrollmentPolicy.js`, `teacherClassService.js`, `classEnrollmentService.js`.
  - **Migration script idempotent:** Backfill `{ enrollmentPolicyVersion: { $exists: false } } -> { $set: { enrollmentPolicyVersion: "V3" } }` theo từng batch 500 bản ghi để đồng nhất schema.

### 1.2. Liên kết Gia đình Đảo chiều & Mã mời / Yêu cầu cũ (Prompt 04 — `OD-05`, `OD-10`)
- **Tài liệu hiện có trên DB:**
  - Các `FamilyLink` trạng thái `LINKED`, `DECLINED`, `CANCELLED`, `REMOVED`: **Bảo toàn 100%**, **không tự động xóa** liên kết hợp lệ cũ (kể cả khi một học sinh cũ đang có > 2 phụ huynh `LINKED`). Giới hạn tối đa `2` phụ huynh `LINKED` chỉ áp dụng cho các **liên kết mới**. Backfill thêm `initiatedByRole: "STUDENT_CLAIM"` nếu chưa có để giữ dấu vết lịch sử.
  - Các `FamilyInvite` cũ (do Phụ huynh tạo trước khi deploy V4, TTL 10 phút): Vì thời hạn tối đa chỉ 10 phút, cho hết hạn tự nhiên hoặc thu hồi mã chưa dùng cũ kèm thông báo hướng dẫn tạo mã từ phía Học sinh.
  - Các `FamilyLink` đang `PENDING` từ luồng cũ (do Học sinh đã gửi trước thời điểm deploy, đang chờ Phụ huynh duyệt): **Duy trì xử lý trong 7 ngày chuyển tiếp** qua handler legacy có điều kiện `initiatedByRole === "STUDENT_CLAIM"`, sau 7 ngày mới đóng các yêu cầu cũ còn tồn sang `CANCELLED` (`reason: "FLOW_MIGRATED"`).

Prompt 04 sử dụng mốc UTC `FAMILY_LINK_V4_ACTIVATED_AT` chung cho Backend. Chạy `node scripts/familyV4Preflight.js` từ `BackEnd` để kiểm tra replica set, index và thống kê trước khi bật. Mặc định là dry-run. Khi cần dừng nhận yêu cầu mới sau khi đã kích hoạt, giữ nguyên mốc và dùng `FAMILY_LINK_V4_PAUSED=true`. Chi tiết triển khai và quay lui nằm trong [báo cáo Prompt 04](PROMPT-04/05_LEGACY_COMPATIBILITY.md).

### 1.3. Phân quyền động `RolePermission` (Prompt 04 & 09/10)
- **Cơ chế mặc định hiện hành (`rolePermissionService.js:30`):** `overrides?.[action.key] !== false`.
- **Lợi thế tương thích tự động:** Khi thêm 5 permission key mới (`student.learning`, `parent.learning`, `teacher.evaluation`, `teacher.gradebook`, `admin.learning`) vào mảng `definitions`, tài liệu `RolePermission` `_id: "system"` hiện có trong DB **tự động bật mặc định `true`** cho các key mới mà không đòi hỏi Admin phải nhấn lưu lại ngay lúc deploy!
- **Lưu ý quan trọng khi đổi chiều `student.link` / `parent.invite` / `parent.confirm`:**
  - Nếu Admin từng tắt (`false`) `parent.invite` hoặc `student.link` ở V3, cần cập nhật nhãn mô tả rõ ràng trong `rolePermissionService.js` (và thông báo Admin trong release note) hoặc di trú key an toàn tránh hiểu nhầm chiều cũ/mới.

### 1.4. `Session`, `SyllabusVersion`, `CurriculumUnit` & Dữ liệu cũ (Prompt 05)
- Lớp học cũ không có `syllabusVersionId` (legacy `Course.syllabus` text):
  - API `GET /api/classes/:id/curriculum-overview` xử lý uyển chuyển 3 chế độ giống `getPublishedSyllabus` (`VERSIONED` / `LEGACY` / `NONE`) để **không trả lỗi 404 làm gãy màn hình** đối với lớp cũ tạo trước tính năng `CUR-12`.
- `Session` cũ không có `curriculumUnitId`: trả `curriculumUnitId: null`, hiển thị ở nhóm `"Buổi học chưa gắn chuyên đề"` trên giao diện lớp học cũ.
- `Session.status === "COMPLETED"` trước thời điểm bật V4: giữ `evaluationRequired: false` mặc định (không tự sinh hàng nghìn bản ghi thiếu đánh giá giả cho các buổi học đã dạy từ tháng trước!). Chỉ các buổi `COMPLETED` sau mốc kích hoạt V4 (trên lớp V4 hoặc lớp được bật cờ `evaluationRequired`) mới áp dụng bắt buộc đánh giá & nhắc nhở 24h!

### 1.5. Tàn dư LMS cũ & Cron Jobs nền (`OD-09`, `OD-10`)
- **Không xóa tùy tiện tàn dư LMS cũ:** Dù khảo sát phát hiện `BackEnd/src/models/Message.js` vẫn import `MESSAGE_MODERATION_STATUSES` (không còn trong `constants.js`) và `FrontEnd/src/features/student/payments/StudentPaymentsPage.tsx` chưa gắn route, tuyệt đối **không chỉnh sửa hay xóa tùy tiện** các file này nếu chưa xác minh đầy đủ toàn bộ dependency, import, route, script và chạy kiểm thử hồi quy thành công.
- **Bảo toàn cơ chế giải ngân & `financialSettlementJob` (`OD-09`):** Không tự ý bật tự động `financialSettlementJob.startFinancialSettlementJob()` trong `server.js` hay sửa cơ chế payout/settlement khi nâng cấp V4; giữ nguyên quy trình kích hoạt/xác minh riêng với nhóm BackEnd. Các cron V4 (auto-submit kiểm tra 1 phút, chuyển lớp hết hạn 48h & nhắc đánh giá 24h mỗi 5 phút) đều chạy qua `JobLock` và `dedupeKey`.

---

## 2. Kế hoạch Tạo Index & Kiểm tra Preflight (`migrationPreflight.js`)

Edunity hiện đã có script `BackEnd/scripts/migrationPreflight.js` và test `BackEnd/tests/schemaInventory.test.js` (`EXPECTED_MODELS`). Vì vậy:
1. Mỗi prompt tạo model mới **bắt buộc đồng bộ** cập nhật:
   - `BackEnd/src/models/index.js`
   - `BackEnd/tests/schemaInventory.test.js` (`EXPECTED_MODELS`)
   - `BackEnd/scripts/migrationPreflight.js` (`UNIQUE_INDEX_SPECS` — bổ sung toàn bộ unique index mới như `EnrollmentTransferRequest.sourceEnrollmentId`, `AssignmentSubmission (assignmentId, studentId)`, `AssessmentAttempt (assessmentId, studentId)` `IN_PROGRESS`, `SessionEvaluation (sessionId, studentId)`, `GradebookConfig.classId`, `StudentProgressReview` `FINAL_SUMMARY`).
2. **Thứ tự deploy chuẩn an toàn trên Production:**
   - **Bước 1:** Chạy preflight check đối với các collection hiện tại (`Class`, `Enrollment`, `FamilyInvite`, `FamilyLink`, `Session`, `TeacherEarning`).
   - **Bước 2:** Tạo index cho collection mới (rỗng -> tạo ngay tức thì `0ms`) và tạo index bổ sung có tính chất `background` / partial trên collection hiện hữu (`Enrollment.cancellationChoiceStatus`, `Session.evaluationRequired`, `FamilyInvite.studentId`).
   - **Bước 3:** Deploy code BackEnd (có cơ chế feature flag hoặc version check `enrollmentPolicyVersion === "V4"`).
   - **Bước 4:** Chạy script backfill không phá hủy (`enrollmentPolicyVersion: "V3"`, `FamilyInvite.initiatorRole: "PARENT"`, `FamilyLink.initiatedByRole: "STUDENT_CLAIM"`).
   - **Bước 5:** Deploy FrontEnd đồng bộ và verify bằng smoke tests read-only.

---

## 3. Kế hoạch Rollback tổng thể

| Tình huống sự cố sau deploy | Hành động Rollback an toàn (Không mất dữ liệu tài chính) |
|---|---|
| Lỗi ở Nhóm 1 (tạo/chốt lớp V4) | Tắt feature flag `V4_ENROLLMENT_POLICY_ENABLED=false` (mặc định tạo lớp lại dùng rule cũ hoặc nới ngưỡng), các lớp V4 đã tạo vẫn giữ `minimumEnrollment = 5` an toàn. |
| Lỗi ở Nhóm 2 (luồng Chuyển lớp 48h) | Đưa cron hết hạn 48h về chế độ pause an toàn hoặc chuyển các `PENDING_CHOICE` sang `queueClassCancellationRefund` chuẩn V3 (bảo đảm không kẹt tiền người học; **không** rollback ngược các `Enrollment` đã chuyển lớp thành công). |
| Lỗi ở Nhóm 3 (đảo chiều QR) | Vì dùng chung `FamilyInvite`/`FamilyLink`, mọi liên kết `LINKED` đã tạo không mất; giữ endpoint trả lời legacy nếu cần hạ bản giao diện. |
| Lỗi ở Nhóm 5–9 (LMS / Gradebook) | Tắt từng module quyền qua `PUT /api/admin/permissions` (`student.learning: false`, `parent.learning: false`, `teacher.evaluation: false`, `teacher.gradebook: false`) để vô hiệu hóa tức thì ngay trên production **mà không cần rollback database**! |
