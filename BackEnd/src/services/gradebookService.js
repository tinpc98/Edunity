const mongoose = require("mongoose");
const {
  Assessment,
  AssessmentAttempt,
  Assignment,
  AssignmentSubmission,
  Class,
  Enrollment,
  GradeHistory,
  GradebookConfig,
  Session,
  SessionAttendance,
  SessionEvaluation,
  StudentProgressReview,
  User,
} = require("../models");
const { AppError, FORBIDDEN } = require("../utils/errors");
const { assertId, isBlank, paged, validationError } = require("../utils/http");
const clock = require("../utils/clock");
const { authorizeLearning, isClassTeacher, loadLearningClass } = require("./learningAccess");
const { getVerifiedTeacher } = require("./teacherClassService");
const { pickOfficialPublishedAttempt } = require("./assessmentService");
const { assertLinkedChild, notifyLinkedParents } = require("./familyLinkService");
const { notify } = require("./notificationService");
const { audit } = require("./auditService");
const { access: roleAccess, assertPermission } = require("./rolePermissionService");
const { buildXlsxBuffer } = require("../utils/xlsxBuilder");

const NOT_DELETED = { isDeleted: { $ne: true } };
const ACTIVE_ENROLLMENT = ["CONFIRMED", "COMPLETED"];
const DAY_MS = 24 * 60 * 60 * 1000;

const round2 = (n) => (n === null || n === undefined || !Number.isFinite(n) ? null : Math.round(n * 100) / 100);

const getFinalReviewReadiness = async (cls, session = null) => {
  const sessions = await Session.find({ classId: cls._id, status: { $ne: "CANCELLED" }, lifecycleState: { $ne: "RESCHEDULED" }, ...NOT_DELETED })
    .select("_id status lifecycleState rescheduleMetadata.rescheduledToSessionId").session(session).lean();
  const currentSessions = sessions.filter((item) => !item.rescheduleMetadata?.rescheduledToSessionId);
  const completedCount = currentSessions.filter((item) => item.status === "COMPLETED").length;
  const totalCount = currentSessions.length;
  const pendingCount = totalCount - completedCount;
  const reason = totalCount === 0
    ? "Chưa có buổi học hợp lệ trong chương trình để đánh giá tiến độ."
    : pendingCount > 0
      ? `Còn ${pendingCount} buổi học chưa hoàn thành.`
      : null;
  return { canReview: totalCount > 0 && completedCount === totalCount, completedCount, totalCount, pendingCount, reason };
};

const assertFinalReviewReady = async (cls, session = null) => {
  const readiness = await getFinalReviewReadiness(cls, session);
  if (!readiness.canReview) {
    throw new AppError(
      `Chức năng nhận xét cuối khóa sẽ được mở sau khi lớp học hoàn thành toàn bộ chương trình. Tiến độ: ${readiness.completedCount}/${readiness.totalCount} buổi. ${readiness.reason || ""}`.trim(),
      "CLASS_PROGRAM_NOT_COMPLETE",
      409,
      readiness
    );
  }
  return readiness;
};

const defaultConfigShape = (classId, teacherId) => ({
  classId: String(classId),
  teacherId: teacherId ? String(teacherId) : null,
  assignmentWeight: 40,
  testWeight: 60,
  attendanceWeight: 0,
  scaleMax: 10,
  roundingDecimals: 2,
  missingPolicy: "EXCLUDE_WITH_FLAG",
  missingPolicyEffectiveFrom: null,
  multipleAttemptPolicy: "LATEST",
  effectiveFrom: null,
  postFinalizeEditWindowDays: 7,
  firstFinalizedAt: null,
  editUnlockUntil: null,
  editUnlockReason: "",
  isFinalized: false,
  finalizedAt: null,
  version: 1,
});

const presentConfig = (doc, classId, teacherId) => {
  if (!doc) return defaultConfigShape(classId, teacherId);
  const now = clock.getNow();
  const windowDays = doc.postFinalizeEditWindowDays || 7;
  const editWindowEndsAt = doc.firstFinalizedAt
    ? new Date(new Date(doc.firstFinalizedAt).getTime() + windowDays * DAY_MS)
    : null;
  const unlockActive = Boolean(doc.editUnlockUntil && now <= new Date(doc.editUnlockUntil));
  const withinWindow = !editWindowEndsAt || now <= editWindowEndsAt;

  return {
    id: String(doc._id),
    classId: String(doc.classId),
    teacherId: String(doc.teacherId),
    assignmentWeight: doc.assignmentWeight,
    testWeight: doc.testWeight,
    attendanceWeight: 0,
    scaleMax: doc.scaleMax || 10,
    roundingDecimals: doc.roundingDecimals || 2,
    missingPolicy: doc.missingPolicy || "EXCLUDE_WITH_FLAG",
    missingPolicyEffectiveFrom: doc.missingPolicyEffectiveFrom || null,
    multipleAttemptPolicy: doc.multipleAttemptPolicy || "LATEST",
    effectiveFrom: doc.effectiveFrom || doc.createdAt || null,
    postFinalizeEditWindowDays: windowDays,
    firstFinalizedAt: doc.firstFinalizedAt || null,
    editWindowEndsAt,
    editUnlockUntil: doc.editUnlockUntil || null,
    editUnlockReason: doc.editUnlockReason || "",
    canEditGrades: withinWindow || unlockActive,
    isFinalized: Boolean(doc.isFinalized),
    finalizedAt: doc.finalizedAt || null,
    version: doc.version || 1,
    updatedAt: doc.updatedAt || null,
  };
};

// Enforces OD-08 7-day post-finalization edit window across assignment, assessment & gradebook APIs
const assertGradeEditAllowed = async (classId, session = null, studentIds = null) => {
  const cfg = await GradebookConfig.findOne({ classId }).session(session).lean();
  const now = clock.getNow();
  if (cfg?.editUnlockUntil && now <= new Date(cfg.editUnlockUntil)) {
    return { allowed: true, config: cfg, unlockedByAdmin: true };
  }
  const window = (cfg?.postFinalizeEditWindowDays || 7) * DAY_MS;
  const expired = (anchor) => anchor && +now > +new Date(anchor) + window;
  if (studentIds === null) {
    if (!expired(cfg?.firstFinalizedAt)) return { allowed: true, config: cfg };
  } else {
    const ids = Array.isArray(studentIds) ? studentIds : [studentIds];
    const reviews = ids.length ? await StudentProgressReview.find({ classId, studentId: { $in: ids },
      reviewType: "FINAL_SUMMARY", status: { $in: ["PUBLISHED", "REVISED"] } })
      .select("firstPublishedAt finalizedAt publishedAt").session(session).lean() : [];
    if (!reviews.some((review) => expired(review.firstPublishedAt || review.finalizedAt || cfg?.firstFinalizedAt || review.publishedAt))) {
      return { allowed: true, config: cfg };
    }
  }

  throw new AppError(
    "Đã quá thời hạn 7 ngày chỉnh sửa điểm kể từ lần công bố tổng kết đầu tiên. Vui lòng liên hệ Quản trị viên để được mở quyền chỉnh sửa tạm thời.",
    "GRADE_EDIT_WINDOW_EXPIRED",
    409
  );
};

// Marks published FINAL_SUMMARY as needing update when a source assignment/assessment grade changes
const flagFinalSummaryNeedsUpdate = async (classId, studentId, reason = "Điểm thành phần đã thay đổi sau khi tổng kết.", session = null) => {
  const opts = session ? { session } : {};
  await StudentProgressReview.updateOne(
    { classId, studentId, reviewType: "FINAL_SUMMARY", status: { $in: ["PUBLISHED", "REVISED"] } },
    { $set: { needsUpdate: true, needsUpdateReason: String(reason).slice(0, 500) } },
    opts
  );
};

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
}) => {
  await notify(studentId, title, content, type, {
    targetId,
    classId: targetId,
    dedupeKey: `${type}:STUDENT:${studentId}:${eventId}`,
  });
  if (await canNotifyParentLearning()) {
    await notifyLinkedParents(studentId, parentTitle || title, parentContent || content, type, eventId, {
      targetId: studentId,
      classId: targetId,
    });
  }
};

// Core gradebook matrix calculation (single source of truth from Prompt 06, 07, 08)
const loadGradebookSources = async (classId, { studentIdFilter, session, isDemo, publishedReviewsOnly = false }) => {
  const demoScope = isDemo ? {} : { isDemo: { $ne: true } };
  const read = async (queries) => {
    if (!session) return Promise.all(queries);
    const results = [];
    for (const query of queries) results.push(Array.isArray(query) ? query : await query.session(session));
    return results;
  };
  const [configs, enrollments, assignments, assessments, sessions, attendances, evaluations, reviews] =
    await read([
      GradebookConfig.find({ classId }).lean(),
      Enrollment.find({
        classId,
        enrollmentStatus: { $in: ACTIVE_ENROLLMENT },
        ...(studentIdFilter ? { studentId: studentIdFilter } : {}),
      })
        .sort({ createdAt: 1, _id: 1 })
        .select("_id classId studentId enrollmentStatus enrolledAt createdAt")
        .lean(),
      Assignment.find({
        classId,
        status: { $in: ["PUBLISHED", "CLOSED", "ARCHIVED"] },
        ...demoScope,
        ...NOT_DELETED,
      })
        .sort({ dueAt: 1, createdAt: 1 })
        .select("_id classId title maxScore dueAt lateUntil status publishAt publishedAt archivedAt sessionId")
        .lean(),
      Assessment.find({
        classId,
        status: { $in: ["PUBLISHED", "CLOSED", "ARCHIVED"] },
        ...demoScope,
        ...NOT_DELETED,
      })
        .sort({ openAt: 1, createdAt: 1 })
        .select("_id classId title assessmentType totalPoints openAt closeAt status scoringMethod publishedAt archivedAt sessionId")
        .lean(),
      Session.find({ classId, status: "COMPLETED", ...demoScope })
        .select("_id classId title sessionNumber startDatetime actualEndAt attendanceFinalizedAt endDatetime rescheduleMetadata.rescheduledToSessionId")
        .lean(),
      SessionAttendance.find({
        classId,
        ...(studentIdFilter ? { studentId: studentIdFilter } : {}),
      })
        .select("classId sessionId studentId attendanceStatus evaluationStatus attendancePercentage isLate")
        .lean(),
      SessionEvaluation.find({
        classId,
        ...demoScope,
        ...(studentIdFilter ? { studentId: studentIdFilter } : {}),
      })
        .select("classId sessionId studentId status masteryLevel needsReview skillsAchieved improvementAreas personalComment publishedAt")
        .lean(),
      StudentProgressReview.find({
        classId,
        ...demoScope,
        ...(publishedReviewsOnly ? { status: { $in: ["PUBLISHED", "REVISED"] } } : {}),
        ...(studentIdFilter ? { studentId: studentIdFilter } : {}),
      })
        .sort({ createdAt: -1 })
        .lean(),
    ]);

  const assignmentIds = assignments.map((a) => a._id);
  const assessmentIds = assessments.map((a) => a._id);

  const [submissions, attempts] = await read([
    assignmentIds.length
      ? AssignmentSubmission.find({
          classId,
          assignmentId: { $in: assignmentIds },
          ...demoScope,
          ...(studentIdFilter ? { studentId: studentIdFilter } : {}),
        })
          .select(
            "_id classId assignmentId studentId enrollmentId workStatus activeVersionNumber score maxScoreSnapshot normalizedScore10 publishedAt latestSubmittedAt resubmitDueAt isLate"
          )
          .lean()
      : [],
    assessmentIds.length
      ? AssessmentAttempt.find({
          classId,
          assessmentId: { $in: assessmentIds },
          ...demoScope,
          ...(studentIdFilter ? { studentId: studentIdFilter } : {}),
        })
          .sort({ attemptNumber: 1 })
          .select(
            "_id classId assessmentId studentId enrollmentId attemptNumber status totalScore maxScoreSnapshot normalizedScore10 submittedAt publishedAt"
          )
          .lean()
      : [],
  ]);

  return { configs, enrollments, assignments, assessments, sessions, attendances, evaluations, reviews, submissions, attempts };
};

const computeClassGradebookData = async (cls, {
  includeDrafts = false, studentIdFilter = null, session = null, sources = null,
} = {}) => {
  const now = clock.getNow();
  const data = sources || await loadGradebookSources(cls._id, { studentIdFilter, session, isDemo: cls.isDemo });
  const { configs, enrollments, assignments, assessments, sessions, attendances, evaluations, reviews, submissions, attempts } = data;
  const config = presentConfig(configs[0], cls._id, cls.teacherId);

  // Build student universe (active/completed enrollments + anyone with historical submissions/attempts/reviews)
  const enrollmentByStudent = new Map(enrollments.map((e) => [String(e.studentId), e]));
  const studentIdSet = new Set(enrollmentByStudent.keys());
  for (const s of submissions) studentIdSet.add(String(s.studentId));
  for (const a of attempts) studentIdSet.add(String(a.studentId));
  for (const r of reviews) studentIdSet.add(String(r.studentId));
  const studentIds = [...studentIdSet];

  // Lookup historical enrollments if any student transferred/withdrew after generating scores
  const missingEnrollIds = studentIds.filter((sid) => !enrollmentByStudent.has(sid));
  if (!sources && missingEnrollIds.length) {
    const hist = await Enrollment.find({ classId: cls._id, studentId: { $in: missingEnrollIds } })
      .sort({ createdAt: -1 })
      .select("_id studentId enrollmentStatus enrolledAt createdAt")
      .session(session)
      .lean();
    for (const h of hist) {
      const sid = String(h.studentId);
      if (!enrollmentByStudent.has(sid)) enrollmentByStudent.set(sid, h);
    }
  }

  const users = !sources && studentIds.length
    ? await User.find({ _id: { $in: studentIds } }).select("email studentProfile.fullName").session(session).lean()
    : [];
  const userById = new Map(users.map((u) => [String(u._id), u]));

  const subByKey = new Map(submissions.map((s) => [`${s.studentId}:${s.assignmentId}`, s]));
  const attemptsByKey = new Map();
  for (const att of attempts) {
    const key = `${att.studentId}:${att.assessmentId}`;
    const list = attemptsByKey.get(key) || [];
    list.push(att);
    attemptsByKey.set(key, list);
  }
  const attByStudentSession = new Map(attendances.map((a) => [`${a.studentId}:${a.sessionId}`, a]));
  const evalByStudentSession = new Map(evaluations.map((ev) => [`${ev.studentId}:${ev.sessionId}`, ev]));
  const reviewsByStudent = new Map();
  for (const r of reviews) {
    const sid = String(r.studentId);
    const list = reviewsByStudent.get(sid) || [];
    list.push(r);
    reviewsByStudent.set(sid, list);
  }

  const sessionNumbers = new Map(sessions.map((item) => [String(item._id), item.sessionNumber ?? null]));
  const columns = [
    ...assignments.map((a) => ({
      id: String(a._id),
      kind: "ASSIGNMENT",
      title: a.title,
      maxScore: a.maxScore,
      dueAt: a.dueAt,
      sessionId: a.sessionId ? String(a.sessionId) : null,
      sessionNumber: a.sessionId ? sessionNumbers.get(String(a.sessionId)) ?? null : null,
      status: a.status,
      archived: a.status === "ARCHIVED",
    })),
    ...assessments.map((a) => ({
      id: String(a._id),
      kind: "ASSESSMENT",
      title: a.title,
      assessmentType: a.assessmentType,
      maxScore: a.totalPoints,
      closeAt: a.closeAt,
      sessionId: a.sessionId ? String(a.sessionId) : null,
      sessionNumber: a.sessionId ? sessionNumbers.get(String(a.sessionId)) ?? null : null,
      status: a.status,
      archived: a.status === "ARCHIVED",
    })),
  ];

  const policyZeroFromMs = config.missingPolicyEffectiveFrom
    ? new Date(config.missingPolicyEffectiveFrom).getTime()
    : null;
  const usePolicyZero = config.missingPolicy === "ZERO_AFTER_DEADLINE" && policyZeroFromMs !== null;

  const rows = studentIds
    .map((sid) => {
      const u = userById.get(sid);
      const enroll = enrollmentByStudent.get(sid);
      const enrolledAtMs = enroll?.enrolledAt
        ? new Date(enroll.enrolledAt).getTime()
        : enroll?.createdAt
          ? new Date(enroll.createdAt).getTime()
          : null;

      const cells = {};
      const assignmentRawScores = [];
      const testRawScores = [];
      const sourceItems = [];

      let completedAssignments = 0;
      let missingAssignments = 0;
      let pendingGradeAssignments = 0;
      let draftGradeAssignments = 0;

      for (const a of assignments) {
        const aId = String(a._id);
        const sub = subByKey.get(`${sid}:${aId}`);
        const isOverdue = Boolean(a.dueAt && now > new Date(a.dueAt));
        const eligibleForPolicyZero =
          usePolicyZero && isOverdue && a.publishedAt && new Date(a.publishedAt).getTime() >= policyZeroFromMs;

        if (sub && sub.workStatus === "PUBLISHED" && sub.score !== null && sub.score !== undefined) {
          const max = Number(sub.maxScoreSnapshot || a.maxScore || 10);
          const rawNorm10 = max > 0 ? (Number(sub.score) / max) * 10 : 0;
          assignmentRawScores.push(rawNorm10);
          completedAssignments += 1;
          const displayNorm10 = round2(rawNorm10);
          cells[aId] = {
            kind: "ASSIGNMENT",
            itemId: aId,
            submissionId: String(sub._id),
            versionNumber: sub.activeVersionNumber || 1,
            state: "PUBLISHED",
            stateLabel: "Đã công bố",
            score: sub.score,
            maxScore: max,
            normalizedScore10: displayNorm10,
            isLate: Boolean(sub.isLate),
            policyZero: false,
            publishedAt: sub.publishedAt,
          };
          sourceItems.push({
            kind: "ASSIGNMENT",
            itemId: a._id,
            title: a.title,
            score: sub.score,
            maxScore: max,
            normalizedScore10: displayNorm10,
            state: "PUBLISHED",
            policyZero: false,
          });
        } else if (sub && ["GRADED", "GRADED_DRAFT"].includes(sub.workStatus)) {
          draftGradeAssignments += 1;
          cells[aId] = {
            kind: "ASSIGNMENT",
            itemId: aId,
            submissionId: String(sub._id),
            state: "GRADED_DRAFT",
            stateLabel: "Đã chấm, chưa công bố",
            score: null,
            maxScore: sub.maxScoreSnapshot || a.maxScore,
            normalizedScore10: null,
            ...(includeDrafts ? { draftScore: sub.score, isDraft: true } : {}),
            policyZero: false,
          };
        } else if (sub && (sub.workStatus === "SUBMITTED" || sub.workStatus === "RETURNED_FOR_REVISION")) {
          pendingGradeAssignments += 1;
          cells[aId] = {
            kind: "ASSIGNMENT",
            itemId: aId,
            submissionId: String(sub._id),
            state: sub.workStatus === "RETURNED_FOR_REVISION" ? "RETURNED_FOR_REVISION" : "SUBMITTED_PENDING_GRADE",
            stateLabel: sub.workStatus === "RETURNED_FOR_REVISION" ? "Yêu cầu làm lại" : "Đã nộp, chờ chấm",
            score: null,
            maxScore: a.maxScore,
            normalizedScore10: null,
            policyZero: false,
          };
        } else if (eligibleForPolicyZero) {
          assignmentRawScores.push(0);
          missingAssignments += 1;
          cells[aId] = {
            kind: "ASSIGNMENT",
            itemId: aId,
            state: "POLICY_ZERO",
            stateLabel: "0đ (quá hạn theo chính sách)",
            score: 0,
            maxScore: a.maxScore,
            normalizedScore10: 0,
            policyZero: true,
          };
          sourceItems.push({
            kind: "ASSIGNMENT",
            itemId: a._id,
            title: a.title,
            score: 0,
            maxScore: a.maxScore,
            normalizedScore10: 0,
            state: "POLICY_ZERO",
            policyZero: true,
          });
        } else {
          missingAssignments += 1;
          cells[aId] = {
            kind: "ASSIGNMENT",
            itemId: aId,
            state: isOverdue ? "OVERDUE" : "NOT_SUBMITTED",
            stateLabel: isOverdue ? "Quá hạn chưa nộp" : "Chưa nộp",
            score: null,
            maxScore: a.maxScore,
            normalizedScore10: null,
            policyZero: false,
          };
        }
      }

      let completedAssessments = 0;
      let missingAssessments = 0;
      let pendingGradeAssessments = 0;
      let draftGradeAssessments = 0;

      for (const t of assessments) {
        const tId = String(t._id);
        const list = attemptsByKey.get(`${sid}:${tId}`) || [];
        const official = pickOfficialPublishedAttempt(t, list);
        const latest = list.length ? list[list.length - 1] : null;
        const closed = t.status === "CLOSED" || t.status === "ARCHIVED" || (t.closeAt && now > new Date(t.closeAt));
        const eligibleForPolicyZero =
          usePolicyZero && closed && t.publishedAt && t.openAt &&
          new Date(t.publishedAt).getTime() >= policyZeroFromMs && new Date(t.openAt).getTime() >= policyZeroFromMs;

        if (list.some((att) => ["PENDING_MANUAL_GRADE", "SUBMITTED", "IN_PROGRESS"].includes(att.status))) {
          pendingGradeAssessments += 1;
        }
        if (list.some((att) => att.status === "GRADED")) draftGradeAssessments += 1;

        if (official) {
          const max = Number(official.maxScoreSnapshot || t.totalPoints || 10);
          const rawNorm10 = max > 0 ? (Number(official.totalScore) / max) * 10 : 0;
          testRawScores.push(rawNorm10);
          completedAssessments += 1;
          const displayNorm10 = round2(rawNorm10);
          cells[tId] = {
            kind: "ASSESSMENT",
            itemId: tId,
            attemptId: String(official._id),
            attemptNumber: official.attemptNumber,
            state: "PUBLISHED",
            stateLabel: "Đã công bố",
            score: official.totalScore,
            maxScore: max,
            normalizedScore10: displayNorm10,
            policyZero: false,
            publishedAt: official.publishedAt,
          };
          sourceItems.push({
            kind: "ASSESSMENT",
            itemId: t._id,
            title: t.title,
            score: official.totalScore,
            maxScore: max,
            normalizedScore10: displayNorm10,
            state: "PUBLISHED",
            policyZero: false,
          });
        } else if (latest && latest.status === "GRADED") {
          cells[tId] = {
            kind: "ASSESSMENT",
            itemId: tId,
            attemptId: String(latest._id),
            attemptNumber: latest.attemptNumber,
            state: "GRADED_DRAFT",
            stateLabel: "Đã chấm, chưa công bố",
            score: null,
            maxScore: latest.maxScoreSnapshot || t.totalPoints,
            normalizedScore10: null,
            ...(includeDrafts ? { draftScore: latest.totalScore, isDraft: true } : {}),
            policyZero: false,
          };
        } else if (latest && (latest.status === "PENDING_MANUAL_GRADE" || latest.status === "SUBMITTED" || latest.status === "IN_PROGRESS")) {
          cells[tId] = {
            kind: "ASSESSMENT",
            itemId: tId,
            attemptId: String(latest._id),
            attemptNumber: latest.attemptNumber,
            state: latest.status === "IN_PROGRESS" ? "IN_PROGRESS" : "PENDING_GRADE",
            stateLabel: latest.status === "IN_PROGRESS" ? "Đang làm bài" : "Chờ chấm",
            score: null,
            maxScore: t.totalPoints,
            normalizedScore10: null,
            policyZero: false,
          };
        } else if (eligibleForPolicyZero) {
          testRawScores.push(0);
          missingAssessments += 1;
          cells[tId] = {
            kind: "ASSESSMENT",
            itemId: tId,
            state: "POLICY_ZERO",
            stateLabel: "0đ (vắng kiểm tra theo chính sách)",
            score: 0,
            maxScore: t.totalPoints,
            normalizedScore10: 0,
            policyZero: true,
          };
          sourceItems.push({
            kind: "ASSESSMENT",
            itemId: t._id,
            title: t.title,
            score: 0,
            maxScore: t.totalPoints,
            normalizedScore10: 0,
            state: "POLICY_ZERO",
            policyZero: true,
          });
        } else {
          missingAssessments += 1;
          cells[tId] = {
            kind: "ASSESSMENT",
            itemId: tId,
            state: closed ? "ABSENT" : "NOT_STARTED",
            stateLabel: closed ? "Vắng kiểm tra" : "Chưa làm kiểm tra",
            score: null,
            maxScore: t.totalPoints,
            normalizedScore10: null,
            policyZero: false,
          };
        }
      }

      // Group averages (exact unrounded intermediates -> rounded only at final display)
      const assignmentAvgRaw = assignmentRawScores.length
        ? assignmentRawScores.reduce((s, v) => s + v, 0) / assignmentRawScores.length
        : null;
      const testAvgRaw = testRawScores.length
        ? testRawScores.reduce((s, v) => s + v, 0) / testRawScores.length
        : null;

      const wA = config.assignmentWeight / 100;
      const wT = config.testWeight / 100;
      const needsAssignment = config.assignmentWeight > 0;
      const needsTest = config.testWeight > 0;

      let finalScore10 = null;
      let isProvisional = false;
      let provisionalReason = null;

      if ((needsAssignment && assignmentAvgRaw === null) || (needsTest && testAvgRaw === null)) {
        // Missing a positive-weight group -> do NOT silently treat as 0!
        finalScore10 = null;
        isProvisional = true;
        provisionalReason =
          needsAssignment && assignmentAvgRaw === null && needsTest && testAvgRaw === null
            ? "Chưa có điểm hợp lệ ở cả nhóm Bài tập và Kiểm tra."
            : needsAssignment && assignmentAvgRaw === null
              ? "Chưa có điểm bài tập hợp lệ (trọng số > 0%)."
              : "Chưa có điểm kiểm tra hợp lệ (trọng số > 0%).";
      } else {
        const rawFinal = (needsAssignment ? assignmentAvgRaw * wA : 0) + (needsTest ? testAvgRaw * wT : 0);
        finalScore10 = round2(rawFinal);
        if (
          pendingGradeAssignments > 0 ||
          draftGradeAssignments > 0 ||
          pendingGradeAssessments > 0 ||
          draftGradeAssessments > 0 ||
          missingAssignments > 0 ||
          missingAssessments > 0
        ) {
          isProvisional = true;
          provisionalReason = "Kết quả tạm tính dựa trên các bài đã công bố điểm.";
        }
      }

      // Attendance & Session Evaluations within enrollment scope
      let sessionsCompleted = 0;
      let sessionsPresent = 0;
      let sessionsLate = 0;
      let sessionsPartial = 0;
      let sessionsAbsent = 0;
      let sessionsExcused = 0;
      let sessionsUnrecorded = 0;
      let evalPublishedCount = 0;
      let evalMissingCount = 0;
      let evalNeedsReviewCount = 0;

      for (const sess of sessions) {
        const sessId = String(sess._id);
        const att = attByStudentSession.get(`${sid}:${sessId}`);
        const ev = evalByStudentSession.get(`${sid}:${sessId}`);
        const sessEnd = sess.actualEndAt || sess.attendanceFinalizedAt || sess.endDatetime;
        const sessEndMs = sessEnd ? new Date(sessEnd).getTime() : null;
        if (enrolledAtMs !== null && sessEndMs !== null && enrolledAtMs > sessEndMs && !att && !ev) {
          continue; // Student joined after this session ended
        }
        sessionsCompleted += 1;
        if (!att) {
          sessionsUnrecorded += 1;
        } else if (att.attendanceStatus === "ABSENT") {
          sessionsAbsent += 1;
        } else if (att.attendanceStatus === "EXCUSED") {
          sessionsExcused += 1;
        } else if (att.attendanceStatus === "LATE" || att.isLate) {
          sessionsLate += 1;
        } else if (
          att.attendanceStatus === "PRESENT" &&
          typeof att.attendancePercentage === "number" &&
          att.attendancePercentage > 0 &&
          att.attendancePercentage < 80
        ) {
          sessionsPartial += 1;
        } else if (att.attendanceStatus === "PRESENT") {
          sessionsPresent += 1;
        } else {
          sessionsUnrecorded += 1;
        }

        const isAbs = att && (att.attendanceStatus === "ABSENT" || att.attendanceStatus === "EXCUSED");
        if (ev?.status === "PUBLISHED") evalPublishedCount += 1;
        else if (!isAbs && ev?.status !== "NOT_EVALUATED_ABSENT") evalMissingCount += 1;
        if (ev?.needsReview) evalNeedsReviewCount += 1;
      }

      const attendedSessions = sessionsPresent + sessionsLate + sessionsPartial;
      const recordedSessions = sessionsCompleted - sessionsUnrecorded;
      const attendanceRate = recordedSessions > 0 ? Math.round((attendedSessions / recordedSessions) * 100) : null;

      const stuReviews = reviewsByStudent.get(sid) || [];
      const finalSummary = stuReviews.find((r) => r.reviewType === "FINAL_SUMMARY") || null;
      const periodicReviews = stuReviews.filter((r) => r.reviewType === "PERIODIC");

      const blockers = [];
      if (finalScore10 === null) blockers.push(provisionalReason);
      if (pendingGradeAssignments > 0) blockers.push(`Còn ${pendingGradeAssignments} bài tập chờ chấm.`);
      if (draftGradeAssignments > 0) blockers.push(`Còn ${draftGradeAssignments} bài tập đã chấm chưa công bố.`);
      if (pendingGradeAssessments > 0) blockers.push(`Còn ${pendingGradeAssessments} bài kiểm tra chờ chấm.`);
      if (draftGradeAssessments > 0) blockers.push(`Còn ${draftGradeAssessments} bài kiểm tra đã chấm chưa công bố.`);
      if (evalNeedsReviewCount > 0) blockers.push(`Còn ${evalNeedsReviewCount} đánh giá buổi học cần rà soát điểm danh.`);

      return {
        student: {
          id: sid,
          fullName: u?.studentProfile?.fullName || u?.email || "Học viên",
          email: u?.email || null,
        },
        enrollmentId: enroll ? String(enroll._id) : null,
        enrollmentStatus: enroll?.enrollmentStatus || null,
        cells,
        assignmentAverage10: round2(assignmentAvgRaw),
        testAverage10: round2(testAvgRaw),
        finalScore10,
        isProvisional,
        provisionalReason,
        assignmentCompletion: {
          completed: completedAssignments,
          total: assignments.length,
          missing: missingAssignments,
          pendingGrade: pendingGradeAssignments,
          draftGrade: draftGradeAssignments,
          rate: assignments.length > 0 ? Math.round((completedAssignments / assignments.length) * 100) : null,
        },
        assessmentCompletion: {
          completed: completedAssessments,
          total: assessments.length,
          missing: missingAssessments,
          pendingGrade: pendingGradeAssessments,
          draftGrade: draftGradeAssessments,
          rate: assessments.length > 0 ? Math.round((completedAssessments / assessments.length) * 100) : null,
        },
        attendance: {
          sessionsCompleted,
          present: sessionsPresent,
          late: sessionsLate,
          partial: sessionsPartial,
          absent: sessionsAbsent,
          excused: sessionsExcused,
          unrecorded: sessionsUnrecorded,
          attendanceRate,
        },
        evaluations: {
          publishedCount: evalPublishedCount,
          missingCount: evalMissingCount,
          needsReviewCount: evalNeedsReviewCount,
        },
        finalizationChecklist: {
          canFinalize: blockers.length === 0,
          blockers,
        },
        finalSummary: finalSummary ? presentProgressReview(finalSummary, includeDrafts) : null,
        periodicReviewsCount: periodicReviews.length,
        latestPeriodicReview: periodicReviews.length
          ? presentProgressReview(periodicReviews[0], includeDrafts)
          : null,
        _sourceItems: sourceItems,
      };
    })
    .sort((a, b) => a.student.fullName.localeCompare(b.student.fullName, "vi"));

  return {
    classInfo: {
      id: String(cls._id),
      className: cls.className,
      courseTitle: cls.courseTitle,
      status: cls.status,
      isDemo: Boolean(cls.isDemo),
    },
    config,
    columns,
    rows,
    summary: {
      totalStudents: rows.length,
      finalizedStudents: rows.filter((r) => r.finalSummary && r.finalSummary.isFinalized).length,
      needsUpdateStudents: rows.filter((r) => r.finalSummary && r.finalSummary.needsUpdate).length,
      readyToFinalizeStudents: rows.filter((r) => r.finalizationChecklist.canFinalize).length,
    },
  };
};

const buildMetricsSnapshot = (row, config) => ({
  assignmentAverage10: row.assignmentAverage10,
  testAverage10: row.testAverage10,
  finalScore10: row.finalScore10,
  isProvisional: row.isProvisional,
  completedAssignments: row.assignmentCompletion.completed,
  totalAssignments: row.assignmentCompletion.total,
  completedAssessments: row.assessmentCompletion.completed,
  totalAssessments: row.assessmentCompletion.total,
  attendanceRate: row.attendance.attendanceRate,
  sessionsCompleted: row.attendance.sessionsCompleted,
  sessionsPresent: row.attendance.present,
  sessionsLate: row.attendance.late,
  sessionsPartial: row.attendance.partial,
  sessionsAbsent: row.attendance.absent,
  sessionsExcused: row.attendance.excused,
  sessionsUnrecorded: row.attendance.unrecorded,
  weightsSnapshot: {
    assignmentWeight: config.assignmentWeight,
    testWeight: config.testWeight,
    missingPolicy: config.missingPolicy,
  },
  sourceItems: row._sourceItems,
});

const rememberPublishedReview = (review, teacherId, now, reason) => {
  const { version, publishedAt, publishedBy, metricsSnapshot, teacherComment, academicKnowledge,
    taskCompletion, studyAttitude, progressSummary, strengths, areasToImprove, practicePlan } = review;
  review.revisionHistory.push({
    version: version || 1,
    publishedAt: publishedAt || now,
    publishedBy: publishedBy || teacherId,
    reason,
    metricsSnapshot,
    teacherComment,
    academicKnowledge,
    taskCompletion,
    studyAttitude,
    progressSummary,
    strengths,
    areasToImprove,
    practicePlan,
  });
};

const presentProgressReview = (doc, includeDrafts = false) => {
  if (!doc) return null;
  return {
    id: String(doc._id),
    classId: String(doc.classId),
    studentId: String(doc.studentId),
    enrollmentId: String(doc.enrollmentId),
    teacherId: String(doc.teacherId),
    reviewType: doc.reviewType,
    periodLabel: doc.periodLabel || "",
    periodStart: doc.periodStart || null,
    periodEnd: doc.periodEnd || null,
    status: doc.status,
    metricsSnapshot: doc.metricsSnapshot || null,
    academicKnowledge: doc.academicKnowledge || "",
    taskCompletion: doc.taskCompletion || "",
    studyAttitude: doc.studyAttitude || "",
    progressSummary: doc.progressSummary || "",
    teacherComment: doc.teacherComment || "",
    strengths: doc.strengths || [],
    areasToImprove: doc.areasToImprove || [],
    practicePlan: doc.practicePlan || "",
    needsSupportFlag: Boolean(doc.needsSupportFlag),
    needsSupportReasons: doc.needsSupportReasons || [],
    needsUpdate: Boolean(doc.needsUpdate),
    needsUpdateReason: doc.needsUpdateReason || "",
    ...(includeDrafts ? { draftRevision: doc.draftRevision || null } : {}),
    firstPublishedAt: doc.firstPublishedAt || null,
    publishedAt: doc.publishedAt || null,
    isFinalized: Boolean(doc.isFinalized),
    finalizedAt: doc.finalizedAt || null,
    version: doc.version || 1,
    revisionHistory: (doc.revisionHistory || []).map((h) => ({
      version: h.version,
      publishedAt: h.publishedAt,
      reason: h.reason || "",
      teacherComment: h.teacherComment || "",
      finalScore10: h.metricsSnapshot?.finalScore10 ?? null,
    })),
    createdAt: doc.createdAt,
    updatedAt: doc.updatedAt,
  };
};

// ============================================================================
// TEACHER / ADMIN: GRADEBOOK, CONFIG, REVIEWS, FINALIZATION, EXPORT & UNLOCK
// ============================================================================

const getClassGradebookForStaff = async (user, classId, query = {}) => {
  const cls = await loadLearningClass(classId);
  if (user.role !== "ADMIN" && !isClassTeacher(user, cls)) {
    throw FORBIDDEN("Bạn không có quyền xem bảng điểm của lớp này.");
  }
  const includeDrafts = user.role === "TEACHER" && query.includeDrafts !== "false";
  const data = await computeClassGradebookData(cls, { includeDrafts });
  // Strip internal _sourceItems from response
  return {
    ...data,
    finalReviewReadiness: await getFinalReviewReadiness(cls),
    rows: data.rows.map(({ _sourceItems, ...rest }) => rest),
  };
};

const updateGradebookConfig = async (teacherId, classId, body = {}) => {
  await getVerifiedTeacher(teacherId);
  const cls = await loadLearningClass(classId);
  if (!isClassTeacher({ id: teacherId, role: "TEACHER" }, cls)) {
    throw FORBIDDEN("Bạn chỉ được cấu hình bảng điểm cho lớp do mình phụ trách.");
  }
  const assignmentWeight = Number(body.assignmentWeight);
  const testWeight = Number(body.testWeight);
  const attendanceWeight = body.attendanceWeight !== undefined ? Number(body.attendanceWeight) : 0;

  if (!Number.isFinite(assignmentWeight) || !Number.isFinite(testWeight) ||
      assignmentWeight < 0 || assignmentWeight > 100 || testWeight < 0 || testWeight > 100) {
    throw validationError("Trọng số phải là số không âm từ 0 đến 100.");
  }
  if (Math.abs(assignmentWeight + testWeight - 100) > 0.0001) {
    throw new AppError("Tổng trọng số bài tập và kiểm tra phải bằng 100%.", "INVALID_WEIGHT_SUM", 400);
  }
  if (attendanceWeight !== 0) {
    throw validationError("Chuyên cần không được đưa vào công thức tính điểm tổng hợp.");
  }

  const missingPolicy = body.missingPolicy || "EXCLUDE_WITH_FLAG";
  if (!GradebookConfig.MISSING_POLICIES.includes(missingPolicy)) {
    throw validationError("Chính sách xử lý bài thiếu không hợp lệ.");
  }

  const existing = await GradebookConfig.findOne({ classId: cls._id }).lean();
  const now = clock.getNow();

  // Check if retroactive ZERO_AFTER_DEADLINE is attempted when past-due items already exist
  let missingPolicyEffectiveFrom = existing?.missingPolicyEffectiveFrom || null;
  if (missingPolicy === "ZERO_AFTER_DEADLINE" && body.applyRetroactively === true) {
    throw new AppError(
      "Không được áp dụng hồi tố chính sách 0 điểm quá hạn cho các bài đã công bố trước đó.",
      "RETROACTIVE_POLICY_FORBIDDEN",
      409
    );
  }
  if (missingPolicy === "ZERO_AFTER_DEADLINE") {
    missingPolicyEffectiveFrom ||= now;
  } else if (missingPolicy === "EXCLUDE_WITH_FLAG") {
    missingPolicyEffectiveFrom = null;
  }

  const hasPublishedScores = Boolean(
    (await AssignmentSubmission.exists({ classId: cls._id, workStatus: "PUBLISHED" })) ||
      (await AssessmentAttempt.exists({ classId: cls._id, status: "PUBLISHED" }))
  );
  if ((existing || hasPublishedScores) && isBlank(body.reason)) {
    throw validationError("Vui lòng nhập lý do khi thay đổi cấu hình trọng số bảng điểm.");
  }

  const prevSnapshot = existing
    ? {
        assignmentWeight: existing.assignmentWeight,
        testWeight: existing.testWeight,
        missingPolicy: existing.missingPolicy,
        version: existing.version,
      }
    : { assignmentWeight: 40, testWeight: 60, missingPolicy: "EXCLUDE_WITH_FLAG", version: 1 };

  let savedDoc;
  const dbSession = await mongoose.startSession();
  try {
    await dbSession.withTransaction(async () => {
      const { config: current } = await assertGradeEditAllowed(cls._id, dbSession);
      if (String(current?._id) !== String(existing?._id) || current?.version !== existing?.version ||
          (body.version !== undefined && Number(body.version) !== Number(current?.version ?? 1))) {
        throw new AppError("Cấu hình bảng điểm vừa được cập nhật. Vui lòng tải lại.", "CONFIG_VERSION_CONFLICT", 409);
      }
      if (existing) {
        savedDoc = await GradebookConfig.findOneAndUpdate(
          { _id: existing._id },
          {
            $set: {
              assignmentWeight,
              testWeight,
              attendanceWeight: 0,
              missingPolicy,
              missingPolicyEffectiveFrom,
              updatedBy: teacherId,
            },
            $inc: { version: 1 },
          },
          { session: dbSession, returnDocument: "after" }
        ).lean();
      } else {
        const [created] = await GradebookConfig.create(
          [
            {
              classId: cls._id,
              teacherId,
              assignmentWeight,
              testWeight,
              attendanceWeight: 0,
              missingPolicy,
              missingPolicyEffectiveFrom,
              effectiveFrom: now,
              updatedBy: teacherId,
              version: 1,
            },
          ],
          { session: dbSession }
        );
        savedDoc = created.toObject();
      }

      await GradeHistory.create(
        [
          {
            classId: cls._id,
            studentId: null,
            entityType: "GRADEBOOK_CONFIG",
            entityId: savedDoc._id,
            action: "WEIGHT_CHANGED",
            actorId: teacherId,
            actorRole: "TEACHER",
            previousValue: prevSnapshot,
            newValue: {
              assignmentWeight,
              testWeight,
              missingPolicy,
              version: savedDoc.version,
            },
            reason: String(body.reason || "Thiết lập cấu hình bảng điểm lớp").trim().slice(0, 500),
          },
        ],
        { session: dbSession }
      );

      // Flag published FINAL_SUMMARY records as needing update without mutating their frozen snapshot
      await StudentProgressReview.updateMany(
        { classId: cls._id, reviewType: "FINAL_SUMMARY", status: { $in: ["PUBLISHED", "REVISED"] } },
        { $set: { needsUpdate: true, needsUpdateReason: "Trọng số bảng điểm đã thay đổi." } },
        { session: dbSession }
      );
    });
  } finally {
    await dbSession.endSession();
  }

  // Notify enrolled students & parents when published grading policy changes
  if (!cls.isDemo) {
    const enrolls = await Enrollment.find({ classId: cls._id, enrollmentStatus: { $in: ACTIVE_ENROLLMENT } })
      .select("studentId")
      .lean();
    for (const e of enrolls) {
      await notifyStudentAndParents({
        studentId: String(e.studentId),
        title: "Cập nhật chính sách tính điểm lớp học",
        content: `Lớp ${cls.className} đã cập nhật trọng số: Bài tập ${assignmentWeight}% – Kiểm tra ${testWeight}%.`,
        type: "GRADEBOOK_CONFIG_UPDATED",
        eventId: `${savedDoc._id}:v${savedDoc.version}`,
        targetId: String(cls._id),
      });
    }
  }

  return presentConfig(savedDoc, cls._id, cls.teacherId);
};

const createOrUpdateProgressReview = async (teacherId, classId, body = {}) => {
  await getVerifiedTeacher(teacherId);
  const cls = await loadLearningClass(classId);
  if (!isClassTeacher({ id: teacherId, role: "TEACHER" }, cls)) {
    throw FORBIDDEN("Bạn chỉ được tạo nhận xét và tổng kết cho lớp do mình phụ trách.");
  }

  const reviewType = body.reviewType === "FINAL_SUMMARY" ? "FINAL_SUMMARY" : "PERIODIC";
  if (reviewType === "FINAL_SUMMARY") {
    await assertFinalReviewReady(cls);
  }
  const publishNow = Boolean(body.publishNow);
  assertId(body.studentId, "Học sinh không hợp lệ.", "VALIDATION_ERROR");

  const teacherComment = String(body.teacherComment || "").trim().slice(0, 3000);
  if (publishNow && isBlank(teacherComment)) {
    throw validationError("Vui lòng nhập nhận xét tổng quan trước khi công bố.");
  }

  const strengths = Array.isArray(body.strengths)
    ? body.strengths.map((s) => String(s || "").trim().slice(0, 200)).filter(Boolean).slice(0, 10)
    : [];
  const areasToImprove = Array.isArray(body.areasToImprove)
    ? body.areasToImprove.map((s) => String(s || "").trim().slice(0, 200)).filter(Boolean).slice(0, 10)
    : [];

  let savedDoc;
  let wasPreviouslyPublished = false;

  const dbSession = await mongoose.startSession();
  try {
    await dbSession.withTransaction(async () => {
      if (reviewType === "FINAL_SUMMARY") {
        await assertFinalReviewReady(cls, dbSession);
      }
      if (reviewType === "FINAL_SUMMARY") await assertGradeEditAllowed(cls._id, dbSession, body.studentId);
      const gb = await computeClassGradebookData(cls, { studentIdFilter: body.studentId, session: dbSession });
      const row = gb.rows[0];
      if (!row?.enrollmentId) {
        throw new AppError("Học sinh không thuộc phạm vi bảng điểm của lớp này.", "STUDENT_NOT_IN_CLASS", 404);
      }
      if (reviewType === "FINAL_SUMMARY" && publishNow && !row.finalizationChecklist.canFinalize) {
        throw new AppError(
          `Chưa đủ điều kiện công bố tổng kết: ${row.finalizationChecklist.blockers.join(" ")}`,
          "SCORE_NOT_READY_TO_FINALIZE",
          409
        );
      }
      const snapshot = buildMetricsSnapshot(row, gb.config);
      const now = clock.getNow();
      let existing = null;
      if (reviewType === "FINAL_SUMMARY") {
        existing = await StudentProgressReview.findOne({
          classId: cls._id,
          studentId: body.studentId,
          reviewType: "FINAL_SUMMARY",
        }).session(dbSession);
      } else if (body.reviewId) {
        assertId(body.reviewId, "Không tìm thấy nhận xét định kỳ.", "NOT_FOUND");
        existing = await StudentProgressReview.findOne({
          _id: body.reviewId,
          classId: cls._id,
          studentId: body.studentId,
          reviewType: "PERIODIC",
        }).session(dbSession);
        if (!existing) throw new AppError("Không tìm thấy nhận xét định kỳ.", "NOT_FOUND", 404);
      }

      wasPreviouslyPublished = Boolean(existing && (existing.status === "PUBLISHED" || existing.status === "REVISED"));

      if (wasPreviouslyPublished && publishNow && isBlank(body.reason)) {
        throw new AppError("Vui lòng nhập lý do khi cập nhật nhận xét/tổng kết đã công bố.", "EDIT_REASON_REQUIRED", 400);
      }

      const reviewContent = {
        periodLabel: String(body.periodLabel || (reviewType === "FINAL_SUMMARY" ? "Tổng kết khóa học" : "Nhận xét định kỳ")).trim().slice(0, 100),
        periodStart: body.periodStart ? new Date(body.periodStart) : null,
        periodEnd: body.periodEnd ? new Date(body.periodEnd) : null,
        academicKnowledge: String(body.academicKnowledge || "").trim().slice(0, 1500),
        taskCompletion: String(body.taskCompletion || "").trim().slice(0, 1500),
        studyAttitude: String(body.studyAttitude || "").trim().slice(0, 1500),
        progressSummary: String(body.progressSummary || "").trim().slice(0, 1500),
        teacherComment,
        strengths,
        areasToImprove,
        practicePlan: String(body.practicePlan || "").trim().slice(0, 1500),
      };

      if (wasPreviouslyPublished && !publishNow) {
        existing.draftRevision = { ...reviewContent, savedAt: now };
        await existing.save({ session: dbSession });
        savedDoc = existing.toObject();
        return;
      }

      const contentFields = { ...reviewContent, metricsSnapshot: snapshot, isDemo: Boolean(cls.isDemo) };

      if (existing) {
        const prevScore = existing.metricsSnapshot?.finalScore10 ?? null;
        if (wasPreviouslyPublished && publishNow) {
          rememberPublishedReview(existing, teacherId, now, String(body.reason).trim().slice(0, 500));
        }
        Object.assign(existing, contentFields, {
          status: publishNow ? (wasPreviouslyPublished ? "REVISED" : "PUBLISHED") : "DRAFT",
          draftRevision: null,
          needsUpdate: false,
          needsUpdateReason: "",
          ...(publishNow
            ? {
                firstPublishedAt: existing.firstPublishedAt || now,
                publishedAt: now,
                publishedBy: teacherId,
                isFinalized: reviewType === "FINAL_SUMMARY",
                finalizedAt: reviewType === "FINAL_SUMMARY" ? (existing.finalizedAt || now) : existing.finalizedAt,
              }
            : {}),
          version: (existing.version || 1) + 1,
        });
        await existing.save({ session: dbSession });
        savedDoc = existing.toObject();

        if (publishNow) {
          await GradeHistory.create(
            [
              {
                classId: cls._id,
                studentId: body.studentId,
                entityType: "PROGRESS_REVIEW",
                entityId: savedDoc._id,
                action: wasPreviouslyPublished
                  ? (reviewType === "FINAL_SUMMARY" ? "FINAL_SUMMARY_ADJUSTED" : "PERIODIC_REVIEW_REVISED")
                  : "INITIAL_PUBLISH",
                actorId: teacherId,
                actorRole: "TEACHER",
                previousValue: { finalScore10: prevScore, version: (savedDoc.version || 2) - 1 },
                newValue: { finalScore10: snapshot.finalScore10, version: savedDoc.version },
                reason: String(body.reason || (reviewType === "FINAL_SUMMARY" ? "Công bố tổng kết khóa học" : "Công bố nhận xét định kỳ")).slice(0, 500),
              },
            ],
            { session: dbSession }
          );
        }
      } else {
        const [created] = await StudentProgressReview.create(
          [
            {
              classId: cls._id,
              studentId: body.studentId,
              enrollmentId: row.enrollmentId,
              teacherId,
              reviewType,
              ...contentFields,
              status: publishNow ? "PUBLISHED" : "DRAFT",
              firstPublishedAt: publishNow ? now : null,
              publishedAt: publishNow ? now : null,
              publishedBy: publishNow ? teacherId : null,
              isFinalized: publishNow && reviewType === "FINAL_SUMMARY",
              finalizedAt: publishNow && reviewType === "FINAL_SUMMARY" ? now : null,
              version: 1,
            },
          ],
          { session: dbSession }
        );
        savedDoc = created.toObject();

        if (publishNow) {
          await GradeHistory.create(
            [
              {
                classId: cls._id,
                studentId: body.studentId,
                entityType: "PROGRESS_REVIEW",
                entityId: savedDoc._id,
                action: "INITIAL_PUBLISH",
                actorId: teacherId,
                actorRole: "TEACHER",
                previousValue: {},
                newValue: { finalScore10: snapshot.finalScore10, reviewType, version: 1 },
                reason: reviewType === "FINAL_SUMMARY" ? "Công bố tổng kết khóa học" : "Công bố nhận xét định kỳ",
              },
            ],
            { session: dbSession }
          );
        }
      }

      // Anchor 7-day edit window on first FINAL_SUMMARY publication (OD-08: NEVER extend firstFinalizedAt)
      if (publishNow && reviewType === "FINAL_SUMMARY") {
        await GradebookConfig.findOneAndUpdate(
          { classId: cls._id },
          {
            $set: { isFinalized: true, finalizedAt: now, finalizedBy: teacherId },
            $setOnInsert: {
              teacherId,
              assignmentWeight: 40,
              testWeight: 60,
              attendanceWeight: 0,
              missingPolicy: "EXCLUDE_WITH_FLAG",
              multipleAttemptPolicy: "LATEST",
              postFinalizeEditWindowDays: 7,
              firstFinalizedAt: now,
              version: 1,
            },
          },
          { upsert: true, session: dbSession }
        );
        await GradebookConfig.updateOne(
          { classId: cls._id, firstFinalizedAt: null },
          { $set: { firstFinalizedAt: now } },
          { session: dbSession }
        );
      }
    });
  } finally {
    await dbSession.endSession();
  }

  if (publishNow && !cls.isDemo) {
    await notifyStudentAndParents({
      studentId: String(body.studentId),
      title:
        reviewType === "FINAL_SUMMARY"
          ? wasPreviouslyPublished
            ? "Kết quả tổng kết khóa học đã được điều chỉnh"
            : "Đã công bố kết quả tổng kết khóa học"
          : "Có nhận xét định kỳ mới từ giáo viên",
      content:
        reviewType === "FINAL_SUMMARY"
          ? `Giáo viên đã ${wasPreviouslyPublished ? "cập nhật" : "công bố"} kết quả tổng kết lớp ${cls.className}.`
          : `Giáo viên đã công bố nhận xét định kỳ lớp ${cls.className}.`,
      type: reviewType === "FINAL_SUMMARY" ? "FINAL_SUMMARY_PUBLISHED" : "PERIODIC_REVIEW_PUBLISHED",
      eventId: `${savedDoc._id}:v${savedDoc.version}`,
      targetId: String(cls._id),
    });
  }

  return presentProgressReview(savedDoc, true);
};

const bulkFinalizeClass = async (teacherId, classId, body = {}) => {
  await getVerifiedTeacher(teacherId);
  const cls = await loadLearningClass(classId);
  if (!isClassTeacher({ id: teacherId, role: "TEACHER" }, cls)) {
    throw FORBIDDEN("Bạn chỉ được tổng kết lớp do mình phụ trách.");
  }
  const gb = await computeClassGradebookData(cls, { includeDrafts: true });
  const defaultComment = String(body.defaultComment || "").trim();
  const finalized = [];
  const skipped = [];

  for (const row of gb.rows) {
    if (row.finalSummary?.isFinalized && !row.finalSummary?.needsUpdate) continue;
    if (!row.finalizationChecklist.canFinalize) {
      skipped.push({ studentId: row.student.id, fullName: row.student.fullName, reasons: row.finalizationChecklist.blockers });
      continue;
    }
    const existing = row.finalSummary;
    if (existing?.isFinalized && isBlank(body.reason)) {
      skipped.push({ studentId: row.student.id, fullName: row.student.fullName, reasons: ["Thiếu lý do cập nhật tổng kết."] });
      continue;
    }
    const comment = existing?.teacherComment || defaultComment;
    if (isBlank(comment)) {
      skipped.push({ studentId: row.student.id, fullName: row.student.fullName, reasons: ["Thiếu nhận xét cuối khóa."] });
      continue;
    }
    try {
      const res = await createOrUpdateProgressReview(teacherId, classId, {
      studentId: row.student.id,
      reviewType: "FINAL_SUMMARY",
      periodLabel: existing?.periodLabel,
      periodStart: existing?.periodStart,
      periodEnd: existing?.periodEnd,
      teacherComment: comment,
      academicKnowledge: existing?.academicKnowledge,
      taskCompletion: existing?.taskCompletion,
      studyAttitude: existing?.studyAttitude,
      progressSummary: existing?.progressSummary,
      strengths: existing?.strengths,
      areasToImprove: existing?.areasToImprove,
      practicePlan: existing?.practicePlan || String(body.defaultPracticePlan || ""),
      publishNow: true,
      reason: body.reason,
      });
      finalized.push(res.studentId);
    } catch (error) {
      if (error.code !== "GRADE_EDIT_WINDOW_EXPIRED") throw error;
      skipped.push({ studentId: row.student.id, fullName: row.student.fullName, reasons: [error.message] });
    }
  }

  return { finalizedCount: finalized.length, skipped };
};

const listClassProgressReviews = async (user, classId, query = {}) => {
  const cls = await loadLearningClass(classId);
  if (user.role !== "ADMIN" && !isClassTeacher(user, cls)) {
    throw FORBIDDEN("Bạn không có quyền xem nhận xét định kỳ của lớp này.");
  }
  const filter = { classId: cls._id };
  if (query.studentId) {
    assertId(query.studentId, "Học sinh không hợp lệ.", "VALIDATION_ERROR");
    filter.studentId = query.studentId;
  }
  if (query.reviewType && StudentProgressReview.REVIEW_TYPES.includes(query.reviewType)) {
    filter.reviewType = query.reviewType;
  }
  const docs = await StudentProgressReview.find(filter).sort({ createdAt: -1 }).lean();
  return { items: docs.map((d) => presentProgressReview(d, user.role === "TEACHER")) };
};

// Admin temporary unlock after 7-day window (OD-08: Admin NEVER edits grades directly!)
const adminUnlockGradebookEdit = async (adminId, classId, body = {}) => {
  const cls = await loadLearningClass(classId);
  if (isBlank(body.reason)) {
    throw validationError("Vui lòng nhập lý do mở quyền chỉnh sửa điểm cho giáo viên.");
  }
  const hours = body.expiresInHours !== undefined ? Number(body.expiresInHours) : 48;
  if (!Number.isFinite(hours) || hours < 1 || hours > 168) {
    throw validationError("Thời hạn mở quyền chỉnh sửa phải từ 1 đến 168 giờ.");
  }

  const now = clock.getNow();
  const unlockUntil = new Date(now.getTime() + hours * 3600_000);
  const reason = String(body.reason).trim().slice(0, 500);

  let savedCfg;
  const dbSession = await mongoose.startSession();
  try {
    await dbSession.withTransaction(async () => {
      const previous = await GradebookConfig.findOne({ classId: cls._id }).select("editUnlockUntil").session(dbSession).lean();
      savedCfg = await GradebookConfig.findOneAndUpdate(
        { classId: cls._id },
        {
          $set: {
            editUnlockUntil: unlockUntil,
            editUnlockReason: reason,
            editUnlockedBy: adminId,
          },
          $setOnInsert: {
            teacherId: cls.teacherId,
            assignmentWeight: 40,
            testWeight: 60,
            attendanceWeight: 0,
            missingPolicy: "EXCLUDE_WITH_FLAG",
            multipleAttemptPolicy: "LATEST",
            postFinalizeEditWindowDays: 7,
            version: 1,
          },
        },
        { upsert: true, session: dbSession, returnDocument: "after" }
      ).lean();

      await GradeHistory.create(
        [
          {
            classId: cls._id,
            studentId: null,
            entityType: "GRADEBOOK_CONFIG",
            entityId: savedCfg._id,
            action: "ADMIN_EDIT_UNLOCKED",
            actorId: adminId,
            actorRole: "ADMIN",
            previousValue: { editUnlockUntil: previous?.editUnlockUntil || null },
            newValue: { editUnlockUntil: unlockUntil },
            reason,
          },
        ],
        { session: dbSession }
      );

      await audit(
        {
          actorAdminId: adminId,
          action: "GRADEBOOK_EDIT_UNLOCKED",
          targetType: "Class",
          targetId: cls._id,
          reason,
          beforeState: { editUnlockUntil: previous?.editUnlockUntil || null },
          afterState: { editUnlockUntil: unlockUntil },
        },
        dbSession
      );
    });
  } finally {
    await dbSession.endSession();
  }

  await notify(
    cls.teacherId,
    "Quản trị viên đã mở quyền chỉnh sửa điểm tạm thời",
    `Lớp ${cls.className} được mở quyền chỉnh sửa điểm đến ${unlockUntil.toLocaleString("vi-VN")}. Lý do: ${reason}`,
    "GRADEBOOK_EDIT_UNLOCKED",
    { targetId: String(cls._id), dedupeKey: `GB_UNLOCK:${cls._id}:${unlockUntil.getTime()}` }
  );

  return { classId: String(cls._id), editUnlockUntil: unlockUntil, reason };
};

const getClassGradeHistory = async (user, classId, query = {}, paging = { page: 1, pageSize: 30, skip: 0 }) => {
  const cls = await loadLearningClass(classId);
  if (user.role !== "ADMIN" && !isClassTeacher(user, cls)) {
    throw FORBIDDEN("Bạn không có quyền xem lịch sử chỉnh sửa điểm của lớp này.");
  }
  const filter = { classId: cls._id };
  if (query.studentId) {
    assertId(query.studentId, "Học sinh không hợp lệ.", "VALIDATION_ERROR");
    filter.studentId = query.studentId;
  }
  const [rows, total] = await Promise.all([
    GradeHistory.find(filter)
      .sort({ createdAt: -1 })
      .skip(paging.skip)
      .limit(paging.pageSize)
      .populate("actorId", "email teacherProfile.fullName adminProfile.fullName")
      .populate("studentId", "email studentProfile.fullName")
      .lean(),
    GradeHistory.countDocuments(filter),
  ]);
  return paged(
    rows.map((r) => ({
      id: String(r._id),
      classId: String(r.classId),
      studentId: r.studentId ? String(r.studentId._id || r.studentId) : null,
      studentName: r.studentId?.studentProfile?.fullName || r.studentId?.email || null,
      entityType: r.entityType,
      entityId: String(r.entityId),
      action: r.action,
      actorName: r.actorId?.teacherProfile?.fullName || r.actorId?.adminProfile?.fullName || r.actorId?.email || null,
      actorRole: r.actorRole,
      previousValue: r.previousValue,
      newValue: r.newValue,
      reason: r.reason || "",
      createdAt: r.createdAt,
    })),
    total,
    paging
  );
};

const exportClassGradebookXlsx = async (user, classId) => {
  const cls = await loadLearningClass(classId);
  if (user.role !== "ADMIN" && !isClassTeacher(user, cls)) {
    throw FORBIDDEN("Bạn không có quyền xuất bảng điểm của lớp này.");
  }
  const gb = await computeClassGradebookData(cls, { includeDrafts: false });

  const header = [
    "STT",
    "Họ và tên học viên",
    ...gb.columns.flatMap((c) => {
      const label = `${c.kind === "ASSIGNMENT" ? "[BT]" : "[KT]"} ${c.title}`;
      return [`${label} (/10)`, `${label} (điểm gốc)`];
    }),
    `TB Bài tập (${gb.config.assignmentWeight}%)`,
    `TB Kiểm tra (${gb.config.testWeight}%)`,
    "Điểm tổng hợp hiện tại (/10)",
    "Điểm tổng kết đã công bố (/10)",
    "Hoàn thành BT",
    "Hoàn thành KT",
    "Chuyên cần (%)",
    "Tình trạng tổng kết",
    "Nhận xét tổng kết",
  ];

  const dataRows = gb.rows.map((r, idx) => [
    idx + 1,
    r.student.fullName,
    ...gb.columns.flatMap((c) => {
      const cell = r.cells[c.id];
      if (!cell) return ["—", "—"];
      return [cell.normalizedScore10 ?? cell.stateLabel, cell.score === null ? "—" : `${cell.score}/${cell.maxScore}`];
    }),
    r.assignmentAverage10 !== null ? r.assignmentAverage10 : "—",
    r.testAverage10 !== null ? r.testAverage10 : "—",
    r.finalScore10 !== null ? r.finalScore10 : r.isProvisional ? "Tạm tính" : "—",
    r.finalSummary?.isFinalized ? (r.finalSummary.metricsSnapshot?.finalScore10 ?? "—") : "—",
    `${r.assignmentCompletion.completed}/${r.assignmentCompletion.total}`,
    `${r.assessmentCompletion.completed}/${r.assessmentCompletion.total}`,
    r.attendance.attendanceRate !== null ? r.attendance.attendanceRate : "—",
    r.finalSummary?.isFinalized ? "Đã tổng kết" : "Chưa tổng kết",
    r.finalSummary?.isFinalized ? r.finalSummary.teacherComment : "",
  ]);

  const buffer = buildXlsxBuffer("BangDiem", [header, ...dataRows]);
  const safeName = String(cls.className || "lop-hoc").replace(/[^a-zA-Z0-9_-]/g, "_").slice(0, 40);
  return { buffer, fileName: `BangDiem_${safeName}.xlsx` };
};

// ============================================================================
// STUDENT & PARENT PERSONAL GRADEBOOK VIEWS (PUBLISHED ONLY — ZERO IDOR)
// ============================================================================

const presentPersonalGradebook = (gb, row, publishedReviews) => {
  const finalRev = publishedReviews.find((r) => r.reviewType === "FINAL_SUMMARY") || null;
  const periodic = publishedReviews.filter((r) => r.reviewType === "PERIODIC");
  // If finalized, display the frozen official snapshot for final metrics; live published cells for breakdown
  const snap = finalRev?.metricsSnapshot;
  return {
    classInfo: gb.classInfo,
    weights: {
      assignmentWeight: snap?.weightsSnapshot?.assignmentWeight ?? gb.config.assignmentWeight,
      testWeight: snap?.weightsSnapshot?.testWeight ?? gb.config.testWeight,
      missingPolicy: snap?.weightsSnapshot?.missingPolicy ?? gb.config.missingPolicy,
    },
    assignmentAverage10: snap ? snap.assignmentAverage10 : row.assignmentAverage10,
    testAverage10: snap ? snap.testAverage10 : row.testAverage10,
    finalScore10: snap ? snap.finalScore10 : row.finalScore10,
    isFinalized: Boolean(finalRev?.isFinalized),
    isProvisional: finalRev ? false : row.isProvisional,
    provisionalReason: finalRev ? null : row.provisionalReason,
    assignmentCompletion: row.assignmentCompletion,
    assessmentCompletion: row.assessmentCompletion,
    attendance: row.attendance,
    items: gb.columns.map((c) => ({
      ...c,
      ...(row.cells[c.id] || { state: "NOT_STARTED", stateLabel: "Chưa có dữ liệu", normalizedScore10: null }),
    })),
    finalReview: finalRev ? presentProgressReview(finalRev, false) : null,
    periodicReviews: periodic.map((p) => presentProgressReview(p, false)),
  };
};

const getStudentClassGrades = async (studentUser, classId) => {
  await assertPermission("student.learning", studentUser.role);
  const cls = await loadLearningClass(classId);
  await authorizeLearning(studentUser, cls);

  const gb = await computeClassGradebookData(cls, { includeDrafts: false, studentIdFilter: studentUser.id });
  const row = gb.rows[0];
  if (!row) throw FORBIDDEN("Không tìm thấy hồ sơ ghi danh của bạn trong lớp này.");

  const publishedReviews = await StudentProgressReview.find({
    classId: cls._id,
    studentId: studentUser.id,
    isDemo: { $ne: true },
    status: { $in: ["PUBLISHED", "REVISED"] },
  })
    .sort({ publishedAt: -1 })
    .lean();

  return presentPersonalGradebook(gb, row, publishedReviews);
};

const getParentChildClassGrades = async (parentUser, studentId, classId) => {
  await assertPermission("parent.children", parentUser.role);
  await assertPermission("parent.learning", parentUser.role);
  await assertLinkedChild(parentUser.id, studentId);

  const cls = await loadLearningClass(classId);
  if (cls.isDemo) throw FORBIDDEN("Lớp demo không hiển thị trong bảng điểm phụ huynh.");

  const hasEnroll = await Enrollment.exists({
    classId: cls._id,
    studentId,
    enrollmentStatus: { $in: ACTIVE_ENROLLMENT },
  });
  if (!hasEnroll) throw FORBIDDEN("Học sinh không có ghi danh hợp lệ tại lớp này.");

  const gb = await computeClassGradebookData(cls, { includeDrafts: false, studentIdFilter: studentId });
  const row = gb.rows[0];
  if (!row) throw FORBIDDEN("Không tìm thấy dữ liệu học tập của học sinh trong lớp này.");

  const publishedReviews = await StudentProgressReview.find({
    classId: cls._id,
    studentId,
    isDemo: { $ne: true },
    status: { $in: ["PUBLISHED", "REVISED"] },
  })
    .sort({ publishedAt: -1 })
    .lean();

  return presentPersonalGradebook(gb, row, publishedReviews);
};

// Admin read-only grade audits across classes
const getAdminGradeAudits = async (query = {}, paging = { page: 1, pageSize: 30, skip: 0 }) => {
  const filter = {};
  if (query.classId) {
    assertId(query.classId, "Lớp học không hợp lệ.", "VALIDATION_ERROR");
    filter.classId = query.classId;
  }
  const [rows, total] = await Promise.all([
    GradeHistory.find(filter)
      .sort({ createdAt: -1 })
      .skip(paging.skip)
      .limit(paging.pageSize)
      .populate("actorId", "email teacherProfile.fullName adminProfile.fullName")
      .populate("studentId", "email studentProfile.fullName")
      .populate("classId", "className")
      .lean(),
    GradeHistory.countDocuments(filter),
  ]);
  return paged(
    rows.map((r) => ({
      id: String(r._id),
      classId: r.classId ? String(r.classId._id || r.classId) : null,
      className: r.classId?.className || null,
      studentId: r.studentId ? String(r.studentId._id || r.studentId) : null,
      studentName: r.studentId?.studentProfile?.fullName || r.studentId?.email || null,
      entityType: r.entityType,
      action: r.action,
      actorName: r.actorId?.teacherProfile?.fullName || r.actorId?.adminProfile?.fullName || r.actorId?.email || null,
      actorRole: r.actorRole,
      previousValue: r.previousValue,
      newValue: r.newValue,
      reason: r.reason || "",
      createdAt: r.createdAt,
    })),
    total,
    paging
  );
};

// Helper handed over to Prompt 10 (Multi-subject Progress Dashboard)
const getStudentClassSummaryForProgress = async (classId, studentId) => {
  const cls = await Class.findOne({ _id: classId, isDemo: { $ne: true }, ...NOT_DELETED }).lean();
  if (!cls) return null;
  const gb = await computeClassGradebookData(cls, { includeDrafts: false, studentIdFilter: studentId });
  const row = gb.rows[0];
  if (!row) return null;
  return {
    classId: String(cls._id),
    className: cls.className,
    subjectId: cls.subjectId ? String(cls.subjectId) : null,
    courseTitle: cls.courseTitle,
    assignmentAverage10: row.assignmentAverage10,
    testAverage10: row.testAverage10,
    finalScore10: row.finalScore10,
    isProvisional: row.isProvisional,
    assignmentCompletion: row.assignmentCompletion,
    assessmentCompletion: row.assessmentCompletion,
    attendance: row.attendance,
    finalSummary: row.finalSummary,
  };
};

// Calls the same gradebook calculation after loading all learner sources together.
const getStudentClassSummariesForProgress = async (classes, studentId) => {
  if (!classes.length) return new Map();
  const sources = await loadGradebookSources({ $in: classes.map(({ _id }) => _id) }, {
    studentIdFilter: studentId,
    publishedReviewsOnly: true,
  });
  const byClass = new Map(classes.map((cls) => [String(cls._id), {}]));
  for (const [source, docs] of Object.entries(sources)) {
    for (const group of byClass.values()) group[source] = [];
    for (const doc of docs) byClass.get(String(doc.classId))?.[source].push(doc);
  }

  const results = new Map();
  const now = clock.getNow();
  for (const cls of classes) {
    const key = String(cls._id);
    const data = byClass.get(key);
    const enrollment = data.enrollments.at(-1);
    if (!enrollment) continue;
    const joinedAt = enrollment.enrolledAt || enrollment.createdAt;
    const submitted = new Set(data.submissions.filter((s) => s.workStatus !== "DRAFT").map((s) => String(s.assignmentId)));
    const attempted = new Set(data.attempts.map((attempt) => String(attempt.assessmentId)));
    const attended = new Set([...data.attendances, ...data.evaluations].map((entry) => String(entry.sessionId)));
    const inScope = (end, hasEvidence) => hasEvidence || !joinedAt || !end || end >= joinedAt;
    data.assignments = data.assignments.filter((a) => (!a.publishAt || a.publishAt <= now) &&
      inScope(a.lateUntil || a.dueAt, submitted.has(String(a._id))));
    data.assessments = data.assessments.filter((a) => inScope(a.closeAt, attempted.has(String(a._id))));
    data.sessions = data.sessions.filter((s) => !s.rescheduleMetadata?.rescheduledToSessionId &&
      inScope(s.actualEndAt || s.endDatetime, attended.has(String(s._id))));

    const gradebook = await computeClassGradebookData(cls, { studentIdFilter: studentId, sources: data });
    results.set(key, { gradebook, sources: data });
  }
  return results;
};

module.exports = {
  assertGradeEditAllowed,
  flagFinalSummaryNeedsUpdate,
  getClassGradebookForStaff,
  updateGradebookConfig,
  createOrUpdateProgressReview,
  bulkFinalizeClass,
  listClassProgressReviews,
  adminUnlockGradebookEdit,
  getClassGradeHistory,
  exportClassGradebookXlsx,
  getStudentClassGrades,
  getParentChildClassGrades,
  getAdminGradeAudits,
  getStudentClassSummaryForProgress,
  getStudentClassSummariesForProgress,
  getFinalReviewReadiness,
  assertFinalReviewReady,
};
