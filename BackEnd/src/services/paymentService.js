const mongoose = require("mongoose");
const crypto = require("crypto");
const Enrollment = require("../models/Enrollment");
const Class = require("../models/Class");
const Payment = require("../models/Payment");
const RefundCase = require("../models/RefundCase");
const SponsorContribution = require("../models/SponsorContribution");
const ScholarshipCampaign = require("../models/ScholarshipCampaign");
const BankTransferEvent = require("../models/BankTransferEvent");
const PaymentReconciliation = require("../models/PaymentReconciliation");
const Transaction = require("../models/Transaction");
const TeacherEarning = require("../models/TeacherEarning");
const JobLock = require("../models/JobLock");
const { getSetting, resolveCommissionPolicy } = require("../utils/settings");
const { toNum, toDec, parseAmount } = require("../utils/money");
const { getPendingScholarshipUsages, confirmScholarshipUsage } = require("./settlementService");
const { notify, notifyTeacherOfEnrollment } = require("./notificationService");
const payosService = require("./payosService");
const family = require("./familyLinkService");
const { assertPermission } = require("./rolePermissionService");
const { assertStudentCheckout, studentCheckoutMode } = require("./tuitionEnrollmentPolicy");
const { paged } = require("../utils/http");
const {
  AppError,
  ENROLLMENT_NOT_FOUND,
  ENROLLMENT_EXPIRED,
  PAYMENT_NOT_FOUND,
  FORBIDDEN,
} = require("../utils/errors");

// Non-overlapping positive safe integer prefixes for TUITION vs DONATION.
// Each channel has a strict upper bound of 99,999,999 sequences so TUITION (100,000,001..199,999,999)
// can NEVER overlap with DONATION (200,000,001..299,999,999).
const ORDER_CODE_BASE = Object.freeze({
  TUITION: 100000000,
  DONATION: 200000000,
});
const MAX_SEQUENCE_PER_CHANNEL = 99999999;
const MAX_ORDER_CODE_COLLISION_ATTEMPTS = 5;

// In-process fallback counter for unit tests running without a live MongoDB connection
const fallbackCounters = {
  TUITION: 0,
  DONATION: 0,
};

// Per-intent in-memory mutex to coalesce concurrent same-instance requests before hitting DB/network
const inflightIntentPromises = new Map();

/**
 * Allocate a globally unique positive safe integer orderCode for the given purpose.
 * Uses an atomic MongoDB sequence stored in JobLock (collection `joblocks`) when connected,
 * with a deterministic fallback when disconnected in mocked unit tests.
 * Enforces a hard upper bound (MAX_SEQUENCE_PER_CHANNEL = 99,999,999) so the TUITION range
 * can never overflow into the DONATION range.
 */
const allocateOrderCode = async (purpose = "TUITION") => {
  const normalizedPurpose = purpose === "DONATION" ? "DONATION" : "TUITION";
  const base = ORDER_CODE_BASE[normalizedPurpose];
  const counterName = `payos_order_seq_${normalizedPurpose}`;

  if (mongoose.connection && mongoose.connection.readyState === 1) {
    // A restored/seeded database can contain order codes newer than the sequence document.
    // Reconcile against both business collections before atomically incrementing the durable
    // sequence. The channel ranges are disjoint, but checking both also protects legacy rows.
    const lowerBound = base + 1;
    const upperBound = base + MAX_SEQUENCE_PER_CHANNEL;
    try {
      const [latestPayment, latestContribution] = await Promise.all([
        Payment.findOne({ orderCode: { $gte: lowerBound, $lte: upperBound } })
          .sort({ orderCode: -1 })
          .select("orderCode")
          .lean(),
        SponsorContribution.findOne({ orderCode: { $gte: lowerBound, $lte: upperBound } })
          .sort({ orderCode: -1 })
          .select("orderCode")
          .lean(),
      ]);
      const persistedMaxOrderCode = Math.max(
        lowerBound - 1,
        Number(latestPayment?.orderCode) || 0,
        Number(latestContribution?.orderCode) || 0
      );
      const floor = persistedMaxOrderCode - base;
      // Keep the durable sequence at least as high as persisted payment records. This update
      // and the following $inc are atomic per operation; concurrent instances still receive
      // distinct values, and a process restart never returns to an in-memory sequence.
      await JobLock.collection.updateOne(
        { name: counterName },
        {
          $max: { seq: floor },
          $setOnInsert: {
            owner: "payos_order_code_allocator",
            lockedUntil: new Date(0),
            createdAt: new Date(),
          },
        },
        { upsert: true }
      );
      const doc = await JobLock.collection.findOneAndUpdate(
        { name: counterName },
        { $inc: { seq: 1 }, $set: { updatedAt: new Date() } },
        { upsert: true, returnDocument: "after" }
      );
      const value = doc && doc.value ? doc.value : doc;
      const seq = value && Number.isSafeInteger(value.seq) ? value.seq : null;
      if (seq && seq > 0) {
        if (seq > MAX_SEQUENCE_PER_CHANNEL) {
          throw new AppError(
            `Order code sequence exhausted for channel ${normalizedPurpose} (max ${MAX_SEQUENCE_PER_CHANNEL})`,
            "ORDER_CODE_RANGE_EXHAUSTED",
            503
          );
        }
        return base + seq;
      }
      throw new Error("The durable PayOS order-code sequence returned no valid value");
    } catch (err) {
      if (err instanceof AppError) throw err;
      throw new AppError(
        `Unable to reserve a unique PayOS order code for channel ${normalizedPurpose}`,
        "ORDER_CODE_RESERVATION_FAILED",
        503
      );
    }
  }

  // The in-memory allocator is only for isolated Jest tests that intentionally run without
  // MongoDB. A live backend must never silently issue restart-unsafe codes while disconnected.
  if (process.env.NODE_ENV !== "test") {
    throw new AppError(
      "MongoDB must be connected before reserving a PayOS order code",
      "ORDER_CODE_RESERVATION_FAILED",
      503
    );
  }
  fallbackCounters[normalizedPurpose] += 1;
  const randomTail = (Date.now() % 100000) * 100 + (fallbackCounters[normalizedPurpose] % 100);
  const candidateSeq = randomTail + fallbackCounters[normalizedPurpose];
  if (candidateSeq > MAX_SEQUENCE_PER_CHANNEL) {
    throw new AppError(
      `Order code sequence exhausted for channel ${normalizedPurpose}`,
      "ORDER_CODE_RANGE_EXHAUSTED",
      503
    );
  }
  return base + candidateSeq;
};

const createPaymentLinkWithCollisionRecovery = async ({
  purpose,
  channelKey,
  amount,
  description,
  expiredAt,
  initialOrderCode = null,
  onOrderCode = null,
}) => {
  let lastConflict = null;
  let firstOrderCode = Number.isSafeInteger(initialOrderCode) ? initialOrderCode : null;
  for (let attempt = 0; attempt < MAX_ORDER_CODE_COLLISION_ATTEMPTS; attempt += 1) {
    const orderCode = firstOrderCode || (await allocateOrderCode(purpose));
    firstOrderCode = null;
    const resolvedDescription =
      typeof description === "function" ? description(orderCode) : description;
    try {
      if (onOrderCode) await onOrderCode(orderCode, { previousConflict: lastConflict });
      const providerResult = await payosService.createPaymentLink({
        purpose,
        channelKey,
        orderCode,
        amount,
        description: resolvedDescription,
        expiredAt,
      });
      return { orderCode, providerResult };
    } catch (err) {
      if (!err || err.code !== "PAYOS_ORDER_CODE_CONFLICT") throw err;

      let providerInfo;
      try {
        // Error 231 is not treated as success. Query PayOS before deciding whether a new code
        // is safe; a failed/empty query leaves the old order state unknown, so stop here.
        providerInfo = await payosService.getPaymentLinkInfo(channelKey, orderCode);
      } catch (_) {
        throw new AppError(
          "PayOS reported an existing order code, but its state could not be verified. No replacement order was created.",
          "PAYOS_ORDER_CODE_STATE_UNKNOWN",
          503
        );
      }

      if (!providerInfo || Number(providerInfo.orderCode) !== orderCode) {
        throw new AppError(
          "PayOS reported an existing order code, but the returned order could not be matched. No replacement order was created.",
          "PAYOS_ORDER_CODE_STATE_UNKNOWN",
          503
        );
      }

      const providerAmount = Number(providerInfo.amount);
      const providerDescription =
        typeof providerInfo.description === "string"
          ? providerInfo.description.trim()
          : typeof providerInfo.transactions?.[0]?.description === "string"
          ? providerInfo.transactions[0].description.trim()
          : null;
      const definitelyDifferentAmount =
        Number.isSafeInteger(providerAmount) && providerAmount > 0 && providerAmount !== Math.round(Number(amount));
      const definitelyDifferentDescription =
        Boolean(providerDescription) && providerDescription !== resolvedDescription;
      const terminalUnpaidOrder =
        ["CANCELLED", "CANCELED", "EXPIRED", "FAILED"].includes(
          String(providerInfo.status || "").toUpperCase()
        ) &&
        !(Number(providerInfo.amountPaid) > 0) &&
        (!Array.isArray(providerInfo.transactions) || providerInfo.transactions.length === 0);

      if (!definitelyDifferentAmount && !definitelyDifferentDescription && !terminalUnpaidOrder) {
        // The provider GET API does not consistently include a payer or the original
        // description/QR. Matching orderCode + amount alone is insufficient to attach or
        // settle a transaction, so do not create another payment or auto-credit this one.
        throw new AppError(
          "PayOS already has this order code and the existing transaction cannot be verified as belonging to this payment. No replacement order was created.",
          "PAYOS_ORDER_CODE_CONFLICT_UNVERIFIED",
          409
        );
      }
      lastConflict = orderCode;
    }
  }

  throw new AppError(
    `PayOS order-code conflicts could not be resolved after ${MAX_ORDER_CODE_COLLISION_ATTEMPTS} verified attempts${lastConflict ? ` (last code ${lastConflict})` : ""}`,
    "PAYOS_ORDER_CODE_CONFLICT_LIMIT",
    503
  );
};

const retryStoredPayosLink = async ({ record, purpose, channelKey, expiredAt }) => {
  const amount = toNum(record.amount);
  const { orderCode, providerResult } = await createPaymentLinkWithCollisionRecovery({
    purpose,
    channelKey,
    amount,
    description: (candidateOrderCode) =>
      `${purpose === "DONATION" ? "EDUNITY DB" : "EDUNITY HP"} ${candidateOrderCode}`,
    expiredAt,
    initialOrderCode: Number(record.orderCode),
    onOrderCode: async (candidateOrderCode, { previousConflict }) => {
      const history = Array.isArray(record.providerMetadata?.orderCodeConflictHistory)
        ? [...record.providerMetadata.orderCodeConflictHistory]
        : [];
      if (previousConflict != null && !history.some((entry) => entry.orderCode === previousConflict)) {
        history.push({ orderCode: previousConflict, reason: "VERIFIED_PROVIDER_CONFLICT", recordedAt: new Date() });
      }
      record.orderCode = candidateOrderCode;
      record.gateway = payosService.isPayosEnabled(channelKey) ? "PAYOS" : "SANDBOX";
      record.provider = "PAYOS";
      if (purpose === "DONATION") {
        record.paymentReference =
          record.gateway === "PAYOS"
            ? `CONTRIB-${candidateOrderCode}`
            : `SBX-C-${candidateOrderCode}-${crypto.randomUUID()}`;
      } else {
        record.gatewayReference =
          record.gateway === "PAYOS"
            ? `PAYOS-T-${candidateOrderCode}`
            : `SBX-${candidateOrderCode}-${crypto.randomUUID()}`;
      }
      record.paymentLinkId = null;
      record.qrCode = null;
      record.checkoutUrl = null;
      record.providerStatus = "CREATING";
      record.expiredAt = expiredAt;
      record.providerMetadata = {
        ...(record.providerMetadata || {}),
        ...(history.length ? { orderCodeConflictHistory: history } : {}),
      };
      await record.save();
    },
  });

  const recordModel = purpose === "DONATION" ? SponsorContribution : Payment;
  record = await recordModel.findById(record._id);
  if (!record) {
    throw new AppError("The saved payment intent disappeared during provider retry", "PAYMENT_INTENT_NOT_FOUND", 409);
  }
  record.orderCode = orderCode;
  record.gateway = providerResult.gateway;
  record.provider = providerResult.provider;
  if (purpose === "DONATION") {
    record.paymentReference =
      providerResult.gateway === "PAYOS"
        ? `CONTRIB-${orderCode}`
        : `SBX-C-${orderCode}-${crypto.randomUUID()}`;
  } else {
    record.gatewayReference =
      providerResult.gateway === "PAYOS"
        ? `PAYOS-T-${orderCode}`
        : `SBX-${orderCode}-${crypto.randomUUID()}`;
  }
  record.paymentLinkId = providerResult.paymentLinkId;
  record.qrCode = providerResult.qrCode;
  record.checkoutUrl = providerResult.checkoutUrl;
  record.expiredAt = providerResult.expiredAt || expiredAt;
  if (record.providerStatus === "CREATING") {
    record.providerStatus = providerResult.providerStatus || "PENDING";
  }
  record.providerCreatedAt = providerResult.providerCreatedAt || new Date();
  record.providerMetadata = {
    ...(record.providerMetadata || {}),
    ...(providerResult.providerMetadata || {}),
  };
  record.currency = providerResult.currency || "VND";
  await record.save();
  return record;
};

const restoreStoredPayosLink = async (record, { purpose, channelKey, model }) => {
  if (!record || !record.orderCode) {
    throw new AppError(
      "The pending payment has no provider order code to recover",
      "PAYOS_LINK_RECOVERY_UNAVAILABLE",
      409
    );
  }
  if (record.provider !== "PAYOS" || record.gateway !== "PAYOS") {
    return record;
  }
  if (!payosService.isPayosEnabled(channelKey)) {
    if (record.qrCode || record.checkoutUrl) return record;
    throw new AppError(
      "The saved PayOS order cannot be queried while its channel is disabled",
      "PAYMENT_PROVIDER_DISABLED",
      503
    );
  }
  if (!record.paymentLinkId && (record.qrCode || record.checkoutUrl)) {
    return record;
  }

  let info;
  try {
    info = await payosService.getPaymentLinkInfo(channelKey, record.orderCode);
  } catch (lookupError) {
    if (lookupError?.code !== "PAYOS_ORDER_NOT_FOUND") throw lookupError;
    const localPaymentStatus = record.paymentStatus || record.contributionStatus || "PENDING";
    if (localPaymentStatus !== "PENDING") throw lookupError;
    if (record.paymentLinkId) {
      try {
        info = await payosService.getPaymentLinkInfo(channelKey, record.paymentLinkId);
      } catch (linkLookupError) {
        if (linkLookupError?.code !== "PAYOS_ORDER_NOT_FOUND") throw linkLookupError;
      }
    }
    if (!info) {
      const expiredAt =
        purpose === "DONATION"
          ? new Date(Date.now() + (parseInt(process.env.SEAT_HOLD_MINUTES, 10) || 15) * 60 * 1000)
          : record.expiredAt;
      return retryStoredPayosLink({ record, purpose, channelKey, expiredAt });
    }
  }
  const expectedAmount = toNum(record.amount);
  const providerAmount = Number(info?.amount);
  const providerOrderCode = Number(info?.orderCode);
  const sameLinkId = Boolean(
    record.paymentLinkId && info?.id && String(record.paymentLinkId) === String(info.id)
  );
  const recordPurpose = record.purpose || purpose;
  const recordChannel = record.channelKey || channelKey;
  const exactIntent =
    providerOrderCode === Number(record.orderCode) &&
    Number.isSafeInteger(providerAmount) &&
    providerAmount === expectedAmount &&
    recordPurpose === purpose &&
    recordChannel === channelKey &&
    sameLinkId;

  if (!exactIntent) {
    throw new AppError(
      "The PayOS order could not be verified against this saved payment. No payment status was changed.",
      "PAYOS_LINK_RECOVERY_UNVERIFIED",
      409
    );
  }

  if (info.status === "PAID") {
    if (!Array.isArray(info.transactions) || info.transactions.length === 0) {
      throw new AppError(
        "PayOS reports this order as paid but did not return a transaction to reconcile",
        "PAYOS_RECONCILIATION_DATA_MISSING",
        409
      );
    }
    const payosWebhookService = require("./payosWebhookService");
    await payosWebhookService.settleVerifiedProviderQuery(channelKey, info, {
      ...(purpose === "TUITION" ? { paymentId: record._id } : { contributionId: record._id }),
    });
    return model.findById(record._id);
  }

  const providerStatus = String(info.status || "").toUpperCase();
  const unpaidTerminalState =
    ["CANCELLED", "CANCELED", "EXPIRED", "FAILED"].includes(providerStatus) &&
    !(Number(info.amountPaid) > 0) &&
    (!Array.isArray(info.transactions) || info.transactions.length === 0);
  if (unpaidTerminalState) {
    const statusField = purpose === "TUITION" ? "paymentStatus" : "contributionStatus";
    const closedRecord = await model.findOneAndUpdate(
      { _id: record._id, [statusField]: "PENDING" },
      { $set: { [statusField]: "FAILED", providerStatus } },
      { returnDocument: "after" }
    );
    if (!closedRecord) return model.findById(record._id);
    throw new AppError(
      "PayOS confirmed that this order is closed without a payment. A new order code may now be issued.",
      "PAYOS_ORDER_TERMINAL",
      409
    );
  }

  const qrCode = typeof info.qrCode === "string" && info.qrCode ? info.qrCode : record.qrCode;
  const checkoutUrl =
    typeof info.checkoutUrl === "string" && info.checkoutUrl ? info.checkoutUrl : record.checkoutUrl;
  if (!qrCode && !checkoutUrl) {
    // The official GET response may omit both fields. Keep the saved order and its state; do
    // not invent a QR or create a second order just because recovery omitted QR data.
    throw new AppError(
      "PayOS confirmed the saved order, but its query response did not include QR or checkout data. The existing order was kept unchanged.",
      "PAYOS_QR_RECOVERY_UNAVAILABLE",
      409
    );
  }

  const latestRecord = await model.findById(record._id);
  if (!latestRecord) {
    throw new AppError("The saved payment intent disappeared during link recovery", "PAYMENT_INTENT_NOT_FOUND", 409);
  }
  latestRecord.qrCode = qrCode || null;
  latestRecord.checkoutUrl = checkoutUrl || null;
  const currentStatus = latestRecord.paymentStatus || latestRecord.contributionStatus || "PENDING";
  if (info.status && currentStatus === "PENDING") latestRecord.providerStatus = info.status;
  await latestRecord.save();
  return latestRecord;
};

const renewClosedDonationIntent = async ({
  contribution,
  purpose,
  channelKey,
  amount,
  expiredAt,
}) => {
  const previousOrders = Array.isArray(contribution.providerMetadata?.orderHistory)
    ? [...contribution.providerMetadata.orderHistory]
    : [];
  previousOrders.push({
    orderCode: contribution.orderCode,
    paymentLinkId: contribution.paymentLinkId || null,
    providerStatus: contribution.providerStatus || "CLOSED",
    closedAt: new Date(),
  });

  const { orderCode, providerResult } = await createPaymentLinkWithCollisionRecovery({
    purpose,
    channelKey,
    amount,
    description: (candidateOrderCode) => `EDUNITY DB ${candidateOrderCode}`,
    expiredAt,
    onOrderCode: async (candidateOrderCode, { previousConflict }) => {
      if (previousConflict != null) {
        previousOrders.push({
          orderCode: previousConflict,
          providerStatus: "VERIFIED_PROVIDER_CONFLICT",
          closedAt: new Date(),
        });
      }
      const gateway = payosService.isPayosEnabled(channelKey) ? "PAYOS" : "SANDBOX";
      contribution.orderCode = candidateOrderCode;
      contribution.paymentReference = gateway === "PAYOS"
        ? `CONTRIB-${candidateOrderCode}`
        : `SBX-C-${candidateOrderCode}-${crypto.randomUUID()}`;
      contribution.gateway = gateway;
      contribution.provider = "PAYOS";
      contribution.paymentLinkId = null;
      contribution.qrCode = null;
      contribution.checkoutUrl = null;
      contribution.expiredAt = expiredAt;
      contribution.providerStatus = "CREATING";
      contribution.contributionStatus = "PENDING";
      contribution.providerMetadata = {
        ...(contribution.providerMetadata || {}),
        orderHistory: previousOrders,
      };
      await contribution.save();
    },
  });
  contribution = await SponsorContribution.findById(contribution._id);
  if (!contribution) {
    throw new AppError("The saved donation intent disappeared during provider renewal", "PAYMENT_INTENT_NOT_FOUND", 409);
  }
  contribution.orderCode = orderCode;
  contribution.gateway = providerResult.gateway;
  contribution.provider = providerResult.provider;
  contribution.paymentLinkId = providerResult.paymentLinkId;
  contribution.qrCode = providerResult.qrCode;
  contribution.checkoutUrl = providerResult.checkoutUrl;
  contribution.expiredAt = providerResult.expiredAt || expiredAt;
  if (contribution.providerStatus === "CREATING") {
    contribution.providerStatus = providerResult.providerStatus || "PENDING";
  }
  contribution.providerCreatedAt = providerResult.providerCreatedAt || new Date();
  contribution.providerMetadata = {
    ...(contribution.providerMetadata || {}),
    ...(providerResult.providerMetadata || {}),
    orderHistory: previousOrders,
  };
  contribution.currency = providerResult.currency || "VND";
  await contribution.save();
  return {
    payment: contribution,
    contribution,
    receiptToken: null,
    reused: true,
  };
};

/**
 * Compute remaining seconds until expiration (>= 0).
 */
const computeRemainingSeconds = (targetDate, now = new Date()) => {
  if (!targetDate) return 0;
  const dt = targetDate instanceof Date ? targetDate : new Date(targetDate);
  if (Number.isNaN(dt.getTime())) return 0;
  return Math.max(0, Math.floor((dt.getTime() - now.getTime()) / 1000));
};

/**
 * Format a Payment or SponsorContribution document into a unified Payment Intent API payload
 * without exposing any provider secrets.
 */
const formatPaymentIntentResponse = (record, extra = {}) => {
  const obj = record && typeof record.toObject === "function" ? record.toObject() : { ...record };
  const isDonation = obj.purpose === "DONATION" || Boolean(obj.contributionStatus);
  const paymentStatus = obj.paymentStatus || obj.contributionStatus || "PENDING";
  const holdExpiresAt =
    extra.holdExpiresAt !== undefined ? extra.holdExpiresAt : obj.expiredAt || null;
  const expiredAt = obj.expiredAt || holdExpiresAt || null;

  return {
    paymentId: obj._id,
    purpose: isDonation ? "DONATION" : obj.purpose || "TUITION",
    channelKey: obj.channelKey || (isDonation ? "DONATION" : "TUITION"),
    provider: obj.provider || "PAYOS",
    gateway: obj.gateway || "SANDBOX",
    gatewayReference: obj.gatewayReference || obj.paymentReference,
    orderCode: obj.orderCode || null,
    paymentLinkId: obj.paymentLinkId || null,
    qrCode: obj.qrCode || null,
    checkoutUrl: obj.checkoutUrl || null,
    amount: obj.amount,
    currency: obj.currency || "VND",
    expiredAt,
    holdExpiresAt,
    remainingSeconds: computeRemainingSeconds(expiredAt),
    paymentStatus,
    providerStatus: obj.providerStatus || paymentStatus || "PENDING",
    enrollmentId: obj.enrollmentId || null,
    campaignId: obj.campaignId || null,
    contributionId:
      extra.contributionId !== undefined
        ? extra.contributionId
        : isDonation
        ? obj._id
        : obj.contributionId || null,
    isAnonymous: Boolean(obj.isAnonymous),
    ...(extra.extraFields || {}),
  };
};

/**
 * Acquire a short-lived cross-instance lease in MongoDB (`joblocks` collection) before calling
 * an external payment gateway so two backend instances cannot simultaneously create two payOS links
 * for the same intent. Falls back gracefully if DB is not connected (mocked unit tests).
 */
const acquireCrossInstanceIntentLease = async (leaseName, leaseDurationMs = 15000) => {
  if (!mongoose.connection || mongoose.connection.readyState !== 1) {
    return { acquired: true, owner: "in_memory_fallback" };
  }
  const owner = `${process.pid}_${crypto.randomUUID()}`;
  const now = new Date();
  const lockedUntil = new Date(now.getTime() + leaseDurationMs);

  try {
    await JobLock.findOneAndUpdate(
      {
        name: leaseName,
        $or: [{ lockedUntil: { $lte: now } }, { owner }],
      },
      {
        $set: {
          owner,
          lockedUntil,
        },
      },
      { upsert: true, returnDocument: "after" }
    );
    return { acquired: true, owner };
  } catch (err) {
    if (err && err.code === 11000) {
      return { acquired: false, owner: null };
    }
    throw new AppError(
      "Unable to acquire a durable payment-intent lock",
      "PAYMENT_INTENT_LOCK_FAILED",
      503
    );
  }
};

const releaseCrossInstanceIntentLease = async (leaseName, owner) => {
  if (!owner || owner === "in_memory_fallback") return;
  if (!mongoose.connection || mongoose.connection.readyState !== 1) return;
  try {
    await JobLock.deleteOne({ name: leaseName, owner });
  } catch (_) {
    // Ignore cleanup errors; lease has a short TTL
  }
};

/**
 * Helper to coalesce concurrent requests for the same logical key within a single Node process,
 * while DB cross-instance leases and partial unique indexes protect across processes.
 */
const withInflightCoalescing = async (lockKey, fn) => {
  if (inflightIntentPromises.has(lockKey)) {
    return inflightIntentPromises.get(lockKey);
  }
  const promise = (async () => {
    const leaseName = `payment_intent_lease:${lockKey}`;
    let lease = null;
    try {
      lease = await acquireCrossInstanceIntentLease(leaseName, 15000);
      if (!lease.acquired) {
        // Wait longer than the provider timeout and then compete for the lease again. Never
        // continue uncoordinated while another instance may still be creating the same link.
        for (let i = 0; i < 60; i += 1) {
          await new Promise((r) => setTimeout(r, 250));
          const currentLock = await JobLock.findOne({ name: leaseName }).lean();
          if (!currentLock || new Date(currentLock.lockedUntil) <= new Date()) {
            lease = await acquireCrossInstanceIntentLease(leaseName, 15000);
            if (lease.acquired) break;
          }
        }
        if (!lease.acquired) {
          throw new AppError(
            "Another payment request is still processing this intent. Check the payment status and retry shortly.",
            "PAYMENT_INTENT_IN_PROGRESS",
            409
          );
        }
      }
      return await fn();
    } finally {
      await releaseCrossInstanceIntentLease(leaseName, lease?.owner);
      inflightIntentPromises.delete(lockKey);
    }
  })();
  inflightIntentPromises.set(lockKey, promise);
  return promise;
};

/**
 * Unified TUITION Payment Intent creator (also exported as createSandboxPayment for backward compatibility).
 * - Strictly uses channel TUITION.
 * - Never trusts client-provided amount, channelKey, or bank account.
 * - Rejects FREE classes, expired holds, non-PENDING_PAYMENT enrollments, or zero remaining due.
 * - Reuses active PENDING intent idempotently; expires stale PENDING intents.
 * - Calls payOS outside any MongoDB transaction.
 */
const createTuitionPaymentIntent = async (studentId, enrollmentId, payerUserId = studentId) => {
  const purpose = payosService.PAYMENT_PURPOSES.TUITION;
  const channelKey = payosService.resolveChannelForPurpose(purpose);

  // Environment / provider guard before touching DB
  if (!payosService.isPayosEnabled(channelKey) && !payosService.isSandboxFallbackAllowed()) {
    throw new AppError("Cổng thanh toán chưa được kích hoạt.", "PAYMENT_PROVIDER_DISABLED", 503);
  }

  if (!mongoose.isValidObjectId(enrollmentId)) {
    throw ENROLLMENT_NOT_FOUND();
  }

  const lockKey = `TUITION:${String(enrollmentId)}`;
  const enrollment = await Enrollment.findOne({ _id: enrollmentId, studentId });
  if (!enrollment) throw ENROLLMENT_NOT_FOUND();
  if (String(payerUserId) === String(studentId) && enrollment.paymentSource !== "FREE" &&
    enrollment.enrollmentStatus === "PENDING_PAYMENT" && enrollment.holdExpiresAt > new Date()) {
    await assertStudentCheckout(studentId);
  }
  return withInflightCoalescing(lockKey, async () => {

    // Reject FREE classes explicitly if paymentSource is FREE or classType is FREE
    if (enrollment.paymentSource === "FREE") {
      throw new AppError("FREE class enrollment does not require payment", "VALIDATION_ERROR", 400);
    }
    if (enrollment.classId && mongoose.connection && mongoose.connection.readyState === 1) {
      const cls = await Class.findById(enrollment.classId).select("classType").lean();
      if (cls && cls.classType === "FREE") {
        throw new AppError("FREE class enrollment does not require payment", "VALIDATION_ERROR", 400);
      }
    }

    const now = new Date();
    if (
      enrollment.enrollmentStatus !== "PENDING_PAYMENT" ||
      !enrollment.holdExpiresAt ||
      enrollment.holdExpiresAt <= now
    ) {
      throw ENROLLMENT_EXPIRED();
    }

    // Check if an active PENDING payment intent already exists for this enrollment
    const existingPayment = await Payment.findOne({
      enrollmentId: enrollment._id,
      paymentStatus: "PENDING",
    });

    if (existingPayment) {
      // Never auto-fail an existing PENDING payment just to bypass the unique index.
      // Reuse the same provider order after an interrupted link creation. A query response
      // without QR data is not permission to create another order.
      if (existingPayment.orderCode != null) {
        try {
          return await restoreStoredPayosLink(existingPayment, {
            purpose,
            channelKey,
            model: Payment,
          });
        } catch (recoveryError) {
          if (recoveryError?.code !== "PAYOS_ORDER_TERMINAL") throw recoveryError;
          // The previous order was verified closed and unpaid, so the failed history row can
          // remain intact while this request issues a fresh intent below.
        }
      }
      if (existingPayment.qrCode || existingPayment.checkoutUrl || !existingPayment.orderCode) {
        return existingPayment;
      }
    }

    // BR-41 (MIXED): When Enrollment has held ScholarshipUsage, charge only the remaining due;
    // otherwise charge the full Enrollment.tuitionAmount snapshot.
    const { total: scholarshipHeld } = await getPendingScholarshipUsages(enrollment._id);
    const remainingNum =
      scholarshipHeld > 0
        ? toNum(enrollment.tuitionAmount) - scholarshipHeld
        : toNum(enrollment.tuitionAmount);

    if (!Number.isFinite(remainingNum) || remainingNum <= 0) {
      throw new AppError("No remaining tuition amount to pay", "VALIDATION_ERROR", 400);
    }

    const amountDec = toDec(remainingNum);
    const expiredAt = new Date(enrollment.holdExpiresAt);
    const payment = new Payment({
      purpose,
      channelKey,
      enrollmentId: enrollment._id,
      payerUserId,
      gateway: payosService.isPayosEnabled(channelKey) ? "PAYOS" : "SANDBOX",
      provider: "PAYOS",
      gatewayReference: "PAYOS-T-RESERVING",
      orderCode: null,
      paymentLinkId: null,
      qrCode: null,
      checkoutUrl: null,
      expiredAt,
      providerStatus: "CREATING",
      providerCreatedAt: null,
      providerMetadata: null,
      currency: "VND",
      amount: amountDec,
      paymentStatus: "PENDING",
    });

    try {
      // Persist the order-code reservation before the provider request. If the process or DB
      // fails after PayOS accepted the request, a retry will query this exact order rather than
      // silently creating a different charge.
      const { orderCode, providerResult } = await createPaymentLinkWithCollisionRecovery({
        purpose,
        channelKey,
        amount: remainingNum,
        description: (candidateOrderCode) => `EDUNITY HP ${candidateOrderCode}`,
        expiredAt,
        onOrderCode: async (candidateOrderCode, { previousConflict }) => {
          const history = Array.isArray(payment.providerMetadata?.orderCodeConflictHistory)
            ? [...payment.providerMetadata.orderCodeConflictHistory]
            : [];
          if (previousConflict != null) {
            history.push({ orderCode: previousConflict, reason: "VERIFIED_PROVIDER_CONFLICT", recordedAt: new Date() });
          }
          payment.orderCode = candidateOrderCode;
          payment.gateway = payosService.isPayosEnabled(channelKey) ? "PAYOS" : "SANDBOX";
          payment.gatewayReference =
            payment.gateway === "PAYOS"
              ? `PAYOS-T-${candidateOrderCode}`
              : `SBX-${candidateOrderCode}-${crypto.randomUUID()}`;
          payment.providerStatus = "CREATING";
          payment.paymentLinkId = null;
          payment.qrCode = null;
          payment.checkoutUrl = null;
          payment.providerMetadata = history.length ? { orderCodeConflictHistory: history } : null;
          await payment.save();
        },
      });

      const latestPayment = await Payment.findById(payment._id);
      if (!latestPayment) {
        throw new AppError("The saved payment intent disappeared during provider creation", "PAYMENT_INTENT_NOT_FOUND", 409);
      }
      latestPayment.orderCode = orderCode;
      latestPayment.gateway = providerResult.gateway;
      latestPayment.provider = providerResult.provider;
      latestPayment.gatewayReference =
        providerResult.gateway === "PAYOS"
          ? `PAYOS-T-${orderCode}`
          : `SBX-${orderCode}-${crypto.randomUUID()}`;
      latestPayment.paymentLinkId = providerResult.paymentLinkId;
      latestPayment.qrCode = providerResult.qrCode;
      latestPayment.checkoutUrl = providerResult.checkoutUrl;
      latestPayment.expiredAt = providerResult.expiredAt || expiredAt;
      if (latestPayment.providerStatus === "CREATING") {
        latestPayment.providerStatus = providerResult.providerStatus || "PENDING";
      }
      latestPayment.providerCreatedAt = providerResult.providerCreatedAt || now;
      latestPayment.providerMetadata = {
        ...(latestPayment.providerMetadata || {}),
        ...(providerResult.providerMetadata || {}),
      };
      latestPayment.currency = providerResult.currency || "VND";
      await latestPayment.save();
      return latestPayment;
    } catch (saveErr) {
      // Handle race condition across processes hitting the partial unique index { enrollmentId: 1, paymentStatus: "PENDING" }
      if (saveErr && saveErr.code === 11000) {
        const winner = await Payment.findOne({
          enrollmentId: enrollment._id,
          paymentStatus: "PENDING",
        });
        if (winner) {
          return winner;
        }
      }
      throw saveErr;
    }
  });
};

// Keep backward-compatible alias createSandboxPayment
const createSandboxPayment = createTuitionPaymentIntent;

/**
 * Unified DONATION Payment Intent creator for Sponsor Contributions.
 * - Strictly uses channel DONATION.
 * - Validates amount (> 0, safe integer VND).
 * - Links to ScholarshipCampaign and SponsorContribution.
 * - Supports anonymous donor policy (isAnonymous=true hides sponsor identity in public views while keeping internal audit).
 * - Reuses active PENDING intent (< 15 minutes left) when the same sponsor retries with the same campaign, amount, and anonymity.
 * - Never increments campaign.fundedAmount on QR creation.
 */
const createDonationPaymentIntent = async ({
  sponsorId = null,
  contributorUserId = null,
  contributionSource = "PUBLIC_GUEST",
  campaign,
  amountInput,
  isAnonymous = false,
  donorDisplayName = null,
  donorMessage = null,
  allowBankNameDisplay = false,
  idempotencyKey = null,
}) => {
  const purpose = payosService.PAYMENT_PURPOSES.DONATION;
  const channelKey = payosService.resolveChannelForPurpose(purpose);

  if (!payosService.isPayosEnabled(channelKey) && !payosService.isSandboxFallbackAllowed()) {
    throw new AppError("Cổng thanh toán chưa được kích hoạt.", "PAYMENT_PROVIDER_DISABLED", 503);
  }

  const amountNum = parseAmount(amountInput, "amount");
  const normalizedAnonymous = Boolean(isAnonymous);
  const sanitizedDisplayName =
    typeof donorDisplayName === "string" && donorDisplayName.trim()
      ? donorDisplayName.trim().slice(0, 80)
      : null;
  const sanitizedMessage =
    typeof donorMessage === "string" && donorMessage.trim()
      ? donorMessage.trim().slice(0, 300)
      : null;

  const trimmedIdempotencyKey =
    typeof idempotencyKey === "string" && idempotencyKey.trim() ? idempotencyKey.trim() : null;

  const userIdentifier =
    trimmedIdempotencyKey
      ? `IDEMPOTENCY:${trimmedIdempotencyKey}`
      : contributorUserId || sponsorId || crypto.randomUUID();
  const lockKey = trimmedIdempotencyKey
    ? `DONATION:${userIdentifier}`
    : `DONATION:${String(userIdentifier)}:${String(campaign._id)}:${amountNum}:${normalizedAnonymous}:${sanitizedDisplayName || ""}`;

  return withInflightCoalescing(lockKey, async () => {
    const now = new Date();
    const amountDec = toDec(amountNum);

    if (trimmedIdempotencyKey) {
      const existingByKey = await SponsorContribution.findOne({ idempotencyKey: trimmedIdempotencyKey });
      if (existingByKey) {
        const samePayload =
          String(existingByKey.campaignId) === String(campaign._id) &&
          toNum(existingByKey.amount) === amountNum &&
          Boolean(existingByKey.isAnonymous) === normalizedAnonymous;
        if (!samePayload) {
          throw new AppError(
            "Idempotency key was already used for a donation request with different parameters",
            "IDEMPOTENCY_PAYLOAD_MISMATCH",
            409
          );
        }

        try {
          const recovered = await restoreStoredPayosLink(existingByKey, {
            purpose,
            channelKey,
            model: SponsorContribution,
          });
          return {
            payment: recovered,
            contribution: recovered,
            receiptToken: null,
            reused: true,
          };
        } catch (recoveryError) {
          if (recoveryError?.code !== "PAYOS_ORDER_TERMINAL") throw recoveryError;
          const holdMinutes = parseInt(process.env.SEAT_HOLD_MINUTES, 10) || 15;
          return renewClosedDonationIntent({
            contribution: existingByKey,
            purpose,
            channelKey,
            amount: amountNum,
            expiredAt: new Date(now.getTime() + holdMinutes * 60 * 1000),
          });
        }
      }
    }

    if (contributorUserId || sponsorId) {
      const existingQuery = {
        campaignId: campaign._id,
        contributionStatus: "PENDING",
        isAnonymous: normalizedAnonymous,
        expiredAt: { $gt: now },
      };
      if (contributorUserId) existingQuery.contributorUserId = contributorUserId;
      else existingQuery.sponsorId = sponsorId;

      const existingContribution = await SponsorContribution.findOne(existingQuery).sort({ createdAt: -1 });
      if (existingContribution && toNum(existingContribution.amount) === amountNum) {
        try {
          const recovered = await restoreStoredPayosLink(existingContribution, {
            purpose,
            channelKey,
            model: SponsorContribution,
          });
          return {
            payment: recovered,
            contribution: recovered,
            receiptToken: null,
            reused: true,
          };
        } catch (recoveryError) {
          if (recoveryError?.code !== "PAYOS_ORDER_TERMINAL") throw recoveryError;
        }
      }
    }

    const holdMinutes = parseInt(process.env.SEAT_HOLD_MINUTES, 10) || 15;
    const expiredAt = new Date(now.getTime() + holdMinutes * 60 * 1000);
    const publicReceiptId = `REC-${Date.now()}-${crypto.randomBytes(4).toString("hex").toUpperCase()}`;
    const receiptToken = crypto.randomBytes(32).toString("hex");
    const receiptTokenHash = crypto.createHash("sha256").update(receiptToken).digest("hex");
    const receiptTokenCreatedAt = now;
    const receiptTokenExpiresAt = new Date(now.getTime() + 365 * 24 * 3600 * 1000);

    let resolvedDisplayName = null;
    let resolvedNameSource = "ANONYMOUS";
    if (normalizedAnonymous) {
      resolvedDisplayName = "Nhà tài trợ ẩn danh";
      resolvedNameSource = "ANONYMOUS";
    } else if (sanitizedDisplayName) {
      resolvedDisplayName = sanitizedDisplayName;
      resolvedNameSource = "CUSTOM";
    } else if (allowBankNameDisplay) {
      resolvedDisplayName = "Tên tài khoản chuyển tiền (khi nhận được)";
      resolvedNameSource = "BANK_ACCOUNT";
    } else {
      resolvedDisplayName = "Nhà tài trợ ẩn danh";
      resolvedNameSource = "ANONYMOUS";
    }
    const source = contributionSource ||
      (sponsorId ? "LEGACY_SPONSOR" : contributorUserId ? "PUBLIC_AUTHENTICATED" : "PUBLIC_GUEST");

    let contribution = null;
    let providerResult;
    let orderCode;
    try {
      // Save the contribution and order-code reservation before contacting PayOS, so retries
      // inspect this exact order instead of creating a second charge after a timeout/restart.
      ({ orderCode, providerResult } = await createPaymentLinkWithCollisionRecovery({
        purpose,
        channelKey,
        amount: amountNum,
        description: (candidateOrderCode) => `EDUNITY DB ${candidateOrderCode}`,
        expiredAt,
        onOrderCode: async (candidateOrderCode, { previousConflict }) => {
          const gateway = payosService.isPayosEnabled(channelKey) ? "PAYOS" : "SANDBOX";
          const history = Array.isArray(contribution?.providerMetadata?.orderCodeConflictHistory)
            ? [...contribution.providerMetadata.orderCodeConflictHistory]
            : [];
          if (previousConflict != null) {
            history.push({ orderCode: previousConflict, reason: "VERIFIED_PROVIDER_CONFLICT", recordedAt: new Date() });
          }
          const paymentReference = gateway === "PAYOS"
            ? `CONTRIB-${candidateOrderCode}`
            : `SBX-C-${candidateOrderCode}-${crypto.randomUUID()}`;

          if (!contribution) {
            contribution = new SponsorContribution({
              campaignId: campaign._id,
              sponsorId: sponsorId || null,
              contributorUserId: contributorUserId || null,
              contributionSource: source,
              amount: amountDec,
              contributionStatus: "PENDING",
              paymentReference,
              purpose,
              channelKey,
              provider: "PAYOS",
              gateway,
              orderCode: candidateOrderCode,
              paymentLinkId: null,
              qrCode: null,
              checkoutUrl: null,
              expiredAt,
              providerStatus: "CREATING",
              providerCreatedAt: null,
              providerMetadata: history.length ? { orderCodeConflictHistory: history } : null,
              currency: "VND",
              isAnonymous: normalizedAnonymous,
              donorDisplayName: resolvedDisplayName,
              donorMessage: sanitizedMessage,
              donorNameSource: resolvedNameSource,
              allowBankNameDisplay: Boolean(allowBankNameDisplay),
              idempotencyKey: trimmedIdempotencyKey || null,
              publicReceiptId,
              receiptTokenHash,
              receiptTokenCreatedAt,
              receiptTokenExpiresAt,
            });
          } else {
            contribution.orderCode = candidateOrderCode;
            contribution.paymentReference = paymentReference;
            contribution.gateway = gateway;
            contribution.provider = "PAYOS";
            contribution.paymentLinkId = null;
            contribution.qrCode = null;
            contribution.checkoutUrl = null;
            contribution.expiredAt = expiredAt;
            contribution.providerStatus = "CREATING";
            contribution.providerMetadata = history.length ? { orderCodeConflictHistory: history } : null;
          }
          await contribution.save();
        },
      }));

      const latestContribution = await SponsorContribution.findById(contribution._id);
      if (!latestContribution) {
        throw new AppError("The saved donation intent disappeared during provider creation", "PAYMENT_INTENT_NOT_FOUND", 409);
      }
      latestContribution.orderCode = orderCode;
      latestContribution.paymentReference = providerResult.gateway === "PAYOS"
        ? `CONTRIB-${orderCode}`
        : `SBX-C-${orderCode}-${crypto.randomUUID()}`;
      latestContribution.provider = providerResult.provider;
      latestContribution.gateway = providerResult.gateway;
      latestContribution.paymentLinkId = providerResult.paymentLinkId;
      latestContribution.qrCode = providerResult.qrCode;
      latestContribution.checkoutUrl = providerResult.checkoutUrl;
      latestContribution.expiredAt = providerResult.expiredAt || expiredAt;
      if (latestContribution.providerStatus === "CREATING") {
        latestContribution.providerStatus = providerResult.providerStatus || "PENDING";
      }
      latestContribution.providerCreatedAt = providerResult.providerCreatedAt || now;
      latestContribution.providerMetadata = {
        ...(latestContribution.providerMetadata || {}),
        ...(providerResult.providerMetadata || {}),
      };
      latestContribution.currency = providerResult.currency || "VND";
      await latestContribution.save();
      contribution = latestContribution;
    } catch (createErr) {
      const duplicateIdempotencyKey =
        createErr?.code === 11000 &&
        trimmedIdempotencyKey &&
        (createErr?.keyPattern?.idempotencyKey ||
          createErr?.keyValue?.idempotencyKey ||
          String(createErr?.message || "").includes("idempotencyKey_1"));
      if (duplicateIdempotencyKey) {
        const winner = await SponsorContribution.findOne({ idempotencyKey: trimmedIdempotencyKey });
        if (
          winner &&
          String(winner.campaignId) === String(campaign._id) &&
          toNum(winner.amount) === amountNum &&
          Boolean(winner.isAnonymous) === normalizedAnonymous
        ) {
          return {
            payment: winner,
            contribution: winner,
            receiptToken: null,
            reused: true,
          };
        }
      }
      throw createErr;
    }

    return {
      payment: contribution,
      contribution,
      receiptToken,
      reused: false,
    };
  });
};

const processWebhook = async (gatewayReference, status) => {
  const session = await mongoose.startSession();
  let result = {};
  let successfulPayerId = null;
  let successfulStudentId = null;
  let failedPayerId = null;
  let affectedEnrollmentId = null;

  try {
    await session.withTransaction(async () => {
      const now = new Date();

      // PAY-03: Cập nhật trạng thái Payment có điều kiện nguyên tử: chỉ chuyển trạng thái nếu đang PENDING
      const targetPaymentStatus = status === "SUCCESS" ? "COMPLETED" : "FAILED";
      const updatedPayment = await Payment.findOneAndUpdate(
        { gatewayReference, paymentStatus: "PENDING" },
        {
          $set: {
            paymentStatus: targetPaymentStatus,
            providerStatus: status === "SUCCESS" ? "PAID" : "FAILED",
            ...(status === "SUCCESS" ? { paidAt: now } : {}),
          },
        },
        { session, returnDocument: "after" }
      );

      if (!updatedPayment) {
        // Payment đã được xử lý trước đó, hoặc không tồn tại
        const existing = await Payment.findOne({ gatewayReference }).session(session);
        if (!existing) {
          throw PAYMENT_NOT_FOUND();
        }

        // PAY-04: Xử lý webhook SUCCESS đến muộn sau khi đã FAILED
        if (existing.paymentStatus === "FAILED" && status === "SUCCESS") {
          // Ghi audit log (đã redact dữ liệu nhạy cảm)
          console.warn(
            JSON.stringify({
              event: "LATE_SUCCESS_AFTER_FAILED",
              paymentId: existing._id ? existing._id.toString() : null,
              gatewayReference,
              timestamp: now.toISOString(),
            })
          );

          const enrollment = existing.enrollmentId
            ? await Enrollment.findById(existing.enrollmentId).session(session)
            : null;
          result = {
            paymentStatus: "FAILED",
            enrollmentStatus: enrollment ? enrollment.enrollmentStatus : null,
            result: "LATE_SUCCESS_FLAGGED_FOR_REVIEW",
          };
          return;
        }

        const enrollment = existing.enrollmentId
          ? await Enrollment.findById(existing.enrollmentId).session(session)
          : null;
        result = {
          paymentStatus: existing.paymentStatus,
          enrollmentStatus: enrollment ? enrollment.enrollmentStatus : null,
          result: "IDEMPOTENT",
        };
        return;
      }

      // Safety guard: never let a DONATION payment record accidentally confirm an Enrollment or create TeacherEarning
      if (updatedPayment.purpose === "DONATION") {
        throw new AppError(
          "DONATION payment must be processed by contribution webhook handler",
          "PAYMENT_PURPOSE_MISMATCH",
          400
        );
      }

      if (status === "FAILED") {
        failedPayerId = updatedPayment.payerUserId;
        affectedEnrollmentId = updatedPayment.enrollmentId;
        const enrollment = await Enrollment.findById(updatedPayment.enrollmentId).session(session);
        result = {
          paymentStatus: "FAILED",
          enrollmentStatus: enrollment ? enrollment.enrollmentStatus : null,
          result: "PAYMENT_FAILED",
        };
        return;
      }

      if (status === "SUCCESS") {
        // BR-13 / BR-41: Tổng thanh toán (Payment) + phần học bổng tạm giữ (ScholarshipUsage) phải đủ toàn bộ học phí
        const { usages: pendingUsages, total: scholarshipHeld } = await getPendingScholarshipUsages(
          updatedPayment.enrollmentId,
          session
        );
        const totalPaid = toDec(toNum(updatedPayment.amount) + scholarshipHeld);
        const isLiveDb = mongoose.connection && mongoose.connection.readyState === 1;
        let enrollmentFilter = {
          _id: updatedPayment.enrollmentId,
          enrollmentStatus: "PENDING_PAYMENT",
          holdExpiresAt: { $gt: now },
          $expr: { $lte: ["$tuitionAmount", totalPaid] },
        };
        if (isLiveDb) {
          const targetSeat = await Enrollment.findById(updatedPayment.enrollmentId).select("classId enrollmentStatus").session(session).lean();
          const clsOpen = targetSeat && await Class.exists({ _id: targetSeat.classId, status: "OPEN", isDeleted: { $ne: true } }).session(session);
          if (!clsOpen) {
            enrollmentFilter = { _id: null };
          }
        }

        // Cập nhật trạng thái Enrollment có điều kiện
        const updateRes = await Enrollment.updateOne(
          enrollmentFilter,
          {
            $set: {
              enrollmentStatus: "CONFIRMED",
              amountPaidViaPayment: updatedPayment.amount,
              ...(scholarshipHeld > 0 ? { amountPaidViaScholarship: toDec(scholarshipHeld) } : {}),
              holdExpiresAt: null,
            },
          },
          { session }
        );

        if (updateRes.modifiedCount === 1) {
          const enrollment = await Enrollment.findById(updatedPayment.enrollmentId).session(
            session
          );

          // Tạo bản ghi Transaction
          const transaction = new Transaction({
            transactionType: "ENROLLMENT_PAYMENT",
            sourceUserId: updatedPayment.payerUserId,
            destinationUserId: enrollment.teacherId,
            relatedEnrollmentId: enrollment._id,
            relatedPaymentId: updatedPayment._id,
            amount: updatedPayment.amount,
            status: "COMPLETED",
          });
          await transaction.save({ session });

          // MIXED: chính thức ghi nhận phần học bổng (quỹ Campaign, Transaction)
          for (const usage of pendingUsages) {
            await confirmScholarshipUsage(usage, enrollment, session);
          }

          // Tạo TeacherEarning (trên toàn bộ học phí: phần Payment + phần Scholarship)
          const policy = resolveCommissionPolicy();
          const commissionRate = policy.rate;
          const grossAmountNum = Number(updatedPayment.amount.toString()) + scholarshipHeld;
          const commissionAmountNum = Math.round(grossAmountNum * commissionRate);
          const netAmountNum = grossAmountNum - commissionAmountNum;

          const earning = new TeacherEarning({
            teacherId: enrollment.teacherId,
            enrollmentId: enrollment._id,
            classId: enrollment.classId,
            grossAmount: mongoose.Types.Decimal128.fromString(grossAmountNum.toString()),
            commissionRate,
            appliedPolicyVersion: policy.version,
            commissionPolicySource: policy.source,
            commissionAmount: mongoose.Types.Decimal128.fromString(commissionAmountNum.toString()),
            netAmount: mongoose.Types.Decimal128.fromString(netAmountNum.toString()),
            status: "PENDING",
          });
          await earning.save({ session });

          successfulPayerId = updatedPayment.payerUserId;
          successfulStudentId = enrollment.studentId;
          affectedEnrollmentId = updatedPayment.enrollmentId;
          result = {
            paymentStatus: "COMPLETED",
            enrollmentStatus: "CONFIRMED",
            result: "PAYMENT_SUCCESS",
          };
        } else {
          // Webhook đến muộn, thời gian giữ chỗ của Enrollment đã hết hạn hoặc bị hủy
          // TIN-FIN-PR5: Ghi nhận 2 bút toán độc lập: UNAPPLIED_TUITION_RECEIPT (COMPLETED) và REFUND (PENDING)
          const isLiveDb = mongoose.connection && mongoose.connection.readyState === 1;
          let receiptTx = null;
          if (isLiveDb) {
            receiptTx = new Transaction({
              transactionType: "UNAPPLIED_TUITION_RECEIPT",
              sourceUserId: updatedPayment.payerUserId,
              destinationUserId: null,
              relatedEnrollmentId: updatedPayment.enrollmentId || null,
              relatedPaymentId: updatedPayment._id,
              amount: updatedPayment.amount,
              status: "COMPLETED",
            });
            await receiptTx.save({ session });
          }

          const refundTx = new Transaction({
            transactionType: "REFUND",
            sourceUserId: updatedPayment.payerUserId,
            // Trả lại nguồn, không cần destination
            relatedEnrollmentId: updatedPayment.enrollmentId || null,
            relatedPaymentId: updatedPayment._id,
            amount: updatedPayment.amount,
            status: "PENDING",
          });
          await refundTx.save({ session });

          const currentEnrollment = await Enrollment.findById(
            updatedPayment.enrollmentId
          ).session(session);

          if (isLiveDb && currentEnrollment && currentEnrollment.enrollmentStatus === "CANCELLED") {
            const clsDoc = await Class.findById(currentEnrollment.classId).select("className status enrollmentCancellation").session(session).lean();
            const isPolicyCancel =
              ["CLASS_CANCELLED_LOW_ENROLLMENT", "SCHEDULE_CHANGE_DECLINED", "SCHEDULE_CHANGE_EXPIRED", "SCHEDULE_CHANGE_SUPERSEDED"].includes(currentEnrollment.cancellationReason) ||
              (clsDoc?.status === "CANCELLED" && clsDoc?.enrollmentCancellation?.reason === "LOW_ENROLLMENT");
            if (isPolicyCancel) {
              const refunds = require("./refundService");
              let bankEvent = await BankTransferEvent.findOne({
                linkedPaymentId: updatedPayment._id,
              })
                .sort({ createdAt: -1 })
                .session(session);
              if (!bankEvent) {
                const orderCodeNum =
                  Number.isSafeInteger(updatedPayment.orderCode) && updatedPayment.orderCode > 0
                    ? updatedPayment.orderCode
                    : ORDER_CODE_BASE.TUITION + (Date.now() % 90000000) + 1;
                [bankEvent] = await BankTransferEvent.create(
                  [
                    {
                      provider: updatedPayment.provider === "PAYOS" ? "PAYOS" : "SANDBOX",
                      channelKey: updatedPayment.channelKey || "TUITION",
                      purpose: "TUITION",
                      orderCode: orderCodeNum,
                      providerReference:
                        updatedPayment.gatewayReference || `LATE-${updatedPayment._id}`,
                      paymentLinkId: updatedPayment.paymentLinkId || null,
                      amount: updatedPayment.amount,
                      currency: "VND",
                      eventStatus: "EXPIRED_PAYMENT",
                      dispatchStatus: "RECONCILIATION_REQUIRED",
                      linkedPaymentId: updatedPayment._id,
                      fingerprint: `late-webhook:${updatedPayment._id}`,
                      normalizedError: "Verified tuition received after cancellation",
                    },
                  ],
                  { session }
                );
              }
              let recon = await PaymentReconciliation.findOne({
                eventId: bankEvent._id,
              }).session(session);
              if (!recon) {
                [recon] = await PaymentReconciliation.create(
                  [
                    {
                      eventId: bankEvent._id,
                      purpose: "TUITION",
                      channelKey: updatedPayment.channelKey || "TUITION",
                      orderCode: bankEvent.orderCode,
                      paymentId: updatedPayment._id,
                      enrollmentId: currentEnrollment._id,
                      reason: "LATE_PAYMENT_REVIEW",
                      expectedAmount: updatedPayment.amount,
                      receivedAmount: updatedPayment.amount,
                      status: "NEEDS_REVIEW",
                      notes: [
                        {
                          note: "Thanh toán đến muộn sau khi lớp hoặc đăng ký đã hủy theo chính sách.",
                          createdAt: now,
                        },
                      ],
                    },
                  ],
                  { session }
                );
              }
              if (clsDoc) {
                await refunds.queueTuitionRefund(
                  {
                    enrollment: currentEnrollment,
                    cls: clsDoc,
                    payment: updatedPayment,
                    receipt: receiptTx,
                    amount: toNum(updatedPayment.amount),
                    reason: "LATE_PAYMENT_AFTER_CANCELLATION",
                    eventId: bankEvent._id,
                    reconciliationId: recon._id,
                    obligationId: refundTx._id,
                    now,
                  },
                  session
                );
              }
            }
          }

          result = {
            paymentStatus: "COMPLETED",
            enrollmentStatus: currentEnrollment ? currentEnrollment.enrollmentStatus : null,
            result: "LATE_PAYMENT_PENDING_REVIEW",
          };
        }
      }
    });
  } finally {
    session.endSession();
  }

  if (result.result === "PAYMENT_SUCCESS" && successfulPayerId) {
    await notify(
      successfulStudentId || successfulPayerId,
      "Thanh toán thành công",
      "Học phí đã được thanh toán, bạn đã được ghi danh vào lớp.",
      "ENROLLMENT_CONFIRMED"
    );
    if (successfulStudentId && String(successfulStudentId) !== String(successfulPayerId)) {
      await notify(successfulPayerId, "Thanh toán học phí thành công", "Học viên đã được ghi danh vào lớp.", "FAMILY_TUITION_RESULT",
        { targetId: affectedEnrollmentId });
    }
    await notifyTeacherOfEnrollment(affectedEnrollmentId);
  }
  if (result.result === "PAYMENT_FAILED" && failedPayerId) {
    await notify(
      failedPayerId,
      "Thanh toán chưa thành công",
      "Giao dịch học phí chưa thành công. Chỗ của bạn vẫn được giữ đến hết thời hạn, vui lòng thử thanh toán lại.",
      "PAYMENT_FAILED", { targetId: affectedEnrollmentId }
    );
  }

  return result;
};

// Tuition checkout is scoped to the enrolled student or a linked parent.
const getPaymentById = async (user, paymentId) => {
  if (!mongoose.isValidObjectId(paymentId)) throw PAYMENT_NOT_FOUND();

  const payment = await Payment.findById(paymentId).lean();
  if (payment) {
    let sharedCheckout = false;
    let hideStudentCheckout = false;
    if (payment.purpose !== "DONATION" && user.role !== "ADMIN") {
      if (user.role === "STUDENT") {
        const ownEnrollment = await Enrollment.exists({ _id: payment.enrollmentId, studentId: user.id });
        if (!ownEnrollment) throw PAYMENT_NOT_FOUND();
        hideStudentCheckout = payment.paymentStatus === "PENDING" && String(payment.payerUserId) === String(user.id) &&
          await studentCheckoutMode(user.id) !== "SELF";
      } else if (user.role === "PARENT") {
        await assertPermission("parent.payment", user.role);
        const enrollment = await Enrollment.findById(payment.enrollmentId).select("studentId").lean();
        if (!enrollment) throw PAYMENT_NOT_FOUND();
        try {
          await family.assertLinkedChild(user.id, enrollment.studentId);
          sharedCheckout = payment.paymentStatus === "PENDING" && String(payment.payerUserId) === String(enrollment.studentId);
        } catch (error) {
          if (error.statusCode !== 404 || String(payment.payerUserId) !== String(user.id)) throw error;
          return tuitionHistoryItem(payment, user.id);
        }
      } else {
        throw PAYMENT_NOT_FOUND();
      }
    } else if (user.role !== "ADMIN" && String(payment.payerUserId) !== String(user.id)) {
      throw PAYMENT_NOT_FOUND();
    }

    if (payment.purpose === "DONATION") {
      let currentPayment = payment;

      // Active polling sync with payOS when DONATION payment is PENDING
      if (
        currentPayment.paymentStatus === "PENDING" &&
        currentPayment.provider === "PAYOS" &&
        currentPayment.orderCode
      ) {
        const channelKey = currentPayment.channelKey || "DONATION";
        const isEnabled = payosService.isPayosEnabled(channelKey);
        if (isEnabled) {
          try {
            const info = await payosService.getPaymentLinkInfo(channelKey, currentPayment.orderCode);
            if (info && info.status === "PAID" && Array.isArray(info.transactions) && info.transactions.length > 0) {
              const payosWebhookService = require("./payosWebhookService");
              await payosWebhookService.settleVerifiedProviderQuery(channelKey, info, {
                paymentId: currentPayment._id,
              });
              const updatedP = await Payment.findById(paymentId).lean();
              if (updatedP) currentPayment = updatedP;
            }
          } catch (syncErr) {
            // Swallow query error to allow normal read path
          }
        }
      }

      const { providerMetadata: dMeta, ...safeDonation } = currentPayment;
      const donationExpiredAt = currentPayment.expiredAt || null;
      return {
        ...safeDonation,
        paymentId: currentPayment._id,
        purpose: "DONATION",
        channelKey: currentPayment.channelKey || "DONATION",
        provider: currentPayment.provider || "PAYOS",
        currency: currentPayment.currency || "VND",
        remainingSeconds: computeRemainingSeconds(donationExpiredAt),
      };
    }

    const enrollment = payment.enrollmentId
      ? await Enrollment.findById(payment.enrollmentId)
          .select("enrollmentStatus paymentSource holdExpiresAt classId tuitionAmount amountPaidViaScholarship")
          .lean()
      : null;

    let currentPayment = payment;
    let currentEnrollment = enrollment;

    // Active polling sync with payOS when payment is PENDING and enrollment is PENDING_PAYMENT
    if (
      currentPayment.paymentStatus === "PENDING" &&
      currentPayment.provider === "PAYOS" &&
      currentEnrollment &&
      currentEnrollment.enrollmentStatus === "PENDING_PAYMENT"
    ) {
      const channelKey = currentPayment.channelKey || "TUITION";
      const isEnabled = payosService.isPayosEnabled(channelKey);
      if (isEnabled && currentPayment.orderCode) {
        try {
          const info = await payosService.getPaymentLinkInfo(channelKey, currentPayment.orderCode);
          if (info && info.status === "PAID" && Array.isArray(info.transactions) && info.transactions.length > 0) {
            const payosWebhookService = require("./payosWebhookService");
            await payosWebhookService.settleVerifiedProviderQuery(channelKey, info, {
              paymentId: currentPayment._id,
            });
            const updatedP = await Payment.findById(paymentId).lean();
            if (updatedP) currentPayment = updatedP;
            const updatedE = await Enrollment.findById(currentPayment.enrollmentId)
              .select("enrollmentStatus paymentSource holdExpiresAt classId tuitionAmount amountPaidViaScholarship")
              .lean();
            if (updatedE) currentEnrollment = updatedE;
          }
        } catch (syncErr) {
          // Swallow query error to allow normal read path
        }
      }
    }

    const { providerMetadata, payerUserId, ...safePayment } = currentPayment;
    const privatePayment = hideStudentCheckout || (["PARENT", "STUDENT"].includes(user.role) && String(payerUserId) !== String(user.id) &&
      (!sharedCheckout || currentPayment.paymentStatus !== "PENDING"));
    const expiredAt = currentPayment.expiredAt || null;
    const holdExpiresAt = currentEnrollment ? currentEnrollment.holdExpiresAt : expiredAt;

    let reconciliation = null;
    if (mongoose.connection && mongoose.connection.readyState === 1) {
      reconciliation = await PaymentReconciliation.findOne({
        paymentId: currentPayment._id,
        status: { $ne: "RESOLVED" },
      })
        .sort({ createdAt: -1 })
        .select("reason status")
        .lean()
        .catch(() => null);
    }

    const tuitionAmountNum = currentEnrollment && currentEnrollment.tuitionAmount != null ? toNum(currentEnrollment.tuitionAmount) : null;
    const paymentAmountNum = currentPayment.amount != null ? toNum(currentPayment.amount) : 0;
    const scholarshipAmountNum =
      currentEnrollment && currentEnrollment.amountPaidViaScholarship != null && toNum(currentEnrollment.amountPaidViaScholarship) > 0
        ? toNum(currentEnrollment.amountPaidViaScholarship)
        : tuitionAmountNum != null && tuitionAmountNum > paymentAmountNum
        ? Math.max(0, tuitionAmountNum - paymentAmountNum)
        : 0;

    const isLateCompleted =
      currentPayment.paymentStatus === "COMPLETED" &&
      currentEnrollment &&
      !["CONFIRMED", "COMPLETED"].includes(currentEnrollment.enrollmentStatus);

    return {
      ...(privatePayment ? tuitionHistoryItem(currentPayment, user.id) : safePayment),
      ...(!privatePayment && (user.role !== "STUDENT" || String(payerUserId) === String(user.id)) ? { payerUserId } : {}),
      paymentId: currentPayment._id,
      purpose: currentPayment.purpose || "TUITION",
      channelKey: currentPayment.channelKey || "TUITION",
      provider: currentPayment.provider || "PAYOS",
      currency: currentPayment.currency || "VND",
      enrollmentStatus: currentEnrollment ? currentEnrollment.enrollmentStatus : null,
      paymentSource: currentEnrollment ? currentEnrollment.paymentSource : null,
      tuitionAmount: tuitionAmountNum != null ? tuitionAmountNum : paymentAmountNum,
      scholarshipAmount: scholarshipAmountNum,
      reconciliationRequired: Boolean(reconciliation) || isLateCompleted,
      reconciliationReason: reconciliation
        ? reconciliation.reason
        : isLateCompleted
        ? "LATE_PAYMENT_REVIEW"
        : null,
      reconciliationStatus: reconciliation ? reconciliation.status : isLateCompleted ? "OPEN" : null,
      holdExpiresAt,
      expiredAt: expiredAt || holdExpiresAt,
      remainingSeconds: computeRemainingSeconds(expiredAt || holdExpiresAt),
      classId: currentEnrollment ? currentEnrollment.classId : null,
    };
  }

  // Fallback sang SponsorContribution cho luồng DONATION (tránh duplicate record trong collection payments)
  if (mongoose.connection && mongoose.connection.readyState === 1) {
    let contribution = await SponsorContribution.findById(paymentId).lean();
    if (
      contribution &&
      (user.role === "ADMIN" ||
        (contribution.sponsorId && contribution.sponsorId.toString() === user.id.toString()) ||
        (contribution.contributorUserId && contribution.contributorUserId.toString() === user.id.toString()))
    ) {
      // Active polling sync with payOS when contribution is PENDING
      if (
        contribution.contributionStatus === "PENDING" &&
        (contribution.provider === "PAYOS" || contribution.channelKey === "DONATION") &&
        contribution.orderCode
      ) {
        const channelKey = contribution.channelKey || "DONATION";
        const isEnabled = payosService.isPayosEnabled(channelKey);
        if (isEnabled) {
          try {
            const info = await payosService.getPaymentLinkInfo(channelKey, contribution.orderCode);
            if (info && info.status === "PAID" && Array.isArray(info.transactions) && info.transactions.length > 0) {
              const payosWebhookService = require("./payosWebhookService");
              await payosWebhookService.settleVerifiedProviderQuery(channelKey, info, {
                contributionId: contribution._id,
              });
              const updatedC = await SponsorContribution.findById(paymentId).lean();
              if (updatedC) contribution = updatedC;
            }
          } catch (syncErr) {
            // Swallow query error to allow normal read path
          }
        }
      }

      const { providerMetadata, sponsorId, ...safeContrib } = contribution;
      const expiredAt = contribution.expiredAt || null;
      const [campaign, reconciliation] = await Promise.all([
        contribution.campaignId
          ? ScholarshipCampaign.findById(contribution.campaignId)
              .select("title status")
              .lean()
              .catch(() => null)
          : null,
        PaymentReconciliation.findOne({
          contributionId: contribution._id,
          status: { $ne: "RESOLVED" },
        })
          .sort({ createdAt: -1 })
          .select("reason status")
          .lean()
          .catch(() => null),
      ]);

      return {
        ...safeContrib,
        ...(user.role === "ADMIN" || !contribution.isAnonymous ? { sponsorId } : {}),
        paymentId: contribution._id,
        contributionId: contribution._id,
        purpose: "DONATION",
        channelKey: contribution.channelKey || "DONATION",
        provider: contribution.provider || "PAYOS",
        gateway: contribution.gateway || "SANDBOX",
        gatewayReference: contribution.paymentReference,
        paymentStatus: contribution.contributionStatus,
        contributionStatus: contribution.contributionStatus,
        campaignTitle: campaign ? campaign.title : null,
        campaignStatus: campaign ? campaign.status : null,
        isAnonymous: Boolean(contribution.isAnonymous),
        donorDisplayName: contribution.isAnonymous
          ? "Nhà tài trợ ẩn danh"
          : contribution.donorDisplayName || null,
        reconciliationRequired: Boolean(reconciliation),
        reconciliationReason: reconciliation ? reconciliation.reason : null,
        reconciliationStatus: reconciliation ? reconciliation.status : null,
        currency: contribution.currency || "VND",
        remainingSeconds: computeRemainingSeconds(expiredAt),
      };
    }
  }

  throw PAYMENT_NOT_FOUND();
};

const getPaymentHistory = async (studentId, enrollmentId) => {
  if (!mongoose.isValidObjectId(enrollmentId)) throw ENROLLMENT_NOT_FOUND();

  const enrollment = await Enrollment.findOne({ _id: enrollmentId, studentId });
  if (!enrollment) {
    throw ENROLLMENT_NOT_FOUND();
  }

  const payments = await Payment.find({ enrollmentId }).sort({ createdAt: -1 });
  return payments;
};

function tuitionHistoryItem(payment, viewerId) {
  const { _id, enrollmentId, amount, paymentStatus, purpose, currency, gateway, gatewayReference, paidAt, createdAt } = payment;
  const isOwnPayment = String(payment.payerUserId) === String(viewerId);
  return { _id, paymentId: _id, enrollmentId, amount, paymentStatus, purpose, currency, gateway, paidAt, createdAt,
    gatewayReference: isOwnPayment ? gatewayReference : null, isOwnPayment };
}

async function listOwnTuitionPayments(parentId, paging) {
  const refundedPayments = await RefundCase.distinct("sourcePaymentId", { purpose: "TUITION", recipientUserId: parentId });
  const filter = { payerUserId: parentId, purpose: { $ne: "DONATION" },
    $or: [{ paymentStatus: { $in: ["COMPLETED", "REFUNDED"] } }, { _id: { $in: refundedPayments } }] };
  const [payments, total] = await Promise.all([
    Payment.find(filter).sort({ createdAt: -1, _id: -1 }).skip(paging.skip).limit(paging.pageSize)
      .select("enrollmentId payerUserId amount paymentStatus purpose currency gateway gatewayReference paidAt createdAt").lean(),
    Payment.countDocuments(filter),
  ]);
  const cases = await RefundCase.find({ purpose: "TUITION", sourcePaymentId: { $in: payments.map(({ _id }) => _id) } })
    .select("sourcePaymentId caseNumber status").sort({ createdAt: -1 }).lean();
  const byPayment = new Map();
  for (const item of cases) {
    const key = String(item.sourcePaymentId);
    const list = byPayment.get(key) || [];
    list.push({ id: item._id, caseNumber: item.caseNumber, status: item.status });
    byPayment.set(key, list);
  }
  const items = payments.map((payment) => ({ ...tuitionHistoryItem(payment, parentId), refundCases: byPayment.get(String(payment._id)) || [] }));
  return paged(items, total, paging);
}

const listChildPayments = async (parentId, studentId, paging, now = new Date()) => {
  const link = await family.assertLinkedChild(parentId, studentId);
  const enrollments = await Enrollment.find({ studentId })
    .select("classId enrollmentStatus cancellationChoiceStatus transferOutToEnrollmentId tuitionAmount holdExpiresAt")
    .populate("classId", "className courseTitle").lean();
  const byEnrollment = new Map(enrollments.map((enrollment) => [String(enrollment._id), enrollment]));
  const label = (cls) => cls?.className || cls?.courseTitle || "Lớp học";
  const resolveTerminalEnrollment = (start) => {
    let curr = start;
    const seen = new Set();
    while (curr?.transferOutToEnrollmentId && !seen.has(String(curr._id))) {
      seen.add(String(curr._id));
      const next = byEnrollment.get(String(curr.transferOutToEnrollmentId));
      if (!next) break;
      curr = next;
    }
    return curr;
  };
  const filter = { purpose: { $ne: "DONATION" }, enrollmentId: { $in: enrollments.map(({ _id }) => _id) } };
  const [rows, total] = await Promise.all([
    Payment.find(filter).select("enrollmentId payerUserId amount paymentStatus gatewayReference gateway purpose paidAt createdAt")
      .sort({ createdAt: -1, _id: -1 }).skip(paging.skip).limit(paging.pageSize).lean(),
    Payment.countDocuments(filter),
  ]);
  const items = rows.map((payment) => {
    const enrollment = byEnrollment.get(String(payment.enrollmentId));
    const terminal = enrollment ? resolveTerminalEnrollment(enrollment) : null;
    const isTransferredChain = Boolean(terminal && enrollment && String(terminal._id) !== String(enrollment._id));
    return {
      ...tuitionHistoryItem(payment, parentId),
      className: label(enrollment?.classId),
      enrollmentStatus: enrollment?.enrollmentStatus,
      cancellationChoiceStatus: enrollment?.cancellationChoiceStatus || "NONE",
      ...(isTransferredChain
        ? {
            effectiveEnrollmentId: terminal._id,
            effectiveEnrollmentStatus: terminal.enrollmentStatus,
            transferredToClassName: label(terminal.classId),
          }
        : {}),
    };
  });
  const pending = enrollments.filter(({ enrollmentStatus, holdExpiresAt }) => enrollmentStatus === "PENDING_PAYMENT" && holdExpiresAt > now)
    .sort((a, b) => a.holdExpiresAt - b.holdExpiresAt);
  return {
    student: { id: studentId, fullName: link.studentId.studentProfile?.fullName || "" },
    holds: pending.map(({ _id, classId, holdExpiresAt }) => ({ id: _id, className: label(classId), holdExpiresAt })),
    ...paged(items, total, paging),
  };
};

const adminSyncProviderOrder = async (adminId, orderCodeInput) => {
  const orderCode = Number(orderCodeInput);
  if (!Number.isSafeInteger(orderCode) || orderCode <= 0) {
    throw new AppError("orderCode must be a positive integer", "VALIDATION_ERROR", 400);
  }

  const [contribution, payment] = await Promise.all([
    SponsorContribution.findOne({ orderCode }),
    Payment.findOne({ orderCode }),
  ]);

  const channelKey = contribution ? "DONATION" : (payment?.channelKey || "DONATION");
  const isEnabled = payosService.isPayosEnabled(channelKey);
  if (!isEnabled) {
    throw new AppError(`PayOS is not enabled for channel ${channelKey}`, "PAYMENT_PROVIDER_DISABLED", 503);
  }

  const info = await payosService.getPaymentLinkInfo(channelKey, orderCode);
  if (!info) {
    throw new AppError("Payment link info not found on PayOS", "PAYMENT_NOT_FOUND", 404);
  }

  const payosWebhookService = require("./payosWebhookService");
  const syncResult = await payosWebhookService.settleVerifiedProviderQuery(channelKey, info, {
    paymentId: payment?._id,
    contributionId: contribution?._id,
    adminId,
    allowReevaluation: true,
  });

  const [updatedContribution, updatedPayment] = await Promise.all([
    contribution ? SponsorContribution.findById(contribution._id).lean() : null,
    payment ? Payment.findById(payment._id).lean() : null,
  ]);

  return {
    orderCode,
    channelKey,
    payosStatus: info.status,
    syncResult,
    contribution: updatedContribution,
    payment: updatedPayment,
  };
};

module.exports = {
  allocateOrderCode,
  computeRemainingSeconds,
  formatPaymentIntentResponse,
  createTuitionPaymentIntent,
  createDonationPaymentIntent,
  createSandboxPayment,
  processWebhook,
  getPaymentHistory,
  tuitionHistoryItem,
  listOwnTuitionPayments,
  listChildPayments,
  getPaymentById,
  adminSyncProviderOrder,
};
