const { Types } = require("mongoose");
const { ScholarshipApplication, VerificationReport, VerificationReportRevision } = require("../../src/models");
const sms = require("../../src/services/smsService");

const parentName = "Nguyễn Thị Lan";
const phone = "0912345678";
const identityImage = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a+/sAAAAASUVORK5CYII=", "base64");

async function seedGuardian(studentId, guardian = {}, { accepted = true } = {}) {
  const [campaignId, organizationId, assignmentId, createdByMembershipId] = Array.from({ length: 4 }, () => new Types.ObjectId());
  const application = await ScholarshipApplication.create({ studentId, campaignId, applicationCode: "HS-TEST-" + String(campaignId).slice(-6),
    status: accepted ? "DOSSIER_VERIFIED" : "SUBMITTED", dossierVerification: { status: accepted ? "VERIFIED" : "PENDING_REVIEW" } });
  const report = await VerificationReport.create({ applicationId: application.id, campaignId, assignmentId, organizationId,
    verificationStatus: "MANAGER_APPROVED", handoverStatus: accepted ? "ADMIN_ACCEPTED" : "SUBMITTED_TO_ADMIN",
    approvedConclusion: "ELIGIBLE", approvedAt: new Date() });
  const revision = await VerificationReportRevision.create({ reportId: report.id, revisionNumber: 1, applicationId: application.id,
    campaignId, assignmentId, organizationId, createdByMembershipId, proposedConclusion: "ELIGIBLE", status: "APPROVED",
    verifiedGuardian: { fullName: parentName, relationship: "MOTHER", phone, ...guardian } });
  await VerificationReport.updateOne({ _id: report.id }, { $set: {
    currentApprovedRevisionId: revision.id, ...(accepted && {
      adminAcceptedRevisionId: revision.id, adminAcceptedAt: new Date(), adminAcceptedConclusion: "ELIGIBLE",
    }),
  } });
  return { application, report, revision };
}

function mockSms() {
  let sent;
  jest.spyOn(sms, "assertConfiguration").mockImplementation(() => {});
  const send = jest.spyOn(sms, "sendOtp").mockImplementation(async (destination, code) => { sent = { destination, code }; });
  return { send, last: () => sent };
}

module.exports = { seedGuardian, mockSms, parentName, phone, identityImage };
