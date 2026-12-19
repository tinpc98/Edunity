const express = require("express");
const router = express.Router();
const controller = require("../controllers/scholarshipAwardController");
const authMiddleware = require("../middlewares/authMiddleware");
const requireRole = require("../middlewares/requireRole");

// All award and disbursement endpoints require authenticated ADMIN
router.use("/admin", authMiddleware, requireRole("ADMIN"));

// Atomic school nomination award workflow (FIX-SCH-05).
router.get("/admin/campaigns/:campaignId/nomination-awards/readiness", (req, res, next) =>
  controller.getNominationAwardReadiness(req, res, next)
);
router.post("/admin/campaigns/:campaignId/nomination-awards/batches", (req, res, next) =>
  controller.createAndLockNominationAwardBatch(req, res, next)
);
router.post("/admin/campaigns/:campaignId/nomination-awards/batches/:batchId/revoke", (req, res, next) =>
  controller.revokeCompletedNominationAwardBatch(req, res, next)
);

// Selection readiness checklist
router.get("/admin/campaigns/:campaignId/awards/readiness", (req, res, next) =>
  controller.getSelectionReadiness(req, res, next)
);

// Candidate ranking, tie-breaking and preview
router.get("/admin/campaigns/:campaignId/awards/candidates", (req, res, next) =>
  controller.getCandidatesAndRanking(req, res, next)
);

router.post("/admin/campaigns/:campaignId/awards/preview", (req, res, next) =>
  controller.previewAwardBatch(req, res, next)
);

// Admin pre-lock selection adjustments & student scholarship history
router.post("/admin/campaigns/:campaignId/awards/adjust-selection", (req, res, next) =>
  controller.adjustCandidateSelection(req, res, next)
);

router.get("/admin/campaigns/:campaignId/awards/students/:studentId/history", (req, res, next) =>
  controller.getStudentScholarshipHistory(req, res, next)
);

// Finalize selection list & lock budget
router.post("/admin/campaigns/:campaignId/awards/batches", (req, res, next) =>
  controller.createAndLockAwardBatch(req, res, next)
);

router.get("/admin/campaigns/:campaignId/awards/batches", (req, res, next) =>
  controller.listCampaignAwardBatches(req, res, next)
);

// Award batch management & disbursement
router.get("/admin/scholarship-award-batches/:batchId", (req, res, next) =>
  controller.getAwardBatchDetail(req, res, next)
);

router.post("/admin/scholarship-award-batches/:batchId/schedule", (req, res, next) =>
  controller.scheduleDisbursement(req, res, next)
);

router.post("/admin/scholarship-award-batches/:batchId/execute", (req, res, next) =>
  controller.executeBulkDisbursement(req, res, next)
);

router.post("/admin/scholarship-award-batches/:batchId/unlock", (req, res, next) =>
  controller.unlockOrCancelAwardBatch(req, res, next)
);

router.post("/admin/scholarship-award-batches/:batchId/retry", (req, res, next) =>
  controller.retryFailedDisbursement(req, res, next)
);

router.post("/admin/scholarship-award-batches/:batchId/recover-stalled", (req, res, next) =>
  controller.recoverStalledProcessingBatch(req, res, next)
);

module.exports = router;
