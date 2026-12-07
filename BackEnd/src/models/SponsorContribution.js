const mongoose = require("mongoose");
const { Schema } = mongoose;
const { CONTRIBUTION_SOURCES, DONOR_NAME_SOURCES } = require("./constants");

const sponsorContributionSchema = new Schema(
  {
    campaignId: { type: Schema.Types.ObjectId, ref: "ScholarshipCampaign", required: true },
    sponsorId: { type: Schema.Types.ObjectId, ref: "User", default: null, required: false },
    contributorUserId: { type: Schema.Types.ObjectId, ref: "User", default: null },
    contributionSource: {
      type: String,
      enum: CONTRIBUTION_SOURCES,
      default: "PUBLIC_GUEST",
    },

    amount: { type: Schema.Types.Decimal128, required: true },
    refundedAmount: { type: Schema.Types.Decimal128, default: () => mongoose.Types.Decimal128.fromString("0") },
    contributionStatus: { type: String, enum: ["PENDING", "COMPLETED", "FAILED", "REFUNDED", "PARTIALLY_REFUNDED"], default: "PENDING" },
    contributedAt: { type: Date, default: null },
    completedAt: { type: Date, default: null },
    paymentReference: { type: String, default: null }, // idempotency key cho webhook Payment Gateway (mục 9.10)

    // Unified Payment Intent fields (purpose = "DONATION", channelKey = "DONATION")
    purpose: { type: String, enum: ["DONATION"], default: "DONATION" },
    channelKey: { type: String, enum: ["DONATION"], default: "DONATION" },
    provider: { type: String, enum: ["PAYOS", "SANDBOX"], default: "PAYOS" },
    gateway: { type: String, default: "SANDBOX" },
    orderCode: {
      type: Number,
      validate: {
        validator: (v) => v === null || v === undefined || (Number.isSafeInteger(v) && v > 0),
        message: "orderCode must be a positive safe integer",
      },
      default: null,
    },
    paymentLinkId: { type: String, default: null },
    qrCode: { type: String, default: null },
    checkoutUrl: { type: String, default: null },
    expiredAt: { type: Date, default: null },
    providerStatus: { type: String, default: "PENDING" },
    providerCreatedAt: { type: Date, default: null },
    providerMetadata: { type: Schema.Types.Mixed, default: null },
    currency: { type: String, default: "VND" },
    isAnonymous: { type: Boolean, default: false },
    donorDisplayName: { type: String, alias: "donorName", default: null, trim: true, maxlength: 80 },
    donorMessage: { type: String, default: null, trim: true, maxlength: 300 },
    donorNameSource: {
      type: String,
      enum: DONOR_NAME_SOURCES,
      default: "ANONYMOUS",
    },
    allowBankNameDisplay: { type: Boolean, default: false },
    counterAccountName: { type: String, default: null, trim: true },

    // Receipt verification without login
    publicReceiptId: { type: String, trim: true },
    receiptTokenHash: { type: String, trim: true },
    receiptTokenCreatedAt: { type: Date, default: null },
    receiptTokenExpiresAt: { type: Date, default: null },
    receiptTokenRevokedAt: { type: Date, default: null },

    // Content moderation
    isModerated: { type: Boolean, default: false },
    moderationReason: { type: String, default: null, trim: true },
    moderatedBy: { type: Schema.Types.ObjectId, ref: "User", default: null },
    moderatedAt: { type: Date, default: null },

    // Idempotent intent creation guard
    idempotencyKey: { type: String, default: null, trim: true },

    contributedAt: { type: Date, default: Date.now },
  },
  { timestamps: true }
);

sponsorContributionSchema.index({ campaignId: 1 });
sponsorContributionSchema.index({ sponsorId: 1, contributedAt: -1 }, { sparse: true });
sponsorContributionSchema.index({ contributorUserId: 1, contributedAt: -1 }, { sparse: true });
sponsorContributionSchema.index({ contributionSource: 1, contributedAt: -1 });
sponsorContributionSchema.index({ contributionStatus: 1, contributedAt: -1 });
sponsorContributionSchema.index({ campaignId: 1, contributionStatus: 1, contributedAt: -1 });
sponsorContributionSchema.index(
  { publicReceiptId: 1 },
  {
    unique: true,
    partialFilterExpression: { publicReceiptId: { $type: "string" } },
  }
);
sponsorContributionSchema.index(
  { receiptTokenHash: 1 },
  {
    unique: true,
    partialFilterExpression: { receiptTokenHash: { $type: "string" } },
  }
);
// sparse: PENDING contribution có thể chưa có reference; nhưng đã có thì không được trùng (chống duplicate webhook)
sponsorContributionSchema.index({ paymentReference: 1 }, { unique: true, sparse: true });
sponsorContributionSchema.index(
  { orderCode: 1 },
  {
    unique: true,
    partialFilterExpression: { orderCode: { $type: "number" } },
  }
);
sponsorContributionSchema.index(
  { idempotencyKey: 1 },
  {
    unique: true,
    partialFilterExpression: { idempotencyKey: { $type: "string" } },
  }
);

module.exports = mongoose.model("SponsorContribution", sponsorContributionSchema);
