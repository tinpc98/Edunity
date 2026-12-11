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

const post = <T,>(endpoint: string, body: object = {}) => apiClient<T>(endpoint, { method: "POST", body: JSON.stringify(body) });

export const aiAssistApi = {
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
