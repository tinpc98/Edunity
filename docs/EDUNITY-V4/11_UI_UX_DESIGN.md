# 11 — THIẾT KẾ GIAO DIỆN & TRẢI NGHIỆM NGƯỜI DÙNG (UI/UX DESIGN)

Thiết kế giao diện Edunity V4 **bám sát 100% hệ thống Jade hiện hành**, không đập bỏ làm lại website, tái sử dụng triệt để bộ Ant Design Theme & Tailwind tokens đã kiểm chứng trong mã nguồn FrontEnd.

---

## 1. Hệ thống Design Tokens Jade hiện hành (Phải tuân thủ đồng bộ)

- **Ant Design Theme Config:** `publicThemeConfig` (`FrontEnd/src/components/layout/publicTheme.ts`, dùng cho `PublicLayout`, `StudentLayout`, `<Jade>` `ParentLayout`, `ClassroomPage`) và `adminThemeConfig` (`FrontEnd/src/components/layout/admin/adminTheme.ts`, dùng cho `AdminLayout` và `TeacherLayout`).
- **Bảng màu & Typography (`tailwind.config.js`, `publicTheme.ts`, `adminTheme.ts`):**
  - Primary Teal: `#0D9488` (hover `#0B746C`, active/dark `#0F766E`, secondary `#14B8A6`)
  - Mint Highlight: `#CCFBF1` (active tab/menu pill), `#99F6E4`, `#E5F5F1` (row hover & icon badge bg)
  - Nền & Khung: `colorBgLayout: "#F5FAF9"`, Sidebar `#F0F8F6`, Surface `#FFFFFF`, Border `#D6E5E2`
  - Văn bản: `#163B40` (primary), `#334155` (body), `#64748B` (secondary)
  - Trạng thái: Success `#15803D`, Warning `#D97706`, Error `#DC2626`, Info `#0284C7`
  - Font: `'Plus Jakarta Sans'` (Public/Student/Parent), `'Be Vietnam Pro'` (Admin/Teacher)
  - Bo góc & Chiều cao chuẩn: Card `16px`, Modal `20px`, Input/Select/Button `10px` (`controlHeight: 38px`).
- **Layout chuẩn & Component dùng chung:** `AdminPageHero`, `AdminFilterBar`, `AdminTableCard`, `AdminKpiCard`, `AdminStatusBadge`, `.ant-table-wrapper` cuộn ngang tự động (`globals.css:43-71`).

---

## 2. Sơ đồ Điều hướng & Kiến trúc Màn hình V4

```mermaid
flowchart LR
    T["Teacher Portal (/teacher)"] --> T1["CreateTeacherClassPage (Min 5, Max 20/35)"]
    T --> T2["TeacherClassDetailPage (7 Tabs)"]
    T2 --> T2a["Tong quan | De cuong | Buoi hoc | Hoc vien | Bai tap | Kiem tra | Bang diem & Danh gia"]
    T2a --> T3["Session Action Panel (Giao bai / Mo kiem tra / Luoi Danh gia nhanh)"]

    S["Student Portal (/student)"] --> S1["Lop hoc cua toi (/student)"]
    S --> S2["Hoc tap (/student/learning) - MOI"]
    S --> S3["Dang ky & Chuyen lop (/student/enrollments) - Bo sung len Sidebar Desktop"]
    S --> S4["Gia dinh (/student/parents) - Tao ma QR + Duyet PH"]
    S --> S5["Chi tiet lop (/student/classes/:id): De cuong, Buoi hoc, Bai tap, Kiem tra, Diem & Nhan xet"]

    P["Parent Portal (/parent)"] --> P1["Con da lien ket (/parent/children/:id) + Quet QR ket noi"]
    P --> P2["Tien do da mon & Tai chinh (/parent/children/:id/progress)"]
    P --> P3["Thanh toan & Hoan tien | Hop thu | Thong bao"]

    A["Admin Portal (/admin)"] --> A1["Giam sat Tuyen sinh & Huy lop V4"]
    A --> A2["Theo doi Chuyen lop & Hoan tien"]
    A --> A3["Tuan thu Danh gia buoi hoc & Audit Diem"]
    A --> A4["Phan quyen LMS (/admin/permissions) & Lop Demo (/admin/demo-mode)"]
```

---

## 3. Đặc tả Màn hình theo Từng Vai trò (Input, Action, Output, Lỗi, Responsive)

### 3.1. Phía Giáo viên (`TeacherLayout` / `DashboardShell`)

1. **Mở rộng `CreateTeacherClassPage.tsx` & `ClassConfigForm.tsx`:**
   - **Đầu vào:** Chọn `classType` (`PAID` | `FREE`), nhập `capacity`, `minimumEnrollment`.
   - **Thao tác & Validation UI:** Khi là lớp mới V4, tự động khóa `minimumEnrollment = 5` (có tooltip giải thích quy tắc V4); nếu `PAID` giới hạn `InputNumber` `min=5, max=20`; nếu `FREE` giới hạn `5..35`. Hiển thị trước đề cương `CurriculumUnit` lấy từ `GET /api/courses/:id/syllabus`.
   - **Đầu ra & Lỗi:** Tạo lớp nháp kèm preview lịch & hạn chốt 24h; báo lỗi inline `V4_CAPACITY_OUT_OF_RANGE` nếu vượt ngưỡng.
   - **Mở rộng `ClassEnrollmentPolicyCard`:** Ẩn/vô hiệu hóa lựa chọn *"Tiếp tục mở lớp dưới sĩ số (`CONTINUE`)"* cho lớp `V4`, chỉ giữ *"Dời ngày khai giảng (`RESCHEDULE`)"* (nếu còn lượt) hoặc *"Hủy lớp (`CANCEL`)"* và hiện thông báo đếm ngược tự động hủy ở mốc 24h.

2. **Mở rộng `TeacherClassDetailPage.tsx` (từ 3 tab lên 7 tab + sub-view):**
   - Để tránh vỡ tab trên màn hình nhỏ (`.ant-tabs`), sử dụng AntD `Tabs` có thanh cuộn ngang (`overflow-x-auto`) hoặc gom hợp lý trên desktop/tablet:
     1. **Tổng quan:** KPI sĩ số/buổi/đánh giá + `ClassCurriculumCard` (chỉ số hoàn thành đề cương) + cảnh báo học sinh cần hỗ trợ (`needsSupport`).
     2. **Đề cương & Buổi học:** Hiển thị cây Chương/Chuyên đề từ `CurriculumUnit` (`GET /classes/:id/curriculum-overview`), cho phép gắn từng `Session` vào `CurriculumUnit` (`session-unit-mapping`) và thực hiện chuỗi hành động buổi học cũ (`Vào lớp`, `Tài liệu`, `Điểm danh`, `Kết thúc buổi`, `Hủy`) + **3 nút mới ngay tại card/modal buổi học**:
        - `Giao bài tập` (mở modal tạo `Assignment` pre-fill `sessionId` & `curriculumUnitId`).
        - `Mở kiểm tra` (mở/chọn `Assessment` gắn với buổi đó).
        - `Đánh giá buổi học` (mở ngăn kéo/modal **Bảng đánh giá nhanh toàn lớp**, hiện badge cam `Còn thiếu X/Y` nếu buổi đã `COMPLETED`).
     3. **Học viên:** Danh sách học viên + cột tóm tắt chuyên cần, % hoàn thành bài tập, điểm tạm tính, badge `Cần hỗ trợ` (hover xem lý do minh bạch), nút `Nhắn tin` hiện có.
     4. **Bài tập (`AssignmentsTab`):** Danh sách bài tập, filter trạng thái (`DRAFT`, `PUBLISHED`, `CLOSED`), xem chi tiết bài nộp của cả lớp dạng tab lọc (`Đã nộp`, `Chưa nộp`, `Nộp muộn`, `Chờ chấm`, `Đã trả`), modal Chấm bài (xem file ảnh/PDF inline qua signed URL, nhập điểm/nhận xét, nút `Lưu nháp`, `Trả làm lại`, `Công bố điểm`).
     5. **Kiểm tra (`AssessmentsTab`):** Bảng đề kiểm tra (5 loại), Trình soạn câu hỏi (`SINGLE_CHOICE`, `TRUE_FALSE`, `SHORT_ANSWER`), badge cảnh báo `"Đề đã khóa chỉnh sửa vì đã có học viên làm bài"` + nút `Tạo bản sao phiên bản mới`, màn hình Chấm câu trả lời ngắn & Công bố kết quả/đáp án.
     6. **Bảng điểm (`GradebookTab`):**
        - Thanh công cụ: Card hiển thị trọng số (`Bài tập 40% | Kiểm tra 60%`, mỗi bài trong nhóm hệ số ngang nhau, Chuyên cần hiển thị riêng), nút `Cấu hình trọng số` (validate tổng = 100%, không áp hồi tố `ZERO_AFTER_DEADLINE`), nút `Xuất Excel (.xlsx)`, nút `Xem lịch sử sửa điểm`, nút `Tổng kết khóa` (chỉ chốt khi đủ điều kiện chấm/công bố) và thông báo cửa sổ sửa điểm **7 ngày sau tổng kết** (quá 7 ngày hiển thị `"Đã khóa sau 7 ngày — liên hệ Admin mở quyền chỉnh sửa"`).
        - Bảng ma trận cuộn ngang (`sticky left column` cho tên Học sinh): từng cột Bài tập & Kiểm tra (chuẩn thang 10 + tooltip điểm gốc), TB Bài tập, TB Kiểm tra, Tổng kết /10 (kèm nhãn **`Tạm tính — hoàn thành X%`** nếu chưa hoàn tất), Chuyên cần %, trạng thái Tổng kết. Trên mobile/tablet thu gọn bằng drawer chi tiết từng học sinh.
     7. **Đánh giá (`EvaluationsAndProgressTab`):**
        - Phân khu 1: Lịch sử **Đánh giá từng buổi học** + Lưới đánh giá nhanh toàn lớp (chọn mẫu nhanh `Tốt / Đạt / Đạt một phần / Chưa đạt`, tag kỹ năng, học sinh `ABSENT`/`EXCUSED` khóa dòng với nhãn xám `Vắng – chưa đánh giá`).
        - Phân khu 2: Viết **Nhận xét định kỳ & Tổng kết khóa (`StudentProgressReview`)**.

```text
+---------------------------------------------------------------------------------------------------+
| [Header] Lớp: Toán 9 Nâng cao - Khóa T12/2026 [OPEN / IN_PROGRESS]      [Chỉnh sửa] [Xuất Excel]  |
| Tabs: [Tổng quan] [Buổi học & Đề cương] [Học viên] [Bài tập] [Kiểm tra] [Bảng điểm] [Đánh giá]     |
+---------------------------------------------------------------------------------------------------+
| [Bảng đánh giá nhanh Buổi #4 - Kết thúc 18:00]  Tiến độ: [ 11/12 có mặt đã đánh giá ]  [Công bố]  |
| Học viên      | Điểm danh | Mức độ đạt*   | Kỹ năng đạt        | Nhận xét & Luyện tập | Thao tác |
|---------------+-----------+---------------+--------------------+----------------------+----------|
| Nguyễn A      | Có mặt    | [Tốt v]       | [Giải PT bậc 2]    | Nắm chắc; làm bài 3  | [Lưu nháp]|
| Trần B        | Đi muộn   | [Đạt 1 phần v]| [Đọc hiểu đề]      | Hay nhầm dấu; ôn BT2 | [Mẫu nhanh]|
| Lê C          | Vắng      | -- Vắng – chưa đánh giá (Không chấm 0đ) --                 | (Khóa)   |
+---------------------------------------------------------------------------------------------------+
```

### 3.2. Phía Học sinh (`StudentLayout` — Jade Theme)

1. **Điều chỉnh Sidebar Desktop (`StudentLayout.tsx`):**
   - Nhóm `HỌC TẬP`:
     - `Lớp học của tôi` (`/student`)
     - **`Học tập` (`/student/learning`) — MỚI** (tổng hợp bài tập, kiểm tra, kỹ năng, nhận xét & ôn luyện đa lớp)
     - `Lịch học` (`/student/schedule`)
     - **`Đăng ký & Chuyển lớp` (`/student/enrollments`)** *(đưa từ menu mobile ra cả sidebar desktop cho đồng bộ!)*
     - `Phụ huynh` (`/student/parents`)
     - `Tin nhắn` (`/student/messages`)
2. **Trang `Học tập` (`/student/learning` — MỚI):**
   - Hàng KPI: Bài tập cần làm (`còn hạn / quá hạn`), Kiểm tra sắp mở/đang mở, Số lớp đang học, Tiến độ kỹ năng.
   - Tab `Việc cần làm`: liệt kê ưu tiên hạn chót nộp bài tập & khung giờ thi kiểm tra kèm CTA `Làm bài ngay`.
   - Tab `Kết quả & Kỹ năng đa môn`: xem điểm TB từng môn, biểu đồ/thẻ tiến bộ theo kỹ năng (hiện thông báo *"Chưa đủ dữ liệu (<2 bài đo)"* khi thiếu mẫu) và danh sách *"Nội dung cần ôn luyện trước buổi tới"* tổng hợp từ `SessionEvaluation`.
3. **Trang Chi tiết Lớp của Học sinh (`StudentClassSessionsPage.tsx`):**
   - Nâng cấp thành 5 tab ngay trong lớp: `Buổi học`, `Đề cương lớp`, `Bài tập`, `Kiểm tra`, `Bảng điểm & Nhận xét`.
   - **Màn hình Làm kiểm tra (`TakeAssessmentPage`):** Full-width tập trung không sidebar rối mắt (tương tự `ClassroomPage`), sticky top bar hiển thị đồng hồ đếm ngược server (`remainingSeconds`), badge `"Đã lưu nháp tự động lúc HH:mm:ss"`, lưới số câu hỏi bên phải/dưới (mobile drawer), nút `Nộp bài` có xác nhận. Xử lý reload F5 bằng cách khôi phục toàn bộ câu trả lời đã lưu từ `GET/POST attempt`.
4. **Màn hình Chuyển lớp 48h (trên `StudentEnrollmentsPage` & Modal/Route `/student/enrollments/:id/transfer`):**
   - Card cảnh báo nổi bật màu hổ phách (`#D97706`) cho lớp bị hủy thiếu sĩ số: tách rõ trạng thái lựa chọn (`Chờ chọn trong 48h`, `Đã chuyển lớp`, `Đã chọn hoàn tiền`) với trạng thái xử lý `RefundCase` thực tế (`Đang tra soát`, `Chờ chuyển tiền`, `Đã hoàn tất`), đồng hồ đếm ngược cố định **48h (không gia hạn)**, nút `Chọn lớp chuyển sang` và nút `Yêu cầu hoàn tiền / hoàn học bổng`.
   - Modal/Page chọn lớp đích: chỉ hiển thị lớp **cùng khóa học, cùng đúng mức học phí**, còn chỗ và đang `OPEN` (tag xanh `"Đã đủ sĩ số khai giảng"` cho lớp `>= 5` HV), đầy đủ giáo viên, lịch, ngày khai giảng, sĩ số, học phí -> xác nhận 2 bước chống bấm nhầm.
   - Khi vừa hết chỗ lúc bấm xác nhận (`409 TARGET_CLASS_FULL`): toast thông báo rõ, tự refresh lại danh sách lớp còn chỗ trong phần thời gian 48h còn lại.
5. **Màn hình Gia đình (`StudentFamilyPage.tsx`):**
   - Nút `Tạo mã QR kết nối phụ huynh` -> hiển thị QR Code sắc nét (`react-qr` / canvas) + mã 6 chữ số cỡ lớn + đồng hồ đếm ngược 10 phút + nút `Thu hồi mã`.
   - Mục `Yêu cầu liên kết chờ duyệt từ Phụ huynh`: hiện thông tin phụ huynh gửi lên + nút `Đồng ý` / `Từ chối` (hiển thị bộ đếm giới hạn tối đa `2` phụ huynh `LINKED` cho liên kết mới).
   - Danh sách phụ huynh đã liên kết + nút `Hủy liên kết` (kèm mục hỗ trợ gửi yêu cầu tới Admin nếu có tranh chấp cần can thiệp).

### 3.3. Phía Phụ huynh (`ParentPortal.tsx` — `<Jade>`)

1. **Tận dụng Cổng Phụ huynh hiện có (`/parent`), đảo chiều kết nối QR:**
   - Thêm card/modal **Kết nối với con** trên `ParentChildrenPage.tsx`: hỗ trợ bật camera quét QR (tận dụng thư viện **`jsqr` đã cài sẵn trong `FrontEnd/package.json`**!) hoặc nhập mã 6 chữ số -> màn hình xem trước thông tin con **đã che một phần** -> nút `Gửi yêu cầu liên kết` -> hiển thị danh sách yêu cầu `Đang chờ con xác nhận` kèm nút `Hủy yêu cầu`.
2. **Nâng cấp `ParentChildProgressPage` (`/parent/children/:studentId/progress`) thành Bảng Tiến độ Đa môn & Tài chính:**
   - **Bộ lọc đầu trang:** Dropdown chọn Con đã liên kết + `RangePicker` (khoảng thời gian theo dõi, ví dụ 30 ngày / Học kỳ / Toàn thời gian) + Filter Môn học.
   - **Thẻ Tóm tắt Tài chính con (5 chỉ số, chống đếm trùng & ẩn ngân hàng người khác):** 5 card KPI ngang hàng: `Tổng học phí` | `Học bổng hỗ trợ` | `Đã thanh toán` | `Đã hoàn tiền` | `Chi phí thực trả`. Hiển thị tooltip giải thích *"Các lớp đã chuyển tiếp không bị cộng trùng chi phí"*; tuyệt đối không hiển thị thông tin ngân hàng hay chứng từ của phụ huynh khác.
   - **Bảng Tổng hợp theo từng Môn học (Mỗi dòng 1 môn — cuộn ngang trên mobile):**
     - Cột: `Môn học` | `Số lớp đang học/hoàn thành` | `Chuyên cần (%)` | `Hoàn thành bài tập (%)` | `Điểm kiểm tra TB` | `Xu hướng kỹ năng` (hiển thị mũi tên/badge khi `>= 2` điểm đo, ngược lại ghi *"Chưa đủ dữ liệu"*) | `Tài chính (Học phí / Học bổng / Đã trả / Hoàn / Thực trả)` | `Thao tác (Xem chi tiết)`.
   - **Drawer/Sub-view Chi tiết Lớp & Buổi học:** Khi bấm vào 1 môn/lớp, mở tab/bảng chi tiết điểm từng bài tập, điểm kiểm tra **đã công bố**, và nhật ký nhận xét sau từng buổi học (tuyệt đối không có nút làm bài hay sửa bài).
   - **Giữ nguyên vẹn:** Tab `Thanh toán & Hoàn tiền`, `Xác minh quyền hoàn tiền`, `Hộp thư` giáo viên & Admin.

### 3.4. Phía Admin (`AdminLayout` — `AdminSidebar`)

Bổ sung nhóm menu **`GIÁM SÁT HỌC TẬP (V4)`** (hoặc đặt vào nhóm `QUẢN LÝ HỆ THỐNG` & `VẬN HÀNH` hiện tại):
1. **Giám sát Tuyển sinh & Hủy/Chuyển lớp (`/admin/classes/enrollment-monitoring`):** Theo dõi lớp V4 cận hạn 24h chưa đủ 5, lớp đã hủy, thống kê tỷ lệ HS đã chọn Chuyển lớp vs Hoàn tiền vs Hết hạn 48h.
2. **Giám sát Đánh giá, Kiểm toán Điểm & Mở khóa 7 ngày (`/admin/learning`):**
   - Tab `Tuân thủ đánh giá buổi học`: danh sách buổi học kết thúc > 24h còn thiếu đánh giá.
   - Tab `Kiểm toán lịch sử điểm`: tra cứu `GradeHistory` toàn hệ thống và nút **`Mở quyền chỉnh sửa điểm tạm thời`** cho GV đã quá hạn 7 ngày (Admin **không** có form sửa điểm trực tiếp).
   - Tab `Báo cáo học tập tổng hợp`: biểu đồ & KPI theo môn/khối (đã loại trừ `isDemo`).
3. **Mở rộng `AdminFamilyPage.tsx`:** Bổ sung tab/modal **Hỗ trợ giải quyết tranh chấp liên kết gia đình** (xử lý khi có khiếu nại hoặc cần bảo vệ học sinh).
4. **Mở rộng `AdminPermissionsPage.tsx`:** Tự động render thêm 5 permission key mới từ `GET /api/admin/permissions` (`student.learning`, `parent.learning`, `teacher.evaluation`, `teacher.gradebook`, `admin.learning`).
5. **Mở rộng `AdminCoursesPage.tsx`:** Bổ sung tab/modal quản trị trực tiếp `SyllabusVersion`, `CurriculumUnit` và `LearningPath` (nối với BE API đã có).

---

## 4. Đảm bảo Responsive (Desktop >= 1280px, Tablet 768–1279px, Mobile < 768px)

- **Desktop:** Lưới 2–4 cột KPI, bảng ma trận điểm có cột tên học sinh cố định bên trái (`fixed: 'left'`), modal 2 cột khi chấm bài (trái: xem file bài làm, phải: khung điểm & nhận xét).
- **Tablet:** Sidebar thu gọn tự động (`80px` cho Teacher/Admin), các tab dùng scrollable tab bar, form chấm bài chuyển từ 2 cột sang tab chuyển đổi `Bài làm` / `Chấm điểm`.
- **Mobile (`< 768px`):**
  - Bảng tổng hợp đa môn Phụ huynh & Bảng điểm Giáo viên có fallback sang danh sách thẻ (Card List) hoặc `scroll={{ x: 'max-content' }}` kết hợp `.ant-modal { max-width: calc(100vw - 24px) }` đã có trong `globals.css`.
  - Màn hình làm kiểm tra và quét QR Phụ huynh ưu tiên nút chạm lớn (`>= 44px`), camera scanner (`jsqr`) fallback mượt mà sang nhập mã 6 số nếu người dùng từ chối quyền camera.
