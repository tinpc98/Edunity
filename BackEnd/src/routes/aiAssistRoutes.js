const router = require("express").Router();
const authMiddleware = require("../middlewares/authMiddleware");
const requireRole = require("../middlewares/requireRole");
const rateLimit = require("../middlewares/rateLimit");
const ai = require("../services/aiAssistService");
const { handle } = require("../utils/http");

const teacherAi = [authMiddleware, requireRole("TEACHER"), rateLimit.aiAssist];
const adminAi = [authMiddleware, requireRole("ADMIN"), rateLimit.aiAssist];
const body = (req) => req.body || {};

// Drafts only: nothing is saved until a person sends or saves it through the normal screens
router.post("/teacher/sessions/:id/ai/lesson-draft", teacherAi, handle((req) => ai.draftLessonPlan(req.user.id, req.params.id)));
router.post("/teacher/sessions/:id/ai/summary-draft", teacherAi, handle((req) => ai.draftSessionSummary(req.user.id, req.params.id, body(req).notes)));
router.post("/teacher/sessions/:id/summary", authMiddleware, requireRole("TEACHER"), rateLimit.messages,
  handle((req) => ai.sendSessionSummary(req.user.id, req.params.id, body(req).text)));

router.post("/admin/campaigns/:id/transparency/ai-draft", adminAi, handle((req) => ai.draftTransparencyReport(req.user.id, req.params.id)));
router.post("/admin/classes/:id/ai/quality-review", adminAi, handle((req) => ai.reviewClassQuality(req.params.id)));
router.post("/admin/reports/ai/triage", adminAi, handle(() => ai.triageReports()));

module.exports = router;
