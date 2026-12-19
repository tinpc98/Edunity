import { apiClient } from "../api/apiClient";

export type NominationStatus = "NOT_STARTED" | "IN_PREPARATION" | "SUBMITTED" | "ADMIN_REVIEWING" |
  "REVISION_REQUIRED" | "ACCEPTED" | "CAMPAIGN_LOCKED" | "AWARDED";

export interface NominationCampaign {
  id: string;
  title: string;
  status: string;
  applicationStart?: string;
  applicationEnd?: string;
  isAcceptingNominations: boolean;
  quota: number;
  used: number;
  remaining: number;
  awardAmountPerStudent: number;
  submissionDeadline: string | null;
  nominationStatus: NominationStatus;
  canSubmit: boolean;
}

export interface NominationAward {
  id: string;
  campaignId: string;
  campaignTitle: string;
  studentName: string;
  applicationCode: string;
  code: string | null;
  amount: number;
  validFrom: string;
  status: "ACTIVE" | "EXHAUSTED" | "EXPIRED";
}

export interface Nominee {
  id: string;
  applicationCode: string;
  status: string;
  handoverStatus: string | null;
  adminRevisionReason: string | null;
  editable: boolean;
  fullName: string;
  dob: string;
  email: string | null;
  phone: string | null;
  cccdMasked: string | null;
  residenceProvinceCode: string | null;
  residenceProvinceName: string | null;
  residenceWardCode: string | null;
  residenceWardName: string | null;
  hardshipCategories: string[];
  schoolName: string;
  gradeLevel: string;
  className: string | null;
  guardianName: string | null;
  guardianPhone: string | null;
  guardianRelationship: string | null;
  statement: string;
  studentAccountCreated: boolean;
  accountLinkStatus?: "NEW_PENDING_ACCOUNT" | "PENDING_STUDENT_CONFIRMATION" | "VERIFIED" | "NEEDS_ACCOUNT_VERIFICATION";
  accountLinkReason?: string | null;
  loginEmail: string | null;
  accountStatus: string | null;
  canIssueCredentials: boolean;
  credentialsIssuedAt: string | null;
  accountActivatedAt: string | null;
  hasAward: boolean;
}

/** Shape sent to the API: one row of the web form or of the CSV file. */
export type NomineeInput = Record<string, string | string[] | undefined>;

export interface CampaignNominees {
  campaign: NominationCampaign;
  quota: number;
  used: number;
  nominees: Nominee[];
  pendingCount: number;
  draftConfirmationDocument: { storageKey: string; originalFileName: string | null } | null;
  submissions: {
    id: string;
    batchCode: string;
    version: number;
    status: string;
    submittedAt: string | null;
    count: number;
    confirmationDocument: { storageKey: string; originalFileName: string | null };
    submissionNote?: string | null;
    revisionReason: string | null;
    acceptedAt: string | null;
    releasedSlots: number;
  }[];
}

export interface AddNomineesResult {
  created: { id: string; applicationCode: string; fullName: string }[];
  errors: { row: number; fullName: string | null; code: string; message: string }[];
  quota: number;
  used: number;
}

export interface NominationQuotas {
  campaignId: string;
  version: number;
  expectedSlots: number;
  officialSlots?: number;
  netEligibleFund?: number;
  unallocatedRemainder?: number;
  isFundingEnded?: boolean;
  totalQuota: number;
  remainingSlots: number;
  returnedSlotsAvailable: number;
  canAdjust: boolean;
  isOverdue: boolean;
  quotas: {
    organizationId: string;
    organizationName: string | null;
    organizationCode: string | null;
    organizationStatus: string | null;
    quota: number;
    used: number;
    locked: boolean;
    reclaimedSlots: number;
    reclaimableSlots: number;
  }[];
}

export interface AdminNominationSchool {
  organizationId: string;
  organizationName: string;
  quota: number;
  nominatedCount: number;
  acceptedCount: number;
  unverifiedAccountCount: number;
  releasedSlots: number;
  reclaimedSlots: number;
  fullyReclaimed: boolean;
  complete: boolean;
  status: NominationStatus;
  submittedAt: string | null;
  batchId: string | null;
  batchStatus: string | null;
}

export interface AdminNominationOverview {
  organizations: AdminNominationSchool[];
  completedSchools: number;
  unverifiedCount: number;
  acceptedCount: number;
  netEligibleFund: number;
  officialSlots: number;
  totalQuota: number;
  remainingSlots: number;
  returnedSlotsAvailable: number;
  fundingEnded: boolean;
  locked: boolean;
  conditions: {
    key: "FUNDING_ENDED" | "FUNDING_RECONCILED" | "SLOTS_AVAILABLE" | "ALL_SCHOOLS_COMPLETE" | "ACCOUNTS_VERIFIED" | "QUOTAS_WITHIN_BUDGET";
    met: boolean;
  }[];
}

export type AdminNominationSchoolDetail = Omit<CampaignNominees, "nominees"> & {
  organizationName: string;
  acceptedCount?: number;
  releasedSlots?: number;
  nominees: (Nominee & { reviewItemId: string | null })[];
};

export type NomineeReviewStatus =
  | "ACCEPTED"
  | "REVISION_REQUIRED"
  | "ADMIN_REVIEWING"
  | "SUBMITTED"
  | "DRAFT"
  | "REJECTED"
  | "WITHDRAWN";

export interface AdminNomineeDossierDetail {
  campaign: {
    id: string;
    title: string;
    status: string;
    awardAmountPerStudent: number;
  };
  organization: {
    id: string;
    name: string;
    shortName: string | null;
    code: string | null;
    representativeName: string | null;
    representativePosition: string | null;
  };
  dossier: {
    id: string;
    applicationCode: string | null;
    status: string;
    handoverStatus: string | null;
    reviewStatus: NomineeReviewStatus;
    adminRevisionReason: string | null;
    createdAt: string | null;
    submittedAt: string | null;
    approvedAt: string | null;
    hasAward: boolean;
    scholarshipCode: string | null;
    reviewContext: {
      batchId: string;
      batchCode: string;
      batchVersion: number;
      batchStatus: string;
      reviewItemId: string | null;
    } | null;
    personalInfo: {
      fullName: string | null;
      dob: string | null;
      gender: "MALE" | "FEMALE" | "OTHER" | string | null;
      cccdMasked: string | null;
      phone: string | null;
      email: string | null;
    };
    residence: {
      provinceCode: string | null;
      provinceName: string | null;
      wardCode: string | null;
      wardName: string | null;
      addressDetail: string | null;
      formattedAddress: string | null;
    };
    schoolInfo: {
      schoolName: string | null;
      gradeLevel: string | null;
      className: string | null;
      studentCode: string | null;
      academicYear: string | null;
      homeroomTeacherName: string | null;
      homeroomTeacherPhone: string | null;
      schoolAddress: string | null;
    };
    guardianInfo: {
      fullName: string | null;
      relationship: string | null;
      phone: string | null;
      email: string | null;
      occupation: string | null;
      address: string | null;
      notes: string | null;
    } | null;
    familyCircumstances: {
      isDisadvantaged: boolean;
      hardshipCategories: string[];
      statement: string | null;
      supportNeedDetail: string | null;
      verifiedHardshipNotes: { categoryKey: string; notes: string }[];
    };
    nominationReason: string | null;
    academicInfo: {
      academicPerformance: string | null;
      conduct: string | null;
      achievements: string | null;
    };
    schoolRemarks: {
      submissionNote: string | null;
      sessionFindings: {
        id: string;
        sessionCode: string | null;
        sessionDate: string | null;
        method: string | null;
        findings: string | null;
        notes: string | null;
      }[];
    };
    documents: {
      evidenceDocuments: {
        id: string;
        title: string;
        documentType: string | null;
        checklistItemCode: string | null;
        status: string | null;
        storageKey: string;
        fileName: string;
        mimeType: string | null;
        uploadedAt: string | null;
      }[];
      confirmationDocuments: {
        batchId: string;
        batchCode: string;
        version: number;
        status: string;
        submittedAt: string | null;
        submissionNote: string | null;
        storageKey: string;
        originalFileName: string;
        mimeType: string | null;
        fileSizeBytes: number | null;
      }[];
    };
    revisionHistory: {
      id: string;
      decision: "ACCEPTED" | "REVISION_REQUIRED" | string;
      reviewLevel: string;
      reviewerName: string;
      requestedRevisionFields: string[];
      reason: string | null;
      findings: string | null;
      deadlineAt: string | null;
      reviewedAt: string | null;
    }[];
  };
}

export const nominationKeys = {
  campaigns: ["nomination", "campaigns"] as const,
  awards: ["nomination", "awards"] as const,
  nominees: (campaignId: string) => ["nomination", "nominees", campaignId] as const,
  quotas: (campaignId: string) => ["nomination", "quotas", campaignId] as const,
  adminOverview: (campaignId: string) => ["nomination", "adminSchools", campaignId] as const,
  adminSchool: (campaignId: string, organizationId: string) => ["nomination", "adminSchools", campaignId, organizationId] as const,
  adminNomineeDetail: (campaignId: string, organizationId: string, applicationId: string) =>
    ["nomination", "adminNomineeDetail", campaignId, organizationId, applicationId] as const,
};

const json = (method: string, body?: unknown) => ({ method, body: body === undefined ? undefined : JSON.stringify(body) });

export const scholarshipNominationService = {
  activateAccount: (token: string, password: string) =>
    apiClient("/auth/activate-nominated-student", json("POST", { token, password })),
  listPendingLinks: () =>
    apiClient<{ id: string; campaignTitle: string | null; organizationName: string | null }[]>(
      "/me/scholarship-nominations/pending-links"
    ),
  respondToLink: (applicationId: string, accept: boolean) =>
    apiClient(`/me/scholarship-nominations/${applicationId}/${accept ? "confirm-link" : "reject-link"}`, json("POST")),
  listCampaigns: () => apiClient<NominationCampaign[]>("/verifier/nominations/campaigns"),
  listAwards: () => apiClient<NominationAward[]>("/verifier/nominations/results"),
  getNominees: (campaignId: string) => apiClient<CampaignNominees>(`/verifier/nominations/campaigns/${campaignId}`),
  addNominees: (campaignId: string, nominees: NomineeInput[]) =>
    apiClient<AddNomineesResult>(`/verifier/nominations/campaigns/${campaignId}/nominees`, json("POST", { nominees })),
  updateNominee: (applicationId: string, nominee: NomineeInput) =>
    apiClient<Nominee>(`/verifier/nominations/nominees/${applicationId}`, json("PATCH", nominee)),
  deleteNominee: (applicationId: string) =>
    apiClient<{ deleted: boolean }>(`/verifier/nominations/nominees/${applicationId}`, json("DELETE")),
  uploadConfirmation: (file: File) => {
    const form = new FormData();
    form.append("purpose", "VERIFICATION_DOCUMENT");
    form.append("file", file);
    return apiClient<{ storageKey: string }>("/uploads/private", { method: "POST", body: form });
  },
  saveDraftConfirmation: (campaignId: string, document: { storageKey: string; originalFileName: string }) =>
    apiClient<{ storageKey: string; originalFileName: string }>(
      `/verifier/nominations/campaigns/${campaignId}/confirmation-draft`, json("PUT", document)
    ),
  submitList: (campaignId: string, body: { confirmationDocument: { storageKey: string; originalFileName: string }; isConfirmed: boolean; confirmNoNominees?: boolean; submissionNote?: string }) =>
    apiClient<{ batchId: string; batchCode: string; count: number }>(
      `/verifier/nominations/campaigns/${campaignId}/submit`,
      json("POST", body)
    ),
  issueCredentials: (applicationId: string) =>
    apiClient<{ loginEmail: string; activationToken: string; activationPath: string; expiresAt: string }>(
      `/verifier/nominations/nominees/${applicationId}/issue-credentials`,
      json("POST")
    ),

  // Admin
  getQuotas: (campaignId: string) => apiClient<NominationQuotas>(`/admin/campaigns/${campaignId}/nomination-quotas`),
  setQuotas: (campaignId: string, quotas: { organizationId: string; quota: number }[], expectedVersion: number, reason?: string, useReturnedSlots?: boolean) =>
    apiClient<NominationQuotas>(`/admin/campaigns/${campaignId}/nomination-quotas`, json("PUT", { quotas, expectedVersion, reason, useReturnedSlots })),
  reclaimQuota: (campaignId: string, organizationId: string, expectedVersion: number, reason: string) =>
    apiClient<NominationQuotas>(`/admin/campaigns/${campaignId}/nomination-quotas/${organizationId}/reclaim`,
      json("POST", { expectedVersion, reason })),
  adminOverview: (campaignId: string) =>
    apiClient<AdminNominationOverview>(`/admin/campaigns/${campaignId}/nomination-schools`),
  adminSchool: (campaignId: string, organizationId: string) =>
    apiClient<AdminNominationSchoolDetail>(`/admin/campaigns/${campaignId}/nomination-schools/${organizationId}`),
  adminNomineeDetail: (campaignId: string, organizationId: string, applicationId: string) =>
    apiClient<AdminNomineeDossierDetail>(
      `/admin/campaigns/${campaignId}/nomination-schools/${organizationId}/nominees/${applicationId}`
    ),
  getFileUrl: (storageKey: string) =>
    apiClient<{ url: string; expiresAt: string }>("/files/signed-url", json("POST", { storageKey })),
  reviewBatch: (batchId: string, action: "START" | "ACCEPT" | "REQUEST_REVISION", reason?: string, itemId?: string) =>
    apiClient<{ failedCount?: number }>(`/admin/verification-batches/${batchId}/nomination-review`,
      json("POST", { action, reason, itemId })),
};

/** Minimal RFC 4180 CSV reader (quoted fields, "" escapes, CRLF). Header row maps to field names. */
export const parseCsv = (text: string): NomineeInput[] => {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let quoted = false;
  const src = text.replace(/^﻿/, "");
  // Excel in Vietnamese locale saves ";"-separated CSV; detect from the header line
  const firstLine = src.split(/\r?\n/, 1)[0] || "";
  const delimiter = firstLine.includes(";") && !firstLine.includes(",") ? ";" : ",";
  for (let i = 0; i < src.length; i += 1) {
    const ch = src[i];
    if (quoted) {
      if (ch === '"' && src[i + 1] === '"') {
        field += '"';
        i += 1;
      } else if (ch === '"') quoted = false;
      else field += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === delimiter) {
      row.push(field);
      field = "";
    } else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && src[i + 1] === "\n") i += 1;
      row.push(field);
      rows.push(row);
      row = [];
      field = "";
    } else field += ch;
  }
  if (field !== "" || row.length > 0) {
    row.push(field);
    rows.push(row);
  }
  const nonEmpty = rows.filter((r) => r.some((c) => c.trim() !== ""));
  const [header, ...body] = nonEmpty;
  if (!header) return [];
  const keys = header.map((h) => h.trim());
  return body.map((cells) => Object.fromEntries(keys.map((k, idx) => [k, (cells[idx] || "").trim()])));
};

export const CSV_COLUMNS = [
  "fullName",
  "dob",
  "cccd",
  "email",
  "phone",
  "schoolName",
  "gradeLevel",
  "className",
  "residenceProvinceCode",
  "residenceWardCode",
  "guardianName",
  "guardianRelationship",
  "guardianPhone",
  "hardshipCategories",
  "statement",
];

export const CSV_TEMPLATE =
  "﻿" +
  CSV_COLUMNS.join(",") +
  "\n" +
  '"Nguyễn Văn A",2011-05-20,079211000001,,,"THCS An Khánh",8,8A,,,"Nguyễn Văn B",FATHER,0901234567,POOR_HOUSEHOLD|ORPHANED,"Hoàn cảnh gia đình..."\n';
