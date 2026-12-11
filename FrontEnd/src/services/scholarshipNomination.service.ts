import { apiClient } from "../api/apiClient";

export interface NominationCampaign {
  id: string;
  title: string;
  status: string;
  applicationStart?: string;
  applicationEnd?: string;
  isAcceptingNominations: boolean;
  quota: number;
  used: number;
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
  loginEmail: string | null;
  accountStatus: string | null;
  canIssueCredentials: boolean;
  credentialsIssuedAt: string | null;
}

/** Shape sent to the API: one row of the web form or of the CSV file. */
export type NomineeInput = Record<string, string | string[] | undefined>;

export interface CampaignNominees {
  campaign: { id: string; title: string; status: string; applicationEnd?: string; isAcceptingNominations: boolean };
  quota: number;
  used: number;
  nominees: Nominee[];
}

export interface AddNomineesResult {
  created: { id: string; applicationCode: string; fullName: string }[];
  errors: { row: number; fullName: string | null; code: string; message: string }[];
  quota: number;
  used: number;
}

export interface NominationQuotas {
  campaignId: string;
  expectedSlots: number;
  totalQuota: number;
  quotas: {
    organizationId: string;
    organizationName: string | null;
    organizationCode: string | null;
    organizationStatus: string | null;
    quota: number;
    used: number;
  }[];
}

export const nominationKeys = {
  campaigns: ["nomination", "campaigns"] as const,
  nominees: (campaignId: string) => ["nomination", "nominees", campaignId] as const,
  quotas: (campaignId: string) => ["nomination", "quotas", campaignId] as const,
};

const json = (method: string, body?: unknown) => ({ method, body: body === undefined ? undefined : JSON.stringify(body) });

export const scholarshipNominationService = {
  listCampaigns: () => apiClient<NominationCampaign[]>("/verifier/nominations/campaigns"),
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
  submitList: (campaignId: string, body: { confirmationDocument: { storageKey: string; originalFileName: string }; isConfirmed: boolean; submissionNote?: string }) =>
    apiClient<{ batchId: string; batchCode: string; count: number }>(
      `/verifier/nominations/campaigns/${campaignId}/submit`,
      json("POST", body)
    ),
  issueCredentials: (applicationId: string) =>
    apiClient<{ loginEmail: string; temporaryPassword: string }>(
      `/verifier/nominations/nominees/${applicationId}/issue-credentials`,
      json("POST")
    ),

  // Admin
  getQuotas: (campaignId: string) => apiClient<NominationQuotas>(`/admin/campaigns/${campaignId}/nomination-quotas`),
  setQuotas: (campaignId: string, quotas: { organizationId: string; quota: number }[]) =>
    apiClient<NominationQuotas>(`/admin/campaigns/${campaignId}/nomination-quotas`, json("PUT", { quotas })),
  getFileUrl: (storageKey: string) =>
    apiClient<{ url: string; expiresAt: string }>("/files/signed-url", json("POST", { storageKey })),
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
