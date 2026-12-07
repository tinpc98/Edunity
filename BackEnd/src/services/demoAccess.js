const { Class, DemoConfiguration, Enrollment, SessionAttendance, User } = require("../models");
const { AppError, FORBIDDEN } = require("../utils/errors");

const DEMO_ID = "system";
const isLive = (lesson) => lesson?.status === "IN_PROGRESS" && lesson.roomState === "LIVE";
const hasController = (config, teacherId) => config?.controllerIds.some((id) => String(id) === String(teacherId));
const activeUser = (id, role) => User.exists({ _id: id, role, status: "ACTIVE", isDeleted: { $ne: true } });

async function assertDemoSession(lesson, dbSession = null) {
  const config = await DemoConfiguration.findOne({ _id: DEMO_ID, classId: lesson.classId }).session(dbSession).lean();
  if (!lesson.isDemo || !config || !await Class.exists({ _id: lesson.classId, isDemo: true, isDeleted: { $ne: true } }).session(dbSession)) {
    throw new AppError("Không tìm thấy buổi demo hợp lệ.", "DEMO_NOT_CONFIGURED", 404);
  }
  return config;
}

async function assertController(lesson, teacherId, allowHistory = false) {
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
  const config = await assertDemoSession(lesson, dbSession);
  if (live && (!lesson.actualStartAt || !["IN_PROGRESS", "INTERRUPTED"].includes(lesson.status) ||
    ["ENDED", "CANCELLED"].includes(lesson.roomState) || String(config.sessionId) !== String(lesson._id))) return false;
  return activeUser(studentId, "STUDENT").session(dbSession);
}

const attendanceRoster = (lesson, dbSession = null) => (lesson.isDemo
  ? SessionAttendance.find({ sessionId: lesson._id })
  : Enrollment.find({ classId: lesson.classId, enrollmentStatus: "CONFIRMED" }))
  .select("studentId").session(dbSession).lean();

module.exports = { DEMO_ID, isLive, hasController, activeUser, assertDemoSession, assertController, studentEligible, attendanceRoster };
