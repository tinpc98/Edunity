# 01. TỔNG KẾT TRIỂN KHAI — EDUNITY V4 PROMPT 09 (BẢNG ĐIỂM, NHẬN XÉT ĐỊNH KỲ & TỔNG KẾT KHÓA HỌC)

## 1. Thông tin chung
- **Dự án:** Website kết nối học tập — Edunity
- **Workspace:** `D:\Dự Án\Edunity`
- **Nhánh Git:** `feature/teacher-admin` (base commit `c50411a147c0145acd3c025d0c8d140bfcc53090`)
- **Phạm vi Prompt 09:** Bảng điểm tổng hợp theo lớp học (`GradebookConfig`, `StudentProgressReview`, tái sử dụng `GradeHistory`), cấu hình trọng số (mặc định 40/60, tổng 100%, chuyên cần tách riêng 0%), chính sách xử lý điểm thiếu `EXCLUDE_WITH_FLAG` (không áp dụng hồi tố `ZERO_AFTER_DEADLINE`), nhận xét định kỳ và tổng kết cuối khóa có snapshot đóng băng, ràng buộc cửa sổ sửa điểm 7 ngày sau tổng kết (`OD-08`) xuyên suốt các API chấm bài tập/kiểm tra/bảng điểm + quyền Admin mở khóa tạm thời, xuất Excel `.xlsx` chống formula injection, và rà soát khắc phục phạm vi lịch sử học sinh vào muộn ở `resolveSessionRoster`.
- **Giới hạn tuân thủ:** Không triển khai dashboard tiến độ đa môn (Prompt 10), không xếp hạng học sinh công khai, không sửa `.env`, không đụng chạm database vận hành, không bật `financialSettlementJob`, không ảnh hưởng PayOS/hoàn tiền/học bổng/LiveKit, không `commit`/`push`/`reset`/`stash`.

## 2. Các tệp tạo mới & cập nhật chính

### Backend
- `BackEnd/src/models/GradebookConfig.js` (mới) & `BackEnd/src/models/StudentProgressReview.js` (mới), export trong `BackEnd/src/models/index.js`
- `BackEnd/src/utils/xlsxBuilder.js` (mới): trình tạo file `.xlsx` thuần Node không phụ thuộc thư viện ngoài, có làm sạch công thức chống formula injection (`=`, `+`, `-`, `@`, `\t`, `\r`)
- `BackEnd/src/services/gradebookService.js` (mới): tính bảng điểm thang 10, cấu hình trọng số, nhận xét định kỳ & tổng kết cuối khóa (đơn lẻ + hàng loạt), `assertGradeEditAllowed`, `flagFinalSummaryNeedsUpdate`, `adminUnlockGradebookEdit`, xuất `.xlsx`, và helper `getStudentClassSummaryForProgress` cho Prompt 10
- `BackEnd/src/controllers/gradebookController.js` (mới), `BackEnd/src/routes/gradebookRoutes.js` (mới), mount trong `BackEnd/src/app.js`
- `BackEnd/src/services/assignmentService.js` & `BackEnd/src/services/assessmentService.js`: tích hợp `assertGradeEditAllowed` (chặn sửa quá 7 ngày sau tổng kết) và `flagFinalSummaryNeedsUpdate` (gắn cờ `needsUpdate` khi sửa điểm thành phần sau tổng kết)
- `BackEnd/src/services/sessionEvaluationService.js`: khắc phục `resolveSessionRoster` không đưa học sinh ghi danh sau thời điểm buổi học kết thúc vào danh sách buổi học cũ (mục XI)
- `BackEnd/scripts/migrationPreflight.js`: bổ sung 2 unique index specs (`gradebookconfigs.classId_1` và `studentprogressreviews.classId_1_studentId_1` partial `FINAL_SUMMARY`, tổng **45 specs**) + cờ CLI `--gradebook-dry-run`
- `BackEnd/tests/schemaInventory.test.js`, `BackEnd/tests/migrationPreflight.test.js`, `BackEnd/tests/gradebook.test.js` (mới), `BackEnd/tests/gradebook.browser.test.js` (mới)

### Frontend (Jade UI, 100% tiếng Việt)
- `FrontEnd/src/features/learning/gradebookApi.ts` (mới)
- `FrontEnd/src/features/learning/TeacherGradebookTab.tsx` (mới) — tab **Bảng điểm** trong `TeacherClassDetailPage.tsx` (bảng điểm cuộn ngang cố định tên học viên, xem chi tiết nguồn điểm, xuất `.xlsx`, cấu hình trọng số, nhận xét định kỳ & tổng kết, lịch sử điểm & trọng số)
- `FrontEnd/src/features/learning/StudentClassGradebookCard.tsx` (mới) — nhúng trong `StudentClassSessionsPage.tsx`
- `FrontEnd/src/features/learning/ParentClassGradebookCard.tsx` (mới) — nhúng theo từng lớp trong `ParentChildProgressPage` (`ParentChildrenPage.tsx`)
- `FrontEnd/src/features/learning/AdminClassGradebookCard.tsx` (mới) — nhúng trong `AdminClassDetailPage.tsx` (chỉ xem + nút **Mở quyền sửa điểm** có lý do)
- `FrontEnd/src/features/notifications/notificationRoute.ts` & `FrontEnd/src/utils/apiErrorMap.ts`
