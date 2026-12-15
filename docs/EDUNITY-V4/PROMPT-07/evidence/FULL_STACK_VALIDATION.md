# BẰNG CHỨNG XÁC MINH FULL-STACK — EDUNITY V4 PROMPT 07

## 1. Trạng thái Git & Môi trường
- **Workspace:** `D:\Dự Án\Edunity`
- **Nhánh:** `feature/teacher-admin`
- **Base commit:** `c50411a147c0145acd3c025d0c8d140bfcc33090` (chưa commit/push/reset/stash)
- **Tệp `.env` và database vận hành:** Không chỉnh sửa.

## 2. Bằng chứng chạy kiểm thử (đã làm sạch thông tin nhạy cảm)

### 2.1. Prompt 07 Backend Unit & Integration (`tests/assessments.test.js`)
```text
PASS tests/assessments.test.js (16.516 s)
  Prompt 07 — Online Assessments, Auto-Grading, Manual Essay Grading, Auto-Submit & RBAC
    √ Full lifecycle: draft -> questions & reorder -> publish -> lock after start -> reload resume -> auto-grade + manual essay -> publish -> edit GradeHistory -> parent view & revocation (2912 ms)
    √ Auto-submit cron, server deadline enforcement on save/submit, and concurrency safety (1749 ms)
    √ Multi-attempt LATEST official score, ARCHIVED score retention, demo exclusion, reschedule remap & strict RBAC (2052 ms)
Test Suites: 1 passed, 1 total
Tests:       3 passed, 3 total
```

### 2.2. Prompt 07 Chrome Full-Stack E2E (`tests/assessments.browser.test.js`)
```text
PASS tests/assessments.browser.test.js (36.967 s)
  Prompt 07 Full-Stack in Chrome with isolated Express and MongoDB Replica Set
    √ Chrome full-stack: Teacher creates & publishes -> Student answers, reloads & submits -> Teacher grades essay & publishes -> Student & Parent view -> Revoke FamilyLink (19474 ms)
    √ Chrome full-stack: Expired attempt auto-submits cleanly via backend sweep (3785 ms)
Test Suites: 1 passed, 1 total
Tests:       2 passed, 2 total
```

### 2.3. Migration Preflight Dry-Run (`--assessment-dry-run`)
```json
{
  "dryRun": true,
  "duplicateAttempts": 0,
  "duplicateInProgress": 0,
  "orphanQuestions": 0,
  "invalidScores": 0
}
```

### 2.4. Chrome Full-Stack Regression (Prompt 04–06)
```text
PASS tests/familyBrowser.test.js (76.838 s)
PASS tests/familyLinkV4.browser.test.js (56.513 s)
PASS tests/classLearning.browser.test.js (27.953 s)
PASS tests/assignments.browser.test.js (17.312 s)
Test Suites: 4 passed, 4 total
Tests:       5 passed, 5 total
```

### 2.5. Full Backend Jest Regression Suite (sau chỉnh sửa cuối cùng)
```text
Test Suites: 5 skipped, 116 passed, 116 of 121 total
Tests:       8 skipped, 1979 passed, 1987 total
Snapshots:   0 total
Time:        1650.474 s
```

### 2.6. FrontEnd Lint, TypeScript, Vite Build & Playwright E2E
```text
oxlint: Found 11 warnings and 0 errors (0 warnings in Prompt 07 files).
tsc -b && vite build: ✓ 3536 modules transformed. ✓ built in 6.41s
Playwright E2E: 54 passed, 7 failed (all 7 pre-existing outside Prompt 07 scope)
```
