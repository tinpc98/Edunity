import { apiClient } from "../api/apiClient";
import type {
  CreateContributionPayload,
  CreateContributionResponse,
  SponsorContributionsResponse,
  CampaignImpactResponse,
} from "../types/campaign";
import {
  adaptContributions,
  adaptCampaignImpact,
} from "../api/campaignAdapters";

export const sponsorContributionKeys = {
  all: ["sponsor-contributions"] as const,
  myList: (params?: { status?: string; campaignId?: string; page?: number; pageSize?: number }) =>
    ["sponsor-contributions", "myList", params] as const,
  impact: (campaignId: string) => ["sponsor-contributions", "impact", campaignId] as const,
  publicFeed: (campaignId: string, params?: { page?: number; pageSize?: number; search?: string }) =>
    ["public-donations", "feed", campaignId, params] as const,
  adminAll: (params?: any) => ["admin-contributions", "all", params] as const,
};

export const contributionKeys = sponsorContributionKeys;

function parseDecimal(val: any): number {
  if (typeof val === "number") return val;
  if (typeof val === "string") return parseFloat(val) || 0;
  if (val && typeof val === "object" && val.$numberDecimal) {
    return parseFloat(val.$numberDecimal) || 0;
  }
  return 0;
}

export const sponsorContributionService = {
  /**
   * Public: Create a contribution intent via Unified Payment Engine (DONATION channel).
   * Works for Guests and logged-in users alike, without requiring role SPONSOR.
   * POST /api/public/campaigns/:id/contributions
   */
  async createContribution(
    campaignId: string,
    payload: CreateContributionPayload
  ): Promise<CreateContributionResponse> {
    const raw = await apiClient<any>(`/public/campaigns/${campaignId}/contributions`, {
      method: "POST",
      body: JSON.stringify({
        amount: payload.amount,
        isAnonymous: Boolean(payload.isAnonymous),
        displayName: payload.displayName || payload.donorDisplayName || undefined,
        message: payload.message || payload.donorMessage || undefined,
        allowBankNameDisplay: Boolean(payload.allowBankNameDisplay),
        idempotencyKey: payload.idempotencyKey || undefined,
      }),
    });

    const contributionId = String(raw.contributionId || raw.paymentId || raw._id || "");
    const paymentId = String(raw.paymentId || contributionId);

    return {
      paymentId,
      contributionId,
      campaignId: String(raw.campaignId || campaignId),
      campaignTitle: raw.campaignTitle || null,
      campaignStatus: raw.campaignStatus || null,
      purpose: "DONATION",
      channelKey: "DONATION",
      provider: raw.provider || (raw.gateway === "PAYOS" ? "PAYOS" : "SANDBOX"),
      amount: parseDecimal(raw.amount),
      currency: raw.currency || "VND",
      contributionStatus: raw.contributionStatus || "PENDING",
      paymentStatus: raw.paymentStatus || raw.contributionStatus || "PENDING",
      gateway: raw.gateway || "SANDBOX",
      gatewayReference: raw.gatewayReference || raw.paymentReference || "",
      orderCode: typeof raw.orderCode === "number" ? raw.orderCode : null,
      paymentLinkId: raw.paymentLinkId || null,
      qrCode: raw.qrCode || null,
      checkoutUrl: raw.checkoutUrl || null,
      expiredAt: raw.expiredAt || null,
      remainingSeconds:
        typeof raw.remainingSeconds === "number" ? Math.max(0, raw.remainingSeconds) : 900,
      isAnonymous: Boolean(raw.isAnonymous),
      donorDisplayName: raw.donorDisplayName || (raw.isAnonymous ? "Nhà tài trợ ẩn danh" : null),
      donorMessage: raw.donorMessage || null,
      publicReceiptId: raw.publicReceiptId || null,
      receiptToken: raw.receiptToken || null,
    };
  },

  /**
   * Public: Get public donation feed (completed contributions only, safe fields).
   * GET /api/public/campaigns/:id/contributions
   */
  async getPublicDonationFeed(
    campaignId: string,
    params?: { page?: number; pageSize?: number; search?: string }
  ): Promise<{
    items: Array<{
      id: string;
      amount: number;
      contributedAt: string;
      isAnonymous: boolean;
      donorDisplayName: string;
      donorMessage?: string | null;
    }>;
    total: number;
    page: number;
    pageSize: number;
    totalPages: number;
  }> {
    const query = new URLSearchParams();
    if (params?.page) query.set("page", String(params.page));
    if (params?.pageSize) query.set("pageSize", String(params.pageSize));
    if (params?.search?.trim()) query.set("search", params.search.trim());
    const qs = query.toString();
    const raw = await apiClient<any>(`/public/campaigns/${campaignId}/contributions${qs ? `?${qs}` : ""}`);
    return {
      items: (raw.items || []).map((it: any) => ({
        id: String(it.id || it._id),
        amount: parseDecimal(it.amount),
        contributedAt: it.contributedAt,
        isAnonymous: Boolean(it.isAnonymous),
        donorDisplayName: it.donorDisplayName || "Nhà tài trợ ẩn danh",
        donorMessage: it.donorMessage || null,
      })),
      total: raw.total || 0,
      page: raw.page || 1,
      pageSize: raw.pageSize || 20,
      totalPages: raw.totalPages || 0,
    };
  },

  /**
   * Public: Query contribution payment status via secure receipt access token.
   * POST /api/public/contributions/status
   */
  async getPublicContributionStatus(params: {
    publicReceiptId: string;
    receiptToken: string;
  }): Promise<{
    publicReceiptId: string;
    contributionId: string;
    campaignId: string | null;
    campaignTitle: string | null;
    amount: number;
    contributionStatus: string;
    isCompleted: boolean;
    donorDisplayName: string;
    contributedAt: string;
    orderCode: number | null;
  }> {
    const raw = await apiClient<any>("/public/contributions/status", {
      method: "POST",
      body: JSON.stringify(params),
    });
    return {
      publicReceiptId: raw.publicReceiptId,
      contributionId: raw.contributionId,
      campaignId: raw.campaignId || null,
      campaignTitle: raw.campaignTitle || null,
      amount: parseDecimal(raw.amount),
      contributionStatus: raw.contributionStatus,
      isCompleted: Boolean(raw.isCompleted),
      donorDisplayName: raw.donorDisplayName,
      contributedAt: raw.contributedAt,
      orderCode: raw.orderCode || null,
    };
  },

  /**
   * Public: Fetch full printable contribution receipt via secure token.
   * POST /api/public/contributions/receipt
   */
  async getPublicContributionReceipt(params: {
    publicReceiptId: string;
    receiptToken: string;
  }): Promise<{
    publicReceiptId: string;
    contributionId: string;
    campaignId: string;
    campaignTitle: string;
    amount: number;
    contributionStatus: string;
    donorDisplayName: string;
    donorMessage?: string | null;
    contributedAt: string;
    paymentReference?: string;
    organizationName?: string;
    thankYouMessage?: string;
  }> {
    const raw = await apiClient<any>("/public/contributions/receipt", {
      method: "POST",
      body: JSON.stringify(params),
    });
    return {
      publicReceiptId: raw.publicReceiptId,
      contributionId: raw.contributionId,
      campaignId: raw.campaignId,
      campaignTitle: raw.campaignTitle,
      amount: parseDecimal(raw.amount),
      contributionStatus: raw.contributionStatus,
      donorDisplayName: raw.donorDisplayName,
      donorMessage: raw.donorMessage || null,
      contributedAt: raw.contributedAt,
      paymentReference: raw.paymentReference,
      organizationName: raw.organizationName,
      thankYouMessage: raw.thankYouMessage,
    };
  },

  /**
   * Admin: List all contributions across campaigns.
   * GET /api/admin/contributions
   */
  async adminListAllContributions(params?: {
    campaignId?: string;
    status?: string;
    source?: string;
    search?: string;
    page?: number;
    pageSize?: number;
  }): Promise<{
    items: any[];
    total: number;
    page: number;
    pageSize: number;
    totalPages: number;
  }> {
    const query = new URLSearchParams();
    if (params?.campaignId) query.set("campaignId", params.campaignId);
    if (params?.status) query.set("status", params.status);
    if (params?.source) query.set("source", params.source);
    if (params?.search) query.set("search", params.search);
    if (params?.page) query.set("page", String(params.page));
    if (params?.pageSize) query.set("pageSize", String(params.pageSize));
    const qs = query.toString();
    const raw = await apiClient<any>(`/admin/contributions${qs ? `?${qs}` : ""}`);
    return {
      items: raw.items || [],
      total: raw.total || 0,
      page: raw.page || 1,
      pageSize: raw.pageSize || 20,
      totalPages: raw.totalPages || 0,
    };
  },

  /**
   * Admin: Moderate contribution message or force anonymous.
   * PATCH /api/admin/contributions/:id/moderate
   */
  async adminModerateContribution(
    id: string,
    body: { isModerated?: boolean; moderationReason?: string; forceAnonymous?: boolean }
  ): Promise<any> {
    return apiClient<any>(`/admin/contributions/${id}/moderate`, {
      method: "PATCH",
      body: JSON.stringify(body),
    });
  },

  /**
   * Admin: Sync contribution status with PayOS provider.
   * POST /api/admin/contributions/:id/sync
   */
  async adminSyncContribution(id: string): Promise<any> {
    return apiClient<any>(`/admin/contributions/${id}/sync`, {
      method: "POST",
    });
  },

  /**
   * Sponsor: List own contributions with optional status/campaign filter and totalContributed summary.
   * GET /api/sponsor/contributions
   */
  async getMyContributions(params?: {
    status?: string;
    campaignId?: string;
    page?: number;
    pageSize?: number;
  }): Promise<SponsorContributionsResponse> {
    const query = new URLSearchParams();
    if (params?.status) query.set("status", params.status);
    if (params?.campaignId) query.set("campaignId", params.campaignId);
    if (params?.page) query.set("page", String(params.page));
    if (params?.pageSize) query.set("pageSize", String(params.pageSize));

    const qs = query.toString();
    const raw = await apiClient<any>(`/sponsor/contributions${qs ? `?${qs}` : ""}`);

    return {
      items: adaptContributions(raw.items || []),
      total: raw.total || 0,
      page: raw.page || 1,
      pageSize: raw.pageSize || 20,
      totalPages: raw.totalPages || 0,
      totalContributed: parseDecimal(raw.totalContributed),
    };
  },

  /**
   * Sponsor: Get aggregated impact report for a campaign the sponsor has contributed to (FR-SPO-07..10).
   * GET /api/sponsor/campaigns/:id/impact
   */
  async getCampaignImpact(campaignId: string): Promise<CampaignImpactResponse> {
    const raw = await apiClient<any>(`/sponsor/campaigns/${campaignId}/impact`);
    return adaptCampaignImpact(raw);
  },

  /**
   * Simulate Sandbox Webhook for DONATION in DEV/TEST only.
   */
  async triggerSandboxWebhook(
    gatewayReference: string,
    status: "SUCCESS" | "FAILED"
  ): Promise<{ contributionStatus?: string; result?: string }> {
    return apiClient<{ contributionStatus?: string; result?: string }>(
      "/payments/sandbox/webhook",
      {
        method: "POST",
        body: JSON.stringify({ gatewayReference, status }),
      }
    );
  },
};
