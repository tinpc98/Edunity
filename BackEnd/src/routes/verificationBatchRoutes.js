const express = require("express");
const router = express.Router();
const controller = require("../controllers/verificationBatchController");
const authMiddleware = require("../middlewares/authMiddleware");
const requireRole = require("../middlewares/requireRole");
const { requireVerifierOrg } = require("../middlewares/verifierOrgMiddleware");

const admin = [authMiddleware, requireRole("ADMIN")];
const verifierManager = [
  authMiddleware,
  requireVerifierOrg({ requireManager: true, allowSuspendedOrg: false }),
];
const verifierAny = [
  authMiddleware,
  requireVerifierOrg({ requireManager: false, allowSuspendedOrg: false }),
];

// ======================== VERIFIER UNIT HANDOVER BATCH ROUTES ========================
router.get("/verifier/campaigns/:campaignId/batch-summary", verifierAny, controller.getBatchSummary);
router.post("/verifier/campaigns/:campaignId/batches/preview", verifierManager, controller.previewBatch);
router.post("/verifier/campaigns/:campaignId/batches", verifierManager, controller.createAndLockBatch);
router.get("/verifier/batches", verifierAny, controller.getBatches);
router.get("/verifier/batches/:batchId", authMiddleware, controller.getBatchDetail);
router.post("/verifier/batches/:batchId/submit", verifierManager, controller.submitBatch);

// ======================== ADMIN VERIFICATION RESULTS & BATCH AUDIT ROUTES ========================
router.get("/admin/campaigns/:campaignId/verification-results", admin, controller.getCampaignVerificationResults);
router.get("/admin/campaigns/:campaignId/verification-batches", admin, controller.getBatches);
router.get("/admin/verification-batches/:batchId", admin, controller.getBatchDetail);
router.post("/admin/verification-batch-items/:itemId/accept", admin, controller.acceptBatchItem);
router.post("/admin/verification-batch-items/:itemId/request-revision", admin, controller.requestRevisionItem);
router.post("/admin/verification-batches/:batchId/bulk-accept", admin, controller.bulkAcceptBatch);
router.post("/admin/verification-batches/:batchId/nomination-review", admin, controller.reviewNominationBatch);
router.post("/admin/verification-results/:id/reopen", admin, controller.reopenVerificationResult);
router.get("/admin/campaigns/:campaignId/verification-readiness", admin, controller.getVerificationReadiness);

module.exports = router;
