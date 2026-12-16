const service = require("../services/verificationOrganizationService");
const { AuditLog } = require("../models");
const { handle } = require("../utils/http");

// ======================== ADMIN CONTROLLERS ========================
exports.listOrganizations = handle(async (req) => {
  return service.listOrganizations(req.query);
});

exports.getOrganization = handle(async (req) => {
  return service.getOrganization(req.params.id);
});

exports.createOrganization = handle(async (req) => {
  return service.createOrganization(req.user.id, req.body);
}, 201);

exports.updateOrganization = handle(async (req) => {
  return service.updateOrganization(req.user.id, req.params.id, req.body);
});

exports.submitForVerification = handle(async (req) => {
  return service.submitForVerification(req.user.id, req.params.id, req.body?.notes);
});

exports.verifyQualification = handle(async (req) => {
  return service.verifyQualification(req.user.id, req.params.id, req.body);
});

exports.activateOrganization = handle(async (req) => {
  return service.activateOrganization(req.user.id, req.params.id);
});

exports.suspendOrganization = handle(async (req) => {
  return service.suspendOrganization(req.user.id, req.params.id, req.body);
});

exports.reactivateOrganization = handle(async (req) => {
  return service.reactivateOrganization(req.user.id, req.params.id, req.body);
});

exports.deactivateOrganization = handle(async (req) => {
  return service.deactivateOrganization(req.user.id, req.params.id, req.body);
});

exports.addScope = handle(async (req) => {
  return service.addScope(req.user.id, req.params.id, req.body);
}, 201);

exports.updateScope = handle(async (req) => {
  return service.updateScope(req.user.id, req.params.id, req.params.scopeId, req.body);
});

exports.deactivateScope = handle(async (req) => {
  return service.deactivateScope(req.user.id, req.params.id, req.params.scopeId, req.body);
});

exports.removeScope = handle(async (req) => {
  return service.removeScope(req.user.id, req.params.id, req.params.scopeId);
});

exports.addDocument = handle(async (req) => {
  return service.addDocument(req.user.id, req.params.id, req.body);
}, 201);

exports.verifyDocument = handle(async (req) => {
  return service.verifyDocument(req.user.id, req.params.id, req.params.docId, req.body);
});

exports.listMembers = handle(async (req) => {
  return service.listMembers(req.params.id, req.query);
});

exports.inviteMember = handle(async (req) => {
  return service.inviteMember(req.user.id, req.params.id, req.body);
}, 201);

exports.replaceManager = handle(async (req) => {
  return service.replaceManager(req.user.id, req.params.id, req.body);
}, 201);

exports.resendInvitation = handle(async (req) => {
  return service.resendInvitation(req.user.id, req.params.id, req.params.memberId);
});

exports.updateMemberRole = handle(async (req) => {
  return service.updateMemberRole(req.user.id, req.params.id, req.params.memberId, req.body.memberRole);
});

exports.suspendMember = handle(async (req) => {
  return service.suspendMember(req.user.id, req.params.id, req.params.memberId, req.body?.reason);
});

exports.reactivateMember = handle(async (req) => {
  return service.reactivateMember(req.user.id, req.params.id, req.params.memberId);
});

exports.revokeMember = handle(async (req) => {
  return service.revokeMember(req.user.id, req.params.id, req.params.memberId, req.body?.reason);
});

exports.getAuditLogs = handle(async (req) => {
  const logs = await AuditLog.find({ targetId: req.params.id })
    .populate("actorAdminId", "email role")
    .sort({ createdAt: -1 })
    .limit(100)
    .lean();
  return logs;
});

// ======================== PUBLIC INVITATION CONTROLLERS ========================
exports.validateInvitation = handle(async (req) => {
  return service.validateInvitationToken(req.query.token);
});

exports.acceptInvitation = handle(async (req) => {
  const token = req.body?.token;
  return service.acceptInvitation(token, req.body || {});
});

// ======================== VERIFIER PLATFORM CONTROLLERS ========================
exports.getVerifierMe = handle(async (req) => {
  return service.getVerifierMe(req.user.id);
});

exports.getVerifierOrganization = handle(async (req) => {
  return service.getVerifierOrganization(req.user.id);
});

exports.getVerifierMembers = handle(async (req) => {
  return service.getVerifierMembers(req.user.id);
});

exports.getVerifierScopes = handle(async (req) => {
  return service.getVerifierScopes(req.user.id);
});

exports.verifierInviteMember = handle(async (req) => {
  return service.inviteMember(req.user.id, req.verifierMember.organizationId, req.body);
}, 201);

exports.verifierResendInvitation = handle(async (req) => {
  return service.resendInvitation(req.user.id, req.verifierMember.organizationId, req.params.memberId);
});

exports.verifierUpdateMemberRole = handle(async (req) => {
  return service.updateMemberRole(req.user.id, req.verifierMember.organizationId, req.params.memberId, req.body.memberRole);
});

exports.verifierSuspendMember = handle(async (req) => {
  return service.suspendMember(req.user.id, req.verifierMember.organizationId, req.params.memberId, req.body?.reason);
});

exports.verifierReactivateMember = handle(async (req) => {
  return service.reactivateMember(req.user.id, req.verifierMember.organizationId, req.params.memberId);
});

exports.verifierRevokeMember = handle(async (req) => {
  return service.revokeMember(req.user.id, req.verifierMember.organizationId, req.params.memberId, req.body?.reason);
});
