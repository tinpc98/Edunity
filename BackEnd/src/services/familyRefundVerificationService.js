const crypto = require("node:crypto");
const { connection, isObjectIdOrHexString } = require("mongoose");
const { FamilyLink, User, ScholarshipApplication, VerificationReport, VerificationReportRevision } = require("../models");
const storage = require("./storageService");
const sms = require("./smsService");
const permissions = require("./rolePermissionService");
const pii = require("../utils/pii");
const { parentName } = require("../utils/parentName");
const { AppError, FORBIDDEN, NOT_FOUND, VALIDATION_ERROR } = require("../utils/errors");
const { getSecret } = require("../utils/jwt");
const { audit } = require("./auditService");
const { notify } = require("./notificationService");

const PURPOSE = "FAMILY_REFUND_AUTHORITY";
const OTP_LIFETIME_MS = 5 * 60_000;
const OTP_RESEND_MS = 60_000;
const OTP_WINDOW_MS = 60 * 60_000;
const OTP_MAX_SENDS = 5;
const OTP_MAX_ATTEMPTS = 5;
const relationships = new Set(["FATHER", "MOTHER", "GRANDPARENT", "GRANDFATHER", "GRANDMOTHER", "SIBLING", "LEGAL_GUARDIAN", "OTHER"]);
const active = { status: "ACTIVE", isDeleted: { $ne: true } };
const secrets = "+refundVerification.declaration.phoneCipher +refundVerification.declaration.phoneHash +refundVerification.otp.challengeHash +refundVerification.otp.verifiedPhoneHash";
const invalidLink = () => NOT_FOUND("Không tìm thấy hồ sơ phụ huynh – học sinh.");
const conflict = () => new AppError("Hồ sơ hoặc nguồn đối chiếu đã thay đổi. Hãy tải lại hồ sơ.", "FAMILY_REFUND_VERIFICATION_CONFLICT", 409);
const checkId = (id) => {
  if (!isObjectIdOrHexString(id)) throw invalidLink();
  return id;
};
const normalizePhone = (value) => {
  if (typeof value !== "string" || !/^\+?[0-9 .()-]+$/.test(value.trim())) return null;
  const digits = value.replace(/\D/g, "");
  if (/^0[35789]\d{8}$/.test(digits)) return "+84" + digits.slice(1);
  return /^84[35789]\d{8}$/.test(digits) ? "+" + digits : null;
};
const maskPhone = (last4) => last4 ? "•••• •••• " + last4 : null;
const digest = (...parts) => crypto.createHmac("sha256", getSecret()).update(JSON.stringify(parts)).digest("hex");
const linkFilter = (link) => ({ _id: link._id, status: "LINKED", revision: link.revision });
const person = (user, key) => ({ id: user._id, fullName: key === "parentProfile" ?
  parentName(user[key]?.fullName) : user[key]?.fullName?.trim() || null });

async function getLink(filter, session = null) {
  const link = await FamilyLink.findOne({ ...filter, status: "LINKED" }).select(secrets).session(session).lean();
  if (!link) throw invalidLink();
  const parent = await User.findOne({ _id: link.parentId, role: "PARENT", ...active }).select("parentProfile.fullName").session(session).lean();
  const student = await User.findOne({ _id: link.studentId, role: "STUDENT", ...active }).select("studentProfile.fullName").session(session).lean();
  if (!parent || !student) throw invalidLink();
  return { link, parent: person(parent, "parentProfile"), student: person(student, "studentProfile") };
}

const parentLink = (parentId, studentId, session) => getLink({ parentId, studentId: checkId(studentId) }, session);
const adminLink = (linkId, session) => getLink({ _id: checkId(linkId) }, session);

async function studentSource(studentId, session = null) {
  const applications = await ScholarshipApplication.find({ studentId }).select("applicationCode status dossierVerification.status").session(session).lean();
  if (!applications.length) return {};
  const report = await VerificationReport.findOne({
    applicationId: { $in: applications.map(({ _id }) => _id) },
    adminAcceptedRevisionId: { $type: "objectId" }, adminAcceptedAt: { $type: "date" }, isDeleted: { $ne: true },
  }).sort({ adminAcceptedAt: -1, _id: -1 }).select(
    "applicationId adminAcceptedRevisionId adminAcceptedAt adminAcceptedConclusion handoverStatus verificationStatus"
  ).session(session).lean();
  if (!report) return {};
  const application = applications.find(({ _id }) => _id.equals(report.applicationId));
  const label = "Hồ sơ xác minh học sinh · Người giám hộ" + (application?.applicationCode ? " · " + application.applicationCode : "");
  const revision = application?.status !== "WITHDRAWN" && application?.dossierVerification?.status === "VERIFIED" &&
    report.handoverStatus === "ADMIN_ACCEPTED" && report.verificationStatus === "MANAGER_APPROVED" &&
    ["ELIGIBLE", "INELIGIBLE"].includes(report.adminAcceptedConclusion) &&
    await VerificationReportRevision.findOne({ _id: report.adminAcceptedRevisionId, reportId: report._id,
      applicationId: report.applicationId, status: "APPROVED", isDeleted: { $ne: true } })
      .select("verifiedGuardian.fullName verifiedGuardian.phone verifiedGuardian.relationship").session(session).lean();
  if (!revision) return { label: label + " · Chưa có bản đối chiếu còn hiệu lực" };
  const guardian = revision.verifiedGuardian;
  const name = parentName(guardian?.fullName);
  const relation = relationships.has(guardian?.relationship) ? guardian.relationship : null;
  const phone = normalizePhone(guardian?.phone);
  const phoneHash = phone && pii.blindIndex(phone);
  return { label, approvedAt: report.adminAcceptedAt, revisionId: revision._id, name, relation, phone, phoneHash,
    key: digest(revision._id, report.adminAcceptedAt, name, relation, phoneHash) };
}

const usesSandbox = (link) => sms.workspaceSandboxEnabled() && link.otpSandboxEnabled && !link.financialVerified &&
  (link.refundVerification?.submission?.kind !== "VERIFIED" || link.refundVerification.submission.sandbox);

async function verificationSource(link, session = null) {
  const source = await studentSource(link.studentId, session);
  if (!usesSandbox(link)) return source;
  const { phoneHash, phoneLast4 } = link.refundVerification?.declaration || {};
  return { ...source, sandbox: true, sandboxPhoneHash: phoneHash, sandboxPhoneLast4: phoneLast4,
    key: phoneHash ? digest("FAMILY_OTP_SANDBOX", link._id, phoneHash) : null };
}

const otpPhoneHash = (source) => source.sandbox ? source.sandboxPhoneHash : source.phoneHash;
const otpPhoneMasked = (source) => maskPhone(source.sandbox ? source.sandboxPhoneLast4 : source.phone?.slice(-4));

function compare(declaration, source) {
  const relation = declaration.relationship;
  const relationMatches = relation === source.relation ||
    (relation === "GRANDPARENT" && ["GRANDFATHER", "GRANDMOTHER"].includes(source.relation)) ||
    (source.relation === "GRANDPARENT" && ["GRANDFATHER", "GRANDMOTHER"].includes(relation));
  const row = (field, declared, verified, matches) => ({ field, declared: declared || null, verified: verified || null,
    result: !declared || !verified ? "MISSING" : matches ? "MATCH" : "MISMATCH" });
  return [
    row("NAME", declaration.fullName, source.name, pii.normalizePersonName(declaration.fullName) === pii.normalizePersonName(source.name)),
    row("RELATIONSHIP", relation, source.relation, relationMatches),
    row("PHONE", maskPhone(declaration.phoneLast4), maskPhone(source.phone?.slice(-4)), declaration.phoneHash === source.phoneHash),
  ];
}

function contactIssue(declaration, source) {
  if (source.sandbox) return null;
  if (!source.phoneHash || !source.name || !source.relation) return { code: "FAMILY_VERIFIED_CONTACT_REQUIRED",
    message: "Hồ sơ học sinh chưa có đủ thông tin người giám hộ đã xác minh. Bạn có thể gửi yêu cầu kiểm tra." };
  if (!declaration.phoneHash) return null;
  if (declaration.phoneHash !== source.phoneHash) return { code: "FAMILY_PHONE_MISMATCH",
    message: "Số điện thoại đã khai khác số đã xác minh trong hồ sơ học sinh. Bạn có thể sửa số hoặc gửi yêu cầu kiểm tra." };
  return null;
}

const imageKeys = (declaration) => [declaration.frontKey, declaration.backKey];
async function imageExists(parentId, key) {
  const parsed = storage.parsePrivateKey(key);
  return Boolean(parsed && parsed.ownerId === String(parentId) && parsed.purpose === "FAMILY_REFUND_IDENTITY" &&
    ["jpg", "png", "webp"].includes(parsed.extension) && await storage.privateFileExists(key));
}

async function imagesComplete(link, declaration) {
  const [front, back] = imageKeys(declaration);
  return Boolean(front && back && front !== back && await imageExists(link.parentId, front) && await imageExists(link.parentId, back));
}

function viewState(link, source) {
  const { declaration = {}, submission, otp = {}, decision = {} } = link.refundVerification || {};
  const rows = compare(declaration, source);
  const otpVerified = Boolean(source.key && otp.purpose === PURPOSE && otp.verifiedAt && otp.sourceKey === source.key &&
    otp.verifiedPhoneHash === otpPhoneHash(source) && declaration.phoneHash === otpPhoneHash(source));
  const currentSubmission = submission?.kind === "VERIFIED" && submission.sourceKey === source.key && otpVerified &&
    Boolean(submission.sandbox) === Boolean(source.sandbox);
  const approved = Boolean(currentSubmission && decision.status === "APPROVED" && decision.identityChecked &&
    +decision.submissionAt === +submission.submittedAt &&
    (source.sandbox || link.financialVerified && rows.every(({ result }) => result === "MATCH")));
  let stage = "NOT_SUBMITTED";
  if (approved) stage = source.sandbox ? "SANDBOX_APPROVED" : "APPROVED";
  else if (decision.status === "APPROVED" || decision.status === "REVOKED" || submission?.kind === "VERIFIED" && !currentSubmission) stage = "REVERIFY";
  if (decision.status === "NEEDS_SUPPLEMENT") stage = "NEEDS_SUPPLEMENT";
  else if (decision.status === "REJECTED") stage = "REJECTED";
  else if (stage === "NOT_SUBMITTED" && submission?.kind === "CONTACT_REVIEW") stage = "CONTACT_REVIEW";
  else if (stage === "NOT_SUBMITTED" && currentSubmission) stage = "PENDING_REVIEW";
  return { stage, approved, declaration, submission, otp, otpVerified, decision, rows };
}

function approvalIssue({ stage, rows }, sandbox, bothSides) {
  if (stage !== "PENDING_REVIEW") return "Cần hồ sơ đã nộp và OTP còn phù hợp.";
  if (!bothSides) return "Thiếu ảnh căn cước hợp lệ cho hai mặt.";
  if (!sandbox && rows.some(({ result }) => result === "MISSING")) return "Hồ sơ thiếu dữ liệu đối chiếu.";
  if (!sandbox && rows.some(({ result }) => result === "MISMATCH")) return "Thông tin đã khai chưa khớp hồ sơ học sinh.";
  return null;
}

const reviewVersion = (link, source) => digest(String(link._id), link.revision, source.key || null);
const evidenceFlags = async (link, declaration) => ({
  FRONT: await imageExists(link.parentId, declaration.frontKey),
  BACK: await imageExists(link.parentId, declaration.backKey),
});

async function authorityState(link, session = null) {
  if (!link.financialVerified || !link.refundVerification?.decision?.identityChecked || link.refundVerification?.submission?.sandbox) return false;
  const source = await studentSource(link.studentId, session);
  return viewState(link, source).stage === "APPROVED" && await imagesComplete(link, link.refundVerification.declaration);
}

async function verificationSummary(link) {
  const proof = link.refundVerification;
  const source = proof?.submission ? await verificationSource(link) : {};
  const { stage, approved, declaration } = viewState(link, source);
  const completeApproval = approved && await imagesComplete(link, declaration);
  return { stage: approved && !completeApproval ? "REVERIFY" : stage, financialVerified: completeApproval && stage === "APPROVED" };
}

async function parentVerificationAction(link, studentId) {
  if (usesSandbox(link)) return null;
  const proof = link.refundVerification;
  const source = proof?.submission ? await studentSource(studentId) : {};
  const { stage, approved, declaration } = viewState(link, source);
  if (stage === "NEEDS_SUPPLEMENT") return "SUPPLEMENT_VERIFICATION";
  if (stage === "CONTACT_REVIEW" && !contactIssue(declaration, source)) return "CONTINUE_VERIFICATION";
  if (stage === "NOT_SUBMITTED" || stage === "REVERIFY" || (approved && !await imagesComplete(link, declaration))) {
    return declaration.fullName ? "CONTINUE_VERIFICATION" : "START_VERIFICATION";
  }
  return null;
}

const authorityProofFilter = (filter) => ({ ...filter, status: "LINKED", financialVerified: true,
  "refundVerification.decision.status": "APPROVED", "refundVerification.decision.identityChecked": true,
  "refundVerification.submission.sandbox": { $ne: true } });
const selectProof = (query) => query.select(secrets);

async function statusForParent({ link, parent, student }, session = null) {
  const source = await verificationSource(link, session);
  const { stage, approved, declaration, decision, otp, otpVerified } = viewState(link, source);
  const evidence = await evidenceFlags(link, declaration);
  const completeApproval = approved && evidence.FRONT && evidence.BACK && declaration.frontKey !== declaration.backKey;
  const requested = Boolean(otp.deliveredAt && otp.challengeHash && otp.sourceKey === source.key &&
    declaration.phoneHash === otpPhoneHash(source));
  return { student, stage: approved && !completeApproval ? "REVERIFY" : stage, financialVerified: completeApproval && stage === "APPROVED",
    otpSandbox: Boolean(source.sandbox),
    revision: link.revision, defaultName: parent.fullName, declaration: {
      fullName: declaration.fullName || null, relationship: declaration.relationship || null,
      phone: declaration.phoneCipher ? pii.decrypt(declaration.phoneCipher) : null,
    }, evidence, contactIssue: contactIssue(declaration, source),
    otp: { verifiedAt: otpVerified ? otp.verifiedAt : null, requested, expiresAt: requested ? otp.expiresAt : null,
      phoneMasked: (requested || otpVerified) ? otpPhoneMasked(source) : null },
    decisionNote: decision.note || null };
}

async function parentStatus(parentId, studentId) {
  return statusForParent(await parentLink(parentId, studentId));
}

async function saveDraft(parentId, studentId, body) {
  const fullName = parentName(body.fullName);
  const relationship = body.relationship;
  const phone = normalizePhone(body.phone);
  if (!fullName || !relationships.has(relationship) || !phone) {
    throw VALIDATION_ERROR("Nhập họ tên theo căn cước, quan hệ và số điện thoại di động Việt Nam hợp lệ.");
  }
  const phoneHash = pii.blindIndex(phone);
  return connection.transaction(async (session) => {
    const context = await parentLink(parentId, studentId, session);
    const { link } = context;
    const source = await verificationSource(link, session);
    const state = viewState(link, source);
    if (state.approved && !await imagesComplete(link, state.declaration)) state.stage = "REVERIFY";
    const previous = state.declaration;
    const frontKey = body.frontKey ?? previous.frontKey;
    const backKey = body.backKey ?? previous.backKey;
    if (frontKey && frontKey === backKey) throw VALIDATION_ERROR("Cần hai ảnh riêng cho mặt trước và mặt sau.");
    for (const key of [body.frontKey, body.backKey]) {
      if (key !== undefined && !await imageExists(parentId, key)) throw VALIDATION_ERROR("Chọn ảnh căn cước riêng tư do chính tài khoản của bạn tải lên.");
    }
    const changed = fullName !== previous.fullName || relationship !== previous.relationship || phoneHash !== previous.phoneHash ||
      frontKey !== previous.frontKey || backKey !== previous.backKey;
    if (!changed && state.stage !== "REVERIFY") return statusForParent(context, session);
    if (body.revision !== link.revision) throw conflict();
    if (["PENDING_REVIEW", "APPROVED", "SANDBOX_APPROVED", "REJECTED"].includes(state.stage)) throw conflict();
    const set = { "refundVerification.declaration": { fullName, relationship, phoneHash, phoneCipher: pii.encrypt(phone),
      phoneLast4: phone.slice(-4), frontKey, backKey }, financialVerified: false, verifiedBy: null, verifiedAt: null };
    const unset = { "refundVerification.submission": "" };
    if (phoneHash !== previous.phoneHash || state.stage === "REVERIFY") {
      for (const field of ["challengeHash", "deliveredAt", "expiresAt", "verifiedAt", "verifiedPhoneHash", "sourceKey"]) {
        unset["refundVerification.otp." + field] = "";
      }
    }
    if (state.decision.status !== "NEEDS_SUPPLEMENT") unset["refundVerification.decision"] = "";
    const result = await FamilyLink.updateOne(linkFilter(link), { $set: set, $unset: unset, $inc: { revision: 1 } }, { session });
    if (!result.modifiedCount) throw conflict();
    return statusForParent(await parentLink(parentId, studentId, session), session);
  });
}

async function requestOtp(parentId, studentId, { localRequest = false } = {}, now = new Date()) {
  const { link } = await parentLink(parentId, studentId);
  const source = await verificationSource(link);
  if (source.sandbox && !localRequest) throw FORBIDDEN("OTP sandbox chỉ khả dụng trên localhost.");
  const state = viewState(link, source);
  const { otp, declaration } = state;
  if (state.approved || ["PENDING_REVIEW", "REJECTED"].includes(state.stage)) throw conflict();
  const issue = contactIssue(declaration, source);
  if (issue) throw new AppError(issue.message, issue.code, 409);
  if (!declaration.phoneHash) throw VALIDATION_ERROR("Lưu thông tin phụ huynh trước khi nhận mã OTP.");
  sms.assertConfiguration(source.sandbox);
  if (otp.lastSentAt && +otp.lastSentAt > +now - OTP_RESEND_MS) {
    throw new AppError("Vui lòng đợi một phút trước khi yêu cầu mã mới.", "OTP_RESEND_TOO_SOON", 429);
  }
  const newWindow = !otp.windowStartedAt || +otp.windowStartedAt <= +now - OTP_WINDOW_MS;
  if (!newWindow && otp.sendCount >= OTP_MAX_SENDS) {
    throw new AppError("Đã đạt giới hạn gửi mã trong một giờ. Hãy thử lại sau.", "OTP_SEND_LIMIT", 429);
  }
  const code = String(crypto.randomInt(1_000_000)).padStart(6, "0");
  const expiresAt = new Date(+now + OTP_LIFETIME_MS);
  const challengeHash = digest(PURPOSE, link._id, link.parentId, link.studentId, source.key, +now, code);
  const claimed = await FamilyLink.updateOne(linkFilter(link), { $set: { "refundVerification.otp": {
    purpose: PURPOSE, sourceKey: source.key, challengeHash, expiresAt, attempts: 0, lastSentAt: now,
    windowStartedAt: newWindow ? now : otp.windowStartedAt, sendCount: newWindow ? 1 : (otp.sendCount || 0) + 1,
  } }, $inc: { revision: 1 } });
  if (!claimed.modifiedCount) throw conflict();
  const challengeFilter = { _id: link._id, status: "LINKED", "refundVerification.otp.challengeHash": challengeHash };
  let delivery;
  try {
    delivery = await sms.sendOtp(source.sandbox ? null : source.phone, code, source.sandbox);
  } catch (error) {
    await FamilyLink.updateOne(challengeFilter, { $unset: { "refundVerification.otp.challengeHash": "", "refundVerification.otp.expiresAt": "" } });
    throw error;
  }
  const delivered = await FamilyLink.updateOne(challengeFilter, { $set: { "refundVerification.otp.deliveredAt": now } });
  if (!delivered.modifiedCount) throw conflict();
  return { sent: true, phoneMasked: otpPhoneMasked(source), expiresAt,
    ...(delivery?.demoCode ? { demoCode: delivery.demoCode } : {}) };
}

async function submit(parentId, studentId, body, now = new Date()) {
  const context = await parentLink(parentId, studentId);
  const { link } = context;
  const source = await verificationSource(link);
  const { stage, approved, declaration, otp, otpVerified, submission } = viewState(link, source);
  const contactReview = body.requestContactReview === true;
  if ((contactReview && stage === "CONTACT_REVIEW") || (!contactReview && (stage === "PENDING_REVIEW" || approved))) {
    return statusForParent(context);
  }
  if (body.revision !== link.revision) throw conflict();
  if (stage === "REJECTED") throw conflict();
  if (!declaration.fullName || !declaration.relationship || !declaration.phoneHash) throw VALIDATION_ERROR("Hoàn tất thông tin phụ huynh trước khi gửi.");
  const issue = contactIssue(declaration, source);
  if (contactReview && !issue) throw conflict();
  if (!contactReview) {
    if (issue) throw new AppError(issue.message, issue.code, 409);
    if (!await imagesComplete(link, declaration)) throw VALIDATION_ERROR("Tải đủ ảnh mặt trước và mặt sau căn cước.");
    if (otpVerified || !otp.challengeHash || !otp.deliveredAt || otp.purpose !== PURPOSE || otp.sourceKey !== source.key) {
      throw new AppError("Hãy nhận mã OTP mới cho hồ sơ này.", "FAMILY_OTP_REQUIRED", 409);
    }
    if (+otp.expiresAt <= +now) throw new AppError("Mã OTP đã hết hạn. Hãy nhận mã mới.", "OTP_EXPIRED", 409);
    if (otp.attempts >= OTP_MAX_ATTEMPTS) throw new AppError("Đã hết lượt thử. Hãy nhận mã mới.", "OTP_ATTEMPTS_EXCEEDED", 429);
    if (typeof body.code !== "string" || !/^\d{6}$/.test(body.code)) throw VALIDATION_ERROR("Nhập mã OTP gồm 6 chữ số.");
    const expected = digest(PURPOSE, link._id, link.parentId, link.studentId, source.key, +otp.lastSentAt, body.code);
    if (!crypto.timingSafeEqual(Buffer.from(expected, "hex"), Buffer.from(otp.challengeHash, "hex"))) {
      const wrong = await FamilyLink.updateOne(linkFilter(link), { $inc: { "refundVerification.otp.attempts": 1, revision: 1 } });
      if (!wrong.modifiedCount) throw conflict();
      throw new AppError("Mã OTP không đúng.", "OTP_INVALID", 400);
    }
  }
  const submittedAt = new Date(Math.max(+now, +(submission?.submittedAt || 0) + 1));
  const result = await connection.transaction(async (session) => {
    const updated = await FamilyLink.updateOne(linkFilter(link), {
      $set: { "refundVerification.submission": { kind: contactReview ? "CONTACT_REVIEW" : "VERIFIED", submittedAt,
        sourceKey: source.key, sourceRevisionId: source.revisionId, sandbox: Boolean(source.sandbox) },
      "refundVerification.decision": { status: "PENDING" },
      "refundVerification.otp.verifiedAt": contactReview ? null : now,
      "refundVerification.otp.verifiedPhoneHash": contactReview ? null : otpPhoneHash(source),
      financialVerified: false, verifiedBy: null, verifiedAt: null },
      $unset: { "refundVerification.otp.challengeHash": "", "refundVerification.otp.deliveredAt": "", "refundVerification.otp.expiresAt": "" },
      $inc: { revision: 1 },
    }, { session });
    if (updated.modifiedCount && !contactReview) {
      const profile = await User.updateOne({ _id: parentId, role: "PARENT", ...active },
        { $set: { "parentProfile.fullName": declaration.fullName } }, { session });
      if (!profile.matchedCount) throw invalidLink();
    }
    return updated;
  });
  if (!result.modifiedCount) {
    const current = await parentStatus(parentId, studentId);
    if (current.stage === (contactReview ? "CONTACT_REVIEW" : "PENDING_REVIEW")) return current;
    throw conflict();
  }
  return parentStatus(parentId, studentId);
}

async function adminDetail(linkId) {
  const { link, parent, student } = await adminLink(linkId);
  const source = await verificationSource(link);
  const { stage: currentStage, approved, declaration, submission, otp, otpVerified, decision, rows } = viewState(link, source);
  const evidence = await evidenceFlags(link, declaration);
  const bothSides = evidence.FRONT && evidence.BACK && declaration.frontKey !== declaration.backKey;
  const stage = approved && !bothSides ? "REVERIFY" : currentStage;
  const submitted = Boolean(submission?.submittedAt);
  const sandbox = Boolean(source.sandbox || submission?.sandbox);
  return { id: link._id, student, parent, stage, sandbox, reviewVersion: reviewVersion(link, source),
    rows: submitted ? rows : compare({}, source), approvalIssue: approved && bothSides ? null : approvalIssue({ stage, rows }, sandbox, bothSides),
    source: { label: source.label || null, approvedAt: source.approvedAt || null }, submittedAt: submission?.submittedAt || null,
    evidence: submitted ? evidence : { FRONT: false, BACK: false },
    otpVerifiedAt: otpVerified ? otp.verifiedAt : null,
    decision: { note: decision.note || null, reviewedAt: decision.reviewedAt || null, identityChecked: Boolean(approved && bothSides) } };
}

async function evidenceFile(actorId, targetId, side, version, isAdmin) {
  const { link } = isAdmin ? await adminLink(targetId) : await parentLink(actorId, targetId);
  const { declaration, submission } = link.refundVerification || {};
  if (isAdmin) {
    const source = await verificationSource(link);
    if (!submission?.submittedAt) throw invalidLink();
    if (reviewVersion(link, source) !== version) throw conflict();
  }
  const key = side === "FRONT" ? declaration?.frontKey : side === "BACK" ? declaration?.backKey : null;
  if (!await imageExists(link.parentId, key)) throw NOT_FOUND("Không tìm thấy ảnh căn cước.");
  let file;
  try {
    file = await storage.readPrivateFile(key);
  } catch (error) {
    if (error.code === "ENOENT") throw NOT_FOUND("Không tìm thấy ảnh căn cước.");
    throw error;
  }
  if (isAdmin) await audit({ actorAdminId: actorId, action: "FAMILY_REFUND_IDENTITY_EVIDENCE_ACCESSED",
    targetType: "FamilyLink", targetId: link._id, afterState: { side, reviewVersion: version } });
  return file;
}

const decisionStatuses = { APPROVE: "APPROVED", NEEDS_SUPPLEMENT: "NEEDS_SUPPLEMENT", REJECT: "REJECTED", REVOKE: "REVOKED" };
async function decide(adminId, linkId, body, now = new Date()) {
  const action = body.decision;
  const next = Object.hasOwn(decisionStatuses, action) ? decisionStatuses[action] : null;
  const note = typeof body.note === "string" ? body.note.trim() : "";
  if (!next || (action !== "APPROVE" && !note) || note.length > 500 || note.replace(/\D/g, "").length >= 9) {
    throw VALIDATION_ERROR("Chọn quyết định và ghi lý do phù hợp. Không nhập số điện thoại hoặc số căn cước vào lý do.");
  }
  if (!await User.exists({ _id: adminId, role: "ADMIN", ...active })) throw FORBIDDEN("Tài khoản không có quyền xét duyệt.");
  await permissions.assertPermission("admin.family", "ADMIN");
  try {
    return await connection.transaction(async (session) => {
      const { link, student } = await adminLink(linkId, session);
      const source = await verificationSource(link, session);
      const state = viewState(link, source);
      const { stage, decision, submission } = state;
      const version = reviewVersion(link, source);
      const approved = action === "APPROVE";
      const sandboxApproval = approved && Boolean(source.sandbox);
      const financialVerified = approved && !sandboxApproval;
      const result = { id: link._id, decision: action, financialVerified };
      if (decision.status === next && decision.note === (note || null) && decision.reviewVersion &&
        (decision.reviewVersion === body.reviewVersion || version === body.reviewVersion || action === "REVOKE") &&
        (!approved || state.approved)) return { ...result, reviewedAt: decision.reviewedAt };
      if (version !== body.reviewVersion && !(action === "REVOKE" && body.reviewVersion === undefined)) throw conflict();
      if (action === "REVOKE" ? !link.financialVerified : !["PENDING_REVIEW", "CONTACT_REVIEW"].includes(stage)) throw conflict();
      if (approved) {
        const issue = approvalIssue(state, sandboxApproval, await imagesComplete(link, state.declaration));
        if (issue || body.identityChecked !== true) {
          throw new AppError(issue || "Xác nhận đã đối chiếu cả hai ảnh căn cước.", "FAMILY_IDENTITY_NOT_MATCHED", 409);
        }
      }
      if (financialVerified) {
        // Release a stale grant for this student before applying the existing one-authority constraint.
        const other = await selectProof(FamilyLink.findOne({ studentId: link.studentId, _id: { $ne: link._id }, status: "LINKED", financialVerified: true }))
          .session(session).lean();
        if (other) {
          if (await authorityState(other, session)) throw new AppError("Học sinh đã có phụ huynh được cấp quyền.", "FAMILY_AUTHORITY_EXISTS", 409);
          await FamilyLink.updateOne(linkFilter(other), { $set: { financialVerified: false, verifiedBy: null, verifiedAt: null }, $inc: { revision: 1 } }, { session });
        }
      }
      const updates = { $set: { financialVerified, verifiedBy: financialVerified ? adminId : null, verifiedAt: financialVerified ? now : null,
        "refundVerification.decision": { status: next, note: note || null, reviewedBy: adminId, reviewedAt: now, reviewVersion: version,
          submissionAt: submission?.submittedAt, sourceRevisionId: source.revisionId, identityChecked: approved } },
        $inc: { revision: 1 } };
      if (!approved) updates.$unset = { "refundVerification.otp.challengeHash": "", "refundVerification.otp.verifiedAt": "",
        "refundVerification.otp.verifiedPhoneHash": "" };
      const updated = await FamilyLink.updateOne(linkFilter(link), updates, { session });
      if (!updated.modifiedCount) throw conflict();
      await audit({ actorAdminId: adminId, action: sandboxApproval ? "FAMILY_REFUND_SANDBOX_APPROVED" : "FAMILY_REFUND_" + next,
        targetType: "FamilyLink", targetId: link._id,
        beforeState: { decision: stage }, afterState: { decision: next, reviewVersion: version, submissionAt: submission?.submittedAt,
          sourceRevisionId: source.revisionId, identityChecked: approved,
          evidenceFingerprint: approved ? digest(...imageKeys(state.declaration)) : null, note: note || null } }, session);
      const studentName = student.fullName || "học sinh đã liên kết";
      await notify(link.parentId, sandboxApproval ? "Đã duyệt hồ sơ sandbox" : financialVerified ? "Đã xác minh quyền hoàn tiền" : next === "REJECTED" ? "Hồ sơ xác minh bị từ chối" :
        next === "REVOKED" ? "Đã thu hồi quyền hoàn tiền" : "Hồ sơ cần bổ sung",
      sandboxApproval ? "Hồ sơ kiểm thử của " + studentName + " đã được duyệt." :
        financialVerified ? "Quyền quyết định các yêu cầu hoàn tiền của " + studentName + " đã được cấp." : studentName + " · " + note,
      "FAMILY_REFUND_DOSSIER_DECISION", { targetId: link.studentId, session, throwOnError: true,
        dedupeKey: "family-refund-decision:" + link._id + ":" + (link.revision + 1) });
      return { ...result, reviewedAt: now };
    });
  } catch (error) {
    if (error.code === 11000) throw new AppError("Học sinh đã có phụ huynh khác được cấp quyền.", "FAMILY_AUTHORITY_EXISTS", 409);
    throw error;
  }
}

async function legacyVerify(adminId, linkId, body, now = new Date()) {
  if (typeof body.verified !== "boolean") throw VALIDATION_ERROR("Chọn cấp hoặc thu hồi quyền.");
  return decide(adminId, linkId, { ...body, decision: body.verified ? "APPROVE" : "REVOKE" }, now);
}

module.exports = { authorityProofFilter, authorityState, verificationSummary, parentVerificationAction, selectProof, parentStatus, saveDraft, requestOtp, submit, adminDetail,
  evidenceFile, decide, legacyVerify };
