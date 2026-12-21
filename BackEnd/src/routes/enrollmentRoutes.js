const express = require("express");
const enrollmentController = require("../controllers/enrollmentController");
const authMiddleware = require("../middlewares/authMiddleware");
const requireRole = require("../middlewares/requireRole");
const { handle } = require("../utils/http");
const scheduleConsent = require("../services/classScheduleConsentService");
const { requirePermission } = require("../services/rolePermissionService");

const router = express.Router();
const student = [authMiddleware, requireRole("STUDENT"), requirePermission("student.schedule")];
const studentRefund = [authMiddleware, requireRole("STUDENT"), requirePermission("student.refund")];
router.get("/student/schedule-confirmations", student, handle((req) => scheduleConsent.listPending(req.user.id)));
router.post("/student/schedule-confirmations/:id/respond", student,
  handle((req) => scheduleConsent.respond(req.user.id, req.params.id, req.body || {})));
router.get("/student/enrollments/:enrollmentId/transfer-options", student, enrollmentController.getTransferOptions);
router.post("/student/enrollments/:enrollmentId/transfer", student, enrollmentController.confirmTransfer);
router.post("/student/enrollments/:enrollmentId/cancellation-refund", studentRefund, enrollmentController.requestCancellationRefund);

// GET /api/classes/:classId/availability (Public)
router.get("/classes/:classId/availability", enrollmentController.getClassAvailability);

// GET /api/me/enrollments
router.get("/me/enrollments", authMiddleware, enrollmentController.getMyEnrollments);
router.get("/me/tuition-enrollment-access", authMiddleware, requireRole("STUDENT"), enrollmentController.getTuitionEnrollmentAccess);

// GET /api/enrollments/:id
router.get("/enrollments/:id", authMiddleware, enrollmentController.getEnrollmentById);

// POST /api/enrollments/:id/cancel
router.post("/enrollments/:id/cancel", authMiddleware, enrollmentController.cancelEnrollment);

// POST /api/classes/:classId/enrollments
router.post("/classes/:classId/enrollments", authMiddleware, enrollmentController.createEnrollment);

module.exports = router;
