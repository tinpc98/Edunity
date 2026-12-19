const mongoose = require("mongoose");
const { Class, CurriculumUnit, Session, SessionAttendance, SyllabusVersion } = require("../models");
const { AppError, FORBIDDEN } = require("../utils/errors");
const { assertId, validationError } = require("../utils/http");
const { audit } = require("./auditService");
const { authorizeLearning, isClassTeacher, loadLearningClass } = require("./learningAccess");
const { readClassSnapshot } = require("./syllabusService");
const { runInTeacherScheduleTx } = require("../utils/teacherScheduleLock");

const sessionMissing = () => new AppError("Không tìm thấy buổi học.", "SESSION_NOT_FOUND", 404);
const selectedLearning = "+learningDraft +publishedLearning +learningRevision";
const sessionFields = `classId teacherId title status isDemo sessionNumber startDatetime endDatetime contents ${selectedLearning}`;
const materialCount = (lesson, owner) => (lesson.contents || []).filter((file) => file.type === "MATERIAL" && (owner || !file.draft)).length;
const notDeleted = { isDeleted: { $ne: true } };

async function findSession(id, projection) {
  assertId(id, "Không tìm thấy buổi học.", "SESSION_NOT_FOUND");
  const lesson = await Session.findById(id).select(projection).lean();
  if (!lesson) throw sessionMissing();
  return lesson;
}

function text(value, maximum) {
  if (value === undefined) return "";
  if (typeof value !== "string" || value.trim().length > maximum) throw validationError(`Nội dung vượt giới hạn ${maximum} ký tự hoặc không hợp lệ.`);
  return value.trim();
}

function unitQuery(cls, unitId) {
  if (!cls.syllabusVersionId || !mongoose.isObjectIdOrHexString(unitId)) throw validationError("Chuyên đề phải thuộc phiên bản đề cương của lớp.");
  return { _id: unitId, syllabusVersionId: cls.syllabusVersionId, courseId: cls.courseId, ...notDeleted };
}

async function saveSessionLearning(teacherId, sessionId, body) {
  await require("./teacherClassService").getVerifiedTeacher(teacherId);
  const previous = await findSession(sessionId, "teacherId classId");
  if (String(previous.teacherId) !== String(teacherId)) throw FORBIDDEN("Bạn chỉ được chỉnh sửa nội dung lớp mình dạy.");
  if (!body || typeof body !== "object" || (!Number.isInteger(body.revision) || body.revision < 0) ||
    (body.publish !== undefined && typeof body.publish !== "boolean")) throw validationError("Phiên bản nội dung buổi học không hợp lệ.");
  const data = {
    title: text(body.title, 200), content: text(body.content, 12000), preparation: text(body.preparation, 3000), review: text(body.review, 3000),
    curriculumUnitId: body.curriculumUnitId ?? null,
  };
  return runInTeacherScheduleTx(teacherId, async (dbSession) => {
    const lesson = await Session.findById(sessionId).select(selectedLearning).session(dbSession);
    if (!lesson) throw sessionMissing();
    const cls = await Class.findOne({ _id: lesson.classId, ...notDeleted }).session(dbSession).lean();
    assertEditable(teacherId, cls, lesson);
    if (body.revision !== (lesson.learningRevision || 0)) throw new AppError("Nội dung đã thay đổi. Hãy tải lại trước khi lưu.", "LEARNING_REVISION_CONFLICT", 409);
    await assertUnit(cls, data.curriculumUnitId, dbSession);
    lesson.learningDraft = data;
    if (body.publish) {
      lesson.publishedLearning = { ...data, publishedAt: new Date() };
      for (const file of lesson.contents) if (file.type === "MATERIAL" && file.draft) file.draft = false;
    }
    lesson.learningRevision = body.revision + 1;
    await lesson.save({ session: dbSession });
    return { revision: lesson.learningRevision, publishedAt: lesson.publishedLearning?.publishedAt ?? null };
  });
}

function assertEditable(teacherId, cls, lesson) {
  if (!cls || !isClassTeacher({ role: "TEACHER", id: teacherId }, cls)) throw FORBIDDEN("Bạn chỉ được chỉnh sửa nội dung lớp mình dạy.");
  if (cls.isDemo || lesson.isDemo || lesson.status === "CANCELLED" || lesson.rescheduleMetadata?.rescheduledToSessionId ||
    ["CANCELLED", "REJECTED", "PENDING_APPROVAL"].includes(cls.status)) {
    throw new AppError("Buổi học không thể chỉnh sửa nội dung.", "SESSION_NOT_EDITABLE", 409);
  }
}

async function assertUnit(cls, id, session) {
  if (id !== null && !await CurriculumUnit.exists(unitQuery(cls, id)).session(session)) {
    throw new AppError("Chuyên đề phải thuộc phiên bản đề cương của lớp.", "CURRICULUM_UNIT_MISMATCH", 400);
  }
}

async function updateSessionUnitMapping(teacherId, classId, mappings) {
  await require("./teacherClassService").getVerifiedTeacher(teacherId);
  assertId(classId, "Không tìm thấy lớp học.", "CLASS_NOT_FOUND");
  if (!Array.isArray(mappings) || !mappings.length || mappings.length > 100) throw validationError("Danh sách gắn chuyên đề không hợp lệ.");
  const unique = new Set();
  for (const row of mappings) {
    if (!mongoose.isObjectIdOrHexString(row?.sessionId) || unique.has(row.sessionId)) throw validationError("Mỗi buổi học chỉ được xuất hiện một lần.");
    unique.add(row.sessionId);
  }
  return runInTeacherScheduleTx(teacherId, async (dbSession) => {
    const cls = await Class.findOne({ _id: classId, ...notDeleted }).session(dbSession).lean();
    for (const { sessionId, curriculumUnitId = null } of mappings) {
      const lesson = await Session.findOne({ _id: sessionId, classId }).select(selectedLearning).session(dbSession);
      if (!lesson) throw sessionMissing();
      assertEditable(teacherId, cls, lesson);
      await assertUnit(cls, curriculumUnitId, dbSession);
      lesson.learningDraft = { ...(lesson.learningDraft || lesson.publishedLearning)?.toObject(), curriculumUnitId, publishedAt: undefined };
      lesson.learningRevision = (lesson.learningRevision || 0) + 1;
      await lesson.save({ session: dbSession });
    }
    return { updatedCount: mappings.length };
  });
}

async function getSessionLearning(user, id, studentId) {
  const lesson = await findSession(id, sessionFields);
  const cls = await loadLearningClass(lesson.classId);
  const { enrollment, canReadDraft } = await authorizeLearning(user, cls, { studentId, lesson });
  const content = (canReadDraft && lesson.learningDraft) || lesson.publishedLearning || null;
  const unit = content?.curriculumUnitId && cls.syllabusVersionId ? await CurriculumUnit.findOne(unitQuery(cls, content.curriculumUnitId))
    .select("title chapter learningObjectives objectives skills").lean() : null;
  const attendance = enrollment ? await SessionAttendance.findOne({ sessionId: lesson._id, studentId: enrollment.studentId })
    .select("attendanceStatus finalizedAt").lean() : null;
  return { id: lesson._id, title: lesson.title, status: lesson.status, startDatetime: lesson.startDatetime, endDatetime: lesson.endDatetime,
    content, unit, publishedAt: lesson.publishedLearning?.publishedAt ?? null,
    attendance: attendance?.finalizedAt ? attendance.attendanceStatus : null,
    ...(canReadDraft && { revision: lesson.learningRevision || 0 }) };
}

async function curriculumOverview(user, classId, studentId, brief = false) {
  const cls = await loadLearningClass(classId);
  const { canReadDraft, enrollment } = await authorizeLearning(user, cls, { studentId });
  brief = brief && canReadDraft;
  const [snapshot, lessons] = await Promise.all([
    !brief && cls.syllabusVersionId ? readClassSnapshot(cls) : null,
    Session.find({ classId, isDemo: cls.isDemo ? true : { $ne: true },
      ...(!brief && { status: { $ne: "CANCELLED" }, "rescheduleMetadata.rescheduledToSessionId": null }) })
      .select(sessionFields).sort({ startDatetime: 1, _id: 1 }).lean(),
  ]);
  const { Assignment, Assessment } = require("../models");
  const assignmentFilter = {
    classId: cls._id,
    isDeleted: { $ne: true },
    ...(canReadDraft || user.role === "ADMIN"
      ? {}
      : { status: { $in: ["PUBLISHED", "CLOSED"] }, $or: [{ publishAt: null }, { publishAt: { $lte: new Date() } }] }),
  };
  const assessmentFilter = {
    classId: cls._id,
    isDeleted: { $ne: true },
    ...(canReadDraft || user.role === "ADMIN" ? {} : { status: { $in: ["PUBLISHED", "CLOSED"] } }),
  };
  const [classAssignments, classAssessments] = await Promise.all([
    Assignment.find(assignmentFilter).select("sessionId curriculumUnitId").lean(),
    Assessment.find(assessmentFilter).select("sessionId curriculumUnitId").lean(),
  ]);
  const assignmentsBySession = new Map();
  for (const a of classAssignments) {
    if (a.sessionId) {
      const key = String(a.sessionId);
      assignmentsBySession.set(key, (assignmentsBySession.get(key) || 0) + 1);
    }
  }
  const assessmentsBySession = new Map();
  for (const a of classAssessments) {
    if (a.sessionId) {
      const key = String(a.sessionId);
      assessmentsBySession.set(key, (assessmentsBySession.get(key) || 0) + 1);
    }
  }
  const attendance = enrollment && !cls.isDemo ? await SessionAttendance.find({ studentId: enrollment.studentId,
    sessionId: { $in: lessons.map(({ _id }) => _id) }, finalizedAt: { $type: "date" } }).select("sessionId attendanceStatus").lean() : [];
  const attendanceBySession = new Map(attendance.map((entry) => [String(entry.sessionId), entry.attendanceStatus]));
  const units = (snapshot?.units || []).map((unit) => ({ ...unit, sessions: [] }));
  const byUnit = new Map(units.map((unit) => [String(unit._id), unit]));
  const unmappedSessions = [];
  const sessions = lessons.map((lesson) => {
    const content = (canReadDraft && lesson.learningDraft) || lesson.publishedLearning;
    const unit = byUnit.get(String(content?.curriculumUnitId));
    const item = { id: lesson._id, title: content?.title || lesson.title, status: lesson.status, sessionNumber: lesson.sessionNumber,
      startDatetime: lesson.startDatetime, materialsCount: materialCount(lesson, canReadDraft),
      assignmentsCount: assignmentsBySession.get(String(lesson._id)) || 0,
      assessmentsCount: assessmentsBySession.get(String(lesson._id)) || 0,
      attendance: attendanceBySession.get(String(lesson._id)) || null,
      published: Boolean(lesson.publishedLearning),
      ...(brief ? { summary: content?.content?.slice(0, 200) } : (lesson.publishedLearning?.content && { taughtContent: lesson.publishedLearning.content })) };
    (unit?.sessions || unmappedSessions).push(item);
    return item;
  });
  if (brief) return { sessions };
  return { syllabusVersion: snapshot ? { id: snapshot.syllabusVersionId, title: snapshot.title, versionNumber: snapshot.versionNumber, summary: snapshot.summary } : null,
    units, unmappedSessions, isDemo: Boolean(cls.isDemo), progress: cls.isDemo ? null : {
      total: sessions.length, completed: sessions.filter((lesson) => lesson.status === "COMPLETED").length,
    } };
}

async function fillMissingSnapshot(adminId, classId, versionId) {
  const cls = await loadLearningClass(classId);
  assertId(versionId, "Không tìm thấy phiên bản đề cương.", "SYLLABUS_VERSION_NOT_FOUND");
  if (String(cls.syllabusVersionId) === versionId) return readClassSnapshot(cls);
  const version = await SyllabusVersion.findOne({ _id: versionId, courseId: cls.courseId, status: { $in: ["PUBLISHED", "ARCHIVED"] }, ...notDeleted }).lean();
  if (!version) throw validationError("Chọn đề cương đã công bố của chính khóa học này.");
  const updated = await mongoose.connection.transaction(async (session) => {
    const attached = await Class.findOneAndUpdate({ _id: cls._id, courseId: cls.courseId, syllabusVersionId: null, ...notDeleted },
      { $set: { syllabusVersionId: version._id, syllabusVersionNumber: version.versionNumber } }, { session, returnDocument: "after" }).lean();
    if (!attached) throw new AppError("Lớp đã có đề cương gắn cố định.", "SYLLABUS_SNAPSHOT_FIXED", 409);
    await audit({ actorAdminId: adminId, action: "CLASS_SYLLABUS_ATTACHED", targetType: "Class", targetId: cls._id,
      afterState: { syllabusVersionId: version._id, versionNumber: version.versionNumber } }, session);
    return attached;
  });
  return readClassSnapshot(updated);
}

module.exports = { saveSessionLearning, updateSessionUnitMapping, getSessionLearning, curriculumOverview, fillMissingSnapshot };
