const router = require("express").Router();
const authMiddleware = require("../middlewares/authMiddleware");
const requireRole = require("../middlewares/requireRole");
const rateLimit = require("../middlewares/rateLimit");
const ai = require("../services/aiChatService");
const { AssessmentAttempt } = require("../models");
const { AppError } = require("../utils/errors");
const { handle } = require("../utils/http");

// Server-Sent Events: validation and availability errors are plain JSON, everything after that is an event
router.post("/ai/chat", authMiddleware, requireRole(...ai.CHAT_ROLES), rateLimit.aiChat, async (req, res, next) => {
  let messages;
  try {
    await ai.assertAvailable(ai.featureFor(req.user.role));
    if (req.user.role === "STUDENT") {
      const inActiveExam = await AssessmentAttempt.exists({
        studentId: req.user.id,
        status: "IN_PROGRESS",
        serverExpiresAt: { $gt: new Date() },
      });
      if (inActiveExam) {
        throw new AppError("Không thể sử dụng trợ lý AI trong khi đang làm bài kiểm tra.", "AI_BLOCKED_DURING_ASSESSMENT", 403);
      }
    }
    messages = ai.validateMessages(req.body?.messages);
  } catch (error) {
    return next(error);
  }

  res.set({ "Content-Type": "text/event-stream; charset=utf-8", "Cache-Control": "no-cache, no-transform", "X-Accel-Buffering": "no" });
  res.flushHeaders();
  const controller = new AbortController();
  res.on("close", () => controller.abort()); // stop paying for tokens nobody will read
  const send = (event) => { if (!res.writableEnded) res.write(`data: ${JSON.stringify(event)}\n\n`); };

  await ai.streamChat(req.user, messages, send, controller.signal);
  send({ type: "done" });
  res.end();
});

// "Contact the centre": the user reads and edits the AI summary before it is sent
const HANDOFF_ROLES = ai.CHAT_ROLES.filter((role) => role !== "ADMIN");
router.post("/ai/chat/handoff-draft", authMiddleware, requireRole(...HANDOFF_ROLES), rateLimit.aiAssist,
  handle((req) => ai.draftHandoff(req.user, req.body?.messages)));
router.post("/ai/chat/handoff", authMiddleware, requireRole(...HANDOFF_ROLES), rateLimit.reports,
  handle((req) => ai.createHandoff(req.user, req.body?.summary), 201));

module.exports = router;
