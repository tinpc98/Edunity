export type VerificationOrgType =
  | "LOCAL_AUTHORITY"
  | "SCHOOL"
  | "EDUCATION_ASSOCIATION"
  | "STUDENT_AFFAIRS"
  | "CHARITY"
  | "SOCIAL_ORGANIZATION"
  | "OTHER";

export type VerificationOrgStatus =
  | "DRAFT"
  | "PENDING_VERIFICATION"
  | "ACTIVE"
  | "SUSPENDED"
  | "INACTIVE";

export type VerificationOrgDocType =
  | "COOPERATION_AGREEMENT"
  | "AUTHORIZATION_LETTER"
  | "LEGAL_CREDENTIAL"
  | "OTHER";

export type VerificationOrgScopeType =
  | "RESIDENCE"
  | "SCHOOL"
  | "MANUAL_ONLY";

export type VerificationMemberRole = "MANAGER" | "STAFF";

export type VerificationMemberStatus =
  | "INVITED"
  | "ACTIVE"
  | "SUSPENDED"
  | "REVOKED";

export interface OrganizationRepresentative {
  fullName: string;
  position: string;
  email?: string | null;
  phone?: string | null;
  idCardNumber?: string | null;
}

export interface OrganizationScope {
  _id?: string;
  scopeType: VerificationOrgScopeType;
  coverage?: "ENTIRE_PROVINCE" | "SELECTED_WARDS" | string | null;
  provinceCode?: string | null;
  provinceName?: string | null;
  wardCodes?: string[];
  wardNames?: string[];
  schoolIds?: string[];
  schoolNames?: string[];
  isManualAssignmentOnly?: boolean;
  notes?: string | null;
  status: "ACTIVE" | "INACTIVE";
  effectiveFrom?: string;
  effectiveTo?: string | null;
  deactivatedAt?: string | null;
  deactivatedBy?: string | null;
  createdAt?: string;
}

export interface OrganizationDocument {
  _id?: string;
  documentType: VerificationOrgDocType;
  title: string;
  storageKey: string;
  originalFileName?: string | null;
  mimeType?: string | null;
  fileSizeBytes?: number;
  verificationStatus: "PENDING" | "VERIFIED" | "REJECTED";
  verifiedBy?: string | null;
  verifiedAt?: string | null;
  notes?: string | null;
  uploadedBy?: string;
  uploadedAt?: string;
}

export interface OrganizationMemberStats {
  activeMembers: number;
  managers: number;
  staff: number;
  invited: number;
}

export interface OrganizationAssignmentStats {
  totalAssigned: number;
  activeAssigned: number;
  completedAssigned: number;
}

export interface VerificationOrganization {
  _id: string;
  code: string;
  name: string;
  shortName?: string | null;
  type: VerificationOrgType;
  taxIdOrRegistrationNumber?: string | null;
  description?: string | null;
  email?: string | null;
  phone?: string | null;
  address?: string | null;
  provinceCode?: string | null;
  provinceName?: string | null;
  wardCode?: string | null;
  wardName?: string | null;
  website?: string | null;
  representative: OrganizationRepresentative;
  scopes: OrganizationScope[];
  documents: OrganizationDocument[];
  status: VerificationOrgStatus;
  qualificationVerified?: boolean;
  qualificationBasis?: string | null;
  qualificationNotes?: string | null;
  qualificationVerifiedAt?: string | null;
  verifiedAt?: string | null;
  verifiedBy?: { _id: string; email: string } | null;
  verificationNotes?: string | null;
  activatedAt?: string | null;
  activatedBy?: { _id: string; email: string } | null;
  suspendedAt?: string | null;
  suspendedBy?: { _id: string; email: string } | null;
  suspensionReason?: string | null;
  reactivatedAt?: string | null;
  reactivationReason?: string | null;
  inactivatedAt?: string | null;
  inactivationReason?: string | null;
  memberStats?: OrganizationMemberStats;
  assignmentStats?: OrganizationAssignmentStats;
  createdAt: string;
  updatedAt: string;
}

export interface VerificationOrganizationMemberItem {
  id: string;
  organizationId: string;
  userId?: string;
  email: string;
  fullName: string | null;
  phone: string | null;
  position: string | null;
  avatarUrl: string | null;
  userStatus?: string;
  memberRole: VerificationMemberRole;
  status: VerificationMemberStatus;
  invitedAt?: string;
  joinedAt?: string | null;
  invitationExpiresAt?: string | null;
  suspendedAt?: string | null;
  suspensionReason?: string | null;
  revokedAt?: string | null;
  revocationReason?: string | null;
}

export interface VerificationOrgAuditLog {
  _id: string;
  actorAdminId?: { _id: string; email: string; role: string } | null;
  actorType: "ADMIN" | "VERIFIER" | "SYSTEM";
  action: string;
  targetType: string;
  targetId: string;
  beforeState?: Record<string, unknown>;
  afterState?: Record<string, unknown>;
  createdAt: string;
}

export interface VerifierMeResponse {
  user: {
    _id: string;
    email: string;
    role: string;
    status: string;
    verifierProfile?: {
      fullName: string;
      phone?: string;
      position?: string;
      avatarUrl?: string;
    };
  };
  member: {
    id: string;
    memberRole: VerificationMemberRole;
    position?: string;
    status: VerificationMemberStatus;
    joinedAt?: string;
    suspendedAt?: string;
    suspensionReason?: string;
  } | null;
  organization: {
    id: string;
    code: string;
    name: string;
    shortName?: string;
    type: VerificationOrgType;
    status: VerificationOrgStatus;
    email?: string;
    phone?: string;
    address?: string;
    provinceName?: string;
    representative?: OrganizationRepresentative;
    suspensionReason?: string;
  } | null;
  isOrgActive: boolean;
  isOrgSuspended: boolean;
}

export interface ValidateInvitationResult {
  valid: boolean;
  member: {
    id: string;
    memberRole: VerificationMemberRole;
    position?: string;
    expiresAt?: string;
  };
  organization: {
    _id: string;
    name: string;
    code: string;
    type: VerificationOrgType;
    provinceName?: string;
    status: VerificationOrgStatus;
  };
  user: {
    email: string;
    fullName?: string;
    phone?: string;
  };
}

// Configs and UI Labels
export const VERIFICATION_ORG_TYPE_LABELS: Record<VerificationOrgType, string> = {
  LOCAL_AUTHORITY: "Chính quyền địa phương (UBND)",
  SCHOOL: "Trường học / Cơ sở đào tạo",
  EDUCATION_ASSOCIATION: "Hội khuyến học",
  STUDENT_AFFAIRS: "Phòng Công tác sinh viên",
  CHARITY: "Quỹ từ thiện",
  SOCIAL_ORGANIZATION: "Tổ chức xã hội",
  OTHER: "Khác",
};

export const VERIFICATION_ORG_STATUS_CONFIG: Record<
  VerificationOrgStatus,
  { label: string; color: string; badgeStatus: "default" | "processing" | "success" | "warning" | "error" }
> = {
  DRAFT: { label: "Bản nháp", color: "default", badgeStatus: "default" },
  PENDING_VERIFICATION: { label: "Chờ xác minh", color: "processing", badgeStatus: "processing" },
  ACTIVE: { label: "Đang hoạt động", color: "success", badgeStatus: "success" },
  SUSPENDED: { label: "Tạm đình chỉ", color: "warning", badgeStatus: "warning" },
  INACTIVE: { label: "Ngừng hoạt động", color: "error", badgeStatus: "error" },
};

export const VERIFICATION_MEMBER_ROLE_LABELS: Record<VerificationMemberRole, { label: string; color: string }> = {
  MANAGER: { label: "Người phụ trách nhà trường", color: "purple" },
  STAFF: { label: "Chuyên viên xác minh", color: "blue" },
};

export const VERIFICATION_MEMBER_STATUS_CONFIG: Record<
  VerificationMemberStatus,
  { label: string; color: string }
> = {
  INVITED: { label: "Đã gửi lời mời", color: "orange" },
  ACTIVE: { label: "Đang hoạt động", color: "green" },
  SUSPENDED: { label: "Tạm đình chỉ", color: "red" },
  REVOKED: { label: "Đã thu hồi", color: "default" },
};

export const VERIFICATION_DOC_TYPE_LABELS: Record<VerificationOrgDocType, string> = {
  COOPERATION_AGREEMENT: "Thỏa thuận hợp tác",
  AUTHORIZATION_LETTER: "Giấy ủy quyền xác minh",
  LEGAL_CREDENTIAL: "Hồ sơ pháp lý / Quyết định thành lập",
  OTHER: "Tài liệu khác",
};

export const VERIFICATION_SCOPE_TYPE_LABELS: Record<VerificationOrgScopeType, string> = {
  RESIDENCE: "Địa bàn hành chính",
  SCHOOL: "Cơ sở giáo dục / Trường học",
  MANUAL_ONLY: "Chỉ phân bổ thủ công",
};
