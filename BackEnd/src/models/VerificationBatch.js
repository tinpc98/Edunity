const mongoose = require("mongoose");
const { Schema } = mongoose;
const { VERIFICATION_BATCH_STATUSES } = require("./constants");

const verificationBatchSchema = new Schema(
  {
    batchCode: {
      type: String,
      required: true,
      unique: true,
      uppercase: true,
      trim: true,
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
    version: {
      type: Number,
      default: 1,
      min: 1,
    },
    status: {
      type: String,
      enum: VERIFICATION_BATCH_STATUSES,
      default: "DRAFT",
      index: true,
    },
    assignmentCutoffAt: {
      type: Date,
      default: null,
    },
    criteriaVersion: {
      type: Number,
      default: 0,
    },
    totalAssignedCount: { type: Number, default: 0, min: 0 },
    totalIncludedCount: { type: Number, default: 0, min: 0 },
    eligibleCount: { type: Number, default: 0, min: 0 },
    ineligibleCount: { type: Number, default: 0, min: 0 },
    unableToVerifyCount: { type: Number, default: 0, min: 0 },
    withdrawnCount: { type: Number, default: 0, min: 0 },
    transferredOutCount: { type: Number, default: 0, min: 0 },
    revokedCount: { type: Number, default: 0, min: 0 },
    pendingCount: { type: Number, default: 0, min: 0 },
    acceptedCount: { type: Number, default: 0, min: 0 },
    revisionRequiredCount: { type: Number, default: 0, min: 0 },

    preparedByMembershipId: {
      type: Schema.Types.ObjectId,
      ref: "VerificationOrganizationMember",
      default: null,
    },
    lockedByMembershipId: {
      type: Schema.Types.ObjectId,
      ref: "VerificationOrganizationMember",
      default: null,
    },
    lockedAt: {
      type: Date,
      default: null,
    },
    submittedByMembershipId: {
      type: Schema.Types.ObjectId,
      ref: "VerificationOrganizationMember",
      default: null,
    },
    submittedAt: {
      type: Date,
      default: null,
    },
    reviewedAt: {
      type: Date,
      default: null,
    },
    adminReviewedBy: {
      type: Schema.Types.ObjectId,
      ref: "User",
      default: null,
    },
    previousBatchId: {
      type: Schema.Types.ObjectId,
      ref: "VerificationBatch",
      default: null,
    },
    idempotencyKey: {
      type: String,
      trim: true,
      default: null,
    },
    snapshotHash: {
      type: String,
      default: null,
    },
    submissionNote: {
      type: String,
      trim: true,
      default: null,
    },
    reopenReason: {
      type: String,
      trim: true,
      default: null,
    },
    reopenedAt: {
      type: Date,
      default: null,
    },
    reopenedBy: {
      type: Schema.Types.ObjectId,
      ref: "User",
      default: null,
    },
    // Stamped/signed letter by which the nominating organization vouches for its list.
    confirmationDocument: {
      type: new Schema(
        {
          storageKey: { type: String, required: true },
          originalFileName: { type: String, trim: true, default: null },
          uploadedAt: { type: Date, default: Date.now },
        },
        { _id: false }
      ),
      default: null,
    },
    nominationSubmission: {
      type: new Schema({
        quotaAtSubmission: { type: Number, required: true, min: 0 },
        nomineeCount: { type: Number, required: true, min: 0 },
        releasedSlots: { type: Number, default: 0, min: 0 },
        releaseAppliedAt: { type: Date, default: null },
      }, { _id: false }),
      default: null,
    },
    isDeleted: {
      type: Boolean,
      default: false,
    },
  },
  { timestamps: true }
);

verificationBatchSchema.index({
  campaignId: 1,
  organizationId: 1,
  version: -1,
});

verificationBatchSchema.index(
  { idempotencyKey: 1 },
  {
    unique: true,
    partialFilterExpression: { idempotencyKey: { $type: "string" } },
  }
);

module.exports = mongoose.model("VerificationBatch", verificationBatchSchema);
