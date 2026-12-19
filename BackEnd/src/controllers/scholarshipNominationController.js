const nominations = require("../services/scholarshipNominationService");
const { handle } = require("../utils/http");

const body = (req) => req.body || {};
const ctx = (req) => ({ userId: req.user.id, member: req.verifierMember, org: req.verifierOrg });

// Nominating organization (VERIFIER)
exports.listCampaigns = handle((req) => nominations.listNominationCampaigns(ctx(req)));
exports.listAwards = handle((req) => nominations.listNominationAwards(ctx(req)));
exports.getCampaignNominees = handle((req) => nominations.getCampaignNominees(ctx(req), req.params.campaignId));
exports.addNominees = handle((req) => nominations.addNominees(ctx(req), req.params.campaignId, body(req).nominees), 201);
exports.updateNominee = handle((req) => nominations.updateNominee(ctx(req), req.params.applicationId, body(req)));
exports.deleteNominee = handle((req) => nominations.deleteNominee(ctx(req), req.params.applicationId));
exports.submitList = handle((req) => nominations.submitNominationList(ctx(req), req.params.campaignId, body(req)));
exports.saveDraftConfirmation = handle((req) => nominations.saveDraftConfirmation(ctx(req), req.params.campaignId, body(req)));
exports.issueCredentials = handle((req) => nominations.issueStudentCredentials(ctx(req), req.params.applicationId));

// Student & Public Activation
exports.activateStudentAccount = handle((req) => nominations.activateNominatedStudentAccount(body(req)));
exports.listPendingLinks = handle((req) => nominations.listPendingNominationLinks(req.user.id));
exports.confirmAccountLink = handle((req) =>
  nominations.confirmNominationAccountLink(req.user.id, req.params.applicationId, { accept: true })
);
exports.rejectAccountLink = handle((req) =>
  nominations.confirmNominationAccountLink(req.user.id, req.params.applicationId, { accept: false })
);

// Admin
exports.getQuotas = handle((req) => nominations.getNominationQuotas(req.params.campaignId));
exports.setQuotas = handle((req) => nominations.setNominationQuotas(req.user.id, req.params.campaignId, body(req)));
exports.reclaimQuota = handle((req) =>
  nominations.reclaimOverdueQuota(req.user.id, req.params.campaignId, req.params.organizationId, body(req)));
exports.adminOverview = handle((req) => nominations.getAdminNominationOverview(req.params.campaignId));
exports.adminSchoolNominees = handle((req) =>
  nominations.getAdminSchoolNominees(req.params.campaignId, req.params.organizationId));
exports.adminSchoolNomineeDetail = handle((req) =>
  nominations.getAdminSchoolNomineeDetail(req.params.campaignId, req.params.organizationId, req.params.applicationId));
exports.adminResolveAccount = handle((req) =>
  nominations.adminResolveNominationAccount(req.user.id, req.params.applicationId, body(req))
);
