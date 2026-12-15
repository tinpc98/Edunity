# Bản ghi nghiệm thu Full-Stack Prompt 06

Ngày 11/12/2026 (Asia/Saigon). Môi trường kiểm thử cô lập: Chrome headless, Express HTTP trên loopback `127.0.0.1`, MongoDB 7.0.14 `MongoMemoryReplSet` tạm (`EDUNITY_TEST_MONGO_TMP` trên ổ `C:`), thư mục lưu trữ tệp tạm (`STORAGE_DIR` trong `os.tmpdir()`) và bản build giao diện `VITE_API_BASE_URL=/api` trong thư mục tạm. Không sửa `.env`, không chạm database vận hành.

## 1. Luồng Full-Stack Prompt 06 trên Chrome thật (`tests/assignments.browser.test.js`)

| Bước xác minh | Kết quả |
| --- | --- |
| 1. Giáo viên đăng nhập, mở chi tiết lớp -> tab **Bài tập** -> tạo và công bố bài tập | PASS |
| 2. Học sinh đăng nhập, mở `/student/assignments`, nhập nội dung + tải ảnh PNG (`SUBMISSION_FILE`) và nộp phiên bản #1 | PASS |
| 3. Giáo viên mở **Xem & Chấm bài**, xem bài nộp #1, nhập lý do và bấm **Yêu cầu làm lại** | PASS |
| 4. Học sinh thấy cảnh báo lý do làm lại và nộp phiên bản #2 (bảo toàn lịch sử phiên bản #1) | PASS |
| 5. Giáo viên chấm điểm `9.5/10`, nhập nhận xét và bấm **Trả bài & Công bố điểm** | PASS |
| 6. Học sinh tải lại trang và thấy điểm `9.5/10` đã công bố | PASS |
| 7. Phụ huynh liên kết (không yêu cầu `financialVerified`) mở trang Tiến độ của con và thấy bài tập, điểm và nhận xét đã công bố | PASS |
| 8. Thu hồi `FamilyLink` (`REMOVED`) -> phụ huynh lập tức mất quyền truy cập bài tập của con ở request kế tiếp | PASS |

Tổng kết `tests/assignments.browser.test.js`: **1 passed, 1 total** (`22.23 s`).

## 2. Kiểm thử Chrome hồi quy Prompt 03–05

- `tests/classLearning.browser.test.js`: PASS (`30.007 s`)
- `tests/familyLinkV4.browser.test.js`: PASS (`56.702 s`)
- `tests/familyBrowser.test.js`: PASS (`57.657 s`)
- `tests/studentTuitionRefund.test.js`: PASS (`16.537 s`)
- Tổng kết 4 suite hồi quy: **4/4 suite PASS, 8/8 tests PASS**.

## 3. Kiểm thử Preflight CLI Read-Only

```powershell
node scripts/migrationPreflight.js --assignment-dry-run
```

Kết quả JSON:

```json
{
  "dryRun": true,
  "duplicateSubmissions": 0,
  "orphanAssignments": 0,
  "orphanSubmissions": 0,
  "invalidScoreSubmissions": 0
}
```

Toàn bộ token, khóa ký, mật khẩu, dữ liệu người dùng và đường dẫn tạm đã được loại bỏ khỏi báo cáo.
