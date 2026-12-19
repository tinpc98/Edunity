# 05. THAY ĐỔI CƠ SỞ DỮ LIỆU VÀ API CONTRACT

## 1. Models & Indexes mới
1. **`GradebookConfig`** (`gradebookconfigs`, hard-lifecycle):
   - `classId` (unique), `teacherId`, `assignmentWeight` (default `40`), `testWeight` (default `60`), `attendanceWeight` (fixed `0`), `scaleMax` (`10`), `roundingDecimals` (`2`), `missingPolicy` (`EXCLUDE_WITH_FLAG` | `ZERO_AFTER_DEADLINE`), `missingPolicyEffectiveFrom`, `multipleAttemptPolicy` (`LATEST`), `postFinalizeEditWindowDays` (`7`), `firstFinalizedAt`, `editUnlockUntil`, `editUnlockReason`, `editUnlockedBy`, `isFinalized`, `finalizedAt`, `finalizedBy`, `version`, `updatedBy`.
   - Hook `pre("validate")`: `assignmentWeight + testWeight === 100` và `attendanceWeight === 0`.
2. **`StudentProgressReview`** (`studentprogressreviews`, hard-lifecycle):
   - `classId`, `studentId`, `enrollmentId`, `teacherId`, `reviewType` (`PERIODIC` | `FINAL_SUMMARY`), `periodLabel`, `status` (`DRAFT` | `PUBLISHED` | `REVISED`), `metricsSnapshot`, `academicKnowledge`, `taskCompletion`, `studyAttitude`, `progressSummary`, `teacherComment`, `strengths`, `areasToImprove`, `practicePlan`, `needsUpdate`, `needsUpdateReason`, `draftRevision`, `firstPublishedAt`, `publishedAt`, `isFinalized`, `finalizedAt`, `version`, `revisionHistory`, `isDemo`.
   - Partial unique index: `{ classId: 1, studentId: 1 }` với `reviewType: "FINAL_SUMMARY"` (tối đa 1 bản tổng kết khóa cho mỗi học sinh/lớp).
3. **Tái sử dụng `GradeHistory`:** Hỗ trợ `GRADEBOOK_CONFIG` (`WEIGHT_CHANGED`, `ADMIN_EDIT_UNLOCKED`) và `PROGRESS_REVIEW` (`INITIAL_PUBLISH`, `FINAL_SUMMARY_ADJUSTED`).

## 2. Migration Preflight
- `BackEnd/scripts/migrationPreflight.js` nâng tổng `UNIQUE_INDEX_SPECS` lên **45** (+2 spec cho `gradebookconfigs` và `studentprogressreviews`).
- Bổ sung CLI `--gradebook-dry-run` (kiểm tra `duplicateConfigs`, `duplicateFinalSummaries`, `invalidWeightConfigs`; chỉ đọc).

## 3. Danh sách API đã triển khai (`/api`)

### Teacher (`/api/teacher/*` — chỉ `TEACHER`)
- `GET /api/teacher/classes/:classId/gradebook`
- `PUT /api/teacher/classes/:classId/gradebook-config`
- `GET /api/teacher/classes/:classId/gradebook/export` (trả `.xlsx` chuẩn OOXML + chống formula injection)
- `GET /api/teacher/classes/:classId/grade-history`
- `GET /api/teacher/classes/:classId/progress-reviews`
- `POST /api/teacher/classes/:classId/progress-reviews`
- `POST /api/teacher/classes/:classId/gradebook/finalize-bulk`

### Admin (`/api/admin/*` — chỉ `ADMIN`)
- `GET /api/admin/classes/:classId/gradebook`
- `GET /api/admin/classes/:classId/gradebook/export`
- `GET /api/admin/classes/:classId/grade-history`
- `POST /api/admin/learning/classes/:classId/gradebook-unlock`
- `GET /api/admin/learning/grade-audits`

### Student & Parent
- `GET /api/student/classes/:classId/grades` (`STUDENT` + `student.learning`)
- `GET /api/parent/children/:studentId/classes/:classId/grades` (`PARENT` + `parent.children` + `parent.learning` + `assertLinkedChild`)
