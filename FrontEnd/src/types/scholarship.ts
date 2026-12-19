/**
 * Backend-aligned Scholarship & Application Types
 * Matching BackEnd/src/models/ScholarshipApplication.js,
 * BackEnd/src/models/Scholarship.js,
 * BackEnd/src/models/ScholarshipUsage.js,
 * BackEnd/src/services/scholarshipService.js,
 * BackEnd/src/services/scholarshipPaymentService.js
 */

export type ScholarshipApplicationStatus =
  | "DRAFT"
  | "SUBMITTED"
  | "NEED_MORE_INFORMATION"
  | "DOSSIER_VERIFIED"
  | "APPROVED"
  | "REJECTED"
  | "WITHDRAWN";

export type DossierSubmissionMode = "ONLINE" | "PAPER" | "HYBRID";

export interface ScholarshipGuardianInfo {
  fullName: string;
  relationship:
    | "FATHER"
    | "MOTHER"
    | "GRANDPARENT"
    | "SIBLING"
    | "LEGAL_GUARDIAN"
    | "OTHER";
  phone: string;
  email?: string | null;
  occupation?: string | null;
  address?: string | null;
  nationalIdLast4?: string | null;
  cccd?: string | null;
}

export interface ScholarshipApplicantInfo {
  fullName?: string | null;
  dob?: string | null;
  phone?: string | null;
  email?: string | null;
  residenceProvinceCode?: string | null;
  residenceProvinceName?: string | null;
  residenceWardCode?: string | null;
  residenceWardName?: string | null;
  permanentAddress?: string | null;
  permanentProvince?: string | null;
  permanentProvinceCode?: string | null;
  permanentDistrict?: string | null;
  permanentCommune?: string | null;
  permanentWardCode?: string | null;
  locationDatasetVersion?: string | null;
  isDisadvantaged?: boolean;
  hardshipCategories?: ScholarshipHardshipCategory[];
}

export type ScholarshipHardshipCategory =
  | "POOR_HOUSEHOLD"
  | "NEAR_POOR_HOUSEHOLD"
  | "REMOTE_AREA"
  | "ORPHANED";

export interface ScholarshipSchoolInfo {
  schoolName: string;
  gradeLevel: string;
  className?: string;
  studentCode?: string | null;
  academicYear?: string | null;
  province?: string | null;
  district?: string | null;
  schoolAddress?: string | null;
  principalName?: string | null;
  principalTitle?: string | null;
  homeroomTeacherName?: string | null;
  homeroomTeacherPhone?: string | null;
  /** Legacy fields retained for applications saved before hardship data moved to applicantInfo. */
  isDisadvantaged?: boolean;
  hardshipCategories?: ScholarshipHardshipCategory[];
}

export interface ScholarshipChecklistItem {
  code: string;
  title: string;
  description?: string;
  required: boolean;
  acceptedMode: "ONLINE" | "PAPER" | "EITHER" | "BOTH";
  acceptedDocumentTypes: string[];
  maxFiles: number;
  order: number;
}

export interface ScholarshipDossierPolicy {
  requireGuardianInfo: boolean;
  requireSchoolInfo: boolean;
  allowPaperDossier: boolean;
  allowDraftSave: boolean;
  requireGuardianConsentForMinor: boolean;
}

export type ScholarshipStatus = "ACTIVE" | "EXHAUSTED" | "EXPIRED" | "REVOKED";

export type ScholarshipUsageStatus = "PENDING" | "CONFIRMED" | "RELEASED";

export type DocumentSide = "FRONT" | "BACK" | "SINGLE";

export interface VerificationDocumentFile {
  side: DocumentSide;
  storageKey: string;
  mimeType?: string;
  url?: string | null;
  urlExpiresAt?: string | null;
  signedUrl?: string;
}

export interface VerificationDocumentGroup {
  files: VerificationDocumentFile[];
}

export interface VerificationDocumentRecord {
  _id?: string;
  id?: string;
  userId?: string;
  applicationId?: string;
  checklistItemCode?: string | null;
  title?: string | null;
  documentType: string;
  files: VerificationDocumentFile[];
  status?: string;
  reviewNote?: string | null;
  reviewedBy?: string | null;
  reviewedAt?: string | null;
  uploadedAt?: string;
}

export interface ScholarshipChecklistProgress {
  code: string;
  title?: string;
  required?: boolean;
  acceptedMode?: string;
  onlineDocumentIds?: string[];
  paperReceiptId?: string | null;
  paperItemStatus?: string | null;
  satisfied?: boolean;
}

export interface CampaignSummaryInScholarship {
  _id?: string;
  id?: string;
  title: string;
  status: string;
  awardAmountPerStudent: number | { $numberDecimal?: string } | string;
  scope?: {
    categoryIds?: string[];
    subjectIds?: string[];
    courseIds?: string[];
  };
  documentChecklist?: ScholarshipChecklistItem[];
  priorityCriteria?: import("./campaign").ScholarshipPriorityCriterion[];
  priorityPolicyVersion?: number;
  dossierPolicy?: ScholarshipDossierPolicy;
  applicationStart?: string | null;
  applicationEnd?: string | null;
  paperDeliveryGraceDays?: number;
}

export interface PublicStory {
  consent: boolean;
  text?: string | null;
  consentedAt?: string | null;
}

export interface ApplicationAssignmentMemberInfo {
  membershipId?: string;
  memberRole?: "MANAGER" | "STAFF" | string;
  position?: string | null;
  status?: string;
  fullName?: string | null;
  email?: string | null;
  phone?: string | null;
}

export interface ApplicationAssignmentInfo {
  id: string;
  status: string;
  isCurrent?: boolean;
  assignmentMethod?: string | null;
  batchCode?: string | null;
  organizationId?: string | null;
  organizationCode?: string | null;
  organizationName?: string | null;
  organizationType?: string | null;
  organization?: {
    id: string;
    code: string;
    name: string;
    type: string;
    status: string;
    provinceName?: string | null;
  } | null;
  assignedByEmail?: string | null;
  assignedAt?: string | null;
  receivedAt?: string | null;
  deadlineAt?: string | null;
  assignedToStaff?: boolean;
  staffName?: string | null;
  staff?: ApplicationAssignmentMemberInfo | null;
  receivedBy?: ApplicationAssignmentMemberInfo | null;
  managers?: ApplicationAssignmentMemberInfo[];
  transferReason?: string | null;
  revocationReason?: string | null;
  revokedAt?: string | null;
  updatedAt?: string | null;
}

export interface ApplicationVerificationReportSummary {
  id?: string;
  batchItemId?: string | null;
  itemReviewStatus?: string | null;
  approvedCriteriaVersion?: number;
  eligibilityForRanking?: boolean;
  verificationStatus?: string | null;
  handoverStatus?: string | null;
  proposedConclusion?: string | null;
  approvedConclusion?: string | null;
  adminAcceptedConclusion?: string | null;
  conclusionReason?: string | null;
  approvedPriorityScore?: number | null;
  adminAcceptedPriorityScore?: number | null;
  proposedTotalScore?: number | null;
  priorityAssessment?: {
    criteriaVersion?: number;
    proposedTotalScore?: number;
    scoreBreakdown?: {
      criterionCode: string;
      label: string;
      configuredPoints: number;
      awardedPoints: number;
      verificationStatus: string;
      reason?: string | null;
    }[];
  } | null;
  verifiedProfile?: {
    fullName?: string | null;
    dob?: string | null;
    gender?: string | null;
    idType?: string | null;
    idNumberMasked?: string | null;
    residenceProvinceName?: string | null;
    residenceWardName?: string | null;
    residenceAddressDetail?: string | null;
    phone?: string | null;
    useGuardianPhone?: boolean;
    discrepancies?: {
      field: string;
      originalValue?: unknown;
      verifiedValue?: unknown;
      reason?: string | null;
    }[];
  } | null;
  verifiedGuardian?: {
    fullName?: string | null;
    relationship?: string | null;
    phone?: string | null;
    idNumberMasked?: string | null;
    notes?: string | null;
  } | null;
  verifiedSchoolInfo?: {
    schoolName?: string | null;
    gradeLevel?: string | null;
    className?: string | null;
    academicYear?: string | null;
    studentCode?: string | null;
    homeroomTeacher?: string | null;
    academicPerformance?: string | null;
    conduct?: string | null;
    achievements?: string | null;
  } | null;
  verifiedHardshipCategories?: {
    categoryKey: string;
    status: string;
    verifiedAt?: string | null;
    notes?: string | null;
  }[];
  evidenceReferences?: {
    documentId?: string;
    checklistItemCode?: string | null;
    title?: string | null;
    status?: string | null;
    fileUrl?: string | null;
    mimeType?: string | null;
  }[];
  verificationSessions?: {
    method?: string;
    locationOrChannel?: string;
    performedAt?: string;
    summary?: string;
  }[];
  familyCircumstancesDetail?: string | null;
  academicEffortDetail?: string | null;
  supportNeedDetail?: string | null;
  verifierNotes?: string | null;
  startedAt?: string | null;
  submittedForReviewAt?: string | null;
  approvedAt?: string | null;
  lockedAt?: string | null;
  submittedToAdminAt?: string | null;
  adminAcceptedAt?: string | null;
  adminRevisionRequestedAt?: string | null;
  adminRevisionReason?: string | null;
  preparedBy?: ApplicationAssignmentMemberInfo | null;
  approvedBy?: ApplicationAssignmentMemberInfo | null;
  batch?: {
    id: string;
    batchCode?: string | null;
    status?: string | null;
    submittedToAdminAt?: string | null;
    lockedAt?: string | null;
  } | null;
}

export interface ApiScholarshipApplication {
  _id: string;
  verificationWorkflow?: "LEGACY_DIRECT" | "ORGANIZATION_BASED";
  verificationConsent?: boolean;
  verificationConsentAt?: string | null;
  publicStory?: PublicStory | null;
  campaignId: string | any;
  studentId: string | any;
  statement: string;
  status: ScholarshipApplicationStatus;
  submittedAt: string | null;
  createdAt?: string;
  updatedAt?: string;
  applicationCode?: string | null;
  submissionMode?: DossierSubmissionMode;
  guardianInfo?: ScholarshipGuardianInfo | null;
  applicantInfo?: ScholarshipApplicantInfo | null;
  schoolInfo?: ScholarshipSchoolInfo | null;
  hasPovertyCertificate?: boolean;
  isDisadvantaged?: boolean;
  hardshipCategories?: ScholarshipHardshipCategory[];
  studentCccd?: string | null;
  checklistProgress?: ScholarshipChecklistProgress[];
  dossierVerification?: {
    status?: string;
    verifiedAt?: string | null;
    note?: string | null;
    checklistVerified?: boolean;
  };
  intakeAdminId?: string | null;
  screenedBy?: string | null;
  screenedAt?: string | null;
  screeningResult?: {
    scoreStatus?: string;
    layer1Passed?: boolean;
    layer2Score?: number | null;
    priorityCriteria?: { code: string; label: string; points: number }[];
    priorityPolicyVersion?: number;
    notes?: string;
  } | null;
  assignedVerifierId?: string | null;
  verifierResult?: {
    status?: string;
    notes?: string;
    verifiedBy?: string;
    verifiedAt?: string;
  } | null;
  publicConsent?: {
    consented: boolean;
    consentedAt?: string | null;
    revokedAt?: string | null;
  } | null;
  reviewedBy?: string;
  reviewedAt?: string;
  reviewNote?: string;
  campaign?: CampaignSummaryInScholarship;
  paperReceipts?: PaperDossierReceipt[];
  paperDispatch?: {
    declaredSent: boolean;
    sentAt?: string | null;
    carrier?: string | null;
    trackingNumber?: string | null;
    proofStorageKey?: string | null;
    proofUrl?: string | null;
    proofUrlExpiresAt?: string | null;
    declaredAt?: string | null;
  };
  checklistSummary?: Record<string, unknown> | null;
  // Fields present in adminListApplications
  studentName?: string;
  studentEmail?: string;
  campaignTitle?: string;
  awardAmountPerStudent?: number | { $numberDecimal?: string } | string;
  // Fields present in adminGetApplication
  student?: {
    id: string;
    email: string;
    status: string;
    fullName?: string;
    phoneNumber?: string;
    dateOfBirth?: string;
    school?: string;
    grade?: string;
  };
  documents?: VerificationDocumentRecord[];
  scholarship?: ApiScholarship;
  currentAssignment?: ApplicationAssignmentInfo | null;
  assignmentHistory?: ApplicationAssignmentInfo[];
  verificationReport?: ApplicationVerificationReportSummary | null;
  verificationStatus?: string | null;
  handoverStatus?: string | null;
  approvedConclusion?: string | null;
  selectionStatus?: string | null;
  disbursementStatus?: string | null;
  disbursedAt?: string | null;
}

export interface ScholarshipApplication {
  id: string;
  verificationWorkflow?: "LEGACY_DIRECT" | "ORGANIZATION_BASED";
  verificationConsent?: boolean;
  verificationConsentAt?: string | null;
  publicStory?: PublicStory | null;
  campaignId: string;
  studentId: string;
  statement: string;
  status: ScholarshipApplicationStatus;
  submittedAt: string | null;
  createdAt?: string;
  updatedAt?: string;
  applicationCode?: string | null;
  submissionMode?: DossierSubmissionMode;
  guardianInfo?: ScholarshipGuardianInfo | null;
  applicantInfo?: ScholarshipApplicantInfo | null;
  schoolInfo?: ScholarshipSchoolInfo | null;
  hasPovertyCertificate?: boolean;
  isDisadvantaged?: boolean;
  hardshipCategories?: ScholarshipHardshipCategory[];
  studentCccd?: string | null;
  checklistProgress?: ScholarshipChecklistProgress[];
  dossierVerification?: ApiScholarshipApplication["dossierVerification"];
  intakeAdminId?: string | null;
  screenedBy?: string | null;
  screenedAt?: string | null;
  screeningResult?: {
    scoreStatus?: string;
    layer1Passed?: boolean;
    layer2Score?: number | null;
    priorityCriteria?: { code: string; label: string; points: number }[];
    priorityPolicyVersion?: number;
    notes?: string;
  } | null;
  assignedVerifierId?: string | null;
  verifierResult?: {
    status?: string;
    notes?: string;
    verifiedBy?: string;
    verifiedAt?: string;
  } | null;
  publicConsent?: {
    consented: boolean;
    consentedAt?: string | null;
    revokedAt?: string | null;
  } | null;
  reviewedBy?: string;
  reviewedAt?: string;
  reviewNote?: string;
  campaignTitle?: string;
  awardAmountPerStudent: number;
  studentName?: string;
  studentEmail?: string;
  student?: {
    id: string;
    email: string;
    status: string;
    fullName?: string;
    phoneNumber?: string;
    dateOfBirth?: string;
    school?: string;
    grade?: string;
  };
  documents?: VerificationDocumentRecord[];
  campaign?: CampaignSummaryInScholarship;
  paperReceipts?: PaperDossierReceipt[];
  paperDispatch?: {
    declaredSent: boolean;
    sentAt?: string | null;
    carrier?: string | null;
    trackingNumber?: string | null;
    proofStorageKey?: string | null;
    proofUrl?: string | null;
    proofUrlExpiresAt?: string | null;
    declaredAt?: string | null;
  };
  checklistSummary?: Record<string, unknown> | null;
  scholarship?: Scholarship;
  currentAssignment?: ApplicationAssignmentInfo | null;
  assignmentHistory?: ApplicationAssignmentInfo[];
  verificationReport?: ApplicationVerificationReportSummary | null;
  verificationStatus?: string | null;
  handoverStatus?: string | null;
  approvedConclusion?: string | null;
  selectionStatus?: string | null;
  disbursementStatus?: string | null;
  disbursedAt?: string | null;
}

export interface VerifierScholarshipApplicationDetail {
  _id: string;
  applicationCode?: string | null;
  status: ScholarshipApplicationStatus;
  submittedAt?: string | null;
  applicantInfo?: ScholarshipApplicantInfo | null;
  guardianInfo?: Pick<
    ScholarshipGuardianInfo,
    "fullName" | "relationship" | "occupation"
  > | null;
  schoolInfo?: ScholarshipSchoolInfo | null;
  isDisadvantaged?: boolean;
  hardshipCategories?: ScholarshipHardshipCategory[];
  hasPovertyCertificate?: boolean;
  paperDispatch?: {
    declaredSent: boolean;
    sentAt?: string | null;
    carrier?: string | null;
    trackingNumber?: string | null;
    proofUrl?: string | null;
  };
  checklistProgress?: ScholarshipChecklistProgress[];
  verifierResult?: {
    status?: string;
    notes?: string | null;
    verifiedAt?: string | null;
  } | null;
  campaign?: {
    title?: string;
    documentChecklist?: ScholarshipChecklistItem[];
    paperDeliveryGraceDays?: number;
  } | null;
  documents?: VerificationDocumentRecord[];
  paperReceipts?: Pick<
    PaperDossierReceipt,
    | "receiptCode"
    | "receivedAt"
    | "status"
    | "reconciliationNote"
    | "discrepancyReason"
    | "reconciledItems"
  >[];
}

export interface ApiScholarship {
  _id: string;
  code?: string | null;
  campaignId: string | any;
  applicationId: string | any;
  studentId: string | any;
  allocatedAmount: number | { $numberDecimal?: string } | string;
  remainingAmount: number | { $numberDecimal?: string } | string;
  validFrom: string;
  expiresAt: string | null;
  benefitScope?: "CAMPAIGN_SCOPE" | "ALL_COURSES";
  status: ScholarshipStatus;
  campaign?: CampaignSummaryInScholarship;
  isUsable?: boolean;
  createdAt?: string;
  updatedAt?: string;
  usageHistory?: ApiScholarshipUsageHistoryItem[];
}

export interface ScholarshipUsageHistoryItem {
  id: string;
  amount: number;
  usedAt: string;
  status: ScholarshipUsageStatus;
  isReverted: boolean;
  revertedAt?: string | null;
  className?: string;
  transferCount?: number;
}

export interface ApiScholarshipUsageHistoryItem extends Omit<ScholarshipUsageHistoryItem, "amount"> {
  amount: number | { $numberDecimal?: string } | string;
}

export interface Scholarship {
  id: string;
  code?: string | null;
  campaignId: string;
  applicationId: string;
  studentId: string;
  allocatedAmount: number;
  remainingAmount: number;
  usedAmount: number;
  validFrom: string;
  expiresAt: string | null;
  benefitScope?: "CAMPAIGN_SCOPE" | "ALL_COURSES";
  status: ScholarshipStatus;
  campaignTitle?: string;
  campaign?: CampaignSummaryInScholarship;
  isUsable: boolean;
  usageHistory: ScholarshipUsageHistoryItem[];
}

export interface ApiScholarshipUsage {
  _id: string;
  scholarshipId: string;
  enrollmentId: string;
  classId: string;
  amount: number | { $numberDecimal?: string } | string;
  usedAt: string;
  status: ScholarshipUsageStatus;
}

export interface ScholarshipUsage {
  id: string;
  scholarshipId: string;
  enrollmentId: string;
  classId: string;
  amount: number;
  usedAt: string;
  status: ScholarshipUsageStatus;
}

export interface PayWithScholarshipResult {
  enrollmentId: string;
  enrollmentStatus: string;
  paymentSource: "SCHOLARSHIP" | "MIXED";
  tuitionAmount: number;
  scholarshipId: string;
  scholarshipUsageId: string;
  scholarshipAmount: number;
  remainingDue: number;
  holdExpiresAt: string | null;
}

export interface ApplyScholarshipPayload {
  statement: string;
  documents: {
    files: {
      side?: DocumentSide;
      storageKey: string;
      mimeType?: string;
    }[];
  }[];
}

export interface ScholarshipDossierPayload {
  statement?: string;
  submissionMode?: DossierSubmissionMode;
  guardianInfo?: ScholarshipGuardianInfo;
  applicantInfo?: ScholarshipApplicantInfo;
  studentCccd?: string;
  schoolInfo?: ScholarshipSchoolInfo;
  hasPovertyCertificate?: boolean;
  verificationConsent?: boolean;
  documents?: {
    checklistItemCode?: string | null;
    title?: string | null;
    documentType?: string;
    files: {
      side?: DocumentSide;
      storageKey: string;
      mimeType?: string;
    }[];
  }[];
}

export interface CreateScholarshipDossierPayload extends ScholarshipDossierPayload {
  saveAsDraft: boolean;
}

export interface PaperDossierReceipt {
  _id?: string;
  id?: string;
  receiptCode: string;
  applicationId?:
    | string
    | {
        _id?: string;
        applicationCode?: string;
        status?: ScholarshipApplicationStatus;
      }
    | null;
  declaredApplicationCode?: string | null;
  campaignId?: string | null;
  studentId?: string | null;
  postalInfo: {
    deliveryMethod: "POSTAL_MAIL" | "COURIER" | "IN_PERSON_DROP_OFF";
    carrierName: string;
    trackingNumber?: string | null;
    senderName: string;
    senderPhone?: string | null;
    senderAddress?: string | null;
    sentAt?: string | null;
    postmarkDate?: string | null;
    envelopeSealed?: boolean;
    packageCondition?: "INTACT" | "DAMAGED" | "TORN" | "WET" | "PARTIAL";
  };
  receivedBy?: string | { _id?: string; email?: string };
  receivedByName?: string | null;
  receivedAt: string;
  receivingLocation?: string;
  intakeNote?: string | null;
  status:
    | "RECEIVED"
    | "IN_RECONCILIATION"
    | "DISCREPANCY"
    | "RECONCILED"
    | "REJECTED"
    | "CANCELLED";
  reconciledBy?: string | null;
  reconciledAt?: string | null;
  reconciliationNote?: string | null;
  discrepancyReason?: string | null;
  reconciledItems?: {
    checklistItemCode: string;
    itemStatus:
      | "MATCHED"
      | "MISSING"
      | "MISMATCH"
      | "DAMAGED"
      | "NOT_APPLICABLE";
    documentTitle?: string | null;
    pageCount?: number;
    isOriginal?: boolean;
    hasOfficialStamp?: boolean;
    note?: string | null;
    verifiedBy?: string | null;
    verifiedAt?: string | null;
  }[];
  history?: {
    action: string;
    actorAdminId?: string;
    fromStatus?: string | null;
    toStatus: string;
    note?: string | null;
    recordedAt: string;
  }[];
  application?: {
    _id?: string;
    applicationCode?: string;
    status?: ScholarshipApplicationStatus;
    submissionMode?: DossierSubmissionMode;
    schoolInfo?: ScholarshipSchoolInfo;
    submittedAt?: string | null;
    checklistProgress?: ScholarshipChecklistProgress[];
  } | null;
  student?: { id: string; email?: string; fullName?: string | null } | null;
  campaign?: {
    _id?: string;
    title?: string;
    status?: string;
    documentChecklist?: ScholarshipChecklistItem[];
  } | null;
  proofStorageKey?: string | null;
  proofPhotos?: string[];
  proofUrl?: string | null;
  proofUrlExpiresAt?: string | null;
}

export interface PaperDossierReceiptPayload {
  applicationId?: string;
  applicationCode?: string;
  campaignId?: string;
  studentId?: string;
  declaredApplicationCode?: string;
  receiptCode?: string;
  receivedAt?: string;
  receivingLocation?: string;
  intakeNote?: string;
  proofStorageKey?: string | null;
  proofPhotos?: string[];
  reconciledItems?: PaperDossierReceipt["reconciledItems"];
  status?: string;
  postalInfo: PaperDossierReceipt["postalInfo"];
}

export interface ResubmitScholarshipPayload {
  statement?: string;
  submissionMode?: DossierSubmissionMode;
  guardianInfo?: ScholarshipGuardianInfo;
  applicantInfo?: ScholarshipApplicantInfo;
  studentCccd?: string;
  schoolInfo?: ScholarshipSchoolInfo;
  hasPovertyCertificate?: boolean;
  documents?: {
    checklistItemCode?: string | null;
    title?: string | null;
    documentType?: string;
    files: {
      side?: DocumentSide;
      storageKey: string;
      mimeType?: string;
    }[];
  }[];
}

export interface AdminReviewPayload {
  reviewNote?: string;
}

export const SCHOLARSHIP_APP_STATUS_LABELS: Record<
  ScholarshipApplicationStatus,
  string
> = {
  DRAFT: "Bản nháp",
  SUBMITTED: "Chờ xét duyệt",
  NEED_MORE_INFORMATION: "Cần bổ sung thông tin",
  DOSSIER_VERIFIED: "Đã duyệt hồ sơ – Chờ xét chọn",
  APPROVED: "Đã cấp học bổng",
  REJECTED: "Đã từ chối",
  WITHDRAWN: "Đã rút hồ sơ",
};

export const SCHOLARSHIP_APP_STATUS_COLORS: Record<
  ScholarshipApplicationStatus,
  string
> = {
  DRAFT: "default",
  SUBMITTED: "processing",
  NEED_MORE_INFORMATION: "warning",
  DOSSIER_VERIFIED: "cyan",
  APPROVED: "success",
  REJECTED: "error",
  WITHDRAWN: "default",
};

export const SCHOLARSHIP_STATUS_LABELS: Record<ScholarshipStatus, string> = {
  ACTIVE: "Đang hiệu lực",
  EXHAUSTED: "Đã sử dụng hết",
  EXPIRED: "Đã hết hạn",
  REVOKED: "Đã thu hồi",
};

export const SCHOLARSHIP_STATUS_COLORS: Record<ScholarshipStatus, string> = {
  ACTIVE: "green",
  EXHAUSTED: "default",
  EXPIRED: "volcano",
  REVOKED: "red",
};
