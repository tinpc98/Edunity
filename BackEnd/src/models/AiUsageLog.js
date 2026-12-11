const mongoose = require("mongoose");
const { Schema } = mongoose;

/** One Claude request: which feature, which model, how many tokens. Never the prompt or the answer. */
const aiUsageLogSchema = new Schema(
  {
    feature: { type: String, required: true },
    model: { type: String, required: true },
    userId: { type: Schema.Types.ObjectId, ref: "User", default: null }, // null for scheduled jobs
    inputTokens: { type: Number, default: 0 },
    outputTokens: { type: Number, default: 0 },
    cacheReadTokens: { type: Number, default: 0 },
    cacheWriteTokens: { type: Number, default: 0 },
    createdAt: { type: Date, default: Date.now, expires: 180 * 24 * 60 * 60 }, // keep 180 days
  },
  { versionKey: false }
);

aiUsageLogSchema.index({ feature: 1, createdAt: -1 });

module.exports = mongoose.model("AiUsageLog", aiUsageLogSchema);
