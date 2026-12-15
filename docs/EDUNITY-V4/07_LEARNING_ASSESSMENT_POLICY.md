# 07 — CHÍNH SÁCH ĐỀ CƯƠNG, HỌC TẬP, KIỂM TRA, ĐÁNH GIÁ & BẢNG ĐIỂM (NHÓM 4–9)

---

## 1. Đề cương, Neo dữ liệu bền vững & Đổi lịch/Học bù (Nhóm 4)

### 1.1. Tận dụng kiến trúc hiện có & Sửa đứt gãy Frontend
- **Backend hiện có (`courseCatalogRoutes.js`, `syllabusService.js`, `learningPathService.js`):** Đã có `SyllabusVersion`, `CurriculumUnit`, `GET /api/classes/:id/syllabus`, `GET /api/courses/:id/syllabus`, `GET /api/learning-paths`.
- **Sửa lỗi Frontend (`ClassDetailPage.tsx`, `ClassCurriculumTab.tsx`):** Gắn tab Đề cương thực sự vào `ClassDetailPage.tsx`, `TeacherClassDetailPage.tsx`, và `StudentClassSessionsPage.tsx`, gọi `GET /api/classes/:id/syllabus` + `GET /api/classes/:id/curriculum-overview` để hiển thị chương, chuyên đề, mục tiêu kiến thức/kỹ năng và danh sách tài liệu `Session.contents` theo từng buổi/chuyên đề.
- **Không tạo bảng tài liệu thừa:** Tài liệu học tập chính thức của buổi học tiếp tục lưu qua `Session.contents` (`SESSION_MATERIAL`, max 20MB, tối đa 10 file/buổi, signed URL 300s). Các tài liệu đề bài/bài nộp riêng cho `Assignment` sử dụng trực tiếp `storageService` với `purpose` mới (`ASSIGNMENT_ATTACHMENT`, `SUBMISSION_FILE`).

### 1.2. Nguyên tắc bất biến khi Đổi lịch, Học bù hoặc Tái lập buổi học
Vì `sessionIncidentService.reviewRescheduleRequest` tạo một **`Session` mới (`MAKEUP`)** và đánh dấu `Session` cũ là `RESCHEDULED` (`rescheduledToSessionId` trỏ tới buổi mới), còn `teacherClassService` có thể xóa/sinh lại buổi học khi lớp còn `DRAFT`/`NEED_CHANGES`:
1. **`classId` là gốc neo chính (Primary Scope):** Mọi `Assignment`, `Assessment`, `SessionEvaluation`, `GradebookConfig`, `StudentProgressReview` đều bắt buộc lưu `classId` làm trường định danh sở hữu chính.
2. **Liên kết `curriculumUnitId` & `sessionId` linh hoạt:**
   - `Assignment` và `Assessment` lưu thêm `curriculumUnitId` (tùy chọn) và `sessionId` (ngữ cảnh buổi học, tùy chọn).
   - **Khi `Session` A được duyệt đổi lịch sang `Session` B (`MAKEUP`)** trong cùng transaction `reviewRescheduleRequest`:
     - Tự động cập nhật tham chiếu `sessionId: A -> B` (và lưu `originalSessionId: A`) cho các `Assignment`, `Assessment` còn mở/sắp tới gắn với buổi A, và sao chép `curriculumUnitId` từ A sang B.
     - Nếu `AssessmentAttempt` hoặc `AssignmentSubmission` đã phát sinh trên buổi A (hiếm nhưng có thể xảy ra với bài giao trước đó), dữ liệu bài làm vẫn gắn với `assignmentId`/`assessmentId` thuộc `classId` -> **không bao giờ bị mất** hay cô lập khỏi bảng điểm lớp!
     - Với `SessionEvaluation`: chỉ phát sinh sau khi buổi thực tế diễn ra và `COMPLETED`; buổi bị `RESCHEDULED` (không diễn ra) không yêu cầu đánh giá; buổi bù B khi `COMPLETED` mới sinh `SessionEvaluation`.
   - **Khi lớp `DRAFT`/`NEED_CHANGES` xóa buổi học:** Chặn xóa `Session` nếu lỡ có dữ liệu LMS gắn trực tiếp, hoặc tự động set `sessionId = null` (giữ bài tập/kiểm tra ở cấp `classId`) thay vì xóa theo tầng (cascade delete).

### 1.3. Cô lập dữ liệu Demo (`isDemo`)
- Lớp demo (`Class.isDemo === true`) được gắn cờ `isDemo: true` trên mọi thực thể con (nếu có dữ liệu mẫu trình diễn).
- Tuyệt đối không tổng hợp dữ liệu của lớp `isDemo === true` vào: `ParentChildProgressPage`, `StudentLearningOverview`, `GradeHistory` thật, hay báo cáo chất lượng giáo viên của Admin.

---

## 2. Bài tập về nhà & Chấm bài (Nhóm 5)

### 2.1. Vòng đời trạng thái Bài tập (`Assignment.status`) & Bài nộp (`AssignmentSubmission`)

| Trạng thái Bài tập (`Assignment.status`) | Ý nghĩa & Quy tắc |
|---|---|
| `DRAFT` | Giáo viên đang soạn; học sinh/phụ huynh không thấy |
| `SCHEDULED` *(tùy chọn)* hoặc `PUBLISHED` | Công bố cho học sinh của lớp (hoặc khi `now >= publishAt`) |
| `CLOSED` | Đã đóng nhận bài (hết hạn & không cho nộp muộn hoặc GV đóng tay) |
| `ARCHIVED` | Lưu trữ, ẩn khỏi danh sách cần làm |

**Phân biệt trạng thái hiển thị chi tiết từng học sinh (`submissionDisplayState`):**
1. **`NOT_SUBMITTED`**: Chưa nộp (kèm `OVERDUE` nếu `now > dueAt`).
2. **`SUBMITTED_PENDING_GRADE`**: Đã nộp (hoặc vừa nộp lại `RESUBMITTED`), đang chờ giáo viên chấm.
3. **`RETURNED_FOR_REVISION`**: Giáo viên yêu cầu học sinh làm lại (giữ lại phiên bản cũ trong `versions[]`, mở quyền nộp phiên bản kế tiếp kể cả khi cần gia hạn hoặc theo cấu hình `allowResubmission`).
4. **`GRADED_DRAFT`**: Giáo viên đã nhập điểm/nhận xét nháp nhưng chưa công bố (học sinh/phụ huynh vẫn chỉ thấy `"Đang chấm"` — tuyệt đối không lộ điểm nháp!).
5. **`PUBLISHED`**: Đã công bố điểm & nhận xét (học sinh & phụ huynh liên kết đều xem được).

### 2.2. Quản lý phiên bản bài nộp, Nộp muộn & Bảo mật
- Mỗi `AssignmentSubmission` có 1 document gốc theo cặp unique `(assignmentId, studentId)`, lưu mảng `versions[]` (mỗi lần nộp tăng `versionNumber = 1, 2, ...`, lưu `submittedAt`, `isLate`, `textContent`, `attachments[]`, `revisionNote`) và trỏ tới kết quả chấm của phiên bản hiệu lực mới nhất (`activeVersionNumber`). Giới hạn an toàn ví dụ tối đa 10 phiên bản/bài tập (hoặc theo cấu hình `maxAttempts`).
- **Quy tắc nộp muộn (`OD-08`):** Nếu `now > dueAt`: nếu `allowLateSubmission === false` -> từ chối `409 ASSIGNMENT_DEADLINE_PASSED`; nếu `true` -> cho nộp, đánh dấu `isLate: true` và `lateMinutes`, **tuyệt đối không tự động trừ điểm nộp muộn** (giáo viên tự cân nhắc khi chấm tay).
- **Sửa điểm sau công bố & Tổng kết (`OD-08`):** Trong vòng **7 ngày** kể từ khi công bố tổng kết khóa học (`FINAL_SUMMARY`), giáo viên được phép chỉnh sửa điểm kèm **lý do bắt buộc** và ghi `GradeHistory`; hệ thống tự cập nhật tổng kết và thông báo cho học sinh & phụ huynh. **Quá 7 ngày**, chức năng tự sửa của GV bị khóa (`409 GRADE_EDIT_WINDOW_EXPIRED`); Admin hỗ trợ **mở quyền/cửa sổ chỉnh sửa tạm thời** (`editUnlockUntil`) cho giáo viên chứ **không** trực tiếp sửa điểm thay giáo viên. Quy trình sửa điểm **không** gắn với giải ngân doanh thu (`TeacherEarning`).
- **Bảo mật file (`storageService`):** File đính kèm đề bài (`ASSIGNMENT_ATTACHMENT`, GV upload) và bài nộp (`SUBMISSION_FILE`, HS upload, tối đa 10–20MB, ảnh/PDF/Word/văn bản) chỉ lấy signed URL 300s sau khi Backend xác minh người gọi đúng quyền trên `classId` / `studentId`.

---

## 3. Kiểm tra trực tuyến (Nhóm 6)

### 3.1. Chuẩn đề thi, Câu hỏi & Chống sửa đề sai lệch
- **5 loại đề (`assessmentType`):** `DIAGNOSTIC_PRE` (đầu khóa), `MID_SESSION` (giữa buổi), `POST_SESSION` (cuối buổi), `UNIT_QUIZ` (theo chuyên đề), `FINAL_EXAM` (cuối khóa).
- **3 loại câu hỏi (`questionType`):**
  1. `SINGLE_CHOICE`: chọn 1 đáp án đúng (`options[]` >= 2 lựa chọn, 1 `correctAnswerKey`), chấm tự động.
  2. `TRUE_FALSE`: đúng/sai (`correctAnswerKey`: `"TRUE"` | `"FALSE"`), chấm tự động.
  3. `SHORT_ANSWER`: trả lời ngắn / tự luận đơn giản, **giáo viên chấm thủ công** (gán điểm `0..question.points` + nhận xét từng câu).
- **Khóa bảo vệ tính toàn vẹn (`Immutable-on-First-Attempt`):**
  - Khi đề kiểm tra phát sinh lượt làm bài đầu tiên (`AssessmentAttempt`), set `Assessment.lockedForEditAt = now`. Từ lúc này **cấm** thêm/xóa câu hỏi, đổi `points`, đổi `correctAnswerKey` hay đổi `durationMinutes` của đề này (`409 ASSESSMENT_LOCKED_AFTER_ATTEMPT`). Nếu muốn chỉnh sửa, giáo viên nhân bản thành phiên bản mới (`versionNumber + 1`) hoặc sửa lỗi hiển thị bằng đính chính riêng.
  - Ngoài ra, lúc tạo `AssessmentAttempt`, Backend lưu `questionSnapshot` (ID câu hỏi, điểm tối đa từng câu, đáp án chọn) để chấm điểm hoàn toàn nhất quán.

### 3.2. Kiểm soát đồng hồ Server, Khôi phục bài & Chống lộ đáp án
- **Ẩn đáp án tuyệt đối:** Schema `AssessmentQuestion` đánh dấu `correctAnswerKey` và `explanation` là **`select: false`**. Các API học sinh (`GET /student/assessments/:id`, `POST /attempts`, `PUT /answers`) **tuyệt đối không** select 2 trường này! Chỉ khi học sinh đã hoàn tất bài **và** thỏa mãn `showResultPolicy` (`IMMEDIATE_AFTER_SUBMIT` khi không có tự luận chờ chấm, `AFTER_CLOSE` khi `now >= closeAt`, hoặc `AFTER_GRADE_PUBLISH` khi GV công bố), `GET /student/attempts/:attemptId/result` mới trả đáp án đúng.
- **Thời gian do Backend quyết định:**
  - Khi `POST /student/assessments/:assessmentId/attempts`, kiểm tra `openAt <= now < closeAt`, số lượt đã dùng `< maxAttempts` (mặc định `1`), và không có attempt nào đang `IN_PROGRESS` (nếu có -> trả lại đúng attempt đang làm dở để khôi phục!).
  - Tính `serverExpiresAt = new Date(Math.min(now.getTime() + durationMinutes * 60000, closeAt.getTime()))`.
- **Auto-save & Nộp bài an toàn:**
  - `PUT /student/attempts/:attemptId/answers` dùng CAS `status === "IN_PROGRESS"` và `now <= serverExpiresAt + GRACE_NETWORK_MS` (ví dụ 15 giây grace cho độ trễ mạng lúc hết giờ!). Frontend auto-save mỗi 5–10 giây & mỗi lần chuyển câu -> F5 / tải lại trang sẽ đọc lại toàn bộ `answers[]` đã lưu và `remainingSeconds = max(0, serverExpiresAt - now)` từ server.
  - `POST /student/attempts/:attemptId/submit` dùng CAS nguyên tử `findOneAndUpdate({ _id, status: "IN_PROGRESS" }, { $set: { status: nextStatus, submittedAt: now } })`: idempotent (nếu client retry 2 lần hoặc trùng nhịp với cron `AUTO_SUBMITTED`, chỉ xử lý chấm đúng 1 lần!).
  - **Auto-submit Job:** Cron mỗi 1 phút quét `{ status: "IN_PROGRESS", serverExpiresAt: { $lte: now - GRACE_NETWORK_MS } }` để tự động chấm MCQ/True-False và chốt `AUTO_SUBMITTED` (hoặc `PENDING_MANUAL_GRADE` nếu đề có câu tự luận).

---

## 4. Đánh giá bắt buộc sau từng buổi học (Nhóm 7)

### 4.1. Luật ghép cặp Điểm danh – Đánh giá (`SessionAttendance <-> SessionEvaluation`)
- Khi buổi học không phải Demo kết thúc (`endSession` hoặc auto-end trong `sessionLifecycleJob` đưa `Session.status` thành `COMPLETED`):
  - Lấy toàn bộ học sinh hợp lệ của buổi học (`Enrollment CONFIRMED` có hiệu lực tại buổi, trừ học sinh đã được duyệt nghỉ buổi `hasApprovedLeave`).
  - Đối chiếu `SessionAttendance`:
    - `PRESENT` hoặc `LATE`: tạo `SessionEvaluation` với `status: "PENDING"` -> tính vào số lượng **cần đánh giá**.
    - `ABSENT` hoặc `EXCUSED`: tạo `SessionEvaluation` với `status: "NOT_EVALUATED_ABSENT"`, hiển thị **"Vắng – chưa đánh giá"**, `masteryLevel: null`, **không tự ghi 0 điểm** và **không tính là thiếu đánh giá của giáo viên**.
- **Khi điểm danh bị điều chỉnh sau buổi (`attendanceCorrectionService`):**
  - Nếu Admin duyệt sửa từ `ABSENT/EXCUSED` -> `PRESENT/LATE`: tự động chuyển `SessionEvaluation` từ `NOT_EVALUATED_ABSENT` sang `PENDING` và thông báo giáo viên đánh giá bổ sung.
  - Nếu sửa từ `PRESENT/LATE` -> `ABSENT/EXCUSED`: chuyển sang `NOT_EVALUATED_ABSENT` (giữ bản ghi nháp cũ trong `editHistory` nếu từng có, nhưng không hiển thị đánh giá sai là có mặt).
- **Khi học sinh chuyển lớp (`TRANSFERRED`):** Nhận xét các buổi học đã diễn ra ở lớp cũ vẫn giữ lịch sử ở lớp cũ (học sinh/phụ huynh xem được phần đã công bố), các buổi chưa diễn ra không phát sinh đánh giá tại lớp cũ nữa.

### 4.2. Mức độ, Mẫu nhanh, Lịch sử sửa & Nhắc hạn
- 4 mức độ kiến thức chuẩn: `GOOD` (**Tốt**), `ACHIEVED` (**Đạt**), `PARTIAL` (**Đạt một phần**), `NOT_ACHIEVED` (**Chưa đạt**).
- Trường bắt buộc tối thiểu khi công bố đánh giá HS có mặt: `masteryLevel` + ít nhất `skillsAchieved` hoặc `personalComment` + `nextPracticeContent` (khi chọn `PARTIAL` hoặc `NOT_ACHIEVED`, nên khuyến khích/bắt buộc nhập `improvementAreas` & `nextPracticeContent`).
- **Tối ưu thao tác giáo viên:** Hỗ trợ 1 bảng lưới nhập nhanh toàn lớp (`GET/PUT /teacher/sessions/:id/evaluations`), cho phép áp dụng mẫu nhận xét gợi ý rồi chỉnh tay từng học sinh, hiển thị thanh tiến độ `Đã đánh giá X / Y học viên có mặt`.
- **Nhắc sau 24 giờ (`OD-09`):** Cron `maintenanceJob` chạy mỗi **5 phút** kiểm tra các buổi `COMPLETED` đã qua `actualEndAt + 24h` vẫn còn `SessionEvaluation` ở trạng thái `PENDING` hoặc `DRAFT` -> gửi `Notification` (sử dụng `dedupeKey` chống gửi trùng thông báo nhắc hạn). Tuyệt đối **không khóa `TeacherEarning`** và **không chặn mở buổi tiếp theo**.

---

## 5. Bảng điểm & Tổng kết khóa học (Nhóm 8)

### 5.1. Nguyên tắc "Nguồn dữ liệu gốc duy nhất" & Chuẩn hóa Thang 10
- **Không lưu bảng `Grade` độc lập gây lệch:** Bảng điểm tổng hợp truy vấn trực tiếp từ:
  - Điểm gốc bài tập: `AssignmentSubmission` (của `Assignment` đang `PUBLISHED`/`CLOSED`, lấy `score` của `AssignmentSubmission` đã `PUBLISHED`).
  - Điểm gốc kiểm tra: `AssessmentAttempt` (của `Assessment` đang `PUBLISHED`/`CLOSED`, tổng hợp theo `multipleAttemptPolicy`: mặc định `HIGHEST` hoặc `LATEST` trong các attempt đã `PUBLISHED`).
- **Chuẩn hóa từng cột về thang 10:**
  $$\text{colScore}_{10} = \text{round}_2\left(\frac{\text{rawScore}}{\text{maxScore}} \times 10\right)$$
- **Điểm trung bình từng nhóm (`OD-07`):**
  - $\overline{BT}_{10}$: trung bình cộng **hệ số ngang nhau** giữa các cột bài tập đã công bố/áp dụng (đã quy về thang 10).
  - $\overline{KT}_{10}$: trung bình cộng **hệ số ngang nhau** giữa các cột kiểm tra đã công bố/áp dụng (đã quy về thang 10).
- **Công thức Tổng kết mặc định (`assignmentWeight = 40%`, `testWeight = 60%`, tổng = `100%`):**
  $$\text{Final}_{10} = \text{round}_2\left(\frac{\overline{BT}_{10} \times w_{BT} + \overline{KT}_{10} \times w_{KT}}{100}\right)$$
  *(Giáo viên được cấu hình trọng số; điểm chuyên cần `attendanceRate` thống kê ở cột riêng, `attendanceWeight = 0`.)*

### 5.2. Bảng xử lý 9 trường hợp biên điểm số

| Trường hợp | Cách tính vào Trung bình & Hiển thị |
|---|---|
| **1. Chưa nộp bài tập còn hạn** | Chưa tính vào mẫu số chia (hiển thị `"Chưa nộp"`). |
| **2. Chưa nộp bài tập đã quá hạn (`OD-07`)** | **`missingPolicy` mặc định là `"EXCLUDE_WITH_FLAG"`:** hiển thị rõ `"Quá hạn chưa nộp"` và phản ánh vào % hoàn thành bài tập, không tự ép thành 0 gây sai lệch với điểm 0 thật. Nếu hệ thống hỗ trợ `"ZERO_AFTER_DEADLINE"`, chính sách đó **bắt buộc phải được công bố trước khi mở bài** và **tuyệt đối không áp dụng hồi tố tùy tiện**. |
| **3. Đã nộp / Đã thi nhưng GV chưa chấm hoặc chưa công bố** | Với GV: hiển thị `"Chờ chấm"` / `"Nháp: X"` (chưa đưa vào điểm chính thức). Với HS/PH: hiển thị `"Chờ công bố"`, tuyệt đối không lộ điểm nháp. |
| **4. Học sinh được chấm 0 điểm thật (`score === 0`)** | Phân biệt rạch ròi nhờ `workStatus === "PUBLISHED"` & `score === 0`: **ĐƯỢC tính** là `0.00` vào mẫu số! |
| **5. Vắng buổi kiểm tra (không có `AssessmentAttempt`)** | Hiển thị `"Vắng KT"`, tách riêng theo `EXCLUDE_WITH_FLAG` (chỉ áp `ZERO_AFTER_DEADLINE` nếu chính sách công bố trước từ đầu). |
| **6. Nộp lại bài tập (`version 2`)** | Lấy điểm chấm chính thức của phiên bản mới nhất được GV duyệt (`activeVersionNumber`), vẫn lưu phiên bản cũ trong `AssignmentSubmission.versions[]` và lịch sử sửa điểm trong `GradeHistory`. |
| **7. Nhiều lượt kiểm tra (`maxAttempts > 1`)** | Chọn theo `GradebookConfig.multipleAttemptPolicy` (`HIGHEST` hoặc `LATEST` — mặc định `HIGHEST` nếu cho làm lại, mặc định đề 1 lượt). |
| **8. Thiếu cột ở 1 nhóm / Chưa hoàn tất bài (`Điểm tạm tính`)** | Hiển thị **`Điểm tạm tính` kèm tỷ lệ hoàn thành** (ví dụ `7.50 — Tạm tính, hoàn thành 2/4 bài`). **KHÔNG cho phép chốt Tổng kết khóa chính thức (`FINAL_SUMMARY`)** khi chưa đáp ứng đủ điều kiện tổng kết (còn bài chờ chấm/chưa công bố hoặc chưa có đủ dữ liệu tối thiểu theo cấu hình lớp). |
| **9. Đổi trọng số sau khi đã có điểm** | Điểm tổng kết tính động theo `GradebookConfig` hiện hành -> đổi trọng số cập nhật ngay điểm tổng kết + ghi `GradeHistory` (`WEIGHT_CHANGED`). |

- **Làm tròn:** Mọi phép tính trung gian giữ chính xác tối đa, khi hiển thị và xuất báo cáo làm tròn 2 chữ số thập phân (`round(x, 2)`, ví dụ `8.33`).
- **Tổng kết khóa học (`StudentProgressReview` `FINAL_SUMMARY`) & Cửa sổ sửa điểm 7 ngày (`OD-08`):** Khi lớp đáp ứng điều kiện tổng kết và giáo viên xác nhận chốt, tạo snapshot `StudentProgressReview` (`isFinalized: true`, `publishedAt = now`). Trong **7 ngày** từ `publishedAt`, giáo viên được phép điều chỉnh điểm kèm lý do vào `GradeHistory` (tự động đồng bộ lại `StudentProgressReview` thành `REVISED` và gửi thông báo cho HS + PH). Sau 7 ngày, phải do Admin mở quyền chỉnh sửa (`editUnlockUntil`) và thông báo lý do — **Admin không tự sửa điểm và không gắn kết quả này với giải ngân doanh thu**.
- **Xuất Excel (`.xlsx`):** Xuất danh sách học sinh, các cột bài tập (chuẩn hóa + điểm thô), cột kiểm tra, TB từng nhóm, tổng kết, tỷ lệ chuyên cần, nhận xét. **Bảo mật Excel Injection:** Mọi ô text do người dùng nhập (`studentName`, `comment`) bắt đầu bằng `=`, `+`, `-`, `@` phải được escape dấu nháy đơn `'`.

---

## 6. Theo dõi tiến độ đa môn & Luật xu hướng kỹ năng (Nhóm 9)

### 6.1. Phát hiện Học sinh cần hỗ trợ (Phía Giáo viên — Tiêu chí minh bạch)
Hệ thống đánh dấu cờ `needsSupport: true` kèm danh sách lý do cụ thể `needsSupportReasons[]` (công khai cho GV và Admin xem, không dùng thuật toán hộp đen) khi học sinh thỏa mãn **ít nhất 1 tiêu chí** sau (từ dữ liệu đã chốt/công bố):
1. Tỷ lệ chuyên cần (`(PRESENT + LATE) / completedSessionsEligible`) `< 75%` (với `>= 2` buổi đã diễn ra).
2. Điểm trung bình học tập hiện tại `< 5.0 / 10` (khi đã có `>= 1` cột điểm đã công bố).
3. Có `>= 2` buổi gần nhất đạt mức `NOT_ACHIEVED` hoặc `PARTIAL` trong `SessionEvaluation`.
4. Có `>= 2` bài tập quá hạn chưa nộp trong lớp.

### 6.2. Biểu diễn Xu hướng Kỹ năng cho Học sinh & Phụ huynh (Không nội suy)
Mỗi kỹ năng (tag kỹ năng gắn trên `Assignment`, `AssessmentQuestion`, hoặc `skillsAchieved` trong `SessionEvaluation`) chỉ được kết luận xu hướng (`IMPROVING`, `STABLE`, `NEEDS_ATTENTION`) khi và chỉ khi đồng thời thỏa mãn **3 điều kiện nghiêm ngặt**:
1. Có **tối thiểu 2 điểm đo đã công bố** (`count >= 2`).
2. Các điểm đo gắn với **cùng chuẩn kỹ năng** (canonical skill key).
3. Cùng **loại thang đo có thể so sánh** (ví dụ: chuỗi điểm quy đổi thang 10 của bài tập/kiểm tra cùng kỹ năng, **không** trộn điểm số `8/10` với nhãn phân loại `GOOD/PARTIAL` vào chung một biểu đồ đường; nếu chỉ có đánh giá buổi học thì hiển thị chuỗi mức độ định tính riêng!).
- Khi `< 2` điểm đo: UI hiển thị rõ **"Chưa đủ dữ liệu đánh giá xu hướng (cần ít nhất 2 kết quả cùng kỹ năng)"**, tuyệt đối không vẽ đường giả hay nội suy.

### 6.3. Bóc tách Tài chính đa môn cho Phụ huynh & Bảo mật riêng tư (`OD-06`)
Trên màn hình tổng hợp đa môn của Phụ huynh (`GET /api/parent/children/:studentId/learning-summary`), mỗi dòng lớp/môn và thẻ tổng hợp tài chính bóc tách **5 chỉ số độc lập**:
1. **Tổng học phí niêm yết (`listedTuitionAmount`)**
2. **Học bổng hỗ trợ (`scholarshipAmount`)**
3. **Số tiền đã thanh toán (`paidCashAmount`)**
4. **Đã hoàn tiền (`refundedAmount`)** *(tách biệt tiền đang chờ hoàn vs tiền đã hoàn xong)*
5. **Chi phí thực trả (`netPaidAmount = paidCashAmount - refundedAmount`)**

**Quy tắc chống cộng trùng & bảo mật ngân hàng:**
- Khi `Enrollment` A chuyển sang `Enrollment` B (`cancellationChoiceStatus === "TRANSFERRED"`): gom nhóm theo `transferRootEnrollmentId` / `sourcePaymentId` để `paidCashAmount`, `scholarshipAmount` và `netPaidAmount` chỉ tính **1 lần** ở `Enrollment` hiệu lực cuối cùng; dòng lớp A hiển thị nhãn `"Đã chuyển lớp (0đ cộng trùng)"`.
- **Ẩn thông tin ngân hàng & chứng từ của phụ huynh khác:** Không trả số tài khoản ngân hàng (kể cả dạng che `•••• XXXX`), tên ngân hàng hay chứng từ thanh toán/hoàn tiền của giao dịch do phụ huynh khác đứng tên; **`financialVerified: true` không mặc nhiên cấp quyền xem dữ liệu ngân hàng hay chứng từ của người khác**.
