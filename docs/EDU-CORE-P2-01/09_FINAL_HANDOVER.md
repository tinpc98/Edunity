# 09 — Bàn giao P2-01

**Kết luận: GO cho staging/UAT. NO-GO production** cho đến khi hoàn tất kiểm thử giao diện thủ công (mục "Hướng dẫn kiểm thử") — phần đó chưa chạy trong phiên triển khai.

## Trạng thái từng task

| Task | Trạng thái |
|---|---|
| P2-01A Điều kiện hiển thị | Xong — `ineligibilityReasons`, dùng chung cho mọi khu vực lớp trên Home và màn hình giáo viên |
| P2-01B Uy tín giáo viên | Xong — Bayesian C=4, M=5 trên đánh giá hợp lệ |
| P2-01C Điểm đề xuất | Xong — 40/30/20/10, cấu hình tập trung, sắp xếp ổn định |
| P2-01D Áp dụng cho Home | Xong — THPT, THCS, miễn phí dùng `sort=recommended`; giáo viên nổi bật theo uy tín |
| P2-01E Khu vực "Lớp học đề xuất" | Xong về code; **chưa kiểm tra trực quan / responsive trên trình duyệt** |
| P2-01F Trạng thái cho giáo viên | Xong về code; **chưa kiểm tra trực quan** |
| P2-01G Đồng bộ, kiểm thử | Test tự động Backend + typecheck/lint/build Frontend PASS; hồi quy thủ công chưa chạy |

## File thay đổi

Backend
- `BackEnd/src/services/classRecommendationService.js` (mới)
- `BackEnd/src/services/catalogService.js` — `sort=recommended`, featured teachers theo uy tín, `getRecommendedClasses`, dùng `upcomingStartCutoff` chung
- `BackEnd/src/controllers/catalogController.js`, `BackEnd/src/routes/catalogRoutes.js` — `GET /api/classes/recommended`
- `BackEnd/src/controllers/teachingController.js`, `BackEnd/src/routes/teachingRoutes.js` — `GET /api/teacher/classes/:id/recommendation-status`
- `BackEnd/tests/p2ClassRecommendation.test.js` (mới), `BackEnd/tests/authorization.test.js` (thêm route công khai vào allowlist)

Frontend
- `FrontEnd/src/features/home/components/RecommendedClassesSection.tsx` (mới)
- `FrontEnd/src/components/common/ClassRecommendationStatusCard.tsx` (mới)
- `FrontEnd/src/features/home/HomePage.tsx`, `hooks/useHomeData.ts`, `components/ClassCard.tsx`, `components/HomeClassSection.tsx`, `components/THPTSection.tsx`
- `FrontEnd/src/features/teacher/classes/detail/TeacherClassDetailPage.tsx`
- `FrontEnd/src/services/classDiscovery.service.ts`, `FrontEnd/src/services/class.service.ts`, `FrontEnd/src/api/classAdapters.ts`
- `FrontEnd/src/types/class.ts`, `types/classDiscovery.ts`, `types/home.ts`

Tài liệu: `docs/EDU-CORE-P2-01/01…09`.

Không có thay đổi schema, index, migration, seed hay biến môi trường. Chưa commit (theo quy tắc).

## Cấu hình

`RECOMMENDATION_CONFIG` trong `classRecommendationService.js` (C, M, trọng số, cửa sổ 168 giờ, 8 lớp, 2 lớp/giáo viên). Đổi giá trị cần deploy lại Backend; chưa đưa vào PlatformSetting vì không có yêu cầu chỉnh lúc chạy.

## Phụ thuộc

- P1-06 đã triển khai → điểm nhu cầu sĩ số hoạt động cho lớp có `minimumEnrollment`. Lớp cũ (null) nhận 0 điểm, không tự gán.
- Lớp seed thiếu `reviewedAt` và `enrollmentStart` nhận freshness = 0.

## Rủi ro còn tồn tại

1. **Home hiện ít lớp hơn trước**: THPT/THCS/miễn phí giờ loại lớp hết chỗ, hết hạn, chưa mở tuyển sinh, không có `schedule`/`startDate`, giáo viên chưa VERIFIED/không ACTIVE. Dữ liệu demo cũ thiếu lịch có thể biến mất khỏi Home — đây là chủ đích của P2-01A nhưng cần kiểm tra dữ liệu staging.
2. Thống kê "lớp đang mở / học sinh" trên thẻ Giáo viên nổi bật nay chỉ tính lớp đủ điều kiện tuyển sinh.
3. Hiệu năng: xếp hạng tải toàn bộ lớp OPEN khớp bộ lọc vào bộ nhớ (ghi `shortcut:` trong code). Mỗi lần tải Home có 2 lượt xếp hạng + 1 lượt cho giáo viên nổi bật; ổn ở quy mô hiện tại, cần đo nếu số lớp OPEN lên hàng chục nghìn.
4. `ratingAverage/ratingCount` của `/teachers?featured=true` nay là thống kê đánh giá hợp lệ; có thể lệch nhẹ với `teacherProfile.rating*` lưu sẵn nếu tồn tại review có enrollment đã hủy.
5. Lớp không hợp lệ có thể còn trên một tab đang mở tối đa ~2 phút (React Query `staleTime`); Backend vẫn chặn khi đăng ký.
6. 20 test Backend lỗi có sẵn trên `HEAD` (xem 08) — không do P2-01 nhưng cần đội xử lý riêng.

## Hướng dẫn kiểm thử thủ công

1. **Khách (chưa đăng nhập)** mở `/`: thứ tự Hero → thanh lợi ích → **Lớp học đề xuất** → THPT → THCS → Giáo viên nổi bật → Miễn phí → Trở thành giáo viên → Học bổng. Không có lớp nào hết chỗ/hết hạn. Tối đa 8 thẻ, ≤ 2 thẻ/giáo viên. Thẻ giáo viên mới ghi "Chưa có đánh giá". Không thấy điểm đề xuất.
2. Chỉnh độ rộng 1440 / 1024 / 768 / 375 px: lưới 4 → 2 → 1 cột, không có thanh cuộn ngang.
3. Tắt Backend hoặc chặn `/api/classes/recommended` trong DevTools: khu vực đề xuất hiện "Thử lại", các khu vực khác vẫn hiển thị.
4. THPT: thẻ lớn có badge "Lớp đề xuất"; bấm các tab môn — thứ tự vẫn theo điểm. THCS: tab Lớp 6–9 hoạt động.
5. Bấm "Xem lớp" → `/classes/:id`. Trang `/classes` (tìm kiếm, lọc giá, sắp xếp, phân trang) như cũ.
6. **Giáo viên**: mở chi tiết lớp OPEN của mình → thẻ "Trạng thái đề xuất". Tạo 3 lớp cùng giáo viên → lớp thứ 3 báo giới hạn 2 lớp. Lớp chờ duyệt báo "Lớp đang chờ Admin phê duyệt". Truy cập trạng thái lớp của giáo viên khác → 403.
7. **Admin**: ẩn một đánh giá của giáo viên → tải lại Home (sau ≤ 2 phút hoặc F5): điểm và thứ tự cập nhật. Hủy lớp / để lớp hết chỗ → biến mất khỏi Home.
8. Hồi quy: đăng ký FREE, đăng ký PAID + thanh toán, tạo lớp (wizard 4 bước), duyệt, hủy, dời lịch, đánh giá lớp, hồ sơ giáo viên.
