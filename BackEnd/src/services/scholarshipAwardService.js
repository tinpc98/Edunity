const mongoose = require("mongoose");
const crypto = require("crypto");
const {
  ScholarshipCampaign,
  ScholarshipApplication,
  Scholarship,
  ScholarshipUsage,
  ScholarshipAwardBatch,
  ScholarshipAwardBatchItem,
  CampaignTransparencyReport,
  VerificationReport,
  VerificationReportRevision,
  VerificationAssignment,
  VerificationBatch,
  VerificationBatchItem,
  VerificationOrganization,
  Notification,
  AuditLog,
  User,
} = require("../models");
const { AppError, FORBIDDEN, NOT_FOUND } = require("../utils/errors");
const { validationError } = require("../utils/http");
const { toNum, toDec } = require("../utils/money");
const { computeSnapshotHash } = require("../utils/snapshotHash");

const assertLegacyAwardCampaign = async (campaignId) => {
  const campaign = await ScholarshipCampaign.findById(campaignId).select("verificationWorkflow").lean();
  if (!campaign) throw NOT_FOUND("Chiến dịch học bổng không tồn tại");
  if (campaign.verificationWorkflow !== "LEGACY_DIRECT") {
    throw new AppError("Chiến dịch nhà trường đề cử chưa mở chức năng chốt và cấp học bổng.",
      "NOMINATION_AWARD_WORKFLOW_DISABLED", 409);
  }
};

const assertLegacyAwardBatch = async (batchId) => {
  const batch = await ScholarshipAwardBatch.findById(batchId).select("campaignId isDeleted").lean();
  if (!batch || batch.isDeleted) throw NOT_FOUND("Đợt xét chọn không tồn tại");
  await assertLegacyAwardCampaign(batch.campaignId);
};

const SELECTION_ADJUSTMENT_REASONS = [
  { code: "RECEIVED_RECENT_SCHOLARSHIP", label: "Đã nhận học bổng ở chiến dịch gần đây" },
  { code: "VOLUNTARY_YIELD", label: "Học sinh tự nguyện nhường suất" },
  { code: "OTHER_SUPPORT", label: "Đã được hỗ trợ từ nguồn khác" },
  { code: "WITHDREW", label: "Học sinh xin rút" },
  { code: "NEED_RECHECK", label: "Cần kiểm tra lại thông tin" },
  { code: "OTHER", label: "Lý do khác" },
];

const SELECTION_ADJUSTMENT_REASON_MAP = Object.fromEntries(
  SELECTION_ADJUSTMENT_REASONS.map((item) => [item.code, item.label])
);

const SELECTION_AUDIT_ACTIONS = {
  MOVE_TO_WAITLIST: "SCHOLARSHIP_SELECTION_MOVED_TO_WAITLIST",
  EXCLUDE_THIS_ROUND: "SCHOLARSHIP_SELECTION_EXCLUDED",
  PROMOTE_FROM_WAITLIST: "SCHOLARSHIP_SELECTION_WAITLIST_PROMOTED",
  RESTORE_TO_SELECTED: "SCHOLARSHIP_SELECTION_RESTORED",
};

const SELECTION_TARGET_BY_ACTION = {
  MOVE_TO_WAITLIST: "WAITLISTED",
  EXCLUDE_THIS_ROUND: "ELIGIBLE_NOT_SELECTED",
  PROMOTE_FROM_WAITLIST: "SELECTED",
  RESTORE_TO_SELECTED: "SELECTED",
};

const EMPTY_SCHOLARSHIP_HISTORY = {
  totalReceivedCount: 0,
  totalReceivedAmount: 0,
  latestReceivedAt: null,
  latestCampaignTitle: null,
  totalRemainingBalance: 0,
  records: [],
};

const PICKABLE_RECOMMENDATION_SORT = (candidates, excludeApplicationId = null) => {
  const pool = candidates.filter(
    (c) =>
      c.selectionStatus === "WAITLISTED" &&
      (!excludeApplicationId || String(c.applicationId) !== String(excludeApplicationId))
  );
  if (pool.length === 0) return null;
  const preferred = pool.find((c) => c.adjustment?.action !== "MOVE_TO_WAITLIST") || pool[0];
  return {
    applicationId: preferred.applicationId,
    applicationCode: preferred.applicationCode,
    studentId: preferred.studentId,
    studentFullName: preferred.studentFullName,
    rank: preferred.rank,
    primaryScore: preferred.primaryScore,
    schoolName: preferred.schoolName,
    gradeLevel: preferred.gradeLevel,
    provinceName: preferred.provinceName,
    wardName: preferred.wardName,
    organizationName: preferred.organizationName,
    scholarshipHistory: preferred.scholarshipHistory,
  };
};

async function audit({
  actorUserId,
  actorType = "ADMIN",
  action,
  targetType,
  targetId,
  beforeState = null,
  afterState = null,
  notes = null,
  session = null,
}) {
  const data = {
    actorAdminId: actorUserId,
    actorType,
    action,
    targetType,
    targetId,
    beforeState,
    afterState,
    notes,
  };
  if (session) {
    return AuditLog.create([data], { session });
  }
  return AuditLog.create(data);
}

const {
  calculateCampaignBudget,
  getCampaignPendingDonationRefunds,
  isCampaignFundingEnded,
} = require("./campaignBudgetService");

const isAccountEligibleForFinalAward = (app, campaign) =>
  Boolean(app && (campaign.verificationWorkflow === "LEGACY_DIRECT" ||
    (app.nomination?.organizationId && app.nomination.accountLinkStatus === "VERIFIED")));

const buildNominationAwardState = async (campaign, { session = null, existingBatch = null } = {}) => {
  if (campaign.verificationWorkflow !== "ORGANIZATION_BASED") {
    throw new AppError("Chiến dịch này không dùng quy trình trường đề cử.", "CAMPAIGN_NOMINATION_WORKFLOW_REQUIRED", 409);
  }
  const now = new Date();
  const blockers = [];
  const addBlocker = (code, message, organizationId = null, studentName = null) =>
    blockers.push({ code, message, organizationId: organizationId ? String(organizationId) : null, studentName });
  const pendingRefunds = await getCampaignPendingDonationRefunds(campaign._id, session);
  const budget = calculateCampaignBudget(campaign, pendingRefunds);
  // maxSlotsByAvailableFund excludes the current batch reservation after lock.
  const officialSlots = budget.effectiveOfficialSlots;
  const ownReservedAmount = existingBatch && ["LOCKED", "READY_FOR_DISBURSEMENT", "PROCESSING", "COMPLETED"].includes(existingBatch.status)
    ? toNum(existingBatch.totalAllocatedAmount)
    : 0;
  const validationAvailableFund = budget.availableFund + ownReservedAmount;
  const submissionDeadline = campaign.organizationSubmissionDeadlineAt || campaign.applicationEnd || null;
  if (!isCampaignFundingEnded(campaign, now)) addBlocker("FUNDING_NOT_ENDED", "Chưa kết thúc gây quỹ.");
  if (!submissionDeadline || new Date(submissionDeadline) >= now) {
    addBlocker("NOMINATION_WINDOW_OPEN", "Chưa kết thúc thời hạn nhận danh sách đề cử.");
  }
  if (!campaign.fundingReconciledAt) addBlocker("FUNDING_NOT_RECONCILED", "Chưa đối soát ngân sách chiến dịch.");
  if (!(budget.awardAmountPerStudent > 0)) addBlocker("INVALID_AWARD_AMOUNT", "Giá trị mỗi suất học bổng không hợp lệ.");

  const quotaRows = campaign.nominationQuotas || [];
  const totalQuota = quotaRows.reduce((sum, row) => sum + Number(row.quota || 0), 0);
  if (totalQuota > officialSlots) addBlocker("QUOTAS_EXCEED_BUDGET", "Tổng hạn mức trường vượt số suất được ngân sách bảo đảm.");

  const submittedBatches = await VerificationBatch.find({
    campaignId: campaign._id,
    isDeleted: { $ne: true },
    "confirmationDocument.storageKey": { $exists: true },
    status: { $nin: ["DRAFT", "CANCELLED"] },
  }).sort({ version: -1, createdAt: -1 }).session(session).lean();
  const latestBatchByOrg = new Map();
  for (const batch of submittedBatches) {
    const key = String(batch.organizationId);
    if (!latestBatchByOrg.has(key)) latestBatchByOrg.set(key, batch);
  }
  const organizationIds = [...new Set([
    ...quotaRows.filter((row) => row.quota > 0 || row.reclaimedSlots > 0).map((row) => String(row.organizationId)),
    ...latestBatchByOrg.keys(),
  ])];
  if (!organizationIds.length) addBlocker("NO_ASSIGNED_SCHOOLS", "Chiến dịch chưa có trường được phân bổ hoặc hoàn tất hạn mức.");
  const organizations = await VerificationOrganization.find({ _id: { $in: organizationIds } })
    .select("name")
    .session(session)
    .lean();
  const organizationById = new Map(organizations.map((organization) => [String(organization._id), organization]));
  const allApplications = organizationIds.length
    ? await ScholarshipApplication.find({
      campaignId: campaign._id,
      verificationWorkflow: "ORGANIZATION_BASED",
      "nomination.organizationId": { $in: organizationIds },
      status: { $nin: ["WITHDRAWN", "REJECTED"] },
    }).session(session).lean()
    : [];
  const appIds = allApplications.map((app) => app._id);
  const reports = appIds.length
    ? await VerificationReport.find({ applicationId: { $in: appIds }, isCurrent: true, isDeleted: false })
      .session(session).lean()
    : [];
  const reportByApp = new Map(reports.map((report) => [String(report.applicationId), report]));
  const batchIds = [...latestBatchByOrg.values()].map((batch) => batch._id);
  const nominationItems = batchIds.length
    ? await VerificationBatchItem.find({ batchId: { $in: batchIds }, isDeleted: { $ne: true } }).session(session).lean()
    : [];
  const itemsByBatch = new Map();
  for (const item of nominationItems) {
    const key = String(item.batchId);
    if (!itemsByBatch.has(key)) itemsByBatch.set(key, []);
    itemsByBatch.get(key).push(item);
  }
  const userIds = [...new Set(allApplications.map((app) => String(app.studentId)).filter(Boolean))];
  const users = userIds.length
    ? await User.find({ _id: { $in: userIds } }).select("role status isDeleted").session(session).lean()
    : [];
  const userById = new Map(users.map((user) => [String(user._id), user]));
  const scholarships = userIds.length
    ? await Scholarship.find({ campaignId: campaign._id, studentId: { $in: userIds }, status: { $ne: "REVOKED" } })
      .select("applicationId studentId code status")
      .session(session)
      .lean()
    : [];
  const scholarshipByApp = new Map(scholarships.map((scholarship) => [String(scholarship.applicationId), scholarship]));
  const scholarshipByStudent = new Map(scholarships.map((scholarship) => [String(scholarship.studentId), scholarship]));
  const allowedExistingAwardItems = existingBatch
    ? await ScholarshipAwardBatchItem.find({ batchId: existingBatch._id, selectionStatus: "SELECTED" })
      .select("applicationId studentId scholarshipId scholarshipCode")
      .session(session)
      .lean()
    : [];
  const allowedExistingAwardByApp = new Map(allowedExistingAwardItems.map((item) => [String(item.applicationId), item]));
  const applicationById = new Map(allApplications.map((app) => [String(app._id), app]));
  const seenStudents = new Map();
  const candidates = [];
  const schools = [];

  for (const organizationId of organizationIds) {
    const organization = organizationById.get(organizationId);
    const quotaRow = quotaRows.find((row) => String(row.organizationId) === organizationId);
    const quota = Number(quotaRow?.quota || 0);
    const schoolApps = allApplications.filter((app) => String(app.nomination?.organizationId) === organizationId);
    const latestBatch = latestBatchByOrg.get(organizationId);
    const schoolName = organization?.name || "Đơn vị đề cử";
    let complete = false;

    if (!latestBatch) {
      if (quota > 0 || schoolApps.length > 0) {
        addBlocker("SCHOOL_NOT_COMPLETE", `${schoolName}: chưa gửi và được Admin chấp nhận danh sách hoặc chưa được thu hồi đủ hạn mức.`, organizationId);
      } else if ((quotaRow?.reclaimedSlots || 0) > 0) {
        complete = true;
      } else {
        addBlocker("SCHOOL_NOT_COMPLETE", `${schoolName}: chưa hoàn tất danh sách hoặc thu hồi hạn mức.`, organizationId);
      }
    } else if (latestBatch.status !== "ACCEPTED") {
      const message = latestBatch.status === "REVISION_REQUIRED"
        ? `${schoolName}: còn yêu cầu chỉnh sửa chưa được giải quyết.`
        : `${schoolName}: danh sách chưa được Admin chấp nhận.`;
      addBlocker("SCHOOL_REVIEW_PENDING", message, organizationId);
    } else {
      const batchItems = itemsByBatch.get(String(latestBatch._id)) || [];
      if (batchItems.some((item) => item.itemReviewStatus !== "ACCEPTED") ||
          batchItems.length !== Number(latestBatch.nominationSubmission?.nomineeCount || 0) ||
          schoolApps.length !== batchItems.length) {
        addBlocker("SCHOOL_ACCEPTANCE_INCOMPLETE", `${schoolName}: số hồ sơ được chấp nhận không khớp danh sách đã gửi.`, organizationId);
      } else if (schoolApps.length > quota) {
        addBlocker("SCHOOL_QUOTA_EXCEEDED", `${schoolName}: số hồ sơ vượt hạn mức ${quota}.`, organizationId);
      } else {
        complete = true;
        const appByIdForSchool = new Map(schoolApps.map((app) => [String(app._id), app]));
        for (const item of batchItems) {
          const app = appByIdForSchool.get(String(item.applicationId)) || applicationById.get(String(item.applicationId));
          const report = reportByApp.get(String(item.applicationId));
          const studentName = app?.applicantInfo?.fullName || "Học sinh";
          if (!app || String(app.nomination?.organizationId) !== organizationId ||
              app.verificationWorkflow !== "ORGANIZATION_BASED" ||
              !["DOSSIER_VERIFIED", "APPROVED"].includes(app.status) ||
              report?.handoverStatus !== "ADMIN_ACCEPTED") {
            complete = false;
            addBlocker("NOMINATION_NOT_ACCEPTED", `${schoolName}: hồ sơ ${studentName} chưa được Admin chấp nhận.`, organizationId, studentName);
            continue;
          }
          const user = userById.get(String(app.studentId));
          const candidateIssues = [];
          if (!isAccountEligibleForFinalAward(app, campaign) || !user || user.role !== "STUDENT" ||
              user.status !== "ACTIVE" || user.isDeleted) {
            complete = false;
            candidateIssues.push("Tài khoản học sinh chưa xác minh quyền sở hữu hoặc chưa kích hoạt");
            addBlocker("STUDENT_ACCOUNT_UNVERIFIED", `${schoolName}: tài khoản ${studentName} chưa xác minh hoặc chưa kích hoạt.`, organizationId, studentName);
          }
          const existingScholarship = scholarshipByApp.get(String(app._id)) || scholarshipByStudent.get(String(app.studentId));
          const existingItem = allowedExistingAwardByApp.get(String(app._id));
          if (existingScholarship && (!existingItem || String(existingItem.scholarshipId) !== String(existingScholarship._id))) {
            complete = false;
            candidateIssues.push("Học sinh đã có học bổng trong chiến dịch");
            addBlocker("STUDENT_ALREADY_AWARDED", `${schoolName}: ${studentName} đã có học bổng trong chiến dịch.`, organizationId, studentName);
          }
          const studentId = String(app.studentId);
          const firstAppId = seenStudents.get(studentId);
          if (firstAppId && firstAppId !== String(app._id)) {
            complete = false;
            candidateIssues.push("Học sinh bị trùng giữa các danh sách đề cử");
            addBlocker("DUPLICATE_STUDENT", `${studentName}: học sinh bị trùng giữa các danh sách đề cử.`, organizationId, studentName);
          } else {
            seenStudents.set(studentId, String(app._id));
          }
          candidates.push({
            applicationId: app._id,
            studentId: app.studentId,
            applicationCode: app.applicationCode,
            fullName: studentName,
            schoolName: app.schoolInfo?.schoolName || schoolName,
            organizationId,
            organizationName: schoolName,
            gradeLevel: app.schoolInfo?.gradeLevel || null,
            className: app.schoolInfo?.className || null,
            accountLinkStatus: app.nomination?.accountLinkStatus || null,
            eligibleForAward: candidateIssues.length === 0,
            ineligibleReason: candidateIssues.length ? candidateIssues.join("; ") : null,
            reportId: item.reportId,
            acceptedRevisionId: item.approvedRevisionId || null,
            awardAmount: budget.awardAmountPerStudent,
            scholarshipCode: existingScholarship?.code || existingItem?.scholarshipCode || null,
            scholarshipStatus: existingScholarship?.status || null,
          });
        }
      }
    }

    schools.push({
      organizationId,
      organizationName: schoolName,
      quota,
      nominatedCount: schoolApps.length,
      acceptedCount: (itemsByBatch.get(String(latestBatch?._id)) || []).filter((item) => item.itemReviewStatus === "ACCEPTED").length,
      status: latestBatch?.status || (complete ? "ACCEPTED" : "NOT_STARTED"),
      complete,
      returnedSlots: Number(latestBatch?.nominationSubmission?.releasedSlots || 0),
      reclaimedSlots: Number(quotaRow?.reclaimedSlots || 0),
    });
  }

  candidates.sort((a, b) => a.organizationName.localeCompare(b.organizationName) ||
    String(a.applicationCode || "").localeCompare(String(b.applicationCode || "")));
  if (officialSlots <= 0 && candidates.length > 0) {
    addBlocker("NO_FUNDED_SLOTS", "Ngân sách thực nhận chưa bảo đảm suất học bổng nào.");
  }
  const totalAllocatedAmount = candidates.length * budget.awardAmountPerStudent;
  if (candidates.length > officialSlots) addBlocker("STUDENTS_EXCEED_FUNDED_SLOTS", "Số học sinh được chấp nhận vượt số suất có ngân sách bảo đảm.");
  if (totalAllocatedAmount > validationAvailableFund) addBlocker("BUDGET_CHANGED", "Ngân sách khả dụng không còn đủ cho danh sách được chấp nhận.");
  const completedSchools = schools.filter((school) => school.complete).length;
  const candidateAppIdSet = new Set(candidates.map((c) => String(c.applicationId)));
  const ineligibleDossiers = [
    ...candidates
      .filter((c) => c.eligibleForAward === false)
      .map((c) => ({
        applicationId: c.applicationId,
        applicationCode: c.applicationCode,
        fullName: c.fullName,
        organizationId: c.organizationId,
        organizationName: c.organizationName,
        gradeLevel: c.gradeLevel,
        className: c.className,
        reason: c.ineligibleReason || "Chưa đủ điều kiện cấp học bổng",
      })),
    ...allApplications
      .filter((app) => !candidateAppIdSet.has(String(app._id)))
      .map((app) => {
        const orgId = String(app.nomination?.organizationId || "");
        const orgName = organizationById.get(orgId)?.name || app.schoolInfo?.schoolName || "Đơn vị đề cử";
        const rep = reportByApp.get(String(app._id));
        const reason =
          rep?.handoverStatus === "ADMIN_REVISION_REQUIRED"
            ? "Hồ sơ đang chờ nhà trường chỉnh sửa theo yêu cầu của Admin"
            : app.status === "DRAFT"
              ? "Nhà trường chưa gửi danh sách đề cử chính thức"
              : "Hồ sơ chưa được Admin nghiệm thu";
        return {
          applicationId: app._id,
          applicationCode: app.applicationCode || null,
          fullName: app.applicantInfo?.fullName || "Học sinh",
          organizationId: orgId,
          organizationName: orgName,
          gradeLevel: app.schoolInfo?.gradeLevel || null,
          className: app.schoolInfo?.className || null,
          reason,
        };
      }),
  ];
  return {
    campaignId: campaign._id,
    totalSchools: schools.length,
    completedSchools,
    totalStudents: candidates.length,
    awardAmountPerStudent: budget.awardAmountPerStudent,
    totalAllocatedAmount,
    netEligibleFund: budget.netEligibleFund,
    allocatedAmount: budget.allocatedAmount,
    usedAmount: budget.usedAmount,
    availableFund: budget.availableFund,
    validationAvailableFund,
    officialSlots,
    totalQuota,
    remainingSlots: Math.max(0, officialSlots - totalQuota),
    validityDays: campaign.entitlementValidityDays || 180,
    fundingEnded: isCampaignFundingEnded(campaign, now),
    nominationDeadline: submissionDeadline,
    conditions: blockers,
    ready: blockers.length === 0,
    schools,
    candidates,
    ineligibleDossiers,
  };
};

class ScholarshipAwardService {
  /**
   * Helper: Calculate real net eligible fund and available fund for campaign
   */
  calculateCampaignFundOverview(campaign, overrides = {}) {
    const budget = calculateCampaignBudget(campaign, overrides);
    return {
      funded: budget.fundedAmount,
      refunded: budget.refundedAmount,
      approvedPendingRefund: budget.approvedPendingRefund,
      allocated: budget.allocatedAmount,
      used: budget.usedAmount,
      activeScholarshipBalance: budget.activeScholarshipBalance,
      target: budget.targetBudget,
      awardAmountPerStudent: budget.awardAmountPerStudent,
      netEligibleFund: budget.netEligibleFund,
      availableFund: budget.availableFund,
      unconsumedNetFund: budget.unconsumedNetFund,
      maxSlotsByBudget: budget.maxSlotsByAvailableFund,
      totalSlotsByNetFund: budget.computedSlotsByNetFund,
      policyCappedSlots: budget.policyCappedSlots,
      effectiveOfficialSlots: budget.effectiveOfficialSlots,
      expectedSlots: budget.expectedSlots,
      allowSlotExpansion: budget.allowSlotExpansion,
      officialSlotCount: budget.officialSlotCount,
      fundingReconciledAt: campaign.fundingReconciledAt ?? null,
    };
  }

  async getNominationAwardReadiness(campaignId) {
    const campaign = await ScholarshipCampaign.findById(campaignId).lean();
    if (!campaign) throw NOT_FOUND("Chiến dịch học bổng không tồn tại");
    if (campaign.verificationWorkflow === "LEGACY_DIRECT") {
      throw new AppError("Chiến dịch này không dùng quy trình trường đề cử.", "CAMPAIGN_NOMINATION_WORKFLOW_REQUIRED", 409);
    }
    const batch = await ScholarshipAwardBatch.findOne({
      campaignId: campaign._id,
      awardWorkflow: "CAMPAIGN_NOMINATION",
      isDeleted: false,
    }).sort({ createdAt: -1 }).lean();
    const state = await buildNominationAwardState(campaign, { existingBatch: batch });
    const locked = ["LOCKED", "READY_FOR_DISBURSEMENT", "PROCESSING"].includes(batch?.status);
    return {
      ...state,
      batch: batch ? {
        id: batch._id,
        batchCode: batch.batchCode,
        version: batch.version,
        status: batch.status,
        selectedCount: batch.selectedCount,
        totalAllocatedAmount: toNum(batch.totalAllocatedAmount),
        lockedAt: batch.lockedAt,
        disbursedAt: batch.disbursedAt,
        disbursementSummary: batch.disbursementSummary,
      } : null,
      canLock: state.ready && !locked && batch?.status !== "COMPLETED",
      canGrant: Boolean(locked && state.ready),
      canUnlock: Boolean(locked && batch.status !== "PROCESSING"),
      completed: batch?.status === "COMPLETED",
    };
  }

  async createAndLockNominationAwardBatch(adminUserId, campaignId) {
    if (!mongoose.isValidObjectId(campaignId)) throw NOT_FOUND("Chiến dịch học bổng không tồn tại");
    const session = await mongoose.startSession();
    let result;
    try {
      await session.withTransaction(async () => {
        const campaign = await ScholarshipCampaign.findOneAndUpdate({
          _id: campaignId,
          verificationWorkflow: "ORGANIZATION_BASED",
          activeAwardBatchId: null,
          awardStatus: { $nin: ["BATCH_LOCKED", "DISBURSED", "PARTIALLY_DISBURSED"] },
          isDeleted: { $ne: true },
        }, { $inc: { __v: 1 } }, { session, returnDocument: "after" });
        if (!campaign) {
          const existing = await ScholarshipAwardBatch.findOne({
            campaignId,
            awardWorkflow: "CAMPAIGN_NOMINATION",
            status: { $in: ["LOCKED", "READY_FOR_DISBURSEMENT", "PROCESSING", "COMPLETED"] },
            isDeleted: false,
          }).session(session);
          if (existing) {
            result = existing;
            return;
          }
          const fresh = await ScholarshipCampaign.findById(campaignId).session(session);
          if (!fresh) throw NOT_FOUND("Chiến dịch học bổng không tồn tại");
          if (fresh.verificationWorkflow === "LEGACY_DIRECT") {
            throw new AppError("Chiến dịch này không dùng quy trình trường đề cử.", "CAMPAIGN_NOMINATION_WORKFLOW_REQUIRED", 409);
          }
          throw new AppError("Chiến dịch hoặc ngân sách vừa bị khóa bởi thao tác khác.", "CONCURRENT_BATCH_LOCK_CONFLICT", 409);
        }

        let batch = await ScholarshipAwardBatch.findOne({
          campaignId: campaign._id,
          awardWorkflow: "CAMPAIGN_NOMINATION",
          isDeleted: false,
        }).session(session);
        if (batch && ["LOCKED", "READY_FOR_DISBURSEMENT", "PROCESSING", "COMPLETED"].includes(batch.status)) {
          result = batch;
          return;
        }

        const state = await buildNominationAwardState(campaign, { session, existingBatch: batch });
        if (!state.ready) {
          throw Object.assign(
            new AppError("Chưa đủ điều kiện để chốt danh sách học bổng toàn chiến dịch.", "NOMINATION_AWARD_NOT_READY", 409),
            { details: { blockers: state.conditions, schools: state.schools } }
          );
        }
        const totalAllocatedAmount = state.totalAllocatedAmount;
        const budget = calculateCampaignBudget(campaign, await getCampaignPendingDonationRefunds(campaign._id, session));
        if (totalAllocatedAmount > budget.availableFund) {
          throw new AppError("Ngân sách khả dụng vừa thay đổi và không còn đủ cho danh sách.", "INSUFFICIENT_CAMPAIGN_FUND", 409);
        }

        const snapshotItems = state.candidates.map((candidate) => ({
          applicationId: candidate.applicationId,
          studentId: candidate.studentId,
          organizationId: candidate.organizationId,
          applicationCode: candidate.applicationCode,
          awardAmount: candidate.awardAmount,
        }));
        const snapshotHash = computeSnapshotHash(snapshotItems);
        const timestampSuffix = crypto.randomBytes(4).toString("hex").toUpperCase();
        const nextVersion = batch ? batch.version + 1 : 1;
        const batchCode = batch?.batchCode || `SAB-${String(campaign._id).slice(-4).toUpperCase()}-NOM-${timestampSuffix}`;

        if (batch) {
          await ScholarshipAwardBatchItem.deleteMany({ batchId: batch._id }, { session });
          batch.batchName = "Danh sách đề cử toàn chiến dịch";
          batch.version = nextVersion;
          batch.candidateCount = state.candidates.length;
          batch.selectedCount = state.candidates.length;
          batch.waitlistCount = 0;
          batch.eligibleNotSelectedCount = 0;
          batch.awardAmountPerStudent = toDec(budget.awardAmountPerStudent);
          batch.totalAllocatedAmount = toDec(totalAllocatedAmount);
          batch.status = "LOCKED";
          batch.snapshotHash = snapshotHash;
          batch.rankingSnapshot = snapshotItems;
          batch.idempotencyKey = `NOMINATION-AWARD-${campaign._id}`;
          batch.lockedAt = new Date();
          batch.lockedBy = adminUserId;
          batch.disbursedAt = null;
          batch.disbursedBy = null;
          batch.disbursementSummary = { totalTarget: 0, successCount: 0, failedCount: 0, totalDisbursedAmount: toDec(0), completedAt: null };
          batch.updatedBy = adminUserId;
          batch.disbursementLease = { leaseOwnerId: null, fencingToken: 0, heartbeatAt: null, leaseExpiresAt: null };
          await batch.save({ session });
        } else {
          [batch] = await ScholarshipAwardBatch.create([{
            campaignId: campaign._id,
            awardWorkflow: "CAMPAIGN_NOMINATION",
            batchCode,
            batchName: "Danh sách đề cử toàn chiến dịch",
            version: nextVersion,
            candidateCount: state.candidates.length,
            selectedCount: state.candidates.length,
            waitlistCount: 0,
            eligibleNotSelectedCount: 0,
            awardAmountPerStudent: toDec(budget.awardAmountPerStudent),
            totalAllocatedAmount: toDec(totalAllocatedAmount),
            status: "LOCKED",
            snapshotHash,
            rankingSnapshot: snapshotItems,
            idempotencyKey: `NOMINATION-AWARD-${campaign._id}`,
            lockedAt: new Date(),
            lockedBy: adminUserId,
            createdBy: adminUserId,
          }], { session });
        }

        const itemDocs = state.candidates.map((candidate, index) => ({
          batchId: batch._id,
          campaignId: campaign._id,
          applicationId: candidate.applicationId,
          studentId: candidate.studentId,
          sourceOrganizationId: candidate.organizationId,
          reportId: candidate.reportId,
          acceptedRevisionId: candidate.acceptedRevisionId,
          priorityScore: 0,
          scoreBreakdown: [],
          rank: index + 1,
          selectionStatus: "SELECTED",
          selectionSource: "SYSTEM_RECOMMENDED",
          awardAmount: toDec(candidate.awardAmount),
          disbursementStatus: "PENDING",
          snapshot: {
            applicationCode: candidate.applicationCode,
            studentName: candidate.fullName,
            schoolName: candidate.schoolName,
            organizationName: candidate.organizationName,
          },
        }));
        if (itemDocs.length) await ScholarshipAwardBatchItem.insertMany(itemDocs, { session });

        campaign.allocatedAmount = toDec(toNum(campaign.allocatedAmount || 0) + totalAllocatedAmount);
        campaign.activeAwardBatchId = batch._id;
        campaign.awardStatus = "BATCH_LOCKED";
        campaign.updatedBy = adminUserId;
        await campaign.save({ session });
        await audit({
          actorUserId: adminUserId,
          action: "SCHOLARSHIP_NOMINATION_AWARD_BATCH_LOCKED",
          targetType: "ScholarshipAwardBatch",
          targetId: batch._id,
          beforeState: { totalAllocatedAmount: budget.allocatedAmount, status: "DRAFT" },
          afterState: { status: "LOCKED", selectedCount: state.candidates.length, totalAllocatedAmount, snapshotHash },
          notes: "Chốt danh sách đề cử toàn chiến dịch",
          session,
        });
        result = batch;
      });
    } finally {
      await session.endSession();
    }
    return result;
  }

  async executeNominationAwardBatch(adminUserId, batchId) {
    const session = await mongoose.startSession();
    let result;
    try {
      await session.withTransaction(async () => {
        result = null;
        const batch = await ScholarshipAwardBatch.findOne({
          _id: batchId,
          awardWorkflow: "CAMPAIGN_NOMINATION",
          isDeleted: false,
        }).session(session);
        if (!batch) throw NOT_FOUND("Đợt cấp học bổng không tồn tại");
        if (batch.status === "COMPLETED") {
          result = {
            batchId: batch._id,
            status: batch.status,
            totalTarget: batch.disbursementSummary?.totalTarget || 0,
            successCount: batch.disbursementSummary?.successCount || 0,
            failedCount: 0,
            totalDisbursedAmount: toNum(batch.disbursementSummary?.totalDisbursedAmount || 0),
            itemResults: [],
            idempotent: true,
          };
          return;
        }
        if (batch.status !== "LOCKED") {
          throw new AppError(`Không thể cấp học bổng ở trạng thái ${batch.status}.`, "AWARD_BATCH_NOT_LOCKED", 409);
        }

        // This campaign write serializes competing Admin requests. Mongo retries a transient
        // write conflict; the retry sees COMPLETED and returns the already committed result.
        const campaign = await ScholarshipCampaign.findOneAndUpdate({
          _id: batch.campaignId,
          activeAwardBatchId: batch._id,
          awardStatus: "BATCH_LOCKED",
          isDeleted: { $ne: true },
        }, { $inc: { __v: 1 } }, { session, returnDocument: "after" });
        if (!campaign) {
          const freshBatch = await ScholarshipAwardBatch.findById(batchId).session(session);
          if (freshBatch?.status === "COMPLETED") {
            result = {
              batchId: freshBatch._id,
              status: freshBatch.status,
              totalTarget: freshBatch.disbursementSummary?.totalTarget || 0,
              successCount: freshBatch.disbursementSummary?.successCount || 0,
              failedCount: 0,
              totalDisbursedAmount: toNum(freshBatch.disbursementSummary?.totalDisbursedAmount || 0),
              itemResults: [],
              idempotent: true,
            };
            return;
          }
          throw new AppError("Chiến dịch không còn khóa ngân sách cho đợt cấp này.", "AWARD_BATCH_LOCK_LOST", 409);
        }
        if (campaign.verificationWorkflow !== "ORGANIZATION_BASED") {
          throw new AppError("Chiến dịch này không được cấp học bổng theo quy trình đề cử.", "CAMPAIGN_NOMINATION_WORKFLOW_REQUIRED", 409);
        }

        const state = await buildNominationAwardState(campaign, { session, existingBatch: batch });
        if (!state.ready) {
          throw Object.assign(
            new AppError("Điều kiện cấp học bổng đã thay đổi. Hãy kiểm tra các trường và hồ sơ đang cản trở.", "NOMINATION_AWARD_NOT_READY", 409),
            { details: { blockers: state.conditions, schools: state.schools } }
          );
        }
        const items = await ScholarshipAwardBatchItem.find({
          batchId: batch._id,
          selectionStatus: "SELECTED",
          isDeleted: { $ne: true },
        }).sort({ rank: 1 }).session(session);
        const expectedAmount = state.totalStudents * state.awardAmountPerStudent;
        if (items.length !== state.totalStudents ||
            Math.abs(toNum(batch.totalAllocatedAmount) - expectedAmount) > 0.001 ||
            items.some((item) => Math.abs(toNum(item.awardAmount) - state.awardAmountPerStudent) > 0.001)) {
          throw new AppError("Danh sách hoặc giá trị suất đã thay đổi sau khi chốt.", "AWARD_SNAPSHOT_CHANGED", 409);
        }
        const acceptedByApplication = new Map(state.candidates.map((candidate) => [String(candidate.applicationId), candidate]));
        for (const item of items) {
          const accepted = acceptedByApplication.get(String(item.applicationId));
          if (!accepted || String(accepted.studentId) !== String(item.studentId) ||
              String(accepted.organizationId) !== String(item.sourceOrganizationId)) {
            throw new AppError("Hồ sơ trong danh sách đã chốt không còn khớp hồ sơ được Admin chấp nhận.", "AWARD_SNAPSHOT_CHANGED", 409);
          }
        }

        const pendingRefunds = await getCampaignPendingDonationRefunds(campaign._id, session);
        const currentBudget = calculateCampaignBudget(campaign, pendingRefunds);
        if (currentBudget.netEligibleFund < currentBudget.allocatedAmount ||
            expectedAmount > state.validationAvailableFund ||
            state.totalStudents > state.officialSlots) {
          throw new AppError("Ngân sách hoặc số suất khả dụng đã thay đổi, không thể cấp toàn chiến dịch.", "INSUFFICIENT_CAMPAIGN_FUND", 409);
        }

        const now = new Date();
        const expiresAt = new Date(now.getTime() + Number(campaign.entitlementValidityDays || 180) * 24 * 60 * 60 * 1000);
        const createdScholarships = [];
        for (const item of items) {
          const accepted = acceptedByApplication.get(String(item.applicationId));
          const code = `EDU-${now.getFullYear()}-${crypto.randomBytes(8).toString("hex").toUpperCase()}`;
          let scholarship = await Scholarship.findOne({
            campaignId: campaign._id,
            $or: [{ applicationId: item.applicationId }, { studentId: item.studentId }],
          }).session(session);
          if (scholarship) {
            if (scholarship.status !== "REVOKED" ||
                String(scholarship.applicationId) !== String(item.applicationId) ||
                String(scholarship.studentId) !== String(item.studentId)) {
              throw new AppError("Học sinh đã có một học bổng khác trong chiến dịch.", "STUDENT_ALREADY_AWARDED", 409);
            }
            const priorUsage = await ScholarshipUsage.exists({ scholarshipId: scholarship._id }).session(session);
            if (priorUsage || toNum(scholarship.usedAmount || 0) > 0) {
              throw new AppError("Không thể cấp lại học bổng đã từng được sử dụng.", "REVOKED_SCHOLARSHIP_HAS_USAGE", 409);
            }
            scholarship.code = code;
            scholarship.allocatedAmount = toDec(state.awardAmountPerStudent);
            scholarship.remainingAmount = toDec(state.awardAmountPerStudent);
            scholarship.usedAmount = toDec(0);
            scholarship.benefitScope = "CAMPAIGN_SCOPE";
            scholarship.validFrom = now;
            scholarship.expiresAt = expiresAt;
            scholarship.status = "ACTIVE";
            await scholarship.save({ session });
          } else {
            [scholarship] = await Scholarship.create([{
              campaignId: campaign._id,
              applicationId: item.applicationId,
              studentId: item.studentId,
              code,
              allocatedAmount: toDec(state.awardAmountPerStudent),
              remainingAmount: toDec(state.awardAmountPerStudent),
              usedAmount: toDec(0),
              benefitScope: "CAMPAIGN_SCOPE",
              validFrom: now,
              expiresAt,
              status: "ACTIVE",
            }], { session });
          }
          await ScholarshipApplication.updateOne({
            _id: item.applicationId,
            campaignId: campaign._id,
            studentId: item.studentId,
            status: { $in: ["DOSSIER_VERIFIED", "APPROVED"] },
          }, {
            $set: {
              status: "APPROVED",
              scholarshipId: scholarship._id,
              approvedAt: now,
              approvedBy: adminUserId,
            },
          }, { session });
          item.scholarshipId = scholarship._id;
          item.scholarshipCode = scholarship.code;
          item.disbursementStatus = "SUCCESS";
          item.disbursedAt = now;
          item.failureReason = null;
          await item.save({ session });
          createdScholarships.push({ item, scholarship });
        }

        batch.status = "COMPLETED";
        batch.disbursedAt = now;
        batch.disbursedBy = adminUserId;
        batch.disbursementSummary = {
          totalTarget: items.length,
          successCount: items.length,
          failedCount: 0,
          totalDisbursedAmount: toDec(expectedAmount),
          completedAt: now,
        };
        batch.disbursementLease = {
          leaseOwnerId: null,
          fencingToken: batch.disbursementLease?.fencingToken || 0,
          heartbeatAt: now,
          leaseExpiresAt: null,
        };
        batch.updatedBy = adminUserId;
        await batch.save({ session });

        campaign.awardStatus = "DISBURSED";
        campaign.updatedBy = adminUserId;
        await campaign.save({ session });
        await audit({
          actorUserId: adminUserId,
          action: "SCHOLARSHIP_NOMINATION_AWARD_BATCH_COMPLETED",
          targetType: "ScholarshipAwardBatch",
          targetId: batch._id,
          beforeState: { status: "LOCKED", allocatedAmount: currentBudget.allocatedAmount },
          afterState: { status: "COMPLETED", successCount: items.length, totalDisbursedAmount: expectedAmount },
          notes: "Cấp học bổng đồng loạt cho danh sách đề cử toàn chiến dịch.",
          session,
        });
        if (createdScholarships.length) {
          await Notification.insertMany(createdScholarships.map(({ item, scholarship }) => ({
            userId: item.studentId,
            title: "Bạn đã được cấp học bổng",
            content: `Học bổng ${toNum(item.awardAmount).toLocaleString("vi-VN")} của chiến dịch “${campaign.title}” đã được cấp. Mã học bổng: ${scholarship.code}.`,
            type: "SCHOLARSHIP_GRANTED",
            targetId: scholarship._id,
            dedupeKey: `SCHOLARSHIP_GRANTED:${scholarship._id}:${scholarship.code}`,
          })), { session });
        }
        result = {
          batchId: batch._id,
          status: batch.status,
          totalTarget: items.length,
          successCount: items.length,
          failedCount: 0,
          totalDisbursedAmount: expectedAmount,
          itemResults: createdScholarships.map(({ item, scholarship }) => ({
            itemId: item._id,
            applicationId: item.applicationId,
            studentId: item.studentId,
            scholarshipCode: scholarship.code,
            status: "SUCCESS",
          })),
        };
      });
    } finally {
      await session.endSession();
    }
    return result;
  }

  async revokeCompletedNominationAwardBatch(adminUserId, campaignId, batchId, payload = {}) {
    if (!mongoose.isValidObjectId(campaignId) || !mongoose.isValidObjectId(batchId)) {
      throw validationError("campaignId hoặc batchId không hợp lệ");
    }
    const reason = typeof payload.reason === "string" ? payload.reason.trim() : "";
    if (reason.length < 5) throw validationError("Vui lòng nhập lý do thu hồi (tối thiểu 5 ký tự).");

    const session = await mongoose.startSession();
    let result;
    try {
      await session.withTransaction(async () => {
        const campaign = await ScholarshipCampaign.findOne({
          _id: campaignId,
          isDeleted: { $ne: true },
          verificationWorkflow: "ORGANIZATION_BASED",
          awardStatus: "DISBURSED",
          activeAwardBatchId: batchId,
        }).session(session);
        if (!campaign) throw new AppError("Chiến dịch không còn ở trạng thái đã cấp của đợt này.", "CAMPAIGN_AWARD_STATE_CHANGED", 409);

        const batch = await ScholarshipAwardBatch.findOne({
          _id: batchId,
          campaignId,
          awardWorkflow: "CAMPAIGN_NOMINATION",
          status: "COMPLETED",
          isDeleted: false,
        }).session(session);
        if (!batch) throw new AppError("Chỉ có thể thu hồi một đợt đề cử đã hoàn tất.", "AWARD_BATCH_NOT_REVOCABLE", 409);

        const items = await ScholarshipAwardBatchItem.find({
          batchId: batch._id,
          campaignId,
          isDeleted: { $ne: true },
        }).session(session).lean();
        if (!items.length || items.some((item) => item.selectionStatus !== "SELECTED" ||
            item.disbursementStatus !== "SUCCESS" || !item.scholarshipId)) {
          throw new AppError("Đợt cấp có suất chưa cấp hoặc dữ liệu không khớp; không thể thu hồi toàn bộ.", "AWARD_BATCH_REVOCATION_INCOMPLETE", 409);
        }

        const scholarshipIds = items.map((item) => item.scholarshipId);
        const scholarships = await Scholarship.find({
          _id: { $in: scholarshipIds },
          campaignId,
          status: "ACTIVE",
        }).session(session);
        if (scholarships.length !== items.length) {
          throw new AppError("Danh sách học bổng đang hoạt động không khớp đợt cấp.", "AWARD_BATCH_REVOCATION_MISMATCH", 409);
        }
        const scholarshipById = new Map(scholarships.map((scholarship) => [String(scholarship._id), scholarship]));
        for (const item of items) {
          const scholarship = scholarshipById.get(String(item.scholarshipId));
          if (!scholarship || String(scholarship.applicationId) !== String(item.applicationId) ||
              String(scholarship.studentId) !== String(item.studentId)) {
            throw new AppError("Học bổng không khớp hồ sơ đã được cấp.", "AWARD_BATCH_REVOCATION_MISMATCH", 409);
          }
        }

        const usageExists = await ScholarshipUsage.exists({ scholarshipId: { $in: scholarshipIds } }).session(session);
        if (usageExists || scholarships.some((scholarship) =>
          toNum(scholarship.usedAmount || 0) > 0 ||
          Math.abs(toNum(scholarship.remainingAmount) - toNum(scholarship.allocatedAmount)) > 0.001
        )) {
          throw new AppError("Có học bổng đã được sử dụng; cần xử lý hoàn trả từng suất trước khi thu hồi.", "AWARD_BATCH_HAS_USAGE", 409);
        }

        const amountToRelease = scholarships.reduce((sum, scholarship) => sum + toNum(scholarship.allocatedAmount), 0);
        const allocatedBefore = toNum(campaign.allocatedAmount || 0);
        const usedAmount = toNum(campaign.usedAmount || 0);
        if (Math.abs(amountToRelease - toNum(batch.totalAllocatedAmount)) > 0.001 ||
            allocatedBefore - amountToRelease < usedAmount - 0.001) {
          throw new AppError("Ngân sách đã sử dụng hoặc số tiền đợt cấp không khớp; không thể hoàn tác.", "AWARD_BUDGET_RELEASE_INVALID", 409);
        }

        const now = new Date();
        const itemHistory = items.map((item) => ({
          itemId: item._id,
          applicationId: item.applicationId,
          studentId: item.studentId,
          scholarshipId: item.scholarshipId,
          scholarshipCode: item.scholarshipCode,
          awardAmount: toNum(item.awardAmount),
          priorDisbursementStatus: item.disbursementStatus,
          priorDisbursedAt: item.disbursedAt,
        }));
        batch.workflowHistory = [
          ...(batch.workflowHistory || []),
          {
            event: "AWARD_REVOKED",
            timestamp: now,
            reason,
            previousStatus: batch.status,
            previousDisbursedAt: batch.disbursedAt,
            previousDisbursedBy: batch.disbursedBy,
            previousDisbursementSummary: batch.disbursementSummary?.toObject?.() || batch.disbursementSummary,
            totalRevokedAmount: amountToRelease,
            items: itemHistory,
          },
        ];

        for (const scholarship of scholarships) {
          scholarship.status = "REVOKED";
          await scholarship.save({ session });
          const appUpdate = await ScholarshipApplication.updateOne({
            _id: scholarship.applicationId,
            campaignId,
            studentId: scholarship.studentId,
            scholarshipId: scholarship._id,
            status: "APPROVED",
          }, {
            $set: { status: "DOSSIER_VERIFIED" },
            $unset: { scholarshipId: "", approvedAt: "", approvedBy: "" },
          }, { session });
          if (appUpdate.matchedCount !== 1) {
            throw new AppError("Trạng thái hồ sơ đã thay đổi; không thể thu hồi đồng bộ.", "APPLICATION_STATE_CHANGED", 409);
          }
        }

        await ScholarshipAwardBatchItem.updateMany({ batchId: batch._id, disbursementStatus: "SUCCESS" }, {
          $set: {
            disbursementStatus: "SKIPPED",
            disbursedAt: null,
            scholarshipId: null,
            scholarshipCode: null,
            failureReason: `Đã thu hồi theo yêu cầu: ${reason}`,
          },
        }, { session });

        const allocatedAfter = allocatedBefore - amountToRelease;
        campaign.allocatedAmount = toDec(allocatedAfter);
        campaign.activeAwardBatchId = null;
        campaign.awardStatus = "NOT_STARTED";
        campaign.updatedBy = adminUserId || null;
        campaign.lifecycleHistory.push({
          action: "SCHOLARSHIP_AWARDS_REVOKED",
          performedBy: adminUserId || null,
          timestamp: now,
          note: reason,
          previousState: { awardStatus: "DISBURSED", allocatedAmount: allocatedBefore, activeAwardBatchId: batch._id },
          newState: { awardStatus: "NOT_STARTED", allocatedAmount: allocatedAfter, activeAwardBatchId: null },
        });
        await campaign.save({ session });

        batch.status = "CANCELLED";
        batch.disbursedAt = null;
        batch.disbursedBy = null;
        batch.disbursementSummary = {
          totalTarget: items.length,
          successCount: 0,
          failedCount: 0,
          totalDisbursedAmount: toDec(0),
          completedAt: null,
        };
        batch.notes = reason;
        batch.updatedBy = adminUserId || null;
        await batch.save({ session });

        const report = await CampaignTransparencyReport.findOne({ campaignId, isDeleted: false }).session(session);
        let reportUnpublished = false;
        if (report?.status === "PUBLISHED") {
          const previousStatus = report.status;
          report.status = "UNPUBLISHED";
          report.unpublishedAt = now;
          report.unpublishedBy = adminUserId || null;
          report.unpublishReason = reason;
          report.version = (report.version || 1) + 1;
          report.revisions.push({
            version: report.version,
            action: "UNPUBLISHED",
            changedBy: adminUserId || null,
            changedAt: now,
            notes: reason,
            previousStatus,
            newStatus: "UNPUBLISHED",
          });
          await report.save({ session });
          reportUnpublished = true;
          await audit({
            actorUserId: adminUserId || null,
            actorType: adminUserId ? "ADMIN" : "SYSTEM",
            action: "CAMPAIGN_TRANSPARENCY_REPORT_UNPUBLISHED",
            targetType: "CampaignTransparencyReport",
            targetId: report._id,
            beforeState: { status: previousStatus },
            afterState: { status: "UNPUBLISHED", version: report.version, reason },
            session,
          });
        }

        await audit({
          actorUserId: adminUserId || null,
          actorType: adminUserId ? "ADMIN" : "SYSTEM",
          action: "SCHOLARSHIP_NOMINATION_AWARD_BATCH_REVOKED",
          targetType: "ScholarshipAwardBatch",
          targetId: batch._id,
          beforeState: {
            batchStatus: "COMPLETED",
            campaignAwardStatus: "DISBURSED",
            successCount: items.length,
            totalDisbursedAmount: amountToRelease,
          },
          afterState: {
            batchStatus: "CANCELLED",
            campaignAwardStatus: "NOT_STARTED",
            revokedCount: scholarships.length,
            releasedAmount: amountToRelease,
            reportUnpublished,
            reason,
          },
          notes: reason,
          session,
        });
        result = {
          campaignId: campaign._id,
          batchId: batch._id,
          revokedCount: scholarships.length,
          releasedAmount: amountToRelease,
          awardStatus: campaign.awardStatus,
          batchStatus: batch.status,
          reportUnpublished,
        };
      });
    } finally {
      await session.endSession();
    }
    return result;
  }

  async unlockNominationAwardBatch(adminUserId, batchId, reason) {
    const trimmedReason = (reason || "").trim();
    if (trimmedReason.length < 5) throw validationError("Vui lòng nhập lý do mở khóa cụ thể (tối thiểu 5 ký tự).");
    const session = await mongoose.startSession();
    let result;
    try {
      await session.withTransaction(async () => {
        const batch = await ScholarshipAwardBatch.findOne({
          _id: batchId,
          awardWorkflow: "CAMPAIGN_NOMINATION",
          isDeleted: false,
        }).session(session);
        if (!batch) throw NOT_FOUND("Đợt cấp học bổng không tồn tại");
        if (batch.status === "DRAFT") {
          result = { success: true, batchId: batch._id, status: "DRAFT", releasedAmount: 0, alreadyUnlocked: true };
          return;
        }
        if (batch.status !== "LOCKED") {
          throw new AppError(`Không thể mở khóa danh sách ở trạng thái ${batch.status}.`, "AWARD_BATCH_NOT_UNLOCKABLE", 409);
        }
        const items = await ScholarshipAwardBatchItem.find({ batchId: batch._id, selectionStatus: "SELECTED" })
          .session(session).lean();
        const applicationIds = items.map((item) => item.applicationId);
        const issuedScholarship = applicationIds.length
          ? await Scholarship.findOne({ applicationId: { $in: applicationIds } }).session(session).lean()
          : null;
        if (issuedScholarship) throw new AppError("Đã có học bổng được tạo; không thể mở khóa hoặc chỉnh sửa danh sách.", "AWARD_ALREADY_ISSUED", 409);

        const campaign = await ScholarshipCampaign.findOne({
          _id: batch.campaignId,
          activeAwardBatchId: batch._id,
          awardStatus: "BATCH_LOCKED",
          isDeleted: { $ne: true },
        }).session(session);
        if (!campaign) throw new AppError("Chiến dịch không còn khóa ngân sách cho đợt này.", "AWARD_BATCH_LOCK_LOST", 409);
        const releasedAmount = toNum(batch.totalAllocatedAmount);
        const allocatedBefore = toNum(campaign.allocatedAmount || 0);
        const usedAmount = toNum(campaign.usedAmount || 0);
        if (allocatedBefore - releasedAmount < usedAmount - 0.001) {
          throw new AppError("Không thể giải phóng phần ngân sách đang được sử dụng.", "AWARD_BUDGET_RELEASE_INVALID", 409);
        }

        batch.workflowHistory.push({
          event: "UNLOCKED",
          version: batch.version,
          snapshotHash: batch.snapshotHash,
          lockedAt: batch.lockedAt,
          lockedBy: batch.lockedBy,
          unlockedAt: new Date(),
          unlockedBy: adminUserId,
          reason: trimmedReason,
          totalAllocatedAmount: releasedAmount,
          candidates: items.map((item) => ({
            applicationId: item.applicationId,
            studentId: item.studentId,
            sourceOrganizationId: item.sourceOrganizationId,
            awardAmount: toNum(item.awardAmount),
            snapshot: item.snapshot,
          })),
        });
        campaign.allocatedAmount = toDec(allocatedBefore - releasedAmount);
        campaign.activeAwardBatchId = null;
        campaign.awardStatus = "NOT_STARTED";
        campaign.updatedBy = adminUserId;
        await campaign.save({ session });

        await ScholarshipAwardBatchItem.deleteMany({ batchId: batch._id }, { session });
        batch.status = "DRAFT";
        batch.lockedAt = null;
        batch.lockedBy = null;
        batch.disbursedAt = null;
        batch.disbursedBy = null;
        batch.updatedBy = adminUserId;
        batch.notes = trimmedReason;
        await batch.save({ session });
        await audit({
          actorUserId: adminUserId,
          action: "SCHOLARSHIP_NOMINATION_AWARD_BATCH_UNLOCKED",
          targetType: "ScholarshipAwardBatch",
          targetId: batch._id,
          beforeState: { status: "LOCKED", allocatedAmount: allocatedBefore, totalAllocatedAmount: releasedAmount },
          afterState: { status: "DRAFT", allocatedAmount: allocatedBefore - releasedAmount },
          notes: trimmedReason,
          session,
        });
        result = { success: true, batchId: batch._id, status: "DRAFT", releasedAmount, alreadyUnlocked: false };
      });
    } finally {
      await session.endSession();
    }
    return result;
  }

  /**
   * 1. GET /api/admin/campaigns/:campaignId/awards/readiness
   * Verification readiness and pre-conditions check to begin selection
   */
  async getSelectionReadiness(campaignId) {
    await assertLegacyAwardCampaign(campaignId);
    const campaign = await ScholarshipCampaign.findById(campaignId).lean();
    if (!campaign) throw NOT_FOUND("Chiến dịch học bổng không tồn tại");

    const now = new Date();
    const isPastDeadline = Boolean(campaign.applicationEnd && new Date(campaign.applicationEnd) <= now);
    const isMerelyPaused = Boolean(campaign.isApplicationPaused) && !campaign.applicationClosed && !isPastDeadline && campaign.status !== "CLOSED";
    const isAppPortalClosed =
      (Boolean(campaign.applicationClosed) ||
        Boolean(campaign.status === "CLOSED") ||
        Boolean(campaign.status === "APPLICATIONS_CLOSED") ||
        isPastDeadline) &&
      !isMerelyPaused;

    const activeApplications = await ScholarshipApplication.find({
      campaignId,
      status: { $nin: ["DRAFT", "WITHDRAWN"] },
    })
      .select("_id")
      .lean();
    const totalApplications = activeApplications.length;

    const activeAssignments = await VerificationAssignment.find({
      campaignId,
      isCurrent: true,
      isDeleted: false,
    }).lean();

    const reports = await VerificationReport.find({
      campaignId,
      isCurrent: true,
      isDeleted: false,
    }).lean();

    const batches = await VerificationBatch.find({ campaignId, isDeleted: false }).lean();

    const coveredAppIds = new Set([
      ...activeAssignments.map((a) => String(a.applicationId)),
      ...reports
        .filter((r) => ["SUBMITTED_TO_ADMIN", "ADMIN_ACCEPTED", "ADMIN_REVISION_REQUIRED"].includes(r.handoverStatus))
        .map((r) => String(r.applicationId)),
    ]);
    const unassignedCount = activeApplications.filter((app) => !coveredAppIds.has(String(app._id))).length;
    const unsubmittedReports = reports.filter(
      (r) => r.handoverStatus === "NOT_SUBMITTED" || r.handoverStatus === "LOCKED_IN_BATCH"
    );
    const pendingAdminReview = reports.filter((r) => r.handoverStatus === "SUBMITTED_TO_ADMIN");
    const adminRevisionRequired = reports.filter((r) => r.handoverStatus === "ADMIN_REVISION_REQUIRED");
    const adminAccepted = reports.filter((r) => r.handoverStatus === "ADMIN_ACCEPTED");
    const eligibleForRanking = reports.filter(
      (r) => r.handoverStatus === "ADMIN_ACCEPTED" && r.approvedConclusion === "ELIGIBLE" && r.eligibilityForRanking
    );

    const activeAwardBatch = await ScholarshipAwardBatch.findOne({
      campaignId,
      status: { $in: ["LOCKED", "READY_FOR_DISBURSEMENT", "PROCESSING", "PARTIALLY_COMPLETED"] },
      isDeleted: false,
    }).lean();

    const funds = this.calculateCampaignFundOverview(campaign, await getCampaignPendingDonationRefunds(campaign._id));

    const checklist = [
      {
        code: "APPLICATION_CLOSED",
        label: "Chiến dịch đã đóng nhận hồ sơ đăng ký",
        passed: isAppPortalClosed,
        detail: isAppPortalClosed
          ? "Cổng nhận hồ sơ đã đóng chính thức"
          : isMerelyPaused
          ? "Cổng nhận hồ sơ đang ở trạng thái TẠM DỪNG, chưa đóng nhận hồ sơ chính thức"
          : `Cổng nhận hồ sơ vẫn mở (kết thúc lúc ${campaign.applicationEnd ? new Date(campaign.applicationEnd).toLocaleString("vi-VN") : "chưa đặt"})`,
      },
      {
        code: "ALL_ASSIGNED",
        label: "Toàn bộ hồ sơ nộp hợp lệ đã được phân công xử lý",
        passed: unassignedCount === 0,
        detail: unassignedCount === 0 ? "100% hồ sơ đã phân công" : `Còn ${unassignedCount} hồ sơ chưa phân công`,
      },
      {
        code: "UNITS_HANDOVER_COMPLETE",
        label: "Các đơn vị xác minh đã hoàn thành việc nộp đợt bàn giao kết quả",
        passed: unsubmittedReports.length === 0,
        detail:
          unsubmittedReports.length === 0
            ? "Tất cả đơn vị đã nộp kết quả"
            : `Còn ${unsubmittedReports.length} hồ sơ chưa nộp về Admin`,
      },
      {
        code: "ADMIN_REVIEW_COMPLETE",
        label: "Admin đã kiểm tra và xử lý toàn bộ hồ sơ được bàn giao",
        passed: pendingAdminReview.length === 0,
        detail:
          pendingAdminReview.length === 0
            ? "Không còn hồ sơ chờ Admin duyệt"
            : `Còn ${pendingAdminReview.length} hồ sơ đang chờ Admin kiểm tra`,
      },
      {
        code: "NO_OUTSTANDING_REVISIONS",
        label: "Không còn hồ sơ tồn đọng yêu cầu điều chỉnh chưa giải quyết",
        passed: adminRevisionRequired.length === 0,
        detail:
          adminRevisionRequired.length === 0
            ? "Không có yêu cầu điều chỉnh tồn đọng"
            : `Còn ${adminRevisionRequired.length} hồ sơ đang yêu cầu điều chỉnh`,
      },
      {
        code: "ELIGIBLE_CANDIDATES_AVAILABLE",
        label: "Có ứng viên đủ điều kiện sẵn sàng để xét chọn",
        passed: eligibleForRanking.length > 0,
        detail: `Có ${eligibleForRanking.length} ứng viên đủ điều kiện xét chọn`,
      },
      {
        code: "FUNDING_AVAILABLE",
        label: "Ngân sách khả dụng đủ cấp ít nhất một suất học bổng",
        passed: funds.availableFund >= funds.awardAmountPerStudent,
        detail:
          funds.availableFund >= funds.awardAmountPerStudent
            ? `Ngân sách khả dụng: ${funds.availableFund.toLocaleString("vi-VN")} đ (tương đương ${funds.maxSlotsByBudget} suất)`
            : `Ngân sách khả dụng không đủ 1 suất (${funds.availableFund.toLocaleString("vi-VN")} đ / suất ${funds.awardAmountPerStudent.toLocaleString("vi-VN")} đ)`,
      },
    ];

    const canBeginSelection = checklist.every((c) => c.passed);

    return {
      campaign: {
        id: campaign._id,
        title: campaign.title,
        status: campaign.status,
        awardAmountPerStudent: funds.awardAmountPerStudent,
        expectedSlots: funds.expectedSlots,
        allowSlotExpansion: funds.allowSlotExpansion,
        awardStatus: campaign.awardStatus || "NOT_STARTED",
      },
      funds,
      checklist,
      canBeginSelection,
      hasActiveAwardBatch: Boolean(activeAwardBatch),
      activeAwardBatchId: activeAwardBatch?._id || null,
      counts: {
        totalApplications,
        assignedCount: activeAssignments.length,
        adminAcceptedCount: adminAccepted.length,
        eligibleForRankingCount: eligibleForRanking.length,
        pendingAdminReviewCount: pendingAdminReview.length,
        adminRevisionRequiredCount: adminRevisionRequired.length,
      },
    };
  }

  /**
   * Helper: Calculate tie break score based on rule and verified dossier
   */
  calculateTieBreakScore(candidate, ruleCode) {
    const report = candidate.report;
    const app = candidate.application;

    switch (ruleCode) {
      case "POVERTY_TIER": {
        const hardshipCodes = (report.verifiedHardshipCategories || []).map((h) => h.categoryCode || h.categoryKey);
        if (hardshipCodes.includes("POOR_HOUSEHOLD")) return 300;
        if (hardshipCodes.includes("NEAR_POOR_HOUSEHOLD")) return 200;
        if (hardshipCodes.length > 0) return 100;
        return 0;
      }
      case "SPECIAL_DIFFICULTY": {
        const hardshipCodes = (report.verifiedHardshipCategories || []).map((h) => h.categoryCode || h.categoryKey);
        let score = 0;
        if (hardshipCodes.includes("ORPHAN")) score += 200;
        if (hardshipCodes.includes("DISABILITY")) score += 150;
        return score;
      }
      case "SUBMISSION_TIME": {
        const subDate = app?.submittedAt || app?.createdAt;
        if (!subDate) return 0;
        const ts = new Date(subDate).getTime();
        // Earlier submission = higher tie break score
        return Math.max(0, 2000000000000 - ts);
      }
      case "YOUNGER_AGE": {
        const dob = report.verifiedProfile?.dob || app?.applicantInfo?.dob;
        if (!dob) return 0;
        return new Date(dob).getTime(); // later dob = younger age
      }
      case "ACADEMIC_PERFORMANCE": {
        const academicEffort = report.academicEffortDetail || "";
        return academicEffort.length > 20 ? 100 : 50;
      }
      default:
        return 0;
    }
  }

  /**
   * Helper: Aggregate real non-revoked scholarship history across all campaigns per studentId
   */
  async getStudentScholarshipHistoryMap(studentIds = [], currentCampaignId = null) {
    const uniqueIds = [...new Set(studentIds.filter(Boolean).map((id) => String(id)))];
    const map = new Map();
    if (uniqueIds.length === 0) return map;

    const now = new Date();
    const scholarships = await Scholarship.find({
      studentId: { $in: uniqueIds },
      status: { $ne: "REVOKED" },
    })
      .populate("campaignId", "title status startDate fundingStart awardAmountPerStudent")
      .populate("applicationId", "applicationCode submittedAt")
      .sort({ validFrom: -1, createdAt: -1 })
      .lean();

    for (const s of scholarships) {
      const key = String(s.studentId);
      if (!map.has(key)) {
        map.set(key, {
          totalReceivedCount: 0,
          totalReceivedAmount: 0,
          latestReceivedAt: null,
          latestCampaignTitle: null,
          totalRemainingBalance: 0,
          records: [],
        });
      }
      const entry = map.get(key);
      const allocatedAmount = toNum(s.allocatedAmount || 0);
      const remainingAmount = toNum(s.remainingAmount || 0);
      const usedAmount = Math.max(0, allocatedAmount - remainingAmount);
      const grantedAt = s.validFrom || s.createdAt || null;
      const campaignIdValue = s.campaignId?._id ? String(s.campaignId._id) : String(s.campaignId || "");
      const campaignTitle = s.campaignId?.title || "Chiến dịch học bổng";
      const isActiveUsable =
        s.status === "ACTIVE" && (!s.expiresAt || new Date(s.expiresAt) > now);

      entry.totalReceivedCount += 1;
      entry.totalReceivedAmount += allocatedAmount;
      if (!entry.latestReceivedAt && grantedAt) {
        entry.latestReceivedAt = grantedAt;
        entry.latestCampaignTitle = campaignTitle;
      }
      if (isActiveUsable) {
        entry.totalRemainingBalance += remainingAmount;
      }

      entry.records.push({
        scholarshipId: String(s._id),
        code: s.code || null,
        campaignId: campaignIdValue,
        campaignTitle,
        applicationId: s.applicationId?._id ? String(s.applicationId._id) : (s.applicationId ? String(s.applicationId) : null),
        applicationCode: s.applicationId?.applicationCode || null,
        allocatedAmount,
        remainingAmount,
        usedAmount,
        status: s.status,
        grantedAt,
        expiresAt: s.expiresAt || null,
        isCurrentCampaign: currentCampaignId ? campaignIdValue === String(currentCampaignId) : false,
      });
    }

    return map;
  }

  /**
   * Helper: Compute effective max slot cap bounded by available budget, official slots and campaign policy
   */
  computeSlotCap(campaign, funds, existingGrantedCount, evaluatedCount, customSlots = null) {
    let slotCap = funds.maxSlotsByBudget;
    const hasOfficialSlots =
      campaign.officialSlotCount !== null && campaign.officialSlotCount !== undefined;
    const remainingOfficialSlots = hasOfficialSlots
      ? Math.max(0, Number(campaign.officialSlotCount) - existingGrantedCount)
      : null;

    if (remainingOfficialSlots !== null) {
      slotCap = Math.min(slotCap, remainingOfficialSlots);
    }

    if (customSlots !== null && customSlots !== undefined) {
      const parsedSlots = parseInt(customSlots, 10);
      if (isNaN(parsedSlots) || parsedSlots <= 0) {
        throw validationError("Số suất tùy chỉnh (customSlots) phải là số nguyên dương lớn hơn 0");
      }
      if (parsedSlots > funds.maxSlotsByBudget) {
        throw validationError(
          `Số suất yêu cầu (${parsedSlots}) vượt quá số suất tối đa theo ngân sách khả dụng (${funds.maxSlotsByBudget} suất)`
        );
      }
      if (remainingOfficialSlots !== null && parsedSlots > remainingOfficialSlots) {
        throw validationError(
          `Số suất yêu cầu (${parsedSlots}) vượt quá số suất chính thức còn lại của chiến dịch (${remainingOfficialSlots} suất)`
        );
      }
      if (!funds.allowSlotExpansion && funds.expectedSlots && parsedSlots > funds.expectedSlots) {
        throw validationError(
          `Số suất yêu cầu (${parsedSlots}) vượt quá số suất kế hoạch của chiến dịch (${funds.expectedSlots} suất) và chiến dịch không cho phép mở rộng chỉ tiêu`
        );
      }
      if (parsedSlots > evaluatedCount) {
        throw validationError(
          `Số suất yêu cầu (${parsedSlots}) vượt quá tổng số ứng viên đủ điều kiện hiện có (${evaluatedCount} hồ sơ)`
        );
      }
      slotCap = Math.min(slotCap, parsedSlots);
    } else if (!funds.allowSlotExpansion && funds.expectedSlots) {
      slotCap = Math.min(slotCap, funds.expectedSlots);
    }

    return Math.min(Math.max(0, slotCap), evaluatedCount);
  }

  /**
   * 2. GET /api/admin/campaigns/:campaignId/awards/candidates
   * Ranks eligible candidates campaign-wide, merges Admin pre-lock overrides & scholarship history
   */
  async getCandidatesAndRanking(campaignId, query = {}) {
    await assertLegacyAwardCampaign(campaignId);
    const { tieBreakRuleCode = null, customSlots = null } = query;

    const campaign = await ScholarshipCampaign.findById(campaignId)
      .populate("selectionOverrides.adjustedBy", "fullName email")
      .lean();
    if (!campaign) throw NOT_FOUND("Chiến dịch học bổng không tồn tại");

    // Validate tieBreakRuleCode against campaign approved rules
    if (tieBreakRuleCode) {
      const configuredRules = campaign.tieBreakRules || [];
      const ruleConfigured = configuredRules.some((r) => r.ruleCode === tieBreakRuleCode);
      if (!ruleConfigured) {
        throw validationError(
          `Quy tắc phụ "${tieBreakRuleCode}" không thuộc danh mục quy tắc đồng điểm đã được công bố trong quy chế chiến dịch`
        );
      }
    }

    const funds = this.calculateCampaignFundOverview(campaign, await getCampaignPendingDonationRefunds(campaign._id));

    const activeAwardBatch = await ScholarshipAwardBatch.findOne({
      campaignId,
      status: { $in: ["LOCKED", "READY_FOR_DISBURSEMENT", "PROCESSING", "PARTIALLY_COMPLETED"] },
      isDeleted: false,
    })
      .select("_id batchCode status selectedCount totalAllocatedAmount")
      .lean();
    const isSelectionLocked = Boolean(campaign.activeAwardBatchId || activeAwardBatch);
    const lockedBatchItems = activeAwardBatch
      ? await ScholarshipAwardBatchItem.find({
          batchId: activeAwardBatch._id,
          isDeleted: false,
        }).lean()
      : [];
    const lockedItemMap = new Map(lockedBatchItems.map((it) => [String(it.applicationId), it]));
    const lockedReservedFund = activeAwardBatch
      ? toNum(activeAwardBatch.totalAllocatedAmount || 0)
      : 0;
    const effectiveFunds = activeAwardBatch
      ? {
          ...funds,
          availableFund: funds.availableFund + lockedReservedFund,
          maxSlotsByBudget:
            funds.awardAmountPerStudent > 0
              ? Math.floor((funds.availableFund + lockedReservedFund) / funds.awardAmountPerStudent)
              : 0,
        }
      : funds;

    // Query existing scholarships granted in this campaign to avoid duplicate awarding
    const existingGrantedStudentIds = new Set(
      (await Scholarship.find({ campaignId, status: { $ne: "REVOKED" } }).select("studentId").lean()).map((s) =>
        s.studentId.toString()
      )
    );

    // 1. Fetch all eligible reports with full population
    const reports = await VerificationReport.find({
      campaignId,
      handoverStatus: "ADMIN_ACCEPTED",
      approvedConclusion: "ELIGIBLE",
      eligibilityForRanking: true,
      isCurrent: true,
      isDeleted: false,
    })
      .populate("applicationId")
      .populate("organizationId", "name code orgType")
      .populate("assignmentId")
      .lean();

    // Secondary lists for complete visibility
    const ineligibleReports = await VerificationReport.find({
      campaignId,
      handoverStatus: "ADMIN_ACCEPTED",
      approvedConclusion: "INELIGIBLE",
      isCurrent: true,
      isDeleted: false,
    })
      .populate("applicationId")
      .populate("organizationId", "name code")
      .lean();

    const unableToVerifyReports = await VerificationReport.find({
      campaignId,
      handoverStatus: "ADMIN_ACCEPTED",
      approvedConclusion: "UNABLE_TO_VERIFY",
      isCurrent: true,
      isDeleted: false,
    })
      .populate("applicationId")
      .populate("organizationId", "name code")
      .lean();

    // Filter candidate list: must have valid active application and not already awarded in THIS campaign
    // (Never exclude students solely for receiving scholarships in prior campaigns)
    const validCandidates = reports.filter((r) => {
      const app = r.applicationId;
      const assign = r.assignmentId;
      if (!app || ["DRAFT", "REJECTED", "WITHDRAWN", "APPROVED"].includes(app.status)) return false;
      if (!isAccountEligibleForFinalAward(app, campaign)) return false;
      if (app.scholarshipId) return false;
      if (existingGrantedStudentIds.has(String(app.studentId))) return false;
      if (!assign || !assign.isCurrent || assign.isDeleted) return false;
      if (campaign.verificationWorkflow !== "LEGACY_DIRECT" &&
          String(app.nomination.organizationId) !== String(assign.organizationId)) return false;
      if (!r.isCurrent || r.isDeleted) return false;
      return true;
    });

    // Aggregate real scholarship history across all campaigns for all visible students
    const allStudentIds = [
      ...validCandidates.map((r) => r.applicationId?.studentId),
      ...ineligibleReports.map((r) => r.applicationId?.studentId),
      ...unableToVerifyReports.map((r) => r.applicationId?.studentId),
    ];
    const historyMap = await this.getStudentScholarshipHistoryMap(allStudentIds, campaignId);

    // 2. Active tie breaker rule determination (only apply if explicitly specified by admin)
    const activeRuleCode = tieBreakRuleCode || null;

    // 3. Compute score and tie breaker score for each candidate strictly from verified assessment
    const evaluatedCandidates = validCandidates.map((r) => {
      const app = r.applicationId;
      const rawScore =
        r.approvedPriorityScore !== null && r.approvedPriorityScore !== undefined
          ? r.approvedPriorityScore
          : (r.adminAcceptedPriorityScore !== null && r.adminAcceptedPriorityScore !== undefined ? r.adminAcceptedPriorityScore : 0);
      const primaryScore = Number(rawScore) || 0;
      const tieBreakScore = activeRuleCode ? this.calculateTieBreakScore({ report: r, application: app }, activeRuleCode) : 0;
      const submittedAt = app?.submittedAt || app?.createdAt || new Date(0);
      const studentIdStr = String(app.studentId);

      return {
        report: r,
        application: app,
        reportId: r._id,
        applicationId: app._id,
        applicationCode: app.applicationCode,
        studentId: app.studentId,
        studentFullName: r.verifiedProfile?.fullName || app.applicantInfo?.fullName || "Chưa có tên",
        gender: r.verifiedProfile?.gender || app.applicantInfo?.gender,
        dob: r.verifiedProfile?.dob || app.applicantInfo?.dob,
        phone: r.verifiedProfile?.phone || app.applicantInfo?.phone || app.guardianInfo?.phone,
        provinceCode: r.verifiedProfile?.residenceProvinceCode || app.applicantInfo?.residenceProvinceCode,
        provinceName: r.verifiedProfile?.residenceProvinceName || app.applicantInfo?.residenceProvinceName,
        wardCode: r.verifiedProfile?.residenceWardCode || app.applicantInfo?.residenceWardCode,
        wardName: r.verifiedProfile?.residenceWardName || app.applicantInfo?.residenceWardName,
        schoolName: r.verifiedSchoolInfo?.schoolName || app.schoolInfo?.schoolName,
        gradeLevel: r.verifiedSchoolInfo?.gradeLevel || app.schoolInfo?.gradeLevel,
        organizationId: r.organizationId?._id,
        organizationName: r.organizationId?.name,
        primaryScore,
        priorityScore: primaryScore,
        scoreBreakdown: r.priorityAssessment?.scoreBreakdown || [],
        verifiedHardshipCategories: r.verifiedHardshipCategories || [],
        conclusionReason: r.conclusionReason || null,
        evidenceCount: Array.isArray(r.evidenceReferences) ? r.evidenceReferences.length : 0,
        tieBreakScore,
        submittedAt,
        criteriaVersion: r.approvedCriteriaVersion || 0,
        acceptedRevisionId: r.adminAcceptedRevisionId || r.currentApprovedRevisionId,
        scholarshipHistory: historyMap.get(studentIdStr) || { ...EMPTY_SCHOLARSHIP_HISTORY, records: [] },
      };
    });

    // 4. Sort candidates: primaryScore DESC -> tieBreakScore DESC.
    // Do NOT alter score or original rank for Admin selection overrides.
    evaluatedCandidates.sort((a, b) => {
      if (b.primaryScore !== a.primaryScore) {
        return b.primaryScore - a.primaryScore;
      }
      if (activeRuleCode && b.tieBreakScore !== a.tieBreakScore) {
        return b.tieBreakScore - a.tieBreakScore;
      }
      return 0;
    });

    // 5. Determine max slot cap bounded by budget & official campaign slots
    const maxSelectableSlots = this.computeSlotCap(
      campaign,
      effectiveFunds,
      existingGrantedStudentIds.size,
      evaluatedCandidates.length,
      customSlots
    );

    // 6. Cutoff tie detection (applies to un-adjusted default ranking so Prompt 05 tie checks hold)
    const rawOverrides = Array.isArray(campaign.selectionOverrides) ? campaign.selectionOverrides : [];
    const overrideMap = new Map(rawOverrides.map((ov) => [String(ov.applicationId), ov]));
    const activeOverridesCount = evaluatedCandidates.filter((c) => overrideMap.has(String(c.applicationId))).length;

    let cutoffTieDetected = false;
    let cutoffTieDetail = null;

    if (activeOverridesCount === 0 && maxSelectableSlots > 0 && maxSelectableSlots < evaluatedCandidates.length) {
      const lastSelected = evaluatedCandidates[maxSelectableSlots - 1];
      const firstNonSelected = evaluatedCandidates[maxSelectableSlots];

      if (lastSelected.primaryScore === firstNonSelected.primaryScore) {
        if (!activeRuleCode || lastSelected.tieBreakScore === firstNonSelected.tieBreakScore) {
          cutoffTieDetected = true;
          const tiedScore = lastSelected.primaryScore;
          const allTiedAtScore = evaluatedCandidates.filter((c) => c.primaryScore === tiedScore);
          cutoffTieDetail = {
            cutoffRank: maxSelectableSlots,
            tiedScore,
            totalTiedCount: allTiedAtScore.length,
            message: `Tồn tại ${allTiedAtScore.length} hồ sơ đồng điểm (${tiedScore} điểm) tại ranh giới suất thứ ${maxSelectableSlots}. Yêu cầu xác nhận quy tắc phụ để phân định.`,
          };
        }
      }
    }

    // 7. Apply immutable base rank & Admin overrides while preserving original systemRecommendation
    const rankedCandidates = evaluatedCandidates.map((c, index) => {
      const rank = index + 1;
      const systemRecommendedStatus = rank <= maxSelectableSlots ? "SELECTED" : "WAITLISTED";
      const override = overrideMap.get(String(c.applicationId)) || null;
      const lockedItem = lockedItemMap.get(String(c.applicationId)) || null;
      const selectionStatus = lockedItem
        ? lockedItem.selectionStatus
        : override
          ? override.targetStatus
          : systemRecommendedStatus;
      const awardAmount = lockedItem
        ? toNum(lockedItem.awardAmount || 0)
        : selectionStatus === "SELECTED"
          ? funds.awardAmountPerStudent
          : 0;
      const selectionSource = lockedItem?.selectionSource || (override ? "ADMIN_ADJUSTED" : "SYSTEM_RECOMMENDED");
      const isAdminAdjusted = selectionSource === "ADMIN_ADJUSTED" || Boolean(override);

      return {
        rank,
        systemRecommendedStatus,
        selectionStatus,
        selectionSource,
        isAdminAdjusted,
        adjustment: override
          ? {
              action: override.action,
              reasonCode: override.reasonCode || null,
              reasonText: override.reasonText,
              adjustedAt: override.adjustedAt,
              adjustedByName: override.adjustedBy?.fullName || "Admin",
            }
          : null,
        awardAmount,
        ...c,
      };
    });

    const selectedCandidates = rankedCandidates.filter((c) => c.selectionStatus === "SELECTED");
    const waitlistCandidates = rankedCandidates.filter((c) => c.selectionStatus === "WAITLISTED");
    const eligibleNotSelectedCandidates = rankedCandidates.filter(
      (c) => c.selectionStatus === "ELIGIBLE_NOT_SELECTED"
    );

    const selectedSlots = selectedCandidates.length;
    const vacantSlots = Math.max(0, maxSelectableSlots - selectedSlots);
    const totalAllocatedAmount = selectedCandidates.length * funds.awardAmountPerStudent;
    const remainingUnallocatedFund = Math.max(0, effectiveFunds.availableFund - totalAllocatedAmount);

    const recommendedReplacement =
      vacantSlots > 0 ? PICKABLE_RECOMMENDATION_SORT(rankedCandidates) : null;

    // Fetch selection adjustment AuditLog history
    const adjustmentLogsRaw = await AuditLog.find({
      targetType: "ScholarshipCampaign",
      targetId: campaignId,
      action: { $in: Object.values(SELECTION_AUDIT_ACTIONS) },
    })
      .populate("actorAdminId", "fullName email")
      .sort({ createdAt: -1 })
      .limit(50)
      .lean();

    const adjustmentHistory = adjustmentLogsRaw.map((log) => ({
      id: String(log._id),
      action: log.action,
      actorName: log.actorAdminId?.fullName || "Admin",
      applicationId: log.afterState?.applicationId || null,
      applicationCode: log.afterState?.applicationCode || null,
      studentFullName: log.afterState?.studentFullName || null,
      previousStatus: log.beforeState?.previousStatus || null,
      newStatus: log.afterState?.newStatus || null,
      reasonCode: log.afterState?.reasonCode || null,
      reasonText: log.afterState?.reasonText || log.afterState?.notes || "",
      createdAt: log.createdAt,
    }));

    return {
      campaign: {
        id: campaign._id,
        title: campaign.title,
        expectedSlots: funds.expectedSlots,
        officialSlotCount: funds.officialSlotCount,
        allowSlotExpansion: funds.allowSlotExpansion,
        awardAmountPerStudent: funds.awardAmountPerStudent,
        isSelectionLocked,
        activeAwardBatchId: activeAwardBatch?._id || campaign.activeAwardBatchId || null,
      },
      funds: {
        ...funds,
        totalAllocatedAmount,
        remainingUnallocatedFund,
      },
      tieBreaker: {
        activeRuleCode,
        configuredRules: campaign.tieBreakRules || [],
      },
      allocation: {
        totalEligible: rankedCandidates.length,
        maxSelectableSlots,
        selectedSlots,
        selectedCount: selectedCandidates.length,
        vacantSlots,
        waitlistCount: waitlistCandidates.length,
        eligibleNotSelectedCount: eligibleNotSelectedCandidates.length,
        adjustedCount: rankedCandidates.filter((c) => c.isAdminAdjusted).length,
        totalAllocatedAmount,
        remainingUnallocatedFund,
        recommendedReplacement,
        cutoffTieDetected,
        cutoffTieDetail,
      },
      reasonOptions: SELECTION_ADJUSTMENT_REASONS,
      adjustmentHistory,
      candidates: rankedCandidates,
      ineligibleCandidates: ineligibleReports.map((r) => ({
        reportId: r._id,
        applicationId: r.applicationId?._id,
        applicationCode: r.applicationId?.applicationCode,
        studentId: r.applicationId?.studentId,
        studentFullName: r.verifiedProfile?.fullName || r.applicationId?.applicantInfo?.fullName,
        organizationName: r.organizationId?.name,
        conclusionReason: r.conclusionReason,
        approvedConclusion: "INELIGIBLE",
        scholarshipHistory:
          historyMap.get(String(r.applicationId?.studentId || "")) || { ...EMPTY_SCHOLARSHIP_HISTORY, records: [] },
      })),
      unableToVerifyCandidates: unableToVerifyReports.map((r) => ({
        reportId: r._id,
        applicationId: r.applicationId?._id,
        applicationCode: r.applicationId?.applicationCode,
        studentId: r.applicationId?.studentId,
        studentFullName: r.verifiedProfile?.fullName || r.applicationId?.applicantInfo?.fullName,
        organizationName: r.organizationId?.name,
        conclusionReason: r.conclusionReason,
        approvedConclusion: "UNABLE_TO_VERIFY",
        scholarshipHistory:
          historyMap.get(String(r.applicationId?.studentId || "")) || { ...EMPTY_SCHOLARSHIP_HISTORY, records: [] },
      })),
    };
  }

  /**
   * 2b. GET /api/admin/campaigns/:campaignId/awards/students/:studentId/history
   * Detailed scholarship award history for a specific student across campaigns
   */
  async getStudentScholarshipHistory(studentId, campaignId = null) {
    if (!studentId || !mongoose.Types.ObjectId.isValid(studentId)) {
      throw validationError("Mã học sinh không hợp lệ");
    }
    const student = await User.findById(studentId).select("fullName email phone").lean();
    if (!student) throw NOT_FOUND("Không tìm thấy thông tin học sinh");

    const map = await this.getStudentScholarshipHistoryMap([studentId], campaignId);
    const summary = map.get(String(studentId)) || { ...EMPTY_SCHOLARSHIP_HISTORY, records: [] };

    return {
      student: {
        id: student._id,
        fullName: student.fullName,
        email: student.email,
      },
      ...summary,
    };
  }

  /**
   * 2c. POST /api/admin/campaigns/:campaignId/awards/adjust-selection
   * Admin pre-lock adjustment of selection list with mandatory reason, budget guard, and AuditLog
   */
  async adjustCandidateSelection(adminUserId, campaignId, payload = {}) {
    await assertLegacyAwardCampaign(campaignId);
    const {
      applicationId,
      action,
      reasonCode = null,
      reasonText = "",
      tieBreakRuleCode = null,
    } = payload;

    if (!applicationId || !mongoose.Types.ObjectId.isValid(applicationId)) {
      throw validationError("Vui lòng chọn hồ sơ cần điều chỉnh");
    }

    if (!SELECTION_TARGET_BY_ACTION[action]) {
      throw validationError("Thao tác điều chỉnh không hợp lệ");
    }

    const campaign = await ScholarshipCampaign.findById(campaignId);
    if (!campaign) throw NOT_FOUND("Chiến dịch học bổng không tồn tại");

    // Lock check: strictly forbidden after selection list is locked into an active award batch
    const activeBatch = await ScholarshipAwardBatch.findOne({
      campaignId,
      status: { $in: ["LOCKED", "READY_FOR_DISBURSEMENT", "PROCESSING", "PARTIALLY_COMPLETED"] },
      isDeleted: false,
    }).lean();

    if (campaign.activeAwardBatchId || activeBatch) {
      throw new AppError(
        "Danh sách xét chọn đã được chốt và khóa quỹ. Vui lòng thực hiện quy trình mở khóa có kiểm soát trước khi điều chỉnh.",
        "SELECTION_LOCKED_BY_BATCH",
        409
      );
    }

    // Validate reason requirement
    const normalizedCode = reasonCode ? String(reasonCode).trim().toUpperCase() : null;
    const defaultCodeLabel = normalizedCode ? SELECTION_ADJUSTMENT_REASON_MAP[normalizedCode] : null;
    let resolvedReasonText = String(reasonText || "").trim();
    if (!resolvedReasonText && defaultCodeLabel && normalizedCode !== "OTHER") {
      resolvedReasonText = defaultCodeLabel;
    }

    const isRemovalAction = action === "MOVE_TO_WAITLIST" || action === "EXCLUDE_THIS_ROUND";
    if (isRemovalAction) {
      if (!resolvedReasonText || resolvedReasonText.length < 3) {
        throw validationError("Khi chuyển hoặc loại học sinh khỏi danh sách được chọn, bắt buộc nhập lý do (tối thiểu 3 ký tự).");
      }
    } else if (!resolvedReasonText) {
      resolvedReasonText =
        action === "PROMOTE_FROM_WAITLIST"
          ? "Admin xác nhận đưa ứng viên dự phòng vào thay thế suất học bổng còn trống"
          : "Admin khôi phục học sinh vào danh sách được chọn";
    }

    const currentRanking = await this.getCandidatesAndRanking(campaignId, { tieBreakRuleCode });
    const candidate = currentRanking.candidates.find(
      (c) => String(c.applicationId) === String(applicationId)
    );
    if (!candidate) {
      throw validationError("Hồ sơ không thuộc danh sách ứng viên đủ điều kiện xét chọn của chiến dịch này");
    }

    // Never replace or adjust a student who has already been successfully granted scholarship in this campaign
    const [existingCampaignScholarship, successfulBatchItem] = await Promise.all([
      Scholarship.findOne({
        campaignId,
        studentId: candidate.studentId,
        status: { $ne: "REVOKED" },
      }).lean(),
      ScholarshipAwardBatchItem.findOne({
        campaignId,
        studentId: candidate.studentId,
        disbursementStatus: "SUCCESS",
        isDeleted: false,
      }).lean(),
    ]);

    if (existingCampaignScholarship || successfulBatchItem) {
      throw new AppError(
        "Học sinh này đã được cấp học bổng thành công trong chiến dịch, không thể thay thế hoặc điều chỉnh.",
        "ALREADY_DISBURSED_STUDENT",
        409
      );
    }

    const targetStatus = SELECTION_TARGET_BY_ACTION[action];

    // Transition checks
    if (action === "MOVE_TO_WAITLIST" && candidate.selectionStatus !== "SELECTED") {
      throw validationError("Chỉ có thể chuyển sang dự phòng đối với học sinh đang nằm trong danh sách được chọn");
    }
    if (action === "EXCLUDE_THIS_ROUND" && candidate.selectionStatus === "ELIGIBLE_NOT_SELECTED") {
      throw validationError("Học sinh này đã được đánh dấu không lựa chọn trong đợt này");
    }
    if (action === "PROMOTE_FROM_WAITLIST" && candidate.selectionStatus !== "WAITLISTED") {
      throw validationError("Chỉ có thể đề xuất thay thế đối với ứng viên đang ở danh sách dự phòng");
    }
    if (action === "RESTORE_TO_SELECTED" && candidate.selectionStatus === "SELECTED") {
      throw validationError("Học sinh này hiện đã nằm trong danh sách được chọn");
    }

    // Strict slot and budget guard before adding into SELECTED
    const maxSlots = currentRanking.allocation.maxSelectableSlots;
    const currentSelectedCount = currentRanking.allocation.selectedCount;
    const awardAmountPerStudent = currentRanking.funds.awardAmountPerStudent;
    const availableFund = currentRanking.funds.availableFund;

    if (targetStatus === "SELECTED" && candidate.selectionStatus !== "SELECTED") {
      const nextSelectedCount = currentSelectedCount + 1;
      const nextAllocatedAmount = nextSelectedCount * awardAmountPerStudent;
      if (nextSelectedCount > maxSlots || nextAllocatedAmount > availableFund) {
        throw validationError(
          `Không thể thêm học sinh vào danh sách được chọn vì sẽ vượt giới hạn ${maxSlots} suất hoặc nguồn quỹ khả dụng (${availableFund.toLocaleString("vi-VN")} đ). Vui lòng chuyển bớt một học sinh khác sang dự phòng trước khi bổ sung.`
        );
      }
    }

    // Apply override on campaign.selectionOverrides without touching verified scores or rank
    const nextOverrides = (campaign.selectionOverrides || []).filter(
      (ov) => String(ov.applicationId) !== String(applicationId)
    );
    nextOverrides.push({
      applicationId: candidate.applicationId,
      action,
      reasonCode: normalizedCode,
      reasonText: resolvedReasonText,
      targetStatus,
      adjustedBy: adminUserId,
      adjustedAt: new Date(),
    });

    campaign.selectionOverrides = nextOverrides;
    campaign.updatedBy = adminUserId;
    await campaign.save();

    const updatedRanking = await this.getCandidatesAndRanking(campaignId, { tieBreakRuleCode });

    await audit({
      actorUserId: adminUserId,
      actorType: "ADMIN",
      action: SELECTION_AUDIT_ACTIONS[action],
      targetType: "ScholarshipCampaign",
      targetId: campaign._id,
      beforeState: {
        applicationId: String(candidate.applicationId),
        applicationCode: candidate.applicationCode,
        studentId: String(candidate.studentId),
        studentFullName: candidate.studentFullName,
        rank: candidate.rank,
        primaryScore: candidate.primaryScore,
        previousStatus: candidate.selectionStatus,
        selectedCount: currentSelectedCount,
        totalAllocatedAmount: currentRanking.allocation.totalAllocatedAmount,
      },
      afterState: {
        applicationId: String(candidate.applicationId),
        applicationCode: candidate.applicationCode,
        studentId: String(candidate.studentId),
        studentFullName: candidate.studentFullName,
        rank: candidate.rank,
        primaryScore: candidate.primaryScore,
        newStatus: targetStatus,
        action,
        reasonCode: normalizedCode,
        reasonText: resolvedReasonText,
        selectedCount: updatedRanking.allocation.selectedCount,
        totalAllocatedAmount: updatedRanking.allocation.totalAllocatedAmount,
        notes: resolvedReasonText,
      },
      notes: resolvedReasonText,
    });

    // When removing from SELECTED creates a vacancy, suggest the highest-ranked eligible WAITLISTED candidate
    const recommendedReplacement =
      isRemovalAction && updatedRanking.allocation.vacantSlots > 0
        ? PICKABLE_RECOMMENDATION_SORT(updatedRanking.candidates, applicationId)
        : null;

    const adjustedCandidate = updatedRanking.candidates.find(
      (c) => String(c.applicationId) === String(applicationId)
    );

    const actionMessageMap = {
      MOVE_TO_WAITLIST: `Đã chuyển ${candidate.studentFullName} sang danh sách dự phòng`,
      EXCLUDE_THIS_ROUND: `Đã chuyển ${candidate.studentFullName} khỏi danh sách xét chọn đợt này`,
      PROMOTE_FROM_WAITLIST: `Đã bổ sung ${candidate.studentFullName} thay thế suất học bổng còn trống`,
      RESTORE_TO_SELECTED: `Đã khôi phục ${candidate.studentFullName} vào danh sách được chọn`,
    };

    return {
      message: actionMessageMap[action],
      adjustedCandidate,
      recommendedReplacement,
      rankingData: updatedRanking,
    };
  }

  /**
   * 3. POST /api/admin/campaigns/:campaignId/awards/preview
   */
  async previewAwardBatch(adminUserId, campaignId, payload = {}) {
    await assertLegacyAwardCampaign(campaignId);
    return this.getCandidatesAndRanking(campaignId, payload);
  }

  /**
   * 4. POST /api/admin/campaigns/:campaignId/awards/batches
   * Locks the final selection list and reserves budget atomically
   */
  async createAndLockAwardBatch(adminUserId, campaignId, payload = {}) {
    await assertLegacyAwardCampaign(campaignId);
    const {
      batchName = "Đợt xét chọn và giải ngân chính thức",
      tieBreakRuleCode = null,
      customSlots = null,
      notes = null,
      idempotencyKey = null,
    } = payload;

    // Idempotency check with payload validation
    if (idempotencyKey) {
      const existingBatch = await ScholarshipAwardBatch.findOne({ idempotencyKey });
      if (existingBatch) {
        if (String(existingBatch.campaignId) !== String(campaignId)) {
          throw new AppError("idempotencyKey đã được sử dụng cho chiến dịch khác", "IDEMPOTENCY_PAYLOAD_MISMATCH", 409);
        }
        const existingTieBreak = existingBatch.tieBreakRuleApplied?.ruleCode || null;
        const requestedTieBreak = tieBreakRuleCode || null;
        const slotsMismatch =
          customSlots !== null &&
          customSlots !== undefined &&
          existingBatch.selectedCount !== Number(customSlots);
        const tieBreakMismatch = requestedTieBreak && existingTieBreak !== requestedTieBreak;
        if (slotsMismatch || tieBreakMismatch) {
          throw new AppError(
            "idempotencyKey đã tồn tại nhưng payload yêu cầu không khớp với đợt trước",
            "IDEMPOTENCY_PAYLOAD_MISMATCH",
            409
          );
        }
        return existingBatch;
      }
    }

    // Check campaign and existing active award batch
    const campaign = await ScholarshipCampaign.findById(campaignId);
    if (!campaign) throw NOT_FOUND("Chiến dịch học bổng không tồn tại");

    const existingActiveBatch = await ScholarshipAwardBatch.findOne({
      campaignId,
      status: { $in: ["LOCKED", "READY_FOR_DISBURSEMENT", "PROCESSING", "PARTIALLY_COMPLETED"] },
      isDeleted: false,
    });
    if (existingActiveBatch) {
      throw validationError(
        `Chiến dịch đã có một đợt xét chọn đang hoạt động (${existingActiveBatch.batchCode} - ${existingActiveBatch.status}). Vui lòng hoàn thành hoặc hủy đợt trước khi tạo đợt mới.`
      );
    }

    // Fetch ranked candidates and check cutoff ties
    const rankingData = await this.getCandidatesAndRanking(campaignId, {
      tieBreakRuleCode,
      customSlots,
    });

    if (rankingData.allocation.cutoffTieDetected) {
      throw validationError(
        rankingData.allocation.cutoffTieDetail?.message ||
          "Tồn tại hồ sơ đồng điểm tại ranh giới suất cuối cùng. Vui lòng xác nhận quy tắc xử lý đồng điểm hợp lệ trước khi chốt danh sách."
      );
    }

    const selectedCandidates = rankingData.candidates.filter((c) => c.selectionStatus === "SELECTED");
    if (selectedCandidates.length === 0) {
      throw validationError("Không có ứng viên nào đủ điều kiện hoặc số suất xét chọn bằng 0");
    }
    if (selectedCandidates.length > rankingData.allocation.maxSelectableSlots) {
      throw validationError(
        `Số suất được chọn (${selectedCandidates.length}) vượt quá giới hạn tối đa cho phép (${rankingData.allocation.maxSelectableSlots} suất)`
      );
    }

    const totalAllocatedAmount = selectedCandidates.length * rankingData.funds.awardAmountPerStudent;
    if (totalAllocatedAmount > rankingData.funds.availableFund) {
      throw validationError(
        `Tổng ngân sách dự kiến cấp (${totalAllocatedAmount.toLocaleString("vi-VN")} đ) vượt quá ngân sách khả dụng (${rankingData.funds.availableFund.toLocaleString("vi-VN")} đ)`
      );
    }
    const totalAllocatedAmountDec = toDec(totalAllocatedAmount);

    const session = await mongoose.startSession();

    try {
      return await session.withTransaction(async () => {
        // 1. Invariant & Conditional Update on Campaign budget + Concurrency guard
        const { approvedPendingRefund } = await getCampaignPendingDonationRefunds(campaign._id, session);
        const netCurrentFunding = {
          $subtract: [
            { $ifNull: ["$fundedAmount", 0] },
            {
              $add: [
                { $ifNull: ["$refundedAmount", 0] },
                toDec(approvedPendingRefund),
              ],
            },
          ],
        };
        const officialFunding = { $ifNull: ["$officialEligibleFunding", "$fundedAmount"] };
        const currentlyAllocatableFunding = { $min: [officialFunding, netCurrentFunding] };

        const allocatedResult = await ScholarshipCampaign.updateOne(
          {
            _id: campaign._id,
            activeAwardBatchId: null,
            awardStatus: { $nin: ["BATCH_LOCKED", "DISBURSED"] },
            $expr: {
              $gte: [
                {
                  $subtract: [currentlyAllocatableFunding, "$allocatedAmount"],
                },
                totalAllocatedAmountDec,
              ],
            },
          },
          {
            $inc: { allocatedAmount: totalAllocatedAmountDec },
            $set: { awardStatus: "BATCH_LOCKED" },
          },
          { session }
        );

        if (allocatedResult.modifiedCount !== 1) {
          const fresh = await ScholarshipCampaign.findById(campaign._id).session(session);
          if (fresh && fresh.activeAwardBatchId) {
            throw new AppError(
              "Chiến dịch đã được một Admin khác khóa ngân sách xét chọn hoặc đang có đợt hoạt động",
              "CONCURRENT_BATCH_LOCK_CONFLICT",
              409
            );
          }
          throw new AppError(
            "Ngân sách khả dụng của chiến dịch không đủ để phân bổ số suất học bổng yêu cầu",
            "INSUFFICIENT_CAMPAIGN_FUND",
            409
          );
        }

        // 2. Generate Batch Code
        const latestBatch = await ScholarshipAwardBatch.findOne({ campaignId })
          .sort({ version: -1 })
          .session(session);
        const nextVersion = latestBatch ? latestBatch.version + 1 : 1;
        const timestampSuffix = Date.now().toString().slice(-6);
        const batchCode = `SAB-${campaign._id.toString().slice(-4).toUpperCase()}-V${nextVersion}-${timestampSuffix}`;

        // 3. Compute Snapshot Hash
        const snapshotItems = rankingData.candidates.map((c) => ({
          applicationId: c.applicationId,
          studentId: c.studentId,
          rank: c.rank,
          selectionStatus: c.selectionStatus,
          selectionSource: c.selectionSource || "SYSTEM_RECOMMENDED",
          adjustmentAction: c.adjustment?.action || null,
          adjustmentReason: c.adjustment?.reasonText || null,
          primaryScore: Number(c.primaryScore ?? c.priorityScore ?? 0),
          tieBreakScore: c.tieBreakScore,
          awardAmount: c.awardAmount,
        }));
        const snapshotHash = computeSnapshotHash(snapshotItems);

        // 4. Create ScholarshipAwardBatch
        const [batch] = await ScholarshipAwardBatch.create(
          [
            {
              campaignId,
              batchCode,
              batchName: batchName.trim(),
              version: nextVersion,
              policyVersion: campaign.priorityPolicyVersion || 0,
              tieBreakRuleApplied: {
                ruleCode: rankingData.tieBreaker.activeRuleCode || null,
                label: rankingData.tieBreaker.activeRuleCode || null,
                confirmedByAdminId: adminUserId,
                confirmedAt: new Date(),
              },
              candidateCount: rankingData.candidates.length,
              selectedCount: selectedCandidates.length,
              waitlistCount: rankingData.allocation.waitlistCount,
              eligibleNotSelectedCount: rankingData.allocation.eligibleNotSelectedCount ?? 0,
              awardAmountPerStudent: toDec(rankingData.funds.awardAmountPerStudent),
              totalAllocatedAmount: totalAllocatedAmountDec,
              status: "LOCKED",
              snapshotHash,
              rankingSnapshot: snapshotItems,
              notes: notes ? notes.trim() : null,
              idempotencyKey: idempotencyKey || null,
              lockedAt: new Date(),
              lockedBy: adminUserId,
              createdBy: adminUserId,
            },
          ],
          { session }
        );

        // 5. Create ScholarshipAwardBatchItems
        const batchItems = rankingData.candidates.map((c) => ({
          batchId: batch._id,
          campaignId,
          applicationId: c.applicationId,
          studentId: c.studentId,
          reportId: c.reportId,
          acceptedRevisionId: c.acceptedRevisionId,
          priorityScore: Number(c.primaryScore ?? c.priorityScore ?? 0),
          scoreBreakdown: c.scoreBreakdown,
          tieBreakScore: c.tieBreakScore,
          rank: c.rank,
          selectionStatus: c.selectionStatus,
          selectionSource: c.selectionSource || "SYSTEM_RECOMMENDED",
          adjustmentAction: c.adjustment?.action || null,
          adjustmentReason: c.adjustment?.reasonText || null,
          awardAmount: toDec(c.awardAmount),
          disbursementStatus: "PENDING",
          snapshot: {
            studentFullName: c.studentFullName,
            provinceName: c.provinceName,
            wardName: c.wardName,
            schoolName: c.schoolName,
            gradeLevel: c.gradeLevel,
            organizationName: c.organizationName,
            selectionSource: c.selectionSource || "SYSTEM_RECOMMENDED",
            adjustment: c.adjustment || null,
          },
        }));

        await ScholarshipAwardBatchItem.insertMany(batchItems, { session });

        // 6. Update Campaign active award batch reference
        await ScholarshipCampaign.findByIdAndUpdate(
          campaign._id,
          { $set: { activeAwardBatchId: batch._id } },
          { session }
        );

        // 7. Audit log
        await audit({
          actorUserId: adminUserId,
          actorType: "ADMIN",
          action: "SCHOLARSHIP_AWARD_BATCH_LOCKED",
          targetType: "ScholarshipAwardBatch",
          targetId: batch._id,
          afterState: {
            batchCode: batch.batchCode,
            selectedCount: batch.selectedCount,
            totalAllocatedAmount: batch.totalAllocatedAmount.toString(),
            snapshotHash,
          },
          notes: `Đã chốt danh sách xét chọn gồm ${batch.selectedCount} suất học bổng`,
          session,
        });

        return batch;
      });
    } catch (err) {
      if (
        err.code === 112 ||
        (err.name === "MongoServerError" && err.code === 112) ||
        (typeof err.hasErrorLabel === "function" && err.hasErrorLabel("TransientTransactionError")) ||
        (typeof err.message === "string" && err.message.includes("WriteConflict"))
      ) {
        throw new AppError(
          "Chiến dịch đã được một Admin khác khóa ngân sách xét chọn hoặc đang có đợt hoạt động (xung đột đồng thời)",
          "CONCURRENT_BATCH_LOCK_CONFLICT",
          409
        );
      }
      throw err;
    } finally {
      await session.endSession();
    }
  }

  /**
   * 5. POST /api/admin/scholarship-award-batches/:batchId/schedule
   * Sets scheduled disbursement date/time in Vietnam timezone
   */
  async scheduleDisbursement(adminUserId, batchId, payload = {}) {
    await assertLegacyAwardBatch(batchId);
    const { disbursementScheduledAt, notes = null } = payload;
    if (!disbursementScheduledAt) {
      throw validationError("Vui lòng chọn ngày giờ tổ chức trao học bổng");
    }

    const scheduledDate = new Date(disbursementScheduledAt);
    if (isNaN(scheduledDate.getTime())) {
      throw validationError("Ngày giờ dự kiến giải ngân không hợp lệ");
    }

    const batch = await ScholarshipAwardBatch.findById(batchId);
    if (!batch || batch.isDeleted) throw NOT_FOUND("Đợt xét chọn không tồn tại");

    if (batch.status !== "LOCKED" && batch.status !== "READY_FOR_DISBURSEMENT") {
      throw validationError(`Chỉ có thể lên lịch cho đợt đã khóa (trạng thái hiện tại: ${batch.status})`);
    }

    batch.disbursementScheduledAt = scheduledDate;
    batch.status = "READY_FOR_DISBURSEMENT";
    if (notes) batch.notes = notes.trim();
    batch.updatedBy = adminUserId;
    await batch.save();

    await audit({
      actorUserId: adminUserId,
      actorType: "ADMIN",
      action: "SCHOLARSHIP_AWARD_DISBURSEMENT_SCHEDULED",
      targetType: "ScholarshipAwardBatch",
      targetId: batch._id,
      afterState: {
        disbursementScheduledAt: scheduledDate,
        status: batch.status,
      },
      notes: `Đã đặt lịch trao học bổng: ${scheduledDate.toISOString()}`,
    });

    return batch;
  }

  /**
   * 6. POST /api/admin/scholarship-award-batches/:batchId/execute
   * Executes bulk scholarship disbursement for all SELECTED items
   */
  async executeBulkDisbursement(adminUserId, batchId, payload = {}) {
    const { isConfirmed } = payload;
    if (isConfirmed !== true) {
      throw validationError("Vui lòng xác nhận thực hiện giải ngân đồng loạt cho toàn bộ đợt");
    }
    const workflowBatch = await ScholarshipAwardBatch.findById(batchId).select("awardWorkflow campaignId isDeleted").lean();
    if (!workflowBatch || workflowBatch.isDeleted) throw NOT_FOUND("Đợt xét chọn không tồn tại");
    if (workflowBatch.awardWorkflow === "CAMPAIGN_NOMINATION") {
      return this.executeNominationAwardBatch(adminUserId, batchId);
    }
    await assertLegacyAwardBatch(batchId);

    // Generate worker lease credentials
    const workerId = `${adminUserId}_${Date.now()}_${crypto.randomBytes(4).toString("hex")}`;
    const leaseDurationMs = 5 * 60 * 1000;
    const initialLeaseExpiresAt = new Date(Date.now() + leaseDurationMs);

    // Atomic status transition to PROCESSING with lease ownership & fencing token increment
    const batch = await ScholarshipAwardBatch.findOneAndUpdate(
      {
        _id: batchId,
        status: { $in: ["LOCKED", "READY_FOR_DISBURSEMENT", "PARTIALLY_COMPLETED"] },
        isDeleted: false,
      },
      {
        $set: {
          status: "PROCESSING",
          updatedBy: adminUserId,
          "disbursementLease.leaseOwnerId": workerId,
          "disbursementLease.heartbeatAt": new Date(),
          "disbursementLease.leaseExpiresAt": initialLeaseExpiresAt,
        },
        $inc: {
          disbursementFencingToken: 1,
          "disbursementLease.fencingToken": 1,
        },
      },
      { returnDocument: "after" }
    );

    if (!batch) {
      const current = await ScholarshipAwardBatch.findById(batchId);
      if (!current) throw NOT_FOUND("Đợt xét chọn không tồn tại");
      throw validationError(
        `Không thể thực hiện giải ngân. Đợt đang ở trạng thái ${current.status} hoặc đang có tiến trình xử lý khác.`
      );
    }

    const currentFencingToken = batch.disbursementFencingToken;

    // Verify scheduled date has arrived (Strict rule: no bypass via allowEarlyDisbursement)
    if (batch.disbursementScheduledAt && new Date() < new Date(batch.disbursementScheduledAt)) {
      const originalStatus = batch.disbursementScheduledAt ? "READY_FOR_DISBURSEMENT" : "LOCKED";
      await ScholarshipAwardBatch.findByIdAndUpdate(batch._id, {
        $set: {
          status: originalStatus,
          "disbursementLease.leaseOwnerId": null,
          "disbursementLease.leaseExpiresAt": null,
        },
      });
      throw validationError(
        `Chưa đến thời gian trao học bổng đã lên lịch (${new Date(batch.disbursementScheduledAt).toLocaleString("vi-VN")}). Nếu cần thay đổi thời gian trao học bổng, vui lòng cập nhật lại lịch trình qua quy trình chính thức.`
      );
    }

    const campaign = await ScholarshipCampaign.findById(batch.campaignId);
    if (!campaign) throw NOT_FOUND("Chiến dịch học bổng không tồn tại");

    // Fetch items requiring disbursement (strictly PENDING or FAILED; never BUDGET_RELEASED)
    const items = await ScholarshipAwardBatchItem.find({
      batchId: batch._id,
      selectionStatus: "SELECTED",
      disbursementStatus: { $in: ["PENDING", "FAILED"] },
    });

    let successCount = 0;
    let failedCount = 0;
    let totalDisbursedNum = 0;
    const itemResults = [];
    const now = new Date();
    const year = now.getFullYear();

    for (const item of items) {
      const itemSession = await mongoose.startSession();
      try {
        const scholarship = await itemSession.withTransaction(async () => {
          // 0. Fencing check: verify this worker still holds the valid lease and fencing token
          const leaseVerification = await ScholarshipAwardBatch.findOne({
            _id: batch._id,
            status: "PROCESSING",
            disbursementFencingToken: currentFencingToken,
          }).session(itemSession);

          if (!leaseVerification) {
            throw new AppError(
              "Tiến trình giải ngân đã mất quyền xử lý (lease expired hoặc fencing token đã bị thu hồi bởi đợt khôi phục).",
              "DISBURSEMENT_LEASE_LOST",
              409
            );
          }

          // Heartbeat renewal: extend lease duration
          await ScholarshipAwardBatch.updateOne(
            { _id: batch._id, disbursementFencingToken: currentFencingToken },
            {
              $set: {
                "disbursementLease.heartbeatAt": new Date(),
                "disbursementLease.leaseExpiresAt": new Date(Date.now() + leaseDurationMs),
              },
            }
          ).session(itemSession);

          // 0. Verify application account ownership status and active STUDENT account before granting
          const appDoc = await ScholarshipApplication.findById(item.applicationId)
            .select("studentId nomination").session(itemSession).lean();
          if (!isAccountEligibleForFinalAward(appDoc, campaign) || String(appDoc.studentId) !== String(item.studentId)) {
            throw new AppError(
              "Hồ sơ học sinh chưa hoàn tất xác minh chủ sở hữu tài khoản, không thể cấp học bổng.",
              "STUDENT_ACCOUNT_UNVERIFIED_FOR_AWARD",
              409
            );
          }
          const studentDoc = await User.findById(item.studentId).select("role status isDeleted").session(itemSession).lean();
          if (!studentDoc || studentDoc.isDeleted || studentDoc.role !== "STUDENT" || studentDoc.status !== "ACTIVE") {
            throw new AppError(
              "Tài khoản học sinh không hợp lệ hoặc chưa được kích hoạt hoạt động.",
              "STUDENT_ACCOUNT_INVALID_FOR_AWARD",
              409
            );
          }

          // 1. Idempotency & duplicate check per student in campaign
          const existingStudentScholarship = await Scholarship.findOne({
            campaignId: batch.campaignId,
            studentId: item.studentId,
            status: { $ne: "REVOKED" },
          }).session(itemSession);

          if (existingStudentScholarship && String(existingStudentScholarship.applicationId) !== String(item.applicationId)) {
            throw new AppError(
              `Học sinh đã nhận học bổng trong chiến dịch này (Mã học bổng: ${existingStudentScholarship.code}). Không thể cấp thêm suất thứ hai.`,
              "DUPLICATE_CAMPAIGN_SCHOLARSHIP_GRANT",
              409
            );
          }

          const existingScholarship = await Scholarship.findOne({
            campaignId: batch.campaignId,
            applicationId: item.applicationId,
          }).session(itemSession);

          let scholarship = existingScholarship;

          if (!scholarship) {
            const randHex = crypto.randomBytes(2).toString("hex").toUpperCase();
            const scholarshipCode = `SCH-${year}-${randHex}`;
            const awardAmount = item.awardAmount;

            const created = await Scholarship.create(
              [
                {
                  campaignId: batch.campaignId,
                  applicationId: item.applicationId,
                  studentId: item.studentId,
                  code: scholarshipCode,
                  allocatedAmount: awardAmount,
                  remainingAmount: awardAmount,
                  validFrom: now,
                  expiresAt: new Date(
                    now.getTime() + (campaign.entitlementValidityDays || 180) * 86400000
                  ),
                  benefitScope: "ALL_COURSES",
                  status: "ACTIVE",
                },
              ],
              { session: itemSession }
            );
            scholarship = created[0];

            // Update application status to APPROVED
            await ScholarshipApplication.findByIdAndUpdate(
              item.applicationId,
              {
                $set: {
                  status: "APPROVED",
                  scholarshipId: scholarship._id,
                  approvedAt: now,
                  approvedBy: adminUserId,
                },
              },
              { session: itemSession }
            );
          }

          // 2. Update Batch Item
          await ScholarshipAwardBatchItem.updateOne(
            { _id: item._id },
            { $set: {
              scholarshipId: scholarship._id,
              scholarshipCode: scholarship.code,
              disbursementStatus: "SUCCESS",
              disbursedAt: now,
              failureReason: null,
            } },
            { session: itemSession }
          );
          return scholarship;
        });

        successCount++;
        totalDisbursedNum += toNum(item.awardAmount);
        itemResults.push({
          itemId: item._id,
          applicationId: item.applicationId,
          studentId: item.studentId,
          scholarshipCode: scholarship.code,
          status: "SUCCESS",
        });

        // Notify student outside transaction
        try {
          await Notification.create({
            userId: item.studentId,
            type: "SCHOLARSHIP_GRANTED",
            title: "Học bổng đã được giải ngân thành công",
            message: `Chúc mừng bạn! Suất học bổng trị giá ${toNum(item.awardAmount).toLocaleString("vi-VN")} đ thuộc chiến dịch "${campaign.title}" đã được cấp thành công vào tài khoản của bạn (Mã học bổng: ${scholarship.code}).`,
            data: {
              campaignId: batch.campaignId,
              applicationId: item.applicationId,
              scholarshipId: scholarship._id,
              scholarshipCode: scholarship.code,
            },
          });
        } catch {
          // Non-blocking notification
        }
      } catch (itemErr) {
        failedCount++;
        item.disbursementStatus = "FAILED";
        item.failureReason = itemErr.message || "Lỗi xử lý cấp học bổng";
        item.retryCount = (item.retryCount || 0) + 1;
        await item.save();

        itemResults.push({
          itemId: item._id,
          applicationId: item.applicationId,
          studentId: item.studentId,
          status: "FAILED",
          error: itemErr.message,
        });
      } finally {
        await itemSession.endSession();
      }
    }

    // Determine final batch status
    const allSelectedItems = await ScholarshipAwardBatchItem.find({
      batchId: batch._id,
      selectionStatus: "SELECTED",
    });
    const finalSuccessCount = allSelectedItems.filter((i) => i.disbursementStatus === "SUCCESS").length;
    const finalFailedCount = allSelectedItems.filter((i) => i.disbursementStatus === "FAILED").length;

    const isFullyCompleted = finalSuccessCount === allSelectedItems.length;
    batch.status = isFullyCompleted ? "COMPLETED" : "PARTIALLY_COMPLETED";
    batch.disbursedAt = now;
    batch.disbursedBy = adminUserId;
    batch.disbursementSummary = {
      totalTarget: allSelectedItems.length,
      successCount: finalSuccessCount,
      failedCount: finalFailedCount,
      totalDisbursedAmount: toDec(totalDisbursedNum),
      completedAt: isFullyCompleted ? now : null,
    };
    batch.disbursementLease = {
      leaseOwnerId: null,
      fencingToken: currentFencingToken,
      heartbeatAt: now,
      leaseExpiresAt: null,
    };
    await batch.save();

    // Update campaign awardStatus & reset activeAwardBatchId if fully completed
    await ScholarshipCampaign.findByIdAndUpdate(campaign._id, {
      $set: {
        activeAwardBatchId: isFullyCompleted ? null : batch._id,
        awardStatus: isFullyCompleted ? "DISBURSED" : "PARTIALLY_DISBURSED",
      },
    });

    await audit({
      actorUserId: adminUserId,
      actorType: "ADMIN",
      action: "SCHOLARSHIP_AWARD_BULK_DISBURSEMENT_EXECUTED",
      targetType: "ScholarshipAwardBatch",
      targetId: batch._id,
      afterState: {
        status: batch.status,
        successCount: finalSuccessCount,
        failedCount: finalFailedCount,
        totalDisbursedAmount: totalDisbursedNum,
      },
      notes: `Đã giải ngân thành công ${finalSuccessCount}/${allSelectedItems.length} suất học bổng`,
    });

    return {
      batchId: batch._id,
      status: batch.status,
      totalTarget: allSelectedItems.length,
      successCount: finalSuccessCount,
      failedCount: finalFailedCount,
      totalDisbursedAmount: totalDisbursedNum,
      itemResults,
    };
  }

  /**
   * 7. POST /api/admin/scholarship-award-batches/:batchId/unlock
   * Controlled unlock and cancellation of a locked/scheduled batch
   */
  async unlockOrCancelAwardBatch(adminUserId, batchId, payload = {}) {
    const { reason } = payload;
    const trimmedReason = (reason || "").trim();
    if (!trimmedReason || trimmedReason.length < 5) {
      throw validationError("Vui lòng nhập lý do cụ thể để mở khóa/hủy đợt xét chọn (tối thiểu 5 ký tự)");
    }

    const workflowBatch = await ScholarshipAwardBatch.findById(batchId).select("awardWorkflow isDeleted").lean();
    if (!workflowBatch || workflowBatch.isDeleted) throw NOT_FOUND("Đợt xét chọn không tồn tại");
    if (workflowBatch.awardWorkflow === "CAMPAIGN_NOMINATION") {
      return this.unlockNominationAwardBatch(adminUserId, batchId, trimmedReason);
    }
    await assertLegacyAwardBatch(batchId);

    const batch = await ScholarshipAwardBatch.findById(batchId);
    if (!batch || batch.isDeleted) throw NOT_FOUND("Đợt xét chọn không tồn tại");

    if (batch.status === "COMPLETED" || batch.status === "PROCESSING") {
      throw validationError(`Không thể mở khóa đợt đang ở trạng thái ${batch.status}`);
    }

    // Check if any scholarships have already been disbursed successfully
    const disbursedCount = await ScholarshipAwardBatchItem.countDocuments({
      batchId: batch._id,
      disbursementStatus: "SUCCESS",
    });

    if (disbursedCount > 0 && !payload.releaseUnissuedOnly) {
      throw validationError(
        `Không thể hủy toàn bộ đợt đã giải ngân một phần (đã có ${disbursedCount} suất học bổng được phát hành thành công). Vui lòng sử dụng tính năng thử lại (retry) hoặc chỉ giải phóng các suất chưa cấp (releaseUnissuedOnly).`
      );
    }

    const campaign = await ScholarshipCampaign.findById(batch.campaignId);
    if (!campaign) throw NOT_FOUND("Chiến dịch học bổng không tồn tại");

    const session = await mongoose.startSession();
    session.startTransaction();

    try {
      const awardPerStudent = toNum(batch.awardAmountPerStudent);
      const unissuedCount = Math.max(0, batch.selectedCount - disbursedCount);
      const revertAmount = disbursedCount > 0 ? unissuedCount * awardPerStudent : toNum(batch.totalAllocatedAmount);

      // Revert ungranted portion of allocatedAmount on Campaign
      await ScholarshipCampaign.findByIdAndUpdate(
        campaign._id,
        {
          $inc: { allocatedAmount: -toNum(revertAmount) },
          $set: {
            activeAwardBatchId: null,
            awardStatus: disbursedCount > 0 ? "DISBURSED" : "NOT_STARTED",
          },
        },
        { session }
      );

      // Cancel or finalize batch
      if (disbursedCount > 0) {
        batch.status = "COMPLETED";
        batch.notes = `[ĐÃ GIẢI PHÓNG ${unissuedCount} SUẤT CHƯA CẤP] ${trimmedReason}`;

        // Explicitly mark unissued items as BUDGET_RELEASED to prevent any future retry
        await ScholarshipAwardBatchItem.updateMany(
          {
            batchId: batch._id,
            selectionStatus: "SELECTED",
            disbursementStatus: { $in: ["PENDING", "FAILED"] },
          },
          {
            $set: {
              disbursementStatus: "BUDGET_RELEASED",
              failureReason: `[NGÂN SÁCH ĐÃ GIẢI PHÓNG] ${trimmedReason}`,
            },
          },
          { session }
        );
      } else {
        batch.status = "CANCELLED";
        batch.notes = `[ĐÃ HỦY/MỞ KHÓA] ${trimmedReason}`;
      }
      batch.updatedBy = adminUserId;
      await batch.save({ session });

      await audit({
        actorUserId: adminUserId,
        actorType: "ADMIN",
        action: "SCHOLARSHIP_AWARD_BATCH_CANCELLED",
        targetType: "ScholarshipAwardBatch",
        targetId: batch._id,
        afterState: {
          status: batch.status,
          revertedAmount: revertAmount.toString(),
          reason: trimmedReason,
          disbursedPreservedCount: disbursedCount,
        },
        notes: trimmedReason,
        session,
      });

      await session.commitTransaction();
      session.endSession();

      return {
        success: true,
        batchId: batch._id,
        status: batch.status,
        revertedAmount: revertAmount,
        message: disbursedCount > 0 ? "Đã giải phóng ngân sách các suất chưa cấp thành công" : "Đã hủy và mở khóa ngân sách thành công",
      };
    } catch (err) {
      if (session.inTransaction()) {
        await session.abortTransaction();
      }
      session.endSession();
      if (
        err.code === 112 ||
        (err.name === "MongoServerError" && err.code === 112) ||
        (typeof err.hasErrorLabel === "function" && err.hasErrorLabel("TransientTransactionError")) ||
        (typeof err.message === "string" && err.message.includes("WriteConflict"))
      ) {
        throw new AppError(
          "Chiến dịch đã được một Admin khác khóa ngân sách xét chọn hoặc đang có đợt hoạt động (xung đột đồng thời)",
          "CONCURRENT_BATCH_LOCK_CONFLICT",
          409
        );
      }
      throw err;
    }
  }

  /**
   * 8. POST /api/admin/scholarship-award-batches/:batchId/retry
   * Retries failed items without touching successful ones
   */
  async retryFailedDisbursement(adminUserId, batchId, payload = {}) {
    await assertLegacyAwardBatch(batchId);
    const batch = await ScholarshipAwardBatch.findById(batchId);
    if (!batch || batch.isDeleted) throw NOT_FOUND("Đợt xét chọn không tồn tại");

    if (batch.status !== "PARTIALLY_COMPLETED") {
      throw validationError(`Chỉ có thể retry các đợt ở trạng thái PARTIALLY_COMPLETED (trạng thái hiện tại: ${batch.status})`);
    }

    const itemsToRetry = await ScholarshipAwardBatchItem.find({
      batchId: batch._id,
      selectionStatus: "SELECTED",
      disbursementStatus: "FAILED",
    });

    if (itemsToRetry.length === 0) {
      throw validationError(
        "Không có suất học bổng nào ở trạng thái lỗi để thử lại hoặc các suất chưa cấp đã được giải phóng ngân sách"
      );
    }

    return this.executeBulkDisbursement(adminUserId, batchId, { isConfirmed: true });
  }

  /**
   * 9. POST /api/admin/scholarship-award-batches/:batchId/recover-stalled
   * Safely recovers a batch stuck in PROCESSING state due to backend crash/restart
   */
  async recoverStalledProcessingBatch(adminUserId, batchId, payload = {}) {
    await assertLegacyAwardBatch(batchId);
    const batch = await ScholarshipAwardBatch.findById(batchId);
    if (!batch || batch.isDeleted) throw NOT_FOUND("Đợt xét chọn không tồn tại");

    if (batch.status !== "PROCESSING") {
      throw validationError(`Đợt xét chọn không ở trạng thái PROCESSING (trạng thái hiện tại: ${batch.status})`);
    }

    // Section 4 hardening: Eliminate arbitrary override of active in-flight disbursement.
    // Check heartbeat and lease ownership:
    const STALLED_THRESHOLD_MS = 5 * 60 * 1000;
    const now = new Date();
    const leaseExpiresAt = batch.disbursementLease?.leaseExpiresAt;
    const isLeaseActive = leaseExpiresAt && new Date(leaseExpiresAt) > now;
    const elapsedMs = now.getTime() - new Date(batch.updatedAt).getTime();

    if (isLeaseActive || elapsedMs < STALLED_THRESHOLD_MS) {
      const remainingSec = Math.max(
        1,
        Math.round(
          ((leaseExpiresAt ? new Date(leaseExpiresAt).getTime() : new Date(batch.updatedAt).getTime() + STALLED_THRESHOLD_MS) - now.getTime()) / 1000
        )
      );
      throw validationError(
        `Tiến trình giải ngân vẫn đang giữ quyền xử lý (lease active, còn ${remainingSec} giây). Không thể khôi phục hoặc can thiệp khi tiến trình còn hoạt động.`
      );
    }

    const campaign = await ScholarshipCampaign.findById(batch.campaignId);
    if (!campaign) throw NOT_FOUND("Chiến dịch học bổng không tồn tại");

    const allSelectedItems = await ScholarshipAwardBatchItem.find({
      batchId: batch._id,
      selectionStatus: "SELECTED",
    });

    const successCount = allSelectedItems.filter((i) => i.disbursementStatus === "SUCCESS").length;
    const failedCount = allSelectedItems.filter((i) => i.disbursementStatus === "FAILED").length;
    const pendingCount = allSelectedItems.filter((i) => i.disbursementStatus === "PENDING").length;

    let recoveredStatus = "READY_FOR_DISBURSEMENT";
    if (successCount === allSelectedItems.length && allSelectedItems.length > 0) {
      recoveredStatus = "COMPLETED";
    } else if (successCount > 0) {
      recoveredStatus = "PARTIALLY_COMPLETED";
    } else {
      recoveredStatus = batch.disbursementScheduledAt ? "READY_FOR_DISBURSEMENT" : "LOCKED";
    }

    batch.status = recoveredStatus;
    batch.updatedBy = adminUserId;
    // Monotonically increment fencing token to invalidate any stale workers
    batch.disbursementFencingToken = (batch.disbursementFencingToken || 0) + 1;
    batch.disbursementLease = {
      leaseOwnerId: null,
      fencingToken: batch.disbursementFencingToken,
      heartbeatAt: null,
      leaseExpiresAt: null,
    };
    if (recoveredStatus === "COMPLETED" || recoveredStatus === "PARTIALLY_COMPLETED") {
      batch.disbursedAt = batch.disbursedAt || new Date();
      batch.disbursementSummary = {
        totalTarget: allSelectedItems.length,
        successCount,
        failedCount: failedCount + pendingCount,
        totalDisbursedAmount: toDec(successCount * toNum(batch.awardAmountPerStudent)),
        completedAt: recoveredStatus === "COMPLETED" ? new Date() : null,
      };
    }
    await batch.save();

    await audit({
      actorUserId: adminUserId,
      actorType: "ADMIN",
      action: "SCHOLARSHIP_AWARD_STALLED_BATCH_RECOVERED",
      targetType: "ScholarshipAwardBatch",
      targetId: batch._id,
      afterState: {
        status: recoveredStatus,
        successCount,
        failedCount: failedCount + pendingCount,
        pendingCount,
      },
      notes: `Đã khôi phục an toàn đợt giải ngân bị gián đoạn sang trạng thái ${recoveredStatus}`,
    });

    return {
      success: true,
      batchId: batch._id,
      recoveredStatus,
      successCount,
      pendingCount,
      failedCount,
      message: `Đã khôi phục đợt giải ngân sang trạng thái ${recoveredStatus}`,
    };
  }

  /**
   * 9. GET /api/admin/scholarship-award-batches/:batchId
   * Retrieves detail of an award batch
   */
  async getAwardBatchDetail(batchId) {
    const batch = await ScholarshipAwardBatch.findById(batchId)
      .populate("campaignId", "title targetBudget fundedAmount allocatedAmount awardAmountPerStudent")
      .populate("lockedBy", "fullName email")
      .populate("disbursedBy", "fullName email")
      .lean();

    if (!batch || batch.isDeleted) throw NOT_FOUND("Đợt xét chọn không tồn tại");

    const items = await ScholarshipAwardBatchItem.find({ batchId })
      .populate("applicationId", "applicationCode applicantInfo")
      .populate("studentId", "fullName email")
      .populate("scholarshipId", "code status allocatedAmount")
      .sort({ rank: 1 })
      .lean();

    return {
      batch,
      items,
    };
  }

  /**
   * 10. GET /api/admin/campaigns/:campaignId/awards/batches
   * Lists all award batches for a campaign
   */
  async listCampaignAwardBatches(campaignId) {
    return ScholarshipAwardBatch.find({ campaignId, isDeleted: false })
      .populate("lockedBy", "fullName")
      .populate("disbursedBy", "fullName")
      .sort({ createdAt: -1 })
      .lean();
  }
}

module.exports = new ScholarshipAwardService();
