const express = require("express");
const cors = require("cors");
const helmet = require("helmet");
const { getAllowedOrigins } = require("./config/env");
const enrollmentRoutes = require("./routes/enrollmentRoutes");
const catalogRoutes = require("./routes/catalogRoutes");
const authRoutes = require("./routes/authRoutes");
const financeRoutes = require("./routes/financeRoutes");

const clock = require("./utils/clock");

const app = express();

// P0 Financial Security Gate: Strip and disallow public HTTP clients from manipulating business clock
app.use((req, res, next) => {
  if (req.headers["x-test-now"]) {
    if (process.env.NODE_ENV !== "test" || process.env.EDUNITY_RUNNING_SERVER === "true") {
      delete req.headers["x-test-now"];
    } else {
      // Internal in-process Supertest execution only
      clock.setTestTime(req.headers["x-test-now"]);
      res.on("finish", () => {
        clock.clearTestTime();
      });
    }
  }
  next();
});

// Number of reverse proxies in front of the app; without it every client behind a proxy shares one rate limit
if (process.env.TRUST_PROXY) app.set("trust proxy", Number(process.env.TRUST_PROXY));

app.use(
  helmet({
    // JSON API: nothing here should load resources or be framed. /files/download relaxes framing for the FE viewer.
    contentSecurityPolicy: { useDefaults: false, directives: { defaultSrc: ["'none'"], frameAncestors: ["'none'"] } },
    frameguard: { action: "deny" },
    // Avatars and cover images are loaded by the FE from another origin
    crossOriginResourcePolicy: { policy: "cross-origin" },
  })
);

const allowedOrigins = getAllowedOrigins();
const corsOptions = {
  origin: (origin, callback) => callback(null, !origin || allowedOrigins.includes(origin)),
  methods: ["GET", "POST", "PUT", "DELETE", "PATCH", "OPTIONS"],
  allowedHeaders: ["Content-Type", "Authorization", "Idempotency-Key"], // session create/generate dedupe retries by it
};
// Before the body parser, so a parse error still reaches the browser with CORS headers
app.use(cors(corsOptions));

const LIVEKIT_WEBHOOK_PATH = "/api/sessions/livekit-webhook";
const ECONTRACT_WEBHOOK_PATH = "/api/contracts/econtract-webhook";
app.use(
  express.json({
    // LiveKit posts application/webhook+json and signs the exact bytes it sent
    type: ["application/json", "application/webhook+json"],
    verify: (req, res, buffer) => {
      if (req.originalUrl === LIVEKIT_WEBHOOK_PATH || req.originalUrl === ECONTRACT_WEBHOOK_PATH) req.rawBody = buffer;
    },
  })
);

// Routes
app.use("/api/auth", authRoutes);
app.use("/api", require("./routes/parentPhoneRoutes"));
app.use("/api", catalogRoutes);
app.use("/api", enrollmentRoutes);
app.use("/api", require("./routes/familyRoutes"));
app.use("/api", require("./routes/paymentRoutes"));
app.use("/api", financeRoutes);
app.use("/api", require("./routes/studentRoutes"));
app.use("/api", require("./routes/courseCatalogRoutes"));
app.use("/api", require("./routes/teachingRoutes"));
app.use("/api", require("./routes/assignmentRoutes"));
app.use("/api", require("./routes/assessmentRoutes"));
app.use("/api", require("./routes/sessionEvaluationRoutes"));
app.use("/api", require("./routes/gradebookRoutes"));
app.use("/api", require("./routes/scholarshipRoutes"));
app.use("/api", require("./routes/accountRoutes"));
app.use("/api", require("./routes/communityRoutes"));
app.use("/api", require("./routes/scholarshipPrivacyRoutes"));
app.use("/api", require("./routes/verificationOrganizationRoutes"));
app.use("/api", require("./routes/verificationAssignmentRoutes"));
app.use("/api", require("./routes/dossierVerificationRoutes"));
app.use("/api", require("./routes/verificationReviewRoutes"));
app.use("/api", require("./routes/verificationBatchRoutes"));
app.use("/api", require("./routes/scholarshipNominationRoutes"));
app.use("/api", require("./routes/scholarshipAwardRoutes"));
app.use("/api", require("./routes/campaignTransparencyRoutes"));
app.use("/api", require("./routes/locationRoutes"));
app.use("/api", require("./routes/trashRoutes"));
app.use("/api", require("./routes/aiChatRoutes"));
app.use("/api", require("./routes/aiAssistRoutes"));

// AID-08: guardian consent for minors is checked against Admin-verified consent forms (BAO-11)
require("./services/scholarshipDossierGateService").setConsentVerifier(require("./services/scholarshipPrivacyService").verifyConsent);

// Public storage only (avatars, cover images). Private documents are never served statically.
app.use("/uploads", express.static(require("./services/storageService").getPublicDir(), { index: false }));

const { AppError } = require("./utils/errors");

// Global Error Handler
app.use((err, req, res, next) => {
  if (err instanceof AppError) {
    return res.status(err.statusCode).json({
      success: false,
      code: err.code,
      error: err.code,
      message: err.rawMessage || err.message,
      ...(err.details ? { details: err.details } : {})
    });
  }

  // Rejected by the body parser: a client error, not a server fault
  if (err.type === "entity.parse.failed") {
    return res.status(400).json({ success: false, error: "VALIDATION_ERROR", message: "Request body is not valid JSON" });
  }
  if (err.type === "entity.too.large") {
    return res.status(413).json({ success: false, error: "PAYLOAD_TOO_LARGE", message: "Request body is too large" });
  }

  // Malformed input caught by Mongoose (invalid enum/number/ObjectId...) is a client error, not a server fault
  if (err.name === "ValidationError" || err.name === "CastError") {
    return res.status(400).json({
      success: false,
      error: "VALIDATION_ERROR",
      message: err.message
    });
  }

  if (err.code === 11000) {
    return res.status(409).json({
      success: false,
      error: "DUPLICATE_KEY",
      message: "Dữ liệu đã tồn tại hoặc vừa được xử lý trước đó. Vui lòng tải lại trang.",
    });
  }

  console.error("Unhandled Error:", err);
  res.status(500).json({
    success: false,
    error: "INTERNAL_SERVER_ERROR",
    message: "Hệ thống đang gặp sự cố ngoài ý muốn. Vui lòng thử lại sau."
  });
});

module.exports = app;
