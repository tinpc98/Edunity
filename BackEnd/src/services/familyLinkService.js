const { createHmac, randomBytes, randomInt } = require("node:crypto");
const { connection, isObjectIdOrHexString } = require("mongoose");
const { Class, Enrollment, Session, SessionAttendance, User } = require("../models");
const FamilyInvite = require("../models/FamilyInvite");
const FamilyInviteAttempt = require("../models/FamilyInviteAttempt");
const FamilyLink = require("../models/FamilyLink");
const ScheduleRefundRequest = require("../models/ScheduleRefundRequest");
const { AppError, FORBIDDEN, NOT_FOUND, VALIDATION_ERROR } = require("../utils/errors");
const { getSecret } = require("../utils/jwt");
const { getParentDisplayName } = require("../utils/userProfile");
const { notify } = require("./notificationService");
const refundVerification = require("./familyRefundVerificationService");

const lifetime = 10 * 60_000;
const active = { status: "ACTIVE", isDeleted: { $ne: true } };
const linkMissing = () => NOT_FOUND("Không tìm thấy liên kết gia đình.");
const invalidInvite = () => new AppError("Mã liên kết sai, đã hết hạn hoặc đã được sử dụng.", "FAMILY_INVITE_UNAVAILABLE", 404);
const linkConflict = (message) => new AppError(message, "FAMILY_LINK_CONFLICT", 409);
const checkId = (id) => { if (!isObjectIdOrHexString(id)) throw linkMissing(); return id; };
const digest = (key, value) => createHmac("sha256", getSecret()).update(`edunity:family:${key}:${value}`).digest("hex");
const safeProfile = (user, role) => user && ({ id: user._id, fullName: role === "PARENT"
  ? getParentDisplayName(user) || "Chưa cập nhật họ tên" : user.studentProfile?.fullName || "" });
const order = { createdAt: -1 };
const notice = (userId, title, content, type, id, session) => notify(userId, title, content, type,
  { dedupeKey: `${type}:${id}`, targetId: id, session, throwOnError: true });

async function notifyLinkedParents(studentId, title, content, type, eventId, {
  session = null, targetId = studentId, excludeParentId = null,
} = {}) {
  try {
    const links = await FamilyLink.find({ studentId, status: "LINKED",
      ...(excludeParentId && { parentId: { $ne: excludeParentId } }) }).select("parentId")
      .populate({ path: "parentId", select: "_id", match: { role: "PARENT", ...active } }).session(session).lean();
    for (const { parentId } of links) {
      if (parentId) await notify(parentId._id, title, content, type, {
        session, targetId, dedupeKey: `${type}:${studentId}:${eventId}`, throwOnError: Boolean(session),
      });
    }
  } catch (error) {
    if (session) throw error;
    console.error("Failed to notify linked parents:", error.message);
  }
}

async function createInvite(parentId, now = new Date()) {
  const expiresAt = new Date(+now + lifetime);
  for (let attempt = 0; attempt < 5; attempt++) {
    const code = String(randomInt(1_000_000)).padStart(6, "0");
    const codeDigest = digest("code", code);
    if (await FamilyInvite.exists({ codeDigest, expiresAt: { $gt: now } })) continue;
    const token = randomBytes(24).toString("base64url");
    try {
      await FamilyInvite.create({ parentId, expiresAt, codeDigest, codeReservedUntilExpiry: true, tokenDigest: digest("token", token) });
      return { code, token, expiresAt };
    } catch (error) {
      if (error.code !== 11000) throw error;
    }
  }
  throw linkConflict("Chưa thể tạo mã liên kết. Hãy thử lại.");
}

async function inviteFilter(studentId, body, now) {
  const window = Math.floor(+now / lifetime);
  const record = await FamilyInviteAttempt.findOneAndUpdate({ _id: `${studentId}:${window}` },
    { $inc: { count: 1 }, $setOnInsert: { expiresAt: new Date((window + 1) * lifetime) } },
    { upsert: true, returnDocument: "after" }).lean();
  if (record.count > 10) throw new AppError("Bạn đã thử quá nhiều mã. Hãy thử lại sau ít phút.", "FAMILY_INVITE_RATE_LIMIT", 429);
  const { code, token } = body;
  if (typeof code === "string" && /^\d{6}$/.test(code) && !token) return { codeDigest: digest("code", code) };
  if (typeof token === "string" && /^[\w-]{32}$/.test(token) && !code) return { tokenDigest: digest("token", token) };
  throw invalidInvite();
}

async function previewInvite(studentId, body, now = new Date()) {
  const filter = await inviteFilter(studentId, body, now);
  const invite = await FamilyInvite.findOne({ ...filter, consumed: false, expiresAt: { $gt: now } }).lean();
  if (!invite) throw invalidInvite();
  const parent = safeProfile(await User.findOne({ _id: invite.parentId, role: "PARENT", ...active })
    .select("parentProfile.fullName parentProfile.displayName").lean(), "PARENT");
  if (!parent) throw invalidInvite();
  return { parent, expiresAt: invite.expiresAt };
}

async function sendRequest(studentId, body, now = new Date()) {
  const filter = await inviteFilter(studentId, body, now);
  if (!isObjectIdOrHexString(body.parentId)) throw invalidInvite();
  try {
    return await connection.transaction(async (session) => {
      const invite = await FamilyInvite.findOneAndUpdate({ ...filter, parentId: body.parentId, consumed: false, expiresAt: { $gt: now } },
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

const present = async (link) => {
  const { stage, financialVerified } = link.status === "LINKED" && link.studentId && link.parentId ?
    await refundVerification.verificationSummary({ ...link, studentId: link.studentId._id, parentId: link.parentId._id }) :
    { stage: "NOT_SUBMITTED", financialVerified: false };
  return { id: link._id, status: link.status, verificationStage: stage, financialVerified, verifiedAt: financialVerified ? link.verifiedAt : null,
    createdAt: link.createdAt, respondedAt: link.respondedAt,
    student: safeProfile(link.studentId, "STUDENT"), parent: safeProfile(link.parentId, "PARENT") };
};

const withProfiles = (query) => refundVerification.selectProof(query)
  .populate({ path: "studentId", select: "studentProfile.fullName", match: { role: "STUDENT", ...active } })
  .populate({ path: "parentId", select: "parentProfile.fullName parentProfile.displayName", match: { role: "PARENT", ...active } });

async function list(actor) {
  const filter = actor.role === "PARENT" ? { parentId: actor.id, status: { $in: ["PENDING", "LINKED"] } } : { studentId: actor.id };
  const rows = await withProfiles(FamilyLink.find(filter).sort(order)).lean();
  return Promise.all(rows.filter((row) => row.studentId && row.parentId).map(present));
}

async function respond(parentId, id, decision, now = new Date()) {
  if (!["LINKED", "DECLINED"].includes(decision)) throw VALIDATION_ERROR("Chọn xác nhận hoặc từ chối liên kết.");
  return connection.transaction(async (session) => {
    const filter = { _id: checkId(id), parentId };
    const link = await FamilyLink.findOne(filter).session(session).lean();
    if (!link) throw linkMissing();
    if (link.status === decision) return { id: link._id, status: decision };
    if (link.status !== "PENDING" || !await User.exists({ _id: link.studentId, role: "STUDENT", ...active }).session(session)) {
      throw linkConflict("Yêu cầu liên kết không còn chờ xác nhận.");
    }
    await lockStudentRefunds(link.studentId, session);
    await FamilyLink.updateOne({ ...filter, status: "PENDING" }, { $set: { status: decision, respondedAt: now }, $inc: { revision: 1 } }, { session });
    await notice(link.studentId, decision === "LINKED" ? "Phụ huynh đã xác nhận liên kết" : "Phụ huynh đã từ chối liên kết",
      "Xem trạng thái trong trang Phụ huynh.", "FAMILY_LINK_RESPONSE", link._id, session);
    return { id: link._id, status: decision };
  });
}

async function remove(actor, id, now = new Date()) {
  const actorKey = actor.role === "PARENT" ? "parentId" : "studentId";
  return connection.transaction(async (session) => {
    const filter = { _id: checkId(id), [actorKey]: actor.id };
    const link = await FamilyLink.findOne(filter).session(session).lean();
    if (!link) throw linkMissing();
    if (["CANCELLED", "REMOVED"].includes(link.status)) return { status: link.status };
    if (link.status !== "LINKED" && !(link.status === "PENDING" && actor.role === "STUDENT")) {
      throw linkConflict("Liên kết này không thể hủy.");
    }
    const status = link.status === "LINKED" ? "REMOVED" : "CANCELLED";
    await lockStudentRefunds(link.studentId, session);
    await FamilyLink.updateOne({ ...filter, status: link.status },
      { $set: { status, financialVerified: false, respondedAt: now }, $unset: { "refundVerification.otp": "" }, $inc: { revision: 1 } }, { session });
    await notice(String(link.parentId) === actor.id ? link.studentId : link.parentId,
      "Liên kết gia đình đã được hủy", "Xem trạng thái liên kết trong tài khoản Edunity.", "FAMILY_LINK_REMOVED", link._id, session);
    return { id: link._id, status };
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

async function adminList(paging) {
  const filter = { status: "LINKED" };
  const [items, total] = await Promise.all([
    withProfiles(FamilyLink.find(filter).sort({ financialVerified: 1, "refundVerification.submission.submittedAt": -1, ...order })
      .skip(paging.skip).limit(paging.pageSize)).lean(),
    FamilyLink.countDocuments(filter),
  ]);
  return { items: await Promise.all(items.map(present)), total };
}

async function verify(adminId, linkId, body, now = new Date()) {
  return refundVerification.legacyVerify(adminId, linkId, body, now);
}

async function assertLinkedChild(parentId, studentId) {
  const link = await withProfiles(FamilyLink.findOne({ parentId, studentId: checkId(studentId), status: "LINKED" })).lean();
  if (!link?.studentId || !link?.parentId) throw linkMissing();
  return link;
}

async function childClasses(studentId) {
  const enrollments = await Enrollment.find({ studentId, enrollmentStatus: { $in: ["CONFIRMED", "COMPLETED"] } })
    .select("classId enrollmentStatus scheduleVersion enrolledAt").lean();
  const byClass = new Map(enrollments.map((enrollment) => [String(enrollment.classId), enrollment]));
  const classes = await Class.find({
    _id: { $in: enrollments.map(({ classId }) => classId) },
    status: { $in: ["OPEN", "IN_PROGRESS", "COMPLETED"] }, isDeleted: { $ne: true },
  }).select("className courseTitle status").sort({ className: 1, _id: 1 }).lean();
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

async function childSchedule(parentId, studentId, paging, now = new Date()) {
  const link = await assertLinkedChild(parentId, studentId);
  const sessions = await upcomingSessions(studentId, await childClasses(studentId), now);
  return { student: safeProfile(link.studentId, "STUDENT"), ...pageChildItems(sessions, paging) };
}

function pageChildItems(items, { page, pageSize }) {
  const effectivePage = Math.min(page, Math.max(1, Math.ceil(items.length / pageSize)));
  const offset = (effectivePage - 1) * pageSize;
  return { page: effectivePage, items: items.slice(offset, offset + pageSize), total: items.length };
}

module.exports = { createInvite, previewInvite, sendRequest, list, respond, remove, child, childSchedule, childProgress, assertLinkedChild, adminList, verify,
  findAuthority, lockAuthority, lockStudentRefunds, notice, notifyLinkedParents, pageChildItems };
