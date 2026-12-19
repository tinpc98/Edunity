# 03. Database và API

| Thành phần | Trường hoặc index bổ sung |
| --- | --- |
| `FamilyInvite` | `initiatorRole`, `studentId`, `revokedAt`, `revokedBy`. Trường chủ sở hữu bắt buộc theo vai trò. Index `family_invite_student_active`. |
| `FamilyLink` | `initiatedByRole`, `requestExpiresAt`, `cancelledBy`, `unlinkedReason`, `closedReason`, `linkedAt`. Index `studentId_1_status_1` và `status_1_requestExpiresAt_1`. |
| `Payment` | Index `payerUserId_1_createdAt_-1__id_-1` cho phân trang lịch sử theo người trả. |
| `RolePermission`, `User`, `FamilyInviteAttempt`, `AuditLog`, `Notification` | Dùng lại schema hiện hành. Tái sử dụng `User.familyRefundRevision` để tuần tự hóa thao tác theo học sinh. |

TTL mã và bộ đếm, unique digest/token, unique mã đã đặt chỗ, unique `PENDING/LINKED` theo cặp, unique `inviteId` và unique phụ huynh có quyền tài chính được kiểm tra qua preflight. Job đóng yêu cầu giữ lại tài liệu `FamilyLink` để truy vết.

| Vai trò | Endpoint chính |
| --- | --- |
| STUDENT | `POST/GET /api/student/family/invites`, `DELETE /api/student/family/invites/:id`, `GET /api/student/family`, `POST /api/student/family/requests/:id/respond`, `DELETE /api/student/family/links/:id`, `GET /api/me/payments` khi V4 hoạt động. |
| PARENT | `POST /api/parent/family/invite/preview`, `POST /api/parent/family/requests`, `DELETE /api/parent/family/requests/:id`, `GET /api/parent/family`, `DELETE /api/parent/family/links/:id`. Các route `/api/parent/children/:studentId` giữ kiểm tra liên kết. `GET /api/parent/payments` cung cấp lịch sử riêng. |
| ADMIN | `GET /api/admin/family/links?status=ALL`, `GET /api/admin/family/links/:id/history`, `POST /api/admin/family/links/:id/resolve-dispute`. |
| STUDENT/PARENT | `GET /api/family/flow` công bố chế độ, mốc chuyển tiếp và trạng thái nhận yêu cầu mới. |

`POST` tạo mã trả `inviteId`, `code`, `qrToken`, `expiresAt`. `GET` mã hiện hành chỉ trả ID và thời hạn. Preview trả `studentPreview` che tên và email, kèm hạn mã. `FAMILY_INVITE_UNAVAILABLE` dùng chung cho mã sai, đã dùng, thu hồi hoặc quá hạn. `FAMILY_PARENT_LIMIT_REACHED` trả 409. `FAMILY_INVITE_RATE_LIMIT` trả 429.
