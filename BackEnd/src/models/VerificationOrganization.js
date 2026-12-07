const mongoose = require("mongoose");
const { Schema } = mongoose;
const { softDeletePlugin } = require("./plugins");
const {
  VERIFICATION_ORG_TYPES,
  VERIFICATION_ORG_STATUSES,
  VERIFICATION_ORG_DOC_TYPES,
  VERIFICATION_ORG_SCOPE_TYPES,
} = require("./constants");

const organizationDocumentSchema = new Schema(
  {
    documentType: {
      type: String,
      enum: VERIFICATION_ORG_DOC_TYPES,
      required: true,
    },
    title: { type: String, required: true, trim: true },
    storageKey: { type: String, required: true, trim: true },
    originalFileName: { type: String, trim: true },
    mimeType: { type: String, trim: true },
    fileSizeBytes: { type: Number, default: 0 },
    verificationStatus: {
      type: String,
      enum: ["PENDING", "VERIFIED", "REJECTED"],
      default: "PENDING",
    },
    verifiedBy: { type: Schema.Types.ObjectId, ref: "User", default: null },
    verifiedAt: { type: Date, default: null },
    notes: { type: String, trim: true, default: null },
    uploadedBy: { type: Schema.Types.ObjectId, ref: "User", required: true },
    uploadedAt: { type: Date, default: Date.now },
  },
  { _id: true, timestamps: true }
);

const organizationScopeSchema = new Schema(
  {
    scopeType: {
      type: String,
      enum: VERIFICATION_ORG_SCOPE_TYPES,
      required: true,
    },
    // Administrative scope: province and optional wards
    provinceCode: { type: String, trim: true, default: null },
    provinceName: { type: String, trim: true, default: null },
    coverage: {
      type: String,
      enum: ["SELECTED_WARDS", "ENTIRE_PROVINCE"],
      default: "SELECTED_WARDS",
    },
    wardCodes: { type: [String], default: [] },
    wardNames: { type: [String], default: [] },
    // School scope: list of school codes or ids
    schoolIds: { type: [String], default: [] },
    schoolNames: { type: [String], default: [] },
    // Manual-only assignment flag
    isManualAssignmentOnly: { type: Boolean, default: false },
    notes: { type: String, trim: true, default: null },
    status: {
      type: String,
      enum: ["ACTIVE", "INACTIVE"],
      default: "ACTIVE",
    },
    effectiveFrom: { type: Date, default: Date.now },
    effectiveTo: { type: Date, default: null },
    createdBy: { type: Schema.Types.ObjectId, ref: "User", default: null },
    createdAt: { type: Date, default: Date.now },
    deactivatedBy: { type: Schema.Types.ObjectId, ref: "User", default: null },
    deactivatedAt: { type: Date, default: null },
  },
  { _id: true }
);

const representativeSchema = new Schema(
  {
    fullName: { type: String, trim: true, default: "" },
    position: { type: String, trim: true, default: "" },
    email: { type: String, trim: true, lowercase: true, default: null },
    phone: { type: String, trim: true, default: null },
    idCardNumber: { type: String, trim: true, default: null },
  },
  { _id: false }
);

const verificationOrganizationSchema = new Schema(
  {
    code: {
      type: String,
      required: true,
      unique: true,
      uppercase: true,
      trim: true,
    },
    name: {
      type: String,
      required: true,
      trim: true,
    },
    shortName: {
      type: String,
      trim: true,
      default: null,
    },
    type: {
      type: String,
      enum: VERIFICATION_ORG_TYPES,
      required: true,
    },
    taxIdOrRegistrationNumber: {
      type: String,
      trim: true,
      default: null,
    },
    description: {
      type: String,
      trim: true,
      default: null,
    },

    // Contact information
    email: {
      type: String,
      trim: true,
      lowercase: true,
      default: null,
    },
    phone: {
      type: String,
      trim: true,
      default: null,
    },
    address: {
      type: String,
      trim: true,
      default: null,
    },
    provinceCode: {
      type: String,
      trim: true,
      default: null,
    },
    provinceName: {
      type: String,
      trim: true,
      default: null,
    },
    wardCode: {
      type: String,
      trim: true,
      default: null,
    },
    wardName: {
      type: String,
      trim: true,
      default: null,
    },
    website: {
      type: String,
      trim: true,
      default: null,
    },

    // Legal / Unit Representative
    representative: {
      type: representativeSchema,
      required: true,
    },

    // Attached legal and agreement documents
    documents: {
      type: [organizationDocumentSchema],
      default: [],
    },

    // Operational scopes
    scopes: {
      type: [organizationScopeSchema],
      default: [],
    },

    // Organization Lifecycle Status
    status: {
      type: String,
      enum: VERIFICATION_ORG_STATUSES,
      default: "DRAFT",
    },

    // Qualification verification by Admin (Activation Gate requirement)
    qualificationVerified: { type: Boolean, default: false },
    qualificationVerifiedBy: { type: Schema.Types.ObjectId, ref: "User", default: null },
    qualificationVerifiedAt: { type: Date, default: null },
    qualificationBasis: { type: String, trim: true, default: null },
    qualificationNotes: { type: String, trim: true, default: null },

    // Lifecycle timestamps & audit
    verifiedAt: { type: Date, default: null },
    verifiedBy: { type: Schema.Types.ObjectId, ref: "User", default: null },
    verificationNotes: { type: String, default: null },

    activatedAt: { type: Date, default: null },
    activatedBy: { type: Schema.Types.ObjectId, ref: "User", default: null },

    suspendedAt: { type: Date, default: null },
    suspendedBy: { type: Schema.Types.ObjectId, ref: "User", default: null },
    suspensionReason: { type: String, default: null },

    reactivatedAt: { type: Date, default: null },
    reactivatedBy: { type: Schema.Types.ObjectId, ref: "User", default: null },
    reactivationReason: { type: String, default: null },

    inactivatedAt: { type: Date, default: null },
    inactivatedBy: { type: Schema.Types.ObjectId, ref: "User", default: null },
    inactivationReason: { type: String, default: null },

    createdBy: { type: Schema.Types.ObjectId, ref: "User", default: null },
    updatedBy: { type: Schema.Types.ObjectId, ref: "User", default: null },
  },
  { timestamps: true }
);

verificationOrganizationSchema.plugin(softDeletePlugin);

verificationOrganizationSchema.index({ status: 1, type: 1 });
verificationOrganizationSchema.index({ "scopes.scopeType": 1, "scopes.provinceCode": 1 });
verificationOrganizationSchema.index({ "scopes.schoolIds": 1 });
verificationOrganizationSchema.index({ "scopes.status": 1 });

module.exports = mongoose.model("VerificationOrganization", verificationOrganizationSchema);
