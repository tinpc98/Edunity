export type VerificationStatus =
  | "NOT_STARTED"
  | "IN_PROGRESS"
  | "NEEDS_SUPPLEMENT"
  | "READY_FOR_REVIEW"
  | "MANAGER_REVIEWING"
  | "REVISION_REQUIRED"
  | "MANAGER_APPROVED";

export type HandoverStatus =
  | "NOT_SUBMITTED"
  | "LOCKED_IN_BATCH"
  | "SUBMITTED_TO_ADMIN"
  | "ADMIN_REVIEWING"
  | "ADMIN_REVISION_REQUIRED"
  | "ADMIN_ACCEPTED";

export type VerificationBatchStatus =
  | "DRAFT"
  | "LOCKED"
  | "SUBMITTED_TO_ADMIN"
  | "ADMIN_REVIEWING"
  | "PARTIALLY_ACCEPTED"
  | "REVISION_REQUIRED"
  | "ACCEPTED"
  | "SUPERSEDED"
  | "CANCELLED";

export type VerificationBatchItemStatus =
  | "SUBMITTED"
  | "ADMIN_REVIEWING"
  | "ACCEPTED"
  | "REVISION_REQUIRED";

export const VERIFICATION_STATUS_LABELS: Record<VerificationStatus, string> = {
  NOT_STARTED: "Chưa bắt đầu",
  IN_PROGRESS: "Đang xác minh",
  NEEDS_SUPPLEMENT: "Cần bổ sung",
  READY_FOR_REVIEW: "Chờ thẩm duyệt",
  MANAGER_REVIEWING: "Đang thẩm duyệt",
  REVISION_REQUIRED: "Yêu cầu chỉnh sửa",
  MANAGER_APPROVED: "Đã duyệt kết quả",
};

export const VERIFICATION_STATUS_COLORS: Record<VerificationStatus, string> = {
  NOT_STARTED: "default",
  IN_PROGRESS: "blue",
  NEEDS_SUPPLEMENT: "warning",
  READY_FOR_REVIEW: "cyan",
  MANAGER_REVIEWING: "processing",
  REVISION_REQUIRED: "error",
  MANAGER_APPROVED: "success",
};

export const HANDOVER_STATUS_LABELS: Record<HandoverStatus, string> = {
  NOT_SUBMITTED: "Chưa bàn giao",
  LOCKED_IN_BATCH: "Đã khóa trong danh sách",
  SUBMITTED_TO_ADMIN: "Đã gửi về Admin",
  ADMIN_REVIEWING: "Admin đang kiểm tra",
  ADMIN_REVISION_REQUIRED: "Admin yêu cầu điều chỉnh",
  ADMIN_ACCEPTED: "Admin đã chấp nhận",
};

export const HANDOVER_STATUS_COLORS: Record<HandoverStatus, string> = {
  NOT_SUBMITTED: "default",
  LOCKED_IN_BATCH: "purple",
  SUBMITTED_TO_ADMIN: "blue",
  ADMIN_REVIEWING: "processing",
  ADMIN_REVISION_REQUIRED: "volcano",
  ADMIN_ACCEPTED: "green",
};

export const BATCH_STATUS_LABELS: Record<VerificationBatchStatus, string> = {
  DRAFT: "Bản nháp",
  LOCKED: "Đã chốt danh sách",
  SUBMITTED_TO_ADMIN: "Đã gửi Admin",
  ADMIN_REVIEWING: "Admin đang kiểm tra",
  PARTIALLY_ACCEPTED: "Chấp nhận một phần",
  REVISION_REQUIRED: "Yêu cầu chỉnh sửa",
  ACCEPTED: "Admin đã chấp nhận toàn bộ",
  SUPERSEDED: "Đã thay thế",
  CANCELLED: "Đã hủy",
};

export const BATCH_STATUS_COLORS: Record<VerificationBatchStatus, string> = {
  DRAFT: "default",
  LOCKED: "purple",
  SUBMITTED_TO_ADMIN: "blue",
  ADMIN_REVIEWING: "cyan",
  PARTIALLY_ACCEPTED: "orange",
  REVISION_REQUIRED: "error",
  ACCEPTED: "green",
  SUPERSEDED: "default",
  CANCELLED: "default",
};

export type ProposedConclusion = "ELIGIBLE" | "INELIGIBLE" | "UNABLE_TO_VERIFY" | null;

export const HARDSHIP_CATEGORY_LABELS: Record<string, string> = {
  POOR_HOUSEHOLD: "Hộ nghèo",
  NEAR_POOR_HOUSEHOLD: "Hộ cận nghèo",
  ORPHANED: "Mồ côi",
  ORPHAN_BOTH: "Mồ côi cả cha và mẹ",
  ORPHAN_ONE: "Mồ côi cha hoặc mẹ",
  DISABILITY: "Khuyết tật",
  SPECIALLY_DIFFICULT: "Hoàn cảnh đặc biệt khó khăn",
};

export const CONCLUSION_LABELS: Record<string, string> = {
  ELIGIBLE: "Đủ điều kiện",
  INELIGIBLE: "Không đủ điều kiện",
  UNABLE_TO_VERIFY: "Chưa đủ căn cứ",
};

export interface DiscrepancyItem {
  field: string;
  originalValue: any;
  verifiedValue: any;
  reason?: string;
  evidenceNote?: string;
}

export interface VerifiedProfile {
  fullName?: string;
  dob?: string | null;
  gender?: "MALE" | "FEMALE" | "OTHER" | null;
  idType?: "CCCD" | "PERSONAL_ID" | "BIRTH_CERTIFICATE" | "PASSPORT" | "OTHER";
  idNumberMasked?: string | null;
  idIssueDate?: string | null;
  idIssuePlace?: string | null;
  residenceProvinceCode?: string;
  residenceProvinceName?: string;
  residenceWardCode?: string;
  residenceWardName?: string;
  residenceAddressDetail?: string;
  phone?: string;
  useGuardianPhone?: boolean;
  discrepancies?: DiscrepancyItem[];
}

export interface VerifiedGuardian {
  fullName?: string;
  relationship?: "FATHER" | "MOTHER" | "GRANDPARENT" | "GRANDFATHER" | "GRANDMOTHER" | "SIBLING" | "LEGAL_GUARDIAN" | "OTHER";
  phone?: string;
  idNumberMasked?: string | null;
  notes?: string | null;
}

export interface VerifiedSchoolInfo {
  schoolName?: string;
  schoolId?: string | null;
  gradeLevel?: string;
  className?: string;
  academicYear?: string;
  studentCode?: string;
  homeroomTeacher?: string;
  academicPerformance?: string;
  conduct?: string;
  achievements?: string;
  discrepancies?: DiscrepancyItem[];
}

export interface VerifiedHardshipItem {
  categoryKey: string;
  status: "NOT_ASSESSED" | "PENDING_EVIDENCE" | "VERIFIED" | "REJECTED" | "NOT_APPLICABLE";
  evidenceDocumentIds?: string[];
  verifiedAt?: string | null;
  notes?: string | null;
}

export interface EvidenceReferenceItem {
  documentId: string;
  checklistItemCode?: string;
  title?: string;
  documentType?: string;
  status: "PENDING" | "VERIFIED" | "REJECTED" | "NEEDS_SUPPLEMENT" | "NOT_APPLICABLE";
  verifiedAt?: string | null;
  rejectionReason?: string | null;
  verificationMethod?: "DIRECT_EXAMINATION" | "CERTIFIED_COPY" | "AUTHORITY_INQUIRY" | "SCHOOL_INQUIRY" | "OTHER";
  notes?: string | null;
  fileUrl?: string | null;
  mimeType?: string | null;
  files?: { storageKey?: string; mimeType?: string; url?: string | null }[];
}

export interface VerificationSessionItem {
  _id?: string;
  sessionCode: string;
  sessionDate: string;
  method: "DIRECT_EXAMINATION" | "SCHOOL_VISIT" | "LOCAL_AUTHORITY_VISIT" | "HOME_VISIT" | "PHONE_CALL" | "OTHER";
  location?: string | null;
  participants?: string[];
  findings: string;
  discrepancies?: string | null;
  notes?: string | null;
  attachments?: { storageKey: string; filename: string; mimeType: string }[];
  createdAt?: string;
}

export interface ScoreBreakdownItem {
  criterionCode: string;
  label: string;
  configuredPoints: number;
  awardedPoints: number;
  verificationStatus: "VERIFIED" | "UNVERIFIED" | "EXCLUSIVE_EXCLUDED";
  evidenceReferences?: string[];
  reason?: string | null;
}

export interface PriorityAssessment {
  criteriaVersion: number;
  scoreBreakdown: ScoreBreakdownItem[];
  proposedTotalScore: number;
  calculatedAt?: string;
  calculationStatus: "UP_TO_DATE" | "NEEDS_RECALCULATION";
}

export interface VerificationReportDetail {
  _id: string;
  verificationStatus: VerificationStatus;
  handoverStatus?: HandoverStatus;
  isSelfReviewed?: boolean;
  verifiedProfile: VerifiedProfile;
  verifiedGuardian: VerifiedGuardian;
  verifiedSchoolInfo: VerifiedSchoolInfo;
  verifiedHardshipCategories: VerifiedHardshipItem[];
  evidenceReferences: EvidenceReferenceItem[];
  verificationSessions: VerificationSessionItem[];
  priorityAssessment: PriorityAssessment;
  proposedConclusion: ProposedConclusion;
  conclusionReason?: string | null;
  familyCircumstancesDetail?: string | null;
  academicEffortDetail?: string | null;
  supportNeedDetail?: string | null;
  verifierNotes?: string | null;
  startedAt?: string | null;
  submittedForReviewAt?: string | null;
  approvedAt?: string | null;
  approvedConclusion?: ProposedConclusion;
  approvedPriorityScore?: number | null;
  currentBatchId?: string | null;
  adminAcceptedAt?: string | null;
  adminRevisionReason?: string | null;
  revision: number;
  updatedAt?: string;
}

export interface VerificationSupplementRequestItem {
  _id: string;
  applicationId: string;
  campaignId: string;
  assignmentId: string;
  organizationId: string;
  requestTitle: string;
  requestType: "DOCUMENT" | "PROFILE_INFO" | "GUARDIAN_INFO" | "SCHOOL_INFO" | "OTHER";
  description: string;
  requestedChecklistItemCode?: string | null;
  deadlineAt?: string | null;
  status: "OPEN" | "SUBMITTED" | "ACCEPTED" | "REJECTED" | "CANCELLED";
  studentResponse?: {
    responseNote?: string | null;
    submittedAt?: string;
    documentIds?: string[];
  };
  createdAt: string;
}

export interface VerificationDossierDetailsResponse {
  assignment: {
    _id: string;
    applicationId: string;
    campaignId: string;
    organizationId: string;
    organizationName?: string;
    assignedMembershipId?: string | null;
    assignedStaffName?: string | null;
    status: string;
    deadlineAt?: string | null;
    isOverdue?: boolean;
    isCurrent: boolean;
  };
  application: {
    _id: string;
    applicationCode?: string;
    applicantInfo?: any;
    guardianInfo?: any;
    schoolInfo?: any;
    statement?: string;
    status: string;
    createdAt?: string;
    submittedAt?: string;
    studentEmail?: string;
  };
  campaign: {
    _id: string;
    title: string;
    priorityCriteria?: any[];
    documentChecklist?: any[];
    awardAmountPerStudent?: number;
    hardshipMetaMap?: Record<
      string,
      {
        categoryKey: string;
        label: string;
        criterionLabel?: string;
        criterionCode?: string;
        points: number;
        exclusiveGroup?: string | null;
      }
    >;
  };
  report: VerificationReportDetail;
  supplementRequests: VerificationSupplementRequestItem[];
  documents: any[];
  permissions: {
    canEdit: boolean;
    canSubmitForReview: boolean;
    isManager: boolean;
    isAdmin: boolean;
  };
}

export interface CompletionChecklistItem {
  key: string;
  label: string;
  passed: boolean;
  missingFields?: string[];
  note: string;
}

export interface CompletionChecklistResponse {
  checklistItems: CompletionChecklistItem[];
  canSubmit: boolean;
  proposedConclusion: ProposedConclusion;
  verificationStatus: VerificationStatus;
  isGuardianRequired?: boolean;
  missingFields?: string[];
  missingBySection?: {
    profile: string[];
    guardian: string[];
    school: string[];
  };
}

export interface VerificationReviewItem {
  _id: string;
  reportId: string;
  revisionId?: string | null;
  reviewerUserId: { _id: string; fullName: string; role: string };
  reviewLevel: "MANAGER" | "ADMIN";
  decision: "ACCEPTED" | "REVISION_REQUIRED";
  requestedRevisionFields?: string[];
  findings?: string | null;
  reviewNote?: string | null;
  reviewChecklist?: any;
  deadlineAt?: string | null;
  reviewedAt: string;
}

export interface VerificationReportRevisionItem {
  _id: string;
  reportId: string;
  revisionNumber: number;
  applicationId: string;
  assignmentId: string;
  campaignId: string;
  organizationId: string;
  createdByMembershipId: { _id: string; userId: { fullName: string; email: string } };
  submittedAt: string;
  verifiedProfile?: VerifiedProfile;
  verifiedGuardian?: VerifiedGuardian;
  verifiedSchoolInfo?: VerifiedSchoolInfo;
  verifiedHardshipCategories?: VerifiedHardshipItem[];
  evidenceReferences?: EvidenceReferenceItem[];
  verificationSessions?: VerificationSessionItem[];
  priorityAssessment?: PriorityAssessment;
  totalScore: number;
  proposedConclusion: ProposedConclusion;
  conclusionReason?: string | null;
  status: string;
}

export interface VerificationBatchItemData {
  id: string;
  itemId: string;
  applicationId: string;
  applicationCode?: string;
  studentName?: string;
  schoolName?: string;
  provinceName?: string;
  wardName?: string;
  assignedStaffName?: string;
  approvedByManagerName?: string;
  approvedConclusion?: ProposedConclusion;
  approvedPriorityScore?: number | null;
  revisionNumber?: number;
  verificationStatus?: VerificationStatus;
  itemReviewStatus?: VerificationBatchItemStatus;
  acceptedAt?: string | null;
  revisionRequestedAt?: string | null;
  revisionReason?: string | null;
  isSelfReviewed?: boolean;
  isReadyForBatch?: boolean;
}

export interface VerificationBatchData {
  _id: string;
  batchCode: string;
  campaignId: { _id: string; title: string };
  organizationId: { _id: string; name: string; code: string; orgType: string };
  version: number;
  status: VerificationBatchStatus;
  totalAssignedCount: number;
  totalIncludedCount: number;
  eligibleCount: number;
  ineligibleCount: number;
  unableToVerifyCount: number;
  acceptedCount: number;
  revisionRequiredCount: number;
  lockedByMembershipId?: { userId: { fullName: string } };
  lockedAt?: string;
  submittedByMembershipId?: { userId: { fullName: string } };
  submittedAt?: string;
  submissionNote?: string;
  createdAt: string;
}

export interface VerificationBatchSummary {
  campaign: { id: string; title: string; timelineMode?: string };
  counts: {
    totalAssignedHistory: number;
    currentActiveAssigned: number;
    transferredOutCount: number;
    revokedCount: number;
    approvedCount: number;
    statusCounts: Record<VerificationStatus, number>;
    conclusionCounts: Record<string, number>;
  };
  canFinalize: boolean;
  existingBatches: VerificationBatchData[];
}

export interface CampaignVerificationResultsData {
  campaign: { id: string; title: string; timelineMode?: string };
  stats: {
    totalApplications: number;
    totalAssigned: number;
    unassignedCount: number;
    totalUnits: number;
    unitsSubmitted: number;
    unitsPending: number;
    eligibleCount: number;
    ineligibleCount: number;
    unableToVerifyCount: number;
    adminAcceptedCount: number;
    adminRevisionRequiredCount: number;
    pendingAdminReviewCount: number;
    eligibilityForRankingCount: number;
  };
  organizations: { id: string; name: string; code: string; orgType: string; hasSubmitted: boolean }[];
  total: number;
  page: number;
  limit: number;
  totalPages: number;
  items: {
    reportId: string;
    batchItemId?: string | null;
    batchId?: string | null;
    batchCode?: string | null;
    itemReviewStatus?: string | null;
    assignmentId?: string;
    applicationId: string;
    applicationCode?: string;
    studentName?: string;
    schoolName?: string;
    gradeLevel?: string | null;
    provinceName?: string;
    wardName?: string;
    organizationName?: string;
    verifierName?: string;
    verificationStatus?: VerificationStatus;
    approvedConclusion?: ProposedConclusion;
    approvedPriorityScore: number;
    approvedCriteriaVersion: number;
    conclusionReason?: string | null;
    scoreBreakdown?: ScoreBreakdownItem[];
    verifiedHardshipCategories?: VerifiedHardshipItem[];
    verificationSessionsCount?: number;
    evidenceCount?: number;
    totalEvidenceCount?: number;
    evidenceReferences?: EvidenceReferenceItem[];
    handoverStatus: HandoverStatus;
    eligibilityForRanking: boolean;
    isSelfReviewed: boolean;
    deadlineAt?: string | null;
    isOverdue?: boolean;
    approvedAt?: string | null;
    submittedToAdminAt?: string | null;
    adminAcceptedAt?: string | null;
    adminRevisionReason?: string | null;
  }[];
}
