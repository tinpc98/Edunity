# 00. Tiến độ nghiệm thu Prompt 12C

Nhánh `feature/teacher-admin`, HEAD `c50411a147c0145acd3c025d0c8d140bfcc53090`, ahead 2, behind 0 theo upstream local. Index trống. Workspace có 123 tệp tracked sửa và 76 mục untracked (bao gồm `EDUNITY_V4_PROMPT_12C_REPORT.zip` sau đóng gói) theo `git status --porcelain`. Ổ C còn ~9,1 GiB, ổ D còn ~18,5 GiB. Node v22.16.0.

| Nhóm | Lệnh hoặc bằng chứng đang dùng | Trạng thái |
| --- | --- | --- |
| Jest và Chrome tích hợp | Codex chạy lượt nền `128 PASS / 1 FAIL` (`payosUnifiedIntent.pr1.test.js` do runner đặt `PAYOS_TUITION_ENABLED=false`) và lượt cuối dừng ở `110/129` suite (`1.926 PASS, 0 FAIL`). Antigravity tiếp quản trên cùng phiên bản mã nguồn cuối (hash không đổi sau 20:50:13) và chạy trọn vẹn `jest --maxWorkers=2 --workerIdleMemoryLimit=768MB --silent --json` với đủ 9 biến Chrome trỏ `FrontEnd/dist/prompt12c` | **Hoàn thành: 129/129 suite PASS, 2.007/2.007 test PASS, 0 FAIL, 0 SKIP** (`1029,9s`) |
| Frontend | `npm.cmd run lint`, `npx.cmd --no-install tsc -b`, `npm.cmd run build -- --outDir dist/prompt12c` với `VITE_API_BASE_URL=/api` (Codex thực hiện trên mã nguồn cuối) | **Hoàn thành: 0 errors, 11 pre-existing lint warnings, 3.549 module, bundle chính 4.021,11 kB (gzip 1.040,63 kB)** |
| Playwright | `node dist/prompt12c-runner.mjs --workers=1 --reporter=list,json` trên Chrome và Vite preview loopback (Codex thực hiện trên mã nguồn cuối) | **Hoàn thành: 12 spec, 61 PASS, 0 FAIL, 0 SKIP, 0 flaky** (`148,2s`) |
| Tài chính, database, TTL | So harness migration 12B trên MongoDB 7.0.14 replica set + `jest --runInBand --runTestsByPath tests/classLearning.test.js tests/teacherClassFlow02.test.js tests/classLearning.browser.test.js --silent` (Codex thực hiện trên mã nguồn cuối) | **Hoàn thành: 85 model, 45/45 unique, 15 partial specs, 0 mismatch; TTL & thu hồi quyền 75/75 PASS trên 3 suite (gồm Chrome)** |
| Báo cáo cuối và ZIP | `00_PROGRESS.md`, `01`..`04`, `evidence/FULL_STACK_VALIDATION.md` và `EDUNITY_V4_PROMPT_12C_REPORT.zip` (Antigravity hoàn thiện) | **Hoàn thành — Kết luận: `LOCAL_ACCEPTED`** |

Log tạm dùng tiền tố `edunity-p12c-` dưới thư mục tạm hệ thống. Toàn bộ kiểm thử chạy cô lập trên MongoDB Replica Set bộ nhớ (`EDUNITY_TEST_MONGO_TMP`), loopback Vite preview và PayOS sandbox — không sửa `.env`, không đụng chạm database vận hành và không bật `financialSettlementJob`.
