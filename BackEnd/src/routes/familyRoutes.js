const router = require("express").Router();
const { rateLimit } = require("express-rate-limit");
const auth = require("../middlewares/authMiddleware");
const role = require("../middlewares/requireRole");
const permissions = require("../services/rolePermissionService");
const family = require("../services/familyLinkService");
const enrollmentController = require("../controllers/enrollmentController");
const refunds = require("../services/scheduleRefundService");
const portal = require("../services/refundPortalService");
const refundVerification = require("../services/familyRefundVerificationService");
const tuitionRefund = require("../services/studentTuitionRefundService");
const messaging = require("../services/messagingService");
const payment = require("../services/paymentService");
const progress = require("../services/learningProgressService");
const costs = require("../services/learningCostService");
const scholarships = require("../services/scholarshipService");
const { handle, parsePaging } = require("../utils/http");

const forRole = (name, key) => [auth, role(name), ...(key ? [permissions.requirePermission(key)] : [])];
const student = forRole("STUDENT");
const studentLink = forRole("STUDENT", "student.link");
const parent = forRole("PARENT");
const parentChildren = forRole("PARENT", "parent.children");
const parentLearning = [...parentChildren, permissions.requirePermission("parent.learning")];
const parentInvite = forRole("PARENT", "parent.invite");
const parentRefund = forRole("PARENT", "parent.refund");
const parentPayment = forRole("PARENT", "parent.payment");
const adminFamily = forRole("ADMIN", "admin.family");
const manage = forRole("ADMIN", "admin.permissions");
const data = (req) => req.body || {};
const paging = (req) => parsePaging(req.query);
const inviteLimiter = rateLimit({
  windowMs: 10 * 60_000, limit: 100, standardHeaders: "draft-8", legacyHeaders: false,
  message: { success: false, code: "FAMILY_INVITE_RATE_LIMIT", message: "Bạn đã thử quá nhiều mã. Hãy thử lại sau ít phút." },
});
const localOtpRequest = (req) => ["::1", "127.0.0.1", "::ffff:127.0.0.1"].includes(req.socket.remoteAddress) &&
  /^(?:localhost|127\.0\.0\.1|\[::1\])(?::\d+)?$/i.test(req.headers.host || "");
const sendEvidence = (admin) => async (req, res, next) => {
  try {
    const { buffer, mimeType } = await refundVerification.evidenceFile(req.user.id,
      admin ? req.params.id : req.params.studentId, req.params.side, req.query.version, admin);
    res.set("Cache-Control", "private, no-store").type(mimeType).send(buffer);
  } catch (error) { next(error); }
};

router.get("/me/permissions", auth, handle((req) => permissions.access(req.user.role)));
router.get("/admin/permissions", manage, handle(() => permissions.matrix()));
router.put("/admin/permissions", manage, handle((req) => permissions.save(req.user.id, data(req))));

router.use(["/family/flow", "/student/family", "/student/learning", "/parent/family", "/parent/children", "/parent/payments",
  "/parent/refund-cases", "/parent/schedule-refunds", "/admin/family"], (_req, res, next) => {
  res.set("Cache-Control", "private, no-store");
  next();
});
router.get("/family/flow", auth, role("STUDENT", "PARENT"), handle(() => family.flow()));
router.get("/student/learning/overview", forRole("STUDENT", "student.learning"),
  handle((req) => progress.getOverview(req.user.id, req.query)));
router.get("/student/family", student, handle((req) => family.list(req.user)));
router.post("/student/family/invites", studentLink, handle((req) => family.createStudentInvite(req.user.id), 201));
router.get("/student/family/invites", studentLink, handle((req) => family.currentStudentInvite(req.user.id)));
router.post("/student/family/invites/:id/rotate", studentLink, handle((req) => family.rotateStudentInvite(req.user.id, req.params.id), 201));
router.delete("/student/family/invites/:id", studentLink, handle((req) => family.revokeStudentInvite(req.user.id, req.params.id)));
router.get("/student/family/requests/pending", studentLink, handle((req) => family.pendingStudentRequests(req.user.id)));
router.post("/student/family/invite/preview", studentLink, inviteLimiter, handle((req) => family.previewInvite(req.user.id, data(req))));
router.post("/student/family/requests", studentLink, inviteLimiter, handle((req) => family.sendRequest(req.user.id, data(req)), 201));
router.post("/student/family/requests/:id/respond", studentLink,
  handle(async (req) => ({ link: await family.respondToRequest(req.user, req.params.id, data(req).decision) })));
router.delete("/student/family/links/:id", student, handle((req) => family.remove(req.user, req.params.id, undefined, data(req).reason)));

router.get("/parent/family", parent, handle((req) => family.list(req.user)));
router.post("/parent/family/invites", parentInvite, handle((req) => family.createInvite(req.user.id), 201));
router.post("/parent/family/invite/preview", parentInvite, inviteLimiter, handle((req) => family.previewStudentInvite(req.user.id, data(req))));
router.post("/parent/family/requests", parentInvite, inviteLimiter, handle((req) => family.sendParentRequest(req.user.id, data(req)), 201));
router.delete("/parent/family/requests/:id", parent, handle((req) => family.cancelParentRequest(req.user.id, req.params.id)));
router.post("/parent/family/requests/:id/respond", forRole("PARENT", "parent.confirm"),
  handle((req) => family.respond(req.user.id, req.params.id, data(req).decision)));
router.delete("/parent/family/links/:id", parent, handle((req) => family.remove(req.user, req.params.id)));
router.get("/parent/message-contacts", forRole("PARENT", "parent.messaging"), handle((req) => messaging.listParentContacts(req.user.id)));
router.get("/parent/children/:studentId", parentLearning, handle((req) => family.child(req.user.id, req.params.studentId)));
router.get("/parent/children/:studentId/schedule", parentLearning, handle((req) =>
  family.childSchedule(req.user.id, req.params.studentId, paging(req), new Date(), req.query)));
router.get("/parent/children/:studentId/progress", parentLearning, handle(async (req) => {
  const legacy = await family.childProgress(req.user.id, req.params.studentId);
  return { ...legacy, learningSummary: await progress.getOverview(req.params.studentId, req.query) };
}));
router.get("/parent/children/:studentId/learning-summary", parentLearning, handle(async (req) => {
  const link = await family.assertLinkedChild(req.user.id, req.params.studentId);
  return { student: { id: String(link.studentId._id), fullName: link.studentId.studentProfile?.fullName || "Học sinh" },
    ...await progress.getOverview(req.params.studentId, req.query) };
}));
router.get("/parent/children/:studentId/financial-summary", [...parentLearning, permissions.requirePermission("parent.payment")], handle(async (req) => {
  await family.assertLinkedChild(req.user.id, req.params.studentId);
  return costs.getFinancialSummary(req.params.studentId, req.query);
}));
router.get("/parent/children/:studentId/cancellation-choices", parentChildren, enrollmentController.getParentChildrenCancellationChoices);
router.get("/parent/children/:studentId/refunds", parentChildren, handle((req) => portal.historyForParent(req.user.id, req.params.studentId, paging(req))));
router.get("/parent/children/:studentId/payments", parentPayment, handle((req) =>
  payment.listChildPayments(req.user.id, req.params.studentId, parsePaging(req.query, 10))));
router.get("/parent/children/:studentId/scholarships", parentPayment, handle(async (req) => {
  await family.assertLinkedChild(req.user.id, req.params.studentId);
  return scholarships.getMyScholarships(req.params.studentId);
}));
router.get("/parent/payments", parentPayment, handle((req) => payment.listOwnTuitionPayments(req.user.id, parsePaging(req.query, 10))));
router.get("/parent/payments/:id/refund-request", parentRefund, handle((req) => tuitionRefund.previewForParent(req.user.id, req.params.id)));
router.post("/parent/payments/:id/refund-request", parentRefund,
  handle((req) => tuitionRefund.submitForParent(req.user.id, req.params.id, data(req)), 201));
router.get("/parent/children/:studentId/refund-actions", parentRefund, handle((req) => portal.pendingForParent(req.user.id, req.params.studentId, paging(req))));
router.get("/parent/children/:studentId/schedule-refunds", parentChildren, handle((req) => {
  const list = req.query.actionable === "true" ? refunds.listActionsForParent : refunds.listForParent;
  return list(req.user.id, req.params.studentId, paging(req));
}));
router.get("/parent/schedule-refunds/:id", parentChildren, handle((req) => refunds.detailForParent(req.user.id, req.params.id)));
router.post("/parent/schedule-refunds/:id/decision", parentRefund, handle((req) => refunds.decide(req.user.id, req.params.id, data(req).decision)));
router.get("/parent/refund-cases/:id", parentRefund, handle((req) => portal.detailForParent(req.user.id, req.params.id)));
router.post("/parent/refund-cases/:id/decision", parentRefund,
  handle((req) => tuitionRefund.decide(req.user.id, req.params.id, data(req).decision)));
router.use(["/parent/children/:studentId/refund-verification", "/admin/family/links/:id/refund-verification"], (_req, res, next) => {
  res.set("Cache-Control", "private, no-store");
  next();
});
router.get("/parent/children/:studentId/refund-verification", parentChildren,
  handle((req) => refundVerification.parentStatus(req.user.id, req.params.studentId)));
router.post("/parent/children/:studentId/refund-verification/evidence", parentChildren,
  handle((req) => refundVerification.saveDraft(req.user.id, req.params.studentId, data(req)), 201));
router.get("/parent/children/:studentId/refund-verification/evidence/:side", parentChildren, sendEvidence(false));
router.post("/parent/children/:studentId/refund-verification/otp", parentChildren,
  handle((req) => refundVerification.requestOtp(req.user.id, req.params.studentId, { localRequest: localOtpRequest(req) })));
router.post("/parent/children/:studentId/refund-verification/otp/verify", parentChildren,
  handle((req) => refundVerification.submit(req.user.id, req.params.studentId, { code: data(req).code, revision: data(req).revision })));
router.post("/parent/children/:studentId/refund-verification/submit", parentChildren,
  handle((req) => refundVerification.submit(req.user.id, req.params.studentId, data(req))));

router.get("/student/schedule-refunds", forRole("STUDENT", "student.refund"), handle((req) => refunds.list(req.user.id, paging(req))));
router.get("/student/reschedule-requests", forRole("STUDENT", "student.schedule"), handle((req) => refunds.listSessionChanges(req.user.id)));
router.get("/admin/family/links", adminFamily, handle((req) => family.adminList(paging(req), req.query.status)));
router.get("/admin/family/links/:id/history", adminFamily, handle((req) => family.adminHistory(req.params.id, paging(req))));
router.post("/admin/family/links/:id/resolve-dispute", adminFamily, handle((req) => family.resolveDispute(req.user.id, req.params.id, data(req))));
router.put("/admin/family/links/:id/authority", adminFamily, handle((req) => family.verify(req.user.id, req.params.id, data(req))));
router.get("/admin/family/links/:id/refund-verification", adminFamily,
  handle((req) => refundVerification.adminDetail(req.params.id)));
router.get("/admin/family/links/:id/refund-verification/evidence/:side", adminFamily, sendEvidence(true));
router.put("/admin/family/links/:id/refund-verification/decision", adminFamily,
  handle((req) => refundVerification.decide(req.user.id, req.params.id, data(req))));
router.get("/admin/schedule-refunds", forRole("ADMIN", "admin.refund"), handle((req) => refunds.list(null, paging(req))));

router.use(["/verifier/assignments", "/verifier/assignment-summary", "/verifier/scholarship-applications", "/verifier/reviews",
  "/verifier/batches", "/verifier/organization/progress", "/verifier/campaigns/:campaignId/batch-summary", "/verifier/campaigns/:campaignId/batches"],
  auth, permissions.requirePermission("verifier.dossiers"));

module.exports = router;
