import { apiClient } from "../../api/apiClient";
import type { LoginResponse } from "../../types/auth";

export type PhoneRelationship = "FATHER" | "MOTHER" | "GUARDIAN" | "OTHER";
export const relationshipLabel: Record<PhoneRelationship, string> = { FATHER: "Bố", MOTHER: "Mẹ", GUARDIAN: "Người giám hộ", OTHER: "Khác" };
export const relationshipOptions = Object.entries(relationshipLabel).map(([value, label]) => ({ value, label }));
export type ParentDeclaration = { phone: string; relationship: PhoneRelationship; fullName?: string };
export type ParentOtpChallenge = { challengeId: string; expiresAt: string; resendAfterSeconds: number; demoCode?: string; delivery?: "terminal" };
export type ParentLinkStatus = "PENDING_VERIFICATION" | "ACTIVE" | "REJECTED" | "REVOKED" | "SUSPENDED";
export type PendingParentChild = { fullName: string; schoolGrade: number | null; relationship: PhoneRelationship };
type StudentLink = { id: string; fullName: string; phoneMasked: string; relationship: PhoneRelationship; status: ParentLinkStatus;
  verificationLevel: string; acceptedAt?: string; invitedAt?: string; expiresAt?: string; delivery?: string; changeRequestedAt?: string };
type AdminLink = { id: string; student?: string; name?: string; phoneMasked: string; status: ParentLinkStatus; accountStatus: string;
  relationship: PhoneRelationship; phoneVerifiedAt?: string; verificationLevel: string; activeChildren: number; invitedAt?: string;
  changeRequest?: { reason: string; requestedAt: string; reviewedAt?: string } };
export type PhonePreferences = { sms: boolean; alerts: boolean; weekly: boolean; inApp: boolean };
type PhoneSettings = { phoneMasked: string | null; hasPassword?: boolean; preferences: PhonePreferences | null;
  links?: { id: string; name: string; smsConsent: boolean }[] };
const json = <T,>(path: string, body: object, method = "POST") =>
  apiClient<T>(path, { method, body: JSON.stringify(body), cache: "no-store" });
const read = <T,>(path: string) => apiClient<T>(path, { cache: "no-store" });
const phoneAuth = "/auth/parent";
const invite = "/parent-links/invitation";
const student = "/student/parent-links";
const settings = "/parent/notification-preferences";

export const parentPhoneApi = {
  request: (phone: string, reset: boolean) => json<ParentOtpChallenge>(`${phoneAuth}/${reset ? "forgot-password" : "request-otp"}`, { phone }),
  verifyLogin: (phone: string, challengeId: string, code: string) =>
    json<LoginResponse & { setupProof: string | null }>(`${phoneAuth}/verify-otp`, { phone, challengeId, code }),
  login: (phone: string, password: string) => json<LoginResponse>(`${phoneAuth}/login`, { phone, password }),
  verifyReset: (phone: string, challengeId: string, code: string) =>
    json<{ proof: string }>(`${phoneAuth}/verify-reset`, { phone, challengeId, code }),
  setup: (proof: string, password: string) => json<{ changed: boolean }>(`${phoneAuth}/setup-password`, { proof, password }),
  reset: (proof: string, password: string) => json<{ changed: boolean }>(`${phoneAuth}/reset-password`, { proof, password }),
  preview: (token: string) => json<{ phoneMasked: string; support: string | null }>(`${invite}/preview`, { token }),
  requestInvite: (token: string) => json<ParentOtpChallenge>(`${invite}/request-otp`, { token }),
  verifyInvite: (token: string, challengeId: string, code: string) =>
    json<{ proof: string; student: PendingParentChild }>(`${invite}/verify-otp`, { token, challengeId, code }),
  decideInvite: (token: string, proof: string, accept: boolean, notifications: boolean) =>
    json<{ status: ParentLinkStatus }>(`${invite}/${accept ? "accept" : "reject"}`, { token, proof, notifications }),
  studentLinks: () => read<StudentLink[]>(student),
  declare: (body: ParentDeclaration, id?: string) => json<StudentLink>(id ? `${student}/${id}` : student, body, id ? "PUT" : "POST"),
  resend: (id: string) => json(`${student}/${id}/resend`, {}),
  changeRequest: (id: string, reason: string) => json(`${student}/${id}/change-request`, { reason }),
  requests: () => read<(PendingParentChild & { id: string; invitedAt: string })[]>("/parent/link-requests"),
  decide: (id: string, accept: boolean, notifications: boolean, report?: boolean) =>
    json(`/parent/link-requests/${id}/${accept ? "accept" : "reject"}`, { notifications, report }),
  settings: () => read<PhoneSettings>(settings),
  savePreferences: (prefs: Partial<PhonePreferences> & { linkId?: string; smsConsent?: boolean }) =>
    json<PhoneSettings>(settings, prefs, "PATCH"),
  requestNumber: (phone: string, current = false) =>
    json<ParentOtpChallenge>(`${phoneAuth}/phone/${current ? "current" : "new"}/request-otp`, { phone }),
  verifyNumber: (phone: string, challengeId: string, code: string, current = false) =>
    json<{ proof: string }>(`${phoneAuth}/phone/${current ? "current" : "new"}/verify-otp`, { phone, challengeId, code }),
  changeNumber: (body: { phone: string; proof: string; password?: string; currentProof?: string }) =>
    json<{ changed: boolean }>(`${phoneAuth}/phone/change`, body),
  adminList: (status: string, account: string, page: number) =>
    read<{ items: AdminLink[]; total: number }>(`/admin/parent-links?${new URLSearchParams({ status, account, page: String(page) })}`),
  adminHistory: (id: string) => read<{ items: { _id: string; createdAt: string; action: string; afterState?: { reason?: string } }[] }>(
    `/admin/parent-links/${id}/history`),
  adminAction: (id: string, action: "RESEND" | "NOTE" | "SUSPEND", reason: string) =>
    json(`/admin/parent-links/${id}/${action === "RESEND" ? "resend" : "review"}`, { action, reason }),
};
