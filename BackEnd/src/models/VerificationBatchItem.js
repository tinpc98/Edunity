const mongoose = require("mongoose");
const { Schema } = mongoose;
const {
  VERIFICATION_BATCH_ITEM_STATUSES,
  VERIFICATION_CONCLUSIONS,
} = require("./constants");

const verificationBatchItemSchema = new Schema(
  {
    batchId: {
      type: Schema.Types.ObjectId,
      ref: "VerificationBatch",
      required: true,
      index: true,
    },
    campaignId: {
      type: Schema.Types.ObjectId,
      ref: "ScholarshipCampaign",
      required: true,
      index: true,
    },
    organizationId: {
      type: Schema.Types.ObjectId,
      ref: "VerificationOrganization",
      required: true,
      index: true,
    },
    applicationId: {
      type: Schema.Types.ObjectId,
      ref: "ScholarshipApplication",
      required: true,
      index: true,
    },
    assignmentId: {
      type: Schema.Types.ObjectId,
      ref: "VerificationAssignment",
      required: true,
      index: true,
    },
    reportId: {
      type: Schema.Types.ObjectId,
      ref: "VerificationReport",
      required: true,
      index: true,
    },
    approvedRevisionId: {
      type: Schema.Types.ObjectId,
      ref: "VerificationReportRevision",
      required: true,
    },
    approvedConclusion: {
      type: String,
      enum: VERIFICATION_CONCLUSIONS,
      required: true,
    },
    approvedPriorityScore: {
      type: Number,
      default: 0,
      min: 0,
    },
    criteriaVersion: {
      type: Number,
      default: 0,
    },
    evidenceVersion: {
      type: Number,
      default: 1,
    },
    itemReviewStatus: {
      type: String,
      enum: VERIFICATION_BATCH_ITEM_STATUSES,
      default: "SUBMITTED",
      index: true,
    },
    adminReviewId: {
      type: Schema.Types.ObjectId,
      ref: "VerificationReview",
      default: null,
    },
    acceptedAt: {
      type: Date,
      default: null,
    },
    acceptedBy: {
      type: Schema.Types.ObjectId,
      ref: "User",
      default: null,
    },
    revisionRequestedAt: {
      type: Date,
      default: null,
    },
    revisionReason: {
      type: String,
      trim: true,
      default: null,
    },
    supersedesBatchItemId: {
      type: Schema.Types.ObjectId,
      ref: "VerificationBatchItem",
      default: null,
    },
    isDeleted: {
      type: Boolean,
      default: false,
    },
  },
  { timestamps: true }
);

verificationBatchItemSchema.index(
  { batchId: 1, applicationId: 1 },
  { unique: true, name: "unique_application_per_batch" }
);

verificationBatchItemSchema.index({
  campaignId: 1,
  applicationId: 1,
});

verificationBatchItemSchema.index({
  campaignId: 1,
  itemReviewStatus: 1,
});

module.exports = mongoose.model(
  "VerificationBatchItem",
  verificationBatchItemSchema
);
