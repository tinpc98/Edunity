import { apiClient } from "../../api/apiClient";

export const gradebookKeys = ["gradebook"] as const;

export type MissingPolicy = "EXCLUDE_WITH_FLAG" | "ZERO_AFTER_DEADLINE";

export const MISSING_POLICY_LABELS: Record<MissingPolicy, string> = {
  EXCLUDE_WITH_FLAG: "Không tính bài thiếu, gắn cờ nhắc hoàn thành (Mặc định)",
  ZERO_AFTER_DEADLINE: "Tính 0 điểm sau hạn cho bài mới công bố",
};

export interface GradebookConfigItem {
  id?: string;
  classId: string;
  teacherId: string | null;
  assignmentWeight: number;
  testWeight: number;
  attendanceWeight: number;
  scaleMax: number;
  roundingDecimals: number;
  missingPolicy: MissingPolicy;
  missingPolicyEffectiveFrom: string | null;
  multipleAttemptPolicy: "LATEST" | "HIGHEST";
  effectiveFrom: string | null;
  postFinalizeEditWindowDays: number;
  firstFinalizedAt: string | null;
  editWindowEndsAt?: string | null;
  editUnlockUntil: string | null;
  editUnlockReason: string;
  canEditGrades?: boolean;
  isFinalized: boolean;
  finalizedAt: string | null;
  version: number;
}

export interface GradebookColumn {
  id: string;
  kind: "ASSIGNMENT" | "ASSESSMENT";
  title: string;
  maxScore: number;
  sessionId?: string | null;
  sessionNumber?: number | null;
  dueAt?: string;
  closeAt?: string;
  status: string;
  archived: boolean;
}

export interface GradebookCell {
  kind: "ASSIGNMENT" | "ASSESSMENT";
  itemId: string;
  submissionId?: string;
  attemptId?: string;
  versionNumber?: number;
  attemptNumber?: number;
  state: string;
  stateLabel: string;
  score: number | null;
  maxScore: number;
  normalizedScore10: number | null;
  draftScore?: number | null;
  isDraft?: boolean;
  isLate?: boolean;
  policyZero?: boolean;
  publishedAt?: string | null;
}

export interface ProgressReviewItem {
  id: string;
  classId: string;
  studentId: string;
  reviewType: "PERIODIC" | "FINAL_SUMMARY";
  periodLabel: string;
  status: "DRAFT" | "PUBLISHED" | "REVISED";
  metricsSnapshot: {
    assignmentAverage10: number | null;
    testAverage10: number | null;
    finalScore10: number | null;
    isProvisional?: boolean;
    completedAssignments: number;
    totalAssignments: number;
    completedAssessments: number;
    totalAssessments: number;
    attendanceRate: number | null;
    sessionsCompleted?: number;
    sessionsPresent?: number;
    sessionsLate?: number;
    sessionsPartial?: number;
    sessionsAbsent?: number;
    sessionsExcused?: number;
    sessionsUnrecorded?: number;
    weightsSnapshot: { assignmentWeight: number; testWeight: number; missingPolicy: string };
  } | null;
  academicKnowledge: string;
  taskCompletion: string;
  studyAttitude: string;
  progressSummary: string;
  teacherComment: string;
  strengths: string[];
  areasToImprove: string[];
  practicePlan: string;
  draftRevision?: Partial<Pick<ProgressReviewItem,
    "periodLabel" | "academicKnowledge" | "taskCompletion" | "studyAttitude" | "progressSummary" |
    "teacherComment" | "strengths" | "areasToImprove" | "practicePlan"
  >> | null;
  needsUpdate: boolean;
  needsUpdateReason: string;
  isFinalized: boolean;
  firstPublishedAt: string | null;
  publishedAt: string | null;
  version: number;
  revisionHistory: Array<{
    version: number;
    publishedAt: string;
    reason: string;
    teacherComment: string;
    finalScore10: number | null;
  }>;
}

export interface GradebookRow {
  student: { id: string; fullName: string; email: string | null };
  enrollmentId: string | null;
  enrollmentStatus: string | null;
  cells: Record<string, GradebookCell>;
  assignmentAverage10: number | null;
  testAverage10: number | null;
  finalScore10: number | null;
  isProvisional: boolean;
  provisionalReason: string | null;
  assignmentCompletion: {
    completed: number;
    total: number;
    missing: number;
    pendingGrade: number;
    draftGrade: number;
    rate: number | null;
  };
  assessmentCompletion: {
    completed: number;
    total: number;
    missing: number;
    pendingGrade: number;
    draftGrade: number;
    rate: number | null;
  };
  attendance: {
    sessionsCompleted: number;
    present: number;
    late: number;
    partial: number;
    absent: number;
    excused: number;
    unrecorded: number;
    attendanceRate: number | null;
  };
  evaluations: {
    publishedCount: number;
    missingCount: number;
    needsReviewCount: number;
  };
  finalizationChecklist: {
    canFinalize: boolean;
    blockers: string[];
  };
  finalSummary: ProgressReviewItem | null;
  periodicReviewsCount: number;
  latestPeriodicReview: ProgressReviewItem | null;
}

export interface ClassGradebookResponse {
  classInfo: { id: string; className: string; courseTitle: string; status: string; isDemo: boolean };
  finalReviewReadiness?: { canReview: boolean; completedCount: number; totalCount: number; pendingCount?: number; reason?: string | null };
  config: GradebookConfigItem;
  columns: GradebookColumn[];
  rows: GradebookRow[];
  summary: {
    totalStudents: number;
    finalizedStudents: number;
    needsUpdateStudents: number;
    readyToFinalizeStudents: number;
  };
}

export interface PersonalGradebookResponse {
  classInfo: { id: string; className: string; courseTitle: string; status: string; isDemo: boolean };
  weights: { assignmentWeight: number; testWeight: number; missingPolicy: string };
  assignmentAverage10: number | null;
  testAverage10: number | null;
  finalScore10: number | null;
  isFinalized: boolean;
  isProvisional: boolean;
  provisionalReason: string | null;
  assignmentCompletion: GradebookRow["assignmentCompletion"];
  assessmentCompletion: GradebookRow["assessmentCompletion"];
  attendance: GradebookRow["attendance"];
  items: Array<GradebookColumn & GradebookCell>;
  finalReview: ProgressReviewItem | null;
  periodicReviews: ProgressReviewItem[];
}

export interface GradeHistoryRecord {
  id: string;
  studentName: string | null;
  entityType: string;
  action: string;
  actorName: string | null;
  actorRole: string;
  reason: string;
  createdAt: string;
}

export async function downloadGradebookXlsx(classId: string, roleScope: "teacher" | "admin" = "teacher") {
  const prefix = roleScope === "admin" ? "admin" : "teacher";
  const blob = await apiClient<Blob>(`/${prefix}/classes/${encodeURIComponent(classId)}/gradebook/export`, {
    responseType: "blob",
    cache: "no-store",
  });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = `BangDiem_${classId}.xlsx`;
  link.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export const gradebookApi = {
  getClassGradebook(classId: string, roleScope: "teacher" | "admin" = "teacher") {
    const prefix = roleScope === "admin" ? "admin" : "teacher";
    return apiClient<ClassGradebookResponse>(`/${prefix}/classes/${encodeURIComponent(classId)}/gradebook`);
  },

  updateConfig(
    classId: string,
    payload: {
      assignmentWeight: number;
      testWeight: number;
      missingPolicy: MissingPolicy;
      reason: string;
      version?: number;
    }
  ) {
    return apiClient<GradebookConfigItem>(`/teacher/classes/${encodeURIComponent(classId)}/gradebook-config`, {
      method: "PUT",
      body: JSON.stringify(payload),
    });
  },

  saveProgressReview(classId: string, payload: Record<string, unknown>) {
    return apiClient<ProgressReviewItem>(`/teacher/classes/${encodeURIComponent(classId)}/progress-reviews`, {
      method: "POST",
      body: JSON.stringify(payload),
    });
  },

  getPeriodicReviews(classId: string, studentId: string) {
    const query = new URLSearchParams({ studentId, reviewType: "PERIODIC" });
    return apiClient<{ items: ProgressReviewItem[] }>(
      `/teacher/classes/${encodeURIComponent(classId)}/progress-reviews?${query}`
    );
  },

  bulkFinalize(classId: string, payload: { defaultComment: string; defaultPracticePlan?: string; reason?: string }) {
    return apiClient<{ finalizedCount: number; skipped: Array<{ studentId: string; fullName: string; reasons: string[] }> }>(
      `/teacher/classes/${encodeURIComponent(classId)}/gradebook/finalize-bulk`,
      { method: "POST", body: JSON.stringify(payload) }
    );
  },

  getGradeHistory(classId: string, roleScope: "teacher" | "admin" = "teacher", page = 1) {
    const prefix = roleScope === "admin" ? "admin" : "teacher";
    return apiClient<{ items: GradeHistoryRecord[]; total: number }>(
      `/${prefix}/classes/${encodeURIComponent(classId)}/grade-history?page=${page}`
    );
  },

  adminUnlockEdit(classId: string, payload: { reason: string; expiresInHours?: number }) {
    return apiClient<{ classId: string; editUnlockUntil: string; reason: string }>(
      `/admin/learning/classes/${encodeURIComponent(classId)}/gradebook-unlock`,
      { method: "POST", body: JSON.stringify(payload) }
    );
  },

  getStudentClassGrades(classId: string) {
    return apiClient<PersonalGradebookResponse>(`/student/classes/${encodeURIComponent(classId)}/grades`);
  },

  getParentChildClassGrades(studentId: string, classId: string) {
    return apiClient<PersonalGradebookResponse>(
      `/parent/children/${encodeURIComponent(studentId)}/classes/${encodeURIComponent(classId)}/grades`
    );
  },
};
