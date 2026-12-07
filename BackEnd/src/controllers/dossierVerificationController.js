const dossierVerificationService = require("../services/dossierVerificationService");
const { handle, validationError } = require("../utils/http");
const {
  VerificationSupplementRequest,
  VerificationReport,
  ScholarshipApplication,
  VerificationAssignment,
} = require("../models");
const { NOT_FOUND, FORBIDDEN } = require("../utils/errors");

exports.getVerificationDetails = handle((req) =>
  dossierVerificationService.getVerificationDetails(req.user.id, req.params.assignmentId)
);

exports.startVerification = handle((req) =>
  dossierVerificationService.startVerification(req.user.id, req.params.assignmentId)
);

exports.updateVerifiedProfile = handle((req) =>
  dossierVerificationService.updateVerifiedProfile(
    req.user.id,
    req.params.assignmentId,
    req.body
  )
);

exports.updateVerifiedGuardian = handle((req) =>
  dossierVerificationService.updateVerifiedGuardian(
    req.user.id,
    req.params.assignmentId,
    req.body
  )
);

exports.updateVerifiedSchool = handle((req) =>
  dossierVerificationService.updateVerifiedSchool(
    req.user.id,
    req.params.assignmentId,
    req.body
  )
);

exports.updateHardshipAssessment = handle((req) =>
  dossierVerificationService.updateHardshipAssessment(
    req.user.id,
    req.params.assignmentId,
    req.body
  )
);

exports.uploadDocument = handle((req) =>
  dossierVerificationService.uploadVerificationDocument(
    req.user.id,
    req.params.assignmentId,
    req.file,
    req.body
  ),
  201
);

exports.verifyDocument = handle((req) =>
  dossierVerificationService.verifyDocument(
    req.user.id,
    req.params.assignmentId,
    req.params.documentId,
    req.body
  )
);

exports.createSupplementRequest = handle((req) =>
  dossierVerificationService.createSupplementRequest(
    req.user.id,
    req.params.assignmentId,
    req.body
  ),
  201
);

exports.studentRespondSupplement = handle((req) =>
  dossierVerificationService.studentRespondSupplement(
    req.user.id,
    req.params.requestId,
    req.body
  )
);

exports.getStudentSupplementRequests = handle(async (req) => {
  const application = await ScholarshipApplication.findById(req.params.applicationId);
  if (!application) throw NOT_FOUND("Hồ sơ học bổng không tồn tại");
  if (String(application.studentId) !== String(req.user.id) && req.user.role !== "ADMIN") {
    throw FORBIDDEN("Không có quyền xem yêu cầu bổ sung của hồ sơ này");
  }

  const requests = await VerificationSupplementRequest.find({
    applicationId: application._id,
  })
    .sort({ createdAt: -1 })
    .lean();

  return requests;
});

exports.createVerificationSession = handle((req) =>
  dossierVerificationService.createVerificationSession(
    req.user.id,
    req.params.assignmentId,
    req.body
  ),
  201
);

exports.getPriorityScore = handle((req) =>
  dossierVerificationService.getPriorityScore(req.user.id, req.params.assignmentId)
);

exports.updateConclusion = handle((req) =>
  dossierVerificationService.updateConclusion(
    req.user.id,
    req.params.assignmentId,
    req.body
  )
);

exports.getCompletionChecklist = handle((req) =>
  dossierVerificationService.getCompletionChecklist(
    req.user.id,
    req.params.assignmentId
  )
);

exports.submitForReview = handle((req) =>
  dossierVerificationService.submitForReview(
    req.user.id,
    req.params.assignmentId,
    req.body || {}
  )
);

exports.getVerifierDashboardProgress = handle((req) =>
  dossierVerificationService.getVerifierDashboardProgress(
    req.user.id,
    req.query.campaignId
  )
);

exports.getCampaignVerificationProgressAdmin = handle((req) =>
  dossierVerificationService.getCampaignVerificationProgressAdmin(
    req.user.id,
    req.params.campaignId
  )
);

exports.getAdminVerificationReport = handle(async (req) => {
  if (req.user.role !== "ADMIN") throw FORBIDDEN("Chỉ Quản trị viên mới có quyền xem báo cáo");
  const application = await ScholarshipApplication.findById(req.params.applicationId);
  if (!application) throw NOT_FOUND("Hồ sơ học bổng không tồn tại");

  const report = await VerificationReport.findOne({
    applicationId: application._id,
    isCurrent: true,
  })
    .populate("organizationId", "name code")
    .populate("preparedByMembershipId")
    .lean();

  if (!report) throw NOT_FOUND("Chưa có báo cáo xác minh cho hồ sơ này");
  return report;
});
