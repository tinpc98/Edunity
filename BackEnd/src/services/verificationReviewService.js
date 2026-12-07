const mongoose = require("mongoose");
const {
  VerificationReport,
  VerificationReportRevision,
  VerificationReview,
  VerificationAssignment,
  VerificationOrganization,
  VerificationOrganizationMember,
  ScholarshipApplication,
  ScholarshipCampaign,
  Notification,
  AuditLog,
  User,
} = require("../models");
const { AppError, FORBIDDEN, NOT_FOUND } = require("../utils/errors");
const { validationError } = require("../utils/http");
const { computeSnapshotHash } = require("../utils/snapshotHash");
const { validateRequiredVerificationFields } = require("../utils/dossierValidation");

async function audit({
  actorUserId,
  actorType = "VERIFIER",
  action,
  targetType,
  targetId,
  beforeState = null,
  afterState = null,
  notes = null,
  session = null,
}) {
  try {
    await AuditLog.create(
      [
        {
          actorUserId,
          actorType,
          action,
          targetType,
          targetId: targetId ? targetId.toString() : null,
          beforeState,
          afterState,
          notes,
          timestamp: new Date(),
        },
      ],
      { session }
    );
  } catch (err) {
    console.warn("Audit log creation error:", err.message);
  }
}

class VerificationReviewService {
  /**
   * Helper: Assert user is a VERIFIER member of the specified organization
   */
  async assertOrgAccess(userId, organizationId, { requireManager = false } = {}) {
    const user = await User.findById(userId);
    if (!user || user.status !== "ACTIVE" || user.isDeleted) {
      throw FORBIDDEN("Tài khoản không hoạt động hoặc không tồn tại");
    }

    if (user.role === "ADMIN") {
      return { user, membership: null, isAdmin: true, isManager: true };
    }

    if (user.role !== "VERIFIER") {
      throw FORBIDDEN("Chỉ người dùng có vai trò VERIFIER mới có quyền truy cập");
    }

    const membership = await VerificationOrganizationMember.findOne({
      userId,
      organizationId,
      isDeleted: { $ne: true },
    });

    if (!membership) {
      throw FORBIDDEN("Bạn không thuộc đơn vị xác minh này");
    }

    if (membership.status === "REVOKED") {
      throw new AppError("Tư cách thành viên tại đơn vị đã bị thu hồi", "MEMBER_REVOKED", 403);
    }

    if (membership.status === "SUSPENDED") {
      throw new AppError("Tài khoản của bạn tại đơn vị đang bị tạm đình chỉ", "MEMBER_SUSPENDED", 403);
    }

    if (membership.status !== "ACTIVE") {
      throw FORBIDDEN("Tài khoản thành viên chưa được kích hoạt");
    }

    const org = await VerificationOrganization.findById(organizationId);
    if (!org || org.isDeleted) {
      throw NOT_FOUND("Đơn vị xác minh không tồn tại");
    }

    if (org.status === "SUSPENDED") {
      throw new AppError("Đơn vị xác minh đang bị tạm đình chỉ hoạt động", "ORGANIZATION_SUSPENDED", 403);
    }

    if (org.status !== "ACTIVE") {
      throw FORBIDDEN("Đơn vị xác minh không ở trạng thái hoạt động");
    }

    const isManager = membership.memberRole === "MANAGER";
    if (requireManager && !isManager) {
      throw FORBIDDEN("Chỉ Trưởng nhóm xác minh (MANAGER) mới có quyền thực hiện thao tác này");
    }

    return { user, membership, org, isManager, isAdmin: false };
  }

  /**
   * GET /api/verifier/reviews
   * Queue of dossiers waiting for Manager review (or all org dossiers in review flow)
   */
  async getReviews(userId, options = {}) {
    const {
      organizationId,
      campaignId,
      status,
      staffMembershipId,
      conclusion,
      search,
      page = 1,
      limit = 20,
    } = options;

    const user = await User.findById(userId);
    let targetOrgId = organizationId;

    if (user.role !== "ADMIN") {
      const membership = await VerificationOrganizationMember.findOne({
        userId,
        status: "ACTIVE",
        isDeleted: { $ne: true },
      });
      if (!membership) throw FORBIDDEN("Không tìm thấy tổ chức của bạn");
      targetOrgId = membership.organizationId;
      await this.assertOrgAccess(userId, targetOrgId, { requireManager: true });
    }

    const query = {
      isCurrent: true,
      isDeleted: false,
    };

    if (targetOrgId) {
      query.organizationId = targetOrgId;
    }

    if (campaignId) {
      query.campaignId = campaignId;
    }

    if (status) {
      if (Array.isArray(status)) {
        query.verificationStatus = { $in: status };
      } else {
        query.verificationStatus = status;
      }
    }

    if (staffMembershipId) {
      query.preparedByMembershipId = staffMembershipId;
    }

    if (conclusion) {
      query.proposedConclusion = conclusion;
    }

    const skip = (Math.max(1, parseInt(page, 10)) - 1) * Math.max(1, parseInt(limit, 10));
    const pageSize = Math.max(1, parseInt(limit, 10));

    const total = await VerificationReport.countDocuments(query);
    const reports = await VerificationReport.find(query)
      .populate("applicationId", "applicationCode applicantInfo schoolInfo status")
      .populate("preparedByMembershipId", "userId memberRole")
      .populate("submittedByMembershipId", "userId memberRole")
      .populate("approvedByMembershipId", "userId memberRole")
      .populate({
        path: "preparedByMembershipId",
        populate: { path: "userId", select: "fullName email phone" },
      })
      .sort({ submittedForReviewAt: -1, updatedAt: -1 })
      .skip(skip)
      .limit(pageSize)
      .lean();

    return {
      total,
      page: parseInt(page, 10),
      limit: pageSize,
      totalPages: Math.ceil(total / pageSize),
      items: reports.map((r) => ({
        id: r._id,
        reportId: r._id,
        applicationId: r.applicationId?._id,
        applicationCode: r.applicationId?.applicationCode,
        studentName: r.verifiedProfile?.fullName || r.applicationId?.applicantInfo?.fullName,
        schoolName: r.verifiedSchoolInfo?.schoolName || r.applicationId?.schoolInfo?.schoolName,
        provinceName: r.verifiedProfile?.residenceProvinceName || r.applicationId?.applicantInfo?.residenceProvinceName,
        wardName: r.verifiedProfile?.residenceWardName || r.applicationId?.applicantInfo?.residenceWardName,
        assignedStaffName: r.preparedByMembershipId?.userId?.fullName || "Chưa giao",
        revision: r.revision || 1,
        verificationStatus: r.verificationStatus,
        handoverStatus: r.handoverStatus || "NOT_SUBMITTED",
        proposedConclusion: r.proposedConclusion,
        proposedTotalScore: r.priorityAssessment?.proposedTotalScore || 0,
        approvedConclusion: r.approvedConclusion,
        approvedPriorityScore: r.approvedPriorityScore,
        submittedForReviewAt: r.submittedForReviewAt,
        approvedAt: r.approvedAt,
        isSelfReviewed: r.isSelfReviewed || false,
      })),
    };
  }

  /**
   * GET /api/verifier/reviews/:reportId
   * Full detail for Manager review
   */
  async getReviewDetail(userId, reportId) {
    const report = await VerificationReport.findById(reportId)
      .populate("applicationId")
      .populate("assignmentId")
      .populate("campaignId")
      .populate("organizationId")
      .populate("currentApprovedRevisionId")
      .populate({
        path: "preparedByMembershipId",
        populate: { path: "userId", select: "fullName email phone" },
      })
      .populate({
        path: "submittedByMembershipId",
        populate: { path: "userId", select: "fullName email phone" },
      })
      .populate({
        path: "approvedByMembershipId",
        populate: { path: "userId", select: "fullName email phone" },
      });

    if (!report || report.isDeleted) {
      throw NOT_FOUND("Báo cáo xác minh không tồn tại");
    }

    await this.assertOrgAccess(userId, report.organizationId._id, { requireManager: false });

    // Fetch review history
    const reviews = await VerificationReview.find({ reportId: report._id, isDeleted: false })
      .populate("reviewerUserId", "fullName role")
      .sort({ reviewedAt: -1 })
      .lean();

    // Fetch revisions
    const revisions = await VerificationReportRevision.find({ reportId: report._id, isDeleted: false })
      .sort({ revisionNumber: 1 })
      .lean();

    return {
      report,
      reviews,
      revisions,
      application: report.applicationId,
      campaign: report.campaignId,
      assignment: report.assignmentId,
      organization: report.organizationId,
    };
  }

  /**
   * GET /api/verifier/reviews/:reportId/revisions
   */
  async getRevisions(userId, reportId) {
    const report = await VerificationReport.findById(reportId);
    if (!report || report.isDeleted) throw NOT_FOUND("Báo cáo không tồn tại");

    await this.assertOrgAccess(userId, report.organizationId, { requireManager: false });

    const revisions = await VerificationReportRevision.find({ reportId: report._id, isDeleted: false })
      .populate({
        path: "createdByMembershipId",
        populate: { path: "userId", select: "fullName email" },
      })
      .sort({ revisionNumber: 1 })
      .lean();

    return revisions;
  }

  /**
   * POST /api/verifier/reviews/:reportId/request-revision
   * Manager requests staff to revise dossier
   */
  async requestRevision(userId, reportId, payload = {}) {
    const { requestedRevisionFields = [], findings, reviewNote, deadlineAt, expectedRevisionNumber } = payload;

    const report = await VerificationReport.findById(reportId);
    if (!report || report.isDeleted) throw NOT_FOUND("Báo cáo xác minh không tồn tại");

    const { membership } = await this.assertOrgAccess(userId, report.organizationId, { requireManager: true });

    if (report.verificationStatus !== "READY_FOR_REVIEW" && report.verificationStatus !== "MANAGER_REVIEWING") {
      throw validationError(
        `Chỉ có thể yêu cầu chỉnh sửa hồ sơ đang chờ kiểm duyệt (trạng thái hiện tại: ${report.verificationStatus})`
      );
    }

    if (expectedRevisionNumber && report.revision !== expectedRevisionNumber) {
      throw new AppError("Phiên bản hồ sơ đã thay đổi bởi thao tác khác", "STALE_REVISION", 409);
    }

    const note = (reviewNote || findings || "").trim();
    if (!note || note.length < 5) {
      throw validationError("Vui lòng nhập lý do cụ thể yêu cầu chỉnh sửa (tối thiểu 5 ký tự)");
    }

    // Create VerificationReview record
    const review = await VerificationReview.create({
      reportId: report._id,
      revisionId: null,
      assignmentId: report.assignmentId,
      campaignId: report.campaignId,
      organizationId: report.organizationId,
      reviewerUserId: userId,
      reviewerMembershipId: membership._id,
      reviewLevel: "MANAGER",
      decision: "REVISION_REQUIRED",
      requestedRevisionFields: requestedRevisionFields.length > 0 ? requestedRevisionFields : ["OTHER"],
      findings: findings || note,
      reviewNote: note,
      deadlineAt: deadlineAt ? new Date(deadlineAt) : null,
      reviewedAt: new Date(),
    });

    // Mark current revision as REVISION_REQUESTED
    await VerificationReportRevision.findOneAndUpdate(
      { reportId: report._id, revisionNumber: report.revision },
      { status: "REVISION_REQUESTED" }
    );

    // Transition report: increment revision number and set status REVISION_REQUIRED
    report.verificationStatus = "REVISION_REQUIRED";
    report.revision = (report.revision || 1) + 1;
    await report.save();

    // Notify staff
    try {
      const assignment = await VerificationAssignment.findById(report.assignmentId);
      if (assignment?.assignedMembershipId) {
        const staffMember = await VerificationOrganizationMember.findById(assignment.assignedMembershipId);
        if (staffMember?.userId) {
          await Notification.create({
            userId: staffMember.userId,
            type: "SCHOLARSHIP_DOSSIER_REVISION_REQUESTED",
            title: "Yêu cầu chỉnh sửa hồ sơ xác minh",
            message: `Trưởng nhóm yêu cầu chỉnh sửa hồ sơ: ${note}`,
            data: {
              reportId: report._id,
              assignmentId: report.assignmentId,
              reviewId: review._id,
              note,
            },
          });
        }
      }
    } catch (e) {
      console.warn("Failsafe notification error (staff revision request):", e.message);
    }

    await audit({
      actorUserId: userId,
      actorType: "VERIFIER",
      action: "VERIFICATION_MANAGER_REVISION_REQUESTED",
      targetType: "VerificationReport",
      targetId: report._id,
      afterState: {
        verificationStatus: "REVISION_REQUIRED",
        revision: report.revision,
        reviewId: review._id,
        note,
      },
      notes: note,
    });

    return {
      success: true,
      reportId: report._id,
      verificationStatus: report.verificationStatus,
      revision: report.revision,
      review,
    };
  }

  /**
   * POST /api/verifier/reviews/:reportId/approve
   * Manager approves verification report
   */
  async approveReport(userId, reportId, payload = {}) {
    const { findings, reviewNote, reviewChecklist, expectedRevisionNumber } = payload;

    const report = await VerificationReport.findById(reportId);
    if (!report || report.isDeleted) throw NOT_FOUND("Báo cáo xác minh không tồn tại");

    const { membership } = await this.assertOrgAccess(userId, report.organizationId, { requireManager: true });

    if (report.verificationStatus !== "READY_FOR_REVIEW" && report.verificationStatus !== "MANAGER_REVIEWING") {
      throw validationError(
        `Chỉ có thể phê duyệt hồ sơ đang chờ kiểm duyệt (trạng thái hiện tại: ${report.verificationStatus})`
      );
    }

    if (expectedRevisionNumber && report.revision !== expectedRevisionNumber) {
      throw new AppError("Phiên bản hồ sơ đã thay đổi bởi thao tác khác", "STALE_REVISION", 409);
    }

    // Check conclusion validity
    if (!report.proposedConclusion) {
      throw validationError("Hồ sơ chưa có kết luận thẩm định");
    }

    const [application, campaign] = await Promise.all([
      ScholarshipApplication.findById(report.applicationId).lean(),
      ScholarshipCampaign.findById(report.campaignId).lean(),
    ]);
    const conclusion = report.proposedConclusion;
    if (conclusion === "ELIGIBLE") {
      const fieldCheck = validateRequiredVerificationFields(report, application, campaign);
      if (fieldCheck.allMissingFields.length > 0) {
        throw validationError(
          `Không thể phê duyệt hồ sơ Đủ điều kiện khi chưa hoàn tất thông tin bắt buộc: ${fieldCheck.allMissingFields.join(", ")}`
        );
      }
    } else if (conclusion === "INELIGIBLE") {
      if (!report.conclusionReason) {
        throw validationError("Hồ sơ Không đủ điều kiện bắt buộc phải có lý do cụ thể");
      }
    } else if (conclusion === "UNABLE_TO_VERIFY") {
      if (!report.conclusionReason) {
        throw validationError("Hồ sơ Chưa đủ căn cứ xác minh bắt buộc phải có lý do và nội dung chưa xác minh được");
      }
    }

    // Check if self-reviewed (Manager directly performed verification)
    const assignment = await VerificationAssignment.findById(report.assignmentId);
    const isSelfReviewed =
      String(assignment?.assignedMembershipId) === String(membership._id) ||
      String(report.submittedByMembershipId) === String(membership._id);

    // Calculate/lock snapshot
    const snapshot = {
      reportId: report._id,
      revisionNumber: report.revision || 1,
      applicationId: report.applicationId,
      assignmentId: report.assignmentId,
      campaignId: report.campaignId,
      organizationId: report.organizationId,
      verifiedProfile: report.verifiedProfile,
      verifiedGuardian: report.verifiedGuardian,
      verifiedSchoolInfo: report.verifiedSchoolInfo,
      verifiedHardshipCategories: report.verifiedHardshipCategories,
      evidenceReferences: report.evidenceReferences,
      verificationSessions: report.verificationSessions,
      priorityAssessment: report.priorityAssessment,
      proposedConclusion: report.proposedConclusion,
      conclusionReason: report.conclusionReason,
      familyCircumstancesDetail: report.familyCircumstancesDetail,
      academicEffortDetail: report.academicEffortDetail,
      supportNeedDetail: report.supportNeedDetail,
      verifierNotes: report.verifierNotes,
      approvedAt: new Date(),
      approvedByMembershipId: membership._id,
      isSelfReviewed,
    };

    const snapshotHash = computeSnapshotHash(snapshot);

    // Create or update VerificationReportRevision
    const revision = await VerificationReportRevision.findOneAndUpdate(
      { reportId: report._id, revisionNumber: report.revision || 1 },
      {
        applicationId: report.applicationId,
        assignmentId: report.assignmentId,
        campaignId: report.campaignId,
        organizationId: report.organizationId,
        createdByMembershipId: report.submittedByMembershipId || membership._id,
        submittedAt: report.submittedForReviewAt || new Date(),
        verifiedProfile: report.verifiedProfile,
        verifiedGuardian: report.verifiedGuardian,
        verifiedSchoolInfo: report.verifiedSchoolInfo,
        verifiedHardshipCategories: report.verifiedHardshipCategories,
        evidenceReferences: report.evidenceReferences,
        verificationSessions: report.verificationSessions,
        priorityAssessment: report.priorityAssessment,
        criteriaVersion: report.priorityAssessment?.criteriaVersion || 0,
        scoreBreakdown: report.priorityAssessment?.scoreBreakdown || [],
        totalScore: report.priorityAssessment?.proposedTotalScore || 0,
        proposedConclusion: report.proposedConclusion,
        conclusionReason: report.conclusionReason,
        familyCircumstancesDetail: report.familyCircumstancesDetail,
        academicEffortDetail: report.academicEffortDetail,
        supportNeedDetail: report.supportNeedDetail,
        verifierNotes: report.verifierNotes,
        completionChecklist: reviewChecklist || null,
        snapshotHash,
        status: "APPROVED",
        isCurrent: true,
      },
      { upsert: true, new: true }
    );

    // Create VerificationReview record
    const review = await VerificationReview.create({
      reportId: report._id,
      revisionId: revision._id,
      assignmentId: report.assignmentId,
      campaignId: report.campaignId,
      organizationId: report.organizationId,
      reviewerUserId: userId,
      reviewerMembershipId: membership._id,
      reviewLevel: "MANAGER",
      decision: "ACCEPTED",
      findings: findings || null,
      reviewNote: reviewNote || "Đã phê duyệt kết quả xác minh",
      reviewChecklist: reviewChecklist || null,
      reviewedAt: new Date(),
    });

    // Update VerificationReport
    report.verificationStatus = "MANAGER_APPROVED";
    report.currentApprovedRevisionId = revision._id;
    report.approvedByMembershipId = membership._id;
    report.approvedAt = new Date();
    report.approvedConclusion = report.proposedConclusion;
    report.approvedPriorityScore = report.priorityAssessment?.proposedTotalScore || 0;
    report.approvedCriteriaVersion = report.priorityAssessment?.criteriaVersion || 0;
    report.approvedSnapshotHash = snapshotHash;
    report.isSelfReviewed = isSelfReviewed;
    if (report.handoverStatus === "ADMIN_REVISION_REQUIRED") {
      report.handoverStatus = "NOT_SUBMITTED";
    }
    await report.save();

    // Notify staff
    try {
      if (assignment?.assignedMembershipId && !isSelfReviewed) {
        const staffMember = await VerificationOrganizationMember.findById(assignment.assignedMembershipId);
        if (staffMember?.userId) {
          await Notification.create({
            userId: staffMember.userId,
            type: "SCHOLARSHIP_DOSSIER_APPROVED_BY_MANAGER",
            title: "Kết quả xác minh đã được phê duyệt",
            message: `Trưởng nhóm đã phê duyệt kết quả xác minh: ${report.approvedConclusion}`,
            data: {
              reportId: report._id,
              assignmentId: report.assignmentId,
              conclusion: report.approvedConclusion,
              score: report.approvedPriorityScore,
            },
          });
        }
      }
    } catch (e) {
      console.warn("Failsafe notification error (staff approval):", e.message);
    }

    await audit({
      actorUserId: userId,
      actorType: "VERIFIER",
      action: "VERIFICATION_MANAGER_APPROVED",
      targetType: "VerificationReport",
      targetId: report._id,
      afterState: {
        verificationStatus: "MANAGER_APPROVED",
        approvedConclusion: report.approvedConclusion,
        approvedPriorityScore: report.approvedPriorityScore,
        currentApprovedRevisionId: revision._id,
        isSelfReviewed,
      },
      notes: reviewNote || "Phê duyệt kết quả xác minh",
    });

    return {
      success: true,
      reportId: report._id,
      verificationStatus: report.verificationStatus,
      approvedConclusion: report.approvedConclusion,
      approvedPriorityScore: report.approvedPriorityScore,
      revisionId: revision._id,
      reviewId: review._id,
      isSelfReviewed,
    };
  }
}

module.exports = new VerificationReviewService();
