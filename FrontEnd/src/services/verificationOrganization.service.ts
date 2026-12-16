import { apiClient } from "../api/apiClient";
import type {
  VerificationOrganization,
  VerificationOrganizationMemberItem,
  VerificationOrgAuditLog,
  OrganizationScope,
  VerifierMeResponse,
  ValidateInvitationResult,
  VerificationOrgType,
  VerificationMemberRole,
} from "../types/verificationOrganization";

export const verificationOrgKeys = {
  all: ["verificationOrganizations"] as const,
  list: (params?: Record<string, unknown>) =>
    ["verificationOrganizations", "list", params] as const,
  detail: (id: string) => ["verificationOrganizations", "detail", id] as const,
  members: (id: string, params?: Record<string, unknown>) =>
    ["verificationOrganizations", "members", id, params] as const,
  auditLogs: (id: string) =>
    ["verificationOrganizations", "auditLogs", id] as const,
  verifierMe: () => ["verifier", "me"] as const,
  verifierOrg: () => ["verifier", "organization"] as const,
  verifierMembers: () => ["verifier", "members"] as const,
  verifierScopes: () => ["verifier", "scopes"] as const,
};

export const verificationOrganizationService = {
  // ======================== ADMIN ENDPOINTS ========================
  async listOrganizations(params?: {
    search?: string;
    status?: string;
    type?: VerificationOrgType | "";
    provinceCode?: string;
    page?: number;
    limit?: number;
  }): Promise<{
    items: VerificationOrganization[];
    pagination: {
      page: number;
      limit: number;
      total: number;
      totalPages: number;
    };
    statusCounts: Record<string, number>;
  }> {
    const query = new URLSearchParams();
    if (params?.search) query.set("search", params.search);
    if (params?.status) query.set("status", params.status);
    if (params?.type) query.set("type", params.type);
    if (params?.provinceCode) query.set("provinceCode", params.provinceCode);
    if (params?.page) query.set("page", String(params.page));
    if (params?.limit) query.set("limit", String(params.limit));

    const qs = query.toString();
    return apiClient<{
      items: VerificationOrganization[];
      pagination: { page: number; limit: number; total: number; totalPages: number };
      statusCounts: Record<string, number>;
    }>(`/admin/verification-organizations${qs ? `?${qs}` : ""}`);
  },

  async getOrganization(id: string): Promise<VerificationOrganization> {
    return apiClient<VerificationOrganization>(
      `/admin/verification-organizations/${id}`
    );
  },

  async createOrganization(payload: Record<string, unknown>): Promise<{
    organization: VerificationOrganization;
    firstManager?: unknown;
  }> {
    return apiClient<{
      organization: VerificationOrganization;
      firstManager?: unknown;
    }>("/admin/verification-organizations", {
      method: "POST",
      body: JSON.stringify(payload),
    });
  },

  async updateOrganization(
    id: string,
    payload: Record<string, unknown>
  ): Promise<VerificationOrganization> {
    return apiClient<VerificationOrganization>(
      `/admin/verification-organizations/${id}`,
      {
        method: "PUT",
        body: JSON.stringify(payload),
      }
    );
  },

  async submitForVerification(id: string, notes?: string): Promise<VerificationOrganization> {
    return apiClient<VerificationOrganization>(
      `/admin/verification-organizations/${id}/submit-verification`,
      {
        method: "POST",
        body: JSON.stringify({ notes }),
      }
    );
  },

  async verifyQualification(
    id: string,
    payload: { qualificationBasis: string; notes?: string }
  ): Promise<VerificationOrganization> {
    return apiClient<VerificationOrganization>(
      `/admin/verification-organizations/${id}/verify-qualification`,
      {
        method: "POST",
        body: JSON.stringify(payload),
      }
    );
  },

  async activateOrganization(id: string): Promise<VerificationOrganization> {
    return apiClient<VerificationOrganization>(
      `/admin/verification-organizations/${id}/activate`,
      {
        method: "POST",
      }
    );
  },

  async suspendOrganization(id: string, reason: string): Promise<VerificationOrganization> {
    return apiClient<VerificationOrganization>(
      `/admin/verification-organizations/${id}/suspend`,
      {
        method: "POST",
        body: JSON.stringify({ reason }),
      }
    );
  },

  async reactivateOrganization(id: string, reason?: string): Promise<VerificationOrganization> {
    return apiClient<VerificationOrganization>(
      `/admin/verification-organizations/${id}/reactivate`,
      {
        method: "POST",
        body: JSON.stringify({ reason }),
      }
    );
  },

  async deactivateOrganization(id: string, reason: string): Promise<VerificationOrganization> {
    return apiClient<VerificationOrganization>(
      `/admin/verification-organizations/${id}/deactivate`,
      {
        method: "POST",
        body: JSON.stringify({ reason }),
      }
    );
  },

  // Scope actions
  async addScope(id: string, payload: Record<string, unknown>): Promise<VerificationOrganization> {
    return apiClient<VerificationOrganization>(
      `/admin/verification-organizations/${id}/scopes`,
      {
        method: "POST",
        body: JSON.stringify(payload),
      }
    );
  },

  async updateScope(
    id: string,
    scopeId: string,
    payload: Record<string, unknown>
  ): Promise<VerificationOrganization> {
    return apiClient<VerificationOrganization>(
      `/admin/verification-organizations/${id}/scopes/${scopeId}`,
      {
        method: "PUT",
        body: JSON.stringify(payload),
      }
    );
  },

  async removeScope(id: string, scopeId: string): Promise<VerificationOrganization> {
    return apiClient<VerificationOrganization>(
      `/admin/verification-organizations/${id}/scopes/${scopeId}`,
      {
        method: "DELETE",
      }
    );
  },

  async deactivateScope(
    id: string,
    scopeId: string,
    payload?: { reason?: string }
  ): Promise<VerificationOrganization> {
    return apiClient<VerificationOrganization>(
      `/admin/verification-organizations/${id}/scopes/${scopeId}/deactivate`,
      {
        method: "POST",
        body: JSON.stringify(payload || {}),
      }
    );
  },

  // Document actions
  async addDocument(id: string, payload: Record<string, unknown>): Promise<VerificationOrganization> {
    return apiClient<VerificationOrganization>(
      `/admin/verification-organizations/${id}/documents`,
      {
        method: "POST",
        body: JSON.stringify(payload),
      }
    );
  },

  async verifyDocument(
    id: string,
    docId: string,
    payload: { status: "VERIFIED" | "REJECTED"; notes?: string }
  ): Promise<VerificationOrganization> {
    return apiClient<VerificationOrganization>(
      `/admin/verification-organizations/${id}/documents/${docId}/verify`,
      {
        method: "POST",
        body: JSON.stringify(payload),
      }
    );
  },

  // Member actions
  async listMembers(
    id: string,
    params?: { status?: string; memberRole?: string; page?: number; limit?: number }
  ): Promise<{
    items: VerificationOrganizationMemberItem[];
    pagination: { page: number; limit: number; total: number; totalPages: number };
  }> {
    const query = new URLSearchParams();
    if (params?.status) query.set("status", params.status);
    if (params?.memberRole) query.set("memberRole", params.memberRole);
    if (params?.page) query.set("page", String(params.page));
    if (params?.limit) query.set("limit", String(params.limit));

    const qs = query.toString();
    return apiClient<{
      items: VerificationOrganizationMemberItem[];
      pagination: { page: number; limit: number; total: number; totalPages: number };
    }>(`/admin/verification-organizations/${id}/members${qs ? `?${qs}` : ""}`);
  },

  async inviteMember(
    id: string,
    payload: { email: string; fullName: string; phone?: string; position?: string; memberRole?: VerificationMemberRole; temporaryPassword?: string }
  ): Promise<{ member: VerificationOrganizationMemberItem; invitationToken?: string; directProvisioned?: boolean }> {
    return apiClient<{ member: VerificationOrganizationMemberItem; invitationToken?: string; directProvisioned?: boolean }>(
      `/admin/verification-organizations/${id}/members/invite`,
      {
        method: "POST",
        body: JSON.stringify({ ...payload, memberRole: "MANAGER" }),
      }
    );
  },

  async replaceManager(
    id: string,
    payload: { email: string; fullName: string; phone?: string; position?: string; temporaryPassword?: string; reason?: string }
  ): Promise<{ member: VerificationOrganizationMemberItem; invitationToken?: string; directProvisioned?: boolean; revokedManagerCount?: number }> {
    return apiClient<{ member: VerificationOrganizationMemberItem; invitationToken?: string; directProvisioned?: boolean; revokedManagerCount?: number }>(
      `/admin/verification-organizations/${id}/manager/replace`,
      {
        method: "POST",
        body: JSON.stringify(payload),
      }
    );
  },

  async resendInvitation(
    id: string,
    memberId: string
  ): Promise<{ success: boolean; invitationToken?: string; invitationExpiresAt?: string }> {
    return apiClient<{ success: boolean; invitationToken?: string; invitationExpiresAt?: string }>(
      `/admin/verification-organizations/${id}/members/${memberId}/resend`,
      {
        method: "POST",
      }
    );
  },

  async updateMemberRole(
    id: string,
    memberId: string,
    memberRole: VerificationMemberRole
  ): Promise<VerificationOrganizationMemberItem> {
    return apiClient<VerificationOrganizationMemberItem>(
      `/admin/verification-organizations/${id}/members/${memberId}/role`,
      {
        method: "PUT",
        body: JSON.stringify({ memberRole }),
      }
    );
  },

  async suspendMember(
    id: string,
    memberId: string,
    reason?: string
  ): Promise<VerificationOrganizationMemberItem> {
    return apiClient<VerificationOrganizationMemberItem>(
      `/admin/verification-organizations/${id}/members/${memberId}/suspend`,
      {
        method: "POST",
        body: JSON.stringify({ reason }),
      }
    );
  },

  async reactivateMember(
    id: string,
    memberId: string
  ): Promise<VerificationOrganizationMemberItem> {
    return apiClient<VerificationOrganizationMemberItem>(
      `/admin/verification-organizations/${id}/members/${memberId}/reactivate`,
      {
        method: "POST",
      }
    );
  },

  async revokeMember(
    id: string,
    memberId: string,
    reason?: string
  ): Promise<VerificationOrganizationMemberItem> {
    return apiClient<VerificationOrganizationMemberItem>(
      `/admin/verification-organizations/${id}/members/${memberId}/revoke`,
      {
        method: "POST",
        body: JSON.stringify({ reason }),
      }
    );
  },

  async getAuditLogs(id: string): Promise<VerificationOrgAuditLog[]> {
    return apiClient<VerificationOrgAuditLog[]>(
      `/admin/verification-organizations/${id}/audit-logs`
    );
  },

  // ======================== PUBLIC INVITATION ENDPOINTS ========================
  async validateInvitation(token: string): Promise<ValidateInvitationResult> {
    return apiClient<ValidateInvitationResult>(
      `/auth/verifier-invitations/validate?token=${encodeURIComponent(token)}`
    );
  },

  async acceptInvitation(payload: {
    token: string;
    password: string;
    fullName?: string;
    phone?: string;
  }): Promise<{ success: boolean; message: string; email: string }> {
    return apiClient<{ success: boolean; message: string; email: string }>(
      "/auth/verifier-invitations/accept",
      {
        method: "POST",
        body: JSON.stringify(payload),
      }
    );
  },

  // ======================== VERIFIER PLATFORM ENDPOINTS ========================
  async getVerifierMe(): Promise<VerifierMeResponse> {
    return apiClient<VerifierMeResponse>("/verifier/me");
  },

  async getVerifierOrganization(): Promise<VerificationOrganization> {
    return apiClient<VerificationOrganization>("/verifier/organization");
  },

  async getVerifierScopes(): Promise<OrganizationScope[]> {
    return apiClient<OrganizationScope[]>("/verifier/organization/scopes");
  },

  async getVerifierMembers(): Promise<{
    items: VerificationOrganizationMemberItem[];
    pagination: { page: number; limit: number; total: number; totalPages: number };
  }> {
    return apiClient<{
      items: VerificationOrganizationMemberItem[];
      pagination: { page: number; limit: number; total: number; totalPages: number };
    }>("/verifier/organization/members");
  },
};
