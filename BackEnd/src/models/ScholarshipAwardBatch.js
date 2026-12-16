const mongoose = require("mongoose");
const { Schema } = mongoose;
const {
  SCHOLARSHIP_AWARD_BATCH_STATUSES,
  TIE_BREAK_RULE_CODES,
} = require("./constants");

const tieBreakRuleSchema = new Schema(
  {
    ruleCode: {
      type: String,
      enum: TIE_BREAK_RULE_CODES,
      default: null,
    },
    label: { type: String, trim: true, default: null },
    description: { type: String, trim: true, default: null },
    confirmedByAdminId: { type: Schema.Types.ObjectId, ref: "User", default: null },
    confirmedAt: { type: Date, default: null },
  },
  { _id: false }
);

const scholarshipAwardBatchSchema = new Schema(
  {
    campaignId: {
      type: Schema.Types.ObjectId,
      ref: "ScholarshipCampaign",
      required: true,
    },
    awardWorkflow: {
      type: String,
      enum: ["LEGACY_V3", "CAMPAIGN_NOMINATION"],
      default: "LEGACY_V3",
      index: true,
    },
    batchCode: {
      type: String,
      required: true,
      unique: true,
      uppercase: true,
      trim: true,
    },
    batchName: {
      type: String,
      trim: true,
      default: "",
    },
    version: {
      type: Number,
      default: 1,
      min: 1,
    },
    policyVersion: {
      type: Number,
      default: 0,
    },
    tieBreakRuleApplied: {
      type: tieBreakRuleSchema,
      default: () => ({}),
    },
    candidateCount: {
      type: Number,
      default: 0,
      min: 0,
    },
    selectedCount: {
      type: Number,
      default: 0,
      min: 0,
    },
    waitlistCount: {
      type: Number,
      default: 0,
      min: 0,
    },
    eligibleNotSelectedCount: {
      type: Number,
      default: 0,
      min: 0,
    },
    awardAmountPerStudent: {
      type: Schema.Types.Decimal128,
      required: true,
    },
    totalAllocatedAmount: {
      type: Schema.Types.Decimal128,
      required: true,
    },
    disbursementScheduledAt: {
      type: Date,
      default: null,
    },
    status: {
      type: String,
      enum: SCHOLARSHIP_AWARD_BATCH_STATUSES,
      default: "DRAFT",
      index: true,
    },
    snapshotHash: {
      type: String,
      trim: true,
      default: null,
    },
    rankingSnapshot: {
      type: [Schema.Types.Mixed],
      default: [],
    },
    workflowHistory: {
      type: [Schema.Types.Mixed],
      default: [],
    },
    notes: {
      type: String,
      trim: true,
      default: null,
    },
    idempotencyKey: {
      type: String,
      trim: true,
      default: null,
    },
    lockedAt: {
      type: Date,
      default: null,
    },
    lockedBy: {
      type: Schema.Types.ObjectId,
      ref: "User",
      default: null,
    },
    disbursedAt: {
      type: Date,
      default: null,
    },
    disbursedBy: {
      type: Schema.Types.ObjectId,
      ref: "User",
      default: null,
    },
    disbursementSummary: {
      totalTarget: { type: Number, default: 0 },
      successCount: { type: Number, default: 0 },
      failedCount: { type: Number, default: 0 },
      totalDisbursedAmount: { type: Schema.Types.Decimal128, default: 0 },
      completedAt: { type: Date, default: null },
    },
    disbursementFencingToken: {
      type: Number,
      default: 0,
    },
    disbursementLease: {
      leaseOwnerId: { type: String, default: null },
      fencingToken: { type: Number, default: 0 },
      heartbeatAt: { type: Date, default: null },
      leaseExpiresAt: { type: Date, default: null },
    },
    createdBy: {
      type: Schema.Types.ObjectId,
      ref: "User",
      required: true,
    },
    updatedBy: {
      type: Schema.Types.ObjectId,
      ref: "User",
      default: null,
    },
    isDeleted: {
      type: Boolean,
      default: false,
      index: true,
    },
  },
  { timestamps: true }
);

scholarshipAwardBatchSchema.index({ campaignId: 1, status: 1 });
scholarshipAwardBatchSchema.index(
  { campaignId: 1 },
  { unique: true, partialFilterExpression: { awardWorkflow: "CAMPAIGN_NOMINATION" } }
);
scholarshipAwardBatchSchema.index(
  { idempotencyKey: 1 },
  {
    unique: true,
    partialFilterExpression: { idempotencyKey: { $type: "string" } },
  }
);

module.exports = mongoose.model("ScholarshipAwardBatch", scholarshipAwardBatchSchema);
