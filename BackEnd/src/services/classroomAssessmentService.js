const mongoose = require("mongoose");
const { Session, Class, Enrollment, Assessment, AssessmentAttempt, User } = require("../models");
const { AppError, FORBIDDEN } = require("../utils/errors");
const clock = require("../utils/clock");
const demoAccess = require("./demoAccess");

const NOT_DELETED = { isDeleted: { $ne: true } };
const ACTIVE_ENROLLMENT = ["CONFIRMED"];
const notFound = () => new AppError("Không tìm thấy buổi học.", "SESSION_NOT_FOUND", 404);
const assertObjectId = (value, code, message) => {
  if (!mongoose.isValidObjectId(value)) throw new AppError(message, code, 400);
};

async function loadClassroomAccess(user, sessionId) {
  assertObjectId(sessionId, "SESSION_NOT_FOUND", "Bu\u1ed5i h\u1ecdc kh\u00f4ng h\u1ee3p l\u1ec7.");
  const session = await Session.findById(sessionId).lean();
  if (!session) throw notFound();
  const cls = await Class.findOne({ _id: session.classId, ...NOT_DELETED }).select("_id teacherId status isDemo").lean();
  if (!cls || String(cls.teacherId) !== String(session.teacherId)) throw notFound();
  if (Boolean(cls.isDemo) !== Boolean(session.isDemo)) throw notFound();

  if (user.role === "TEACHER") {
    if (String(session.teacherId) !== String(user.id) || String(cls.teacherId) !== String(user.id)) {
      throw FORBIDDEN("Ch\u1ec9 gi\u00e1o vi\u00ean ph\u1ee5 tr\u00e1ch l\u1edbp m\u1edbi \u0111\u01b0\u1ee3c \u0111i\u1ec1u h\u00e0nh b\u00e0i ki\u1ec3m tra trong bu\u1ed5i h\u1ecdc n\u00e0y.");
    }
    if (session.isDemo) await demoAccess.assertController(session, user.id);
    return { session, cls, isTeacher: true };
  }
  if (user.role === "STUDENT") {
    if (session.isDemo) {
      if (!await demoAccess.studentEligible(session, user.id, { live: true })) {
        throw FORBIDDEN("Ch\u1ec9 h\u1ecdc sinh \u0111\u00e3 ghi danh h\u1ee3p l\u1ec7 m\u1edbi \u0111\u01b0\u1ee3c l\u00e0m b\u00e0i ki\u1ec3m tra trong bu\u1ed5i demo.");
      }
      return { session, cls, isTeacher: false };
    }
    const enrollment = await Enrollment.exists({
      classId: cls._id,
      studentId: user.id,
      enrollmentStatus: { $in: ACTIVE_ENROLLMENT },
    });
    if (!enrollment) throw FORBIDDEN("Ch\u1ec9 h\u1ecdc sinh \u0111\u00e3 ghi danh h\u1ee3p l\u1ec7 m\u1edbi \u0111\u01b0\u1ee3c xem b\u00e0i ki\u1ec3m tra c\u1ee7a bu\u1ed5i h\u1ecdc.");
    return { session, cls, isTeacher: false };
  }
  throw FORBIDDEN("T\u00e0i kho\u1ea3n n\u00e0y kh\u00f4ng \u0111\u01b0\u1ee3c tham gia b\u00e0i ki\u1ec3m tra trong ph\u00f2ng h\u1ecdc.");
}

const presentAnnouncement = (assessment, announcement) => assessment ? ({
  id: String(assessment._id),
  title: assessment.title,
  status: assessment.status,
  openAt: assessment.openAt,
  closeAt: assessment.closeAt,
  durationMinutes: assessment.durationMinutes,
  questionCount: assessment.questionCount,
  startedAt: announcement.startedAt,
}) : null;

async function buildTeacherRoster(assessment, now) {
  const [enrollments, attempts] = await Promise.all([
    Enrollment.find({ classId: assessment.classId, enrollmentStatus: { $in: ACTIVE_ENROLLMENT } }).select("studentId").lean(),
    AssessmentAttempt.find({ assessmentId: assessment._id, isDemo: assessment.isDemo ? true : { $ne: true } }).sort({ attemptNumber: 1 }).lean(),
  ]);
  const studentIds = [...new Set(enrollments.map((row) => String(row.studentId)))];
  const users = studentIds.length
    ? await User.find({ _id: { $in: studentIds } }).select("studentProfile.fullName email").lean()
    : [];
  const names = new Map(users.map((student) => [String(student._id), student.studentProfile?.fullName || student.email || "Học sinh"]));
  const attemptsByStudent = new Map();
  for (const attempt of attempts) {
    const key = String(attempt.studentId);
    const rows = attemptsByStudent.get(key) || [];
    rows.push(attempt);
    attemptsByStudent.set(key, rows);
  }

  return studentIds.map((studentId) => {
    const studentAttempts = attemptsByStudent.get(studentId) || [];
    const latest = studentAttempts[studentAttempts.length - 1] || null;
    const answeredCount = latest
      ? (latest.answers || []).filter((answer) => Boolean(answer.selectedKey || answer.textAnswer?.trim())).length
      : 0;
    const remainingSeconds = latest?.status === "IN_PROGRESS"
      ? Math.max(0, Math.ceil((new Date(latest.serverExpiresAt).getTime() - now.getTime()) / 1000))
      : null;
    const warnings = (latest?.violations || []).slice(-8).map((violation) => ({
      type: violation.type,
      occurredAt: violation.occurredAt,
    }));
    return {
      student: { id: studentId, fullName: names.get(studentId) || "Học sinh" },
      status: latest ? (latest.status === "IN_PROGRESS" ? "IN_PROGRESS" : "SUBMITTED") : "NOT_STARTED",
      answeredCount,
      questionCount: latest?.questionSnapshot?.length || assessment.questionCount || 0,
      remainingSeconds,
      attemptsCount: studentAttempts.length,
      tabSwitchCount: latest?.tabSwitchCount || 0,
      fullscreenExitCount: latest?.fullscreenExitCount || 0,
      warningCount: (latest?.tabSwitchCount || 0) + (latest?.fullscreenExitCount || 0),
      latestWarningAt: warnings.at(-1)?.occurredAt || null,
      warnings,
    };
  });
}

async function getClassroomAssessment(user, sessionId) {
  const { session, cls, isTeacher } = await loadClassroomAccess(user, sessionId);
  const now = clock.getNow();
  const activeId = session.classroomAssessment?.assessmentId;
  const activeAssessment = activeId
    ? await Assessment.findOne({
        _id: activeId,
        classId: cls._id,
        sessionId: session._id,
        isDemo: session.isDemo ? true : { $ne: true },
        ...NOT_DELETED,
      }).select("_id classId title status openAt closeAt durationMinutes questionCount isDemo").lean()
    : null;

  if (!isTeacher) {
    return {
      sessionId: String(session._id),
      activeAssessment: presentAnnouncement(activeAssessment, session.classroomAssessment),
    };
  }

  const assessments = await Assessment.find({ classId: cls._id, sessionId: session._id,
    isDemo: session.isDemo ? true : { $ne: true }, ...NOT_DELETED })
    .select("_id title status openAt closeAt durationMinutes questionCount")
    .sort({ openAt: 1, createdAt: 1 })
    .lean();
  const items = assessments.map((assessment) => ({
    ...presentAnnouncement(assessment, { startedAt: null }),
    canAnnounce: session.status === "IN_PROGRESS" && ["LIVE", "GRACE_PERIOD"].includes(session.roomState) &&
      assessment.status === "PUBLISHED" && now >= new Date(assessment.openAt) && now < new Date(assessment.closeAt) &&
      Number(assessment.questionCount || 0) > 0,
  }));
  const roster = activeAssessment ? await buildTeacherRoster(activeAssessment, now) : [];
  return {
    sessionId: String(session._id),
    classId: String(cls._id),
    activeAssessment: presentAnnouncement(activeAssessment, session.classroomAssessment),
    assessments: items,
    roster,
  };
}

async function announceClassroomAssessment(user, sessionId, assessmentId) {
  if (user.role !== "TEACHER") throw FORBIDDEN("Chỉ giáo viên phụ trách lớp mới được bắt đầu bài kiểm tra.");
  assertObjectId(assessmentId, "ASSESSMENT_NOT_FOUND", "Bài kiểm tra không hợp lệ.");
  const { session, cls } = await loadClassroomAccess(user, sessionId);
  if (session.status !== "IN_PROGRESS" || !["LIVE", "GRACE_PERIOD"].includes(session.roomState)) {
    throw new AppError("Chỉ có thể bắt đầu bài kiểm tra khi buổi học đang diễn ra.", "SESSION_NOT_LIVE", 409);
  }
  const assessment = await Assessment.findOne({
    _id: assessmentId,
    classId: cls._id,
    sessionId: session._id,
    teacherId: user.id,
    isDemo: session.isDemo ? true : { $ne: true },
    status: "PUBLISHED",
    ...NOT_DELETED,
  }).select("_id title status openAt closeAt durationMinutes questionCount").lean();
  if (!assessment) throw new AppError("Chỉ có thể chọn bài kiểm tra đã xuất bản và thuộc đúng buổi học này.", "ASSESSMENT_NOT_AVAILABLE", 409);

  const now = clock.getNow();
  if (now < new Date(assessment.openAt) || now >= new Date(assessment.closeAt)) {
    throw new AppError("Bài kiểm tra hiện chưa mở hoặc đã đóng theo lịch.", "ASSESSMENT_OUTSIDE_WINDOW", 409);
  }
  if (!assessment.questionCount) throw new AppError("Bài kiểm tra chưa có câu hỏi.", "ASSESSMENT_NO_QUESTIONS", 409);

  const updated = await Session.findOneAndUpdate(
    { _id: session._id, teacherId: user.id, status: "IN_PROGRESS", roomState: { $in: ["LIVE", "GRACE_PERIOD"] } },
    { $set: { classroomAssessment: { assessmentId: assessment._id, startedBy: user.id, startedAt: now } } },
    { returnDocument: "after" }
  ).lean();
  if (!updated) throw new AppError("Buổi học không còn hoạt động.", "SESSION_NOT_LIVE", 409);
  return { activeAssessment: presentAnnouncement(assessment, updated.classroomAssessment) };
}

module.exports = { getClassroomAssessment, announceClassroomAssessment };
