const mongoose = require("mongoose");
const { Enrollment, Session, SessionPresenceCheck, SessionPresenceInterval, User } = require("../models");
const demoAccess = require("./demoAccess");
const { AppError, FORBIDDEN } = require("../utils/errors");
const { assertId, paged } = require("../utils/http");
const { freshPresenceFilter } = require("./sessionPresenceService");

const liveStates = ["LIVE", "GRACE_PERIOD"];
const isLive = (lesson) => lesson.status === "IN_PROGRESS" && liveStates.includes(lesson.roomState);
const eligible = (lesson, studentId, dbSession = null) => demoAccess.studentEligible(lesson, studentId, { dbSession, schedule: true });

async function getLesson(sessionId, teacherId) {
  assertId(sessionId, "Session not found", "SESSION_NOT_FOUND");
  const lesson = await Session.findById(sessionId).lean();
  if (!lesson) throw new AppError("Session not found", "SESSION_NOT_FOUND", 404);
  if (teacherId && String(lesson.teacherId) !== String(teacherId)) throw FORBIDDEN("Bạn không quản lý buổi học này.");
  if (teacherId && lesson.isDemo) await demoAccess.assertController(lesson, teacherId);
  return lesson;
}

const notOpen = () => new AppError("Lượt kiểm tra hiện diện đã đóng hoặc buổi học chưa bắt đầu.", "PRESENCE_CHECK_CLOSED", 409);

// The session write serializes new rounds and confirmations with the room ending.
async function duringLiveSession(lesson, action) {
  return mongoose.connection.transaction(async (dbSession) => {
    const current = await Session.findOneAndUpdate({
      _id: lesson._id, status: "IN_PROGRESS", roomState: { $in: liveStates },
    }, { $inc: { __v: 1 } }, { session: dbSession }).lean();
    if (!current) throw notOpen();
    return action(current, dbSession);
  });
}

async function list(teacherId, sessionId, paging) {
  const lesson = await getLesson(sessionId, teacherId);
  const filter = { sessionId: lesson._id };
  const [checks, total] = await Promise.all([
    SessionPresenceCheck.find(filter).sort({ openedAt: -1, _id: -1 }).skip(paging.skip).limit(paging.pageSize)
      .populate("recipients.studentId", "studentProfile.fullName").lean(),
    SessionPresenceCheck.countDocuments(filter),
  ]);
  return paged(checks.map((check) => ({ ...check, closedAt: check.closedAt || lesson.actualEndAt || null })), total, paging);
}

async function open(teacherId, sessionId) {
  const lesson = await getLesson(sessionId, teacherId);
  return duringLiveSession(lesson, async (current, dbSession) => {
    const filter = { sessionId: current._id, closedAt: null };
    const existing = await SessionPresenceCheck.findOne(filter).session(dbSession).lean();
    if (existing) return existing;

    const now = new Date();
    const connections = await SessionPresenceInterval.find({
      sessionId: current._id, role: "STUDENT", ...freshPresenceFilter(now),
    }).select("userId").session(dbSession).lean();
    const studentIds = [...new Set(connections.map(({ userId }) => String(userId)))];
    const enrollments = current.isDemo
      ? (await User.find({ _id: { $in: studentIds }, role: "STUDENT", status: "ACTIVE", isDeleted: { $ne: true } })
        .select("_id").session(dbSession).lean()).map(({ _id }) => ({ studentId: _id }))
      : await Enrollment.find({
      classId: current.classId, studentId: { $in: studentIds }, enrollmentStatus: "CONFIRMED",
      ...(current.scheduleVersion > 0 && { scheduleVersion: current.scheduleVersion }),
    }).select("studentId").session(dbSession).lean();
    if (!enrollments.length) {
      throw new AppError("Chưa ghi nhận học sinh nào đang kết nối trong phòng.", "PRESENCE_CHECK_NO_STUDENTS", 409);
    }
    const [check] = await SessionPresenceCheck.create([{
      sessionId: current._id, openedBy: teacherId, openedAt: now,
      recipients: enrollments.map(({ studentId }) => ({ studentId })),
    }], { session: dbSession });
    return check;
  });
}

async function close(teacherId, sessionId, checkId) {
  const lesson = await getLesson(sessionId, teacherId);
  assertId(checkId, "Presence check not found", "PRESENCE_CHECK_NOT_FOUND");
  const filter = { _id: checkId, sessionId: lesson._id };
  const closed = await SessionPresenceCheck.findOneAndUpdate({ ...filter, closedAt: null }, {
    $set: { closedAt: lesson.actualEndAt || new Date() },
  }, { returnDocument: "after" }).lean() || await SessionPresenceCheck.findOne(filter).lean();
  if (!closed) throw new AppError("Presence check not found", "PRESENCE_CHECK_NOT_FOUND", 404);
  return closed;
}

const studentView = (check, studentId) => check && ({
  id: check._id, openedAt: check.openedAt,
  confirmedAt: check.recipients.find((row) => String(row.studentId) === String(studentId))?.confirmedAt ?? null,
});

async function active(studentId, sessionId) {
  const lesson = await getLesson(sessionId);
  if (!await eligible(lesson, studentId)) throw FORBIDDEN("Bạn chưa ghi danh vào lớp này.");
  if (!isLive(lesson)) return null;
  const check = await SessionPresenceCheck.findOne({ sessionId: lesson._id, closedAt: null, "recipients.studentId": studentId })
    .select("openedAt recipients").lean();
  return studentView(check, studentId);
}

async function confirm(studentId, sessionId, checkId) {
  const lesson = await getLesson(sessionId);
  assertId(checkId, "Presence check not found", "PRESENCE_CHECK_NOT_FOUND");
  return duringLiveSession(lesson, async (current, dbSession) => {
    if (!await eligible(current, studentId, dbSession)) throw FORBIDDEN("Bạn chưa ghi danh vào lớp này.");
    const filter = { _id: checkId, sessionId: current._id, closedAt: null };
    const existing = await SessionPresenceCheck.findOne({ ...filter, "recipients.studentId": studentId })
      .select("openedAt recipients").session(dbSession).lean();
    if (!existing) throw notOpen();
    const response = studentView(existing, studentId);
    if (response.confirmedAt) return response;
    const now = new Date();
    if (!await SessionPresenceInterval.exists({ sessionId: current._id, userId: studentId, role: "STUDENT",
      ...freshPresenceFilter(now),
    }).session(dbSession)) {
      throw new AppError("Hãy kết nối lại phòng học để xác nhận hiện diện.", "PRESENCE_CHECK_NOT_CONNECTED", 409);
    }
    const updated = await SessionPresenceCheck.findOneAndUpdate({
      ...filter, recipients: { $elemMatch: { studentId, confirmedAt: null } },
    }, { $set: { "recipients.$.confirmedAt": now } }, { session: dbSession, returnDocument: "after" })
      .select("openedAt recipients").lean();
    if (!updated) throw notOpen();
    return studentView(updated, studentId);
  });
}

const closeForSession = (sessionId, closedAt, session = null) => SessionPresenceCheck.updateMany({
  sessionId, closedAt: null,
}, { $set: { closedAt } }, { session });

module.exports = { list, open, close, active, confirm, closeForSession };
