const mongoose = require("mongoose");
const { Class, Enrollment, Payment, RefundCase, Transaction } = require("../models");
const { AppError } = require("../utils/errors");
const { escapeRegex, paged } = require("../utils/http");
const { toNum } = require("../utils/money");
const { notify } = require("./notificationService");
const { readBeneficiaryAccount, refundCapacity } = require("./refundService");

const missing = () => new AppError("Không tìm thấy hồ sơ hoàn tiền.", "REFUND_CASE_NOT_FOUND", 404);
const idOf = (id) => {
  if (!mongoose.isObjectIdOrHexString(id)) throw missing();
  return id;
};
const editable = ["NEEDS_REVIEW", "IN_REVIEW"];
const portalTimeline = new Set(["CREATED", "IN_REVIEW", "APPROVED", "PROOF_SUBMITTED", "VERIFIED_COMPLETED",
  "PROOF_VERIFIED_COMPLETED", "REJECTED", "BENEFICIARY_REQUESTED", "BENEFICIARY_SUPPLIED", "TRANSFER_STARTED", "TRANSFER_FAILED", "TRANSFER_RETRY"]);
const masked = (accountNumber) => accountNumber ? `•••• ${accountNumber.slice(-4)}` : null;

const presentStudentRefund = (refund) => ({
  id: refund._id,
  caseNumber: refund.caseNumber,
  className: refund.relatedClassId?.className || refund.relatedEnrollmentId?.classId?.className || null,
  reason: refund.reason,
  status: refund.status,
  originalAmount: toNum(refund.originalAmount),
  eligibleAmount: toNum(refund.eligibleAmount),
  approvedAmount: refund.approvedAmount == null ? null : toNum(refund.approvedAmount),
  beneficiary: refund.beneficiaryBankAccount?.accountNumber ? {
    bankName: refund.beneficiaryBankAccount.bankName, accountNumberMasked: masked(refund.beneficiaryBankAccount.accountNumber),
  } : null,
  canSupplyBeneficiary: editable.includes(refund.status) && Boolean(refund.originKey || refund.beneficiaryRequestedAt),
  beneficiaryRequested: Boolean(refund.beneficiaryRequestedAt),
  refundMethod: refund.refundMethod,
  createdAt: refund.createdAt,
  updatedAt: refund.updatedAt,
  completedAt: refund.bankTransferProof?.verifiedAt,
  timeline: (refund.auditLogs || []).filter(({ action }) => portalTimeline.has(action)).map(({ action, timestamp }) => ({ action, timestamp })),
});
const withClass = (query) => query.populate("relatedClassId", "className").populate({
  path: "relatedEnrollmentId", select: "classId", populate: { path: "classId", select: "className" },
});

const listForStudent = async (studentId, query, paging) => {
  const filter = { recipientUserId: studentId, purpose: "TUITION" };
  if (typeof query.search === "string" && query.search.trim()) filter.caseNumber = { $regex: escapeRegex(query.search.trim().slice(0, 100)), $options: "i" };
  const [rows, total] = await Promise.all([
    withClass(RefundCase.find(filter).sort({ createdAt: -1 }).skip(paging.skip).limit(paging.pageSize)).lean(),
    RefundCase.countDocuments(filter),
  ]);
  return paged(rows.map(presentStudentRefund), total, paging);
};
const detailForStudent = async (studentId, refundId) => {
  const refund = await withClass(RefundCase.findOne({ _id: idOf(refundId), recipientUserId: studentId, purpose: "TUITION" })).lean();
  if (!refund) throw missing();
  return presentStudentRefund(refund);
};
const supplyBeneficiary = async (studentId, refundId, body) => {
  const account = readBeneficiaryAccount(body);
  if (Object.values(account).some((value) => value.length > 120)) {
    throw new AppError("Thông tin nhận tiền vượt quá độ dài cho phép.", "VALIDATION_ERROR", 400);
  }
  const refund = await RefundCase.findOneAndUpdate({
    _id: idOf(refundId), recipientUserId: studentId, purpose: "TUITION", status: { $in: editable },
    $or: [{ originKey: { $exists: true } }, { beneficiaryRequestedAt: { $ne: null } }],
  }, {
    $set: { beneficiaryBankAccount: account, beneficiaryUpdatedAt: new Date() },
    $unset: { beneficiaryRequestedAt: "" },
    $push: { auditLogs: { action: "BENEFICIARY_SUPPLIED", actorId: studentId, actorRole: "STUDENT", timestamp: new Date() } },
  }, { returnDocument: "after" });
  if (!refund) throw missing();
  return detailForStudent(studentId, refundId);
};

const requestBeneficiary = async (adminId, refundId) => {
  return mongoose.connection.transaction(async (session) => {
    const refund = await RefundCase.findOneAndUpdate({
      _id: idOf(refundId), status: { $in: editable }, purpose: "TUITION",
    }, {
      $set: { beneficiaryRequestedAt: new Date(), status: "IN_REVIEW", assignedTo: adminId },
      $unset: { beneficiaryBankAccount: "", beneficiaryUpdatedAt: "" },
      $push: { auditLogs: { action: "BENEFICIARY_REQUESTED", actorId: adminId, actorRole: "ADMIN", timestamp: new Date() } },
    }, { session, returnDocument: "after" });
    if (!refund) throw missing();
    await notify(refund.recipientUserId, "Cần bổ sung tài khoản nhận tiền",
      `Hãy bổ sung thông tin nhận tiền cho hồ sơ #${refund.caseNumber} trong Thanh toán & Hoàn tiền.`,
      "REFUND_BENEFICIARY_REQUIRED", { session, throwOnError: true, dedupeKey: `beneficiary-requested:${refund._id}:${refund.beneficiaryRequestedAt.getTime()}` });
    return { id: refund._id, status: refund.status };
  });
};

const transferAction = async (adminId, refundId, body) => {
  const start = body.action === "START";
  const failed = body.action === "CONFIRMED_NOT_SENT";
  const note = typeof body.note === "string" ? body.note.trim() : "";
  if ((!start && !failed && body.action !== "RETRY") || (!start && !note) || note.length > 1000) {
    throw new AppError("Nhập căn cứ đối soát để xử lý giao dịch.", "VALIDATION_ERROR", 400);
  }
  return mongoose.connection.transaction(async (session) => {
    const refund = await RefundCase.findOneAndUpdate({
      _id: idOf(refundId), originKey: { $exists: true },
      status: start ? "PENDING_BANK_TRANSFER" : failed ? "TRANSFER_IN_PROGRESS" : "TRANSFER_FAILED",
      "bankTransferProof.referenceNumber": null,
      ...(failed && { transferStartedBy: adminId }),
      ...(!start && !failed && { failureRecordedBy: { $ne: adminId } }),
    }, {
      $set: {
        status: start ? "TRANSFER_IN_PROGRESS" : failed ? "TRANSFER_FAILED" : "PENDING_BANK_TRANSFER",
        sendFailureNote: failed ? note : null,
        ...(start && { transferStartedBy: adminId, transferStartedAt: new Date() }),
        ...(failed && { failureRecordedBy: adminId }),
      },
      $push: { auditLogs: { action: start ? "TRANSFER_STARTED" : failed ? "TRANSFER_FAILED" : "TRANSFER_RETRY",
        actorId: adminId, actorRole: "ADMIN", note, timestamp: new Date() } },
    }, { session, returnDocument: "after" });
    if (!refund) throw new AppError("Hồ sơ đang đối soát hoặc cần một Admin khác xác nhận xử lý lại.", "INVALID_STATUS", 409);
    if (failed) await notify(refund.recipientUserId, "Chuyển khoản hoàn tiền cần xử lý lại",
      `Hồ sơ #${refund.caseNumber} vẫn đang được xử lý. Bạn có thể theo dõi trạng thái trong Thanh toán & Hoàn tiền.`,
      "REFUND_TRANSFER_FAILED", { session, throwOnError: true, dedupeKey: `transfer-failed:${refund._id}:${refund.updatedAt.getTime()}` });
    return { id: refund._id, status: refund.status };
  });
};

const adminRefundTotals = async (refund) => {
  if (!refund.sourcePaymentId) return null;
  const payment = await Payment.findById(refund.sourcePaymentId._id ?? refund.sourcePaymentId).lean();
  if (!payment) return null;
  const receipt = refund.sourceReceiptId ? await Transaction.findById(refund.sourceReceiptId).lean() : null;
  return refundCapacity(payment, toNum(receipt?.amount || payment.amount), null,
    refund.reason === "LATE_PAYMENT_AFTER_CANCELLATION" ? refund.relatedBankEventId : null);
};

const tuitionForTeacher = async (teacherId, classId) => {
  const owned = { teacherId };
  if (classId) {
    owned._id = idOf(classId);
    if (!await Class.exists(owned)) throw missing();
  }
  const ids = await Class.distinct("_id", owned);
  const enrollments = await Enrollment.distinct("_id", { teacherId, classId: { $in: ids } });
  const [receipts, refunds] = await Promise.all([
    Transaction.aggregate([
      { $match: { relatedEnrollmentId: { $in: enrollments }, transactionType: "ENROLLMENT_PAYMENT", status: "COMPLETED" } },
      { $group: { _id: null, total: { $sum: "$amount" } } },
    ]),
    RefundCase.aggregate([
      { $match: { relatedEnrollmentId: { $in: enrollments }, reason: { $ne: "LATE_PAYMENT_AFTER_CANCELLATION" },
        status: { $in: ["NEEDS_REVIEW", "IN_REVIEW", "APPROVED", "PENDING_BANK_TRANSFER", "AWAITING_BANK_VERIFICATION", "TRANSFER_FAILED", "TRANSFER_IN_PROGRESS", "COMPLETED"] } } },
      { $group: { _id: "$status", total: { $sum: { $ifNull: ["$approvedAmount", "$eligibleAmount"] } } } },
    ]),
  ]);
  const paid = toNum(receipts[0]?.total ?? 0);
  const refunded = toNum(refunds.find(({ _id }) => _id === "COMPLETED")?.total ?? 0);
  const pending = refunds.filter(({ _id }) => _id !== "COMPLETED").reduce((total, item) => total + toNum(item.total), 0);
  return { paid, refunded, pending, remaining: Math.max(0, paid - refunded - pending) };
};

module.exports = { listForStudent, detailForStudent, supplyBeneficiary, requestBeneficiary, transferAction, adminRefundTotals, tuitionForTeacher };
