const campaigns = require("../services/campaignService");
const contributions = require("../services/contributionService");
const scholarships = require("../services/scholarshipService");
const paperDossiers = require("../services/paperDossierService");
const scholarshipPayments = require("../services/scholarshipPaymentService");
const { handle, parsePaging } = require("../utils/http");
const { isObjectIdOrHexString } = require("mongoose");
const { ENROLLMENT_NOT_FOUND } = require("../utils/errors");
const Enrollment = require("../models/Enrollment");
const { assertPermission } = require("../services/rolePermissionService");

const body = (req) => req.body || {};

// Campaigns — public
exports.listCampaigns = handle((req) => campaigns.listCampaigns(req.query, parsePaging(req.query)));
exports.getCampaign = handle((req) => campaigns.getPublicCampaign(req.params.id));
exports.getCampaignRecipients = handle((req) => campaigns.getPublicCampaignRecipients(req.params.id, parsePaging(req.query)));

// Campaigns — Admin
exports.adminListCampaigns = handle((req) => campaigns.adminListCampaigns(req.query, parsePaging(req.query)));
exports.adminGetCampaign = handle((req) => campaigns.adminGetCampaign(req.params.id));
exports.createCampaign = handle((req) => campaigns.createCampaign(req.user.id, body(req)), 201);
exports.updateCampaign = handle((req) => campaigns.updateCampaign(req.user.id, req.params.id, body(req)));
exports.deleteCampaign = handle((req) => campaigns.deleteDraftCampaign(req.user.id, req.params.id));
exports.getCampaignChecklist = handle((req) => campaigns.getCampaignChecklist(req.params.id, req.user?.role));
exports.updateCampaignChecklist = handle((req) => campaigns.updateCampaignChecklist(req.user.id, req.params.id, body(req)));
exports.updateCampaignPriorityPolicy = handle((req) => campaigns.updateCampaignPriorityPolicy(req.user.id, req.params.id, body(req)));
exports.publishCampaign = handle((req) => campaigns.publishCampaign(req.user.id, req.params.id));
exports.closeCampaign = handle((req) => campaigns.closeCampaign(req.user.id, req.params.id, body(req).note));
exports.pauseFunding = handle((req) => campaigns.pauseFunding(req.user.id, req.params.id, body(req).note));
exports.resumeFunding = handle((req) => campaigns.resumeFunding(req.user.id, req.params.id, body(req)));
exports.reopenFunding = handle((req) => campaigns.reopenFunding(req.user.id, req.params.id, body(req)));
exports.closeFunding = handle((req) => campaigns.closeFunding(req.user.id, req.params.id, body(req).note));
exports.pauseApplications = handle((req) => campaigns.pauseApplications(req.user.id, req.params.id, body(req).note));
exports.resumeApplications = handle((req) => campaigns.resumeApplications(req.user.id, req.params.id, body(req)));
exports.closeApplications = handle((req) => campaigns.closeApplications(req.user.id, req.params.id, body(req).note));
exports.reopenCampaign = handle((req) => campaigns.reopenCampaign(req.user.id, req.params.id, body(req)));
exports.reconcileCampaignFunding = handle((req) => campaigns.reconcileCampaignFunding(req.user.id, req.params.id, body(req)));
exports.adminListContributions = handle((req) =>
  contributions.adminListContributions(req.params.id, req.query, parsePaging(req.query))
);
exports.adminListAllContributions = handle((req) =>
  contributions.adminListAllContributions(req.query, parsePaging(req.query))
);
exports.adminModerateContribution = handle((req) =>
  contributions.adminModerateContribution(req.user.id, req.params.id, body(req))
);
exports.adminSyncContribution = handle((req) =>
  contributions.adminSyncContribution(req.user.id, req.params.id)
);

// Public Contributions & Donation Feed
exports.createPublicContribution = handle((req) =>
  contributions.createPublicContribution(req.params.id, body(req), req.user), 201
);
exports.getPublicDonationFeed = handle((req) =>
  contributions.getPublicDonationFeed(req.params.id, req.query, parsePaging(req.query))
);
exports.getPublicContributionStatus = handle((req) =>
  contributions.getPublicContributionStatus(body(req))
);
exports.getPublicContributionReceipt = handle((req) =>
  contributions.getPublicContributionReceipt(body(req))
);

// Backward-compatible Sponsor donation (now public, no role SPONSOR required)
exports.createContribution = handle((req) =>
  contributions.createPublicContribution(req.params.id, body(req), req.user), 201
);
exports.getMyContributions = handle((req) => contributions.getMyContributions(req.user.id, req.query, parsePaging(req.query)));
exports.getCampaignImpact = handle((req) => contributions.getCampaignImpact(req.user.id, req.params.id));

// Student
exports.applyForScholarship = handle((req) => scholarships.applyForScholarship(req.user.id, req.params.id, body(req)), 201);
exports.createDossier = handle((req) => scholarships.createDossier(req.user.id, req.params.id, body(req)), 201);
exports.updateDossier = handle((req) => scholarships.updateDossier(req.user.id, req.params.id, body(req)));
exports.submitDossier = handle((req) => scholarships.submitDossier(req.user.id, req.params.id, body(req)));
exports.resubmitApplication = handle((req) => scholarships.resubmitApplication(req.user.id, req.params.id, body(req)));
exports.withdrawDossier = handle((req) => scholarships.withdrawDossier(req.user.id, req.params.id, body(req)));
exports.getMyApplications = handle((req) => scholarships.getMyApplications(req.user.id, parsePaging(req.query)));
exports.getMyApplicationDetail = handle((req) => scholarships.getMyApplicationDetail(req.user.id, req.params.id));
exports.declarePaperDispatch = handle((req) => scholarships.declarePaperDispatch(req.user.id, req.params.id, body(req)));
exports.getMyApplicationPaperReceipts = handle((req) =>
  paperDossiers.studentGetApplicationPaperReceipts(req.user.id, req.params.id)
);
exports.getMyScholarships = handle((req) => scholarships.getMyScholarships(req.user.id));
exports.setPublicConsent = handle((req) => scholarships.setPublicConsent(req.user.id, req.params.id, body(req)));
exports.payWithScholarship = handle(async (req) => {
  let studentId = req.user.id;
  if (req.user.role === "PARENT") {
    await assertPermission("parent.payment", req.user.role);
    if (!isObjectIdOrHexString(req.params.id)) throw ENROLLMENT_NOT_FOUND();
    const enrollment = await Enrollment.findById(req.params.id).select("studentId").lean();
    if (!enrollment) throw ENROLLMENT_NOT_FOUND();
    studentId = enrollment.studentId;
  }
  return scholarshipPayments.payWithScholarship(studentId, req.params.id, body(req).scholarshipId, req.user.id);
});

// Scholarship applications — Admin
exports.adminListApplications = handle((req) => scholarships.adminListApplications(req.query, parsePaging(req.query)));
exports.adminGetApplication = handle((req) => scholarships.adminGetApplication(req.params.id));
exports.verifyDossierApplication = handle((req) => scholarships.verifyDossierApplication(req.user.id, req.params.id, body(req)));
exports.adminScreenApplication = handle((req) => scholarships.adminScreenApplication(req.user.id, req.params.id, body(req)));
exports.adminAssignVerifier = handle((req) => scholarships.adminAssignVerifier(req.user.id, req.params.id, body(req)));
exports.adminListVerifiers = handle(() => scholarships.adminListVerifiers());
exports.getVerifierApplications = handle((req) => scholarships.getVerifierApplications(req.user.id, req.query, parsePaging(req.query)));
exports.verifierGetApplication = handle((req) => scholarships.verifierGetApplication(req.user.id, req.params.id));
exports.verifierSubmitResult = handle((req) => scholarships.verifierSubmitResult(req.user.id, req.params.id, body(req)));
exports.adminReviewApplicationDocument = handle((req) =>
  scholarships.adminReviewApplicationDocument(req.user.id, req.params.id, req.params.documentId, body(req))
);
exports.approveApplication = handle((req) => scholarships.approveApplication(req.user.id, req.params.id, body(req)));
exports.rejectApplication = handle((req) => scholarships.rejectApplication(req.user.id, req.params.id, body(req)));
exports.requestInformation = handle((req) => scholarships.requestInformation(req.user.id, req.params.id, body(req)));

// Paper Dossier Receipt — Admin (AID-04)
exports.intakePaperDossier = handle((req) => paperDossiers.intakePaperDossier(req.user.id, body(req)), 201);
exports.adminListPaperReceipts = handle((req) => paperDossiers.adminListPaperReceipts(req.query, parsePaging(req.query)));
exports.adminGetPaperReceipt = handle((req) => paperDossiers.adminGetPaperReceipt(req.params.id));
exports.linkPaperDossier = handle((req) => paperDossiers.linkPaperDossierToApplication(req.user.id, req.params.id, body(req)));
exports.reconcilePaperDossier = handle((req) => paperDossiers.reconcilePaperDossier(req.user.id, req.params.id, body(req)));
exports.rejectPaperDossier = handle((req) => paperDossiers.rejectPaperDossier(req.user.id, req.params.id, body(req)));
exports.cancelPaperDossier = handle((req) => paperDossiers.cancelPaperDossier(req.user.id, req.params.id, body(req)));
