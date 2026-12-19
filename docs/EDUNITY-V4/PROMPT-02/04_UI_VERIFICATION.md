# 04 — KIỂM CHỨNG GIAO DIỆN NGƯỜI DÙNG (UI/UX VERIFICATION — PROMPT 02)

Tất cả thay đổi giao diện bám sát thiết kế Jade hiện tại (`#0D9488`, `#0F766E`, `#F0FDFA`, `#D6E5E2`), đồng bộ số liệu với API BackEnd và **không hiển thị thuật ngữ kỹ thuật nội bộ `V3`/`V4`** cho người dùng.

---

## 1. Giao diện Giáo viên

- **Tạo & Chỉnh sửa lớp (`CreateTeacherClassPage.tsx`, `ClassConfigForm.tsx`, `TeacherClassDetailPage.tsx`):**
  - Tải cấu hình chính sách hiệu lực từ `GET /api/teacher/classes/enrollment-policy`.
  - Hiển thị cố định `Sĩ số tối thiểu = 5` (khóa chỉnh sửa) và giải thích rõ chỉ tính học viên đã hoàn tất đăng ký/thanh toán hoặc học bổng hợp lệ (không tính giữ chỗ `10` phút).
  - Ràng buộc `Sĩ số tối đa`: `5–20` cho lớp `PAID`, `5–35` cho lớp `FREE`; tự động kiểm tra lại sức chứa ngay khi giáo viên đổi từ lớp miễn phí sang trả phí (`dependencies={['classType']}` + validator đọc `getFieldValue('classType')`).
  - Với bản nháp cũ (`DRAFT`/`NEED_CHANGES`) đang ở mức cũ, giao diện hiển thị cảnh báo hướng dẫn trước khi gửi duyệt thay vì âm thầm tự sửa dữ liệu.
- **Chi tiết lớp & Thẻ chính sách (`TeacherClassDetailPage.tsx`, `ClassEnrollmentPolicyCard.tsx`):**
  - Hiển thị 4 thẻ chỉ số rõ ràng: `Đã xác nhận (X/min)`, `Đang giữ chỗ 10 phút (Y)`, `Chỗ còn trống (Z/capacity)`, `Sĩ số tối đa`.
  - Hiện câu hướng dẫn cụ thể số học viên còn thiếu (`Cần thêm N học sinh đăng ký thành công để đủ điều kiện khai giảng`).
  - Ẩn hoàn toàn nút `Tiếp tục dạy` (`CONTINUE`) đối với lớp áp dụng chính sách mới và giữ `RESCHEDULE` hợp lệ trước hạn chốt.

---

## 2. Giao diện Học sinh & Phụ huynh

- **Danh sách & Chi tiết lớp (`ClassCard.tsx`, `home/components/ClassCard.tsx`, `ClassRegistrationCard.tsx`, `classEnrollmentWindow.ts`):**
  - Hiển thị số học sinh đã xác nhận, số chỗ còn trống, hạn chốt đăng ký và điều kiện khai giảng.
  - Phân biệt rõ 6 trạng thái trên UI qua `describeStudentEnrollmentStatus`:
    1. `Đang tuyển sinh`
    2. `Chưa đủ sĩ số khai giảng`
    3. `Đã đủ sĩ số khai giảng`
    4. `Đã hết chỗ`
    5. `Đã đóng tuyển sinh`
    6. `Đã hủy`
  - **Không bao giờ** hiển thị `Đã đủ sĩ số khai giảng` chỉ vì nhiều người đang `PENDING_PAYMENT`: với trường hợp `4 CONFIRMED + 2 PENDING_PAYMENT` (`capacity=20, min=5`), thẻ chi tiết hiển thị badge `Chưa đủ sĩ số khai giảng`, `Còn 14/20 chỗ trống`, `Đã xác nhận: 4/5`, và dòng giải thích `Đang giữ chỗ chờ thanh toán: 2 (không tính vào sĩ số khai giảng)`.
  - Bảo toàn nguyên vẹn luồng học sinh tự thanh toán, học bổng và thanh toán thay từ phụ huynh. Chưa thêm giao diện chuyển lớp / hoàn tiền 48h của Prompt 03.

---

## 3. Giao diện Admin

- **Trang Quản lý lớp học (`AdminClassesPage.tsx`, `AdminClassDetailPage.tsx`):**
  - Tích hợp trực tiếp tab **Giám sát tuyển sinh** ngay trong `/admin/classes` (không làm phình thanh sidebar) với dải 5 thẻ KPI: `Đang tuyển sinh`, `Đủ điều kiện khai giảng`, `Chưa đủ sĩ số`, `Sắp đến hạn chốt (48h)`, `Đã hết chỗ` (bấm vào từng thẻ lọc nhanh ngay).
  - Bộ lọc đa chiều: Tìm kiếm, Loại lớp (`PAID`/`FREE`), Trạng thái lớp, Tình trạng sĩ số (`READY`/`UNDERFILLED`/`AT_RISK`/`CLOSING_SOON`/`FULL`/`PAST_CUTOFF`), Giáo viên, Thời hạn tuyển sinh (`NEXT_24H`/`NEXT_48H`/`NEXT_7D`/`PAST`).
  - Cột `Sĩ số` trên bảng và thẻ chi tiết `AdminClassDetailPage` tách rõ `Xác nhận`, `Giữ chỗ`, `Còn trống` và `Tối đa`.

---

## 4. Kết quả kiểm tra Build & Trình duyệt thực tế (Chromium Playwright)

- `FrontEnd` `npm run lint`: **0 errors** (0 warnings ở toàn bộ file chỉnh sửa).
- `FrontEnd` `npx tsc -b`: **0 errors**.
- `FrontEnd` `npm run build` (`vite build`): **Thành công** (`dist/` build hoàn chỉnh trong 9.23s).
- `npx playwright test e2e/v4-enrollment-policy.spec.ts` trên Chromium thật (dữ liệu test tổng hợp, không dùng tài khoản/Dữ liệu thật): **4/4 kịch bản PASS (15.5s)**:
  1. Form tạo lớp giáo viên: min=5 bị khóa, PAID clamp `21 -> 20`, chuyển FREE->30->PAID báo lỗi ngay `Lớp có thu phí tối đa 20 học viên.`, không xuất hiện chuỗi `V4`/`V3`.
  2. Chi tiết lớp giáo viên: hiển thị đúng `4/5 học sinh`, giữ chỗ `2`, còn trống `14/20`, cảnh báo thiếu `1`, không có nút `Tiếp tục dạy`.
  3. Danh sách & Chi tiết lớp học sinh/công khai: lớp `4 XN + 2 Giữ chỗ` hiển thị `Chưa đủ sĩ số khai giảng` và **không** hiển thị `Đã đủ sĩ số khai giảng`; lớp `5 XN` hiển thị `Đã đủ sĩ số khai giảng`.
  4. Trang Admin `/admin/classes`: KPI giám sát tuyển sinh + cột sĩ số chi tiết + bấm lọc KPI gọi đúng query `seatStatus=UNDERFILLED`.
