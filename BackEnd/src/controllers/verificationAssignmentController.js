const service = require("../services/verificationAssignmentService");
const { VerificationAssignmentBatch } = require("../models");
const { handle, parsePaging } = require("../utils/http");
const { NOT_FOUND } = require("../utils/errors");

// ======================== ADMIN ASSIGNMENT CONTROLLERS ========================
exports.getAssignmentSummary = handle(async (req) => {
  return service.getAssignmentSummary(req.params.campaignId);
});

exports.getAssignmentGroups = handle(async (req) => {
  return service.getAssignmentGroups(req.params.campaignId);
});

exports.getAssignmentSuggestions = handle(async (req) => {
  const applicationIds = req.query.applicationIds
    ? Array.isArray(req.query.applicationIds)
      ? req.query.applicationIds
      : req.query.applicationIds.split(",")
    : [];
  return service.getAssignmentSuggestions(req.params.campaignId, {
    applicationIds,
    provinceCode: req.query.provinceCode,
    wardCode: req.query.wardCode,
  });
});

exports.adminListAssignments = handle(async (req) => {
  return service.adminListAssignments(
    req.params.campaignId,
    req.query,
    parsePaging(req.query)
  );
});

exports.previewBulkAssignment = handle(async (req) => {
  return service.previewBulkAssignment(req.params.campaignId, req.body);
});

exports.executeBulkAssignment = handle(async (req) => {
  const idempotencyKey = req.headers["idempotency-key"] || req.body?.idempotencyKey;
  return service.executeBulkAssignment(req.user.id, req.params.campaignId, {
    ...req.body,
    idempotencyKey,
  });
}, 201);

exports.getBatch = handle(async (req) => {
  const batch = await VerificationAssignmentBatch.findById(req.params.batchId)
    .populate("organizationId", "name code")
    .populate("assignedBy", "name email")
    .lean();
  if (!batch) throw NOT_FOUND("Batch phân công không tồn tại");
  return batch;
});

exports.transferAssignment = handle(async (req) => {
  return service.transferAssignment(req.user.id, req.params.assignmentId, req.body);
});

exports.revokeAssignment = handle(async (req) => {
  return service.revokeAssignment(req.user.id, req.params.assignmentId, req.body);
});

// ======================== VERIFIER PLATFORM CONTROLLERS ========================
exports.verifierGetAssignments = handle(async (req) => {
  return service.verifierGetAssignments(
    req.user,
    req.verifierMember,
    req.query,
    parsePaging(req.query)
  );
});

exports.verifierGetAssignmentDetail = handle(async (req) => {
  return service.verifierGetAssignmentDetail(
    req.user,
    req.verifierMember,
    req.params.assignmentId
  );
});

exports.verifierGetSummary = handle(async (req) => {
  return service.verifierGetSummary(req.user, req.verifierMember);
});

exports.verifierReceiveAssignment = handle(async (req) => {
  return service.verifierReceiveAssignment(
    req.user,
    req.verifierMember,
    req.params.assignmentId
  );
});

exports.verifierBulkReceive = handle(async (req) => {
  return service.verifierBulkReceive(
    req.user,
    req.verifierMember,
    req.body?.assignmentIds
  );
});

exports.verifierBulkAssignStaff = handle(async (req) => {
  return service.verifierBulkAssignStaff(
    req.user,
    req.verifierMember,
    req.body
  );
});

exports.verifierReassignStaff = handle(async (req) => {
  return service.verifierReassignStaff(
    req.user,
    req.verifierMember,
    req.params.assignmentId,
    req.body
  );
});
