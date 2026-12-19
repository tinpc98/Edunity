const express = require("express");
const controller = require("../controllers/scholarshipNominationController");
const authMiddleware = require("../middlewares/authMiddleware");
const requireRole = require("../middlewares/requireRole");
const { requireVerifierOrg } = require("../middlewares/verifierOrgMiddleware");

const rateLimit = require("../middlewares/rateLimit");

const router = express.Router();
const admin = [authMiddleware, requireRole("ADMIN")];
const student = [authMiddleware, requireRole("STUDENT")];
const verifierAny = [authMiddleware, requireVerifierOrg()];
const verifierManager = [authMiddleware, requireVerifierOrg({ requireManager: true })];

// Public one-time activation for newly provisioned nominated students
router.post("/auth/activate-nominated-student", rateLimit.resetPassword, controller.activateStudentAccount);

// Student ownership confirmation for existing Edunity accounts nominated by a school
router.get("/me/scholarship-nominations/pending-links", student, controller.listPendingLinks);
router.post("/me/scholarship-nominations/:applicationId/confirm-link", student, controller.confirmAccountLink);
router.post("/me/scholarship-nominations/:applicationId/reject-link", student, controller.rejectAccountLink);

// Nominating organization: build and send the list of students
router.get("/verifier/nominations/campaigns", verifierAny, controller.listCampaigns);
router.get("/verifier/nominations/results", verifierManager, controller.listAwards);
router.get("/verifier/nominations/campaigns/:campaignId", verifierAny, controller.getCampaignNominees);
router.post("/verifier/nominations/campaigns/:campaignId/nominees", verifierManager, controller.addNominees);
router.put("/verifier/nominations/campaigns/:campaignId/confirmation-draft", verifierManager, controller.saveDraftConfirmation);
router.post("/verifier/nominations/campaigns/:campaignId/submit", verifierManager, controller.submitList);
router.patch("/verifier/nominations/nominees/:applicationId", verifierManager, controller.updateNominee);
router.delete("/verifier/nominations/nominees/:applicationId", verifierManager, controller.deleteNominee);
router.post("/verifier/nominations/nominees/:applicationId/issue-credentials", verifierManager, controller.issueCredentials);

// Admin: slots each organization may nominate in a campaign & account dispute verification
router.get("/admin/campaigns/:campaignId/nomination-quotas", admin, controller.getQuotas);
router.put("/admin/campaigns/:campaignId/nomination-quotas", admin, controller.setQuotas);
router.post("/admin/campaigns/:campaignId/nomination-quotas/:organizationId/reclaim", admin, controller.reclaimQuota);
router.get("/admin/campaigns/:campaignId/nomination-schools", admin, controller.adminOverview);
router.get("/admin/campaigns/:campaignId/nomination-schools/:organizationId", admin, controller.adminSchoolNominees);
router.get("/admin/campaigns/:campaignId/nomination-schools/:organizationId/nominees/:applicationId", admin, controller.adminSchoolNomineeDetail);
router.post("/admin/scholarship-nominations/:applicationId/verify-account", admin, controller.adminResolveAccount);

module.exports = router;
