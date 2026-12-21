import { apiClient } from "../../api/apiClient";
import type { GradeLevel } from "../../types/catalog";

export const assessmentKeys = ["assessments"] as const;

export type AssessmentType = "DIAGNOSTIC_PRE" | "MID_SESSION" | "POST_SESSION" | "UNIT_QUIZ" | "FINAL_EXAM";
export type AssessmentStatus = "DRAFT" | "PUBLISHED" | "CLOSED" | "ARCHIVED";
export type QuestionType = "SINGLE_CHOICE" | "TRUE_FALSE" | "SHORT_ANSWER";
export type QuestionDifficulty = "EASY" | "MEDIUM" | "HARD";
export type ShowResultPolicy = "AFTER_GRADE_PUBLISH" | "AFTER_CLOSE" | "IMMEDIATE_AFTER_SUBMIT";
export type ShowAnswersPolicy = "NEVER" | "AFTER_CLOSE" | "AFTER_GRADE_PUBLISH";

export const DIFFICULTY_LABELS: Record<QuestionDifficulty, string> = {
  EASY: "Dễ",
  MEDIUM: "Trung bình",
  HARD: "Khó",
};

export const DIFFICULTY_COLORS: Record<QuestionDifficulty, string> = {
  EASY: "green",
  MEDIUM: "blue",
  HARD: "volcano",
};

export interface BankQuestionItem {
  id: string;
  teacherId: string;
  gradeLevel: GradeLevel | null;
  subjectId: string | null;
  subjectName?: string | null;
  courseId: string | null;
  questionType: QuestionType;
  difficulty: QuestionDifficulty;
  prompt: string;
  options: QuestionOption[];
  correctAnswerKey: string | null;
  sampleAnswerGuide: string;
  explanation: string;
  suggestedPoints: number;
  archivedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface QuestionBankGradeFolder {
  gradeLevel: GradeLevel;
  count: number;
  authorized: boolean;
}

export interface QuestionBankSubjectOption {
  id: string;
  name: string;
  categoryId: string | null;
  categoryName: string | null;
}

export interface QuestionBankSummaryResponse {
  totalCount: number;
  unclassifiedCount: number;
  gradeFolders: QuestionBankGradeFolder[];
  subjects: QuestionBankSubjectOption[];
  allowedPairs: Array<{ gradeLevel: GradeLevel; subjectId: string }>;
  authorizedGradeLevels: GradeLevel[];
}

export interface DraftCandidateQuestion {
  rowNumber?: number;
  questionType: QuestionType;
  difficulty: QuestionDifficulty;
  prompt: string;
  options: QuestionOption[];
  correctAnswerKey: string | null;
  sampleAnswerGuide: string;
  explanation: string;
  suggestedPoints: number;
}

export interface AiGenerateQuestionsResponse {
  scope: { gradeLevel: GradeLevel; subjectId: string; subjectName: string };
  requestedCount: number;
  generatedCount: number;
  questions: DraftCandidateQuestion[];
  warnings: string[];
}

export interface SpreadsheetImportPreviewResponse {
  fileName: string;
  scope: { gradeLevel: GradeLevel | null; subjectId: string | null; subjectName: string };
  totalRows: number;
  validCount: number;
  errorCount: number;
  duplicateCount: number;
  validQuestions: DraftCandidateQuestion[];
  errors: Array<{ rowNumber: number; rawPrompt: string; reasons: string[] }>;
}

export interface BatchCommitQuestionsResponse {
  mode: "BANK" | "ASSESSMENT";
  gradeLevel: GradeLevel;
  subjectId: string;
  addedToBankCount: number;
  addedToAssessmentCount: number;
  skippedDuplicateCount: number;
  totalPoints?: number;
  questionCount?: number;
}

export const formatAnswerOptionText = (questionType: QuestionType, key: string | null | undefined, text?: string) => {
  if (questionType === "TRUE_FALSE") {
    const normalized = String(key || "").toUpperCase();
    if (normalized === "TRUE") return "Đúng";
    if (normalized === "FALSE") return "Sai";
  }
  return text || key || "";
};

export type AttemptDisplayCode =
  | "UPCOMING"
  | "NOT_STARTED"
  | "ABSENT"
  | "IN_PROGRESS"
  | "SUBMITTED"
  | "PENDING_GRADE"
  | "GRADED_DRAFT"
  | "PUBLISHED";

export interface AttemptDisplayState {
  code: AttemptDisplayCode;
  label: string;
}

export interface AssessmentSkill {
  skillId: string;
  name: string;
}

export interface QuestionOption {
  key: string;
  text: string;
}

export interface AssessmentStats {
  totalStudents: number;
  attemptedStudents: number;
  notStartedStudents: number;
  totalAttempts: number;
  pendingManualCount: number;
  gradedDraftCount: number;
  publishedCount: number;
}

export interface AssessmentItem {
  id: string;
  classId: string;
  className?: string;
  courseTitle?: string;
  classStatus?: string;
  courseId: string;
  teacherId: string;
  curriculumUnitId: string | null;
  curriculumUnitTitle: string | null;
  curriculumChapter: string | null;
  sessionId: string | null;
  originalSessionId: string | null;
  sessionTitle: string | null;
  sessionNumber: number | null;
  objectiveIds: string[];
  targetSkills: AssessmentSkill[];
  assessmentType: AssessmentType;
  title: string;
  description: string;
  instructions: string;
  openAt: string;
  closeAt: string;
  durationMinutes: number;
  maxAttempts: number;
  scoringMethod: "LATEST";
  showResultPolicy: ShowResultPolicy;
  showAnswersPolicy: ShowAnswersPolicy;
  totalPoints: number;
  questionCount: number;
  hasManualQuestions: boolean;
  status: AssessmentStatus;
  versionNumber: number;
  lockedForEdit: boolean;
  publishedAt: string | null;
  closedAt: string | null;
  archivedAt: string | null;
  resultsPublishedAt: string | null;
  reopenedAt?: string | null;
  reopenHistory?: Array<{
    reopenedAt: string;
    previousOpenAt: string;
    previousCloseAt: string;
    newOpenAt: string;
    newCloseAt: string;
    note: string;
  }>;
  requireExactTenPoints?: boolean;
  autoDistributePoints?: boolean;
  isDemo: boolean;
  stats?: AssessmentStats;
}

export interface AssessmentQuestionStaff {
  id: string;
  assessmentId: string;
  order: number;
  questionType: QuestionType;
  prompt: string;
  options: QuestionOption[];
  correctAnswerKey: string | null;
  sampleAnswerGuide: string;
  explanation: string;
  points: number;
  difficulty?: QuestionDifficulty;
  sourceBankQuestionId?: string | null;
  objectiveIds: string[];
  targetSkills: AssessmentSkill[];
  gradingMode: "AUTO" | "MANUAL";
}

export interface AssessmentDetailStaff extends AssessmentItem {
  classGradeLevel?: GradeLevel | null;
  classSubjectId?: string | null;
  classSubjectName?: string | null;
  questions: AssessmentQuestionStaff[];
}

export interface SnapshotQuestion {
  questionId: string;
  order: number;
  questionType: QuestionType;
  prompt: string;
  options: QuestionOption[];
  points: number;
  gradingMode: "AUTO" | "MANUAL";
}

export interface AttemptAnswerItem {
  questionId: string;
  selectedKey: string | null;
  textAnswer: string;
  flaggedForReview: boolean;
  autoScore: number | null;
  manualScore: number | null;
  manualGraded: boolean;
  teacherComment: string;
  isCorrect: boolean | null;
  savedAt: string | null;
}

export interface StaffAttemptRosterItem {
  student: { id: string; fullName: string; email: string | null };
  displayState: AttemptDisplayState;
  attemptsCount: number;
  officialScore: number | null;
  officialNormalizedScore10: number | null;
  latestAttempt: {
    id: string;
    attemptNumber: number;
    status: string;
    startedAt: string;
    submittedAt: string | null;
    autoSubmitted: boolean;
    autoScore: number | null;
    manualScore: number | null;
    totalScore: number | null;
    maxScoreSnapshot: number;
    normalizedScore10: number | null;
    teacherFeedback: string;
    tabSwitchCount?: number;
    fullscreenExitCount?: number;
    violations?: Array<{ type: string; occurredAt: string }>;
    version: number;
    questionSnapshot: SnapshotQuestion[];
    answers: AttemptAnswerItem[];
  } | null;
  attempts: Array<{
    id: string;
    attemptNumber: number;
    status: string;
    submittedAt: string | null;
    autoSubmitted: boolean;
    totalScore: number | null;
    maxScoreSnapshot: number;
    normalizedScore10: number | null;
  }>;
}

export interface AssessmentRosterResponse {
  assessment: AssessmentItem;
  summary: {
    totalStudents: number;
    attemptedCount: number;
    notStartedCount: number;
    pendingManualCount: number;
    gradedDraftCount: number;
    publishedCount: number;
  };
  roster: StaffAttemptRosterItem[];
}

export interface StudentAssessmentListItem {
  assessment: AssessmentItem;
  displayState: AttemptDisplayState;
  myAttemptsCount: number;
  remainingAttempts: number;
  inProgressAttemptId: string | null;
  latestAttemptId: string | null;
  canStart: boolean;
  officialScoreIfPublished: number | null;
  officialNormalizedScore10: number | null;
}

export interface ActiveAttemptPayload {
  attemptId: string;
  assessmentId: string;
  assessmentTitle: string;
  instructions: string;
  attemptNumber: number;
  status: string;
  resumed: boolean;
  startedAt: string;
  serverExpiresAt: string;
  serverNow: string;
  remainingSeconds: number;
  maxScoreSnapshot: number;
  questions: Array<{
    questionId: string;
    order: number;
    questionType: QuestionType;
    prompt: string;
    options: QuestionOption[];
    points: number;
    gradingMode: "AUTO" | "MANUAL";
  }>;
  savedAnswers: Array<{
    questionId: string;
    selectedKey: string | null;
    textAnswer: string;
    flaggedForReview: boolean;
    savedAt?: string | null;
  }>;
}

export interface StudentAttemptResult {
  attemptId: string;
  assessmentId: string;
  assessmentTitle: string;
  attemptNumber: number;
  status: string;
  startedAt: string;
  submittedAt: string | null;
  autoSubmitted: boolean;
  scoreVisible: boolean;
  answersVisible: boolean;
  totalScore: number | null;
  maxScoreSnapshot: number;
  normalizedScore10: number | null;
  teacherFeedback: string;
  publishedAt: string | null;
  breakdown: Array<{
    questionId: string;
    order: number;
    questionType: QuestionType;
    prompt: string;
    options: QuestionOption[];
    points: number;
    selectedKey: string | null;
    textAnswer: string;
    earnedPoints?: number | null;
    isCorrect?: boolean | null;
    teacherComment?: string;
    correctAnswerKey?: string | null;
    explanation?: string;
    sampleAnswerGuide?: string;
  }>;
}

export interface ParentChildAssessmentItem {
  assessment: AssessmentItem;
  displayState: AttemptDisplayState;
  attemptsCount: number;
  officialResult: {
    attemptId: string;
    attemptNumber: number;
    score: number;
    maxScore: number;
    normalizedScore10: number;
    teacherFeedback: string;
    publishedAt: string | null;
  } | null;
}

export interface AssessmentGradeHistoryItem {
  id: string;
  attemptId: string;
  studentId: string | null;
  studentName: string | null;
  action: string;
  actorId: string | null;
  actorName: string | null;
  actorRole: string;
  previousValue: { totalScore?: number | null; maxScoreSnapshot?: number | null; normalizedScore10?: number | null } | null;
  newValue: { totalScore?: number | null; maxScoreSnapshot?: number | null; normalizedScore10?: number | null } | null;
  reason: string;
  createdAt: string;
}

export const ASSESSMENT_TYPE_LABELS: Record<AssessmentType, string> = {
  DIAGNOSTIC_PRE: "Kiểm tra đầu khóa",
  MID_SESSION: "Kiểm tra giữa buổi",
  POST_SESSION: "Kiểm tra cuối buổi",
  UNIT_QUIZ: "Kiểm tra theo chuyên đề",
  FINAL_EXAM: "Kiểm tra cuối khóa",
};

export const ASSESSMENT_STATUS_LABELS: Record<AssessmentStatus, string> = {
  DRAFT: "Bản nháp",
  PUBLISHED: "Đã công bố",
  CLOSED: "Đã đóng đề",
  ARCHIVED: "Đã lưu trữ",
};

export const ASSESSMENT_STATUS_COLORS: Record<AssessmentStatus, string> = {
  DRAFT: "default",
  PUBLISHED: "green",
  CLOSED: "orange",
  ARCHIVED: "purple",
};

export const QUESTION_TYPE_LABELS: Record<QuestionType, string> = {
  SINGLE_CHOICE: "Trắc nghiệm một đáp án",
  TRUE_FALSE: "Đúng / Sai",
  SHORT_ANSWER: "Trả lời ngắn / Tự luận",
};

export const SHOW_ANSWERS_POLICY_LABELS: Record<ShowAnswersPolicy, string> = {
  AFTER_CLOSE: "Hiển thị đáp án sau khi đóng đề",
  AFTER_GRADE_PUBLISH: "Hiển thị đáp án sau khi công bố điểm",
  NEVER: "Không hiển thị đáp án",
};

export const SHOW_RESULT_POLICY_LABELS: Record<ShowResultPolicy, string> = {
  AFTER_GRADE_PUBLISH: "Công bố điểm khi giáo viên xác nhận",
  AFTER_CLOSE: "Công bố điểm sau khi đóng đề",
  IMMEDIATE_AFTER_SUBMIT: "Công bố ngay sau khi nộp (nếu không có tự luận)",
};

export const ATTEMPT_DISPLAY_COLORS: Record<AttemptDisplayCode, string> = {
  UPCOMING: "default",
  NOT_STARTED: "gold",
  ABSENT: "red",
  IN_PROGRESS: "processing",
  SUBMITTED: "blue",
  PENDING_GRADE: "orange",
  GRADED_DRAFT: "cyan",
  PUBLISHED: "green",
};

function buildQuery(params?: Record<string, string | number | undefined>): string {
  if (!params) return "";
  const qs = new URLSearchParams();
  for (const [key, val] of Object.entries(params)) {
    if (val !== undefined && val !== "") qs.set(key, String(val));
  }
  const str = qs.toString();
  return str ? `?${str}` : "";
}

export const assessmentApi = {
  listClassAssessments(
    classId: string,
    params?: { status?: string; type?: string; sessionId?: string; page?: number; pageSize?: number },
    roleScope: "teacher" | "admin" = "teacher"
  ) {
    const prefix = roleScope === "admin" ? "admin" : "teacher";
    return apiClient<{
      items: AssessmentItem[];
      total: number;
      page: number;
      pageSize: number;
      summary: {
        totalAssessments: number;
        publishedAssessments: number;
        draftAssessments: number;
        enrolledStudents: number;
      };
    }>(`/${prefix}/classes/${encodeURIComponent(classId)}/assessments${buildQuery(params)}`);
  },

  createAssessment(classId: string, payload: Record<string, unknown>) {
    return apiClient<AssessmentItem>(`/teacher/classes/${encodeURIComponent(classId)}/assessments`, {
      method: "POST",
      body: JSON.stringify(payload),
    });
  },

  getAssessmentDetail(assessmentId: string, roleScope: "teacher" | "admin" = "teacher") {
    const prefix = roleScope === "admin" ? "admin" : "teacher";
    return apiClient<AssessmentDetailStaff>(`/${prefix}/assessments/${encodeURIComponent(assessmentId)}`);
  },

  updateAssessment(assessmentId: string, payload: Record<string, unknown>) {
    return apiClient<AssessmentItem>(`/teacher/assessments/${encodeURIComponent(assessmentId)}`, {
      method: "PATCH",
      body: JSON.stringify(payload),
    });
  },

  setQuestionScoring(assessmentId: string, autoDistributePoints: boolean) {
    return apiClient<{ autoDistributePoints: boolean; totalPoints: number; questionCount: number }>(
      `/teacher/assessments/${encodeURIComponent(assessmentId)}/question-scoring`,
      { method: "PUT", body: JSON.stringify({ autoDistributePoints }) }
    );
  },

  deleteAssessment(assessmentId: string) {
    return apiClient<{ deleted: boolean; id: string }>(`/teacher/assessments/${encodeURIComponent(assessmentId)}`, {
      method: "DELETE",
    });
  },

  addQuestion(assessmentId: string, payload: Record<string, unknown>) {
    return apiClient<{ question: AssessmentQuestionStaff; totalPoints: number; questionCount: number }>(
      `/teacher/assessments/${encodeURIComponent(assessmentId)}/questions`,
      { method: "POST", body: JSON.stringify(payload) }
    );
  },

  updateQuestion(assessmentId: string, questionId: string, payload: Record<string, unknown>) {
    return apiClient<{ question: AssessmentQuestionStaff; totalPoints: number; questionCount: number }>(
      `/teacher/assessments/${encodeURIComponent(assessmentId)}/questions/${encodeURIComponent(questionId)}`,
      { method: "PATCH", body: JSON.stringify(payload) }
    );
  },

  deleteQuestion(assessmentId: string, questionId: string) {
    return apiClient<{ deleted: boolean; totalPoints: number; questionCount: number }>(
      `/teacher/assessments/${encodeURIComponent(assessmentId)}/questions/${encodeURIComponent(questionId)}`,
      { method: "DELETE" }
    );
  },

  reorderQuestions(assessmentId: string, orderedIds: string[]) {
    return apiClient<{ questions: AssessmentQuestionStaff[] }>(
      `/teacher/assessments/${encodeURIComponent(assessmentId)}/questions/reorder`,
      { method: "PUT", body: JSON.stringify({ orderedIds }) }
    );
  },

  transitionStatus(assessmentId: string, action: "PUBLISH" | "CLOSE" | "ARCHIVE" | "CLONE_NEW_VERSION" | "REOPEN") {
    return apiClient<AssessmentItem>(`/teacher/assessments/${encodeURIComponent(assessmentId)}/publish`, {
      method: "POST",
      body: JSON.stringify({ action }),
    });
  },

  reopenAssessment(assessmentId: string, payload: { openAt: string; closeAt: string; note?: string }) {
    return apiClient<AssessmentItem & { warningAnswersPreviouslyVisible?: boolean }>(
      `/teacher/assessments/${encodeURIComponent(assessmentId)}/reopen`,
      { method: "POST", body: JSON.stringify(payload) }
    );
  },

  importBankQuestions(
    assessmentId: string,
    items: Array<{ questionId: string; points?: number }>,
    skipExisting = true,
    autoDistributePoints = false
  ) {
    return apiClient<{ addedCount: number; totalPoints: number; questionCount: number; autoDistributePoints?: boolean }>(
      `/teacher/assessments/${encodeURIComponent(assessmentId)}/questions/import-bank`,
      { method: "POST", body: JSON.stringify({ items, skipExisting, autoDistributePoints }) }
    );
  },

  recordViolation(attemptId: string, type: "TAB_SWITCH" | "WINDOW_HIDDEN" | "FULLSCREEN_EXIT" | "PAGE_LEAVE") {
    return apiClient<{ attemptId: string; recorded: boolean; deduped?: boolean; tabSwitchCount: number; fullscreenExitCount: number }>(
      `/student/attempts/${encodeURIComponent(attemptId)}/violations`,
      { method: "POST", body: JSON.stringify({ type }) }
    );
  },

  getAttemptsRoster(assessmentId: string, status?: string, roleScope: "teacher" | "admin" = "teacher") {
    const prefix = roleScope === "admin" ? "admin" : "teacher";
    const qs = status && status !== "ALL" ? buildQuery({ status }) : "";
    return apiClient<AssessmentRosterResponse>(
      `/${prefix}/assessments/${encodeURIComponent(assessmentId)}/attempts${qs}`
    );
  },

  gradeAttempt(
    attemptId: string,
    payload: {
      action: "SAVE_DRAFT" | "PUBLISH";
      manualGrades?: Array<{ questionId: string; score: number; teacherComment?: string }>;
      teacherFeedback?: string;
      reason?: string;
      version?: number;
    }
  ) {
    return apiClient<{
      attemptId: string;
      status: string;
      autoScore: number;
      manualScore: number | null;
      totalScore: number | null;
      maxScoreSnapshot: number;
      normalizedScore10: number | null;
      teacherFeedback: string;
      publishedAt: string | null;
      version: number;
    }>(`/teacher/attempts/${encodeURIComponent(attemptId)}/grade`, {
      method: "POST",
      body: JSON.stringify(payload),
    });
  },

  bulkPublishResults(assessmentId: string) {
    return apiClient<{ publishedCount: number }>(
      `/teacher/assessments/${encodeURIComponent(assessmentId)}/publish-results`,
      { method: "POST", body: JSON.stringify({}) }
    );
  },

  getGradeHistory(assessmentId: string, roleScope: "teacher" | "admin" = "teacher") {
    const prefix = roleScope === "admin" ? "admin" : "teacher";
    return apiClient<{ items: AssessmentGradeHistoryItem[] }>(
      `/${prefix}/assessments/${encodeURIComponent(assessmentId)}/grade-history`
    );
  },

  // Student
  listStudentAssessments(params?: { classId?: string; sessionId?: string; assessmentId?: string; status?: string; page?: number; pageSize?: number }) {
    return apiClient<{
      items: StudentAssessmentListItem[];
      total: number;
      page: number;
      pageSize: number;
      summary: { total: number; open: number; inProgress: number; pendingGrade: number; published: number };
    }>(`/student/assessments${buildQuery(params)}`);
  },

  startOrResumeAttempt(assessmentId: string, idempotencyKey?: string) {
    return apiClient<ActiveAttemptPayload>(
      `/student/assessments/${encodeURIComponent(assessmentId)}/attempts`,
      {
        method: "POST",
        body: JSON.stringify({}),
        headers: idempotencyKey ? { "Idempotency-Key": idempotencyKey } : undefined,
      }
    );
  },

  saveAttemptAnswers(
    attemptId: string,
    answers: Array<{ questionId: string; selectedKey?: string | null; textAnswer?: string; flaggedForReview?: boolean }>
  ) {
    return apiClient<{
      attemptId: string;
      savedAt: string;
      serverNow: string;
      serverExpiresAt: string;
      remainingSeconds: number;
    }>(`/student/attempts/${encodeURIComponent(attemptId)}/answers`, {
      method: "PUT",
      body: JSON.stringify({ answers }),
    });
  },

  submitAttempt(attemptId: string, idempotencyKey?: string) {
    return apiClient<{
      attemptId: string;
      status: string;
      submittedAt: string;
      autoSubmitted: boolean;
      scoreVisible: boolean;
      totalScore: number | null;
      maxScoreSnapshot: number;
      normalizedScore10: number | null;
    }>(`/student/attempts/${encodeURIComponent(attemptId)}/submit`, {
      method: "POST",
      body: JSON.stringify({}),
      headers: idempotencyKey ? { "Idempotency-Key": idempotencyKey } : undefined,
    });
  },

  getStudentAttemptResult(attemptId: string) {
    return apiClient<StudentAttemptResult>(`/student/attempts/${encodeURIComponent(attemptId)}/result`);
  },

  // Parent
  listParentChildAssessments(studentId: string, params?: { classId?: string; sessionId?: string; page?: number; pageSize?: number }) {
    return apiClient<{
      items: ParentChildAssessmentItem[];
      total: number;
      page: number;
      pageSize: number;
      summary: { total: number; completed: number; notStarted: number; published: number };
    }>(`/parent/children/${encodeURIComponent(studentId)}/assessments${buildQuery(params)}`);
  },
};

export const questionBankKeys = ["question-bank"] as const;

export const questionBankApi = {
  summary(params?: { archived?: string }) {
    return apiClient<QuestionBankSummaryResponse>(`/teacher/question-bank/summary${buildQuery(params)}`);
  },
  list(params?: {
    search?: string;
    difficulty?: string;
    questionType?: string;
    gradeLevel?: string;
    subjectId?: string;
    courseId?: string;
    assessmentId?: string;
    classId?: string;
    archived?: string;
    page?: number;
    pageSize?: number;
  }) {
    return apiClient<{
      items: BankQuestionItem[];
      total: number;
      page: number;
      pageSize: number;
      lockedScope?: { gradeLevel: GradeLevel | null; subjectId: string | null; subjectName: string | null };
    }>(`/teacher/question-bank${buildQuery(params)}`);
  },
  create(payload: Record<string, unknown>) {
    return apiClient<BankQuestionItem>("/teacher/question-bank", {
      method: "POST",
      body: JSON.stringify(payload),
    });
  },
  bulkClassify(payload: { questionIds: string[]; gradeLevel: string; subjectId: string }) {
    return apiClient<{ updatedCount: number; gradeLevel: GradeLevel; subjectId: string; subjectName: string | null }>(
      "/teacher/question-bank/bulk-classify",
      {
        method: "POST",
        body: JSON.stringify(payload),
      }
    );
  },
  aiGenerate(payload: {
    assessmentId?: string;
    gradeLevel?: string;
    subjectId?: string;
    topic: string;
    questionTypes: QuestionType[];
    counts: { easy: number; medium: number; hard: number };
    extraInstructions?: string;
  }) {
    return apiClient<AiGenerateQuestionsResponse>("/teacher/question-bank/ai-generate", {
      method: "POST",
      body: JSON.stringify(payload),
    });
  },
  downloadImportTemplate(format: "csv" | "xlsx") {
    return apiClient<Blob>(`/teacher/question-bank/import-template?format=${format}`, {
      method: "GET",
      responseType: "blob",
    });
  },
  importPreview(file: File, params?: { assessmentId?: string; gradeLevel?: string; subjectId?: string }) {
    const fd = new FormData();
    fd.append("file", file);
    if (params?.assessmentId) fd.append("assessmentId", params.assessmentId);
    if (params?.gradeLevel) fd.append("gradeLevel", params.gradeLevel);
    if (params?.subjectId) fd.append("subjectId", params.subjectId);
    return apiClient<SpreadsheetImportPreviewResponse>("/teacher/question-bank/import-preview", {
      method: "POST",
      body: fd,
    });
  },
  batchCommit(payload: {
    assessmentId?: string;
    gradeLevel?: string;
    subjectId?: string;
    saveToBank?: boolean;
    questions: DraftCandidateQuestion[];
  }) {
    return apiClient<BatchCommitQuestionsResponse>("/teacher/question-bank/batch-commit", {
      method: "POST",
      body: JSON.stringify(payload),
    });
  },
  update(questionId: string, payload: Record<string, unknown>) {
    return apiClient<BankQuestionItem>(`/teacher/question-bank/${encodeURIComponent(questionId)}`, {
      method: "PATCH",
      body: JSON.stringify(payload),
    });
  },
  clone(questionId: string) {
    return apiClient<BankQuestionItem>(`/teacher/question-bank/${encodeURIComponent(questionId)}/clone`, {
      method: "POST",
      body: JSON.stringify({}),
    });
  },
  archive(questionId: string, archived = true) {
    return apiClient<BankQuestionItem>(`/teacher/question-bank/${encodeURIComponent(questionId)}/archive`, {
      method: "POST",
      body: JSON.stringify({ archived }),
    });
  },
};
