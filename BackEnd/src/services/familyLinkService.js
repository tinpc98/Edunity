const { createHmac, randomBytes, randomInt } = require("node:crypto");
const { connection, isObjectIdOrHexString } = require("mongoose");
const { AuditLog, Class, Enrollment, Session, SessionAttendance, User } = require("../models");
const FamilyInvite = require("../models/FamilyInvite");
const FamilyInviteAttempt = require("../models/FamilyInviteAttempt");
const FamilyLink = require("../models/FamilyLink");
const ScheduleRefundRequest = require("../models/ScheduleRefundRequest");
const { AppError, FORBIDDEN, NOT_FOUND, VALIDATION_ERROR } = require("../utils/errors");
const { getSecret } = require("../utils/jwt");
const { encrypt, decrypt, blindIndex } = require("../utils/pii");
const { getParentDisplayName } = require("../utils/userProfile");
const { notify } = require("./notificationService");
const { audit } = require("./auditService");
const refundVerification = require("./familyRefundVerificationService");
const { parseDateTimeInZone } = require("../utils/timezone");
const { validationError } = require("../utils/http");

const lifetime = 10 * 60_000;
const sevenDays = 7 * 24 * 60 * 60_000;
const legacyLink = { initiatedByRole: { $ne: "PARENT_CLAIM" } };
const v4Link = { initiatedByRole: "PARENT_CLAIM" };
const active = { status: "ACTIVE", isDeleted: { $ne: true } };
const linkMissing = () => NOT_FOUND("Không tìm thấy liên kết gia đình.");
const invalidInvite = () => new AppError("Mã liên kết không còn hiệu lực. Hãy kiểm tra hoặc xin mã hiện tại.", "FAMILY_INVITE_UNAVAILABLE", 404);
const linkConflict = (message) => new AppError(message, "FAMILY_LINK_CONFLICT", 409);
const noLongerPending = () => linkConflict("Yêu cầu liên kết không còn chờ xác nhận.");
const checkId = (id) => { if (!isObjectIdOrHexString(id)) throw linkMissing(); return id; };
const digest = (key, value) => createHmac("sha256", getSecret()).update(`edunity:family:${key}:${value}`).digest("hex");
const fixedDigest = (key, value) => blindIndex(`edunity:family:fixed:${key}:${value}`);
const safeProfile = (user, role) => user && ({ id: user._id, fullName: role === "PARENT"
  ? getParentDisplayName(user) || "Chưa cập nhật họ tên" : user.studentProfile?.fullName || "" });
const order = { createdAt: -1 };
const notice = (userId, title, content, type, id, session) => notify(userId, title, content, type,
  { dedupeKey: `${type}:${id}`, targetId: id, session, throwOnError: true });

function flow(now = new Date()) {
  const value = process.env.FAMILY_LINK_V4_ACTIVATED_AT?.trim();
  // An explicit date still supports a scheduled cutover and the legacy grace period.
  const activatedAt = value ? new Date(value) : new Date(0);
  if (!Number.isFinite(+activatedAt)) throw new Error("Invalid FAMILY_LINK_V4_ACTIVATED_AT");
  const v4 = now >= activatedAt;
  const legacyUntil = v4 ? new Date(+activatedAt + sevenDays) : null;
  return { v4, activatedAt, legacyUntil, legacyOpen: !v4 || now < legacyUntil,
    acceptingV4Requests: v4 && process.env.FAMILY_LINK_V4_PAUSED?.trim().toLowerCase() !== "true" };
}

function requireFlow(condition) {
  if (!condition) throw new AppError("Vui lòng mở mục Gia đình trên tài khoản học sinh để tạo mã mời theo luồng hiện tại.", "FAMILY_FLOW_MIGRATED", 409);
}

function requireV4Issuance(now) {
  const policy = flow(now);
  requireFlow(policy.v4);
  if (!policy.acceptingV4Requests) throw new AppError("Edunity đang tạm dừng cấp mã và nhận yêu cầu liên kết mới.", "FAMILY_FLOW_PAUSED", 409);
}

function availableInvite(filter, now) {
  return { ...filter, consumed: false, revokedAt: null, expiresAt: { $gt: now } };
}

function legacyInvite(now) {
  const policy = flow(now);
  requireFlow(policy.legacyOpen);
  return { initiatorRole: { $ne: "STUDENT" }, ...(policy.v4 && { createdAt: { $lt: policy.activatedAt } }) };
}

function pendingExpiry(link, policy, now) {
  if (link.status !== "PENDING") return link.closedReason;
  if (link.requestExpiresAt && link.requestExpiresAt <= now &&
    (!policy.legacyUntil || link.initiatedByRole === "PARENT_CLAIM" || link.requestExpiresAt <= policy.legacyUntil)) return "EXPIRED";
  if (link.initiatedByRole !== "PARENT_CLAIM" && !policy.legacyOpen) return "FLOW_MIGRATED";
  return null;
}

async function expireRequests(now = new Date(), filter = {}, session = null) {
  const policy = flow(now);
  const close = (condition, closedReason) => FamilyLink.updateMany({ ...filter, ...condition, status: "PENDING" }, {
    $set: { status: "CANCELLED", closedReason, respondedAt: now }, $inc: { revision: 1 },
  }, { session });
  if (!policy.legacyOpen) await close({ ...legacyLink, $or: [
    { requestExpiresAt: null }, { requestExpiresAt: { $gt: policy.legacyUntil } },
  ] }, "FLOW_MIGRATED");
  if (policy.v4) await close({ requestExpiresAt: { $lte: now } }, "EXPIRED");
}

async function assertParentCapacity(studentId, session) {
  if (await FamilyLink.countDocuments({ studentId, status: "LINKED" }).session(session) >= 2) {
    throw new AppError("Học sinh đã liên kết với tối đa 2 phụ huynh.", "FAMILY_PARENT_LIMIT_REACHED", 409);
  }
}

async function notifyLinkedParents(studentId, title, content, type, eventId, {
  session = null, targetId = studentId, excludeParentId = null, classId, sessionId,
} = {}) {
  try {
    const links = await FamilyLink.find({ studentId, status: "LINKED",
      ...(excludeParentId && { parentId: { $ne: excludeParentId } }) }).select("parentId")
      .populate({ path: "parentId", select: "_id", match: { role: "PARENT", ...active } }).session(session).lean();
    const parentIds = links.flatMap(({ parentId }) => parentId ? [parentId._id] : []);
    const optionalLearning = /^(ASSIGNMENT_|ASSESSMENT_|SESSION_EVALUATION_)/.test(type) ||
      ["SESSION_SUMMARY", "COURSE_COMMENT", "FINAL_SUMMARY_PUBLISHED", "PERIODIC_REVIEW_PUBLISHED"].includes(type);
    const muted = optionalLearning && parentIds.length
      ? await require("../models/parentRegistrationModels").ParentContact.distinct("parentUserId", {
        parentUserId: { $in: parentIds }, accountStatus: "ACCOUNT_ACTIVATED",
        $or: [{ "preferences.alerts": false }, { "preferences.inApp": false }],
      }).session(session) : [];
    const mutedIds = new Set(muted.map(String));
    for (const { parentId } of links) {
      if (parentId && !mutedIds.has(String(parentId._id))) await notify(parentId._id, title, content, type, {
        session, targetId, classId, sessionId, dedupeKey: `${type}:${studentId}:${eventId}`, throwOnError: Boolean(session),
      });
    }
  } catch (error) {
    if (session) throw error;
    console.error("Failed to notify linked parents:", error.message);
  }
}

async function issueInvite(owner, now) {
  const expiresAt = new Date(+now + lifetime);
  for (let attempt = 0; attempt < 5; attempt++) {
    const code = String(randomInt(1_000_000)).padStart(6, "0");
    const codeDigest = digest("code", code);
    if (await FamilyInvite.exists({ codeDigest, expiresAt: { $gt: now } })) continue;
    const token = randomBytes(24).toString("base64url");
    try {
      const fields = { ...owner, expiresAt, codeDigest, codeReservedUntilExpiry: true, tokenDigest: digest("token", token) };
      const invite = await FamilyInvite.create(fields);
      return { inviteId: invite._id, code, token, expiresAt };
    } catch (error) {
      if (error.code !== 11000) throw error;
    }
  }
  throw new AppError("Chưa thể tạo mã liên kết. Hãy thử lại.", "FAMILY_INVITE_CREATE_CONFLICT", 409);
}

async function createInvite(parentId, now = new Date()) {
  requireFlow(!flow(now).v4);
  const { code, token, expiresAt } = await issueInvite({ parentId }, now);
  return { code, token, expiresAt };
}

const fixedInvite = (studentId) => ({ studentId, initiatorRole: "STUDENT", fixedStudentCode: true, consumed: false, revokedAt: null });
const findFixedInvite = (studentId, session = null) => FamilyInvite.findOne(fixedInvite(studentId))
  .select("+credentialCipher").session(session).lean();
const presentFixedInvite = (invite) => ({ inviteId: invite._id, ...JSON.parse(decrypt(invite.credentialCipher)) });

async function saveStudentInvite(studentId, replaceId, now) {
  requireV4Issuance(now);
  for (let attempt = 0; attempt < 5; attempt++) {
    try {
      return await connection.transaction(async (session) => {
        if (!(await lockStudentRefunds(studentId, session)).matchedCount) throw linkMissing();
        const current = await findFixedInvite(studentId, session);
        if (!replaceId && current) return presentFixedInvite(current);
        if (replaceId && String(current?._id) !== replaceId) throw linkMissing();
        // Share the student lock with requests. Rotation and a claim of the old code have a single order.
        await FamilyInvite.updateMany({ studentId, initiatorRole: "STUDENT", consumed: false, revokedAt: null },
          { $set: { revokedAt: now, revokedBy: studentId }, $unset: { credentialCipher: "" } }, { session });
        const code = String(randomInt(10_000_000_000)).padStart(10, "0");
        const qrToken = randomBytes(24).toString("base64url");
        const [invite] = await FamilyInvite.create([{ ...fixedInvite(studentId), codeDigest: fixedDigest("code", code),
          codeReservedUntilExpiry: true, tokenDigest: fixedDigest("token", qrToken),
          credentialCipher: encrypt(JSON.stringify({ code, qrToken })) }], { session });
        return { inviteId: invite._id, code, qrToken };
      });
    } catch (error) {
      if (error.code !== 11000) throw error;
    }
  }
  throw new AppError("Chưa thể tạo mã liên kết. Hãy thử lại.", "FAMILY_INVITE_CREATE_CONFLICT", 409);
}

const createStudentInvite = (studentId, now = new Date()) => saveStudentInvite(studentId, null, now);
const rotateStudentInvite = (studentId, inviteId, now = new Date()) => saveStudentInvite(studentId, checkId(inviteId), now);

async function currentStudentInvite(studentId, now = new Date()) {
  requireFlow(flow(now).v4);
  const invite = await findFixedInvite(studentId);
  return { activeInvite: invite ? presentFixedInvite(invite) : null };
}

async function revokeStudentInvite(studentId, inviteId, now = new Date()) {
  requireFlow(flow(now).v4);
  const revoked = await FamilyInvite.updateOne(availableInvite({ _id: checkId(inviteId), studentId, initiatorRole: "STUDENT" }, now),
    { $set: { revokedAt: now, revokedBy: studentId } });
  if (!revoked.matchedCount) throw linkMissing();
  return { revoked: true };
}

async function inviteFilter(studentId, body, now) {
  const window = Math.floor(+now / lifetime);
  const query = { _id: `${studentId}:${window}` };
  const update = { $inc: { count: 1 }, $setOnInsert: { expiresAt: new Date((window + 1) * lifetime) } };
  let record;
  try {
    record = await FamilyInviteAttempt.findOneAndUpdate(query, update, { upsert: true, returnDocument: "after" }).lean();
  } catch (error) {
    if (error.code !== 11000) throw error;
    record = await FamilyInviteAttempt.findOneAndUpdate(query, update, { returnDocument: "after" }).lean();
  }
  if (record.count > 10) throw new AppError("Bạn đã thử quá nhiều mã. Hãy thử lại sau ít phút.", "FAMILY_INVITE_RATE_LIMIT", 429);
  const { code, token } = body;
  if (typeof code === "string" && token === undefined) {
    if (/^\d{10}$/.test(code)) return { codeDigest: fixedDigest("code", code) };
    if (/^\d{6}$/.test(code)) return { codeDigest: digest("code", code) };
  }
  if (typeof token === "string" && /^[\w-]{32}$/.test(token) && code === undefined) {
    return { tokenDigest: { $in: [fixedDigest("token", token), digest("token", token)] } };
  }
  throw invalidInvite();
}

async function previewInvite(studentId, body, now = new Date()) {
  const legacy = legacyInvite(now);
  const filter = await inviteFilter(studentId, body, now);
  const invite = await FamilyInvite.findOne(availableInvite({ ...filter, ...legacy }, now)).lean();
  if (!invite) throw invalidInvite();
  const parent = safeProfile(await User.findOne({ _id: invite.parentId, role: "PARENT", ...active })
    .select("parentProfile.fullName parentProfile.displayName").lean(), "PARENT");
  if (!parent) throw invalidInvite();
  return { parent, expiresAt: invite.expiresAt };
}

async function sendRequest(studentId, body, now = new Date()) {
  const legacy = legacyInvite(now);
  const filter = await inviteFilter(studentId, body, now);
  if (!isObjectIdOrHexString(body.parentId)) throw invalidInvite();
  try {
    return await connection.transaction(async (session) => {
      if (flow(now).v4) {
        await lockStudentRefunds(studentId, session);
        await assertParentCapacity(studentId, session);
      }
      const invite = await FamilyInvite.findOneAndUpdate(availableInvite({ ...filter, ...legacy, parentId: body.parentId }, now),
        { $set: { consumed: true } }, { session, returnDocument: "after" }).lean();
      if (!invite || !await User.exists({ _id: invite.parentId, role: "PARENT", ...active }).session(session)) throw invalidInvite();
      const [link] = await FamilyLink.create([{ studentId, parentId: invite.parentId, inviteId: invite._id }], { session });
      await notice(link.parentId, "Có yêu cầu liên kết với học sinh", "Mở yêu cầu để kiểm tra thông tin và xác nhận.", "FAMILY_LINK_REQUEST", link._id, session);
      return { id: link._id, status: link.status };
    });
  } catch (error) {
    if (error.code === 11000) throw linkConflict("Đã có yêu cầu hoặc liên kết với phụ huynh này.");
    throw error;
  }
}

const maskName = (value) => {
  const parts = value?.trim().split(/\s+/) || [];
  if (parts.length) parts.push(`${Array.from(parts.pop())[0] || ""}***`);
  return parts.join(" ") || "***";
};
const maskEmail = (value) => {
  const [name, domain] = (value || "").split("@");
  return name && domain ? `${Array.from(name)[0]}***@${Array.from(domain)[0]}***` : null;
};

const availableStudentInvite = (filter, now) => ({ ...filter, initiatorRole: "STUDENT", consumed: false, revokedAt: null,
  $or: [{ fixedStudentCode: true }, { expiresAt: { $gt: now } }],
});

async function previewStudentInvite(parentId, body, now = new Date()) {
  requireV4Issuance(now);
  const filter = await inviteFilter(parentId, body, now);
  const invite = await FamilyInvite.findOne(availableStudentInvite(filter, now)).select("studentId").lean();
  if (!invite || String(invite.studentId) === String(parentId)) throw invalidInvite();
  const student = await User.findOne({ _id: invite.studentId, role: "STUDENT", ...active }).select("studentProfile.fullName email").lean();
  if (!student) throw invalidInvite();
  return { studentPreview: { fullNameMasked: maskName(student.studentProfile?.fullName), emailMasked: maskEmail(student.email) } };
}

async function sendParentRequest(parentId, body, now = new Date()) {
  requireV4Issuance(now);
  const filter = availableStudentInvite(await inviteFilter(parentId, body, now), now);
  try {
    return await connection.transaction(async (session) => {
      const invite = await FamilyInvite.findOne(filter).select("studentId fixedStudentCode codeDigest").session(session).lean();
      if (!invite || String(invite.studentId) === String(parentId) ||
        !(await lockStudentRefunds(invite.studentId, session)).matchedCount) throw invalidInvite();
      const studentId = invite.studentId;
      await expireRequests(now, { studentId, parentId }, session);
      if (await FamilyLink.exists({ studentId, parentId, status: { $in: ["PENDING", "LINKED"] } }).session(session)) {
        throw linkConflict("Đã có yêu cầu hoặc liên kết giữa hai tài khoản.");
      }
      await assertParentCapacity(studentId, session);
      const requestExpiresAt = new Date(+now + sevenDays);
      let inviteId = invite._id;
      if (invite.fixedStudentCode) {
        // FamilyLink keeps a unique inviteId. Each request has its own consumed receipt pointing to the fixed code.
        const [receipt] = await FamilyInvite.create([{ studentId, initiatorRole: "STUDENT", sourceInviteId: invite._id,
          codeDigest: invite.codeDigest, tokenDigest: fixedDigest("claim", randomBytes(24).toString("base64url")),
          consumed: true, expiresAt: requestExpiresAt }], { session });
        inviteId = receipt._id;
      } else {
        const claimed = await FamilyInvite.updateOne({ _id: invite._id, ...filter }, { $set: { consumed: true } }, { session });
        if (!claimed.matchedCount) throw invalidInvite();
      }
      const [link] = await FamilyLink.create([{ ...v4Link, studentId, parentId, inviteId, requestExpiresAt }], { session });
      await notice(studentId, "Có yêu cầu liên kết gia đình", "Mở mục Gia đình để xem và xử lý yêu cầu.", "FAMILY_LINK_REQUEST", link._id, session);
      return { link: { id: link._id, status: link.status, requestExpiresAt } };
    });
  } catch (error) {
    if (error.code === 11000) throw linkConflict("Đã có yêu cầu hoặc liên kết giữa hai tài khoản.");
    throw error;
  }
}

const present = async (link, actor, policy = flow(), now = new Date()) => {
  const { stage, financialVerified } = link.status === "LINKED" && link.studentId && link.parentId ?
    await refundVerification.verificationSummary({ ...link, studentId: link.studentId._id, parentId: link.parentId._id }) :
    { stage: "NOT_SUBMITTED", financialVerified: false };
  const closedReason = pendingExpiry(link, policy, now);
  const privateStudent = actor?.role === "PARENT" && link.status !== "LINKED" && policy.v4;
  return { id: link._id, status: closedReason ? "CANCELLED" : link.status, verificationStage: stage,
    phoneRegistration: Boolean(link.phoneRegistrationLinkId),
    financialVerified, verifiedAt: financialVerified ? link.verifiedAt : null,
    createdAt: link.createdAt, respondedAt: link.respondedAt, closedReason,
    linkedAt: link.linkedAt || (link.status === "LINKED" ? link.respondedAt : undefined),
    requestExpiresAt: link.requestExpiresAt, initiatedByRole: link.initiatedByRole || "STUDENT_CLAIM",
    ...(privateStudent ? { studentPreview: { fullNameMasked: maskName(link.studentId?.studentProfile?.fullName) } }
      : { student: safeProfile(link.studentId, "STUDENT") }),
    ...(actor?.role !== "PARENT" || link.status === "LINKED" ? { parent: safeProfile(link.parentId, "PARENT") } : {}),
    ...(actor?.role === "STUDENT" && link.status === "PENDING" ? { parentEmailMasked: maskEmail(link.parentId?.email) } : {}),
    ...(actor?.role === "ADMIN" ? { unlinkedReason: link.unlinkedReason } : {}),
  };
};

const withProfiles = (query) => refundVerification.selectProof(query)
  .populate({ path: "studentId", select: "studentProfile.fullName", match: { role: "STUDENT", ...active } })
  .populate({ path: "parentId", select: "parentProfile.fullName parentProfile.displayName email", match: { role: "PARENT", ...active } });

async function list(actor, now = new Date()) {
  const policy = flow(now);
  const filter = actor.role === "PARENT" ? { parentId: actor.id,
    ...(!policy.v4 && { status: { $in: ["PENDING", "LINKED"] } }) } : { studentId: actor.id };
  const rows = await withProfiles(FamilyLink.find(filter).sort(order)).lean();
  return Promise.all(rows.filter((row) => policy.v4 || (row.studentId && row.parentId))
    .filter((row) => row.status !== "LINKED" || (row.studentId && row.parentId))
    .map((row) => present(row, actor, policy, now)));
}

async function pendingStudentRequests(studentId, now = new Date()) {
  if (!flow(now).v4) return [];
  const requests = await FamilyLink.find({ studentId, ...v4Link, status: "PENDING", requestExpiresAt: { $gt: now } })
    .sort({ createdAt: 1, _id: 1 }).select("parentId")
    .populate({ path: "parentId", select: "parentProfile.fullName parentProfile.displayName", match: { role: "PARENT", ...active } }).lean();
  return requests.filter(({ parentId }) => parentId).map(({ _id, parentId }) => ({ id: _id, parent: safeProfile(parentId, "PARENT") }));
}

async function respond(parentId, id, decision, now = new Date()) {
  return respondToRequest({ role: "PARENT", id: parentId }, id, decision, now);
}

async function respondToRequest(actor, id, decision, now = new Date()) {
  if (!["LINKED", "DECLINED"].includes(decision)) throw VALIDATION_ERROR("Chọn xác nhận hoặc từ chối liên kết.");
  const policy = flow(now);
  const studentResponds = actor.role === "STUDENT";
  if (studentResponds) requireFlow(policy.v4);
  return connection.transaction(async (session) => {
    const filter = { _id: checkId(id), ...(studentResponds ? { studentId: actor.id, ...v4Link } : { parentId: actor.id, ...legacyLink }) };
    const link = await FamilyLink.findOne(filter).session(session).lean();
    if (!link) throw linkMissing();
    if (link.status === decision) return { id: link._id, status: decision };
    if (pendingExpiry(link, policy, now) === "FLOW_MIGRATED") requireFlow(false);
    if (link.status !== "PENDING" || pendingExpiry(link, policy, now) ||
      !(await lockStudentRefunds(link.studentId, session)).matchedCount ||
      !await User.exists({ _id: link.parentId, role: "PARENT", ...active }).session(session)) {
      throw noLongerPending();
    }
    // A write to the student's existing family/refund revision serializes approvals across different requests.
    if (policy.v4 && decision === "LINKED") await assertParentCapacity(link.studentId, session);
    await FamilyLink.updateOne({ ...filter, status: "PENDING" }, {
      $set: { status: decision, respondedAt: now, ...(decision === "LINKED" && { linkedAt: now }) }, $inc: { revision: 1 },
    }, { session });
    const who = studentResponds ? "Học sinh" : "Phụ huynh";
    await notice(studentResponds ? link.parentId : link.studentId,
      `${who} đã ${decision === "LINKED" ? "xác nhận" : "từ chối"} liên kết`,
      "Mở mục Gia đình để xem trạng thái liên kết.", "FAMILY_LINK_RESPONSE", link._id, session);
    if (studentResponds && decision === "LINKED") await notice(link.studentId, "Đã liên kết với phụ huynh",
      "Mở mục Gia đình để xem phụ huynh đã liên kết.", "FAMILY_LINK_RESPONSE", link._id, session);
    return { id: link._id, status: decision };
  });
}

async function cancelParentRequest(parentId, id, now = new Date()) {
  const policy = flow(now);
  requireFlow(policy.v4);
  return connection.transaction(async (session) => {
    const filter = { _id: checkId(id), parentId, ...v4Link };
    const link = await FamilyLink.findOne(filter).session(session).lean();
    if (!link) throw linkMissing();
    if (link.status === "CANCELLED" && !link.closedReason) return { status: "CANCELLED" };
    if (link.status !== "PENDING" || pendingExpiry(link, policy, now)) throw noLongerPending();
    await FamilyLink.updateOne({ ...filter, status: "PENDING" }, {
      $set: { status: "CANCELLED", cancelledBy: parentId, respondedAt: now }, $inc: { revision: 1 },
    }, { session });
    await notice(link.studentId, "Phụ huynh đã hủy yêu cầu liên kết", "Mở mục Gia đình để xem trạng thái yêu cầu.", "FAMILY_LINK_CANCELLED", link._id, session);
    return { status: "CANCELLED" };
  });
}

function checkedReason(reason, required = false) {
  const value = typeof reason === "string" ? reason.trim() : "";
  if ((reason != null && typeof reason !== "string") || (required && !value) || value.length > 300) {
    throw VALIDATION_ERROR("Nhập lý do tối đa 300 ký tự.");
  }
  return value;
}

async function revokeLink(link, actor, reason, now, session) {
  await lockStudentRefunds(link.studentId, session);
  await FamilyLink.updateOne({ _id: link._id, status: "LINKED" }, {
    $set: { status: "REMOVED", cancelledBy: actor.id, unlinkedReason: reason || undefined,
      linkedAt: link.linkedAt || link.respondedAt, financialVerified: false, verifiedBy: null, verifiedAt: null, respondedAt: now },
    $unset: { "refundVerification.otp": "" }, $inc: { revision: 1 },
  }, { session });
  const { ParentPhoneLink } = require("../models/parentRegistrationModels");
  const phoneLinks = await ParentPhoneLink.find({ webLinkId: link._id, status: "ACTIVE" }).session(session).lean();
  for (const entry of phoneLinks) {
    await ParentPhoneLink.updateOne({ _id: entry._id, status: "ACTIVE" },
      { $set: { status: "REVOKED", revokedAt: now }, $inc: { revision: 1 } }, { session });
    if (entry.notificationConsentAt) {
      await require("./parentPhoneLinkService").enqueue(entry, "PARENT_LINK_REVOKED", entry.revision + 1, "SMS", session, now);
    }
  }
  for (const userId of [link.parentId, link.studentId]) {
    await notice(userId, "Liên kết gia đình đã được thu hồi", "Mở mục Gia đình để xem trạng thái liên kết.", "FAMILY_LINK_REMOVED", link._id, session);
  }
  return "REMOVED";
}

async function remove(actor, id, now = new Date(), reason) {
  const details = checkedReason(reason);
  const actorKey = actor.role === "PARENT" ? "parentId" : "studentId";
  return connection.transaction(async (session) => {
    const filter = { _id: checkId(id), [actorKey]: actor.id };
    const link = await FamilyLink.findOne(filter).session(session).lean();
    if (!link) throw linkMissing();
    if (["CANCELLED", "REMOVED"].includes(link.status)) return { status: link.status };
    if (link.status === "LINKED") {
      if (actor.role === "STUDENT" && link.phoneRegistrationLinkId) {
        throw FORBIDDEN("Gửi yêu cầu hỗ trợ để thay đổi liên kết phụ huynh đã xác nhận.");
      }
      const status = await revokeLink(link, actor, details, now, session);
      await audit({ action: "FAMILY_LINK_REMOVED", targetType: "FamilyLink", targetId: link._id,
        beforeState: { status: link.status }, afterState: { status, actorId: actor.id, actorRole: actor.role, reason: details } }, session);
      return { id: link._id, status };
    }
    if (link.status !== "PENDING" || actor.role !== "STUDENT" || link.initiatedByRole === "PARENT_CLAIM" ||
      pendingExpiry(link, flow(now), now)) throw noLongerPending();
    await FamilyLink.updateOne({ ...filter, status: "PENDING" }, {
      $set: { status: "CANCELLED", cancelledBy: actor.id, respondedAt: now }, $inc: { revision: 1 },
    }, { session });
    await notice(link.parentId, "Học sinh đã hủy yêu cầu liên kết", "Mở mục Gia đình để xem trạng thái yêu cầu.", "FAMILY_LINK_CANCELLED", link._id, session);
    return { id: link._id, status: "CANCELLED" };
  });
}

async function resolveDispute(adminId, id, body, now = new Date()) {
  const reason = checkedReason(body.reason, true);
  if (!["REVOKE_LINK", "RECORD_NOTE"].includes(body.action)) throw VALIDATION_ERROR("Chọn thao tác hỗ trợ hợp lệ.");
  return connection.transaction(async (session) => {
    const link = await FamilyLink.findById(checkId(id)).session(session).lean();
    if (!link) throw linkMissing();
    if (body.action === "REVOKE_LINK" && link.status !== "LINKED") throw linkConflict("Chỉ có thể thu hồi liên kết đang hoạt động.");
    const status = body.action === "REVOKE_LINK" ? await revokeLink(link, { id: adminId }, reason, now, session) : link.status;
    const auditLogId = await audit({ actorAdminId: adminId, action: "ADMIN_FAMILY_DISPUTE_RESOLVED", targetType: "FamilyLink", targetId: link._id,
      beforeState: { status: link.status }, afterState: { status, action: body.action, reason } }, session);
    if (body.action === "RECORD_NOTE") for (const userId of [link.parentId, link.studentId]) {
      await notify(userId, "Edunity đã cập nhật hồ sơ hỗ trợ gia đình", "Mở mục Gia đình để xem trạng thái liên kết.",
        "FAMILY_LINK_SUPPORT", { dedupeKey: `FAMILY_LINK_SUPPORT:${auditLogId}`, targetId: link._id, session, throwOnError: true });
    }
    return { link: { id: link._id, status }, auditLogId };
  });
}

async function findAuthority(studentId, session = null) {
  const authority = await refundVerification.selectProof(FamilyLink.findOne(refundVerification.authorityProofFilter({ studentId }))).session(session).lean();
  if (!authority) return null;
  const parent = await User.exists({ _id: authority.parentId, role: "PARENT", ...active }).session(session);
  const student = await User.exists({ _id: studentId, role: "STUDENT", ...active }).session(session);
  return parent && student && await refundVerification.authorityState(authority, session) ? authority : null;
}

async function lockAuthority(parentId, studentId, session, linkId) {
  const link = await refundVerification.selectProof(FamilyLink.findOneAndUpdate(refundVerification.authorityProofFilter({
    parentId, studentId, ...(linkId && { _id: linkId }),
  }), { $inc: { revision: 1 } }, { session, returnDocument: "after" })).lean();
  if (!link || !await User.exists({ _id: parentId, role: "PARENT", ...active }).session(session) ||
    !await User.exists({ _id: studentId, role: "STUDENT", ...active }).session(session)) {
    throw FORBIDDEN("Bạn chưa có quyền quyết định hoàn tiền cho học sinh này.");
  }
  if (!await refundVerification.authorityState(link, session)) {
    throw FORBIDDEN("Nguồn đối chiếu hoặc minh chứng đã thay đổi. Cần xác minh lại quyền hoàn tiền.");
  }
  return link;
}

const lockStudentRefunds = (studentId, session) => User.updateOne({ _id: studentId, role: "STUDENT", ...active },
  { $inc: { familyRefundRevision: 1 } }, { session });

async function adminList(paging, status = "LINKED") {
  if (!["ALL", "LINKED", "PENDING", "REMOVED", "CANCELLED", "DECLINED"].includes(status)) throw VALIDATION_ERROR("Trạng thái liên kết không hợp lệ.");
  const now = new Date();
  const policy = flow(now);
  const expired = [{ requestExpiresAt: { $lte: now } }];
  if (!policy.legacyOpen) expired.push(legacyLink);
  let filter = status === "ALL" ? {} : { status };
  if (status === "PENDING") filter = { status, $nor: expired };
  if (status === "CANCELLED") filter = { $or: [{ status }, { status: "PENDING", $or: expired }] };
  const [items, total] = await Promise.all([
    withProfiles(FamilyLink.find(filter).sort({ financialVerified: 1, "refundVerification.submission.submittedAt": -1, ...order })
      .skip(paging.skip).limit(paging.pageSize)).lean(),
    FamilyLink.countDocuments(filter),
  ]);
  return { items: await Promise.all(items.map((link) => present(link, { role: "ADMIN" }, policy, now))), total };
}

async function adminHistory(id, paging) {
  if (!await FamilyLink.exists({ _id: checkId(id) })) throw linkMissing();
  const filter = { targetType: "FamilyLink", targetId: id, action: { $in: ["FAMILY_LINK_REMOVED", "ADMIN_FAMILY_DISPUTE_RESOLVED"] } };
  const [items, total] = await Promise.all([
    AuditLog.find(filter).select("action actorAdminId afterState createdAt").sort(order).skip(paging.skip).limit(paging.pageSize).lean(),
    AuditLog.countDocuments(filter),
  ]);
  return { items, total };
}

async function verify(adminId, linkId, body, now = new Date()) {
  return refundVerification.legacyVerify(adminId, linkId, body, now);
}

async function assertLinkedChild(parentId, studentId, session = null) {
  const link = await withProfiles(FamilyLink.findOne({ parentId, studentId: checkId(studentId), status: "LINKED" }).session(session)).lean();
  if (!link?.studentId || !link?.parentId) throw linkMissing();
  return link;
}

async function childClasses(studentId, { learningDetails = false } = {}) {
  const enrollments = await Enrollment.find({ studentId, enrollmentStatus: { $in: ["CONFIRMED", "COMPLETED"] } })
    .select("classId enrollmentStatus scheduleVersion enrolledAt").lean();
  const byClass = new Map(enrollments.map((enrollment) => [String(enrollment.classId), enrollment]));
  const classes = await Class.find({
    _id: { $in: enrollments.map(({ classId }) => classId) },
    status: { $in: ["OPEN", "IN_PROGRESS", "COMPLETED"] }, isDeleted: { $ne: true }, isDemo: { $ne: true },
  }).select(learningDetails ? "className courseTitle status subjectId startDate endDate teacherName" : "className courseTitle status")
    .sort({ className: 1, _id: 1 }).lean();
  return classes.map((cls) => {
    const enrollment = byClass.get(String(cls._id));
    return { ...cls, enrollmentStatus: enrollment.enrollmentStatus, enrollmentScheduleVersion: enrollment.scheduleVersion ?? 0,
      enrolledAt: enrollment.enrolledAt };
  });
}

async function upcomingSessions(studentId, classes, now) {
  const activeClasses = new Map(classes.filter(({ enrollmentStatus, status }) => enrollmentStatus === "CONFIRMED" && status !== "COMPLETED")
    .map((cls) => [String(cls._id), cls]));
  if (!activeClasses.size) return [];
  const candidates = await Session.find({
    classId: { $in: [...activeClasses.keys()] }, startDatetime: { $gte: now }, endDatetime: { $gt: now },
    status: { $in: ["SCHEDULED", "WAITING", "IN_PROGRESS", "INTERRUPTED"] },
    lifecycleState: { $nin: ["RESCHEDULED", "COMPLETED", "AUTO_COMPLETED", "CANCELLED"] },
    roomState: { $nin: ["ENDED", "CANCELLED"] }, actualEndAt: null, isDemo: { $ne: true },
    "rescheduleMetadata.rescheduledToSessionId": null,
  }).select("classId title sessionNumber startDatetime endDatetime status scheduleVersion scheduleSource")
    .sort({ startDatetime: 1, sessionNumber: -1, _id: 1 }).lean();
  const makeupIds = candidates.filter(({ scheduleSource }) => scheduleSource === "MAKEUP").map(({ _id }) => _id);
  const leaveIds = makeupIds.length ? await ScheduleRefundRequest.distinct("effectiveSessionId", {
    studentId, status: "APPROVED", effectiveSessionId: { $in: makeupIds },
  }) : [];
  const leaves = new Set(leaveIds.map(String));
  const seenSlots = new Set();
  const seenNumbers = new Set();
  const sessions = [];
  for (const { scheduleVersion, scheduleSource, ...lesson } of candidates) {
    const cls = activeClasses.get(String(lesson.classId));
    if ((scheduleVersion > 0 && scheduleVersion !== cls.enrollmentScheduleVersion) || leaves.has(String(lesson._id))) continue;
    const slot = `${lesson.classId}:${+lesson.startDatetime}:${+lesson.endDatetime}`;
    const number = lesson.sessionNumber > 0 ? `${lesson.classId}:${lesson.sessionNumber}` : null;
    if (seenSlots.has(slot) || (number && seenNumbers.has(number))) continue;
    seenSlots.add(slot);
    if (number) seenNumbers.add(number);
    sessions.push({ ...lesson, className: cls.className, courseTitle: cls.courseTitle });
  }
  return sessions;
}

async function sessionsInRange(studentId, classes, range) {
  const classesById = new Map(classes.map((cls) => [String(cls._id), cls]));
  if (!classesById.size) return [];
  const from = range.from ? parseDateTimeInZone(range.from, "from", "Asia/Ho_Chi_Minh") : null;
  const to = range.to ? parseDateTimeInZone(range.to, "to", "Asia/Ho_Chi_Minh") : null;
  if (from && to && from > to) throw validationError("from must be before or equal to to");
  const startDatetime = { ...(from && { $gte: from }), ...(to && { $lte: to }) };
  const candidates = await Session.find({
    classId: { $in: [...classesById.keys()] },
    startDatetime,
    isDemo: { $ne: true },
    lifecycleState: { $nin: ["RESCHEDULED"] },
    "rescheduleMetadata.rescheduledToSessionId": null,
  }).select("classId title sessionNumber startDatetime endDatetime status scheduleVersion scheduleSource")
    .sort({ startDatetime: 1, sessionNumber: -1, _id: 1 }).lean();
  const makeupIds = candidates.filter(({ scheduleSource }) => scheduleSource === "MAKEUP").map(({ _id }) => _id);
  const leaveIds = makeupIds.length ? await ScheduleRefundRequest.distinct("effectiveSessionId", {
    studentId, status: "APPROVED", effectiveSessionId: { $in: makeupIds },
  }) : [];
  const leaves = new Set(leaveIds.map(String));
  const seenSlots = new Set();
  const seenNumbers = new Set();
  const sessions = [];
  for (const { scheduleVersion, ...lesson } of candidates) {
    const cls = classesById.get(String(lesson.classId));
    if (!cls || (cls.enrolledAt && lesson.startDatetime < cls.enrolledAt) ||
      (scheduleVersion > 0 && scheduleVersion !== cls.enrollmentScheduleVersion) || leaves.has(String(lesson._id))) continue;
    const slot = `${lesson.classId}:${+lesson.startDatetime}:${+lesson.endDatetime}`;
    const number = lesson.sessionNumber > 0 ? `${lesson.classId}:${lesson.sessionNumber}` : null;
    if (seenSlots.has(slot) || (number && seenNumbers.has(number))) continue;
    seenSlots.add(slot);
    if (number) seenNumbers.add(number);
    sessions.push({ ...lesson, className: cls.className, courseTitle: cls.courseTitle });
  }
  return sessions;
}

async function child(parentId, studentId, now = new Date()) {
  const link = await assertLinkedChild(parentId, studentId);
  const classes = await childClasses(studentId);
  const sessions = await upcomingSessions(studentId, classes, now);
  return {
    link: await present(link), classes: classes.map(({ enrollmentScheduleVersion, enrolledAt, ...cls }) => cls), sessions: sessions.slice(0, 3),
  };
}

async function childProgress(parentId, studentId, now = new Date()) {
  const link = await assertLinkedChild(parentId, studentId);
  const classes = await childClasses(studentId);
  const [upcoming, completed] = await Promise.all([
    upcomingSessions(studentId, classes, now),
    classes.length ? Session.aggregate([
      { $match: { status: "COMPLETED", isDemo: { $ne: true }, "rescheduleMetadata.rescheduledToSessionId": null,
        $or: classes.map(({ _id, enrolledAt }) => ({ classId: _id, ...(enrolledAt && { startDatetime: { $gte: enrolledAt } }) })) } },
      { $lookup: { from: SessionAttendance.collection.name, localField: "_id", foreignField: "sessionId",
        pipeline: [
          { $match: { studentId: link.studentId._id, finalizedAt: { $type: "date" } } },
          { $project: { _id: 0, attendanceStatus: 1 } },
        ], as: "attendance" } },
      { $group: { _id: { classId: "$classId", status: { $arrayElemAt: ["$attendance.attendanceStatus", 0] } }, count: { $sum: 1 } } },
    ]) : [],
  ]);
  const progress = new Map(classes.map(({ _id, className, courseTitle, status, enrollmentStatus }) => [String(_id), {
    _id, className, courseTitle, status, enrollmentStatus, completed: 0, upcoming: 0,
    attendance: { PRESENT: 0, LATE: 0, ABSENT: 0, EXCUSED: 0, NOT_EVALUATED: 0 },
  }]));
  for (const { classId } of upcoming) progress.get(String(classId)).upcoming++;
  for (const { _id, count } of completed) {
    const row = progress.get(String(_id.classId));
    row.completed += count;
    row.attendance[_id.status || "NOT_EVALUATED"] += count;
  }
  return { student: safeProfile(link.studentId, "STUDENT"), classes: [...progress.values()] };
}

async function childSchedule(parentId, studentId, paging, now = new Date(), range = {}) {
  const link = await assertLinkedChild(parentId, studentId);
  const classes = await childClasses(studentId);
  const sessions = range.from || range.to
    ? await sessionsInRange(studentId, classes, range)
    : await upcomingSessions(studentId, classes, now);
  return { student: safeProfile(link.studentId, "STUDENT"), ...pageChildItems(sessions, paging) };
}

function pageChildItems(items, { page, pageSize }) {
  const effectivePage = Math.min(page, Math.max(1, Math.ceil(items.length / pageSize)));
  const offset = (effectivePage - 1) * pageSize;
  return { page: effectivePage, items: items.slice(offset, offset + pageSize), total: items.length };
}

module.exports = { createInvite, previewInvite, sendRequest, list, respond, remove, revokeLink, child, childSchedule, childProgress, childClasses, upcomingSessions, assertLinkedChild, adminList, verify,
  findAuthority, lockAuthority, lockStudentRefunds, notice, notifyLinkedParents, pageChildItems, flow, expireRequests,
  createStudentInvite, currentStudentInvite, rotateStudentInvite, revokeStudentInvite, previewStudentInvite, sendParentRequest, pendingStudentRequests,
  cancelParentRequest, respondToRequest, adminHistory, resolveDispute };
