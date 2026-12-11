const router = require("express").Router();
const authMiddleware = require("../middlewares/authMiddleware");
const requireRole = require("../middlewares/requireRole");
const rateLimit = require("../middlewares/rateLimit");
const ai = require("../services/aiChatService");

// Server-Sent Events: validation and availability errors are plain JSON, everything after that is an event
router.post("/ai/chat", authMiddleware, requireRole(...ai.CHAT_ROLES), rateLimit.aiChat, async (req, res, next) => {
  let messages;
  try {
    ai.assertAvailable();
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

module.exports = router;
