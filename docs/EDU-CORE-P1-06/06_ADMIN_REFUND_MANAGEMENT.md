# Quản lý hoàn tiền phía Admin

- Mở **Quản lý hoàn tiền**, lọc trạng thái hoặc tìm mã hồ sơ. Các chỉ số tổng hợp được tính ở máy chủ. Danh sách và chi tiết hiển thị trường hợp đã hoàn tất, đang xét, chờ thực hiện, đang đối soát hoặc cần xử lý lại.
- Mở chi tiết để đối chiếu đăng ký, lớp, giao dịch gốc, số thực thu, số đã hoàn và số đang giữ. Yêu cầu học viên bổ sung tài khoản nếu cần. Bản chụp thời điểm học viên cập nhật tài khoản được kiểm tra khi duyệt.
- Duyệt số tiền do máy chủ tính. Bấm **Nhận xử lý chuyển khoản** trước khi thực hiện bên ngân hàng. Một Admin nhận xử lý tại một thời điểm.
- Tải file minh chứng PDF hoặc ảnh qua kho riêng tư, nhập mã ngân hàng và nộp đối soát. Admin khác đối chiếu sao kê và xác nhận đúng mã giao dịch đã nộp. Mã được kiểm tra qua `BankProofRegistry`.
- Sau khi có căn cứ tiền chưa chuyển, người nhận xử lý có thể ghi nhận thất bại. Admin khác duyệt việc xử lý lại. Có chứng từ đang chờ đối soát thì tiếp tục xác minh khoản chuyển cũ.

Quyền Admin tái sử dụng guard của module tài chính. Hồ sơ qua trung gian đối soát khoản thu dẫn về chính hồ sơ hoàn tiền. File chứng từ mới có URL ký tạm chỉ cung cấp trong API chi tiết Admin.
