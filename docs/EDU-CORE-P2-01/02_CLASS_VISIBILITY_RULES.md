# 02 — Điều kiện hiển thị lớp (P2-01A)

Nguồn duy nhất: `ineligibilityReasons(cls, ctx, now)` trong `BackEnd/src/services/classRecommendationService.js`. Danh sách lý do rỗng = đủ điều kiện. Dùng chung cho: khu vực đề xuất, THPT, THCS, lớp miễn phí (`GET /api/classes?sort=recommended`) và trạng thái đề xuất của giáo viên.

| Yêu cầu | Điều kiện thực tế trong source | Mã lý do |
|---|---|---|
| Đã được Admin phê duyệt | `status === "OPEN"` (chỉ `approveClass` đưa lớp vào OPEN) | `NOT_APPROVED` |
| Không bị hủy / xóa | `status !== "CANCELLED"`, `isDeleted !== true` | `CANCELLED` |
| Không đình chỉ tuyển sinh | không có `enrollmentPlan.action = CANCEL` ở trạng thái `CHOSEN/PENDING/APPROVED` | `ENROLLMENT_SUSPENDED` |
| Khóa học chuẩn hoạt động | Course `status = ACTIVE`, không xóa (giống `createEnrollment`) | `COURSE_INACTIVE` |
| Giáo viên hợp lệ | User `role = TEACHER`, `status = ACTIVE`, `teacherProfile.verificationStatus = VERIFIED`, không xóa (giống danh sách giáo viên công khai) | `TEACHER_INACTIVE` |
| Đã đến thời điểm tuyển sinh | `!enrollmentStart || enrollmentStart <= now` | `ENROLLMENT_NOT_STARTED` |
| Chưa hết hạn tuyển sinh | `!isEnrollmentClosed(cls, now)` (P1-06: lớp có chính sách cần `enrollmentEnd > now`; lớp cũ đóng khi `enrollmentEnd < now`) | `ENROLLMENT_CLOSED` |
| Còn chỗ | `enrolledCount < capacity` (cùng bộ đếm atomic khi đăng ký) | `FULL` |
| Có lịch học hợp lệ | `schedule` không rỗng và có `startDate` | `INVALID_SCHEDULE` |
| Chưa khai giảng | `IN_PROGRESS/COMPLETED` bị loại; `startDate >= 00:00 hôm nay (UTC+7)` — cùng quy tắc catalog cũ, nay tách thành `upcomingStartCutoff` dùng chung | `STARTED` |

## Sĩ số

- **Không** yêu cầu đủ sĩ số tối thiểu — lớp thiếu sĩ số vẫn hiển thị.
- Lớp hết chỗ / hết hạn bị loại **trước** khi tính điểm, nên điểm cao không giữ được lớp trên Home.
- Lớp dời khai giảng: Backend P1-06 ghi lịch đã duyệt vào chính `startDate/enrollmentEnd/schedule` của Class khi Admin duyệt; đề nghị đang chờ không đổi các trường này → chỉ lịch đã duyệt có hiệu lực được dùng.

## Cơ chế loại

`rankEligibleClasses(query)`:
1. `Class.find({ ...query, status: "OPEN", isDeleted ≠ true })` — `query` là bộ lọc catalog của khu vực (search, category, subject, classTypes, price...).
2. `evaluateClasses` lấy trong 4 truy vấn gộp: Course hoạt động, giáo viên hợp lệ, thống kê đánh giá, số `CONFIRMED`.
3. Bỏ mọi lớp có lý do ≠ rỗng, rồi mới tính điểm và sắp xếp.

Điều kiện này **chặt hơn hoặc bằng** `createEnrollment`, nên lớp được đề xuất luôn đăng ký được tại thời điểm tính. Backend vẫn kiểm tra lại khi học sinh đăng ký (không đổi luồng đăng ký).

Danh sách catalog mặc định (`sort` khác `recommended`, dùng ở trang tìm kiếm `/classes`) **giữ nguyên** hành vi cũ.
