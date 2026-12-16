const { Schema, model } = require("mongoose");

const relationships = ["FATHER", "MOTHER", "GRANDPARENT", "GRANDFATHER", "GRANDMOTHER", "SIBLING", "LEGAL_GUARDIAN", "OTHER"];

const declarationSchema = new Schema({
  fullName: String,
  relationship: { type: String, enum: relationships },
  phoneCipher: { type: String, select: false },
  phoneHash: { type: String, select: false },
  phoneLast4: String,
  frontKey: String,
  backKey: String,
}, { _id: false });

const submissionSchema = new Schema({
  kind: { type: String, enum: ["VERIFIED", "CONTACT_REVIEW"] },
  submittedAt: Date,
  sourceKey: String,
  sourceRevisionId: { type: Schema.Types.ObjectId, ref: "VerificationReportRevision" },
  sandbox: Boolean,
}, { _id: false });

const identitySchema = new Schema({
  documentStorageKey: { type: String, default: null },
  fullName: { type: String, default: null },
  idNumberCipher: { type: String, default: null, select: false },
  idNumberLast4: { type: String, default: null },
  status: { type: String, enum: ["PENDING", "MATCH", "MISMATCH", "NEEDS_SUPPLEMENT"], default: "PENDING" },
  submittedAt: { type: Date, default: null },
  reviewedBy: { type: Schema.Types.ObjectId, ref: "User", default: null },
  reviewedAt: { type: Date, default: null },
  reviewNote: { type: String, default: null, maxlength: 500 },
}, { _id: false });

const contactSchema = new Schema({
  phoneCipher: { type: String, default: null, select: false },
  phoneHash: { type: String, default: null, select: false },
  phoneLast4: { type: String, default: null },
  guardianName: { type: String, default: null },
  relationship: { type: String, enum: ["FATHER", "MOTHER", "GRANDPARENT", "GRANDFATHER", "GRANDMOTHER", "SIBLING", "LEGAL_GUARDIAN", "OTHER"], default: null },
  source: { type: String, enum: ["VERIFIED_STUDENT_DOSSIER", "OFFICIAL_RECORD", "OTHER"], default: null },
  sourceDetails: { type: String, default: null, maxlength: 500 },
  verifiedBy: { type: Schema.Types.ObjectId, ref: "User", default: null },
  verifiedAt: { type: Date, default: null },
}, { _id: false });

const otpSchema = new Schema({
  purpose: { type: String, default: null },
  sourceKey: String,
  challengeHash: { type: String, default: null, select: false },
  deliveredAt: Date,
  expiresAt: { type: Date, default: null },
  attempts: { type: Number, default: 0 },
  lastSentAt: { type: Date, default: null },
  windowStartedAt: { type: Date, default: null },
  sendCount: { type: Number, default: 0 },
  verifiedAt: { type: Date, default: null },
  verifiedPhoneHash: { type: String, default: null, select: false },
}, { _id: false });

const decisionSchema = new Schema({
  status: { type: String, enum: ["PENDING", "APPROVED", "NEEDS_SUPPLEMENT", "REJECTED", "REVOKED"], default: "PENDING" },
  note: { type: String, default: null, maxlength: 500 },
  reviewedBy: { type: Schema.Types.ObjectId, ref: "User", default: null },
  reviewedAt: { type: Date, default: null },
  reviewVersion: String,
  submissionAt: Date,
  sourceRevisionId: { type: Schema.Types.ObjectId, ref: "VerificationReportRevision" },
  identityChecked: Boolean,
}, { _id: false });

const schema = new Schema({
  parentId: { type: Schema.Types.ObjectId, ref: "User", required: true },
  studentId: { type: Schema.Types.ObjectId, ref: "User", required: true },
  inviteId: { type: Schema.Types.ObjectId, ref: "FamilyInvite", unique: true, required: true },
  status: { type: String, enum: ["PENDING", "LINKED", "DECLINED", "CANCELLED", "REMOVED"], default: "PENDING" },
  phoneRegistrationLinkId: { type: Schema.Types.ObjectId, ref: "ParentPhoneLink" },
  initiatedByRole: { type: String, enum: ["STUDENT_CLAIM", "PARENT_CLAIM"], default: "STUDENT_CLAIM" },
  requestExpiresAt: Date,
  cancelledBy: { type: Schema.Types.ObjectId, ref: "User", default: null },
  unlinkedReason: { type: String, trim: true, maxlength: 300 },
  closedReason: { type: String, enum: ["EXPIRED", "FLOW_MIGRATED"] },
  financialVerified: { type: Boolean, default: false },
  verifiedBy: { type: Schema.Types.ObjectId, ref: "User" },
  verifiedAt: Date,
  otpSandboxEnabled: { type: Boolean, default: false },
  refundVerification: {
    declaration: declarationSchema,
    submission: submissionSchema,
    identity: { type: identitySchema, default: () => ({}) },
    contact: { type: contactSchema, default: () => ({}) },
    otp: { type: otpSchema, default: () => ({}) },
    decision: { type: decisionSchema, default: () => ({}) },
  },
  respondedAt: Date,
  linkedAt: Date,
  revision: { type: Number, default: 0 },
}, { timestamps: true });

schema.index({ studentId: 1, parentId: 1 }, { unique: true, partialFilterExpression: { status: { $in: ["PENDING", "LINKED"] } } });
schema.index({ studentId: 1 }, { unique: true, partialFilterExpression: { status: "LINKED", financialVerified: true } });
schema.index({ parentId: 1, status: 1 });
schema.index({ studentId: 1, status: 1 });
schema.index({ status: 1, requestExpiresAt: 1 });
module.exports = model("FamilyLink", schema);
