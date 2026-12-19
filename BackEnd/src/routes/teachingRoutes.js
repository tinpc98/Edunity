const express = require("express");
const controller = require("../controllers/teachingController");
const qualityProgressController = require("../controllers/qualityProgressController");
const authMiddleware = require("../middlewares/authMiddleware");
const requireRole = require("../middlewares/requireRole");
const { requirePermission } = require("../services/rolePermissionService");

const router = express.Router();
const admin = [authMiddleware, requireRole("ADMIN")];
const teacher = [authMiddleware, requireRole("TEACHER")];
const student = [authMiddleware, requireRole("STUDENT")];
const classroomMember = [authMiddleware, requireRole("STUDENT", "TEACHER")];
const anyAuthenticatedRole = [authMiddleware, requireRole("STUDENT", "TEACHER", "ADMIN")];
const learningRoles = [authMiddleware, requireRole("STUDENT", "TEACHER", "ADMIN", "PARENT")];
const privateLearning = (_req, res, next) => { res.set("Cache-Control", "private, no-store"); next(); };

router.get("/demo-mode", anyAuthenticatedRole, controller.getDemoMode);
router.put("/admin/demo-mode", admin, controller.configureDemoMode);
router.post("/admin/demo-mode/prepare", admin, controller.prepareDemoSession);
router.get("/admin/demo-mode/sessions", admin, controller.getDemoHistory);
router.get("/admin/demo-mode/sessions/:id/participants", admin, controller.getDemoParticipants);
router.post("/teacher/demo-mode/start", teacher, controller.reserveDemoSession);

// Teacher — subject authorizations (TEA-07)
router.get("/teacher/subject-authorizations", teacher, controller.listMySubjectAuthorizations);
router.post("/teacher/subject-authorizations", teacher, controller.requestSubjectAuthorization);
router.get("/teacher/subject-authorizations/:id", teacher, controller.getMySubjectAuthorization);

// Teacher — classes
router.get("/teacher/classes", teacher, controller.listMyClasses);
router.get("/teacher/classes/enrollment-policy", teacher, controller.getTeacherEnrollmentPolicy);
router.post("/teacher/classes", teacher, controller.createClass);
router.get("/teacher/classes/:id", teacher, controller.getMyClass);
router.patch("/teacher/classes/:id", teacher, controller.updateClass);
router.post("/teacher/classes/:id/submit", teacher, controller.submitClass);
router.get("/teacher/classes/:id/readiness", teacher, controller.getMyClassReadiness);
router.get("/teacher/classes/:id/recommendation-status", teacher, controller.getMyClassRecommendationStatus);
router.post("/teacher/classes/:id/enrollment-plan", teacher, (req, res, next) => req.body?.action === "RESCHEDULE"
  ? requirePermission("teacher.schedule")(req, res, next) : next(), controller.chooseClassEnrollmentPlan);
router.get("/teacher/classes/:id/students", teacher, controller.getClassStudents);
router.get("/teacher/classes/:id/planned-sessions", teacher, controller.getPlannedSessions);
router.put("/teacher/classes/:id/session-unit-mapping", teacher, controller.updateSessionUnitMapping);
router.put("/admin/classes/:id/syllabus", admin, controller.attachClassSyllabus);
router.get("/classes/:id/curriculum-overview", privateLearning, learningRoles, controller.curriculumOverview);

// Teacher — sessions
router.post("/teacher/classes/:classId/sessions/generate", teacher, controller.generateSessions);
router.post("/teacher/classes/:classId/sessions", teacher, controller.createSessions);
router.get("/teacher/sessions/busy", teacher, controller.listBusySessions);
router.post("/teacher/sessions/:id/materials", teacher, controller.addSessionMaterial);
router.patch("/teacher/sessions/:id/materials/:materialId", teacher, controller.renameSessionMaterial);
router.delete("/teacher/sessions/:id/materials/:materialId", teacher, controller.removeSessionMaterial);
router.get("/sessions/:id/materials", privateLearning, learningRoles, controller.listSessionMaterials);
router.get("/sessions/:id/materials/:materialId/download", privateLearning, learningRoles, controller.downloadSessionMaterial);
router.get("/sessions/:id/learning-content", privateLearning, learningRoles, controller.getSessionLearning);
router.patch("/teacher/sessions/:id", teacher, controller.updateSession);
router.delete("/teacher/sessions/:id", teacher, controller.deleteSession);
router.post("/teacher/sessions/:id/start", teacher, controller.startSession);
router.post("/teacher/sessions/:id/classroom-assessment", privateLearning, teacher, controller.announceClassroomAssessment);
router.post("/teacher/sessions/:id/end", teacher, controller.endSession);
router.get("/teacher/sessions/:id/end-preview", teacher, controller.previewEndSession);
router.get("/admin/session-early-ends", admin, controller.listEarlySessionEnds);
router.post("/admin/session-early-ends/:id/review", admin, controller.reviewEarlySessionEnd);
router.get("/teacher/sessions/:id/attendance", teacher, controller.getSessionAttendance);
router.get("/teacher/sessions/:id/presence-checks", teacher, controller.listPresenceChecks);
router.post("/teacher/sessions/:id/presence-checks", teacher, controller.openPresenceCheck);
router.post("/teacher/sessions/:id/presence-checks/:checkId/close", teacher, controller.closePresenceCheck);
router.get("/student/sessions/:id/presence-checks/active", student, controller.getActivePresenceCheck);
router.post("/student/sessions/:id/presence-checks/:checkId/confirm", student, controller.confirmPresenceCheck);
router.post("/teacher/sessions/:id/attendance/:attendanceId/corrections", teacher, controller.requestAttendanceCorrection);
router.get("/student/sessions/:id/attendance", student, controller.getMyAttendance);
router.get("/admin/attendance-corrections", admin, controller.listAttendanceCorrections);
router.post("/admin/attendance-corrections/:attendanceId/:requestId/review", admin, controller.reviewAttendanceCorrection);

// Student / Teacher — join the embedded classroom & live presence tracking (TIN-05D)
router.post("/sessions/:id/join", classroomMember, controller.joinSession);
router.get("/sessions/:id/live-status", anyAuthenticatedRole, controller.getSessionLiveStatus);
router.get("/sessions/:id/classroom-assessment", privateLearning, classroomMember, controller.getClassroomAssessment);
router.post("/sessions/:id/presence/connect", classroomMember, controller.connectSessionPresence);
router.post("/sessions/:id/presence/heartbeat", classroomMember, controller.heartbeatSessionPresence);
router.post("/sessions/:id/presence/leave", classroomMember, controller.leaveSessionPresence);
router.post("/sessions/:id/presence/disconnect", classroomMember, controller.leaveSessionPresence);
router.post("/sessions/livekit-webhook", controller.livekitWebhook);

// Teacher — incident reports, rescheduling & discipline overview (TIN-05E)
router.get("/teacher/discipline-overview", teacher, controller.getTeacherDisciplineOverview);
router.post("/teacher/sessions/:id/incident-reports", teacher, (req, res, next) => req.body?.requestedAction === "RESCHEDULE_SESSION"
  ? requirePermission("teacher.schedule")(req, res, next) : next(), controller.submitIncidentReport);
router.post("/teacher/incident-reports/:id/appeal", teacher, controller.submitIncidentAppeal);
router.post("/teacher/sessions/:id/reschedule-requests", teacher, requirePermission("teacher.schedule"), controller.requestSessionReschedule);

// Student — reschedule confirmation (TIN-05E)
router.post("/student/reschedule-requests/:id/respond", student, requirePermission("student.schedule"), controller.respondToRescheduleAsStudent);

// Admin — subject authorizations (TEA-07)
router.get("/admin/subject-authorizations", admin, controller.adminListSubjectAuthorizations);
router.post("/admin/subject-authorizations", admin, controller.adminCreateSubjectAuthorization);
router.get("/admin/subject-authorizations/:id", admin, controller.adminGetSubjectAuthorization);
router.post("/admin/subject-authorizations/:id/approve", admin, controller.approveSubjectAuthorization);
router.post("/admin/subject-authorizations/:id/suspend", admin, controller.suspendSubjectAuthorization);

// Admin — class approval & Smart Classroom / Incident / Discipline / Reschedule / Refund review (TIN-05E)
router.get("/admin/classes", admin, controller.adminListClasses);
router.get("/admin/classes/pending", admin, controller.listPendingClasses);
router.get("/admin/classes/enrollment-monitoring", admin, controller.getAdminEnrollmentMonitoring);
router.get("/admin/classes/:id", admin, controller.getClassForReview);
router.get("/admin/classes/:id/readiness", admin, controller.getClassReadiness);
router.post("/admin/classes/:id/approve", admin, controller.approveClass);
router.post("/admin/classes/:id/enrollment-plan/:planId/review", admin, requirePermission("admin.schedule"), controller.reviewClassEnrollmentPlan);
router.post("/admin/classes/:id/reject", admin, controller.rejectClass);
router.post("/admin/classes/:id/request-changes", admin, controller.requestChanges);
router.delete("/admin/classes/:id", admin, controller.deleteClass);
router.post("/admin/classes/:id/restore", admin, controller.restoreClass);

router.get("/admin/smart-classroom/overview", admin, controller.listAdminSmartClassroomOverview);
router.post("/admin/incident-reports/:id/review", admin, controller.reviewIncidentReport);
router.post("/admin/teacher-violations/:id/review", admin, controller.reviewTeacherViolation);
router.post("/admin/discipline-cases/:id/review", admin, controller.reviewDisciplineCase);
router.post("/admin/reschedule-requests/:id/review", admin, requirePermission("admin.schedule"), controller.reviewRescheduleRequest);
router.post("/admin/session-refund-reviews/:id/review", admin, requirePermission("admin.refund"), controller.reviewRefundCase);

// TEA-16: Incident Contract Review Coordination (Teacher self-readiness & Admin packets)
router.get("/teacher/contract-review-readiness", teacher, qualityProgressController.getTeacherContractReviewReadiness);

router.get("/admin/contract-reviews/incidents", admin, qualityProgressController.adminListContractReviewQueue);
router.get("/admin/contract-reviews/teachers/:teacherId/readiness", admin, qualityProgressController.adminGetTeacherContractReviewReadiness);
router.post("/admin/contract-reviews/packets", admin, qualityProgressController.adminCreateContractReviewPacket);
router.get("/admin/contract-reviews/packets/:id", admin, qualityProgressController.adminGetContractReviewPacket);
router.patch("/admin/contract-reviews/packets/:id/status", admin, qualityProgressController.adminUpdateContractReviewPacketStatus);
router.post("/admin/contract-reviews/packets/:id/execute-contract-action", admin, qualityProgressController.adminAttemptContractExecutionHandoff);

// SPO-07: Teaching Quality Reporting (Admin only)
router.get("/admin/teaching-quality/report", admin, qualityProgressController.adminGetTeachingQualityReport);
router.get("/admin/teaching-quality/teachers/:teacherId", admin, qualityProgressController.adminGetTeacherQualityDetail);

module.exports = router;
