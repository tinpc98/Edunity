# 02 — QUY TẮC SĨ SỐ & CHÍNH SÁCH TUYỂN SINH V4 (PROMPT 02)

---

## 1. Giới hạn sĩ số & phân loại lớp

Cài đặt tại [BackEnd/src/utils/classEnrollmentPolicy.js](file:///d:/D%E1%BB%B1%20%C3%81n/Edunity/BackEnd/src/utils/classEnrollmentPolicy.js) và [BackEnd/src/models/Class.js](file:///d:/D%E1%BB%B1%20%C3%81n/Edunity/BackEnd/src/models/Class.js):

| Thuộc tính | Chính sách cũ (`V3`) | Chính sách mới (`V4`) | Lớp Demo (`isDemo: true`) |
|---|---|---|---|
| `minimumEnrollment` | Mặc định `3`, cho phép GV chỉnh | **Cố định = `5`** (`V4_MINIMUM_ENROLLMENT`) | `null` (miễn kiểm tra) |
| `capacity` — Lớp trả phí (`PAID`) | `>= 1` | **`5 .. 20`** (`V4_CAPACITY_RANGES.PAID`) | Không giới hạn bởi `20/35` |
| `capacity` — Lớp miễn phí (`FREE`) | `>= 1` | **`5 .. 35`** (`V4_CAPACITY_RANGES.FREE`) | Không giới hạn bởi `20/35` |
| Hạn chốt tuyển sinh | Trước buổi học đầu `24` giờ | Trước buổi học đầu `24` giờ | Không áp dụng |
| Thời gian giữ chỗ (`PENDING_PAYMENT`) | `10` phút | `10` phút (`V4_HOLD_MINUTES`) | Không dùng `Enrollment` |
| GV chọn `CONTINUE` dưới min | Cho phép nếu `>= 1` HS | **Cấm (`409 V4_FORCE_CONTINUE_DISABLED`)** | Không áp dụng |

---

## 2. Quy tắc phân phiên bản chính sách (`enrollmentPolicyVersion`)

1. Trường mới `Class.enrollmentPolicyVersion` (`enum: ["V3", "V4"]`, `default: "V3"`): mọi bản ghi cũ không có trường này hoặc có giá trị `"V3"` được `resolveClassPolicyVersion(cls)` xử lý như `"V3"`.
2. Hằng số cũ `DEFAULT_MINIMUM_ENROLLMENT = 3` **được giữ nguyên** để không ảnh hưởng bất kỳ lớp `V3` nào.
3. Khi `V4_ENROLLMENT_POLICY_ENABLED === "true"`:
   - Lớp tạo mới (`POST /api/teacher/classes`) tự động gán `enrollmentPolicyVersion = "V4"`, `minimumEnrollment = 5` và kiểm tra ngay `assertV4ClassConstraints`.
   - Lớp ở trạng thái `DRAFT` hoặc `NEED_CHANGES` không bị tự động ghi đè dữ liệu ngầm khi đọc/tải, nhưng **bắt buộc** phải đáp ứng `assertV4ClassConstraints` trong `evaluateClass` / `submitClass` trước khi gửi duyệt; khi `submitClass` thành công sẽ ghi nhận `enrollmentPolicyVersion = "V4"`.
   - Lớp `PENDING_APPROVAL` đã gửi trước khi bật cờ `V4`, cũng như lớp `OPEN`, `IN_PROGRESS`, `COMPLETED` mang phiên bản `V3`, **tiếp tục giữ nguyên chính sách `V3`** và không bị tự hủy do thiếu `< 5` học sinh.
4. Khi tắt cờ `V4_ENROLLMENT_POLICY_ENABLED = false`:
   - Tạo lớp mới quay lại hành vi `V3`.
   - Lớp đã ghi nhận `enrollmentPolicyVersion = "V4"` vẫn tiếp tục giữ chính sách `V4` (`shouldEnforceV4OnClass` luôn kiểm tra `isV4Class(cls)`), không bị mất dữ liệu hay hạ cấp chuẩn.
5. Chống giả mạo dữ liệu đầu vào: `assertNoProtectedPolicyFields` trong [BackEnd/src/services/teacherClassService.js](file:///d:/D%E1%BB%B1%20%C3%81n/Edunity/BackEnd/src/services/teacherClassService.js) từ chối (`403 FORBIDDEN`) nếu caller gửi `isDemo` hoặc `enrollmentPolicyVersion` qua `createClass` / `updateClass`.

---

## 3. Phân biệt sĩ số xác nhận, giữ chỗ tạm thời và điều kiện khai giảng

Hàm `computeSeatMetrics` và `getBatchSeatMetrics` trong [BackEnd/src/utils/classEnrollmentPolicy.js](file:///d:/D%E1%BB%B1%20%C3%81n/Edunity/BackEnd/src/utils/classEnrollmentPolicy.js) chuẩn hóa 4 chỉ số dùng chung cho API và giao diện:

- `confirmedCount`: chỉ đếm `Enrollment` có `enrollmentStatus === "CONFIRMED"` (gồm lớp miễn phí `FREE`, học sinh tự thanh toán `DIRECT_PAYMENT`, phụ huynh thanh toán thay, học bổng `SCHOLARSHIP`, và kết hợp `MIXED` đã hoàn tất phần tiền còn lại), khớp `scheduleVersion` khi lớp đã dời lịch.
- `reservedCount`: đếm `Enrollment` có `enrollmentStatus === "PENDING_PAYMENT"` và còn hạn giữ chỗ `holdExpiresAt > now`.
- `occupiedCount = confirmedCount + reservedCount`.
- `availableCount = Math.max(0, capacity - Math.max(occupiedCount, cls.enrolledCount))`.
- Chỉ `confirmedCount >= minimumEnrollment` (`5` với V4) mới đạt `isReadyToStart = true`. Lượt `PENDING_PAYMENT` chiếm chỗ (`occupiedCount`, làm giảm `availableCount`) nhưng **không bao giờ** được tính vào điều kiện khai giảng.

---

## 4. Cổng an toàn Feature Flag (Chưa kích hoạt tự hủy V4 ở Prompt 02)

Hai biến môi trường điều khiển tại [BackEnd/src/utils/classEnrollmentPolicy.js](file:///d:/D%E1%BB%B1%20%C3%81n/Edunity/BackEnd/src/utils/classEnrollmentPolicy.js):

| Cờ kích hoạt | Mặc định vận hành | Vai trò trong Prompt 02 |
|---|---|---|
| `V4_ENROLLMENT_POLICY_ENABLED` | `false` | Bật/tắt áp dụng ràng buộc `V4` (`min=5`, `5..20`/`5..35`, nâng chuẩn nháp khi `submit`). |
| `V4_AUTO_CANCEL_48H_ENABLED` | `false` | Cổng an toàn mở nhận đăng ký thật cho lớp `V4` và chuẩn bị kích hoạt tự hủy 48h ở Prompt 03. |

Cơ chế bảo vệ bắt buộc:
- Khi `V4_AUTO_CANCEL_48H_ENABLED !== "true"`, `createEnrollment` từ chối đăng ký vào lớp `V4` không phải demo (`409 V4_ENROLLMENT_NOT_READY`), và `chooseEnrollmentPlan` từ chối hủy thủ công lớp thiếu sĩ số (`409 V4_AUTO_CANCEL_DISABLED`).
- Trong `cancelUnderfilledClasses(now)` ([BackEnd/src/services/classEnrollmentService.js](file:///d:/D%E1%BB%B1%20%C3%81n/Edunity/BackEnd/src/services/classEnrollmentService.js)), mọi lớp `V4` đến hạn chốt và thiếu `< 5` được bỏ qua (`V4_DEFERRED`) khỏi luồng hủy/hoàn tiền tức thì của `V3`, đồng thời hàm `evaluateUnderfilledV4Classes(now)` cung cấp danh sách ứng viên thiếu sĩ số chính xác cho kiểm thử và bàn giao Prompt 03.
- Trong `assertClassCanStart(classId, now)`, lớp `V4` bắt buộc `confirmedCount >= 5` và `now >= enrollmentEnd`; mọi nỗ lực khai giảng hoặc chọn `CONTINUE` đều bị chặn (`409 V4_UNDERFILLED_CANNOT_START` / `409 V4_FORCE_CONTINUE_DISABLED`).
- Không kích hoạt `financialSettlementJob`.
