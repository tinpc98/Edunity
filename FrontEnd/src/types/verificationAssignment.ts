export type VerificationAssignmentStatus =
  | "ASSIGNED_TO_ORGANIZATION"
  | "RECEIVED_BY_ORGANIZATION"
  | "ASSIGNED_TO_STAFF"
  | "RECEIVED_BY_STAFF"
  | "TRANSFERRED"
  | "REVOKED";

export const VERIFICATION_ASSIGNMENT_STATUS_LABELS: Record<VerificationAssignmentStatus, string> = {
  ASSIGNED_TO_ORGANIZATION: "Đã giao đơn vị",
  RECEIVED_BY_ORGANIZATION: "Đơn vị đã tiếp nhận",
  ASSIGNED_TO_STAFF: "Đã giao nhân sự",
  RECEIVED_BY_STAFF: "Nhân sự đã tiếp nhận",
  TRANSFERRED: "Đã điều chuyển",
  REVOKED: "Đã thu hồi",
};

export const VERIFICATION_ASSIGNMENT_STATUS_COLORS: Record<VerificationAssignmentStatus, string> = {
  ASSIGNED_TO_ORGANIZATION: "blue",
  RECEIVED_BY_ORGANIZATION: "cyan",
  ASSIGNED_TO_STAFF: "purple",
  RECEIVED_BY_STAFF: "green",
  TRANSFERRED: "orange",
  REVOKED: "red",
};

export const GRADE_LEVEL_LABELS: Record<string, string> = {
  GRADE_6: "Lớp 6",
  GRADE_7: "Lớp 7",
  GRADE_8: "Lớp 8",
  GRADE_9: "Lớp 9",
  GRADE_10: "Lớp 10",
  GRADE_11: "Lớp 11",
  GRADE_12: "Lớp 12",
};

export const formatGradeLevelVN = (gradeLevel?: string | null): string => {
  if (!gradeLevel) return "—";
  const key = String(gradeLevel).toUpperCase().trim();
  if (GRADE_LEVEL_LABELS[key]) return GRADE_LEVEL_LABELS[key];
  const match = key.match(/^GRADE[_\s-]*(\d+)$/);
  if (match) return `Lớp ${match[1]}`;
  return gradeLevel;
};

export interface AssignmentSummary {
  campaignId: string;
  campaignTitle: string;
  totalRegistered: number;
  unassignedCount: number;
  assignedCount: number;
  unnormalizedCount: number;
  receivedByOrgCount: number;
  assignedToStaffCount: number;
  receivedByStaffCount: number;
  needsReallocationCount: number;
}

export interface SuitablePartner {
  id: string;
  name: string;
  code: string;
  type: string;
}

export interface AssignmentGroup {
  groupKey: string;
  provinceCode: string | null;
  provinceName: string;
  wardCode: string | null;
  wardName: string;
  isUnnormalized?: boolean;
  totalCount: number;
  unassignedCount: number;
  assignedCount: number;
  assignedOrganizations: { id: string; name: string }[];
  suitablePartners: SuitablePartner[];
  applicationIds: string[];
}

export interface AssignmentPartnerSuggestion {
  id: string;
  name: string;
  code: string;
  type: string;
  matchedScopeId: string;
  scopeType: string;
  coverage: string;
  activeAssignmentsCount: number;
  reason: string;
}

export interface VerificationAssignmentItem {
  _id: string;
  applicationId: string;
  applicationCode: string;
  studentName: string;
  gradeLevel?: string | null;
  schoolName?: string | null;
  residenceProvinceName?: string | null;
  residenceWardName?: string | null;
  campaignId: string;
  campaignTitle?: string;
  assignedAt: string;
  deadlineAt?: string | null;
  isOverdue?: boolean;
  status: VerificationAssignmentStatus;
  verificationStatus?: string;
  handoverStatus?: string;
  isCompleted?: boolean;
  isHandedOver?: boolean;
  proposedConclusion?: string | null;
  approvedConclusion?: string | null;
  approvedPriorityScore?: number | null;
  adminRevisionReason?: string | null;
  assignedStaff?: {
    membershipId: string;
    fullName: string;
  } | null;
}

export interface BulkAssignmentPreview {
  organization: {
    id: string;
    name: string;
    code: string;
    type: string;
  };
  deadlineAt?: string | null;
  requestedCount: number;
  validCount: number;
  alreadyAssignedCount: number;
  invalidCount: number;
  previewItems: {
    applicationId: string;
    applicationCode: string;
    studentName: string;
    status: "VALID" | "ALREADY_ASSIGNED" | "INVALID_STATUS";
    currentOrganization?: string;
    reason?: string;
    canAssign: boolean;
  }[];
}

export interface BulkAssignmentResult {
  batchCode: string;
  campaignId: string;
  organizationId: string;
  requestedCount: number;
  succeededCount: number;
  skippedCount: number;
  failedCount: number;
  status: "COMPLETED" | "PARTIAL" | "FAILED";
  results: {
    applicationId: string;
    status: "SUCCESS" | "SKIPPED" | "FAILED";
    reason?: string;
    assignmentId?: string;
  }[];
}

export interface VerifierSummary {
  role: "MANAGER" | "STAFF";
  totalDossiers: number;
  unreceivedCount: number;
  receivedCount: number;
  unassignedToStaffCount?: number;
  assignedToStaffCount?: number;
  approachingDeadlineCount?: number;
}
