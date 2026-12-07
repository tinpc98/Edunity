# API và phân quyền

Các đường dẫn dưới đây có tiền tố `/api`. Mã thành công dùng envelope hiện có.

| API | Quyền | Dữ liệu |
|---|---|---|
| `POST /teacher/classes`, `PATCH /teacher/classes/:id` | Giáo viên sở hữu | `minimumEnrollment` trong sức chứa. Sửa trong trạng thái nháp hoặc cần chỉnh sửa |
| `GET /teacher/classes/:id`, `GET /admin/classes/:id` | Chủ lớp hoặc Admin theo endpoint | Sĩ số hợp lệ, thiếu bao nhiêu, hạn chốt, giới hạn, số phản hồi đang chờ |
| `POST /teacher/classes/:id/enrollment-plan` | Chủ lớp | `action` là `CONTINUE`, `CANCEL` hoặc `RESCHEDULE`; dời lịch gửi `reason`, `proposedFirstSessionAt`, `proposedEnrollmentEnd` |
| `POST /admin/classes/:id/enrollment-plan/:planId/review` | Admin | `decision` là `APPROVE` hoặc `REJECT`, từ chối cần `reviewNote` |
| `GET /student/schedule-confirmations` | Học viên | Danh sách đang chờ, lịch cũ và mới, `version`, `respondBy`, học phí |
| `POST /student/schedule-confirmations/:id/respond` | Chủ bản ghi | `version` và `decision` là `ACCEPTED` hoặc `DECLINED` |
| `POST /classes/:classId/enrollments` | Học viên | Gửi `scheduleVersion` khi đăng ký lịch đã dời |
| `GET /student/refunds`, `GET /student/refunds/:id` | Chủ hồ sơ | Phân trang, trạng thái, số tiền, timeline và tài khoản che bớt |
| `PUT /student/refunds/:id/beneficiary` | Chủ hồ sơ đang xét | `bankName`, `accountNumber`, `accountHolderName` |
| `POST /admin/refunds/:id/request-beneficiary` | Admin | Tiếp nhận bổ sung tài khoản, gửi thông báo |
| `POST /admin/refunds/:id/transfer-action` | Admin | `START`, `CONFIRMED_NOT_SENT` hoặc `RETRY`. Hai thao tác cuối cần `note` |
| `POST /admin/refunds/:id/approve` | Admin | Hồ sơ mới duyệt đủ số tiền đủ điều kiện. Gửi `expectedBeneficiaryUpdatedAt` nếu học viên cung cấp tài khoản |
| `POST /uploads/private` | Admin cho `REFUND_PROOF` | Multipart `purpose` và `file`. Dùng khóa trả về với API `/evidence` |
| `GET /teacher/tuition-refunds?classId=…` | Giáo viên sở hữu | Thực thu, đang hoàn, đã hoàn và còn lại |

`CLASS_SCHEDULE_CHANGED` hoặc `SCHEDULE_CONSENT_UNAVAILABLE` yêu cầu tải lại lịch. `BENEFICIARY_CHANGED` yêu cầu Admin đối chiếu tài khoản mới trước khi duyệt. API xác minh chứng từ tái sử dụng endpoint `/admin/refunds/:id/verify`.
