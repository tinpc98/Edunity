# 06 — CHÍNH SÁCH ĐẢO CHIỀU LIÊN KẾT GIA ĐÌNH & BẢO MẬT QUYỀN RIÊNG TƯ (NHÓM 3)

---

## 1. Luồng Đảo chiều trên Hạ tầng `FamilyInvite` & `FamilyLink` hiện tại

Thay vì tạo collection mới song song, V4 tận dụng trực tiếp 3 collection hiện có (`FamilyInvite`, `FamilyInviteAttempt`, `FamilyLink`) bằng cách mở rộng nhẹ ngữ nghĩa chiều khởi tạo (`initiatorRole`):

| Bước | Chiều V3 (Hiện tại - Đã triển khai PR #49) | Chiều V4 (Đảo chiều mục tiêu) |
|---|---|---|
| **1. Tạo mã** | Phụ huynh tạo (`POST /parent/family/invites`) -> sinh `code` 6 số + `token` QR | **Học sinh** tạo (`POST /student/family/invites`) -> sinh **QR Code** (chứa `token` ngẫu nhiên) + **Mã nhập tay 6 số**, TTL mặc định **10 phút**, hỗ trợ thu hồi chủ động (`DELETE /student/family/invites/:id`) |
| **2. Quét / Xem trước** | Học sinh quét/nhập (`POST /student/family/invite/preview`) | **Phụ huynh** quét QR/nhập mã (`POST /parent/family/invite/preview`), giới hạn tốc độ 10 lần/10 phút trên `FamilyInviteAttempt` (`_id: "${parentId}:${window}"`) |
| **3. Che thông tin (Masking)** | Hiển thị tên phụ huynh đã tạo mã | Trả về thông tin nhận diện **đã che một phần** của học sinh (ví dụ: `"Nguyễn Văn A***"`, email `"n***v@g***.com"`, khối lớp học nếu có, ảnh đại diện) — **tuyệt đối không** trả SĐT thật, CCCD, ngày sinh đầy đủ hay mã QR thô có PII |
| **4. Gửi yêu cầu** | Học sinh gửi yêu cầu (`POST /student/family/requests`) | **Phụ huynh** gửi yêu cầu (`POST /parent/family/requests`), đánh dấu `FamilyInvite.consumed = true` trong MongoDB transaction và tạo `FamilyLink` (`status: "PENDING"`, `initiatedByRole: "PARENT_CLAIM"`) |
| **5. Hủy yêu cầu chờ** | Học sinh hủy yêu cầu `PENDING` của chính mình | **Phụ huynh** được phép hủy yêu cầu `PENDING` mình vừa gửi (`DELETE /parent/family/requests/:id`) |
| **6. Xác nhận / Từ chối** | Phụ huynh duyệt (`POST /parent/family/requests/:id/respond`) | **Học sinh** nhận thông báo (`FAMILY_LINK_REQUEST`), kiểm tra tên + email che 1 phần của phụ huynh và bấm **Đồng ý (`LINKED`)** hoặc **Từ chối (`DECLINED`)** (`POST /student/family/requests/:id/respond`) |

---

## 2. Cơ chế Bảo mật Mã mời, QR & Chống tấn công

1. **QR Payload không chứa PII:**
   - Dữ liệu mã hóa trong QR chỉ gồm `{ "v": 4, "type": "EDU_FAMILY_LINK", "token": "<24-byte-base64url>" }` (hoặc URL deep-link nội bộ chứa `token`).
   - Toàn bộ thông tin học sinh chỉ được trả về qua API authenticated của `PARENT` sau khi Server kiểm tra HMAC-SHA256 `tokenDigest`, chưa hết hạn (`expiresAt > now`), chưa `consumed` và chưa `revokedAt`.
2. **Chống đoán mã brute-force & tái sử dụng:**
   - Tiếp tục dùng `FamilyInviteAttempt` TTL tự xóa (`expires: 0`), chặn `429 FAMILY_INVITE_RATE_LIMIT` khi phụ huynh nhập sai quá 10 lần/10 phút (kèm rate limit theo IP ở middleware `rateLimit.js`).
   - Khi học sinh nhấn **Tạo mã mới** hoặc **Thu hồi mã**, đánh dấu mọi `FamilyInvite` cũ chưa dùng của học sinh đó thành `revokedAt = now` (chỉ tồn tại tối đa 1 mã hoạt động tại 1 thời điểm giúp tránh rò rỉ nhiều mã trôi nổi).
   - Khi phụ huynh gửi yêu cầu thành công, `FamilyInvite` chuyển `consumed: true` nguyên tử trong transaction (không thể dùng lại mã đó cho phụ huynh thứ 2).
3. **Chống gửi yêu cầu trùng (`Duplicate Link Guard`):**
   - Giữ nguyên partial unique index `{ studentId: 1, parentId: 1 }` với `status ∈ ["PENDING", "LINKED"]` trên `FamilyLink`. Nếu đã có liên kết `PENDING` hoặc `LINKED`, trả lỗi `409 FAMILY_LINK_CONFLICT`.

---

## 3. Quản lý N–N, Giới hạn 2 Phụ huynh, Tương thích ngược & Bảo mật Tài chính

### 3.1. Quan hệ Nhiều–Nhiều (`OD-05`: Tối đa 2 Phụ huynh `LINKED` mới mỗi Học sinh)
- **1 Phụ huynh – N Học sinh:** Hoàn toàn hỗ trợ không giới hạn số con (Cổng Phụ huynh hiện có `ParentChildrenPage` hỗ trợ chọn từng con).
- **1 Học sinh – Tối đa `2` Phụ huynh `LINKED` cho liên kết mới:**
  - Khi học sinh bấm đồng ý duyệt một `FamilyLink` mới (`PENDING -> LINKED`) hoặc phụ huynh gửi yêu cầu, hệ thống đếm số `FamilyLink` đang `LINKED` của học sinh đó: nếu đã đạt **`>= 2`**, từ chối thiết lập thêm liên kết mới (`409 FAMILY_PARENT_LIMIT_REACHED`).
  - **Bảo toàn liên kết cũ:** Tuyệt đối **không tự động xóa** các liên kết `LINKED` hợp lệ đã tồn tại trước thời điểm V4 (kể cả trong trường hợp dữ liệu cũ có > 2 phụ huynh).
  - Quyền **xác minh tài chính hoàn tiền (`financialVerified: true`)** vẫn giới hạn **tối đa 1 phụ huynh** tại 1 thời điểm (`authorityProofFilter`).

### 3.2. Tách biệt quyền Xem học tập khỏi Xác minh CCCD & Nghĩa vụ Tài chính
- **Nguyên tắc cứng V4 (`OD-05`):** Phụ huynh chỉ cần:
  1. Có `FamilyLink` đang ở trạng thái **`status === "LINKED"`** (cả `User` phụ huynh và học sinh đều `ACTIVE`, `isDeleted !== true`).
  2. Được cấp permission `parent.learning` (và `parent.children`) trong `RolePermission`.
- **KHÔNG** bắt xác minh CCCD (`financialVerified: true`) để xem: đề cương, lịch học, điểm danh, bài tập, điểm kiểm tra, nhận xét buổi học, bảng điểm tổng kết và tiến độ đa môn.
- **Tách quyền truy cập dữ liệu học tập khỏi nghĩa vụ tài chính đang xử lý:** Việc có hoặc không có yêu cầu hoàn tiền/nghĩa vụ tài chính đang chờ xử lý không tước quyền xem kết quả học tập của phụ huynh đang `LINKED`.
- **Thu hồi quyền tức thì:** Ngay khi `FamilyLink` chuyển sang `REMOVED`, mọi API `GET /api/parent/children/:studentId/...` kiểm tra `familyLinkService.assertLinkedChild(parentId, studentId)` tại Backend lập tức trả `404 NOT_FOUND` (cắt quyền tức thì kể cả khi Frontend chưa reload).

### 3.3. Chấm dứt liên kết, Chưa áp đặt quy tắc theo tuổi & Cơ chế Admin hỗ trợ (`OD-05`)
- **Hiện trạng mã nguồn:** `User.js` có `studentProfile.dateOfBirth` là trường tùy chọn, chưa có quy trình xác minh tuổi và tư cách giám hộ hợp pháp trên toàn hệ thống.
- **Quyết định chốt V4:**
  1. **Chưa áp đặt quy tắc khóa hủy liên kết theo tuổi:** Không chặn học sinh hủy liên kết dựa trên tuổi cho tới khi hệ thống có cơ chế xác minh ngày sinh và tư cách giám hộ đầy đủ.
  2. **Tách riêng giao dịch tài chính đang mở:** Nếu học sinh hủy liên kết khi có `RefundCase`/`ScheduleRefundRequest` đang xử lý gắn với phụ huynh, `familyLinkService.remove` gọi `lockStudentRefunds`, đặt `financialVerified: false`, ghi `AuditLog`, đồng thời giữ nguyên snapshot dữ liệu thanh toán/hoàn tiền lịch sử để Admin xử lý đối soát mà không làm mất quyền truy cập học tập của các liên kết còn hiệu lực.
  3. **Cơ chế Admin hỗ trợ tranh chấp & bảo vệ học sinh:** Bổ sung nghiệp vụ Admin (`admin.family`, `POST /api/admin/family/links/:id/resolve-dispute`) cho phép Admin kiểm tra và thu hồi hoặc khôi phục ghi chú liên kết khi phát sinh tranh chấp giữa học sinh và phụ huynh hoặc cần bảo vệ học sinh (bắt buộc ghi `reason`, `AuditLog` `ADMIN_FAMILY_DISPUTE_RESOLVED` và thông báo hai bên).

### 3.4. Chuyển tiếp dữ liệu V3 -> V4 (`OD-10`: Cửa sổ 7 ngày)
- **Liên kết đã `LINKED`:** Giữ nguyên **100%**, không yêu cầu liên kết lại.
- **Yêu cầu cũ đang `PENDING`:** Duy trì các yêu cầu liên kết cũ đang chờ duyệt từ luồng V3 trong **7 ngày chuyển tiếp** (với mã `FamilyInvite` cũ tối đa 10 phút tự hết hạn hoặc cho hết hạn tự nhiên); sau 7 ngày chuyển tiếp mới đóng nốt `PENDING` tồn đọng quá hạn (`FLOW_MIGRATED`).

### 3.5. Phạm vi xem thông tin tài chính & Chống lộ ngân hàng của Phụ huynh khác (`OD-06`)
- Phụ huynh có `FamilyLink LINKED` và có quyền `parent.learning` + `parent.payment` được xem đầy đủ **5 chỉ số tổng quan tài chính của con**: **tổng học phí**, **học bổng**, **số tiền đã thanh toán**, **số tiền đã hoàn** và **chi phí thực trả** (không cộng trùng khi chuyển lớp).
- **Cấm tuyệt đối xem thông tin ngân hàng & chứng từ riêng tư của phụ huynh khác:**
  - Nếu giao dịch do một phụ huynh khác (`payerUserId !== currentParentId`) thực hiện hoặc hồ sơ hoàn tiền thuộc tài khoản nhận tiền của phụ huynh khác (`recipientUserId !== currentParentId`), Backend bắt buộc **ẩn/không trả** tên ngân hàng, số tài khoản ngân hàng (kể cả dạng che `•••• XXXX`), chứng từ chuyển tiền và hồ sơ CCCD/eKYC của phụ huynh kia.
  - **`financialVerified: true` KHÔNG mặc nhiên cấp quyền xem dữ liệu ngân hàng hoặc chứng từ riêng tư của người khác** — quyền duyệt/nhận hoàn tiền chỉ áp dụng cho chính giao dịch/quy trình xác minh của người dùng đó hoặc qua công cụ thẩm định riêng của `ADMIN`.
