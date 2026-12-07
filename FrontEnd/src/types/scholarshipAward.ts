export type AwardBatchStatus =
  | "DRAFT"
  | "LOCKED"
  | "READY_FOR_DISBURSEMENT"
  | "PROCESSING"
  | "COMPLETED"
  | "PARTIALLY_COMPLETED"
  | "CANCELLED";

export type SelectionStatus =
  | "SELECTED"
  | "WAITLISTED"
  | "ELIGIBLE_NOT_SELECTED"
  | "INELIGIBLE"
  | "UNABLE_TO_VERIFY";

export type ItemDisbursementStatus =
  | "PENDING"
  | "PROCESSING"
  | "SUCCESS"
  | "FAILED"
  | "SKIPPED";

export type TieBreakRuleCode =
  | "POVERTY_TIER"
  | "SUBMISSION_TIME"
  | "ACADEMIC_PERFORMANCE"
  | "SPECIAL_DIFFICULTY"
  | "YOUNGER_AGE"
  | "CUSTOM";

export interface AwardReadinessItem {
  code: string;
  label: string;
  passed: boolean;
  detail: string;
}

export interface CampaignFundsOverview {
  funded: number;
  refunded: number;
  approvedPendingRefund: number;
  allocated: number;
  used: number;
  target: number;
  awardAmountPerStudent: number;
  netEligibleFund: number;
  availableFund: number;
  maxSlotsByBudget: number;
  totalSlotsByNetFund: number;
  expectedSlots: number;
  allowSlotExpansion: boolean;
  officialSlotCount: number | null;
  fundingReconciledAt: string | null;
  totalAllocatedAmount?: number;
  remainingUnallocatedFund?: number;
}

export interface SelectionReadinessData {
  campaign: {
    id: string;
    title: string;
    status: string;
    awardAmountPerStudent: number;
    expectedSlots: number;
    allowSlotExpansion: boolean;
    awardStatus: string;
  };
  funds: CampaignFundsOverview;
  checklist: AwardReadinessItem[];
  canBeginSelection: boolean;
  hasActiveAwardBatch: boolean;
  activeAwardBatchId: string | null;
  counts: {
    totalApplications: number;
    assignedCount: number;
    adminAcceptedCount: number;
    eligibleForRankingCount: number;
    pendingAdminReviewCount: number;
    adminRevisionRequiredCount: number;
  };
}

export type SelectionSource = "SYSTEM_RECOMMENDED" | "ADMIN_ADJUSTED";

export type SelectionAdjustmentAction =
  | "MOVE_TO_WAITLIST"
  | "EXCLUDE_THIS_ROUND"
  | "PROMOTE_FROM_WAITLIST"
  | "RESTORE_TO_SELECTED";

export interface SelectionAdjustmentReasonOption {
  code: string;
  label: string;
}

export interface StudentScholarshipHistoryRecord {
  scholarshipId: string;
  code: string | null;
  campaignId: string;
  campaignTitle: string;
  applicationId: string | null;
  applicationCode: string | null;
  allocatedAmount: number;
  remainingAmount: number;
  usedAmount: number;
  status: string;
  grantedAt: string | null;
  expiresAt: string | null;
  isCurrentCampaign: boolean;
}

export interface StudentScholarshipHistorySummary {
  totalReceivedCount: number;
  totalReceivedAmount: number;
  latestReceivedAt: string | null;
  latestCampaignTitle: string | null;
  totalRemainingBalance: number;
  records: StudentScholarshipHistoryRecord[];
}

export interface SelectionAdjustmentInfo {
  action: SelectionAdjustmentAction;
  reasonCode: string | null;
  reasonText: string;
  adjustedAt: string;
  adjustedByName: string;
}

export interface RecommendedReplacementCandidate {
  applicationId: string;
  applicationCode: string;
  studentId: string;
  studentFullName: string;
  rank: number;
  primaryScore: number;
  schoolName?: string;
  gradeLevel?: string;
  provinceName?: string;
  wardName?: string;
  organizationName?: string;
  scholarshipHistory?: StudentScholarshipHistorySummary;
}

export interface SelectionAdjustmentLogEntry {
  id: string;
  action: string;
  actorName: string;
  applicationId: string | null;
  applicationCode: string | null;
  studentFullName: string | null;
  previousStatus: SelectionStatus | null;
  newStatus: SelectionStatus | null;
  reasonCode: string | null;
  reasonText: string;
  createdAt: string;
}

export interface RankedCandidate {
  rank: number;
  systemRecommendedStatus?: SelectionStatus;
  selectionStatus: SelectionStatus;
  selectionSource?: SelectionSource;
  isAdminAdjusted?: boolean;
  adjustment?: SelectionAdjustmentInfo | null;
  awardAmount: number;
  reportId: string;
  applicationId: string;
  applicationCode: string;
  studentId: string;
  studentFullName: string;
  gender?: string;
  dob?: string;
  phone?: string;
  provinceCode?: string;
  provinceName?: string;
  wardCode?: string;
  wardName?: string;
  schoolName?: string;
  gradeLevel?: string;
  organizationId?: string;
  organizationName?: string;
  primaryScore: number;
  scoreBreakdown: Array<{
    criterionCode: string;
    label: string;
    awardedPoints: number;
    verificationStatus: string;
    reason?: string | null;
  }>;
  verifiedHardshipCategories?: Array<{
    categoryKey?: string;
    categoryCode?: string;
    status?: string;
    notes?: string;
  }>;
  conclusionReason?: string | null;
  evidenceCount?: number;
  tieBreakScore: number;
  submittedAt: string;
  criteriaVersion: number;
  acceptedRevisionId?: string;
  scholarshipHistory?: StudentScholarshipHistorySummary;
}

export interface IneligibleCandidate {
  reportId: string;
  applicationId: string;
  applicationCode: string;
  studentId?: string;
  studentFullName: string;
  organizationName?: string;
  conclusionReason: string;
  approvedConclusion: "INELIGIBLE" | "UNABLE_TO_VERIFY";
  scholarshipHistory?: StudentScholarshipHistorySummary;
}

export interface CandidatesAndRankingData {
  campaign: {
    id: string;
    title: string;
    expectedSlots: number;
    officialSlotCount?: number | null;
    allowSlotExpansion: boolean;
    awardAmountPerStudent: number;
    isSelectionLocked?: boolean;
    activeAwardBatchId?: string | null;
  };
  funds: CampaignFundsOverview;
  tieBreaker: {
    activeRuleCode: string | null;
    configuredRules: Array<{ ruleCode: string; label: string; order: number }>;
  };
  allocation: {
    totalEligible: number;
    maxSelectableSlots?: number;
    selectedSlots: number;
    selectedCount: number;
    vacantSlots?: number;
    waitlistCount: number;
    eligibleNotSelectedCount?: number;
    adjustedCount?: number;
    totalAllocatedAmount: number;
    remainingUnallocatedFund: number;
    recommendedReplacement?: RecommendedReplacementCandidate | null;
    cutoffTieDetected: boolean;
    cutoffTieDetail?: {
      cutoffRank: number;
      tiedScore: number;
      totalTiedCount: number;
      message: string;
    } | null;
  };
  reasonOptions?: SelectionAdjustmentReasonOption[];
  adjustmentHistory?: SelectionAdjustmentLogEntry[];
  candidates: RankedCandidate[];
  ineligibleCandidates: IneligibleCandidate[];
  unableToVerifyCandidates: IneligibleCandidate[];
}

export interface AwardBatch {
  _id: string;
  campaignId: string | { _id: string; title: string; targetBudget: number; fundedAmount: number; allocatedAmount: number; awardAmountPerStudent: number };
  batchCode: string;
  batchName: string;
  version: number;
  policyVersion: number;
  tieBreakRuleApplied?: {
    ruleCode: string | null;
    label: string | null;
    confirmedByAdminId?: string;
    confirmedAt?: string;
  };
  candidateCount: number;
  selectedCount: number;
  waitlistCount: number;
  eligibleNotSelectedCount: number;
  awardAmountPerStudent: number | string;
  totalAllocatedAmount: number | string;
  disbursementScheduledAt: string | null;
  status: AwardBatchStatus;
  snapshotHash: string | null;
  notes: string | null;
  lockedAt: string | null;
  lockedBy?: { _id: string; fullName: string; email: string };
  disbursedAt: string | null;
  disbursedBy?: { _id: string; fullName: string; email: string };
  disbursementSummary?: {
    totalTarget: number;
    successCount: number;
    failedCount: number;
    totalDisbursedAmount: number;
    completedAt: string | null;
  };
  createdAt: string;
}

export interface AwardBatchItem {
  _id: string;
  batchId: string;
  campaignId: string;
  applicationId: {
    _id: string;
    applicationCode: string;
    applicantInfo?: { fullName: string; phone?: string };
  };
  studentId: {
    _id: string;
    fullName: string;
    email: string;
  };
  reportId: string;
  priorityScore: number;
  scoreBreakdown: any[];
  tieBreakScore: number;
  rank: number;
  selectionStatus: SelectionStatus;
  awardAmount: number | string;
  disbursementStatus: ItemDisbursementStatus;
  disbursedAt: string | null;
  scholarshipId?: {
    _id: string;
    code: string;
    status: string;
    allocatedAmount: number | string;
  };
  scholarshipCode?: string | null;
  failureReason?: string | null;
  retryCount: number;
  snapshot?: {
    studentFullName?: string;
    provinceName?: string;
    wardName?: string;
    schoolName?: string;
    gradeLevel?: string;
    organizationName?: string;
  };
}

export const AWARD_BATCH_STATUS_LABELS: Record<AwardBatchStatus, string> = {
  DRAFT: "Bản nháp",
  LOCKED: "Đã chốt danh sách & Khóa quỹ",
  READY_FOR_DISBURSEMENT: "Sẵn sàng cấp học bổng",
  PROCESSING: "Đang cấp học bổng",
  COMPLETED: "Đã cấp học bổng",
  PARTIALLY_COMPLETED: "Cấp học bổng một phần (có lỗi)",
  CANCELLED: "Đã hủy đợt",
};

export const AWARD_BATCH_STATUS_COLORS: Record<AwardBatchStatus, string> = {
  DRAFT: "default",
  LOCKED: "blue",
  READY_FOR_DISBURSEMENT: "cyan",
  PROCESSING: "processing",
  COMPLETED: "success",
  PARTIALLY_COMPLETED: "warning",
  CANCELLED: "magenta",
};

export const SELECTION_STATUS_LABELS: Record<SelectionStatus, string> = {
  SELECTED: "Được chọn nhận học bổng",
  WAITLISTED: "Danh sách dự phòng",
  ELIGIBLE_NOT_SELECTED: "Không chọn đợt này",
  INELIGIBLE: "Không đủ điều kiện",
  UNABLE_TO_VERIFY: "Chưa đủ căn cứ xác minh",
};

export const SELECTION_STATUS_COLORS: Record<SelectionStatus, string> = {
  SELECTED: "success",
  WAITLISTED: "orange",
  ELIGIBLE_NOT_SELECTED: "default",
  INELIGIBLE: "error",
  UNABLE_TO_VERIFY: "warning",
};

export const SELECTION_ADJUSTMENT_REASONS: SelectionAdjustmentReasonOption[] = [
  { code: "RECEIVED_RECENT_SCHOLARSHIP", label: "Đã nhận học bổng ở chiến dịch gần đây" },
  { code: "VOLUNTARY_YIELD", label: "Học sinh tự nguyện nhường suất" },
  { code: "OTHER_SUPPORT", label: "Đã được hỗ trợ từ nguồn khác" },
  { code: "WITHDREW", label: "Học sinh xin rút" },
  { code: "NEED_RECHECK", label: "Cần kiểm tra lại thông tin" },
  { code: "OTHER", label: "Lý do khác" },
];

export const SELECTION_ADJUSTMENT_ACTION_LABELS: Record<SelectionAdjustmentAction, string> = {
  MOVE_TO_WAITLIST: "Chuyển sang dự phòng",
  EXCLUDE_THIS_ROUND: "Không chọn đợt này",
  PROMOTE_FROM_WAITLIST: "Bổ sung thay thế",
  RESTORE_TO_SELECTED: "Khôi phục được chọn",
};

export const DISBURSEMENT_STATUS_LABELS: Record<ItemDisbursementStatus, string> = {
  PENDING: "Chờ cấp học bổng",
  PROCESSING: "Đang cấp học bổng",
  SUCCESS: "Đã cấp học bổng",
  FAILED: "Lỗi cấp học bổng",
  SKIPPED: "Bỏ qua",
};

export const DISBURSEMENT_STATUS_COLORS: Record<ItemDisbursementStatus, string> = {
  PENDING: "default",
  PROCESSING: "processing",
  SUCCESS: "success",
  FAILED: "error",
  SKIPPED: "warning",
};

export const TIE_BREAK_RULE_LABELS: Record<TieBreakRuleCode, string> = {
  POVERTY_TIER: "Mức độ khó khăn (Hộ nghèo > Cận nghèo)",
  SUBMISSION_TIME: "Thời gian nộp hồ sơ (Sớm hơn xếp trước)",
  ACADEMIC_PERFORMANCE: "Nỗ lực & Học lực học tập",
  SPECIAL_DIFFICULTY: "Hoàn cảnh đặc biệt (Mồ côi / Khuyết tật)",
  YOUNGER_AGE: "Độ tuổi (Ưu tiên học sinh nhỏ tuổi hơn)",
  CUSTOM: "Tiêu chí phụ công bố bổ sung",
};
