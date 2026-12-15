# 06. Hồi quy tài chính

| Nghiệp vụ | Phạm vi quyền kiểm tra |
| --- | --- |
| Thanh toán thay | Quyền `parent.payment` và liên kết hợp lệ trên route tạo intent. Giao dịch đang chờ do học sinh khởi tạo có thể tiếp tục ở cổng phụ huynh liên kết. |
| Lịch sử theo con | Phụ huynh dùng `/enrollments/:id/payments` và `/parent/children/:studentId/payments`. Backend yêu cầu liên kết và che mã giao dịch của người trả khác. Học sinh dùng `/me/payments` trong V4, đọc đúng đơn ghi danh của mình và che mã giao dịch do người khác trả. |
| Lịch sử riêng sau thu hồi | `Payment.payerUserId` bảo vệ danh sách và truy cập giao dịch đã trả. Bản tóm tắt riêng có hồ sơ hoàn tiền theo giao dịch, kể cả khi danh sách con đã liên kết trống. |
| Hồ sơ hoàn tiền | Xem hồ sơ riêng theo `recipientUserId` hoặc chủ giao dịch gốc. Thu hồi liên kết cắt quyền phê duyệt thay học sinh. Từ khi V4 kích hoạt, số tài khoản đã che của học sinh chỉ có trong luồng hoàn tiền với người xác nhận đang có thẩm quyền. Trong chế độ V3, hồ sơ của chính học sinh giữ thông tin đối soát đã che cho phụ huynh đang liên kết. Hồ sơ phụ huynh khác luôn che ngân hàng và dữ liệu chứng từ. |
| Tự rút lớp, hủy lớp và chuyển lớp V4 | Các lựa chọn học sinh và tiến độ hoàn tiền Prompt 03 dùng tiếp API hiện hành. Parent cancellation choices bị chặn sau khi thu hồi. `lockStudentRefunds` giữ phối hợp với thao tác xác minh và hoàn tiền đang chạy. |
| Học bổng và `GuardianConsent` | Tư cách giám hộ dựa trên hồ sơ đồng ý và dữ liệu xác minh riêng. Cấp hoặc thu hồi `FamilyLink` không sửa hồ sơ học bổng/giám hộ. Luồng xác minh quyền tài chính tiếp tục dựa vào bằng chứng hợp lệ và giới hạn một người có thẩm quyền. |

Điểm phụ thuộc trực tiếp đã rà soát gồm `paymentController` và `paymentService` cho intent và lịch sử, `studentTuitionRefundService`, `scheduleRefundService` và `refundPortalService` cho chọn người xác nhận, quyết định và xem hồ sơ, cùng `enrollmentTransferService` cho theo dõi lựa chọn 48 giờ. `classEnrollmentService`, `sessionIncidentService`, `enrollmentTransferService` và `refundService` dùng `notifyLinkedParents`. `familyRefundVerificationService` giữ quyền tài chính theo liên kết đang hoạt động và bằng chứng hợp lệ. `messagingService` kiểm tra liên kết cho nhắn tin với giáo viên. `scholarshipPrivacyService` và `scholarshipDossierGateService` dùng `GuardianConsent` riêng theo học sinh và chiến dịch.

Không tạo webhook thật hoặc thanh toán thật. Các ca hồi quy dùng replica set cô lập, các phương án thanh toán và hồ sơ hoàn tiền giả lập. Xem [08. Kết quả kiểm thử](08_TEST_RESULTS.md).
