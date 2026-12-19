const { RefundCase } = require("../models");
const { toNum, toDec } = require("../utils/money");

const COMMITTED_DONATION_REFUND_STATUSES = Object.freeze([
  "APPROVED",
  "PENDING_BANK_TRANSFER",
  "AWAITING_BANK_VERIFICATION",
  "TRANSFER_IN_PROGRESS",
  "TRANSFER_FAILED",
]);

const OPEN_REVIEW_DONATION_REFUND_STATUSES = Object.freeze([
  "WAITING_SOURCE_ACCOUNT",
  "NEEDS_REVIEW",
  "IN_REVIEW",
]);

/**
 * Determine whether a campaign's funding phase has ended so official slot allocation can begin.
 * DRAFT campaigns have never opened funding and are strictly excluded.
 */
const isCampaignFundingEnded = (campaign, now = new Date()) => {
  if (!campaign || campaign.status === "DRAFT") return false;
  if (Boolean(campaign.fundingClosed) || campaign.status === "CLOSED") return true;
  if (campaign.fundingEnd && new Date(campaign.fundingEnd) <= now) return true;
  return false;
};

/**
 * Aggregate pending/committed RefundCase obligations tied to SponsorContributions of a campaign.
 * - approvedPendingRefund: approved/in-flight refunds not yet settled into campaign.refundedAmount
 * - openReviewRefund: unapproved refund cases awaiting verification/review
 */
const getCampaignPendingDonationRefunds = async (campaignId, session = null) => {
  if (!campaignId) return { approvedPendingRefund: 0, openReviewRefund: 0 };

  const pipeline = [
    {
      $match: {
        purpose: "DONATION",
        unappliedReceipt: { $ne: true },
        relatedContributionId: { $ne: null },
        status: {
          $in: [...COMMITTED_DONATION_REFUND_STATUSES, ...OPEN_REVIEW_DONATION_REFUND_STATUSES],
        },
      },
    },
    {
      $lookup: {
        from: "sponsorcontributions",
        localField: "relatedContributionId",
        foreignField: "_id",
        as: "contrib",
      },
    },
    { $unwind: "$contrib" },
    { $match: { "contrib.campaignId": campaignId } },
    {
      $group: {
        _id: "$status",
        total: { $sum: { $ifNull: ["$approvedAmount", "$eligibleAmount"] } },
      },
    },
  ];

  const agg = RefundCase.aggregate(pipeline);
  if (session) agg.session(session);
  const rows = await agg;

  let approvedPendingRefund = 0;
  let openReviewRefund = 0;
  for (const row of rows) {
    const val = Math.max(0, toNum(row.total || 0));
    if (COMMITTED_DONATION_REFUND_STATUSES.includes(row._id)) {
      approvedPendingRefund += val;
    } else if (OPEN_REVIEW_DONATION_REFUND_STATUSES.includes(row._id)) {
      openReviewRefund += val;
    }
  }
  return { approvedPendingRefund, openReviewRefund };
};

/**
 * Canonical campaign budget & official slot calculation shared across
 * campaignService, scholarshipNominationService, scholarshipAwardService,
 * scholarshipPaymentService, settlementService, financeService, and transparency.
 *
 * Financial invariant:
 * - `fundedAmount`: gross confirmed donations (excludes PENDING contributions and never includes restored scholarship balances).
 * - `refundedAmount`: completed donor refunds settled out of the campaign fund.
 * - `approvedPendingRefund`: approved donor refund obligations awaiting bank transfer/verification.
 * - `netEligibleFund` = max(0, fundedAmount - refundedAmount - approvedPendingRefund).
 * - `allocatedAmount`: total scholarship budget currently committed to active/locked awards (ALREADY INCLUDES `usedAmount`).
 * - `usedAmount`: subset of `allocatedAmount` actually consumed for tuition payments (NEVER subtract twice).
 * - `activeScholarshipBalance` = max(0, allocatedAmount - usedAmount).
 * - `availableFund` (uncommitted fund available for new awards) = max(0, netEligibleFund - allocatedAmount).
 * - `unconsumedNetFund` (net cash backing remaining scholarship redemptions) = max(0, netEligibleFund - usedAmount).
 */
const calculateCampaignBudget = (campaign, overrides = {}) => {
  const targetBudget = Math.max(0, toNum(campaign?.targetBudget || 0));
  const fundedAmount = Math.max(0, toNum(campaign?.fundedAmount || 0));
  const refundedAmount = Math.max(0, toNum(campaign?.refundedAmount || 0));
  const approvedPendingRefund = Math.max(
    0,
    overrides.approvedPendingRefund !== undefined
      ? toNum(overrides.approvedPendingRefund)
      : toNum(campaign?.approvedPendingRefund || 0)
  );
  const openReviewRefund = Math.max(0, toNum(overrides.openReviewRefund || 0));
  const pendingFund = Math.max(0, toNum(campaign?.pendingFund || 0));

  const allocatedAmount = Math.max(0, toNum(campaign?.allocatedAmount || 0));
  const usedAmount = Math.max(0, toNum(campaign?.usedAmount || 0));
  const awardAmountPerStudent = toNum(campaign?.awardAmountPerStudent || 0);
  const expectedSlots = Math.max(0, Number(campaign?.expectedSlots || 0));
  const allowSlotExpansion = Boolean(campaign?.allowSlotExpansion);

  const netEligibleFund = Math.max(0, fundedAmount - refundedAmount - approvedPendingRefund);
  const activeScholarshipBalance = Math.max(0, allocatedAmount - usedAmount);
  const availableFund = Math.max(0, netEligibleFund - allocatedAmount);
  const unconsumedNetFund = Math.max(0, netEligibleFund - usedAmount);

  const computedSlotsByNetFund =
    awardAmountPerStudent > 0 ? Math.floor(netEligibleFund / awardAmountPerStudent) : 0;
  const policyCappedSlots = allowSlotExpansion
    ? computedSlotsByNetFund
    : Math.min(computedSlotsByNetFund, expectedSlots);

  const hasExplicitOfficialSlots =
    campaign?.officialSlotCount !== null && campaign?.officialSlotCount !== undefined;
  const effectiveOfficialSlots = hasExplicitOfficialSlots
    ? Math.min(Math.max(0, Number(campaign.officialSlotCount)), policyCappedSlots)
    : policyCappedSlots;

  const maxSlotsByAvailableFund =
    awardAmountPerStudent > 0 ? Math.floor(availableFund / awardAmountPerStudent) : 0;
  const subslotRemainder =
    awardAmountPerStudent > 0 ? netEligibleFund % awardAmountPerStudent : 0;
  const unallocatedRemainder = Math.max(
    0,
    netEligibleFund - effectiveOfficialSlots * Math.max(0, awardAmountPerStudent)
  );

  return {
    targetBudget,
    fundedAmount,
    pendingFund,
    refundedAmount,
    approvedPendingRefund,
    openReviewRefund,
    netEligibleFund,
    allocatedAmount,
    usedAmount,
    activeScholarshipBalance,
    availableFund,
    unconsumedNetFund,
    awardAmountPerStudent,
    expectedSlots,
    allowSlotExpansion,
    computedSlotsByNetFund,
    policyCappedSlots,
    officialSlotCount: hasExplicitOfficialSlots ? Number(campaign.officialSlotCount) : null,
    effectiveOfficialSlots,
    maxSlotsByAvailableFund,
    subslotRemainder,
    unallocatedRemainder,
    toDecimals: () => ({
      receivedFund: toDec(fundedAmount),
      confirmedFund: toDec(fundedAmount),
      pendingFund: toDec(pendingFund),
      refundedFund: toDec(refundedAmount),
      approvedPendingRefund: toDec(approvedPendingRefund),
      netEligibleFund: toDec(netEligibleFund),
      allocatedAmount: toDec(allocatedAmount),
      usedAmount: toDec(usedAmount),
      activeScholarshipBalance: toDec(activeScholarshipBalance),
      availableFund: toDec(availableFund),
      unallocatedRemainder: toDec(unallocatedRemainder),
      subslotRemainder: toDec(subslotRemainder),
    }),
  };
};

const refreshCampaignFundingSlots = async (campaign, session) => {
  const pendingRefunds = await getCampaignPendingDonationRefunds(campaign._id, session);
  const budget = calculateCampaignBudget(campaign, pendingRefunds);
  if (!["BATCH_LOCKED", "DISBURSED", "PARTIALLY_DISBURSED"].includes(campaign.awardStatus)) {
    campaign.officialSlotCount = budget.policyCappedSlots;
  }
  if (campaign.fundingReconciledAt) campaign.officialEligibleFunding = toDec(budget.netEligibleFund);
  await campaign.save({ session });
  return budget;
};

module.exports = {
  COMMITTED_DONATION_REFUND_STATUSES,
  OPEN_REVIEW_DONATION_REFUND_STATUSES,
  isCampaignFundingEnded,
  getCampaignPendingDonationRefunds,
  calculateCampaignBudget,
  refreshCampaignFundingSlots,
};
