const router = require("express").Router();
const { rateLimit } = require("express-rate-limit");
const auth = require("../middlewares/authMiddleware");
const role = require("../middlewares/requireRole");
const { requirePermission } = require("../services/rolePermissionService");
const { handle, parsePaging, assertId, paged } = require("../utils/http");
const { issueSession } = require("../controllers/authController");
const phoneAuth = require("../services/parentPhoneAuthService");
const links = require("../services/parentPhoneLinkService");
const { AuditLog } = require("../models");

const limited = (limit) => rateLimit({ windowMs: 15 * 60_000, limit, standardHeaders: "draft-8", legacyHeaders: false,
  handler: (_req, res) => res.status(429).json({ success: false, error: "PARENT_OTP_RATE_LIMITED", message: "Vui lòng thử lại sau." }) });
const requestLimit = limited(24);
const verifyLimit = limited(60);
const loginLimit = limited(25);
const noStore = (_req, res, next) => {
  res.set("Cache-Control", "private, no-store");
  res.set("Referrer-Policy", "no-referrer");
  next();
};
const student = [noStore, auth, role("STUDENT"), requirePermission("student.link")];
const parent = [noStore, auth, role("PARENT")];
const parentFamily = [...parent, requirePermission("parent.children")];
const admin = [noStore, auth, role("ADMIN"), requirePermission("admin.family")];
const body = (req) => req.body || {};
const loopbackHost = /^(?:localhost|127\.0\.0\.1|\[::1\])(?::\d{1,5})?$/i;
const isLocalRequest = (req) => {
  const origin = req.get("origin");
  return ["127.0.0.1", "::ffff:127.0.0.1", "::1"].includes(req.socket.remoteAddress) &&
    loopbackHost.test(req.get("host")) &&
    (!origin || (/^https?:\/\//i.test(origin) && loopbackHost.test(origin.replace(/^https?:\/\//i, ""))));
};

router.post("/auth/parent/request-otp", noStore, requestLimit,
  handle((req) => phoneAuth.requestLogin(body(req), req.ip, isLocalRequest(req)), 202));
router.post("/auth/parent/verify-otp", noStore, verifyLimit, handle(async (req) => {
  const { user, setupProof } = await phoneAuth.verifyLogin(body(req), isLocalRequest(req));
  return { ...await issueSession(user, req), setupProof };
}));
router.post("/auth/parent/login", noStore, loginLimit, handle(async (req) => issueSession(await phoneAuth.login(body(req)), req)));
router.post("/auth/parent/setup-password", ...parent, verifyLimit, handle((req) => phoneAuth.setupPassword(req.user.id, body(req))));
router.post("/auth/parent/forgot-password", noStore, requestLimit, handle((req) => phoneAuth.requestReset(body(req), req.ip), 202));
router.post("/auth/parent/verify-reset", noStore, verifyLimit, handle((req) => phoneAuth.verifyReset(body(req))));
router.post("/auth/parent/reset-password", noStore, verifyLimit, handle((req) => phoneAuth.resetPassword(body(req))));
for (const current of [false, true]) {
  const path = `/auth/parent/phone/${current ? "current" : "new"}`;
  router.post(`${path}/request-otp`, ...parent, requestLimit, handle((req) => phoneAuth.requestPhoneNumber(req.user.id, body(req), req.ip, current), 202));
  router.post(`${path}/verify-otp`, ...parent, verifyLimit, handle((req) => phoneAuth.verifyPhoneNumber(req.user.id, body(req), current)));
}
router.post("/auth/parent/phone/change", ...parent, verifyLimit, handle((req) => phoneAuth.changePhone(req.user.id, body(req))));

const invitation = "/parent-links/invitation";
router.post(`${invitation}/preview`, noStore, verifyLimit, handle((req) => links.preview(body(req).token)));
router.post(`${invitation}/request-otp`, noStore, requestLimit, handle((req) => links.requestInvitationOtp(body(req).token, req.ip), 202));
router.post(`${invitation}/verify-otp`, noStore, verifyLimit, handle((req) => links.verifyInvitation(body(req).token, body(req))));
for (const accepted of [true, false]) {
  const action = accepted ? "accept" : "reject";
  router.post(`${invitation}/${action}`, noStore, verifyLimit, handle((req) => links.decideInvitation(body(req).token, body(req), accepted)));
  router.post(`/parent/link-requests/:id/${action}`, ...parentFamily, verifyLimit,
    handle((req) => links.decideAsParent(req.user.id, req.params.id, body(req), accepted)));
}
router.get("/parent/link-requests", ...parentFamily, handle((req) => links.parentRequests(req.user.id)));
router.get("/parent/notification-preferences", ...parent, handle((req) => links.preferences(req.user.id)));
router.patch("/parent/notification-preferences", ...parent, verifyLimit, handle((req) => links.preferences(req.user.id, body(req))));
router.get("/student/parent-links", ...student, handle((req) => links.studentLinks(req.user.id)));
router.post("/student/parent-links", ...student, requestLimit, handle((req) => links.declareForStudent(req.user.id, body(req)), 201));
router.post("/student/parent-links/:id/resend", ...student, requestLimit, handle((req) => links.resend(req.user, req.params.id), 202));
router.put("/student/parent-links/:id", ...student, requestLimit,
  handle((req) => links.declareForStudent(req.user.id, body(req), req.params.id)));
router.post("/student/parent-links/:id/change-request", ...student, requestLimit,
  handle((req) => links.requestChange(req.user.id, req.params.id, body(req).reason)));
router.get("/admin/parent-links", ...admin, handle((req) => links.adminList(req.query, parsePaging(req.query))));
router.post("/admin/parent-links/:id/resend", ...admin, requestLimit,
  handle((req) => links.resend(req.user, req.params.id, body(req).reason), 202));
router.post("/admin/parent-links/:id/review", ...admin, verifyLimit,
  handle((req) => links.adminReview(req.user.id, req.params.id, body(req).action, body(req).reason)));
router.get("/admin/parent-links/:id/history", ...admin, handle(async (req) => {
  assertId(req.params.id);
  const paging = parsePaging(req.query);
  const filter = { targetType: "ParentPhoneLink", targetId: req.params.id };
  const [items, total] = await Promise.all([AuditLog.find(filter).select("createdAt action actorAdminId afterState.reason afterState.status")
    .sort({ createdAt: -1 }).skip(paging.skip).limit(paging.pageSize).lean(), AuditLog.countDocuments(filter)]);
  return paged(items, total, paging);
}));

module.exports = router;
