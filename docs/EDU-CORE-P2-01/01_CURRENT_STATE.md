# 01 — Hiện trạng trước P2-01

Branch: `BE-2`, working tree sạch khi bắt đầu (commit gốc `dd957a4`). Đối chiếu trực tiếp trên source, không dựa vào audit cũ.

## Trang Home (FrontEnd/src/features/home)

`HomePage.tsx` render theo thứ tự: `HeroSection` (danh mục + banner) → `StatsStrip` (thanh lợi ích) → `THPTSection` → `THCSSection` → `FeaturedTeachersSection` → `FreeClassSection` → `BecomeTeacherSection` → `ScholarshipSection`. Header/Footer thuộc `PublicLayout`.

| Khu vực | Nguồn dữ liệu trước P2-01 | Thứ tự trước P2-01 |
|---|---|---|
| THPT, THCS | `useHomeOpenClasses` → `GET /api/classes?statuses=OPEN&sort=upcoming&pageSize=100`, lọc khối ở client | `startDate` tăng dần |
| Giáo viên nổi bật | `GET /api/teachers?featured=true&limit=4` | `teacherProfile.ratingAverage` giảm dần (chỉ điểm sao) |
| Lớp miễn phí | `GET /api/classes?classTypes=FREE&sort=upcoming&pageSize=4` | `startDate` tăng dần |

`HomeClassSection.tsx` đặt phần tử đầu tiên vào thẻ lớn (`FeaturedClassCard`), 6 phần tử tiếp theo vào `ClassCard`. Thẻ hiển thị `ratingAverage` **của lớp**, không phải của giáo viên.

## Backend liên quan

| Thành phần | Ghi chú |
|---|---|
| `services/catalogService.js` `getClasses` | Chỉ lọc `status=OPEN`, không xóa, `startDate >= 00:00 hôm nay (UTC+7)`. **Không** kiểm tra hạn tuyển sinh, thời điểm mở, chỗ trống, khóa học, giáo viên → lớp hết hạn/hết chỗ vẫn lên Home. |
| `services/enrollmentService.js` `createEnrollment` | Điều kiện đăng ký thật: Course `ACTIVE`, Class `OPEN`, `enrollmentStart <= now`, `!isEnrollmentClosed`, `enrolledCount < capacity` (atomic). |
| `utils/classEnrollmentPolicy.js` | `hasEnrollmentPolicy`, `isEnrollmentClosed` (P1-06). |
| `services/classEnrollmentService.js` | `confirmedCountOf` = Enrollment `CONFIRMED` theo `scheduleVersion` hiện hành. Duyệt dời lịch cập nhật trực tiếp `startDate`, `enrollmentEnd`, `schedule` của Class → trường trên Class luôn là lịch đã duyệt đang hiệu lực. |
| `services/adminClassService.js` `approveClass` | Chuyển `PENDING_APPROVAL → OPEN`, ghi `reviewedAt`. Không luồng nào ghi lại `reviewedAt` sau khi lớp đã OPEN → dùng được làm thời điểm mở tuyển sinh. |
| `models/Review.js` + `services/reviewService.js` | Review 1–5 sao, unique theo `enrollmentId`, chỉ tạo khi có enrollment `CONFIRMED/COMPLETED`, lớp đã bắt đầu, và có điểm danh (nếu lớp có điểm danh). Admin ẩn/xóa mềm/khôi phục; sau mỗi thao tác tính lại `Class.rating*` và `teacherProfile.rating*` (chỉ review không ẩn, không xóa). |
| `models/User.js` | `status` ∈ ACTIVE/PENDING/SUSPENDED/BANNED; `teacherProfile.verificationStatus`. |
| Cache | Backend không có cache cho catalog. Frontend dùng React Query `staleTime` 2 phút cho Home. |

## P1-06

Đã triển khai (xem `docs/EDU-CORE-P1-06/12_FINAL_HANDOVER.md`): `Class.minimumEnrollment`, `approvedEnrollmentPolicy`, `enrollmentPlan`, `scheduleVersion`. Lớp cũ có `minimumEnrollment = null` → `hasEnrollmentPolicy` = false.

## Đánh giá dữ liệu cho uy tín

Đủ để tính: mỗi Review có `teacherId`, `classId`, `studentId`, `enrollmentId`, `rating`, cờ ẩn/xóa. Không cần thêm trường hay migration.

## Kết luận đối chiếu

- Cần một bộ điều kiện eligibility chung — catalog hiện tại lỏng hơn luồng đăng ký.
- Cần sắp xếp ở Backend trước khi phân trang (catalog đang `sort().skip().limit()` theo trường DB).
- Không cần module đánh giá mới; tổng hợp từ `Review` hiện có.
