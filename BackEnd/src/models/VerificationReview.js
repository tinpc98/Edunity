const mongoose = require("mongoose");
const { Schema } = mongoose;
const {
  VERIFICATION_REVIEW_LEVELS,
  VERIFICATION_REVIEW_DECISIONS,
  VERIFICATION_REVISION_FIELDS,
} = require("./constants");

const verificationReviewSchema = new Schema(
  {
    reportId: {
      type: Schema.Types.ObjectId,
      ref: "VerificationReport",
      required: true,
      index: true,
    },
    revisionId: {
      type: Schema.Types.ObjectId,
      ref: "VerificationReportRevision",
      default: null,
      index: true,
    },
    assignmentId: {
      type: Schema.Types.ObjectId,
      ref: "VerificationAssignment",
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
    reviewerUserId: {
      type: Schema.Types.ObjectId,
      ref: "User",
      required: true,
      index: true,
    },
    reviewerMembershipId: {
      type: Schema.Types.ObjectId,
      ref: "VerificationOrganizationMember",
      default: null,
    },
    reviewLevel: {
      type: String,
      enum: VERIFICATION_REVIEW_LEVELS,
      required: true,
      index: true,
    },
    decision: {
      type: String,
      enum: VERIFICATION_REVIEW_DECISIONS,
      required: true,
      index: true,
    },
    requestedRevisionFields: [
      {
        type: String,
        enum: VERIFICATION_REVISION_FIELDS,
      },
    ],
    findings: {
      type: String,
      trim: true,
      default: null,
    },
    reviewNote: {
      type: String,
      trim: true,
      default: null,
    },
    reviewChecklist: {
      type: Schema.Types.Mixed,
      default: null,
    },
    deadlineAt: {
      type: Date,
      default: null,
    },
    reviewedAt: {
      type: Date,
      default: Date.now,
      index: true,
    },
    isDeleted: {
      type: Boolean,
      default: false,
    },
  },
  { timestamps: true }
);

verificationReviewSchema.index({ reportId: 1, reviewedAt: -1 });
verificationReviewSchema.index({ campaignId: 1, organizationId: 1, reviewLevel: 1 });

module.exports = mongoose.model(
  "VerificationReview",
  verificationReviewSchema
);
