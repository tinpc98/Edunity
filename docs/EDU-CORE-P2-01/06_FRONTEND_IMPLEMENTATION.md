# 06 — Frontend

## Cấu trúc Home

| Trước | Sau |
|---|---|
| Hero (danh mục + banner) | Hero (danh mục + banner) |
| StatsStrip | StatsStrip |
| — | **RecommendedClassesSection (mới)** |
| THPT | THPT |
| THCS | THCS |
| Giáo viên nổi bật | Giáo viên nổi bật |
| Lớp miễn phí | Lớp miễn phí |
| Trở thành giáo viên | Trở thành giáo viên |
| Học bổng | Học bổng (không chạm) |

## Thêm mới

- `features/home/components/RecommendedClassesSection.tsx` — `SectionHeader` + lưới `ClassCard compact` (`grid-cols-1 sm:grid-cols-2 lg:grid-cols-4`, cùng breakpoint với `HomeClassSection`). Tiêu đề "Lớp học đề xuất", mô tả theo yêu cầu, màu `#0D9488`/`#0F766E` sẵn có.
  - Loading: skeleton giống `FreeClassSection`.
  - Rỗng: ẩn khu vực.
  - Lỗi: hộp viền đứt + nút "Thử lại" (`refetch`); query riêng nên không ảnh hưởng các section khác.
- `components/common/ClassRecommendationStatusCard.tsx` — xem 07.

## Chỉnh sửa

| File | Thay đổi |
|---|---|
| `features/home/HomePage.tsx` | Chèn `RecommendedClassesSection` sau `StatsStrip`. |
| `features/home/hooks/useHomeData.ts` | `baseFilters.sort = "recommended"` (THPT, THCS, lớp miễn phí, thống kê giáo viên); hook mới `useHomeRecommendedClasses`; `toHomeClassItem` dùng điểm thật của giáo viên khi có. |
| `features/home/components/ClassCard.tsx` | Hiện `★ 4,8 (100)` hoặc "Chưa có đánh giá" khi số đánh giá = 0. |
| `features/home/components/HomeClassSection.tsx` | Thẻ lớn dùng điểm giáo viên / "Chưa có đánh giá". Lớp điểm cao nhất (phần tử đầu từ Backend) vẫn vào thẻ lớn. |
| `features/home/components/THPTSection.tsx` | Badge thẻ lớn "Khai giảng gần nhất" → "Lớp đề xuất" (nhãn cũ sai sau khi đổi thứ tự). |
| `services/classDiscovery.service.ts` | Cho phép `sort=recommended`; `fetchRecommendedClasses()`. |
| `services/class.service.ts` | `getMyClassRecommendationStatus`, key `teacherRecommendation`. |
| `api/classAdapters.ts`, `types/class.ts`, `types/classDiscovery.ts`, `types/home.ts` | Trường tùy chọn `teacherRatingAverage/Count`, `ratingCount`, type `ClassRecommendationStatus`, `SortOption` thêm `recommended`. |
| `features/teacher/classes/detail/TeacherClassDetailPage.tsx` | Hiển thị thẻ trạng thái đề xuất ở tab Tổng quan cho lớp `PENDING_APPROVAL`/`OPEN`. |

Tab lọc môn (THPT) và khối (THCS) không đổi — vẫn lọc phía client trên danh sách đã xếp hạng nên thứ tự được giữ. Thiết kế các section cũ không đổi; chỉ dữ liệu và nhãn điểm.

## Hành vi thay đổi cần biết

- THPT/THCS/miễn phí giờ chỉ hiện lớp còn đăng ký được (lớp hết chỗ, hết hạn, chưa mở tuyển sinh, không có lịch... không còn hiện).
- Cột "lớp đang mở" và "học sinh" trên thẻ Giáo viên nổi bật được tính từ cùng danh sách → chỉ đếm lớp đủ điều kiện tuyển sinh.

## Ảnh chụp

Chưa chụp: phiên làm việc không chạy trình duyệt và không khởi động dev server (dev server Backend trỏ tới DB dùng chung). Cần chụp khi UAT — xem 09.
