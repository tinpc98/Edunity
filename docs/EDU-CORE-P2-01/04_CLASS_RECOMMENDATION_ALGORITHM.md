# 04 — Thuật toán điểm đề xuất lớp (P2-01C)

File: `BackEnd/src/services/classRecommendationService.js` (service duy nhất chứa công thức; controller không tính điểm, Frontend không tính điểm).

## Cấu hình (`RECOMMENDATION_CONFIG`)

| Khóa | Giá trị |
|---|---|
| `reputation.priorRating` (C) | 4.0 |
| `reputation.priorWeight` (M) | 5 |
| `weights` | reputation 0.40, urgency 0.30, need 0.20, freshness 0.10 |
| `urgencyWindowHours` | 168 |
| `freshnessWindowHours` | 168 |
| `homeLimit` | 8 |
| `perTeacherLimit` | 2 |

## Công thức

```
recommendationScore = reputation×0.4 + urgency×0.3 + need×0.2 + freshness×0.1   (mỗi thành phần 0–100, tổng clamp 0–100)

urgency   = clamp(100 × (1 − (enrollmentEnd − now)/1h / 168))      enrollmentEnd null → 0
need      = confirmed < min ? confirmed / min × 100 : 0             lớp không có minimumEnrollment → 0
freshness = clamp(100 × (1 − (now − openedAt)/1h / 168))            openedAt null → 0
openedAt  = max(reviewedAt (lúc Admin duyệt), enrollmentStart)
```

- `now` = giờ server tại request.
- `confirmed` = Enrollment `CONFIRMED` đúng `scheduleVersion` hiện hành (cùng định nghĩa `confirmedCountOf` của P1-06), gộp bằng một aggregation.
- Không dùng `updatedAt`: sửa thông tin lớp không làm mới điểm. Duyệt dời lịch không đổi `reviewedAt` nên không làm mới điểm.
- Lớp hết hạn đã bị loại ở bước eligibility, không bao giờ nhận urgency 100.

## Trường hợp đặc biệt

| Trường hợp | Xử lý |
|---|---|
| Lớp cũ chưa có `minimumEnrollment` (trước P1-06) | need = 0, không tự gán sĩ số tối thiểu |
| Lớp cũ không có `enrollmentEnd` | urgency = 0 |
| Dữ liệu seed không có `reviewedAt` và `enrollmentStart` | freshness = 0 |
| Giáo viên chưa có đánh giá | reputation = 75 (trung lập) |
| NaN / null / chia 0 | `clamp` trả 0; `needScore` trả 0 khi min không hợp lệ |

## Ví dụ (khớp ví dụ trong yêu cầu)

reputation 94, urgency 83,33 (còn 28 giờ), need 80 (4/5), freshness 80 (mở 33,6 giờ):
`37,6 + 25,0 + 16,0 + 8,0 = 86,6 / 100` — có test tương ứng.

## Sắp xếp

`compareRanked`: điểm đề xuất ↓ → điểm uy tín ↓ → `startDate` ↑ (thiếu = cuối) → `_id` ↑. Dùng số thực đầy đủ, chỉ làm tròn 1 chữ số ở API trạng thái giáo viên. Không có yếu tố học phí, doanh thu, trả phí hay chọn tay; không ngẫu nhiên.

## Quy trình

```
Class.find(bộ lọc khu vực + OPEN) → eligibility → tính điểm → sắp xếp → (đề xuất: chọn 8, tối đa 2/GV) | (catalog: cắt trang) → trả về
```

`selectRecommended` duyệt danh sách đã xếp hạng, bỏ qua lớp thứ 3 trở đi của cùng giáo viên (ghi nhận vào `capped` để giải thích cho giáo viên), dừng ở 8 lớp. Không đủ 8 → trả số thực có.

## Giới hạn đã biết

`rankEligibleClasses` tải toàn bộ lớp OPEN khớp bộ lọc vào bộ nhớ (đánh dấu `shortcut:` trong code). Phù hợp quy mô hiện tại (hàng trăm–vài nghìn lớp OPEN); khi lên hàng chục nghìn cần chuyển sang aggregation hoặc bảng điểm tính sẵn.
