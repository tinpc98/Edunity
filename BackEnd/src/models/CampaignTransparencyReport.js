const mongoose = require("mongoose");
const { Schema } = mongoose;
const { softDeletePlugin } = require("./plugins");

const activityImageSchema = new Schema(
  {
    url: { type: String, required: true, trim: true },
    caption: { type: String, default: "", trim: true },
    uploadedAt: { type: Date, default: Date.now },
    isPublic: { type: Boolean, default: true },
  },
  { _id: true }
);

const reportRevisionSchema = new Schema(
  {
    version: { type: Number, required: true },
    action: { type: String, required: true }, // E.g., DRAFT_SAVED, PUBLISHED, UNPUBLISHED
    changedBy: { type: Schema.Types.ObjectId, ref: "User", default: null },
    changedAt: { type: Date, default: Date.now },
    notes: { type: String, default: "" },
    previousStatus: { type: String, default: null },
    newStatus: { type: String, default: null },
  },
  { _id: false }
);

const campaignTransparencyReportSchema = new Schema(
  {
    campaignId: {
      type: Schema.Types.ObjectId,
      ref: "ScholarshipCampaign",
      required: true,
      index: true,
    },
    version: { type: Number, default: 1 },
    status: {
      type: String,
      enum: ["DRAFT", "PUBLISHED", "UNPUBLISHED"],
      default: "DRAFT",
      index: true,
    },
    title: {
      type: String,
      trim: true,
      default: "Báo cáo công khai kết quả trao học bổng & minh bạch tài chính",
    },
    summaryContent: {
      type: String,
      default: "",
    },
    communityMessage: {
      type: String,
      default:
        "Chân thành cảm ơn các nhà hảo tâm, cộng đồng và các đơn vị xác minh đã chung tay nâng bước các em học sinh có hoàn cảnh khó khăn.",
    },
    activityImages: {
      type: [activityImageSchema],
      default: [],
    },
    // Frozen financial breakdown at time of publish
    financialSnapshot: {
      type: Schema.Types.Mixed,
      default: null,
    },
    // Frozen progress counts at time of publish
    progressSnapshot: {
      type: Schema.Types.Mixed,
      default: null,
    },
    publishedAt: { type: Date, default: null },
    publishedBy: { type: Schema.Types.ObjectId, ref: "User", default: null },
    unpublishedAt: { type: Date, default: null },
    unpublishedBy: { type: Schema.Types.ObjectId, ref: "User", default: null },
    unpublishReason: { type: String, default: null },
    revisions: {
      type: [reportRevisionSchema],
      default: [],
    },
  },
  { timestamps: true }
);

campaignTransparencyReportSchema.plugin(softDeletePlugin);

campaignTransparencyReportSchema.index({ campaignId: 1, status: 1 });

module.exports = mongoose.model("CampaignTransparencyReport", campaignTransparencyReportSchema);
