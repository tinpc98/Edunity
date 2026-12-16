import { apiClient } from "../api/apiClient";
import type {
  SelectionReadinessData,
  CandidatesAndRankingData,
  AwardBatch,
  AwardBatchItem,
  SelectionAdjustmentAction,
  RankedCandidate,
  RecommendedReplacementCandidate,
  StudentScholarshipHistorySummary,
} from "../types/scholarshipAward";

function parseDecimalNumber(value: unknown): number {
  if (typeof value === "number") return Number.isFinite(value) ? value : 0;
  if (typeof value === "string") {
    const parsed = parseFloat(value);
    return Number.isFinite(parsed) ? parsed : 0;
  }
  if (value && typeof value === "object" && "$numberDecimal" in (value as Record<string, unknown>)) {
    const parsed = parseFloat(String((value as { $numberDecimal?: string }).$numberDecimal ?? "0"));
    return Number.isFinite(parsed) ? parsed : 0;
  }
  return 0;
}

function normalizeAwardBatch(batch: AwardBatch): AwardBatch {
  if (!batch) return batch;
  return {
    ...batch,
    awardAmountPerStudent: parseDecimalNumber(batch.awardAmountPerStudent),
    totalAllocatedAmount: parseDecimalNumber(batch.totalAllocatedAmount),
    disbursementSummary: batch.disbursementSummary
      ? {
          ...batch.disbursementSummary,
          totalDisbursedAmount: parseDecimalNumber(batch.disbursementSummary.totalDisbursedAmount),
        }
      : batch.disbursementSummary,
  };
}

export const scholarshipAwardKeys = {
  all: ["scholarshipAward"] as const,
  readiness: (campaignId: string) => ["scholarshipAward", "readiness", campaignId] as const,
  nominationReadiness: (campaignId: string) => ["scholarshipAward", "nominationReadiness", campaignId] as const,
  candidates: (campaignId: string, params?: Record<string, any>) =>
    ["scholarshipAward", "candidates", campaignId, params] as const,
  batches: (campaignId: string) => ["scholarshipAward", "batches", campaignId] as const,
  batchDetail: (batchId: string) => ["scholarshipAward", "batchDetail", batchId] as const,
};

export interface NominationAwardCandidate {
  applicationId: string;
  studentId: string;
  applicationCode: string;
  fullName: string;
  schoolName: string;
  organizationId: string;
  organizationName: string;
  gradeLevel?: string | null;
  className?: string | null;
  accountLinkStatus?: string | null;
  eligibleForAward?: boolean;
  ineligibleReason?: string | null;
  awardAmount: number;
  scholarshipCode?: string | null;
  scholarshipStatus?: string | null;
}

export interface NominationAwardReadiness {
  campaignId: string;
  totalSchools: number;
  completedSchools: number;
  totalStudents: number;
  awardAmountPerStudent: number;
  totalAllocatedAmount: number;
  netEligibleFund: number;
  allocatedAmount: number;
  usedAmount: number;
  availableFund: number;
  officialSlots: number;
  totalQuota: number;
  remainingSlots: number;
  validityDays: number;
  fundingEnded: boolean;
  nominationDeadline: string | null;
  conditions: Array<{ code: string; message: string; organizationId: string | null; studentName: string | null }>;
  ready: boolean;
  schools: Array<{
    organizationId: string;
    organizationName: string;
    quota: number;
    nominatedCount: number;
    acceptedCount: number;
    status: string;
    complete: boolean;
    returnedSlots: number;
    reclaimedSlots: number;
  }>;
  candidates: NominationAwardCandidate[];
  ineligibleDossiers?: Array<{
    applicationId: string;
    applicationCode?: string | null;
    fullName: string;
    organizationId: string;
    organizationName: string;
    gradeLevel?: string | null;
    className?: string | null;
    reason: string;
  }>;
  batch: null | {
    id: string;
    batchCode: string;
    version: number;
    status: string;
    selectedCount: number;
    totalAllocatedAmount: number;
    lockedAt?: string | null;
    disbursedAt?: string | null;
    disbursementSummary?: { totalTarget: number; successCount: number; failedCount: number; totalDisbursedAmount: number; completedAt?: string | null };
  };
  canLock: boolean;
  canGrant: boolean;
  canUnlock: boolean;
  completed: boolean;
}

export const scholarshipAwardService = {
  async getNominationAwardReadiness(campaignId: string): Promise<NominationAwardReadiness> {
    return apiClient<NominationAwardReadiness>(`/admin/campaigns/${campaignId}/nomination-awards/readiness`);
  },

  async createAndLockNominationAwardBatch(campaignId: string): Promise<AwardBatch> {
    const batch = await apiClient<AwardBatch>(`/admin/campaigns/${campaignId}/nomination-awards/batches`, {
      method: "POST",
      body: JSON.stringify({}),
    });
    return normalizeAwardBatch(batch);
  },

  async getSelectionReadiness(campaignId: string): Promise<SelectionReadinessData> {
    return apiClient<SelectionReadinessData>(
      `/admin/campaigns/${campaignId}/awards/readiness`
    );
  },

  async getCandidatesAndRanking(
    campaignId: string,
    params?: { tieBreakRuleCode?: string; customSlots?: number }
  ): Promise<CandidatesAndRankingData> {
    const query = new URLSearchParams();
    if (params?.tieBreakRuleCode) query.set("tieBreakRuleCode", params.tieBreakRuleCode);
    if (params?.customSlots !== undefined && params?.customSlots !== null) {
      query.set("customSlots", String(params.customSlots));
    }
    const qs = query.toString();
    return apiClient<CandidatesAndRankingData>(
      `/admin/campaigns/${campaignId}/awards/candidates${qs ? `?${qs}` : ""}`
    );
  },

  async previewAwardBatch(
    campaignId: string,
    payload: { tieBreakRuleCode?: string; customSlots?: number }
  ): Promise<CandidatesAndRankingData> {
    return apiClient<CandidatesAndRankingData>(
      `/admin/campaigns/${campaignId}/awards/preview`,
      {
        method: "POST",
        body: JSON.stringify(payload),
      }
    );
  },

  async adjustCandidateSelection(
    campaignId: string,
    payload: {
      applicationId: string;
      action: SelectionAdjustmentAction;
      reasonCode?: string | null;
      reasonText?: string;
      tieBreakRuleCode?: string;
    }
  ): Promise<{
    message: string;
    adjustedCandidate?: RankedCandidate;
    recommendedReplacement?: RecommendedReplacementCandidate | null;
    rankingData: CandidatesAndRankingData;
  }> {
    return apiClient(`/admin/campaigns/${campaignId}/awards/adjust-selection`, {
      method: "POST",
      body: JSON.stringify(payload),
    });
  },

  async getStudentScholarshipHistory(
    campaignId: string,
    studentId: string
  ): Promise<
    { student: { id: string; fullName: string; email: string } } & StudentScholarshipHistorySummary
  > {
    return apiClient(`/admin/campaigns/${campaignId}/awards/students/${studentId}/history`);
  },

  async createAndLockAwardBatch(
    campaignId: string,
    payload: {
      batchName?: string;
      tieBreakRuleCode?: string;
      customSlots?: number;
      notes?: string;
      idempotencyKey?: string;
    }
  ): Promise<AwardBatch> {
    const batch = await apiClient<AwardBatch>(
      `/admin/campaigns/${campaignId}/awards/batches`,
      {
        method: "POST",
        body: JSON.stringify(payload),
      }
    );
    return normalizeAwardBatch(batch);
  },

  async listCampaignAwardBatches(campaignId: string): Promise<AwardBatch[]> {
    const batches = await apiClient<AwardBatch[]>(
      `/admin/campaigns/${campaignId}/awards/batches`
    );
    return Array.isArray(batches) ? batches.map(normalizeAwardBatch) : [];
  },

  async getAwardBatchDetail(batchId: string): Promise<{ batch: AwardBatch; items: AwardBatchItem[] }> {
    const res = await apiClient<{ batch: AwardBatch; items: AwardBatchItem[] }>(
      `/admin/scholarship-award-batches/${batchId}`
    );
    return {
      ...res,
      batch: normalizeAwardBatch(res.batch),
      items: Array.isArray(res.items)
        ? res.items.map((item) => ({
            ...item,
            awardAmount: parseDecimalNumber(item.awardAmount),
          }))
        : [],
    };
  },

  async scheduleDisbursement(
    batchId: string,
    payload: { disbursementScheduledAt: string; notes?: string }
  ): Promise<AwardBatch> {
    const batch = await apiClient<AwardBatch>(
      `/admin/scholarship-award-batches/${batchId}/schedule`,
      {
        method: "POST",
        body: JSON.stringify(payload),
      }
    );
    return normalizeAwardBatch(batch);
  },

  async executeBulkDisbursement(
    batchId: string,
    payload: { isConfirmed: boolean }
  ): Promise<{
    batchId: string;
    status: string;
    totalTarget: number;
    successCount: number;
    failedCount: number;
    totalDisbursedAmount: number;
    itemResults: any[];
  }> {
    return apiClient(`/admin/scholarship-award-batches/${batchId}/execute`, {
      method: "POST",
      body: JSON.stringify(payload),
    });
  },

  async unlockOrCancelAwardBatch(
    batchId: string,
    payload: { reason: string }
  ): Promise<{ success: boolean; batchId: string; status: string; message: string }> {
    return apiClient(`/admin/scholarship-award-batches/${batchId}/unlock`, {
      method: "POST",
      body: JSON.stringify(payload),
    });
  },

  async retryFailedDisbursement(batchId: string): Promise<any> {
    return apiClient(`/admin/scholarship-award-batches/${batchId}/retry`, {
      method: "POST",
      body: JSON.stringify({ isConfirmed: true }),
    });
  },
};
