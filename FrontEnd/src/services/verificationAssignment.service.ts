import { apiClient } from "../api/apiClient";
import type {
  AssignmentSummary,
  AssignmentGroup,
  AssignmentPartnerSuggestion,
  VerificationAssignmentItem,
  BulkAssignmentPreview,
  BulkAssignmentResult,
  VerifierSummary,
} from "../types/verificationAssignment";

export const assignmentKeys = {
  all: ["verificationAssignments"] as const,
  summary: (campaignId: string) => ["verificationAssignments", "summary", campaignId] as const,
  groups: (campaignId: string) => ["verificationAssignments", "groups", campaignId] as const,
  suggestions: (campaignId: string, params?: Record<string, unknown>) =>
    ["verificationAssignments", "suggestions", campaignId, params] as const,
  list: (campaignId: string, params?: Record<string, unknown>) =>
    ["verificationAssignments", "list", campaignId, params] as const,
  verifierSummary: () => ["verificationAssignments", "verifierSummary"] as const,
  verifierList: (params?: Record<string, unknown>) =>
    ["verificationAssignments", "verifierList", params] as const,
  verifierDetail: (assignmentId: string) =>
    ["verificationAssignments", "verifierDetail", assignmentId] as const,
};

export const verificationAssignmentService = {
  // ======================== ADMIN ENDPOINTS ========================
  async getAssignmentSummary(campaignId: string): Promise<AssignmentSummary> {
    return apiClient<AssignmentSummary>(`/admin/campaigns/${campaignId}/assignment-summary`);
  },

  async getAssignmentGroups(campaignId: string): Promise<{
    groups: AssignmentGroup[];
    unnormalizedGroup: AssignmentGroup | null;
    totalGroups: number;
  }> {
    return apiClient<{
      groups: AssignmentGroup[];
      unnormalizedGroup: AssignmentGroup | null;
      totalGroups: number;
    }>(`/admin/campaigns/${campaignId}/assignment-groups`);
  },

  async getAssignmentSuggestions(
    campaignId: string,
    params?: { applicationIds?: string[]; provinceCode?: string; wardCode?: string }
  ): Promise<{
    targetProvince?: string;
    targetWard?: string;
    targetSchoolName?: string | null;
    matches: AssignmentPartnerSuggestion[];
    ineligibleReasons?: {
      id: string;
      name: string;
      code: string;
      status: string;
      reasons: string[];
    }[];
    totalMatches: number;
    hasMatch: boolean;
  }> {
    const queryParts: string[] = [];
    if (params?.applicationIds?.length) {
      queryParts.push(`applicationIds=${encodeURIComponent(params.applicationIds.join(","))}`);
    }
    if (params?.provinceCode) queryParts.push(`provinceCode=${encodeURIComponent(params.provinceCode)}`);
    if (params?.wardCode) queryParts.push(`wardCode=${encodeURIComponent(params.wardCode)}`);

    const queryString = queryParts.length ? `?${queryParts.join("&")}` : "";
    return apiClient<{
      targetProvince?: string;
      targetWard?: string;
      targetSchoolName?: string | null;
      matches: AssignmentPartnerSuggestion[];
      ineligibleReasons?: {
        id: string;
        name: string;
        code: string;
        status: string;
        reasons: string[];
      }[];
      totalMatches: number;
      hasMatch: boolean;
    }>(`/admin/campaigns/${campaignId}/assignment-suggestions${queryString}`);
  },

  async listAssignments(
    campaignId: string,
    params?: { organizationId?: string; status?: string; isCurrent?: boolean; page?: number; limit?: number }
  ): Promise<{
    items: VerificationAssignmentItem[];
    total: number;
    page: number;
    pageSize: number;
  }> {
    const query = new URLSearchParams();
    if (params?.organizationId) query.set("organizationId", params.organizationId);
    if (params?.status) query.set("status", params.status);
    if (params?.isCurrent !== undefined) query.set("isCurrent", String(params.isCurrent));
    if (params?.page) query.set("page", String(params.page));
    if (params?.limit) query.set("limit", String(params.limit));
    const qs = query.toString() ? `?${query.toString()}` : "";
    return apiClient<{
      items: VerificationAssignmentItem[];
      total: number;
      page: number;
      pageSize: number;
    }>(`/admin/campaigns/${campaignId}/assignments${qs}`);
  },

  async previewBulkAssignment(
    campaignId: string,
    payload: { applicationIds: string[]; organizationId: string; deadlineAt?: string }
  ): Promise<BulkAssignmentPreview> {
    return apiClient<BulkAssignmentPreview>(
      `/admin/campaigns/${campaignId}/assignments/preview`,
      {
        method: "POST",
        body: JSON.stringify(payload),
      }
    );
  },

  async executeBulkAssignment(
    campaignId: string,
    payload: {
      applicationIds: string[];
      organizationId: string;
      deadlineAt?: string;
      assignmentMethod?: string;
      idempotencyKey?: string;
    }
  ): Promise<BulkAssignmentResult> {
    const headers: Record<string, string> = {};
    if (payload.idempotencyKey) {
      headers["Idempotency-Key"] = payload.idempotencyKey;
    }
    return apiClient<BulkAssignmentResult>(
      `/admin/campaigns/${campaignId}/assignments/bulk`,
      {
        method: "POST",
        headers,
        body: JSON.stringify(payload),
      }
    );
  },

  async transferAssignment(
    assignmentId: string,
    payload: { newOrganizationId: string; transferReason: string }
  ): Promise<VerificationAssignmentItem> {
    return apiClient<VerificationAssignmentItem>(
      `/admin/verification-assignments/${assignmentId}/transfer`,
      {
        method: "POST",
        body: JSON.stringify(payload),
      }
    );
  },

  async revokeAssignment(
    assignmentId: string,
    payload: { revocationReason: string }
  ): Promise<VerificationAssignmentItem> {
    return apiClient<VerificationAssignmentItem>(
      `/admin/verification-assignments/${assignmentId}/revoke`,
      {
        method: "POST",
        body: JSON.stringify(payload),
      }
    );
  },

  // ======================== VERIFIER ENDPOINTS ========================
  async verifierGetSummary(): Promise<VerifierSummary> {
    return apiClient<VerifierSummary>("/verifier/assignment-summary");
  },

  async verifierGetAssignments(params?: {
    status?: string;
    campaignId?: string;
    staffMembershipId?: string;
    page?: number;
    limit?: number;
  }): Promise<{
    items: VerificationAssignmentItem[];
    total: number;
    page: number;
    pageSize: number;
  }> {
    const query = new URLSearchParams();
    if (params?.status) query.set("status", params.status);
    if (params?.campaignId) query.set("campaignId", params.campaignId);
    if (params?.staffMembershipId) query.set("staffMembershipId", params.staffMembershipId);
    if (params?.page) query.set("page", String(params.page));
    if (params?.limit) query.set("limit", String(params.limit));
    const qs = query.toString() ? `?${query.toString()}` : "";
    return apiClient<{
      items: VerificationAssignmentItem[];
      total: number;
      page: number;
      pageSize: number;
    }>(`/verifier/assignments${qs}`);
  },

  async verifierGetAssignmentDetail(assignmentId: string): Promise<any> {
    return apiClient<any>(`/verifier/assignments/${assignmentId}`);
  },

  async verifierReceiveAssignment(assignmentId: string): Promise<any> {
    return apiClient<any>(`/verifier/assignments/${assignmentId}/receive`, {
      method: "POST",
    });
  },

  async verifierBulkReceive(assignmentIds: string[]): Promise<{ updatedCount: number }> {
    return apiClient<{ updatedCount: number }>("/verifier/assignments/bulk-receive", {
      method: "POST",
      body: JSON.stringify({ assignmentIds }),
    });
  },

  async verifierBulkAssignStaff(payload: {
    assignmentIds: string[];
    staffMembershipId: string;
    deadlineAt?: string;
  }): Promise<{ updatedCount: number; staffMembershipId: string }> {
    return apiClient<{ updatedCount: number; staffMembershipId: string }>(
      "/verifier/assignments/bulk-assign-staff",
      {
        method: "POST",
        body: JSON.stringify(payload),
      }
    );
  },

  async verifierReassignStaff(
    assignmentId: string,
    payload: { newStaffMembershipId: string; reason?: string }
  ): Promise<any> {
    return apiClient<any>(
      `/verifier/assignments/${assignmentId}/reassign-staff`,
      {
        method: "POST",
        body: JSON.stringify(payload),
      }
    );
  },
};
