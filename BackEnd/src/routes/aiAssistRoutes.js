const router = require("express").Router();
const authMiddleware = require("../middlewares/authMiddleware");
const requireRole = require("../middlewares/requireRole");
const rateLimit = require("../middlewares/rateLimit");
const { requireVerifierOrg } = require("../middlewares/verifierOrgMiddleware");
const ai = require("../services/aiAssistService");
const aiAdmin = require("../services/aiAdminService");
const { handle, parsePaging } = require("../utils/http");

const teacherAi = [authMiddleware, requireRole("TEACHER"), rateLimit.aiAssist];
const adminAi = [authMiddleware, requireRole("ADMIN"), rateLimit.aiAssist];
const admin = [authMiddleware, requireRole("ADMIN")];
const body = (req) => req.body || {};

// Drafts only: nothing is saved until a person sends or saves it through the normal screens
router.post("/teacher/sessions/:id/ai/lesson-draft", teacherAi, handle((req) => ai.draftLessonPlan(req.user.id, req.params.id)));
router.post("/teacher/sessions/:id/ai/summary-draft", teacherAi, handle((req) => ai.draftSessionSummary(req.user.id, req.params.id, body(req).notes)));
router.post("/teacher/sessions/:id/summary", authMiddleware, requireRole("TEACHER"), rateLimit.messages,
  handle((req) => ai.sendSessionSummary(req.user.id, req.params.id, body(req).text)));
router.post("/teacher/classes/:id/students/:studentId/ai/comment-draft", teacherAi,
  handle((req) => ai.draftCourseComment(req.user.id, req.params.id, req.params.studentId, body(req).notes)));
router.post("/teacher/classes/:id/students/:studentId/comment", authMiddleware, requireRole("TEACHER"), rateLimit.messages,
  handle((req) => ai.sendCourseComment(req.user.id, req.params.id, req.params.studentId, body(req).text)));

router.post("/admin/campaigns/:id/transparency/ai-draft", adminAi, handle((req) => ai.draftTransparencyReport(req.user.id, req.params.id)));
router.post("/admin/classes/:id/ai/quality-review", adminAi, handle((req) => ai.reviewClassQuality(req.user.id, req.params.id)));
router.post("/admin/reports/ai/triage", adminAi, handle((req) => ai.triageReports(req.user.id)));
router.post("/admin/incident-reports/:id/ai/read", adminAi, handle((req) => ai.readIncidentReport(req.user.id, req.params.id)));
router.post("/admin/course-proposals/:id/ai/review", adminAi, handle((req) => ai.reviewCourseProposal(req.user.id, req.params.id)));

// Column headers only, never the rows
router.post("/verifier/nominations/ai/csv-mapping", authMiddleware, requireVerifierOrg({ requireManager: true }), rateLimit.aiAssist,
  handle((req) => ai.mapNominationCsv(req.user.id, body(req).headers)));

// Admin > AI
router.get("/admin/ai/settings", admin, handle(() => aiAdmin.getSettings()));
router.patch("/admin/ai/features/:key", admin, handle((req) => aiAdmin.setFeature(req.user.id, req.params.key, body(req).enabled)));
router.get("/admin/ai/usage", admin, handle((req) => aiAdmin.getUsage(req.query)));
router.get("/admin/ai/flags", admin, handle((req) => aiAdmin.listFlags(req.query, parsePaging(req.query))));
router.patch("/admin/ai/flags/:id", admin, handle((req) => aiAdmin.resolveFlag(req.user.id, req.params.id, body(req))));
router.get("/admin/ai/handoffs", admin, handle((req) => aiAdmin.listHandoffs(req.query, parsePaging(req.query))));
router.patch("/admin/ai/handoffs/:id", admin, handle((req) => aiAdmin.resolveHandoff(req.user.id, req.params.id, body(req))));

module.exports = router;
