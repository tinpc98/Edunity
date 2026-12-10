const { connection, isObjectIdOrHexString } = require("mongoose");
const { Class, ClassScheduleChange, ClassScheduleConsent, Enrollment, RefundCase, Session, SessionRescheduleRequest, User } = require("../models");
const ScheduleRefundRequest = require("../models/ScheduleRefundRequest");
const FamilyLink = require("../models/FamilyLink");
const { AppError, FORBIDDEN, NOT_FOUND, VALIDATION_ERROR } = require("../utils/errors");
const { toNum } = require("../utils/money");
const family = require("./familyLinkService");
const refundVerification = require("./familyRefundVerificationService");
const permissions = require("./rolePermissionService");
const { confirmer, lockConfirmer } = require("./studentTuitionRefundService");
const { queueTuitionRefund, scheduleRefundQuote } = require("./refundService");

const active = { status: "ACTIVE", isDeleted: { $ne: true } };
const same = (a, b) => String(a) === String(b);
const getId = (id) => { if (!isObjectIdOrHexString(id)) throw missing(); return id; };
const missing = () => NOT_FOUND("Không tìm thấy yêu cầu hoàn tiền theo lịch.");
const stale = () => new AppError("Lịch học đã thay đổi. Hãy mở lịch mới và gửi lại yêu cầu.", "SCHEDULE_REFUND_STALE", 409);
const statusConflict = () => new AppError("Yêu cầu đã được phản hồi.", "SCHEDULE_REFUND_DECIDED", 409);
const classVersion = (cls) => cls.scheduleVersion ?? 0;
const validSession = (item) => item && item.status !== "CANCELLED" && item.lifecycleState !== "RESCHEDULED" && !item.rescheduleMetadata?.rescheduledToSessionId;
const scheduleLeaves = (lesson) => ({ effectiveSessionId: lesson._id, status: "APPROVED" });
const decisionEnrollmentStatuses = (scope) => scope === "CLASS" ? ["CONFIRMED"] : ["CONFIRMED", "COMPLETED"];

async function effectiveLeaves(filter, session = null) {
  const rows = await ScheduleRefundRequest.find(filter).select("studentId refundCaseId").session(session).lean();
  const pending = await RefundCase.distinct("_id", { _id: { $in: rows.map(({ refundCaseId }) => refundCaseId).filter(Boolean) },
    sourceAccountRequired: true, approvedAt: null }).session(session);
  const blocked = new Set(pending.map(String));
  return rows.filter(({ refundCaseId }) => !blocked.has(String(refundCaseId)));
}

const hasApprovedLeave = async (lesson, studentId, session = null) => lesson.scheduleSource === "MAKEUP" &&
  (await effectiveLeaves({ ...scheduleLeaves(lesson), studentId }, session)).length > 0;

async function approvedStudentLeaves(lesson) {
  if (lesson.scheduleSource !== "MAKEUP") return new Set();
  const rows = await effectiveLeaves(scheduleLeaves(lesson));
  return new Set(rows.map(({ studentId }) => String(studentId)));
}

const pendingState = async (studentId, session = null) => {
  const { link, multiple } = await confirmer(studentId, session);
  return { status: link ? "WAITING_PARENT" : multiple ? "WAITING_VERIFICATION" : "WAITING_LINK", authority: link };
};

function recordInput(enrollment, cls, event) {
  return { ...event, classId: cls._id, enrollmentId: enrollment._id, studentId: enrollment.studentId, scheduleVersion: classVersion(cls) };
}

async function applyDecision(request, enrollment, cls, decision, actorId, link, now, session) {
  const approved = decision === "APPROVED";
  let refund = null;
  if (approved) {
    const quote = await scheduleRefundQuote(enrollment, request.scope, session, request.refundSlotId);
    if (quote.eligible === null) throw new AppError("Chưa xác định được khoản thực đóng. Hồ sơ đang chờ đối soát học phí.", "REFUND_RECEIPT_REQUIRED", 409);
    const scheduleRequest = { ...request, familyLinkId: link?._id, decisionBy: actorId };
    if (quote.eligible > 0) {
      const reason = request.scope === "CLASS" ? "SCHEDULE_CHANGE_DECLINED" : "RESCHEDULE_DECLINED_BY_STUDENT";
      refund = await queueTuitionRefund({ ...quote, enrollment, cls, reason, now, scheduleRequest }, session);
    } else if (!quote.payment && request.scope === "CLASS") {
      await require("./classEnrollmentService").cancelManagedEnrollment(enrollment, cls, "SCHEDULE_CHANGE_DECLINED", now, session, scheduleRequest);
    }
  }
  await ScheduleRefundRequest.updateOne({ _id: request._id, status: "PENDING" }, { $set: { status: decision, decisionAt: now,
    decisionBy: actorId, familyLinkId: link?._id, refundCaseId: refund?._id } }, { session });
  if (request.scope === "CLASS") {
    await ClassScheduleConsent.updateOne({ _id: request.eventId, status: { $in: ["PENDING", "PARENT_PENDING"] } },
      { $set: { status: approved ? refund ? "PARENT_PENDING" : "DECLINED" : "RETAINED", respondedAt: now } }, { session });
  }
  if (link) await family.notice(request.studentId, approved ? "Phụ huynh đã đồng ý yêu cầu hoàn tiền" : "Phụ huynh đã từ chối yêu cầu hoàn tiền",
    approved ? "Xem tiến độ xử lý trong Hoàn tiền." : "Đăng ký học của bạn được giữ.", "FAMILY_REFUND_RESPONSE", request._id, session);
  return { id: request._id, status: decision, refundId: refund?._id };
}

async function submit(enrollment, cls, event, now, session) {
  const filter = { enrollmentId: enrollment._id, scope: event.scope, eventId: event.eventId, scheduleVersion: classVersion(cls) };
  const existing = await ScheduleRefundRequest.findOne(filter).session(session).lean();
  if (existing) return { id: existing._id, status: existing.status === "PENDING" ? (await pendingState(existing.studentId, session)).status : existing.status,
    refundId: existing.refundCaseId };
  await Enrollment.updateOne({ _id: enrollment._id }, { $inc: { refundDecisionRevision: 1 } }, { session });
  await family.lockStudentRefunds(enrollment.studentId, session);
  const [created] = await ScheduleRefundRequest.create([recordInput(enrollment, cls, event)], { session });
  const request = created.toObject();
  if (request.scope === "CLASS") {
    await ClassScheduleConsent.updateOne({ _id: event.eventId, status: "PENDING" }, { $set: { status: "PARENT_PENDING", respondedAt: now } }, { session });
    await Enrollment.updateOne({ _id: enrollment._id, enrollmentStatus: "CONFIRMED" }, { $set: { scheduleVersion: request.scheduleVersion } }, { session });
  }
  const state = await pendingState(enrollment.studentId, session);
  if (state.authority) await family.notice(state.authority.parentId, "Có yêu cầu hoàn tiền cần phản hồi", "Mở yêu cầu của con để xem lịch và quyết định.",
    "FAMILY_REFUND_REQUEST", request._id, session);
  else await family.notice(enrollment.studentId, "Yêu cầu hoàn tiền đang chờ phụ huynh", "Hoàn tất liên kết và xác minh để phụ huynh có thể phản hồi.",
    "FAMILY_REFUND_WAITING", request._id, session);
  return { id: request._id, status: state.status };
}

async function submitClass(enrollment, cls, consent, note, now, session) {
  const change = await ClassScheduleChange.findOne({ _id: consent.scheduleChangeId, classId: cls._id, version: consent.version }).session(session).lean();
  if (!change) throw stale();
  const first = change.sessions?.find((slot) => +slot.nextStart === +change.firstSessionAt);
  return submit(enrollment, cls, { scope: "CLASS", eventId: consent._id, oldStart: change.previousFirstSessionAt, oldEnd: first?.previousEnd,
    newStart: change.firstSessionAt, newEnd: first?.nextEnd, scheduleReason: change.reason, studentNote: note, studentRespondBy: consent.respondBy }, now, session);
}

async function classRequestStatus(consent, session) {
  const request = await ScheduleRefundRequest.findOne({ scope: "CLASS", eventId: consent._id, enrollmentId: consent.enrollmentId }).session(session).lean();
  return request && { id: request._id, status: request.status === "PENDING" ? (await pendingState(request.studentId, session)).status :
    request.status === "SUPERSEDED" ? "STALE" : request.status,
    refundId: request.refundCaseId };
}

const readNote = (value) => {
  if (value === undefined || value === null) return undefined;
  if (typeof value !== "string" || value.length > 1000) throw VALIDATION_ERROR("Lý do phải có tối đa 1000 ký tự.");
  return value.trim();
};

async function refundSlot(original, session) {
  let slot = original;
  const visited = new Set();
  while (slot?.rescheduleMetadata?.rescheduledFromSessionId) {
    if (visited.has(String(slot._id))) throw stale();
    visited.add(String(slot._id));
    slot = await Session.findOne({ _id: slot.rescheduleMetadata.rescheduledFromSessionId, classId: original.classId }).session(session).lean();
  }
  if (!slot) throw stale();
  return slot._id;
}

async function respondSession(studentId, requestId, body, now = new Date()) {
  if (!["ACCEPTED", "CANNOT_ATTEND"].includes(body.status)) throw VALIDATION_ERROR("Chọn phản hồi lịch của buổi học.");
  const studentNote = readNote(body.note);
  return connection.transaction(async (session) => {
    const event = await SessionRescheduleRequest.findOne({ _id: getId(requestId), status: "APPROVED", "studentConfirmations.studentId": studentId }).session(session).lean();
    if (!event) throw missing();
    const cls = await Class.findOneAndUpdate({ _id: event.classId, status: { $nin: ["CANCELLED", "COMPLETED"] }, isDeleted: { $ne: true } },
      { $inc: { enrollmentDecisionRevision: 1 } }, { session, returnDocument: "after" }).lean();
    const enrollment = cls && await Enrollment.findOne({ classId: cls._id, studentId, enrollmentStatus: "CONFIRMED" }).session(session).lean();
    if (!enrollment) throw FORBIDDEN("Bạn không có đăng ký đang học cho lớp này.");
    const updated = await Session.findById(event.makeupSessionId).session(session).lean();
    if (!validSession(updated) || (body.newStart && new Date(body.newStart).getTime() !== +updated.startDatetime)) throw stale();
    const entry = event.studentConfirmations.find((item) => same(item.studentId, studentId));
    const filter = { scope: "SESSION", eventId: event._id, enrollmentId: enrollment._id };
    const prior = await ScheduleRefundRequest.exists({ ...filter, scheduleVersion: classVersion(cls) }).session(session);
    if (prior && body.status === "ACCEPTED") throw statusConflict();
    if (entry.status === "CANNOT_ATTEND" && !prior) {
      const superseded = await ScheduleRefundRequest.exists({ ...filter, status: "SUPERSEDED" }).session(session);
      if (!superseded) return { status: entry.status };
      if (!body.newStart) throw stale();
    }
    let refundRequest;
    if (body.status === "CANNOT_ATTEND") {
      const original = await Session.findById(event.originalSessionId).session(session).lean();
      if (!original) throw stale();
      refundRequest = await submit(enrollment, cls, { scope: "SESSION", eventId: event._id, originalSessionId: original._id,
        refundSlotId: await refundSlot(original, session), effectiveSessionId: updated._id, oldStart: original.startDatetime,
        oldEnd: original.endDatetime, newStart: updated.startDatetime, newEnd: updated.endDatetime, scheduleReason: event.reason,
        studentNote }, now, session);
    }
    await SessionRescheduleRequest.updateOne({ _id: event._id, "studentConfirmations.studentId": studentId },
      { $set: { "studentConfirmations.$.status": body.status, "studentConfirmations.$.respondedAt": now, "studentConfirmations.$.note": studentNote ?? null } }, { session });
    return { status: body.status, refundRequest };
  });
}

async function listSessionChanges(studentId) {
  const enrollments = await Enrollment.find({ studentId, enrollmentStatus: "CONFIRMED" }).select("classId").lean();
  const events = await SessionRescheduleRequest.find({ classId: { $in: enrollments.map(({ classId }) => classId) }, status: "APPROVED",
    studentConfirmations: { $elemMatch: { studentId, status: { $in: ["PENDING", "CANNOT_ATTEND"] } } } }).sort({ reviewedAt: -1 }).limit(100)
    .populate("classId", "className status isDeleted scheduleVersion").populate("originalSessionId", "title startDatetime endDatetime")
    .populate("makeupSessionId", "startDatetime endDatetime status lifecycleState rescheduleMetadata").lean();
  const requests = await ScheduleRefundRequest.find({ studentId, scope: "SESSION", eventId: { $in: events.map(({ _id }) => _id) } })
    .select("eventId scheduleVersion status").lean();
  const superseded = new Set(requests.filter(({ status }) => status === "SUPERSEDED").map(({ eventId }) => String(eventId)));
  const answered = new Set(requests.map(({ eventId, scheduleVersion }) => `${eventId}:${scheduleVersion}`));
  const available = events.filter((event) => {
    const { originalSessionId, classId, makeupSessionId, studentConfirmations } = event;
    if (!originalSessionId || !classId || classId.isDeleted || ["CANCELLED", "COMPLETED"].includes(classId.status) || !validSession(makeupSessionId)) return false;
    const entry = studentConfirmations.find((item) => same(item.studentId, studentId));
    return entry?.status === "PENDING" || (superseded.has(String(event._id)) && !answered.has(`${event._id}:${classVersion(classId)}`));
  });
  return available.map((event) => ({ id: event._id, className: event.classId.className, title: event.originalSessionId.title, reason: event.reason,
    oldStart: event.originalSessionId.startDatetime, oldEnd: event.originalSessionId.endDatetime,
    newStart: event.makeupSessionId.startDatetime, newEnd: event.makeupSessionId.endDatetime }));
}

async function readSchedule(request, cls, session = null) {
  if (!cls || cls.isDeleted || cls.status === "CANCELLED") return { stale: true };
  if (request.scope === "CLASS") {
    const change = await ClassScheduleChange.findOne({ classId: cls._id, version: classVersion(cls) }).session(session).lean();
    return { stale: !["OPEN", "IN_PROGRESS"].includes(cls.status) || classVersion(cls) !== request.scheduleVersion,
      latestStart: change?.firstSessionAt };
  }
  let current = await Session.findById(request.effectiveSessionId).session(session).lean();
  const visited = new Set();
  while (current?.rescheduleMetadata?.rescheduledToSessionId && !visited.has(String(current._id))) {
    visited.add(String(current._id));
    current = await Session.findById(current.rescheduleMetadata.rescheduledToSessionId).session(session).lean();
  }
  return { stale: !validSession(current) || !same(current._id, request.effectiveSessionId) || +current.startDatetime !== +request.newStart ||
    +current.endDatetime !== +request.newEnd, latestStart: current?.startDatetime, latestEnd: current?.endDatetime };
}

async function decide(actorId, id, decision, now = new Date()) {
  if (!["APPROVED", "DECLINED"].includes(decision)) throw VALIDATION_ERROR("Chọn đồng ý hoặc từ chối yêu cầu hoàn tiền.");
  return connection.transaction(async (session) => {
    const request = await ScheduleRefundRequest.findById(getId(id)).session(session).lean();
    if (!request) throw missing();
    const link = await lockConfirmer(actorId, request.studentId, session);
    if (request.status === "SUPERSEDED") throw stale();
    if (request.status === decision && same(request.decisionBy, actorId)) return { id: request._id, status: request.status, refundId: request.refundCaseId };
    if (request.status !== "PENDING") throw statusConflict();
    const cls = await Class.findOneAndUpdate({ _id: request.classId, isDeleted: { $ne: true } },
      { $inc: { enrollmentDecisionRevision: 1 } }, { session, returnDocument: "after" }).lean();
    const enrollment = cls && await Enrollment.findOne({ _id: request.enrollmentId, studentId: request.studentId, classId: cls._id,
      enrollmentStatus: { $in: decisionEnrollmentStatuses(request.scope) } }).session(session).lean();
    if (!enrollment || (await readSchedule(request, cls, session)).stale) throw stale();
    return applyDecision(request, enrollment, cls, decision, actorId, link, now, session);
  });
}

async function view(request, { pendingStatus, actionsOnly } = {}) {
  const [cls, student, enrollment, refund] = await Promise.all([
    Class.findById(request.classId).select("className scheduleVersion status isDeleted").lean(),
    User.findById(request.studentId).select("studentProfile.fullName").lean(),
    Enrollment.findById(request.enrollmentId).lean(),
    request.refundCaseId ? RefundCase.findById(request.refundCaseId).select("caseNumber originalAmount eligibleAmount status").lean() : null,
  ]);
  if (actionsOnly && request.status === "PENDING" &&
    (!enrollment || !same(enrollment.studentId, request.studentId) || !same(enrollment.classId, request.classId) ||
      !decisionEnrollmentStatuses(request.scope).includes(enrollment.enrollmentStatus))) return null;
  const schedule = ["PENDING", "SUPERSEDED"].includes(request.status) ? await readSchedule(request, cls) : {};
  if (actionsOnly && schedule.stale) return null;
  const quote = refund ? { paid: toNum(refund.originalAmount), eligible: toNum(refund.eligibleAmount) } : enrollment &&
    await scheduleRefundQuote(enrollment, request.scope, null, request.refundSlotId);
  const status = request.status === "SUPERSEDED" ? "STALE" : request.status === "PENDING" ?
    schedule.stale ? "STALE" : pendingStatus || (await pendingState(request.studentId)).status : request.status;
  return { id: request._id, studentId: request.studentId, studentName: student?.studentProfile?.fullName,
    className: cls?.className, scope: request.scope, oldStart: request.oldStart, oldEnd: request.oldEnd, newStart: request.newStart,
    newEnd: request.newEnd, scheduleReason: request.scheduleReason, studentNote: request.studentNote,
    studentRespondBy: request.studentRespondBy, paid: quote?.paid ?? null, eligible: quote?.eligible ?? null,
    status, decisionAt: request.decisionAt, decisionBy: request.decisionBy, parentDecision: Boolean(request.familyLinkId),
    refund: refund && { id: refund._id, caseNumber: refund.caseNumber, status: refund.status },
    latestStart: schedule.latestStart, latestEnd: schedule.latestEnd, createdAt: request.createdAt };
}

async function list(studentId, paging) {
  const filter = studentId ? { studentId: getId(studentId) } : {};
  const [requests, total] = await Promise.all([
    ScheduleRefundRequest.find(filter).sort({ createdAt: -1 }).skip(paging.skip).limit(paging.pageSize).lean(),
    ScheduleRefundRequest.countDocuments(filter),
  ]);
  return { items: await Promise.all(requests.map((request) => view(request))), total };
}

async function listForParent(parentId, studentId, paging) {
  if (!await FamilyLink.exists({ parentId, studentId: getId(studentId), status: "LINKED" }) ||
    !await User.exists({ _id: studentId, role: "STUDENT", ...active })) throw missing();
  return list(studentId, paging);
}

async function listActionsForParent(parentId, studentId, paging) {
  const link = await family.assertLinkedChild(parentId, studentId);
  const access = await permissions.access("PARENT");
  const empty = { page: 1, items: [], total: 0 };
  if (!access.permissions.includes("parent.refund")) return empty;
  const { link: authority } = await confirmer(studentId);
  if (authority && !same(authority.parentId, parentId)) return empty;
  const pendingAction = authority ? "DECIDE" : await refundVerification.parentVerificationAction(link, studentId);
  if (!pendingAction) return empty;
  const pendingStatus = authority ? "WAITING_PARENT" : "WAITING_VERIFICATION";
  const requests = await ScheduleRefundRequest.find({ studentId, status: "PENDING" }).sort({ createdAt: -1, _id: -1 }).lean();
  const actions = await Promise.all(requests.map(async (request) => {
    const detail = await view(request, { pendingStatus, actionsOnly: true });
    if (detail?.status === pendingStatus) return { ...detail, action: pendingAction };
    return null;
  }));
  return family.pageChildItems(actions.filter(Boolean), paging);
}

async function detailForParent(parentId, id) {
  const request = await ScheduleRefundRequest.findById(getId(id)).lean();
  if (!request || !await FamilyLink.exists({ parentId, studentId: request.studentId, status: "LINKED" }) ||
    !await User.exists({ _id: request.studentId, role: "STUDENT", ...active })) throw missing();
  const detail = await view(request);
  const { link: authority } = await confirmer(request.studentId);
  return { ...detail, canDecide: detail.status === "WAITING_PARENT" && same(authority?.parentId, parentId) };
}

const supersede = (filter, session) => ScheduleRefundRequest.updateMany({ ...filter, status: "PENDING" },
  { $set: { status: "SUPERSEDED" } }, { session });

module.exports = { submitClass, classRequestStatus, respondSession, listSessionChanges, readNote, refundSlot, decide, list, listForParent, listActionsForParent,
  detailForParent, hasApprovedLeave, approvedStudentLeaves, supersede };
