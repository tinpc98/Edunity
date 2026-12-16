const mongoose = require("mongoose");
const {
  VerificationBatch,
  VerificationBatchItem,
  VerificationReport,
  VerificationReportRevision,
  VerificationReview,
  VerificationAssignment,
  VerificationOrganization,
  VerificationOrganizationMember,
  VerificationDocument,
  ScholarshipApplication,
  ScholarshipCampaign,
  Notification,
  AuditLog,
  User,
} = require("../models");
const { AppError, FORBIDDEN, NOT_FOUND } = require("../utils/errors");
const { validationError } = require("../utils/http");
const { computeSnapshotHash } = require("../utils/snapshotHash");
const storage = require("./storageService");
const NOMINATION_REVIEW_STATUSES = ["SUBMITTED_TO_ADMIN", "ADMIN_REVIEWING", "PARTIALLY_ACCEPTED"];

async function releaseUnusedNominationQuota(batch, adminUserId, session, reason = null) {
  if (!batch.confirmationDocument?.storageKey || batch.nominationSubmission?.releaseAppliedAt) return;

  const campaign = await ScholarshipCampaign.findOneAndUpdate(
    { _id: batch.campaignId },
    { $inc: { __v: 1 } },
    { session, returnDocument: "after" }
  );
  if (!campaign) throw NOT_FOUND("Chiến dịch học bổng không tồn tại");

  const row = campaign.nominationQuotas.find((item) => String(item.organizationId) === String(batch.organizationId));
  const before = row?.quota || 0;
  const count = await ScholarshipApplication.countDocuments({
    campaignId: batch.campaignId,
    "nomination.organizationId": batch.organizationId,
    status: { $nin: ["REJECTED", "WITHDRAWN"] },
  }).session(session);
  batch.nominationSubmission ??= { quotaAtSubmission: before, nomineeCount: count };
  const released = Math.max(0, Math.min(before, batch.nominationSubmission.quotaAtSubmission) - count);
  if (released > 0) {
    row.quota -= released;
    await campaign.save({ session });
  }
  batch.nominationSubmission.releasedSlots = released;
  batch.nominationSubmission.releaseAppliedAt = new Date();
  await AuditLog.create([{
    actorAdminId: adminUserId,
    actorType: "ADMIN",
    action: "SCHOLARSHIP_NOMINATION_QUOTA_SETTLED",
    targetType: "VerificationBatch",
    targetId: batch._id,
    beforeState: { quota: before },
    afterState: { quota: before - released, releasedSlots: released, reason },
  }], { session });
}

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
          actorAdminId: actorUserId,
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

class VerificationBatchService {
  /**
   * Helper: Assert user is a VERIFIER member of the specified organization
   */
  async assertOrgAccess(userId, organizationId, { requireManager = true } = {}) {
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
   * GET /api/verifier/campaigns/:campaignId/batch-summary
   */
  async getBatchSummary(userId, campaignId) {
    const user = await User.findById(userId);
    let targetOrgId = null;

    if (user.role !== "ADMIN") {
      const membership = await VerificationOrganizationMember.findOne({
        userId,
        status: "ACTIVE",
        isDeleted: { $ne: true },
      });
      if (!membership) throw FORBIDDEN("Không tìm thấy tổ chức của bạn");
      targetOrgId = membership.organizationId;
      await this.assertOrgAccess(userId, targetOrgId, { requireManager: false });
    }

    const campaign = await ScholarshipCampaign.findById(campaignId).lean();
    if (!campaign) throw NOT_FOUND("Chiến dịch học bổng không tồn tại");

    const assignQuery = { campaignId };
    if (targetOrgId) assignQuery.organizationId = targetOrgId;

    const allAssignments = await VerificationAssignment.find(assignQuery).lean();
    const activeAssignments = allAssignments.filter((a) => a.isCurrent && !a.isDeleted);
    const transferredOut = allAssignments.filter((a) => a.status === "TRANSFERRED");
    const revoked = allAssignments.filter((a) => a.status === "REVOKED");

    // Fetch reports for active assignments
    const activeAssignmentIds = activeAssignments.map((a) => a._id);
    const reports = await VerificationReport.find({
      assignmentId: { $in: activeAssignmentIds },
      isCurrent: true,
      isDeleted: false,
    }).lean();

    const reportMap = new Map();
    reports.forEach((r) => reportMap.set(String(r.assignmentId), r));

    const statusCounts = {
      NOT_STARTED: 0,
      IN_PROGRESS: 0,
      NEEDS_SUPPLEMENT: 0,
      READY_FOR_REVIEW: 0,
      REVISION_REQUIRED: 0,
      MANAGER_APPROVED: 0,
    };

    const conclusionCounts = {
      ELIGIBLE: 0,
      INELIGIBLE: 0,
      UNABLE_TO_VERIFY: 0,
    };

    let approvedCount = 0;
    activeAssignments.forEach((a) => {
      const rep = reportMap.get(String(a._id));
      const st = rep ? rep.verificationStatus : "NOT_STARTED";
      statusCounts[st] = (statusCounts[st] || 0) + 1;

      if (st === "MANAGER_APPROVED") {
        approvedCount++;
        const conc = rep.approvedConclusion || rep.proposedConclusion;
        if (conc && conclusionCounts[conc] !== undefined) {
          conclusionCounts[conc]++;
        }
      }
    });

    // Batches
    const batchQuery = { campaignId };
    if (targetOrgId) batchQuery.organizationId = targetOrgId;
    const existingBatches = await VerificationBatch.find(batchQuery)
      .sort({ version: -1 })
      .lean();

    // canFinalize: active assignments exist AND all are MANAGER_APPROVED
    const canFinalize =
      activeAssignments.length > 0 &&
      approvedCount === activeAssignments.length &&
      statusCounts.READY_FOR_REVIEW === 0 &&
      statusCounts.REVISION_REQUIRED === 0 &&
      statusCounts.IN_PROGRESS === 0 &&
      statusCounts.NOT_STARTED === 0 &&
      statusCounts.NEEDS_SUPPLEMENT === 0;

    return {
      campaign: {
        id: campaign._id,
        title: campaign.title,
        timelineMode: campaign.timelineMode,
      },
      counts: {
        totalAssignedHistory: allAssignments.length,
        currentActiveAssigned: activeAssignments.length,
        transferredOutCount: transferredOut.length,
        revokedCount: revoked.length,
        approvedCount,
        statusCounts,
        conclusionCounts,
      },
      canFinalize,
      existingBatches,
    };
  }

  /**
   * POST /api/verifier/campaigns/:campaignId/batches/preview
   */
  async previewBatch(userId, campaignId) {
    const user = await User.findById(userId);
    let targetOrgId = null;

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

    const campaign = await ScholarshipCampaign.findById(campaignId).lean();
    if (!campaign) throw NOT_FOUND("Chiến dịch không tồn tại");

    const assignments = await VerificationAssignment.find({
      campaignId,
      organizationId: targetOrgId,
      isCurrent: true,
      isDeleted: false,
    })
      .populate("applicationId")
      .populate({
        path: "assignedMembershipId",
        populate: { path: "userId", select: "fullName email phone" },
      })
      .lean();

    const assignmentIds = assignments.map((a) => a._id);
    const reports = await VerificationReport.find({
      assignmentId: { $in: assignmentIds },
      isCurrent: true,
      isDeleted: false,
    })
      .populate("currentApprovedRevisionId")
      .populate({
        path: "approvedByMembershipId",
        populate: { path: "userId", select: "fullName" },
      })
      .lean();

    const reportMap = new Map();
    reports.forEach((r) => reportMap.set(String(r.assignmentId), r));

    const items = [];
    const validationIssues = [];

    assignments.forEach((a, index) => {
      const rep = reportMap.get(String(a._id));
      const app = a.applicationId;
      const isApproved = rep?.verificationStatus === "MANAGER_APPROVED";
      const alreadyHandedOver = ["SUBMITTED_TO_ADMIN", "ADMIN_REVIEWING", "ADMIN_ACCEPTED", "LOCKED_IN_BATCH"].includes(
        rep?.handoverStatus
      );
      const isReadyForBatch = isApproved && !alreadyHandedOver;

      if (!isApproved && !alreadyHandedOver) {
        validationIssues.push({
          applicationCode: app?.applicationCode,
          studentName: app?.applicantInfo?.fullName,
          reason: `Hồ sơ chưa được Trưởng nhóm phê duyệt (Trạng thái: ${rep?.verificationStatus || "NOT_STARTED"})`,
        });
      }

      items.push({
        stt: index + 1,
        assignmentId: a._id,
        reportId: rep?._id || null,
        applicationId: app?._id,
        applicationCode: app?.applicationCode,
        studentName: rep?.verifiedProfile?.fullName || app?.applicantInfo?.fullName,
        schoolName: rep?.verifiedSchoolInfo?.schoolName || app?.schoolInfo?.schoolName,
        provinceName: rep?.verifiedProfile?.residenceProvinceName || app?.applicantInfo?.residenceProvinceName,
        wardName: rep?.verifiedProfile?.residenceWardName || app?.applicantInfo?.residenceWardName,
        assignedStaffName: a.assignedMembershipId?.userId?.fullName || "Chưa giao",
        approvedByManagerName: rep?.approvedByMembershipId?.userId?.fullName || null,
        approvedConclusion: rep?.approvedConclusion || null,
        approvedPriorityScore: rep?.approvedPriorityScore !== undefined ? rep.approvedPriorityScore : null,
        revisionNumber: rep?.revision || 1,
        verificationStatus: rep?.verificationStatus || "NOT_STARTED",
        handoverStatus: rep?.handoverStatus || "NOT_SUBMITTED",
        alreadyHandedOver,
        isReadyForBatch,
      });
    });

    const readyItems = items.filter((i) => i.isReadyForBatch);
    const counts = {
      total: items.length,
      readyToHandover: readyItems.length,
      alreadyHandedOver: items.filter((i) => i.alreadyHandedOver).length,
      eligible: items.filter((i) => i.approvedConclusion === "ELIGIBLE").length,
      ineligible: items.filter((i) => i.approvedConclusion === "INELIGIBLE").length,
      unableToVerify: items.filter((i) => i.approvedConclusion === "UNABLE_TO_VERIFY").length,
      unapproved: items.filter((i) => i.verificationStatus !== "MANAGER_APPROVED").length,
    };

    return {
      campaign: { id: campaign._id, title: campaign.title },
      counts,
      items,
      validationIssues,
      canFinalize: validationIssues.length === 0 && readyItems.length > 0,
      canSubmitReadyOnly: readyItems.length > 0,
    };
  }

  /**
   * POST /api/verifier/campaigns/:campaignId/batches
   * Creates and locks the batch (atomic operation)
   */
  async createAndLockBatch(userId, campaignId, payload = {}, nomination = null) {
    const { submissionNote, idempotencyKey, readyOnly = false, reportIds = null } = payload;

    const user = await User.findById(userId);
    let targetOrgId = null;

    if (user.role !== "ADMIN") {
      const membership = await VerificationOrganizationMember.findOne({
        userId,
        status: "ACTIVE",
        isDeleted: { $ne: true },
      });
      if (!membership) throw FORBIDDEN("Không tìm thấy tổ chức của bạn");
      targetOrgId = membership.organizationId;
    } else if (payload.organizationId) {
      targetOrgId = payload.organizationId;
    } else {
      throw validationError("organizationId là bắt buộc đối với Admin");
    }

    const { membership, org } = await this.assertOrgAccess(userId, targetOrgId, { requireManager: true });

    // Idempotency check
    if (idempotencyKey) {
      const existingKeyBatch = await VerificationBatch.findOne({ idempotencyKey });
      if (existingKeyBatch) {
        if (
          String(existingKeyBatch.campaignId) === String(campaignId) &&
          String(existingKeyBatch.organizationId) === String(targetOrgId)
        ) {
          return existingKeyBatch;
        }
        throw new AppError("idempotencyKey đã được sử dụng cho tác vụ khác", "IDEMPOTENCY_PAYLOAD_MISMATCH", 409);
      }
    }

    const campaign = await ScholarshipCampaign.findById(campaignId).session(nomination?.session || null);
    if (!campaign) throw NOT_FOUND("Chiến dịch học bổng không tồn tại");

    const saveBatch = async (session) => {
      // Find all active assignments
      const assignments = await VerificationAssignment.find({
        campaignId,
        organizationId: targetOrgId,
        isCurrent: true,
        isDeleted: false,
      }).session(session);

      if (assignments.length === 0 && !nomination) {
        throw validationError("Đơn vị chưa được phân công hồ sơ nào trong chiến dịch này");
      }

      const assignmentIds = assignments.map((a) => a._id);
      const allReports = await VerificationReport.find({
        assignmentId: { $in: assignmentIds },
        isCurrent: true,
        isDeleted: false,
      }).session(session);

      const reportMap = new Map();
      allReports.forEach((r) => reportMap.set(String(r.assignmentId), r));

      const HANDED_OVER_STATES = new Set([
        "LOCKED_IN_BATCH",
        "SUBMITTED_TO_ADMIN",
        "ADMIN_REVIEWING",
        "ADMIN_ACCEPTED",
      ]);

      const selectedIdSet = Array.isArray(reportIds)
        ? new Set(reportIds.map((id) => String(id)))
        : null;

      let targetReports = [];
      const unapproved = [];

      if (readyOnly || selectedIdSet) {
        targetReports = allReports.filter((rep) => {
          if (selectedIdSet && !selectedIdSet.has(String(rep._id))) return false;
          return (
            rep.verificationStatus === "MANAGER_APPROVED" &&
            !HANDED_OVER_STATES.has(rep.handoverStatus)
          );
        });
        if (targetReports.length === 0 && !nomination) {
          throw validationError("Không có hồ sơ đã phê duyệt nào chưa bàn giao để chốt danh sách.");
        }
      } else {
        const unhandedAssignments = assignments.filter((a) => {
          const rep = reportMap.get(String(a._id));
          return !rep || !HANDED_OVER_STATES.has(rep.handoverStatus);
        });

        unhandedAssignments.forEach((a) => {
          const rep = reportMap.get(String(a._id));
          if (!rep || rep.verificationStatus !== "MANAGER_APPROVED") {
            unapproved.push(a.applicationId);
          } else {
            targetReports.push(rep);
          }
        });

        if (unapproved.length > 0) {
          throw validationError(
            `Không thể chốt danh sách: Còn ${unapproved.length} hồ sơ chưa được Trưởng nhóm phê duyệt kết quả.`
          );
        }
        if (targetReports.length === 0) {
          throw validationError("Tất cả hồ sơ hợp lệ của đơn vị đã được chốt bàn giao trước đó.");
        }
      }

      if (!nomination && await ScholarshipApplication.exists({
        _id: { $in: targetReports.map((report) => report.applicationId) },
        "nomination.organizationId": targetOrgId,
      }).session(session)) {
        throw new AppError("Hãy gửi hồ sơ từ danh sách đề cử của nhà trường.", "NOMINATION_SUBMISSION_REQUIRED", 409);
      }
      if (nomination && targetReports.length !== reportIds.length) {
        throw new AppError("Danh sách đề cử vừa thay đổi. Vui lòng tải lại.", "NOMINATION_LIST_CHANGED", 409);
      }

      let eligibleCount = 0;
      let ineligibleCount = 0;
      let unableToVerifyCount = 0;
      targetReports.forEach((rep) => {
        if (rep.approvedConclusion === "ELIGIBLE") eligibleCount++;
        else if (rep.approvedConclusion === "INELIGIBLE") ineligibleCount++;
        else if (rep.approvedConclusion === "UNABLE_TO_VERIFY") unableToVerifyCount++;
      });

      // Determine next version
      const latestBatch = await VerificationBatch.findOne({
        campaignId,
        organizationId: targetOrgId,
        status: { $nin: ["DRAFT", "CANCELLED"] },
      })
        .sort({ version: -1 })
        .session(session);

      const nextVersion = latestBatch ? latestBatch.version + 1 : 1;
      const timestampSuffix = Date.now().toString().slice(-6);
      const batchCode = `VB-${org.code || "ORG"}-${nomination ? `${campaign._id.toString().slice(-8)}-` : ""}V${nextVersion}-${timestampSuffix}`.toUpperCase();

      // Compute batch snapshot hash
      const itemsSnapshot = targetReports.map((r) => ({
        reportId: r._id,
        applicationId: r.applicationId,
        approvedConclusion: r.approvedConclusion,
        approvedPriorityScore: r.approvedPriorityScore,
        approvedRevisionId: r.currentApprovedRevisionId,
        approvedSnapshotHash: r.approvedSnapshotHash,
      }));
      const snapshotHash = computeSnapshotHash(itemsSnapshot);

      const batchData = {
            batchCode,
            campaignId,
            organizationId: targetOrgId,
            version: nextVersion,
            status: nomination ? "SUBMITTED_TO_ADMIN" : "LOCKED",
            assignmentCutoffAt: new Date(),
            criteriaVersion: campaign.priorityPolicyVersion || 0,
            totalAssignedCount: assignments.length,
            totalIncludedCount: targetReports.length,
            eligibleCount,
            ineligibleCount,
            unableToVerifyCount,
            preparedByMembershipId: membership?._id || null,
            lockedByMembershipId: membership?._id || null,
            lockedAt: new Date(),
            previousBatchId: latestBatch?._id || null,
            idempotencyKey: idempotencyKey || null,
            snapshotHash,
            submissionNote: submissionNote || null,
            ...(nomination && {
              confirmationDocument: nomination.confirmationDocument,
              nominationSubmission: nomination.quotaSnapshot,
              submittedByMembershipId: membership._id,
              submittedAt: new Date(),
            }),
      };
      const batch = nomination?.draft || new VerificationBatch();
      batch.set(batchData);
      await batch.save({ session });

      // Create VerificationBatchItem for each report
      const batchItems = targetReports.map((r) => ({
        batchId: batch._id,
        campaignId,
        organizationId: targetOrgId,
        applicationId: r.applicationId,
        assignmentId: r.assignmentId,
        reportId: r._id,
        approvedRevisionId: r.currentApprovedRevisionId,
        approvedConclusion: r.approvedConclusion,
        approvedPriorityScore: r.approvedPriorityScore || 0,
        criteriaVersion: r.approvedCriteriaVersion || 0,
        itemReviewStatus: "SUBMITTED",
      }));

      if (batchItems.length > 0) await VerificationBatchItem.insertMany(batchItems, { session });

      // Update reports handover status
      await VerificationReport.updateMany(
        { _id: { $in: targetReports.map((r) => r._id) } },
        {
          $set: {
            handoverStatus: nomination ? "SUBMITTED_TO_ADMIN" : "LOCKED_IN_BATCH",
            currentBatchId: batch._id,
          },
        },
        { session }
      );

      await audit({
        actorUserId: userId,
        actorType: "VERIFIER",
        action: nomination ? "VERIFICATION_BATCH_SUBMITTED" : "VERIFICATION_BATCH_LOCKED",
        targetType: "VerificationBatch",
        targetId: batch._id,
        afterState: {
          batchCode,
          version: nextVersion,
          status: batch.status,
          totalIncludedCount: targetReports.length,
        },
        notes: `Đã chốt danh sách bàn giao ${batchCode} với ${targetReports.length} hồ sơ`,
        session,
      });

      return batch;
    };
    return nomination ? saveBatch(nomination.session) : mongoose.connection.transaction(saveBatch);
  }

  /**
   * 1-step atomic handover for a single MANAGER_APPROVED report (used when MANAGER verifies directly)
   */
  async createAndSubmitSingleReportBatch(userId, reportId, { submissionNote } = {}) {
    const report = await VerificationReport.findById(reportId);
    if (!report || report.isDeleted) {
      throw NOT_FOUND("Báo cáo xác minh không tồn tại");
    }
    if (report.verificationStatus !== "MANAGER_APPROVED") {
      throw validationError("Hồ sơ phải ở trạng thái đã phê duyệt trước khi bàn giao về Edunity");
    }
    if (["LOCKED_IN_BATCH", "SUBMITTED_TO_ADMIN", "ADMIN_REVIEWING", "ADMIN_ACCEPTED"].includes(report.handoverStatus)) {
      throw validationError("Hồ sơ này đã được bàn giao về Edunity trước đó");
    }

    const batch = await this.createAndLockBatch(userId, report.campaignId, {
      organizationId: report.organizationId,
      readyOnly: true,
      reportIds: [report._id],
      submissionNote: submissionNote || "Hoàn tất thẩm định và gửi kết quả về Edunity",
    });

    await this.submitBatch(userId, batch._id, {
      isConfirmed: true,
      submissionNote: submissionNote || "Hoàn tất thẩm định và gửi kết quả về Edunity",
    });

    const batchItem = await VerificationBatchItem.findOne({
      batchId: batch._id,
      reportId: report._id,
    }).lean();

    return {
      batchId: String(batch._id),
      batchCode: batch.batchCode,
      batchItemId: batchItem ? String(batchItem._id) : null,
    };
  }

  /**
   * POST /api/verifier/batches/:batchId/submit
   * Manager officially submits locked batch to Edunity Admin
   */
  async submitBatch(userId, batchId, payload = {}) {
    const { isConfirmed, submissionNote } = payload;

    if (!isConfirmed) {
      throw validationError("Vui lòng xác nhận chịu trách nhiệm đối với danh sách kết quả bàn giao");
    }

    const batch = await VerificationBatch.findById(batchId);
    if (!batch || batch.isDeleted) throw NOT_FOUND("Danh sách bàn giao không tồn tại");

    const { membership, org } = await this.assertOrgAccess(userId, batch.organizationId, { requireManager: true });

    if (batch.status !== "LOCKED") {
      throw validationError(`Chỉ có thể nộp danh sách đang ở trạng thái LOCKED (trạng thái hiện tại: ${batch.status})`);
    }

    const session = await mongoose.startSession();
    session.startTransaction();

    try {
      batch.status = "SUBMITTED_TO_ADMIN";
      batch.submittedByMembershipId = membership._id;
      batch.submittedAt = new Date();
      if (submissionNote) batch.submissionNote = submissionNote;
      await batch.save({ session });

      // Update batch items
      await VerificationBatchItem.updateMany(
        { batchId: batch._id },
        { $set: { itemReviewStatus: "SUBMITTED" } },
        { session }
      );

      // Update reports handover status
      await VerificationReport.updateMany(
        { currentBatchId: batch._id },
        { $set: { handoverStatus: "SUBMITTED_TO_ADMIN" } },
        { session }
      );

      await session.commitTransaction();
      session.endSession();

      // Notify Admins
      try {
        const admins = await User.find({ role: "ADMIN", status: "ACTIVE" }).select("_id");
        for (const adm of admins) {
          await Notification.create({
            userId: adm._id,
            type: "VERIFICATION_BATCH_SUBMITTED_TO_ADMIN",
            title: "Đơn vị xác minh bàn giao kết quả",
            message: `Đơn vị "${org.name}" đã bàn giao kết quả đợt ${batch.batchCode} gồm ${batch.totalIncludedCount} hồ sơ`,
            data: {
              batchId: batch._id,
              batchCode: batch.batchCode,
              campaignId: batch.campaignId,
              organizationId: batch.organizationId,
              count: batch.totalIncludedCount,
            },
          });
        }
      } catch (e) {
        console.warn("Failsafe notification error (admin batch submitted):", e.message);
      }

      await audit({
        actorUserId: userId,
        actorType: "VERIFIER",
        action: "VERIFICATION_BATCH_SUBMITTED",
        targetType: "VerificationBatch",
        targetId: batch._id,
        afterState: {
          batchCode: batch.batchCode,
          status: "SUBMITTED_TO_ADMIN",
          submittedAt: batch.submittedAt,
        },
        notes: `Đã nộp chính thức danh sách bàn giao ${batch.batchCode} về Admin Edunity`,
      });

      return batch;
    } catch (err) {
      await session.abortTransaction();
      session.endSession();
      throw err;
    }
  }

  /**
   * GET /api/verifier/batches or GET /api/admin/campaigns/:campaignId/verification-batches
   */
  async getBatches(userId, query = {}) {
    const { campaignId, organizationId, status, page = 1, limit = 20 } = query;
    const user = await User.findById(userId);

    const filter = { isDeleted: false };
    if (campaignId) filter.campaignId = campaignId;

    if (user.role === "ADMIN") {
      if (organizationId) filter.organizationId = organizationId;
      filter.$nor = [{ status: "DRAFT", "confirmationDocument.storageKey": { $exists: true } }];
    } else {
      const membership = await VerificationOrganizationMember.findOne({
        userId,
        status: "ACTIVE",
        isDeleted: { $ne: true },
      });
      if (!membership) throw FORBIDDEN("Không tìm thấy tổ chức của bạn");
      filter.organizationId = membership.organizationId;
    }

    if (status) filter.status = status;

    const skip = (Math.max(1, parseInt(page, 10)) - 1) * Math.max(1, parseInt(limit, 10));
    const pageSize = Math.max(1, parseInt(limit, 10));

    const total = await VerificationBatch.countDocuments(filter);
    const batches = await VerificationBatch.find(filter)
      .populate("campaignId", "title")
      .populate("organizationId", "name code orgType")
      .populate({
        path: "lockedByMembershipId",
        populate: { path: "userId", select: "fullName" },
      })
      .populate({
        path: "submittedByMembershipId",
        populate: { path: "userId", select: "fullName" },
      })
      .sort({ createdAt: -1 })
      .skip(skip)
      .limit(pageSize)
      .lean();

    return {
      total,
      page: parseInt(page, 10),
      limit: pageSize,
      totalPages: Math.ceil(total / pageSize),
      items: batches,
    };
  }

  /**
   * GET /api/verifier/batches/:batchId or /api/admin/verification-batches/:batchId
   */
  async getBatchDetail(userId, batchId) {
    const batch = await VerificationBatch.findById(batchId)
      .populate("campaignId")
      .populate("organizationId")
      .populate({
        path: "lockedByMembershipId",
        populate: { path: "userId", select: "fullName email phone" },
      })
      .populate({
        path: "submittedByMembershipId",
        populate: { path: "userId", select: "fullName email phone" },
      });

    if (!batch || batch.isDeleted) throw NOT_FOUND("Danh sách bàn giao không tồn tại");

    const user = await User.findById(userId);
    if (user.role !== "ADMIN") {
      await this.assertOrgAccess(userId, batch.organizationId._id, { requireManager: false });
    }

    const items = await VerificationBatchItem.find({ batchId: batch._id, isDeleted: false })
      .populate({
        path: "applicationId",
        select: "applicationCode applicantInfo schoolInfo status",
      })
      .populate({
        path: "assignmentId",
        populate: {
          path: "assignedMembershipId",
          populate: { path: "userId", select: "fullName" },
        },
      })
      .populate({
        path: "reportId",
        select: "verificationStatus approvedConclusion approvedPriorityScore approvedAt isSelfReviewed",
      })
      .sort({ createdAt: 1 })
      .lean();

    return {
      batch,
      items: items.map((it) => ({
        id: it._id,
        itemId: it._id,
        applicationId: it.applicationId?._id,
        applicationCode: it.applicationId?.applicationCode,
        studentName: it.applicationId?.applicantInfo?.fullName,
        schoolName: it.applicationId?.schoolInfo?.schoolName,
        provinceName: it.applicationId?.applicantInfo?.residenceProvinceName,
        wardName: it.applicationId?.applicantInfo?.residenceWardName,
        assignedStaffName: it.assignmentId?.assignedMembershipId?.userId?.fullName || "Chưa giao",
        approvedConclusion: it.approvedConclusion,
        approvedPriorityScore: it.approvedPriorityScore,
        itemReviewStatus: it.itemReviewStatus,
        acceptedAt: it.acceptedAt,
        revisionRequestedAt: it.revisionRequestedAt,
        revisionReason: it.revisionReason,
        isSelfReviewed: it.reportId?.isSelfReviewed || false,
      })),
    };
  }

  // ======================== ADMIN SPECIFIC METHODS ========================

  /**
   * GET /api/admin/campaigns/:campaignId/verification-results
   * Campaign-wide verification results aggregation for Admin
   */
  async getCampaignVerificationResults(campaignId, query = {}) {
    const { organizationId, provinceCode, wardCode, conclusion, handoverStatus, search, page = 1, limit = 50 } = query;

    const campaign = await ScholarshipCampaign.findById(campaignId).lean();
    if (!campaign) throw NOT_FOUND("Chiến dịch học bổng không tồn tại");

    // Active non-draft, non-withdrawn applications in campaign
    const activeApps = await ScholarshipApplication.find({
      campaignId,
      status: { $nin: ["DRAFT", "WITHDRAWN"] },
    })
      .select("_id")
      .lean();
    const totalApplications = activeApps.length;

    const allAssignments = await VerificationAssignment.find({ campaignId }).lean();
    const activeAssignments = allAssignments.filter((a) => a.isCurrent && !a.isDeleted);

    // Batches & submitted org calculation
    const batches = await VerificationBatch.find({ campaignId, isDeleted: false }).lean();
    const allReports = await VerificationReport.find({ campaignId, isCurrent: true, isDeleted: false }).lean();

    const coveredAppIds = new Set([
      ...activeAssignments.map((a) => String(a.applicationId)),
      ...allReports
        .filter((r) => ["SUBMITTED_TO_ADMIN", "ADMIN_ACCEPTED", "ADMIN_REVISION_REQUIRED"].includes(r.handoverStatus))
        .map((r) => String(r.applicationId)),
    ]);
    const unassignedCount = activeApps.filter((a) => !coveredAppIds.has(String(a._id))).length;

    // Participating organizations
    const orgIds = [...new Set(activeAssignments.map((a) => String(a.organizationId)))];
    const organizations = await VerificationOrganization.find({ _id: { $in: orgIds } }).lean();

    const submittedOrgIds = new Set(
      batches
        .filter((b) => ["SUBMITTED_TO_ADMIN", "ADMIN_REVIEWING", "ACCEPTED", "PARTIALLY_ACCEPTED"].includes(b.status))
        .map((b) => String(b.organizationId))
    );
    allReports.forEach((r) => {
      if (["SUBMITTED_TO_ADMIN", "ADMIN_REVIEWING", "ADMIN_ACCEPTED", "ADMIN_REVISION_REQUIRED"].includes(r.handoverStatus)) {
        submittedOrgIds.add(String(r.organizationId));
      }
    });

    const cleanParam = (v) =>
      v && v !== "undefined" && v !== "null" && String(v).trim() !== "" ? String(v).trim() : null;
    const orgIdParam = cleanParam(organizationId);
    const conclusionParam = cleanParam(conclusion);
    const handoverParam = cleanParam(handoverStatus);

    // Filter reports query: only approved or already handed-over reports (avoid empty draft placeholders showing bogus values)
    const reportFilter = { campaignId, isCurrent: true, isDeleted: false };
    if (orgIdParam && mongoose.isValidObjectId(orgIdParam)) reportFilter.organizationId = orgIdParam;
    if (conclusionParam) reportFilter.approvedConclusion = conclusionParam;
    if (handoverParam) {
      reportFilter.handoverStatus = handoverParam;
    } else {
      reportFilter.$or = [
        { handoverStatus: { $in: ["SUBMITTED_TO_ADMIN", "ADMIN_REVIEWING", "ADMIN_REVISION_REQUIRED", "ADMIN_ACCEPTED", "LOCKED_IN_BATCH"] } },
        { verificationStatus: "MANAGER_APPROVED" },
      ];
    }

    const skip = (Math.max(1, parseInt(page, 10)) - 1) * Math.max(1, parseInt(limit, 10));
    const pageSize = Math.max(1, parseInt(limit, 10));

    const totalReports = await VerificationReport.countDocuments(reportFilter);
    const reports = await VerificationReport.find(reportFilter)
      .populate("applicationId", "applicationCode applicantInfo schoolInfo status")
      .populate("organizationId", "name code orgType")
      .populate("assignmentId", "deadlineAt assignedMembershipId status")
      .populate({
        path: "approvedByMembershipId",
        populate: { path: "userId", select: "fullName verifierProfile.fullName email" },
      })
      .populate({
        path: "submittedByMembershipId",
        populate: { path: "userId", select: "fullName verifierProfile.fullName email" },
      })
      .populate({
        path: "preparedByMembershipId",
        populate: { path: "userId", select: "fullName verifierProfile.fullName email" },
      })
      .sort({ approvedPriorityScore: -1, updatedAt: -1, createdAt: 1 })
      .skip(skip)
      .limit(pageSize)
      .lean();

    // Lookup VerificationBatchItem + VerificationBatch + VerificationDocument (signed URLs)
    const reportIds = reports.map((r) => r._id);
    const applicationIds = reports.map((r) => r.applicationId?._id).filter(Boolean);

    const [batchItems, rawDocuments] = await Promise.all([
      reportIds.length > 0
        ? VerificationBatchItem.find({ reportId: { $in: reportIds }, isDeleted: false })
            .sort({ createdAt: -1 })
            .lean()
        : [],
      applicationIds.length > 0
        ? VerificationDocument.find({
            applicationId: { $in: applicationIds },
            status: { $nin: ["REMOVED_BY_STUDENT", "SUPERSEDED"] },
          })
            .sort({ createdAt: -1 })
            .lean()
        : [],
    ]);

    const batchItemByReportId = new Map();
    for (const bi of batchItems) {
      const k = String(bi.reportId);
      if (!batchItemByReportId.has(k)) {
        batchItemByReportId.set(k, bi);
      }
    }
    const batchById = new Map(batches.map((b) => [String(b._id), b]));

    const signedDocs = storage.withSignedUrls(rawDocuments);
    const docsById = new Map(signedDocs.map((d) => [String(d._id), d]));
    const docsByAppId = new Map();
    for (const d of signedDocs) {
      const k = String(d.applicationId);
      if (!docsByAppId.has(k)) docsByAppId.set(k, []);
      docsByAppId.get(k).push(d);
    }

    const stats = {
      totalApplications,
      totalAssigned: activeAssignments.length,
      unassignedCount,
      totalUnits: orgIds.length,
      unitsSubmitted: submittedOrgIds.size,
      unitsPending: Math.max(0, orgIds.length - submittedOrgIds.size),
      eligibleCount: allReports.filter((r) => r.approvedConclusion === "ELIGIBLE").length,
      ineligibleCount: allReports.filter((r) => r.approvedConclusion === "INELIGIBLE").length,
      unableToVerifyCount: allReports.filter((r) => r.approvedConclusion === "UNABLE_TO_VERIFY").length,
      adminAcceptedCount: allReports.filter((r) => r.handoverStatus === "ADMIN_ACCEPTED").length,
      adminRevisionRequiredCount: allReports.filter((r) => r.handoverStatus === "ADMIN_REVISION_REQUIRED").length,
      pendingAdminReviewCount: allReports.filter((r) =>
        ["SUBMITTED_TO_ADMIN", "ADMIN_REVIEWING"].includes(r.handoverStatus)
      ).length,
      eligibilityForRankingCount: allReports.filter((r) => r.eligibilityForRanking).length,
    };

    return {
      campaign: {
        id: campaign._id,
        title: campaign.title,
        timelineMode: campaign.timelineMode,
      },
      stats,
      organizations: organizations.map((o) => ({
        id: o._id,
        name: o.name,
        code: o.code,
        orgType: o.orgType,
        hasSubmitted: submittedOrgIds.has(String(o._id)),
      })),
      total: totalReports,
      page: parseInt(page, 10),
      limit: pageSize,
      totalPages: Math.ceil(totalReports / pageSize),
      items: reports.map((r) => {
        const bi = batchItemByReportId.get(String(r._id)) || null;
        const batch = bi?.batchId
          ? batchById.get(String(bi.batchId))
          : r.currentBatchId
          ? batchById.get(String(r.currentBatchId))
          : null;
        const appDocs = docsByAppId.get(String(r.applicationId?._id)) || [];
        const evidenceRefs = (r.evidenceReferences || []).map((ref) => {
          const doc = docsById.get(String(ref.documentId));
          return {
            ...ref,
            fileUrl: doc?.files?.[0]?.url || null,
            mimeType: doc?.files?.[0]?.mimeType || null,
            title: doc?.title || ref.title,
          };
        });
        const mergedDocs =
          evidenceRefs.length > 0
            ? evidenceRefs
            : appDocs.map((d) => ({
                documentId: d._id,
                checklistItemCode: d.checklistItemCode,
                title: d.title,
                status: d.status === "APPROVED" ? "VERIFIED" : d.status,
                fileUrl: d.files?.[0]?.url || null,
                mimeType: d.files?.[0]?.mimeType || null,
              }));

        const performerUser =
          r.submittedByMembershipId?.userId ||
          r.preparedByMembershipId?.userId ||
          r.approvedByMembershipId?.userId;
        const verifierName =
          performerUser?.verifierProfile?.fullName ||
          performerUser?.fullName ||
          performerUser?.email ||
          "Đơn vị xác minh";

        const deadlineAt = r.assignmentId?.deadlineAt || null;
        const isOverdue = Boolean(
          deadlineAt &&
            !["SUBMITTED_TO_ADMIN", "ADMIN_REVIEWING", "ADMIN_ACCEPTED"].includes(r.handoverStatus) &&
            new Date(deadlineAt).getTime() < Date.now()
        );

        return {
          reportId: r._id,
          batchItemId: bi?._id ? String(bi._id) : null,
          batchId: batch?._id ? String(batch._id) : null,
          batchCode: batch?.batchCode || null,
          itemReviewStatus: bi?.itemReviewStatus || null,
          assignmentId: r.assignmentId?._id ? String(r.assignmentId._id) : String(r.assignmentId || ""),
          applicationId: r.applicationId?._id,
          applicationCode: r.applicationId?.applicationCode,
          studentName: r.verifiedProfile?.fullName || r.applicationId?.applicantInfo?.fullName,
          schoolName: r.verifiedSchoolInfo?.schoolName || r.applicationId?.schoolInfo?.schoolName,
          gradeLevel: r.verifiedSchoolInfo?.gradeLevel || r.applicationId?.schoolInfo?.gradeLevel || null,
          provinceName: r.verifiedProfile?.residenceProvinceName || r.applicationId?.applicantInfo?.residenceProvinceName,
          wardName: r.verifiedProfile?.residenceWardName || r.applicationId?.applicantInfo?.residenceWardName,
          organizationName: r.organizationId?.name,
          verifierName,
          verificationStatus: r.verificationStatus,
          approvedConclusion: r.approvedConclusion || r.proposedConclusion || null,
          approvedPriorityScore: r.approvedPriorityScore ?? r.priorityAssessment?.proposedTotalScore ?? 0,
          approvedCriteriaVersion: r.approvedCriteriaVersion || 0,
          conclusionReason: r.conclusionReason || null,
          scoreBreakdown: r.priorityAssessment?.scoreBreakdown || [],
          verifiedHardshipCategories: (r.verifiedHardshipCategories || []).filter((h) => h.status === "VERIFIED"),
          verificationSessionsCount: (r.verificationSessions || []).length,
          evidenceCount: mergedDocs.filter((d) => d.status === "VERIFIED").length,
          totalEvidenceCount: mergedDocs.length,
          evidenceReferences: mergedDocs,
          handoverStatus: r.handoverStatus,
          eligibilityForRanking: r.eligibilityForRanking || false,
          isSelfReviewed: r.isSelfReviewed || false,
          deadlineAt,
          isOverdue,
          approvedAt: r.approvedAt || null,
          submittedToAdminAt: batch?.submittedAt || r.submittedForReviewAt || r.approvedAt || null,
          adminAcceptedAt: r.adminAcceptedAt,
          adminRevisionReason: r.adminRevisionReason,
        };
      }),
    };
  }

  /**
   * POST /api/admin/verification-batch-items/:itemId/accept
   * Admin accepts an individual verified dossier
   */
  async acceptBatchItem(adminUserId, itemId, reason = null) {
    const item = await VerificationBatchItem.findById(itemId);
    if (!item || item.isDeleted) throw NOT_FOUND("Hồ sơ bàn giao không tồn tại");

    if (item.itemReviewStatus === "ACCEPTED") {
      throw validationError("Hồ sơ này đã được Admin chấp nhận");
    }

    let batch = await VerificationBatch.findById(item.batchId);
    if (!batch || batch.isDeleted) throw NOT_FOUND("Danh sách bàn giao không tồn tại");

    if (batch.status !== "SUBMITTED_TO_ADMIN" && batch.status !== "ADMIN_REVIEWING" && batch.status !== "PARTIALLY_ACCEPTED") {
      throw validationError(`Danh sách đang ở trạng thái ${batch.status}, không thể duyệt`);
    }

    const report = await VerificationReport.findById(item.reportId);
    if (!report || report.isDeleted) throw NOT_FOUND("Báo cáo xác minh không tồn tại");

    if (report.handoverStatus === "ADMIN_ACCEPTED") {
      throw validationError("Báo cáo xác minh đã được Admin chấp nhận trước đó");
    }

    const campaignDoc = await ScholarshipCampaign.findById(batch.campaignId)
      .select("priorityPolicyVersion")
      .lean();
    const activePolicyVersion = Number(campaignDoc?.priorityPolicyVersion || 0);
    const submittedCriteriaVersion = Number(
      report.approvedCriteriaVersion ||
        report.priorityAssessment?.criteriaVersion ||
        item.criteriaVersion ||
        0
    );
    if (activePolicyVersion > 0 && submittedCriteriaVersion < activePolicyVersion) {
      throw validationError(
        `Kết quả xác minh đang áp dụng bộ tiêu chí cũ (v${submittedCriteriaVersion}), chiến dịch hiện dùng v${activePolicyVersion}. Vui lòng chọn Yêu cầu chỉnh sửa để đơn vị xác minh cập nhật và gửi lại phiên bản mới.`
      );
    }

    const session = await mongoose.startSession();
    try {
      await session.withTransaction(async () => {
        if (batch.confirmationDocument?.storageKey) {
          batch = await VerificationBatch.findOneAndUpdate(
            { _id: batch._id, status: { $in: NOMINATION_REVIEW_STATUSES } },
            { $inc: { __v: 1 } }, { session, returnDocument: "after" }
          );
          if (!batch || String(report.currentBatchId) !== String(item.batchId)) {
            throw new AppError("Đây không còn là phiên bản đang được kiểm tra.", "NOMINATION_LIST_CHANGED", 409);
          }
          const claimed = await VerificationBatchItem.updateOne({
            _id: item._id, itemReviewStatus: { $in: ["SUBMITTED", "ADMIN_REVIEWING"] },
          }, { $set: { acceptedAt: new Date() } }, { session });
          if (!claimed.matchedCount) throw new AppError("Hồ sơ vừa được xử lý.", "NOMINATION_LIST_CHANGED", 409);
        }
        // 1. Update batch item
        item.itemReviewStatus = "ACCEPTED";
        item.acceptedAt = new Date();
        item.acceptedBy = adminUserId;
        await item.save({ session });

        // 2. Create VerificationReview
        const review = await VerificationReview.create(
          [
            {
              reportId: report._id,
              revisionId: item.approvedRevisionId,
              assignmentId: item.assignmentId,
              campaignId: item.campaignId,
              organizationId: item.organizationId,
              reviewerUserId: adminUserId,
              reviewLevel: "ADMIN",
              decision: "ACCEPTED",
              findings: "Admin Edunity đã chấp nhận kết quả xác minh chính thức",
              reviewNote: reason || "Chấp nhận kết quả",
              reviewedAt: new Date(),
            },
          ],
          { session }
        );

        // 3. Update report
        report.handoverStatus = "ADMIN_ACCEPTED";
        report.adminAcceptedAt = new Date();
        report.adminAcceptedBy = adminUserId;
        report.adminAcceptedRevisionId = item.approvedRevisionId;
        report.adminAcceptedConclusion = item.approvedConclusion;
        report.adminAcceptedPriorityScore = item.approvedPriorityScore;
        report.eligibilityForRanking = item.approvedConclusion === "ELIGIBLE";
        await report.save({ session });

        // 4. Update ScholarshipApplication
        const existingApp = await ScholarshipApplication.findById(report.applicationId)
          .select("screeningResult studentId nomination")
          .session(session)
          .lean();
        // A student account created by an organization's nomination opens only once Admin accepts it
        if (existingApp?.nomination?.studentAccountCreated &&
            existingApp.nomination.accountLinkStatus === "NEW_PENDING_ACCOUNT") {
          await User.updateOne(
            { _id: existingApp.studentId, status: "PENDING", nominationProvisioningApplicationId: existingApp._id },
            { $set: { status: "ACTIVE", statusReason: null, statusChangedAt: new Date(), statusChangedBy: adminUserId } },
            { session }
          );
        }
        await ScholarshipApplication.findByIdAndUpdate(
          report.applicationId,
          {
            $set: {
              "dossierVerification.status": "VERIFIED",
              "dossierVerification.verifiedBy": adminUserId,
              "dossierVerification.verifiedAt": new Date(),
              "dossierVerification.note": `Admin chấp nhận kết quả: ${item.approvedConclusion} (Điểm: ${item.approvedPriorityScore})`,
              screeningResult: {
                ...(existingApp?.screeningResult || {}),
                layer2Score: Number(item.approvedPriorityScore || 0),
                scoreStatus: item.approvedConclusion === "ELIGIBLE" ? "VERIFIED" : "UNSCORED",
              },
              status: "DOSSIER_VERIFIED",
            },
          },
          { session }
        );

        // 5. Update batch status and counters
        const allItems = await VerificationBatchItem.find({ batchId: batch._id }).session(session);
        const acceptedCount = allItems.filter((i) => i.itemReviewStatus === "ACCEPTED").length;
        const revisionRequiredCount = allItems.filter((i) => i.itemReviewStatus === "REVISION_REQUIRED").length;

        batch.acceptedCount = acceptedCount;
        batch.revisionRequiredCount = revisionRequiredCount;
        if (acceptedCount === allItems.length) {
          batch.status = "ACCEPTED";
          batch.reviewedAt = new Date();
          batch.adminReviewedBy = adminUserId;
          await releaseUnusedNominationQuota(batch, adminUserId, session, reason);
        } else if (revisionRequiredCount > 0 || acceptedCount > 0) {
          batch.status = "PARTIALLY_ACCEPTED";
        }
        await batch.save({ session });
      });

      // Notify student
      try {
        const app = await ScholarshipApplication.findById(report.applicationId).select("studentId");
        if (app?.studentId) {
          const studentMsg =
            item.approvedConclusion === "ELIGIBLE"
              ? "Hồ sơ của bạn đã hoàn thành xác minh và đủ điều kiện tham gia xét chọn học bổng. Kết quả cấp học bổng chính thức sẽ được thông báo sau."
              : item.approvedConclusion === "INELIGIBLE"
              ? "Hồ sơ của bạn đã hoàn thành xác minh nhưng chưa đủ điều kiện nhận học bổng theo quy chế của chiến dịch."
              : "Đơn vị xác minh chưa có đủ căn cứ để hoàn tất việc xác nhận hồ sơ. Edunity sẽ hướng dẫn các bước tiếp theo nếu có.";

          await Notification.create({
            userId: app.studentId,
            type: "SCHOLARSHIP_DOSSIER_ADMIN_ACCEPTED",
            title: "Kết quả xác minh hồ sơ học bổng",
            message: studentMsg,
            data: {
              applicationId: report.applicationId,
              conclusion: item.approvedConclusion,
            },
          });
        }
      } catch (e) {
        console.warn("Failsafe notification error (student accept):", e.message);
      }

      await audit({
        actorUserId: adminUserId,
        actorType: "ADMIN",
        action: "VERIFICATION_ADMIN_ACCEPTED",
        targetType: "VerificationReport",
        targetId: report._id,
        afterState: {
          handoverStatus: "ADMIN_ACCEPTED",
          eligibilityForRanking: report.eligibilityForRanking,
          approvedConclusion: item.approvedConclusion,
          approvedPriorityScore: item.approvedPriorityScore,
        },
        notes: `Admin đã chấp nhận kết quả xác minh của hồ sơ`,
      });

      return {
        success: true,
        itemId: item._id,
        reportId: report._id,
        handoverStatus: report.handoverStatus,
        eligibilityForRanking: report.eligibilityForRanking,
        batchStatus: batch.status,
      };
    } finally {
      await session.endSession();
    }
  }

  /**
   * POST /api/admin/verification-batch-items/:itemId/request-revision
   * Admin returns a single dossier to the unit for adjustment
   */
  async requestRevisionItem(adminUserId, itemId, payload = {}) {
    const { reason, requestedRevisionFields = [], deadlineAt } = payload;

    const trimmedReason = (reason || "").trim();
    if (!trimmedReason || trimmedReason.length < 5) {
      throw validationError("Vui lòng nhập lý do cụ thể yêu cầu điều chỉnh (tối thiểu 5 ký tự)");
    }

    const item = await VerificationBatchItem.findById(itemId);
    if (!item || item.isDeleted) throw NOT_FOUND("Hồ sơ bàn giao không tồn tại");

    if (item.itemReviewStatus === "ACCEPTED") {
      throw validationError("Hồ sơ đã được chấp nhận, không thể yêu cầu điều chỉnh trực tiếp mà phải mở lại trước");
    }
    if (item.itemReviewStatus === "REVISION_REQUIRED") {
      throw validationError("Hồ sơ này đang ở trạng thái yêu cầu điều chỉnh");
    }

    let batch = await VerificationBatch.findById(item.batchId);
    if (!batch || batch.isDeleted) throw NOT_FOUND("Danh sách bàn giao không tồn tại");

    const report = await VerificationReport.findById(item.reportId);
    if (!report || report.isDeleted) throw NOT_FOUND("Báo cáo xác minh không tồn tại");

    if (report.handoverStatus === "ADMIN_ACCEPTED") {
      throw validationError("Báo cáo đã được chấp nhận, cần mở lại trước khi yêu cầu điều chỉnh");
    }
    if (report.handoverStatus === "ADMIN_REVISION_REQUIRED") {
      throw validationError("Hồ sơ này đang ở trạng thái yêu cầu điều chỉnh");
    }

    const session = await mongoose.startSession();
    try {
      await session.withTransaction(async () => {
        if (batch.confirmationDocument?.storageKey) {
          batch = await VerificationBatch.findOneAndUpdate(
            { _id: batch._id, status: { $in: NOMINATION_REVIEW_STATUSES } },
            { $inc: { __v: 1 } }, { session, returnDocument: "after" }
          );
          if (!batch || String(report.currentBatchId) !== String(item.batchId)) {
            throw new AppError("Đây không còn là phiên bản đang được kiểm tra.", "NOMINATION_LIST_CHANGED", 409);
          }
          const claimed = await VerificationBatchItem.updateOne({
            _id: item._id, itemReviewStatus: { $in: ["SUBMITTED", "ADMIN_REVIEWING"] },
          }, { $set: { revisionRequestedAt: new Date() } }, { session });
          if (!claimed.matchedCount) throw new AppError("Hồ sơ vừa được xử lý.", "NOMINATION_LIST_CHANGED", 409);
        }
        // 1. Update batch item
        item.itemReviewStatus = "REVISION_REQUIRED";
        item.revisionReason = trimmedReason;
        item.revisionRequestedAt = new Date();
        await item.save({ session });

        // 2. Create VerificationReview record
        await VerificationReview.create(
          [
            {
              reportId: report._id,
              revisionId: item.approvedRevisionId,
              assignmentId: item.assignmentId,
              campaignId: item.campaignId,
              organizationId: item.organizationId,
              reviewerUserId: adminUserId,
              reviewLevel: "ADMIN",
              decision: "REVISION_REQUIRED",
              requestedRevisionFields: requestedRevisionFields.length > 0 ? requestedRevisionFields : ["OTHER"],
              findings: trimmedReason,
              reviewNote: trimmedReason,
              deadlineAt: deadlineAt ? new Date(deadlineAt) : null,
              reviewedAt: new Date(),
            },
          ],
          { session }
        );

        // 3. Update report & sync application
        report.handoverStatus = "ADMIN_REVISION_REQUIRED";
        report.adminRevisionReason = trimmedReason;
        report.adminRevisionRequestedAt = new Date();
        report.verificationStatus = "REVISION_REQUIRED";
        report.eligibilityForRanking = false;
        report.revision = (report.revision || 1) + 1;
        await report.save({ session });

        const existingApp = await ScholarshipApplication.findById(report.applicationId)
          .select("screeningResult")
          .session(session)
          .lean();
        await ScholarshipApplication.updateOne(
          { _id: report.applicationId, status: { $nin: ["APPROVED", "REJECTED", "WITHDRAWN"] } },
          {
            $set: {
              status: "SUBMITTED",
              "dossierVerification.status": "PENDING_REVIEW",
              "dossierVerification.note": `Admin yêu cầu đơn vị xác minh chỉnh sửa: ${trimmedReason}`,
              ...(existingApp?.screeningResult ? { "screeningResult.scoreStatus": "UNSCORED" } : {}),
            },
          },
          { session }
        );

        // 4. Update batch status
        const allItems = await VerificationBatchItem.find({ batchId: batch._id }).session(session);
        const acceptedCount = allItems.filter((i) => i.itemReviewStatus === "ACCEPTED").length;
        const revisionRequiredCount = allItems.filter((i) => i.itemReviewStatus === "REVISION_REQUIRED").length;

        batch.acceptedCount = acceptedCount;
        batch.revisionRequiredCount = revisionRequiredCount;
        batch.status = batch.confirmationDocument?.storageKey && acceptedCount + revisionRequiredCount < allItems.length
          ? "ADMIN_REVIEWING"
          : acceptedCount > 0 ? "PARTIALLY_ACCEPTED" : "REVISION_REQUIRED";
        await batch.save({ session });
      });

      // Notify Unit Managers
      try {
        const managers = await VerificationOrganizationMember.find({
          organizationId: item.organizationId,
          memberRole: "MANAGER",
          status: "ACTIVE",
        }).select("userId");

        for (const mgr of managers) {
          await Notification.create({
            userId: mgr.userId,
            type: "VERIFICATION_ADMIN_REVISION_REQUESTED",
            title: "Admin Edunity yêu cầu điều chỉnh hồ sơ",
            message: `Admin yêu cầu đơn vị điều chỉnh lại hồ sơ: ${trimmedReason}`,
            data: {
              batchId: batch._id,
              itemId: item._id,
              reportId: report._id,
              reason: trimmedReason,
            },
          });
        }
      } catch (e) {
        console.warn("Failsafe notification error (unit manager revision requested):", e.message);
      }

      await audit({
        actorUserId: adminUserId,
        actorType: "ADMIN",
        action: "VERIFICATION_ADMIN_REVISION_REQUESTED",
        targetType: "VerificationReport",
        targetId: report._id,
        afterState: {
          handoverStatus: "ADMIN_REVISION_REQUIRED",
          verificationStatus: "REVISION_REQUIRED",
          adminRevisionReason: trimmedReason,
        },
        notes: `Admin yêu cầu đơn vị điều chỉnh: ${trimmedReason}`,
      });

      return {
        success: true,
        itemId: item._id,
        reportId: report._id,
        handoverStatus: report.handoverStatus,
        verificationStatus: report.verificationStatus,
        batchStatus: batch.status,
      };
    } finally {
      await session.endSession();
    }
  }

  /**
   * POST /api/admin/verification-batches/:batchId/bulk-accept
   * Bulk accept eligible/reviewed items in a batch
   */
  async bulkAcceptBatch(adminUserId, batchId, payload = {}) {
    const { itemIds = [], reason = null } = payload;

    const batch = await VerificationBatch.findById(batchId);
    if (!batch || batch.isDeleted) throw NOT_FOUND("Danh sách bàn giao không tồn tại");

    if (batch.nominationSubmission?.nomineeCount === 0 && batch.totalIncludedCount === 0 && itemIds.length === 0) {
      return mongoose.connection.transaction(async (session) => {
        const current = await VerificationBatch.findOneAndUpdate({
          _id: batch._id, status: { $in: [...NOMINATION_REVIEW_STATUSES, "ACCEPTED"] },
        }, { $inc: { __v: 1 } }, { session, returnDocument: "after" });
        if (!current) throw new AppError("Danh sách không còn chờ kiểm tra.", "NOMINATION_LIST_CHANGED", 409);
        if (current.status !== "ACCEPTED") {
          current.status = "ACCEPTED";
          current.reviewedAt = new Date();
          current.adminReviewedBy = adminUserId;
          await releaseUnusedNominationQuota(current, adminUserId, session, reason);
          await current.save({ session });
        }
        return { batchId: current._id, totalRequested: 0, successCount: 0, failedCount: 0, batchStatus: current.status, results: [] };
      });
    }

    let query = { batchId: batch._id, isDeleted: false };
    if (itemIds.length > 0) {
      query._id = { $in: itemIds };
    } else {
      query.itemReviewStatus = { $in: ["SUBMITTED", "ADMIN_REVIEWING"] };
    }

    const items = await VerificationBatchItem.find(query);
    if (items.length === 0) {
      throw validationError("Không có hồ sơ hợp lệ nào để chấp nhận hàng loạt");
    }

    const results = [];
    for (const item of items) {
      try {
        const res = await this.acceptBatchItem(adminUserId, item._id, reason);
        results.push({ itemId: item._id, success: true, ...res });
      } catch (err) {
        results.push({ itemId: item._id, success: false, error: err.message });
      }
    }

    const updatedBatch = await VerificationBatch.findById(batch._id);

    return {
      batchId: batch._id,
      totalRequested: items.length,
      successCount: results.filter((r) => r.success).length,
      failedCount: results.filter((r) => !r.success).length,
      batchStatus: updatedBatch.status,
      results,
    };
  }

  async reviewNominationBatch(adminUserId, batchId, { action, reason, itemId } = {}) {
    const requestRevision = action === "REQUEST_REVISION";
    const note = typeof reason === "string" ? reason.trim().slice(0, 1000) : "";
    if (!["START", "ACCEPT", "REQUEST_REVISION"].includes(action) || (action !== "START" && note.length < 5)) {
      throw validationError("Vui lòng cung cấp lý do nghiệm thu hoặc chỉnh sửa danh sách.");
    }
    if (action === "ACCEPT" || (requestRevision && itemId)) {
      const batch = await VerificationBatch.findOne({
        _id: batchId, isDeleted: false, "confirmationDocument.storageKey": { $exists: true },
      }).select("_id").lean();
      if (!batch) throw NOT_FOUND("Không tìm thấy danh sách đề cử của nhà trường");
      if (action === "ACCEPT") return this.bulkAcceptBatch(adminUserId, batchId, { reason: note });
      if (!mongoose.isValidObjectId(itemId) || !await VerificationBatchItem.exists({
        _id: itemId, batchId, isDeleted: false,
      })) throw NOT_FOUND("Hồ sơ không thuộc lần gửi đang kiểm tra");
      return this.requestRevisionItem(adminUserId, itemId, { reason: note });
    }
    return mongoose.connection.transaction(async (session) => {
      const batch = await VerificationBatch.findOneAndUpdate({
        _id: batchId, isDeleted: false, "confirmationDocument.storageKey": { $exists: true },
        status: { $in: ["SUBMITTED_TO_ADMIN", "ADMIN_REVIEWING"] },
        ...(requestRevision && { "nominationSubmission.nomineeCount": 0 }),
      }, { $set: {
        status: requestRevision ? "REVISION_REQUIRED" : "ADMIN_REVIEWING",
        adminReviewedBy: adminUserId,
        reviewedAt: new Date(),
        ...(requestRevision && { reopenReason: note }),
      } }, { session, returnDocument: "after" });
      if (!batch) throw new AppError("Danh sách không còn chờ kiểm tra.", "NOMINATION_LIST_CHANGED", 409);
      if (!requestRevision) {
        await VerificationBatchItem.updateMany({ batchId: batch._id, itemReviewStatus: "SUBMITTED" },
          { $set: { itemReviewStatus: "ADMIN_REVIEWING" } }, { session });
        await VerificationReport.updateMany({ currentBatchId: batch._id, handoverStatus: "SUBMITTED_TO_ADMIN" },
          { $set: { handoverStatus: "ADMIN_REVIEWING" } }, { session });
      }
      await audit({
        actorUserId: adminUserId, actorType: "ADMIN", targetType: "VerificationBatch", targetId: batch._id,
        action: requestRevision ? "NOMINATION_BATCH_REVISION_REQUESTED" : "NOMINATION_BATCH_REVIEW_STARTED",
        afterState: { status: batch.status }, notes: note || null, session,
      });
      return { batchId: batch._id, status: batch.status };
    });
  }

  /**
   * POST /api/admin/verification-results/:id/reopen
   * Reopens an ADMIN_ACCEPTED result with a mandatory reason
   */
  async reopenVerificationResult(adminUserId, reportId, payload = {}) {
    const { reason } = payload;
    const trimmedReason = (reason || "").trim();
    if (!trimmedReason || trimmedReason.length < 5) {
      throw validationError("Vui lòng nhập lý do cụ thể để mở lại kết quả xác minh (tối thiểu 5 ký tự)");
    }

    const report = await VerificationReport.findById(reportId);
    if (!report || report.isDeleted) throw NOT_FOUND("Báo cáo xác minh không tồn tại");

    if (report.handoverStatus !== "ADMIN_ACCEPTED") {
      throw validationError(`Chỉ có thể mở lại hồ sơ đã được Admin chấp nhận (trạng thái hiện tại: ${report.handoverStatus})`);
    }

    // Check if application is part of an active locked/completed award batch
    const activeBatches = await mongoose.model("ScholarshipAwardBatch").find({
      status: { $in: ["LOCKED", "READY_FOR_DISBURSEMENT", "PROCESSING", "COMPLETED", "PARTIALLY_COMPLETED"] },
      isDeleted: false,
    }).select("_id batchCode status").lean();

    if (activeBatches.length > 0) {
      const activeBatchIds = activeBatches.map((b) => b._id);
      const activeBatchItem = await mongoose.model("ScholarshipAwardBatchItem").findOne({
        applicationId: report.applicationId,
        batchId: { $in: activeBatchIds },
      });
      if (activeBatchItem) {
        const batch = activeBatches.find((b) => b._id.toString() === activeBatchItem.batchId.toString());
        throw validationError(
          `Hồ sơ này đã được chốt trong đợt xét chọn ${batch?.batchCode || ""} (${batch?.status || ""}). Vui lòng mở khóa/hủy đợt xét chọn trước khi mở lại kết quả xác minh.`
        );
      }
    }

    // Reset ranking eligibility & set to ADMIN_REVISION_REQUIRED
    report.handoverStatus = "ADMIN_REVISION_REQUIRED";
    report.eligibilityForRanking = false;
    report.verificationStatus = "REVISION_REQUIRED";
    report.adminRevisionReason = `[MỞ LẠI KẾT QUẢ] ${trimmedReason}`;
    report.adminRevisionRequestedAt = new Date();
    report.revision = (report.revision || 1) + 1;
    await report.save();

    const existingApp = await ScholarshipApplication.findById(report.applicationId)
      .select("screeningResult")
      .lean();
    await ScholarshipApplication.updateOne(
      { _id: report.applicationId, status: { $nin: ["APPROVED", "REJECTED", "WITHDRAWN"] } },
      {
        $set: {
          status: "SUBMITTED",
          "dossierVerification.status": "PENDING_REVIEW",
          "dossierVerification.note": `Admin mở lại kết quả để điều chỉnh: ${trimmedReason}`,
          ...(existingApp?.screeningResult ? { "screeningResult.scoreStatus": "UNSCORED" } : {}),
        },
      }
    );

    // Update batch item if present
    await VerificationBatchItem.findOneAndUpdate(
      { reportId: report._id, itemReviewStatus: "ACCEPTED" },
      {
        $set: {
          itemReviewStatus: "REVISION_REQUIRED",
          revisionReason: trimmedReason,
          revisionRequestedAt: new Date(),
        },
      }
    );

    await audit({
      actorUserId: adminUserId,
      actorType: "ADMIN",
      action: "VERIFICATION_RESULT_REOPENED",
      targetType: "VerificationReport",
      targetId: report._id,
      afterState: {
        handoverStatus: "ADMIN_REVISION_REQUIRED",
        eligibilityForRanking: false,
        reason: trimmedReason,
      },
      notes: trimmedReason,
    });

    return {
      success: true,
      reportId: report._id,
      handoverStatus: report.handoverStatus,
      eligibilityForRanking: report.eligibilityForRanking,
    };
  }

  /**
   * GET /api/admin/campaigns/:campaignId/verification-readiness
   * Verification readiness audit for Transition to Prompt 05
   */
  async getVerificationReadiness(campaignId) {
    const campaign = await ScholarshipCampaign.findById(campaignId).lean();
    if (!campaign) throw NOT_FOUND("Chiến dịch học bổng không tồn tại");

    const activeApps = await ScholarshipApplication.find({
      campaignId,
      status: { $nin: ["DRAFT", "WITHDRAWN"] },
    })
      .select("_id")
      .lean();
    const totalApplications = activeApps.length;

    const assignments = await VerificationAssignment.find({ campaignId, isCurrent: true, isDeleted: false }).lean();
    const reports = await VerificationReport.find({ campaignId, isCurrent: true, isDeleted: false })
      .populate("applicationId", "studentId applicationCode applicantInfo schoolInfo status")
      .populate("organizationId", "name code")
      .lean();

    const batches = await VerificationBatch.find({ campaignId, isDeleted: false }).lean();

    const orgIds = [...new Set(assignments.map((a) => String(a.organizationId)))];
    const coveredAppIds = new Set([
      ...assignments.map((a) => String(a.applicationId)),
      ...reports
        .filter((r) => ["SUBMITTED_TO_ADMIN", "ADMIN_ACCEPTED", "ADMIN_REVISION_REQUIRED"].includes(r.handoverStatus))
        .map((r) => String(r.applicationId?._id || r.applicationId)),
    ]);
    const unassignedCount = activeApps.filter((a) => !coveredAppIds.has(String(a._id))).length;

    const pendingAdminReview = reports.filter((r) => r.handoverStatus === "SUBMITTED_TO_ADMIN");
    const adminRevisionRequired = reports.filter((r) => r.handoverStatus === "ADMIN_REVISION_REQUIRED");
    const unsubmittedReports = reports.filter((r) => r.handoverStatus === "NOT_SUBMITTED" || r.handoverStatus === "LOCKED_IN_BATCH");
    const acceptedReports = reports.filter((r) => r.handoverStatus === "ADMIN_ACCEPTED");
    const eligibleForRanking = reports.filter((r) => r.eligibilityForRanking);

    // Readiness checklist
    const checklist = [
      {
        criterion: "ĐỐI_SOÁT_HỒ_SƠ",
        label: "Toàn bộ hồ sơ nộp hợp lệ đã được phân công hoặc ghi nhận",
        passed: unassignedCount === 0,
        detail: unassignedCount === 0 ? "100% hồ sơ đã phân công" : `Còn ${unassignedCount} hồ sơ chưa phân công`,
      },
      {
        criterion: "ĐƠN_VỊ_BÀN_GIAO",
        label: "Các đơn vị xác minh đã bàn giao đầy đủ danh sách kết quả",
        passed: unsubmittedReports.length === 0,
        detail: unsubmittedReports.length === 0 ? "Tất cả đơn vị đã gửi kết quả" : `Còn ${unsubmittedReports.length} hồ sơ chưa được đơn vị nộp`,
      },
      {
        criterion: "ADMIN_KIỂM_TRA",
        label: "Admin đã kiểm tra toàn bộ hồ sơ được bàn giao",
        passed: pendingAdminReview.length === 0,
        detail: pendingAdminReview.length === 0 ? "Không còn hồ sơ chờ Admin duyệt" : `Còn ${pendingAdminReview.length} hồ sơ chờ Admin duyệt`,
      },
      {
        criterion: "YÊU_CẦU_ĐIỀU_CHỈNH",
        label: "Không còn hồ sơ tồn đọng yêu cầu điều chỉnh chưa giải quyết",
        passed: adminRevisionRequired.length === 0,
        detail: adminRevisionRequired.length === 0 ? "Không có yêu cầu điều chỉnh tồn đọng" : `Còn ${adminRevisionRequired.length} hồ sơ đang yêu cầu điều chỉnh`,
      },
      {
        criterion: "ỨNG_VIÊN_XÉT_CHỌN",
        label: "Có ít nhất 1 hồ sơ đủ điều kiện sẵn sàng cho Hội đồng xét duyệt",
        passed: eligibleForRanking.length > 0,
        detail: `Có ${eligibleForRanking.length} ứng viên đủ điều kiện xét chọn`,
      },
    ];

    const isReadyForPrompt05 = checklist.every((c) => c.passed);

    // Official data contract for Prompt 05
    const candidatesForRanking = eligibleForRanking.map((r) => ({
      campaignId: r.campaignId,
      applicationId: r.applicationId?._id,
      applicationCode: r.applicationId?.applicationCode,
      studentId: r.applicationId?.studentId,
      studentName: r.verifiedProfile?.fullName || r.applicationId?.applicantInfo?.fullName,
      schoolName: r.verifiedSchoolInfo?.schoolName || r.applicationId?.schoolInfo?.schoolName,
      provinceName: r.verifiedProfile?.residenceProvinceName || r.applicationId?.applicantInfo?.residenceProvinceName,
      wardName: r.verifiedProfile?.residenceWardName || r.applicationId?.applicantInfo?.residenceWardName,
      organizationId: r.organizationId?._id,
      organizationName: r.organizationId?.name,
      currentAssignmentId: r.assignmentId,
      acceptedRevisionId: r.adminAcceptedRevisionId || r.currentApprovedRevisionId,
      acceptedConclusion: r.adminAcceptedConclusion || r.approvedConclusion,
      acceptedPriorityScore: r.adminAcceptedPriorityScore !== undefined ? r.adminAcceptedPriorityScore : r.approvedPriorityScore,
      acceptedScoreBreakdown: r.priorityAssessment?.scoreBreakdown || [],
      criteriaVersion: r.approvedCriteriaVersion || 0,
      acceptedAt: r.adminAcceptedAt || r.approvedAt,
      eligibilityForRanking: true,
    }));

    return {
      campaign: {
        id: campaign._id,
        title: campaign.title,
        timelineMode: campaign.timelineMode,
      },
      summary: {
        totalApplications,
        totalAssigned: assignments.length,
        totalUnits: orgIds.length,
        acceptedCount: acceptedReports.length,
        eligibleForRankingCount: eligibleForRanking.length,
      },
      checklist,
      isReadyForSelection: isReadyForPrompt05,
      isReadyForPrompt05,
      candidatesForRanking,
    };
  }
}

module.exports = new VerificationBatchService();
