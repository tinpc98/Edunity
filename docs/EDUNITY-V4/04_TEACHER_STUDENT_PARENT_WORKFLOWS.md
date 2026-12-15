# 04 — LUỒNG NGHIỆP VỤ THEO TÁC NHÂN (TEACHER, STUDENT, PARENT & ADMIN WORKFLOWS)

Tài liệu mô tả luồng thao tác đầu–cuối của 4 tác nhân chính trong Edunity V4 (tích hợp chặt chẽ với hệ thống lớp học, tài chính PayOS, LiveKit và gia đình hiện có).

---

## 1. Luồng tổng thể Vòng đời Lớp học, Tuyển sinh & Chuyển lớp (Nhóm 1 & 2)

```mermaid
flowchart TD
    A["Giao vien tao lop V4 (Paid 5..20 / Free 5..35)"] --> B["Admin duyet mo lop (OPEN)"]
    B --> C["Hoc sinh / Phu huynh dang ky & giu cho 10 phut"]
    C --> D{"Den han chot 24h truoc khai giang"}
    D -- "So CONFIRMED >= 5" --> E["Du dieu kien khai giang (IN_PROGRESS)"]
    D -- "So CONFIRMED < 5" --> F["He thong tu dong HUY lop (CANCELLED)"]
    F --> G["Mo cua so 48 gio cho HS da CONFIRMED"]
    G --> H{"Lua chon cua Hoc sinh trong 48h"}
    H -- "Chon Chuyen lop phu hop" --> I{"Kiem tra slot lop dich & khoa dong thoi"}
    I -- "Con cho" --> J["Chuyen Enrollment + ke thua Payment / Scholarship / TeacherEarning"]
    I -- "Vua het cho" --> H
    H -- "Chon Hoan tien / Het 48h khong chon" --> K["Hoan hoc bong + Tao RefundCase (bo qua WAITING_PARENT)"]
```

---

## 2. Luồng Giảng dạy & Đánh giá của Giáo viên (Nhóm 4, 5, 6, 7, 8, 9)

1. **Chuẩn bị lớp & Đề cương (`Nhóm 1 & 4`):**
   - Giáo viên tạo lớp V4 (`capacity` giới hạn tự động theo `PAID`/`FREE`, `minimumEnrollment` khóa = 5).
   - Xem snapshot `SyllabusVersion`/`CurriculumUnit` ngay trong trang lớp; tùy chọn gắn mỗi `Session` với 1 `CurriculumUnit` (`curriculumUnitId`) và upload tài liệu buổi học (`Session.contents` qua `storageService`).
   - Lưu ý: Đối với lớp V4, nếu dưới 5 học sinh trước giờ chốt 24h, giáo viên **không** thể nhấn "Tiếp tục mở lớp"; chỉ có thể chọn Dời lịch (nếu còn lượt hợp lệ) hoặc để hệ thống tự hủy.
2. **Giao Bài tập & Tổ chức Kiểm tra (`Nhóm 5 & 6`):**
   - Trong tab **Bài tập** của lớp (hoặc trực tiếp tại chi tiết buổi học), giáo viên tạo `Assignment` (`DRAFT` -> `PUBLISHED`), chọn mục tiêu kỹ năng/kiến thức từ đề cương, đính kèm file đề bài, cấu hình hạn nộp, nộp muộn và nộp lại.
   - Trong tab **Kiểm tra**, giáo viên tạo `Assessment` (Đầu khóa / Giữa buổi / Cuối buổi / Chuyên đề / Cuối khóa), thêm câu hỏi `SINGLE_CHOICE`, `TRUE_FALSE`, `SHORT_ANSWER`, cấu hình giờ mở/đóng, thời lượng, số lượt (mặc định 1), chính sách công bố kết quả/đáp án. Khi lớp học đang diễn ra, mở kiểm tra nhanh từ màn hình buổi học.
3. **Kết thúc buổi học & Đánh giá bắt buộc (`Nhóm 7`):**
   - Giáo viên kết thúc buổi học trên LiveKit -> `SessionAttendance` chốt trạng thái từng học sinh.
   - Hệ thống tự động tạo danh sách `SessionEvaluation` cho buổi học đó: học sinh `PRESENT`/`LATE` ở trạng thái `PENDING`; học sinh `ABSENT`/`EXCUSED` tự đặt *"Vắng – chưa đánh giá"*.
   - Giáo viên mở bảng **Đánh giá nhanh** toàn lớp (chọn mẫu nhận xét nhanh, chỉnh mức độ Tốt/Đạt/Đạt một phần/Chưa đạt, kỹ năng đạt, phần hạn chế, nội dung luyện tập), lưu nháp hoặc công bố ngay. Nếu quên quá 24h, hệ thống gửi thông báo nhắc nhở.
4. **Chấm bài, Bảng điểm & Tổng kết (`Nhóm 5, 6, 8, 9`):**
   - Chấm bài tập về nhà (có thể chấm điểm, viết nhận xét hoặc trả bài yêu cầu làm lại) và chấm câu tự luận ngắn của bài kiểm tra; nhấn công bố điểm.
   - Tại tab **Bảng điểm**, giáo viên xem toàn lớp dạng ma trận, điều chỉnh trọng số (mặc định 40% BT / 60% KT, tổng = 100%, mỗi bài trong nhóm hệ số ngang nhau), xuất file Excel `.xlsx`, xem cảnh báo học sinh cần hỗ trợ và viết nhận xét định kỳ / tổng kết cuối khóa (`StudentProgressReview`, chỉ chốt khi đủ điều kiện). Trong vòng **7 ngày** kể từ khi công bố tổng kết, GV được sửa điểm kèm lý do vào `GradeHistory` và tự động cập nhật tổng kết + thông báo HS/PH; quá 7 ngày Admin hỗ trợ mở lại quyền chỉnh sửa chứ không sửa thay GV. Việc sửa điểm không gắn với giải ngân doanh thu.

---

## 3. Luồng Học tập & Liên kết Gia đình của Học sinh (Nhóm 1, 2, 3, 4, 5, 6, 7, 8, 9)

1. **Liên kết Phụ huynh (Đảo chiều — `Nhóm 3`):**
   - Học sinh vào mục **Gia đình** (`/student/parents`), nhấn **Tạo mã kết nối** -> hệ thống hiển thị **QR Code** và **Mã 6 số** (hết hạn sau 10 phút, có nút Thu hồi).
   - Khi có phụ huynh gửi yêu cầu từ mã đó, học sinh nhận thông báo, kiểm tra thông tin phụ huynh và bấm **Đồng ý** (`LINKED` — giới hạn tối đa 2 phụ huynh `LINKED` đối với liên kết mới) hoặc **Từ chối** (`DECLINED`).
   - Học sinh quản lý danh sách phụ huynh đã liên kết và có thể hủy liên kết (chưa áp đặt khóa theo tuổi; nếu có tranh chấp hoặc cần bảo vệ học sinh sẽ có cơ chế Admin hỗ trợ).
2. **Đăng ký lớp, Chuyển lớp khi lớp hủy (`Nhóm 1 & 2`):**
   - Học sinh đăng ký lớp (giữ chỗ 10 phút với lớp `PAID`), có thể thanh toán trực tiếp, qua phụ huynh hoặc áp dụng học bổng / `MIXED`.
   - Nếu lớp bị hủy vì thiếu sĩ số (< 5 người), quyền tham gia lớp hủy đóng ngay và học sinh nhận thông báo cửa sổ **48 giờ cố định (không gia hạn, nhắc trước 12h & 2h)**: chỉ chính tài khoản `STUDENT` mới được xác nhận chuyển sang lớp đích phù hợp (cùng khóa, cùng mức học phí) hoặc chọn Hoàn tiền / hoàn học bổng.
3. **Học tập hằng ngày (`Nhóm 4, 5, 6, 7, 8, 9`):**
   - Vào mục **Học tập** tổng hợp việc cần làm (bài tập chưa nộp, bài kiểm tra sắp mở) và lịch sử ôn luyện.
   - Trong chi tiết từng lớp: xem Đề cương chương/chuyên đề, tài liệu buổi học, nhận xét sau từng buổi + nội dung cần luyện tập, bảng điểm cá nhân (khi đã công bố).
   - Khi làm bài tập: tải đề, nộp bài (text/ảnh/file), xem lịch sử các phiên bản nộp và nộp lại nếu được phép.
   - Khi làm kiểm tra trực tuyến: vào đúng khung giờ mở, đồng hồ đếm ngược đồng bộ từ server, lưu nháp tự động khi chọn đáp án để reload không mất bài, nộp bài an toàn hoặc tự động thu bài khi hết giờ.

---

## 4. Luồng Theo dõi & Hỗ trợ của Phụ huynh (Nhóm 2, 3, 5, 6, 7, 8, 9)

```mermaid
sequenceDiagram
    actor HS as Hoc sinh
    actor PH as Phu huynh
    participant BE as Backend Family Service

    HS->>BE: Tao ma QR / ma 6 so (co han 10 phut)
    BE-->>HS: Tra QR token + ma 6 so (khong chua PII tho)
    PH->>BE: Quet QR / nhap ma (previewInvite)
    BE-->>PH: Thong tin HS da che 1 phan (masked name/email)
    PH->>BE: Gui yeu cau lien ket (sendRequest -> PENDING)
    BE-->>HS: Thong bao yeu cau moi tu Phu huynh
    HS->>BE: Dong y (LINKED) hoac Tu choi (DECLINED)
    BE-->>PH: Mo quyen xem Hoc tap + Lich + Tai chinh theo RolePermission
```

1. **Quét QR liên kết con (`Nhóm 3`):** Đăng nhập Cổng Phụ huynh (`/parent`), quét QR/nhập mã con cung cấp, kiểm tra đúng thông tin con (đã che một phần), gửi yêu cầu liên kết và chờ con xác nhận (có thể hủy yêu cầu nếu gửi nhầm khi còn `PENDING`).
2. **Theo dõi tiến độ đa môn (`Nhóm 9`):**
   - Chọn từng con đã liên kết, lọc theo khoảng thời gian.
   - Xem bảng tổng hợp theo **từng Môn học**: tỷ lệ tham gia buổi học, tỷ lệ hoàn thành bài tập, điểm kiểm tra, xu hướng tiến bộ theo kỹ năng (chỉ hiển thị xu hướng khi đủ `>= 2` điểm dữ liệu so sánh được) và tổng kết tài chính (Tổng học phí / Học bổng / Đã thanh toán / Đã hoàn / Chi phí thực trả — không đếm trùng khi con chuyển lớp, và **không** hiển thị tài khoản ngân hàng hay chứng từ riêng tư của phụ huynh khác kể cả khi `financialVerified: true`).
   - Đi sâu vào từng lớp xem các buổi đã học, nhận xét giáo viên đã công bố và điểm bài tập/kiểm tra đã công bố. Phụ huynh **không** bao giờ thấy nút nộp bài hay làm kiểm tra thay con.
3. **Thanh toán, Hoàn tiền & Trao đổi (`Bảo toàn V3`):**
   - Giữ nguyên toàn bộ luồng thanh toán hộ PayOS, xác minh eKYC danh tính để nhận/duyệt hoàn tiền khi con chủ động xin rút lớp, và nhắn tin 1–1 với giáo viên/Admin. Khi hệ thống hủy lớp thiếu sĩ số, phụ huynh nhận thông báo cập nhật trạng thái chọn lớp/hoàn tiền của con nhưng không cần thao tác phê duyệt cản trở tiến độ hoàn tiền.

---

## 5. Luồng Quản trị & Giám sát của Admin (Toàn hệ thống)

1. **Giám sát Tuyển sinh, Hủy lớp & Chuyển lớp (`Nhóm 1 & 2`):**
   - Theo dõi màn hình các lớp sắp chốt 24h, lớp bị hủy thiếu sĩ số, tiến độ lựa chọn 48h của học sinh, và các giao dịch chuyển lớp hoặc hoàn tiền tự động phát sinh.
   - Tham gia xử lý quy trình hoàn tiền 4 mắt (`PENDING_BANK_TRANSFER` -> `COMPLETED`) như hiện tại cho các ca hoàn tiền vì hủy lớp.
2. **Quản trị Đề cương, Demo & Phân quyền (`Nhóm 3, 4, 9`):**
   - Quản lý `SyllabusVersion`, `CurriculumUnit`, `LearningPath` (hiện có trên BE, bổ sung giao diện quản trị đầy đủ hơn), cấu hình Demo Mode cô lập và bật/tắt ma trận `RolePermission` (bổ sung quyền `parent.learning`, v.v.).
3. **Giám sát Chất lượng Giảng dạy, Hỗ trợ Tranh chấp & Minh bạch Điểm số (`Nhóm 3, 7 & 8`):**
   - Theo dõi tỷ lệ giáo viên hoàn thành đánh giá sau buổi học (nhận diện giáo viên thường xuyên trễ hạn > 24h để nhắc nhở hành chính — không khóa doanh thu), tra cứu `GradeHistory`, hỗ trợ **mở quyền chỉnh sửa điểm** cho giáo viên sau hạn 7 ngày tổng kết, và hỗ trợ giải quyết tranh chấp liên kết gia đình bảo vệ học sinh.
   - **Nguyên tắc giới hạn quyền:** Admin không sửa điểm thay giáo viên và không phát triển chức năng ngoài phạm vi V4.
