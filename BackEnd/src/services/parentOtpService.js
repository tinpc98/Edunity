const { randomBytes, randomInt, createHmac, timingSafeEqual, createHash } = require("node:crypto");
const { ParentOtp, ParentPhoneQuota } = require("../models/parentRegistrationModels");
const { getSecret } = require("../utils/secrets");
const pii = require("../utils/pii");
const { normalizeVietnameseMobile } = require("../utils/vietnameseMobile");
const { AppError } = require("../utils/errors");
const { validationError } = require("../utils/http");
const provider = require("./parentDeliveryProvider");

const intSetting = (name, fallback, min, max) => {
  const value = Number(process.env[name]);
  return Number.isInteger(value) && value >= min && value <= max ? value : fallback;
};
const token = () => randomBytes(32).toString("base64url");
const isToken = (value) => typeof value === "string" && /^[A-Za-z0-9_-]{43}$/.test(value);
const hash = (value) => createHash("sha256").update(value).digest("hex");
const phoneHash = (phone) => pii.blindIndex(`parent-phone:${phone}`);
const invalid = () => new AppError("Mã xác thực hoặc phiên xác nhận đã hết hạn hoặc không hợp lệ.", "PARENT_OTP_INVALID", 400);
const limited = (seconds) => {
  const error = new AppError("Vui lòng chờ trước khi yêu cầu gửi lại mã.", "PARENT_OTP_RATE_LIMITED", 429);
  error.details = { retryAfterSeconds: seconds };
  return error;
};

const normalize = (value) => {
  const phone = normalizeVietnameseMobile(value);
  if (!phone) throw validationError("Nhập số điện thoại di động Việt Nam hợp lệ.");
  return phone;
};
const masked = (last4) => last4 ? `•••• ••${last4}` : null;
const digest = (challengeId, purpose, phoneKey, context, code) =>
  createHmac("sha256", getSecret("PARENT_OTP_HMAC_SECRET")).update(JSON.stringify([challengeId, purpose, phoneKey, context, code])).digest("hex");

async function quota(prefix, subjects, limit, now = new Date(), session = null) {
  const hour = Math.floor(+now / 3_600_000);
  const _id = `${prefix}:${hash(JSON.stringify(subjects))}:${hour}`;
  const expiresAt = new Date((hour + 1) * 3_600_000);
  try {
    await ParentPhoneQuota.updateOne({ _id, count: { $lt: limit } },
      { $inc: { count: 1 }, $setOnInsert: { expiresAt } }, { upsert: true, session });
  } catch (error) {
    if (error.code === 11000 && !session) throw limited(Math.ceil((+expiresAt - +now) / 1000));
    throw error;
  }
}

async function request(phone, purpose, context = "", ip, { now = new Date(), delivery } = {}) {
  if (delivery !== "terminal") provider.assertAvailable();
  const phoneKey = phoneHash(phone);
  const slot = hash(JSON.stringify([purpose, phoneKey, context]));
  const resend = intSetting("PARENT_OTP_RESEND_SECONDS", 60, 30, 300);
  const ttl = intSetting("PARENT_OTP_TTL_SECONDS", 300, 120, 900);
  const cooldownAt = new Date(+now - resend * 1000);
  if (await ParentOtp.exists({ slot, sentAt: { $gt: cooldownAt } })) throw limited(resend);
  await quota("send-phone", [phoneKey], 8, now);
  await quota("send-purpose", [phoneKey, purpose], 5, now);
  await quota("send-ip", [ip || "local"], 25, now);
  const challengeId = token();
  const code = String(randomInt(0, 1_000_000)).padStart(6, "0");
  const expiresAt = new Date(+now + ttl * 1000);
  try {
    await ParentOtp.updateOne({ slot, $or: [{ sentAt: { $lte: cooldownAt } }, { sentAt: { $exists: false } }] }, {
      $set: { slot, challengeId, purpose, context, phoneHash: phoneKey, sentAt: now, expiresAt,
        purgeAt: new Date(+now + 86_400_000), status: "ISSUED", attempts: 0, digest: digest(challengeId, purpose, phoneKey, context, code) },
      $unset: { grantHash: "", grantExpiresAt: "" },
    }, { upsert: true });
  } catch (error) {
    if (error.code === 11000) throw limited(resend);
    throw error;
  }
  try {
    if (delivery === "terminal") provider.sendTerminalLoginCode(phone, code);
    else await provider.sendSms(phone, `Edunity: Ma xac thuc ${code}. Dung trong ${Math.ceil(ttl / 60)} phut. Khong chia se ma.`, purpose);
  } catch (error) {
    await ParentOtp.updateOne({ challengeId, status: "ISSUED" }, { $set: { status: "FAILED" }, $unset: { digest: "" } });
    throw error;
  }
  return { challengeId, expiresAt, resendAfterSeconds: resend,
    ...(delivery === "sandbox" && { demoCode: code }), ...(delivery === "terminal" && { delivery }) };
}

async function verify(phone, purpose, context, body, now = new Date()) {
  if (!isToken(body.challengeId) || typeof body.code !== "string" || !/^\d{6}$/.test(body.code)) throw invalid();
  const max = intSetting("PARENT_OTP_MAX_ATTEMPTS", 5, 3, 8);
  const phoneKey = phoneHash(phone);
  const filter = { challengeId: body.challengeId, phoneHash: phoneKey, purpose, context, status: "ISSUED",
    expiresAt: { $gt: now }, attempts: { $lt: max } };
  const current = await ParentOtp.findOne(filter).select("+digest").lean();
  if (!current?.digest) throw invalid();
  const candidate = digest(body.challengeId, purpose, phoneKey, context, body.code);
  if (!timingSafeEqual(Buffer.from(current.digest, "hex"), Buffer.from(candidate, "hex"))) {
    await ParentOtp.updateOne(filter, { $inc: { attempts: 1 } });
    throw invalid();
  }
  const proof = token();
  const result = await ParentOtp.updateOne(filter, { $set: { status: "VERIFIED", grantHash: hash(proof),
    grantExpiresAt: new Date(+now + 5 * 60_000) }, $unset: { digest: "" } });
  if (!result.modifiedCount) throw invalid();
  return proof;
}

async function issueProof(phoneKey, purpose, context, session) {
  const proof = token();
  const grantExpiresAt = new Date(Date.now() + 5 * 60_000);
  const challengeId = token();
  await ParentOtp.create([{ slot: challengeId, challengeId, purpose, phoneHash: phoneKey, context, status: "VERIFIED",
    grantHash: hash(proof), grantExpiresAt, purgeAt: grantExpiresAt }], { session });
  return proof;
}

async function consume(proof, purpose, context, session, phoneKey) {
  if (!isToken(proof)) throw invalid();
  const row = await ParentOtp.findOneAndUpdate({ grantHash: hash(proof), purpose, context, status: "VERIFIED",
    grantExpiresAt: { $gt: new Date() }, ...(phoneKey && { phoneHash: phoneKey }) },
  { $set: { status: "CONSUMED" }, $unset: { grantHash: "" } }, { session, returnDocument: "after" }).lean();
  if (!row) throw invalid();
  return row;
}

module.exports = { normalize, phoneHash, masked, token, isToken, hash, quota, request, verify, consume, issueProof, invalid };
