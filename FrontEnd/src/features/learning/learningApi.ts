import { apiClient } from "../../api/apiClient";

export type LearningSkill = { skillId: string; name: string };
export type LearningObjective = { _id: string; title: string };
export interface CurriculumUnit {
  _id: string;
  unitOrder: number;
  title: string;
  description?: string;
  chapter?: string;
  topics?: string[];
  learningObjectives?: string;
  objectives?: LearningObjective[];
  skills?: LearningSkill[];
  expectedSessions?: number | null;
  durationMinutes?: number | null;
}
export type PlannedLearningSession = {
  id: string; title: string; sessionNumber?: number; status: string; startDatetime: string;
  attendance?: string | null; published: boolean; taughtContent?: string; materialsCount: number;
  assignmentsCount?: number; assessmentsCount?: number; summary?: string;
};
export interface CurriculumOverview {
  syllabusVersion: { id: string; versionNumber: number; title: string; summary?: string } | null;
  units: (CurriculumUnit & { sessions: PlannedLearningSession[] })[];
  unmappedSessions: PlannedLearningSession[];
  isDemo: boolean;
  progress: { total: number; completed: number } | null;
}
export interface SessionStudyContent {
  title?: string;
  curriculumUnitId?: string | null;
  content?: string;
  preparation?: string;
  review?: string;
}
type SessionLearning = {
  id: string; title: string; status: string; unit?: CurriculumUnit | null; startDatetime?: string; endDatetime?: string;
  content: SessionStudyContent | null; publishedAt: string | null; revision?: number; attendance?: string | null;
};
export type Version = { _id: string; title: string; summary?: string; status: "DRAFT" | "PUBLISHED" | "ARCHIVED"; versionNumber: number };
export type UnitUpdate = Partial<Omit<CurriculumUnit, "_id" | "objectives" | "skills">> & { objectives?: { id?: string; title: string }[]; skillIds?: string[] };

const roleQuery = (studentId?: string) => studentId ? `?studentId=${encodeURIComponent(studentId)}` : "";
const versionsUrl = (courseId: string) => `/admin/courses/${courseId}/syllabus-versions`;
const write = <T = unknown>(path: string, method: string, payload?: object) =>
  apiClient<T>(path, { method, ...(payload && { body: JSON.stringify(payload) }) });
export const learningKeys = ["learning"] as const;

export const learningApi = {
  syllabus: (classId: string) => apiClient<{ title: string; summary?: string; versionNumber: number; units: CurriculumUnit[] }>(`/classes/${classId}/syllabus`),
  overview: (classId: string, studentId?: string) => apiClient<CurriculumOverview>(`/classes/${classId}/curriculum-overview${roleQuery(studentId)}`),
  sessionSummaries: (classId: string, studentId?: string) =>
    apiClient<{ sessions: PlannedLearningSession[] }>(
      `/classes/${classId}/curriculum-overview?brief=true${studentId ? `&studentId=${encodeURIComponent(studentId)}` : ""}`
    ),
  session: (sessionId: string, studentId?: string) => apiClient<SessionLearning>(`/sessions/${sessionId}/learning-content${roleQuery(studentId)}`),
  saveSession: (sessionId: string, learning: SessionStudyContent & { revision: number; publish: boolean }) =>
    write(`/teacher/sessions/${sessionId}`, "PATCH", { learning }),
  versions: (courseId: string) => apiClient<{ versions: Version[] }>(versionsUrl(courseId)),
  version: (courseId: string, id: string) => apiClient<Version & { units: CurriculumUnit[] }>(`${versionsUrl(courseId)}/${id}`),
  createVersion: (courseId: string, body: { title: string; cloneFromVersionId?: string }) => write<Version>(versionsUrl(courseId), "POST", body),
  updateVersion: (courseId: string, id: string, body: { title: string; summary?: string }) => write(`${versionsUrl(courseId)}/${id}`, "PATCH", body),
  transition: (courseId: string, id: string, action: "publish" | "archive") => write(`${versionsUrl(courseId)}/${id}/${action}`, "POST"),
  saveUnit: (courseId: string, id: string, body: UnitUpdate, unitId?: string) =>
    write(`${versionsUrl(courseId)}/${id}/units${unitId ? `/${unitId}` : ""}`, unitId ? "PATCH" : "POST", body),
  deleteUnit: (courseId: string, id: string, unitId: string) => write(`${versionsUrl(courseId)}/${id}/units/${unitId}`, "DELETE"),
  skills: (subjectId: string) => apiClient<{ learningSkills?: { _id: string; name: string }[] }>(`/subjects/${subjectId}`),
  addSkill: (subjectId: string, name: string) => write(`/admin/subjects/${subjectId}`, "PATCH", { addLearningSkill: name }),
  attach: (classId: string, syllabusVersionId: string) => write(`/admin/classes/${classId}/syllabus`, "PUT", { syllabusVersionId }),
};
