const teacherClasses = require("../services/teacherClassService");
const adminClasses = require("../services/adminClassService");
const classEnrollment = require("../services/classEnrollmentService");
const sessions = require("../services/sessionService");
const learning = require("../services/classLearningService");
const teacherSubjectAuths = require("../services/teacherSubjectAuthorizationService");
const presenceService = require("../services/sessionPresenceService");
const demo = require("../services/demoModeService");
const incidentService = require("../services/sessionIncidentService");
const attendanceCorrections = require("../services/attendanceCorrectionService");
const earlyEndService = require("../services/sessionEarlyEndService");
const { handle, parsePaging } = require("../utils/http");

const body = (req) => req.body || {};
const idempotencyKeyOf = (req) => {
  const val = typeof req.get === "function" ? req.get("idempotency-key") : req.headers && req.headers["idempotency-key"];
  return val !== undefined ? val : undefined;
};

// Teacher — subject authorizations (TEA-07)
exports.requestSubjectAuthorization = handle(
  (req) => teacherSubjectAuths.requestAuthorization(req.user.id, body(req)),
  201
);
exports.listMySubjectAuthorizations = handle((req) =>
  teacherSubjectAuths.listMyAuthorizations(req.user.id, req.query, parsePaging(req.query))
);
exports.getMySubjectAuthorization = handle((req) =>
  teacherSubjectAuths.getMyAuthorization(req.user.id, req.params.id)
);

// Admin — subject authorizations (TEA-07)
exports.adminListSubjectAuthorizations = handle((req) =>
  teacherSubjectAuths.adminListAuthorizations(req.query, parsePaging(req.query))
);
exports.adminGetSubjectAuthorization = handle((req) =>
  teacherSubjectAuths.adminGetAuthorization(req.params.id)
);
exports.adminCreateSubjectAuthorization = handle(
  (req) => teacherSubjectAuths.adminCreateAuthorization(req.user.id, body(req)),
  201
);
exports.approveSubjectAuthorization = handle((req) =>
  teacherSubjectAuths.approveAuthorization(req.user.id, req.params.id, body(req))
);
exports.suspendSubjectAuthorization = handle((req) =>
  teacherSubjectAuths.suspendAuthorization(req.user.id, req.params.id, body(req))
);

// Teacher — classes
exports.getTeacherEnrollmentPolicy = handle(() => teacherClasses.getTeacherEnrollmentPolicyConfig());
exports.createClass = handle((req) => teacherClasses.createClass(req.user.id, body(req)), 201);
exports.updateClass = handle((req) => teacherClasses.updateClass(req.user.id, req.params.id, body(req)));
exports.submitClass = handle((req) => teacherClasses.submitClass(req.user.id, req.params.id));
exports.listMyClasses = handle((req) => teacherClasses.listMyClasses(req.user.id, req.query, parsePaging(req.query)));
exports.getMyClass = handle((req) => teacherClasses.getMyClass(req.user.id, req.params.id));
exports.getMyClassReadiness = handle((req) => teacherClasses.getMyClassReadiness(req.user.id, req.params.id));
exports.getMyClassRecommendationStatus = handle((req) =>
  require("../services/classRecommendationService").getClassRecommendationStatus(req.user.id, req.params.id));
exports.chooseClassEnrollmentPlan = handle((req) => classEnrollment.chooseEnrollmentPlan(req.user.id, req.params.id, body(req)));
exports.reviewClassEnrollmentPlan = handle((req) => classEnrollment.reviewEnrollmentPlan(req.user.id, req.params.id, req.params.planId, body(req)));
exports.getClassStudents = handle((req) => teacherClasses.getClassStudents(req.user.id, req.params.id, req.query));
exports.listSessionMaterials = handle((req) => sessions.listSessionMaterials(req.user, req.params.id, req.query.studentId));
exports.getSessionLearning = handle((req) => learning.getSessionLearning(req.user, req.params.id, req.query.studentId));
exports.curriculumOverview = handle((req) => learning.curriculumOverview(req.user, req.params.id, req.query.studentId, req.query.brief === "true"));
exports.updateSessionUnitMapping = handle((req) => learning.updateSessionUnitMapping(req.user.id, req.params.id, body(req).mappings));
exports.attachClassSyllabus = handle((req) => learning.fillMissingSnapshot(req.user.id, req.params.id, body(req).syllabusVersionId));
exports.downloadSessionMaterial = async (req, res, next) => {
  try {
    const { buffer, mimeType, fileName } = await sessions.downloadSessionMaterial(req.user, req.params.id, req.params.materialId, req.query.studentId);
    res.attachment(fileName).type(mimeType).send(buffer);
  } catch (error) { next(error); }
};
exports.addSessionMaterial = handle((req) => sessions.addSessionMaterial(req.user.id, req.params.id, body(req)), 201);
exports.renameSessionMaterial = handle((req) => sessions.renameSessionMaterial(req.user.id, req.params.id, req.params.materialId, body(req).title));
exports.removeSessionMaterial = handle((req) => sessions.removeSessionMaterial(req.user.id, req.params.id, req.params.materialId));
exports.listBusySessions = handle((req) => sessions.listBusySessions(req.user.id, req.query));
exports.getPlannedSessions = handle((req) => teacherClasses.getPlannedSessions(req.user.id, req.params.id, req.query));

// Teacher — sessions (CUR-11 transactional schedule & generation)
exports.createSessions = handle(
  (req) => sessions.createSessions(req.user.id, req.params.classId, body(req), { idempotencyKey: idempotencyKeyOf(req) }),
  201
);
exports.generateSessions = handle(
  (req) =>
    sessions.generateSessionsFromSchedule(req.user.id, req.params.classId, body(req), {
      idempotencyKey: idempotencyKeyOf(req),
    }),
  201
);
exports.updateSession = handle((req) => sessions.updateSession(req.user.id, req.params.id, body(req)));
exports.deleteSession = handle((req) => sessions.deleteSession(req.user.id, req.params.id));
exports.startSession = handle((req) => sessions.startSession(req.user.id, req.params.id));
exports.previewEndSession = handle((req) => sessions.previewEndSession(req.user.id, req.params.id));
exports.endSession = handle((req) => sessions.endSession(req.user.id, req.params.id, body(req)));
exports.listEarlySessionEnds = handle((req) => earlyEndService.list(req.query, parsePaging(req.query)));
exports.reviewEarlySessionEnd = handle((req) => earlyEndService.review(req.user.id, req.params.id, body(req)));
exports.getSessionAttendance = handle((req) => sessions.getSessionAttendance(req.user.id, req.params.id, req.query.includeRoster === "true"));
const presenceChecks = require("../services/sessionPresenceCheckService");
exports.listPresenceChecks = handle((req) => presenceChecks.list(req.user.id, req.params.id, parsePaging(req.query)));
exports.openPresenceCheck = handle((req) => presenceChecks.open(req.user.id, req.params.id), 201);
exports.closePresenceCheck = handle((req) => presenceChecks.close(req.user.id, req.params.id, req.params.checkId));
exports.getActivePresenceCheck = handle((req) => presenceChecks.active(req.user.id, req.params.id));
exports.confirmPresenceCheck = handle((req) => presenceChecks.confirm(req.user.id, req.params.id, req.params.checkId));
exports.getDemoMode = handle((req) => demo.status(req.user));
exports.configureDemoMode = handle((req) => demo.configure(req.user, body(req)));
exports.reserveDemoSession = handle((req) => demo.reserve(req.user.id));
exports.prepareDemoSession = handle((req) => demo.prepare(body(req).teacherId), 201);
exports.getDemoHistory = handle((req) => demo.history(parsePaging(req.query)));
exports.getDemoParticipants = handle((req) => demo.participants(req.params.id, parsePaging(req.query)));
exports.requestAttendanceCorrection = handle((req) =>
  attendanceCorrections.requestCorrection(req.user.id, req.params.id, req.params.attendanceId, body(req)), 201);
exports.listAttendanceCorrections = handle((req) =>
  attendanceCorrections.listCorrections(req.query, parsePaging(req.query)));
exports.reviewAttendanceCorrection = handle((req) =>
  attendanceCorrections.reviewCorrection(req.user.id, req.params.attendanceId, req.params.requestId, body(req)));
exports.getMyAttendance = handle(async (req) => ({
  attendance: await attendanceCorrections.getStudentAttendance(req.user.id, req.params.id),
}));

// Student / Teacher — embedded classroom
exports.joinSession = handle((req) => sessions.joinSession(req.user, req.params.id));
exports.livekitWebhook = async (req, res, next) => {
  try {
    const authHeader = req.headers.authorization;
    const videoProvider = require("../services/videoProvider");
    if (!authHeader) return res.status(401).json({ success: false, error: "UNAUTHORIZED" });
    let event;
    try {
      event = videoProvider.processWebhook(req.rawBody, req.body, authHeader);
    } catch (err) {
      // Only a signature/checksum failure is an authentication error
      return res.status(401).json({ success: false, error: "UNAUTHORIZED" });
    }
    try {
      await sessions.handleLiveKitWebhook(event);
    } catch (err) {
      // Processing failures are server errors: logged, and a 5xx lets LiveKit retry the delivery
      console.error(`[livekitWebhook] Failed to process ${event?.event || "event"}:`, err.message);
      return res.status(500).json({ success: false, error: "WEBHOOK_PROCESSING_FAILED" });
    }
    res.status(200).send("OK");
  } catch (err) {
    next(err);
  }
};

// Admin — class approval & lifecycle
exports.listPendingClasses = handle((req) => adminClasses.listPendingClasses(parsePaging(req.query)));
exports.adminListClasses = handle((req) => adminClasses.listClasses(req.query, parsePaging(req.query)));
exports.getAdminEnrollmentMonitoring = handle((req) =>
  adminClasses.getEnrollmentMonitoring(req.query, parsePaging(req.query))
);
exports.getClassForReview = handle((req) => adminClasses.getClassForReview(req.params.id));
exports.getClassReadiness = handle((req) => adminClasses.getClassReadiness(req.params.id));
exports.approveClass = handle((req) => adminClasses.approveClass(req.user.id, req.params.id, body(req)));
exports.rejectClass = handle((req) => adminClasses.rejectClass(req.user.id, req.params.id, body(req)));
exports.requestChanges = handle((req) => adminClasses.requestChanges(req.user.id, req.params.id, body(req)));
exports.deleteClass = handle((req) => adminClasses.deleteClass(req.user.id, req.params.id, body(req).reason));
exports.restoreClass = handle((req) => adminClasses.restoreClass(req.user.id, req.params.id));

// Smart Classroom Lifecycle & Presence (TIN-05D)
exports.getSessionLiveStatus = handle((req) => presenceService.getSessionLiveStatus(req.user, req.params.id));
const classroomAssessments = require("../services/classroomAssessmentService");
exports.getClassroomAssessment = handle((req) => classroomAssessments.getClassroomAssessment(req.user, req.params.id));
exports.announceClassroomAssessment = handle((req) =>
  classroomAssessments.announceClassroomAssessment(req.user, req.params.id, body(req).assessmentId)
);
exports.connectSessionPresence = handle((req) =>
  presenceService.verifyAndRecordClientPresence({
    sessionId: req.params.id,
    userId: req.user.id,
    role: req.user.role,
    connectionSessionId: body(req).connectionSessionId || null,
    connectedAt: new Date(),
    action: "CONNECT",
    now: new Date(),
  })
);
exports.heartbeatSessionPresence = handle((req) =>
  presenceService.verifyAndRecordClientPresence({
    sessionId: req.params.id,
    userId: req.user.id,
    role: req.user.role,
    connectionSessionId: body(req).connectionSessionId || null,
    action: "HEARTBEAT",
    now: new Date(),
  })
);
exports.leaveSessionPresence = handle((req) =>
  presenceService.recordParticipantDisconnected({
    sessionId: req.params.id,
    userId: req.user.id,
    connectionSessionId: body(req).connectionSessionId || null,
    disconnectedAt: new Date(),
    closeReason: "LEAVE_API",
  })
);

// Teacher Discipline, Incident Reports & Rescheduling (TIN-05E)
exports.submitIncidentReport = handle(
  (req) => incidentService.submitIncidentReport(req.user.id, req.params.id, body(req)),
  201
);
exports.submitIncidentAppeal = handle((req) =>
  incidentService.submitIncidentAppeal(req.user.id, req.params.id, body(req))
);
exports.requestSessionReschedule = handle(
  (req) => incidentService.requestSessionReschedule(req.user.id, req.params.id, body(req)),
  201
);
exports.getTeacherDisciplineOverview = handle((req) =>
  incidentService.getTeacherDisciplineOverview(req.user.id)
);

// Student Reschedule Confirmation (TIN-05E)
exports.respondToRescheduleAsStudent = handle((req) =>
  incidentService.respondToRescheduleAsStudent(req.user.id, req.params.id, body(req))
);

// Admin Smart Classroom, Incident, Violation, Discipline, Reschedule & Refund Review (TIN-05E)
exports.listAdminSmartClassroomOverview = handle((req) =>
  incidentService.listAdminSmartClassroomOverview(req.query, parsePaging(req.query))
);
exports.reviewIncidentReport = handle((req) =>
  incidentService.reviewIncidentReport(req.user.id, req.params.id, body(req))
);
exports.reviewTeacherViolation = handle((req) =>
  incidentService.reviewTeacherViolation(req.user.id, req.params.id, body(req))
);
exports.reviewDisciplineCase = handle((req) =>
  incidentService.reviewDisciplineCase(req.user.id, req.params.id, body(req))
);
exports.reviewRescheduleRequest = handle((req) =>
  incidentService.reviewRescheduleRequest(req.user.id, req.params.id, body(req))
);
exports.reviewRefundCase = handle((req) =>
  incidentService.reviewRefundCase(req.user.id, req.params.id, body(req))
);
