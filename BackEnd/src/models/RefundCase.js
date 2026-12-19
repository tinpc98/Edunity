const mongoose = require("mongoose");
const { Schema } = mongoose;

const REFUND_STATUSES = [
  "WAITING_PARENT",
  "WAITING_SOURCE_ACCOUNT",
  "NEEDS_REVIEW",
  "IN_REVIEW",
  "APPROVED",
  "REJECTED",
  "PENDING_BANK_TRANSFER",
  "AWAITING_BANK_VERIFICATION",
  "COMPLETED",
  "CANCELLED",
  "TRANSFER_FAILED",
  "TRANSFER_IN_PROGRESS",
];

const REFUND_REASONS = [
  "LATE_PAYMENT",
  "OVERPAYMENT",
  "CLASS_CANCELLED",
  "CLASS_CANCELLED_LOW_ENROLLMENT",
  "SCHEDULE_CHANGE_DECLINED",
  "SCHEDULE_CHANGE_EXPIRED",
  "RESCHEDULE_DECLINED_BY_STUDENT",
  "LATE_PAYMENT_AFTER_CANCELLATION",
  "STUDENT_DROPPED",
  "TEACHER_NO_SHOW",
  "SESSION_CANCELLED",
  "DISPUTE_SETTLED",
  "CAMPAIGN_CLOSED",
  "PURPOSE_MISMATCH",
  "OTHER",
];

const refundBankTransferProofSchema = new Schema(
  {
    referenceNumber: { type: String, default: null, trim: true },
    bankReference: { type: String, default: null, trim: true },
    transferredAt: { type: Date, default: null },
    transferProofImage: { type: String, default: null, trim: true },
    submittedBy: { type: Schema.Types.ObjectId, ref: "User", default: null },
    submittedAt: { type: Date, default: null },
    verifiedBy: { type: Schema.Types.ObjectId, ref: "User", default: null },
    verifiedAt: { type: Date, default: null },
    notes: { type: String, default: null, trim: true },
  },
  { _id: false }
);

const refundCaseSchema = new Schema(
  {
    caseNumber: {
      type: String,
      required: true,
      unique: true,
      trim: true,
    },
    purpose: {
      type: String,
      enum: ["TUITION", "DONATION"],
      required: true,
    },
    channelKey: {
      type: String,
      enum: ["TUITION", "DONATION"],
      required: true,
    },

    sourcePaymentId: {
      type: Schema.Types.ObjectId,
      ref: "Payment",
      default: null,
    },
    relatedContributionId: {
      type: Schema.Types.ObjectId,
      ref: "SponsorContribution",
      default: null,
    },
    relatedBankEventId: {
      type: Schema.Types.ObjectId,
      ref: "BankTransferEvent",
      default: null,
    },
    relatedReconciliationId: {
      type: Schema.Types.ObjectId,
      ref: "PaymentReconciliation",
      default: null,
    },
    relatedEnrollmentId: {
      type: Schema.Types.ObjectId,
      ref: "Enrollment",
      default: null,
    },
    relatedClassId: {
      type: Schema.Types.ObjectId,
      ref: "Class",
      default: null,
    },
    relatedSessionId: {
      type: Schema.Types.ObjectId,
      ref: "Session",
      default: null,
    },
    originKey: String,
    studentRequested: Boolean,
    confirmingFamilyLinkId: { type: Schema.Types.ObjectId, ref: "FamilyLink" },
    confirmingParentId: { type: Schema.Types.ObjectId, ref: "User" },
    sourceAccountRequired: Boolean,
    sourceAccountReference: String,
    sourceAccountVerifiedAt: Date,
    sourceAccountVerifiedBy: { type: Schema.Types.ObjectId, ref: "User" },
    sourceAccountProvenance: String,
    unappliedReceipt: Boolean,
    scheduleRefundRequestId: { type: Schema.Types.ObjectId, ref: "ScheduleRefundRequest" },
    scheduleStudentId: { type: Schema.Types.ObjectId, ref: "User" },
    scheduleScope: { type: String, enum: ["CLASS", "SESSION"] },
    parentConfirmation: new Schema({ parentId: { type: Schema.Types.ObjectId, ref: "User" }, at: Date }, { _id: false }),
    sourceReceiptId: { type: Schema.Types.ObjectId, ref: "Transaction" },
    sendFailureNote: String,
    sendFailureReference: String,
    transferAttemptId: String,
    failureRecordedBy: { type: Schema.Types.ObjectId, ref: "User" },
    transferStartedBy: { type: Schema.Types.ObjectId, ref: "User" },
    transferStartedAt: Date,
    beneficiaryUpdatedAt: Date,
    beneficiaryRequestedAt: Date,

    recipientUserId: {
      type: Schema.Types.ObjectId,
      ref: "User",
      default: null,
      required() {
        return this.purpose !== "DONATION";
      },
    },
    guestDonorInfo: {
      type: new Schema(
        {
          donorName: { type: String, trim: true, default: null },
          donorEmail: { type: String, trim: true, default: null },
          donorPhone: { type: String, trim: true, default: null },
        },
        { _id: false }
      ),
      default: null,
    },
    fundingConflictWarning: { type: Boolean, default: false },
    fundingConflictNote: { type: String, trim: true, default: null },
    beneficiaryBankAccount: {
      type: new Schema({
        bankName: { type: String, required: true, trim: true },
        bankId: String,
        accountNumber: { type: String, required: true, trim: true },
        accountHolderName: { type: String, required() { return !this.bankId; }, trim: true },
      }, { _id: false }),
      required() { return !this.originKey && this.reason !== "CLASS_CANCELLED_LOW_ENROLLMENT"; },
    },

    originalAmount: {
      type: Schema.Types.Decimal128,
      required: true,
    },
    eligibleAmount: {
      type: Schema.Types.Decimal128,
      required: true,
    },
    approvedAmount: {
      type: Schema.Types.Decimal128,
      default: null,
    },
    currency: {
      type: String,
      default: "VND",
    },

    reason: {
      type: String,
      required: true,
      trim: true,
    },
    reasonDetails: {
      type: String,
      default: null,
      trim: true,
    },

    status: {
      type: String,
      enum: REFUND_STATUSES,
      default: "NEEDS_REVIEW",
    },
    refundMethod: {
      type: String,
      enum: ["MANUAL_BANK_TRANSFER", "GATEWAY"],
      default: "MANUAL_BANK_TRANSFER",
    },

    bankTransferProof: {
      type: refundBankTransferProofSchema,
      default: () => ({}),
    },

    obligationTransactionId: {
      type: Schema.Types.ObjectId,
      ref: "Transaction",
      default: null,
    },
    settlementTransactionId: {
      type: Schema.Types.ObjectId,
      ref: "Transaction",
      default: null,
    },

    assignedTo: {
      type: Schema.Types.ObjectId,
      ref: "User",
      default: null,
    },
    reviewedBy: {
      type: Schema.Types.ObjectId,
      ref: "User",
      default: null,
    },
    reviewedAt: {
      type: Date,
      default: null,
    },
    approvedBy: {
      type: Schema.Types.ObjectId,
      ref: "User",
      default: null,
    },
    approvedAt: {
      type: Date,
      default: null,
    },
    rejectionNote: {
      type: String,
      default: null,
      trim: true,
    },

    auditLogs: [
      {
        action: { type: String, required: true, trim: true },
        actorId: { type: Schema.Types.ObjectId, ref: "User", default: null },
        actorRole: { type: String, default: null },
        note: { type: String, trim: true },
        timestamp: { type: Date, default: Date.now },
      },
    ],
  },
  { timestamps: true }
);

refundCaseSchema.index({ status: 1, createdAt: -1 });
refundCaseSchema.index({ sourcePaymentId: 1, status: 1 });
refundCaseSchema.index({ recipientUserId: 1, status: 1 });
refundCaseSchema.index({ relatedEnrollmentId: 1 });
refundCaseSchema.index({ originKey: 1 }, { unique: true, sparse: true });
refundCaseSchema.index({ scheduleRefundRequestId: 1 }, { unique: true, sparse: true });
refundCaseSchema.index({ scheduleStudentId: 1, createdAt: -1 }, { sparse: true });
refundCaseSchema.index({ "bankTransferProof.referenceNumber": 1 }, { sparse: true });

refundCaseSchema.set("toJSON", {
  getters: true,
  transform: (doc, ret) => {
    if (ret.originalAmount !== undefined && ret.originalAmount !== null) {
      ret.originalAmount = Number(ret.originalAmount.toString());
    }
    if (ret.eligibleAmount !== undefined && ret.eligibleAmount !== null) {
      ret.eligibleAmount = Number(ret.eligibleAmount.toString());
    }
    if (ret.approvedAmount !== undefined && ret.approvedAmount !== null) {
      ret.approvedAmount = Number(ret.approvedAmount.toString());
    }
    return ret;
  },
});

module.exports = mongoose.model("RefundCase", refundCaseSchema);
module.exports.REFUND_STATUSES = REFUND_STATUSES;
module.exports.REFUND_REASONS = REFUND_REASONS;

