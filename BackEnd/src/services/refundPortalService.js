const mongoose = require("mongoose");
const { randomUUID } = require("node:crypto");
const { Class, Enrollment, Payment, RefundCase, Transaction } = require("../models");
const { AppError } = require("../utils/errors");
const { escapeRegex, paged } = require("../utils/http");
const { toNum } = require("../utils/money");
const { notify } = require("./notificationService");
const { refundCapacity } = require("./refundService");
const family = require("./familyLinkService");
const { confirmer } = require("./studentTuitionRefundService");

const missing = () => new AppError("Không tìm thấy hồ sơ hoàn tiền.", "REFUND_CASE_NOT_FOUND", 404);
const idOf = (id) => {
  if (!mongoose.isObjectIdOrHexString(id)) throw missing();
  return id;
};
const portalTimeline = new Set(["CREATED", "IN_REVIEW", "APPROVED", "PROOF_SUBMITTED", "VERIFIED_COMPLETED",
  "PROOF_VERIFIED_COMPLETED", "REJECTED", "BENEFICIARY_REQUESTED", "BENEFICIARY_SUPPLIED", "TRANSFER_STARTED", "TRANSFER_FAILED", "TRANSFER_RETRY",
  "PARENT_APPROVED", "PARENT_DECLINED", "SOURCE_ACCOUNT_RECONCILED"]);
const masked = (accountNumber) => `•••• ${accountNumber.length > 4 ? accountNumber.slice(-4) : ""}`;

const same = (a, b) => a != null && b != null && String(a) === String(b);
const summarizeRefund = (refund, viewer = null) => {
  const hideOtherPayerBank = viewer?.parentId && !same(refund.recipientUserId, viewer.parentId) &&
    !(same(refund.recipientUserId, viewer.studentId) && (viewer.canViewStudentRefundBank || !family.flow().v4));
  return {
    id: refund._id,
    caseNumber: refund.caseNumber,
    className: refund.relatedClassId?.className || refund.relatedEnrollmentId?.classId?.className || null,
    reason: refund.reason,
    reasonDetails: hideOtherPayerBank && !same(refund.recipientUserId, viewer.studentId) ? null : refund.reasonDetails,
    paymentId: hideOtherPayerBank ? null : refund.sourcePaymentId,
    status: refund.status,
    originalAmount: toNum(refund.originalAmount),
    eligibleAmount: toNum(refund.eligibleAmount),
    approvedAmount: refund.approvedAmount == null ? null : toNum(refund.approvedAmount),
    beneficiary: !hideOtherPayerBank && refund.beneficiaryBankAccount?.accountNumber && (refund.sourceAccountVerifiedAt || !refund.sourceAccountRequired) ? {
      bankName: refund.beneficiaryBankAccount.bankName, accountNumberMasked: masked(refund.beneficiaryBankAccount.accountNumber),
    } : null,
    refundMethod: refund.refundMethod,
    createdAt: refund.createdAt,
    updatedAt: refund.updatedAt,
    completedAt: refund.bankTransferProof?.verifiedAt,
    timeline: (refund.auditLogs || []).filter(({ action }) => portalTimeline.has(action)).map(({ action, timestamp }) => ({ action, timestamp })),
  };
};
const withClass = (query) => query.populate("relatedClassId", "className").populate({
  path: "relatedEnrollmentId", select: "classId studentId", populate: { path: "classId", select: "className" },
});
const forStudent = async (studentId) => ({ purpose: "TUITION", $or: [{ recipientUserId: studentId }, { scheduleStudentId: studentId },
  { relatedEnrollmentId: { $in: await Enrollment.distinct("_id", { studentId }) } }] });
const enrolledStudent = async (refund, session) => refund.scheduleStudentId || refund.relatedEnrollmentId?.studentId ||
  (refund.relatedEnrollmentId && (await Enrollment.findById(refund.relatedEnrollmentId).select("studentId").session(session || null).lean())?.studentId);

const listForStudent = async (studentId, query, paging) => {
  const filter = await forStudent(studentId);
  if (typeof query.search === "string" && query.search.trim()) filter.caseNumber = { $regex: escapeRegex(query.search.trim().slice(0, 100)), $options: "i" };
  const [rows, total] = await Promise.all([
    withClass(RefundCase.find(filter).sort({ createdAt: -1 }).skip(paging.skip).limit(paging.pageSize)).lean(),
    RefundCase.countDocuments(filter),
  ]);
  return paged(rows.map(summarizeRefund), total, paging);
};
const detailForStudent = async (studentId, refundId) => {
  const refund = await withClass(RefundCase.findOne({ _id: idOf(refundId), ...await forStudent(studentId) })).lean();
  if (!refund) throw missing();
  return summarizeRefund(refund);
};
const historyForParent = async (parentId, studentId, paging) => {
  await family.assertLinkedChild(parentId, studentId);
  const filter = await forStudent(studentId);
  const [rows, total] = await Promise.all([
    withClass(RefundCase.find(filter).sort({ createdAt: -1 }).skip(paging.skip).limit(paging.pageSize)).lean(), RefundCase.countDocuments(filter),
  ]);
  return paged(rows.map((row) => summarizeRefund(row, { parentId, studentId })), total, paging);
};

const pendingForParent = async (parentId, studentId, paging) => {
  const linked = await family.assertLinkedChild(parentId, studentId);
  const current = (await confirmer(studentId)).link;
  if (!current || !same(current.parentId, parentId)) return paged([], 0, paging);
  const filter = { purpose: "TUITION", confirmingFamilyLinkId: linked._id, status: "WAITING_PARENT", studentRequested: true };
  const [rows, total] = await Promise.all([
    withClass(RefundCase.find(filter).sort({ createdAt: -1, _id: -1 }).skip(paging.skip).limit(paging.pageSize)).lean(),
    RefundCase.countDocuments(filter),
  ]);
  return paged(rows.map((row) => summarizeRefund(row, { parentId, studentId, canViewStudentRefundBank: true })), total, paging);
};

const detailForParent = async (parentId, refundId) => {
  const refund = await withClass(RefundCase.findOne({ _id: idOf(refundId), purpose: "TUITION" })).lean();
  if (!refund) throw missing();
  const studentId = await enrolledStudent(refund) || refund.recipientUserId;
  const own = same(refund.recipientUserId, parentId) || (refund.sourcePaymentId &&
    await Payment.exists({ _id: refund.sourcePaymentId, payerUserId: parentId, purpose: { $ne: "DONATION" } }));
  let linked;
  try {
    linked = await family.assertLinkedChild(parentId, studentId);
  } catch (error) {
    if (!own || error.statusCode !== 404) throw error;
  }
  if (!linked) return { ...summarizeRefund(refund, { parentId }), ownsPaymentOrRefund: true, canDecide: false };
  const current = same(refund.confirmingParentId, parentId) && (await confirmer(studentId)).link;
  const canViewStudentRefundBank = Boolean(current && same(refund.confirmingFamilyLinkId, current._id) && same(current.parentId, parentId));
  const canDecide = canViewStudentRefundBank && refund.status === "WAITING_PARENT";
  return { ...summarizeRefund(refund, { parentId, studentId, canViewStudentRefundBank }), studentId,
    studentName: linked.studentId.studentProfile?.fullName, canDecide };
};

const transferAction = async (adminId, refundId, body) => {
  const start = body.action === "START";
  const failed = body.action === "CONFIRMED_NOT_SENT";
  const note = typeof body.note === "string" ? body.note.trim() : "";
  const checkReference = typeof body.checkReference === "string" ? body.checkReference.trim() : "";
  if ((!start && !failed && body.action !== "RETRY") || (!start && !note) || note.length > 1000) {
    throw new AppError("Nhập căn cứ đối soát để xử lý giao dịch.", "VALIDATION_ERROR", 400);
  }
  return mongoose.connection.transaction(async (session) => {
    const current = await RefundCase.findById(idOf(refundId)).session(session).lean();
    if (!current) throw missing();
    if ((current.purpose === "TUITION" || current.sourceAccountRequired) && start &&
        (!current.sourceAccountVerifiedAt || !current.beneficiaryBankAccount?.bankId ||
      !current.beneficiaryBankAccount.accountNumber)) {
      throw new AppError("Cần xác minh tài khoản chuyển tiền gốc.",
        current.purpose === "DONATION" ? "DONATION_REFUND_SOURCE_REQUIRED" : "TUITION_REFUND_SOURCE_REQUIRED", 409);
    }
    if (current.sourceAccountRequired && !start && (body.transferAttemptId !== current.transferAttemptId || !current.transferAttemptId ||
      !checkReference || checkReference.length > 120 ||
      (!failed && checkReference !== current.sendFailureReference))) {
      throw new AppError("Đối soát lệnh chi cũ trên ngân hàng và ghi đúng tham chiếu tra soát trước khi thử lại.", "REFUND_TRANSFER_CHECK_REQUIRED", 409);
    }
    const refund = await RefundCase.findOneAndUpdate({
      _id: current._id, $or: [{ originKey: { $exists: true } }, { sourceAccountRequired: true }],
      status: start ? "PENDING_BANK_TRANSFER" : failed ? "TRANSFER_IN_PROGRESS" : "TRANSFER_FAILED",
      "bankTransferProof.referenceNumber": null,
      ...(!start && current.sourceAccountRequired && { transferAttemptId: body.transferAttemptId }),
      ...(failed && { transferStartedBy: adminId }),
      ...(!start && !failed && { failureRecordedBy: { $ne: adminId } }),
    }, {
      $set: {
        status: start ? "TRANSFER_IN_PROGRESS" : failed ? "TRANSFER_FAILED" : "PENDING_BANK_TRANSFER",
        sendFailureNote: failed ? note : null,
        ...(start && { transferStartedBy: adminId, transferStartedAt: new Date(), transferAttemptId: randomUUID(), sendFailureReference: null }),
        ...(failed && { failureRecordedBy: adminId, sendFailureReference: checkReference || null }),
      },
      $push: { auditLogs: { action: start ? "TRANSFER_STARTED" : failed ? "TRANSFER_FAILED" : "TRANSFER_RETRY",
        actorId: adminId, actorRole: "ADMIN", note: checkReference ? `${checkReference} · ${note}` : note, timestamp: new Date() } },
    }, { session, returnDocument: "after" });
    if (!refund) throw new AppError("Hồ sơ đang đối soát hoặc cần một Admin khác xác nhận xử lý lại.", "INVALID_STATUS", 409);
    if (failed && refund.recipientUserId) await notify(refund.recipientUserId, "Chuyển khoản hoàn tiền cần xử lý lại",
      `Hồ sơ #${refund.caseNumber} vẫn đang được xử lý. Bạn có thể theo dõi trạng thái trong Thanh toán & Hoàn tiền.`,
      "REFUND_TRANSFER_FAILED", { session, throwOnError: true, dedupeKey: `transfer-failed:${refund._id}:${refund.updatedAt.getTime()}` });
    return { id: refund._id, status: refund.status, transferAttemptId: refund.transferAttemptId };
  });
};

const adminRefundTotals = async (refund) => {
  if (!refund.sourcePaymentId) return null;
  const payment = await Payment.findById(refund.sourcePaymentId._id ?? refund.sourcePaymentId).lean();
  if (!payment) return null;
  const receipt = refund.sourceReceiptId ? await Transaction.findById(refund.sourceReceiptId).lean() : null;
  return refundCapacity(payment, toNum(receipt?.amount ?? (refund.unappliedReceipt ? refund.originalAmount : payment.amount)), null,
    refund.reason === "LATE_PAYMENT_AFTER_CANCELLATION" || refund.unappliedReceipt ? refund.relatedBankEventId : null);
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

module.exports = { listForStudent, detailForStudent, historyForParent, pendingForParent, detailForParent, transferAction, adminRefundTotals, tuitionForTeacher };
