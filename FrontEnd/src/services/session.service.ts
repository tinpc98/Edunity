import { apiClient } from "../api/apiClient";
import type {
  ApiSession,
  Session,
  CreateSessionPayload,
  CreateSessionsBulkPayload,
  UpdateSessionPayload,
  PlannedSession,
  SessionAttendanceItem,
  StudentAttendance,
  AdminAttendanceCorrection,
  AttendanceCorrectionStatus,
  AttendanceReviewDecision,
  CorrectableAttendanceStatus,
  JoinSessionResponse,
  SessionLiveStatusResponse,
  SubmitIncidentReportPayload,
  RequestReschedulePayload,
  ClassroomAssessmentState,
} from "../types/session";
import type { RecordingStatus } from "../types/classDiscovery";
import type { PagedResult } from "../types/catalog";

export interface SessionMaterial {
  id: string;
  title: string;
  type: string;
  fileName: string | null;
  mimeType: string | null;
  size: number | null;
  uploadedAt?: string | null;
  order: number;
  url: string | null;
  urlExpiresAt: string | null;
  downloadPath?: string | null;
  draft?: boolean;
}

export interface BusySession {
  _id: string;
  classId: string;
  className: string;
  title: string;
  startDatetime: string;
  endDatetime: string;
}

export interface SessionRecordingPlayback {
  sessionId: string;
  status: RecordingStatus;
  durationSeconds: number | null;
  availableAt: string | null;
  playbackUrl: string | null;
  expiresAt: string | null;
}
import { adaptSession, adaptSessions } from "../api/sessionAdapters";

export const sessionKeys = {
  all: ["sessions"] as const,
  classSessions: (classId: string) => ["sessions", "class", classId] as const,
  teacherPlanned: (classId: string) => ["sessions", "teacher", "planned", classId] as const,
  attendance: (sessionId: string) => ["sessions", "attendance", sessionId] as const,
  myAttendance: (sessionId?: string) => ["sessions", "myAttendance", sessionId] as const,
  corrections: () => ["sessions", "attendanceCorrections"] as const,
  materials: (sessionId: string) => ["sessions", "materials", sessionId] as const,
  liveStatus: (sessionId: string) => ["sessions", "liveStatus", sessionId] as const,
  classroomAssessment: (sessionId: string) => ["sessions", "classroomAssessment", sessionId] as const,
  teacherDiscipline: () => ["sessions", "teacher", "discipline"] as const,
  adminSmartClassroom: (status?: string) => ["sessions", "admin", "smartClassroom", status || "ALL"] as const,
  studentMySessions: (from?: string, to?: string) => ["sessions", "student", "me", { from, to }] as const,
};

export const sessionService = {
  /**
   * Public/Class: Retrieve all sessions of an open/in-progress class.
   * GET /api/classes/:id/sessions
   */
  async getClassSessions(classId: string): Promise<Session[]> {
    const data = await apiClient<ApiSession[]>(`/classes/${classId}/sessions`);
    return adaptSessions(data);
  },

  /**
   * Teacher: Create a single session in an owned class.
   * POST /api/teacher/classes/:classId/sessions
   */
  async createSession(classId: string, payload: CreateSessionPayload): Promise<Session> {
    const data = await apiClient<ApiSession>(`/teacher/classes/${classId}/sessions`, {
      method: "POST",
      body: JSON.stringify(payload),
    });
    return adaptSession(data);
  },

  /**
   * Teacher: Bulk create sessions in an owned class.
   * POST /api/teacher/classes/:classId/sessions with { sessions: [...] }
   */
  async createSessionsBulk(classId: string, payload: CreateSessionsBulkPayload): Promise<Session[]> {
    const data = await apiClient<ApiSession[]>(`/teacher/classes/${classId}/sessions`, {
      method: "POST",
      body: JSON.stringify(payload),
    });
    return adaptSessions(data);
  },

  /**
   * Admin, class teacher or enrolled students: materials with short-lived download URLs.
   * GET /api/sessions/:id/materials
   */
  async listMaterials(sessionId: string, studentId?: string): Promise<SessionMaterial[]> {
    const suffix = studentId ? `?studentId=${encodeURIComponent(studentId)}` : "";
    return apiClient<SessionMaterial[]>(`/sessions/${sessionId}/materials${suffix}`);
  },

  downloadMaterial: (downloadPath: string) => apiClient<Blob>(downloadPath, { responseType: "blob", cache: "no-store" }),

  /** Teacher: uploads a file (PDF, image, Word, PowerPoint) and attaches it to the session. */
  async addMaterial(sessionId: string, file: File, draft = false): Promise<SessionMaterial[]> {
    const formData = new FormData();
    formData.append("purpose", "SESSION_MATERIAL");
    formData.append("file", file);
    const uploaded = await apiClient<{ storageKey: string; size: number }>("/uploads/private", { method: "POST", body: formData });
    return apiClient<SessionMaterial[]>(`/teacher/sessions/${sessionId}/materials`, {
      method: "POST",
      body: JSON.stringify({ storageKey: uploaded.storageKey, fileName: file.name, size: uploaded.size, draft }),
    });
  },

  renameMaterial(sessionId: string, materialId: string, title: string) {
    return apiClient<SessionMaterial[]>(`/teacher/sessions/${sessionId}/materials/${materialId}`, {
      method: "PATCH", body: JSON.stringify({ title }),
    });
  },

  async removeMaterial(sessionId: string, materialId: string): Promise<SessionMaterial[]> {
    return apiClient<SessionMaterial[]>(`/teacher/sessions/${sessionId}/materials/${materialId}`, { method: "DELETE" });
  },

  /**
   * Teacher: own sessions overlapping [from, to), optionally leaving one class out.
   * GET /api/teacher/sessions/busy
   */
  async listBusySessions(from: string, to: string, excludeClassId?: string): Promise<BusySession[]> {
    const query = new URLSearchParams({ from, to });
    if (excludeClassId) query.set("excludeClassId", excludeClassId);
    return apiClient<BusySession[]>(`/teacher/sessions/busy?${query.toString()}`);
  },

  /**
   * Teacher: Update a SCHEDULED session.
   * PATCH /api/teacher/sessions/:id
   */
  async updateSession(sessionId: string, payload: UpdateSessionPayload): Promise<Session> {
    const data = await apiClient<ApiSession>(`/teacher/sessions/${sessionId}`, {
      method: "PATCH",
      body: JSON.stringify(payload),
    });
    return adaptSession(data);
  },

  /**
   * Teacher: Delete a planned session (only allowed while Class is DRAFT or REJECTED).
   * DELETE /api/teacher/sessions/:id
   */
  async deleteSession(sessionId: string): Promise<{ deleted: boolean }> {
    return apiClient<{ deleted: boolean }>(`/teacher/sessions/${sessionId}`, {
      method: "DELETE",
    });
  },

  /**
   * Teacher: Cancel a SCHEDULED session.
   * PATCH /api/teacher/sessions/:id with { status: "CANCELLED" }
   */
  async cancelSession(sessionId: string): Promise<Session> {
    return this.updateSession(sessionId, { status: "CANCELLED" });
  },

  /**
   * Teacher: End an IN_PROGRESS session (marks as COMPLETED).
   * POST /api/teacher/sessions/:id/end
   */
  /**
   * Teacher: "Bắt đầu buổi học". Starts the recording, then WAITING → IN_PROGRESS.
   * POST /api/teacher/sessions/:id/start
   */
  async startSession(sessionId: string): Promise<ApiSession> {
    return apiClient<ApiSession>(`/teacher/sessions/${sessionId}/start`, { method: "POST" });
  },

  async getEndPreview(sessionId: string) {
    return apiClient<{ scheduledEndAt: string; earlyByMs: number; thresholds: { reason: number; notify: number; review: number } }>(
      `/teacher/sessions/${sessionId}/end-preview`
    );
  },

  async endSession(sessionId: string, reason?: string): Promise<Session> {
    const data = await apiClient<ApiSession>(`/teacher/sessions/${sessionId}/end`, {
      method: "POST",
      ...(reason && { body: JSON.stringify({ reason }) }),
    });
    return adaptSession(data);
  },

  /**
   * Teacher: Derive planned session occurrences from class startDate, endDate and schedule.
   * GET /api/teacher/classes/:id/planned-sessions
   */
  async getPlannedSessions(classId: string): Promise<PlannedSession[]> {
    return apiClient<PlannedSession[]>(`/teacher/classes/${classId}/planned-sessions`);
  },

  /**
   * Teacher: Retrieve attendance list of a session.
   * GET /api/teacher/sessions/:id/attendance
   */
  async getSessionAttendance(sessionId: string, includeRoster = false): Promise<SessionAttendanceItem[]> {
    return apiClient<SessionAttendanceItem[]>(`/teacher/sessions/${sessionId}/attendance${includeRoster ? "?includeRoster=true" : ""}`);
  },

  requestAttendanceCorrection(sessionId: string, attendanceId: string, body: {
    requestedStatus: CorrectableAttendanceStatus; reason: string;
  }) {
    return apiClient(`/teacher/sessions/${sessionId}/attendance/${attendanceId}/corrections`, {
      method: "POST", body: JSON.stringify(body),
    });
  },

  async getMyAttendance(sessionId: string) {
    const result = await apiClient<{ attendance: StudentAttendance | null }>(`/student/sessions/${sessionId}/attendance`);
    return result.attendance;
  },

  listAttendanceCorrections(status: AttendanceCorrectionStatus, page: number) {
    return apiClient<PagedResult<AdminAttendanceCorrection>>(`/admin/attendance-corrections?status=${status}&page=${page}`);
  },

  reviewAttendanceCorrection(attendanceId: string, requestId: string, body: {
    decision: AttendanceReviewDecision; attendanceStatus?: CorrectableAttendanceStatus; reviewNote: string;
  }) {
    return apiClient(`/admin/attendance-corrections/${attendanceId}/${requestId}/review`, {
      method: "POST", body: JSON.stringify(body),
    });
  },

  /**
   * Student: Retrieve upcoming/recent sessions for confirmed enrollments.
   * GET /api/me/sessions?from=...&to=...
   */
  async getMySessions(from?: string, to?: string): Promise<Session[]> {
    const query = new URLSearchParams();
    if (from) query.set("from", from);
    if (to) query.set("to", to);
    const qs = query.toString();
    const endpoint = qs ? `/me/sessions?${qs}` : `/me/sessions`;
    const data = await apiClient<ApiSession[]>(endpoint);
    return adaptSessions(data);
  },

  /**
   * Student or Teacher: Join the embedded classroom for a session.
   * POST /api/sessions/:id/join
   */
  async joinSession(sessionId: string): Promise<JoinSessionResponse> {
    return apiClient<JoinSessionResponse>(`/sessions/${sessionId}/join`, {
      method: "POST",
    });
  },

  /**
   * Playback of a Session recording. playbackUrl is a short-lived signed URL, null until the recording is AVAILABLE.
   * GET /api/sessions/:id/recording
   */
  async getSessionRecording(sessionId: string): Promise<SessionRecordingPlayback> {
    return apiClient<SessionRecordingPlayback>(`/sessions/${sessionId}/recording`);
  },

  /**
   * Smart Classroom Live Status & Attendance Progress (TIN-05D)
   * GET /api/sessions/:id/live-status
   */
  async getSessionLiveStatus(sessionId: string): Promise<SessionLiveStatusResponse> {
    return apiClient<SessionLiveStatusResponse>(`/sessions/${sessionId}/live-status`);
  },

  async getClassroomAssessment(sessionId: string): Promise<ClassroomAssessmentState> {
    return apiClient<ClassroomAssessmentState>(`/sessions/${sessionId}/classroom-assessment`);
  },

  async announceClassroomAssessment(sessionId: string, assessmentId: string): Promise<ClassroomAssessmentState> {
    return apiClient<ClassroomAssessmentState>(`/teacher/sessions/${sessionId}/classroom-assessment`, {
      method: "POST",
      body: JSON.stringify({ assessmentId }),
    });
  },

  async connectSessionPresence(sessionId: string, connectionSessionId: string): Promise<any> {
    return apiClient<any>(`/sessions/${sessionId}/presence/connect`, {
      method: "POST",
      body: JSON.stringify({ connectionSessionId }),
    });
  },

  // Keeps this tab's verified connection fresh: without heartbeats the backend closes it after a few minutes
  async heartbeatSessionPresence(sessionId: string, connectionSessionId: string): Promise<any> {
    return apiClient<any>(`/sessions/${sessionId}/presence/heartbeat`, {
      method: "POST",
      body: JSON.stringify({ connectionSessionId }),
    });
  },

  async leaveSessionPresence(sessionId: string, connectionSessionId?: string): Promise<any> {
    return apiClient<any>(`/sessions/${sessionId}/presence/leave`, {
      method: "POST",
      body: JSON.stringify({ connectionSessionId }),
    });
  },

  /**
   * Teacher Incident Reporting, Appeals, Rescheduling & Discipline Overview (TIN-05E)
   */
  async submitIncidentReport(sessionId: string, payload: SubmitIncidentReportPayload): Promise<any> {
    return apiClient<any>(`/teacher/sessions/${sessionId}/incident-reports`, {
      method: "POST",
      body: JSON.stringify(payload),
    });
  },

  async submitIncidentAppeal(reportId: string, payload: { reason: string; evidenceFiles?: string[] }): Promise<any> {
    return apiClient<any>(`/teacher/incident-reports/${reportId}/appeal`, {
      method: "POST",
      body: JSON.stringify(payload),
    });
  },

  async requestSessionReschedule(sessionId: string, payload: RequestReschedulePayload): Promise<any> {
    return apiClient<any>(`/teacher/sessions/${sessionId}/reschedule-requests`, {
      method: "POST",
      body: JSON.stringify(payload),
    });
  },

  async getTeacherDisciplineOverview(): Promise<any> {
    return apiClient<any>(`/teacher/discipline-overview`);
  },

  async respondToRescheduleAsStudent(
    requestId: string,
    payload: { status: "ACCEPTED" | "CANNOT_ATTEND"; note?: string }
  ): Promise<any> {
    return apiClient<any>(`/student/reschedule-requests/${requestId}/respond`, {
      method: "POST",
      body: JSON.stringify(payload),
    });
  },

  async getAdminSmartClassroomOverview(status?: string): Promise<any> {
    const qs = status ? `?status=${encodeURIComponent(status)}` : "";
    return apiClient<any>(`/admin/smart-classroom/overview${qs}`);
  },

  async reviewIncidentReport(
    reportId: string,
    payload: { decision: "APPROVED" | "REJECTED" | "NEEDS_MORE_EVIDENCE"; note?: string; approveReschedule?: boolean }
  ): Promise<any> {
    return apiClient<any>(`/admin/incident-reports/${reportId}/review`, {
      method: "POST",
      body: JSON.stringify(payload),
    });
  },

  async reviewTeacherViolation(
    violationId: string,
    payload: { reviewStatus: "CONFIRMED" | "WAIVED" | "DOWNGRADED"; note?: string; newSeverity?: string }
  ): Promise<any> {
    return apiClient<any>(`/admin/teacher-violations/${violationId}/review`, {
      method: "POST",
      body: JSON.stringify(payload),
    });
  },

  async reviewDisciplineCase(
    caseId: string,
    payload: { status: "RESOLVED_APPROVED" | "RESOLVED_WAIVED" | "NEEDS_POLICY_CONFIGURATION"; note?: string }
  ): Promise<any> {
    return apiClient<any>(`/admin/discipline-cases/${caseId}/review`, {
      method: "POST",
      body: JSON.stringify(payload),
    });
  },

  async reviewRescheduleRequest(
    requestId: string,
    payload: { decision: "APPROVED" | "REJECTED"; note?: string }
  ): Promise<any> {
    return apiClient<any>(`/admin/reschedule-requests/${requestId}/review`, {
      method: "POST",
      body: JSON.stringify(payload),
    });
  },

  async reviewRefundCase(
    refundReviewId: string,
    payload: { status: "APPROVED_FOR_PAYMENT_TEAM" | "RESCHEDULED_WAIVED" | "REJECTED"; note?: string }
  ): Promise<any> {
    return apiClient<any>(`/admin/session-refund-reviews/${refundReviewId}/review`, {
      method: "POST",
      body: JSON.stringify(payload),
    });
  },
};
