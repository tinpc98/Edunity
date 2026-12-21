const { Class, DemoConfiguration, Enrollment, SessionAttendance, User } = require("../models");
const { AppError, FORBIDDEN } = require("../utils/errors");
const { isDemoModeEnabled } = require("../config/env");

const DEMO_ID = "system";
const isLive = (lesson) => lesson?.status === "IN_PROGRESS" && lesson.roomState === "LIVE";
const isFinished = (lesson) => Boolean(lesson && (["COMPLETED", "CANCELLED"].includes(lesson.status) || lesson.roomState === "ENDED"));
const hasController = (config, teacherId) => config?.controllerIds.some((id) => String(id) === String(teacherId));
const classScope = (classId, includePrevious) => includePrevious
  ? { $or: [{ classId }, { previousClassIds: classId }] }
  : { classId };
const activeUser = (id, role) => User.exists({ _id: id, role, status: "ACTIVE", isDeleted: { $ne: true } });
const assertEnabled = () => {
  if (!isDemoModeEnabled()) throw FORBIDDEN("Demo Mode is disabled on this backend");
};

async function getStudentEnrollment(classId, studentId, dbSession = null) {
  assertEnabled();
  const [config, cls, user, enrollment] = await Promise.all([
    DemoConfiguration.findOne({ _id: DEMO_ID, ...classScope(classId, true) }).session(dbSession).lean(),
    Class.findOne({ _id: classId, isDemo: true, isDeleted: { $ne: true } }).select("_id").session(dbSession).lean(),
    activeUser(studentId, "STUDENT").session(dbSession),
    Enrollment.findOne({ classId, studentId, enrollmentStatus: "CONFIRMED" }).session(dbSession).lean(),
  ]);
  return config && cls && user && enrollment ? enrollment : null;
}

async function assertDemoSession(lesson, dbSession = null) {
  const config = await DemoConfiguration.findOne({ _id: DEMO_ID, ...classScope(lesson.classId, isFinished(lesson)) }).session(dbSession).lean();
  if (!lesson.isDemo || !config || !await Class.exists({ _id: lesson.classId, isDemo: true, isDeleted: { $ne: true } }).session(dbSession)) {
    throw new AppError("Không tìm thấy buổi demo hợp lệ.", "DEMO_NOT_CONFIGURED", 404);
  }
  return config;
}

async function assertController(lesson, teacherId, allowHistory = false) {
  assertEnabled();
  const config = await assertDemoSession(lesson);
  if (String(lesson.teacherId) !== String(teacherId) || !hasController(config, teacherId) ||
    (!allowHistory && String(config.sessionId) !== String(lesson._id))) throw FORBIDDEN("Bạn không điều khiển buổi demo này.");
  return config;
}

async function studentEligible(lesson, studentId, options = {}) {
  const { dbSession = null, schedule = false, allowCompleted = false, live = false } = options;
  if (!lesson.isDemo) return Enrollment.exists({
    classId: lesson.classId, studentId,
    enrollmentStatus: allowCompleted ? { $in: ["CONFIRMED", "COMPLETED"] } : "CONFIRMED",
    ...(schedule && lesson.scheduleVersion > 0 && { scheduleVersion: lesson.scheduleVersion }),
  }).session(dbSession);
  assertEnabled();
  const config = await assertDemoSession(lesson, dbSession);
  if (live && (!lesson.actualStartAt || !["IN_PROGRESS", "INTERRUPTED"].includes(lesson.status) ||
    ["ENDED", "CANCELLED"].includes(lesson.roomState) || String(config.sessionId) !== String(lesson._id))) return false;
  return Boolean(await getStudentEnrollment(lesson.classId, studentId, dbSession));
}

const attendanceRoster = (lesson, dbSession = null) => (lesson.isDemo
  ? SessionAttendance.find({ sessionId: lesson._id })
  : Enrollment.find({ classId: lesson.classId, enrollmentStatus: "CONFIRMED" }))
  .select("studentId").session(dbSession).lean();

module.exports = { DEMO_ID, isLive, isFinished, hasController, activeUser, assertEnabled, assertDemoSession, assertController, getStudentEnrollment, studentEligible, attendanceRoster };
