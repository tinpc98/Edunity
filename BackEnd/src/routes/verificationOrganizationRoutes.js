const express = require("express");
const router = express.Router();
const controller = require("../controllers/verificationOrganizationController");
const authMiddleware = require("../middlewares/authMiddleware");
const requireRole = require("../middlewares/requireRole");
const { requireVerifierOrg } = require("../middlewares/verifierOrgMiddleware");

// ======================== PUBLIC INVITATION ENDPOINTS ========================
router.get("/auth/verifier-invitations/validate", controller.validateInvitation);
router.post("/auth/verifier-invitations/accept", controller.acceptInvitation);

// ======================== ADMIN ENDPOINTS ========================
router.use("/admin/verification-organizations", authMiddleware, requireRole("ADMIN"));

router.get("/admin/verification-organizations", controller.listOrganizations);
router.post("/admin/verification-organizations", controller.createOrganization);
router.get("/admin/verification-organizations/:id", controller.getOrganization);
router.put("/admin/verification-organizations/:id", controller.updateOrganization);

// Status lifecycle transitions
router.post("/admin/verification-organizations/:id/submit-verification", controller.submitForVerification);
router.post("/admin/verification-organizations/:id/verify-qualification", controller.verifyQualification);
router.post("/admin/verification-organizations/:id/verify", controller.verifyQualification);
router.post("/admin/verification-organizations/:id/activate", controller.activateOrganization);
router.post("/admin/verification-organizations/:id/suspend", controller.suspendOrganization);
router.post("/admin/verification-organizations/:id/reactivate", controller.reactivateOrganization);
router.post("/admin/verification-organizations/:id/deactivate", controller.deactivateOrganization);

// Scopes
router.post("/admin/verification-organizations/:id/scopes", controller.addScope);
router.put("/admin/verification-organizations/:id/scopes/:scopeId", controller.updateScope);
router.post("/admin/verification-organizations/:id/scopes/:scopeId/deactivate", controller.deactivateScope);
router.delete("/admin/verification-organizations/:id/scopes/:scopeId", controller.removeScope);

// Documents
router.post("/admin/verification-organizations/:id/documents", controller.addDocument);
router.post("/admin/verification-organizations/:id/documents/:docId/verify", controller.verifyDocument);

// Members (Single MANAGER model per organization)
router.get("/admin/verification-organizations/:id/members", controller.listMembers);
router.post("/admin/verification-organizations/:id/members/invite", controller.inviteMember);
router.post("/admin/verification-organizations/:id/manager/replace", controller.replaceManager);
router.post("/admin/verification-organizations/:id/members/:memberId/resend", controller.resendInvitation);
router.put("/admin/verification-organizations/:id/members/:memberId/role", controller.updateMemberRole);
router.post("/admin/verification-organizations/:id/members/:memberId/suspend", controller.suspendMember);
router.post("/admin/verification-organizations/:id/members/:memberId/reactivate", controller.reactivateMember);
router.post("/admin/verification-organizations/:id/members/:memberId/revoke", controller.revokeMember);

// Audit history
router.get("/admin/verification-organizations/:id/audit-logs", controller.getAuditLogs);

// ======================== VERIFIER PLATFORM ENDPOINTS ========================
// Me info is accessible even if org is suspended (returns minimal status info for alert banner)
router.get("/verifier/me", authMiddleware, requireRole("VERIFIER"), controller.getVerifierMe);

// Organization details and scopes require active org and active membership
router.get(
  "/verifier/organization",
  authMiddleware,
  requireVerifierOrg(),
  controller.getVerifierOrganization
);
router.get(
  "/verifier/organization/scopes",
  authMiddleware,
  requireVerifierOrg(),
  controller.getVerifierScopes
);

// Member list is strictly VIEW-ONLY and accessible ONLY by MANAGER of an ACTIVE organization
router.get(
  "/verifier/organization/members",
  authMiddleware,
  requireVerifierOrg({ requireManager: true }),
  controller.getVerifierMembers
);

module.exports = router;
