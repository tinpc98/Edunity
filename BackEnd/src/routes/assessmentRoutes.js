const express = require("express");
const authMiddleware = require("../middlewares/authMiddleware");
const requireRole = require("../middlewares/requireRole");
const rateLimit = require("../middlewares/rateLimit");
const upload = require("../middlewares/upload");
const { requirePermission } = require("../services/rolePermissionService");
const ctrl = require("../controllers/assessmentController");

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

// Teacher assessment & question management (strictly TEACHER under /api/teacher/*)
router.get("/teacher/classes/:classId/assessments", ...teacherOnly, ctrl.listClassAssessments);
router.post("/teacher/classes/:classId/assessments", ...teacherOnly, ctrl.createAssessment);
router.get("/teacher/assessments/:assessmentId", ...teacherOnly, ctrl.getAssessmentDetail);
router.patch("/teacher/assessments/:assessmentId", ...teacherOnly, ctrl.updateAssessment);
router.put("/teacher/assessments/:assessmentId/question-scoring", ...teacherOnly, ctrl.setQuestionScoring);
router.delete("/teacher/assessments/:assessmentId", ...teacherOnly, ctrl.deleteAssessment);
router.post("/teacher/assessments/:assessmentId/questions", ...teacherOnly, ctrl.addQuestion);
router.patch("/teacher/assessments/:assessmentId/questions/:questionId", ...teacherOnly, ctrl.updateQuestion);
router.delete("/teacher/assessments/:assessmentId/questions/:questionId", ...teacherOnly, ctrl.deleteQuestion);
router.put("/teacher/assessments/:assessmentId/questions/reorder", ...teacherOnly, ctrl.reorderQuestions);
router.post("/teacher/assessments/:assessmentId/publish", ...teacherOnly, ctrl.publishAssessment);
router.post("/teacher/assessments/:assessmentId/reopen", ...teacherOnly, ctrl.reopenAssessment);
router.post("/teacher/assessments/:assessmentId/questions/import-bank", ...teacherOnly, ctrl.importBankQuestions);

// Teacher private Question Bank
router.get("/teacher/question-bank/summary", ...teacherOnly, ctrl.getBankSummary);
router.post("/teacher/question-bank/bulk-classify", ...teacherOnly, ctrl.bulkClassifyBankQuestions);
router.post("/teacher/question-bank/ai-generate", ...teacherOnly, rateLimit.aiAssist, ctrl.aiGenerateQuestions);
router.get("/teacher/question-bank/import-template", ...teacherOnly, ctrl.downloadQuestionImportTemplate);
router.post("/teacher/question-bank/import-preview", ...teacherOnly, upload.singleFile, ctrl.previewQuestionSpreadsheet);
router.post("/teacher/question-bank/batch-commit", ...teacherOnly, ctrl.commitBatchQuestions);
router.get("/teacher/question-bank", ...teacherOnly, ctrl.listBankQuestions);
router.post("/teacher/question-bank", ...teacherOnly, ctrl.createBankQuestion);
router.patch("/teacher/question-bank/:questionId", ...teacherOnly, ctrl.updateBankQuestion);
router.post("/teacher/question-bank/:questionId/clone", ...teacherOnly, ctrl.cloneBankQuestion);
router.post("/teacher/question-bank/:questionId/archive", ...teacherOnly, ctrl.archiveBankQuestion);
router.get("/teacher/assessments/:assessmentId/attempts", ...teacherOnly, ctrl.getAssessmentAttempts);
router.get("/teacher/assessments/:assessmentId/grade-history", ...teacherOnly, ctrl.getAssessmentGradeHistory);
router.post("/teacher/attempts/:attemptId/grade", ...teacherOnly, ctrl.gradeAttempt);
router.post("/teacher/assessments/:assessmentId/publish-results", ...teacherOnly, ctrl.bulkPublishResults);

// Admin read-only monitoring (strictly under /api/admin/*)
router.get("/admin/classes/:classId/assessments", ...adminOnly, ctrl.listClassAssessments);
router.get("/admin/assessments/:assessmentId", ...adminOnly, ctrl.getAssessmentDetail);
router.get("/admin/assessments/:assessmentId/attempts", ...adminOnly, ctrl.getAssessmentAttempts);
router.get("/admin/assessments/:assessmentId/grade-history", ...adminOnly, ctrl.getAssessmentGradeHistory);

// Student online test-taking endpoints
router.get("/student/assessments", ...studentLearning, ctrl.listStudentAssessments);
router.get("/student/assessments/:assessmentId", ...studentLearning, ctrl.getStudentAssessmentDetail);
router.post("/student/assessments/:assessmentId/attempts", ...studentLearning, ctrl.startAttempt);
router.put("/student/attempts/:attemptId/answers", ...studentLearning, ctrl.saveAttemptAnswers);
router.post("/student/attempts/:attemptId/submit", ...studentLearning, ctrl.submitAttempt);
router.post("/student/attempts/:attemptId/violations", ...studentLearning, ctrl.recordViolation);
router.get("/student/attempts/:attemptId/result", ...studentLearning, ctrl.getStudentAttemptResult);

// Parent read-only monitoring endpoints
router.get("/parent/children/:studentId/assessments", ...parentLearning, ctrl.listParentChildAssessments);

module.exports = router;
