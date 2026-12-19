const mongoose = require("mongoose");
const { Schema } = mongoose;

/** Content the moderation job thinks an admin should look at. A flag hides nothing by itself. */
const aiFlagSchema = new Schema(
  {
    sourceType: { type: String, enum: ["MESSAGE", "REVIEW"], required: true },
    sourceId: { type: Schema.Types.ObjectId, required: true },
    category: { type: String, required: true },
    severity: { type: String, enum: ["CAO", "TRUNG_BINH", "THAP"], required: true },
    reason: { type: String, required: true },
    excerpt: { type: String, default: "" },
    status: { type: String, enum: ["OPEN", "RESOLVED", "DISMISSED"], default: "OPEN" },
    resolvedBy: { type: Schema.Types.ObjectId, ref: "User", default: null },
    resolvedAt: { type: Date, default: null },
    resolutionNote: { type: String, default: null },
  },
  { timestamps: true }
);

aiFlagSchema.index({ sourceType: 1, sourceId: 1 }, { unique: true });
aiFlagSchema.index({ status: 1, createdAt: -1 });

module.exports = mongoose.model("AiFlag", aiFlagSchema);
