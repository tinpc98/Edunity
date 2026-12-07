# 05 — API Backend

Envelope chung giữ nguyên: `{ success: true, data }`. Price là Decimal128 → `serializeDecimal128` như các API catalog khác.

## Mới: `GET /api/classes/recommended` (công khai)

Khu vực "Lớp học đề xuất". Không tham số.

```json
{ "items": [ ClassPublic & { "confirmedCount"?: number, "teacherRatingAverage": number, "teacherRatingCount": number } ], "total": 3 }
```

- Tối đa 8 lớp, tối đa 2 lớp/giáo viên, đã xếp hạng.
- `teacherRatingAverage` làm tròn 2 chữ số, `0` khi `teacherRatingCount = 0`.
- **Không** trả `recommendationScore`, `reputationScore` hay điểm thành phần.

## Thay đổi: `GET /api/classes?sort=recommended` (công khai)

Giá trị `sort` mới; mọi bộ lọc hiện có (search, categoryId, subjectId, courseId, teacherId, classTypes, minPrice, maxPrice, page, pageSize ≤ 100) vẫn áp dụng. Khác các sort cũ:

- Chỉ trả lớp đủ điều kiện (xem 02).
- Xếp hạng toàn bộ kết quả rồi mới cắt trang; `total`/`totalPages` tính trên tập đủ điều kiện.
- Item có thêm `teacherRatingAverage`, `teacherRatingCount`, `confirmedCount` (lớp P1-06).

Các giá trị `sort` khác và mặc định (`startDate ↑`) **không đổi** → trang tìm kiếm `/classes`, bộ lọc và phân trang không bị ảnh hưởng.

## Thay đổi: `GET /api/teachers?featured=true`

Xếp theo `reputationScore` ↓ → số đánh giá hợp lệ ↓ → `_id`, trên toàn bộ giáo viên công khai rồi mới `limit`. `ratingAverage/ratingCount` trong response là thống kê đánh giá hợp lệ (cùng nguồn với điểm uy tín). `featured` khác `true` giữ nguyên (`createdAt ↓`).

## Mới: `GET /api/teacher/classes/:id/recommendation-status` (TEACHER)

Phân quyền: `authMiddleware` + `requireRole("TEACHER")`; lớp phải thuộc giáo viên đang đăng nhập, ngược lại `403 FORBIDDEN`; id sai/không tồn tại `404 CLASS_NOT_FOUND`.

```ts
{
  classId: string;
  state: "RECOMMENDED" | "ELIGIBLE_NOT_SELECTED" | "INELIGIBLE";
  eligible: boolean;
  reasons: { code: string; message: string }[];       // mã ở 02_CLASS_VISIBILITY_RULES
  notSelectedReason: "TEACHER_LIMIT" | "LOW_SCORE" | null;
  teacherRating: { ratingAverage: number; ratingCount: number; hasRatings: boolean };
  reputationScore: number;                              // 0–100, 1 chữ số
  breakdown: Record<"reputation"|"urgency"|"need"|"freshness", { score: number; points: number; maxPoints: number }>;
  recommendationScore: number;                          // 0–100, 1 chữ số
  minimumEnrollment: number | null;
  confirmedCount: number | null;
  limits: { homeLimit: number; perTeacherLimit: number };
  evaluatedAt: string;
}
```

Không trả dữ liệu tài chính, thông tin học sinh, hay điểm/thứ hạng của lớp khác.

## Cache & đồng bộ

- Backend **không cache**: mỗi request tính lại từ DB tại `now` → hủy lớp, hết chỗ, hết hạn, duyệt lớp, duyệt dời lịch, ẩn/xóa đánh giá, đổi trạng thái giáo viên, ngừng khóa học đều có hiệu lực ngay ở request kế tiếp. Không thêm cron.
- Frontend: React Query `staleTime` 2 phút (giữ cấu hình Home hiện có) → lớp không hợp lệ hiển thị tối đa ~2 phút trên một tab đang mở, và luồng đăng ký vẫn chặn ở Backend.
- Trạng thái giáo viên dùng key `classKeys.teacherRecommendation(id)` lồng dưới `teacherDetail(id)` → mọi invalidate chi tiết lớp hiện có đều làm mới thẻ trạng thái.
