# 03 — Điểm uy tín giáo viên (P2-01B)

## Nguồn

Collection `Review` hiện có. Hàm: `getTeacherRatingStats(teacherIds)` — một aggregation cho tất cả giáo viên trong request (không N+1, không tính lại theo từng lớp).

## Đánh giá hợp lệ

| Yêu cầu | Cách đảm bảo |
|---|---|
| Học sinh thực tế, enrollment hợp lệ | `$lookup` Enrollment theo `enrollmentId`; enrollment phải `CONFIRMED`/`COMPLETED` và đúng `studentId` + `classId` của review. Enrollment đã hủy/hoàn tiền sau đó → review không được tính. |
| Đã tham gia lớp | Đã kiểm tra lúc tạo (`createReview`: lớp đã bắt đầu + có điểm danh có mặt nếu lớp có điểm danh). Không thêm điều kiện "hoàn thành toàn khóa" vì sẽ loại phần lớn review hiện có. |
| Lớp thuộc giáo viên | `$lookup` Class; `class.teacherId === review.teacherId`. |
| Không tự đánh giá | `studentId !== teacherId`. |
| Không trùng | Unique `enrollmentId` sẵn có + gộp theo (`teacherId`, `classId`, `studentId`), lấy bản cập nhật mới nhất. |
| Không vi phạm / bị loại | `isHidden ≠ true`, `isDeleted ≠ true` (cơ chế kiểm duyệt Admin hiện có). |

Không xóa hay sửa dữ liệu đánh giá cũ.

## Ba khái niệm tách biệt

| Khái niệm | Trường | Dùng ở đâu |
|---|---|---|
| Điểm lớp | `Class.ratingAverage/ratingCount` | Trang chi tiết lớp, danh sách tìm kiếm (không đổi) |
| Điểm tổng hợp giáo viên (thật) | `teacherRatingAverage/teacherRatingCount` trong response Home; `ratingAverage/ratingCount` của `/teachers?featured=true` | Hiển thị cho học sinh |
| Điểm uy tín (xếp hạng) | `reputationScore` 0–100 | Chỉ nội bộ + màn hình giáo viên chủ lớp |

## Công thức

```
weightedRating  = (R × V + C × M) / (V + M)      V = 0 → C
reputationScore = clamp(((weightedRating − 1) / 4) × 100, 0, 100)
```

Cấu hình tập trung: `RECOMMENDATION_CONFIG.reputation = { priorRating: 4.0, priorWeight: 5 }`.

| GV | R | V | weightedRating | reputationScore |
|---|---:|---:|---:|---:|
| A | 4,8 | 100 | 4,762 | 94,05 |
| B | 4,9 | 20 | 4,720 | 93,00 |
| C | 5,0 | 1 | 4,167 | 79,17 |
| D | 4,5 | 50 | 4,455 | 86,36 |
| E | — | 0 | 4,000 | 75,00 |

R/V thiếu, NaN hoặc 0 → dùng C, không chia cho 0.

## Giáo viên mới

Xếp hạng bằng điểm trung lập 75/100, nhưng API công khai trả `teacherRatingCount = 0`, `teacherRatingAverage = 0`; Frontend hiển thị "Chưa có đánh giá" (không hiện sao).
