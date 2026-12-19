const mongoose = require("mongoose");
const crypto = require("crypto");
const {
  RefundCase,
  Payment,
  Enrollment,
  Class,
  User,
  Transaction,
  TeacherEarning,
  TeacherSettlement,
  Payout,
  Scholarship,
  ScholarshipUsage,
  ScholarshipCampaign,
  PaymentReconciliation,
  BankTransferEvent,
  SponsorContribution,
  Session,
  SessionRefundReview,
} = require("../models");
const { toNum, toDec } = require("../utils/money");
const { AppError } = require("../utils/errors");
const { escapeRegex } = require("../utils/http");
const { notify } = require("./notificationService");
const { notifyLinkedParents } = require("./familyLinkService");
const { claimBankProof, verifyBankProof } = require("./bankProofService");
const sourceAccount = require("./refundSourceAccount");

const isBlank = (val) => !val || String(val).trim().length === 0;

const refundCaseNotFound = () =>
  new AppError("Không tìm thấy hồ sơ hoàn tiền", "REFUND_CASE_NOT_FOUND", 404);

const readBeneficiaryAccount = (account) => {
  const bankName = typeof account?.bankName === "string" ? account.bankName.trim() : "";
  const accountNumber = typeof account?.accountNumber === "string" ? account.accountNumber.trim() : "";
  const accountHolderName = typeof account?.accountHolderName === "string" ? account.accountHolderName.trim().toUpperCase() : "";
  if (!bankName || !accountNumber || !accountHolderName) {
    throw new AppError("Cần thông tin tài khoản ngân hàng nhận hoàn tiền", "BENEFICIARY_ACCOUNT_REQUIRED", 400);
  }
  return { bankName, accountNumber, accountHolderName };
};

const refundInProgress = [
  "WAITING_SOURCE_ACCOUNT", "NEEDS_REVIEW", "IN_REVIEW", "APPROVED", "PENDING_BANK_TRANSFER", "AWAITING_BANK_VERIFICATION", "TRANSFER_FAILED", "TRANSFER_IN_PROGRESS",
];
const policyRefundReasons = new Set([
  "CLASS_CANCELLED_LOW_ENROLLMENT", "SCHEDULE_CHANGE_DECLINED", "SCHEDULE_CHANGE_EXPIRED", "LATE_PAYMENT_AFTER_CANCELLATION", "RESCHEDULE_DECLINED_BY_STUDENT",
]);

const inSession = (query, session) => session ? query.session(session) : query;
const isPolicyCancelledEnrollment = async (enrollment, session = null) => {
  if (!enrollment || !["CANCELLED", "EXPIRED", "FAILED"].includes(enrollment.enrollmentStatus)) return false;
  if (["CLASS_CANCELLED_LOW_ENROLLMENT", "SCHEDULE_CHANGE_DECLINED", "SCHEDULE_CHANGE_EXPIRED", "SCHEDULE_CHANGE_SUPERSEDED"].includes(enrollment.cancellationReason)) return true;
  return Boolean(await inSession(Class.exists({ _id: enrollment.classId, status: "CANCELLED", "enrollmentCancellation.reason": "LOW_ENROLLMENT" }), session));
};
const confirmedTuition = async (enrollment, session) => {
  if (["FREE", "SCHOLARSHIP"].includes(enrollment.paymentSource)) return null;
  const enrollmentIds = enrollment.transferRootEnrollmentId
    ? [enrollment._id, enrollment.transferRootEnrollmentId]
    : [enrollment._id];
  const applied = await inSession(Transaction.findOne({
    relatedEnrollmentId: { $in: enrollmentIds },
    ...(enrollment.sourcePaymentId && { relatedPaymentId: enrollment.sourcePaymentId }),
    transactionType: "ENROLLMENT_PAYMENT",
    status: "COMPLETED",
  }), session).lean();
  const paymentFilter = {
    enrollmentId: { $in: enrollmentIds },
    paymentStatus: "COMPLETED",
  };
  if (applied?.relatedPaymentId) paymentFilter._id = applied.relatedPaymentId;
  else if (enrollment.sourcePaymentId) paymentFilter._id = enrollment.sourcePaymentId;
  const payments = await inSession(Payment.find(paymentFilter).limit(2), session).lean();
  if (payments.length !== 1) return null;
  const payment = payments[0];
  if (!applied && await inSession(Transaction.exists({
    relatedEnrollmentId: { $in: enrollmentIds },
    relatedPaymentId: payment._id,
    transactionType: "UNAPPLIED_TUITION_RECEIPT",
  }), session)) return null;
  return { payment, receipt: applied, amount: toNum(applied?.amount || payment.amount) };
};

const receiptRefundFilter = (paymentId, lateEventId = null) => lateEventId
  ? { sourcePaymentId: paymentId, relatedBankEventId: lateEventId }
  : { sourcePaymentId: paymentId, reason: { $ne: "LATE_PAYMENT_AFTER_CANCELLATION" }, unappliedReceipt: { $ne: true } };
const reservedAmount = (cases) => cases.reduce((total, r) => total + toNum(r.approvedAmount || r.eligibleAmount), 0);
const refundCapacity = async (payment, amount, session, lateEventId = null) => {
  const cases = await inSession(RefundCase.find({
    ...receiptRefundFilter(payment._id, lateEventId), status: { $in: [...refundInProgress, "COMPLETED"] },
  }), session).lean();
  return {
    paid: amount,
    refunded: reservedAmount(cases.filter(({ status }) => status === "COMPLETED")),
    reserved: reservedAmount(cases.filter(({ status }) => status !== "COMPLETED")),
    eligible: Math.max(0, amount - reservedAmount(cases)),
  };
};

const previewTuitionRefund = async (enrollment, session = null) => {
  const source = await confirmedTuition(enrollment, session);
  return source ? refundCapacity(source.payment, source.amount, session) : { paid: 0, eligible: 0 };
};

async function scheduleRefundQuote(enrollment, scope, session = null, slotId = null) {
  const source = await confirmedTuition(enrollment, session);
  if (!source) {
    const empty = ["FREE", "SCHOLARSHIP"].includes(enrollment.paymentSource) ? 0 : null;
    return { paid: empty, eligible: empty };
  }
  const { eligible } = await refundCapacity(source.payment, source.amount, session);
  const legacy = await inSession(SessionRefundReview.find({ enrollmentId: enrollment._id, status: "APPROVED_FOR_PAYMENT_TEAM",
    refundTransactionId: { $ne: null } }).select("refundAmount"), session).lean();
  const available = Math.max(0, eligible - legacy.reduce((sum, item) => sum + (item.refundAmount || 0), 0));
  if (scope === "CLASS") return { ...source, paid: source.amount, eligible: available };
  if (slotId && await inSession(RefundCase.exists({ originKey: `session-tuition:${slotId}:${enrollment._id}` }), session)) {
    return { ...source, paid: source.amount, eligible: 0 };
  }
  const slots = await inSession(Session.countDocuments({ classId: enrollment.classId, "rescheduleMetadata.isMakeupSession": { $ne: true } }), session);
  return { ...source, paid: source.amount, eligible: Math.min(available, Math.round(source.amount / Math.max(1, slots))) };
}

const queueTuitionRefund = async ({ enrollment, cls, payment, receipt, amount, reason, eventId, reconciliationId, obligationId, now,
  scheduleRequest, incidentSession }, session) => {
  const scope = scheduleRequest?.scope ?? (incidentSession ? "SESSION" : null);
  const slotId = scheduleRequest?.refundSlotId ?? incidentSession?.slotId;
  const originKey = eventId ? `late-tuition:${eventId}` : scope === "SESSION" ?
    `session-tuition:${slotId}:${enrollment._id}` : `class-tuition:${payment._id}`;
  await Payment.updateOne({ _id: payment._id }, { $inc: { refundRevision: 1 } }, { session });
  const previous = await RefundCase.findOne({ originKey }).session(session);
  if (previous) return scheduleRequest && String(previous.scheduleRefundRequestId) !== String(scheduleRequest._id) ? null : previous;
  const { eligible } = scope ? await scheduleRefundQuote(enrollment, scope, session, slotId) :
    await refundCapacity(payment, amount, session, eventId);
  if (eligible <= 0) return null;
  if (!eventId && scope !== "SESSION") {
    await RefundCase.updateMany({ sourcePaymentId: payment._id, studentRequested: true, status: "WAITING_PARENT" },
      { $set: { status: "CANCELLED" }, $push: { auditLogs: { action: "CANCELLED", actorRole: "SYSTEM", timestamp: now } } }, { session });
  }
  const binding = { sourcePaymentId: payment._id, sourceReceiptId: receipt?._id, relatedBankEventId: eventId || receipt?.relatedBankEventId };
  const evidence = await sourceAccount.resolve(binding, { session });
  const [refund] = await RefundCase.create([{
    ...binding,
    ...sourceAccount.snapshot(evidence, now),
    sourceAccountRequired: true,
    status: evidence ? "NEEDS_REVIEW" : "WAITING_SOURCE_ACCOUNT",
    caseNumber: generateCaseNumber(),
    purpose: "TUITION",
    channelKey: "TUITION",
    relatedReconciliationId: reconciliationId,
    obligationTransactionId: obligationId,
    relatedEnrollmentId: enrollment._id,
    relatedClassId: enrollment.classId,
    ...(scope && { scheduleStudentId: enrollment.studentId, scheduleScope: scope,
      relatedSessionId: scheduleRequest?.originalSessionId ?? incidentSession?.id }),
    ...(scheduleRequest && { scheduleRefundRequestId: scheduleRequest._id,
      ...(scheduleRequest.familyLinkId && { parentConfirmation: { parentId: scheduleRequest.decisionBy, at: now } }) }),
    recipientUserId: payment.payerUserId || enrollment.studentId,
    originalAmount: toDec(amount),
    eligibleAmount: toDec(eligible),
    originKey,
    reason,
    reasonDetails: `Hoàn học phí lớp "${cls.className}".`,
    auditLogs: [{ action: "CREATED", actorRole: "SYSTEM", timestamp: now }, ...(scheduleRequest?.familyLinkId ?
      [{ action: "PARENT_APPROVED", actorId: scheduleRequest.decisionBy, actorRole: "PARENT", timestamp: now }] : [])],
  }], { session });
  await notify(refund.recipientUserId, "Hồ sơ hoàn học phí đã được tạo",
    `Theo dõi hồ sơ #${refund.caseNumber} trong Thanh toán & Hoàn tiền.`,
    "REFUND_REQUESTED", { targetId: refund._id, session, dedupeKey: `refund-created:${originKey}`, throwOnError: true });
  return refund;
};

const queueClassCancellationRefund = async (enrollment, className, now, session, reason = "CLASS_CANCELLED_LOW_ENROLLMENT", scheduleRequest) => {
  const source = await confirmedTuition(enrollment, session);
  if (!source) return null;
  return queueTuitionRefund({ ...source, enrollment, cls: { className }, reason, now, scheduleRequest }, session);
};

const holdV4ChoiceWindowEarning = async (enrollment, reason, now, session) => {
  const earning = await TeacherEarning.findOne({ enrollmentId: enrollment._id }).session(session);
  if (!earning) return null;
  const payout = earning.payoutId && await Payout.findById(earning.payoutId).session(session).lean();
  const alreadyPaid = earning.status === "PAID_OUT" || ["AWAITING_BANK_VERIFICATION", "COMPLETED"].includes(payout?.status);
  if (alreadyPaid || earning.status === "CANCELLED") return earning;
  earning.settlementBlockers.addToSet("V4_CHOICE_WINDOW_PENDING");
  if (reason) earning.settlementBlockers.addToSet(reason);
  if (earning.status !== "HELD") {
    earning.status = "HELD";
    earning.settlementAuditTrail.push({
      action: "V4_CHOICE_WINDOW_HOLD",
      note: `Tạm giữ doanh thu trong cửa sổ 48h chờ học viên chọn chuyển lớp/hoàn tiền (${reason || "LOW_ENROLLMENT"})`,
      timestamp: now,
    });
  }
  await earning.save({ session });
  await TeacherSettlement.updateOne(
    { earningId: earning._id },
    {
      $set: { status: "HELD" },
      $push: { auditLogs: { action: "V4_CHOICE_WINDOW_HOLD", note: reason || "LOW_ENROLLMENT", timestamp: now } },
    },
    { session }
  );
  return earning;
};

const holdCancelledEnrollmentEarning = async (enrollment, reason, now, session) => {
  const earning = await TeacherEarning.findOne({ enrollmentId: enrollment._id }).session(session);
  if (!earning) return;
  earning.settlementBlockers.addToSet(reason);
  const payout = earning.payoutId && await Payout.findById(earning.payoutId).session(session).lean();
  const alreadyPaid = earning.status === "PAID_OUT" || ["AWAITING_BANK_VERIFICATION", "COMPLETED"].includes(payout?.status);
  earning.settlementAuditTrail.push({
    action: alreadyPaid ? "RECOVERY_REQUIRED" : "ENROLLMENT_REFUND_HOLD",
    note: reason, timestamp: now,
  });
  if (!alreadyPaid) earning.status = "CANCELLED";
  await earning.save({ session });
  await TeacherSettlement.updateOne({ earningId: earning._id }, {
    ...(alreadyPaid ? {} : { $set: { status: "HELD" } }),
    $push: { auditLogs: { action: alreadyPaid ? "RECOVERY_REQUIRED" : "ENROLLMENT_REFUND_HOLD", note: reason, timestamp: now } },
  }, { session });
  if (earning.payoutId && !alreadyPaid) {
    await Payout.updateOne({ _id: earning.payoutId, status: { $in: ["PENDING", "APPROVED", "SCHEDULED", "PROCESSING", "PENDING_BANK_TRANSFER"] } },
      { $set: { status: "HELD_FOR_REVIEW", heldReason: "Học phí trong khoản chi trả đang được hoàn." } }, { session });
  } else if (payout && alreadyPaid) {
    await Payout.updateOne({ _id: payout._id }, {
      $push: { auditLogs: { action: "REFUND_RECOVERY_REQUIRED", actorRole: "SYSTEM", note: reason, timestamp: now } },
    }, { session });
  }
};

const { restoreConsumedScholarship: restoreScholarshipBalances } = require("./scholarshipBalanceService");
const {
  COMMITTED_DONATION_REFUND_STATUSES, getCampaignPendingDonationRefunds,
  calculateCampaignBudget, refreshCampaignFundingSlots,
} = require("./campaignBudgetService");

const restoreConsumedScholarship = async (enrollmentId, now, session) =>
  restoreScholarshipBalances(enrollmentId, session, now);

const generateCaseNumber = () => {
  const dateStr = new Date().toISOString().slice(0, 10).replace(/-/g, "");
  const rand = crypto.randomBytes(3).toString("hex").toUpperCase();
  return `REF-${dateStr}-${rand}`;
};

const handleContributionRefundSettlement = async (
  relatedContributionId,
  refAmt,
  session,
) => {
  if (!relatedContributionId) return;
  const contrib = await SponsorContribution.findById(
    relatedContributionId,
  ).session(session);
  if (!contrib || !contrib.campaignId) return;

  const currentRefunded = toNum(contrib.refundedAmount || 0);
  const totalAmount = toNum(contrib.amount);
  const newRefunded = currentRefunded + refAmt;
  const newStatus =
    newRefunded >= totalAmount ? "REFUNDED" : "PARTIALLY_REFUNDED";

  const campaign = await ScholarshipCampaign.findOneAndUpdate(
    {
      _id: contrib.campaignId,
      $expr: {
        $gte: [
          {
            $subtract: [
              {
                $subtract: [
                  { $ifNull: ["$fundedAmount", 0] },
                  {
                    $add: [{ $ifNull: ["$refundedAmount", 0] }, toDec(refAmt)],
                  },
                ],
              },
              { $ifNull: ["$allocatedAmount", 0] },
            ],
          },
          0,
        ],
      },
    },
    { $inc: { refundedAmount: toDec(refAmt) } },
    { session, returnDocument: "after" },
  );

  if (!campaign) {
    throw new AppError(
      "Không thể hoàn tiền: Ngân sách chiến dịch đã được phân bổ hoặc cấp học bổng cho học sinh",
      "CANNOT_REFUND_ALLOCATED_SCHOLARSHIP_FUND",
      409,
    );
  }
  await refreshCampaignFundingSlots(campaign, session);

  await SponsorContribution.updateOne(
    { _id: relatedContributionId },
    {
      $set: {
        contributionStatus: newStatus,
        refundedAmount: toDec(newRefunded),
      },
    },
    { session },
  );
};

/**
 * Calculate eligible refund amount for a Payment / Contribution.
 * Distinguishes direct student tuition, MIXED co-payments, and full scholarships.
 */
const calculateEligibleRefundAmount = async (
  paymentId,
  enrollmentId,
  contributionId = null,
  session = null,
) => {
  if (contributionId) {
    const contribution = await SponsorContribution.findById(contributionId);
    if (!contribution) {
      return {
        eligibleAmount: 0,
        originalAmount: 0,
        alreadyRefunded: 0,
        isFullScholarship: false,
        isMixed: false,
      };
    }
    const originalAmountNum = toNum(contribution.amount);
    const existingRefunds = await RefundCase.find({
      relatedContributionId: contribution._id,
      status: {
        $in: [
          "NEEDS_REVIEW",
          "IN_REVIEW",
          "APPROVED",
          "PENDING_BANK_TRANSFER",
          "AWAITING_BANK_VERIFICATION",
          "COMPLETED",
        ],
      },
    });
    const alreadyRefunded = existingRefunds.reduce((sum, r) => {
      const amt = r.approvedAmount
        ? toNum(r.approvedAmount)
        : toNum(r.eligibleAmount);
      return sum + amt;
    }, 0);
    const eligibleAmount = Math.max(0, originalAmountNum - alreadyRefunded);
    return {
      eligibleAmount,
      originalAmount: originalAmountNum,
      alreadyRefunded,
      isFullScholarship: false,
      isMixed: false,
      tuitionAmount: originalAmountNum,
      paidViaPayment: originalAmountNum,
      paidViaScholarship: 0,
    };
  }

  let payment = null;
  if (paymentId) {
    payment = await Payment.findById(paymentId).session(session);
  }

  let enrollment = null;
  if (enrollmentId) {
    enrollment = await Enrollment.findById(enrollmentId).session(session);
  } else if (payment && payment.enrollmentId) {
    enrollment = await Enrollment.findById(payment.enrollmentId).session(session);
  }

  // Case 1: Full Scholarship enrollment (100% scholarship, 0 direct payment)
  if (enrollment && enrollment.paymentSource === "SCHOLARSHIP") {
    return {
      eligibleAmount: 0,
      originalAmount: 0,
      isFullScholarship: true,
      isMixed: false,
      tuitionAmount: toNum(enrollment.tuitionAmount),
      paidViaPayment: 0,
      paidViaScholarship: toNum(enrollment.amountPaidViaScholarship),
      alreadyRefunded: 0,
    };
  }

  // Case 2: MIXED or DIRECT PAYMENT
  if (payment) {
    if (payment.paymentStatus !== "COMPLETED") {
      return {
        eligibleAmount: 0,
        originalAmount: toNum(payment.amount),
        isFullScholarship: false,
        isMixed: false,
        tuitionAmount: enrollment
          ? toNum(enrollment.tuitionAmount)
          : toNum(payment.amount),
        paidViaPayment: 0,
        paidViaScholarship: 0,
        alreadyRefunded: 0,
      };
    }

    const originalAmountNum = toNum(payment.amount);

    // Sum already approved/completed refunds for this payment
    const existingRefunds = await RefundCase.find({
      sourcePaymentId: payment._id,
      status: {
        $in: [
          "APPROVED",
          "PENDING_BANK_TRANSFER",
          "AWAITING_BANK_VERIFICATION",
          "TRANSFER_FAILED",
          "TRANSFER_IN_PROGRESS",
          "COMPLETED",
        ],
      },
    }).session(session);

    const alreadyRefunded = existingRefunds.reduce((sum, r) => {
      const amt = r.approvedAmount
        ? toNum(r.approvedAmount)
        : toNum(r.eligibleAmount);
      return sum + amt;
    }, 0);

    const eligibleAmount = Math.max(0, originalAmountNum - alreadyRefunded);

    return {
      eligibleAmount,
      originalAmount: originalAmountNum,
      isFullScholarship: false,
      isMixed: enrollment ? enrollment.paymentSource === "MIXED" : false,
      tuitionAmount: enrollment
        ? toNum(enrollment.tuitionAmount)
        : originalAmountNum,
      paidViaPayment: originalAmountNum,
      paidViaScholarship:
        enrollment && enrollment.amountPaidViaScholarship
          ? toNum(enrollment.amountPaidViaScholarship)
          : 0,
      alreadyRefunded,
    };
  }

  return { eligibleAmount: 0, originalAmount: 0, alreadyRefunded: 0 };
};

/**
 * Create a new RefundCase in NEEDS_REVIEW.
 * Guarantees idempotency and prevents double creation.
 */
const createRefundCase = async (data = {}, options = {}) => {
  const now = options.now instanceof Date ? options.now : new Date();
  const actorId = options.actorId || null;
  const actorRole = options.actorRole || "SYSTEM";
  const session = options.session || null;

  const {
    sourcePaymentId,
    relatedContributionId,
    relatedBankEventId,
    relatedReconciliationId,
    relatedEnrollmentId,
    reason,
    reasonDetails,
    beneficiaryBankAccount,
    requestedAmount,
  } = data;

  if (isBlank(reason)) {
    throw new AppError(
      "Lý do hoàn tiền (reason) là bắt buộc",
      "VALIDATION_ERROR",
      400,
    );
  }
  if (policyRefundReasons.has(String(reason).trim())) {
    throw new AppError("Lý do này chỉ được tạo từ quy trình hủy lớp hoặc đổi lịch.", "VALIDATION_ERROR", 400);
  }
  if (sourcePaymentId && !session) {
    return mongoose.connection.transaction(async (transaction) => {
      await Payment.updateOne({ _id: sourcePaymentId }, { $inc: { refundRevision: 1 } }, { session: transaction });
      return createRefundCase(data, { ...options, now, session: transaction });
    });
  }
  if (!sourcePaymentId && relatedEnrollmentId && !session) {
    return mongoose.connection.transaction((transaction) => createRefundCase(data, { ...options, now, session: transaction }));
  }

  let payment = null;
  let contribution = null;
  let recipientUserId = null;
  let purpose = "TUITION";
  let channelKey = "TUITION";

  if (sourcePaymentId) {
    payment = await Payment.findById(sourcePaymentId).session(session);
    if (!payment) {
      throw new AppError(
        "Không tìm thấy giao dịch thanh toán gốc",
        "PAYMENT_NOT_FOUND",
        404,
      );
    }
    purpose = payment.purpose || "TUITION";
    channelKey = payment.channelKey || "TUITION";
    recipientUserId = payment.payerUserId;
  } else if (relatedContributionId) {
    contribution = await SponsorContribution.findById(relatedContributionId);
    if (!contribution) {
      throw new AppError(
        "Không tìm thấy khoản tài trợ gốc",
        "CONTRIBUTION_NOT_FOUND",
        404,
      );
    }
    purpose = "DONATION";
    channelKey = "DONATION";
    recipientUserId = contribution.contributorUserId || contribution.sponsorId || null;
  } else if (data.recipientUserId) {
    recipientUserId = data.recipientUserId;
    purpose = data.purpose || "TUITION";
    channelKey = data.channelKey || "TUITION";
  } else {
    throw new AppError(
      "Phải cung cấp sourcePaymentId hoặc relatedContributionId hoặc recipientUserId",
      "VALIDATION_ERROR",
      400,
    );
  }
  const tuition = purpose === "TUITION";
  if (tuition && !payment) throw new AppError("Cần giao dịch học phí gốc để lập hồ sơ.", "REFUND_RECEIPT_REQUIRED", 409);
  if (!tuition) readBeneficiaryAccount(beneficiaryBankAccount);
  const enrollmentId = payment?.enrollmentId || relatedEnrollmentId;
  if (purpose === "TUITION" && enrollmentId && !["LATE_PAYMENT", "OVERPAYMENT"].includes(reason)) {
    await Enrollment.updateOne({ _id: enrollmentId }, { $inc: { refundDecisionRevision: 1 } }, { session });
    if (await require("../models/ScheduleRefundRequest").exists({ enrollmentId, status: "PENDING" }).session(session)) {
      throw new AppError("Yêu cầu hoàn tiền theo lịch đang chờ quyết định của phụ huynh.", "PARENT_REFUND_PENDING", 409);
    }
  }

  // Calculate eligible amount
  const { eligibleAmount, originalAmount, isFullScholarship, alreadyRefunded } =
    await calculateEligibleRefundAmount(
      sourcePaymentId,
      enrollmentId,
      relatedContributionId,
      session,
    );

  // BR: Full scholarship cannot be refunded as cash
  if (isFullScholarship) {
    throw new AppError(
      "Học bổng toàn phần không được phép hoàn tiền mặt cho học sinh. Chỉ hoàn nguyên suất học bổng về quỹ.",
      "CASH_REFUND_NOT_PERMITTED",
      400,
    );
  }

  // Prevent refunding if payment has 0 eligible amount or was already fully refunded
  if (eligibleAmount <= 0) {
    throw new AppError(
      `Khoản thanh toán đã được hoàn tất hoặc không còn số dư đủ điều kiện hoàn (Đã hoàn: ${alreadyRefunded.toLocaleString("vi-VN")}đ)`,
      "NO_ELIGIBLE_REFUND_AMOUNT",
      400,
    );
  }

  // Requested amount validation
  let finalRequested = eligibleAmount;
  if (requestedAmount !== undefined && requestedAmount !== null) {
    const reqNum = toNum(requestedAmount);
    if (reqNum <= 0) {
      throw new AppError("Số tiền hoàn phải lớn hơn 0", "INVALID_AMOUNT", 400);
    }
    if (reqNum > eligibleAmount) {
      throw new AppError(
        `Số tiền yêu cầu (${reqNum.toLocaleString("vi-VN")}đ) vượt quá số tiền đủ điều kiện hoàn (${eligibleAmount.toLocaleString("vi-VN")}đ)`,
        "AMOUNT_EXCEEDS_ELIGIBLE",
        400,
      );
    }
    finalRequested = reqNum;
  }

  // Idempotency guard: prevent duplicate active refund case for same sourcePaymentId
  if (sourcePaymentId) {
    const existingActive = await RefundCase.findOne({ sourcePaymentId, status: { $in: [...refundInProgress, "WAITING_PARENT"] } }).session(session);
    if (existingActive) {
      return existingActive;
    }
  }

  const caseNumber = generateCaseNumber();
  const receipt = tuition ? await Transaction.findOne({ relatedPaymentId: payment._id, status: "COMPLETED", transactionType: "ENROLLMENT_PAYMENT" })
    .session(session).lean() : null;
  if (tuition && relatedReconciliationId && !await PaymentReconciliation.exists({ _id: relatedReconciliationId,
    paymentId: payment._id, eventId: receipt?.relatedBankEventId ?? null }).session(session)) {
    throw new AppError("Hồ sơ đối soát phải khớp khoản chuyển gốc của yêu cầu hoàn.", "REFUND_RECEIPT_REQUIRED", 409);
  }
  const binding = { sourcePaymentId: payment?._id, sourceReceiptId: receipt?._id, relatedBankEventId: receipt?.relatedBankEventId };
  const evidence = tuition ? await sourceAccount.resolve(binding, { session }) : null;

  const [refundCase] = await RefundCase.create([{
    caseNumber,
    purpose,
    channelKey,
    sourcePaymentId: payment ? payment._id : null,
    relatedContributionId: contribution ? contribution._id : null,
    relatedBankEventId: tuition ? binding.relatedBankEventId : relatedBankEventId,
    relatedReconciliationId: relatedReconciliationId || null,
    relatedEnrollmentId: enrollmentId,
    recipientUserId,
    ...(!tuition && { beneficiaryBankAccount: {
      bankName: String(beneficiaryBankAccount.bankName).trim(),
      accountNumber: String(beneficiaryBankAccount.accountNumber).trim(),
      accountHolderName: String(beneficiaryBankAccount.accountHolderName)
        .trim()
        .toUpperCase(),
    } }),
    ...(tuition && { originKey: `admin-tuition:${caseNumber}`, sourceAccountRequired: true, sourceReceiptId: receipt?._id,
      ...sourceAccount.snapshot(evidence, now) }),
    originalAmount: toDec(originalAmount),
    eligibleAmount: toDec(finalRequested),
    approvedAmount: null,
    currency: "VND",
    reason: reason.trim(),
    reasonDetails: reasonDetails ? reasonDetails.trim() : null,
    status: tuition && !evidence ? "WAITING_SOURCE_ACCOUNT" : "NEEDS_REVIEW",
    auditLogs: [
      {
        action: "CREATED",
        actorId,
        actorRole,
        note: `Tạo hồ sơ hoàn tiền cho lý do: ${reason}. Số tiền đủ điều kiện: ${eligibleAmount.toLocaleString("vi-VN")}đ`,
        timestamp: now,
      },
    ],
  }], { session });

  return refundCase;
};

/**
 * Admin assigns or marks RefundCase as IN_REVIEW.
 */
const reviewRefundCase = async (adminId, refundCaseId, data = {}) => {
  if (!mongoose.isValidObjectId(refundCaseId)) throw refundCaseNotFound();

  const refundCase = await RefundCase.findOneAndUpdate(
    {
      _id: refundCaseId,
      status: { $in: ["NEEDS_REVIEW", "IN_REVIEW"] },
    },
    {
      $set: {
        status: "IN_REVIEW",
        assignedTo: data.assignedTo || adminId,
        reviewedBy: adminId,
        reviewedAt: new Date(),
      },
      $push: {
        auditLogs: {
          action: "IN_REVIEW",
          actorId: adminId,
          actorRole: "ADMIN",
          note: data.note || "Tiếp nhận và bắt đầu xem xét hồ sơ hoàn tiền",
          timestamp: new Date(),
        },
      },
    },
    { returnDocument: "after" },
  );

  if (!refundCase) {
    const existing = await RefundCase.findById(refundCaseId);
    if (!existing) throw refundCaseNotFound();
    throw new AppError(
      "Hồ sơ hoàn tiền không ở trạng thái chờ xem xét",
      "INVALID_STATUS",
      400,
    );
  }

  return refundCase;
};

/**
 * Admin approves refund case:
 * - Fixes approved amount (<= eligibleAmount).
 * - Transitions status to APPROVED and PENDING_BANK_TRANSFER.
 * - Creates/attaches Transaction (type: REFUND, status: PENDING) as a payable obligation.
 * - Handles Enrollment cancellation, TeacherEarning adjustments, and Scholarship reverts atomically.
 */
const approveRefundCase = async (
  adminId,
  refundCaseId,
  data = {},
  options = {},
) => {
  if (!mongoose.isValidObjectId(refundCaseId)) throw refundCaseNotFound();
  const now = options.now instanceof Date ? options.now : new Date();

  const session = await mongoose.startSession();
  let updatedCase;
  try {
    await session.withTransaction(async () => {
      const existing = await RefundCase.findById(refundCaseId).session(session);
      if (!existing) throw refundCaseNotFound();
      if (existing.status === "WAITING_PARENT") throw new AppError("Cần xác nhận của phụ huynh.", "PARENT_REFUND_PENDING", 409);
      if (existing.status === "WAITING_SOURCE_ACCOUNT") {
        throw new AppError("Chưa xác minh được tài khoản gốc của khoản chuyển.", "TUITION_REFUND_SOURCE_REQUIRED", 409);
      }
      if (
        existing.status !== "NEEDS_REVIEW" &&
        existing.status !== "IN_REVIEW"
      ) {
        throw new AppError(
          "Hồ sơ hoàn tiền không ở trạng thái có thể phê duyệt",
          "INVALID_STATUS",
          400,
        );
      }
      if (existing.purpose === "TUITION" && (!existing.sourceAccountRequired || !existing.sourceAccountVerifiedAt || !existing.sourceAccountReference ||
        !existing.beneficiaryBankAccount?.bankId || !existing.beneficiaryBankAccount?.accountNumber)) {
        throw new AppError("Chưa xác minh được tài khoản gốc của khoản chuyển.", "TUITION_REFUND_SOURCE_REQUIRED", 409);
      }
      if (existing.purpose === "DONATION" && existing.sourceAccountRequired && (!existing.sourceAccountVerifiedAt || !existing.beneficiaryBankAccount?.accountNumber)) {
        throw new AppError("Chưa có thông tin tài khoản nguồn được xác minh để phê duyệt hoàn tiền nhà tài trợ.", "DONATION_REFUND_SOURCE_REQUIRED", 409);
      }
      if (existing.studentRequested && !existing.parentConfirmation?.parentId) {
        throw new AppError("Cần xác nhận của phụ huynh.", "PARENT_REFUND_PENDING", 409);
      }
      const beneficiaryBankAccount = existing.sourceAccountRequired ? existing.beneficiaryBankAccount :
        readBeneficiaryAccount(existing.beneficiaryBankAccount || data.beneficiaryBankAccount);
      if (existing.originKey && existing.beneficiaryUpdatedAt &&
          existing.beneficiaryUpdatedAt.toISOString() !== data.expectedBeneficiaryUpdatedAt) {
        throw new AppError("Tài khoản nhận vừa thay đổi. Hãy kiểm tra lại trước khi duyệt.", "BENEFICIARY_CHANGED", 409);
      }

      let donationCampaign;
      const eligibleNum = toNum(existing.eligibleAmount);
      let approvedNum = eligibleNum;
      if (data.approvedAmount !== undefined && data.approvedAmount !== null) {
        const parsed = toNum(data.approvedAmount);
        if (parsed <= 0 || parsed > eligibleNum) {
          throw new AppError(
            `Số tiền duyệt (${parsed.toLocaleString("vi-VN")}đ) không hợp lệ hoặc vượt quá số tiền đủ điều kiện (${eligibleNum.toLocaleString("vi-VN")}đ)`,
            "INVALID_APPROVED_AMOUNT",
            400,
          );
        }
        approvedNum = parsed;
      }
      if (existing.originKey && !existing.studentRequested && !existing.originKey.startsWith("admin-tuition:") &&
        !existing.originKey.startsWith("legacy-tuition:") && approvedNum !== eligibleNum) {
        throw new AppError("Hồ sơ theo chính sách phải hoàn đủ khoản còn đủ điều kiện.", "INVALID_APPROVED_AMOUNT", 400);
      }

      // Concurrency & limit guard: ensure total committed + approved refunds do not exceed source amount
      if (existing.relatedContributionId && !existing.unappliedReceipt) {
        // Atomic document write lock on parent contribution to prevent write skew / concurrent approval races
        await SponsorContribution.updateOne(
          { _id: existing.relatedContributionId },
          { $inc: { __v: 1 } },
          { session },
        );

        const contrib = await SponsorContribution.findById(
          existing.relatedContributionId,
        ).session(session);
        if (contrib) {
          const totalContributionAmount = toNum(contrib.amount);
          const activeRefunds = await RefundCase.find({
            relatedContributionId: existing.relatedContributionId,
            unappliedReceipt: { $ne: true },
            _id: { $ne: existing._id },
            status: {
              $in: [
                ...COMMITTED_DONATION_REFUND_STATUSES,
                "COMPLETED",
              ],
            },
          }).session(session);

          const alreadyCommitted = activeRefunds.reduce((sum, r) => {
            return sum + toNum(r.approvedAmount || r.eligibleAmount || 0);
          }, 0);

          if (alreadyCommitted + approvedNum > totalContributionAmount) {
            throw new AppError(
              `Tổng số tiền hoàn và cam kết hoàn (${(alreadyCommitted + approvedNum).toLocaleString("vi-VN")}đ) vượt quá giá trị khoản đóng góp gốc (${totalContributionAmount.toLocaleString("vi-VN")}đ)`,
              "CONTRIBUTION_REFUND_LIMIT_EXCEEDED",
              409,
            );
          }

          if (
            contrib.campaignId &&
            ["COMPLETED", "PARTIALLY_REFUNDED"].includes(contrib.contributionStatus)
          ) {
            const camp = await ScholarshipCampaign.findOneAndUpdate(
              { _id: contrib.campaignId },
              { $inc: { __v: 1 } },
              { session, returnDocument: "after" },
            );
            if (camp) {
              const pendingRefs = await getCampaignPendingDonationRefunds(camp._id, session);
              const budget = calculateCampaignBudget(camp, pendingRefs);
              const quotaAmount = (camp.nominationQuotas || []).reduce((sum, row) => sum + row.quota, 0) *
                budget.awardAmountPerStudent;
              if (budget.netEligibleFund - approvedNum < Math.max(budget.allocatedAmount, quotaAmount)) {
                throw new AppError(
                  "Không thể phê duyệt hoàn tiền tự động vì sẽ làm ngân sách ròng thấp hơn quỹ học bổng đã cam kết cho học sinh. Cần xử lý ngoại lệ ngân sách trước.",
                  "CANNOT_REFUND_ALLOCATED_SCHOLARSHIP_FUND",
                  409
                );
              }
              donationCampaign = camp;
            }
          }
        }
      } else if (existing.sourcePaymentId) {
        // Atomic document write lock on parent payment to prevent write skew / concurrent approval races
        await Payment.updateOne(
          { _id: existing.sourcePaymentId },
          { $inc: { refundRevision: 1 } },
          { session },
        );

        const payment = await Payment.findById(
          existing.sourcePaymentId,
        ).session(session);
        if (payment) {
          const lateEventId = existing.originKey && (existing.reason === "LATE_PAYMENT_AFTER_CANCELLATION" || existing.unappliedReceipt)
            ? existing.relatedBankEventId : null;
          const receipt = existing.sourceReceiptId && await Transaction.findById(existing.sourceReceiptId).session(session).lean();
          if (lateEventId && !existing.unappliedReceipt && (String(receipt?.relatedBankEventId) !== String(lateEventId) ||
              receipt?.transactionType !== "UNAPPLIED_TUITION_RECEIPT" || receipt?.status !== "COMPLETED")) {
            throw new AppError("Cần biên nhận đã đối soát của khoản học phí đến muộn.", "REFUND_RECEIPT_REQUIRED", 409);
          }
          const totalPaymentAmount = toNum(receipt?.amount ?? (existing.unappliedReceipt ? existing.originalAmount : payment.amount));
          const activeRefunds = await RefundCase.find({
            ...receiptRefundFilter(existing.sourcePaymentId, lateEventId),
            _id: { $ne: existing._id },
            status: {
              $in: [
                "APPROVED",
                "PENDING_BANK_TRANSFER",
                "AWAITING_BANK_VERIFICATION",
                "TRANSFER_FAILED",
                "TRANSFER_IN_PROGRESS",
                "COMPLETED",
              ],
            },
          }).session(session);

          const alreadyCommitted = activeRefunds.reduce((sum, r) => {
            return sum + toNum(r.approvedAmount || r.eligibleAmount || 0);
          }, 0);

          if (alreadyCommitted + approvedNum > totalPaymentAmount) {
            throw new AppError(
              `Tổng số tiền hoàn và cam kết hoàn (${(alreadyCommitted + approvedNum).toLocaleString("vi-VN")}đ) vượt quá giá trị thanh toán gốc (${totalPaymentAmount.toLocaleString("vi-VN")}đ)`,
              "PAYMENT_REFUND_LIMIT_EXCEEDED",
              409,
            );
          }
        }
      }

      // Step 1: Create or find PENDING REFUND Transaction (Payable obligation)
      const linkedObligation = existing.obligationTransactionId
        ? { _id: existing.obligationTransactionId }
        : existing.relatedReconciliationId && existing.relatedBankEventId
          ? { relatedBankEventId: existing.relatedBankEventId }
          : null;
      let obligationTx = linkedObligation && await Transaction.findOne({
        ...linkedObligation, transactionType: "REFUND", status: "PENDING",
      }).session(session);

      if (!obligationTx) {
        [obligationTx] = await Transaction.create(
          [
            {
              transactionType: "REFUND",
              sourceUserId: adminId,
              destinationUserId: existing.recipientUserId,
              relatedPaymentId: existing.sourcePaymentId,
              relatedEnrollmentId: existing.relatedEnrollmentId,
              ...(existing.purpose === "DONATION" && {
                relatedContributionId: existing.relatedContributionId,
                relatedBankEventId: existing.relatedBankEventId,
              }),
              amount: toDec(approvedNum),
              status: "PENDING",
            },
          ],
          { session },
        );
      }

      // Step 2: Handle Enrollment & TeacherEarning adjustments if linked
      if (existing.relatedEnrollmentId && existing.scheduleScope === "SESSION") {
        await require("./settlementService").adjustSessionRefundEarning(existing.relatedEnrollmentId, approvedNum, session, {
          caseNumber: existing.caseNumber, approvedAt: now,
        });
      } else if (existing.relatedEnrollmentId && (existing.studentRequested || existing.sourceAccountRequired && existing.scheduleRefundRequestId ||
        (existing.originKey?.startsWith("admin-tuition:") || existing.originKey?.startsWith("legacy-tuition:")) &&
          !["OVERPAYMENT", "LATE_PAYMENT", "PURPOSE_MISMATCH"].includes(existing.reason))) {
        const enrollment = await Enrollment.findById(existing.relatedEnrollmentId).session(session);
        if (enrollment?.enrollmentStatus === "CONFIRMED") {
          await require("./classEnrollmentService").cancelManagedEnrollment(enrollment, { _id: enrollment.classId }, existing.reason, now, session, null, true);
        }
        if (existing.scheduleRefundRequestId) {
          const request = await require("../models/ScheduleRefundRequest").findById(existing.scheduleRefundRequestId).session(session);
          if (request?.scope === "CLASS") await require("../models/ClassScheduleConsent").updateOne({ _id: request.eventId, status: "PARENT_PENDING" },
            { $set: { status: "DECLINED", respondedAt: now } }, { session });
        }
      } else if (existing.relatedEnrollmentId && !existing.originKey) {
        const enrollment = await Enrollment.findById(
          existing.relatedEnrollmentId,
        ).session(session);
        if (enrollment) {
          // If enrollment not completed, mark as CANCELLED
          if (enrollment.enrollmentStatus !== "COMPLETED") {
            enrollment.enrollmentStatus = "CANCELLED";
            await enrollment.save({ session });
          }

          // Handle Scholarship Usage revert via canonical balance service (never refunds cash for scholarship portion)
          if (enrollment.paymentSource === "MIXED" || enrollment.paymentSource === "SCHOLARSHIP") {
            await restoreConsumedScholarship(enrollment._id, now, session);
          }

          // Handle TeacherEarning: if still PENDING or AVAILABLE, cancel or reduce it
          const earning = await TeacherEarning.findOne({
            enrollmentId: enrollment._id,
          }).session(session);

          if (earning) {
            if (
              earning.status === "PENDING" ||
              earning.status === "AVAILABLE"
            ) {
              earning.status = "CANCELLED";
              earning.settlementBlockers.push(
                `ENROLLMENT_REFUNDED: Khoản ghi danh đã được duyệt hoàn tiền #${existing.caseNumber}`,
              );
              if (earning.settlementAuditTrail) {
                earning.settlementAuditTrail.push({
                  action: "REFUND_CANCELLED",
                  note: `Khoản ghi danh đã được duyệt hoàn tiền #${existing.caseNumber}`,
                  timestamp: now,
                });
              }
              await earning.save({ session });

              if (TeacherSettlement) {
                await TeacherSettlement.updateOne(
                  { earningId: earning._id },
                  { $set: { status: "HELD" } },
                  { session },
                );
              }
            } else if (earning.status === "PAID_OUT") {
              // Earning was already paid out: record audit recovery note, DO NOT mutate historical payout
              if (TeacherSettlement) {
                await TeacherSettlement.updateOne(
                  { earningId: earning._id },
                  {
                    $push: {
                      auditLogs: {
                        action: "RECOVERY_REQUIRED",
                        actorId: adminId,
                        note: `Student refund #${existing.caseNumber} approved after earning was already PAID_OUT. Manual deduction/adjustment required.`,
                        timestamp: now,
                      },
                    },
                  },
                  { session },
                );
              }
            }
          }
        }
      }

      // Step 3: Update RefundCase
      updatedCase = await RefundCase.findByIdAndUpdate(
        refundCaseId,
        {
          $set: {
            status: "PENDING_BANK_TRANSFER",
            beneficiaryBankAccount,
            approvedAmount: toDec(approvedNum),
            approvedBy: adminId,
            approvedAt: now,
            obligationTransactionId: obligationTx._id,
          },
          $push: {
            auditLogs: {
              action: "APPROVED",
              actorId: adminId,
              actorRole: "ADMIN",
              note: `Phê duyệt hoàn tiền: ${approvedNum.toLocaleString("vi-VN")}đ. Chờ chuyển khoản ngân hàng. Ghi chú: ${data.note || "Hợp lệ"}`,
              timestamp: now,
            },
          },
        },
        { session, returnDocument: "after" },
      );
      if (donationCampaign) await refreshCampaignFundingSlots(donationCampaign, session);
    });
  } finally {
    await session.endSession();
  }

  await notifyRefundStatus(
    updatedCase,
    "Yêu cầu hoàn tiền đã được phê duyệt",
    `Hồ sơ #${updatedCase.caseNumber} đã được phê duyệt số tiền ${toNum(updatedCase.approvedAmount).toLocaleString("vi-VN")}đ và đang chờ ngân hàng chuyển khoản.`,
    "REFUND_APPROVED",
  );

  return updatedCase;
};

/**
 * Admin rejects refund case with mandatory note.
 */
const rejectRefundCase = async (adminId, refundCaseId, data = {}) => {
  if (!mongoose.isValidObjectId(refundCaseId)) throw refundCaseNotFound();
  if (isBlank(data.rejectionNote)) {
    throw new AppError(
      "Lý do từ chối (rejectionNote) là bắt buộc",
      "REJECTION_NOTE_REQUIRED",
      400,
    );
  }

  const refundCase = await RefundCase.findOneAndUpdate(
    {
      _id: refundCaseId,
      $or: [{ originKey: { $exists: false }, status: { $in: ["NEEDS_REVIEW", "IN_REVIEW", "APPROVED", "PENDING_BANK_TRANSFER"] } },
        { sourceAccountRequired: true, status: { $in: ["WAITING_SOURCE_ACCOUNT", "NEEDS_REVIEW", "IN_REVIEW"] } }],
    },
    {
      $set: {
        status: "REJECTED",
        rejectionNote: data.rejectionNote.trim(),
        reviewedBy: adminId,
        reviewedAt: new Date(),
      },
      $push: {
        auditLogs: {
          action: "REJECTED",
          actorId: adminId,
          actorRole: "ADMIN",
          note: `Từ chối/hủy yêu cầu hoàn tiền: ${data.rejectionNote.trim()}`,
          timestamp: new Date(),
        },
      },
    },
    { returnDocument: "after" },
  );

  if (!refundCase) {
    const existing = await RefundCase.findById(refundCaseId);
    if (!existing) throw refundCaseNotFound();
    throw new AppError(
      "Hồ sơ không ở trạng thái có thể từ chối",
      "INVALID_STATUS",
      400,
    );
  }

  if (refundCase.obligationTransactionId) {
    await Transaction.updateOne(
      { _id: refundCase.obligationTransactionId },
      { $set: { status: "CANCELLED" } },
    );
  }

  await notifyRefundStatus(
    refundCase,
    "Yêu cầu hoàn tiền bị từ chối",
    `Hồ sơ #${refundCase.caseNumber} bị từ chối. Lý do: ${data.rejectionNote.trim()}`,
    "REFUND_REJECTED",
  );

  return refundCase;
};

/**
 * Submit bank transfer evidence for a refund case.
 * Validates reference uniqueness against existing refunds and payouts.
 * Transitions to AWAITING_BANK_VERIFICATION (or COMPLETED if auto-verification allowed).
 */
const submitRefundProof = async (
  adminId,
  refundCaseId,
  proofData = {},
  options = {},
) => {
  if (!mongoose.isValidObjectId(refundCaseId)) throw refundCaseNotFound();
  const now = options.now instanceof Date ? options.now : new Date();

  const bankReference = proofData.bankReference || proofData.referenceNumber;
  if (isBlank(bankReference)) {
    throw new AppError(
      "Mã tham chiếu ngân hàng (bankReference) là bắt buộc để nộp chứng từ hoàn tiền",
      "BANK_TRANSFER_PROOF_REQUIRED",
      400,
    );
  }

  const trimmedRef = String(bankReference).trim();

  // Validate duplicate bank reference against other RefundCases
  const duplicateRefund = await RefundCase.findOne({
    _id: { $ne: refundCaseId },
    $or: [
      { "bankTransferProof.referenceNumber": trimmedRef },
      { "bankTransferProof.bankReference": trimmedRef },
    ],
    status: { $in: ["AWAITING_BANK_VERIFICATION", "COMPLETED"] },
  });
  if (duplicateRefund) {
    throw new AppError(
      `Mã giao dịch ngân hàng ${trimmedRef} đã được sử dụng cho hồ sơ hoàn tiền #${duplicateRefund.caseNumber}. Không được trùng.`,
      "DUPLICATE_BANK_REFERENCE",
      400,
    );
  }

  // Validate duplicate bank reference against Payouts
  const duplicatePayout = await Payout.findOne({
    $or: [
      { "bankTransferProof.referenceNumber": trimmedRef },
      { "bankTransferProof.bankReference": trimmedRef },
    ],
    status: { $in: ["AWAITING_BANK_VERIFICATION", "COMPLETED"] },
  });
  if (duplicatePayout) {
    throw new AppError(
      `Mã giao dịch ngân hàng ${trimmedRef} đã được sử dụng cho khoản chi trả #${duplicatePayout._id}. Không được trùng.`,
      "DUPLICATE_BANK_REFERENCE",
      400,
    );
  }

  const session = await mongoose.startSession();
  let updated;
  try {
    await session.withTransaction(async () => {
      const existing = await RefundCase.findById(refundCaseId).session(session);
      if (!existing) throw refundCaseNotFound();
      if (existing.purpose === "TUITION" && !existing.sourceAccountVerifiedAt &&
        ["APPROVED", "PENDING_BANK_TRANSFER"].includes(existing.status)) {
        throw new AppError("Cần xác minh tài khoản chuyển tiền gốc trước khi chi.", "TUITION_REFUND_SOURCE_REQUIRED", 409);
      }
      const autoVerify = !existing.originKey && Boolean(options.autoVerify || proofData.autoVerify);
      const targetStatus = autoVerify ? "COMPLETED" : "AWAITING_BANK_VERIFICATION";
      if (existing.originKey && existing.status === "AWAITING_BANK_VERIFICATION") {
        throw new AppError("Chứng từ đã được nộp và đang chờ đối soát.", "INVALID_STATUS", 409);
      }
      if (existing.originKey) {
        if (existing.status !== "TRANSFER_IN_PROGRESS" || String(existing.transferStartedBy) !== String(adminId)) {
          throw new AppError("Chỉ Admin đã nhận xử lý mới nộp được minh chứng.", "INVALID_STATUS", 409);
        }
        if (existing.sourceAccountRequired && (!existing.transferAttemptId || proofData.transferAttemptId !== existing.transferAttemptId)) {
          throw new AppError("Lượt chi đã thay đổi. Mở lại hồ sơ trước khi nộp chứng từ.", "REFUND_TRANSFER_CHECK_REQUIRED", 409);
        }
        const storage = require("./storageService");
        if (storage.parsePrivateKey(proofData.transferProofImage)?.purpose !== "REFUND_PROOF") {
          throw new AppError("Hãy tải minh chứng chuyển khoản lên hồ sơ.", "BANK_TRANSFER_PROOF_REQUIRED", 400);
        }
        await storage.assertOwnedKeys(adminId, [proofData.transferProofImage]);
      }
      if (
        existing.status !== "PENDING_BANK_TRANSFER" &&
        existing.status !== "APPROVED" &&
        existing.status !== "AWAITING_BANK_VERIFICATION" &&
        existing.status !== "TRANSFER_IN_PROGRESS"
      ) {
        throw new AppError(
          "Hồ sơ hoàn tiền không ở trạng thái chờ chuyển khoản",
          "INVALID_STATUS",
          400,
        );
      }

      // Claim bankReference in BankProofRegistry across all channels
      await claimBankProof({
        bankReference: trimmedRef,
        bankName:
          (!existing.sourceAccountRequired && proofData.beneficiaryBank) ||
          existing.beneficiaryBankAccount?.bankName ||
          "UNKNOWN",
        entityType: "REFUND",
        entityId: refundCaseId,
        amount: existing.approvedAmount || existing.eligibleAmount,
        accountNumber:
          (!existing.originKey && proofData.beneficiaryAccount) ||
          existing.beneficiaryBankAccount?.accountNumber,
        accountHolderName:
          (!existing.originKey && proofData.beneficiaryName) ||
          existing.beneficiaryBankAccount?.accountHolderName,
        adminId,
        session,
        isVerified: autoVerify,
        now,
      });

      updated = await RefundCase.findByIdAndUpdate(
        refundCaseId,
        {
          $set: {
            status: targetStatus,
            bankTransferProof: {
              referenceNumber: trimmedRef,
              bankReference: trimmedRef,
              transferredAt: proofData.transferredAt
                ? new Date(proofData.transferredAt)
                : now,
              transferProofImage: proofData.transferProofImage || null,
              submittedBy: adminId,
              submittedAt: now,
              verifiedBy: autoVerify ? adminId : null,
              verifiedAt: autoVerify ? now : null,
              notes:
                proofData.notes || "Chứng từ chuyển khoản hoàn tiền đã nộp",
            },
          },
          $push: {
            auditLogs: {
              action:
                targetStatus === "COMPLETED"
                  ? "PROOF_VERIFIED_COMPLETED"
                  : "PROOF_SUBMITTED",
              actorId: adminId,
              actorRole: "ADMIN",
              note: `Nộp chứng từ hoàn tiền với mã GD: ${trimmedRef}. Trạng thái: ${targetStatus}`,
              timestamp: now,
            },
          },
        },
        { session, returnDocument: "after" },
      );

      // If auto-verified, update Transaction to COMPLETED
      if (autoVerify) {
        if (updated.obligationTransactionId) {
          await Transaction.updateOne(
            { _id: updated.obligationTransactionId },
            { $set: { status: "COMPLETED" } },
            { session },
          );
        } else {
          const [settleTx] = await Transaction.create(
            [
              {
                transactionType: "REFUND",
                sourceUserId: adminId,
                destinationUserId: updated.recipientUserId,
                relatedPaymentId: updated.sourcePaymentId,
                amount: updated.approvedAmount || updated.eligibleAmount,
                status: "COMPLETED",
              },
            ],
            { session },
          );
          updated.settlementTransactionId = settleTx._id;
          await updated.save({ session });
        }

        // If linked to SponsorContribution, adjust campaign fund and mark REFUNDED / PARTIALLY_REFUNDED
        if (existing.relatedContributionId && !existing.unappliedReceipt) {
          const refAmt = toNum(
            existing.approvedAmount || existing.eligibleAmount,
          );
          await handleContributionRefundSettlement(
            existing.relatedContributionId,
            refAmt,
            session,
          );
        }

        // If linked to PaymentReconciliation, resolve it
        if (updated.relatedReconciliationId) {
          await PaymentReconciliation.updateOne(
            { _id: updated.relatedReconciliationId },
            {
              $set: {
                status: "RESOLVED_REFUNDED",
                resolvedBy: adminId,
                resolvedAt: now,
                resolutionNote: `Đã hoàn tiền theo hồ sơ #${updated.caseNumber} với mã GD: ${trimmedRef}`,
              },
            },
            { session },
          );
        }
      }
    });
  } finally {
    await session.endSession();
  }

  return updated;
};

/**
 * Independent verification of refund bank proof (Four-Eyes Principle):
 * - Confirms proof against bank statement.
 * - Enforces verifierAdminId !== approvedBy if dual verification required.
 * - Transitions status to COMPLETED.
 * - Updates Transaction to COMPLETED.
 */
const verifyAndCompleteRefund = async (
  verifierAdminId,
  refundCaseId,
  data = {},
  options = {},
) => {
  if (!mongoose.isValidObjectId(refundCaseId)) throw refundCaseNotFound();
  const now = options.now instanceof Date ? options.now : new Date();

  const session = await mongoose.startSession();
  let updated;
  try {
    await session.withTransaction(async () => {
      const existing = await RefundCase.findById(refundCaseId).session(session);
      if (!existing) throw refundCaseNotFound();
      if (existing.status === "COMPLETED") {
        updated = existing;
        return;
      }
      if (existing.purpose === "TUITION" && existing.status !== "AWAITING_BANK_VERIFICATION") {
        throw new AppError("Cần nộp chứng từ chuyển khoản trước khi xác minh hoàn tiền.", "BANK_TRANSFER_PROOF_REQUIRED", 409);
      }
      if (existing.originKey && (existing.status !== "AWAITING_BANK_VERIFICATION" ||
          !existing.bankTransferProof?.transferProofImage || !existing.bankTransferProof?.submittedBy ||
          (data.bankReference && String(data.bankReference).trim() !== existing.bankTransferProof.referenceNumber))) {
        throw new AppError("Cần đối soát đúng chứng từ và mã giao dịch đã nộp.", "BANK_TRANSFER_PROOF_REQUIRED", 409);
      }
      if (
        existing.status !== "AWAITING_BANK_VERIFICATION" &&
        existing.status !== "PENDING_BANK_TRANSFER"
      ) {
        throw new AppError(
          "Hồ sơ hoàn tiền không ở trạng thái chờ xác minh ngân hàng",
          "INVALID_STATUS",
          400,
        );
      }

      // Validation of verifier identity & active admin role (PR10 Hardening)
      if (!verifierAdminId || !mongoose.isValidObjectId(verifierAdminId)) {
        throw new AppError(
          "Người xác minh không hợp lệ (INVALID_VERIFIER_IDENTITY)",
          "INVALID_VERIFIER_IDENTITY",
          400,
        );
      }
      const verifier = await User.findById(verifierAdminId).session(session);
      if (
        !verifier ||
        verifier.role !== "ADMIN" ||
        verifier.status !== "ACTIVE"
      ) {
        throw new AppError(
          "Người xác minh phải là Quản trị viên đang hoạt động",
          "FORBIDDEN_VERIFIER",
          403,
        );
      }

      const bankRef =
        data.bankReference || existing.bankTransferProof.referenceNumber;
      if (!bankRef) {
        throw new AppError(
          "Mã tham chiếu ngân hàng là bắt buộc",
          "BANK_TRANSFER_PROOF_REQUIRED",
          400,
        );
      }

      // Check approver / submitter identity: must not be missing (fail-closed)
      const approverId = existing.approvedBy;
      const submitterId =
        existing.bankTransferProof && existing.bankTransferProof.submittedBy;

      if (!approverId && !submitterId) {
        throw new AppError(
          "Không xác định được danh tính người phê duyệt hoặc nộp chứng từ (MISSING_APPROVER_IDENTITY). Không thể xác minh.",
          "MISSING_APPROVER_IDENTITY",
          400,
        );
      }

      // Four-Eyes check: verifier cannot be the same admin who approved/submitted proof (fail-closed default)
      const shouldEnforceFourEyes = existing.purpose === "TUITION" || Boolean(existing.originKey) || (
        options.enforceDifferentAdmin !== undefined
          ? Boolean(options.enforceDifferentAdmin)
          : true);

      if (
        shouldEnforceFourEyes &&
        ((approverId && String(approverId) === String(verifierAdminId)) ||
          (submitterId && String(submitterId) === String(verifierAdminId)))
      ) {
        throw new AppError(
          "Người xác minh chứng từ ngân hàng phải độc lập với người phê duyệt hoàn tiền (Four-Eyes Principle).",
          "DUAL_VERIFICATION_REQUIRED",
          403,
        );
      }

      const trimmedRef = String(bankRef).trim();

      await claimBankProof({
        bankReference: trimmedRef,
        bankName: existing.beneficiaryBankAccount?.bankName || "UNKNOWN",
        entityType: "REFUND",
        entityId: refundCaseId,
        amount: existing.approvedAmount || existing.eligibleAmount,
        accountNumber: existing.beneficiaryBankAccount?.accountNumber,
        accountHolderName: existing.beneficiaryBankAccount?.accountHolderName,
        adminId: verifierAdminId,
        session,
        isVerified: true,
        now,
      });

      await verifyBankProof({
        bankReference: trimmedRef,
        entityType: "REFUND",
        entityId: refundCaseId,
        verifierAdminId,
        session,
        now,
      });

      updated = await RefundCase.findByIdAndUpdate(
        refundCaseId,
        {
          $set: {
            status: "COMPLETED",
            "bankTransferProof.verifiedBy": verifierAdminId,
            "bankTransferProof.verifiedAt": now,
            "bankTransferProof.referenceNumber": trimmedRef,
            "bankTransferProof.bankReference": trimmedRef,
          },
          $push: {
            auditLogs: {
              action: "VERIFIED_COMPLETED",
              actorId: verifierAdminId,
              actorRole: "ADMIN",
              note: `Chứng từ ngân hàng đã được xác minh độc lập. Mã GD: ${trimmedRef}`,
              timestamp: now,
            },
          },
        },
        { session, returnDocument: "after" },
      );

      // Complete Transaction
      if (updated.obligationTransactionId) {
        await Transaction.updateOne(
          { _id: updated.obligationTransactionId },
          { $set: { status: "COMPLETED" } },
          { session },
        );
      } else {
        const [settleTx] = await Transaction.create(
          [
            {
              transactionType: "REFUND",
              sourceUserId: verifierAdminId,
              destinationUserId: updated.recipientUserId,
              relatedPaymentId: updated.sourcePaymentId,
              amount: updated.approvedAmount || updated.eligibleAmount,
              status: "COMPLETED",
            },
          ],
          { session },
        );
        updated.settlementTransactionId = settleTx._id;
        await updated.save({ session });
      }

      // If linked to SponsorContribution, adjust campaign fund and mark REFUNDED / PARTIALLY_REFUNDED
      if (existing.relatedContributionId && !existing.unappliedReceipt) {
        const refAmt = toNum(
          existing.approvedAmount || existing.eligibleAmount,
        );
        await handleContributionRefundSettlement(
          existing.relatedContributionId,
          refAmt,
          session,
        );
      }

      // If linked to PaymentReconciliation, resolve it
      if (updated.relatedReconciliationId) {
        await PaymentReconciliation.updateOne(
          { _id: updated.relatedReconciliationId },
          {
            $set: {
              status: "RESOLVED_REFUNDED",
              resolvedBy: verifierAdminId,
              resolvedAt: now,
              resolutionNote: `Đã hoàn tiền theo hồ sơ #${updated.caseNumber} với mã GD: ${trimmedRef}`,
            },
          },
          { session },
        );
      }
    });
  } finally {
    await session.endSession();
  }

  await notifyRefundStatus(
    updated,
    "Tiền hoàn đã được chuyển thành công",
    `Đã chuyển khoản hoàn ${toNum(updated.approvedAmount || updated.eligibleAmount).toLocaleString("vi-VN")}đ (Mã GD: ${data.bankReference || updated.bankTransferProof.referenceNumber}).`,
    "REFUND_COMPLETED",
    { targetId: updated._id, dedupeKey: `refund-completed:${updated._id}` },
  );

  return updated;
};

async function notifyRefundStatus(refund, title, content, type, options = {}) {
  if (refund.recipientUserId) {
    await notify(refund.recipientUserId, title, content, type, { ...options, targetId: refund._id });
  }
  if (refund.purpose !== "TUITION" || !refund.relatedEnrollmentId) return;
  try {
    const enrollment = await Enrollment.findById(refund.relatedEnrollmentId).select("studentId").lean();
    if (enrollment) await notifyLinkedParents(enrollment.studentId, title,
      `Xem trạng thái hồ sơ hoàn học phí #${refund.caseNumber} trong cổng phụ huynh.`,
      type, refund._id, { targetId: refund._id, excludeParentId: refund.recipientUserId });
  } catch (error) {
    console.error("Failed to notify the family about the refund:", error.message);
  }
}

const serializeRefundCase = (doc) => {
  if (!doc) return doc;
  const res = { ...doc };
  if (res.originalAmount !== undefined && res.originalAmount !== null) {
    res.originalAmount = toNum(res.originalAmount);
  }
  if (res.eligibleAmount !== undefined && res.eligibleAmount !== null) {
    res.eligibleAmount = toNum(res.eligibleAmount);
  }
  if (res.approvedAmount !== undefined && res.approvedAmount !== null) {
    res.approvedAmount = toNum(res.approvedAmount);
  }
  if (res.sourcePaymentId && typeof res.sourcePaymentId === "object") {
    if (
      res.sourcePaymentId.amount !== undefined &&
      res.sourcePaymentId.amount !== null
    ) {
      res.sourcePaymentId.amount = toNum(res.sourcePaymentId.amount);
    }
  }
  return res;
};

/**
 * List refund cases with filtering and pagination.
 */
const listRefundCases = async (query = {}) => {
  const filter = {};
  if (query.status) {
    filter.status = query.status;
  }
  if (query.purpose) {
    filter.purpose = query.purpose;
  }
  if (query.channelKey) {
    filter.channelKey = query.channelKey;
  }
  if (query.recipientUserId) {
    filter.recipientUserId = query.recipientUserId;
  }
  if (query.search) {
    const s = escapeRegex(String(query.search).trim().slice(0, 100));
    filter.$or = [
      { caseNumber: { $regex: s, $options: "i" } },
      {
        "beneficiaryBankAccount.accountHolderName": {
          $regex: s,
          $options: "i",
        },
      },
      { "beneficiaryBankAccount.accountNumber": { $regex: s, $options: "i" } },
      { "bankTransferProof.referenceNumber": { $regex: s, $options: "i" } },
    ];
  }

  const page = Math.max(1, parseInt(query.page, 10) || 1);
  const limit = Math.min(100, Math.max(1, parseInt(query.limit, 10) || 20));
  const skip = (page - 1) * limit;

  const [items, total, statusRows] = await Promise.all([
    RefundCase.find(filter)
      .sort({ createdAt: -1 })
      .skip(skip)
      .limit(limit)
      .populate("recipientUserId", "email fullName role")
      .populate(
        "sourcePaymentId",
        "orderCode amount paymentStatus transactionId createdAt",
      )
      .populate("relatedClassId", "className")
      .populate("assignedTo", "email fullName")
      .populate("approvedBy", "email fullName")
      .lean(),
    RefundCase.countDocuments(filter),
    RefundCase.aggregate([{ $group: { _id: "$status", count: { $sum: 1 },
      amount: { $sum: { $ifNull: ["$approvedAmount", "$eligibleAmount"] } } } }]),
  ]);

  return {
    items: items.map(serializeRefundCase),
    statusSummary: Object.fromEntries(statusRows.map(({ _id, count, amount }) => [_id, { count, amount: toNum(amount) }])),
    pagination: {
      total,
      page,
      limit,
      totalPages: Math.ceil(total / limit),
    },
  };
};

/**
 * Get refund case by ID.
 */
const getRefundCaseById = async (refundCaseId) => {
  if (!mongoose.isValidObjectId(refundCaseId)) throw refundCaseNotFound();

  const refundCase = await RefundCase.findById(refundCaseId)
    .populate("recipientUserId", "email fullName role")
    .populate("sourcePaymentId")
    .populate("relatedEnrollmentId")
    .populate("relatedClassId", "className")
    .populate("assignedTo", "email fullName")
    .populate("approvedBy", "email fullName")
    .populate("obligationTransactionId")
    .populate("settlementTransactionId")
    .lean();

  if (!refundCase) throw refundCaseNotFound();
  const view = serializeRefundCase(refundCase);
  if (refundCase.originKey) {
    view.tuition = await require("./refundPortalService").adminRefundTotals(refundCase);
    const key = refundCase.bankTransferProof?.transferProofImage;
    if (require("./storageService").parsePrivateKey(key)?.purpose === "REFUND_PROOF") {
      view.proofUrl = require("./storageService").createSignedUrl(key)?.url || null;
    }
  }
  return view;
};

module.exports = {
  generateCaseNumber,
  createRefundCase,
  confirmedTuition,
  queueClassCancellationRefund,
  queueTuitionRefund,
  isPolicyCancelledEnrollment,
  refundCapacity,
  previewTuitionRefund,
  scheduleRefundQuote,
  holdV4ChoiceWindowEarning,
  holdCancelledEnrollmentEarning,
  readBeneficiaryAccount,
  restoreConsumedScholarship,
  reviewRefundCase,
  approveRefundCase,
  rejectRefundCase,
  submitRefundProof,
  verifyAndCompleteRefund,
  listRefundCases,
  getRefundCaseById,
  calculateEligibleRefundAmount,
  handleContributionRefundSettlement,
};
