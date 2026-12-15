const { Class, Enrollment, Payment, RefundCase, ScholarshipUsage, Transaction } = require("../models");
const { toNum } = require("../utils/money");
const { parseRange, inRange } = require("./learningProgressService");

const REFUND_OPEN = ["WAITING_PARENT", "WAITING_SOURCE_ACCOUNT", "NEEDS_REVIEW", "IN_REVIEW", "APPROVED",
  "PENDING_BANK_TRANSFER", "AWAITING_BANK_VERIFICATION", "TRANSFER_FAILED", "TRANSFER_IN_PROGRESS"];

const emptyAmounts = () => ({ listedTuition: 0, scholarshipSupported: 0, paidCash: 0, refunded: 0, pendingRefund: 0, netPaidCost: 0 });

function groupEnrollments(enrollments) {
  const parent = new Map(enrollments.map(({ _id }) => [String(_id), String(_id)]));
  const bySourcePayment = new Map();
  function root(id) {
    let next = id;
    while (next !== parent.get(next)) next = parent.get(next);
    parent.set(id, next);
    return next;
  }
  for (const enrollment of enrollments) {
    const id = String(enrollment._id);
    const payment = enrollment.sourcePaymentId ? String(enrollment.sourcePaymentId) : null;
    const matches = [enrollment.transferRootEnrollmentId, enrollment.transferInFromEnrollmentId,
      enrollment.transferOutToEnrollmentId, payment && bySourcePayment.get(payment)];
    for (const related of matches) {
      if (related && parent.has(String(related))) parent.set(root(id), root(String(related)));
    }
    if (payment) bySourcePayment.set(payment, id);
  }
  const groups = new Map();
  for (const enrollment of enrollments) {
    const id = root(String(enrollment._id));
    if (!groups.has(id)) groups.set(id, []);
    groups.get(id).push(enrollment);
  }
  return [...groups.values()];
}

function byEnrollment(groups, selectId) {
  const records = new Map();
  for (const group of groups) {
    const id = String(selectId(group));
    if (!records.has(id)) records.set(id, []);
    records.get(id).push(group);
  }
  return records;
}

async function getFinancialSummary(studentId, query = {}) {
  const range = parseRange(query);
  const all = await Enrollment.find({ studentId }).sort({ enrolledAt: 1, createdAt: 1, _id: 1 })
    .select("classId enrollmentStatus tuitionAmount amountPaidViaPayment amountPaidViaScholarship enrolledAt createdAt transferRootEnrollmentId transferInFromEnrollmentId transferOutToEnrollmentId cancellationChoiceStatus sourcePaymentId")
    .lean();
  const classes = await Class.find({ _id: { $in: all.map(({ classId }) => classId) } })
    .select("className isDemo isDeleted").lean();
  const classesById = new Map(classes.map((cls) => [String(cls._id), cls]));
  const enrollments = all.filter((enrollment) => !classesById.get(String(enrollment.classId))?.isDemo);
  if (!enrollments.length) return { totals: emptyAmounts(), rowsByEnrollment: [] };
  const enrollmentIds = enrollments.map(({ _id }) => _id);
  const [payments, charges, usages] = await Promise.all([
    Payment.find({ purpose: { $ne: "DONATION" }, enrollmentId: { $in: enrollmentIds }, paymentStatus: { $in: ["COMPLETED", "REFUNDED"] } })
      .select("enrollmentId amount").lean(),
    Transaction.find({ relatedEnrollmentId: { $in: enrollmentIds }, transactionType: { $in: ["ENROLLMENT_PAYMENT", "UNAPPLIED_TUITION_RECEIPT"] }, status: "COMPLETED" })
      .select("relatedEnrollmentId relatedPaymentId relatedBankEventId transactionType amount").lean(),
    ScholarshipUsage.find({ enrollmentId: { $in: enrollmentIds }, status: "CONFIRMED", isReverted: { $ne: true } })
      .select("enrollmentId amount").lean(),
  ]);
  const paymentIds = payments.map(({ _id }) => _id);
  const refundCases = await RefundCase.find({ purpose: "TUITION", status: { $in: [...REFUND_OPEN, "COMPLETED"] },
    $or: [{ relatedEnrollmentId: { $in: enrollmentIds } }, { sourcePaymentId: { $in: paymentIds } }],
  }).select("relatedEnrollmentId sourcePaymentId status approvedAmount eligibleAmount settlementTransactionId").lean();
  const refundTransactions = await Transaction.find({
    _id: { $in: refundCases.flatMap(({ settlementTransactionId }) => settlementTransactionId ? [settlementTransactionId] : []) },
    transactionType: "REFUND", status: "COMPLETED",
  }).select("amount").lean();

  const byPaymentId = new Map(payments.map((payment) => [String(payment._id), payment]));
  const refundAmount = new Map(refundTransactions.map((tx) => [String(tx._id), toNum(tx.amount)]));
  const paymentsByEnrollment = byEnrollment(payments, (payment) => payment.enrollmentId);
  const chargesByEnrollment = byEnrollment(charges, (charge) => charge.relatedEnrollmentId);
  const usageByEnrollment = byEnrollment(usages, (usage) => usage.enrollmentId);
  const refundsByEnrollment = byEnrollment(refundCases, (refund) => byPaymentId.get(String(refund.sourcePaymentId))?.enrollmentId || refund.relatedEnrollmentId);

  const totals = emptyAmounts();
  const rowsByEnrollment = [];
  const countedSettlements = new Set();
  for (const chain of groupEnrollments(enrollments)) {
    const rootIds = new Set(chain.map(({ transferRootEnrollmentId }) => String(transferRootEnrollmentId)));
    const origin = chain.find((entry) => rootIds.has(String(entry._id))) || chain[0];
    if (!inRange(origin.enrolledAt || origin.createdAt, range)) continue;
    const terminal = chain.findLast((enrollment) => !enrollment.transferOutToEnrollmentId && enrollment.cancellationChoiceStatus !== "TRANSFERRED") || chain.at(-1);
    const amount = emptyAmounts();
    const receipts = new Map();
    const receiptedPayments = new Set();
    const paymentFallbacks = new Map();
    let legacyCash = 0;
    let scholarshipSnapshot = 0;
    let scholarshipLedger = 0;
    for (const enrollment of chain) {
      const id = String(enrollment._id);
      legacyCash = Math.max(legacyCash, toNum(enrollment.amountPaidViaPayment));
      scholarshipSnapshot = Math.max(scholarshipSnapshot, toNum(enrollment.amountPaidViaScholarship));
      scholarshipLedger += (usageByEnrollment.get(id) || []).reduce((sum, entry) => sum + toNum(entry.amount), 0);
      for (const charge of chargesByEnrollment.get(id) || []) {
        const paymentId = charge.relatedPaymentId?.toString();
        if (paymentId) receiptedPayments.add(paymentId);
        // A payment can have separate bank receipts for applied tuition and late cash.
        const ledgerKey = paymentId ? `${paymentId}:${charge.transactionType}` : String(charge._id);
        const receiptId = charge.relatedBankEventId ? `bank:${charge.relatedBankEventId}` : `ledger:${ledgerKey}`;
        if (!receipts.has(receiptId)) receipts.set(receiptId, toNum(charge.amount));
      }
      for (const payment of paymentsByEnrollment.get(id) || []) {
        paymentFallbacks.set(String(payment._id), toNum(payment.amount));
      }
      for (const refund of refundsByEnrollment.get(id) || []) {
        const recorded = toNum(refund.approvedAmount ?? refund.eligibleAmount);
        if (refund.status === "COMPLETED") {
          const settlementId = String(refund.settlementTransactionId || refund._id);
          if (countedSettlements.has(settlementId)) continue;
          countedSettlements.add(settlementId);
          amount.refunded += refundAmount.get(settlementId) ?? recorded;
        } else amount.pendingRefund += recorded;
      }
    }
    for (const paymentId of receiptedPayments) paymentFallbacks.delete(paymentId);
    const cashAmounts = [...receipts.values(), ...paymentFallbacks.values()];
    amount.paidCash = cashAmounts.length ? cashAmounts.reduce((sum, value) => sum + value, 0) : legacyCash;
    amount.scholarshipSupported = scholarshipLedger || scholarshipSnapshot;
    if (chain.every((entry) => ["PENDING_PAYMENT", "FAILED", "EXPIRED"].includes(entry.enrollmentStatus)) &&
        !amount.paidCash && !amount.scholarshipSupported && !amount.pendingRefund && !amount.refunded) continue;
    amount.listedTuition = toNum(terminal.tuitionAmount);
    amount.netPaidCost = amount.paidCash - amount.refunded;
    for (const key of Object.keys(totals)) totals[key] += amount[key];
    for (const enrollment of chain) {
      const cls = classesById.get(String(enrollment.classId));
      const transferred = enrollment !== terminal;
      rowsByEnrollment.push({ enrollmentId: String(enrollment._id), classId: String(enrollment.classId),
        className: cls && !cls.isDeleted ? cls.className : "Lớp đã lưu trữ", transferred,
        ...(transferred ? emptyAmounts() : amount) });
    }
  }
  return { totals, rowsByEnrollment };
}

module.exports = { getFinancialSummary };
