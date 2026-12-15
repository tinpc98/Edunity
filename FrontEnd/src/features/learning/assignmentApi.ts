import { apiClient } from "../../api/apiClient";

export const assignmentKeys = ["assignments"] as const;

export interface ProtectedAttachment {
  id: string;
  fileName: string;
  mimeType: string;
  size: number | null;
  downloadPath: string;
}

export interface UploadedAttachmentInput {
  storageKey: string;
  fileName: string;
  mimeType?: string;
  size?: number | null;
}

export interface AssignmentSkill {
  skillId: string;
  name: string;
}

export type AssignmentStatus = "DRAFT" | "PUBLISHED" | "CLOSED" | "ARCHIVED";

export type DisplayStateCode =
  | "NOT_SUBMITTED"
  | "OVERDUE"
  | "SUBMITTED_PENDING_GRADE"
  | "RETURNED_FOR_REVISION"
  | "GRADED_DRAFT"
  | "PUBLISHED";

export interface DisplayState {
  code: DisplayStateCode;
  label: string;
  isLate: boolean;
  lateMinutes: number;
  isOverdue: boolean;
  hasDraft: boolean;
}

export interface AssignmentStats {
  totalStudents: number;
  submittedCount: number;
  missingCount: number;
  lateCount: number;
  pendingGradeCount: number;
  gradedDraftCount: number;
  publishedCount: number;
  returnedForRevisionCount: number;
}

export interface AssignmentItem {
  id: string;
  classId: string;
  courseId: string;
  teacherId: string;
  className?: string;
  courseTitle?: string;
  classStatus?: string;
  curriculumUnitId: string | null;
  curriculumUnitTitle: string | null;
  curriculumChapter: string | null;
  sessionId: string | null;
  originalSessionId: string | null;
  sessionTitle: string | null;
  sessionNumber: number | null;
  objectiveIds: string[];
  targetSkills: AssignmentSkill[];
  title: string;
  description: string;
  instructions: string;
  attachments: ProtectedAttachment[];
  maxScore: number;
  publishAt: string | null;
  dueAt: string;
  allowLateSubmission: boolean;
  lateUntil: string | null;
  allowResubmission: boolean;
  maxAttempts: number;
  status: AssignmentStatus;
  publishedAt: string | null;
  closedAt: string | null;
  archivedAt: string | null;
  contentRevision: number;
  lockedForEdit: boolean;
  isDemo: boolean;
  stats?: AssignmentStats;
}

export interface SubmissionVersionItem {
  versionNumber: number;
  submittedAt: string;
  isLate: boolean;
  lateMinutes: number;
  textContent: string;
  studentNote: string;
  attachments: ProtectedAttachment[];
  gradeSnapshot: {
    score: number | null;
    maxScoreSnapshot: number | null;
    normalizedScore10: number | null;
    teacherFeedback: string;
    gradedAt: string | null;
    publishedAt: string | null;
  } | null;
}

export interface AssignmentSubmissionItem {
  id: string;
  assignmentId: string;
  classId: string;
  studentId: string;
  enrollmentId: string;
  workStatus: string;
  activeVersionNumber: number;
  submissionCount: number;
  versions: SubmissionVersionItem[];
  draft: {
    textContent: string;
    studentNote: string;
    attachments: ProtectedAttachment[];
    updatedAt: string | null;
  } | null;
  isLateLatest: boolean;
  lateMinutesLatest: number;
  latestSubmittedAt: string | null;
  maxScoreSnapshot: number;
  score: number | null;
  normalizedScore10: number | null;
  gradedVersionNumber: number | null;
  teacherFeedback: string;
  returnReason: string;
  resubmitDueAt: string | null;
  gradedAt: string | null;
  publishedAt: string | null;
  version: number;
}

export interface SubmissionRosterRow {
  student: {
    id: string;
    fullName: string;
    email: string | null;
    avatarUrl: string | null;
  };
  enrollmentStatus: string;
  submission: AssignmentSubmissionItem | null;
  displayState: DisplayState;
}

export interface StudentAssignmentListItem {
  assignment: AssignmentItem;
  myDisplayState: DisplayState;
  myScoreIfPublished: number | null;
  myNormalizedScore10: number | null;
  isLate: boolean;
  submissionSummary: {
    id: string;
    activeVersionNumber: number;
    latestSubmittedAt: string | null;
    returnReason: string;
    resubmitDueAt: string | null;
    publishedAt: string | null;
  } | null;
}

export interface ParentAssignmentListItem {
  assignment: AssignmentItem;
  displayState: DisplayState;
  submission: AssignmentSubmissionItem | null;
}

export interface GradeHistoryItem {
  id: string;
  submissionId: string;
  studentId: string | null;
  studentName: string | null;
  action: string;
  actorId: string | null;
  actorName: string | null;
  actorRole: string;
  previousValue: Record<string, unknown>;
  newValue: Record<string, unknown>;
  reason: string;
  createdAt: string;
}

export const ASSIGNMENT_STATUS_META: Record<AssignmentStatus, { label: string; color: string }> = {
  DRAFT: { label: "Bản nháp", color: "default" },
  PUBLISHED: { label: "Đã công bố", color: "green" },
  CLOSED: { label: "Đã đóng nhận bài", color: "orange" },
  ARCHIVED: { label: "Lưu trữ", color: "purple" },
};

export const DISPLAY_STATE_COLOR: Record<DisplayStateCode, string> = {
  NOT_SUBMITTED: "default",
  OVERDUE: "red",
  SUBMITTED_PENDING_GRADE: "blue",
  RETURNED_FOR_REVISION: "volcano",
  GRADED_DRAFT: "gold",
  PUBLISHED: "green",
};

export const GRADE_HISTORY_ACTION_LABEL: Record<string, string> = {
  INITIAL_PUBLISH: "Công bố điểm lần đầu",
  SCORE_UPDATED: "Điều chỉnh điểm sau công bố",
  WEIGHT_CHANGED: "Thay đổi trọng số",
  FINAL_SUMMARY_ADJUSTED: "Điều chỉnh tổng kết",
  ADMIN_EDIT_UNLOCKED: "Mở khóa chỉnh sửa điểm",
};

export async function downloadProtectedFile(downloadPath: string, fileName: string) {
  const blob = await apiClient<Blob>(downloadPath, { responseType: "blob", cache: "no-store" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = fileName || "tai-lieu";
  link.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export async function uploadPrivateAttachment(
  file: File,
  purpose: "ASSIGNMENT_ATTACHMENT" | "SUBMISSION_FILE"
): Promise<UploadedAttachmentInput> {
  const formData = new FormData();
  formData.append("purpose", purpose);
  formData.append("file", file);
  const res = await apiClient<{ storageKey: string; mimeType: string; size: number }>("/uploads/private", {
    method: "POST",
    body: formData,
  });
  return {
    storageKey: res.storageKey,
    fileName: file.name,
    mimeType: res.mimeType,
    size: res.size,
  };
}

export const assignmentApi = {
  // Teacher / Admin
  listClassAssignments: (classId: string, params?: { status?: string; sessionId?: string; page?: number; pageSize?: number }) => {
    const qs = new URLSearchParams();
    if (params?.status) qs.set("status", params.status);
    if (params?.sessionId) qs.set("sessionId", params.sessionId);
    if (params?.page) qs.set("page", String(params.page));
    if (params?.pageSize) qs.set("pageSize", String(params.pageSize));
    const suffix = qs.toString() ? `?${qs.toString()}` : "";
    return apiClient<{
      items: AssignmentItem[];
      total: number;
      summary: { totalAssignments: number; publishedAssignments: number; draftAssignments: number; enrolledStudents: number };
    }>(`/teacher/classes/${classId}/assignments${suffix}`);
  },
  adminListClassAssignments: (classId: string, params?: { status?: string; page?: number; pageSize?: number }) => {
    const qs = new URLSearchParams();
    if (params?.status) qs.set("status", params.status);
    if (params?.page) qs.set("page", String(params.page));
    if (params?.pageSize) qs.set("pageSize", String(params.pageSize));
    const suffix = qs.toString() ? `?${qs.toString()}` : "";
    return apiClient<{
      items: AssignmentItem[];
      total: number;
      summary: { totalAssignments: number; publishedAssignments: number; draftAssignments: number; enrolledStudents: number };
    }>(`/admin/classes/${classId}/assignments${suffix}`);
  },
  createAssignment: (classId: string, body: Record<string, unknown>) =>
    apiClient<AssignmentItem>(`/teacher/classes/${classId}/assignments`, {
      method: "POST",
      body: JSON.stringify(body),
    }),
  updateAssignment: (assignmentId: string, body: Record<string, unknown>) =>
    apiClient<AssignmentItem>(`/teacher/assignments/${assignmentId}`, {
      method: "PATCH",
      body: JSON.stringify(body),
    }),
  deleteAssignment: (assignmentId: string) =>
    apiClient<{ deleted: boolean }>(`/teacher/assignments/${assignmentId}`, { method: "DELETE" }),
  transitionStatus: (assignmentId: string, action: "PUBLISH" | "CLOSE" | "ARCHIVE") =>
    apiClient<AssignmentItem>(`/teacher/assignments/${assignmentId}/publish`, {
      method: "POST",
      body: JSON.stringify({ action }),
    }),
  getSubmissionsRoster: (assignmentId: string, filter?: string) => {
    const suffix = filter && filter !== "ALL" ? `?filter=${encodeURIComponent(filter)}` : "";
    return apiClient<{
      assignment: AssignmentItem;
      stats: AssignmentStats & { notSubmittedCount: number };
      roster: SubmissionRosterRow[];
    }>(`/teacher/assignments/${assignmentId}/submissions${suffix}`);
  },
  gradeSubmission: (submissionId: string, body: Record<string, unknown>) =>
    apiClient<{ submission: AssignmentSubmissionItem; displayState: DisplayState }>(
      `/teacher/submissions/${submissionId}/grade`,
      { method: "POST", body: JSON.stringify(body) }
    ),
  bulkPublishGrades: (assignmentId: string, submissionIds?: string[]) =>
    apiClient<{ publishedCount: number }>(`/teacher/assignments/${assignmentId}/publish-grades`, {
      method: "POST",
      body: JSON.stringify(submissionIds ? { submissionIds } : {}),
    }),
  getGradeHistory: (assignmentId: string) =>
    apiClient<{ items: GradeHistoryItem[] }>(`/teacher/assignments/${assignmentId}/grade-history`),

  // Student
  listStudentAssignments: (params?: { classId?: string; sessionId?: string; statusFilter?: string; page?: number; pageSize?: number }) => {
    const qs = new URLSearchParams();
    if (params?.classId) qs.set("classId", params.classId);
    if (params?.sessionId) qs.set("sessionId", params.sessionId);
    if (params?.statusFilter && params.statusFilter !== "ALL") qs.set("statusFilter", params.statusFilter);
    if (params?.page) qs.set("page", String(params.page));
    if (params?.pageSize) qs.set("pageSize", String(params.pageSize));
    const suffix = qs.toString() ? `?${qs.toString()}` : "";
    return apiClient<{
      items: StudentAssignmentListItem[];
      total: number;
      summary: { total: number; todo: number; overdue: number; pendingGrade: number; published: number; returnedForRevision: number };
    }>(`/student/assignments${suffix}`);
  },
  listStudentClassAssignments: (classId: string, params?: { sessionId?: string }) => {
    const qs = new URLSearchParams();
    if (params?.sessionId) qs.set("sessionId", params.sessionId);
    const suffix = qs.toString() ? `?${qs.toString()}` : "";
    return apiClient<{
      items: StudentAssignmentListItem[];
      total: number;
      summary: { total: number; todo: number; overdue: number; pendingGrade: number; published: number; returnedForRevision: number };
    }>(`/student/classes/${classId}/assignments${suffix}`);
  },
  getStudentAssignmentDetail: (assignmentId: string) =>
    apiClient<{ assignment: AssignmentItem; submission: AssignmentSubmissionItem | null; displayState: DisplayState }>(
      `/student/assignments/${assignmentId}`
    ),
  saveStudentDraft: (assignmentId: string, body: { textContent: string; studentNote?: string; attachments?: UploadedAttachmentInput[] }) =>
    apiClient<{ submission: AssignmentSubmissionItem; displayState: DisplayState }>(
      `/student/assignments/${assignmentId}/draft`,
      { method: "PUT", body: JSON.stringify(body) }
    ),
  submitAssignment: (
    assignmentId: string,
    body: { textContent: string; studentNote?: string; attachments?: UploadedAttachmentInput[] },
    idempotencyKey: string
  ) =>
    apiClient<{ submission: AssignmentSubmissionItem; displayState: DisplayState; deduplicated: boolean }>(
      `/student/assignments/${assignmentId}/submissions`,
      {
        method: "POST",
        headers: { "Idempotency-Key": idempotencyKey },
        body: JSON.stringify(body),
      }
    ),

  // Parent
  listParentChildAssignments: (studentId: string, params?: { classId?: string; sessionId?: string; status?: string; page?: number; pageSize?: number; compact?: boolean }) => {
    const qs = new URLSearchParams();
    if (params?.classId) qs.set("classId", params.classId);
    if (params?.sessionId) qs.set("sessionId", params.sessionId);
    if (params?.status) qs.set("status", params.status);
    if (params?.page) qs.set("page", String(params.page));
    if (params?.pageSize) qs.set("pageSize", String(params.pageSize));
    if (params?.compact) qs.set("compact", "true");
    const suffix = qs.toString() ? `?${qs.toString()}` : "";
    return apiClient<{
      items: ParentAssignmentListItem[];
      total: number;
      summary: { total: number; submitted: number; notSubmitted: number; overdue: number; published: number };
    }>(`/parent/children/${encodeURIComponent(studentId)}/assignments${suffix}`);
  },
};
