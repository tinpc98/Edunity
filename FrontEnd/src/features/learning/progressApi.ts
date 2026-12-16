import { apiClient } from "../../api/apiClient";

export type LearningStatus = "UPCOMING" | "ACTIVE" | "COMPLETED";
export type LearningFilters = { subjectId?: string; classId?: string; status?: LearningStatus; from?: string; to?: string };
export type Completion = { completed: number; total: number; rate: number | null };
export type RatingLevel = "NOT_ACHIEVED" | "PARTIAL" | "ACHIEVED" | "GOOD" | "NOT_EVALUATED" | "VERY_GOOD" | "GOOD_UNDERSTANDING" | "AVERAGE" | "NEEDS_CONSOLIDATION" | "NEEDS_SUPPORT" | "VERY_ACTIVE" | "ACTIVE" | "MEETS_REQUIREMENTS" | "NEEDS_IMPROVEMENT" | "NEEDS_MORE_PRACTICE";
export type RatingSeries = {
  id: string; label: string; samples: { date: string; level: RatingLevel }[];
  trend: "INSUFFICIENT_DATA" | "IMPROVING" | "STABLE" | "NEEDS_ATTENTION";
};
export type Review = {
  id: string; label: string; sessionId?: string; publishedAt: string; text: string; mastery?: RatingLevel;
  strengths: string[]; improvements: string[]; practice: string;
  knowledge?: string; tasks?: string; attitude?: string; progress?: string;
};
export type LearningTask = {
  id: string; classId: string; title: string; kind: "ASSIGNMENT" | "ASSESSMENT";
  due: string; opensAt?: string; state: "OVERDUE" | "UPCOMING" | "TO_DO" | "REVISION" | "IN_PROGRESS";
};
export type LearningClass = {
  id: string; name: string; courseTitle: string; teacherName?: string | null; status: LearningStatus;
  scores: { assignment: number | null; assessment: number | null; current: number | null; provisional: boolean; reason: string | null };
  official: (Review & { needsUpdate: boolean; snapshot: {
    assignment: number | null; assessment: number | null; score: number | null; attendanceRate: number | null;
  } | null }) | null;
  program: Completion; assignment: Completion; assessment: Completion;
  attendance: { sessionsCompleted: number; present: number; late: number; partial: number; absent: number; excused: number; unrecorded: number; attendanceRate: number | null };
  masteryDistribution: Record<"VERY_GOOD" | "GOOD_UNDERSTANDING" | "AVERAGE" | "NEEDS_CONSOLIDATION" | "NEEDS_SUPPORT", number> | null;
  attitudeDistribution: Record<"VERY_ACTIVE" | "ACTIVE" | "MEETS_REQUIREMENTS" | "NEEDS_IMPROVEMENT" | "NEEDS_MORE_PRACTICE", number> | null;
  scorePoints: { id: string; title: string; kind: "ASSIGNMENT" | "ASSESSMENT"; value: number; date: string }[];
  skills: RatingSeries[]; objectives: RatingSeries[]; comments: Review[]; pending: LearningTask[];
  upcoming: { id: string; title: string; startsAt: string }[];
};
export type LearningOverview = {
  student?: { id: string; fullName: string };
  subjects: { id: string | null; name: string; classes: LearningClass[] }[];
  availableSubjects: { id: string; name: string }[];
  availableClasses: { id: string; name: string; subjectId: string | null }[];
};
export type CostAmounts = {
  listedTuition: number; paidCash: number; scholarshipSupported: number; refunded: number; pendingRefund: number; netPaidCost: number;
};

function search(filters: LearningFilters) {
  return new URLSearchParams(Object.entries(filters).filter((entry): entry is [string, string] => Boolean(entry[1]))).toString();
}

export const progressApi = {
  overview(filters: LearningFilters, studentId?: string) {
    const path = studentId ? `/parent/children/${encodeURIComponent(studentId)}/learning-summary` : "/student/learning/overview";
    return apiClient<LearningOverview>(`${path}?${search(filters)}`);
  },
  costs(studentId: string, filters: Pick<LearningFilters, "from" | "to">) {
    return apiClient<{ totals: CostAmounts; rowsByEnrollment: (CostAmounts & {
      enrollmentId: string; classId: string; className: string; transferred: boolean;
    })[] }>(`/parent/children/${encodeURIComponent(studentId)}/financial-summary?${search(filters)}`);
  },
};
