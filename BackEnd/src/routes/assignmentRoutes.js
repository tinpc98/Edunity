const express = require("express");
const authMiddleware = require("../middlewares/authMiddleware");
const requireRole = require("../middlewares/requireRole");
const { requirePermission } = require("../services/rolePermissionService");
const ctrl = require("../controllers/assignmentController");

const router = express.Router();

const privateNoStore = (_req, res, next) => {
  res.set("Cache-Control", "private, no-store");
  next();
};

const teacherOnly = [privateNoStore, authMiddleware, requireRole("TEACHER")];
const adminOnly = [privateNoStore, authMiddleware, requireRole("ADMIN"), requirePermission("admin.learning")];
const studentLearning = [privateNoStore, authMiddleware, requireRole("STUDENT"), requirePermission("student.learning")];
const parentLearning = [
  privateNoStore,
  authMiddleware,
  requireRole("PARENT"),
  requirePermission("parent.children"),
  requirePermission("parent.learning"),
];
const learningRoles = [privateNoStore, authMiddleware, requireRole("ADMIN", "TEACHER", "STUDENT", "PARENT")];

// Teacher class assignment management (strictly TEACHER under /api/teacher/*)
router.get("/teacher/classes/:classId/assignments", ...teacherOnly, ctrl.listClassAssignments);
router.post("/teacher/classes/:classId/assignments", ...teacherOnly, ctrl.createAssignment);
router.get("/teacher/assignments/:assignmentId", ...teacherOnly, ctrl.getAssignmentDetail);
router.patch("/teacher/assignments/:assignmentId", ...teacherOnly, ctrl.updateAssignment);
router.delete("/teacher/assignments/:assignmentId", ...teacherOnly, ctrl.deleteAssignment);
router.post("/teacher/assignments/:assignmentId/publish", ...teacherOnly, ctrl.publishAssignment);
router.get("/teacher/assignments/:assignmentId/submissions", ...teacherOnly, ctrl.getAssignmentSubmissions);
router.get("/teacher/assignments/:assignmentId/grade-history", ...teacherOnly, ctrl.getAssignmentGradeHistory);
router.post("/teacher/submissions/:submissionId/grade", ...teacherOnly, ctrl.gradeSubmission);
router.post("/teacher/assignments/:assignmentId/publish-grades", ...teacherOnly, ctrl.bulkPublishGrades);

// Admin read-only assignment monitoring (under /api/admin/*)
router.get("/admin/classes/:classId/assignments", ...adminOnly, ctrl.listClassAssignments);
router.get("/admin/assignments/:assignmentId", ...adminOnly, ctrl.getAssignmentDetail);
router.get("/admin/assignments/:assignmentId/submissions", ...adminOnly, ctrl.getAssignmentSubmissions);
router.get("/admin/assignments/:assignmentId/grade-history", ...adminOnly, ctrl.getAssignmentGradeHistory);

// Student assignment & submission endpoints
router.get("/student/assignments", ...studentLearning, ctrl.listStudentAssignments);
router.get("/student/classes/:classId/assignments", ...studentLearning, ctrl.listStudentClassAssignments);
router.get("/student/assignments/:assignmentId", ...studentLearning, ctrl.getStudentAssignmentDetail);
router.put("/student/assignments/:assignmentId/draft", ...studentLearning, ctrl.saveStudentDraft);
router.post("/student/assignments/:assignmentId/submissions", ...studentLearning, ctrl.submitAssignment);

// Parent read-only monitoring endpoints
router.get("/parent/children/:studentId/assignments", ...parentLearning, ctrl.listParentChildAssignments);
router.get("/parent/children/:studentId/assignments/:assignmentId", ...parentLearning, ctrl.getParentChildAssignmentDetail);

// Protected binary downloads (never public / never signed URL)
router.get("/assignments/:assignmentId/attachments/:attachmentId/download", ...learningRoles, ctrl.downloadAssignmentAttachment);
router.get("/submissions/:submissionId/attachments/:attachmentId/download", ...learningRoles, ctrl.downloadSubmissionAttachment);

module.exports = router;
