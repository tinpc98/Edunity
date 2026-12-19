# 06 — ĐÁNH GIÁ HỒI QUY & BẢO MẬT (REGRESSION & SECURITY REVIEW — PROMPT 02)

---

## 1. Bảo toàn hệ thống & Phân tích nguy cơ hồi quy

| Phân hệ hiện có | Biện pháp bảo toàn trong Prompt 02 | Kết quả kiểm chứng |
|---|---|---|
| Lớp `V3` hiện có (`PENDING_APPROVAL`, `OPEN`, `IN_PROGRESS`, `COMPLETED`) | Giữ nguyên `DEFAULT_MINIMUM_ENROLLMENT = 3`; lớp `V3` đã nộp/đang mở không bị kiểm tra lại theo `V4` và không bị tự hủy dưới `5` HS. | PASS toàn bộ `classEnrollmentPolicy.test.js`, `teacherClassFlow02.test.js`, `p2ClassRecommendation.test.js` + test case 6, 7. |
| Lớp Demo (`isDemo: true`) & `DemoConfiguration` | Mọi validation `V4`, monitoring Admin và job hủy lớp đều lọc `isDemo: { $ne: true }` / bỏ qua khi `cls.isDemo`. | PASS `demoMode.test.js` + test case 8. |
| PayOS, Doanh thu GV, Hoàn tiền, Học bổng, Liên kết gia đình | Không chỉnh sửa `payosService`, `payosWebhookService`, `financialDispatchService`, `refundService`, `scholarshipPaymentService`, `familyLinkService`; không bật `financialSettlementJob`. | PASS `payment.test.js`, `payos*`, `familyRefundPermissions.test.js`, `studentTuitionRefund.test.js`, `scholarship*`. |
| LiveKit, Điểm danh, Hiện diện, Đổi lịch chính đáng | Chỉ bổ sung kiểm tra chống lách cắt hạn sau khi đã qua `enrollmentEnd` (`syncCutoffAfterSessionReschedule`); đổi lịch hợp lệ trước hạn vẫn giữ nguyên. | PASS test case 19, 20 và bộ regression LiveKit/attendance/presence. |

---

## 2. Kiểm soát Bảo mật & Chống gian lận API

1. **Chống bypass validation tại FrontEnd:** Toàn bộ giới hạn sĩ số `PAID (5..20)`, `FREE (5..35)` và `minimumEnrollment = 5` được kiểm tra tại BackEnd qua `assertV4ClassConstraints` ở cả `createClass`, `updateClass`, `evaluateClass`, `submitClass`, `approveClass`, và tầng Mongoose Schema (`Class.js`).
2. **Chống leo thang/giả mạo cờ hệ thống:** `assertNoProtectedPolicyFields` trong `teacherClassService.js` chặn ngay với `403 FORBIDDEN` mọi request `POST`/`PATCH` cố tình truyền `isDemo` hoặc `enrollmentPolicyVersion`.
3. **Cổng an toàn Feature Flag (chống đăng ký & hủy lớp sớm khi thiếu luồng hoàn tiền Prompt 03):**
   - Trong môi trường vận hành, cả `V4_ENROLLMENT_POLICY_ENABLED` và `V4_AUTO_CANCEL_48H_ENABLED` đều mặc định `false` (không sửa `.env`).
   - Khi `V4_AUTO_CANCEL_48H_ENABLED !== "true"`: `createEnrollment` từ chối mọi đăng ký thật vào lớp `V4` (`409 V4_ENROLLMENT_NOT_READY`); `chooseEnrollmentPlan` từ chối `CANCEL` thủ công (`409 V4_AUTO_CANCEL_DISABLED`); `cancelUnderfilledClasses` luôn bỏ qua lớp `V4` khỏi luồng hoàn tiền tức thì `V3`.
   - Tắt cờ `V4_ENROLLMENT_POLICY_ENABLED` về `false` không xóa hoặc hạ chuẩn các lớp đã mang `enrollmentPolicyVersion: "V4"`.
4. **Phân quyền API giám sát & thao tác lớp:**
   - `GET /api/admin/classes/enrollment-monitoring` chỉ cho `ADMIN` (`authMiddleware` + `requireRole("ADMIN")`); `TEACHER`/`STUDENT` nhận `403 FORBIDDEN`.
   - `GET /api/teacher/classes/enrollment-policy` chỉ cho `TEACHER`.
   - Route `/admin/classes/enrollment-monitoring` và `/teacher/classes/enrollment-policy` được đăng ký **trước** các route `:id` trong `teachingRoutes.js` để tránh route shadowing.
5. **Chống race condition & vượt sĩ số:**
   - Giữ chỗ sử dụng điều kiện nguyên tử `Class.findOneAndUpdate({ _id: classId, $expr: { $lt: ["$enrolledCount", "$capacity"] } }, { $inc: { enrolledCount: 1 } })` bên trong MongoDB Transaction kèm partial unique index `(studentId, classId)` và thu hồi giữ chỗ quá hạn an toàn (`releaseReservation`). Đã kiểm chứng 10 học sinh đăng ký đồng thời vào 2 chỗ cuối: chính xác 2 thành công, 8 `409 CLASS_FULL`, không phát sinh số chỗ âm hay giao dịch trùng.

---

## 3. Phân tích Race giữa Giữ chỗ 10 phút, Webhook PayOS muộn và Mốc chốt 24h

- Hiện tượng: Nếu học sinh tạo giữ chỗ `PENDING_PAYMENT` ở `cutoff - 5 phút` (`holdExpiresAt = cutoff + 5 phút`), sau đó hệ thống đạt tới `enrollmentEnd` (`cutoff`):
  - **Trong Prompt 02:** `createEnrollment` sau `cutoff` bị chặn ngay bằng `isEnrollmentClosed(targetClass, now)` (`400 ENROLLMENT_CLOSED`); đồng thời vì `cancelUnderfilledClasses` chưa tự hủy lớp `V4` ở Prompt 02, không phát sinh tình huống PayOS xác nhận vào một lớp vừa chuyển `CANCELLED`.
  - **Yêu cầu xử lý dứt điểm tại Prompt 03:** Xem chi tiết trong `07_HANDOVER_TO_PROMPT_03.md` mục 3 để khóa đồng bộ giữa `cancelUnderfilledClasses` (khi khóa lớp sang `CANCELLED` và mở cửa sổ 48h), `scholarshipPaymentService.payWithScholarship` và `paymentService.processWebhook` / `financialDispatchService`.
