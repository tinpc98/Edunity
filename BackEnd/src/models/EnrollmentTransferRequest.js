const mongoose = require("mongoose");
const { Schema } = mongoose;

const CHOICE_MODES = ["TRANSFER", "REFUND", "EXPIRED_AUTO_REFUND"];
const REQUEST_STATUSES = ["PENDING", "COMPLETED", "FAILED", "CANCELLED"];

const financialSnapshotSchema = new Schema(
  {
    tuitionAmount: { type: Schema.Types.Decimal128, default: 0 },
    paidViaPayment: { type: Schema.Types.Decimal128, default: 0 },
    paidViaScholarship: { type: Schema.Types.Decimal128, default: 0 },
    paymentSource: {
      type: String,
      enum: ["FREE", "DIRECT_PAYMENT", "SCHOLARSHIP", "MIXED"],
      required: true,
    },
    sourcePaymentId: { type: Schema.Types.ObjectId, ref: "Payment", default: null },
    originalPayerUserId: { type: Schema.Types.ObjectId, ref: "User", default: null },
  },
  { _id: false }
);

const enrollmentTransferRequestSchema = new Schema(
  {
    transferCode: { type: String, required: true, trim: true, unique: true },
    sourceEnrollmentId: { type: Schema.Types.ObjectId, ref: "Enrollment", required: true },
    targetEnrollmentId: { type: Schema.Types.ObjectId, ref: "Enrollment", default: null },
    transferRootEnrollmentId: { type: Schema.Types.ObjectId, ref: "Enrollment", required: true },
    sourceClassId: { type: Schema.Types.ObjectId, ref: "Class", required: true },
    targetClassId: { type: Schema.Types.ObjectId, ref: "Class", default: null },
    studentId: { type: Schema.Types.ObjectId, ref: "User", required: true },
    requestedByUserId: { type: Schema.Types.ObjectId, ref: "User", default: null },
    choiceMode: { type: String, enum: CHOICE_MODES, required: true },
    status: { type: String, enum: REQUEST_STATUSES, default: "PENDING" },
    idempotencyKey: { type: String, required: true, trim: true },
    deadlineAt: { type: Date, required: true },
    resolvedAt: { type: Date, default: null },
    failureReason: { type: String, default: null },
    refundCaseId: { type: Schema.Types.ObjectId, ref: "RefundCase", default: null },
    financialSnapshot: { type: financialSnapshotSchema, required: true },
  },
  { timestamps: true }
);

// Prevent multiple terminal COMPLETED resolutions (transfer vs refund) for the same source enrollment.
enrollmentTransferRequestSchema.index(
  { sourceEnrollmentId: 1 },
  { unique: true, partialFilterExpression: { status: "COMPLETED" } }
);
enrollmentTransferRequestSchema.index({ studentId: 1, idempotencyKey: 1 }, { unique: true });
enrollmentTransferRequestSchema.index({ status: 1, createdAt: -1 });
enrollmentTransferRequestSchema.index({ transferRootEnrollmentId: 1 });
enrollmentTransferRequestSchema.index({ sourceClassId: 1, createdAt: -1 });

module.exports = mongoose.model("EnrollmentTransferRequest", enrollmentTransferRequestSchema);
module.exports.CHOICE_MODES = CHOICE_MODES;
module.exports.REQUEST_STATUSES = REQUEST_STATUSES;
