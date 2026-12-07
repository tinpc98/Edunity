const mongoose = require("mongoose");
const { Schema } = mongoose;
const {
  VERIFICATION_STATUSES,
  VERIFICATION_HANDOVER_STATUSES,
} = require("./constants");

const discrepancySchema = new Schema(
  {
    field: { type: String, required: true },
    originalValue: { type: Schema.Types.Mixed, default: null },
    verifiedValue: { type: Schema.Types.Mixed, default: null },
    reason: { type: String, trim: true, default: null },
    evidenceNote: { type: String, trim: true, default: null },
  },
  { _id: false }
);

const verifiedProfileSchema = new Schema(
  {
    fullName: { type: String, trim: true },
    dob: { type: Date, default: null },
    gender: { type: String, enum: ["MALE", "FEMALE", "OTHER"], default: null },
    idType: {
      type: String,
      enum: ["CCCD", "PERSONAL_ID", "BIRTH_CERTIFICATE", "PASSPORT", "OTHER"],
      default: "CCCD",
    },
    // Encrypted PII fields (BAO-04)
    idNumberCipher: { type: String, default: null },
    idNumberBlindIndex: { type: String, default: null },
    idNumberMasked: { type: String, default: null },
    idIssueDate: { type: Date, default: null },
    idIssuePlace: { type: String, trim: true, default: null },
    residenceProvinceCode: { type: String, trim: true, default: null },
    residenceProvinceName: { type: String, trim: true, default: null },
    residenceWardCode: { type: String, trim: true, default: null },
    residenceWardName: { type: String, trim: true, default: null },
    residenceAddressDetail: { type: String, trim: true, default: null },
    phone: { type: String, trim: true, default: null },
    useGuardianPhone: { type: Boolean, default: false },
    discrepancies: { type: [discrepancySchema], default: [] },
  },
  { _id: false }
);

const verifiedGuardianSchema = new Schema(
  {
    fullName: { type: String, trim: true, default: null },
    relationship: {
      type: String,
      enum: ["FATHER", "MOTHER", "GRANDPARENT", "GRANDFATHER", "GRANDMOTHER", "SIBLING", "LEGAL_GUARDIAN", "OTHER"],
      default: "OTHER",
    },
    phone: { type: String, trim: true, default: null },
    idNumberCipher: { type: String, default: null },
    idNumberMasked: { type: String, default: null },
    notes: { type: String, trim: true, default: null },
  },
  { _id: false }
);

const verifiedSchoolInfoSchema = new Schema(
  {
    schoolName: { type: String, trim: true, default: null },
    schoolId: { type: Schema.Types.ObjectId, default: null },
    gradeLevel: { type: String, trim: true, default: null },
    className: { type: String, trim: true, default: null },
    academicYear: { type: String, trim: true, default: null },
    studentCode: { type: String, trim: true, default: null },
    homeroomTeacher: { type: String, trim: true, default: null },
    academicPerformance: { type: String, trim: true, default: null },
    conduct: { type: String, trim: true, default: null },
    achievements: { type: String, trim: true, default: null },
    discrepancies: { type: [discrepancySchema], default: [] },
  },
  { _id: false }
);

const verifiedHardshipItemSchema = new Schema(
  {
    categoryKey: { type: String, required: true, trim: true },
    status: {
      type: String,
      enum: ["NOT_ASSESSED", "PENDING_EVIDENCE", "VERIFIED", "REJECTED", "NOT_APPLICABLE"],
      default: "NOT_ASSESSED",
    },
    evidenceDocumentIds: [{ type: Schema.Types.ObjectId, ref: "VerificationDocument" }],
    verifiedAt: { type: Date, default: null },
    verifiedByMembershipId: { type: Schema.Types.ObjectId, ref: "VerificationOrganizationMember", default: null },
    notes: { type: String, trim: true, default: null },
  },
  { _id: false }
);

const evidenceReferenceSchema = new Schema(
  {
    documentId: { type: Schema.Types.ObjectId, ref: "VerificationDocument", required: true },
    checklistItemCode: { type: String, trim: true, uppercase: true },
    title: { type: String, trim: true },
    documentType: { type: String, trim: true },
    status: {
      type: String,
      enum: ["PENDING", "VERIFIED", "REJECTED", "NEEDS_SUPPLEMENT", "NOT_APPLICABLE"],
      default: "PENDING",
    },
    verifiedAt: { type: Date, default: null },
    rejectionReason: { type: String, trim: true, default: null },
    verificationMethod: {
      type: String,
      enum: ["DIRECT_EXAMINATION", "CERTIFIED_COPY", "AUTHORITY_INQUIRY", "SCHOOL_INQUIRY", "OTHER"],
      default: "DIRECT_EXAMINATION",
    },
    notes: { type: String, trim: true, default: null },
  },
  { _id: false }
);

const verificationSessionSchema = new Schema(
  {
    sessionCode: { type: String, trim: true, required: true },
    sessionDate: { type: Date, default: Date.now },
    method: {
      type: String,
      enum: [
        "DIRECT_EXAMINATION",
        "SCHOOL_VISIT",
        "LOCAL_AUTHORITY_VISIT",
        "HOME_VISIT",
        "PHONE_CALL",
        "OTHER",
      ],
      required: true,
    },
    location: { type: String, trim: true, default: null },
    participants: { type: [String], default: [] },
    findings: { type: String, trim: true, required: true },
    discrepancies: { type: String, trim: true, default: null },
    notes: { type: String, trim: true, default: null },
    attachments: [
      {
        storageKey: { type: String, required: true },
        filename: String,
        mimeType: String,
      },
    ],
    createdByMembershipId: { type: Schema.Types.ObjectId, ref: "VerificationOrganizationMember" },
    createdAt: { type: Date, default: Date.now },
  },
  { _id: true }
);

const scoreBreakdownItemSchema = new Schema(
  {
    criterionCode: { type: String, required: true, trim: true },
    label: { type: String, required: true, trim: true },
    configuredPoints: { type: Number, required: true, min: 0 },
    awardedPoints: { type: Number, required: true, min: 0 },
    verificationStatus: {
      type: String,
      enum: ["VERIFIED", "UNVERIFIED", "EXCLUSIVE_EXCLUDED"],
      default: "UNVERIFIED",
    },
    evidenceReferences: { type: [String], default: [] },
    reason: { type: String, trim: true, default: null },
  },
  { _id: false }
);

const priorityAssessmentSchema = new Schema(
  {
    criteriaVersion: { type: Number, default: 0 },
    scoreBreakdown: { type: [scoreBreakdownItemSchema], default: [] },
    proposedTotalScore: { type: Number, default: 0, min: 0 },
    calculatedAt: { type: Date, default: null },
    calculationStatus: {
      type: String,
      enum: ["UP_TO_DATE", "NEEDS_RECALCULATION"],
      default: "UP_TO_DATE",
    },
  },
  { _id: false }
);

const verificationReportSchema = new Schema(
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
    preparedByMembershipId: {
      type: Schema.Types.ObjectId,
      ref: "VerificationOrganizationMember",
      default: null,
      index: true,
    },
    verificationStatus: {
      type: String,
      enum: VERIFICATION_STATUSES,
      default: "NOT_STARTED",
      index: true,
    },
    handoverStatus: {
      type: String,
      enum: VERIFICATION_HANDOVER_STATUSES,
      default: "NOT_SUBMITTED",
      index: true,
    },
    currentApprovedRevisionId: {
      type: Schema.Types.ObjectId,
      ref: "VerificationReportRevision",
      default: null,
    },
    approvedByMembershipId: {
      type: Schema.Types.ObjectId,
      ref: "VerificationOrganizationMember",
      default: null,
    },
    approvedAt: { type: Date, default: null },
    approvedConclusion: {
      type: String,
      enum: ["ELIGIBLE", "INELIGIBLE", "UNABLE_TO_VERIFY", null],
      default: null,
    },
    approvedPriorityScore: { type: Number, default: null },
    approvedCriteriaVersion: { type: Number, default: null },
    approvedSnapshotHash: { type: String, default: null },
    isSelfReviewed: { type: Boolean, default: false },
    currentBatchId: {
      type: Schema.Types.ObjectId,
      ref: "VerificationBatch",
      default: null,
      index: true,
    },
    adminAcceptedAt: { type: Date, default: null },
    adminAcceptedBy: {
      type: Schema.Types.ObjectId,
      ref: "User",
      default: null,
    },
    adminAcceptedRevisionId: {
      type: Schema.Types.ObjectId,
      ref: "VerificationReportRevision",
      default: null,
    },
    adminAcceptedConclusion: {
      type: String,
      enum: ["ELIGIBLE", "INELIGIBLE", "UNABLE_TO_VERIFY", null],
      default: null,
    },
    adminAcceptedPriorityScore: { type: Number, default: null },
    adminRevisionReason: { type: String, trim: true, default: null },
    adminRevisionRequestedAt: { type: Date, default: null },
    eligibilityForRanking: { type: Boolean, default: false, index: true },
    verifiedProfile: { type: verifiedProfileSchema, default: () => ({}) },
    verifiedGuardian: { type: verifiedGuardianSchema, default: () => ({}) },
    verifiedSchoolInfo: { type: verifiedSchoolInfoSchema, default: () => ({}) },
    verifiedHardshipCategories: { type: [verifiedHardshipItemSchema], default: [] },
    evidenceReferences: { type: [evidenceReferenceSchema], default: [] },
    verificationSessions: { type: [verificationSessionSchema], default: [] },
    priorityAssessment: { type: priorityAssessmentSchema, default: () => ({}) },
    proposedConclusion: {
      type: String,
      enum: ["ELIGIBLE", "INELIGIBLE", "UNABLE_TO_VERIFY", null],
      default: null,
      index: true,
    },
    conclusionReason: { type: String, trim: true, default: null },
    familyCircumstancesDetail: { type: String, trim: true, default: null },
    academicEffortDetail: { type: String, trim: true, default: null },
    supportNeedDetail: { type: String, trim: true, default: null },
    verifierNotes: { type: String, trim: true, default: null },
    startedAt: { type: Date, default: null },
    submittedForReviewAt: { type: Date, default: null },
    submittedByMembershipId: {
      type: Schema.Types.ObjectId,
      ref: "VerificationOrganizationMember",
      default: null,
    },
    revision: { type: Number, default: 1 },
    reviewSnapshot: { type: Schema.Types.Mixed, default: null },
    isCurrent: { type: Boolean, default: true, index: true },
    isDeleted: { type: Boolean, default: false },
  },
  { timestamps: true }
);

// Concurrency & Partial Unique Index: only 1 active report per assignment
verificationReportSchema.index(
  { assignmentId: 1 },
  {
    unique: true,
    name: "one_active_report_per_assignment",
    partialFilterExpression: { isCurrent: true, isDeleted: false },
  }
);

verificationReportSchema.index({
  organizationId: 1,
  verificationStatus: 1,
  isCurrent: 1,
});

verificationReportSchema.index({
  campaignId: 1,
  verificationStatus: 1,
  isCurrent: 1,
});

module.exports = mongoose.model("VerificationReport", verificationReportSchema);
