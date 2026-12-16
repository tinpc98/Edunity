const mongoose = require("mongoose");
const {
  ScholarshipApplication,
  Scholarship,
  VerificationOrganization,
  VerificationReport,
  VerificationReview,
  VerificationDocument,
  VerificationBatch,
  VerificationBatchItem,
} = require("../models");
const { AppError, NOT_FOUND } = require("../utils/errors");
const { decrypt } = require("../utils/pii");
const { toNum } = require("../utils/money");
const campaignService = require("./campaignService");

const sameId = (a, b) => String(a) === String(b);
const maskCccd = (cccd) => (cccd ? `********${cccd.slice(-4)}` : null);
const safeDecrypt = (value) => {
  try {
    return value ? decrypt(value) : null;
  } catch {
    return null;
  }
};

const nominationBatches = (campaignId, organizationId) =>
  VerificationBatch.find({
    campaignId,
    organizationId,
    isDeleted: { $ne: true },
    "confirmationDocument.storageKey": { $exists: true },
    status: { $nin: ["CANCELLED", "DRAFT"] },
  }).sort({ version: -1, createdAt: -1 });

const deriveNomineeReviewStatus = (app, report) => {
  if (report?.handoverStatus === "ADMIN_REVISION_REQUIRED") return "REVISION_REQUIRED";
  if (report?.handoverStatus === "ADMIN_ACCEPTED" || ["DOSSIER_VERIFIED", "APPROVED"].includes(app.status)) {
    return "ACCEPTED";
  }
  if (app.status === "REJECTED") return "REJECTED";
  if (app.status === "WITHDRAWN") return "WITHDRAWN";
  if (app.status === "DRAFT") return "DRAFT";
  if (report?.handoverStatus === "ADMIN_REVIEWING") return "ADMIN_REVIEWING";
  return "SUBMITTED";
};

const getAdminSchoolNomineeDetail = async (campaignId, organizationId, applicationId) => {
  if (
    !mongoose.isValidObjectId(campaignId) ||
    !mongoose.isValidObjectId(organizationId) ||
    !mongoose.isValidObjectId(applicationId)
  ) {
    throw NOT_FOUND("Không tìm thấy hồ sơ học sinh đề cử");
  }

  const campaign = await campaignService.getCampaignOrThrow(campaignId);
  if (campaign.verificationWorkflow === "LEGACY_DIRECT") {
    throw new AppError("Chiến dịch này dùng quy trình hồ sơ lịch sử.", "CAMPAIGN_NOMINATION_WORKFLOW_REQUIRED", 409);
  }

  const org = await VerificationOrganization.findOne({
    _id: organizationId,
    isDeleted: { $ne: true },
  })
    .select("name shortName code representative")
    .lean();
  if (!org) throw NOT_FOUND("Không tìm thấy nhà trường");

  const participation =
    (campaign.nominationQuotas || []).some((row) => sameId(row.organizationId, org._id)) ||
    Boolean(await nominationBatches(campaign._id, org._id).findOne().select("_id").lean());
  if (!participation) throw NOT_FOUND("Không tìm thấy trường được phân bổ trong chiến dịch");

  const app = await ScholarshipApplication.findOne({
    _id: applicationId,
    campaignId: campaign._id,
    "nomination.organizationId": org._id,
  }).lean();
  if (!app) throw NOT_FOUND("Không tìm thấy hồ sơ học sinh thuộc trường và chiến dịch này");

  const [report, docs, batches, award] = await Promise.all([
    VerificationReport.findOne({ applicationId: app._id, isCurrent: true, isDeleted: false }).lean(),
    VerificationDocument.find({
      applicationId: app._id,
      status: { $ne: "REMOVED_BY_STUDENT" },
    })
      .sort({ uploadedAt: -1 })
      .lean(),
    nominationBatches(campaign._id, org._id).lean(),
    Scholarship.findOne({
      campaignId: campaign._id,
      applicationId: app._id,
      status: { $in: ["ACTIVE", "EXHAUSTED", "EXPIRED"] },
    })
      .select("_id code status validFrom")
      .lean(),
  ]);

  const batchIds = batches.map((b) => b._id);
  const [batchItems, reviews] = await Promise.all([
    batchIds.length
      ? VerificationBatchItem.find({
          batchId: { $in: batchIds },
          applicationId: app._id,
          isDeleted: { $ne: true },
        })
          .sort({ createdAt: -1 })
          .lean()
      : [],
    report
      ? VerificationReview.find({
          reportId: report._id,
          isDeleted: { $ne: true },
        })
          .populate("reviewerUserId", "email role adminProfile verifierProfile")
          .sort({ reviewedAt: -1 })
          .lean()
      : [],
  ]);

  const latestBatch = batches[0] || null;
  const latestPendingItem = latestBatch
    ? batchItems.find(
        (it) =>
          sameId(it.batchId, latestBatch._id) &&
          ["SUBMITTED", "ADMIN_REVIEWING"].includes(it.itemReviewStatus)
      ) || null
    : null;

  const profile = report?.verifiedProfile || {};
  const verifiedSchool = report?.verifiedSchoolInfo || {};
  const verifiedGuardian = report?.verifiedGuardian || {};

  const residenceParts = [
    profile.residenceAddressDetail || app.applicantInfo?.permanentAddress || null,
    app.applicantInfo?.residenceWardName || profile.residenceWardName || app.applicantInfo?.permanentCommune || null,
    app.applicantInfo?.permanentDistrict || null,
    app.applicantInfo?.residenceProvinceName || profile.residenceProvinceName || app.applicantInfo?.permanentProvince || null,
  ].filter(Boolean);

  const guardianSource =
    app.guardianInfo || (verifiedGuardian.fullName || verifiedGuardian.phone ? verifiedGuardian : null);
  const guardianInfo = guardianSource
    ? {
        fullName: app.guardianInfo?.fullName || verifiedGuardian.fullName || null,
        relationship: app.guardianInfo?.relationship || verifiedGuardian.relationship || null,
        phone: app.guardianInfo?.phone || verifiedGuardian.phone || null,
        email: app.guardianInfo?.email || null,
        occupation: app.guardianInfo?.occupation || null,
        address: app.guardianInfo?.address || null,
        notes: verifiedGuardian.notes || null,
      }
    : null;

  const refByDocId = new Map((report?.evidenceReferences || []).map((ref) => [String(ref.documentId), ref]));
  const evidenceDocuments = [];
  for (const doc of docs) {
    const ref = refByDocId.get(String(doc._id));
    for (const [fileIndex, file] of (doc.files || []).entries()) {
      if (!file?.storageKey) continue;
      const baseTitle =
        doc.title || ref?.title || doc.checklistItemCode || doc.documentType || "Tài liệu minh chứng";
      const sideSuffix =
        file.side === "FRONT"
          ? " (Mặt trước)"
          : file.side === "BACK"
            ? " (Mặt sau)"
            : doc.files.length > 1
              ? ` (${fileIndex + 1})`
              : "";
      evidenceDocuments.push({
        id: `${doc._id}-${fileIndex}`,
        title: `${baseTitle}${sideSuffix}`,
        documentType: doc.documentType || ref?.documentType || null,
        checklistItemCode: doc.checklistItemCode || ref?.checklistItemCode || null,
        status: ref?.status || doc.status || null,
        storageKey: file.storageKey,
        fileName: `${baseTitle}${sideSuffix}`,
        mimeType: file.mimeType || null,
        uploadedAt: doc.uploadedAt || doc.createdAt || null,
      });
    }
  }
  for (const sessionEntry of report?.verificationSessions || []) {
    for (const [attIdx, att] of (sessionEntry.attachments || []).entries()) {
      if (!att?.storageKey) continue;
      evidenceDocuments.push({
        id: `${sessionEntry._id || "session"}-${attIdx}`,
        title: att.filename || `Đính kèm phiên xác minh ${sessionEntry.sessionCode || ""}`.trim(),
        documentType: "VERIFICATION_ATTACHMENT",
        checklistItemCode: null,
        status: "VERIFIED",
        storageKey: att.storageKey,
        fileName: att.filename || "Tệp đính kèm",
        mimeType: att.mimeType || null,
        uploadedAt: sessionEntry.createdAt || null,
      });
    }
  }

  const includedBatchIds = new Set(batchItems.map((it) => String(it.batchId)));
  const confirmationDocuments = batches
    .filter(
      (b) =>
        b.confirmationDocument?.storageKey &&
        (includedBatchIds.size === 0 || includedBatchIds.has(String(b._id)) || sameId(b._id, latestBatch?._id))
    )
    .map((b) => ({
      batchId: b._id,
      batchCode: b.batchCode,
      version: b.version,
      status: b.status,
      submittedAt: b.submittedAt || null,
      submissionNote: b.submissionNote || null,
      storageKey: b.confirmationDocument.storageKey,
      originalFileName: b.confirmationDocument.originalFileName || `Công văn xác nhận đợt ${b.version}.pdf`,
      mimeType: b.confirmationDocument.mimeType || "application/pdf",
      fileSizeBytes: b.confirmationDocument.fileSizeBytes || null,
    }));

  const revisionHistory = reviews.map((rev) => {
    const reviewer = rev.reviewerUserId;
    const reviewerName =
      reviewer?.adminProfile?.fullName ||
      reviewer?.verifierProfile?.fullName ||
      reviewer?.email ||
      (rev.reviewLevel === "ADMIN" ? "Quản trị viên Edunity" : "Người phụ trách nhà trường");
    return {
      id: rev._id,
      decision: rev.decision,
      reviewLevel: rev.reviewLevel,
      reviewerName,
      requestedRevisionFields: rev.requestedRevisionFields || [],
      reason: rev.reviewNote || rev.findings || null,
      findings: rev.findings || null,
      deadlineAt: rev.deadlineAt || null,
      reviewedAt: rev.reviewedAt || rev.createdAt || null,
    };
  });

  if (
    report?.handoverStatus === "ADMIN_REVISION_REQUIRED" &&
    report.adminRevisionReason &&
    !revisionHistory.some((entry) => entry.decision === "REVISION_REQUIRED")
  ) {
    revisionHistory.unshift({
      id: `report-revision-${report._id}`,
      decision: "REVISION_REQUIRED",
      reviewLevel: "ADMIN",
      reviewerName: "Quản trị viên Edunity",
      requestedRevisionFields: [],
      reason: report.adminRevisionReason,
      findings: report.adminRevisionReason,
      deadlineAt: null,
      reviewedAt: report.adminRevisionRequestedAt || report.updatedAt || null,
    });
  }

  const hardshipCategories = app.applicantInfo?.hardshipCategories?.length
    ? app.applicantInfo.hardshipCategories
    : app.schoolInfo?.hardshipCategories || [];

  const sessionFindings = (report?.verificationSessions || []).map((s) => ({
    id: s._id,
    sessionCode: s.sessionCode,
    sessionDate: s.sessionDate || null,
    method: s.method || null,
    findings: s.findings || null,
    notes: s.notes || null,
  }));

  return {
    campaign: {
      id: campaign._id,
      title: campaign.title,
      status: campaign.status,
      awardAmountPerStudent: toNum(campaign.awardAmountPerStudent),
    },
    organization: {
      id: org._id,
      name: org.name,
      shortName: org.shortName || null,
      code: org.code || null,
      representativeName: org.representative?.fullName || null,
      representativePosition: org.representative?.position || null,
    },
    dossier: {
      id: app._id,
      applicationCode: app.applicationCode,
      status: app.status,
      handoverStatus: report?.handoverStatus || null,
      reviewStatus: deriveNomineeReviewStatus(app, report),
      adminRevisionReason: report?.handoverStatus === "ADMIN_REVISION_REQUIRED" ? report.adminRevisionReason : null,
      createdAt: app.createdAt || null,
      submittedAt: app.submittedAt || null,
      approvedAt: app.approvedAt || report?.adminAcceptedAt || null,
      hasAward: Boolean(award),
      scholarshipCode: award?.code || null,
      reviewContext: latestBatch
        ? {
            batchId: latestBatch._id,
            batchCode: latestBatch.batchCode,
            batchVersion: latestBatch.version,
            batchStatus: latestBatch.status,
            reviewItemId: latestPendingItem?._id || null,
          }
        : null,
      personalInfo: {
        fullName: app.applicantInfo?.fullName || profile.fullName || null,
        dob: app.applicantInfo?.dob || profile.dob || null,
        gender: app.applicantInfo?.gender || profile.gender || null,
        cccdMasked: maskCccd(safeDecrypt(app.studentCccdEnc)) || profile.idNumberMasked || null,
        phone: app.applicantInfo?.phone || profile.phone || null,
        email: app.applicantInfo?.email || null,
      },
      residence: {
        provinceCode: app.applicantInfo?.residenceProvinceCode || profile.residenceProvinceCode || null,
        provinceName: app.applicantInfo?.residenceProvinceName || profile.residenceProvinceName || null,
        wardCode: app.applicantInfo?.residenceWardCode || profile.residenceWardCode || null,
        wardName: app.applicantInfo?.residenceWardName || profile.residenceWardName || null,
        addressDetail: profile.residenceAddressDetail || app.applicantInfo?.permanentAddress || null,
        formattedAddress: residenceParts.length > 0 ? residenceParts.join(", ") : null,
      },
      schoolInfo: {
        schoolName: app.schoolInfo?.schoolName || verifiedSchool.schoolName || org.name,
        gradeLevel: app.schoolInfo?.gradeLevel || verifiedSchool.gradeLevel || null,
        className: app.schoolInfo?.className || verifiedSchool.className || null,
        studentCode: app.schoolInfo?.studentCode || verifiedSchool.studentCode || null,
        academicYear: app.schoolInfo?.academicYear || verifiedSchool.academicYear || null,
        homeroomTeacherName: app.schoolInfo?.homeroomTeacherName || verifiedSchool.homeroomTeacher || null,
        homeroomTeacherPhone: app.schoolInfo?.homeroomTeacherPhone || null,
        schoolAddress: app.schoolInfo?.schoolAddress || null,
      },
      guardianInfo,
      familyCircumstances: {
        isDisadvantaged: Boolean(app.applicantInfo?.isDisadvantaged || hardshipCategories.length > 0),
        hardshipCategories,
        statement: app.statement || null,
        supportNeedDetail:
          report?.supportNeedDetail && report.supportNeedDetail !== app.statement ? report.supportNeedDetail : null,
        verifiedHardshipNotes: (report?.verifiedHardshipCategories || [])
          .filter((h) => h.notes)
          .map((h) => ({ categoryKey: h.categoryKey, notes: h.notes })),
      },
      nominationReason: report?.conclusionReason || null,
      academicInfo: {
        academicPerformance: verifiedSchool.academicPerformance || null,
        conduct: verifiedSchool.conduct || null,
        achievements: verifiedSchool.achievements || null,
      },
      schoolRemarks: {
        submissionNote: latestBatch?.submissionNote || null,
        sessionFindings,
      },
      documents: {
        evidenceDocuments,
        confirmationDocuments,
      },
      revisionHistory,
    },
  };
};

module.exports = {
  getAdminSchoolNomineeDetail,
};
