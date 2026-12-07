const mongoose = require("mongoose");
const { Schema } = mongoose;
const {
  VERIFICATION_ASSIGNMENT_BATCH_STATUSES,
  VERIFICATION_ASSIGNMENT_METHODS,
} = require("./constants");

const batchItemResultSchema = new Schema(
  {
    applicationId: {
      type: Schema.Types.ObjectId,
      ref: "ScholarshipApplication",
      required: true,
    },
    status: {
      type: String,
      enum: ["SUCCESS", "SKIPPED", "FAILED"],
      required: true,
    },
    reason: {
      type: String,
      trim: true,
      default: null,
    },
    assignmentId: {
      type: Schema.Types.ObjectId,
      ref: "VerificationAssignment",
      default: null,
    },
  },
  { _id: false }
);

const verificationAssignmentBatchSchema = new Schema(
  {
    batchCode: {
      type: String,
      required: true,
      unique: true,
      trim: true,
      uppercase: true,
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
    assignedBy: {
      type: Schema.Types.ObjectId,
      ref: "User",
      required: true,
    },
    assignedAt: {
      type: Date,
      default: Date.now,
    },
    assignmentMethod: {
      type: String,
      enum: VERIFICATION_ASSIGNMENT_METHODS,
      default: "MANUAL",
    },
    requestedCount: {
      type: Number,
      default: 0,
      min: 0,
    },
    succeededCount: {
      type: Number,
      default: 0,
      min: 0,
    },
    failedCount: {
      type: Number,
      default: 0,
      min: 0,
    },
    skippedCount: {
      type: Number,
      default: 0,
      min: 0,
    },
    deadlineAt: {
      type: Date,
      default: null,
    },
    status: {
      type: String,
      enum: VERIFICATION_ASSIGNMENT_BATCH_STATUSES,
      default: "COMPLETED",
    },
    idempotencyKey: {
      type: String,
      trim: true,
      default: null,
    },
    results: {
      type: [batchItemResultSchema],
      default: [],
    },
  },
  { timestamps: true }
);

verificationAssignmentBatchSchema.index(
  { idempotencyKey: 1 },
  {
    unique: true,
    sparse: true,
    name: "unique_batch_idempotency_key",
  }
);

verificationAssignmentBatchSchema.index({ campaignId: 1, createdAt: -1 });

module.exports = mongoose.model(
  "VerificationAssignmentBatch",
  verificationAssignmentBatchSchema
);
