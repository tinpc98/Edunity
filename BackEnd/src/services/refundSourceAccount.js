const { BankTransferEvent, Payment, SponsorContribution, Transaction } = require("../models");
const pii = require("../utils/pii");
const { toNum } = require("../utils/money");
const payos = require("./payosService");

const clean = (value, limit) => typeof value === "string" ? value.trim().slice(0, limit) : "";
const bankNames = { "970422": "MB Bank", "970416": "ACB", "970452": "KienlongBank" };

function accountFromTransfer(transfer, receiverAccounts = []) {
  const bankId = clean(transfer.counterAccountBankId, 32);
  const accountNumber = clean(transfer.counterAccountNumber, 40);
  if (!/^[a-z\d-]{2,32}$/i.test(bankId) || !/^\d{4,34}$/.test(accountNumber) ||
    [transfer.accountNumber, transfer.virtualAccountNumber, ...receiverAccounts].some((value) => accountNumber === clean(value, 40))) return null;
  return { bankId, bankName: clean(transfer.counterAccountBankName, 120) || bankNames[bankId] || bankId,
    accountNumber, accountHolderName: clean(transfer.counterAccountName, 120) || undefined };
}

const encode = (transfer) => {
  const account = accountFromTransfer(transfer);
  return account ? pii.encrypt(JSON.stringify(account)) : undefined;
};

// The event must be the one referenced by the applied receipt. Order code alone cannot identify a bank transfer.
async function resolve(refund, { lookup = false, session = null } = {}) {
  if (!refund.sourcePaymentId) return null;
  const payment = await Payment.findById(refund.sourcePaymentId).session(session).lean();
  if (!payment || (payment.provider || payment.gateway) !== "PAYOS" || !payment.paymentLinkId || !payment.orderCode) return null;
  const receipt = await Transaction.findOne({ relatedPaymentId: payment._id, status: "COMPLETED",
    ...(refund.sourceReceiptId ? { _id: refund.sourceReceiptId, transactionType: { $in: ["ENROLLMENT_PAYMENT", "UNAPPLIED_TUITION_RECEIPT"] } } :
      refund.relatedBankEventId ? { relatedBankEventId: refund.relatedBankEventId, transactionType: { $in: ["ENROLLMENT_PAYMENT", "UNAPPLIED_TUITION_RECEIPT"] } } :
        { transactionType: "ENROLLMENT_PAYMENT" }) }).session(session).lean();
  if (refund.sourceReceiptId && !receipt) return null;
  const eventId = receipt?.relatedBankEventId || refund.relatedBankEventId;
  const amount = toNum(receipt?.amount ?? refund.originalAmount ?? payment.amount);
  const event = eventId && await BankTransferEvent.findOne({ _id: eventId, provider: "PAYOS", channelKey: "TUITION",
    purpose: "TUITION", linkedPaymentId: payment._id, paymentLinkId: payment.paymentLinkId, orderCode: payment.orderCode,
    providerEventCode: "00" }).select("+sourceAccountCipher").session(session).lean();
  if (eventId && (!event || toNum(event.amount) !== amount)) return null;
  if (event?.sourceAccountCipher) {
    const account = JSON.parse(pii.decrypt(event.sourceAccountCipher));
    return { account, reference: event.providerReference, eventId: event._id, receiptId: receipt?._id,
      provenance: event.metadata?.sourceAccountProvenance || "VERIFIED_WEBHOOK" };
  }
  if (!lookup || !payos.isPayosEnabled("TUITION")) return null;
  const info = await payos.getPaymentLinkInfo("TUITION", payment.paymentLinkId).catch(() => null);
  if (info?.id !== payment.paymentLinkId || Number(info.orderCode) !== payment.orderCode || !Array.isArray(info.transactions)) return null;
  const reference = event?.providerReference || refund.sourceAccountReference;
  // An older receipt without a reference can only be recovered when the link has exactly one bank transaction.
  if (!reference && (info.status !== "PAID" || info.transactions.length !== 1)) return null;
  const matches = info.transactions.filter((tx) => clean(tx.reference, 150) && (!reference || tx.reference === reference) && Number(tx.amount) === amount);
  if (matches.length !== 1) return null;
  const tx = matches[0];
  const account = accountFromTransfer(tx, [payment.providerMetadata?.accountNumber, payment.providerMetadata?.virtualAccountNumber]);
  return account && { account, reference: tx.reference, eventId: event?._id, receiptId: receipt?._id, provenance: "SERVER_PROVIDER_QUERY" };
}

async function resolveDonation(refund, { session = null } = {}) {
  const contrib = refund.relatedContributionId
    ? await SponsorContribution.findById(refund.relatedContributionId).session(session).lean()
    : null;
  const eventId = refund.relatedBankEventId;
  if (!eventId) return null;

  const event = await BankTransferEvent.findOne({
    _id: eventId,
    channelKey: "DONATION",
    purpose: "DONATION",
    providerEventCode: "00",
  })
    .select("+sourceAccountCipher")
    .session(session)
    .lean();
  if (!event) return null;

  const expectedAmount = toNum(refund.originalAmount ?? contrib?.amount ?? event.amount);
  if (expectedAmount > 0 && toNum(event.amount) !== expectedAmount) return null;

  if (event.sourceAccountCipher) {
    try {
      const account = JSON.parse(pii.decrypt(event.sourceAccountCipher));
      if (account?.accountNumber) {
        return {
          account,
          reference: event.providerReference || null,
          eventId: event._id,
          provenance: event.metadata?.sourceAccountProvenance || "VERIFIED_WEBHOOK",
        };
      }
    } catch {
      return null;
    }
  }

  if (event.metadata && typeof event.metadata === "object") {
    const account = accountFromTransfer(event.metadata);
    if (account) {
      return {
        account,
        reference: event.providerReference || null,
        eventId: event._id,
        provenance: "VERIFIED_WEBHOOK",
      };
    }
  }
  return null;
}

function snapshot(evidence, now, adminId) {
  if (!evidence) return {};
  return { beneficiaryBankAccount: evidence.account, sourceAccountReference: evidence.reference,
    sourceAccountVerifiedAt: now, sourceAccountProvenance: evidence.provenance,
    ...(evidence.eventId && { relatedBankEventId: evidence.eventId }), ...(evidence.receiptId && { sourceReceiptId: evidence.receiptId }),
    ...(adminId && { sourceAccountVerifiedBy: adminId }) };
}

module.exports = { encode, resolve, resolveDonation, snapshot };
