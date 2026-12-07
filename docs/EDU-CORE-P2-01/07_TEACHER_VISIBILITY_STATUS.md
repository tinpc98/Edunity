# 07 — Trạng thái đề xuất cho giáo viên (P2-01F)

Vị trí: trang **Chi tiết lớp** của giáo viên → tab Tổng quan → thẻ "Trạng thái đề xuất trên trang chủ" (lớp `PENDING_APPROVAL` hoặc `OPEN`). Không tạo dashboard mới.

API: `GET /api/teacher/classes/:id/recommendation-status` (chỉ chủ lớp).

## Ba trạng thái

| `state` | Ý nghĩa | Cách xác định |
|---|---|---|
| `RECOMMENDED` | Đang xuất hiện trong khu vực đề xuất | Lớp nằm trong `selectRecommended(rankEligibleClasses())` — **đúng** hàm Home dùng |
| `ELIGIBLE_NOT_SELECTED` | Đủ điều kiện, chưa được chọn | `notSelectedReason = TEACHER_LIMIT` (bị bỏ qua vì giáo viên đã có 2 lớp điểm cao hơn) hoặc `LOW_SCORE` (ngoài top 8) |
| `INELIGIBLE` | Không đủ điều kiện | `reasons[]` liệt kê **mọi** lý do |

## Lý do không đủ điều kiện

| Mã | Thông báo |
|---|---|
| `NOT_APPROVED` | Lớp đang chờ Admin phê duyệt hoặc chưa được phê duyệt. |
| `ENROLLMENT_NOT_STARTED` | Chưa đến thời điểm mở tuyển sinh. |
| `ENROLLMENT_CLOSED` | Đã hết hạn tuyển sinh. |
| `FULL` | Lớp đã hết chỗ. |
| `STARTED` | Lớp đã khai giảng. |
| `CANCELLED` | Lớp đã bị hủy. |
| `ENROLLMENT_SUSPENDED` | Lớp đang có yêu cầu hủy, tạm dừng tuyển sinh. |
| `INVALID_SCHEDULE` | Lớp chưa có lịch học hợp lệ. |
| `COURSE_INACTIVE` | Khóa học chuẩn không còn hoạt động. |
| `TEACHER_INACTIVE` | Tài khoản giáo viên không ở trạng thái hoạt động hợp lệ. |

## Nội dung thẻ

- Nhãn trạng thái + lý do.
- Đánh giá giáo viên: `★ x,x (n đánh giá hợp lệ)` hoặc "Chưa có đánh giá (đang dùng điểm khởi đầu trung lập để xếp hạng)".
- Điểm uy tín xếp hạng /100.
- Điểm thành phần dạng `điểm / tối đa`: Uy tín /40, Thời gian tuyển sinh /30, Nhu cầu sĩ số /20, Mức độ mới /10; Tổng /100.
- Ghi chú khi lớp không có sĩ số tối thiểu, và câu "không phải cam kết về thời gian hiển thị".
- Nút "Kiểm tra lại" (refetch).

Điểm được tính cả khi lớp chưa đủ điều kiện (mang tính tham khảo); trạng thái quyết định bởi eligibility + selection thực tế, không chỉ điểm.
