# 09. Bàn giao sang Prompt 07–10

## 1. Nguồn dữ liệu điểm bài tập chính thức (Single Source of Truth cho Prompt 09)

- Prompt 09 (Bảng điểm & Tổng kết khóa học) **không tạo bảng điểm trùng lặp**; sử dụng trực tiếp helper `assignmentService.getPublishedAssignmentScores(classId, { studentId })` tại `BackEnd/src/services/assignmentService.js`.
- Mỗi phần tử trả về đầy đủ định danh truy vết:
  - `classId`, `studentId`, `enrollmentId`, `assignmentId`, `assignmentTitle`
  - `versionNumber` (phiên bản được công bố chính thức `gradedVersionNumber`)
  - `score`, `maxScore`, `normalizedScore10` (`round2((score / maxScore) * 10)`)
  - `published: true`, `publishedAt`
  - `objectiveIds`, `targetSkills` (`[{ skillId, name }]`)
- Helper tự động loại trừ lớp `isDemo: true`, bài tập `DRAFT`/`ARCHIVED` và các bài chấm nháp (`workStatus !== "PUBLISHED"`).

## 2. Helper và mô hình tái sử dụng cho Prompt 07–10

- **`GradeHistory` (`BackEnd/src/models/GradeHistory.js`):** Đã định nghĩa sẵn đủ `entityType` (`ASSIGNMENT_SUBMISSION`, `ASSESSMENT_ATTEMPT`, `GRADEBOOK_CONFIG`, `PROGRESS_REVIEW`) và `action` (`INITIAL_PUBLISH`, `SCORE_UPDATED`, `WEIGHT_CHANGED`, `FINAL_SUMMARY_ADJUSTED`, `ADMIN_EDIT_UNLOCKED`) để Prompt 07 và Prompt 09 tái sử dụng trực tiếp.
- **`assignmentService.normalizeScore10(score, maxScore)`** và **`computeDisplayState(assignment, submission, opts)`**: Có thể tái sử dụng khi tổng hợp cột bài tập trong bảng điểm và phân biệt `NOT_SUBMITTED` / `OVERDUE` với điểm `0` thật (`EXCLUDE_WITH_FLAG`).
- **`storageService` & `learningAccess`:** Tái sử dụng mẫu tải tệp bảo vệ (`Cache-Control: private, no-store`, kiểm tra quyền trực tiếp không phát Signed URL) cho các tài nguyên học tập nhạy cảm sau này.
- **`StudentLayout` & `TeacherClassDetailPage` & `ParentChildProgressPage`:** Sẵn sàng gắn thêm tab/mục Kiểm tra trực tuyến (Prompt 07), Đánh giá sau buổi học (Prompt 08) và Bảng điểm/Tiến độ đa môn (Prompt 09–10).

## 3. Lưu ý trước khi triển khai Prompt 07

- Chờ nghiệm thu Prompt 06 trước khi bắt đầu Prompt 07 (Kiểm tra trực tuyến).
- Khi triển khai `GradebookConfig` và `FINAL_SUMMARY` ở Prompt 09, bổ sung kiểm tra cửa sổ chỉnh sửa 7 ngày (`postFinalizeEditWindowDays` / `editUnlockUntil`) vào `assignmentService.gradeSubmission` theo `OD-08`.
