import { apiClient } from "../../api/apiClient";

export const evaluationKeys = ["session-evaluations"] as const;

export type MasteryLevel =
  | "VERY_GOOD"
  | "GOOD_UNDERSTANDING"
  | "AVERAGE"
  | "NEEDS_CONSOLIDATION"
  | "NEEDS_SUPPORT"
  | "NOT_EVALUATED"
  | "GOOD"
  | "ACHIEVED"
  | "PARTIAL"
  | "NOT_ACHIEVED";

export type AttitudeLevel =
  | "VERY_ACTIVE"
  | "ACTIVE"
  | "MEETS_REQUIREMENTS"
  | "NEEDS_IMPROVEMENT"
  | "NEEDS_MORE_PRACTICE"
  | "NOT_EVALUATED"
  | "GOOD"
  | "ACHIEVED"
  | "PARTIAL"
  | "NOT_ACHIEVED";

export type EvaluationStatus =
  | "PENDING"
  | "DRAFT"
  | "PUBLISHED"
  | "NOT_EVALUATED_ABSENT"
  | "EXCUSED_TRANSFER_OUT";

export const MASTERY_NEW_LEVELS: MasteryLevel[] = [
  "VERY_GOOD",
  "GOOD_UNDERSTANDING",
  "AVERAGE",
  "NEEDS_CONSOLIDATION",
  "NEEDS_SUPPORT",
];

export const ATTITUDE_NEW_LEVELS: AttitudeLevel[] = [
  "VERY_ACTIVE",
  "ACTIVE",
  "MEETS_REQUIREMENTS",
  "NEEDS_IMPROVEMENT",
  "NEEDS_MORE_PRACTICE",
];

export const MASTERY_LABELS: Record<MasteryLevel, string> = {
  VERY_GOOD: "Tiếp thu rất tốt",
  GOOD_UNDERSTANDING: "Tiếp thu tốt",
  AVERAGE: "Tiếp thu ở mức trung bình",
  NEEDS_CONSOLIDATION: "Cần củng cố kiến thức",
  NEEDS_SUPPORT: "Cần hỗ trợ thêm",
  NOT_EVALUATED: "Chưa đánh giá",
  // Legacy labels preserved for historical evaluations
  GOOD: "Tốt",
  ACHIEVED: "Đạt",
  PARTIAL: "Đạt một phần",
  NOT_ACHIEVED: "Chưa đạt",
};

export const MASTERY_COLORS: Record<MasteryLevel, string> = {
  VERY_GOOD: "green",
  GOOD_UNDERSTANDING: "teal",
  AVERAGE: "blue",
  NEEDS_CONSOLIDATION: "gold",
  NEEDS_SUPPORT: "orange",
  NOT_EVALUATED: "default",
  GOOD: "green",
  ACHIEVED: "cyan",
  PARTIAL: "gold",
  NOT_ACHIEVED: "red",
};

export const ATTITUDE_LABELS: Record<AttitudeLevel, string> = {
  VERY_ACTIVE: "Rất tích cực",
  ACTIVE: "Tích cực",
  MEETS_REQUIREMENTS: "Đạt yêu cầu",
  NEEDS_IMPROVEMENT: "Cần cải thiện",
  NEEDS_MORE_PRACTICE: "Cần rèn luyện thêm",
  NOT_EVALUATED: "Chưa đánh giá",
  // Legacy labels preserved for historical evaluations
  GOOD: "Tốt",
  ACHIEVED: "Đạt",
  PARTIAL: "Đạt một phần",
  NOT_ACHIEVED: "Chưa đạt",
};

export const ATTITUDE_COLORS: Record<AttitudeLevel, string> = {
  VERY_ACTIVE: "green",
  ACTIVE: "teal",
  MEETS_REQUIREMENTS: "blue",
  NEEDS_IMPROVEMENT: "gold",
  NEEDS_MORE_PRACTICE: "orange",
  NOT_EVALUATED: "default",
  GOOD: "green",
  ACHIEVED: "cyan",
  PARTIAL: "gold",
  NOT_ACHIEVED: "red",
};

export const EVALUATION_STATUS_COLORS: Record<EvaluationStatus, string> = {
  PENDING: "gold",
  DRAFT: "blue",
  PUBLISHED: "green",
  NOT_EVALUATED_ABSENT: "default",
  EXCUSED_TRANSFER_OUT: "purple",
};

export interface EvaluationSkillRef {
  skillId: string;
  name: string;
}

export interface SessionEvaluationEvidence {
  assignments: Array<{
    assignmentId: string;
    submissionId?: string;
    title: string;
    state: string;
    stateLabel: string;
    isLate?: boolean;
    publishedScore: number | null;
    maxScore: number;
    normalizedScore10: number | null;
    draftScore: number | null;
    isDraft: boolean;
  }>;
  assessments: Array<{
    assessmentId: string;
    attemptId?: string;
    attemptNumber?: number;
    title: string;
    state: string;
    stateLabel: string;
    publishedScore: number | null;
    maxScore: number;
    normalizedScore10: number | null;
    draftScore: number | null;
    isDraft: boolean;
  }>;
}

export interface StaffEvaluationDetail {
  id: string | null;
  status: EvaluationStatus;
  statusLabel: string;
  attendanceStatusSnapshot: string;
  attendanceLabel: string;
  attendanceDurationSeconds: number | null;
  attendancePercentageSnapshot: number | null;
  masteryLevel: MasteryLevel | null;
  masteryLabel: string | null;
  objectiveCompletionLevel: MasteryLevel | null;
  attitudeLevel: AttitudeLevel | null;
  attitudeLabel?: string | null;
  notEvaluatedReason: string;
  objectiveIds: string[];
  skillsAchieved: EvaluationSkillRef[];
  improvementAreas: string[];
  personalComment: string;
  nextPracticeContent: string;
  hasDraftRevision: boolean;
  draftRevision: {
    masteryLevel?: MasteryLevel | null;
    objectiveCompletionLevel?: MasteryLevel | null;
    attitudeLevel?: MasteryLevel | null;
    notEvaluatedReason?: string;
    objectiveIds?: string[];
    skillsAchieved?: EvaluationSkillRef[];
    improvementAreas?: string[];
    personalComment?: string;
    nextPracticeContent?: string;
    savedAt?: string | null;
  } | null;
  needsReview: boolean;
  needsReviewReason: string;
  draftSavedAt: string | null;
  publishedAt: string | null;
  editHistory: Array<{
    editedBy: string;
    editedAt: string;
    reason: string;
    previousMasteryLevel: string | null;
    newMasteryLevel: string | null;
    previousComment: string;
    newComment: string;
  }>;
  version: number;
}

export interface StaffEvaluationRow {
  student: { id: string; fullName: string; email: string | null };
  enrollmentId: string | null;
  evaluation: StaffEvaluationDetail;
  evidence: SessionEvaluationEvidence;
}

export interface SessionEvaluationWorkspaceResponse {
  session: {
    id: string;
    classId: string;
    className: string;
    title: string;
    sessionNumber: number | null;
    status: string;
    endedAt: string | null;
    overdue24h: boolean;
    isDemo: boolean;
  };
  academicContext: {
    curriculumUnitId: string | null;
    curriculumUnitTitle: string | null;
    curriculumChapter: string | null;
    objectives: Array<{ objectiveId: string; title: string; description: string }>;
    subjectSkills: EvaluationSkillRef[];
  };
  stats: {
    totalStudents: number;
    eligible: number;
    evaluated: number;
    draft: number;
    pending: number;
    absent: number;
    needsReview: number;
  };
  items: StaffEvaluationRow[];
}

export interface ClassEvaluationSummarySession {
  sessionId: string;
  title: string;
  sessionNumber: number | null;
  endedAt: string | null;
  totalStudents: number;
  eligibleCount: number;
  evaluatedCount: number;
  draftCount: number;
  missingCount: number;
  absentCount: number;
  needsReviewCount: number;
  overdue24h: boolean;
  completed: boolean;
}

export interface ClassEvaluationSummaryResponse {
  classId: string;
  className: string;
  isDemo: boolean;
  summary: {
    completedSessionsCount: number;
    overdueSessionsCount: number;
    incompleteSessionsCount: number;
    totalEligible: number;
    totalPublished: number;
    totalMissing: number;
    completionRate: number;
  };
  sessions: ClassEvaluationSummarySession[];
}

export interface LearnerEvaluationItem {
  id: string;
  sessionId: string;
  sessionTitle: string | null;
  sessionNumber: number | null;
  sessionEndedAt: string | null;
  classId: string;
  className: string | null;
  courseTitle: string | null;
  teacherName: string;
  status: EvaluationStatus;
  statusLabel: string;
  attendanceStatusSnapshot: string;
  attendanceLabel: string;
  masteryLevel: MasteryLevel | null;
  masteryLabel: string | null;
  objectiveCompletionLevel: MasteryLevel | null;
  objectiveCompletionLabel: string | null;
  attitudeLevel: AttitudeLevel | null;
  attitudeLabel: string | null;
  notEvaluatedReason: string;
  skillsAchieved: EvaluationSkillRef[];
  improvementAreas: string[];
  personalComment: string;
  nextPracticeContent: string;
  publishedAt: string | null;
}

function buildQuery(params?: Record<string, string | number | undefined>): string {
  if (!params) return "";
  const qs = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) {
    if (v !== undefined && v !== "") qs.set(k, String(v));
  }
  const str = qs.toString();
  return str ? `?${str}` : "";
}

export const sessionEvaluationApi = {
  getClassSummary(classId: string, roleScope: "teacher" | "admin" = "teacher") {
    const prefix = roleScope === "admin" ? "admin" : "teacher";
    return apiClient<ClassEvaluationSummaryResponse>(
      `/${prefix}/classes/${encodeURIComponent(classId)}/evaluations/summary`
    );
  },

  getSessionWorkspace(sessionId: string, roleScope: "teacher" | "admin" = "teacher") {
    const prefix = roleScope === "admin" ? "admin" : "teacher";
    return apiClient<SessionEvaluationWorkspaceResponse>(
      `/${prefix}/sessions/${encodeURIComponent(sessionId)}/evaluations`
    );
  },

  upsertSessionEvaluations(
    sessionId: string,
    payload: {
      action: "SAVE_DRAFT" | "PUBLISH";
      evaluations: Array<Record<string, unknown>>;
    }
  ) {
    return apiClient<{
      updatedCount: number;
      publishedCount: number;
      skippedIncomplete: Array<{ studentId: string; reason: string }>;
      stats: SessionEvaluationWorkspaceResponse["stats"];
    }>(`/teacher/sessions/${encodeURIComponent(sessionId)}/evaluations`, {
      method: "PUT",
      body: JSON.stringify(payload),
    });
  },

  updateSingleEvaluation(evaluationId: string, payload: Record<string, unknown>) {
    return apiClient<StaffEvaluationDetail>(
      `/teacher/session-evaluations/${encodeURIComponent(evaluationId)}`,
      { method: "PATCH", body: JSON.stringify(payload) }
    );
  },

  // Student
  listStudentClassEvaluations(classId: string, params?: { page?: number; pageSize?: number }) {
    return apiClient<{ items: LearnerEvaluationItem[]; total: number }>(
      `/student/classes/${encodeURIComponent(classId)}/evaluations${buildQuery(params)}`
    );
  },

  getStudentSessionEvaluation(sessionId: string) {
    return apiClient<{ evaluation: LearnerEvaluationItem | null }>(
      `/student/sessions/${encodeURIComponent(sessionId)}/evaluation`
    );
  },

  // Parent
  listParentChildEvaluations(
    studentId: string,
    params?: { classId?: string; sessionId?: string; page?: number; pageSize?: number }
  ) {
    return apiClient<{ items: LearnerEvaluationItem[]; total: number }>(
      `/parent/children/${encodeURIComponent(studentId)}/evaluations${buildQuery(params)}`
    );
  },
};
