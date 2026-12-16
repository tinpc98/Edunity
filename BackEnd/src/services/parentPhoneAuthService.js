const { connection } = require("mongoose");
const { User, RefreshToken } = require("../models");
const { ParentContact, ParentPhoneLink } = require("../models/parentRegistrationModels");
const { AppError, FORBIDDEN } = require("../utils/errors");
const { validationError } = require("../utils/http");
const { hashPasswordAsync, verifyPasswordAsync, burnPasswordCheck, MIN_PASSWORD_LENGTH, MAX_PASSWORD_LENGTH } = require("../utils/password");
const pii = require("../utils/pii");
const { legacyPhonePaths } = require("../utils/vietnameseMobile");
const links = require("./parentPhoneLinkService");
const otp = require("./parentOtpService");
const delivery = require("./parentDeliveryProvider");
const auth = require("./authTokenService");

const LOGIN = "PARENT_LOGIN";
const FIRST_PASSWORD = "PARENT_FIRST_PASSWORD";
const RESET = "PARENT_PASSWORD_RESET";
const PHONE = "PARENT_PHONE_CHANGE";
const CURRENT_PHONE = "PARENT_PHONE_CHANGE_CURRENT";
const badLogin = () => new AppError("Số điện thoại hoặc mật khẩu không hợp lệ.", "PARENT_CREDENTIALS_INVALID", 401);
const numberConflict = () => new AppError("Số điện thoại cần được Edunity kiểm tra trước khi dùng với tài khoản này.",
  "PARENT_PHONE_CONFLICT", 409);
const validatePassword = (password) => {
  if (typeof password !== "string" || password.length < MIN_PASSWORD_LENGTH || password.length > MAX_PASSWORD_LENGTH) {
    throw validationError(`Mật khẩu phải có từ ${MIN_PASSWORD_LENGTH} đến ${MAX_PASSWORD_LENGTH} ký tự.`);
  }
};

function phoneByHash(phoneHash, session = null) {
  return ParentContact.findOne({ phoneHash }).select("+phoneHash +phoneCipher").session(session).lean();
}

async function ensureUnclaimedLegacyPhone(phone, session, userId = null) {
  const digits = phone.slice(3).split("").join("[ .()-]*");
  const pattern = new RegExp(`^\\s*(?:0|\\+?84)[ .()-]*${digits}\\s*$`);
  const filter = { isDeleted: { $ne: true }, $or: legacyPhonePaths.map((field) => ({ [field]: pattern })) };
  if (userId) filter._id = { $ne: userId };
  if (await User.collection.findOne(filter, { projection: { _id: 1 }, session })) throw numberConflict();
}

async function userOf(contact, session = null) {
  if (!contact?.parentUserId || contact.accountStatus !== "ACCOUNT_ACTIVATED") return null;
  return User.findOne({ _id: contact.parentUserId, role: "PARENT", phoneContactId: contact._id }).session(session);
}

function loginContext(localRequest) {
  if (process.env.PARENT_LOGIN_OTP_MODE === "terminal") {
    if (!localRequest) throw FORBIDDEN("OTP qua terminal chỉ khả dụng trên localhost.");
    if (!delivery.usesLocalTerminal()) {
      throw new AppError("Hãy chạy backend development trong cửa sổ terminal để nhận mã.", "PARENT_OTP_TERMINAL_UNAVAILABLE", 503);
    }
    return "terminal";
  }
  if (process.env.PARENT_LOGIN_OTP_MODE !== "sandbox") return "";
  if (!localRequest || !delivery.usesLocalDevelopmentInbox()) throw FORBIDDEN("OTP sandbox chỉ khả dụng trên môi trường demo cục bộ.");
  return "sandbox";
}

const requestLogin = (body, ip, localRequest) => {
  const context = loginContext(localRequest);
  return otp.request(otp.normalize(body.phone), LOGIN, context, ip, { delivery: context });
};
const requestReset = (body, ip) => otp.request(otp.normalize(body.phone), RESET, "", ip);

async function verifyLogin(body, localRequest) {
  const context = loginContext(localRequest);
  const phone = otp.normalize(body.phone);
  const proof = await otp.verify(phone, LOGIN, context, body);
  return connection.transaction(async (session) => {
    const { phoneHash } = await otp.consume(proof, LOGIN, context, session, otp.phoneHash(phone));
    let contact = await phoneByHash(phoneHash, session);
    if (context === "terminal" && !contact) {
      throw new AppError("Số điện thoại này chưa được khai báo trong hồ sơ phụ huynh.", "PARENT_PHONE_NOT_REGISTERED", 404);
    }
    let user;
    if (contact?.accountStatus === "SUSPENDED") throw FORBIDDEN("Tài khoản đang tạm khóa.");
    if (contact?.parentUserId) {
      user = await userOf(contact, session);
      auth.assertAccountUsable(user);
    } else {
      await ensureUnclaimedLegacyPhone(phone, session);
      if ((await User.collection.indexes()).some((index) => index.unique && index.key.email === 1 &&
          !index.partialFilterExpression && !index.sparse && Object.keys(index.key).length === 1)) {
        throw new AppError("Đăng nhập bằng số điện thoại đang được Edunity chuẩn bị.", "PARENT_EMAIL_INDEX_MIGRATION_REQUIRED", 503);
      }
      if (!contact) contact = await links.findContact(phone, session);
      [user] = await User.create([{ role: "PARENT", phoneContactId: contact._id, status: "ACTIVE",
        parentProfile: { displayName: "Phụ huynh" } }], { session });
      await ParentContact.updateOne({ _id: contact._id, parentUserId: null },
        { $set: { parentUserId: user._id, accountStatus: "ACCOUNT_ACTIVATED", phoneVerifiedAt: new Date() } }, { session });
      contact = { ...contact, parentUserId: user._id, accountStatus: "ACCOUNT_ACTIVATED" };
    }
    const accepted = await ParentPhoneLink.find({ contactId: contact._id, status: "ACTIVE", webLinkId: null }).session(session);
    for (const row of accepted) {
      try { await links.materialize(row, contact, session); }
      catch (error) { if (error.code !== "PARENT_LINK_CONFLICT" && ![403, 404].includes(error.statusCode || error.status)) throw error; }
    }
    const setupProof = user.passwordHash ? null : await otp.issueProof(phoneHash, FIRST_PASSWORD, String(user._id), session);
    return { user, setupProof };
  });
}

async function login(body) {
  const phone = otp.normalize(body.phone);
  if (typeof body.password !== "string" || body.password.length > MAX_PASSWORD_LENGTH) throw badLogin();
  const phoneKey = otp.phoneHash(phone);
  await otp.quota("password-login-phone", [phoneKey], 30);
  const contact = await phoneByHash(phoneKey);
  const user = await userOf(contact);
  const valid = user?.passwordHash ? await verifyPasswordAsync(body.password, user.passwordHash) : await burnPasswordCheck(body.password);
  if (!valid) throw badLogin();
  auth.assertAccountUsable(user);
  return user;
}

async function setupPassword(userId, body) {
  validatePassword(body.password);
  const passwordHash = await hashPasswordAsync(body.password);
  return connection.transaction(async (session) => {
    const contact = await links.parentContact(userId, session);
    if (!contact) throw otp.invalid();
    await otp.consume(body.proof, FIRST_PASSWORD, userId, session, contact.phoneHash);
    const result = await User.updateOne({ _id: userId, phoneContactId: contact._id, role: "PARENT", passwordHash: null, ...links.active },
      { $set: { passwordHash } }, { session });
    if (!result.modifiedCount) throw new AppError("Tài khoản đã có mật khẩu.", "PARENT_PASSWORD_ALREADY_SET", 409);
    return { changed: true };
  });
}

async function verifyReset(body) {
  const phone = otp.normalize(body.phone);
  const proof = await otp.verify(phone, RESET, "", body);
  const contact = await phoneByHash(otp.phoneHash(phone));
  const user = await userOf(contact);
  if (!user || user.status !== "ACTIVE" || user.isDeleted) throw otp.invalid();
  return { proof };
}

async function revokeSessions(userId, session) {
  await RefreshToken.updateMany({ userId, revokedAt: null }, { $set: { revokedAt: new Date() } }, { session });
}

async function resetPassword(body) {
  validatePassword(body.password);
  const passwordHash = await hashPasswordAsync(body.password);
  return connection.transaction(async (session) => {
    const { phoneHash } = await otp.consume(body.proof, RESET, "", session);
    const contact = await phoneByHash(phoneHash, session);
    const user = await userOf(contact, session);
    auth.assertAccountUsable(user);
    await User.updateOne({ _id: user._id, ...links.active }, { $set: { passwordHash, mustChangePassword: false },
      $unset: { passwordResetHash: "", passwordResetExpiresAt: "" }, $inc: { tokenVersion: 1 } }, { session });
    await revokeSessions(user._id, session);
    return { changed: true };
  });
}

async function requestPhoneNumber(userId, body, ip, current = false) {
  if (!current) return otp.request(otp.normalize(body.phone), PHONE, userId, ip);
  const contact = await links.parentContact(userId);
  if (!contact) throw otp.invalid();
  return otp.request(pii.decrypt(contact.phoneCipher), CURRENT_PHONE, userId, ip);
}

async function verifyPhoneNumber(userId, body, current = false) {
  if (!current) return { proof: await otp.verify(otp.normalize(body.phone), PHONE, userId, body) };
  const contact = await links.parentContact(userId);
  if (!contact) throw otp.invalid();
  return { proof: await otp.verify(pii.decrypt(contact.phoneCipher), CURRENT_PHONE, userId, body) };
}

async function changePhone(userId, body) {
  const phone = otp.normalize(body.phone);
  const key = otp.phoneHash(phone);
  return connection.transaction(async (session) => {
    const user = await User.findOne({ _id: userId, role: "PARENT", ...links.active }).session(session);
    auth.assertAccountUsable(user);
    const current = await links.parentContact(userId, session);
    if (user.passwordHash) {
      if (typeof body.password !== "string" || body.password.length > MAX_PASSWORD_LENGTH ||
          !await verifyPasswordAsync(body.password, user.passwordHash)) throw badLogin();
    } else {
      if (!current) throw otp.invalid();
      await otp.consume(body.currentProof, CURRENT_PHONE, userId, session, current.phoneHash);
    }
    await otp.consume(body.proof, PHONE, userId, session, key);
    await ensureUnclaimedLegacyPhone(phone, session, user._id);
    const candidate = await phoneByHash(key, session);
    if (candidate?.accountStatus === "SUSPENDED" || (candidate?.parentUserId && String(candidate.parentUserId) !== userId) ||
        (current && candidate && String(candidate._id) !== String(current._id))) throw numberConflict();
    const contact = current || candidate || await links.findContact(phone, session);
    const changedContact = await ParentContact.updateOne({ _id: contact._id, accountStatus: { $ne: "SUSPENDED" } }, { $set: {
      phoneHash: key, phoneCipher: pii.encrypt(phone), phoneLast4: phone.slice(-4), phoneVerifiedAt: new Date(),
      parentUserId: user._id, accountStatus: "ACCOUNT_ACTIVATED", ...(current && { "preferences.sms": false }),
    } }, { session });
    if (!changedContact.matchedCount) throw numberConflict();
    await User.updateOne({ _id: user._id, ...links.active }, { $set: { phoneContactId: contact._id }, $inc: { tokenVersion: 1 } }, { session });
    if (current) {
      await ParentPhoneLink.updateMany({ contactId: current._id, status: "PENDING_VERIFICATION" }, {
        $set: { status: "REVOKED", revokedAt: new Date() }, $unset: { nonce: "", tokenHash: "" }, $inc: { revision: 1 },
      }, { session });
      await ParentPhoneLink.updateMany({ contactId: current._id, status: "ACTIVE" },
        { $unset: { notificationConsentAt: "" } }, { session });
    }
    // A legacy user adds the number after authenticating both the existing account and the new number.
    if (!current) {
      const accepted = await ParentPhoneLink.find({ contactId: contact._id, status: "ACTIVE", webLinkId: null }).session(session);
      for (const row of accepted) await links.materialize(row, { parentUserId: user._id }, session);
    }
    await revokeSessions(user._id, session);
    return { changed: true, phoneMasked: otp.masked(phone.slice(-4)) };
  });
}

module.exports = { requestLogin, verifyLogin, login, setupPassword, requestReset, verifyReset, resetPassword, requestPhoneNumber,
  verifyPhoneNumber, changePhone, ensureUnclaimedLegacyPhone };
