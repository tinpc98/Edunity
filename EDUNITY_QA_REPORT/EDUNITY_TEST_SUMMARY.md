# BÁO CÁO TỔNG HỢP KIỂM THỬ HỆ THỐNG EDUNITY (QA ACCEPTANCE REPORT)

- **Dự án:** Website kết nối học tập – Edunity
- **Nhánh / Commit kiểm thử:** `dev` (`f044b2a4342dc1c5e4a80c8eae3d04fbb19ab368`)
- **Ngày thực hiện kiểm thử:** 06/12/2026
- **Môi trường runtime:** Windows, Node.js `v22.16.0`, npm `10.9.2`, Python `3.11.9`, MongoMemoryReplSet `7.0.14` (WiredTiger), Chromium Headless (Playwright)

---

## 1. Tóm tắt Điều hành (Executive Summary)

Đợt kiểm thử nghiệm thu toàn diện được thực hiện nhằm xác minh tính đúng đắn nghiệp vụ, an toàn dữ liệu tài chính/PII, khả năng chống tranh chấp đồng thời (race condition), tính đồng bộ giao diện đa vai trò (6 vai trò x 4 kích thước màn hình) và mức độ sẵn sàng triển khai của hệ thống Edunity trước bảo vệ tốt nghiệp.

### Bảng tổng hợp kết quả thực thi thực tế

| Hạng mục kiểm thử | Quy mô / Tổng | Đạt (PASS) | Lỗi / Chưa đạt | Tỷ lệ / Ghi chú |
| --- | ---: | ---: | ---: | --- |
| **Backend Jest Suites** | 105 suites | 97 | 8 suites fail | 92.38% suites (phần lớn do test cũ lệch spec V3) |
| **Backend Jest Assertions** | 1,870 tests | 1,852 | 18 fail / 0 skip | **99.04%** pass rate; thời gian 19m 34s |
| **Backend Code Coverage** | 222 files | — | — | Lines **82.18%**, Stmts **79.82%**, Funcs **83.55%**, Branches **64.22%** |
| **Frontend Static Checks** | `oxlint` + `tsc -b` + `vite build` | 100% | 0 errors | 0 lỗi lint (8 warnings), 0 lỗi TypeScript, build 9.57s |
| **Frontend Playwright E2E** | 53 tests (9 specs) | 49 | 4 fail | **92.45%** (cả 4 lỗi nằm tại `verification-organization.spec.ts` sau FIX 12/14) |
| **Bộ Test Case Chuẩn hóa 15 Nhóm** | 120 TCs | 104 | 11 FAIL, 3 PARTIAL, 1 BLOCKED, 1 N/A | **86.67%** tổng (88.9% trên nhóm thực thi không N/A/BLOCKED) |
| **Luồng Nghiệp vụ E2E Cô lập** | 5 kịch bản (`E2E-01..05`) | 5 | 0 | **100%** PASS trên `MongoMemoryReplSet` + PayOS HMAC thực |
| **Kiểm thử Bảo mật & Phân quyền** | 11 probes (`SEC-01..11`) | 11 | 0 | **100%** PASS (401/403/404, IDOR, cross-org, anti-spoof, HMAC) |
| **Kiểm thử Race Condition & Tải nhẹ** | 4 races + 2 bursts | 6 | 0 | **100%** PASS (`0` overbook, `0` double-credit, `p95 <= 201.09ms`) |
| **Kiểm tra UI 6 Vai trò x 4 Viewports** | 85 kiểm tra (64 PNG) | 80 | 5 (4 tràn ngang thực, 1 khớp URL script) | 0 crash (`pageerror`), 0 lỗi HTTP 5xx, phát hiện 4 ảnh avatar broken + 31 AntD warnings |

---

## 2. Xử lý Sai lệch Tài liệu Chương 6 & Phạm vi Sản phẩm

### 2.1. Đối chiếu file báo cáo Chương 5–6
- Hệ thống đã tìm kiếm tệp `Edunity_Bao_cao_cap_nhat_Chuong_5_6.docx` trong `D:\Dự Án\Edunity`, Desktop, Documents và Downloads nhưng **tệp không tồn tại trên máy**.
- Tệp hiện có tại Downloads (`Edunity_Bao_cao_hoan_thien_chuong_5.docx`) chỉ chứa mẫu Chương 6 cũ (`"Quản lý sản phẩm"`, 36 test case).
- Theo phương án dự phòng: nhóm QA đã xây dựng bộ **120 Test Case chuẩn hóa** phủ đủ **15 nhóm nghiệp vụ cốt lõi** (`AUTH`, `TEA`, `CAT`, `CUR`, `CLS`, `ENR`, `CLS-LIVE`, `PAY`, `FIN`, `INC`, `CMP`, `VER`, `AWD`, `COM`, `SEC`) trong [EDUNITY_TEST_CASE_RESULTS.xlsx](file:///d:/Dự%20Án/Edunity/EDUNITY_QA_REPORT/EDUNITY_TEST_CASE_RESULTS.xlsx) và [EDUNITY_TEST_MAPPING.json](file:///d:/Dự%20Án/Edunity/EDUNITY_QA_REPORT/EDUNITY_TEST_MAPPING.json).

### 2.2. Thành phần không thuộc phạm vi nghiệm thu UI sản phẩm chính (theo DB Audit)
- `CoursePricingPolicy`: **LEGACY** (UI đã loại bỏ, `classCreationGateService` không phụ thuộc).
- `LearningPath`: **INCOMPLETE** (có routes BE nhưng chưa có UI/service Frontend).
- `TeacherContractReviewPacket` (TEA-16): **INCOMPLETE / Superseded** bởi `TeacherContract` (TEA-12).
- `GuardianConsent`: **INCOMPLETE UI** (được hook ở BE `app.js`, chưa mount hoàn chỉnh ở UI).
- Phân hệ `Sponsor` (`/sponsor/*`, đăng ký `SPONSOR`): Đã **ngừng hoạt động (RETIRED)** và chuyển sang Cổng Chiến dịch Công khai (`/campaigns/*`).

---

## 3. Đánh giá Mức độ Sẵn sàng Nghiệm thu (Go / No-Go Verdict)

- **Kết luận hiện tại: CONDITIONAL PASS (Đạt có điều kiện — cần hoàn tất 4 điểm trước khi bảo vệ/triển khai Production):**
  1. **Cấu hình chính sách hoa hồng (`BUG-CFG-001`):** Thiết lập `COMMISSION_RATE`, `COMMISSION_POLICY_VERSION`, `COMMISSION_POLICY_APPROVED=true` trong `BackEnd/.env` (hoặc cấu hình trong `PlatformSetting`) để mở khóa settlement trả tiền giáo viên (nếu không `evaluateSettlements` sẽ luôn chặn với `POLICY_BLOCKED`).
  2. **Kích hoạt hoặc xác nhận cơ chế chạy `financialSettlementJob.js` (`BUG-JOB-001`):** Import `startFinancialSettlementJob()` vào `server.js` (hoặc tích hợp vào `maintenanceJob.js`) nếu cần tự động giải ngân sau 7 ngày theo lịch định kỳ mà không cần bấm tay.
  3. **Khắc phục lỗi tràn giao diện Mobile (`BUG-UI-001`, `BUG-UI-002`):** Sửa responsive cho `StudentLayout` trên màn hình `390px` (đang giữ sidebar cố định gây tràn `+88px`/`+128px`), xếp chồng Hero trên `HomePage` (`+22px`), và kiểm tra lại `/campaigns` trên Tablet `768px` (`+81px`).
  4. **Làm sạch file `.env` & test hồi quy (`BUG-CFG-002`, `BUG-E2E-001`, `BUG-DB-001`):** Xóa bộ biến `LIVEKIT_*` khai báo trùng trong `BackEnd/.env`, cập nhật `UNIQUE_INDEX_SPECS` cho `scholarshipapplications`, và cập nhật lại selector của `verification-organization.spec.ts` cho khớp FIX 12 / FIX 14.

---

## 4. Danh mục Tài liệu Trong Thư mục Báo cáo

1. [EDUNITY_TEST_SUMMARY.md](file:///d:/Dự%20Án/Edunity/EDUNITY_QA_REPORT/EDUNITY_TEST_SUMMARY.md) — Báo cáo tổng hợp (tài liệu này)
2. [EDUNITY_TEST_CASE_RESULTS.xlsx](file:///d:/Dự%20Án/Edunity/EDUNITY_QA_REPORT/EDUNITY_TEST_CASE_RESULTS.xlsx) — Sổ kết quả chi tiết 120 Test Case (16 sheets)
3. [EDUNITY_BUG_REPORT.md](file:///d:/Dự%20Án/Edunity/EDUNITY_QA_REPORT/EDUNITY_BUG_REPORT.md) — Báo cáo lỗi chi tiết phân loại CRITICAL/HIGH/MEDIUM/LOW
4. [EDUNITY_E2E_RESULTS.md](file:///d:/Dự%20Án/Edunity/EDUNITY_QA_REPORT/EDUNITY_E2E_RESULTS.md) — Kết quả thực thi 5 luồng E2E, bảo mật & tải đồng thời
5. [EDUNITY_AUTOMATED_TEST_RESULTS.md](file:///d:/Dự%20Án/Edunity/EDUNITY_QA_REPORT/EDUNITY_AUTOMATED_TEST_RESULTS.md) — Kết quả Jest Backend, Coverage, Oxlint, Vite Build & Playwright E2E
6. [EDUNITY_DEPLOYMENT_VERIFICATION.md](file:///d:/Dự%20Án/Edunity/EDUNITY_QA_REPORT/EDUNITY_DEPLOYMENT_VERIFICATION.md) — Kiểm tra cấu hình `.env`, PayOS, LiveKit & an toàn Demo DB
7. [CHAPTER_6_REPORT_CONTENT.md](file:///d:/Dự%20Án/Edunity/EDUNITY_QA_REPORT/CHAPTER_6_REPORT_CONTENT.md) — Nội dung hoàn chỉnh sẵn sàng đưa vào Chương 6 khóa luận
8. [EDUNITY_TEST_MAPPING.json](file:///d:/Dự%20Án/Edunity/EDUNITY_QA_REPORT/EDUNITY_TEST_MAPPING.json) — Bản đồ ánh xạ máy đọc được giữa 15 nhóm và minh chứng
9. `evidence/` — Log thô, JSON kết quả, coverage summary, baseline DB snapshot và 64 ảnh chụp màn hình UI
