const { Schema, model, models } = require("mongoose");

const ref = (name, required = true) => ({ type: Schema.Types.ObjectId, ref: name, required });
const preferences = { sms: { type: Boolean, default: false }, alerts: { type: Boolean, default: true },
  weekly: { type: Boolean, default: true }, inApp: { type: Boolean, default: true } };

const Contact = new Schema({
  phoneHash: { type: String, required: true, unique: true, select: false },
  phoneCipher: { type: String, required: true, select: false },
  phoneLast4: { type: String, required: true },
  phoneVerifiedAt: Date,
  parentUserId: ref("User", false),
  accountStatus: { type: String, enum: ["CONTACT_ONLY", "PHONE_VERIFIED", "ACCOUNT_ACTIVATED", "SUSPENDED"], default: "CONTACT_ONLY" },
  preferences,
  demoGroup: { type: String, select: false },
}, { timestamps: true });
Contact.index({ parentUserId: 1 }, { unique: true, partialFilterExpression: { parentUserId: { $type: "objectId" } } });

const Link = new Schema({
  studentId: ref("User"),
  contactId: ref("ParentContact"),
  webLinkId: ref("FamilyLink", false),
  relationship: { type: String, enum: ["FATHER", "MOTHER", "GUARDIAN", "OTHER"], required: true },
  declaredName: { type: String, maxlength: 100 },
  status: { type: String, enum: ["PENDING_VERIFICATION", "ACTIVE", "REJECTED", "REVOKED", "SUSPENDED"], default: "PENDING_VERIFICATION" },
  verificationLevel: { type: String, enum: ["UNVERIFIED", "PHONE_VERIFIED"], default: "UNVERIFIED" },
  linkSource: { type: String, default: "STUDENT_REGISTRATION" },
  nonce: { type: String, select: false },
  tokenHash: { type: String, select: false },
  expiresAt: Date,
  invitedAt: Date,
  invitationCount: { type: Number, default: 0 },
  revision: { type: Number, default: 0 },
  verifiedAt: Date,
  acceptedAt: Date,
  rejectedAt: Date,
  revokedAt: Date,
  notificationConsentAt: Date,
  changeRequest: { reason: String, requestedAt: Date, reviewedAt: Date },
  demoGroup: { type: String, select: false },
}, { timestamps: true });
Link.index({ studentId: 1, contactId: 1 }, { unique: true });
Link.index({ studentId: 1 }, { unique: true, partialFilterExpression: { status: { $in: ["PENDING_VERIFICATION", "ACTIVE"] } } });
Link.index({ tokenHash: 1 }, { unique: true, sparse: true });
Link.index({ contactId: 1, status: 1 });
Link.index({ webLinkId: 1 }, { sparse: true });

const Challenge = new Schema({
  slot: { type: String, unique: true, required: true },
  challengeId: { type: String, unique: true, required: true },
  purpose: { type: String, required: true },
  phoneHash: { type: String, required: true },
  context: String,
  digest: { type: String, select: false },
  attempts: { type: Number, default: 0 },
  status: { type: String, enum: ["ISSUED", "VERIFIED", "CONSUMED", "FAILED"], default: "ISSUED" },
  sentAt: Date,
  expiresAt: Date,
  grantHash: { type: String, select: false },
  grantExpiresAt: Date,
  purgeAt: { type: Date, expires: 0 },
}, { timestamps: true });
Challenge.index({ grantHash: 1 }, { sparse: true });

const Quota = new Schema({ _id: String, count: Number, createdAt: Date, lastLinkId: Schema.Types.ObjectId,
  expiresAt: { type: Date, expires: 0 } });

const Outbox = new Schema({
  key: { type: String, required: true, unique: true },
  linkId: ref("ParentPhoneLink"),
  event: { type: String, required: true },
  entity: { type: String },
  occurredAt: Date,
  channel: { type: String, enum: ["SMS", "IN_APP"], required: true },
  status: { type: String, enum: ["PENDING", "PROCESSING", "SENT", "DELIVERED", "FAILED", "CANCELLED"], default: "PENDING" },
  attempts: { type: Number, default: 0 },
  availableAt: { type: Date, default: Date.now },
  leaseUntil: Date,
  providerMessageId: String,
  sentAt: Date,
  failedAt: Date,
  errorCode: String,
  purgeAt: { type: Date, expires: 0 },
}, { timestamps: true });
Outbox.index({ status: 1, availableAt: 1 });
Outbox.index({ status: 1, leaseUntil: 1 });
Outbox.index({ linkId: 1, event: 1, createdAt: -1 });

const schemas = { ParentContact: Contact, ParentPhoneLink: Link, ParentOtp: Challenge, ParentPhoneQuota: Quota, ParentNotificationOutbox: Outbox };
module.exports = Object.fromEntries(Object.entries(schemas).map(([name, schema]) => [name, models[name] || model(name, schema)]));
