import type { AdminBadgeType } from "../../../components/admin/AdminStatusBadge";
import type { VerificationAssignmentItem } from "../../../types/verificationAssignment";
import type {
  VerificationMemberRole,
  VerificationMemberStatus,
  VerificationOrgStatus,
} from "../../../types/verificationOrganization";
import type {
  VerificationBatchStatus,
  VerificationStatus,
} from "../../../types/dossierVerification";

export interface BadgeDescriptor {
  label: string;
  type: AdminBadgeType;
  pulse?: boolean;
}

export const ROLE_BADGE_MAP: Record<VerificationMemberRole, BadgeDescriptor> = {
  MANAGER: { label: "Người phụ trách nhà trường", type: "info" },
  STAFF: { label: "Chuyên viên xác minh", type: "teal" },
};

export const MEMBER_STATUS_BADGE_MAP: Record<VerificationMemberStatus, BadgeDescriptor> = {
  INVITED: { label: "Đã gửi lời mời", type: "warning" },
  ACTIVE: { label: "Đang hoạt động", type: "success", pulse: true },
  SUSPENDED: { label: "Tạm đình chỉ", type: "error" },
  REVOKED: { label: "Đã thu hồi", type: "neutral" },
};

export const ORG_STATUS_BADGE_MAP: Record<VerificationOrgStatus, BadgeDescriptor> = {
  DRAFT: { label: "Bản nháp", type: "neutral" },
  PENDING_VERIFICATION: { label: "Chờ duyệt hoạt động", type: "info" },
  ACTIVE: { label: "Đang hoạt động", type: "success", pulse: true },
  SUSPENDED: { label: "Tạm đình chỉ", type: "warning" },
  INACTIVE: { label: "Ngừng hoạt động", type: "error" },
};

export const VERIFICATION_STATUS_BADGE_MAP: Record<VerificationStatus, BadgeDescriptor> = {
  NOT_STARTED: { label: "Chưa bắt đầu", type: "neutral" },
  IN_PROGRESS: { label: "Đang thẩm định", type: "info", pulse: true },
  NEEDS_SUPPLEMENT: { label: "Cần bổ sung", type: "warning" },
  READY_FOR_REVIEW: { label: "Chờ kiểm duyệt", type: "teal", pulse: true },
  MANAGER_REVIEWING: { label: "Đang kiểm duyệt", type: "info", pulse: true },
  REVISION_REQUIRED: { label: "Yêu cầu chỉnh sửa", type: "error" },
  MANAGER_APPROVED: { label: "Đã thẩm định", type: "success" },
};

export const BATCH_STATUS_BADGE_MAP: Record<VerificationBatchStatus, BadgeDescriptor> = {
  DRAFT: { label: "Bản nháp", type: "neutral" },
  LOCKED: { label: "Đã chốt danh sách", type: "info" },
  SUBMITTED_TO_ADMIN: { label: "Đã gửi Edunity", type: "info" },
  ADMIN_REVIEWING: { label: "Edunity đang kiểm tra", type: "teal", pulse: true },
  PARTIALLY_ACCEPTED: { label: "Nghiệm thu một phần", type: "warning" },
  REVISION_REQUIRED: { label: "Yêu cầu chỉnh sửa", type: "error" },
  ACCEPTED: { label: "Edunity đã nghiệm thu", type: "success" },
  SUPERSEDED: { label: "Đã thay thế", type: "neutral" },
  CANCELLED: { label: "Đã hủy", type: "neutral" },
};

export const CONCLUSION_BADGE_MAP: Record<string, BadgeDescriptor> = {
  ELIGIBLE: { label: "Đủ điều kiện", type: "success" },
  INELIGIBLE: { label: "Không đủ điều kiện", type: "error" },
  UNABLE_TO_VERIFY: { label: "Chưa đủ căn cứ", type: "warning" },
};

export const ID_TYPE_LABELS: Record<string, string> = {
  CCCD: "Căn cước công dân / Thẻ căn cước",
  PERSONAL_ID: "Mã định danh cá nhân (chưa có CCCD)",
  BIRTH_CERTIFICATE: "Giấy khai sinh",
  PASSPORT: "Hộ chiếu",
  OTHER: "Giấy tờ định danh hợp lệ khác",
};

export const RELATIONSHIP_LABELS: Record<string, string> = {
  FATHER: "Cha",
  MOTHER: "Mẹ",
  GRANDPARENT: "Ông / Bà",
  GRANDFATHER: "Ông",
  GRANDMOTHER: "Bà",
  SIBLING: "Anh / Chị / Em",
  LEGAL_GUARDIAN: "Người giám hộ hợp pháp",
  OTHER: "Khác",
};

export const ACADEMIC_PERFORMANCE_LABELS: Record<string, string> = {
  EXCELLENT: "Xuất sắc",
  GOOD: "Giỏi / Tốt",
  FAIR: "Khá",
  AVERAGE: "Trung bình / Đạt",
};

export const CONDUCT_LABELS: Record<string, string> = {
  GOOD: "Tốt",
  FAIR: "Khá",
  AVERAGE: "Đạt",
};

export const EVIDENCE_STATUS_BADGE_MAP: Record<string, BadgeDescriptor> = {
  PENDING: { label: "Chờ kiểm tra", type: "warning" },
  VERIFIED: { label: "Hợp lệ", type: "success" },
  REJECTED: { label: "Không hợp lệ", type: "error" },
  NEEDS_SUPPLEMENT: { label: "Cần bổ sung", type: "warning" },
  NOT_APPLICABLE: { label: "Không áp dụng", type: "neutral" },
};

export const DOC_VERIFY_METHOD_LABELS: Record<string, string> = {
  DIRECT_EXAMINATION: "Đối chiếu trực tiếp",
  CERTIFIED_COPY: "Bản sao công chứng",
  AUTHORITY_INQUIRY: "Xác nhận địa phương",
  SCHOOL_INQUIRY: "Xác nhận nhà trường",
  OTHER: "Khác",
};

export const SESSION_METHOD_LABELS: Record<string, string> = {
  DIRECT_EXAMINATION: "Kiểm tra trực tiếp hồ sơ",
  SCHOOL_VISIT: "Xác minh tại nhà trường",
  LOCAL_AUTHORITY_VISIT: "Xác minh tại UBND / Địa phương",
  HOME_VISIT: "Khảo sát thực tế nơi cư trú",
  PHONE_CALL: "Liên hệ qua điện thoại",
  OTHER: "Phương thức khác",
};

export const SCORE_STATUS_BADGE_MAP: Record<string, BadgeDescriptor> = {
  VERIFIED: { label: "Đạt tiêu chí", type: "success" },
  EXCLUSIVE_EXCLUDED: { label: "Không cộng trùng nhóm", type: "warning" },
  UNVERIFIED: { label: "Không đạt", type: "neutral" },
};

export const REVISION_STATUS_BADGE_MAP: Record<string, BadgeDescriptor> = {
  SUBMITTED: { label: "Đã gửi duyệt", type: "info" },
  APPROVED: { label: "Đã phê duyệt", type: "success" },
  REVISION_REQUIRED: { label: "Yêu cầu chỉnh sửa", type: "error" },
  SUPERSEDED: { label: "Đã thay thế", type: "neutral" },
};

export const REVIEW_LEVEL_LABELS: Record<string, string> = {
  MANAGER: "Người phụ trách nhà trường",
  ADMIN: "Quản trị viên Edunity",
};

export const REVIEW_DECISION_BADGE_MAP: Record<string, BadgeDescriptor> = {
  ACCEPTED: { label: "Chấp nhận kết quả", type: "success" },
  REVISION_REQUIRED: { label: "Yêu cầu chỉnh sửa", type: "error" },
};

export const HANDOVER_SENT_STATES = new Set([
  "LOCKED_IN_BATCH",
  "SUBMITTED_TO_ADMIN",
  "ADMIN_REVIEWING",
  "ADMIN_ACCEPTED",
]);

export function isDossierHandedOver(item: Pick<VerificationAssignmentItem, "handoverStatus" | "isHandedOver">): boolean {
  const hStatus = item.handoverStatus || "NOT_SUBMITTED";
  return Boolean(item.isHandedOver || HANDOVER_SENT_STATES.has(hStatus));
}

export function isDossierOverdue(item: Pick<VerificationAssignmentItem, "isOverdue" | "deadlineAt" | "verificationStatus" | "handoverStatus">): boolean {
  if (item.isOverdue) return true;
  if (item.handoverStatus === "ADMIN_REVISION_REQUIRED" && item.deadlineAt) {
    return new Date(item.deadlineAt).getTime() < Date.now();
  }
  return false;
}

/** Unified Vietnamese workflow status badge for a dossier row on Dashboard & Scholarship Applications. */
export function getAssignmentWorkflowBadge(item: VerificationAssignmentItem): BadgeDescriptor {
  const vStatus = item.verificationStatus || "NOT_STARTED";
  const hStatus = item.handoverStatus || "NOT_SUBMITTED";

  if (hStatus === "ADMIN_ACCEPTED") {
    return { label: "Edunity đã nghiệm thu", type: "success" };
  }
  if (hStatus === "ADMIN_REVIEWING") {
    return { label: "Edunity đang kiểm tra", type: "teal", pulse: true };
  }
  if (hStatus === "SUBMITTED_TO_ADMIN" || hStatus === "LOCKED_IN_BATCH") {
    return { label: "Đã gửi Edunity", type: "info" };
  }
  if (hStatus === "ADMIN_REVISION_REQUIRED") {
    return { label: "Edunity yêu cầu sửa", type: "error", pulse: true };
  }
  if (vStatus === "MANAGER_APPROVED") {
    return { label: "Đã thẩm định", type: "success" };
  }
  if (vStatus === "REVISION_REQUIRED") {
    return { label: "Cần chỉnh sửa", type: "error", pulse: true };
  }
  if (vStatus === "READY_FOR_REVIEW" || vStatus === "MANAGER_REVIEWING") {
    return { label: "Chờ kiểm duyệt", type: "info", pulse: true };
  }
  if (vStatus === "NEEDS_SUPPLEMENT") {
    return { label: "Chờ học sinh bổ sung", type: "warning" };
  }
  if (vStatus === "IN_PROGRESS") {
    return { label: "Đang thẩm định", type: "info", pulse: true };
  }
  if (item.status === "RECEIVED_BY_ORGANIZATION" || item.status === "RECEIVED_BY_STAFF") {
    return { label: "Đã tiếp nhận", type: "teal" };
  }
  return { label: "Chờ tiếp nhận", type: "warning" };
}
