const mongoose = require("mongoose");
const { Schema } = mongoose;
const {
  SCHOLARSHIP_AWARD_SELECTION_STATUSES,
  SCHOLARSHIP_AWARD_ITEM_DISBURSEMENT_STATUSES,
} = require("./constants");

const scholarshipAwardBatchItemSchema = new Schema(
  {
    batchId: {
      type: Schema.Types.ObjectId,
      ref: "ScholarshipAwardBatch",
      required: true,
      index: true,
    },
    campaignId: {
      type: Schema.Types.ObjectId,
      ref: "ScholarshipCampaign",
      required: true,
      index: true,
    },
    applicationId: {
      type: Schema.Types.ObjectId,
      ref: "ScholarshipApplication",
      required: true,
      index: true,
    },
    studentId: {
      type: Schema.Types.ObjectId,
      ref: "User",
      required: true,
      index: true,
    },
    sourceOrganizationId: {
      type: Schema.Types.ObjectId,
      ref: "VerificationOrganization",
      default: null,
      index: true,
    },
    reportId: {
      type: Schema.Types.ObjectId,
      ref: "VerificationReport",
      required: true,
    },
    acceptedRevisionId: {
      type: Schema.Types.ObjectId,
      ref: "VerificationReportRevision",
      default: null,
    },
    priorityScore: {
      type: Number,
      required: true,
      default: 0,
    },
    scoreBreakdown: {
      type: [Schema.Types.Mixed],
      default: [],
    },
    tieBreakScore: {
      type: Number,
      default: 0,
    },
    tieBreakDetails: {
      type: Schema.Types.Mixed,
      default: null,
    },
    rank: {
      type: Number,
      required: true,
      min: 1,
    },
    selectionStatus: {
      type: String,
      enum: SCHOLARSHIP_AWARD_SELECTION_STATUSES,
      required: true,
      index: true,
    },
    selectionSource: {
      type: String,
      enum: ["SYSTEM_RECOMMENDED", "ADMIN_ADJUSTED"],
      default: "SYSTEM_RECOMMENDED",
    },
    adjustmentAction: {
      type: String,
      trim: true,
      default: null,
    },
    adjustmentReason: {
      type: String,
      trim: true,
      default: null,
    },
    awardAmount: {
      type: Schema.Types.Decimal128,
      required: true,
      default: 0,
    },
    disbursementStatus: {
      type: String,
      enum: SCHOLARSHIP_AWARD_ITEM_DISBURSEMENT_STATUSES,
      default: "PENDING",
      index: true,
    },
    disbursedAt: {
      type: Date,
      default: null,
    },
    scholarshipId: {
      type: Schema.Types.ObjectId,
      ref: "Scholarship",
      default: null,
    },
    scholarshipCode: {
      type: String,
      trim: true,
      default: null,
    },
    failureReason: {
      type: String,
      trim: true,
      default: null,
    },
    retryCount: {
      type: Number,
      default: 0,
      min: 0,
    },
    snapshot: {
      type: Schema.Types.Mixed,
      default: () => ({}),
    },
    isDeleted: {
      type: Boolean,
      default: false,
    },
  },
  { timestamps: true }
);

scholarshipAwardBatchItemSchema.index(
  { batchId: 1, applicationId: 1 },
  { unique: true }
);

scholarshipAwardBatchItemSchema.index({
  campaignId: 1,
  studentId: 1,
  selectionStatus: 1,
});

module.exports = mongoose.model("ScholarshipAwardBatchItem", scholarshipAwardBatchItemSchema);
