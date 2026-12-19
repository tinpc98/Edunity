const express = require("express");
const authMiddleware = require("../middlewares/authMiddleware");
const requireRole = require("../middlewares/requireRole");
const { requirePermission, access } = require("../services/rolePermissionService");
const { getTeachingOverview } = require("../services/teachingOverviewService");
const { handle, parsePaging } = require("../utils/http");
const ctrl = require("../controllers/sessionEvaluationController");

const router = express.Router();

const privateNoStore = (_req, res, next) => {
  res.set("Cache-Control", "private, no-store");
  next();
};

// Strictly TEACHER under /api/teacher/* (preserving authorization.test.js invariant)
const teacher = [privateNoStore, authMiddleware, requireRole("TEACHER")];
const teacherOnly = [...teacher, requirePermission("teacher.evaluation")];
// Strictly ADMIN read-only under /api/admin/*
const adminOnly = [privateNoStore, authMiddleware, requireRole("ADMIN"), requirePermission("admin.learning")];
const studentLearning = [
  privateNoStore,
  authMiddleware,
  requireRole("STUDENT"),
  requirePermission("student.learning"),
];
const parentLearning = [
  privateNoStore,
  authMiddleware,
  requireRole("PARENT"),
  requirePermission("parent.children"),
  requirePermission("parent.learning"),
];

// Teacher session evaluation endpoints
router.get("/teacher/sessions/:sessionId/evaluations", ...teacherOnly, ctrl.getSessionEvaluations);
router.put("/teacher/sessions/:sessionId/evaluations", ...teacherOnly, ctrl.upsertSessionEvaluations);
router.patch("/teacher/session-evaluations/:evaluationId", ...teacherOnly, ctrl.updateSingleEvaluation);
router.get("/teacher/classes/:classId/evaluations/summary", ...teacherOnly, ctrl.getClassEvaluationsSummary);

// Admin read-only monitoring endpoints
router.get("/admin/classes/:classId/evaluations/summary", ...adminOnly, ctrl.getClassEvaluationsSummary);
router.get("/admin/sessions/:sessionId/evaluations", ...adminOnly, ctrl.getSessionEvaluations);
router.get("/admin/learning/evaluation-compliance", ...adminOnly, ctrl.getAdminEvaluationCompliance);
router.get("/admin/learning/overview", ...adminOnly, handle((req) => getTeachingOverview(req.query, parsePaging(req.query, 12))));
router.get("/teacher/learning/work-items", ...teacher, handle(async (req) => {
  const { permissions } = await access(req.user.role);
  return getTeachingOverview(req.query, parsePaging(req.query, 8), req.user.id, permissions);
}));

// Student read-only published evaluation endpoints
router.get("/student/classes/:classId/evaluations", ...studentLearning, ctrl.listStudentClassEvaluations);
router.get("/student/sessions/:sessionId/evaluation", ...studentLearning, ctrl.getStudentSessionEvaluation);

// Parent read-only published evaluation endpoints
router.get("/parent/children/:studentId/evaluations", ...parentLearning, ctrl.listParentChildEvaluations);

module.exports = router;
