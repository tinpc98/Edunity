import { apiClient } from "../api/apiClient";
import type {
  VerificationReviewItem,
  VerificationReportRevisionItem,
  VerificationBatchData,
  VerificationBatchSummary,
  VerificationBatchItemData,
  CampaignVerificationResultsData,
} from "../types/dossierVerification";

export const verificationReviewKeys = {
  all: ["verificationReview"] as const,
  reviews: (params?: Record<string, any>) => ["verificationReview", "list", params] as const,
  reviewDetail: (reportId: string) => ["verificationReview", "detail", reportId] as const,
  revisions: (reportId: string) => ["verificationReview", "revisions", reportId] as const,
  batchSummary: (campaignId: string) => ["verificationReview", "batchSummary", campaignId] as const,
  batchPreview: (campaignId: string) => ["verificationReview", "batchPreview", campaignId] as const,
  batches: (params?: Record<string, any>) => ["verificationReview", "batches", params] as const,
  batchDetail: (batchId: string) => ["verificationReview", "batchDetail", batchId] as const,
  campaignResults: (campaignId: string, params?: Record<string, any>) =>
    ["verificationReview", "campaignResults", campaignId, params] as const,
  readiness: (campaignId: string) => ["verificationReview", "readiness", campaignId] as const,
};

const buildQueryString = (params?: Record<string, any>): string => {
  if (!params) return "";
  const search = new URLSearchParams();
  for (const [key, val] of Object.entries(params)) {
    if (val !== undefined && val !== null && val !== "" && val !== "undefined" && val !== "null") {
      search.set(key, String(val));
    }
  }
  return search.toString();
};

export const verificationReviewService = {
  // ======================== MANAGER REVIEW APIS ========================
  async getReviews(params?: Record<string, any>): Promise<{
    total: number;
    page: number;
    limit: number;
    totalPages: number;
    items: any[];
  }> {
    const qs = buildQueryString(params);
    return apiClient(`/verifier/reviews${qs ? `?${qs}` : ""}`);
  },

  async getReviewDetail(reportId: string): Promise<{
    report: any;
    reviews: VerificationReviewItem[];
    revisions: VerificationReportRevisionItem[];
    application: any;
    campaign: any;
    assignment: any;
    organization: any;
  }> {
    return apiClient(`/verifier/reviews/${reportId}`);
  },

  async getRevisions(reportId: string): Promise<VerificationReportRevisionItem[]> {
    return apiClient(`/verifier/reviews/${reportId}/revisions`);
  },

  async requestRevision(
    reportId: string,
    data: {
      requestedRevisionFields?: string[];
      findings?: string;
      reviewNote?: string;
      deadlineAt?: string;
      expectedRevisionNumber?: number;
    }
  ): Promise<any> {
    return apiClient(`/verifier/reviews/${reportId}/request-revision`, {
      method: "POST",
      body: JSON.stringify(data),
    });
  },

  async approveReport(
    reportId: string,
    data: {
      findings?: string;
      reviewNote?: string;
      reviewChecklist?: any;
      expectedRevisionNumber?: number;
    }
  ): Promise<any> {
    return apiClient(`/verifier/reviews/${reportId}/approve`, {
      method: "POST",
      body: JSON.stringify(data),
    });
  },

  // ======================== BATCH APIS ========================
  async getBatchSummary(campaignId: string): Promise<VerificationBatchSummary> {
    return apiClient<VerificationBatchSummary>(
      `/verifier/campaigns/${campaignId}/batch-summary`
    );
  },

  async previewBatch(campaignId: string): Promise<{
    campaign: any;
    counts: any;
    items: VerificationBatchItemData[];
    validationIssues: any[];
    canFinalize: boolean;
  }> {
    return apiClient(`/verifier/campaigns/${campaignId}/batches/preview`, {
      method: "POST",
    });
  },

  async createAndLockBatch(
    campaignId: string,
    data: { submissionNote?: string; idempotencyKey?: string; readyOnly?: boolean; reportIds?: string[] }
  ): Promise<VerificationBatchData> {
    return apiClient<VerificationBatchData>(
      `/verifier/campaigns/${campaignId}/batches`,
      {
        method: "POST",
        body: JSON.stringify(data),
      }
    );
  },

  async submitBatch(
    batchId: string,
    data: { isConfirmed: boolean; submissionNote?: string }
  ): Promise<any> {
    return apiClient(`/verifier/batches/${batchId}/submit`, {
      method: "POST",
      body: JSON.stringify(data),
    });
  },

  async getBatches(params?: Record<string, any>): Promise<{
    total: number;
    page: number;
    limit: number;
    totalPages: number;
    items: VerificationBatchData[];
  }> {
    const qs = buildQueryString(params);
    return apiClient(`/verifier/batches${qs ? `?${qs}` : ""}`);
  },

  async getBatchDetail(batchId: string): Promise<{
    batch: VerificationBatchData;
    items: VerificationBatchItemData[];
  }> {
    return apiClient(`/verifier/batches/${batchId}`);
  },

  // ======================== ADMIN APIS ========================
  async getAdminCampaignBatches(
    campaignId: string,
    params?: Record<string, any>
  ): Promise<{
    total: number;
    page: number;
    limit: number;
    totalPages: number;
    items: VerificationBatchData[];
  }> {
    const qs = buildQueryString(params);
    return apiClient(`/admin/campaigns/${campaignId}/verification-batches${qs ? `?${qs}` : ""}`);
  },

  async getAdminBatchDetail(batchId: string): Promise<{
    batch: VerificationBatchData;
    items: VerificationBatchItemData[];
  }> {
    return apiClient(`/admin/verification-batches/${batchId}`);
  },

  async getCampaignVerificationResults(
    campaignId: string,
    params?: Record<string, any>
  ): Promise<CampaignVerificationResultsData> {
    const qs = buildQueryString(params);
    return apiClient<CampaignVerificationResultsData>(
      `/admin/campaigns/${campaignId}/verification-results${qs ? `?${qs}` : ""}`
    );
  },

  async acceptBatchItem(itemId: string): Promise<any> {
    return apiClient(`/admin/verification-batch-items/${itemId}/accept`, {
      method: "POST",
    });
  },

  async requestRevisionItem(
    itemId: string,
    data: { reason: string; requestedRevisionFields?: string[]; deadlineAt?: string }
  ): Promise<any> {
    return apiClient(`/admin/verification-batch-items/${itemId}/request-revision`, {
      method: "POST",
      body: JSON.stringify(data),
    });
  },

  async bulkAcceptBatch(batchId: string, data?: { itemIds?: string[] }): Promise<any> {
    return apiClient(`/admin/verification-batches/${batchId}/bulk-accept`, {
      method: "POST",
      body: JSON.stringify(data || {}),
    });
  },

  async reopenVerificationResult(reportId: string, data: { reason: string }): Promise<any> {
    return apiClient(`/admin/verification-results/${reportId}/reopen`, {
      method: "POST",
      body: JSON.stringify(data),
    });
  },

  async getVerificationReadiness(campaignId: string): Promise<any> {
    return apiClient(`/admin/campaigns/${campaignId}/verification-readiness`);
  },
};
