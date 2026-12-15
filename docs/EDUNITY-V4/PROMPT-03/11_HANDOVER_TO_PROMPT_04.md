# 11 — BÀN GIAO CHO PROMPT 04 (ĐẢO CHIỀU LIÊN KẾT PHỤ HUYNH & HỌC SINH)

---

## 1. Trạng thái hoàn thiện từ Prompt 03 (Nhóm 2)

1. **Đã hoàn thiện luồng hủy lớp thiếu sĩ số V4 (`CHOICE_WINDOW` 48 giờ):**
   - `cancelUnderfilledClasses(now)` và `chooseEnrollmentPlan(..., { action: "CANCEL" })` không còn dừng ở `V4_DEFERRED` / `V4_TRANSFER_WORKFLOW_REQUIRED` khi `V4_AUTO_CANCEL_48H_ENABLED === "true"`.
   - Đã tách rạch ròi `enrollmentStatus = "CANCELLED"` khỏi `cancellationChoiceStatus` (`PENDING_CHOICE | TRANSFERRED | REFUND_SELECTED | EXPIRED_AUTO_REFUND`).
   - Đã bảo toàn thanh toán gốc (`sourcePaymentId`, `transferRootEnrollmentId`), người trả tiền (`tuitionPayerParentId` / `payment.payerUserId`), học bổng (`ScholarshipUsage`), doanh thu giáo viên (`HELD` trong 48h -> `CANCELLED`/`TRANSFERRED_OUT`), chuỗi chuyển `A -> B -> C`, và hoàn tiền qua `RefundCase` (`NEEDS_REVIEW` / `WAITING_SOURCE_ACCOUNT`, bỏ `WAITING_PARENT`).
2. **Bảo toàn tuyệt đối liên kết gia đình hiện có (chuẩn bị cho Prompt 04):**
   - Quyền nhận hoàn tiền gắn bất biến vào `payment.payerUserId` — không bị ảnh hưởng khi học sinh/phụ huynh thay đổi hoặc thu hồi `FamilyLink` sau khi đã thanh toán.
   - Quyền xem `GET /api/parent/children/:studentId/cancellation-choices` dựa trên `familyLinkService.assertLinkedChild` (`FamilyLink.status === "LINKED"`) và quyền `parent.children`.
   - Quyền xem `GET /api/enrollments/:id/payments` và các route phụ huynh giữ nguyên `FamilyLink` + che thông tin ngân hàng giữa các phụ huynh khác nhau.

---

## 2. Yêu cầu chuẩn bị cho Prompt 04 — Đảo chiều liên kết gia đình (`OD-05`)

Khi triển khai **Prompt 04** theo [06_FAMILY_LINK_POLICY.md](file:///d:/D%E1%BB%B1%20%C3%81n/Edunity/docs/EDUNITY-V4/06_FAMILY_LINK_POLICY.md):

1. **Tận dụng `FamilyInvite`, `FamilyInviteAttempt`, `FamilyLink` hiện tại:** Không tạo hệ thống liên kết song song; đảo chiều từ Học sinh tạo QR/mã nhập tay có thời hạn -> Phụ huynh quét/nhập mã -> kiểm tra thông tin che một phần -> gửi yêu cầu -> Học sinh xác nhận.
2. **Giới hạn & bảo toàn (`OD-05`):**
   - Giới hạn tối đa **2 phụ huynh `LINKED`** cho mỗi học sinh đối với liên kết mới; giữ nguyên toàn bộ liên kết cũ hợp lệ và duy trì yêu cầu cũ đang chờ trong `7` ngày chuyển tiếp (`OD-10`).
   - Không làm gãy `FamilyLink.status === "LINKED"` đang được `enrollmentTransferService.getParentChildrenCancellationChoices`, `refundPortalService`, `notifyLinkedParents`, và `paymentService.listChildPayments` sử dụng.
3. **Tương tác quyền lợi tài chính và học tập khi thu hồi liên kết:**
   - Khi thu hồi `FamilyLink`, chặn ngay `getParentChildrenCancellationChoices`, `childSchedule`, `childProgress` cho phụ huynh vừa hủy liên kết (trả `404`/`403`), **nhưng** giữ nguyên quyền phụ huynh xem lại giao dịch và nhận tiền hoàn từ `Payment` / `RefundCase` mà chính phụ huynh đó đã thanh toán trước đó (đã xác thực tại Scenario 38 của `v4EnrollmentTransferRefund.test.js`).
   - Bổ sung kiểm tra `parent.learning` mà không bắt xác minh CCCD (`OD-05`) và tiếp tục tách quyền truy cập học tập khỏi quy trình đối soát/hoàn tiền.
