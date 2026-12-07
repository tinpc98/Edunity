const mongoose = require("mongoose");
const { Schema } = mongoose;

const verificationSupplementRequestSchema = new Schema(
  {
    applicationId: {
      type: Schema.Types.ObjectId,
      ref: "ScholarshipApplication",
      required: true,
      index: true,
    },
    campaignId: {
      type: Schema.Types.ObjectId,
      ref: "ScholarshipCampaign",
      required: true,
      index: true,
    },
    assignmentId: {
      type: Schema.Types.ObjectId,
      ref: "VerificationAssignment",
      required: true,
      index: true,
    },
    organizationId: {
      type: Schema.Types.ObjectId,
      ref: "VerificationOrganization",
      required: true,
      index: true,
    },
    reportId: {
      type: Schema.Types.ObjectId,
      ref: "VerificationReport",
      default: null,
    },
    requestedByMembershipId: {
      type: Schema.Types.ObjectId,
      ref: "VerificationOrganizationMember",
      required: true,
      index: true,
    },
    requestTitle: {
      type: String,
      required: true,
      trim: true,
    },
    requestType: {
      type: String,
      enum: ["DOCUMENT", "PROFILE_INFO", "GUARDIAN_INFO", "SCHOOL_INFO", "OTHER"],
      default: "DOCUMENT",
    },
    description: {
      type: String,
      required: true,
      trim: true,
    },
    requestedChecklistItemCode: {
      type: String,
      trim: true,
      uppercase: true,
      default: null,
    },
    deadlineAt: {
      type: Date,
      default: null,
    },
    status: {
      type: String,
      enum: ["OPEN", "SUBMITTED", "ACCEPTED", "REJECTED", "CANCELLED"],
      default: "OPEN",
      index: true,
    },
    studentResponse: {
      responseNote: { type: String, trim: true, default: null },
      submittedAt: { type: Date, default: null },
      documentIds: [{ type: Schema.Types.ObjectId, ref: "VerificationDocument" }],
    },
    reviewedByMembershipId: {
      type: Schema.Types.ObjectId,
      ref: "VerificationOrganizationMember",
      default: null,
    },
    reviewedAt: {
      type: Date,
      default: null,
    },
    reviewNote: {
      type: String,
      trim: true,
      default: null,
    },
  },
  { timestamps: true }
);

verificationSupplementRequestSchema.index({
  applicationId: 1,
  status: 1,
});

verificationSupplementRequestSchema.index({
  organizationId: 1,
  status: 1,
});

module.exports = mongoose.model(
  "VerificationSupplementRequest",
  verificationSupplementRequestSchema
);
