const express = require("express");
const router = express.Router();
const controller = require("../controllers/verificationReviewController");
const authMiddleware = require("../middlewares/authMiddleware");
const { requireVerifierOrg } = require("../middlewares/verifierOrgMiddleware");

const verifierManager = [
  authMiddleware,
  requireVerifierOrg({ requireManager: true, allowSuspendedOrg: false }),
];

const verifierAny = [
  authMiddleware,
  requireVerifierOrg({ requireManager: false, allowSuspendedOrg: false }),
];

// Verifier Manager Review Queue
router.get("/verifier/reviews", verifierManager, controller.getReviews);

// Verifier Review Detail & Revisions
router.get("/verifier/reviews/:reportId", verifierAny, controller.getReviewDetail);
router.get("/verifier/reviews/:reportId/revisions", verifierAny, controller.getRevisions);

// Manager Review Actions
router.post("/verifier/reviews/:reportId/request-revision", verifierManager, controller.requestRevision);
router.post("/verifier/reviews/:reportId/approve", verifierManager, controller.approveReport);

module.exports = router;
