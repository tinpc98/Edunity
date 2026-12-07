const mongoose = require("mongoose");
const crypto = require("crypto");
const {
  ScholarshipCampaign,
  SponsorContribution,
  Scholarship,
  ScholarshipUsage,
  Payment,
  Transaction,
} = require("../models");
const { AppError, FORBIDDEN } = require("../utils/errors");
const { paged } = require("../utils/http");
const { toNum, toDec, parseAmount } = require("../utils/money");
const { MIN_DONATION_AMOUNT } = require("../models/constants");
const campaignService = require("./campaignService");
const paymentService = require("./paymentService");
const payosService = require("./payosService");
const { toPublic } = require("../utils/publicView");
const { notify } = require("./notificationService");

const stripHtmlAndScripts = (str) => {
  if (!str || typeof str !== "string") return null;
  return str
    .replace(/<script\b[^<]*(?:(?!<\/script>)<[^<]*)*<\/script>/gi, "")
    .replace(/<style\b[^<]*(?:(?!<\/style>)<[^<]*)*<\/style>/gi, "")
    .replace(/<[^>]+>/g, "")
    .trim();
};

const createPublicContribution = async (campaignId, body, user = null, options = {}) => {
  const amount = parseAmount(body ? body.amount : undefined, "amount");
  const amountNum = toNum(amount);
  if (!Number.isSafeInteger(amountNum) || amountNum < MIN_DONATION_AMOUNT) {
    throw new AppError(`Số tiền quyên góp tối thiểu là ${MIN_DONATION_AMOUNT.toLocaleString("vi-VN")} VNĐ`, "VALIDATION_ERROR", 400);
  }

  const campaign = await campaignService.getCampaignOrThrow(campaignId);
  if (!campaignService.isAcceptingFunding(campaign)) {
    throw new AppError("Campaign is not accepting contributions", "CAMPAIGN_NOT_ACCEPTING_FUNDING", 409);
  }

  const isAnonymous = Boolean(body && body.isAnonymous);
  let donorDisplayName = body && typeof body.displayName === "string" ? body.displayName.trim() : null;
  if (!donorDisplayName && body && typeof body.donorDisplayName === "string") {
    donorDisplayName = body.donorDisplayName.trim();
  }
  if (!donorDisplayName && body && typeof body.donorName === "string") {
    donorDisplayName = body.donorName.trim();
  }
  if (donorDisplayName) {
    donorDisplayName = stripHtmlAndScripts(donorDisplayName);
    if (donorDisplayName) donorDisplayName = donorDisplayName.slice(0, 80).trim();
    if (!donorDisplayName) donorDisplayName = null;
  }

  let donorMessage = body && typeof body.message === "string" ? body.message.trim() : null;
  if (!donorMessage && body && typeof body.donorMessage === "string") {
    donorMessage = body.donorMessage.trim();
  }
  if (donorMessage) {
    donorMessage = stripHtmlAndScripts(donorMessage);
    if (donorMessage) donorMessage = donorMessage.slice(0, 300).trim();
    if (!donorMessage) donorMessage = null;
  }

  const allowBankNameDisplay = Boolean(body && body.allowBankNameDisplay);
  const isSponsorUser = user && user.role === "SPONSOR";
  const sponsorId = isSponsorUser ? user.id || user._id : null;
  const contributorUserId = user && !isSponsorUser ? user.id || user._id : null;
  const contributionSource = isSponsorUser
    ? "LEGACY_SPONSOR"
    : user
    ? "PUBLIC_AUTHENTICATED"
    : "PUBLIC_GUEST";

  const { payment, contribution, receiptToken } = await paymentService.createDonationPaymentIntent({
    sponsorId,
    contributorUserId,
    contributionSource,
    campaign,
    amountInput: amount,
    isAnonymous,
    donorDisplayName,
    donorMessage,
    allowBankNameDisplay,
    idempotencyKey: body?.idempotencyKey || options.idempotencyKey || null,
  });

  const formatted = paymentService.formatPaymentIntentResponse(payment, {
    contributionId: contribution._id,
  });

  return {
    ...formatted,
    contributionId: contribution._id,
    campaignId: campaign._id,
    campaignTitle: campaign.title || null,
    campaignStatus: campaign.status || null,
    amount: contribution.amount,
    contributionStatus: contribution.contributionStatus,
    donorDisplayName: contribution.donorDisplayName,
    donorMessage: contribution.donorMessage,
    isAnonymous: contribution.isAnonymous,
    publicReceiptId: contribution.publicReceiptId,
    receiptToken,
  };
};

/**
 * UC-SPO-02 / Legacy: Tạo yêu cầu tài trợ thông qua Unified Payment Engine (kênh DONATION).
 * Tái sử dụng createPublicContribution, liên kết sponsorId nếu có.
 */
const createContribution = async (sponsorId, campaignId, body) => {
  return createPublicContribution(campaignId, body, sponsorId ? { id: sponsorId } : null);
};

/**
 * Webhook từ gateway cho khoản tài trợ. Trả về null khi mã tham chiếu không phải khoản tài trợ
 * để caller có thể fallback sang webhook thanh toán học phí. Đảm bảo idempotent khi nhận trùng lặp.
 */
const processWebhook = async (gatewayReference, status) => {
  const contribution = await SponsorContribution.findOne({ paymentReference: gatewayReference });
  if (!contribution) return null;

  if (contribution.contributionStatus !== "PENDING") {
    // PAY-04: Đánh dấu trạng thái SUCCESS đến muộn sau khi đã FAILED để đối soát thủ công (manual review)
    if (contribution.contributionStatus === "FAILED" && status === "SUCCESS") {
      console.warn(JSON.stringify({
        event: "LATE_SUCCESS_AFTER_FAILED",
        contributionId: contribution._id ? contribution._id.toString() : null,
        paymentReference: gatewayReference,
        timestamp: new Date().toISOString()
      }));
      return {
        contributionStatus: "FAILED",
        result: "LATE_SUCCESS_FLAGGED_FOR_REVIEW"
      };
    }
    return { contributionStatus: contribution.contributionStatus, result: "IDEMPOTENT" };
  }

  const targetStatus = status === "SUCCESS" ? "COMPLETED" : "FAILED";
  const session = await mongoose.startSession();
  let applied = false;
  try {
    await session.withTransaction(async () => {
      const now = new Date();
      const updated = await SponsorContribution.updateOne(
        { _id: contribution._id, contributionStatus: "PENDING" },
        {
          $set: {
            contributionStatus: targetStatus,
            providerStatus: status === "SUCCESS" ? "PAID" : "FAILED",
            contributedAt: now,
          },
        },
        { session }
      );
      applied = updated.modifiedCount === 1;
      if (!applied || targetStatus !== "COMPLETED") return;

      const campaign = await ScholarshipCampaign.findById(contribution.campaignId).session(session);
      if (
        !campaign ||
        campaign.isDeleted ||
        campaign.status === "DRAFT" ||
        campaign.fundingReconciledAt
      ) {
        console.warn(JSON.stringify({
          event: "CAMPAIGN_NOT_ACCEPTING_FUNDING_RECON_REQUIRED",
          contributionId: contribution._id.toString(),
          campaignId: contribution.campaignId.toString(),
          reason: campaign?.fundingReconciledAt ? "ALREADY_RECONCILED" : "CAMPAIGN_CLOSED_OR_DRAFT",
          timestamp: new Date().toISOString(),
        }));
        return;
      }

      await ScholarshipCampaign.updateOne(
        { _id: contribution.campaignId },
        { $inc: { fundedAmount: contribution.amount } },
        { session }
      );
      await Transaction.create(
        [
          {
            transactionType: "SPONSOR_CONTRIBUTION",
            sourceUserId: contribution.contributorUserId || contribution.sponsorId || null,
            destinationUserId: null,
            relatedContributionId: contribution._id,
            amount: contribution.amount,
            status: "COMPLETED",
          },
        ],
        { session }
      );
    });
  } finally {
    session.endSession();
  }

  if (!applied) {
    const current = await SponsorContribution.findById(contribution._id).lean();
    if (current && current.contributionStatus === "FAILED" && status === "SUCCESS") {
      return { contributionStatus: "FAILED", result: "LATE_SUCCESS_FLAGGED_FOR_REVIEW" };
    }
    return { contributionStatus: current ? current.contributionStatus : "UNKNOWN", result: "IDEMPOTENT" };
  }
  if (targetStatus === "COMPLETED") {
    await notify(
      contribution.sponsorId,
      "Xác nhận tài trợ",
      `Khoản tài trợ ${contribution.amount.toString()} VNĐ đã được ghi nhận. Mã giao dịch: ${contribution.paymentReference}.`,
      "CONTRIBUTION_RECEIPT"
    );
  }
  return {
    contributionStatus: targetStatus,
    result: targetStatus === "COMPLETED" ? "CONTRIBUTION_SUCCESS" : "CONTRIBUTION_FAILED",
  };
};

// FR-SPO-06
const getMyContributions = async (sponsorId, query, paging) => {
  const filter = { sponsorId };
  if (query.status) filter.contributionStatus = { $in: String(query.status).split(",") };
  if (query.campaignId && mongoose.isValidObjectId(query.campaignId)) filter.campaignId = query.campaignId;

  const [items, total, totals] = await Promise.all([
    SponsorContribution.find(filter)
      .sort({ contributedAt: -1 })
      .skip(paging.skip)
      .limit(paging.pageSize)
      .populate("campaignId", "title status")
      .lean(),
    SponsorContribution.countDocuments(filter),
    SponsorContribution.aggregate([
      { $match: { sponsorId: new mongoose.Types.ObjectId(String(sponsorId)), contributionStatus: "COMPLETED" } },
      { $group: { _id: null, total: { $sum: "$amount" } } },
    ]),
  ]);

  return {
    ...paged(
      items.map(({ campaignId: campaign, providerMetadata, ...item }) => ({
        ...item,
        paymentId: item._id,
        contributionId: item._id,
        campaignId: campaign ? campaign._id : null,
        campaignTitle: campaign ? campaign.title : null,
        campaignStatus: campaign ? campaign.status : null,
        remainingSeconds: paymentService.computeRemainingSeconds(item.expiredAt),
      })),
      total,
      paging
    ),
    totalContributed: totals.length ? totals[0].total : toDec(0),
  };
};

/**
 * FR-SPO-07..10: Báo cáo tác động (impact report) của Campaign cho Sponsor đã tài trợ.
 * Chỉ trả về số liệu tổng hợp — tuyệt đối không để lộ danh tính hoặc hồ sơ của học viên (NFR-04).
 */
const getCampaignImpact = async (sponsorId, campaignId) => {
  const campaign = await campaignService.getCampaignOrThrow(campaignId);

  const myContributions = await SponsorContribution.find({
    campaignId: campaign._id,
    sponsorId,
    contributionStatus: "COMPLETED",
  }).lean();
  if (!myContributions.length) {
    throw FORBIDDEN("Impact report is only available for campaigns you have contributed to");
  }

  const scholarships = await Scholarship.find({ campaignId: campaign._id }).select("_id").lean();
  const usages = await ScholarshipUsage.find({
    scholarshipId: { $in: scholarships.map((s) => s._id) },
    status: "CONFIRMED",
  })
    .select("scholarshipId classId")
    .lean();

  const funded = toNum(campaign.fundedAmount);
  const used = toNum(campaign.usedAmount);
  const myTotal = myContributions.reduce((sum, item) => sum + toNum(item.amount), 0);
  const percent = (part, whole) => (whole > 0 ? Math.round((part / whole) * 10000) / 100 : 0);

  return {
    campaign: toPublic(campaignService.present(campaign.toObject())),
    myContribution: {
      total: toDec(myTotal),
      count: myContributions.length,
      shareOfFund: percent(myTotal, funded),
    },
    fundUsage: {
      fundedAmount: campaign.fundedAmount,
      allocatedAmount: campaign.allocatedAmount,
      usedAmount: campaign.usedAmount,
      unallocatedAmount: toDec(funded - toNum(campaign.allocatedAmount)),
      usedPercent: percent(used, funded),
    },
    impact: {
      sponsoredStudentCount: scholarships.length,
      studentsUsingScholarshipCount: new Set(usages.map((u) => u.scholarshipId.toString())).size,
      enrollmentsFundedCount: usages.length,
      classesSupportedCount: new Set(usages.map((u) => u.classId.toString())).size,
    },
  };
};

// Public Donation Feed: only confirmed completed contributions, no sensitive PII
const getPublicDonationFeed = async (campaignId, query = {}, paging = { skip: 0, pageSize: 20 }) => {
  const campaign = await campaignService.getCampaignOrThrow(campaignId);
  const filter = {
    campaignId: campaign._id,
    contributionStatus: "COMPLETED",
  };

  const rawSearch = typeof query.search === "string" ? query.search.trim() : "";
  if (rawSearch) {
    const escaped = rawSearch.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const regex = new RegExp(escaped, "i");
    filter.$or = [
      {
        isAnonymous: false,
        isModerated: { $ne: true },
        donorDisplayName: regex,
      },
      {
        isModerated: { $ne: true },
        donorMessage: regex,
      },
    ];
  }

  const [items, total] = await Promise.all([
    SponsorContribution.find(filter)
      .sort({ contributedAt: -1 })
      .skip(paging.skip)
      .limit(paging.pageSize)
      .select("_id amount contributedAt isAnonymous donorDisplayName donorMessage isModerated")
      .lean(),
    SponsorContribution.countDocuments(filter),
  ]);

  const mapped = items.map((item) => {
    const isAnon = Boolean(item.isAnonymous || item.isModerated);
    return {
      id: item._id,
      amount: item.amount,
      contributedAt: item.contributedAt,
      isAnonymous: isAnon,
      donorDisplayName: isAnon ? "Nhà tài trợ ẩn danh" : (item.donorDisplayName || "Nhà tài trợ ẩn danh"),
      donorMessage: item.isModerated ? "[Nội dung đã được quản trị viên ẩn]" : (item.donorMessage || null),
    };
  });

  return paged(mapped, total, paging);
};

// Public Contribution Status: secure lookup by publicReceiptId & receiptToken (or orderCode + receiptToken)
const getPublicContributionStatus = async (payload = {}) => {
  const { publicReceiptId, receiptToken, orderCode } = payload;
  if (!receiptToken || typeof receiptToken !== "string" || !receiptToken.trim()) {
    throw new AppError("receiptToken là bắt buộc để tra cứu trạng thái giao dịch", "UNAUTHORIZED", 401);
  }

  const receiptTokenHash = crypto.createHash("sha256").update(receiptToken.trim()).digest("hex");
  let contribution = null;

  if (publicReceiptId && typeof publicReceiptId === "string") {
    contribution = await SponsorContribution.findOne({ publicReceiptId: publicReceiptId.trim() })
      .populate("campaignId", "title status");
  } else if (orderCode && Number.isSafeInteger(Number(orderCode))) {
    contribution = await SponsorContribution.findOne({ orderCode: Number(orderCode) })
      .populate("campaignId", "title status");
  } else {
    throw new AppError("publicReceiptId hoặc orderCode là bắt buộc", "VALIDATION_ERROR", 400);
  }

  if (!contribution) {
    throw new AppError("Không tìm thấy thông tin đóng góp", "NOT_FOUND", 404);
  }

  if (contribution.receiptTokenHash !== receiptTokenHash) {
    throw new AppError("Mã xác thực receiptToken không hợp lệ", "INVALID_RECEIPT_TOKEN", 401);
  }

  if (contribution.receiptTokenRevokedAt) {
    throw new AppError("Thông tin biên nhận đã bị thu hồi", "RECEIPT_NOT_FOUND", 404);
  }

  if (contribution.receiptTokenExpiresAt && new Date(contribution.receiptTokenExpiresAt) < new Date()) {
    throw new AppError("Biên nhận đã hết thời hạn tra cứu", "RECEIPT_EXPIRED", 401);
  }

  // Active Polling: verify directly with PayOS when still PENDING and orderCode is present
  if (contribution.contributionStatus === "PENDING" && contribution.orderCode) {
    const channelKey = contribution.channelKey || "DONATION";
    const isEnabled = payosService.isPayosEnabled(channelKey);
    if (isEnabled) {
      try {
        const info = await payosService.getPaymentLinkInfo(channelKey, contribution.orderCode);
        if (info && info.status === "PAID" && Array.isArray(info.transactions) && info.transactions.length > 0) {
          const payosWebhookService = require("./payosWebhookService");
          await payosWebhookService.settleVerifiedProviderQuery(channelKey, info, {
            contributionId: contribution._id,
          });
          const reloaded = await SponsorContribution.findById(contribution._id).populate("campaignId", "title status");
          if (reloaded) contribution = reloaded;
        }
      } catch (_) {
        // Direct query error/timeout does not fail status check
      }
    }
  }

  const isAnon = Boolean(contribution.isAnonymous || contribution.isModerated);
  const donorName = isAnon ? "Nhà tài trợ ẩn danh" : (contribution.donorDisplayName || "Nhà tài trợ ẩn danh");

  return {
    publicReceiptId: contribution.publicReceiptId,
    contributionId: contribution._id,
    campaignId: contribution.campaignId ? contribution.campaignId._id : null,
    campaignTitle: contribution.campaignId ? contribution.campaignId.title : null,
    amount: contribution.amount,
    contributionStatus: contribution.contributionStatus,
    isCompleted: contribution.contributionStatus === "COMPLETED",
    donorDisplayName: donorName,
    contributedAt: contribution.contributedAt,
    orderCode: contribution.orderCode,
  };
};

// Public Official Receipt: full printable receipt info
const getPublicContributionReceipt = async ({ publicReceiptId, receiptToken }) => {
  if (!publicReceiptId || typeof publicReceiptId !== "string" || !receiptToken || typeof receiptToken !== "string") {
    throw new AppError("publicReceiptId and receiptToken are required", "VALIDATION_ERROR", 400);
  }

  const contribution = await SponsorContribution.findOne({
    publicReceiptId: publicReceiptId.trim(),
  }).populate("campaignId", "title status coverImage");

  if (!contribution) {
    throw new AppError("Không tìm thấy thông tin biên nhận", "RECEIPT_NOT_FOUND", 404);
  }

  const receiptTokenHash = crypto.createHash("sha256").update(receiptToken).digest("hex");
  if (contribution.receiptTokenHash !== receiptTokenHash || contribution.receiptTokenRevokedAt) {
    throw new AppError("Mã xác thực biên nhận không hợp lệ", "INVALID_RECEIPT_TOKEN", 401);
  }

  if (contribution.receiptTokenExpiresAt && new Date(contribution.receiptTokenExpiresAt) < new Date()) {
    throw new AppError("Biên nhận đã hết thời hạn tra cứu", "RECEIPT_EXPIRED", 401);
  }

  const isAnon = Boolean(contribution.isAnonymous || contribution.isModerated);
  const donorName = isAnon ? "Nhà tài trợ ẩn danh" : (contribution.donorDisplayName || "Nhà tài trợ ẩn danh");

  const receipt = {
    publicReceiptId: contribution.publicReceiptId,
    contributionId: contribution._id,
    campaignId: contribution.campaignId ? contribution.campaignId._id : null,
    campaignTitle: contribution.campaignId ? contribution.campaignId.title : null,
    amount: contribution.amount,
    contributionStatus: contribution.contributionStatus,
    donorDisplayName: donorName,
    donorMessage: contribution.isModerated ? "[Nội dung đã được quản trị viên ẩn]" : (contribution.donorMessage || null),
    contributedAt: contribution.contributedAt,
    paymentReference: contribution.paymentReference,
    organizationName: "Edunity",
    thankYouMessage: "Sự sẻ chia của bạn đang góp phần giúp các em học sinh có thêm cơ hội đến trường. Edunity trân trọng từng đóng góp của bạn.",
  };

  return {
    ...receipt,
    receipt,
  };
};

// FR-ADM-15: List contributions of a specific campaign
const adminListContributions = async (campaignId, query, paging) => {
  const campaign = await campaignService.getCampaignOrThrow(campaignId);
  const filter = { campaignId: campaign._id };
  if (query.status) filter.contributionStatus = { $in: String(query.status).split(",") };
  if (query.source) filter.contributionSource = { $in: String(query.source).split(",") };

  const [items, total] = await Promise.all([
    SponsorContribution.find(filter)
      .sort({ contributedAt: -1 })
      .skip(paging.skip)
      .limit(paging.pageSize)
      .populate("sponsorId", "email sponsorProfile")
      .populate("contributorUserId", "email studentProfile teacherProfile")
      .lean(),
    SponsorContribution.countDocuments(filter),
  ]);
  return paged(items, total, paging);
};

// Admin: List all contributions across campaigns with comprehensive filters
const adminListAllContributions = async (query = {}, paging = { skip: 0, pageSize: 20 }) => {
  const filter = {};
  if (query.campaignId && mongoose.isValidObjectId(query.campaignId)) {
    filter.campaignId = query.campaignId;
  }
  if (query.status) {
    filter.contributionStatus = { $in: String(query.status).split(",") };
  }
  if (query.source) {
    filter.contributionSource = { $in: String(query.source).split(",") };
  }
  if (query.search) {
    const s = String(query.search).trim();
    const isNum = Number.isSafeInteger(Number(s));
    filter.$or = [
      { donorDisplayName: { $regex: s, $options: "i" } },
      { publicReceiptId: { $regex: s, $options: "i" } },
      { paymentReference: { $regex: s, $options: "i" } },
      ...(isNum ? [{ orderCode: Number(s) }] : []),
    ];
  }

  const [items, total] = await Promise.all([
    SponsorContribution.find(filter)
      .sort({ contributedAt: -1 })
      .skip(paging.skip)
      .limit(paging.pageSize)
      .populate("campaignId", "title status")
      .populate("sponsorId", "email sponsorProfile")
      .populate("contributorUserId", "email studentProfile teacherProfile")
      .lean(),
    SponsorContribution.countDocuments(filter),
  ]);

  return paged(items, total, paging);
};

// Admin: Moderate contribution content (hide message, force anonymous)
const adminModerateContribution = async (adminUserId, contributionId, body = {}) => {
  const contribution = await SponsorContribution.findById(contributionId);
  if (!contribution) {
    throw new AppError("Không tìm thấy khoản đóng góp", "NOT_FOUND", 404);
  }

  const isModerated = Boolean(body.isModerated);
  const moderationReason = body.moderationReason ? String(body.moderationReason).trim().slice(0, 200) : null;
  const forceAnonymous = Boolean(body.forceAnonymous);

  contribution.isModerated = isModerated;
  contribution.moderationReason = moderationReason;
  contribution.moderatedBy = adminUserId;
  contribution.moderatedAt = new Date();

  if (forceAnonymous) {
    contribution.isAnonymous = true;
    contribution.donorDisplayName = "Nhà tài trợ ẩn danh";
    contribution.donorNameSource = "ANONYMOUS";
  }

  await contribution.save();
  return contribution;
};

// Admin: Sync contribution with PayOS
const adminSyncContribution = async (adminUserId, contributionId) => {
  const contribution = await SponsorContribution.findById(contributionId);
  if (!contribution) {
    throw new AppError("Không tìm thấy khoản đóng góp", "NOT_FOUND", 404);
  }
  if (!contribution.orderCode) {
    throw new AppError("Khoản đóng góp không có mã orderCode", "VALIDATION_ERROR", 400);
  }
  const result = await paymentService.adminSyncProviderOrder(adminUserId, contribution.orderCode);
  return result;
};

module.exports = {
  createContribution,
  createPublicContribution,
  processWebhook,
  getMyContributions,
  getCampaignImpact,
  getPublicDonationFeed,
  getPublicContributionStatus,
  getPublicContributionReceipt,
  adminListContributions,
  adminListAllContributions,
  adminModerateContribution,
  adminSyncContribution,
};
