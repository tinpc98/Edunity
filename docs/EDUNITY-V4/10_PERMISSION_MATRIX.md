# 10 — MA TRẬN PHÂN QUYỀN & PHẠM VI DỮ LIỆU (PERMISSION MATRIX)

---

## 1. Tích hợp vào hệ thống `RolePermission` hiện tại

Hiện tại `BackEnd/src/services/rolePermissionService.js` định nghĩa **6 role** (`ADMIN`, `STUDENT`, `PARENT`, `TEACHER`, `SPONSOR`, `VERIFIER`) và **16 permission key**. V4 mở rộng bảng cấu hình động thành **21 permission key** (bổ sung 5 quyền LMS mới, giữ nguyên cơ chế mặc định `overrides?.[key] !== false` và khóa `version` lạc quan):

### 1.1. Thay đổi & Bổ sung Permission Keys

| Key | Role gán | Nhãn cấu hình | Tình trạng trong V4 | Ghi chú tương thích ngược |
|---|---|---|---|---|
| `student.link` *(hoặc tách/cập nhật nhãn)* | `STUDENT` | Tạo mã QR & xác nhận liên kết phụ huynh | **Cập nhật ngữ nghĩa** | Nếu giữ key `student.link`, chuyển áp dụng cho `POST /student/family/invites` & `POST /student/family/requests/:id/respond`. |
| `parent.invite` | `PARENT` | Quét mã & gửi yêu cầu liên kết con | **Cập nhật ngữ nghĩa** | Chuyển áp dụng cho `POST /parent/family/invite/preview` & `POST /parent/family/requests`. |
| `parent.confirm` | `PARENT` | Hủy yêu cầu liên kết chờ *(hoặc đánh dấu Deprecated sau cutover)* | **Chuyển tiếp V3->V4** | Giữ tạm thời cho pending request V3 còn lại trong thời gian chuyển tiếp (xem `12_MIGRATION_COMPATIBILITY.md`). |
| `parent.children` | `PARENT` | Xem lớp, lịch học và tiến độ cơ bản của con | **Giữ nguyên** | Bảo vệ các route `/parent/children/:studentId` hiện tại. |
| **`parent.learning`** | `PARENT` | **Xem bài tập, kiểm tra, đánh giá buổi học, bảng điểm & tiến độ đa môn của con** | **MỚI** | Độc lập hoàn toàn với `financialVerified` và `parent.refund`; phụ thuộc `FamilyLink.status === "LINKED"`. |
| `parent.payment` | `PARENT` | Thanh toán & xem tổng quan 5 chỉ số tài chính của con | **Giữ & Mở rộng** | Kết hợp `parent.learning` cho bảng tài chính đa môn; cấm lộ tài khoản NH/chứng từ của phụ huynh khác kể cả khi `financialVerified`. |
| `parent.refund` | `PARENT` | Xác nhận & theo dõi hoàn tiền của con | **Giữ nguyên** | Chỉ hoàn tiền chủ động vẫn yêu cầu `financialVerified: true`. |
| `parent.messaging` | `PARENT` | Nhắn tin trực tiếp với GV & Admin | **Giữ nguyên** | Không thay đổi. |
| **`student.learning`** | `STUDENT` | **Học tập, làm bài tập, làm kiểm tra & xem bảng điểm cá nhân** | **MỚI** | Cho phép Admin tạm khóa theo role trong tình huống bảo trì/khẩn cấp. |
| `student.schedule`, `student.refund` | `STUDENT` | Xác nhận đổi lịch & xem hoàn tiền | **Giữ nguyên** | Không thay đổi. |
| **`teacher.evaluation`** | `TEACHER` | **Thực hiện & công bố đánh giá bắt buộc sau buổi học** | **MỚI** | Tách quyền rõ ràng trong ma trận Admin. |
| **`teacher.gradebook`** | `TEACHER` | **Cấu hình trọng số bảng điểm, tổng kết khóa & xuất Excel** | **MỚI** | Chỉ áp dụng cho lớp GV sở hữu. |
| `teacher.schedule` | `TEACHER` | Đề nghị đổi lịch buổi học/lớp | **Giữ nguyên** | Không thay đổi. |
| **`admin.learning`** | `ADMIN` | **Giám sát đánh giá buổi học, audit điểm & mở quyền sửa điểm sau 7 ngày** | **MỚI** | Chỉ đọc/kiểm toán + mở khóa quyền sửa cho GV quá hạn 7 ngày, **không** sửa điểm thay GV. |
| `admin.schedule`, `admin.family`, `admin.refund`, `admin.permissions` | `ADMIN` | Vận hành hệ thống & phân quyền (`admin.permissions` cố định) | **Giữ nguyên** | Bảo toàn cơ chế 4-eyes & `fixedRoles`. |
| `sponsor.contributions`, `verifier.dossiers` | `SPONSOR`, `VERIFIER` | Tài trợ & Xác minh hồ sơ học bổng | **Giữ nguyên** | Hoàn toàn cách ly khỏi dữ liệu học tập V4. |

---

## 2. Ma trận Phân quyền chi tiết trên toàn bộ Tài nguyên V4

Ký hiệu: **C** (Create), **R** (Read), **U** (Update), **D** (Delete/Revoke), **G** (Grade/Review), **X** (Không có quyền — trả `403 FORBIDDEN` hoặc `404 NOT_FOUND`).

| Tài nguyên / Nghiệp vụ | `ADMIN` | `TEACHER` | `STUDENT` | `PARENT` | `VERIFIER` | `SPONSOR` | `GUEST` | Ràng buộc sở hữu & Phạm vi dữ liệu tại Backend |
|---|---|---|---|---|---|---|---|---|
| **Cấu hình sĩ số V4 (`5..20/35`) & Hủy <5** | R (Giám sát) | C/U (Lớp mình, không được chọn `CONTINUE` ở V4) | R (Xem công khai, ĐK vào) | R (Xem công khai, Thanh toán thay) | X | X | R (Xem lớp `OPEN`) | GV chỉ thao tác `Class.teacherId === user.id`; khóa `isDemo` khỏi quy tắc 5/20/35. |
| **Chuyển lớp & Hoàn tiền 48h** | R (Giám sát + xử lý `RefundCase` 4-eyes) | R (Xem sĩ số mới/hủy, **không** biết lý do tài chính HS) | C (Chủ động chọn Chuyển lớp hoặc Hoàn tiền trong 48h cố định) | R (Xem trạng thái & nhận thông báo, **không** chuyển lớp thay HS) | X | X | X | Chỉ `studentId === enrollment.studentId` xác nhận chuyển lớp (`OD-03`); Backend check deadline 48h trực tiếp (`OD-04`). |
| **Liên kết Gia đình (Đảo chiều)** | R + G (`admin.family` duyệt `RefundVerification` & `resolve-dispute`) | R (Chỉ list HS trong lớp mình + nhắn tin phụ huynh liên kết) | C (Tạo QR/mã) + G (Duyệt/Từ chối tối đa 2 PH mới) + D (Hủy mã/Hủy liên kết) | R (`previewInvite` masked) + C (Gửi request) + D (Hủy `PENDING` / Gỡ liên kết) | X | X | X | Giới hạn 2 PH `LINKED` cho liên kết mới (giữ nguyên liên kết hợp lệ cũ); chưa áp rule tuổi (`OD-05`); kiểm tra `FamilyLink` live tại Backend. |
| **Đề cương lớp (`SyllabusVersion`, `CurriculumUnit`)** | C/R/U/D (Quản trị khóa & bản nháp) | R (Lớp/Khóa mình) + U (`session-unit-mapping`) | R (Lớp `OPEN` hoặc lớp đã ĐK) | R (Lớp con đã ĐK, cần `LINKED`) | X | X | R (Lớp `OPEN` & Khóa `ACTIVE`) | Public & Guest chỉ thấy `toPublicCurriculumUnit`; ẩn ghi chú nội bộ Admin. |
| **Tài liệu buổi học (`Session.contents`)** | R | C/R/D (Buổi lớp mình) | R (Đã ĐK lớp hoặc Demo hợp lệ) | R *(Mở rộng đọc tên tài liệu hoặc qua con)* | X | X | X | Signed URL 300s kiểm tra quyền sở hữu tại `fileController.createSignedUrl` + `listSessionMaterials`. |
| **Bài tập (`Assignment`)** | R (Kiểm toán) | C/R/U/D (Chỉ lớp mình) | R (Chỉ lớp `CONFIRMED|COMPLETED`, đã `publishAt`) | R (Chỉ bài đã `PUBLISHED` của con `LINKED`, **không** nộp bài) | X | X | X | Xác minh `Enrollment` hợp lệ trước khi phát signed URL tải file đính kèm đề bài. |
| **Bài nộp (`AssignmentSubmission`)** | R (Khiếu nại/Audit) | R + G (Chấm, trả làm lại, công bố điểm lớp mình) | C/R (Chỉ bài của **chính mình**, xem điểm khi `PUBLISHED`) | R (Chỉ xem trạng thái + điểm/nhận xét **đã `PUBLISHED`** của con `LINKED`) | X | X | X | Tuyệt đối chống IDOR: `submission.studentId === user.id` (HS) hoặc `assertLinkedChild` (PH); ẩn `score` khi `GRADED_DRAFT`. |
| **Đề & Câu hỏi kiểm tra (`Assessment`, `AssessmentQuestion`)** | R (Audit) | C/R/U/D (Chỉ lớp mình; khóa khi có attempt) | R (Đề `PUBLISHED`, **TUYỆT ĐỐI ẨN** `correctAnswerKey` & `explanation` khi chưa được công bố) | R (Chỉ tên đề & kết quả **đã công bố** của con `LINKED`) | X | X | X | Schema `select: false` trên `correctAnswerKey`/`explanation`; chặn `Assessment.lockedForEditAt !== null`. |
| **Lượt làm kiểm tra (`AssessmentAttempt`)** | R (Audit) | R + G (Chấm `SHORT_ANSWER`, công bố kết quả) | C/R/U (Chỉ lượt của **chính mình**, lưu đáp án trong thời hạn server) | R (Chỉ điểm/kết quả **đã công bố** của con `LINKED`, **CẤM** làm/nộp bài thay con) | X | X | X | Không bao giờ tin đồng hồ client; CAS `status === "IN_PROGRESS"`; chống xem attempt của HS khác (`404`/`403`). |
| **Đánh giá sau buổi học (`SessionEvaluation`)** | R (Báo cáo tuân thủ >24h) | C/R/U/G (Chỉ buổi lớp mình đã `COMPLETED`) | R (Chỉ nhận xét **đã `PUBLISHED`** của bản thân) | R (Chỉ nhận xét **đã `PUBLISHED`** của con `LINKED`) | X | X | X | Hoàn toàn tách biệt với `Review` (HS đánh giá GV); PH xem được không cần `financialVerified`. |
| **Bảng điểm, `GradeHistory`, Tổng kết (`GradebookConfig`, `StudentProgressReview`)** | R (Audit `GradeHistory`) + Mở khóa sửa >7d (`gradebook-unlock`) | C/R/U/G (Cấu hình trọng số lớp mình, xuất Excel, chốt tổng kết, sửa <=7d) | R (Chỉ bảng điểm cá nhân & tổng kết **đã công bố** của bản thân) | R (Chỉ bảng điểm & tổng kết **đã công bố** của con `LINKED`) | X | X | X | **Admin KHÔNG sửa điểm thay GV**; sau 7 ngày tổng kết chỉ mở khóa quyền cho GV tự sửa (`OD-08`). |
| **Tiến độ đa môn & Tài chính con** | R (`overview` toàn hệ thống) | R (Phân tích lớp mình dạy + cờ cần hỗ trợ) | R (Trang Học tập cá nhân đa môn) | R (`parent.learning` cho học tập; `parent.payment` cho 5 chỉ số tài chính không đếm trùng) | X | X | X | PH **không** xem số tài khoản NH/chứng từ của PH khác dù `financialVerified` (`OD-06`); `VERIFIER`/`SPONSOR` bị chặn 100% khỏi dữ liệu học tập. |

---

## 3. Quy tắc kiểm soát truy cập bắt buộc tại Backend (Defense-in-Depth)

1. **Không bao giờ chỉ ẩn nút trên Frontend:** Mọi API route đều phải gắn cặp middleware `[authMiddleware, requireRole(...), requirePermission(...)]` **và** kiểm tra quan hệ sở hữu thực tế ở tầng Service (`assertTeacherOwnsClass`, `assertStudentEnrolled`, `familyLinkService.assertLinkedChild`, `fileOwnershipCheck`).
2. **Kiểm tra `FamilyLink` tại thời điểm truy cập (Live Verification):** Không nhúng danh sách `childIds` vào JWT; mọi request của `PARENT` phải truy vấn `FamilyLink` (`status: "LINKED"`) + kiểm tra `User.status === "ACTIVE"` cả cha mẹ lẫn con, nên khi học sinh/phụ huynh vừa gỡ liên kết là quyền xem bị ngắt ngay tức thì.
3. **Bảo vệ dữ liệu học sinh khác (Anti-IDOR):**
   - Dùng chung thông báo lỗi `404 NOT_FOUND` hoặc `403 FORBIDDEN` không rò rỉ thông tin tồn tại của ID.
   - Học sinh gọi `/api/student/assignments/:id`, `/api/student/attempts/:id/result`, `/api/student/classes/:id/grades` luôn lọc theo `studentId: req.user.id` ngay trong câu query MongoDB (`findOne({ _id, studentId: req.user.id })`), không fetch rồi mới check!
4. **Cách ly tuyệt đối `VERIFIER` và `SPONSOR`:**
   - Tổ chức xác minh (`VERIFIER`) chỉ có quyền trên quy trình hồ sơ hoàn cảnh học bổng (`verifier.dossiers`). Ngay cả khi một học sinh vừa nhận học bổng vừa học trong lớp V4, `VERIFIER` **tuyệt đối không** xem được điểm số, bài tập, bài kiểm tra hay nhận xét giáo viên của học sinh đó.
