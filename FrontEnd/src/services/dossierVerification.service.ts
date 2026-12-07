import { apiClient } from "../api/apiClient";
import type {
  VerificationDossierDetailsResponse,
  CompletionChecklistResponse,
  PriorityAssessment,
  VerificationSupplementRequestItem,
} from "../types/dossierVerification";

export const dossierVerificationKeys = {
  all: ["dossierVerification"] as const,
  details: (assignmentId: string) => ["dossierVerification", "details", assignmentId] as const,
  checklist: (assignmentId: string) => ["dossierVerification", "checklist", assignmentId] as const,
  priorityScore: (assignmentId: string) => ["dossierVerification", "priorityScore", assignmentId] as const,
  dashboardProgress: (campaignId?: string) => ["dossierVerification", "dashboardProgress", campaignId] as const,
  studentSupplements: (applicationId: string) => ["dossierVerification", "studentSupplements", applicationId] as const,
  adminProgress: (campaignId: string) => ["dossierVerification", "adminProgress", campaignId] as const,
};

export const dossierVerificationService = {
  async getVerificationDetails(assignmentId: string): Promise<VerificationDossierDetailsResponse> {
    return apiClient<VerificationDossierDetailsResponse>(`/verifier/assignments/${assignmentId}/verification`);
  },

  async startVerification(assignmentId: string): Promise<{ success: boolean; verificationStatus: string }> {
    return apiClient<{ success: boolean; verificationStatus: string }>(
      `/verifier/assignments/${assignmentId}/start-verification`,
      { method: "POST" }
    );
  },

  async updateVerifiedProfile(assignmentId: string, data: any): Promise<{ success: boolean; verifiedProfile: any; priorityAssessment: PriorityAssessment }> {
    return apiClient(`/verifier/assignments/${assignmentId}/verified-profile`, {
      method: "PATCH",
      body: JSON.stringify(data),
    });
  },

  async updateVerifiedGuardian(assignmentId: string, data: any): Promise<{ success: boolean; verifiedGuardian: any }> {
    return apiClient(`/verifier/assignments/${assignmentId}/verified-guardian`, {
      method: "PATCH",
      body: JSON.stringify(data),
    });
  },

  async updateVerifiedSchool(assignmentId: string, data: any): Promise<{ success: boolean; verifiedSchoolInfo: any; priorityAssessment: PriorityAssessment }> {
    return apiClient(`/verifier/assignments/${assignmentId}/verified-school`, {
      method: "PATCH",
      body: JSON.stringify(data),
    });
  },

  async updateHardshipAssessment(assignmentId: string, data: any): Promise<{ success: boolean; verifiedHardshipCategories: any[]; priorityAssessment: PriorityAssessment }> {
    return apiClient(`/verifier/assignments/${assignmentId}/hardship-assessment`, {
      method: "PATCH",
      body: JSON.stringify(data),
    });
  },

  async uploadDocument(assignmentId: string, formData: FormData): Promise<{ success: boolean; document: any }> {
    return apiClient(`/verifier/assignments/${assignmentId}/documents`, {
      method: "POST",
      body: formData,
    });
  },

  async verifyDocument(
    assignmentId: string,
    documentId: string,
    data: { status: "VERIFIED" | "REJECTED"; verificationMethod?: string; rejectionReason?: string; notes?: string }
  ): Promise<{ success: boolean; document: any; priorityAssessment: PriorityAssessment }> {
    return apiClient(`/verifier/assignments/${assignmentId}/documents/${documentId}/verify`, {
      method: "POST",
      body: JSON.stringify(data),
    });
  },

  async createSupplementRequest(
    assignmentId: string,
    data: { requestTitle: string; requestType?: string; description: string; requestedChecklistItemCode?: string; deadlineAt?: string }
  ): Promise<{ success: boolean; supplementRequest: VerificationSupplementRequestItem }> {
    return apiClient(`/verifier/assignments/${assignmentId}/supplement-requests`, {
      method: "POST",
      body: JSON.stringify(data),
    });
  },

  async studentRespondSupplement(
    requestId: string,
    data: { responseNote?: string; documentIds?: string[] }
  ): Promise<{ success: boolean; supplementRequest: VerificationSupplementRequestItem }> {
    return apiClient(`/student/supplement-requests/${requestId}/respond`, {
      method: "POST",
      body: JSON.stringify(data),
    });
  },

  async getStudentSupplementRequests(applicationId: string): Promise<VerificationSupplementRequestItem[]> {
    return apiClient<VerificationSupplementRequestItem[]>(`/student/scholarship-applications/${applicationId}/supplement-requests`);
  },

  async createVerificationSession(assignmentId: string, data: any): Promise<{ success: boolean; session: any }> {
    return apiClient(`/verifier/assignments/${assignmentId}/verification-sessions`, {
      method: "POST",
      body: JSON.stringify(data),
    });
  },

  async getPriorityScore(assignmentId: string): Promise<PriorityAssessment> {
    return apiClient<PriorityAssessment>(`/verifier/assignments/${assignmentId}/priority-score`);
  },

  async updateConclusion(
    assignmentId: string,
    data: { proposedConclusion: "ELIGIBLE" | "INELIGIBLE" | "UNABLE_TO_VERIFY"; conclusionReason: string }
  ): Promise<{ success: boolean; proposedConclusion: string; conclusionReason: string }> {
    return apiClient(`/verifier/assignments/${assignmentId}/conclusion`, {
      method: "PATCH",
      body: JSON.stringify(data),
    });
  },

  async getCompletionChecklist(assignmentId: string): Promise<CompletionChecklistResponse> {
    return apiClient<CompletionChecklistResponse>(`/verifier/assignments/${assignmentId}/completion-checklist`);
  },

  async submitForReview(
    assignmentId: string,
    payload?: {
      completeAndApprove?: boolean;
      completeAndSubmitToAdmin?: boolean;
      reviewNote?: string;
      submissionNote?: string;
    }
  ): Promise<{
    success: boolean;
    reportId?: string;
    verificationStatus: string;
    handoverStatus?: string;
    proposedConclusion: string;
    approvedConclusion?: string;
    proposedTotalScore: number;
    approvedPriorityScore?: number;
    isSelfReviewed?: boolean;
    batchId?: string;
    batchCode?: string;
    batchItemId?: string;
  }> {
    return apiClient(`/verifier/assignments/${assignmentId}/submit-for-review`, {
      method: "POST",
      ...(payload ? { body: JSON.stringify(payload) } : {}),
    });
  },

  async getVerifierDashboardProgress(campaignId?: string): Promise<{
    isManager: boolean;
    total: number;
    notStarted: number;
    inProgress: number;
    needsSupplement: number;
    readyForReview: number;
    overdue: number;
    unassigned: number;
    completionRate: number;
  }> {
    return apiClient(`/verifier/organization/progress${campaignId ? `?campaignId=${campaignId}` : ""}`);
  },

  async getCampaignVerificationProgressAdmin(campaignId: string): Promise<{
    campaignId: string;
    totalAssignments: number;
    progressByOrg: any[];
  }> {
    return apiClient(`/admin/campaigns/${campaignId}/verification-progress`);
  },
};
