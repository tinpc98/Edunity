const express = require("express");
const authMiddleware = require("../middlewares/authMiddleware");
const requireRole = require("../middlewares/requireRole");
const { requirePermission } = require("../services/rolePermissionService");
const ctrl = require("../controllers/gradebookController");

const router = express.Router();

const privateNoStore = (_req, res, next) => {
  res.set("Cache-Control", "private, no-store");
  next();
};

const teacherOnly = [privateNoStore, authMiddleware, requireRole("TEACHER"), requirePermission("teacher.gradebook")];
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

// Teacher gradebook, config, reviews, finalization & Excel export (strictly TEACHER under /api/teacher/*)
router.get("/teacher/classes/:classId/gradebook", ...teacherOnly, ctrl.getClassGradebook);
router.put("/teacher/classes/:classId/gradebook-config", ...teacherOnly, ctrl.updateGradebookConfig);
router.get("/teacher/classes/:classId/gradebook/export", ...teacherOnly, ctrl.exportClassGradebook);
router.get("/teacher/classes/:classId/grade-history", ...teacherOnly, ctrl.getClassGradeHistory);
router.get("/teacher/classes/:classId/progress-reviews", ...teacherOnly, ctrl.listClassProgressReviews);
router.post("/teacher/classes/:classId/progress-reviews", ...teacherOnly, ctrl.createOrUpdateProgressReview);
router.post("/teacher/classes/:classId/gradebook/finalize-bulk", ...teacherOnly, ctrl.bulkFinalizeClass);

// Admin read-only monitoring & temporary edit unlock (strictly under /api/admin/*)
router.get("/admin/classes/:classId/gradebook", ...adminOnly, ctrl.getClassGradebook);
router.get("/admin/classes/:classId/gradebook/export", ...adminOnly, ctrl.exportClassGradebook);
router.get("/admin/classes/:classId/grade-history", ...adminOnly, ctrl.getClassGradeHistory);
router.post("/admin/learning/classes/:classId/gradebook-unlock", ...adminOnly, ctrl.adminUnlockGradebookEdit);
router.get("/admin/learning/grade-audits", ...adminOnly, ctrl.getAdminGradeAudits);

// Student personal gradebook
router.get("/student/classes/:classId/grades", ...studentLearning, ctrl.getStudentClassGrades);

// Parent personal child gradebook
router.get("/parent/children/:studentId/classes/:classId/grades", ...parentLearning, ctrl.getParentChildClassGrades);

module.exports = router;
