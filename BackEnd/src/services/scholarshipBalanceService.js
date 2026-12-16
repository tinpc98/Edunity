const mongoose = require("mongoose");
const { Scholarship, ScholarshipUsage, ScholarshipCampaign } = require("../models");
const { toNum, toDec } = require("../utils/money");

const syncScholarshipUsedAmount = async (scholarship, session) => {
  const [row] = await ScholarshipUsage.aggregate([
    { $match: { scholarshipId: scholarship._id, status: "CONFIRMED", isReverted: { $ne: true } } },
    { $group: { _id: null, amount: { $sum: { $ifNull: ["$amount", "$appliedAmount"] } } } },
  ]).session(session);
  scholarship.usedAmount = toDec(toNum(row?.amount || 0));
};

/**
 * Safely adjust ScholarshipCampaign allocatedAmount and/or usedAmount without allowing
 * negative balances or allowing allocatedAmount to drop below usedAmount.
 */
const adjustCampaignScholarshipBalances = async (
  campaignId,
  { deltaAllocated = 0, deltaUsed = 0 },
  session = null
) => {
  if (!campaignId || (deltaAllocated === 0 && deltaUsed === 0)) return;
  const camp = await ScholarshipCampaign.findById(campaignId)
    .select("allocatedAmount usedAmount")
    .session(session);
  if (!camp) return;

  const currentUsed = Math.max(0, toNum(camp.usedAmount || 0));
  const currentAllocated = Math.max(0, toNum(camp.allocatedAmount || 0));

  const nextUsed = Math.max(0, currentUsed + deltaUsed);
  const nextAllocated = Math.max(nextUsed, Math.max(0, currentAllocated + deltaAllocated));

  camp.usedAmount = toDec(nextUsed);
  camp.allocatedAmount = toDec(nextAllocated);
  await camp.save({ session });
};

/**
 * Release a PENDING scholarship hold (e.g., 15-minute MIXED payment hold expired or cancelled).
 * - Never touches campaign.usedAmount (hold was never confirmed as consumed).
 * - Never reactivates or extends an expired scholarship.
 * - If the scholarship is already EXPIRED or passed expiresAt during the hold, releases the
 *   expired unused commitment back from campaign.allocatedAmount cleanly without double-deducting.
 */
const releasePendingScholarshipHold = async (
  enrollmentId,
  { session = null, now = new Date() } = {}
) => {
  const pendingUsages = await ScholarshipUsage.find({
    enrollmentId,
    status: "PENDING",
  }).session(session);

  for (const usage of pendingUsages) {
    const claimed = await ScholarshipUsage.findOneAndUpdate(
      { _id: usage._id, status: "PENDING" },
      { $set: { status: "RELEASED" } },
      { session, returnDocument: "after" }
    );
    if (!claimed) continue;

    const holdAmount = Math.max(0, toNum(claimed.amount || 0));
    if (holdAmount <= 0 || !claimed.scholarshipId) continue;

    const scholarship = await Scholarship.findById(claimed.scholarshipId).session(session);
    if (!scholarship || scholarship.status === "REVOKED") continue;

    const prevRemaining = Math.max(0, toNum(scholarship.remainingAmount || 0));
    const maxAllocated = Math.max(0, toNum(scholarship.allocatedAmount || 0));
    const nextRemaining =
      maxAllocated > 0 ? Math.min(maxAllocated, prevRemaining + holdAmount) : prevRemaining + holdAmount;
    const credited = Math.max(0, nextRemaining - prevRemaining);

    const wasAlreadyExpired = scholarship.status === "EXPIRED";
    const isPastExpiry = Boolean(scholarship.expiresAt && new Date(scholarship.expiresAt) <= now);

    if (wasAlreadyExpired) {
      scholarship.remainingAmount = toDec(nextRemaining);
      scholarship.status = "EXPIRED";
      await scholarship.save({ session });
      if (scholarship.campaignId && credited > 0) {
        await adjustCampaignScholarshipBalances(
          scholarship.campaignId,
          { deltaAllocated: -credited, deltaUsed: 0 },
          session
        );
      }
    } else if (isPastExpiry) {
      scholarship.remainingAmount = toDec(nextRemaining);
      scholarship.status = "EXPIRED";
      await scholarship.save({ session });
      if (scholarship.campaignId && nextRemaining > 0) {
        await adjustCampaignScholarshipBalances(
          scholarship.campaignId,
          { deltaAllocated: -nextRemaining, deltaUsed: 0 },
          session
        );
      }
    } else {
      scholarship.remainingAmount = toDec(nextRemaining);
      scholarship.status = "ACTIVE";
      await scholarship.save({ session });
    }
  }
};

/**
 * Restore a CONFIRMED scholarship usage (e.g., class cancelled, V4 refund, or legacy refund approval).
 * - Never refunds cash for the scholarship-sponsored portion.
 * - Never reactivates or extends an EXPIRED scholarship.
 * - Correctly reconciles both campaign.usedAmount and (when expired) campaign.allocatedAmount.
 */
const restoreConsumedScholarship = async (enrollmentId, session = null, now = new Date()) => {
  if (!session) {
    return mongoose.connection.transaction((transaction) =>
      restoreConsumedScholarship(enrollmentId, transaction, now)
    );
  }
  const confirmedUsages = await ScholarshipUsage.find({
    enrollmentId,
    status: "CONFIRMED",
    isReverted: { $ne: true },
  }).session(session);

  for (const usage of confirmedUsages) {
    const claimed = await ScholarshipUsage.findOneAndUpdate(
      { _id: usage._id, status: "CONFIRMED", isReverted: { $ne: true } },
      { $set: { isReverted: true, revertedAt: now } },
      { session, returnDocument: "after" }
    );
    if (!claimed) continue;

    const amount = Math.max(0, toNum(claimed.amount || claimed.appliedAmount || 0));
    if (amount <= 0 || !claimed.scholarshipId) continue;

    const scholarship = await Scholarship.findById(claimed.scholarshipId).session(session);
    if (!scholarship) continue;
    await syncScholarshipUsedAmount(scholarship, session);

    const campaignId = claimed.campaignId || scholarship.campaignId;
    if (scholarship.status === "REVOKED") {
      await scholarship.save({ session });
      if (campaignId) {
        await adjustCampaignScholarshipBalances(
          campaignId,
          { deltaAllocated: 0, deltaUsed: -amount },
          session
        );
      }
      continue;
    }

    const prevRemaining = Math.max(0, toNum(scholarship.remainingAmount || 0));
    const maxAllocated = Math.max(0, toNum(scholarship.allocatedAmount || 0));
    const nextRemaining =
      maxAllocated > 0 ? Math.min(maxAllocated, prevRemaining + amount) : prevRemaining + amount;
    const credited = Math.max(0, nextRemaining - prevRemaining);

    const wasAlreadyExpired = scholarship.status === "EXPIRED";
    const isPastExpiry = Boolean(scholarship.expiresAt && new Date(scholarship.expiresAt) <= now);

    if (wasAlreadyExpired) {
      scholarship.remainingAmount = toDec(nextRemaining);
      scholarship.status = "EXPIRED";
      await scholarship.save({ session });
      if (campaignId) {
        await adjustCampaignScholarshipBalances(
          campaignId,
          { deltaAllocated: -credited, deltaUsed: -amount },
          session
        );
      }
    } else if (isPastExpiry) {
      scholarship.remainingAmount = toDec(nextRemaining);
      scholarship.status = "EXPIRED";
      await scholarship.save({ session });
      if (campaignId) {
        await adjustCampaignScholarshipBalances(
          campaignId,
          { deltaAllocated: -nextRemaining, deltaUsed: -amount },
          session
        );
      }
    } else {
      scholarship.remainingAmount = toDec(nextRemaining);
      if (scholarship.status === "EXHAUSTED" && nextRemaining > 0) {
        scholarship.status = "ACTIVE";
      }
      await scholarship.save({ session });
      if (campaignId) {
        await adjustCampaignScholarshipBalances(
          campaignId,
          { deltaAllocated: 0, deltaUsed: -amount },
          session
        );
      }
    }
  }
};

module.exports = {
  syncScholarshipUsedAmount,
  adjustCampaignScholarshipBalances,
  releasePendingScholarshipHold,
  restoreConsumedScholarship,
};
