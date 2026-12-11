const express = require("express");
const controller = require("../controllers/scholarshipNominationController");
const authMiddleware = require("../middlewares/authMiddleware");
const requireRole = require("../middlewares/requireRole");
const { requireVerifierOrg } = require("../middlewares/verifierOrgMiddleware");

const router = express.Router();
const admin = [authMiddleware, requireRole("ADMIN")];
const verifierAny = [authMiddleware, requireVerifierOrg()];
const verifierManager = [authMiddleware, requireVerifierOrg({ requireManager: true })];

// Nominating organization: build and send the list of students
router.get("/verifier/nominations/campaigns", verifierAny, controller.listCampaigns);
router.get("/verifier/nominations/campaigns/:campaignId", verifierAny, controller.getCampaignNominees);
router.post("/verifier/nominations/campaigns/:campaignId/nominees", verifierManager, controller.addNominees);
router.post("/verifier/nominations/campaigns/:campaignId/submit", verifierManager, controller.submitList);
router.patch("/verifier/nominations/nominees/:applicationId", verifierManager, controller.updateNominee);
router.delete("/verifier/nominations/nominees/:applicationId", verifierManager, controller.deleteNominee);
router.post("/verifier/nominations/nominees/:applicationId/issue-credentials", verifierManager, controller.issueCredentials);

// Admin: slots each organization may nominate in a campaign
router.get("/admin/campaigns/:campaignId/nomination-quotas", admin, controller.getQuotas);
router.put("/admin/campaigns/:campaignId/nomination-quotas", admin, controller.setQuotas);

module.exports = router;
