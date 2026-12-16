const mongoose = require("mongoose");
const {
  ScholarshipCampaign,
  CampaignTransparencyReport,
  Scholarship,
  ScholarshipApplication,
  VerificationAssignment,
  VerificationOrganization,
  VerificationReport,
  VerificationBatch,
  ScholarshipAwardBatch,
  ScholarshipAwardBatchItem,
  SponsorContribution,
  AuditLog,
} = require("../models");
const { AppError, NOT_FOUND } = require("../utils/errors");
const { validationError, parsePaging, paged } = require("../utils/http");
const { toNum, toDec } = require("../utils/money");

const hasCompletedNominationAwardBatch = async (campaignId) => Boolean(await ScholarshipAwardBatch.exists({
  campaignId,
  awardWorkflow: "CAMPAIGN_NOMINATION",
  status: "COMPLETED",
  isDeleted: false,
}));

const isSafePublicActivityImageUrl = (rawUrl) => {
  if (typeof rawUrl !== "string") return false;
  const trimmed = rawUrl.trim();
  if (!trimmed) return false;
  // Never allow private dossier/verification proof paths to be attached to public transparency reports
  const lower = trimmed.toLowerCase();
  if (lower.includes("/private/") || lower.includes("/files/download") || lower.includes("/files/signed-url")) {
    return false;
  }
  if (trimmed.startsWith("/uploads/")) return true;
  try {
    const parsed = new URL(trimmed);
    return (parsed.protocol === "http:" || parsed.protocol === "https:") && !parsed.pathname.toLowerCase().includes("/private/");
  } catch {
    return false;
  }
};

const sanitizeActivityImages = (activityImages) => {
  if (!Array.isArray(activityImages)) return undefined;
  return activityImages.map((img) => {
    if (!img || !isSafePublicActivityImageUrl(img.url)) {
      throw validationError("Ảnh hoạt động không hợp lệ hoặc không được phép công khai.");
    }
    return {
      url: String(img.url).trim(),
      caption: String(img.caption || "").trim(),
      uploadedAt: img.uploadedAt ? new Date(img.uploadedAt) : new Date(),
      isPublic: img.isPublic !== false,
    };
  });
};

class CampaignTransparencyService {
  /**
   * Helper: Calculate real-time ground-truth financial ledger metrics
   */
  async calculateLiveFinancialOverview(campaign) {
    const targetBudget = toNum(campaign.targetBudget || 0);
    const fundedAmount = toNum(campaign.fundedAmount || 0);
    const refundedAmount = toNum(campaign.refundedAmount || 0);
    const netFundAmount = Math.max(0, fundedAmount - refundedAmount);
    const allocatedAmount = toNum(campaign.allocatedAmount || 0);
    const usedAmount = toNum(campaign.usedAmount || 0);

    // Sum allocated and remaining across all active (non-revoked) scholarships
    const scholarships = await Scholarship.find({
      campaignId: campaign._id,
      status: { $ne: "REVOKED" },
    }).lean();

    const totalScholarshipValueGranted = scholarships.reduce(
      (sum, s) => sum + toNum(s.allocatedAmount || 0),
      0
    );
    const unusedScholarshipValue = scholarships.reduce(
      (sum, s) => sum + toNum(s.remainingAmount || 0),
      0
    );
    const realScholarshipValueUsed = Math.max(
      usedAmount,
      totalScholarshipValueGranted - unusedScholarshipValue
    );

    const remainingAvailableFund = Math.max(0, netFundAmount - allocatedAmount);

    const contributionCount = await SponsorContribution.countDocuments({
      campaignId: campaign._id,
      contributionStatus: "COMPLETED",
    });

    return {
      targetBudget,
      fundedAmount,
      refundedAmount,
      netFundAmount,
      allocatedAmount,
      totalScholarshipValueGranted,
      usedAmount: realScholarshipValueUsed,
      unusedScholarshipValue,
      remainingAvailableFund,
      contributionCount,
      awardAmountPerStudent: toNum(campaign.awardAmountPerStudent || 0),
      officialSlotCount: toNum(campaign.officialSlotCount || 0),
      expectedSlots: toNum(campaign.expectedSlots || 0),
      snapshotDate: new Date(),
    };
  }

  /**
   * Helper: Calculate real-time ground-truth progress overview
   */
  async calculateLiveProgressOverview(campaign) {
    const campaignId = campaign._id;
    const now = new Date();

    const totalApplications = await ScholarshipApplication.countDocuments({
      campaignId,
      status: { $ne: "DRAFT" },
    });

    const verifiedApplications = await VerificationReport.countDocuments({
      campaignId,
      handoverStatus: { $in: ["ADMIN_ACCEPTED", "SUBMITTED_TO_ADMIN"] },
      isCurrent: true,
    });

    const eligibleApplications = await VerificationReport.countDocuments({
      campaignId,
      handoverStatus: "ADMIN_ACCEPTED",
      approvedConclusion: "ELIGIBLE",
      eligibilityForRanking: true,
      isCurrent: true,
    });

    const awardedBatches = await ScholarshipAwardBatch.find({
      campaignId,
      status: { $in: ["LOCKED", "READY_FOR_DISBURSEMENT", "PROCESSING", "COMPLETED", "PARTIALLY_COMPLETED"] },
    }).lean();

    const selectedStudents = awardedBatches.reduce((acc, b) => acc + (b.selectedCount || 0), 0);

    const disbursedStudents = await Scholarship.countDocuments({
      campaignId,
      status: { $ne: "REVOKED" },
    });

    // Publish aggregate school progress from the existing quota, nomination, and batch records.
    // No student identifiers or award counts are exposed until the campaign award batch completes.
    let schoolNominationProgress = [];
    if (campaign.verificationWorkflow === "ORGANIZATION_BASED") {
      const quotas = campaign.nominationQuotas || [];
      const orgIds = quotas.map((row) => row.organizationId);
      const [organizations, apps, batches, completedAwardBatch] = await Promise.all([
        orgIds.length
          ? VerificationOrganization.find({ _id: { $in: orgIds }, isDeleted: { $ne: true } }).select("name").lean()
          : [],
        ScholarshipApplication.find({ campaignId, "nomination.organizationId": { $in: orgIds } })
          .select("nomination.organizationId status").lean(),
        VerificationBatch.find({ campaignId, organizationId: { $in: orgIds }, isDeleted: { $ne: true } })
          .select("organizationId status submittedAt nominationSubmission version createdAt")
          .sort({ version: -1, createdAt: -1 }).lean(),
        hasCompletedNominationAwardBatch(campaignId),
      ]);
      const orgNames = new Map(organizations.map((org) => [String(org._id), org.name]));
      const countsByOrg = new Map();
      const applicationOrg = new Map();
      for (const app of apps) {
        const orgId = String(app.nomination.organizationId);
        const counts = countsByOrg.get(orgId) || { nominatedCount: 0, acceptedCount: 0 };
        if (app.status !== "WITHDRAWN") counts.nominatedCount += 1;
        applicationOrg.set(String(app._id), orgId);
        countsByOrg.set(orgId, counts);
      }
      const currentAppIds = apps.filter((app) => app.status !== "WITHDRAWN").map((app) => app._id);
      const acceptedReports = currentAppIds.length ? await VerificationReport.find({
        campaignId, applicationId: { $in: currentAppIds }, isCurrent: true, isDeleted: { $ne: true }, handoverStatus: "ADMIN_ACCEPTED",
      }).select("applicationId").lean() : [];
      for (const report of acceptedReports) {
        const orgId = applicationOrg.get(String(report.applicationId));
        if (orgId && countsByOrg.has(orgId)) countsByOrg.get(orgId).acceptedCount += 1;
      }
      const latestBatchByOrg = new Map();
      for (const batch of batches) {
        const orgId = String(batch.organizationId);
        if (!latestBatchByOrg.has(orgId)) latestBatchByOrg.set(orgId, batch);
      }
      const awardedByOrg = new Map();
      if (completedAwardBatch && orgIds.length) {
        const awards = await Scholarship.aggregate([
          { $match: { campaignId: campaign._id, status: { $in: ["ACTIVE", "EXHAUSTED", "EXPIRED"] } } },
          { $lookup: { from: "scholarshipapplications", localField: "applicationId", foreignField: "_id", as: "application" } },
          { $unwind: "$application" },
          { $group: { _id: "$application.nomination.organizationId", count: { $sum: 1 } } },
        ]);
        for (const row of awards) awardedByOrg.set(String(row._id), row.count);
      }
      schoolNominationProgress = quotas.map((quota) => {
        const organizationId = String(quota.organizationId);
        const batch = latestBatchByOrg.get(organizationId);
        return {
          organizationId,
          schoolName: orgNames.get(organizationId) || "Nhà trường",
          quota: Math.max(0, Number(quota.quota) || 0),
          nominatedCount: countsByOrg.get(organizationId)?.nominatedCount || 0,
          acceptedCount: countsByOrg.get(organizationId)?.acceptedCount || 0,
          awardedCount: completedAwardBatch ? (awardedByOrg.get(organizationId) || 0) : 0,
          returnedSlots: batches.filter((row) => String(row.organizationId) === organizationId)
            .reduce((sum, row) => sum + Number(row.nominationSubmission?.releasedSlots || 0), 0),
          status: batch?.status || "NOT_STARTED",
          submittedAt: batch?.submittedAt || null,
        };
      });
    }

    const participatingOrgIds = await VerificationAssignment.distinct("organizationId", {
      campaignId,
      isDeleted: { $ne: true },
      status: { $ne: "REVOKED" },
    });

    const participatingOrgDocs = participatingOrgIds.length
      ? await VerificationOrganization.find({
          _id: { $in: participatingOrgIds },
          isDeleted: { $ne: true },
        })
          .select("name type provinceName")
          .sort({ name: 1 })
          .lean()
      : [];

    const participatingOrganizations = participatingOrgDocs.map((org) => ({
      id: org._id,
      name: org.name,
      type: org.type,
      provinceName: org.provinceName || null,
    }));

    const reportsWithLocation = await VerificationReport.find({
      campaignId,
      handoverStatus: "ADMIN_ACCEPTED",
      isCurrent: true,
    }).select("verifiedProfile").lean();

    const provinceSet = new Set();
    reportsWithLocation.forEach((r) => {
      if (r.verifiedProfile?.residenceProvinceCode) {
        provinceSet.add(r.verifiedProfile.residenceProvinceCode);
      }
    });

    // Determine current campaign lifecycle timeline stage
    const isFundingActive =
      campaign.status === "OPEN_FOR_FUNDING" &&
      (!campaign.fundingEnd || new Date(campaign.fundingEnd) > now) &&
      !campaign.fundingClosed;

    const isApplicationActive =
      (!campaign.applicationEnd || new Date(campaign.applicationEnd) > now) &&
      !campaign.applicationClosed &&
      campaign.status !== "CLOSED";

    const isVerificationDone = verifiedApplications > 0 && verifiedApplications >= totalApplications;
    const isSelectionDone = awardedBatches.length > 0;
    const isDisbursementDone = campaign.awardStatus === "DISBURSED" || (disbursedStudents > 0 && disbursedStudents >= selectedStudents);

    let currentStage = "FUNDING";
    if (isDisbursementDone) currentStage = "REPORTING";
    else if (isSelectionDone) currentStage = "DISBURSEMENT";
    else if (isVerificationDone) currentStage = "SELECTION";
    else if (!isApplicationActive) currentStage = "VERIFICATION";
    else if (!isFundingActive) currentStage = "APPLICATIONS";

    const timeline = [
      {
        stage: "FUNDING",
        label: "Gây quỹ cộng đồng",
        status: !isFundingActive ? "COMPLETED" : "IN_PROGRESS",
        description: "Tiếp nhận nguồn tài trợ từ các nhà hảo tâm qua VietQR",
      },
      {
        stage: "APPLICATIONS",
        label: "Tiếp nhận hồ sơ",
        status: campaign.applicationClosed || (campaign.applicationEnd && new Date(campaign.applicationEnd) <= now) ? "COMPLETED" : isApplicationActive ? "IN_PROGRESS" : "PENDING",
        description: "Học sinh nộp hồ sơ xin học bổng trực tuyến hoặc gửi bản giấy",
      },
      {
        stage: "VERIFICATION",
        label: "Xác minh tại địa phương",
        status: isVerificationDone ? "COMPLETED" : totalApplications > 0 ? "IN_PROGRESS" : "PENDING",
        description: "UBND xã/phường và hội đồng trường học thẩm định hoàn cảnh thực tế",
      },
      {
        stage: "SELECTION",
        label: "Xếp hạng & Xét chọn",
        status: isSelectionDone ? "COMPLETED" : isVerificationDone ? "IN_PROGRESS" : "PENDING",
        description: "Admin Edunity tổng hợp ứng viên đủ điều kiện và xếp hạng công bằng theo quy chế",
      },
      {
        stage: "DISBURSEMENT",
        label: "Trao học bổng",
        status: isDisbursementDone ? "COMPLETED" : isSelectionDone ? "IN_PROGRESS" : "PENDING",
        description: "Kích hoạt quyền lợi học bổng trực tiếp vào tài khoản học sinh",
      },
      {
        stage: "REPORTING",
        label: "Báo cáo & Minh bạch",
        status: isDisbursementDone ? "COMPLETED" : "PENDING",
        description: "Công khai kết quả trao học bổng và minh bạch toàn bộ tài chính chiến dịch",
      },
    ];

    return {
      currentStage,
      totalApplications,
      verifiedApplications,
      eligibleApplications,
      selectedStudents,
      disbursedStudents,
      participatingOrganizationsCount:
        participatingOrganizations.length > 0
          ? participatingOrganizations.length
          : participatingOrgIds.length,
      participatingOrganizations,
      schoolNominationProgress,
      participatingProvincesCount: provinceSet.size,
      timeline,
      snapshotDate: new Date(),
    };
  }

  /**
   * 1. GET /api/public/campaigns/:id/transparency
   * Returns public transparency report, financial ledger, and progress timeline.
   * No authentication required.
   */
  async getPublicTransparency(campaignId) {
    if (!mongoose.isValidObjectId(campaignId)) throw validationError("campaignId không hợp lệ");

    const campaign = await ScholarshipCampaign.findById(campaignId).lean();
    if (!campaign || campaign.isDeleted) throw NOT_FOUND("Chiến dịch không tồn tại");

    const report = await CampaignTransparencyReport.findOne({
      campaignId,
      isDeleted: false,
    }).lean();

    const nominationAwardComplete = campaign.verificationWorkflow !== "ORGANIZATION_BASED" ||
      (campaign.awardStatus === "DISBURSED" && await hasCompletedNominationAwardBatch(campaign._id));
    const isReportPublished = nominationAwardComplete && Boolean(report && report.status === "PUBLISHED");

    // Financial & Progress data: Use frozen snapshot if published, or live if draft
    const liveFinancial = await this.calculateLiveFinancialOverview(campaign);
    const liveProgress = await this.calculateLiveProgressOverview(campaign);
    const financialSource = {
      ...(isReportPublished && report.financialSnapshot ? report.financialSnapshot : liveFinancial),
      officialSlotCount: (isReportPublished && report.financialSnapshot?.officialSlotCount) || liveFinancial.officialSlotCount,
      expectedSlots: (isReportPublished && report.financialSnapshot?.expectedSlots) || liveFinancial.expectedSlots,
      awardAmountPerStudent: (isReportPublished && report.financialSnapshot?.awardAmountPerStudent) || liveFinancial.awardAmountPerStudent,
    };
    const financialData = nominationAwardComplete ? financialSource : {
      ...financialSource,
      allocatedAmount: 0,
      totalScholarshipValueGranted: 0,
      usedAmount: 0,
      unusedScholarshipValue: 0,
    };
    const baseProgress = isReportPublished && report.progressSnapshot ? report.progressSnapshot : liveProgress;
    const progressData = {
      ...baseProgress,
      ...(nominationAwardComplete ? {} : { selectedStudents: 0, disbursedStudents: 0 }),
      participatingOrganizations:
        Array.isArray(baseProgress?.participatingOrganizations) && baseProgress.participatingOrganizations.length > 0
          ? baseProgress.participatingOrganizations
          : liveProgress.participatingOrganizations || [],
      schoolNominationProgress: Array.isArray(baseProgress?.schoolNominationProgress)
        ? baseProgress.schoolNominationProgress
        : liveProgress.schoolNominationProgress || [],
    };

    // Filter public activity images
    const publicImages = isReportPublished && Array.isArray(report.activityImages)
      ? report.activityImages.filter((img) => img.isPublic)
      : [];

    return {
      campaign: {
        id: campaign._id,
        title: campaign.title,
        description: campaign.description,
        eligibilityCriteria: campaign.eligibilityCriteria,
        status: campaign.status,
        awardStatus: campaign.awardStatus || "NOT_STARTED",
        fundingStart: campaign.fundingStart,
        fundingEnd: campaign.fundingEnd,
        applicationStart: campaign.applicationStart,
        applicationEnd: campaign.applicationEnd,
        awardAmountPerStudent: toNum(campaign.awardAmountPerStudent || 0),
        expectedSlots: toNum(campaign.expectedSlots || 0),
        officialSlotCount: toNum(campaign.officialSlotCount || 0),
      },
      isReportPublished,
      reportStatus: report ? report.status : "NOT_PUBLISHED",
      publishedAt: report?.publishedAt || null,
      title: report?.title || "Báo cáo công khai kết quả trao học bổng & minh bạch tài chính",
      summaryContent: isReportPublished ? report.summaryContent : "",
      communityMessage: isReportPublished ? report.communityMessage : "",
      activityImages: publicImages,
      financial: financialData,
      progress: progressData,
    };
  }

  /**
   * Shared builder constructing aggregate school statistics and privacy-compliant
   * beneficiary DTOs using verified school info and k-anonymity guards (k >= 2).
   */
  async buildBeneficiaryDisclosureData(
    campaignId,
    scholarships,
    { includeAdminPreviewFields = false } = {}
  ) {
    const campaignPrefix = campaignId.toString().slice(-4).toUpperCase();
    const appIds = scholarships
      .map((sch) => sch.applicationId?._id || sch.applicationId)
      .filter(Boolean);

    const currentReports = appIds.length
      ? await VerificationReport.find({
          campaignId,
          applicationId: { $in: appIds },
          isCurrent: true,
          isDeleted: { $ne: true },
        })
          .select("applicationId verifiedSchoolInfo handoverStatus verificationStatus")
          .lean()
      : [];

    const reportByAppId = new Map(
      currentReports.map((r) => [String(r.applicationId), r])
    );

    // Pre-pass: resolve canonical verified school, grade, date & consent state per record
    const resolvedRows = scholarships.map((sch, idx) => {
      const app = sch.applicationId || {};
      const applicant = app.applicantInfo || {};
      const appSchool = app.schoolInfo || {};
      const consent = app.consentInfo || {};
      const rep = app._id ? reportByAppId.get(String(app._id)) : null;
      const verifiedSchool = rep?.verifiedSchoolInfo || {};

      const resolvedSchoolName =
        (verifiedSchool.schoolName || appSchool.schoolName || "").trim() ||
        "Chưa xác định";
      const resolvedGradeLevel =
        verifiedSchool.gradeLevel || appSchool.gradeLevel || "—";

      const disbursedAt = sch.validFrom || sch.createdAt || null;
      const disbursedDateKey = disbursedAt
        ? new Date(disbursedAt).toISOString().slice(0, 10)
        : "UNKNOWN";

      const hasPublicConsent =
        consent.allowPublicName === true || app.publicConsent?.consented === true;

      const rawCode = sch.code ? String(sch.code).replace(/-/g, "").slice(-5) : "";
      const schCodeShort = rawCode || `${idx + 1}`.padStart(4, "0");
      const publicBeneficiaryCode = `HS-${campaignPrefix}-${schCodeShort}`;

      return {
        sch,
        app,
        applicant,
        consent,
        hasPublicConsent,
        resolvedSchoolName,
        resolvedGradeLevel,
        disbursedAt,
        disbursedDateKey,
        awardAmount: toNum(sch.allocatedAmount),
        publicBeneficiaryCode,
      };
    });

    // Build quasi-identifier frequency counts among unconsented rows (k >= 2 rule)
    const unconsentedSchoolCounts = new Map();
    const unconsentedSchoolGradeCounts = new Map();
    const unconsentedSchoolDateCounts = new Map();

    for (const row of resolvedRows) {
      if (row.hasPublicConsent) continue;
      const schoolKey = row.resolvedSchoolName.toLowerCase();
      const gradeKey = `${schoolKey}||${row.resolvedGradeLevel}`;
      const dateKey = `${schoolKey}||${row.disbursedDateKey}`;
      unconsentedSchoolCounts.set(schoolKey, (unconsentedSchoolCounts.get(schoolKey) || 0) + 1);
      unconsentedSchoolGradeCounts.set(
        gradeKey,
        (unconsentedSchoolGradeCounts.get(gradeKey) || 0) + 1
      );
      unconsentedSchoolDateCounts.set(
        dateKey,
        (unconsentedSchoolDateCounts.get(dateKey) || 0) + 1
      );
    }

    // Aggregate statistics per school across all non-revoked scholarships
    const schoolStatsMap = new Map();
    let disclosedInListCount = 0;
    let totalAwardAmountAll = 0;

    const items = resolvedRows.map((row) => {
      const schoolKey = row.resolvedSchoolName.toLowerCase();
      const gradeKey = `${schoolKey}||${row.resolvedGradeLevel}`;
      const dateKey = `${schoolKey}||${row.disbursedDateKey}`;

      const isVerifiedSchoolKnown =
        Boolean(row.resolvedSchoolName) && row.resolvedSchoolName !== "Chưa xác định";

      // Disclose school in detail row if student consented OR unconsented row satisfies k >= 2 across school, (school, grade), and (school, date)
      const isSafeKAnonymous =
        isVerifiedSchoolKnown &&
        (unconsentedSchoolCounts.get(schoolKey) || 0) >= 2 &&
        (unconsentedSchoolGradeCounts.get(gradeKey) || 0) >= 2 &&
        (unconsentedSchoolDateCounts.get(dateKey) || 0) >= 2;

      const isSchoolDisclosedInList = row.hasPublicConsent || isSafeKAnonymous;
      const onlyInSummaryTable = !isSchoolDisclosedInList;

      if (isSchoolDisclosedInList) disclosedInListCount += 1;
      totalAwardAmountAll += row.awardAmount;

      if (!schoolStatsMap.has(row.resolvedSchoolName)) {
        schoolStatsMap.set(row.resolvedSchoolName, {
          schoolName: row.resolvedSchoolName,
          studentCount: 0,
          totalAwardAmount: 0,
          disclosedInListCount: 0,
          summaryOnlyCount: 0,
        });
      }
      const stat = schoolStatsMap.get(row.resolvedSchoolName);
      stat.studentCount += 1;
      stat.totalAwardAmount += row.awardAmount;
      if (isSchoolDisclosedInList) stat.disclosedInListCount += 1;
      else stat.summaryOnlyCount += 1;

      const displayName =
        row.hasPublicConsent && row.applicant.fullName
          ? row.applicant.fullName
          : "Học sinh ẩn danh";

      const photoUrl =
        row.consent.allowPublicPhoto === true ? row.applicant.photoUrl || null : null;
      const provinceName = row.applicant.residenceProvinceName || "—";
      const wardName = row.hasPublicConsent ? (row.applicant.residenceWardName || "—") : null;
      const schoolName = isSchoolDisclosedInList ? row.resolvedSchoolName : null;

      const baseItem = {
        id: row.sch._id,
        publicBeneficiaryCode: row.publicBeneficiaryCode,
        displayName,
        hasPublicConsent: row.hasPublicConsent,
        isSchoolDisclosedInList,
        onlyInSummaryTable,
        photoUrl,
        provinceName,
        wardName,
        schoolName,
        gradeLevel: row.resolvedGradeLevel,
        awardAmount: row.awardAmount,
        remainingAmount: toNum(row.sch.remainingAmount),
        disbursedAt: row.disbursedAt,
        expiresAt: row.sch.expiresAt,
        status: row.sch.status,
      };

      if (includeAdminPreviewFields) {
        return {
          ...baseItem,
          realFullName: row.applicant.fullName || "—",
          actualSchoolName: row.resolvedSchoolName,
        };
      }
      return baseItem;
    });

    const schoolSummary = Array.from(schoolStatsMap.values()).sort(
      (a, b) =>
        b.studentCount - a.studentCount ||
        b.totalAwardAmount - a.totalAwardAmount ||
        a.schoolName.localeCompare(b.schoolName, "vi")
    );

    return {
      items,
      schoolSummary,
      summaryTotals: {
        totalSchools: schoolSummary.length,
        totalStudents: resolvedRows.length,
        totalAwardAmount: totalAwardAmountAll,
        disclosedInListCount,
        summaryOnlyCount: resolvedRows.length - disclosedInListCount,
      },
    };
  }

  /**
   * 2. GET /api/public/campaigns/:id/results
   * Returns public scholarship recipient list + verified school summary statistics.
   * No authentication required.
   */
  async getPublicResults(campaignId, query = {}) {
    if (!mongoose.isValidObjectId(campaignId)) throw validationError("campaignId không hợp lệ");

    const campaign = await ScholarshipCampaign.findById(campaignId).lean();
    if (!campaign || campaign.isDeleted) throw NOT_FOUND("Chiến dịch không tồn tại");

    const report = await CampaignTransparencyReport.findOne({
      campaignId,
      isDeleted: false,
    }).lean();

    const nominationAwardComplete = campaign.verificationWorkflow !== "ORGANIZATION_BASED" ||
      (campaign.awardStatus === "DISBURSED" && await hasCompletedNominationAwardBatch(campaign._id));
    const isReportPublished = nominationAwardComplete && Boolean(report && report.status === "PUBLISHED");
    const isDisbursed = nominationAwardComplete && campaign.awardStatus === "DISBURSED";

    // Results are only public if Admin has PUBLISHED the report OR campaign is fully DISBURSED
    if (!isReportPublished && !isDisbursed) {
      return {
        isPublished: false,
        message:
          "Kết quả xét duyệt và trao học bổng đang trong quá trình thẩm định và đối soát. Danh sách chính thức sẽ được công bố công khai sau khi hoàn tất giải ngân.",
        schoolSummary: [],
        summaryTotals: {
          totalSchools: 0,
          totalStudents: 0,
          totalAwardAmount: 0,
          disclosedInListCount: 0,
          summaryOnlyCount: 0,
        },
        items: [],
        total: 0,
      };
    }

    const { page, pageSize, skip } = parsePaging(query, 20);
    const { provinceCode, schoolQuery, schoolName } = query;

    // Fetch non-revoked scholarships ordered deterministically
    const scholarshipFilter = {
      campaignId,
      status: { $ne: "REVOKED" },
    };

    const scholarships = await Scholarship.find(scholarshipFilter)
      .populate({
        path: "applicationId",
        select:
          "applicationCode applicantInfo schoolInfo consentInfo publicConsent submittedAt",
      })
      .sort({ createdAt: -1 })
      .lean();

    const { items: mappedItems, schoolSummary, summaryTotals } =
      await this.buildBeneficiaryDisclosureData(campaign._id, scholarships);

    // Filter strictly on publicly disclosed row values so hidden rows cannot be probed
    let filteredItems = mappedItems;
    if (provinceCode) {
      const provinceTerm = String(provinceCode).toLowerCase();
      filteredItems = filteredItems.filter((it) =>
        it.provinceName.toLowerCase().includes(provinceTerm)
      );
    }
    if (schoolName && String(schoolName).trim()) {
      const exactSchool = String(schoolName).trim().toLowerCase();
      filteredItems = filteredItems.filter(
        (it) =>
          it.isSchoolDisclosedInList &&
          it.schoolName &&
          it.schoolName.toLowerCase() === exactSchool
      );
    }
    if (schoolQuery && String(schoolQuery).trim()) {
      const q = String(schoolQuery).trim().toLowerCase();
      filteredItems = filteredItems.filter(
        (it) =>
          (it.isSchoolDisclosedInList &&
            it.schoolName &&
            it.schoolName.toLowerCase().includes(q)) ||
          (it.hasPublicConsent && it.displayName.toLowerCase().includes(q))
      );
    }

    const pagedItems = filteredItems.slice(skip, skip + pageSize);

    return {
      isPublished: true,
      publishedAt: report?.publishedAt || campaign.updatedAt,
      schoolSummary,
      summaryTotals,
      ...paged(pagedItems, filteredItems.length, { page, pageSize }),
    };
  }

  /**
   * 3. GET /api/admin/campaigns/:id/transparency
   * Admin inspection of current report, live metrics vs snapshot, and publish readiness.
   */
  async getAdminTransparency(adminUserId, campaignId) {
    if (!mongoose.isValidObjectId(campaignId)) throw validationError("campaignId không hợp lệ");

    const campaign = await ScholarshipCampaign.findById(campaignId).lean();
    if (!campaign || campaign.isDeleted) throw NOT_FOUND("Chiến dịch không tồn tại");

    let report = await CampaignTransparencyReport.findOne({
      campaignId,
      isDeleted: false,
    }).lean();

    if (!report) {
      report = {
        campaignId,
        version: 1,
        status: "DRAFT",
        title: "Báo cáo công khai kết quả trao học bổng & minh bạch tài chính",
        summaryContent: "",
        communityMessage:
          "Chân thành cảm ơn các nhà hảo tâm, cộng đồng và các đơn vị xác minh đã chung tay nâng bước các em học sinh có hoàn cảnh khó khăn.",
        activityImages: [],
        financialSnapshot: null,
        progressSnapshot: null,
        publishedAt: null,
        revisions: [],
      };
    }

    const liveFinancial = await this.calculateLiveFinancialOverview(campaign);
    const liveProgress = await this.calculateLiveProgressOverview(campaign);
    const disbursedScholarships = await Scholarship.find({
      campaignId,
      status: { $ne: "REVOKED" },
    })
      .populate({
        path: "applicationId",
        select: "applicationCode applicantInfo schoolInfo consentInfo publicConsent submittedAt",
      })
      .sort({ createdAt: -1 })
      .lean();
    const previewSnapshot = await this.buildBeneficiaryDisclosureData(
      campaign._id,
      disbursedScholarships,
      { includeAdminPreviewFields: true }
    );
    const recipientPreview = previewSnapshot.items;
    const schoolSummary = previewSnapshot.schoolSummary;

    // Can publish check: Campaign must have completed disbursement based on actual selected/locked slots
    const hasCompletedAllSelectedSlots =
      liveProgress.selectedStudents > 0 &&
      liveProgress.disbursedStudents >= liveProgress.selectedStudents;
    const hasCompletedNominationBatch = campaign.verificationWorkflow !== "ORGANIZATION_BASED" ||
      await hasCompletedNominationAwardBatch(campaign._id);
    const isDisbursed = campaign.verificationWorkflow === "ORGANIZATION_BASED"
      ? campaign.awardStatus === "DISBURSED" && hasCompletedNominationBatch
      : campaign.awardStatus === "DISBURSED" || hasCompletedAllSelectedSlots;

    const canPublish = isDisbursed;
    const publishBlockReason = !canPublish
      ? "Chiến dịch chưa hoàn tất trao học bổng. Vui lòng hoàn thành việc cấp học bổng trước khi công bố kết quả."
      : null;

    return {
      campaign: {
        id: campaign._id,
        title: campaign.title,
        status: campaign.status,
        awardStatus: campaign.awardStatus || "NOT_STARTED",
      },
      report,
      liveFinancial,
      liveProgress,
      recipientPreview,
      schoolSummary,
      canPublish,
      publishBlockReason,
    };
  }

  /**
   * 4. PUT /api/admin/campaigns/:id/transparency
   * Saves transparency report draft content (title, summary, community message, images).
   * Note: Financial metrics are NEVER edited manually via content form.
   */
  async saveAdminTransparencyDraft(adminUserId, campaignId, payload = {}) {
    if (!mongoose.isValidObjectId(campaignId)) throw validationError("campaignId không hợp lệ");

    const campaign = await ScholarshipCampaign.findById(campaignId);
    if (!campaign || campaign.isDeleted) throw NOT_FOUND("Chiến dịch không tồn tại");

    const { title, summaryContent, communityMessage, activityImages } = payload;

    let report = await CampaignTransparencyReport.findOne({ campaignId, isDeleted: false });

    if (!report) {
      report = new CampaignTransparencyReport({
        campaignId,
        version: 1,
        status: "DRAFT",
      });
    }

    if (title !== undefined) report.title = String(title).trim();
    if (summaryContent !== undefined) report.summaryContent = String(summaryContent);
    if (communityMessage !== undefined) report.communityMessage = String(communityMessage).trim();
    const sanitized = sanitizeActivityImages(activityImages);
    if (sanitized !== undefined) report.activityImages = sanitized;

    report.revisions.push({
      version: report.version,
      action: "DRAFT_SAVED",
      changedBy: adminUserId,
      changedAt: new Date(),
      notes: "Cập nhật nội dung bản nháp báo cáo công khai",
      previousStatus: report.status,
      newStatus: report.status,
    });

    await report.save();

    await audit({
      actorAdminId: adminUserId,
      actorType: "ADMIN",
      action: "CAMPAIGN_TRANSPARENCY_DRAFT_SAVED",
      targetType: "CampaignTransparencyReport",
      targetId: report._id,
      notes: `Đã lưu bản nháp báo cáo công khai: ${report.title}`,
    });

    return report;
  }

  /**
   * 5. POST /api/admin/campaigns/:id/transparency/publish
   * Freezes current financial & progress snapshot and publishes report to public website.
   */
  async publishTransparencyReport(adminUserId, campaignId, payload = {}) {
    if (!mongoose.isValidObjectId(campaignId)) throw validationError("campaignId không hợp lệ");

    const campaign = await ScholarshipCampaign.findById(campaignId);
    if (!campaign || campaign.isDeleted) throw NOT_FOUND("Chiến dịch không tồn tại");

    if (campaign.verificationWorkflow === "ORGANIZATION_BASED") {
      const completedAwardBatch = await hasCompletedNominationAwardBatch(campaign._id);
      if (campaign.awardStatus !== "DISBURSED" || !completedAwardBatch) {
        throw new AppError(
          "Chỉ được công khai kết quả sau khi đợt cấp học bổng toàn chiến dịch hoàn tất.",
          "CAMPAIGN_AWARD_NOT_COMPLETED",
          409
        );
      }
    }

    const liveFinancial = await this.calculateLiveFinancialOverview(campaign);
    const liveProgress = await this.calculateLiveProgressOverview(campaign);
    const disbursedScholarships = await Scholarship.find({
      campaignId,
      status: { $ne: "REVOKED" },
    })
      .populate({
        path: "applicationId",
        select: "applicationCode applicantInfo schoolInfo consentInfo publicConsent submittedAt",
      })
      .sort({ createdAt: -1 })
      .lean();
    const previewSnapshot = await this.buildBeneficiaryDisclosureData(
      campaign._id,
      disbursedScholarships,
      { includeAdminPreviewFields: true }
    );
    const recipientPreview = previewSnapshot.items;
    const schoolSummary = previewSnapshot.schoolSummary;

    // Verify disbursement completeness based on actual selected/locked slots (not planned expectedSlots)
    const hasCompletedAllSelectedSlots =
      liveProgress.selectedStudents > 0 &&
      liveProgress.disbursedStudents >= liveProgress.selectedStudents;
    const isDisbursed =
      campaign.awardStatus === "DISBURSED" || hasCompletedAllSelectedSlots;

    if (!isDisbursed && !payload.allowPartialPublish) {
      throw validationError(
        "Chiến dịch chưa hoàn tất trao học bổng. Vui lòng hoàn thành việc cấp học bổng trước khi công bố kết quả."
      );
    }

    let report = await CampaignTransparencyReport.findOne({ campaignId, isDeleted: false });

    if (!report) {
      report = new CampaignTransparencyReport({
        campaignId,
        version: 1,
        status: "DRAFT",
      });
    }

    const { title, summaryContent, communityMessage, activityImages } = payload;
    if (title) report.title = String(title).trim();
    if (summaryContent) report.summaryContent = String(summaryContent);
    if (communityMessage) report.communityMessage = String(communityMessage).trim();
    const sanitized = sanitizeActivityImages(activityImages);
    if (sanitized !== undefined) report.activityImages = sanitized;

    // Freeze ground-truth financial and progress metrics
    report.financialSnapshot = liveFinancial;
    report.progressSnapshot = liveProgress;

    const previousStatus = report.status;
    report.status = "PUBLISHED";
    report.publishedAt = new Date();
    report.publishedBy = adminUserId;
    report.version = (report.version || 1) + 1;

    report.revisions.push({
      version: report.version,
      action: "PUBLISHED",
      changedBy: adminUserId,
      changedAt: new Date(),
      notes: payload.notes || "Chính thức công bố kết quả trao học bổng và minh bạch tài chính trên website",
      previousStatus,
      newStatus: "PUBLISHED",
    });

    await report.save();

    if (!campaign.resultPublicationDate) {
      await ScholarshipCampaign.updateOne(
        { _id: campaign._id, resultPublicationDate: null },
        { $set: { resultPublicationDate: report.publishedAt } }
      );
    }

    await audit({
      actorAdminId: adminUserId,
      actorType: "ADMIN",
      action: "CAMPAIGN_TRANSPARENCY_REPORT_PUBLISHED",
      targetType: "CampaignTransparencyReport",
      targetId: report._id,
      afterState: {
        status: "PUBLISHED",
        version: report.version,
        publishedAt: report.publishedAt,
        disbursedStudents: liveProgress.disbursedStudents,
        totalDisbursedAmount: liveFinancial.totalScholarshipValueGranted,
      },
      notes: `Đã công bố báo cáo công khai kết quả chiến dịch "${campaign.title}"`,
    });

    return report;
  }

  /**
   * 6. POST /api/admin/campaigns/:id/transparency/unpublish
   * Unpublishes/hides public transparency report with mandatory reason.
   */
  async unpublishTransparencyReport(adminUserId, campaignId, payload = {}) {
    if (!mongoose.isValidObjectId(campaignId)) throw validationError("campaignId không hợp lệ");

    const { reason } = payload;
    const trimmedReason = (reason || "").trim();
    if (!trimmedReason || trimmedReason.length < 5) {
      throw validationError("Vui lòng nhập lý do cụ thể khi ẩn báo cáo công khai (tối thiểu 5 ký tự)");
    }

    const campaign = await ScholarshipCampaign.findById(campaignId);
    if (!campaign || campaign.isDeleted) throw NOT_FOUND("Chiến dịch không tồn tại");

    const report = await CampaignTransparencyReport.findOne({ campaignId, isDeleted: false });
    if (!report) throw NOT_FOUND("Báo cáo công khai của chiến dịch chưa được khởi tạo");

    if (report.status !== "PUBLISHED") {
      throw validationError("Chỉ có thể ẩn báo cáo đang ở trạng thái đã công bố công khai");
    }

    const previousStatus = report.status;
    report.status = "UNPUBLISHED";
    report.unpublishedAt = new Date();
    report.unpublishedBy = adminUserId;
    report.unpublishReason = trimmedReason;
    report.version = (report.version || 1) + 1;

    report.revisions.push({
      version: report.version,
      action: "UNPUBLISHED",
      changedBy: adminUserId,
      changedAt: new Date(),
      notes: `Ẩn báo cáo công khai: ${trimmedReason}`,
      previousStatus,
      newStatus: "UNPUBLISHED",
    });

    await report.save();

    await audit({
      actorAdminId: adminUserId,
      actorType: "ADMIN",
      action: "CAMPAIGN_TRANSPARENCY_REPORT_UNPUBLISHED",
      targetType: "CampaignTransparencyReport",
      targetId: report._id,
      afterState: {
        status: "UNPUBLISHED",
        version: report.version,
        unpublishedAt: report.unpublishedAt,
        unpublishReason: trimmedReason,
      },
      notes: `Đã ẩn báo cáo công khai của chiến dịch "${campaign.title}": ${trimmedReason}`,
    });

    return report;
  }
}

// Helper: safe audit log
async function audit(data) {
  try {
    await AuditLog.create({
      actorAdminId: data.actorAdminId,
      actorType: data.actorType || "ADMIN",
      action: data.action,
      targetType: data.targetType,
      targetId: data.targetId,
      afterState: data.afterState,
      timestamp: new Date(),
    });
  } catch (err) {
    console.error("Transparency AuditLog failed:", err.message);
  }
}

module.exports = new CampaignTransparencyService();
