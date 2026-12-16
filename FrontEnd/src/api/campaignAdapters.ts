import type {
  ApiScholarshipCampaign,
  ScholarshipCampaign,
  ApiSponsorContribution,
  SponsorContribution,
  CampaignImpactResponse,
} from "../types/campaign";

/**
 * Safely parse numbers from possible Decimal128, string, or number values.
 */
function parseDecimal(val: any, fallback = 0): number {
  if (val === null || val === undefined) return fallback;
  if (typeof val === "number") return val;
  if (typeof val === "string") {
    const parsed = parseFloat(val);
    return isNaN(parsed) ? fallback : parsed;
  }
  if (typeof val === "object" && val.$numberDecimal) {
    const parsed = parseFloat(val.$numberDecimal);
    return isNaN(parsed) ? fallback : parsed;
  }
  return fallback;
}

export function adaptCampaign(raw: ApiScholarshipCampaign): ScholarshipCampaign {
  const targetBudget = parseDecimal(raw.targetBudget);
  const fundedAmount = parseDecimal(raw.fundedAmount);
  const allocatedAmount = parseDecimal(raw.allocatedAmount);
  const usedAmount = parseDecimal(raw.usedAmount);
  const awardAmountPerStudent = parseDecimal(raw.awardAmountPerStudent);
  const refundedFund = parseDecimal((raw as any).refundedFund || (raw as any).refundedAmount);
  const approvedPendingRefund = parseDecimal((raw as any).approvedPendingRefund);
  const pendingFund = parseDecimal((raw as any).pendingFund);
  const netEligibleFund = parseDecimal((raw as any).netEligibleFund, Math.max(0, fundedAmount - refundedFund - approvedPendingRefund));
  const availableFund = parseDecimal(raw.availableFund, Math.max(0, netEligibleFund - allocatedAmount));
  const standardSlotValue = parseDecimal((raw as any).standardSlotValue, awardAmountPerStudent);
  const standardSlotsAvailable = standardSlotValue > 0 ? Math.floor(availableFund / standardSlotValue) : 0;

  // Derived funding progress percentage
  const fundingProgress =
    typeof raw.fundingProgress === "number"
      ? raw.fundingProgress
      : targetBudget > 0
      ? Math.min(Math.round((fundedAmount / targetBudget) * 10000) / 100, 100)
      : 0;

  return {
    id: raw._id || (raw as any).id,
    verificationWorkflow: raw.verificationWorkflow,
    createdBy: typeof raw.createdBy === "object" ? raw.createdBy._id || raw.createdBy.id : String(raw.createdBy || ""),
    updatedBy: raw.updatedBy ? (typeof raw.updatedBy === "object" ? raw.updatedBy._id : String(raw.updatedBy)) : null,
    title: raw.title || "",
    description: raw.description || "",
    targetAudience: raw.targetAudience,
    coverImagePath: raw.coverImagePath,
    coverImageUrl: raw.coverImageUrl,
    entitlementValidityDays: raw.entitlementValidityDays,
    timelineMode: raw.timelineMode,
    eligibilityCriteria: raw.eligibilityCriteria || "",
    scope: raw.scope || {},
    priorityCriteria: raw.priorityCriteria || [],
    priorityPolicyVersion: Number((raw as any).priorityPolicyVersion ?? 0),
    targetBudget,
    fundedAmount,
    allocatedAmount,
    usedAmount,
    receivedFund: fundedAmount,
    confirmedFund: fundedAmount,
    pendingFund,
    refundedFund,
    netEligibleFund,
    standardSlotValue,
    standardSlotsAvailable,
    resultPublicationDate: (raw as any).resultPublicationDate || null,
    expectedSlots: raw.expectedSlots || 0,
    awardAmountPerStudent,
    allowSlotExpansion: Boolean((raw as any).allowSlotExpansion),
    paperDeliveryGraceDays: Number((raw as any).paperDeliveryGraceDays ?? 5),
    projectedSlots: Number((raw as any).projectedSlots ?? 0),
    officialSlotCount: (raw as any).officialSlotCount ?? null,
    officialEligibleFunding: parseDecimal((raw as any).officialEligibleFunding, null as any),
    fundingReconciledAt: (raw as any).fundingReconciledAt || null,
    fundingStart: raw.fundingStart || null,
    fundingEnd: raw.fundingEnd || null,
    applicationStart: raw.applicationStart || null,
    applicationEnd: raw.applicationEnd || null,
    status: raw.status || "DRAFT",
    awardStatus: raw.awardStatus || "NOT_STARTED",
    isReportPublished: Boolean(raw.isReportPublished),
    createdAt: raw.createdAt || new Date().toISOString(),
    updatedAt: raw.updatedAt,
    availableFund,
    approvedPendingRefund,
    fundingProgress,
    isAcceptingFunding: Boolean(raw.isAcceptingFunding),
    isAcceptingApplications: Boolean(raw.isAcceptingApplications),
    isFundingPaused: Boolean(raw.isFundingPaused),
    fundingClosed: Boolean(raw.fundingClosed),
    fundingClosedAt: raw.fundingClosedAt || null,
    fundingPauseReason: raw.fundingPauseReason || null,
    isApplicationPaused: Boolean(raw.isApplicationPaused),
    applicationClosed: Boolean(raw.applicationClosed),
    applicationClosedAt: raw.applicationClosedAt || null,
    applicationPauseReason: raw.applicationPauseReason || null,
    fundingStatus: raw.fundingStatus || "NOT_STARTED",
    applicationStatus: raw.applicationStatus || "NOT_STARTED",
    lifecycleHistory: raw.lifecycleHistory || [],
    scopeDetail: raw.scopeDetail,
    awardedScholarshipCount: raw.awardedScholarshipCount || 0,
    contributionCount: raw.contributionCount || 0,
    dossierPolicy: raw.dossierPolicy,
  };
}

export function adaptCampaigns(rawList: ApiScholarshipCampaign[]): ScholarshipCampaign[] {
  if (!Array.isArray(rawList)) return [];
  return rawList.map(adaptCampaign);
}

export function adaptContribution(raw: ApiSponsorContribution): SponsorContribution {
  const id = String(raw._id || raw.contributionId || raw.paymentId || (raw as any).id || "");
  const sponsorId =
    typeof raw.sponsorId === "object" && raw.sponsorId !== null
      ? raw.sponsorId._id || raw.sponsorId.id || ""
      : String(raw.sponsorId || "");
  const sponsorEmail =
    typeof raw.sponsorId === "object" && raw.sponsorId !== null ? raw.sponsorId.email : undefined;

  const campaignId =
    typeof raw.campaignId === "object" && raw.campaignId !== null
      ? raw.campaignId._id || raw.campaignId.id || ""
      : String(raw.campaignId || "");
  const campaignTitle =
    raw.campaignTitle ||
    (typeof raw.campaignId === "object" && raw.campaignId !== null ? raw.campaignId.title : undefined);
  const campaignStatus =
    raw.campaignStatus ||
    (typeof raw.campaignId === "object" && raw.campaignId !== null ? raw.campaignId.status : undefined);

  return {
    id,
    paymentId: String(raw.paymentId || id),
    campaignId,
    campaignTitle,
    campaignStatus,
    sponsorId,
    sponsorEmail,
    amount: parseDecimal(raw.amount),
    contributionStatus: raw.contributionStatus || "PENDING",
    paymentReference: raw.paymentReference || raw.gatewayReference || null,
    purpose: raw.purpose || "DONATION",
    channelKey: raw.channelKey || "DONATION",
    provider: raw.provider || (raw.gateway === "PAYOS" ? "PAYOS" : "SANDBOX"),
    gateway: raw.gateway || "SANDBOX",
    orderCode: typeof raw.orderCode === "number" ? raw.orderCode : null,
    paymentLinkId: raw.paymentLinkId || null,
    qrCode: raw.qrCode || null,
    checkoutUrl: raw.checkoutUrl || null,
    expiredAt: raw.expiredAt || null,
    remainingSeconds:
      typeof raw.remainingSeconds === "number" ? Math.max(0, raw.remainingSeconds) : undefined,
    isAnonymous: Boolean(raw.isAnonymous),
    donorDisplayName: raw.donorDisplayName || (raw.isAnonymous ? "Nhà tài trợ ẩn danh" : null),
    contributedAt: raw.contributedAt || raw.createdAt || new Date().toISOString(),
    createdAt: raw.createdAt,
    updatedAt: raw.updatedAt,
  };
}

export function adaptContributions(rawList: ApiSponsorContribution[]): SponsorContribution[] {
  if (!Array.isArray(rawList)) return [];
  return rawList.map(adaptContribution);
}

export function adaptCampaignImpact(raw: any): CampaignImpactResponse {
  return {
    campaign: adaptCampaign(raw.campaign),
    myContribution: {
      total: parseDecimal(raw.myContribution?.total),
      count: raw.myContribution?.count || 0,
      shareOfFund: raw.myContribution?.shareOfFund || 0,
    },
    fundUsage: {
      fundedAmount: parseDecimal(raw.fundUsage?.fundedAmount),
      allocatedAmount: parseDecimal(raw.fundUsage?.allocatedAmount),
      usedAmount: parseDecimal(raw.fundUsage?.usedAmount),
      unallocatedAmount: parseDecimal(raw.fundUsage?.unallocatedAmount),
      usedPercent: raw.fundUsage?.usedPercent || 0,
    },
    impact: {
      sponsoredStudentCount: raw.impact?.sponsoredStudentCount || 0,
      studentsUsingScholarshipCount: raw.impact?.studentsUsingScholarshipCount || 0,
      enrollmentsFundedCount: raw.impact?.enrollmentsFundedCount || 0,
      classesSupportedCount: raw.impact?.classesSupportedCount || 0,
    },
  };
}
