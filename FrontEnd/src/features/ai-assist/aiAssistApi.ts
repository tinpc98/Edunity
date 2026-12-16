import { apiClient } from "../../api/apiClient";

export interface LessonDraft {
  mucTieu: string[];
  hoatDong: { thoiLuongPhut: number; noiDung: string }[];
  cauHoi: string[];
  baiTapVeNha: string[];
}

export interface ClassQualityReview {
  mucDo: "ON_DINH" | "CAN_THEO_DOI" | "CAN_XEM_XET";
  tomTat: string;
  vanDe: { vanDe: string; bangChung: string }[];
}

export interface TriagedReport {
  id: string;
  mucDoKhan: "CAO" | "TRUNG_BINH" | "THAP";
  nhom: string;
  lyDo: string;
  type: string;
  status: string;
  createdAt: string;
  excerpt: string;
}

export interface IncidentReading {
  tomTat: string;
  phanLoai: string;
  dongThoiGian: { thoiDiem: string; suKien: string; nguon: "GIAO_VIEN" | "HE_THONG" }[];
  diemChuaKhop: string[];
  canHoiThem: string[];
}

export interface ProposalReview {
  tomTat: string;
  tieuChi: { tieuChi: string; ketQua: "DAT" | "CHUA_DAT" | "CAN_XEM"; ghiChu: string }[];
  gopYChoGiaoVien: string[];
}

export interface AiFeatureSetting { key: string; label: string; scheduled: boolean; enabled: boolean }
export interface AiUsageRow {
  feature: string; label: string; model: string; calls: number;
  inputTokens: number; outputTokens: number; cacheReadTokens: number; cacheWriteTokens: number;
}
export interface AiFlag {
  id: string; sourceType: "MESSAGE" | "REVIEW"; sourceId: string; category: string; severity: "CAO" | "TRUNG_BINH" | "THAP";
  reason: string; excerpt: string; status: "OPEN" | "RESOLVED" | "DISMISSED"; createdAt: string;
}
export interface AiHandoff {
  id: string; userId: string; userEmail: string | null; userName: string | null; role: string; summary: string;
  status: "OPEN" | "RESOLVED"; reply: string | null; createdAt: string;
}
interface Page<T> { items: T[]; total: number; page: number; pageSize: number }

const post = <T,>(endpoint: string, body: object = {}) => apiClient<T>(endpoint, { method: "POST", body: JSON.stringify(body) });
const patch = <T,>(endpoint: string, body: object) => apiClient<T>(endpoint, { method: "PATCH", body: JSON.stringify(body) });

export const aiAssistApi = {
  incidentRead: (incidentId: string) => post<IncidentReading>(`/admin/incident-reports/${incidentId}/ai/read`),
  proposalReview: (proposalId: string) => post<ProposalReview>(`/admin/course-proposals/${proposalId}/ai/review`),
  csvMapping: (headers: string[]) => post<{ items: { header: string; column: string | null }[] }>("/verifier/nominations/ai/csv-mapping", { headers }),
  commentDraft: (classId: string, studentId: string, notes: string) =>
    post<{ academicResult: string; strengths: string; improvements: string; nextSteps: string }>(`/teacher/classes/${classId}/students/${studentId}/ai/comment-draft`, { notes }),
  sendComment: (classId: string, studentId: string, text: string) =>
    post<{ sent: boolean }>(`/teacher/classes/${classId}/students/${studentId}/comment`, { text }),
  handoffDraft: (messages: { role: "user" | "assistant"; content: string }[]) => post<{ tomTat: string }>("/ai/chat/handoff-draft", { messages }),
  handoff: (summary: string) => post<{ id: string }>("/ai/chat/handoff", { summary }),
  settings: () => apiClient<{ mode: string | null; model: string; features: AiFeatureSetting[] }>("/admin/ai/settings"),
  setFeature: (key: string, enabled: boolean) =>
    patch<{ mode: string | null; model: string; features: AiFeatureSetting[] }>(`/admin/ai/features/${key}`, { enabled }),
  usage: (days: number) => apiClient<{ days: number; items: AiUsageRow[] }>(`/admin/ai/usage?days=${days}`),
  flags: (status: string, page: number) => apiClient<Page<AiFlag>>(`/admin/ai/flags?status=${status}&page=${page}`),
  resolveFlag: (id: string, body: { status: "RESOLVED" | "DISMISSED"; hide?: boolean; note?: string }) => patch<{ id: string }>(`/admin/ai/flags/${id}`, body),
  handoffs: (status: string, page: number) => apiClient<Page<AiHandoff>>(`/admin/ai/handoffs?status=${status}&page=${page}`),
  resolveHandoff: (id: string, reply: string) => patch<{ id: string }>(`/admin/ai/handoffs/${id}`, { reply }),

  lessonDraft: (sessionId: string) => post<LessonDraft>(`/teacher/sessions/${sessionId}/ai/lesson-draft`),
  summaryDraft: (sessionId: string, notes: string) => post<{ tomTat: string }>(`/teacher/sessions/${sessionId}/ai/summary-draft`, { notes }),
  sendSummary: (sessionId: string, text: string) => post<{ sentTo: number }>(`/teacher/sessions/${sessionId}/summary`, { text }),
  transparencyDraft: (campaignId: string) =>
    post<{ summaryContent: string; communityMessage: string }>(`/admin/campaigns/${campaignId}/transparency/ai-draft`),
  classQuality: (classId: string) => post<ClassQualityReview>(`/admin/classes/${classId}/ai/quality-review`),
  triageReports: () => post<{ items: TriagedReport[] }>("/admin/reports/ai/triage"),
};

/** Lesson draft as plain text the teacher can edit and copy into their own document. */
export const lessonDraftToText = (draft: LessonDraft) =>
  [
    "MỤC TIÊU",
    ...draft.mucTieu.map((item) => `- ${item}`),
    "",
    "HOẠT ĐỘNG",
    ...draft.hoatDong.map((item) => `- (${item.thoiLuongPhut} phút) ${item.noiDung}`),
    "",
    "CÂU HỎI KIỂM TRA NHANH",
    ...draft.cauHoi.map((item, index) => `${index + 1}. ${item}`),
    "",
    "BÀI TẬP VỀ NHÀ",
    ...draft.baiTapVeNha.map((item) => `- ${item}`),
  ].join("\n");
