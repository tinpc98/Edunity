const { randomUUID } = require("node:crypto");
const { connection, isObjectIdOrHexString } = require("mongoose");
const { Class, Course, DemoConfiguration, Session, SessionAttendance, User } = require("../models");
const { AppError, FORBIDDEN } = require("../utils/errors");
const { paged, validationError } = require("../utils/http");
const { isDemoModeEnabled } = require("../config/env");
const locks = require("../jobs/jobLock");
const video = require("./videoProvider");
const { getVerifiedTeacher } = require("./teacherClassService");
const { DEMO_ID, hasController, isLive, assertEnabled, assertDemoSession, studentEligible } = require("./demoAccess");

const conflict = (message) => new AppError(message, "DEMO_CONFLICT", 409);
const finished = (lesson) => lesson && (["COMPLETED", "CANCELLED"].includes(lesson.status) || lesson.roomState === "ENDED");
const abandoned = (config, lesson) => lesson?.status === "WAITING" && !hasController(config, lesson.teacherId);

async function exclusive(work) {
  const result = await locks.runExclusive("edunity-demo-control", 60_000, async (lease) => {
    try { return { value: await work(lease) }; } catch (error) { return { failure: error }; }
  }, randomUUID(), { heartbeatIntervalMs: 10_000 });
  if (result.failure) throw result.failure;
  if (!Object.hasOwn(result, "value")) throw conflict("Đang xử lý thay đổi cho lớp demo. Hãy thử lại.");
  return result.value;
}

const getConfig = () => DemoConfiguration.findById(DEMO_ID).lean();
const getCurrent = (config) => config?.sessionId ? Session.findById(config.sessionId).lean() : null;
const courseFilter = { status: "ACTIVE", isDeleted: { $ne: true } };
const displaySession = (lesson) => lesson && ({
  id: lesson._id, title: lesson.title, teacherId: lesson.teacherId, startDatetime: lesson.startDatetime,
  endDatetime: lesson.endDatetime, actualStartAt: lesson.actualStartAt, actualEndAt: lesson.actualEndAt,
  status: lesson.status, roomState: lesson.roomState,
});

async function status(user) {
  if (!isDemoModeEnabled()) return { enabled: false, configured: false };
  const config = await getConfig();
  if (!config) return { enabled: true, configured: false };
  const cls = await Class.findOne({ _id: config.classId, isDemo: true, isDeleted: { $ne: true } }).lean();
  if (!cls) return { enabled: true, configured: false };
  const session = await getCurrent(config);
  if (session) await assertDemoSession(session);
  const canJoin = user.role === "STUDENT" && isLive(session) &&
    await studentEligible(session, user.id, { live: true });
  return {
    enabled: true, configured: true,
    classId: cls._id, className: cls.className, durationMinutes: config.durationMinutes,
    state: finished(session) ? "COMPLETED" : isLive(session) ? "LIVE" : "READY",
    canPrepare: !session || finished(session) || abandoned(config, session),
    canControl: user.role === "TEACHER" && Boolean(hasController(config, user.id)),
    canJoin,
    session: displaySession(session),
    ...(user.role === "ADMIN" && { courseId: cls.courseId, controllerIds: config.controllerIds }),
  };
}

const requireLease = async (lease, session) => {
  if (!await lease.verifyOwnership(session)) throw conflict("Quyền xử lý demo đã thay đổi. Hãy thử lại.");
};

async function configure(user, body) {
  assertEnabled();
  const { controllerIds, courseId, durationMinutes } = body;
  if (!Array.isArray(controllerIds) || controllerIds.some((id) => !isObjectIdOrHexString(id)) ||
    !Number.isInteger(durationMinutes) || durationMinutes < 15 || durationMinutes > 180) {
    throw validationError("Chọn giáo viên điều khiển và thời lượng từ 15 đến 180 phút.");
  }
  const ids = [...new Set(controllerIds.map(String))];
  for (const id of ids) await getVerifiedTeacher(id);
  return exclusive(async (lease) => {
    const existing = await getConfig();
    if (existing && courseId && String((await Class.findById(existing.classId).select("courseId")).courseId) !== String(courseId)) {
      throw conflict("Khóa học của lớp demo đã được thiết lập.");
    }
    await connection.transaction(async (dbSession) => {
      await requireLease(lease, dbSession);
      if (existing) {
        await DemoConfiguration.updateOne({ _id: DEMO_ID }, { $set: { controllerIds: ids, durationMinutes } }, { session: dbSession });
        return;
      }
      if (!ids.length || !isObjectIdOrHexString(courseId)) throw validationError("Chọn khóa học và ít nhất một giáo viên để tạo lớp demo.");
      const course = await Course.findOne({ _id: courseId, ...courseFilter }).session(dbSession).lean();
      if (!course) throw validationError("Khóa học demo phải đang hoạt động.");
      const teacher = await User.findById(ids[0]).session(dbSession).lean();
      const [cls] = await Class.create([{
        courseId, courseTitle: course.title, subjectId: course.subjectId, categoryId: course.categoryId,
        gradeLevel: course.gradeLevel, level: course.level, teacherId: teacher._id, teacherName: teacher.teacherProfile.fullName,
        className: "Lớp học trải nghiệm Edunity", classType: "FREE", price: 0, capacity: 100, status: "DRAFT", isDemo: true,
      }], { session: dbSession });
      await DemoConfiguration.create([{ _id: DEMO_ID, classId: cls._id, controllerIds: ids, durationMinutes }], { session: dbSession });
    });
    return status(user);
  });
}

async function createNext(config, teacherId, lease, previous) {
  const cls = await Class.findOne({ _id: config.classId, isDemo: true, isDeleted: { $ne: true } }).lean();
  if (!cls) throw conflict("Lớp demo chưa được thiết lập.");
  return connection.transaction(async (dbSession) => {
    await requireLease(lease, dbSession);
    const now = new Date();
    if (abandoned(config, previous)) {
      const result = await Session.updateOne({ _id: previous._id, classId: cls._id, isDemo: true, status: "WAITING" }, {
        $set: { status: "CANCELLED", roomState: "ENDED", lifecycleState: "CANCELLED", actualEndAt: now, endReason: "ADMIN_CANCELLED" },
      }, { session: dbSession });
      if (!result.modifiedCount) throw conflict("Buổi demo đã thay đổi.");
    }
    const [lesson] = await Session.create([{
      classId: cls._id, className: cls.className, teacherId, title: "Buổi học trải nghiệm Edunity",
      isDemo: true, demoDurationMinutes: config.durationMinutes, startDatetime: now,
      endDatetime: new Date(now.getTime() + config.durationMinutes * 60_000),
      status: "WAITING", roomState: "WAITING", lifecycleState: "WAITING",
    }], { session: dbSession });
    await DemoConfiguration.updateOne({ _id: DEMO_ID }, { $set: { sessionId: lesson._id } }, { session: dbSession });
    return displaySession(lesson);
  });
}

async function requireReplaceableRoom(config, current) {
  if (!current) return;
  if (!finished(current) && !abandoned(config, current)) throw conflict("Buổi demo hiện tại chưa kết thúc.");
  await assertDemoSession(current);
  if (!current.meetingRoomId) return;
  const participants = await video.listRoomParticipants(current.meetingRoomId);
  if (!participants || participants.length) throw conflict("Chưa xác nhận được phòng demo cũ đã trống.");
}

async function reserve(teacherId) {
  assertEnabled();
  return exclusive(async (lease) => {
    const config = await getConfig();
    if (!hasController(config, teacherId)) throw FORBIDDEN("Bạn chưa được chỉ định điều khiển demo.");
    await getVerifiedTeacher(teacherId);
    if (video.getProviderName() !== "LIVEKIT") throw new AppError("Cần cấu hình LiveKit cho lớp demo.", "VIDEO_PROVIDER_UNAVAILABLE", 503);
    const current = await getCurrent(config);
    if (current && !finished(current) && !abandoned(config, current)) {
      await assertDemoSession(current);
      if (String(current.teacherId) !== String(teacherId)) throw conflict("Buổi demo đang thuộc một giáo viên khác.");
      return displaySession(current);
    }
    await requireReplaceableRoom(config, current);
    return createNext(config, teacherId, lease, current);
  });
}

async function prepare(teacherId) {
  assertEnabled();
  if (!isObjectIdOrHexString(teacherId)) throw validationError("Chọn giáo viên phụ trách buổi demo tiếp theo.");
  return exclusive(async (lease) => {
    const config = await getConfig();
    if (!hasController(config, teacherId)) throw validationError("Giáo viên chưa được chỉ định điều khiển demo.");
    await getVerifiedTeacher(teacherId);
    const current = await getCurrent(config);
    await requireReplaceableRoom(config, current);
    return createNext(config, teacherId, lease, current);
  });
}

async function history(paging) {
  assertEnabled();
  const config = await getConfig();
  if (!config) return paged([], 0, paging);
  const filter = { classId: config.classId, isDemo: true };
  const [items, total] = await Promise.all([
    Session.find(filter).sort({ _id: -1 }).skip(paging.skip).limit(paging.pageSize).lean(), Session.countDocuments(filter),
  ]);
  return paged(items.map(displaySession), total, paging);
}

async function participants(sessionId, paging) {
  assertEnabled();
  if (!isObjectIdOrHexString(sessionId)) throw validationError("Buổi demo không hợp lệ.");
  const lesson = await Session.findOne({ _id: sessionId, isDemo: true }).lean();
  if (!lesson) throw new AppError("Không tìm thấy buổi demo.", "DEMO_NOT_CONFIGURED", 404);
  await assertDemoSession(lesson);
  const filter = { sessionId, hasVerifiedConnection: true };
  const [items, total] = await Promise.all([
    SessionAttendance.find(filter).select("studentId attendanceStatus attendancePercentage isCurrentlyConnected")
      .populate("studentId", "studentProfile.fullName").sort({ _id: 1 }).skip(paging.skip).limit(paging.pageSize).lean(),
    SessionAttendance.countDocuments(filter),
  ]);
  return paged(items, total, paging);
}

module.exports = { exclusive, status, configure, reserve, prepare, history, participants };
