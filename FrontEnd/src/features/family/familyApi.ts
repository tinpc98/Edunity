import { apiClient } from "../../api/apiClient";
import type { ApiPayment, RefundStatus } from "../../types/payment";
import { adaptPayment } from "../../api/paymentAdapters";
import type { ApiScholarship, Scholarship } from "../../types/scholarship";
import { adaptScholarships } from "../../api/scholarshipAdapters";
import type { SessionStatus } from "../../types/session";

export type Items<T> = { items: T[]; total: number };
export type Person = { id: string; fullName: string };
export type LinkItem = { id: string; student?: Person; parent?: Person; financialVerified: boolean; phoneRegistration?: boolean; verifiedAt?: string; verificationStage?: VerificationStage;
  status: "PENDING" | "LINKED" | "DECLINED" | "CANCELLED" | "REMOVED";
  initiatedByRole?: "STUDENT_CLAIM" | "PARENT_CLAIM"; closedReason?: "EXPIRED" | "FLOW_MIGRATED";
  createdAt?: string; respondedAt?: string; linkedAt?: string; requestExpiresAt?: string; studentPreview?: StudentPreview;
  parentEmailMasked?: string; unlinkedReason?: string;
};
export type StudentPreview = { fullNameMasked: string; emailMasked?: string };
export type FamilyFlow = { v4: boolean; legacyOpen: boolean; legacyUntil?: string; acceptingV4Requests: boolean };
export type DisputeAction = "REVOKE_LINK" | "RECORD_NOTE";
export type VerificationStage = "NOT_SUBMITTED" | "CONTACT_REVIEW" | "PENDING_REVIEW" | "APPROVED" | "SANDBOX_APPROVED" |
  "NEEDS_SUPPLEMENT" | "REJECTED" | "REVERIFY";
export type EvidenceSide = "FRONT" | "BACK";
export type Declaration = { fullName: string; relationship: string; phone: string };
export type RefundVerification = {
  id: string; student: Person; parent: Person; stage: VerificationStage; reviewVersion: string;
  sandbox?: boolean;
  rows: { field: "NAME" | "RELATIONSHIP" | "PHONE"; declared: string | null; verified: string | null; result: "MATCH" | "MISMATCH" | "MISSING" }[];
  source: { label: string | null; approvedAt: string | null }; approvalIssue: string | null;
  submittedAt: string | null; evidence: Record<EvidenceSide, boolean>; otpVerifiedAt: string | null;
  decision: { note: string | null; reviewedAt: string | null; identityChecked: boolean };
};
export type ParentRefundVerification = {
  student: Person; stage: VerificationStage; revision: number; defaultName: string | null;
  otpSandbox?: boolean;
  declaration: { [K in keyof Declaration]: string | null }; evidence: Record<EvidenceSide, boolean>;
  contactIssue: { code: string; message: string } | null; decisionNote: string | null; financialVerified: boolean;
  otp: { requested: boolean; expiresAt: string | null; phoneMasked: string | null; verifiedAt: string | null };
};
export const verificationLabels: Record<VerificationStage, string> = {
  NOT_SUBMITTED: "Chờ phụ huynh nộp hồ sơ", CONTACT_REVIEW: "Đã gửi yêu cầu kiểm tra liên hệ",
  PENDING_REVIEW: "Chờ xét duyệt", APPROVED: "Đã cấp quyền hoàn tiền", SANDBOX_APPROVED: "Đã duyệt hồ sơ sandbox",
  NEEDS_SUPPLEMENT: "Cần bổ sung", REJECTED: "Đã từ chối", REVERIFY: "Cần xác minh lại",
};
export const relationLabels: Record<string, string> = {
  FATHER: "Cha", MOTHER: "Mẹ", GRANDPARENT: "Ông/bà", GRANDFATHER: "Ông", GRANDMOTHER: "Bà",
  SIBLING: "Anh/chị/em", LEGAL_GUARDIAN: "Người giám hộ hợp pháp", OTHER: "Khác",
};
export const sideLabels: Record<EvidenceSide, string> = { FRONT: "Mặt trước", BACK: "Mặt sau" };
export type StudentInvite = { inviteId: string; code: string; qrToken: string };
export type PendingFamilyRequest = { id: string; parent: Person };
export type InviteSecret = { code: string } | { token: string };
export type RefundRequest = {
  id: string; studentId: string; studentName: string; className: string; scope: "CLASS" | "SESSION";
  oldStart: string; oldEnd?: string; newStart: string; newEnd?: string; latestStart?: string; latestEnd?: string;
  status: string; scheduleReason?: string; studentNote?: string; studentRespondBy?: string; decisionAt?: string;
  paid: number | null; eligible: number | null; parentDecision: boolean; canDecide?: boolean; canSupplyBeneficiary?: boolean;
  refund?: { id: string; caseNumber: string; status: string; hasBeneficiary: boolean } | null;
};
export type SessionChange = { id: string; className: string; title: string; reason: string; oldStart: string; oldEnd: string; newStart: string; newEnd: string };
export type ChildClass = { _id: string; className: string; courseTitle: string; status: "OPEN" | "IN_PROGRESS" | "COMPLETED";
  enrollmentStatus: "CONFIRMED" | "COMPLETED" };
export type ChildSession = { _id: string; classId: string; className: string; courseTitle: string; sessionNumber?: number | null;
  title: string; startDatetime: string; endDatetime: string; status: SessionStatus };
export type Child = { link: LinkItem; classes: ChildClass[]; sessions: ChildSession[] };
export type AttendanceResult = "PRESENT" | "LATE" | "ABSENT" | "EXCUSED" | "NOT_EVALUATED";
export type ClassProgress = ChildClass & { completed: number; upcoming: number; attendance: Record<AttendanceResult, number> };
type ParentContact = { participantId: string; name: string };
export type ParentContacts = {
  admin: ParentContact | null;
  teachers: (ParentContact & { studentId: string; studentName: string; classId: string; className: string })[];
};
export type RefundAction = "DECIDE" | "START_VERIFICATION" | "CONTINUE_VERIFICATION" | "SUPPLEMENT_VERIFICATION";
export type ChildCancellationChoiceItem = {
  enrollmentId: string;
  sourceClass: {
    id: string;
    className: string;
    courseTitle: string;
    teacherName: string;
    price: number;
    classType: string;
    cancelledAt: string | null;
  } | null;
  cancellationReason: string;
  choiceStatus: "PENDING_CHOICE" | "TRANSFERRED" | "REFUND_SELECTED" | "EXPIRED_AUTO_REFUND";
  choiceStatusLabel: string;
  refundStatusLabel?: string | null;
  deadlineAt: string | null;
  chosenAt: string | null;
  remainingSeconds: number;
  serverNow: string;
  canConfirmTransfer: boolean;
  paymentSummary: {
    paymentSource: string;
    tuitionAmount: number;
    paidViaPayment: number;
    paidViaScholarship: number;
    isViewerOriginalPayer: boolean;
    payerRole: "SELF" | "STUDENT" | "OTHER_PARENT";
  };
  transferredTo?: {
    enrollmentId: string;
    classId: string;
    className: string;
    teacherName: string;
    startDate?: string;
    status?: string;
  } | null;
  refundCase?: {
    id: string | null;
    caseNumber: string;
    status: string;
    eligibleAmount: number;
    approvedAmount?: number | null;
    canViewOwnRefundDetail: boolean;
  } | null;
};
export type ChildRefundAction = RefundRequest & { action: RefundAction };
type RefundHistory = { id: string; caseNumber: string; className?: string; status: RefundStatus; eligibleAmount: number; approvedAmount: number | null };
export type ParentRefundCase = RefundHistory & { studentId?: string; studentName?: string; reasonDetails?: string; canDecide: boolean;
  beneficiary: { bankName: string; accountNumberMasked: string } | null };

export function json<T = unknown>(path: string, method: "POST" | "PUT" | "DELETE", payload?: object) {
  return apiClient<T>(path, { method, ...(payload && { body: JSON.stringify(payload) }) });
}

export const familyApi = {
  flow: () => apiClient<FamilyFlow>("/family/flow"),
  studentLinks: () => apiClient<LinkItem[]>("/student/family"),
  pendingStudentRequests: () => apiClient<PendingFamilyRequest[]>("/student/family/requests/pending"),
  parentLinks: () => apiClient<LinkItem[]>("/parent/family"),
  remove: (role: "parent" | "student", id: string) => json(`/${role}/family/links/${id}`, "DELETE"),
  respond: (id: string, decision: "LINKED" | "DECLINED") => json(`/parent/family/requests/${id}/respond`, "POST", { decision }),
  ensureStudentInvite: () => json<StudentInvite>("/student/family/invites", "POST"),
  currentStudentInvite: () => apiClient<{ activeInvite: StudentInvite | null }>("/student/family/invites"),
  rotateStudentInvite: (id: string) => json<StudentInvite>(`/student/family/invites/${encodeURIComponent(id)}/rotate`, "POST"),
  previewStudent: (secret: InviteSecret) => json<{ studentPreview: StudentPreview }>("/parent/family/invite/preview", "POST", secret),
  requestStudent: (secret: InviteSecret) => json<{ link: Pick<LinkItem, "id" | "status" | "requestExpiresAt"> }>("/parent/family/requests", "POST", secret),
  cancelParentRequest: (id: string) => json(`/parent/family/requests/${encodeURIComponent(id)}`, "DELETE"),
  respondAsStudent: (id: string, decision: "LINKED" | "DECLINED") =>
    json<{ link: Pick<LinkItem, "id" | "status"> }>(`/student/family/requests/${encodeURIComponent(id)}/respond`, "POST", { decision }),
  child: (id: string) => apiClient<Child>(`/parent/children/${id}`),
  childProgress: (id: string) => apiClient<{ student: Person; classes: ClassProgress[] }>(`/parent/children/${id}/progress`),
  childCancellationChoices: (id: string, status?: string) =>
    apiClient<{ student: Person; serverNow: string; items: ChildCancellationChoiceItem[] }>(
      `/parent/children/${encodeURIComponent(id)}/cancellation-choices${status ? `?status=${encodeURIComponent(status)}` : ""}`
    ),
  messageContacts: () => apiClient<ParentContacts>("/parent/message-contacts"),
  childSchedule: (id: string, page: number, pageSize = 20, range?: { from?: string; to?: string }) => {
    const params = new URLSearchParams({ page: String(page), pageSize: String(pageSize) });
    if (range?.from) params.set("from", range.from);
    if (range?.to) params.set("to", range.to);
    return apiClient<Items<ChildSession> & { page: number; student: Person }>(`/parent/children/${encodeURIComponent(id)}/schedule?${params}`);
  },
  childActions: (id: string, page: number) =>
    apiClient<Items<ChildRefundAction> & { page: number }>(`/parent/children/${id}/schedule-refunds?actionable=true&page=${page}`),
  childRefunds: (id: string, page: number) => apiClient<Items<RefundRequest>>(`/parent/children/${id}/schedule-refunds?page=${page}`),
  refundHistory: (id: string, page: number) => apiClient<Items<RefundHistory>>(`/parent/children/${id}/refunds?page=${page}`),
  refundActions: (id: string, page: number) => apiClient<Items<RefundHistory>>(`/parent/children/${id}/refund-actions?page=${page}`),
  childPayments: async (id: string, page: number) => {
    const response = await apiClient<Items<ApiPayment> & { student: Person; holds: { id: string; className: string; holdExpiresAt: string }[] }>(
      `/parent/children/${encodeURIComponent(id)}/payments?page=${page}`);
    return { ...response, items: response.items.map(adaptPayment) };
  },
  childScholarships: async (id: string): Promise<Scholarship[]> => {
    const rows = await apiClient<ApiScholarship[]>(`/parent/children/${encodeURIComponent(id)}/scholarships`);
    return adaptScholarships(rows || []);
  },
  ownPayments: async (page: number) => {
    const response = await apiClient<Items<ApiPayment & { refundCases: Pick<RefundHistory, "id" | "caseNumber" | "status">[] }>>(`/parent/payments?page=${page}`);
    return { ...response, items: response.items.map((item) => ({ ...adaptPayment(item), refundCases: item.refundCases })) };
  },
  tuitionRefundPreview: (id: string) => apiClient<{ paid: number; eligible: number; canSubmit: boolean; requiresAuthority: boolean;
    existingId?: string; status?: RefundStatus }>(`/parent/payments/${encodeURIComponent(id)}/refund-request`),
  requestTuitionRefund: (id: string, reason: string) =>
    json<{ id: string }>(`/parent/payments/${encodeURIComponent(id)}/refund-request`, "POST", { reason }),
  parentRefundCase: (id: string) => apiClient<ParentRefundCase>(`/parent/refund-cases/${id}`),
  refund: (id: string) => apiClient<RefundRequest>(`/parent/schedule-refunds/${id}`),
  decide: (id: string, decision: "APPROVED" | "DECLINED") => json(`/parent/schedule-refunds/${id}/decision`, "POST", { decision }),
  decideTuitionRefund: (id: string, decision: "APPROVE" | "DECLINE") => json(`/parent/refund-cases/${id}/decision`, "POST", { decision }),
  studentRefunds: (page: number) => apiClient<Items<RefundRequest>>(`/student/schedule-refunds?page=${page}`),
  sessionChanges: () => apiClient<SessionChange[]>("/student/reschedule-requests"),
  respondSession: (change: SessionChange, status: "ACCEPTED" | "CANNOT_ATTEND", note?: string) =>
    json<{ refundRequest?: { status: string } }>(`/student/reschedule-requests/${change.id}/respond`, "POST", { status, newStart: change.newStart, note }),
  adminRefunds: (page: number) => apiClient<Items<RefundRequest>>(`/admin/schedule-refunds?page=${page}`),
  adminLinks: (page: number, status: LinkItem["status"] | "ALL" = "LINKED") => apiClient<Items<LinkItem>>(`/admin/family/links?page=${page}&status=${status}`),
  adminLinkHistory: (id: string, page: number) => apiClient<Items<{ _id: string; action: string; createdAt: string;
    afterState?: { action?: DisputeAction; reason?: string; actorRole?: string } }>>(`/admin/family/links/${encodeURIComponent(id)}/history?page=${page}`),
  resolveLinkDispute: (id: string, action: DisputeAction, reason: string) =>
    json(`/admin/family/links/${encodeURIComponent(id)}/resolve-dispute`, "POST", { action, reason }),
  adminVerification: (id: string) => apiClient<RefundVerification>(`/admin/family/links/${id}/refund-verification`),
  adminEvidence: (id: string, side: EvidenceSide, version: string) =>
    apiClient<Blob>(`/admin/family/links/${id}/refund-verification/evidence/${side}?version=${encodeURIComponent(version)}`, { responseType: "blob" }),
  refundDecision: (id: string, body: { decision: "APPROVE" | "NEEDS_SUPPLEMENT" | "REJECT"; note?: string; reviewVersion: string; identityChecked?: boolean }) =>
    json(`/admin/family/links/${id}/refund-verification/decision`, "PUT", body),
  parentVerification: (id: string) => apiClient<ParentRefundVerification>(`/parent/children/${id}/refund-verification`),
  parentEvidence: (id: string, side: EvidenceSide) =>
    apiClient<Blob>(`/parent/children/${id}/refund-verification/evidence/${side}`, { responseType: "blob" }),
  saveDeclaration: (id: string, body: Declaration & { revision: number; frontKey?: string; backKey?: string }) =>
    json<ParentRefundVerification>(`/parent/children/${id}/refund-verification/evidence`, "POST", body),
  requestOtp: (id: string) => json<{ sent: boolean; phoneMasked: string; expiresAt: string; demoCode?: string }>(
    `/parent/children/${id}/refund-verification/otp`, "POST"),
  submitVerification: (id: string, body: { revision: number; code?: string; requestContactReview?: boolean }) =>
    json<ParentRefundVerification>(`/parent/children/${id}/refund-verification/submit`, "POST", body),
};

export const familyKeys = ["family"] as const;
export const time = (value?: string) => value ? new Date(value).toLocaleString("vi-VN", { timeZone: "Asia/Ho_Chi_Minh" }) : "—";
