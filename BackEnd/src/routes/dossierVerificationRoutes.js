const express = require("express");
const router = express.Router();
const controller = require("../controllers/dossierVerificationController");
const authMiddleware = require("../middlewares/authMiddleware");
const requireRole = require("../middlewares/requireRole");
const { requireVerifierOrg } = require("../middlewares/verifierOrgMiddleware");
const { singleFile } = require("../middlewares/upload");

const admin = [authMiddleware, requireRole("ADMIN")];
const verifierActive = [authMiddleware, requireVerifierOrg({ allowSuspendedOrg: false })];
const studentOnly = [authMiddleware, requireRole("STUDENT")];

// ======================== VERIFIER DOSSIER & REPORT ENDPOINTS ========================
// 8-Tab Dossier Details
router.get(
  "/verifier/assignments/:assignmentId/verification",
  authMiddleware,
  controller.getVerificationDetails
);

// Lifecycle transition: start verification
router.post(
  "/verifier/assignments/:assignmentId/start-verification",
  verifierActive,
  controller.startVerification
);

// Tab 2: Personal Profile & Guardian
router.patch(
  "/verifier/assignments/:assignmentId/verified-profile",
  verifierActive,
  controller.updateVerifiedProfile
);
router.patch(
  "/verifier/assignments/:assignmentId/verified-guardian",
  verifierActive,
  controller.updateVerifiedGuardian
);

// Tab 3: School Info
router.patch(
  "/verifier/assignments/:assignmentId/verified-school",
  verifierActive,
  controller.updateVerifiedSchool
);

// Tab 4: Hardship Assessment
router.patch(
  "/verifier/assignments/:assignmentId/hardship-assessment",
  verifierActive,
  controller.updateHardshipAssessment
);

// Tab 5: Evidence Management (Upload, Verify)
router.post(
  "/verifier/assignments/:assignmentId/documents",
  verifierActive,
  singleFile,
  controller.uploadDocument
);
router.post(
  "/verifier/assignments/:assignmentId/documents/:documentId/verify",
  verifierActive,
  controller.verifyDocument
);

// Supplement Requests
router.post(
  "/verifier/assignments/:assignmentId/supplement-requests",
  verifierActive,
  controller.createSupplementRequest
);

// Tab 6: Verification Minutes / Sessions
router.post(
  "/verifier/assignments/:assignmentId/verification-sessions",
  verifierActive,
  controller.createVerificationSession
);

// Tab 7: Priority Score
router.get(
  "/verifier/assignments/:assignmentId/priority-score",
  authMiddleware,
  controller.getPriorityScore
);

// Tab 8: Conclusion & Review Submission
router.patch(
  "/verifier/assignments/:assignmentId/conclusion",
  verifierActive,
  controller.updateConclusion
);
router.get(
  "/verifier/assignments/:assignmentId/completion-checklist",
  authMiddleware,
  controller.getCompletionChecklist
);
router.post(
  "/verifier/assignments/:assignmentId/submit-for-review",
  verifierActive,
  controller.submitForReview
);

// Verifier Organization Dashboard Progress
router.get(
  "/verifier/organization/progress",
  verifierActive,
  controller.getVerifierDashboardProgress
);

// ======================== STUDENT SUPPLEMENT ENDPOINTS ========================
router.get(
  "/student/scholarship-applications/:applicationId/supplement-requests",
  authMiddleware,
  controller.getStudentSupplementRequests
);
router.post(
  "/student/supplement-requests/:requestId/respond",
  studentOnly,
  controller.studentRespondSupplement
);

// ======================== ADMIN MONITORING ENDPOINTS ========================
router.get(
  "/admin/campaigns/:campaignId/verification-progress",
  admin,
  controller.getCampaignVerificationProgressAdmin
);
router.get(
  "/admin/scholarship-applications/:applicationId/verification-report",
  admin,
  controller.getAdminVerificationReport
);

module.exports = router;
