/** Admin > AI: feature switches, token usage, moderation flags and chat hand-offs. */
const mongoose = require("mongoose");
const { AiSetting, AiUsageLog, AiFlag, AiHandoff, Message, User } = require("../models");
const reviewService = require("./reviewService");
const messagingService = require("./messagingService");
const { AppError, NOT_FOUND } = require("../utils/errors");
const { validationError, paged } = require("../utils/http");
const { FEATURES, getMode, model, loadSettings, isFeatureEnabled } = require("./aiProvider");
const { notify } = require("./notificationService");

const getSettings = async () => {
  const settings = await loadSettings();
  return {
    mode: getMode(),
    model: model(),
    features: await Promise.all(Object.entries(FEATURES).map(async ([key, { label, scheduled = false }]) => ({
      key, label, scheduled, enabled: await isFeatureEnabled(key, settings),
    }))),
  };
};

const setFeature = async (adminId, feature, enabled) => {
  if (!FEATURES[feature]) throw NOT_FOUND("Tính năng AI không tồn tại");
  if (typeof enabled !== "boolean") throw validationError("enabled must be true or false");
  await AiSetting.updateOne({ _id: "system" }, { $set: { [`features.${feature}`]: enabled, updatedBy: adminId } }, { upsert: true });
  return getSettings();
};

/** Calls and tokens per feature and model over the last `days` days (1-90). */
const getUsage = async (query = {}) => {
  const days = Math.min(Math.max(parseInt(query.days, 10) || 30, 1), 90);
  const since = new Date(Date.now() - days * 24 * 60 * 60 * 1000);
  const rows = await AiUsageLog.aggregate([
    { $match: { createdAt: { $gte: since } } },
    { $group: {
      _id: { feature: "$feature", model: "$model" },
      calls: { $sum: 1 },
      inputTokens: { $sum: "$inputTokens" },
      outputTokens: { $sum: "$outputTokens" },
      cacheReadTokens: { $sum: "$cacheReadTokens" },
      cacheWriteTokens: { $sum: "$cacheWriteTokens" },
    } },
    { $sort: { calls: -1 } },
  ]);
  return { days, items: rows.map(({ _id, ...totals }) => ({ feature: _id.feature, label: FEATURES[_id.feature]?.label || _id.feature, model: _id.model, ...totals })) };
};

const listQueue = async (Model, query, paging) => {
  const status = query.status || "OPEN";
  const filter = status === "ALL" ? {} : { status };
  const [items, total] = await Promise.all([
    Model.find(filter).sort({ createdAt: -1 }).skip(paging.skip).limit(paging.pageSize).lean(),
    Model.countDocuments(filter),
  ]);
  return { items, total };
};

const listFlags = async (query, paging) => {
  const { items, total } = await listQueue(AiFlag, query, paging);
  return paged(items.map(({ _id, ...flag }) => ({ id: String(_id), ...flag })), total, paging);
};

/**
 * Closes a flag. With hide=true the flagged review is hidden or the flagged message taken out of the conversation
 * (the same soft states an author's recall uses); nothing is deleted.
 */
const resolveFlag = async (adminId, flagId, body = {}) => {
  const status = body.status;
  if (!["RESOLVED", "DISMISSED"].includes(status)) throw validationError("status must be RESOLVED or DISMISSED");
  const note = body.note == null ? null : String(body.note).slice(0, 500);
  const flag = mongoose.isValidObjectId(flagId) ? await AiFlag.findById(flagId) : null;
  if (!flag) throw NOT_FOUND("Cờ không tồn tại");
  if (flag.status !== "OPEN") throw new AppError("Cờ này đã được xử lý", "FLAG_ALREADY_CLOSED", 409);
  if (status === "RESOLVED" && body.hide === true) {
    if (flag.sourceType === "REVIEW") {
      await reviewService.hideReview(adminId, flag.sourceId, note || "Admin ẩn sau khi xem cờ AI");
    } else {
      // shortcut: shows as a recalled message to participants; use moderationStatus once messaging reads it
      const message = await Message.findOneAndUpdate({ _id: flag.sourceId, isDeleted: { $ne: true } },
        { $set: { isDeleted: true, deletedAt: new Date(), deletedBy: adminId } });
      if (message) await messagingService.syncLatestConversationPreview(message.conversationId, null);
    }
  }
  Object.assign(flag, { status, resolvedBy: adminId, resolvedAt: new Date(), resolutionNote: note });
  await flag.save();
  return { id: String(flag._id), status: flag.status };
};

const listHandoffs = async (query, paging) => {
  const { items, total } = await listQueue(AiHandoff, query, paging);
  const users = await User.find({ _id: { $in: items.map((h) => h.userId) } }).select("email role studentProfile.fullName parentProfile.fullName teacherProfile.fullName sponsorProfile.fullName").lean();
  const userOf = new Map(users.map((u) => [String(u._id), u]));
  return paged(items.map(({ _id, userId, ...handoff }) => {
    const user = userOf.get(String(userId));
    const profile = user && (user.studentProfile || user.parentProfile || user.teacherProfile || user.sponsorProfile);
    return { id: String(_id), userId: String(userId), userEmail: user?.email ?? null, userName: profile?.fullName ?? null, ...handoff };
  }), total, paging);
};

/** Admin answers a hand-off; the reply reaches the user as a notification. */
const resolveHandoff = async (adminId, handoffId, body = {}) => {
  const reply = typeof body.reply === "string" ? body.reply.trim() : "";
  if (!reply || reply.length > 2000) throw validationError("reply must be 1 to 2000 characters");
  const handoff = mongoose.isValidObjectId(handoffId)
    ? await AiHandoff.findOneAndUpdate({ _id: handoffId, status: "OPEN" }, { $set: { status: "RESOLVED", resolvedBy: adminId, resolvedAt: new Date(), reply } }, { returnDocument: "after" })
    : null;
  if (!handoff) throw NOT_FOUND("Yêu cầu không tồn tại hoặc đã được xử lý");
  await notify(handoff.userId, "Edunity đã phản hồi yêu cầu hỗ trợ của bạn", reply, "AI_HANDOFF_REPLY", { dedupeKey: `AI_HANDOFF_REPLY:${handoff._id}` });
  return { id: String(handoff._id), status: handoff.status };
};

module.exports = { getSettings, setFeature, getUsage, listFlags, resolveFlag, listHandoffs, resolveHandoff };
