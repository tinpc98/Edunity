import { apiClient } from "../api/apiClient";
import type {
  Payment,
  ApiPayment,
  Transaction,
  ApiTransaction,
  TeacherEarningsResponse,
  FinanceOverviewData,
  FinanceOverviewParams,
  BankTransferEventItem,
  PaymentReconciliationItem,
  PayoutStatus,
  TeacherSettlementSummaryResponse,
} from "../types/payment";
import {
  adaptPayments,
  adaptTransactions,
  adaptTeacherEarnings,
} from "../api/paymentAdapters";

export type { PayoutStatus };

export interface Payout {
  id: string;
  teacherId: string;
  teacherName?: string | null;
  teacherEmail?: string | null;
  amount: string;
  status: PayoutStatus;
  bankAccountSnapshot: { bankName: string; accountNumber: string; accountHolderName: string };
  requestedAt: string;
  approvedAt?: string | null;
  scheduledAt?: string | null;
  processedAt?: string | null;
  processedByName?: string | null;
  reviewNote?: string | null;
  bankTransferProof?: {
    bankReference?: string | null;
    referenceNumber?: string | null;
    proofDocumentKey?: string | null;
    transferProofImage?: string | null;
    paidAt?: string | null;
    transferredAt?: string | null;
    executedBy?: any;
    note?: string | null;
  };
  attachedEarningsCount?: number;
  demoBypassActive?: boolean;
  isTestData?: boolean;
  testDataTag?: string;
}

/** Bank details are never sent: the payout goes to the teacher's verified bank account (BAO-09). */
export interface PayoutRequestPayload {
  amount?: number;
}

export interface TransactionFilterParams {
  page?: number;
  limit?: number;
  type?: string;
  transactionType?: string;
  status?: string;
  startDate?: string;
  endDate?: string;
  orderCode?: string;
}

export interface BankEventFilterParams {
  page?: number;
  limit?: number;
  channelKey?: string;
  status?: string;
  businessStatus?: string;
  eventStatus?: string;
  dispatchStatus?: string;
  provider?: string;
  isExhausted?: boolean | string;
  orderCode?: string;
  providerReference?: string;
  startDate?: string;
  endDate?: string;
}

export interface ReconciliationFilterParams {
  page?: number;
  limit?: number;
  status?: string;
  tab?: string;
  reason?: string;
  channelKey?: string;
  purpose?: string;
  orderCode?: string;
  assignedTo?: string;
  startDate?: string;
  endDate?: string;
}

export const financeKeys = {
  all: ["finance"] as const,
  overview: (params?: FinanceOverviewParams) => ["finance", "overview", params] as const,
  teacherPayouts: () => ["finance", "teacherPayouts"] as const,
  teacherSettlements: () => ["finance", "teacherSettlements"] as const,
  adminPayouts: (page = 1, status?: string, search?: string) => ["finance", "adminPayouts", page, status, search] as const,
  adminPayoutDetail: (id: string) => ["finance", "adminPayoutDetail", id] as const,
  teacherEarnings: () => ["finance", "teacherEarnings"] as const,
  adminPayments: (page = 1, limit = 20, status?: string, search?: string) =>
    ["finance", "adminPayments", page, limit, status, search] as const,
  adminTransactions: (params?: TransactionFilterParams) =>
    ["finance", "adminTransactions", params] as const,
  adminBankEvents: (params?: BankEventFilterParams) =>
    ["finance", "adminBankEvents", params] as const,
  adminBankEventDetail: (id: string) => ["finance", "adminBankEventDetail", id] as const,
  adminReconciliations: (params?: ReconciliationFilterParams) =>
    ["finance", "adminReconciliations", params] as const,
  adminReconciliationDetail: (id: string) => ["finance", "adminReconciliationDetail", id] as const,
};

export const financeService = {
  /** Admin: Financial Dashboard Overview */
  async getFinanceOverview(params?: FinanceOverviewParams): Promise<FinanceOverviewData> {
    const query = new URLSearchParams();
    if (params?.period) query.set("period", params.period);
    if (params?.from) query.set("from", params.from);
    if (params?.to) query.set("to", params.to);
    const queryString = query.toString() ? `?${query.toString()}` : "";
    return apiClient<FinanceOverviewData>(`/admin/overview${queryString}`);
  },

  /** Teacher: payout requests. GET /api/teacher/payouts */
  async getMyPayouts(): Promise<Payout[]> {
    const raw = await apiClient<any>(`/teacher/payouts`);
    if (Array.isArray(raw)) return raw;
    if (raw && typeof raw === "object" && Array.isArray(raw.items)) return raw.items;
    return [];
  },

  /** Teacher: settlements & withdrawal window. GET /api/teacher/settlements */
  async getTeacherSettlements(): Promise<TeacherSettlementSummaryResponse> {
    return apiClient<TeacherSettlementSummaryResponse>(`/teacher/settlements`);
  },

  /** Teacher/Admin: get payout details. GET /api/teacher/payouts/:id */
  async getPayoutDetails(id: string): Promise<Payout> {
    return apiClient<Payout>(`/teacher/payouts/${id}`);
  },

  /** Teacher: request a payout. POST /api/teacher/payouts */
  async requestPayout(payload: PayoutRequestPayload): Promise<Payout> {
    return apiClient<Payout>(`/teacher/payouts`, { method: "POST", body: JSON.stringify(payload) });
  },

  /** Admin: payout queue. GET /api/admin/payouts */
  async getAdminPayouts(
    page = 1,
    status?: string,
    search?: string
  ): Promise<{ items: Payout[]; total: number; page: number; totalPages: number }> {
    const query = new URLSearchParams({ page: String(page), pageSize: "20" });
    if (status && status !== "ALL") query.set("status", status);
    if (search && search.trim()) query.set("search", search.trim());
    return apiClient(`/admin/payouts?${query.toString()}`);
  },

  /** Admin: approve payout & schedule Friday payout. POST /api/admin/payouts/:id/approve */
  async approvePayout(id: string, note?: string): Promise<Payout> {
    return apiClient<Payout>(`/admin/payouts/${id}/approve`, { method: "POST", body: JSON.stringify({ note }) });
  },

  /** Admin: upload private payout transfer proof image (JPG/PNG/WebP, max 10MB). */
  async uploadPayoutProof(file: File): Promise<{ storageKey: string; mimeType: string; size: number; originalName: string }> {
    const fd = new FormData();
    fd.append("file", file);
    fd.append("purpose", "PAYOUT_PROOF");
    return apiClient("/uploads/private", { method: "POST", body: fd });
  },

  /** Get short-lived signed URL for an authorized private file (Admin or payout owner Teacher). */
  async getSignedFileUrl(storageKey: string): Promise<{ url: string; expiresInSeconds: number }> {
    return apiClient("/files/signed-url", {
      method: "POST",
      body: JSON.stringify({ storageKey }),
    });
  },

  /** Admin: bank transfer done with proof. POST /api/admin/payouts/:id/complete */
  async completePayout(
    id: string,
    payload: { bankReference?: string; proofDocumentKey?: string; transferProofImage?: string; note?: string } | string = {}
  ): Promise<Payout> {
    const body = typeof payload === "string" ? { note: payload } : payload;
    return apiClient<Payout>(`/admin/payouts/${id}/complete`, { method: "POST", body: JSON.stringify(body) });
  },

  /** Admin: reject (earnings are released for a new request). POST /api/admin/payouts/:id/reject */
  async rejectPayout(id: string, note: string): Promise<Payout> {
    return apiClient<Payout>(`/admin/payouts/${id}/reject`, { method: "POST", body: JSON.stringify({ note }) });
  },

  /** Admin: manual trigger settlement evaluation. POST /api/finance/admin/settlements/evaluate */
  async evaluateSettlements(): Promise<{ evaluatedCount: number; availableCount: number; failedCount: number }> {
    const result = await apiClient<{ eligible?: boolean; status?: string; error?: string }[]>(
      "/finance/admin/settlements/evaluate", { method: "POST" }
    );
    return {
      evaluatedCount: result.length,
      availableCount: result.filter((item) => item.eligible && item.status === "AVAILABLE").length,
      failedCount: result.filter((item) => item.error).length,
    };
  },

  /** Teacher: Get teacher's earnings breakdown. GET /api/teacher/earnings */
  async getTeacherEarnings(): Promise<TeacherEarningsResponse> {
    const data = await apiClient<any>(`/teacher/earnings`);
    return adaptTeacherEarnings(data);
  },

  /** Admin: List all payments. GET /api/admin/payments */
  async getAdminPayments(
    page = 1,
    limit = 20,
    status?: string,
    search?: string
  ): Promise<{ items: Payment[]; total: number; page: number; limit: number; totalPages: number }> {
    const query = new URLSearchParams({
      page: String(page),
      limit: String(limit),
    });
    if (status && status !== "ALL") {
      query.set("status", status);
    }
    if (search && search.trim()) {
      query.set("search", search.trim());
    }

    const data = await apiClient<{
      items: ApiPayment[];
      total: number;
      page: number;
      limit: number;
      totalPages: number;
    }>(`/admin/payments?${query.toString()}`);

    return {
      items: adaptPayments(data.items || []),
      total: data.total || 0,
      page: data.page || page,
      limit: data.limit || limit,
      totalPages: data.totalPages || 1,
    };
  },

  /**
   * Admin: List all ledger transactions with advanced filters.
   * GET /api/admin/transactions
   */
  async getAdminTransactions(
    paramsOrPage: TransactionFilterParams | number = 1,
    limit = 20,
    type?: string,
    status?: string
  ): Promise<{
    items: Transaction[];
    total: number;
    page: number;
    limit: number;
    totalPages: number;
    summary?: any;
  }> {
    const query = new URLSearchParams();

    if (typeof paramsOrPage === "object" && paramsOrPage !== null) {
      if (paramsOrPage.page) query.set("page", String(paramsOrPage.page));
      if (paramsOrPage.limit) query.set("limit", String(paramsOrPage.limit));
      const t = paramsOrPage.transactionType || paramsOrPage.type;
      if (t && t !== "ALL") query.set("type", t);
      if (paramsOrPage.status && paramsOrPage.status !== "ALL") query.set("status", paramsOrPage.status);
      if (paramsOrPage.startDate) query.set("startDate", paramsOrPage.startDate);
      if (paramsOrPage.endDate) query.set("endDate", paramsOrPage.endDate);
      if (paramsOrPage.orderCode) query.set("orderCode", paramsOrPage.orderCode);
    } else {
      query.set("page", String(paramsOrPage));
      query.set("limit", String(limit));
      if (type && type !== "ALL") query.set("type", type);
      if (status && status !== "ALL") query.set("status", status);
    }

    const data = await apiClient<{
      items: ApiTransaction[];
      total: number;
      page: number;
      limit: number;
      totalPages: number;
      summary?: any;
    }>(`/admin/transactions?${query.toString()}`);

    return {
      items: adaptTransactions(data.items || []),
      total: data.total || 0,
      page: data.page || 1,
      limit: data.limit || limit,
      totalPages: data.totalPages || 1,
      summary: data.summary,
    };
  },

  /**
   * Admin: List BankTransferEvents (Gateway Webhooks & Outbox monitoring).
   * GET /api/admin/bank-events
   */
  async getAdminBankEvents(
    params: BankEventFilterParams = {}
  ): Promise<{
    items: BankTransferEventItem[];
    total: number;
    page: number;
    limit: number;
    totalPages: number;
  }> {
    const query = new URLSearchParams();
    if (params.page) query.set("page", String(params.page));
    if (params.limit) query.set("limit", String(params.limit));
    if (params.channelKey && params.channelKey !== "ALL") query.set("channelKey", params.channelKey);
    if (params.status && params.status !== "ALL") query.set("status", params.status);
    if (params.businessStatus && params.businessStatus !== "ALL") query.set("businessStatus", params.businessStatus);
    if (params.eventStatus && params.eventStatus !== "ALL") query.set("eventStatus", params.eventStatus);
    if (params.dispatchStatus && params.dispatchStatus !== "ALL") query.set("dispatchStatus", params.dispatchStatus);
    if (params.provider && params.provider !== "ALL") query.set("provider", params.provider);
    if (params.isExhausted) query.set("isExhausted", "true");
    if (params.orderCode) query.set("orderCode", params.orderCode);
    if (params.providerReference) query.set("providerReference", params.providerReference);
    if (params.startDate) query.set("startDate", params.startDate);
    if (params.endDate) query.set("endDate", params.endDate);

    return apiClient(`/admin/bank-events?${query.toString()}`);
  },

  /** Admin: Get BankTransferEvent details. GET /api/admin/bank-events/:id */
  async getAdminBankEventById(id: string): Promise<BankTransferEventItem> {
    return apiClient<BankTransferEventItem>(`/admin/bank-events/${id}`);
  },

  /**
   * Admin: List PaymentReconciliations.
   * GET /api/admin/reconciliations
   */
  async getAdminReconciliations(
    params: ReconciliationFilterParams = {}
  ): Promise<{
    items: PaymentReconciliationItem[];
    total: number;
    page: number;
    limit: number;
    totalPages: number;
    tabCounts?: {
      needsReview: number;
      inReview: number;
      resolved: number;
      all: number;
    };
  }> {
    const query = new URLSearchParams();
    if (params.page) query.set("page", String(params.page));
    if (params.limit) query.set("limit", String(params.limit));
    if (params.tab && params.tab !== "ALL") query.set("tab", params.tab);
    if (params.status && params.status !== "ALL") query.set("status", params.status);
    if (params.reason && params.reason !== "ALL") query.set("reason", params.reason);
    if (params.channelKey && params.channelKey !== "ALL") query.set("channelKey", params.channelKey);
    if (params.orderCode) query.set("orderCode", params.orderCode);
    if (params.assignedTo) query.set("assignedTo", params.assignedTo);
    if (params.startDate) query.set("startDate", params.startDate);
    if (params.endDate) query.set("endDate", params.endDate);

    return apiClient(`/admin/reconciliations?${query.toString()}`);
  },

  /** Admin: Get PaymentReconciliation details. GET /api/admin/reconciliations/:id */
  async getAdminReconciliationById(id: string): Promise<PaymentReconciliationItem> {
    return apiClient<PaymentReconciliationItem>(`/admin/reconciliations/${id}`);
  },

  /**
   * Admin: Assign reconciliation to admin.
   * PATCH /api/admin/reconciliations/:id/assign
   */
  async assignReconciliation(
    id: string,
    payload: { assignedTo?: string; note?: string }
  ): Promise<PaymentReconciliationItem> {
    return apiClient<PaymentReconciliationItem>(`/admin/reconciliations/${id}/assign`, {
      method: "PATCH",
      body: JSON.stringify(payload),
    });
  },

  /**
   * Admin: Add audit note to reconciliation.
   * POST /api/admin/reconciliations/:id/notes
   */
  async addReconciliationNote(
    id: string,
    payload: { note: string; action?: string }
  ): Promise<PaymentReconciliationItem> {
    return apiClient<PaymentReconciliationItem>(`/admin/reconciliations/${id}/notes`, {
      method: "POST",
      body: JSON.stringify(payload),
    });
  },

  /**
   * Admin: Complete reconciliation resolution workflow.
   * PATCH /api/admin/reconciliations/:id/resolve
   */
  async resolveReconciliation(
    id: string,
    payload: {
      outcome: "RESOLVED_APPROVED" | "RESOLVED_REFUNDED" | "RESOLVED_IGNORED";
      note: string;
      recipientUserId?: string;
      beneficiaryBankAccount?: {
        bankName: string;
        accountNumber: string;
        accountHolderName: string;
      };
    }
  ): Promise<PaymentReconciliationItem> {
    return apiClient<PaymentReconciliationItem>(`/admin/reconciliations/${id}/resolve`, {
      method: "PATCH",
      body: JSON.stringify(payload),
    });
  },

  /**
   * Admin: Verify payout bank proof (Four-Eyes Principle / Independent Verification).
   * POST /api/admin/payouts/:id/verify
   */
  async verifyPayoutProof(
    payoutId: string,
    payload: { bankReference?: string; enforceDifferentAdmin?: boolean } = {}
  ): Promise<{ success: boolean; data: Payout }> {
    return apiClient<{ success: boolean; data: Payout }>(`/admin/payouts/${payoutId}/verify`, {
      method: "POST",
      body: JSON.stringify(payload),
    });
  },

  // ==========================================
  // Safe Refund APIs (PR8)
  // ==========================================

  /** Admin: List refund cases with filtering and pagination. GET /api/admin/finance/refunds */
  async listRefundCases(params: Record<string, any> = {}): Promise<any> {
    const query = new URLSearchParams();
    if (params.page) query.set("page", String(params.page));
    if (params.limit) query.set("limit", String(params.limit));
    if (params.status && params.status !== "ALL") query.set("status", params.status);
    if (params.purpose && params.purpose !== "ALL") query.set("purpose", params.purpose);
    if (params.channelKey && params.channelKey !== "ALL") query.set("channelKey", params.channelKey);
    if (params.search) query.set("search", params.search);

    return apiClient(`/admin/finance/refunds?${query.toString()}`);
  },

  /** Admin: Get refund case detail. GET /api/admin/finance/refunds/:id */
  async getRefundCaseById(id: string): Promise<any> {
    return apiClient(`/admin/finance/refunds/${id}`);
  },

  /** Admin: Create refund case. POST /api/admin/finance/refunds */
  async createRefundCase(payload: any): Promise<any> {
    return apiClient(`/admin/finance/refunds`, {
      method: "POST",
      body: JSON.stringify(payload),
    });
  },

  /** Admin: Review refund case (IN_REVIEW). POST /api/admin/finance/refunds/:id/review */
  async reviewRefundCase(id: string, payload: { note?: string } = {}): Promise<any> {
    return apiClient(`/admin/finance/refunds/${id}/review`, {
      method: "POST",
      body: JSON.stringify(payload),
    });
  },

  /** Admin: Approve refund case. POST /api/admin/finance/refunds/:id/approve */
  async approveRefundCase(id: string, payload: {
    approvedAmount?: number;
    note?: string;
    beneficiaryBankAccount?: { bankName: string; accountNumber: string; accountHolderName: string };
    expectedBeneficiaryUpdatedAt?: string;
  } = {}): Promise<any> {
    return apiClient(`/admin/finance/refunds/${id}/approve`, {
      method: "POST",
      body: JSON.stringify(payload),
    });
  },

  async reconcileRefundSource(id: string) {
    return apiClient(`/admin/refunds/${id}/source-account`, { method: "POST" });
  },

  async refundTransferAction(id: string, action: "START" | "CONFIRMED_NOT_SENT" | "RETRY", note?: string, checkReference?: string, transferAttemptId?: string) {
    return apiClient(`/admin/refunds/${id}/transfer-action`, { method: "POST", body: JSON.stringify({ action, note, checkReference, transferAttemptId }) });
  },

  async uploadRefundProof(file: File) {
    const form = new FormData();
    form.append("purpose", "REFUND_PROOF");
    form.append("file", file);
    return apiClient<{ storageKey: string }>("/uploads/private", { method: "POST", body: form });
  },

  async getTeacherTuitionRefunds() {
    return apiClient<{ paid: number; refunded: number; pending: number; remaining: number }>("/teacher/tuition-refunds");
  },

  /** Admin: Reject refund case. POST /api/admin/finance/refunds/:id/reject */
  async rejectRefundCase(id: string, payload: { rejectionNote: string }): Promise<any> {
    return apiClient(`/admin/finance/refunds/${id}/reject`, {
      method: "POST",
      body: JSON.stringify(payload),
    });
  },

  /** Admin: Submit bank transfer evidence for refund. POST /api/admin/finance/refunds/:id/evidence */
  async submitRefundProof(id: string, payload: { bankReference: string; transferProofImage?: string; notes?: string;
    autoVerify?: boolean; transferAttemptId?: string }): Promise<any> {
    return apiClient(`/admin/finance/refunds/${id}/evidence`, {
      method: "POST",
      body: JSON.stringify(payload),
    });
  },

  /** Admin: Monitor V4 cancelled enrollments, 48h transfer choices, and refund links. GET /api/admin/enrollment-transfers */
  async listAdminEnrollmentTransfers(params: { page?: number; limit?: number; status?: string } = {}): Promise<any> {
    const query = new URLSearchParams();
    if (params.page) query.set("page", String(params.page));
    if (params.limit) query.set("limit", String(params.limit));
    if (params.status && params.status !== "ALL") query.set("status", params.status);
    return apiClient(`/admin/enrollment-transfers?${query.toString()}`);
  },

  /** Admin: Verify bank proof and complete refund. POST /api/admin/finance/refunds/:id/verify */
  async verifyAndCompleteRefund(id: string, payload: { bankReference?: string; enforceDifferentAdmin?: boolean } = {}): Promise<any> {
    return apiClient(`/admin/finance/refunds/${id}/verify`, {
      method: "POST",
      body: JSON.stringify(payload),
    });
  },
};
