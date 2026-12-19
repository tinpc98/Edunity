const mongoose = require("mongoose");
const { Class, ClassScheduleChange, ClassScheduleConsent, Enrollment, Session } = require("../models");
const { AppError } = require("../utils/errors");
const { validationError } = require("../utils/http");
const { HOUR_MS, policyFor } = require("../utils/classEnrollmentPolicy");
const { notify } = require("./notificationService");
const { scheduleRefundQuote } = require("./refundService");
const scheduleRefund = require("./scheduleRefundService");
const { runInTransaction } = require("./teacherClassService");

const unavailable = () => new AppError("Phiên bản lịch này đã hết hạn hoặc đã được xử lý.", "SCHEDULE_CONSENT_UNAVAILABLE", 409);
const notFound = () => new AppError("Không tìm thấy yêu cầu xác nhận lịch.", "SCHEDULE_CONSENT_NOT_FOUND", 404);

const listPending = async (studentId, now = new Date()) => {
  const items = await ClassScheduleConsent.find({ studentId, status: "PENDING", respondBy: { $gt: now } })
    .sort({ respondBy: 1 }).lean();
  const result = [];
  for (const consent of items) {
    const [cls, change, enrollment] = await Promise.all([
      Class.findOne({ _id: consent.classId, status: "OPEN", scheduleVersion: consent.version }).select("className").lean(),
      ClassScheduleChange.findById(consent.scheduleChangeId).lean(),
      Enrollment.findOne({ _id: consent.enrollmentId, studentId, enrollmentStatus: "CONFIRMED" }).lean(),
    ]);
    if (!cls || !change || !enrollment) continue;
    const { paid, eligible } = await scheduleRefundQuote(enrollment, "CLASS");
    result.push({
      id: consent._id, classId: consent.classId, enrollmentId: consent.enrollmentId, className: cls.className,
      version: consent.version, respondBy: consent.respondBy,
      previousFirstSessionAt: change.previousFirstSessionAt, firstSessionAt: change.firstSessionAt,
      reason: change.reason, sessions: change.sessions, paid, eligible,
      requiresParent: true,
    });
  }
  return result;
};

const actOnConsent = async (consentId, version, status, now, studentId = null, note) => {
  if (!mongoose.isObjectIdOrHexString(consentId)) throw notFound();
  return runInTransaction(async (session) => {
    const consent = await ClassScheduleConsent.findOne({
      _id: consentId, ...(studentId && { studentId }),
    }).session(session).lean();
    if (!consent) throw notFound();
    if (version !== consent.version) throw unavailable();
    if (status === "DECLINED" && consent.status !== "PENDING") {
      const request = await scheduleRefund.classRequestStatus(consent, session);
      if (request) return { ...request, version };
    }
    if (consent.status === status) return { status, version };
    const expired = status === "EXPIRED";
    if (consent.status !== "PENDING" || (expired ? consent.respondBy > now : consent.respondBy <= now)) throw unavailable();

    const cls = await Class.findOneAndUpdate({
      _id: consent.classId, status: "OPEN", scheduleVersion: version, isDeleted: { $ne: true },
    }, { $inc: { enrollmentDecisionRevision: 1 } }, { session, returnDocument: "after" }).lean();
    if (!cls) throw unavailable();
    const enrollment = await Enrollment.findOne({
      _id: consent.enrollmentId, studentId: consent.studentId, classId: cls._id, enrollmentStatus: "CONFIRMED",
    }).session(session).lean();
    if (!enrollment) throw unavailable();
    if (status === "DECLINED") return { ...await scheduleRefund.submitClass(enrollment, cls, consent, note, now, session), version };
    const finalStatus = expired ? "RETAINED" : status;
    const updated = await ClassScheduleConsent.updateOne({ _id: consent._id, status: "PENDING" },
      { $set: { status: finalStatus, respondedAt: now } }, { session });
    if (updated.modifiedCount !== 1) throw unavailable();
    await Enrollment.updateOne({ _id: enrollment._id }, { $set: { scheduleVersion: version } }, { session });
    await notify(consent.studentId,
      status === "ACCEPTED" ? "Đã đồng ý lịch học mới" : expired ? "Đã hết hạn xác nhận lịch mới" : "Đã từ chối lịch học mới",
      `Bạn vẫn giữ đăng ký lớp "${cls.className}" theo lịch mới.`,
      "CLASS_SCHEDULE_RESPONSE", { session, throwOnError: true, dedupeKey: `class-schedule-response:${consent._id}` });
    return { status: finalStatus, version };
  });
};

const respond = (studentId, consentId, body, now = new Date()) => {
  if (!Number.isInteger(body.version) || !["ACCEPTED", "DECLINED"].includes(body.decision)) {
    throw validationError("Chọn phản hồi và đúng phiên bản lịch học.");
  }
  return actOnConsent(consentId, body.version, body.decision, now, studentId, scheduleRefund.readNote(body.note));
};

const runScheduleConfirmations = async (now = new Date()) => {
  const pending = ClassScheduleConsent.find({ status: "PENDING" }).lean().cursor();
  let expired = 0;
  let reminded = 0;
  for await (const consent of pending) {
    try {
      if (consent.respondBy <= now) {
        await actOnConsent(consent._id, consent.version, "EXPIRED", now);
        expired++;
      } else {
        const cls = await Class.findOne({ _id: consent.classId, status: "OPEN", scheduleVersion: consent.version }).lean();
        if (!cls || consent.respondBy.getTime() - now.getTime() > policyFor(cls).responseHours * HOUR_MS / 2) continue;
        const sent = await notify(consent.studentId, "Sắp hết hạn xác nhận lịch học",
          `Hãy phản hồi lịch mới của lớp "${cls.className}" trong Đơn đăng ký của tôi.`,
          "CLASS_SCHEDULE_CONFIRMATION", { dedupeKey: `class-schedule-reminder:${consent._id}` });
        if (sent.success) reminded++;
      }
    } catch (error) {
      if (error.code !== "SCHEDULE_CONSENT_UNAVAILABLE") console.error("[classScheduleConsent]", String(consent._id), error.message);
    }
  }
  return { expired, reminded };
};

const sendEnrollmentReminders = async (now = new Date()) => {
  const candidates = Class.find({
    status: "OPEN", minimumEnrollment: { $gte: 1 }, enrollmentEnd: { $gt: now }, isDeleted: { $ne: true },
  }).lean().cursor();
  for await (const cls of candidates) {
    const first = await Session.findOne({ classId: cls._id, status: { $in: ["SCHEDULED", "WAITING"] }, lifecycleState: { $ne: "RESCHEDULED" } })
      .sort({ startDatetime: 1 }).select("startDatetime").lean();
    if (!first) continue;
    const hours = (first.startDatetime.getTime() - now.getTime()) / HOUR_MS;
    const window = [...policyFor(cls).reminderHours].sort((a, b) => a - b).find((offset) => hours <= offset);
    if (window === undefined) continue;
    const count = await require("./classEnrollmentService").confirmedCountOf(cls);
    if (count >= cls.minimumEnrollment) continue;
    await notify(cls.teacherId, "Lớp chưa đủ sĩ số",
      `Lớp "${cls.className}" có ${count}/${cls.minimumEnrollment} học viên hợp lệ. Hãy chọn phương án trước hạn chốt.`,
      "CLASS_LOW_ENROLLMENT_REMINDER", { dedupeKey: `class-enrollment-reminder:${cls._id}:${cls.scheduleVersion ?? 0}:${window}` });
  }
};

module.exports = { listPending, respond, runScheduleConfirmations, sendEnrollmentReminders };
