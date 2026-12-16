const mongoose = require("mongoose");
const { Schema } = mongoose;
const { softDeletePlugin } = require("./plugins");
const {
  VERIFICATION_MEMBER_ROLES,
  VERIFICATION_MEMBER_STATUSES,
} = require("./constants");

const verificationOrganizationMemberSchema = new Schema(
  {
    organizationId: {
      type: Schema.Types.ObjectId,
      ref: "VerificationOrganization",
      required: true,
      index: true,
    },
    userId: {
      type: Schema.Types.ObjectId,
      ref: "User",
      required: true,
    },
    memberRole: {
      type: String,
      enum: VERIFICATION_MEMBER_ROLES,
      required: true,
      default: "MANAGER",
    },
    position: {
      type: String,
      trim: true,
      default: null,
    },
    status: {
      type: String,
      enum: VERIFICATION_MEMBER_STATUSES,
      default: "INVITED",
      index: true,
    },

    // Invitation token flow
    invitationTokenHash: {
      type: String,
      default: null,
    },
    invitationExpiresAt: {
      type: Date,
      default: null,
    },
    invitedBy: {
      type: Schema.Types.ObjectId,
      ref: "User",
      default: null,
    },
    invitedAt: {
      type: Date,
      default: Date.now,
    },
    lastResentAt: {
      type: Date,
      default: null,
    },

    // Member lifecycle tracking
    joinedAt: {
      type: Date,
      default: null,
    },
    activatedAt: {
      type: Date,
      default: null,
    },
    suspendedAt: {
      type: Date,
      default: null,
    },
    suspendedBy: {
      type: Schema.Types.ObjectId,
      ref: "User",
      default: null,
    },
    suspensionReason: {
      type: String,
      default: null,
    },
    reactivatedAt: {
      type: Date,
      default: null,
    },
    reactivatedBy: {
      type: Schema.Types.ObjectId,
      ref: "User",
      default: null,
    },
    revokedAt: {
      type: Date,
      default: null,
    },
    revokedBy: {
      type: Schema.Types.ObjectId,
      ref: "User",
      default: null,
    },
    revocationReason: {
      type: String,
      default: null,
    },
  },
  { timestamps: true }
);

verificationOrganizationMemberSchema.plugin(softDeletePlugin);

// A user can have at most one active, invited, or suspended membership in an organization.
// Revoked memberships are excluded from the unique constraint so historical revocation records are preserved when re-invited.
verificationOrganizationMemberSchema.index(
  { organizationId: 1, userId: 1 },
  {
    unique: true,
    partialFilterExpression: {
      status: { $in: ["ACTIVE", "INVITED", "SUSPENDED"] },
      isDeleted: false,
    },
    name: "idx_verifier_member_org_user_active_unique",
  }
);

// Rapid lookup for active memberships and roles per organization
verificationOrganizationMemberSchema.index({
  organizationId: 1,
  memberRole: 1,
  status: 1,
});

verificationOrganizationMemberSchema.index({ userId: 1, status: 1 });

// One active/invited/suspended membership per user across the entire system (Database Constraint)
// SUSPENDED is explicitly included so a suspended member cannot be added to another org while their status is unsettled.
// REVOKED is excluded so an admin may grant a new membership to a previously revoked person without deleting historical records.
verificationOrganizationMemberSchema.index(
  { userId: 1 },
  {
    unique: true,
    partialFilterExpression: {
      status: { $in: ["ACTIVE", "INVITED", "SUSPENDED"] },
      isDeleted: false,
    },
    name: "idx_verifier_member_active_user_unique",
  }
);

verificationOrganizationMemberSchema.index(
  { invitationTokenHash: 1 },
  { sparse: true }
);

module.exports = mongoose.model(
  "VerificationOrganizationMember",
  verificationOrganizationMemberSchema
);
