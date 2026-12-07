const mongoose = require("mongoose");
const { Schema } = mongoose;
const { VERIFICATION_CONCLUSIONS } = require("./constants");

const verificationReportRevisionSchema = new Schema(
  {
    reportId: {
      type: Schema.Types.ObjectId,
      ref: "VerificationReport",
      required: true,
      index: true,
    },
    revisionNumber: {
      type: Number,
      required: true,
      min: 1,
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
    createdByMembershipId: {
      type: Schema.Types.ObjectId,
      ref: "VerificationOrganizationMember",
      required: true,
      index: true,
    },
    submittedAt: {
      type: Date,
      default: Date.now,
    },
    verifiedProfile: { type: Schema.Types.Mixed, default: () => ({}) },
    verifiedGuardian: { type: Schema.Types.Mixed, default: () => ({}) },
    verifiedSchoolInfo: { type: Schema.Types.Mixed, default: () => ({}) },
    verifiedHardshipCategories: { type: Schema.Types.Mixed, default: () => [] },
    evidenceReferences: { type: Schema.Types.Mixed, default: () => [] },
    verificationSessions: { type: Schema.Types.Mixed, default: () => [] },
    priorityAssessment: { type: Schema.Types.Mixed, default: () => ({}) },
    criteriaVersion: { type: Number, default: 0 },
    scoreBreakdown: { type: Schema.Types.Mixed, default: () => [] },
    totalScore: { type: Number, default: 0, min: 0 },
    proposedConclusion: {
      type: String,
      enum: VERIFICATION_CONCLUSIONS,
      required: true,
    },
    conclusionReason: { type: String, trim: true, default: null },
    familyCircumstancesDetail: { type: String, trim: true, default: null },
    academicEffortDetail: { type: String, trim: true, default: null },
    supportNeedDetail: { type: String, trim: true, default: null },
    verifierNotes: { type: String, trim: true, default: null },
    completionChecklist: { type: Schema.Types.Mixed, default: null },
    snapshotHash: { type: String, default: null },
    status: {
      type: String,
      enum: ["SUBMITTED", "APPROVED", "REVISION_REQUESTED", "SUPERSEDED"],
      default: "SUBMITTED",
      index: true,
    },
    supersededByRevisionId: {
      type: Schema.Types.ObjectId,
      ref: "VerificationReportRevision",
      default: null,
    },
    isCurrent: { type: Boolean, default: true, index: true },
    isDeleted: { type: Boolean, default: false },
  },
  { timestamps: true }
);

// One unique revision number per report
verificationReportRevisionSchema.index(
  { reportId: 1, revisionNumber: 1 },
  { unique: true, name: "unique_revision_per_report" }
);

verificationReportRevisionSchema.index({
  applicationId: 1,
  isCurrent: 1,
});

verificationReportRevisionSchema.index({
  campaignId: 1,
  organizationId: 1,
});

module.exports = mongoose.model(
  "VerificationReportRevision",
  verificationReportRevisionSchema
);
