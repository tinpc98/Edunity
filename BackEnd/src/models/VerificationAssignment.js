const mongoose = require("mongoose");
const { Schema } = mongoose;
const {
  VERIFICATION_ASSIGNMENT_STATUSES,
  VERIFICATION_ASSIGNMENT_METHODS,
} = require("./constants");

const verificationAssignmentSchema = new Schema(
  {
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
    organizationId: {
      type: Schema.Types.ObjectId,
      ref: "VerificationOrganization",
      required: true,
      index: true,
    },
    // Membership ID of the staff/personnel inside the unit assigned to handle this dossier
    assignedMembershipId: {
      type: Schema.Types.ObjectId,
      ref: "VerificationOrganizationMember",
      default: null,
      index: true,
    },
    assignmentBatchId: {
      type: Schema.Types.ObjectId,
      ref: "VerificationAssignmentBatch",
      default: null,
      index: true,
    },
    assignedByUserId: {
      type: Schema.Types.ObjectId,
      ref: "User",
      required: true,
    },
    assignedAt: {
      type: Date,
      default: Date.now,
    },
    receivedByMembershipId: {
      type: Schema.Types.ObjectId,
      ref: "VerificationOrganizationMember",
      default: null,
    },
    receivedAt: {
      type: Date,
      default: null,
    },
    deadlineAt: {
      type: Date,
      default: null,
    },
    status: {
      type: String,
      enum: VERIFICATION_ASSIGNMENT_STATUSES,
      default: "ASSIGNED_TO_ORGANIZATION",
      index: true,
    },
    // Active current flag for the partial unique index
    isCurrent: {
      type: Boolean,
      default: true,
      index: true,
    },
    assignmentMethod: {
      type: String,
      enum: VERIFICATION_ASSIGNMENT_METHODS,
      default: "MANUAL",
    },
    matchedScopeId: {
      type: Schema.Types.ObjectId,
      default: null,
    },
    scopeSnapshot: {
      type: Schema.Types.Mixed,
      default: null,
    },
    assignmentReason: {
      type: String,
      trim: true,
      default: null,
    },
    transferReason: {
      type: String,
      trim: true,
      default: null,
    },
    revocationReason: {
      type: String,
      trim: true,
      default: null,
    },
    previousAssignmentId: {
      type: Schema.Types.ObjectId,
      ref: "VerificationAssignment",
      default: null,
    },
    revokedBy: {
      type: Schema.Types.ObjectId,
      ref: "User",
      default: null,
    },
    revokedAt: {
      type: Date,
      default: null,
    },
    isDeleted: {
      type: Boolean,
      default: false,
    },
    version: {
      type: Number,
      default: 1,
    },
  },
  { timestamps: true }
);

// CRITICAL CONSTRAINT: Exactly one active current assignment per application
verificationAssignmentSchema.index(
  { applicationId: 1 },
  {
    unique: true,
    name: "one_active_assignment_per_application",
    partialFilterExpression: {
      isCurrent: true,
      isDeleted: false,
    },
  }
);

verificationAssignmentSchema.index({
  campaignId: 1,
  organizationId: 1,
  isCurrent: 1,
  status: 1,
});

verificationAssignmentSchema.index({
  organizationId: 1,
  assignedMembershipId: 1,
  isCurrent: 1,
});

verificationAssignmentSchema.index({
  campaignId: 1,
  isCurrent: 1,
});

module.exports = mongoose.model(
  "VerificationAssignment",
  verificationAssignmentSchema
);
