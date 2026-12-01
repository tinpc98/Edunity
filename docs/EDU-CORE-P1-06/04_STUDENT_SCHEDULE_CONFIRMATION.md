# Học viên xác nhận lịch mới

Khi Admin duyệt, hệ thống lưu `ClassScheduleChange` có lịch cũ, lịch mới, phiên bản, lý do và quyết định. Các buổi chưa bắt đầu được cập nhật cùng transaction. Máy chủ đối chiếu giờ buổi học khi nhận thao tác bắt đầu.

Mỗi học viên đã xác nhận lịch cũ có một `ClassScheduleConsent` cho phiên bản mới. Các trạng thái gồm `PENDING`, `ACCEPTED`, `DECLINED`, `EXPIRED` và `CANCELLED`. Chỗ được giữ đến khi học viên phản hồi hoặc hết hạn. Đăng ký chưa thanh toán theo lịch cũ được giải phóng, học viên có thể đăng ký lại theo lịch mới.

Trong **Đơn đăng ký của tôi**, học viên xem ngày cũ, ngày mới, ca được dời, lý do, hạn xác nhận và học phí đủ điều kiện hoàn. Bấm **Đồng ý lịch học mới** để giữ đăng ký. Bấm **Từ chối và nhận hoàn học phí** để xác nhận hủy đăng ký. Hết hạn không phản hồi cũng hủy đăng ký và khởi tạo hoàn tiền nếu đủ điều kiện.

Đăng ký mới gửi phiên bản lịch đang hiển thị. Khi phiên bản đã đổi, máy chủ yêu cầu tải lịch mới. Học viên chờ xác nhận không được tính vào sĩ số hoặc vào phòng theo phiên bản mới. Lịch cá nhân cập nhật các buổi của phiên bản mới sau khi học viên đồng ý.
