# 05 — CHÍNH SÁCH TUYỂN SINH, CHUYỂN LỚP, HOÀN TIỀN & HỌC BỔNG (NHÓM 1 & 2)

---

## 1. Phân phiên bản chính sách tuyển sinh & Cô lập lớp Demo

### 1.1. Tương thích dữ liệu cũ bằng `enrollmentPolicyVersion`
Hiện tại `BackEnd/src/utils/classEnrollmentPolicy.js` đặt `DEFAULT_MINIMUM_ENROLLMENT = 3` và `teacherClassService.js` chưa áp trần `20/35`. Để triển khai V4 mà **không phá vỡ** lớp đang hoạt động hoặc dữ liệu lịch sử:

| Phiên bản (`Class.enrollmentPolicyVersion`) | Áp dụng cho | `minimumEnrollment` | `capacity` | Hạn chốt (`cutoffHours`) | Giữ chỗ (`holdMinutes`) | Giáo viên chọn `CONTINUE` dưới min | Khi `< min` ở mốc chốt |
|---|---|---|---|---|---|---|---|
| `"V3"` (hoặc `null` trên DB cũ) | Toàn bộ lớp tạo trước ngày bật V4 | Theo giá trị đã lưu (mặc định 3) | Theo giá trị đã lưu | `24h` | `10 phút` | **Cho phép** (`canContinue`) | Giữ nguyên logic V3 (chờ plan hoặc hủy ngay) |
| `"V4"` | Lớp tạo mới từ ngày kích hoạt V4 (`POST /teacher/classes`) | **Cố định = 5** | `PAID`: `5..20`; `FREE`: `5..35` | `24h` | `10 phút` | **Cấm tuyệt đối** (`V4_FORCE_CONTINUE_DISABLED`) | **Bắt buộc tự hủy** (`CANCELLED`) + mở cửa sổ **48h** |
| Lớp Demo (`isDemo: true`) | Lớp trình diễn duy nhất (`DemoConfiguration`) | `null` (miễn kiểm tra) | `100` (không giới hạn bởi 20/35) | `null` | Không dùng `Enrollment` | Không áp dụng | **Không bao giờ tự hủy** |

- **Chốt `OD-01` — Lớp `DRAFT` / `NEED_CHANGES` khi nâng cấp:** Các lớp đang ở trạng thái `DRAFT` hoặc `NEED_CHANGES` bắt buộc phải đáp ứng đầy đủ quy tắc V4 (`minimumEnrollment = 5`, `capacity ∈ [5, 20]` cho `PAID` và `[5, 35]` cho `FREE`) trước khi giáo viên bấm nộp duyệt (`submit`). Các lớp cũ đã nộp duyệt (`PENDING_APPROVAL`) hoặc đang hoạt động/hoàn thành (`OPEN`, `IN_PROGRESS`, `COMPLETED`) được bảo toàn nguyên vẹn chính sách cũ (`"V3"`). Lớp Demo (`isDemo: true`) xử lý tách biệt hoàn toàn.
- **Điều kiện kích hoạt an toàn:** Tuyệt đối **không kích hoạt** cơ chế tự động hủy lớp V4 trên production khi quy trình chuyển lớp & hoàn tiền ở Nhóm 2 chưa sẵn sàng và được kiểm thử đầy đủ.

### 1.2. Đếm sĩ số, giữ chỗ 10 phút và chống vượt trần đồng thời
- Chỉ `Enrollment` có `enrollmentStatus: "CONFIRMED"` (gồm `FREE`, `DIRECT_PAYMENT`, `SCHOLARSHIP`, `MIXED`) được cộng vào `confirmedCount` để đánh giá đủ điều kiện khai giảng (`>= 5`).
- `PENDING_PAYMENT` vẫn tạm chiếm 1 chỗ trong `Class.enrolledCount` (`enrolledCount = CONFIRMED + active PENDING_PAYMENT`) trong `10 phút` (`holdExpiresAt`).
- Cơ chế chống race condition giữ nguyên và củng cố mẫu nguyên tử hiện có tại `enrollmentService.js`:
  - `Class.findOneAndUpdate({ _id: classId, status: "OPEN", $expr: { $lt: ["$enrolledCount", "$capacity"] } }, { $inc: { enrolledCount: 1 } }, { session })`
  - Partial unique index `{ studentId: 1, classId: 1 }` với `enrollmentStatus ∈ ["PENDING_PAYMENT", "CONFIRMED", "COMPLETED"]`.
  - Khi nhận `CLASS_FULL` hoặc `11000`, gọi `releaseReservation(expiredId, "EXPIRED")` giải phóng hold quá hạn (nếu có) và thử lại tối đa 1 lần trong transaction.

---

## 2. Máy trạng thái Chuyển lớp & Hoàn tiền trong cửa sổ 48 giờ

Khi `maintenanceJob` -> `cancelUnderfilledClasses(now)` phát hiện lớp `V4` đến hạn chốt (`enrollmentEnd <= now`) mà `confirmedCount < 5`:

### 2.1. Thay đổi so với `classEnrollmentService.cancelClass` V3
- **Bước 1 (Khóa lớp):** Cập nhật nguyên tử `Class`: `status: "CANCELLED"`, `enrollmentCancellation: { reason: "LOW_ENROLLMENT", cancelledAt: now, confirmedCount, choiceWindowHours: 48, choiceDeadlineAt: now + 48h, mode: "CHOICE_WINDOW" }`, hủy các buổi học chưa diễn ra (`cancelUnstartedSessions`).
- **Bước 2 (Xử lý giữ chỗ chưa thanh toán):** Các `Enrollment` đang `PENDING_PAYMENT` bị giải phóng ngay (`CANCELLED`), trả lại `ScholarshipUsage` (`PENDING -> RELEASED`), giảm `enrolledCount`.
- **Bước 3 (Mở cửa sổ cố định 48h cho học sinh từng `CONFIRMED` — KHÔNG gia hạn & KHÔNG hoàn vội):**
  - Thực hiện quyết định **`OD-02`**: Tách rạch ròi **`enrollmentStatus = "CANCELLED"`** (đóng ngay lập tức quyền tham gia lớp/buổi học/LMS của lớp bị hủy và bảo toàn tương thích mọi query `CONFIRMED` cũ) và **`cancellationChoiceStatus = "PENDING_CHOICE"`**, **`cancellationChoiceDeadlineAt = now + 48h`** (**cố định 48 giờ, không gia hạn** theo **`OD-04`**).
  - Chỉ **`STUDENT`** mới có quyền xác nhận chuyển lớp (`OD-03`); `PARENT` được thông báo và xem trạng thái. Hệ thống nhắc hạn tự động trước **12 giờ** và trước **2 giờ** (chống gửi trùng bằng `dedupeKey`).
  - **Phân biệt trạng thái chọn hoàn tiền vs trạng thái hoàn tiền thực tế:** `cancellationChoiceStatus` (`REFUND_SELECTED` | `EXPIRED_AUTO_REFUND`) ghi nhận *lựa chọn/hết hạn*; trạng thái xử lý tiền thực tế nằm trên `RefundCase.status` (`WAITING_SOURCE_ACCOUNT` -> `NEEDS_REVIEW` -> ... -> `COMPLETED`).
  - **Kiểm tra thời hạn trực tiếp tại Backend (`OD-04`):** Mọi endpoint chuyển lớp/chọn hoàn tiền kiểm tra `now < cancellationChoiceDeadlineAt` trực tiếp, tuyệt đối không phụ thuộc vào thời điểm cron 5 phút đã chạy hay chưa.
  - **Quan trọng:** Trong suốt `PENDING_CHOICE`, **CHƯA** gọi `queueClassCancellationRefund`, **CHƯA** gọi `restoreConsumedScholarship`, và đặt `TeacherEarning.status = "HELD"` (chờ kết quả 48h).
  - Gửi thông báo đa kênh (`STUDENT` + `notifyLinkedParents`) với link chọn lớp đích/hoàn tiền và đếm ngược 48 giờ.

### 2.2. Luồng trạng thái kết thúc duy nhất (`Single Terminal Outcome`)

```mermaid
stateDiagram-v2
    [*] --> PENDING_CHOICE : "Lop V4 bi huy thieu si so (mo 48h)"
    PENDING_CHOICE --> TRANSFERRED : "HS xac nhan chuyen lop dich con cho"
    PENDING_CHOICE --> REFUND_SELECTED : "HS chu dong chon hoan tien"
    PENDING_CHOICE --> EXPIRED_AUTO_REFUND : "Cron het 48h chua chon"
    TRANSFERRED --> [*] : "Ket thuc (Payment/Scholarship sang lop moi)"
    REFUND_SELECTED --> [*] : "Hoan hoc bong + RefundCase"
    EXPIRED_AUTO_REFUND --> [*] : "Tu dong hoan hoc bong + RefundCase"
```

**Bất biến tài chính cốt lõi:**
> Mọi `Enrollment` bị ảnh hưởng bởi hủy lớp chỉ đi tới **đúng 1** trạng thái cuối (`TRANSFERRED`, `REFUND_SELECTED`, hoặc `EXPIRED_AUTO_REFUND`). Một khi `findOneAndUpdate` CAS chuyển từ `PENDING_CHOICE` sang 1 trong 3 trạng thái kết thúc, mọi thao tác khác trả `409 CHOICE_ALREADY_FINALIZED`.

---

## 3. Phân tích 10 tình huống biên về Thanh toán, Học bổng & Hoàn tiền

| # | Kịch bản | Cơ chế xử lý chi tiết & Bảo toàn đối soát |
|---|---|---|
| **1** | **Học sinh tự thanh toán bằng tiền mặt/PayOS (`DIRECT_PAYMENT`)** | - **Nếu chọn Chuyển lớp:** Chỉ `STUDENT` xác nhận, chỉ chuyển sang lớp **cùng `courseId`** và **cùng mức học phí đã ghi nhận** (`targetClass.price === sourceEnrollment.tuitionAmount`, không thu thêm/không hoàn chênh lệch). Tạo `Enrollment` mới `CONFIRMED` (`paymentSource: "DIRECT_PAYMENT"`), giữ `amountPaidViaPayment`; gắn `transferInFromEnrollmentId`, `transferRootEnrollmentId`, **`sourcePaymentId = oldEnrollment.sourcePaymentId`**. `Payment` cũ giữ nguyên `COMPLETED` (không tạo `Payment` giả và không tạo `Transaction` tiền vào mới).<br>- **Nếu chọn Hoàn tiền / Hết 48h:** Tạo `RefundCase` (`originKey: "class-tuition:<paymentId>"`) với `cancellationChoiceStatus` tách biệt khỏi `RefundCase.status`. |
| **2** | **Phụ huynh thanh toán thay (`payerUserId = Parent`)** | `Payment.payerUserId` vẫn là ID phụ huynh, `RefundCase.recipientUserId` được kế thừa chính xác theo quy trình hiện tại (`refundService`). Khi chuyển lớp, phụ huynh vẫn nhận thông báo trạng thái chuyển lớp của con; khi hoàn tiền do hệ thống hủy lớp, **không bắt phụ huynh duyệt bước `WAITING_PARENT`**, nhưng vẫn thông báo tiến trình hoàn tiền về tài khoản nguồn đã chuyển tiền. |
| **3** | **Thanh toán 100% bằng Học bổng (`SCHOLARSHIP`)** | - **Nếu chọn Chuyển lớp:** Điều kiện lớp đích phải **thuộc `benefitScope` của `Scholarship` / `ScholarshipCampaign`** (nếu `CAMPAIGN_SCOPE` thì lớp đích phải nằm trong phạm vi chiến dịch/khóa học; thực tế do giai đoạn 1 chuyển cùng `courseId` nên gần như luôn hợp lệ, nhưng vẫn bắt buộc verify `isClassInCampaignScope`!). `ScholarshipUsage` (`CONFIRMED`) được chuyển liên kết `enrollmentId` sang `targetEnrollmentId` (hoặc tạo bản ghi chuyển giao / giữ reference `transferRootEnrollmentId` với tổng sử dụng ròng không đổi), **không hoàn rồi trừ lại** nếu sắp hết hạn để tránh mất học bổng nếu thẻ học bổng vừa qua `expiresAt`!<br>- **Nếu chọn Hoàn tiền / Hết 48h:** Gọi `restoreConsumedScholarship`, hoàn trả `Scholarship.remainingAmount` và trừ `ScholarshipCampaign.usedAmount` đúng số tiền (nếu học bổng đã qua `expiresAt`, cập nhật trạng thái `"EXPIRED"` theo logic sẵn có). |
| **4** | **Thanh toán kết hợp Tiền + Học bổng (`MIXED`)** | - **Nếu chọn Chuyển lớp:** Cả 2 nguồn (`amountPaidViaPayment` + `amountPaidViaScholarship`, `Payment` gốc + `ScholarshipUsage`) được chuyển nguyên khối sang `Enrollment` đích; vẫn áp điều kiện kiểm tra phạm vi học bổng và mức học phí bằng nhau ở giai đoạn 1.<br>- **Nếu chọn Hoàn tiền / Hết 48h:** Gọi đồng thời `restoreConsumedScholarship` (cho phần học bổng) **và** `queueClassCancellationRefund` (chỉ hoàn đúng `amountPaidViaPayment` thực trả qua PayOS — tuyệt đối không hoàn tiền mặt cho phần học bổng!). |
| **5** | **Lớp miễn phí (`FREE`)** | Không có `Payment` / `ScholarshipUsage` / `TeacherEarning`. Nếu chọn Chuyển lớp -> chuyển ngay `Enrollment` sang lớp `FREE` đích (`CONFIRMED`). Nếu chọn Hủy/Hết 48h -> kết thúc ngay trạng thái `CANCELLED`, không sinh `RefundCase`. |
| **6** | **Thanh toán PayOS thành công MUỘN sau khi lớp đã bị hủy** | Khi webhook PayOS về sau thời điểm `Class` chuyển `CANCELLED`: `payosWebhookService` & `financialDispatchService` nhận diện `isPolicyCancelledEnrollment` (`enrollment.enrollmentStatus === "CANCELLED"` hoặc lớp `CANCELLED`). Giao dịch **KHÔNG được phép** xác nhận vào lớp hoặc tính là `CONFIRMED`; hệ thống ghi `UNAPPLIED_TUITION_RECEIPT` + `PaymentReconciliation` (`LATE_PAYMENT_REVIEW`) và gọi `queueTuitionRefund` (`LATE_PAYMENT_AFTER_CANCELLATION`). *(Tùy chọn mở rộng: thông báo HS có thể đăng ký lớp mới độc lập, nhưng khoản tiền trễ hạn luôn xử lý hoàn minh bạch qua `originKey: late-tuition:<eventId>` để đảm bảo kiểm toán).* |
| **7** | **HS đã chọn Hoàn tiền nhưng lại muốn Chuyển lớp** | **Từ chối (`409 CHOICE_ALREADY_FINALIZED`)** vì ngay khi chọn Hoàn tiền, `RefundCase` và/hoặc hoàn trả `Scholarship` đã có thể bắt đầu xử lý tài chính; để đảm bảo nguyên tắc *1 giao dịch = 1 kết quả*, học sinh muốn học lớp khác cần thực hiện đăng ký mới độc lập. |
| **8** | **Nhiều HS đồng thời chọn lớp đích còn 1 chỗ cuối & hết giờ** | Mọi yêu cầu chuyển lớp thực thi trong MongoDB `withTransaction`: khóa phân bổ chỗ nguyên tử trên `targetClass` (`enrolledCount < capacity`) + CAS `sourceEnrollment` (`PENDING_CHOICE -> TRANSFERRED`) kèm kiểm tra trực tiếp `now < cancellationChoiceDeadlineAt`. Chỉ 1 transaction thắng; các giao dịch thua nhận `409 TARGET_CLASS_FULL` và được chọn lớp khác/hoàn tiền trong thời gian 48h còn lại (**không cấp thêm gia hạn**). |
| **9** | **Lớp đích tiếp tục bị hủy vì thiếu sĩ số** | `targetEnrollment` sau khi chuyển vẫn kế thừa chuỗi truy vết `transferRootEnrollmentId` & `paymentId` gốc. Nếu lớp đích hủy, HS lại được mở cửa sổ 48h mới trên `targetEnrollment`: nếu tiếp tục chuyển lớp C -> trỏ tiếp `transferRootEnrollmentId`; nếu chọn Hoàn tiền -> tạo `RefundCase` gắn với `originKey = class-tuition:<paymentId>` (đã có index unique chống hoàn 2 lần trên cùng 1 `Payment`!). |
| **10** | **`TeacherEarning` & Đối soát doanh thu khi Chuyển lớp** | Lớp A bị hủy đặt `TeacherEarning` A vào trạng thái `CANCELLED` (`reason: "TRANSFERRED_OUT"`). Khi chuyển sang lớp B (cùng hoặc khác giáo viên), tạo `TeacherEarning` B (`grossAmount` = tổng học phí thực tế, gắn `transferredFromEnrollmentId`) nếu lớp B là lớp `PAID`. Nhờ `TeacherEarning` A đã `CANCELLED`, tổng doanh thu phải trả toàn nền tảng chỉ tính **1 lần duy nhất** theo dòng tiền thực tế! |

---

## 4. Điểm lưu ý về Phê duyệt hoàn tiền (Hệ thống hủy vs Học sinh tự rút)

- **Hệ thống tự động hủy lớp thiếu sĩ số (`reason = "CLASS_CANCELLED_LOW_ENROLLMENT"`):**
  - Không yêu cầu phụ huynh bấm duyệt `WAITING_PARENT` (tránh treo tiền phụ huynh/học sinh nếu phụ huynh bận hoặc chưa eKYC xong).
  - Nếu `RefundCase` tra cứu được tài khoản nguồn từ `BankTransferEvent` / `payosService.getPaymentLinkInfo` -> vào thẳng `NEEDS_REVIEW` để bộ phận Admin/Kế toán duyệt và thực hiện chuyển khoản hoàn theo cơ chế 4 mắt + `BankProofRegistry`.
  - Nếu **không** tra cứu được tài khoản chuyển tiền gốc -> vào `WAITING_SOURCE_ACCOUNT` (Admin thực hiện tra soát nguồn tiền hoặc yêu cầu bổ sung xác minh minh bạch theo `refundService` hiện tại, không chuyển mù ra ngoài tài khoản lạ).
- **Học sinh chủ động xin rút lớp (`STUDENT_DROPPED` / `ScheduleChange` / `SessionReschedule`):**
  - **Giữ nguyên 100%** quy trình `WAITING_PARENT` bắt buộc phụ huynh đã `financialVerified: true` duyệt qua `studentTuitionRefundService` / `scheduleRefundService` như kiến trúc hiện hành.
