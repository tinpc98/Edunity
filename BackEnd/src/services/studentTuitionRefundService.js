const { connection, isObjectIdOrHexString } = require("mongoose");
const { Enrollment, FamilyLink, Payment, RefundCase, User } = require("../models");
const { AppError, FORBIDDEN, NOT_FOUND, VALIDATION_ERROR } = require("../utils/errors");
const { toDec } = require("../utils/money");
const family = require("./familyLinkService");
const refunds = require("./refundService");
const source = require("./refundSourceAccount");

const activeParent = { role: "PARENT", status: "ACTIVE", isDeleted: { $ne: true } };
const same = (left, right) => left && right && String(left) === String(right);
const missing = () => NOT_FOUND("Không tìm thấy giao dịch hoặc yêu cầu hoàn học phí.");
const finalStatuses = ["REJECTED", "CANCELLED", "COMPLETED"];

async function confirmer(studentId, session = null) {
  const links = await FamilyLink.find({ studentId, status: "LINKED" }).select("parentId").session(session).lean();
  const parents = await User.distinct("_id", { ...activeParent, _id: { $in: links.map(({ parentId }) => parentId) } }).session(session);
  if (parents.length === 1) return { link: links.find(({ parentId }) => same(parentId, parents[0])) };
  if (parents.length > 1) return { link: await family.findAuthority(studentId, session), multiple: true };
  return {};
}

async function lockConfirmer(parentId, studentId, session) {
  await family.lockStudentRefunds(studentId, session);
  const { link, multiple } = await confirmer(studentId, session);
  if (!same(link?.parentId, parentId)) throw FORBIDDEN("Phụ huynh này không có quyền xác nhận yêu cầu hoàn của học viên.");
  if (multiple) return family.lockAuthority(parentId, studentId, session, link._id);
  const linked = await FamilyLink.findOneAndUpdate({ _id: link._id, parentId, studentId, status: "LINKED" }, { $inc: { revision: 1 } }, { session });
  if (!linked) throw FORBIDDEN("Liên kết phụ huynh đã thay đổi.");
  return linked;
}

async function context(studentId, paymentId, session = null) {
  if (!isObjectIdOrHexString(paymentId)) throw missing();
  const payment = await Payment.findOne({ _id: paymentId, purpose: "TUITION", paymentStatus: "COMPLETED" }).session(session).lean();
  const enrollment = payment && await Enrollment.findOne({
    $or: [
      { _id: payment.enrollmentId },
      { sourcePaymentId: payment._id },
      { transferRootEnrollmentId: payment.enrollmentId },
    ],
    studentId,
    enrollmentStatus: { $in: ["CONFIRMED", "COMPLETED"] },
  }).sort({ createdAt: -1 }).session(session).lean();
  if (!enrollment) throw missing();
  const quote = await refunds.scheduleRefundQuote(enrollment, "CLASS", session);
  const existing = await RefundCase.findOne({ sourcePaymentId: payment._id, reason: { $ne: "LATE_PAYMENT_AFTER_CANCELLATION" },
    unappliedReceipt: { $ne: true }, status: { $nin: finalStatuses } })
    .session(session).lean();
  const parent = await confirmer(studentId, session);
  if (!same(quote.payment?._id, paymentId)) throw missing();
  return { enrollment, payment, quote, existing, parent };
}

async function preview(studentId, paymentId) {
  const { quote, existing, parent } = await context(studentId, paymentId);
  return { paid: quote.paid, eligible: quote.eligible, existingId: existing?._id, status: existing?.status,
    canSubmit: Boolean(parent.link && (existing?.studentRequested && existing.status === "WAITING_PARENT" &&
      !same(existing.confirmingFamilyLinkId, parent.link._id) || !existing && quote.eligible > 0)),
    parentStatus: parent.link ? "READY" : parent.multiple ? "WAITING_VERIFICATION" : "WAITING_LINK" };
}

async function submit(studentId, paymentId, { reason }, now = new Date(), parentId = null) {
  const note = typeof reason === "string" ? reason.trim() : "";
  if (!note || note.length > 1000) throw VALIDATION_ERROR("Nhập lý do hoàn học phí, tối đa 1.000 ký tự.");
  if (!isObjectIdOrHexString(paymentId)) throw missing();
  return connection.transaction(async (session) => {
    if (parentId) await lockConfirmer(parentId, studentId, session);
    else await family.lockStudentRefunds(studentId, session);
    // The same lock also protects policy refunds and Admin releases against over-reserving the receipt.
    await Payment.updateOne({ _id: paymentId }, { $inc: { refundRevision: 1 } }, { session });
    const { enrollment, payment, quote, existing, parent } = await context(studentId, paymentId, session);
    if (parentId && same(existing?.parentConfirmation?.parentId, parentId)) {
      return { id: existing._id, status: existing.status };
    }
    if (existing && (!existing.studentRequested || existing.status !== "WAITING_PARENT")) {
      throw new AppError("Khoản thanh toán đang có hồ sơ hoàn tiền.", "TUITION_REFUND_IN_PROGRESS", 409);
    }
    if (!parent.link) throw new AppError(parent.multiple ? "Cần xác minh một phụ huynh có quyền xác nhận." : "Liên kết phụ huynh để xác nhận yêu cầu hoàn.",
      parent.multiple ? "TUITION_REFUND_PARENT_VERIFICATION_REQUIRED" : "TUITION_REFUND_PARENT_REQUIRED", 409);
    const routing = { confirmingFamilyLinkId: parent.link._id, confirmingParentId: parent.link.parentId };
    if (existing && !parentId) {
      if (!same(existing.confirmingFamilyLinkId, parent.link._id)) {
        await RefundCase.updateOne({ _id: existing._id, status: "WAITING_PARENT" }, { $set: routing }, { session });
        await announce(parent.link.parentId, existing._id, session);
      }
      return { id: existing._id, status: existing.status };
    }
    if (quote.eligible <= 0) throw new AppError("Khoản thanh toán không còn số tiền đủ điều kiện hoàn.", "NO_ELIGIBLE_REFUND_AMOUNT", 409);
    const binding = { sourcePaymentId: payment._id, sourceReceiptId: quote.receipt?._id, relatedBankEventId: quote.receipt?.relatedBankEventId };
    const evidence = await source.resolve(binding, { session });
    const status = parentId ? (evidence ? "NEEDS_REVIEW" : "WAITING_SOURCE_ACCOUNT") : "WAITING_PARENT";
    const confirmedByParent = parentId ? { parentConfirmation: { parentId, at: now } } : {};
    const approval = { action: "PARENT_APPROVED", actorId: parentId, actorRole: "PARENT", timestamp: now };
    if (existing && parentId) {
      const nextStatus = existing.sourceAccountVerifiedAt ? "NEEDS_REVIEW" : status;
      await RefundCase.updateOne({ _id: existing._id, status: "WAITING_PARENT" }, {
        $set: { ...routing, ...confirmedByParent, ...(evidence && source.snapshot(evidence, now)), status: nextStatus, reasonDetails: note },
        $push: { auditLogs: approval },
      }, { session });
      return { id: existing._id, status: nextStatus };
    }
    const caseNumber = refunds.generateCaseNumber();
    const [refund] = await RefundCase.create([{ ...binding, ...routing, ...source.snapshot(evidence, now), ...confirmedByParent, caseNumber,
      purpose: "TUITION", channelKey: "TUITION", originKey: `student-tuition:${caseNumber}`, studentRequested: true, sourceAccountRequired: true,
      relatedEnrollmentId: enrollment._id, relatedClassId: enrollment.classId, recipientUserId: studentId,
      originalAmount: toDec(quote.paid), eligibleAmount: toDec(quote.eligible), reason: "STUDENT_DROPPED", reasonDetails: note,
      status, auditLogs: [{ action: "CREATED", actorId: parentId || studentId, actorRole: parentId ? "PARENT" : "STUDENT", timestamp: now },
        ...(parentId ? [approval] : [])] }], { session });
    if (!parentId) await announce(parent.link.parentId, refund._id, session);
    return { id: refund._id, status: refund.status };
  });
}

async function linkedStudentForPayment(parentId, paymentId) {
  if (!isObjectIdOrHexString(paymentId)) throw missing();
  const payment = await Payment.findOne({ _id: paymentId, purpose: "TUITION" }).select("enrollmentId").lean();
  const enrollment = payment && await Enrollment.findOne({
    $or: [
      { _id: payment.enrollmentId },
      { sourcePaymentId: payment._id },
      { transferRootEnrollmentId: payment.enrollmentId },
    ],
  }).sort({ createdAt: -1 }).select("studentId").lean();
  if (!enrollment) throw missing();
  await family.assertLinkedChild(parentId, enrollment.studentId);
  return enrollment.studentId;
}

async function previewForParent(parentId, paymentId) {
  const studentId = await linkedStudentForPayment(parentId, paymentId);
  const { quote, existing, parent } = await context(studentId, paymentId);
  const authorized = same(parent.link?.parentId, parentId);
  return { paid: quote.paid, eligible: quote.eligible, existingId: existing?._id ?? null, status: existing?.status ?? null,
    canSubmit: Boolean(authorized && quote.eligible > 0 && (!existing || existing.studentRequested && existing.status === "WAITING_PARENT")),
    requiresAuthority: !authorized };
}

async function submitForParent(parentId, paymentId, body) {
  const studentId = await linkedStudentForPayment(parentId, paymentId);
  return submit(studentId, paymentId, body, new Date(), parentId);
}

const announce = (parentId, id, session) => family.notice(parentId, "Có yêu cầu hoàn học phí cần xác nhận",
  "Mở hồ sơ để xem thông tin và phản hồi yêu cầu của con.", "FAMILY_TUITION_REFUND_CONFIRM", id, session);

async function decide(parentId, id, decision, now = new Date()) {
  if (!isObjectIdOrHexString(id)) throw missing();
  if (!["APPROVE", "DECLINE"].includes(decision)) throw VALIDATION_ERROR("Chọn đồng ý gửi yêu cầu hoàn hoặc từ chối.");
  const pending = await RefundCase.findOne({ _id: id, studentRequested: true, confirmingParentId: parentId }).lean();
  if (!pending) throw missing();
  const { link } = await confirmer(pending.recipientUserId);
  if (!same(link?._id, pending.confirmingFamilyLinkId)) throw FORBIDDEN("Liên kết phụ huynh đã thay đổi.");
  const evidence = decision === "APPROVE" && pending.status === "WAITING_PARENT" && !pending.sourceAccountVerifiedAt ?
    await source.resolve(pending, { lookup: true }) : null;
  return connection.transaction(async (session) => {
    const refund = await RefundCase.findOne({ _id: id, studentRequested: true, confirmingParentId: parentId }).session(session).lean();
    if (!refund) throw missing();
    const locked = await lockConfirmer(parentId, refund.recipientUserId, session);
    if (!same(locked._id, refund.confirmingFamilyLinkId)) throw FORBIDDEN("Liên kết phụ huynh đã thay đổi.");
    if (refund.status !== "WAITING_PARENT") {
      if (refund.parentConfirmation?.parentId && decision === "APPROVE" ||
        refund.status === "REJECTED" && decision === "DECLINE" && refund.auditLogs.some(({ action }) => action === "PARENT_DECLINED")) {
        return { id, status: refund.status };
      }
      throw new AppError("Yêu cầu đã được phản hồi.", "TUITION_REFUND_DECIDED", 409);
    }
    const approved = decision === "APPROVE";
    const status = !approved ? "REJECTED" : refund.sourceAccountVerifiedAt || evidence ? "NEEDS_REVIEW" : "WAITING_SOURCE_ACCOUNT";
    await RefundCase.updateOne({ _id: id, status: "WAITING_PARENT" }, {
      $set: { status, ...(approved && { parentConfirmation: { parentId, at: now }, ...source.snapshot(evidence, now) }) },
      $push: { auditLogs: { action: approved ? "PARENT_APPROVED" : "PARENT_DECLINED", actorId: parentId, actorRole: "PARENT", timestamp: now } },
    }, { session });
    await family.notice(refund.recipientUserId, approved ? "Phụ huynh đã xác nhận yêu cầu hoàn học phí" : "Phụ huynh đã từ chối yêu cầu hoàn học phí",
      approved ? "Theo dõi bước xét duyệt của Edunity trong hồ sơ." : "Bạn vẫn có thể học lớp đã đăng ký.", "STUDENT_TUITION_REFUND_DECIDED", id, session);
    return { id, status };
  });
}

async function reconcile(adminId, id, now = new Date()) {
  if (!isObjectIdOrHexString(id)) throw missing();
  const mode = { $or: [{ purpose: "TUITION" }, { purpose: "DONATION", sourceAccountRequired: true }],
    status: { $in: ["WAITING_SOURCE_ACCOUNT", "NEEDS_REVIEW", "IN_REVIEW", "APPROVED", "PENDING_BANK_TRANSFER"] },
    sourceAccountVerifiedAt: null, "bankTransferProof.referenceNumber": null };
  const refund = await RefundCase.findOne({ _id: id, ...mode }).lean();
  if (!refund) throw missing();
  const evidence = refund.purpose === "DONATION"
    ? await source.resolveDonation(refund)
    : await source.resolve(refund, { lookup: true });
  const updated = await RefundCase.findOneAndUpdate({ _id: id, ...mode }, {
    $set: { ...source.snapshot(evidence, now, adminId), sourceAccountRequired: true, originKey: refund.originKey || `legacy-tuition:${id}`,
      status: !evidence ? "WAITING_SOURCE_ACCOUNT" : refund.approvedAt && refund.obligationTransactionId ? "PENDING_BANK_TRANSFER" : "NEEDS_REVIEW" },
    ...(!evidence && { $unset: { beneficiaryBankAccount: "", beneficiaryRequestedAt: "", beneficiaryUpdatedAt: "" } }),
    $push: { auditLogs: { action: evidence ? "SOURCE_ACCOUNT_RECONCILED" : "SOURCE_ACCOUNT_LOOKUP_EMPTY", actorId: adminId, actorRole: "ADMIN",
      timestamp: now, note: evidence?.reference } },
  }, { returnDocument: "after" });
  if (!updated) throw new AppError("Trạng thái hồ sơ đã thay đổi.", "TUITION_REFUND_DECIDED", 409);
  if (!evidence) throw new AppError("Chưa có dữ liệu xác minh tài khoản của khoản chuyển gốc.",
    refund.purpose === "DONATION" ? "DONATION_REFUND_SOURCE_REQUIRED" : "TUITION_REFUND_SOURCE_REQUIRED", 409);
  return { id: updated._id, status: updated.status };
}

module.exports = { confirmer, lockConfirmer, preview, submit, previewForParent, submitForParent, decide, reconcile };
