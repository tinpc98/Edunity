const express = require("express");
const controller = require("../controllers/scholarshipController");
const authMiddleware = require("../middlewares/authMiddleware");
const requireRole = require("../middlewares/requireRole");
const rateLimit = require("../middlewares/rateLimit");
const { requirePermission } = require("../services/rolePermissionService");
const { AppError } = require("../utils/errors");

const router = express.Router();
const optionalAuth = authMiddleware.optionalAuth;
const admin = [authMiddleware, requireRole("ADMIN")];
const student = [authMiddleware, requireRole("STUDENT")];
const verifier = [authMiddleware, requireRole("VERIFIER", "ADMIN")];
const studentOrAdmin = [authMiddleware, requireRole("STUDENT", "ADMIN")];

// Scholarship Campaign — public
router.get("/campaigns", controller.listCampaigns);
router.get("/campaigns/:id", controller.getCampaign);
router.get("/campaigns/:id/recipients", controller.getCampaignRecipients);
router.get("/campaigns/:id/checklist", studentOrAdmin, controller.getCampaignChecklist);

// Explicit Public API endpoints (/api/public/campaigns/...)
router.get("/public/campaigns", controller.listCampaigns);
router.get("/public/campaigns/:id", controller.getCampaign);
router.get("/public/campaigns/:id/recipients", controller.getCampaignRecipients);
router.post("/public/campaigns/:id/contributions", rateLimit.publicDonationCreate, optionalAuth, controller.createPublicContribution);
router.get("/public/campaigns/:id/contributions", controller.getPublicDonationFeed);
router.post("/public/contributions/status", rateLimit.publicContributionStatus, controller.getPublicContributionStatus);
router.post("/public/contributions/receipt", rateLimit.publicContributionReceipt, controller.getPublicContributionReceipt);

// Scholarship Campaign — Admin only (BR-16).
router.get("/admin/campaigns", admin, controller.adminListCampaigns);
router.post("/admin/campaigns", admin, controller.createCampaign);
router.get("/admin/campaigns/:id", admin, controller.adminGetCampaign);
router.patch("/admin/campaigns/:id", admin, controller.updateCampaign);
router.delete("/admin/campaigns/:id", admin, controller.deleteCampaign);
router.put("/admin/campaigns/:id/checklist", admin, controller.updateCampaignChecklist);
router.patch("/admin/campaigns/:id/priority-policy", admin, controller.updateCampaignPriorityPolicy);
router.post("/admin/campaigns/:id/publish", admin, controller.publishCampaign);
router.post("/admin/campaigns/:id/close", admin, controller.closeCampaign);
router.post("/admin/campaigns/:id/reopen", admin, controller.reopenCampaign);
router.post("/admin/campaigns/:id/pause-funding", admin, controller.pauseFunding);
router.post("/admin/campaigns/:id/resume-funding", admin, controller.resumeFunding);
router.post("/admin/campaigns/:id/reopen-funding", admin, controller.reopenFunding);
router.post("/admin/campaigns/:id/close-funding", admin, controller.closeFunding);
router.post("/admin/campaigns/:id/pause-applications", admin, controller.pauseApplications);
router.post("/admin/campaigns/:id/resume-applications", admin, controller.resumeApplications);
router.post("/admin/campaigns/:id/close-applications", admin, controller.closeApplications);
router.post("/admin/campaigns/:id/reconcile-funding", admin, controller.reconcileCampaignFunding);
router.get("/admin/campaigns/:id/contributions", admin, controller.adminListContributions);
router.get("/admin/contributions", admin, controller.adminListAllContributions);
router.patch("/admin/contributions/:id/moderate", admin, controller.adminModerateContribution);
router.post("/admin/contributions/:id/sync", admin, controller.adminSyncContribution);

// Public / Authenticated Contributions (no role SPONSOR required)
router.post("/campaigns/:id/contributions", rateLimit.publicDonationCreate, optionalAuth, controller.createPublicContribution);
router.get("/campaigns/:id/contributions", controller.getPublicDonationFeed);

router.get("/sponsor/contributions", authMiddleware, requireRole("SPONSOR"), requirePermission("sponsor.contributions"), controller.getMyContributions);
router.get("/sponsor/campaigns/:id/impact", authMiddleware, (req, res) => {
  return res.status(403).json({
    success: false,
    error: "SPONSOR_PORTAL_RETIRED",
    message: "Phân hệ Nhà tài trợ đã được tích hợp công khai. Vui lòng truy cập trang Từ thiện & Học bổng.",
    redirectUrl: "/charity",
  });
});

// Students no longer apply or edit dossiers themselves: schools/agencies nominate them (scholarshipNominationRoutes).
const SELF_APPLY_DISABLED_MESSAGE =
  "Chiến dịch này áp dụng hình thức nhà trường đề cử. Học sinh không thể tự đăng ký học bổng.";
const selfApplyDisabled = (req, res, next) =>
  next(new AppError(SELF_APPLY_DISABLED_MESSAGE, "SELF_APPLY_DISABLED", 403));

// Scholarship — Student
router.post("/campaigns/:id/applications", student, selfApplyDisabled);
router.post("/campaigns/:id/dossiers", student, selfApplyDisabled);
router.get("/me/scholarship-applications", student, controller.getMyApplications);
router.get("/me/scholarship-applications/:id", student, controller.getMyApplicationDetail);
router.post("/me/scholarship-applications/:id/paper-dispatch", student, selfApplyDisabled);
router.get("/me/scholarship-applications/:id/paper-receipts", student, controller.getMyApplicationPaperReceipts);
router.post("/me/scholarship-applications/:id/public-consent", student, controller.setPublicConsent);
router.patch("/me/scholarship-dossiers/:id", student, selfApplyDisabled);
router.post("/me/scholarship-dossiers/:id/submit", student, selfApplyDisabled);
router.post("/me/scholarship-dossiers/:id/withdraw", student, controller.withdrawDossier);
router.post("/me/scholarship-applications/:id/resubmit", student, selfApplyDisabled);
router.get("/me/scholarships", student, controller.getMyScholarships);
router.post("/enrollments/:id/scholarship-payment", authMiddleware, requireRole("STUDENT", "PARENT"), controller.payWithScholarship);

// Scholarship — Admin
router.get("/admin/scholarship-applications", admin, controller.adminListApplications);
router.get("/admin/scholarship-applications/:id", admin, controller.adminGetApplication);
router.post("/admin/scholarship-applications/:id/screen", admin, controller.adminScreenApplication);
router.post("/admin/scholarship-applications/:id/assign-verifier", admin, controller.adminAssignVerifier);
router.get("/admin/verifiers", admin, controller.adminListVerifiers);
router.post("/admin/scholarship-applications/:id/verify-dossier", admin, controller.verifyDossierApplication);
router.patch("/admin/scholarship-applications/:id/documents/:documentId/review", admin, controller.adminReviewApplicationDocument);
router.post("/admin/scholarship-applications/:id/approve", admin, controller.approveApplication);
router.post("/admin/scholarship-applications/:id/reject", admin, controller.rejectApplication);
router.post("/admin/scholarship-applications/:id/request-information", admin, controller.requestInformation);

// Scholarship — Verifier
router.get("/verifier/scholarship-applications", verifier, controller.getVerifierApplications);
router.get("/verifier/scholarship-applications/:id", verifier, controller.verifierGetApplication);
router.post("/verifier/scholarship-applications/:id/verify", verifier, controller.verifierSubmitResult);

// Paper Dossier Receipt — Admin (AID-04)
router.post("/admin/paper-dossiers", admin, controller.intakePaperDossier);
router.get("/admin/paper-dossiers", admin, controller.adminListPaperReceipts);
router.get("/admin/paper-dossiers/:id", admin, controller.adminGetPaperReceipt);
router.post("/admin/paper-dossiers/:id/link", admin, controller.linkPaperDossier);
router.post("/admin/paper-dossiers/:id/reconcile", admin, controller.reconcilePaperDossier);
router.post("/admin/paper-dossiers/:id/reject", admin, controller.rejectPaperDossier);
router.post("/admin/paper-dossiers/:id/cancel", admin, controller.cancelPaperDossier);

module.exports = router;
