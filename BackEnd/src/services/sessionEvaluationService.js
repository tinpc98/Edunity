const mongoose = require("mongoose");
const {
  Assessment,
  AssessmentAttempt,
  Assignment,
  AssignmentSubmission,
  Class,
  Course,
  CurriculumUnit,
  Enrollment,
  Session,
  SessionAttendance,
  SessionEvaluation,
  Subject,
  User,
} = require("../models");
const { AppError, FORBIDDEN } = require("../utils/errors");
const { assertId, isBlank, paged, validationError } = require("../utils/http");
const clock = require("../utils/clock");
const {
  authorizeLearning,
  isClassTeacher,
  loadLearningClass,
} = require("./learningAccess");
const { getVerifiedTeacher } = require("./teacherClassService");
const { assertLinkedChild, notifyLinkedParents } = require("./familyLinkService");
const { notify } = require("./notificationService");
const Notification = require("../models/Notification");
const { access: roleAccess, assertPermission } = require("./rolePermissionService");
const { normalizeScore10 } = require("./assignmentService");

const NOT_DELETED = { isDeleted: { $ne: true } };
const ACTIVE_ENROLLMENT = ["CONFIRMED", "COMPLETED"];
const OVERDUE_MS = 24 * 60 * 60 * 1000;
const LEGACY_LOOKBACK_DAYS = 30;

const MASTERY_LABELS = {
  VERY_GOOD: "Tiếp thu rất tốt",
  GOOD_UNDERSTANDING: "Tiếp thu tốt",
  AVERAGE: "Tiếp thu ở mức trung bình",
  NEEDS_CONSOLIDATION: "Cần củng cố kiến thức",
  NEEDS_SUPPORT: "Cần hỗ trợ thêm",
  NOT_EVALUATED: "Chưa đánh giá",
  // Legacy labels preserved for historical evaluations
  GOOD: "Tốt",
  ACHIEVED: "Đạt",
  PARTIAL: "Đạt một phần",
  NOT_ACHIEVED: "Chưa đạt",
};

const ATTITUDE_LABELS = {
  VERY_ACTIVE: "Rất tích cực",
  ACTIVE: "Tích cực",
  MEETS_REQUIREMENTS: "Đạt yêu cầu",
  NEEDS_IMPROVEMENT: "Cần cải thiện",
  NEEDS_MORE_PRACTICE: "Cần rèn luyện thêm",
  NOT_EVALUATED: "Chưa đánh giá",
  // Legacy labels preserved for historical evaluations
  GOOD: "Tốt",
  ACHIEVED: "Đạt",
  PARTIAL: "Đạt một phần",
  NOT_ACHIEVED: "Chưa đạt",
};

const ATTENDANCE_LABELS = {
  PRESENT: "Có mặt",
  LATE: "Đi muộn",
  PARTIAL_ATTENDANCE: "Tham gia một phần",
  ABSENT: "Vắng mặt",
  EXCUSED: "Vắng có phép",
  NOT_EVALUATED: "Điểm danh chưa hoàn tất",
  UNRECORDED: "Chưa có dữ liệu điểm danh",
};

const EVALUATION_STATUS_LABELS = {
  PENDING: "Chưa đánh giá",
  DRAFT: "Đang lưu nháp",
  PUBLISHED: "Đã công bố",
  NOT_EVALUATED_ABSENT: "Vắng – chưa đánh giá",
  EXCUSED_TRANSFER_OUT: "Đã chuyển lớp",
};

const sessionNotFound = () => new AppError("Không tìm thấy buổi học.", "SESSION_NOT_FOUND", 404);
const evalNotFound = () => new AppError("Không tìm thấy đánh giá buổi học.", "EVALUATION_NOT_FOUND", 404);

const getSessionEndedAt = (session) => {
  if (!session) return null;
  return session.actualEndAt || session.attendanceFinalizedAt || session.endDatetime || null;
};

const isSessionEligibleForEvaluation = (session) => {
  if (!session) return false;
  return session.status === "COMPLETED";
};

const deriveAttendanceSnapshot = (att) => {
  if (!att) {
    return {
      status: "UNRECORDED",
      durationSeconds: null,
      percentage: null,
    };
  }
  const durationSeconds = Number(att.scheduledOnlineSeconds || att.rawOnlineSeconds || 0);
  const percentage =
    typeof att.attendancePercentage === "number" ? Math.round(att.attendancePercentage) : null;

  if (att.attendanceStatus === "ABSENT") {
    return { status: "ABSENT", durationSeconds, percentage };
  }
  if (att.attendanceStatus === "EXCUSED") {
    return { status: "EXCUSED", durationSeconds, percentage };
  }
  if (att.attendanceStatus === "NOT_EVALUATED" || att.evaluationStatus === "PENDING") {
    return { status: "NOT_EVALUATED", durationSeconds, percentage };
  }
  if (att.attendanceStatus === "LATE" || att.isLate) {
    return { status: "LATE", durationSeconds, percentage };
  }
  if (att.attendanceStatus === "PRESENT" && percentage !== null && percentage > 0 && percentage < 80) {
    return { status: "PARTIAL_ATTENDANCE", durationSeconds, percentage };
  }
  return { status: "PRESENT", durationSeconds, percentage };
};

const isAbsentAttendance = (status) => status === "ABSENT" || status === "EXCUSED";

const canNotifyParentLearning = async () => {
  const { permissions } = await roleAccess("PARENT");
  return permissions.includes("parent.children") && permissions.includes("parent.learning");
};

const notifyStudentAndParents = async ({
  studentId,
  title,
  content,
  parentTitle,
  parentContent,
  type,
  eventId,
  targetId,
  sessionId,
}) => {
  await notify(studentId, title, content, type, {
    targetId,
    classId: targetId,
    sessionId,
    dedupeKey: `${type}:STUDENT:${studentId}:${eventId}`,
  });
  if (await canNotifyParentLearning()) {
    await notifyLinkedParents(studentId, parentTitle || title, parentContent || content, type, eventId, {
      targetId: studentId,
      classId: targetId,
      sessionId,
    });
  }
};

// Load valid objectives & skills for a session from its curriculum unit & class subject
const loadSessionAcademicContext = async (cls, session) => {
  const unitId = session?.publishedLearning?.curriculumUnitId || session?.learningDraft?.curriculumUnitId || null;
  const [unit, course] = await Promise.all([
    unitId
      ? CurriculumUnit.findOne({ _id: unitId, ...NOT_DELETED }).select("_id title chapter objectives skills").lean()
      : null,
    Course.findOne({ _id: cls.courseId, ...NOT_DELETED }).select("_id subjectId").lean(),
  ]);
  const subject = course?.subjectId
    ? await Subject.findOne({ _id: course.subjectId, ...NOT_DELETED }).select("_id name learningSkills").lean()
    : null;

  const objectives = (unit?.objectives || []).map((o) => ({
    objectiveId: String(o._id),
    title: o.title,
    description: o.description || "",
  }));

  const subjectSkills = (subject?.learningSkills || []).map((s) => ({
    skillId: String(s._id),
    name: s.name,
  }));

  return {
    curriculumUnitId: unit ? String(unit._id) : null,
    curriculumUnitTitle: unit?.title || null,
    curriculumChapter: unit?.chapter || null,
    objectives,
    subjectSkills,
    objectiveMap: new Map(objectives.map((o) => [o.objectiveId, o])),
    skillMap: new Map(subjectSkills.map((s) => [s.skillId, s])),
  };
};

// Determine exact student roster for a completed session without losing historical records
// Excludes students who enrolled AFTER the session had already ended (unless they have attendance/eval)
const resolveSessionRoster = async (cls, session) => {
  const [enrollments, attendances, existingEvals] = await Promise.all([
    Enrollment.find({ classId: cls._id, enrollmentStatus: { $in: ACTIVE_ENROLLMENT } })
      .select("_id studentId enrollmentStatus enrolledAt createdAt")
      .lean(),
    SessionAttendance.find({ sessionId: session._id })
      .select(
        "studentId attendanceStatus evaluationStatus rawOnlineSeconds scheduledOnlineSeconds attendancePercentage isLate"
      )
      .lean(),
    SessionEvaluation.find({ sessionId: session._id }).lean(),
  ]);

  const sessionEndedAt = getSessionEndedAt(session);
  const endedMs = sessionEndedAt ? new Date(sessionEndedAt).getTime() : null;
  const attendanceByStudent = new Map(attendances.map((a) => [String(a.studentId), a]));
  const evalByStudent = new Map(existingEvals.map((ev) => [String(ev.studentId), ev]));

  const enrollmentByStudent = new Map();
  for (const e of enrollments) {
    const sid = String(e.studentId);
    const enrolledAt = e.enrolledAt || e.createdAt;
    const joinedAfterSession =
      endedMs !== null &&
      enrolledAt &&
      new Date(enrolledAt).getTime() > endedMs &&
      !attendanceByStudent.has(sid) &&
      !evalByStudent.has(sid);
    if (!joinedAfterSession) {
      enrollmentByStudent.set(sid, e);
    }
  }

  const studentIdSet = new Set([
    ...enrollmentByStudent.keys(),
    ...attendanceByStudent.keys(),
    ...evalByStudent.keys(),
  ]);

  // For students who have attendance or eval but their enrollment is no longer CONFIRMED/COMPLETED (e.g. transferred),
  // look up their historical enrollmentId so we can preserve history without breaking referential integrity
  const missingEnrollIds = [...studentIdSet].filter((sid) => !enrollmentByStudent.has(sid));
  if (missingEnrollIds.length) {
    const histEnrollments = await Enrollment.find({
      classId: cls._id,
      studentId: { $in: missingEnrollIds },
    })
      .sort({ createdAt: -1 })
      .select("_id studentId enrollmentStatus")
      .lean();
    for (const he of histEnrollments) {
      const sid = String(he.studentId);
      if (!enrollmentByStudent.has(sid)) enrollmentByStudent.set(sid, he);
    }
  }

  const studentIds = [...studentIdSet];
  const users = studentIds.length
    ? await User.find({ _id: { $in: studentIds } }).select("email studentProfile.fullName").lean()
    : [];
  const userById = new Map(users.map((u) => [String(u._id), u]));

  return {
    studentIds,
    userById,
    enrollmentByStudent,
    attendanceByStudent,
    evalByStudent,
  };
};

// Aggregate live evidence (assignments & assessments linked to this session) for teacher view
const buildSessionEvidenceByStudent = async (cls, session, studentIds, { includeDraftsForTeacher = false } = {}) => {
  const now = clock.getNow();
  const [assignments, assessments] = await Promise.all([
    Assignment.find({
      classId: cls._id,
      $or: [{ sessionId: session._id }, { originalSessionId: session._id }],
      status: { $in: ["PUBLISHED", "CLOSED", "ARCHIVED"] },
      ...NOT_DELETED,
    })
      .select("_id title maxScore dueAt status")
      .lean(),
    Assessment.find({
      classId: cls._id,
      $or: [{ sessionId: session._id }, { originalSessionId: session._id }],
      status: { $in: ["PUBLISHED", "CLOSED", "ARCHIVED"] },
      ...NOT_DELETED,
    })
      .select("_id title totalPoints closeAt status scoringMethod")
      .lean(),
  ]);

  const assignmentIds = assignments.map((a) => a._id);
  const assessmentIds = assessments.map((a) => a._id);

  const [submissions, attempts] = await Promise.all([
    assignmentIds.length && studentIds.length
      ? AssignmentSubmission.find({
          assignmentId: { $in: assignmentIds },
          studentId: { $in: studentIds },
        })
          .select(
            "_id assignmentId studentId workStatus activeVersionNumber latestSubmittedAt isLate score maxScoreSnapshot normalizedScore10 publishedAt"
          )
          .lean()
      : [],
    assessmentIds.length && studentIds.length
      ? AssessmentAttempt.find({
          assessmentId: { $in: assessmentIds },
          studentId: { $in: studentIds },
        })
          .sort({ attemptNumber: 1 })
          .select(
            "_id assessmentId studentId attemptNumber status totalScore maxScoreSnapshot normalizedScore10 submittedAt publishedAt"
          )
          .lean()
      : [],
  ]);

  const subByKey = new Map(submissions.map((s) => [`${s.studentId}:${s.assignmentId}`, s]));
  const attemptsByKey = new Map();
  for (const att of attempts) {
    const key = `${att.studentId}:${att.assessmentId}`;
    const list = attemptsByKey.get(key) || [];
    list.push(att);
    attemptsByKey.set(key, list);
  }

  const evidenceByStudent = new Map();
  for (const sid of studentIds) {
    const assignmentItems = assignments.map((a) => {
      const sub = subByKey.get(`${sid}:${a._id}`);
      const isOverdue = !sub && a.dueAt && now > new Date(a.dueAt);
      if (!sub || sub.workStatus === "DRAFT" || sub.workStatus === "NOT_SUBMITTED") {
        return {
          assignmentId: String(a._id),
          title: a.title,
          state: isOverdue ? "OVERDUE" : "NOT_SUBMITTED",
          stateLabel: isOverdue ? "Quá hạn chưa nộp" : "Chưa nộp",
          publishedScore: null,
          maxScore: a.maxScore,
          normalizedScore10: null,
          draftScore: null,
          isDraft: false,
        };
      }
      const isPublished = sub.workStatus === "PUBLISHED";
      const isGradedDraft = sub.workStatus === "GRADED_DRAFT";
      return {
        assignmentId: String(a._id),
        submissionId: String(sub._id),
        versionNumber: sub.activeVersionNumber || 1,
        title: a.title,
        state: sub.workStatus,
        stateLabel: isPublished
          ? "Đã công bố điểm"
          : isGradedDraft
            ? "Đã chấm (chưa công bố)"
            : sub.workStatus === "RETURNED_FOR_REVISION"
              ? "Yêu cầu làm lại"
              : "Đã nộp – chờ chấm",
        isLate: Boolean(sub.isLate),
        publishedScore: isPublished ? sub.score : null,
        maxScore: sub.maxScoreSnapshot ?? a.maxScore,
        normalizedScore10: isPublished
          ? (sub.normalizedScore10 ?? normalizeScore10(sub.score, sub.maxScoreSnapshot ?? a.maxScore))
          : null,
        ...(includeDraftsForTeacher && isGradedDraft
          ? { draftScore: sub.score, isDraft: true }
          : { draftScore: null, isDraft: false }),
      };
    });

    const assessmentItems = assessments.map((a) => {
      const list = attemptsByKey.get(`${sid}:${a._id}`) || [];
      if (!list.length) {
        const closed = a.status === "CLOSED" || a.status === "ARCHIVED" || (a.closeAt && now > new Date(a.closeAt));
        return {
          assessmentId: String(a._id),
          title: a.title,
          state: closed ? "ABSENT" : "NOT_STARTED",
          stateLabel: closed ? "Vắng kiểm tra" : "Chưa làm bài",
          publishedScore: null,
          maxScore: a.totalPoints,
          normalizedScore10: null,
          draftScore: null,
          isDraft: false,
        };
      }
      const publishedList = list.filter((att) => att.status === "PUBLISHED" && att.totalScore !== null);
      const official = publishedList.length ? publishedList[publishedList.length - 1] : null;
      const latest = list[list.length - 1];
      const isGradedDraft = !official && latest.status === "GRADED";
      return {
        assessmentId: String(a._id),
        attemptId: String((official || latest)._id),
        attemptNumber: (official || latest).attemptNumber,
        title: a.title,
        state: official ? "PUBLISHED" : latest.status,
        stateLabel: official
          ? "Đã công bố điểm"
          : isGradedDraft
            ? "Đã chấm (chưa công bố)"
            : latest.status === "IN_PROGRESS"
              ? "Đang làm bài"
              : "Chờ chấm",
        publishedScore: official ? official.totalScore : null,
        maxScore: (official || latest).maxScoreSnapshot ?? a.totalPoints,
        normalizedScore10: official ? official.normalizedScore10 : null,
        ...(includeDraftsForTeacher && isGradedDraft
          ? { draftScore: latest.totalScore, isDraft: true }
          : { draftScore: null, isDraft: false }),
      };
    });

    evidenceByStudent.set(sid, {
      assignments: assignmentItems,
      assessments: assessmentItems,
    });
  }

  return evidenceByStudent;
};

const presentEvaluationForStaff = (ev, fallback) => {
  if (!ev) {
    const isAbs = isAbsentAttendance(fallback.attendance.status);
    return {
      id: null,
      status: isAbs ? "NOT_EVALUATED_ABSENT" : "PENDING",
      statusLabel: isAbs ? EVALUATION_STATUS_LABELS.NOT_EVALUATED_ABSENT : EVALUATION_STATUS_LABELS.PENDING,
      attendanceStatusSnapshot: fallback.attendance.status,
      attendanceLabel: ATTENDANCE_LABELS[fallback.attendance.status] || "Chưa có dữ liệu điểm danh",
      attendanceDurationSeconds: fallback.attendance.durationSeconds,
      attendancePercentageSnapshot: fallback.attendance.percentage,
      masteryLevel: null,
      masteryLabel: null,
      objectiveCompletionLevel: null,
      attitudeLevel: null,
      notEvaluatedReason: "",
      objectiveIds: [],
      skillsAchieved: [],
      objectiveAssessments: [],
      skillAssessments: [],
      improvementAreas: [],
      personalComment: "",
      nextPracticeContent: "",
      hasDraftRevision: false,
      draftRevision: null,
      needsReview: false,
      needsReviewReason: "",
      draftSavedAt: null,
      publishedAt: null,
      editHistory: [],
      version: 0,
    };
  }
  return {
    id: String(ev._id),
    status: ev.status,
    statusLabel: EVALUATION_STATUS_LABELS[ev.status] || ev.status,
    attendanceStatusSnapshot: ev.attendanceStatusSnapshot,
    attendanceLabel: ATTENDANCE_LABELS[ev.attendanceStatusSnapshot] || ev.attendanceStatusSnapshot,
    attendanceDurationSeconds: ev.attendanceDurationSeconds ?? fallback.attendance.durationSeconds,
    attendancePercentageSnapshot: ev.attendancePercentageSnapshot ?? fallback.attendance.percentage,
    masteryLevel: ev.masteryLevel,
    masteryLabel: ev.masteryLevel ? MASTERY_LABELS[ev.masteryLevel] : null,
    objectiveCompletionLevel: ev.objectiveCompletionLevel,
    attitudeLevel: ev.attitudeLevel,
    notEvaluatedReason: ev.notEvaluatedReason || "",
    objectiveIds: (ev.objectiveIds || []).map(String),
    skillsAchieved: (ev.skillsAchieved || []).map((s) => ({ skillId: String(s.skillId), name: s.name })),
    objectiveAssessments: (ev.objectiveAssessments || []).map((o) => ({
      objectiveId: String(o.objectiveId),
      title: o.title,
      level: o.level,
      levelLabel: MASTERY_LABELS[o.level] || o.level,
    })),
    skillAssessments: (ev.skillAssessments || []).map((s) => ({
      skillId: String(s.skillId),
      name: s.name,
      level: s.level,
      levelLabel: MASTERY_LABELS[s.level] || s.level,
    })),
    improvementAreas: ev.improvementAreas || [],
    personalComment: ev.personalComment || "",
    nextPracticeContent: ev.nextPracticeContent || "",
    hasDraftRevision: Boolean(ev.draftRevision),
    draftRevision: ev.draftRevision || null,
    needsReview: Boolean(ev.needsReview),
    needsReviewReason: ev.needsReviewReason || "",
    draftSavedAt: ev.draftSavedAt || null,
    publishedAt: ev.publishedAt || null,
    editHistory: (ev.editHistory || []).map((h) => ({
      editedBy: String(h.editedBy),
      editedAt: h.editedAt,
      reason: h.reason,
      previousMasteryLevel: h.previousMasteryLevel,
      newMasteryLevel: h.newMasteryLevel,
      previousComment: h.previousComment,
      newComment: h.newComment,
      previousNextPractice: h.previousNextPractice,
      newNextPractice: h.newNextPractice,
    })),
    version: ev.version || 0,
  };
};

// Strictly strips all draft fields for Student & Parent
const presentEvaluationForLearner = (ev, { sessionMap, classMap, teacherMap } = {}) => {
  const session = sessionMap?.get(String(ev.sessionId));
  const cls = classMap?.get(String(ev.classId));
  const teacher = teacherMap?.get(String(ev.teacherId));
  const isAbsent = ev.status === "NOT_EVALUATED_ABSENT";
  return {
    id: String(ev._id),
    sessionId: String(ev.sessionId),
    sessionTitle: session?.title || null,
    sessionNumber: session?.sessionNumber ?? null,
    sessionEndedAt: session ? getSessionEndedAt(session) : null,
    classId: String(ev.classId),
    className: cls?.className || null,
    courseTitle: cls?.courseTitle || null,
    teacherName: teacher?.teacherProfile?.fullName || teacher?.email || "Giáo viên",
    status: ev.status,
    statusLabel: EVALUATION_STATUS_LABELS[ev.status] || ev.status,
    attendanceStatusSnapshot: ev.attendanceStatusSnapshot,
    attendanceLabel: ATTENDANCE_LABELS[ev.attendanceStatusSnapshot] || ev.attendanceStatusSnapshot,
    masteryLevel: isAbsent ? null : ev.masteryLevel,
    masteryLabel: !isAbsent && ev.masteryLevel ? MASTERY_LABELS[ev.masteryLevel] : isAbsent ? "Vắng – chưa đánh giá" : null,
    objectiveCompletionLevel: isAbsent ? null : ev.objectiveCompletionLevel,
    objectiveCompletionLabel:
      !isAbsent && ev.objectiveCompletionLevel ? MASTERY_LABELS[ev.objectiveCompletionLevel] : null,
    attitudeLevel: isAbsent ? null : ev.attitudeLevel,
    attitudeLabel: !isAbsent && ev.attitudeLevel ? (ATTITUDE_LABELS[ev.attitudeLevel] || MASTERY_LABELS[ev.attitudeLevel] || ev.attitudeLevel) : null,
    notEvaluatedReason: isAbsent ? "" : ev.notEvaluatedReason || "",
    skillsAchieved: isAbsent ? [] : (ev.skillsAchieved || []).map((s) => ({ skillId: String(s.skillId), name: s.name })),
    objectiveAssessments: isAbsent
      ? []
      : (ev.objectiveAssessments || []).map((o) => ({
          objectiveId: String(o.objectiveId),
          title: o.title,
          level: o.level,
          levelLabel: MASTERY_LABELS[o.level] || o.level,
        })),
    skillAssessments: isAbsent
      ? []
      : (ev.skillAssessments || []).map((s) => ({
          skillId: String(s.skillId),
          name: s.name,
          level: s.level,
          levelLabel: MASTERY_LABELS[s.level] || s.level,
        })),
    improvementAreas: isAbsent ? [] : ev.improvementAreas || [],
    personalComment: isAbsent ? "" : ev.personalComment || "",
    nextPracticeContent: isAbsent ? "" : ev.nextPracticeContent || "",
    publishedAt: ev.publishedAt || null,
  };
};

// Validate and sanitize a single student's evaluation payload against academic context
const sanitizeEvaluationInput = (input, academicCtx) => {
  const out = {};
  if (input.masteryLevel !== undefined) {
    if (input.masteryLevel !== null && !SessionEvaluation.MASTERY_LEVELS.includes(input.masteryLevel)) {
      throw validationError("Mức độ tiếp thu kiến thức không hợp lệ.");
    }
    out.masteryLevel = input.masteryLevel;
  }
  if (input.objectiveCompletionLevel !== undefined) {
    if (
      input.objectiveCompletionLevel !== null &&
      !SessionEvaluation.MASTERY_LEVELS.includes(input.objectiveCompletionLevel)
    ) {
      throw validationError("Mức độ đạt mục tiêu không hợp lệ.");
    }
    out.objectiveCompletionLevel = input.objectiveCompletionLevel;
  }
  if (input.attitudeLevel !== undefined) {
    const validAttitudes = SessionEvaluation.ATTITUDE_LEVELS || SessionEvaluation.MASTERY_LEVELS;
    if (input.attitudeLevel !== null && !validAttitudes.includes(input.attitudeLevel)) {
      throw validationError("Mức độ ý thức thái độ không hợp lệ.");
    }
    out.attitudeLevel = input.attitudeLevel;
  }
  if (input.notEvaluatedReason !== undefined) {
    out.notEvaluatedReason = String(input.notEvaluatedReason || "").trim().slice(0, 500);
  }
  if (input.personalComment !== undefined) {
    out.personalComment = String(input.personalComment || "").trim().slice(0, 2000);
  }
  if (input.nextPracticeContent !== undefined) {
    out.nextPracticeContent = String(input.nextPracticeContent || "").trim().slice(0, 1000);
  }
  if (input.improvementAreas !== undefined) {
    if (!Array.isArray(input.improvementAreas)) {
      throw validationError("Danh sách nội dung cần cải thiện không hợp lệ.");
    }
    out.improvementAreas = input.improvementAreas
      .map((item) => String(item || "").trim().slice(0, 200))
      .filter(Boolean)
      .slice(0, 10);
  }
  if (input.objectiveIds !== undefined) {
    if (!Array.isArray(input.objectiveIds)) throw validationError("Danh sách mục tiêu không hợp lệ.");
    out.objectiveIds = [...new Set(input.objectiveIds.map(String))].map((id) => {
      if (!academicCtx.objectiveMap.has(id)) {
        throw validationError("Mục tiêu kiến thức phải thuộc chuyên đề của buổi học.");
      }
      return new mongoose.Types.ObjectId(id);
    });
  }
  if (input.skillIds !== undefined) {
    if (!Array.isArray(input.skillIds)) throw validationError("Danh sách kỹ năng không hợp lệ.");
    out.skillsAchieved = [...new Set(input.skillIds.map(String))].map((id) => {
      const skill = academicCtx.skillMap.get(id);
      if (!skill) throw validationError("Kỹ năng đánh giá phải thuộc môn học của lớp.");
      return { skillId: new mongoose.Types.ObjectId(skill.skillId), name: skill.name };
    });
  }
  if (input.objectiveAssessments !== undefined) {
    if (!Array.isArray(input.objectiveAssessments)) throw validationError("Đánh giá mục tiêu không hợp lệ.");
    out.objectiveAssessments = input.objectiveAssessments.map((item) => {
      const id = String(item?.objectiveId || "");
      const obj = academicCtx.objectiveMap.get(id);
      if (!obj) throw validationError("Mục tiêu đánh giá không thuộc buổi học.");
      if (!SessionEvaluation.MASTERY_LEVELS.includes(item?.level)) {
        throw validationError("Mức độ đánh giá mục tiêu không hợp lệ.");
      }
      return { objectiveId: new mongoose.Types.ObjectId(id), title: obj.title, level: item.level };
    });
  }
  if (input.skillAssessments !== undefined) {
    if (!Array.isArray(input.skillAssessments)) throw validationError("Đánh giá kỹ năng không hợp lệ.");
    out.skillAssessments = input.skillAssessments.map((item) => {
      const id = String(item?.skillId || "");
      const skill = academicCtx.skillMap.get(id);
      if (!skill) throw validationError("Kỹ năng đánh giá không thuộc môn học của lớp.");
      if (!SessionEvaluation.MASTERY_LEVELS.includes(item?.level)) {
        throw validationError("Mức độ đánh giá kỹ năng không hợp lệ.");
      }
      return { skillId: new mongoose.Types.ObjectId(id), name: skill.name, level: item.level };
    });
  }
  return out;
};

const validateReadyForPublish = (candidate) => {
  if (!candidate.masteryLevel || !SessionEvaluation.MASTERY_LEVELS.includes(candidate.masteryLevel)) {
    return "Thiếu mức độ tiếp thu kiến thức.";
  }
  if (candidate.masteryLevel === "NOT_EVALUATED") {
    if (isBlank(candidate.notEvaluatedReason)) {
      return "Vui lòng nhập lý do khi chọn Chưa đánh giá.";
    }
    return null;
  }
  if (isBlank(candidate.personalComment)) {
    return "Vui lòng nhập nhận xét cá nhân trước khi công bố.";
  }
  const hasImprovement = Array.isArray(candidate.improvementAreas) && candidate.improvementAreas.length > 0;
  if (isBlank(candidate.nextPracticeContent) && !hasImprovement) {
    return "Vui lòng nhập hướng dẫn luyện tập hoặc nội dung cần cải thiện trước khi công bố.";
  }
  return null;
};

// ============================================================================
// TEACHER / ADMIN: SESSION EVALUATION WORKSPACE & CLASS SUMMARY
// ============================================================================

const getSessionEvaluationsForStaff = async (user, sessionId) => {
  assertId(sessionId, "Không tìm thấy buổi học.", "SESSION_NOT_FOUND");
  const session = await Session.findById(sessionId).select("+publishedLearning +learningDraft").lean();
  if (!session) throw sessionNotFound();

  const cls = await loadLearningClass(session.classId);
  if (user.role !== "ADMIN" && !isClassTeacher(user, cls)) {
    throw FORBIDDEN("Bạn không có quyền xem đánh giá của buổi học này.");
  }
  if (!isSessionEligibleForEvaluation(session)) {
    throw new AppError(
      "Chỉ có thể đánh giá học sinh sau khi buổi học đã kết thúc hợp lệ.",
      "SESSION_NOT_COMPLETED",
      409
    );
  }

  const [academicCtx, roster] = await Promise.all([
    loadSessionAcademicContext(cls, session),
    resolveSessionRoster(cls, session),
  ]);

  const evidenceMap = await buildSessionEvidenceByStudent(cls, session, roster.studentIds, {
    includeDraftsForTeacher: user.role === "TEACHER",
  });

  const items = roster.studentIds
    .map((sid) => {
      const u = roster.userById.get(sid);
      const att = roster.attendanceByStudent.get(sid);
      const ev = roster.evalByStudent.get(sid);
      const enrollment = roster.enrollmentByStudent.get(sid);
      const attSnap = deriveAttendanceSnapshot(att);
      return {
        student: {
          id: sid,
          fullName: u?.studentProfile?.fullName || u?.email || "Học viên",
          email: u?.email || null,
        },
        enrollmentId: enrollment ? String(enrollment._id) : ev ? String(ev.enrollmentId) : null,
        evaluation: presentEvaluationForStaff(ev, { attendance: attSnap }),
        evidence: evidenceMap.get(sid) || { assignments: [], assessments: [] },
      };
    })
    .sort((a, b) => a.student.fullName.localeCompare(b.student.fullName, "vi"));

  const absentCount = items.filter((i) => i.evaluation.status === "NOT_EVALUATED_ABSENT").length;
  const publishedCount = items.filter((i) => i.evaluation.status === "PUBLISHED").length;
  const draftCount = items.filter((i) => i.evaluation.status === "DRAFT").length;
  const pendingCount = items.filter((i) => i.evaluation.status === "PENDING").length;
  const needsReviewCount = items.filter((i) => i.evaluation.needsReview).length;
  const eligibleCount = items.length - absentCount;

  const endedAt = getSessionEndedAt(session);
  const now = clock.getNow();
  const overdue24h =
    Boolean(endedAt && now.getTime() - new Date(endedAt).getTime() >= OVERDUE_MS) &&
    eligibleCount > publishedCount;

  return {
    session: {
      id: String(session._id),
      classId: String(cls._id),
      className: cls.className,
      title: session.title,
      sessionNumber: session.sessionNumber ?? null,
      status: session.status,
      endedAt,
      overdue24h,
      isDemo: Boolean(cls.isDemo),
    },
    academicContext: {
      curriculumUnitId: academicCtx.curriculumUnitId,
      curriculumUnitTitle: academicCtx.curriculumUnitTitle,
      curriculumChapter: academicCtx.curriculumChapter,
      objectives: academicCtx.objectives,
      subjectSkills: academicCtx.subjectSkills,
    },
    stats: {
      totalStudents: items.length,
      eligible: eligibleCount,
      evaluated: publishedCount,
      draft: draftCount,
      pending: pendingCount,
      absent: absentCount,
      needsReview: needsReviewCount,
    },
    items,
  };
};

const upsertSessionEvaluations = async (teacherId, sessionId, body = {}) => {
  await getVerifiedTeacher(teacherId);
  assertId(sessionId, "Không tìm thấy buổi học.", "SESSION_NOT_FOUND");
  const action = body.action === "PUBLISH" ? "PUBLISH" : body.action === "SAVE_DRAFT" ? "SAVE_DRAFT" : null;
  if (!action) throw validationError("Hành động phải là SAVE_DRAFT hoặc PUBLISH.");

  const evaluationsInput = Array.isArray(body.evaluations) ? body.evaluations : [];
  if (!evaluationsInput.length) throw validationError("Danh sách đánh giá không được để trống.");

  const session = await Session.findById(sessionId).select("+publishedLearning +learningDraft").lean();
  if (!session) throw sessionNotFound();
  const cls = await loadLearningClass(session.classId);
  if (!isClassTeacher({ id: teacherId, role: "TEACHER" }, cls)) {
    throw FORBIDDEN("Bạn chỉ được đánh giá học sinh trong lớp do mình phụ trách.");
  }
  if (!isSessionEligibleForEvaluation(session)) {
    throw new AppError(
      "Chỉ có thể đánh giá học sinh sau khi buổi học đã kết thúc hợp lệ.",
      "SESSION_NOT_COMPLETED",
      409
    );
  }

  const [academicCtx, roster] = await Promise.all([
    loadSessionAcademicContext(cls, session),
    resolveSessionRoster(cls, session),
  ]);

  const rosterSet = new Set(roster.studentIds);
  const now = clock.getNow();
  const isSingleRow = evaluationsInput.length === 1;
  let updatedCount = 0;
  let publishedCount = 0;
  const skippedIncomplete = [];
  const notifyQueue = [];

  for (const row of evaluationsInput) {
    const sid = String(row?.studentId || "");
    if (!sid || !rosterSet.has(sid)) {
      throw new AppError("Học sinh không thuộc danh sách buổi học này.", "STUDENT_NOT_IN_SESSION", 400);
    }

    const att = roster.attendanceByStudent.get(sid);
    const attSnap = deriveAttendanceSnapshot(att);
    const enrollment = roster.enrollmentByStudent.get(sid);
    const existing = await SessionEvaluation.findOne({ sessionId: session._id, studentId: sid });
    const enrollmentId = enrollment?._id || existing?.enrollmentId;
    if (!enrollmentId) {
      throw new AppError("Không tìm thấy hồ sơ ghi danh hợp lệ của học sinh.", "ENROLLMENT_NOT_FOUND", 400);
    }

    // Absent / Excused handling: never grade or assign 0 / NOT_ACHIEVED
    if (isAbsentAttendance(attSnap.status)) {
      if (row.masteryLevel && row.masteryLevel !== "NOT_EVALUATED") {
        throw new AppError(
          "Học sinh vắng mặt không thể gán mức đánh giá tiếp thu. Hệ thống ghi nhận Vắng – chưa đánh giá.",
          "ABSENT_STUDENT_CANNOT_BE_GRADED",
          409
        );
      }
      await SessionEvaluation.findOneAndUpdate(
        { sessionId: session._id, studentId: sid },
        {
          $set: {
            classId: cls._id,
            teacherId,
            enrollmentId,
            curriculumUnitId: academicCtx.curriculumUnitId || null,
            attendanceStatusSnapshot: attSnap.status,
            attendanceDurationSeconds: attSnap.durationSeconds,
            attendancePercentageSnapshot: attSnap.percentage,
            status: "NOT_EVALUATED_ABSENT",
            masteryLevel: null,
            objectiveCompletionLevel: null,
            attitudeLevel: null,
            needsReview: false,
            needsReviewReason: "",
            isDemo: Boolean(cls.isDemo),
          },
          $inc: { version: 1 },
        },
        { upsert: true, returnDocument: "after" }
      );
      updatedCount += 1;
      continue;
    }

    const sanitized = sanitizeEvaluationInput(row, academicCtx);
    const wasPublished = existing?.status === "PUBLISHED";

    if (action === "SAVE_DRAFT") {
      if (wasPublished) {
        // Keep published snapshot intact for Student/Parent; store unpublished edits in draftRevision
        const draftPayload = {
          masteryLevel: sanitized.masteryLevel !== undefined ? sanitized.masteryLevel : existing.masteryLevel,
          objectiveCompletionLevel:
            sanitized.objectiveCompletionLevel !== undefined
              ? sanitized.objectiveCompletionLevel
              : existing.objectiveCompletionLevel,
          attitudeLevel: sanitized.attitudeLevel !== undefined ? sanitized.attitudeLevel : existing.attitudeLevel,
          notEvaluatedReason:
            sanitized.notEvaluatedReason !== undefined ? sanitized.notEvaluatedReason : existing.notEvaluatedReason,
          objectiveIds: sanitized.objectiveIds !== undefined ? sanitized.objectiveIds : existing.objectiveIds,
          skillsAchieved: sanitized.skillsAchieved !== undefined ? sanitized.skillsAchieved : existing.skillsAchieved,
          objectiveAssessments:
            sanitized.objectiveAssessments !== undefined ? sanitized.objectiveAssessments : existing.objectiveAssessments,
          skillAssessments:
            sanitized.skillAssessments !== undefined ? sanitized.skillAssessments : existing.skillAssessments,
          improvementAreas:
            sanitized.improvementAreas !== undefined ? sanitized.improvementAreas : existing.improvementAreas,
          personalComment:
            sanitized.personalComment !== undefined ? sanitized.personalComment : existing.personalComment,
          nextPracticeContent:
            sanitized.nextPracticeContent !== undefined ? sanitized.nextPracticeContent : existing.nextPracticeContent,
          savedAt: now,
        };
        await SessionEvaluation.updateOne(
          { _id: existing._id },
          { $set: { draftRevision: draftPayload, draftSavedAt: now }, $inc: { version: 1 } }
        );
      } else {
        await SessionEvaluation.findOneAndUpdate(
          { sessionId: session._id, studentId: sid },
          {
            $set: {
              classId: cls._id,
              teacherId,
              enrollmentId,
              curriculumUnitId: academicCtx.curriculumUnitId || null,
              attendanceStatusSnapshot: attSnap.status,
              attendanceDurationSeconds: attSnap.durationSeconds,
              attendancePercentageSnapshot: attSnap.percentage,
              status: "DRAFT",
              ...sanitized,
              draftSavedAt: now,
              isDemo: Boolean(cls.isDemo),
            },
            $inc: { version: 1 },
          },
          { upsert: true, returnDocument: "after" }
        );
      }
      updatedCount += 1;
      continue;
    }

    // action === "PUBLISH"
    const merged = {
      masteryLevel: sanitized.masteryLevel !== undefined ? sanitized.masteryLevel : (existing?.draftRevision?.masteryLevel ?? existing?.masteryLevel ?? null),
      objectiveCompletionLevel:
        sanitized.objectiveCompletionLevel !== undefined
          ? sanitized.objectiveCompletionLevel
          : (existing?.draftRevision?.objectiveCompletionLevel ?? existing?.objectiveCompletionLevel ?? null),
      attitudeLevel:
        sanitized.attitudeLevel !== undefined
          ? sanitized.attitudeLevel
          : (existing?.draftRevision?.attitudeLevel ?? existing?.attitudeLevel ?? null),
      notEvaluatedReason:
        sanitized.notEvaluatedReason !== undefined
          ? sanitized.notEvaluatedReason
          : (existing?.draftRevision?.notEvaluatedReason ?? existing?.notEvaluatedReason ?? ""),
      objectiveIds:
        sanitized.objectiveIds !== undefined
          ? sanitized.objectiveIds
          : (existing?.draftRevision?.objectiveIds ?? existing?.objectiveIds ?? []),
      skillsAchieved:
        sanitized.skillsAchieved !== undefined
          ? sanitized.skillsAchieved
          : (existing?.draftRevision?.skillsAchieved ?? existing?.skillsAchieved ?? []),
      objectiveAssessments:
        sanitized.objectiveAssessments !== undefined
          ? sanitized.objectiveAssessments
          : (existing?.draftRevision?.objectiveAssessments ?? existing?.objectiveAssessments ?? []),
      skillAssessments:
        sanitized.skillAssessments !== undefined
          ? sanitized.skillAssessments
          : (existing?.draftRevision?.skillAssessments ?? existing?.skillAssessments ?? []),
      improvementAreas:
        sanitized.improvementAreas !== undefined
          ? sanitized.improvementAreas
          : (existing?.draftRevision?.improvementAreas ?? existing?.improvementAreas ?? []),
      personalComment:
        sanitized.personalComment !== undefined
          ? sanitized.personalComment
          : (existing?.draftRevision?.personalComment ?? existing?.personalComment ?? ""),
      nextPracticeContent:
        sanitized.nextPracticeContent !== undefined
          ? sanitized.nextPracticeContent
          : (existing?.draftRevision?.nextPracticeContent ?? existing?.nextPracticeContent ?? ""),
    };

    const missingErr = validateReadyForPublish(merged);
    if (missingErr) {
      if (isSingleRow) throw validationError(missingErr);
      skippedIncomplete.push({ studentId: sid, reason: missingErr });
      continue;
    }

    if (wasPublished && isBlank(row.editReason)) {
      if (isSingleRow) {
        throw new AppError("Vui lòng nhập lý do khi chỉnh sửa nhận xét đã công bố.", "EDIT_REASON_REQUIRED", 400);
      }
      skippedIncomplete.push({ studentId: sid, reason: "Thiếu lý do chỉnh sửa nhận xét đã công bố." });
      continue;
    }

    const updateOps = {
      $set: {
        classId: cls._id,
        teacherId,
        enrollmentId,
        curriculumUnitId: academicCtx.curriculumUnitId || null,
        attendanceStatusSnapshot: attSnap.status,
        attendanceDurationSeconds: attSnap.durationSeconds,
        attendancePercentageSnapshot: attSnap.percentage,
        status: "PUBLISHED",
        ...merged,
        draftRevision: null,
        needsReview: false,
        needsReviewReason: "",
        publishedAt: existing?.publishedAt || now,
        publishedBy: teacherId,
        isDemo: Boolean(cls.isDemo),
      },
      $inc: { version: 1 },
    };

    if (wasPublished) {
      updateOps.$push = {
        editHistory: {
          editedBy: teacherId,
          editedAt: now,
          reason: String(row.editReason).trim().slice(0, 500),
          previousMasteryLevel: existing.masteryLevel,
          newMasteryLevel: merged.masteryLevel,
          previousComment: existing.personalComment || "",
          newComment: merged.personalComment || "",
          previousNextPractice: existing.nextPracticeContent || "",
          newNextPractice: merged.nextPracticeContent || "",
        },
      };
    }

    const saved = await SessionEvaluation.findOneAndUpdate(
      { sessionId: session._id, studentId: sid },
      updateOps,
      { upsert: true, returnDocument: "after" }
    );

    updatedCount += 1;
    publishedCount += 1;

    if (!cls.isDemo) {
      notifyQueue.push({
        studentId: sid,
        wasPublished,
        version: saved.version,
        evaluationId: String(saved._id),
      });
    }
  }

  for (const item of notifyQueue) {
    const label = session.title || `Buổi ${session.sessionNumber || ""}`;
    await notifyStudentAndParents({
      studentId: item.studentId,
      title: item.wasPublished ? "Nhận xét buổi học đã được cập nhật" : "Có nhận xét mới từ giáo viên",
      content: `Giáo viên đã ${item.wasPublished ? "cập nhật" : "công bố"} nhận xét buổi học "${label}" của lớp ${cls.className}.`,
      parentTitle: item.wasPublished ? "Nhận xét buổi học của con đã cập nhật" : "Có nhận xét buổi học mới của con",
      parentContent: `Giáo viên đã ${item.wasPublished ? "cập nhật" : "công bố"} nhận xét buổi học "${label}" của lớp ${cls.className}.`,
      type: item.wasPublished ? "SESSION_EVALUATION_UPDATED" : "SESSION_EVALUATION_PUBLISHED",
      eventId: `${item.evaluationId}:v${item.version}`,
      targetId: String(cls._id),
      sessionId: session._id,
    });
  }

  const refreshed = await getSessionEvaluationsForStaff({ id: teacherId, role: "TEACHER" }, sessionId);
  return {
    updatedCount,
    publishedCount,
    skippedIncomplete,
    stats: refreshed.stats,
  };
};

const updateSingleEvaluation = async (teacherId, evaluationId, body = {}) => {
  await getVerifiedTeacher(teacherId);
  assertId(evaluationId, "Không tìm thấy đánh giá buổi học.", "EVALUATION_NOT_FOUND");
  const existing = await SessionEvaluation.findById(evaluationId);
  if (!existing) throw evalNotFound();

  const cls = await loadLearningClass(existing.classId);
  if (!isClassTeacher({ id: teacherId, role: "TEACHER" }, cls)) {
    throw FORBIDDEN("Bạn chỉ được chỉnh sửa đánh giá trong lớp do mình phụ trách.");
  }
  if (body.version !== undefined && Number(body.version) !== Number(existing.version || 0)) {
    throw new AppError("Đánh giá vừa được thay đổi bởi thao tác khác. Vui lòng tải lại.", "EVALUATION_VERSION_CONFLICT", 409);
  }

  const session = await Session.findById(existing.sessionId).select("+publishedLearning +learningDraft").lean();
  const academicCtx = await loadSessionAcademicContext(cls, session);
  const sanitized = sanitizeEvaluationInput(body, academicCtx);
  const now = clock.getNow();

  const action = body.action === "SAVE_DRAFT" ? "SAVE_DRAFT" : "PUBLISH";
  if (existing.status === "PUBLISHED" && action === "SAVE_DRAFT") {
    existing.draftRevision = {
      masteryLevel: sanitized.masteryLevel !== undefined ? sanitized.masteryLevel : existing.masteryLevel,
      objectiveCompletionLevel:
        sanitized.objectiveCompletionLevel !== undefined
          ? sanitized.objectiveCompletionLevel
          : existing.objectiveCompletionLevel,
      attitudeLevel: sanitized.attitudeLevel !== undefined ? sanitized.attitudeLevel : existing.attitudeLevel,
      notEvaluatedReason:
        sanitized.notEvaluatedReason !== undefined ? sanitized.notEvaluatedReason : existing.notEvaluatedReason,
      objectiveIds: sanitized.objectiveIds !== undefined ? sanitized.objectiveIds : existing.objectiveIds,
      skillsAchieved: sanitized.skillsAchieved !== undefined ? sanitized.skillsAchieved : existing.skillsAchieved,
      objectiveAssessments:
        sanitized.objectiveAssessments !== undefined ? sanitized.objectiveAssessments : existing.objectiveAssessments,
      skillAssessments:
        sanitized.skillAssessments !== undefined ? sanitized.skillAssessments : existing.skillAssessments,
      improvementAreas:
        sanitized.improvementAreas !== undefined ? sanitized.improvementAreas : existing.improvementAreas,
      personalComment: sanitized.personalComment !== undefined ? sanitized.personalComment : existing.personalComment,
      nextPracticeContent:
        sanitized.nextPracticeContent !== undefined ? sanitized.nextPracticeContent : existing.nextPracticeContent,
      savedAt: now,
    };
    existing.draftSavedAt = now;
    existing.version = (existing.version || 0) + 1;
    await existing.save();
    return presentEvaluationForStaff(existing.toObject(), {
      attendance: {
        status: existing.attendanceStatusSnapshot,
        durationSeconds: existing.attendanceDurationSeconds,
        percentage: existing.attendancePercentageSnapshot,
      },
    });
  }

  if (existing.status === "PUBLISHED" && isBlank(body.editReason)) {
    throw new AppError("Vui lòng nhập lý do khi chỉnh sửa nhận xét đã công bố.", "EDIT_REASON_REQUIRED", 400);
  }

  const merged = {
    masteryLevel: sanitized.masteryLevel !== undefined ? sanitized.masteryLevel : existing.masteryLevel,
    objectiveCompletionLevel:
      sanitized.objectiveCompletionLevel !== undefined
        ? sanitized.objectiveCompletionLevel
        : existing.objectiveCompletionLevel,
    attitudeLevel: sanitized.attitudeLevel !== undefined ? sanitized.attitudeLevel : existing.attitudeLevel,
    notEvaluatedReason:
      sanitized.notEvaluatedReason !== undefined ? sanitized.notEvaluatedReason : existing.notEvaluatedReason,
    objectiveIds: sanitized.objectiveIds !== undefined ? sanitized.objectiveIds : existing.objectiveIds,
    skillsAchieved: sanitized.skillsAchieved !== undefined ? sanitized.skillsAchieved : existing.skillsAchieved,
    objectiveAssessments:
      sanitized.objectiveAssessments !== undefined ? sanitized.objectiveAssessments : existing.objectiveAssessments,
    skillAssessments:
      sanitized.skillAssessments !== undefined ? sanitized.skillAssessments : existing.skillAssessments,
    improvementAreas:
      sanitized.improvementAreas !== undefined ? sanitized.improvementAreas : existing.improvementAreas,
    personalComment: sanitized.personalComment !== undefined ? sanitized.personalComment : existing.personalComment,
    nextPracticeContent:
      sanitized.nextPracticeContent !== undefined ? sanitized.nextPracticeContent : existing.nextPracticeContent,
  };

  const errMsg = validateReadyForPublish(merged);
  if (errMsg) throw validationError(errMsg);

  const wasPublished = existing.status === "PUBLISHED";
  if (wasPublished) {
    existing.editHistory.push({
      editedBy: teacherId,
      editedAt: now,
      reason: String(body.editReason).trim().slice(0, 500),
      previousMasteryLevel: existing.masteryLevel,
      newMasteryLevel: merged.masteryLevel,
      previousComment: existing.personalComment || "",
      newComment: merged.personalComment || "",
      previousNextPractice: existing.nextPracticeContent || "",
      newNextPractice: merged.nextPracticeContent || "",
    });
  }

  Object.assign(existing, merged, {
    status: "PUBLISHED",
    draftRevision: null,
    needsReview: false,
    needsReviewReason: "",
    publishedAt: existing.publishedAt || now,
    publishedBy: teacherId,
    version: (existing.version || 0) + 1,
  });
  await existing.save();

  if (!cls.isDemo) {
    const label = session?.title || `Buổi ${session?.sessionNumber || ""}`;
    await notifyStudentAndParents({
      studentId: String(existing.studentId),
      title: "Nhận xét buổi học đã được cập nhật",
      content: `Giáo viên đã cập nhật nhận xét buổi học "${label}" của lớp ${cls.className}.`,
      parentTitle: "Nhận xét buổi học của con đã cập nhật",
      parentContent: `Giáo viên đã cập nhật nhận xét buổi học "${label}" của lớp ${cls.className}.`,
      type: "SESSION_EVALUATION_UPDATED",
      eventId: `${existing._id}:v${existing.version}`,
      targetId: String(cls._id),
      sessionId: existing.sessionId,
    });
  }

  return presentEvaluationForStaff(existing.toObject(), {
    attendance: {
      status: existing.attendanceStatusSnapshot,
      durationSeconds: existing.attendanceDurationSeconds,
      percentage: existing.attendancePercentageSnapshot,
    },
  });
};

const getClassEvaluationsSummary = async (user, classId) => {
  const cls = await loadLearningClass(classId);
  if (user.role !== "ADMIN" && !isClassTeacher(user, cls)) {
    throw FORBIDDEN("Bạn không có quyền xem tổng hợp đánh giá của lớp này.");
  }

  const summaries = await loadEvaluationSummaries([cls], { includeDemo: Boolean(cls.isDemo) });
  return summaries.get(String(cls._id));
};

function groupBy(records, field) {
  const map = new Map();
  for (const record of records) {
    const key = String(record[field]);
    if (!map.has(key)) map.set(key, []);
    map.get(key).push(record);
  }
  return map;
}

const loadEvaluationSummaries = async (classes, { includeDemo = false, matchSession = {}, now = clock.getNow(), enrollments: suppliedRoster } = {}) => {
  if (!classes.length) return new Map();
  const classIds = classes.map((cls) => cls._id);
  const real = includeDemo ? {} : { isDemo: { $ne: true } };
  const [sessions, enrollments] = await Promise.all([
    Session.find({ classId: { $in: classIds }, status: "COMPLETED", "rescheduleMetadata.rescheduledToSessionId": null,
      ...real, ...matchSession }).select("classId title sessionNumber startDatetime actualEndAt attendanceFinalizedAt endDatetime")
      .sort({ startDatetime: 1, _id: 1 }).lean(),
    suppliedRoster ?? Enrollment.find({ classId: { $in: classIds }, enrollmentStatus: { $in: ACTIVE_ENROLLMENT } })
      .select("classId studentId enrolledAt createdAt").lean(),
  ]);
  const sessionIds = sessions.map(({ _id }) => _id);
  const [attendances, evaluations] = sessionIds.length ? await Promise.all([
    SessionAttendance.find({ sessionId: { $in: sessionIds } }).select("sessionId studentId attendanceStatus evaluationStatus").lean(),
    SessionEvaluation.find({ sessionId: { $in: sessionIds }, ...real }).select("sessionId studentId status needsReview").lean(),
  ]) : [[], []];
  const rosterByClass = groupBy(enrollments, "classId");
  const sessionsByClass = groupBy(sessions, "classId");
  const attendanceBySession = groupBy(attendances, "sessionId");
  const evaluationsBySession = groupBy(evaluations, "sessionId");
  return new Map(classes.map((cls) => {
    const id = String(cls._id);
    return [id, summarizeEvaluations(cls, sessionsByClass.get(id) || [], rosterByClass.get(id) || [],
      attendanceBySession, evaluationsBySession, now)];
  }));
};

const summarizeEvaluations = (cls, sessions, enrollments, attendances, evaluations, now) => {
  let totalEligible = 0;
  let totalPublished = 0;
  let overdueSessionsCount = 0;
  let totalMissing = 0;

  const sessionRows = sessions.map((s) => {
    const sid = String(s._id);
    const sAttMap = new Map((attendances.get(sid) || []).map((entry) => [String(entry.studentId), entry]));
    const sEvalMap = new Map((evaluations.get(sid) || []).map((entry) => [String(entry.studentId), entry]));
    const endedAt = getSessionEndedAt(s);
    const studentIds = new Set([...sAttMap.keys(), ...sEvalMap.keys()]);
    for (const enrollment of enrollments) {
      const joinedAt = enrollment.enrolledAt || enrollment.createdAt;
      if (!endedAt || !joinedAt || +new Date(joinedAt) <= +new Date(endedAt)) studentIds.add(String(enrollment.studentId));
    }

    let absentCount = 0;
    let publishedCount = 0;
    let draftCount = 0;
    let needsReviewCount = 0;

    for (const stuId of studentIds) {
      const ev = sEvalMap.get(stuId);
      const att = sAttMap.get(stuId);
      const attSnap = deriveAttendanceSnapshot(att);
      if (["NOT_EVALUATED_ABSENT", "EXCUSED_TRANSFER_OUT"].includes(ev?.status) || (!ev && isAbsentAttendance(attSnap.status))) {
        absentCount += 1;
      } else if (ev?.status === "PUBLISHED") {
        publishedCount += 1;
      } else if (ev?.status === "DRAFT") {
        draftCount += 1;
      }
      if (ev?.needsReview) needsReviewCount += 1;
    }

    const eligibleCount = studentIds.size - absentCount;
    const missingCount = Math.max(0, eligibleCount - publishedCount);
    const overdue24h =
      !cls.isDemo &&
      Boolean(endedAt && now.getTime() - new Date(endedAt).getTime() >= OVERDUE_MS) &&
      missingCount > 0;

    totalEligible += eligibleCount;
    totalPublished += publishedCount;
    totalMissing += missingCount;
    if (overdue24h) overdueSessionsCount += 1;

    return {
      sessionId: sid,
      title: s.title,
      sessionNumber: s.sessionNumber ?? null,
      endedAt,
      totalStudents: studentIds.size,
      eligibleCount,
      evaluatedCount: publishedCount,
      draftCount,
      missingCount,
      absentCount,
      needsReviewCount,
      overdue24h,
      completed: missingCount === 0,
    };
  });

  const completionRate = totalEligible > 0 ? Math.round((totalPublished / totalEligible) * 100) : 100;

  return {
    classId: String(cls._id),
    className: cls.className,
    isDemo: Boolean(cls.isDemo),
    summary: {
      completedSessionsCount: sessionRows.length,
      overdueSessionsCount,
      incompleteSessionsCount: sessionRows.filter((r) => !r.completed).length,
      totalEligible,
      totalPublished,
      totalMissing,
      completionRate,
    },
    sessions: sessionRows,
  };
};

// ============================================================================
// ADMIN: PLATFORM EVALUATION COMPLIANCE MONITORING (READ-ONLY)
// ============================================================================

const getAdminEvaluationCompliance = async (query = {}, paging = { page: 1, pageSize: 20, skip: 0 }) => {
  const now = clock.getNow();
  const classFilter = { isDemo: { $ne: true }, status: { $in: ["OPEN", "IN_PROGRESS", "COMPLETED"] }, ...NOT_DELETED };
  if (query.teacherId) {
    assertId(query.teacherId, "Giáo viên không hợp lệ.", "VALIDATION_ERROR");
    classFilter.teacherId = query.teacherId;
  }

  const classes = await Class.find(classFilter).select("_id className teacherId teacherName").lean();
  if (!classes.length) {
    return {
      ...paged([], 0, paging),
      overallRate: 100,
      overdueSessionsCount: 0,
      totalMissingEvaluations: 0,
    };
  }

  const rows = [];
  let grandEligible = 0;
  let grandPublished = 0;
  let grandOverdue = 0;
  let grandMissing = 0;

  const summaries = await loadEvaluationSummaries(classes, { now });
  for (const cls of classes) {
    const data = summaries.get(String(cls._id));
    if (!data.sessions.length) continue;
    grandEligible += data.summary.totalEligible;
    grandPublished += data.summary.totalPublished;
    grandOverdue += data.summary.overdueSessionsCount;
    grandMissing += data.summary.totalMissing;

    for (const s of data.sessions) {
      if (query.overdueOnly === "true" && !s.overdue24h) continue;
      rows.push({
        classId: String(cls._id),
        className: cls.className,
        teacherId: String(cls.teacherId),
        teacherName: cls.teacherName || "Giáo viên",
        ...s,
      });
    }
  }

  rows.sort((a, b) => Number(b.overdue24h) - Number(a.overdue24h) || new Date(b.endedAt || 0) - new Date(a.endedAt || 0));
  const total = rows.length;
  const pageItems = rows.slice(paging.skip, paging.skip + paging.pageSize);
  const overallRate = grandEligible > 0 ? Math.round((grandPublished / grandEligible) * 100) : 100;

  return {
    ...paged(pageItems, total, paging),
    overallRate,
    overdueSessionsCount: grandOverdue,
    totalMissingEvaluations: grandMissing,
    checkedAt: now,
  };
};

// ============================================================================
// STUDENT & PARENT VIEWS (PUBLISHED ONLY — ZERO DRAFT LEAKAGE)
// ============================================================================

const listStudentClassEvaluations = async (studentUser, classId, paging = { page: 1, pageSize: 20, skip: 0 }) => {
  await assertPermission("student.learning", studentUser.role);
  const cls = await loadLearningClass(classId);
  await authorizeLearning(studentUser, cls);

  const filter = {
    classId: cls._id,
    studentId: studentUser.id,
    status: { $in: ["PUBLISHED", "NOT_EVALUATED_ABSENT"] },
  };
  const [docs, total] = await Promise.all([
    SessionEvaluation.find(filter).sort({ publishedAt: -1, createdAt: -1 }).skip(paging.skip).limit(paging.pageSize).lean(),
    SessionEvaluation.countDocuments(filter),
  ]);

  const sessionIds = docs.map((d) => d.sessionId);
  const teacherIds = [...new Set(docs.map((d) => String(d.teacherId)))];
  const [sessions, teachers] = await Promise.all([
    sessionIds.length ? Session.find({ _id: { $in: sessionIds } }).select("_id title sessionNumber actualEndAt endDatetime").lean() : [],
    teacherIds.length ? User.find({ _id: { $in: teacherIds } }).select("_id email teacherProfile.fullName").lean() : [],
  ]);

  const sessionMap = new Map(sessions.map((s) => [String(s._id), s]));
  const classMap = new Map([[String(cls._id), cls]]);
  const teacherMap = new Map(teachers.map((t) => [String(t._id), t]));

  return paged(
    docs.map((ev) => presentEvaluationForLearner(ev, { sessionMap, classMap, teacherMap })),
    total,
    paging
  );
};

const getStudentSessionEvaluation = async (studentUser, sessionId) => {
  await assertPermission("student.learning", studentUser.role);
  assertId(sessionId, "Không tìm thấy buổi học.", "SESSION_NOT_FOUND");
  const session = await Session.findById(sessionId).select("_id classId title sessionNumber actualEndAt endDatetime").lean();
  if (!session) throw sessionNotFound();

  const cls = await loadLearningClass(session.classId);
  await authorizeLearning(studentUser, cls);

  const ev = await SessionEvaluation.findOne({
    sessionId: session._id,
    studentId: studentUser.id,
    status: { $in: ["PUBLISHED", "NOT_EVALUATED_ABSENT"] },
  }).lean();

  if (!ev) return { evaluation: null };

  const teacher = await User.findById(ev.teacherId).select("_id email teacherProfile.fullName").lean();
  return {
    evaluation: presentEvaluationForLearner(ev, {
      sessionMap: new Map([[String(session._id), session]]),
      classMap: new Map([[String(cls._id), cls]]),
      teacherMap: teacher ? new Map([[String(teacher._id), teacher]]) : new Map(),
    }),
  };
};

const listParentChildEvaluations = async (parentUser, studentId, query = {}, paging = { page: 1, pageSize: 20, skip: 0 }) => {
  await assertPermission("parent.children", parentUser.role);
  await assertPermission("parent.learning", parentUser.role);
  await assertLinkedChild(parentUser.id, studentId);
  if (query.sessionId) assertId(query.sessionId, "Buổi học không hợp lệ.", "VALIDATION_ERROR");

  const filter = {
    studentId,
    ...(query.sessionId && { sessionId: query.sessionId }),
    status: { $in: ["PUBLISHED", "NOT_EVALUATED_ABSENT"] },
    isDemo: { $ne: true },
  };
  if (query.classId) {
    assertId(query.classId, "Lớp học không hợp lệ.", "VALIDATION_ERROR");
    filter.classId = query.classId;
  }
  if (query.from || query.to) {
    filter.publishedAt = {};
    if (query.from) filter.publishedAt.$gte = new Date(query.from);
    if (query.to) filter.publishedAt.$lte = new Date(query.to);
  }

  const [docs, total] = await Promise.all([
    SessionEvaluation.find(filter).sort({ publishedAt: -1, createdAt: -1 }).skip(paging.skip).limit(paging.pageSize).lean(),
    SessionEvaluation.countDocuments(filter),
  ]);

  const sessionIds = [...new Set(docs.map((d) => String(d.sessionId)))];
  const classIds = [...new Set(docs.map((d) => String(d.classId)))];
  const teacherIds = [...new Set(docs.map((d) => String(d.teacherId)))];

  const [sessions, classes, teachers] = await Promise.all([
    sessionIds.length ? Session.find({ _id: { $in: sessionIds } }).select("_id title sessionNumber actualEndAt endDatetime").lean() : [],
    classIds.length ? Class.find({ _id: { $in: classIds } }).select("_id className courseTitle").lean() : [],
    teacherIds.length ? User.find({ _id: { $in: teacherIds } }).select("_id email teacherProfile.fullName").lean() : [],
  ]);

  const sessionMap = new Map(sessions.map((s) => [String(s._id), s]));
  const classMap = new Map(classes.map((c) => [String(c._id), c]));
  const teacherMap = new Map(teachers.map((t) => [String(t._id), t]));

  return paged(
    docs.map((ev) => presentEvaluationForLearner(ev, { sessionMap, classMap, teacherMap })),
    total,
    paging
  );
};

// ============================================================================
// ATTENDANCE CORRECTION HOOK & 24H OVERDUE REMINDER CRON
// ============================================================================

const handleAttendanceCorrected = async (sessionId, studentId, { previousStatus, newStatus, attendancePercentage } = {}) => {
  const ev = await SessionEvaluation.findOne({ sessionId, studentId });
  if (!ev) return { updated: false };
  if (!["PUBLISHED", "NOT_EVALUATED_ABSENT"].includes(ev.status)) return { updated: false };

  const mappedStatus =
    newStatus === "PRESENT" && typeof attendancePercentage === "number" && attendancePercentage > 0 && attendancePercentage < 80
      ? "PARTIAL_ATTENDANCE"
      : SessionEvaluation.ATTENDANCE_SNAPSHOT_STATUSES.includes(newStatus)
        ? newStatus
        : ev.attendanceStatusSnapshot;

  const reason = `Điểm danh được điều chỉnh từ ${ATTENDANCE_LABELS[previousStatus] || previousStatus} sang ${ATTENDANCE_LABELS[mappedStatus] || mappedStatus}. Vui lòng rà soát lại nhận xét.`;
  const now = clock.getNow();

  await SessionEvaluation.updateOne(
    { _id: ev._id },
    {
      $set: {
        attendanceStatusSnapshot: mappedStatus,
        ...(typeof attendancePercentage === "number" ? { attendancePercentageSnapshot: Math.round(attendancePercentage) } : {}),
        needsReview: true,
        needsReviewReason: reason,
        needsReviewFlaggedAt: now,
      },
      $inc: { version: 1 },
    }
  );

  await notify(
    ev.teacherId,
    "Cần rà soát lại nhận xét buổi học",
    reason,
    "SESSION_EVALUATION_REVIEW_REQUIRED",
    {
      targetId: String(ev.classId),
      sessionId: ev.sessionId,
      dedupeKey: `SESSION_EVALUATION_REVIEW:${ev._id}:${now.toISOString().slice(0, 16)}`,
    }
  );

  return { updated: true, evaluationId: String(ev._id) };
};

const sendSessionEvaluationReminders = async (now = clock.getNow()) => {
  const { permissions } = await roleAccess("TEACHER");
  if (!permissions.includes("teacher.evaluation")) return { checked: 0, reminded: 0 };
  const cutoff24h = new Date(now.getTime() - OVERDUE_MS);
  const rolloutEnv = process.env.SESSION_EVALUATION_ROLLOUT_AT;
  const minWindow = rolloutEnv
    ? new Date(rolloutEnv)
    : new Date(now.getTime() - LEGACY_LOOKBACK_DAYS * 24 * 60 * 60 * 1000);

  const sessions = await Session.find({
    status: "COMPLETED",
    $or: [
      { actualEndAt: { $lte: cutoff24h, $gte: minWindow } },
      { actualEndAt: null, endDatetime: { $lte: cutoff24h, $gte: minWindow } },
    ],
  })
    .select("_id classId teacherId title sessionNumber actualEndAt endDatetime")
    .lean();

  let checked = 0;
  let reminded = 0;

  for (const session of sessions) {
    checked += 1;
    const cls = await Class.findOne({ _id: session.classId, isDemo: { $ne: true }, ...NOT_DELETED })
      .select("_id className teacherId isDemo")
      .lean();
    if (!cls || cls.isDemo) continue;

    const roster = await resolveSessionRoster(cls, session);
    let missingCount = 0;
    for (const sid of roster.studentIds) {
      const ev = roster.evalByStudent.get(sid);
      const att = roster.attendanceByStudent.get(sid);
      const attSnap = deriveAttendanceSnapshot(att);
      if (ev?.status === "PUBLISHED" || ev?.status === "NOT_EVALUATED_ABSENT") continue;
      if (!ev && isAbsentAttendance(attSnap.status)) continue;
      missingCount += 1;
    }

    if (missingCount > 0) {
      const dedupeKey = `SESSION_EVALUATION_REMINDER:${session._id}`;
      const alreadySent = await Notification.exists({ dedupeKey });
      if (alreadySent) continue;
      const label = session.title || `Buổi ${session.sessionNumber || ""}`;
      await notify(
        session.teacherId || cls.teacherId,
        "Nhắc hoàn thành đánh giá buổi học (quá 24 giờ)",
        `Buổi học "${label}" của lớp ${cls.className} còn ${missingCount} học sinh chưa được công bố nhận xét.`,
        "SESSION_EVALUATION_REMINDER",
        {
          targetId: String(cls._id),
          sessionId: session._id,
          dedupeKey,
        }
      );
      reminded += 1;
    }
  }

  return { checked, reminded };
};

// ============================================================================
// GRADEBOOK & PROGRESS HELPER FOR PROMPT 09 & PROMPT 10
// ============================================================================

const getPublishedSessionEvaluations = async (classId, { studentId = null } = {}) => {
  assertId(classId, "Không tìm thấy lớp học.", "CLASS_NOT_FOUND");
  const cls = await Class.findOne({ _id: classId, ...NOT_DELETED }).select("_id isDemo").lean();
  if (!cls || cls.isDemo) return [];

  return loadPublishedEvaluations([cls._id], studentId);
};

const loadPublishedEvaluations = async (classIds, studentId) => {
  if (!classIds.length) return [];
  const filter = {
    classId: { $in: classIds },
    status: "PUBLISHED",
    isDemo: { $ne: true },
  };
  if (studentId) filter.studentId = studentId;

  const docs = await SessionEvaluation.find(filter).sort({ publishedAt: 1, _id: 1 })
    .select("classId sessionId studentId enrollmentId curriculumUnitId attendanceStatusSnapshot masteryLevel objectiveCompletionLevel attitudeLevel objectiveIds skillsAchieved objectiveAssessments skillAssessments improvementAreas personalComment nextPracticeContent publishedAt")
    .lean();
  return docs.map((ev) => ({
    evaluationId: String(ev._id),
    classId: String(ev.classId),
    sessionId: String(ev.sessionId),
    studentId: String(ev.studentId),
    enrollmentId: String(ev.enrollmentId),
    curriculumUnitId: ev.curriculumUnitId ? String(ev.curriculumUnitId) : null,
    attendanceStatusSnapshot: ev.attendanceStatusSnapshot,
    masteryLevel: ev.masteryLevel,
    objectiveCompletionLevel: ev.objectiveCompletionLevel,
    attitudeLevel: ev.attitudeLevel,
    objectiveIds: (ev.objectiveIds || []).map(String),
    skillsAchieved: (ev.skillsAchieved || []).map((s) => ({ skillId: String(s.skillId), name: s.name })),
    objectiveAssessments: ev.objectiveAssessments || [],
    skillAssessments: ev.skillAssessments || [],
    improvementAreas: ev.improvementAreas || [],
    personalComment: ev.personalComment || "",
    nextPracticeContent: ev.nextPracticeContent || "",
    publishedAt: ev.publishedAt,
  }));
};

module.exports = {
  getSessionEvaluationsForStaff,
  upsertSessionEvaluations,
  updateSingleEvaluation,
  getClassEvaluationsSummary,
  getAdminEvaluationCompliance,
  loadEvaluationSummaries,
  listStudentClassEvaluations,
  getStudentSessionEvaluation,
  listParentChildEvaluations,
  resolveSessionRoster,
  handleAttendanceCorrected,
  sendSessionEvaluationReminders,
  getPublishedSessionEvaluations,
  loadPublishedEvaluations,
};
