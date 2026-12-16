const express = require("express");
const router = express.Router();
const controller = require("../controllers/verificationAssignmentController");
const authMiddleware = require("../middlewares/authMiddleware");
const requireRole = require("../middlewares/requireRole");
const { requireVerifierOrg, STAFF_RETIRED_MESSAGE } = require("../middlewares/verifierOrgMiddleware");
const { AppError } = require("../utils/errors");

const admin = [authMiddleware, requireRole("ADMIN")];

// ======================== ADMIN ASSIGNMENT ENDPOINTS ========================
router.get(
  "/admin/campaigns/:campaignId/assignment-summary",
  admin,
  controller.getAssignmentSummary
);
router.get(
  "/admin/campaigns/:campaignId/assignment-groups",
  admin,
  controller.getAssignmentGroups
);
router.get(
  "/admin/campaigns/:campaignId/assignment-suggestions",
  admin,
  controller.getAssignmentSuggestions
);
router.get(
  "/admin/campaigns/:campaignId/assignments",
  admin,
  controller.adminListAssignments
);
router.post(
  "/admin/campaigns/:campaignId/assignments/preview",
  admin,
  controller.previewBulkAssignment
);
router.post(
  "/admin/campaigns/:campaignId/assignments/bulk",
  admin,
  controller.executeBulkAssignment
);
router.get(
  "/admin/verification-assignment-batches/:batchId",
  admin,
  controller.getBatch
);
router.post(
  "/admin/verification-assignments/:assignmentId/transfer",
  admin,
  controller.transferAssignment
);
router.post(
  "/admin/verification-assignments/:assignmentId/revoke",
  admin,
  controller.revokeAssignment
);

// ======================== VERIFIER ASSIGNMENT ENDPOINTS ========================
// Verifier must have role VERIFIER, belong to an active organization and have active membership
const verifierActive = [authMiddleware, requireVerifierOrg({ allowSuspendedOrg: false })];
const verifierManagerOnly = [
  authMiddleware,
  requireVerifierOrg({ requireManager: true, allowSuspendedOrg: false }),
];

router.get("/verifier/assignments", verifierActive, controller.verifierGetAssignments);
router.get("/verifier/assignment-summary", verifierActive, controller.verifierGetSummary);
router.get("/verifier/assignments/:assignmentId", verifierActive, controller.verifierGetAssignmentDetail);

router.post("/verifier/assignments/:assignmentId/receive", verifierActive, controller.verifierReceiveAssignment);
router.post("/verifier/assignments/bulk-receive", verifierActive, controller.verifierBulkReceive);

// Staff assignment and internal delegation retired in FIX-SCH-01 (single MANAGER per school)
const staffRetired = (req, res, next) =>
  next(new AppError(STAFF_RETIRED_MESSAGE, "VERIFIER_STAFF_RETIRED", 403));

router.post("/verifier/assignments/bulk-assign-staff", verifierManagerOnly, staffRetired);
router.post("/verifier/assignments/:assignmentId/reassign-staff", verifierManagerOnly, staffRetired);

module.exports = router;
