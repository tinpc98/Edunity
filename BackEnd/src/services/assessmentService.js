const mongoose = require("mongoose");
const {
  Assessment,
  AssessmentAttempt,
  AssessmentQuestion,
  Class,
  Course,
  CurriculumUnit,
  DemoConfiguration,
  Enrollment,
  GradeHistory,
  Session,
  Subject,
  User,
} = require("../models");
const demoAccess = require("./demoAccess");
const { AppError, FORBIDDEN, NOT_FOUND } = require("../utils/errors");
const { assertId, isBlank, paged, validationError } = require("../utils/http");
const clock = require("../utils/clock");
const { notify } = require("./notificationService");
const { notifyLinkedParents, assertLinkedChild } = require("./familyLinkService");
const { access: roleAccess, assertPermission } = require("./rolePermissionService");
const { getVerifiedTeacher } = require("./teacherClassService");
const { loadLearningClass, authorizeLearning, isClassTeacher, ACTIVE_ENROLLMENT } = require("./learningAccess");
const { normalizeScore10 } = require("./assignmentService");
const { syncAssessmentQuestionTotals } = require("../utils/assessmentScoring");

const NOT_DELETED = { isDeleted: { $ne: true } };
const EDITABLE_CLASS_STATUSES = ["DRAFT", "NEED_CHANGES", "PENDING_APPROVAL", "OPEN", "IN_PROGRESS"];
const ACTIVE_CLASS_STATUSES = ["OPEN", "IN_PROGRESS"];

const round2 = (v) => Math.round(Number(v) * 100) / 100;

const assessmentNotFound = () => NOT_FOUND("Không tìm thấy bài kiểm tra.");
const questionNotFound = () => NOT_FOUND("Không tìm thấy câu hỏi.");
const attemptNotFound = () => NOT_FOUND("Không tìm thấy lượt làm bài.");

const parseDate = (value, fieldName, { required = false } = {}) => {
  if (value === undefined || value === null || value === "") {
    if (required) throw validationError(`${fieldName} là bắt buộc.`);
    return null;
  }
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) throw validationError(`${fieldName} không hợp lệ.`);
  return date;
};

const isAuthorizedDemoController = async (teacherId, cls, dbSession = null) => {
  if (!cls?.isDemo) return false;
  demoAccess.assertEnabled();
  const q = DemoConfiguration.findOne({ _id: demoAccess.DEMO_ID, classId: cls._id });
  if (dbSession) q.session(dbSession);
  const config = await q.lean();
  return Boolean(demoAccess.hasController(config, teacherId));
};

const assertTeacherCanManageClass = async (teacherId, cls, forbiddenMessage, dbSession = null) => {
  if (!cls) throw FORBIDDEN(forbiddenMessage);
  if (cls.isDemo) {
    if (await isAuthorizedDemoController(teacherId, cls, dbSession)) return;
  }
  if (String(cls.teacherId) !== String(teacherId)) {
    throw FORBIDDEN(forbiddenMessage);
  }
};

const loadOwnedClassForTeacher = async (teacherId, classId) => {
  await getVerifiedTeacher(teacherId);
  const cls = await loadLearningClass(classId);
  await assertTeacherCanManageClass(
    teacherId,
    cls,
    "Bạn chỉ được quản lý bài kiểm tra trong lớp do mình phụ trách."
  );
  return cls;
};

const loadAssessmentOrThrow = async (assessmentId, session = null) => {
  assertId(assessmentId, "Không tìm thấy bài kiểm tra.", "NOT_FOUND");
  const q = Assessment.findOne({ _id: assessmentId, ...NOT_DELETED });
  if (session) q.session(session);
  const doc = await q;
  if (!doc) throw assessmentNotFound();
  return doc;
};

const validateAcademicLinks = async (cls, body) => {
  const result = {};

  if (body.sessionId !== undefined) {
    if (body.sessionId === null || body.sessionId === "") {
      result.sessionId = null;
    } else {
      assertId(body.sessionId, "Buổi học không hợp lệ.", "VALIDATION_ERROR");
      const lesson = await Session.findOne({ _id: body.sessionId, classId: cls._id }).select("_id status").lean();
      if (!lesson) throw validationError("Buổi học không thuộc lớp này.");
      if (lesson.status === "CANCELLED") throw validationError("Không thể gắn bài kiểm tra vào buổi học đã hủy.");
      result.sessionId = lesson._id;
    }
  }

  let selectedUnit = null;
  if (body.curriculumUnitId !== undefined) {
    if (body.curriculumUnitId === null || body.curriculumUnitId === "") {
      result.curriculumUnitId = null;
    } else {
      if (!cls.syllabusVersionId) {
        throw validationError("Lớp học chưa gắn phiên bản đề cương nên không thể chọn chuyên đề.");
      }
      assertId(body.curriculumUnitId, "Chuyên đề không hợp lệ.", "VALIDATION_ERROR");
      selectedUnit = await CurriculumUnit.findOne({
        _id: body.curriculumUnitId,
        syllabusVersionId: cls.syllabusVersionId,
        ...NOT_DELETED,
      })
        .select("_id objectives")
        .lean();
      if (!selectedUnit) throw validationError("Chuyên đề không thuộc phiên bản đề cương của lớp.");
      result.curriculumUnitId = selectedUnit._id;
    }
  }

  if (body.objectiveIds !== undefined) {
    if (!Array.isArray(body.objectiveIds) || body.objectiveIds.length > 20) {
      throw validationError("Danh sách mục tiêu kiến thức không hợp lệ.");
    }
    const uniqueObjIds = [...new Set(body.objectiveIds.map((id) => String(id).trim()).filter(Boolean))];
    if (uniqueObjIds.length === 0) {
      result.objectiveIds = [];
    } else {
      if (!cls.syllabusVersionId) {
        throw validationError("Lớp học chưa gắn phiên bản đề cương nên không thể chọn mục tiêu.");
      }
      let allowedObjectiveIds;
      if (selectedUnit) {
        allowedObjectiveIds = new Set((selectedUnit.objectives || []).map((o) => String(o._id)));
      } else {
        const units = await CurriculumUnit.find({ syllabusVersionId: cls.syllabusVersionId, ...NOT_DELETED })
          .select("objectives._id")
          .lean();
        allowedObjectiveIds = new Set(units.flatMap((u) => (u.objectives || []).map((o) => String(o._id))));
      }
      for (const id of uniqueObjIds) {
        if (!mongoose.isValidObjectId(id) || !allowedObjectiveIds.has(id)) {
          throw validationError("Mục tiêu kiến thức phải thuộc đề cương của lớp.");
        }
      }
      result.objectiveIds = uniqueObjIds.map((id) => new mongoose.Types.ObjectId(id));
    }
  }

  if (body.skillIds !== undefined) {
    if (!Array.isArray(body.skillIds) || body.skillIds.length > 10) {
      throw validationError("Danh sách kỹ năng không hợp lệ (tối đa 10 kỹ năng).");
    }
    const uniqueSkillIds = [...new Set(body.skillIds.map((id) => String(id).trim()).filter(Boolean))];
    if (uniqueSkillIds.length === 0) {
      result.targetSkills = [];
    } else {
      const course = await Course.findOne({ _id: cls.courseId, ...NOT_DELETED }).select("subjectId").lean();
      const subject = course
        ? await Subject.findOne({ _id: course.subjectId, ...NOT_DELETED }).select("learningSkills").lean()
        : null;
      const byId = new Map((subject?.learningSkills || []).map((s) => [String(s._id), s]));
      result.targetSkills = uniqueSkillIds.map((id) => {
        const skill = byId.get(id);
        if (!skill) throw validationError("Kỹ năng phải thuộc môn học của lớp.");
        return { skillId: skill._id, name: skill.name };
      });
    }
  }

  return result;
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
  classId,
}) => {
  await notify(studentId, title, content, type, {
    targetId,
    classId,
    dedupeKey: `${type}:STUDENT:${studentId}:${eventId}`,
  });
  if (await canNotifyParentLearning()) {
    await notifyLinkedParents(studentId, parentTitle || title, parentContent || content, type, eventId, {
      targetId: studentId,
      classId,
    });
  }
};

const loadUnitAndSessionMaps = async (assessments) => {
  const unitIds = [...new Set(assessments.map((a) => a.curriculumUnitId).filter(Boolean).map(String))];
  const sessionIds = [...new Set(assessments.map((a) => a.sessionId).filter(Boolean).map(String))];
  const [units, sessions] = await Promise.all([
    unitIds.length
      ? CurriculumUnit.find({ _id: { $in: unitIds }, ...NOT_DELETED }).select("title chapter").lean()
      : [],
    sessionIds.length ? Session.find({ _id: { $in: sessionIds } }).select("title sessionNumber").lean() : [],
  ]);
  return {
    unitMap: new Map(units.map((u) => [String(u._id), u])),
    sessionMap: new Map(sessions.map((s) => [String(s._id), s])),
  };
};

const presentAssessment = (doc, { unitMap, sessionMap, classMap } = {}) => {
  const unit = doc.curriculumUnitId && unitMap ? unitMap.get(String(doc.curriculumUnitId)) : null;
  const lesson = doc.sessionId && sessionMap ? sessionMap.get(String(doc.sessionId)) : null;
  const cls = classMap ? classMap.get(String(doc.classId)) : null;
  return {
    id: String(doc._id),
    classId: String(doc.classId),
    className: cls?.className || undefined,
    courseTitle: cls?.courseTitle || undefined,
    classStatus: cls?.status || undefined,
    courseId: String(doc.courseId),
    teacherId: String(doc.teacherId),
    curriculumUnitId: doc.curriculumUnitId ? String(doc.curriculumUnitId) : null,
    curriculumUnitTitle: unit?.title || null,
    curriculumChapter: unit?.chapter || null,
    sessionId: doc.sessionId ? String(doc.sessionId) : null,
    originalSessionId: doc.originalSessionId ? String(doc.originalSessionId) : null,
    sessionTitle: lesson?.title || null,
    sessionNumber: lesson?.sessionNumber ?? null,
    objectiveIds: (doc.objectiveIds || []).map(String),
    targetSkills: (doc.targetSkills || []).map((s) => ({ skillId: String(s.skillId), name: s.name })),
    assessmentType: doc.assessmentType,
    title: doc.title,
    description: doc.description || "",
    instructions: doc.instructions || "",
    openAt: doc.openAt,
    closeAt: doc.closeAt,
    durationMinutes: doc.durationMinutes,
    maxAttempts: doc.maxAttempts,
    scoringMethod: doc.scoringMethod || "LATEST",
    showResultPolicy: doc.showResultPolicy,
    showAnswersPolicy: doc.showAnswersPolicy || "AFTER_CLOSE",
    totalPoints: doc.totalPoints,
    questionCount: doc.questionCount,
    hasManualQuestions: Boolean(doc.hasManualQuestions),
    status: doc.status,
    versionNumber: doc.versionNumber || 1,
    lockedForEdit: Boolean(doc.lockedForEditAt),
    publishedAt: doc.publishedAt || null,
    closedAt: doc.closedAt || null,
    archivedAt: doc.archivedAt || null,
    resultsPublishedAt: doc.resultsPublishedAt || null,
    reopenedAt: doc.reopenedAt || null,
    reopenHistory: (doc.reopenHistory || []).map((entry) => ({
      reopenedAt: entry.reopenedAt,
      previousOpenAt: entry.previousOpenAt,
      previousCloseAt: entry.previousCloseAt,
      newOpenAt: entry.newOpenAt,
      newCloseAt: entry.newCloseAt,
      note: entry.note || "",
    })),
    requireExactTenPoints: Boolean(doc.requireExactTenPoints),
    autoDistributePoints: Boolean(doc.autoDistributePoints),
    isDemo: Boolean(doc.isDemo),
    createdAt: doc.createdAt,
    updatedAt: doc.updatedAt,
  };
};

const presentQuestionForStaff = (q) => ({
  id: String(q._id),
  assessmentId: String(q.assessmentId),
  order: q.order,
  questionType: q.questionType,
  prompt: q.prompt,
  options: (q.options || []).map((o) => ({ key: o.key, text: o.text })),
  correctAnswerKey: q.correctAnswerKey ?? null,
  sampleAnswerGuide: q.sampleAnswerGuide || "",
  explanation: q.explanation || "",
  points: q.points,
  difficulty: q.difficulty || "MEDIUM",
  sourceBankQuestionId: q.sourceBankQuestionId ? String(q.sourceBankQuestionId) : null,
  objectiveIds: (q.objectiveIds || []).map(String),
  targetSkills: (q.targetSkills || []).map((s) => ({ skillId: String(s.skillId), name: s.name })),
  gradingMode: q.gradingMode,
});

const computeAttemptDisplayState = (assessment, attempts, { viewerRole = "STUDENT", now = clock.getNow() } = {}) => {
  const isStaff = viewerRole === "TEACHER" || viewerRole === "ADMIN";
  const closeAt = assessment?.closeAt ? new Date(assessment.closeAt) : null;
  const openAt = assessment?.openAt ? new Date(assessment.openAt) : null;
  const sorted = [...(attempts || [])].sort((a, b) => (b.attemptNumber || 0) - (a.attemptNumber || 0));
  const inProgress = sorted.find((a) => a.status === "IN_PROGRESS");

  if (inProgress) {
    return { code: "IN_PROGRESS", label: "Đang làm bài" };
  }
  if (sorted.length === 0) {
    if (assessment.status === "CLOSED" || (closeAt && now >= closeAt)) {
      return { code: "ABSENT_OR_EXPIRED", label: "Vắng / Hết hạn chưa làm" };
    }
    if (openAt && now < openAt) {
      return { code: "UPCOMING", label: "Sắp mở" };
    }
    return { code: "NOT_STARTED", label: "Chưa làm bài" };
  }

  const latest = sorted[0];
  if (latest.status === "PUBLISHED") {
    return { code: "PUBLISHED", label: "Đã công bố kết quả" };
  }
  if (latest.status === "GRADED") {
    return isStaff
      ? { code: "GRADED_DRAFT", label: "Đã chấm, chưa công bố" }
      : { code: "PENDING_GRADE", label: "Chờ công bố kết quả" };
  }
  if (latest.status === "PENDING_MANUAL_GRADE") {
    return { code: "PENDING_GRADE", label: "Chờ chấm tự luận" };
  }
  return { code: "SUBMITTED", label: "Đã nộp" };
};

const pickOfficialPublishedAttempt = (assessment, attempts) => {
  const published = (attempts || []).filter((a) => a.status === "PUBLISHED" && a.totalScore !== null && a.totalScore !== undefined);
  if (!published.length) return null;
  if (assessment.scoringMethod === "HIGHEST") {
    return published.reduce((best, cur) => {
      if (Number(cur.totalScore) > Number(best.totalScore)) return cur;
      if (Number(cur.totalScore) === Number(best.totalScore) && cur.attemptNumber > best.attemptNumber) return cur;
      return best;
    });
  }
  // Default: LATEST valid published attempt (no auto highest!)
  return published.reduce((latest, cur) => (cur.attemptNumber > latest.attemptNumber ? cur : latest));
};

const canRevealAnswersToLearner = (assessment, attempt, hasOtherActiveAttempt, now = clock.getNow()) => {
  if (!attempt || attempt.status === "IN_PROGRESS") return false;
  if (hasOtherActiveAttempt) return false;
  const policy = assessment.showAnswersPolicy || "AFTER_CLOSE";
  if (policy === "NEVER") return false;
  const closed = assessment.status === "CLOSED" || assessment.status === "ARCHIVED" || now >= new Date(assessment.closeAt);
  if (policy === "AFTER_CLOSE") return closed;
  if (policy === "AFTER_GRADE_PUBLISH") return attempt.status === "PUBLISHED" && closed;
  return false;
};

// ============================================================================
// CORE AUTO-GRADING & FINALIZATION (SHARED BY MANUAL SUBMIT & AUTO-SUBMIT CRON)
// ============================================================================

const finalizeAttemptInTx = async (attempt, assessment, { autoSubmitted = false, now = clock.getNow(), idempotencyKey = null, dbSession }) => {
  const questionIds = (attempt.questionSnapshot || []).map((q) => q.questionId);
  const questions = await AssessmentQuestion.find({ _id: { $in: questionIds } })
    .select("+correctAnswerKey +explanation")
    .session(dbSession)
    .lean();
  const qById = new Map(questions.map((q) => [String(q._id), q]));

  const existingAnswerMap = new Map((attempt.answers || []).map((a) => [String(a.questionId), a]));
  let autoScore = 0;
  let hasManual = false;
  const gradedAnswers = [];

  for (const snap of attempt.questionSnapshot || []) {
    const qIdStr = String(snap.questionId);
    const prev = existingAnswerMap.get(qIdStr);
    const dbQ = qById.get(qIdStr);

    if (snap.gradingMode === "MANUAL" || snap.questionType === "SHORT_ANSWER") {
      hasManual = true;
      gradedAnswers.push({
        questionId: snap.questionId,
        selectedKey: null,
        textAnswer: prev?.textAnswer || "",
        flaggedForReview: Boolean(prev?.flaggedForReview),
        autoScore: null,
        manualScore: null,
        manualGraded: false,
        teacherComment: "",
        isCorrect: null,
        savedAt: prev?.savedAt || null,
      });
    } else {
      const selected = prev?.selectedKey ? String(prev.selectedKey).trim() : null;
      const expected = dbQ?.correctAnswerKey ? String(dbQ.correctAnswerKey).trim() : null;
      const isCorrect = Boolean(selected && expected && selected === expected);
      const earned = isCorrect ? Number(snap.points || 0) : 0;
      autoScore = round2(autoScore + earned);
      gradedAnswers.push({
        questionId: snap.questionId,
        selectedKey: selected,
        textAnswer: "",
        flaggedForReview: Boolean(prev?.flaggedForReview),
        autoScore: earned,
        manualScore: null,
        manualGraded: false,
        teacherComment: "",
        isCorrect,
        savedAt: prev?.savedAt || null,
      });
    }
  }

  let nextStatus;
  let totalScore = null;
  let normalized10 = null;
  let publishedAt = null;
  let gradedAt = null;

  if (hasManual) {
    nextStatus = "PENDING_MANUAL_GRADE";
  } else {
    totalScore = autoScore;
    normalized10 = normalizeScore10(totalScore, attempt.maxScoreSnapshot);
    gradedAt = now;
    if (assessment.showResultPolicy === "IMMEDIATE_AFTER_SUBMIT") {
      nextStatus = "PUBLISHED";
      publishedAt = now;
    } else {
      nextStatus = "GRADED";
    }
  }

  const updated = await AssessmentAttempt.findOneAndUpdate(
    { _id: attempt._id, status: "IN_PROGRESS" },
    {
      $set: {
        answers: gradedAnswers,
        submittedAt: now,
        autoSubmitted: Boolean(autoSubmitted),
        status: nextStatus,
        autoScore,
        manualScore: 0,
        totalScore,
        normalizedScore10: normalized10,
        gradedAt,
        publishedAt,
        ...(idempotencyKey ? { submitIdempotencyKey: idempotencyKey } : {}),
      },
      $inc: { version: 1 },
    },
    { session: dbSession, returnDocument: "after" }
  );

  if (!updated) {
    // Another concurrent submit/cron already finalized this attempt
    const fresh = await AssessmentAttempt.findById(attempt._id).session(dbSession).lean();
    return { attempt: fresh, finalizedNow: false };
  }

  if (nextStatus === "PUBLISHED") {
    await GradeHistory.create(
      [
        {
          classId: updated.classId,
          studentId: updated.studentId,
          entityType: "ASSESSMENT_ATTEMPT",
          entityId: updated._id,
          action: "INITIAL_PUBLISH",
          actorId: assessment.teacherId,
          actorRole: "TEACHER",
          previousValue: { status: "IN_PROGRESS", totalScore: null },
          newValue: {
            status: "PUBLISHED",
            totalScore: updated.totalScore,
            maxScoreSnapshot: updated.maxScoreSnapshot,
            normalizedScore10: updated.normalizedScore10,
            attemptNumber: updated.attemptNumber,
          },
          reason: autoSubmitted ? "Tự động nộp và chấm trắc nghiệm khi hết giờ" : "Tự động chấm và công bố ngay sau khi nộp",
        },
      ],
      { session: dbSession }
    );
  }

  return { attempt: updated.toObject(), finalizedNow: true };
};

// ============================================================================
// TEACHER / ADMIN: ASSESSMENT & QUESTION MANAGEMENT
// ============================================================================

const OPEN_AT_PAST_TOLERANCE_MS = 10 * 60_000 + 5_000;
const MAX_OPEN_WINDOW_MS = 24 * 60 * 60 * 1000 + 500;

const validateAssessmentWindowAndRules = ({
  openAt,
  closeAt,
  durationMinutes,
  maxAttempts,
  now,
  checkOpenPastLimit = true,
  checkNotClosed = false,
}) => {
  if (checkOpenPastLimit && openAt.getTime() < now.getTime() - OPEN_AT_PAST_TOLERANCE_MS) {
    throw validationError("Thời điểm mở đề chỉ được lùi tối đa 10 phút so với hiện tại.");
  }
  if (closeAt <= openAt) {
    throw validationError("Thời gian đóng đề phải sau thời gian mở đề.");
  }
  if (checkNotClosed && closeAt <= now) {
    throw validationError("Thời điểm đóng đề đã qua, vui lòng cập nhật lại thời gian trước khi công bố.");
  }
  const windowMs = closeAt.getTime() - openAt.getTime();
  if (windowMs > MAX_OPEN_WINDOW_MS) {
    throw validationError("Thời điểm đóng đề không được vượt quá 24 giờ kể từ thời điểm mở đề.");
  }
  if (!Number.isInteger(durationMinutes) || durationMinutes < 1 || durationMinutes > 180) {
    throw validationError("Thời lượng làm bài phải là số nguyên từ 1 đến 180 phút.");
  }
  if (durationMinutes * 60_000 > windowMs + 500) {
    throw validationError("Thời lượng làm bài không được lớn hơn khoảng thời gian từ mở đề đến đóng đề.");
  }
  if (!Number.isInteger(maxAttempts) || maxAttempts < 1 || maxAttempts > 3) {
    throw validationError("Số lượt làm bài phải là số nguyên từ 1 đến 3.");
  }
};

const createAssessment = async (teacherId, classId, body = {}) => {
  const cls = await loadOwnedClassForTeacher(teacherId, classId);
  if (!EDITABLE_CLASS_STATUSES.includes(cls.status)) {
    throw new AppError("Không thể tạo bài kiểm tra cho lớp đã kết thúc hoặc đã hủy.", "CLASS_NOT_EDITABLE", 409);
  }
  if (isBlank(body.title)) throw validationError("Tiêu đề bài kiểm tra là bắt buộc.");

  const assessmentType = body.assessmentType || "UNIT_QUIZ";
  if (!Assessment.ASSESSMENT_TYPES.includes(assessmentType)) {
    throw validationError("Loại bài kiểm tra không hợp lệ.");
  }

  const now = clock.getNow();
  const openAt = parseDate(body.openAt, "Thời gian mở đề", { required: true });
  const closeAt = parseDate(body.closeAt, "Thời gian đóng đề", { required: true });
  const durationMinutes = body.durationMinutes !== undefined ? Number(body.durationMinutes) : 30;
  const maxAttempts = body.maxAttempts !== undefined ? Number(body.maxAttempts) : 1;

  validateAssessmentWindowAndRules({
    openAt,
    closeAt,
    durationMinutes,
    maxAttempts,
    now,
    checkOpenPastLimit: true,
  });

  const scoringMethod = body.scoringMethod || "LATEST";
  if (!Assessment.SCORING_METHODS.includes(scoringMethod)) throw validationError("Cách tính điểm nhiều lượt không hợp lệ.");

  const showResultPolicy = body.showResultPolicy || "AFTER_CLOSE";
  if (!Assessment.RESULT_POLICIES.includes(showResultPolicy)) throw validationError("Chính sách công bố điểm không hợp lệ.");

  const showAnswersPolicy = body.showAnswersPolicy || "AFTER_CLOSE";
  if (!Assessment.ANSWER_POLICIES.includes(showAnswersPolicy)) throw validationError("Chính sách công bố đáp án không hợp lệ.");

  if (body.sessionId === undefined || body.sessionId === null || String(body.sessionId).trim() === "") {
    throw validationError("Vui lòng chọn buổi học (sessionId) khi tạo bài kiểm tra. Không hỗ trợ tạo bài kiểm tra toàn khóa.");
  }

  const links = await validateAcademicLinks(cls, body);

  const created = await Assessment.create({
    classId: cls._id,
    courseId: cls.courseId,
    teacherId,
    curriculumUnitId: links.curriculumUnitId ?? null,
    sessionId: links.sessionId ?? null,
    originalSessionId: links.sessionId ?? null,
    objectiveIds: links.objectiveIds ?? [],
    targetSkills: links.targetSkills ?? [],
    assessmentType,
    title: String(body.title).trim(),
    description: body.description ? String(body.description).trim() : "",
    instructions: body.instructions ? String(body.instructions).trim() : "",
    openAt,
    closeAt,
    durationMinutes,
    maxAttempts,
    scoringMethod,
    showResultPolicy,
    showAnswersPolicy,
    requireExactTenPoints: true,
    autoDistributePoints: Boolean(cls.isDemo),
    status: "DRAFT",
    isDemo: Boolean(cls.isDemo),
  });

  return presentAssessment(created);
};

const updateAssessment = async (teacherId, assessmentId, body = {}) => {
  await getVerifiedTeacher(teacherId);
  const assessment = await loadAssessmentOrThrow(assessmentId);
  if (String(assessment.teacherId) !== String(teacherId)) {
    throw FORBIDDEN("Bạn chỉ được chỉnh sửa bài kiểm tra của mình.");
  }
  if (assessment.status === "ARCHIVED") {
    throw new AppError("Không thể chỉnh sửa bài kiểm tra đã lưu trữ.", "INVALID_ASSESSMENT_STATUS", 409);
  }

  const locked = Boolean(assessment.lockedForEditAt || (await AssessmentAttempt.exists({ assessmentId: assessment._id })));
  if (locked) {
    const forbiddenFields = [
      "durationMinutes",
      "maxAttempts",
      "scoringMethod",
      "assessmentType",
      "title",
      "objectiveIds",
      "skillIds",
    ];
    if (forbiddenFields.some((f) => body[f] !== undefined)) {
      throw new AppError(
        "Đề kiểm tra đã có học sinh bắt đầu làm bài, không thể sửa cấu hình làm thay đổi kết quả. Hãy nhân bản thành phiên bản mới.",
        "ASSESSMENT_LOCKED_AFTER_ATTEMPT",
        409
      );
    }
  }

  const cls = await loadLearningClass(assessment.classId);
  if (body.title !== undefined) {
    if (isBlank(body.title)) throw validationError("Tiêu đề không được để trống.");
    assessment.title = String(body.title).trim();
  }
  if (body.description !== undefined) assessment.description = String(body.description || "").trim();
  if (body.instructions !== undefined) assessment.instructions = String(body.instructions || "").trim();
  if (body.assessmentType !== undefined) {
    if (!Assessment.ASSESSMENT_TYPES.includes(body.assessmentType)) throw validationError("Loại đề không hợp lệ.");
    assessment.assessmentType = body.assessmentType;
  }

  const now = clock.getNow();
  const nextOpenAt = body.openAt !== undefined ? parseDate(body.openAt, "Thời gian mở đề", { required: true }) : new Date(assessment.openAt);
  const nextCloseAt = body.closeAt !== undefined ? parseDate(body.closeAt, "Thời gian đóng đề", { required: true }) : new Date(assessment.closeAt);
  const nextDuration = body.durationMinutes !== undefined ? Number(body.durationMinutes) : assessment.durationMinutes;
  const nextMaxAttempts = body.maxAttempts !== undefined ? Number(body.maxAttempts) : assessment.maxAttempts;

  validateAssessmentWindowAndRules({
    openAt: nextOpenAt,
    closeAt: nextCloseAt,
    durationMinutes: nextDuration,
    maxAttempts: nextMaxAttempts,
    now,
    checkOpenPastLimit: !assessment.lockedForEditAt && (body.openAt !== undefined || assessment.status === "DRAFT"),
  });

  assessment.openAt = nextOpenAt;
  assessment.closeAt = nextCloseAt;
  assessment.durationMinutes = nextDuration;
  assessment.maxAttempts = nextMaxAttempts;
  if (body.scoringMethod !== undefined) {
    if (!Assessment.SCORING_METHODS.includes(body.scoringMethod)) throw validationError("Cách chọn điểm không hợp lệ.");
    assessment.scoringMethod = body.scoringMethod;
  }
  if (body.showResultPolicy !== undefined) {
    if (!Assessment.RESULT_POLICIES.includes(body.showResultPolicy)) throw validationError("Chính sách công bố điểm không hợp lệ.");
    assessment.showResultPolicy = body.showResultPolicy;
  }
  if (body.showAnswersPolicy !== undefined) {
    if (!Assessment.ANSWER_POLICIES.includes(body.showAnswersPolicy)) throw validationError("Chính sách công bố đáp án không hợp lệ.");
    assessment.showAnswersPolicy = body.showAnswersPolicy;
  }

  const links = await validateAcademicLinks(cls, body);
  if (links.sessionId !== undefined) {
    if (links.sessionId === null && assessment.sessionId) {
      throw validationError("Không thể gỡ buổi học của bài kiểm tra để chuyển thành bài kiểm tra toàn khóa.");
    }
    assessment.sessionId = links.sessionId;
    if (!assessment.originalSessionId && links.sessionId) assessment.originalSessionId = links.sessionId;
  }
  if (links.curriculumUnitId !== undefined) assessment.curriculumUnitId = links.curriculumUnitId;
  if (links.objectiveIds !== undefined) assessment.objectiveIds = links.objectiveIds;
  if (links.targetSkills !== undefined) assessment.targetSkills = links.targetSkills;

  await assessment.save();
  return presentAssessment(assessment);
};

const setQuestionScoring = async (teacherId, assessmentId, enabled) => {
  await getVerifiedTeacher(teacherId);
  if (typeof enabled !== "boolean") throw validationError("Lựa chọn chia đều điểm không hợp lệ.");
  return mongoose.connection.transaction(async (session) => {
    const assessment = await loadAssessmentOrThrow(assessmentId, session);
    if (String(assessment.teacherId) !== String(teacherId)) throw FORBIDDEN("Bạn không có quyền sửa đề này.");
    await loadLearningClass(assessment.classId);
    if (assessment.status !== "DRAFT" || assessment.lockedForEditAt ||
      await AssessmentAttempt.exists({ assessmentId: assessment._id }).session(session)) {
      throw new AppError("Chỉ được chia lại điểm của đề nháp chưa có lượt làm bài.", "INVALID_ASSESSMENT_STATUS", 409);
    }
    assessment.autoDistributePoints = enabled;
    await assessment.save({ session });
    const totals = await syncAssessmentQuestionTotals(assessment._id, session);
    return { autoDistributePoints: enabled, ...totals };
  });
};

const deleteAssessment = async (teacherId, assessmentId) => {
  await getVerifiedTeacher(teacherId);
  const assessment = await loadAssessmentOrThrow(assessmentId);
  if (String(assessment.teacherId) !== String(teacherId)) {
    throw FORBIDDEN("Bạn chỉ được xóa bài kiểm tra của mình.");
  }
  const hasAttempts = Boolean(assessment.lockedForEditAt || (await AssessmentAttempt.exists({ assessmentId: assessment._id })));
  if (hasAttempts) {
    throw new AppError("Không thể xóa đề kiểm tra đã có lượt làm bài. Hãy chuyển sang lưu trữ.", "ASSESSMENT_HAS_ATTEMPTS", 409);
  }
  assessment.isDeleted = true;
  assessment.deletedAt = clock.getNow();
  assessment.deletedBy = teacherId;
  assessment.deleteReason = "TEACHER_DELETED_DRAFT";
  await assessment.save();
  return { deleted: true, id: String(assessment._id) };
};

const validateQuestionPayload = async (cls, body, { isUpdate = false } = {}) => {
  const result = {};
  const questionType = body.questionType;
  if (!isUpdate || questionType !== undefined) {
    if (!AssessmentQuestion.QUESTION_TYPES.includes(questionType)) {
      throw validationError("Loại câu hỏi phải là SINGLE_CHOICE, TRUE_FALSE hoặc SHORT_ANSWER.");
    }
    result.questionType = questionType;
    result.gradingMode = questionType === "SHORT_ANSWER" ? "MANUAL" : "AUTO";
  }

  if (!isUpdate || body.prompt !== undefined) {
    if (isBlank(body.prompt)) throw validationError("Nội dung câu hỏi là bắt buộc.");
    result.prompt = String(body.prompt).trim();
  }

  if (!isUpdate || body.points !== undefined) {
    const pts = Number(body.points);
    if (!Number.isFinite(pts) || pts < 0.01 || pts > 100) {
      throw validationError("Điểm câu hỏi phải từ 0.01 đến 100.");
    }
    result.points = round2(pts);
  }

  if (body.explanation !== undefined) result.explanation = String(body.explanation || "").trim();
  if (body.sampleAnswerGuide !== undefined) result.sampleAnswerGuide = String(body.sampleAnswerGuide || "").trim();

  const effectiveType = result.questionType;
  if (effectiveType === "SINGLE_CHOICE") {
    if (!Array.isArray(body.options) || body.options.length < 2 || body.options.length > 8) {
      throw validationError("Câu trắc nghiệm cần từ 2 đến 8 phương án.");
    }
    const keys = new Set();
    result.options = body.options.map((opt, idx) => {
      const key = isBlank(opt?.key) ? String.fromCharCode(65 + idx) : String(opt.key).trim().slice(0, 20);
      const text = isBlank(opt?.text) ? "" : String(opt.text).trim();
      if (!text || keys.has(key)) throw validationError("Phương án trắc nghiệm không hợp lệ hoặc bị trùng khóa.");
      keys.add(key);
      return { key, text };
    });
    const correctKey = body.correctAnswerKey ? String(body.correctAnswerKey).trim() : "";
    if (!keys.has(correctKey)) throw validationError("Đáp án đúng phải trùng với một phương án đã nhập.");
    result.correctAnswerKey = correctKey;
  } else if (effectiveType === "TRUE_FALSE") {
    result.options = [
      { key: "TRUE", text: "Đúng" },
      { key: "FALSE", text: "Sai" },
    ];
    const correctKey = String(body.correctAnswerKey || "").trim().toUpperCase();
    if (!["TRUE", "FALSE"].includes(correctKey)) throw validationError("Đáp án đúng/sai phải là TRUE hoặc FALSE.");
    result.correctAnswerKey = correctKey;
  } else if (effectiveType === "SHORT_ANSWER") {
    result.options = [];
    result.correctAnswerKey = null;
  }

  const links = await validateAcademicLinks(cls, body);
  if (links.objectiveIds !== undefined) result.objectiveIds = links.objectiveIds;
  if (links.targetSkills !== undefined) result.targetSkills = links.targetSkills;

  return result;
};

const addQuestion = async (teacherId, assessmentId, body = {}) => {
  await getVerifiedTeacher(teacherId);
  const assessment = await loadAssessmentOrThrow(assessmentId);
  if (String(assessment.teacherId) !== String(teacherId)) throw FORBIDDEN("Bạn không có quyền sửa đề này.");
  if (assessment.lockedForEditAt || (await AssessmentAttempt.exists({ assessmentId: assessment._id }))) {
    throw new AppError("Đề kiểm tra đã có lượt làm bài, không thể thêm câu hỏi.", "ASSESSMENT_LOCKED_AFTER_ATTEMPT", 409);
  }
  if (assessment.status !== "DRAFT") {
    throw new AppError("Chỉ được thêm câu hỏi khi đề đang ở trạng thái bản nháp.", "INVALID_ASSESSMENT_STATUS", 409);
  }

  const cls = await loadLearningClass(assessment.classId);
  const fields = await validateQuestionPayload(cls, body, { isUpdate: false });
  const last = await AssessmentQuestion.findOne({ assessmentId: assessment._id, ...NOT_DELETED })
    .sort({ order: -1 })
    .select("order")
    .lean();
  const order = body.order !== undefined && Number.isInteger(Number(body.order)) && Number(body.order) >= 1
    ? Number(body.order)
    : (last?.order || 0) + 1;

  const created = await AssessmentQuestion.create({
    assessmentId: assessment._id,
    classId: assessment.classId,
    order,
    ...fields,
  });
  await syncAssessmentQuestionTotals(assessment._id);
  const full = await AssessmentQuestion.findById(created._id).select("+correctAnswerKey +sampleAnswerGuide +explanation").lean();
  return presentQuestionForStaff(full);
};

const updateQuestion = async (teacherId, assessmentId, questionId, body = {}) => {
  await getVerifiedTeacher(teacherId);
  const assessment = await loadAssessmentOrThrow(assessmentId);
  if (String(assessment.teacherId) !== String(teacherId)) throw FORBIDDEN("Bạn không có quyền sửa đề này.");
  if (assessment.lockedForEditAt || (await AssessmentAttempt.exists({ assessmentId: assessment._id }))) {
    throw new AppError("Đề kiểm tra đã có lượt làm bài, không thể sửa câu hỏi.", "ASSESSMENT_LOCKED_AFTER_ATTEMPT", 409);
  }
  if (assessment.status !== "DRAFT") {
    throw new AppError("Chỉ được sửa câu hỏi khi đề đang ở bản nháp.", "INVALID_ASSESSMENT_STATUS", 409);
  }

  assertId(questionId, "Không tìm thấy câu hỏi.", "NOT_FOUND");
  const question = await AssessmentQuestion.findOne({ _id: questionId, assessmentId: assessment._id, ...NOT_DELETED })
    .select("+correctAnswerKey +sampleAnswerGuide +explanation");
  if (!question) throw questionNotFound();

  const cls = await loadLearningClass(assessment.classId);
  const mergedBody = {
    ...body,
    questionType: body.questionType ?? question.questionType,
    options: body.options ?? question.options,
    correctAnswerKey: body.correctAnswerKey !== undefined ? body.correctAnswerKey : question.correctAnswerKey,
  };
  const fields = await validateQuestionPayload(cls, mergedBody, { isUpdate: true });
  if (
    body.points !== undefined &&
    assessment.autoDistributePoints &&
    round2(body.points) !== round2(question.points)
  ) {
    assessment.autoDistributePoints = false;
    await assessment.save();
  }
  Object.assign(question, fields);
  await question.save();
  await syncAssessmentQuestionTotals(assessment._id);
  return presentQuestionForStaff(question.toObject());
};

const deleteQuestion = async (teacherId, assessmentId, questionId) => {
  await getVerifiedTeacher(teacherId);
  const assessment = await loadAssessmentOrThrow(assessmentId);
  if (String(assessment.teacherId) !== String(teacherId)) throw FORBIDDEN("Bạn không có quyền sửa đề này.");
  if (assessment.lockedForEditAt || (await AssessmentAttempt.exists({ assessmentId: assessment._id }))) {
    throw new AppError("Đề kiểm tra đã có lượt làm bài, không thể xóa câu hỏi.", "ASSESSMENT_LOCKED_AFTER_ATTEMPT", 409);
  }
  if (assessment.status !== "DRAFT") {
    throw new AppError("Chỉ được xóa câu hỏi khi đề ở bản nháp.", "INVALID_ASSESSMENT_STATUS", 409);
  }

  assertId(questionId, "Không tìm thấy câu hỏi.", "NOT_FOUND");
  const question = await AssessmentQuestion.findOne({ _id: questionId, assessmentId: assessment._id, ...NOT_DELETED });
  if (!question) throw questionNotFound();

  question.isDeleted = true;
  question.deletedAt = clock.getNow();
  question.deletedBy = teacherId;
  await question.save();
  await syncAssessmentQuestionTotals(assessment._id);
  return { deleted: true, id: String(question._id) };
};

const reorderQuestions = async (teacherId, assessmentId, orderedIds = []) => {
  await getVerifiedTeacher(teacherId);
  const assessment = await loadAssessmentOrThrow(assessmentId);
  if (String(assessment.teacherId) !== String(teacherId)) throw FORBIDDEN("Bạn không có quyền sửa đề này.");
  if (assessment.lockedForEditAt || assessment.status !== "DRAFT") {
    throw new AppError("Chỉ có thể sắp xếp câu hỏi khi đề đang nháp và chưa có lượt làm bài.", "ASSESSMENT_LOCKED_AFTER_ATTEMPT", 409);
  }
  if (!Array.isArray(orderedIds) || orderedIds.length === 0) throw validationError("Danh sách thứ tự câu hỏi không hợp lệ.");

  const questions = await AssessmentQuestion.find({ assessmentId: assessment._id, ...NOT_DELETED }).select("_id").lean();
  if (questions.length !== orderedIds.length) throw validationError("Danh sách câu hỏi phải đầy đủ.");
  const idSet = new Set(questions.map((q) => String(q._id)));
  if (orderedIds.some((id) => !idSet.has(String(id)))) throw validationError("Có câu hỏi không thuộc đề này.");

  const dbSession = await mongoose.startSession();
  try {
    await dbSession.withTransaction(async () => {
      for (let i = 0; i < orderedIds.length; i += 1) {
        await AssessmentQuestion.updateOne(
          { _id: orderedIds[i] },
          { $set: { order: 10000 + i + 1 } },
          { session: dbSession }
        );
      }
      for (let i = 0; i < orderedIds.length; i += 1) {
        await AssessmentQuestion.updateOne(
          { _id: orderedIds[i] },
          { $set: { order: i + 1 } },
          { session: dbSession }
        );
      }
    });
  } finally {
    await dbSession.endSession();
  }
  return { reorderedCount: orderedIds.length };
};

const transitionAssessmentStatus = async (teacherId, assessmentId, action, payload = {}) => {
  await getVerifiedTeacher(teacherId);
  const assessment = await loadAssessmentOrThrow(assessmentId);
  if (String(assessment.teacherId) !== String(teacherId)) throw FORBIDDEN("Bạn không có quyền thao tác đề này.");
  const cls = await loadLearningClass(assessment.classId);
  const now = clock.getNow();

  if (action === "PUBLISH") {
    if (!["DRAFT", "CLOSED"].includes(assessment.status)) {
      throw new AppError("Trạng thái hiện tại không cho phép công bố đề.", "INVALID_ASSESSMENT_STATUS", 409);
    }
    if (!ACTIVE_CLASS_STATUSES.includes(cls.status) && !cls.isDemo) {
      throw new AppError("Chỉ công bố bài kiểm tra khi lớp đang mở hoặc đang diễn ra.", "INVALID_CLASS_STATUS", 409);
    }
    const totals = await syncAssessmentQuestionTotals(assessment._id);
    if (totals.questionCount < 1 || totals.totalPoints <= 0) {
      throw new AppError("Đề kiểm tra phải có ít nhất 1 câu hỏi và tổng điểm lớn hơn 0 trước khi công bố.", "ASSESSMENT_NO_QUESTIONS", 409);
    }
    validateAssessmentWindowAndRules({
      openAt: new Date(assessment.openAt),
      closeAt: new Date(assessment.closeAt),
      durationMinutes: assessment.durationMinutes,
      maxAttempts: assessment.maxAttempts,
      now,
      checkOpenPastLimit: true,
      checkNotClosed: true,
    });
    if (assessment.requireExactTenPoints) {
      const qs = await AssessmentQuestion.find({ assessmentId: assessment._id, ...NOT_DELETED }).select("points").lean();
      const totalHundredths = qs.reduce((acc, q) => acc + Math.round(Number(q.points || 0) * 100), 0);
      if (totalHundredths !== 1000) {
        const currentTotal = (totalHundredths / 100).toFixed(2).replace(/\.?0+$/, "");
        throw new AppError(
          `Tổng điểm đề kiểm tra phải chính xác bằng 10 (hiện tại: ${currentTotal}/10).`,
          "ASSESSMENT_TOTAL_POINTS_NOT_TEN",
          409
        );
      }
    }
    const updated = await Assessment.findOneAndUpdate(
      { _id: assessment._id, status: assessment.status, ...NOT_DELETED },
      { $set: { status: "PUBLISHED", publishedAt: assessment.publishedAt || now, closedAt: null } },
      { returnDocument: "after" }
    );
    if (!updated) throw new AppError("Trạng thái đề vừa thay đổi.", "INVALID_ASSESSMENT_STATUS", 409);

    if (!cls.isDemo && !updated.isDemo) {
      const enrollments = await Enrollment.find({ classId: cls._id, enrollmentStatus: "CONFIRMED" }).select("studentId").lean();
      for (const enr of enrollments) {
        await notifyStudentAndParents({
          studentId: enr.studentId,
          title: `Bài kiểm tra mới: ${updated.title}`,
          content: `Giáo viên vừa công bố bài kiểm tra "${updated.title}" cho lớp ${cls.className}.`,
          parentTitle: `Con có bài kiểm tra mới ở lớp ${cls.className}`,
          parentContent: `Bài kiểm tra "${updated.title}" đã được công bố.`,
          type: "ASSESSMENT_PUBLISHED",
          eventId: String(updated._id),
          targetId: updated._id,
          classId: cls._id,
        });
      }
    }
    return presentAssessment(updated);
  }

  if (action === "CLOSE") {
    if (assessment.status !== "PUBLISHED") {
      throw new AppError("Chỉ đóng đề khi bài kiểm tra đang công bố.", "INVALID_ASSESSMENT_STATUS", 409);
    }
    const updated = await Assessment.findOneAndUpdate(
      { _id: assessment._id, status: "PUBLISHED", ...NOT_DELETED },
      { $set: { status: "CLOSED", closedAt: now } },
      { returnDocument: "after" }
    );
    return presentAssessment(updated);
  }

  if (action === "REOPEN") {
    if (assessment.status !== "CLOSED") {
      throw new AppError("Chỉ có thể mở lại đề kiểm tra đã đóng.", "INVALID_ASSESSMENT_STATUS", 409);
    }
    if (!ACTIVE_CLASS_STATUSES.includes(cls.status)) {
      throw new AppError("Chỉ mở lại bài kiểm tra khi lớp đang mở hoặc đang diễn ra.", "INVALID_CLASS_STATUS", 409);
    }
    const newOpenAt = payload.openAt ? parseDate(payload.openAt, "Thời điểm mở lại", { required: true }) : now;
    const newCloseAt = parseDate(payload.closeAt, "Thời điểm đóng mới", { required: true });
    validateAssessmentWindowAndRules({
      openAt: newOpenAt,
      closeAt: newCloseAt,
      durationMinutes: assessment.durationMinutes,
      maxAttempts: assessment.maxAttempts,
      now,
      checkOpenPastLimit: true,
      checkNotClosed: true,
    });
    const note = payload.note ? String(payload.note).trim().slice(0, 1000) : "";
    const previousOpenAt = assessment.openAt;
    const previousCloseAt = assessment.closeAt;
    const warningAnswersPreviouslyVisible = Boolean(assessment.resultsPublishedAt);
    const updated = await Assessment.findOneAndUpdate(
      { _id: assessment._id, status: "CLOSED", ...NOT_DELETED },
      {
        $set: {
          status: "PUBLISHED",
          openAt: newOpenAt,
          closeAt: newCloseAt,
          closedAt: null,
          reopenedAt: now,
        },
        $push: {
          reopenHistory: {
            reopenedAt: now,
            reopenedBy: teacherId,
            previousOpenAt,
            previousCloseAt,
            newOpenAt,
            newCloseAt,
            note,
          },
        },
      },
      { returnDocument: "after" }
    );
    if (!updated) throw new AppError("Trạng thái đề vừa thay đổi.", "INVALID_ASSESSMENT_STATUS", 409);
    return {
      ...presentAssessment(updated),
      warningAnswersPreviouslyVisible,
    };
  }

  if (action === "ARCHIVE") {
    if (assessment.status === "ARCHIVED") return presentAssessment(assessment);
    const updated = await Assessment.findOneAndUpdate(
      { _id: assessment._id, status: assessment.status, ...NOT_DELETED },
      { $set: { status: "ARCHIVED", archivedAt: now } },
      { returnDocument: "after" }
    );
    return presentAssessment(updated);
  }

  if (action === "CLONE_NEW_VERSION") {
    const sourceQuestions = await AssessmentQuestion.find({ assessmentId: assessment._id, ...NOT_DELETED })
      .select("+correctAnswerKey +sampleAnswerGuide +explanation")
      .sort({ order: 1 })
      .lean();
    let cloned;
    const dbSession = await mongoose.startSession();
    try {
      await dbSession.withTransaction(async () => {
        const [created] = await Assessment.create(
          [
            {
              classId: assessment.classId,
              courseId: assessment.courseId,
              teacherId: assessment.teacherId,
              curriculumUnitId: assessment.curriculumUnitId,
              sessionId: assessment.sessionId,
              originalSessionId: assessment.originalSessionId,
              objectiveIds: assessment.objectiveIds,
              targetSkills: assessment.targetSkills,
              assessmentType: assessment.assessmentType,
              title: `${assessment.title} (Bản ${(assessment.versionNumber || 1) + 1})`,
              description: assessment.description,
              instructions: assessment.instructions,
              openAt: assessment.openAt,
              closeAt: assessment.closeAt,
              durationMinutes: assessment.durationMinutes,
              maxAttempts: assessment.maxAttempts,
              scoringMethod: assessment.scoringMethod,
              showResultPolicy: assessment.showResultPolicy,
              showAnswersPolicy: assessment.showAnswersPolicy,
              totalPoints: assessment.totalPoints,
              questionCount: sourceQuestions.length,
              hasManualQuestions: assessment.hasManualQuestions,
              status: "DRAFT",
              versionNumber: (assessment.versionNumber || 1) + 1,
              clonedFromAssessmentId: assessment._id,
              isDemo: assessment.isDemo,
            },
          ],
          { session: dbSession }
        );
        if (sourceQuestions.length) {
          await AssessmentQuestion.insertMany(
            sourceQuestions.map((q) => ({
              assessmentId: created._id,
              classId: assessment.classId,
              order: q.order,
              questionType: q.questionType,
              prompt: q.prompt,
              options: q.options,
              correctAnswerKey: q.correctAnswerKey,
              sampleAnswerGuide: q.sampleAnswerGuide,
              explanation: q.explanation,
              points: q.points,
              objectiveIds: q.objectiveIds,
              targetSkills: q.targetSkills,
              gradingMode: q.gradingMode,
            })),
            { session: dbSession }
          );
        }
        cloned = created;
      });
    } finally {
      await dbSession.endSession();
    }
    return presentAssessment(cloned);
  }

  throw validationError("Hành động không hợp lệ. Chỉ chấp nhận PUBLISH, CLOSE, ARCHIVE hoặc CLONE_NEW_VERSION.");
};

const listClassAssessmentsForStaff = async (user, classId, query = {}, paging = { page: 1, pageSize: 20, skip: 0 }) => {
  const cls = await loadLearningClass(classId);
  if (user.role !== "ADMIN" && !isClassTeacher(user, cls)) {
    throw FORBIDDEN("Bạn không có quyền xem danh sách bài kiểm tra của lớp này.");
  }

  const filter = { classId: cls._id, ...NOT_DELETED };
  if (query.status && Assessment.ASSESSMENT_STATUSES.includes(query.status)) filter.status = query.status;
  if (query.type && Assessment.ASSESSMENT_TYPES.includes(query.type)) filter.assessmentType = query.type;
  if (query.sessionId) {
    assertId(query.sessionId, "Buổi học không hợp lệ.", "VALIDATION_ERROR");
    filter.sessionId = query.sessionId;
  }

  const [items, total, enrolledCount] = await Promise.all([
    Assessment.find(filter).sort({ openAt: -1, createdAt: -1 }).skip(paging.skip).limit(paging.pageSize).lean(),
    Assessment.countDocuments(filter),
    Enrollment.countDocuments({ classId: cls._id, enrollmentStatus: { $in: ACTIVE_ENROLLMENT } }),
  ]);

  const ids = items.map((a) => a._id);
  const attempts = ids.length
    ? await AssessmentAttempt.find({ assessmentId: { $in: ids } }).select("assessmentId studentId status").lean()
    : [];

  const statsByAssessment = new Map();
  for (const att of attempts) {
    const key = String(att.assessmentId);
    const stat = statsByAssessment.get(key) || {
      studentsAttempted: new Set(),
      totalAttempts: 0,
      pendingManualCount: 0,
      gradedDraftCount: 0,
      publishedCount: 0,
    };
    stat.studentsAttempted.add(String(att.studentId));
    stat.totalAttempts += 1;
    if (att.status === "PENDING_MANUAL_GRADE") stat.pendingManualCount += 1;
    else if (att.status === "GRADED") stat.gradedDraftCount += 1;
    else if (att.status === "PUBLISHED") stat.publishedCount += 1;
    statsByAssessment.set(key, stat);
  }

  const maps = await loadUnitAndSessionMaps(items);
  const rows = items.map((a) => {
    const s = statsByAssessment.get(String(a._id));
    const attemptedStudents = s ? s.studentsAttempted.size : 0;
    const totalStudents = Math.max(enrolledCount, attemptedStudents);
    return {
      ...presentAssessment(a, maps),
      stats: {
        totalStudents,
        attemptedStudents,
        notStartedStudents: Math.max(0, totalStudents - attemptedStudents),
        totalAttempts: s?.totalAttempts || 0,
        pendingManualCount: s?.pendingManualCount || 0,
        gradedDraftCount: s?.gradedDraftCount || 0,
        publishedCount: s?.publishedCount || 0,
      },
    };
  });

  return {
    ...paged(rows, total, paging),
    summary: {
      totalAssessments: total,
      publishedAssessments: rows.filter((r) => r.status === "PUBLISHED").length,
      draftAssessments: rows.filter((r) => r.status === "DRAFT").length,
      enrolledStudents: enrolledCount,
    },
  };
};

const getAssessmentDetailForStaff = async (user, assessmentId) => {
  const assessment = await loadAssessmentOrThrow(assessmentId);
  const cls = await loadLearningClass(assessment.classId);
  if (user.role !== "ADMIN" && !isClassTeacher(user, cls)) {
    throw FORBIDDEN("Bạn không có quyền xem đề kiểm tra này.");
  }
  const { resolveClassClassification } = require("./questionBankService");
  const [maps, questions, classification] = await Promise.all([
    loadUnitAndSessionMaps([assessment]),
    AssessmentQuestion.find({ assessmentId: assessment._id, ...NOT_DELETED })
      .select("+correctAnswerKey +sampleAnswerGuide +explanation")
      .sort({ order: 1 })
      .lean(),
    resolveClassClassification(cls),
  ]);
  return {
    ...presentAssessment(assessment, maps),
    classGradeLevel: classification.gradeLevel,
    classSubjectId: classification.subjectId,
    classSubjectName: classification.subjectName,
    questions: questions.map(presentQuestionForStaff),
  };
};

// ============================================================================
// TEACHER: ATTEMPTS ROSTER, MANUAL GRADING, BULK PUBLISH & GRADE HISTORY
// ============================================================================

const getAssessmentAttemptsRoster = async (user, assessmentId, query = {}) => {
  const assessment = await loadAssessmentOrThrow(assessmentId);
  const cls = await loadLearningClass(assessment.classId);
  const canDemoView = user.role === "TEACHER" && (await isAuthorizedDemoController(user.id, cls));
  if (user.role !== "ADMIN" && !isClassTeacher(user, cls) && !canDemoView) {
    throw FORBIDDEN("Bạn không có quyền xem bài làm kiểm tra của lớp này.");
  }

  const now = clock.getNow();
  const [enrollments, attempts] = await Promise.all([
    Enrollment.find({ classId: cls._id, enrollmentStatus: { $in: ACTIVE_ENROLLMENT } })
      .select("studentId enrollmentStatus")
      .lean(),
    AssessmentAttempt.find({ assessmentId: assessment._id }).sort({ attemptNumber: 1 }).lean(),
  ]);

  const attemptsByStudent = new Map();
  for (const att of attempts) {
    const sid = String(att.studentId);
    const list = attemptsByStudent.get(sid) || [];
    list.push(att);
    attemptsByStudent.set(sid, list);
  }
  const enrollmentByStudent = new Map(enrollments.map((e) => [String(e.studentId), e]));
  const allStudentIds = [...new Set([...enrollmentByStudent.keys(), ...attemptsByStudent.keys()])];

  const users = allStudentIds.length
    ? await User.find({ _id: { $in: allStudentIds } }).select("email studentProfile.fullName").lean()
    : [];
  const userById = new Map(users.map((u) => [String(u._id), u]));

  let roster = allStudentIds.map((sid) => {
    const u = userById.get(sid);
    const stuAttempts = attemptsByStudent.get(sid) || [];
    const displayState = computeAttemptDisplayState(assessment, stuAttempts, { viewerRole: user.role, now });
    const official = pickOfficialPublishedAttempt(assessment, stuAttempts);
    const latest = stuAttempts.length ? stuAttempts[stuAttempts.length - 1] : null;
    return {
      student: {
        id: sid,
        fullName: u?.studentProfile?.fullName || u?.email || "Học viên",
        email: u?.email || null,
      },
      displayState,
      attemptsCount: stuAttempts.length,
      officialScore: official ? official.totalScore : null,
      officialNormalizedScore10: official ? official.normalizedScore10 : null,
      latestAttempt: latest
        ? {
            id: String(latest._id),
            attemptNumber: latest.attemptNumber,
            status: latest.status,
            startedAt: latest.startedAt,
            submittedAt: latest.submittedAt,
            autoSubmitted: Boolean(latest.autoSubmitted),
            autoScore: latest.autoScore,
            manualScore: latest.manualScore,
            totalScore: latest.totalScore,
            maxScoreSnapshot: latest.maxScoreSnapshot,
            normalizedScore10: latest.normalizedScore10,
            teacherFeedback: latest.teacherFeedback || "",
            tabSwitchCount: latest.tabSwitchCount || 0,
            fullscreenExitCount: latest.fullscreenExitCount || 0,
            violations: (latest.violations || []).map((v) => ({
              type: v.type,
              occurredAt: v.occurredAt,
            })),
            version: latest.version || 0,
            questionSnapshot: latest.questionSnapshot,
            // Teachers can monitor attempt state, but selected answers stay private until the attempt is submitted.
            answers: latest.status === "IN_PROGRESS" ? [] : latest.answers,
          }
        : null,
      attempts: stuAttempts.map((a) => ({
        id: String(a._id),
        attemptNumber: a.attemptNumber,
        status: a.status,
        submittedAt: a.submittedAt,
        autoSubmitted: Boolean(a.autoSubmitted),
        totalScore: a.totalScore,
        maxScoreSnapshot: a.maxScoreSnapshot,
        normalizedScore10: a.normalizedScore10,
      })),
    };
  });

  roster.sort((a, b) => a.student.fullName.localeCompare(b.student.fullName, "vi"));

  const summary = {
    totalStudents: roster.length,
    attemptedCount: roster.filter((r) => r.attemptsCount > 0).length,
    notStartedCount: roster.filter((r) => r.attemptsCount === 0).length,
    pendingManualCount: roster.filter((r) => r.displayState.code === "PENDING_GRADE").length,
    gradedDraftCount: roster.filter((r) => r.displayState.code === "GRADED_DRAFT").length,
    publishedCount: roster.filter((r) => r.displayState.code === "PUBLISHED").length,
  };

  if (query.status && query.status !== "ALL") {
    roster = roster.filter((r) => r.displayState.code === query.status);
  }

  const maps = await loadUnitAndSessionMaps([assessment]);
  return {
    assessment: presentAssessment(assessment, maps),
    summary,
    roster,
  };
};

const gradeAttempt = async (teacherId, attemptId, body = {}) => {
  await getVerifiedTeacher(teacherId);
  assertId(attemptId, "Không tìm thấy lượt làm bài.", "NOT_FOUND");
  const action = body.action || (body.publishNow ? "PUBLISH" : "SAVE_DRAFT");
  if (!["SAVE_DRAFT", "PUBLISH"].includes(action)) {
    throw validationError("Hành động chấm bài phải là SAVE_DRAFT hoặc PUBLISH.");
  }

  const now = clock.getNow();
  let updatedDoc;
  let assessmentDoc;
  let clsDoc;
  let notifyKind = null;
  const { assertGradeEditAllowed, flagFinalSummaryNeedsUpdate } = require("./gradebookService");

  const dbSession = await mongoose.startSession();
  try {
    await dbSession.withTransaction(async () => {
      const attempt = await AssessmentAttempt.findById(attemptId).session(dbSession);
      if (!attempt) throw attemptNotFound();
      if (attempt.status === "IN_PROGRESS") {
        throw new AppError("Học sinh chưa nộp bài, chưa thể chấm điểm.", "ATTEMPT_NOT_SUBMITTED", 409);
      }

      assessmentDoc = await loadAssessmentOrThrow(attempt.assessmentId, dbSession);
      clsDoc = await Class.findOne({ _id: assessmentDoc.classId, ...NOT_DELETED }).session(dbSession).lean();
      await assertTeacherCanManageClass(
        teacherId,
        clsDoc,
        "Bạn chỉ được chấm bài kiểm tra trong lớp do mình phụ trách.",
        dbSession
      );
      if (!clsDoc.isDemo) {
        await assertGradeEditAllowed(clsDoc._id, dbSession, attempt.studentId);
      }

      if (body.version !== undefined && Number(body.version) !== Number(attempt.version || 0)) {
        throw new AppError("Lượt làm bài đã thay đổi từ thao tác khác. Vui lòng tải lại.", "GRADE_VERSION_CONFLICT", 409);
      }

      const wasPublished = attempt.status === "PUBLISHED";
      if (action === "SAVE_DRAFT" && wasPublished) {
        throw new AppError("Kết quả đã công bố không thể chuyển ngược về nháp.", "INVALID_GRADE_TRANSITION", 409);
      }
      if (action === "PUBLISH" && wasPublished && isBlank(body.reason)) {
        throw validationError("Vui lòng nhập lý do khi chỉnh sửa điểm đã công bố.");
      }

      const prevTotal = attempt.totalScore;
      const prevNorm = attempt.normalizedScore10;
      const prevFeedback = attempt.teacherFeedback || "";

      const snapById = new Map((attempt.questionSnapshot || []).map((q) => [String(q.questionId), q]));
      const manualMap = new Map();
      if (Array.isArray(body.manualGrades)) {
        for (const item of body.manualGrades) {
          if (!item || !item.questionId) continue;
          const qSnap = snapById.get(String(item.questionId));
          if (!qSnap || qSnap.gradingMode !== "MANUAL") {
            throw validationError("Chỉ chấm thủ công cho câu hỏi tự luận / trả lời ngắn.");
          }
          const scoreVal = Number(item.score);
          if (!Number.isFinite(scoreVal) || scoreVal < 0 || scoreVal > Number(qSnap.points)) {
            throw new AppError(
              `Điểm câu ${qSnap.order} phải nằm trong khoảng 0 đến ${qSnap.points}.`,
              "SCORE_OUT_OF_RANGE",
              400
            );
          }
          manualMap.set(String(item.questionId), {
            score: round2(scoreVal),
            comment: item.teacherComment !== undefined ? String(item.teacherComment || "").trim() : undefined,
          });
        }
      }

      let manualScore = 0;
      let allManualGraded = true;
      for (const ans of attempt.answers || []) {
        const qSnap = snapById.get(String(ans.questionId));
        if (!qSnap || qSnap.gradingMode !== "MANUAL") continue;
        const incoming = manualMap.get(String(ans.questionId));
        if (incoming) {
          ans.manualScore = incoming.score;
          ans.manualGraded = true;
          if (incoming.comment !== undefined) ans.teacherComment = incoming.comment;
        }
        if (ans.manualGraded && ans.manualScore !== null && ans.manualScore !== undefined) {
          manualScore = round2(manualScore + Number(ans.manualScore));
        } else {
          allManualGraded = false;
        }
      }

      if (action === "PUBLISH" && !allManualGraded) {
        throw new AppError("Còn câu tự luận chưa chấm điểm, chưa thể công bố kết quả chính thức.", "ASSESSMENT_HAS_UNGRADED_ESSAYS", 409);
      }

      attempt.manualScore = manualScore;
      attempt.teacherFeedback =
        body.teacherFeedback !== undefined ? String(body.teacherFeedback || "").trim() : attempt.teacherFeedback || "";
      attempt.gradedBy = teacherId;
      attempt.gradedAt = now;

      if (allManualGraded) {
        attempt.totalScore = round2(Number(attempt.autoScore || 0) + manualScore);
        attempt.normalizedScore10 = normalizeScore10(attempt.totalScore, attempt.maxScoreSnapshot);
      } else {
        attempt.totalScore = null;
        attempt.normalizedScore10 = null;
      }

      if (action === "PUBLISH") {
        attempt.status = "PUBLISHED";
        attempt.publishedBy = teacherId;
        attempt.publishedAt = attempt.publishedAt || now;

        await GradeHistory.create(
          [
            {
              classId: attempt.classId,
              studentId: attempt.studentId,
              entityType: "ASSESSMENT_ATTEMPT",
              entityId: attempt._id,
              action: wasPublished ? "SCORE_UPDATED" : "INITIAL_PUBLISH",
              actorId: teacherId,
              actorRole: "TEACHER",
              previousValue: {
                totalScore: prevTotal,
                normalizedScore10: prevNorm,
                teacherFeedback: prevFeedback,
                status: wasPublished ? "PUBLISHED" : "GRADED",
              },
              newValue: {
                totalScore: attempt.totalScore,
                maxScoreSnapshot: attempt.maxScoreSnapshot,
                normalizedScore10: attempt.normalizedScore10,
                teacherFeedback: attempt.teacherFeedback,
                attemptNumber: attempt.attemptNumber,
              },
              reason: wasPublished ? String(body.reason).trim() : String(body.reason || "Công bố điểm kiểm tra").trim(),
            },
          ],
          { session: dbSession }
        );
        notifyKind = wasPublished ? "UPDATED" : "PUBLISHED";
      } else {
        attempt.status = allManualGraded ? "GRADED" : "PENDING_MANUAL_GRADE";
      }

      attempt.version = (attempt.version || 0) + 1;
      await attempt.save({ session: dbSession });
      if (!clsDoc.isDemo && action === "PUBLISH" && (!wasPublished || prevTotal !== attempt.totalScore)) {
        const reason = String(body.reason || "Công bố điểm kiểm tra").trim().slice(0, 500);
        await flagFinalSummaryNeedsUpdate(clsDoc._id, attempt.studentId, reason, dbSession);
      }
      updatedDoc = attempt.toObject();
    });
  } finally {
    await dbSession.endSession();
  }

  if (notifyKind && !clsDoc.isDemo) {
    await notifyStudentAndParents({
      studentId: updatedDoc.studentId,
      title:
        notifyKind === "UPDATED"
          ? `Điểm kiểm tra đã được điều chỉnh: ${assessmentDoc.title}`
          : `Đã công bố kết quả kiểm tra: ${assessmentDoc.title}`,
      content: `Kết quả bài kiểm tra "${assessmentDoc.title}": ${updatedDoc.totalScore}/${updatedDoc.maxScoreSnapshot} (thang 10: ${updatedDoc.normalizedScore10}).`,
      parentTitle: `Kết quả bài kiểm tra của con ở lớp ${clsDoc.className}`,
      parentContent: `Bài kiểm tra "${assessmentDoc.title}" đã có kết quả: ${updatedDoc.totalScore}/${updatedDoc.maxScoreSnapshot}.`,
      type: notifyKind === "UPDATED" ? "ASSESSMENT_GRADE_UPDATED" : "ASSESSMENT_GRADED",
      eventId: `${updatedDoc._id}:v${updatedDoc.version}`,
      targetId: assessmentDoc._id,
      classId: clsDoc._id,
    });
  }

  return updatedDoc;
};

const bulkPublishResults = async (teacherId, assessmentId) => {
  await getVerifiedTeacher(teacherId);
  const assessment = await loadAssessmentOrThrow(assessmentId);
  const cls = await loadLearningClass(assessment.classId);
  await assertTeacherCanManageClass(teacherId, cls, "Bạn không có quyền công bố điểm lớp này.");

  const now = clock.getNow();
  const publishedAttempts = [];
  const { assertGradeEditAllowed, flagFinalSummaryNeedsUpdate } = require("./gradebookService");
  const dbSession = await mongoose.startSession();
  try {
    await dbSession.withTransaction(async () => {
      publishedAttempts.length = 0;
      const pendingManual = await AssessmentAttempt.countDocuments({
        assessmentId: assessment._id,
        status: "PENDING_MANUAL_GRADE",
      }).session(dbSession);
      if (pendingManual > 0) {
        throw new AppError(
          `Vẫn còn ${pendingManual} bài kiểm tra chưa chấm xong tự luận.`,
          "ASSESSMENT_HAS_UNGRADED_ESSAYS",
          409
        );
      }
      const targets = await AssessmentAttempt.find({
        assessmentId: assessment._id,
        status: "GRADED",
        totalScore: { $ne: null },
      }).session(dbSession);
      if (!cls.isDemo) {
        await assertGradeEditAllowed(cls._id, dbSession, targets.map((attempt) => attempt.studentId));
      }

      for (const att of targets) {
        const updatedAtt = await AssessmentAttempt.findOneAndUpdate(
          {
            _id: att._id,
            status: "GRADED",
            totalScore: { $ne: null },
          },
          {
            $set: {
              status: "PUBLISHED",
              publishedBy: teacherId,
              publishedAt: now,
            },
            $inc: { version: 1 },
          },
          { session: dbSession, returnDocument: "after" }
        );
        if (!updatedAtt) continue;

        await GradeHistory.create(
          [
            {
              classId: updatedAtt.classId,
              studentId: updatedAtt.studentId,
              entityType: "ASSESSMENT_ATTEMPT",
              entityId: updatedAtt._id,
              action: "INITIAL_PUBLISH",
              actorId: teacherId,
              actorRole: "TEACHER",
              previousValue: { status: "GRADED", totalScore: updatedAtt.totalScore },
              newValue: {
                status: "PUBLISHED",
                totalScore: updatedAtt.totalScore,
                maxScoreSnapshot: updatedAtt.maxScoreSnapshot,
                normalizedScore10: updatedAtt.normalizedScore10,
                attemptNumber: updatedAtt.attemptNumber,
              },
              reason: "Công bố kết quả kiểm tra hàng loạt",
            },
          ],
          { session: dbSession }
        );
        publishedAttempts.push(updatedAtt.toObject());
      }

      if (!cls.isDemo) {
        const studentIds = new Set(publishedAttempts.map((att) => String(att.studentId)));
        for (const studentId of studentIds) {
          await flagFinalSummaryNeedsUpdate(cls._id, studentId, "Công bố điểm kiểm tra hàng loạt", dbSession);
        }
      }

      await Assessment.updateOne(
        { _id: assessment._id },
        { $set: { resultsPublishedAt: now } },
        { session: dbSession }
      );
    });
  } finally {
    await dbSession.endSession();
  }

  if (!cls.isDemo) {
    for (const att of publishedAttempts) {
      await notifyStudentAndParents({
        studentId: att.studentId,
        title: `Đã công bố kết quả kiểm tra: ${assessment.title}`,
        content: `Kết quả bài kiểm tra "${assessment.title}": ${att.totalScore}/${att.maxScoreSnapshot} (thang 10: ${att.normalizedScore10}).`,
        parentTitle: `Kết quả bài kiểm tra của con ở lớp ${cls.className}`,
        parentContent: `Bài kiểm tra "${assessment.title}" đã có kết quả: ${att.totalScore}/${att.maxScoreSnapshot}.`,
        type: "ASSESSMENT_GRADED",
        eventId: `${att._id}:v${att.version}`,
        targetId: assessment._id,
        classId: cls._id,
      });
    }
  }

  return { publishedCount: publishedAttempts.length };
};

const getAssessmentGradeHistory = async (user, assessmentId) => {
  const assessment = await loadAssessmentOrThrow(assessmentId);
  const cls = await loadLearningClass(assessment.classId);
  const canDemoView = user.role === "TEACHER" && (await isAuthorizedDemoController(user.id, cls));
  if (user.role !== "ADMIN" && !isClassTeacher(user, cls) && !canDemoView) {
    throw FORBIDDEN("Bạn không có quyền xem lịch sử điểm của đề kiểm tra này.");
  }
  const attemptIds = (await AssessmentAttempt.find({ assessmentId: assessment._id }).select("_id").lean()).map((a) => a._id);
  if (!attemptIds.length) return { items: [] };

  const rows = await GradeHistory.find({
    entityType: "ASSESSMENT_ATTEMPT",
    entityId: { $in: attemptIds },
  })
    .sort({ createdAt: -1 })
    .populate("actorId", "email teacherProfile.fullName")
    .populate("studentId", "email studentProfile.fullName")
    .lean();

  return {
    items: rows.map((row) => ({
      id: String(row._id),
      attemptId: String(row.entityId),
      studentId: row.studentId ? String(row.studentId._id || row.studentId) : null,
      studentName: row.studentId?.studentProfile?.fullName || row.studentId?.email || null,
      action: row.action,
      actorId: row.actorId ? String(row.actorId._id || row.actorId) : null,
      actorName: row.actorId?.teacherProfile?.fullName || row.actorId?.email || null,
      actorRole: row.actorRole,
      previousValue: row.previousValue,
      newValue: row.newValue,
      reason: row.reason || "",
      createdAt: row.createdAt,
    })),
  };
};

// ============================================================================
// STUDENT: VIEW, START/RESUME ATTEMPT, AUTO-SAVE, SUBMIT, VIEW RESULT
// ============================================================================

const listStudentAssessments = async (studentUser, query = {}, paging = { page: 1, pageSize: 20, skip: 0 }) => {
  await assertPermission("student.learning", studentUser.role);
  const now = clock.getNow();

  const enrollmentFilter = { studentId: studentUser.id, enrollmentStatus: { $in: ACTIVE_ENROLLMENT } };
  if (query.classId) {
    assertId(query.classId, "Lớp học không hợp lệ.", "VALIDATION_ERROR");
    enrollmentFilter.classId = query.classId;
  }

  const enrollments = await Enrollment.find(enrollmentFilter).select("classId").lean();
  const classIds = enrollments.map((e) => e.classId);
  if (!classIds.length) {
    return {
      ...paged([], 0, paging),
      summary: { total: 0, open: 0, inProgress: 0, pendingGrade: 0, published: 0 },
    };
  }

  const classFilter = { _id: { $in: classIds }, ...NOT_DELETED };
  if (query.classId) {
    classFilter.$or = [
      { status: { $in: ["OPEN", "IN_PROGRESS", "COMPLETED"] } },
      { isDemo: true },
    ];
  } else {
    classFilter.status = { $in: ["OPEN", "IN_PROGRESS", "COMPLETED"] };
    classFilter.isDemo = { $ne: true };
  }

  const classes = await Class.find(classFilter).select("_id className courseTitle status isDemo").lean();
  const classMap = new Map(classes.map((c) => [String(c._id), c]));
  const validClassIds = classes.map((c) => c._id);
  if (!validClassIds.length) {
    return {
      ...paged([], 0, paging),
      summary: { total: 0, open: 0, inProgress: 0, pendingGrade: 0, published: 0 },
    };
  }

  const assessmentFilter = {
    classId: { $in: validClassIds },
    status: { $in: ["PUBLISHED", "CLOSED"] },
    ...NOT_DELETED,
  };
  if (query.assessmentId) {
    assertId(query.assessmentId, "Bài kiểm tra không hợp lệ.", "VALIDATION_ERROR");
    assessmentFilter._id = query.assessmentId;
  }
  if (query.sessionId) {
    assertId(query.sessionId, "Buổi học không hợp lệ.", "VALIDATION_ERROR");
    assessmentFilter.sessionId = query.sessionId;
  }

  const allAssessments = await Assessment.find(assessmentFilter).sort({ openAt: -1 }).lean();
  const assessmentIds = allAssessments.map((a) => a._id);
  const attempts = assessmentIds.length
    ? await AssessmentAttempt.find({ assessmentId: { $in: assessmentIds }, studentId: studentUser.id })
        .sort({ attemptNumber: 1 })
        .lean()
    : [];
  const attemptsByAssessment = new Map();
  for (const att of attempts) {
    const key = String(att.assessmentId);
    const list = attemptsByAssessment.get(key) || [];
    list.push(att);
    attemptsByAssessment.set(key, list);
  }

  const maps = await loadUnitAndSessionMaps(allAssessments);
  let items = allAssessments.map((a) => {
    const myAttempts = attemptsByAssessment.get(String(a._id)) || [];
    const displayState = computeAttemptDisplayState(a, myAttempts, { viewerRole: "STUDENT", now });
    const inProgress = myAttempts.find((att) => att.status === "IN_PROGRESS" && now < new Date(att.serverExpiresAt));
    const official = pickOfficialPublishedAttempt(a, myAttempts);
    const latest = myAttempts.length ? myAttempts[myAttempts.length - 1] : null;
    const isOpenNow =
      a.status === "PUBLISHED" &&
      now >= new Date(a.openAt) &&
      now < new Date(a.closeAt) &&
      (classMap.get(String(a.classId))?.isDemo || ACTIVE_CLASS_STATUSES.includes(classMap.get(String(a.classId))?.status));

    return {
      assessment: presentAssessment(a, { ...maps, classMap }),
      displayState,
      myAttemptsCount: myAttempts.length,
      remainingAttempts: Math.max(0, a.maxAttempts - myAttempts.length),
      inProgressAttemptId: inProgress ? String(inProgress._id) : null,
      latestAttemptId: latest ? String(latest._id) : null,
      canStart: Boolean(isOpenNow && (inProgress || myAttempts.length < a.maxAttempts)),
      officialScoreIfPublished: official ? official.totalScore : null,
      officialNormalizedScore10: official ? official.normalizedScore10 : null,
    };
  });

  const summary = {
    total: items.length,
    open: items.filter((i) => i.canStart && i.displayState.code === "NOT_STARTED").length,
    inProgress: items.filter((i) => i.displayState.code === "IN_PROGRESS").length,
    pendingGrade: items.filter((i) => i.displayState.code === "PENDING_GRADE").length,
    published: items.filter((i) => i.displayState.code === "PUBLISHED").length,
  };

  if (query.status && query.status !== "ALL") {
    items = items.filter((i) => i.displayState.code === query.status);
  }

  const total = items.length;
  const pageItems = items.slice(paging.skip, paging.skip + paging.pageSize);
  return { ...paged(pageItems, total, paging), summary };
};

const getStudentAssessmentDetail = async (studentUser, assessmentId) => {
  const assessment = await loadAssessmentOrThrow(assessmentId);
  const cls = await loadLearningClass(assessment.classId);
  await authorizeLearning(studentUser, cls);
  if (!["PUBLISHED", "CLOSED", "ARCHIVED"].includes(assessment.status)) {
    throw assessmentNotFound();
  }

  const now = clock.getNow();
  const myAttempts = await AssessmentAttempt.find({ assessmentId: assessment._id, studentId: studentUser.id })
    .sort({ attemptNumber: 1 })
    .lean();
  const displayState = computeAttemptDisplayState(assessment, myAttempts, { viewerRole: "STUDENT", now });
  const maps = await loadUnitAndSessionMaps([assessment]);

  return {
    assessment: presentAssessment(assessment, {
      ...maps,
      classMap: new Map([[String(cls._id), cls]]),
    }),
    displayState,
    remainingAttempts: Math.max(0, assessment.maxAttempts - myAttempts.length),
    myAttempts: myAttempts.map((a) => ({
      id: String(a._id),
      attemptNumber: a.attemptNumber,
      status: a.status === "GRADED" ? "SUBMITTED" : a.status,
      startedAt: a.startedAt,
      serverExpiresAt: a.serverExpiresAt,
      submittedAt: a.submittedAt,
      autoSubmitted: Boolean(a.autoSubmitted),
      totalScore: a.status === "PUBLISHED" ? a.totalScore : null,
      maxScoreSnapshot: a.maxScoreSnapshot,
      normalizedScore10: a.status === "PUBLISHED" ? a.normalizedScore10 : null,
      publishedAt: a.status === "PUBLISHED" ? a.publishedAt : null,
    })),
  };
};

const startOrResumeAttempt = async (studentUser, assessmentId, { idempotencyKey = null } = {}) => {
  const preAssessment = await loadAssessmentOrThrow(assessmentId);
  const cls = await loadLearningClass(preAssessment.classId);
  await authorizeLearning(studentUser, cls);
  if (!cls.isDemo && !ACTIVE_CLASS_STATUSES.includes(cls.status)) {
    throw new AppError("Lớp học đã kết thúc hoặc đã hủy, không thể làm bài kiểm tra.", "CLASS_NOT_ACCEPTING_ATTEMPTS", 409);
  }
  const enrollment = await Enrollment.findOne({
    classId: cls._id,
    studentId: studentUser.id,
    enrollmentStatus: "CONFIRMED",
  })
    .select("_id")
    .lean();
  if (!enrollment) throw new AppError("Ghi danh của bạn không còn hiệu lực.", "ENROLLMENT_NOT_ACTIVE", 403);

  const now = clock.getNow();
  let attemptDoc;
  let resumed = false;

  const dbSession = await mongoose.startSession();
  try {
    await dbSession.withTransaction(async () => {
      const assessment = await loadAssessmentOrThrow(assessmentId, dbSession);
      if (assessment.status !== "PUBLISHED") {
        throw new AppError("Bài kiểm tra chưa mở hoặc đã đóng.", "ASSESSMENT_NOT_OPEN", 409);
      }

      // Check existing IN_PROGRESS attempt first
      const inProgress = await AssessmentAttempt.findOne({
        assessmentId: assessment._id,
        studentId: studentUser.id,
        status: "IN_PROGRESS",
      }).session(dbSession);

      if (inProgress) {
        if (now < new Date(inProgress.serverExpiresAt)) {
          attemptDoc = inProgress.toObject();
          resumed = true;
          return;
        }
        // Expired IN_PROGRESS -> auto-submit before checking remaining attempts
        await finalizeAttemptInTx(inProgress, assessment, { autoSubmitted: true, now, dbSession });
      }

      if (now < new Date(assessment.openAt) || now >= new Date(assessment.closeAt)) {
        throw new AppError("Hiện ngoài thời gian mở đề kiểm tra.", "ASSESSMENT_NOT_OPEN", 409);
      }

      if (idempotencyKey) {
        const dup = await AssessmentAttempt.findOne({
          assessmentId: assessment._id,
          studentId: studentUser.id,
          startIdempotencyKey: idempotencyKey,
        })
          .session(dbSession)
          .lean();
        if (dup) {
          attemptDoc = dup;
          resumed = true;
          return;
        }
      }

      const existingCount = await AssessmentAttempt.countDocuments({
        assessmentId: assessment._id,
        studentId: studentUser.id,
      }).session(dbSession);
      if (existingCount >= assessment.maxAttempts) {
        throw new AppError("Bạn đã hết lượt làm bài kiểm tra này.", "MAX_ATTEMPTS_REACHED", 409);
      }

      // Query questions WITHOUT correctAnswerKey / explanation
      const questions = await AssessmentQuestion.find({ assessmentId: assessment._id, ...NOT_DELETED })
        .sort({ order: 1 })
        .session(dbSession)
        .lean();
      if (!questions.length) {
        throw new AppError("Đề kiểm tra chưa có câu hỏi.", "ASSESSMENT_NO_QUESTIONS", 409);
      }

      const maxScoreSnapshot = round2(questions.reduce((sum, q) => sum + Number(q.points || 0), 0));
      const expiresMs = Math.min(now.getTime() + assessment.durationMinutes * 60_000, new Date(assessment.closeAt).getTime());
      const serverExpiresAt = new Date(expiresMs);

      const questionSnapshot = questions.map((q) => ({
        questionId: q._id,
        order: q.order,
        questionType: q.questionType,
        prompt: q.prompt,
        options: (q.options || []).map((o) => ({ key: o.key, text: o.text })),
        points: q.points,
        objectiveIds: q.objectiveIds || [],
        targetSkills: q.targetSkills || [],
        gradingMode: q.gradingMode,
      }));

      const [created] = await AssessmentAttempt.create(
        [
          {
            assessmentId: assessment._id,
            classId: cls._id,
            studentId: studentUser.id,
            enrollmentId: enrollment._id,
            attemptNumber: existingCount + 1,
            questionSnapshot,
            answers: [],
            startedAt: now,
            serverExpiresAt,
            status: "IN_PROGRESS",
            maxScoreSnapshot,
            startIdempotencyKey: idempotencyKey || null,
            version: 1,
            isDemo: Boolean(cls.isDemo),
          },
        ],
        { session: dbSession }
      );

      if (!assessment.lockedForEditAt) {
        await Assessment.updateOne(
          { _id: assessment._id, lockedForEditAt: null },
          { $set: { lockedForEditAt: now } },
          { session: dbSession }
        );
      }
      attemptDoc = created.toObject();
    });
  } catch (err) {
    if (err && err.code === 11000) {
      // Concurrent double-start race caught by unique partial index -> return active attempt cleanly
      const active = await AssessmentAttempt.findOne({
        assessmentId: preAssessment._id,
        studentId: studentUser.id,
        status: "IN_PROGRESS",
      }).lean();
      if (active) {
        attemptDoc = active;
        resumed = true;
      } else {
        throw new AppError("Yêu cầu bắt đầu bài làm đang được xử lý, vui lòng thử lại.", "ATTEMPT_CONFLICT", 409);
      }
    } else {
      throw err;
    }
  } finally {
    await dbSession.endSession();
  }

  return {
    attemptId: String(attemptDoc._id),
    assessmentId: String(attemptDoc.assessmentId),
    assessmentTitle: preAssessment.title,
    instructions: preAssessment.instructions || "",
    attemptNumber: attemptDoc.attemptNumber,
    status: attemptDoc.status,
    startedAt: attemptDoc.startedAt,
    serverExpiresAt: attemptDoc.serverExpiresAt,
    serverNow: now,
    remainingSeconds: Math.max(0, Math.ceil((new Date(attemptDoc.serverExpiresAt).getTime() - now.getTime()) / 1000)),
    maxScoreSnapshot: attemptDoc.maxScoreSnapshot,
    resumed,
    questions: (attemptDoc.questionSnapshot || []).map((q) => ({
      questionId: String(q.questionId),
      order: q.order,
      questionType: q.questionType,
      prompt: q.prompt,
      options: q.options || [],
      points: q.points,
    })),
    savedAnswers: (attemptDoc.answers || []).map((a) => ({
      questionId: String(a.questionId),
      selectedKey: a.selectedKey ?? null,
      textAnswer: a.textAnswer || "",
      flaggedForReview: Boolean(a.flaggedForReview),
      savedAt: a.savedAt || null,
    })),
  };
};

const saveAttemptAnswers = async (studentUser, attemptId, body = {}) => {
  await assertPermission("student.learning", studentUser.role);
  assertId(attemptId, "Không tìm thấy lượt làm bài.", "NOT_FOUND");
  if (!Array.isArray(body.answers)) throw validationError("Danh sách câu trả lời không hợp lệ.");

  const now = clock.getNow();
  let responseData;
  let expiredNow = false;

  const dbSession = await mongoose.startSession();
  try {
    await dbSession.withTransaction(async () => {
      const attempt = await AssessmentAttempt.findById(attemptId).session(dbSession);
      if (!attempt) throw attemptNotFound();
      if (String(attempt.studentId) !== String(studentUser.id)) {
        throw FORBIDDEN("Bạn chỉ được lưu câu trả lời cho bài làm của chính mình.");
      }
      if (attempt.status !== "IN_PROGRESS") {
        throw new AppError("Lượt làm bài đã nộp, không thể chỉnh sửa thêm.", "ATTEMPT_ALREADY_SUBMITTED", 409);
      }

      const assessment = await loadAssessmentOrThrow(attempt.assessmentId, dbSession);
      if (now > new Date(attempt.serverExpiresAt) || now > new Date(assessment.closeAt)) {
        await finalizeAttemptInTx(attempt, assessment, { autoSubmitted: true, now, dbSession });
        expiredNow = true;
        return;
      }

      const snapById = new Map((attempt.questionSnapshot || []).map((q) => [String(q.questionId), q]));
      const answerById = new Map((attempt.answers || []).map((a) => [String(a.questionId), a]));

      for (const item of body.answers) {
        if (!item || !item.questionId) continue;
        const qIdStr = String(item.questionId);
        const snap = snapById.get(qIdStr);
        if (!snap) throw validationError("Câu hỏi không thuộc đề kiểm tra này.");

        const prev = answerById.get(qIdStr);
        const nextEntry = {
          questionId: snap.questionId,
          selectedKey:
            snap.questionType === "SHORT_ANSWER"
              ? null
              : item.selectedKey !== undefined
                ? item.selectedKey
                  ? String(item.selectedKey).trim().slice(0, 20)
                  : null
                : prev?.selectedKey ?? null,
          textAnswer:
            snap.questionType === "SHORT_ANSWER"
              ? item.textAnswer !== undefined
                ? String(item.textAnswer || "").slice(0, 10000)
                : prev?.textAnswer || ""
              : "",
          flaggedForReview:
            item.flaggedForReview !== undefined ? Boolean(item.flaggedForReview) : Boolean(prev?.flaggedForReview),
          autoScore: null,
          manualScore: null,
          manualGraded: false,
          teacherComment: "",
          isCorrect: null,
          savedAt: now,
        };
        answerById.set(qIdStr, nextEntry);
      }

      attempt.answers = [...answerById.values()];
      attempt.version = (attempt.version || 0) + 1;
      await attempt.save({ session: dbSession });

      responseData = {
        attemptId: String(attempt._id),
        savedAt: now,
        serverNow: now,
        serverExpiresAt: attempt.serverExpiresAt,
        remainingSeconds: Math.max(0, Math.ceil((new Date(attempt.serverExpiresAt).getTime() - now.getTime()) / 1000)),
        answeredCount: attempt.answers.filter((a) => Boolean(a.selectedKey || (a.textAnswer && a.textAnswer.trim()))).length,
      };
    });
  } finally {
    await dbSession.endSession();
  }

  if (expiredNow) {
    throw new AppError(
      "Đã hết thời gian làm bài. Hệ thống đã tự động nộp các câu trả lời đã lưu hợp lệ.",
      "ATTEMPT_TIME_EXPIRED_AUTO_SUBMITTED",
      409
    );
  }
  return responseData;
};

const submitAttempt = async (studentUser, attemptId, { idempotencyKey = null } = {}) => {
  await assertPermission("student.learning", studentUser.role);
  assertId(attemptId, "Không tìm thấy lượt làm bài.", "NOT_FOUND");
  const now = clock.getNow();

  let resultAttempt;
  let finalizedNow = false;
  let assessmentDoc;

  const dbSession = await mongoose.startSession();
  try {
    await dbSession.withTransaction(async () => {
      const attempt = await AssessmentAttempt.findById(attemptId).session(dbSession);
      if (!attempt) throw attemptNotFound();
      if (String(attempt.studentId) !== String(studentUser.id)) {
        throw FORBIDDEN("Bạn chỉ được nộp bài làm của chính mình.");
      }
      assessmentDoc = await loadAssessmentOrThrow(attempt.assessmentId, dbSession);

      if (attempt.status !== "IN_PROGRESS") {
        // Idempotent submit retry or already auto-submitted
        resultAttempt = attempt.toObject();
        finalizedNow = false;
        return;
      }

      const isLateAuto = now > new Date(attempt.serverExpiresAt) || now > new Date(assessmentDoc.closeAt);
      const outcome = await finalizeAttemptInTx(attempt, assessmentDoc, {
        autoSubmitted: isLateAuto,
        now,
        idempotencyKey,
        dbSession,
      });
      resultAttempt = outcome.attempt;
      finalizedNow = outcome.finalizedNow;
    });
  } finally {
    await dbSession.endSession();
  }

  return {
    attemptId: String(resultAttempt._id),
    status: resultAttempt.status === "GRADED" ? "SUBMITTED" : resultAttempt.status,
    submittedAt: resultAttempt.submittedAt,
    autoSubmitted: Boolean(resultAttempt.autoSubmitted),
    deduplicated: !finalizedNow,
    totalScoreIfPublished: resultAttempt.status === "PUBLISHED" ? resultAttempt.totalScore : null,
    normalizedScore10IfPublished: resultAttempt.status === "PUBLISHED" ? resultAttempt.normalizedScore10 : null,
    maxScoreSnapshot: resultAttempt.maxScoreSnapshot,
  };
};

const getStudentAttemptResult = async (studentUser, attemptId) => {
  await assertPermission("student.learning", studentUser.role);
  assertId(attemptId, "Không tìm thấy lượt làm bài.", "NOT_FOUND");
  const attempt = await AssessmentAttempt.findById(attemptId).lean();
  if (!attempt) throw attemptNotFound();
  if (String(attempt.studentId) !== String(studentUser.id)) {
    throw FORBIDDEN("Bạn chỉ được xem kết quả bài làm của chính mình.");
  }
  const assessment = await loadAssessmentOrThrow(attempt.assessmentId);
  const now = clock.getNow();

  const hasActiveAttempt = Boolean(
    await AssessmentAttempt.exists({
      assessmentId: assessment._id,
      studentId: studentUser.id,
      status: "IN_PROGRESS",
      serverExpiresAt: { $gt: now },
    })
  );

  const scoreVisible = attempt.status === "PUBLISHED";
  const answersVisible = canRevealAnswersToLearner(assessment, attempt, hasActiveAttempt, now);

  let keyMap = new Map();
  if (answersVisible) {
    const qIds = (attempt.questionSnapshot || []).map((q) => q.questionId);
    const qs = await AssessmentQuestion.find({ _id: { $in: qIds } })
      .select("+correctAnswerKey +explanation +sampleAnswerGuide")
      .lean();
    keyMap = new Map(qs.map((q) => [String(q._id), q]));
  }

  const ansMap = new Map((attempt.answers || []).map((a) => [String(a.questionId), a]));
  const breakdown = (attempt.questionSnapshot || []).map((q) => {
    const ans = ansMap.get(String(q.questionId));
    const key = keyMap.get(String(q.questionId));
    return {
      questionId: String(q.questionId),
      order: q.order,
      questionType: q.questionType,
      prompt: q.prompt,
      options: q.options || [],
      points: q.points,
      selectedKey: ans?.selectedKey ?? null,
      textAnswer: ans?.textAnswer || "",
      ...(scoreVisible
        ? {
            earnedPoints: q.gradingMode === "MANUAL" ? ans?.manualScore ?? null : ans?.autoScore ?? 0,
            isCorrect: q.gradingMode === "MANUAL" ? null : ans?.isCorrect ?? false,
            teacherComment: ans?.teacherComment || "",
          }
        : {}),
      ...(answersVisible && key
        ? {
            correctAnswerKey: key.correctAnswerKey ?? null,
            explanation: key.explanation || "",
            sampleAnswerGuide: key.sampleAnswerGuide || "",
          }
        : {}),
    };
  });

  return {
    attemptId: String(attempt._id),
    assessmentId: String(assessment._id),
    assessmentTitle: assessment.title,
    attemptNumber: attempt.attemptNumber,
    status: attempt.status === "GRADED" ? "SUBMITTED" : attempt.status,
    startedAt: attempt.startedAt,
    submittedAt: attempt.submittedAt,
    autoSubmitted: Boolean(attempt.autoSubmitted),
    scoreVisible,
    answersVisible,
    totalScore: scoreVisible ? attempt.totalScore : null,
    maxScoreSnapshot: attempt.maxScoreSnapshot,
    normalizedScore10: scoreVisible ? attempt.normalizedScore10 : null,
    teacherFeedback: scoreVisible ? attempt.teacherFeedback || "" : "",
    publishedAt: scoreVisible ? attempt.publishedAt : null,
    breakdown,
  };
};

// ============================================================================
// PARENT: READ-ONLY MONITORING OF LINKED CHILD'S ASSESSMENTS
// ============================================================================

const listParentChildAssessments = async (parentUser, studentId, query = {}, paging = { page: 1, pageSize: 20, skip: 0 }) => {
  await assertPermission("parent.children", parentUser.role);
  await assertPermission("parent.learning", parentUser.role);
  await assertLinkedChild(parentUser.id, studentId);
  if (query.sessionId) assertId(query.sessionId, "Buổi học không hợp lệ.", "VALIDATION_ERROR");

  const now = clock.getNow();
  const enrollmentFilter = { studentId, enrollmentStatus: { $in: ACTIVE_ENROLLMENT } };
  if (query.classId) {
    assertId(query.classId, "Lớp học không hợp lệ.", "VALIDATION_ERROR");
    enrollmentFilter.classId = query.classId;
  }

  const enrollments = await Enrollment.find(enrollmentFilter).select("classId").lean();
  const classIds = enrollments.map((e) => e.classId);
  if (!classIds.length) {
    return {
      ...paged([], 0, paging),
      summary: { total: 0, completed: 0, notStarted: 0, published: 0 },
    };
  }

  const classes = await Class.find({
    _id: { $in: classIds },
    status: { $in: ["OPEN", "IN_PROGRESS", "COMPLETED"] },
    isDemo: { $ne: true },
    ...NOT_DELETED,
  })
    .select("_id className courseTitle status")
    .lean();
  const classMap = new Map(classes.map((c) => [String(c._id), c]));
  const validClassIds = classes.map((c) => c._id);
  if (!validClassIds.length) {
    return {
      ...paged([], 0, paging),
      summary: { total: 0, completed: 0, notStarted: 0, published: 0 },
    };
  }

  const allAssessments = await Assessment.find({
    classId: { $in: validClassIds },
    ...(query.sessionId && { sessionId: query.sessionId }),
    status: { $in: ["PUBLISHED", "CLOSED", "ARCHIVED"] },
    isDemo: { $ne: true },
    ...NOT_DELETED,
  })
    .sort({ openAt: -1 })
    .lean();

  const ids = allAssessments.map((a) => a._id);
  const attempts = ids.length
    ? await AssessmentAttempt.find({ assessmentId: { $in: ids }, studentId, isDemo: { $ne: true } })
        .select("assessmentId status attemptNumber totalScore maxScoreSnapshot normalizedScore10 teacherFeedback publishedAt serverExpiresAt")
        .sort({ attemptNumber: 1 }).lean()
    : [];
  const attemptsByAssessment = new Map();
  for (const att of attempts) {
    const key = String(att.assessmentId);
    const list = attemptsByAssessment.get(key) || [];
    list.push(att);
    attemptsByAssessment.set(key, list);
  }

  const maps = await loadUnitAndSessionMaps(allAssessments);
  const items = allAssessments.map((a) => {
    const childAttempts = attemptsByAssessment.get(String(a._id)) || [];
    const displayState = computeAttemptDisplayState(a, childAttempts, { viewerRole: "PARENT", now });
    const official = pickOfficialPublishedAttempt(a, childAttempts);
    return {
      assessment: presentAssessment(a, { ...maps, classMap }),
      displayState,
      attemptsCount: childAttempts.length,
      officialResult: official
        ? {
            attemptId: String(official._id),
            attemptNumber: official.attemptNumber,
            score: official.totalScore,
            maxScore: official.maxScoreSnapshot,
            normalizedScore10: official.normalizedScore10,
            teacherFeedback: official.teacherFeedback || "",
            publishedAt: official.publishedAt,
          }
        : null,
    };
  });

  const summary = {
    total: items.length,
    completed: items.filter((i) => i.attemptsCount > 0 && i.displayState.code !== "IN_PROGRESS").length,
    notStarted: items.filter((i) => i.attemptsCount === 0).length,
    published: items.filter((i) => i.officialResult !== null).length,
  };

  const total = items.length;
  const pageItems = items.slice(paging.skip, paging.skip + paging.pageSize);
  return { ...paged(pageItems, total, paging), summary };
};

const sendScheduledAssessmentOpenings = async (now = clock.getNow()) => {
  const exams = await Assessment.find({ status: "PUBLISHED", isDemo: { $ne: true }, ...NOT_DELETED,
    publishedAt: { $type: "date" }, openAt: { $gt: new Date(+now - 86_400_000), $lte: now }, closeAt: { $gt: now },
    $expr: { $gt: ["$openAt", "$publishedAt"] },
  }).select("classId title openAt").lean();
  if (!exams.length) return { checked: 0 };
  const classes = await Class.find({ _id: { $in: exams.map(({ classId }) => classId) },
    status: { $in: ACTIVE_CLASS_STATUSES }, isDemo: { $ne: true }, ...NOT_DELETED }).select("className").lean();
  const classById = new Map(classes.map((cls) => [String(cls._id), cls]));
  const enrollments = await Enrollment.find({ classId: { $in: classes.map(({ _id }) => _id) }, enrollmentStatus: "CONFIRMED" })
    .select("classId studentId").lean();
  const learners = new Map();
  for (const { classId, studentId } of enrollments) {
    const key = String(classId);
    if (!learners.has(key)) learners.set(key, []);
    learners.get(key).push(studentId);
  }
  for (const exam of exams) {
    const key = String(exam.classId);
    const cls = classById.get(key);
    if (!cls) continue;
    for (const studentId of learners.get(key) || []) {
      await notifyStudentAndParents({ studentId, type: "ASSESSMENT_OPENED",
        title: `Bài kiểm tra đã mở: ${exam.title}`,
        content: `Bài kiểm tra của lớp ${cls.className} đã đến giờ làm bài.`,
        eventId: `${exam._id}:${+exam.openAt}`, targetId: exam._id, classId: cls._id });
    }
  }
  return { checked: exams.length };
};

// AUTO-SUBMIT SWEEP (CALLED BY 1-MINUTE CRON JOB WITH JOBLOCK)

const autoSubmitExpiredAttempts = async (now = clock.getNow()) => {
  const expired = await AssessmentAttempt.find({
    status: "IN_PROGRESS",
    serverExpiresAt: { $lte: now },
  })
    .select("_id assessmentId")
    .sort({ serverExpiresAt: 1 })
    .limit(100)
    .lean();

  let submittedCount = 0;
  let errorCount = 0;

  for (const item of expired) {
    const dbSession = await mongoose.startSession();
    try {
      await dbSession.withTransaction(async () => {
        const attempt = await AssessmentAttempt.findOne({
          _id: item._id,
          status: "IN_PROGRESS",
          serverExpiresAt: { $lte: now },
        }).session(dbSession);
        if (!attempt) return;
        const assessment = await Assessment.findById(attempt.assessmentId).session(dbSession);
        if (!assessment) return;
        const outcome = await finalizeAttemptInTx(attempt, assessment, {
          autoSubmitted: true,
          now,
          dbSession,
        });
        if (outcome.finalizedNow) submittedCount += 1;
      });
    } catch (err) {
      errorCount += 1;
      console.error(`[assessmentAutoSubmit] Failed attempt ${item._id}:`, err.message);
    } finally {
      await dbSession.endSession();
    }
  }

  return { checked: expired.length, submittedCount, errorCount };
};

// ============================================================================
// GRADEBOOK FOUNDATION HELPER (FOR PROMPT 09)
// ============================================================================

const getPublishedAssessmentScores = async (classId, { studentId = null } = {}) => {
  assertId(classId, "Không tìm thấy lớp học.", "CLASS_NOT_FOUND");
  const cls = await Class.findOne({ _id: classId, ...NOT_DELETED }).select("_id isDemo").lean();
  if (!cls || cls.isDemo) return [];

  // Includes ARCHIVED assessments so archiving never loses historical published grades
  const assessments = await Assessment.find({
    classId: cls._id,
    status: { $in: ["PUBLISHED", "CLOSED", "ARCHIVED"] },
    isDemo: { $ne: true },
    ...NOT_DELETED,
  })
    .select("_id title scoringMethod objectiveIds targetSkills")
    .lean();
  if (!assessments.length) return [];

  const assessmentById = new Map(assessments.map((a) => [String(a._id), a]));
  const attemptFilter = {
    classId: cls._id,
    assessmentId: { $in: assessments.map((a) => a._id) },
    status: "PUBLISHED",
    totalScore: { $ne: null },
    isDemo: { $ne: true },
  };
  if (studentId) attemptFilter.studentId = studentId;

  const publishedAttempts = await AssessmentAttempt.find(attemptFilter)
    .select("assessmentId classId studentId enrollmentId attemptNumber status totalScore maxScoreSnapshot normalizedScore10 publishedAt")
    .lean();

  // Group by (assessmentId, studentId) and select strictly ONE official score per student per assessment
  const grouped = new Map();
  for (const att of publishedAttempts) {
    const key = `${att.assessmentId}:${att.studentId}`;
    const list = grouped.get(key) || [];
    list.push(att);
    grouped.set(key, list);
  }

  const results = [];
  for (const [, list] of grouped.entries()) {
    const assessment = assessmentById.get(String(list[0].assessmentId));
    if (!assessment) continue;
    const official = pickOfficialPublishedAttempt(assessment, list);
    if (!official) continue;
    results.push({
      classId: String(official.classId),
      studentId: String(official.studentId),
      enrollmentId: String(official.enrollmentId),
      assessmentId: String(official.assessmentId),
      assessmentTitle: assessment.title || "",
      attemptId: String(official._id),
      attemptNumber: official.attemptNumber,
      score: official.totalScore,
      maxScore: official.maxScoreSnapshot,
      normalizedScore10: official.normalizedScore10 ?? normalizeScore10(official.totalScore, official.maxScoreSnapshot),
      published: true,
      publishedAt: official.publishedAt,
      objectiveIds: (assessment.objectiveIds || []).map(String),
      targetSkills: (assessment.targetSkills || []).map((sk) => ({ skillId: String(sk.skillId), name: sk.name })),
    });
  }

  return results;
};

const VIOLATION_TYPES = ["TAB_SWITCH", "WINDOW_HIDDEN", "FULLSCREEN_EXIT", "PAGE_LEAVE"];
const MAX_VIOLATIONS_PER_ATTEMPT = 50;
const VIOLATION_DEDUPE_MS = 5000;

const recordAttemptViolation = async (studentUser, attemptId, body = {}) => {
  assertId(attemptId, "Không tìm thấy lượt làm bài.", "NOT_FOUND");
  const type = String(body.type || "").trim().toUpperCase();
  if (!VIOLATION_TYPES.includes(type)) {
    throw validationError("Loại cảnh báo không hợp lệ.");
  }
  const now = clock.getNow();
  const isFullscreenExit = type === "FULLSCREEN_EXIT";
  const dedupeTypes = isFullscreenExit ? ["FULLSCREEN_EXIT"] : ["TAB_SWITCH", "WINDOW_HIDDEN", "PAGE_LEAVE"];
  const attempt = await AssessmentAttempt.findById(attemptId);
  if (!attempt) throw attemptNotFound();
  if (String(attempt.studentId) !== String(studentUser.id)) {
    throw FORBIDDEN("Bạn không có quyền thao tác lượt làm bài này.");
  }
  if (attempt.status !== "IN_PROGRESS") {
    return {
      attemptId: String(attempt._id),
      recorded: false,
      tabSwitchCount: attempt.tabSwitchCount || 0,
      fullscreenExitCount: attempt.fullscreenExitCount || 0,
    };
  }
  const dedupeAfter = new Date(now.getTime() - VIOLATION_DEDUPE_MS);
  const updated = await AssessmentAttempt.findOneAndUpdate(
    {
      _id: attempt._id,
      studentId: studentUser.id,
      status: "IN_PROGRESS",
      $nor: [{ violations: { $elemMatch: { type: { $in: dedupeTypes }, occurredAt: { $gte: dedupeAfter } } } }],
    },
    {
      $inc: isFullscreenExit ? { fullscreenExitCount: 1 } : { tabSwitchCount: 1 },
      $push: { violations: { $each: [{ type, occurredAt: now }], $slice: -MAX_VIOLATIONS_PER_ATTEMPT } },
    },
    { returnDocument: "after" }
  );
  if (!updated) {
    const latest = await AssessmentAttempt.findById(attempt._id).select("studentId status tabSwitchCount fullscreenExitCount violations").lean();
    const recentSameType = (latest?.violations || []).some((violation) =>
      dedupeTypes.includes(violation.type) && new Date(violation.occurredAt).getTime() >= dedupeAfter.getTime()
    );
    return {
      attemptId: String(attempt._id),
      recorded: false,
      ...(recentSameType ? { deduped: true } : {}),
      tabSwitchCount: latest?.tabSwitchCount || 0,
      fullscreenExitCount: latest?.fullscreenExitCount || 0,
    };
  }
  return {
    attemptId: String(updated._id),
    recorded: true,
    tabSwitchCount: updated.tabSwitchCount || 0,
    fullscreenExitCount: updated.fullscreenExitCount || 0,
  };
};

const autoPublishClosedAssessments = async (now = clock.getNow()) => {
  const candidates = await Assessment.find({
    status: { $in: ["PUBLISHED", "CLOSED"] },
    closeAt: { $lte: now },
    ...NOT_DELETED,
  })
    .limit(50)
    .lean();

  let closedCount = 0;
  let publishedAttempts = 0;

  for (const exam of candidates) {
    if (exam.status === "PUBLISHED") {
      const closed = await Assessment.findOneAndUpdate(
        { _id: exam._id, status: "PUBLISHED", closeAt: { $lte: now }, ...NOT_DELETED },
        { $set: { status: "CLOSED", closedAt: exam.closedAt || now } },
        { returnDocument: "after" }
      );
      if (closed) closedCount += 1;
    }

    const activeInProgress = await AssessmentAttempt.exists({
      assessmentId: exam._id,
      status: "IN_PROGRESS",
      serverExpiresAt: { $gt: now },
    });
    if (activeInProgress) continue;

    const eligibleAttempts = await AssessmentAttempt.find({
      assessmentId: exam._id,
      status: { $in: ["SUBMITTED", "AUTO_SUBMITTED", "GRADED"] },
      totalScore: { $ne: null },
    })
      .select("_id classId studentId totalScore maxScoreSnapshot normalizedScore10 teacherFeedback")
      .limit(200)
      .lean();

    for (const att of eligibleAttempts) {
      const updated = await AssessmentAttempt.findOneAndUpdate(
        { _id: att._id, status: { $in: ["SUBMITTED", "AUTO_SUBMITTED", "GRADED"] }, totalScore: { $ne: null } },
        { $set: { status: "PUBLISHED", publishedAt: now } },
        { returnDocument: "after" }
      );
      if (!updated) continue;
      publishedAttempts += 1;
      await GradeHistory.create({
        classId: att.classId,
        studentId: att.studentId,
        entityType: "ASSESSMENT_ATTEMPT",
        entityId: att._id,
        action: "INITIAL_PUBLISH",
        actorId: exam.teacherId,
        actorRole: "TEACHER",
        previousValue: { totalScore: null, normalizedScore10: null },
        newValue: {
          totalScore: att.totalScore,
          maxScoreSnapshot: att.maxScoreSnapshot,
          normalizedScore10: att.normalizedScore10,
        },
        reason: "Tự động công bố điểm khi bài kiểm tra kết thúc",
      });
    }

    const remainingUnpublished = await AssessmentAttempt.exists({
      assessmentId: exam._id,
      status: { $in: ["IN_PROGRESS", "SUBMITTED", "AUTO_SUBMITTED", "PENDING_MANUAL_GRADE", "GRADED"] },
    });
    if (!remainingUnpublished && !exam.resultsPublishedAt) {
      await Assessment.updateOne(
        { _id: exam._id, resultsPublishedAt: null },
        { $set: { resultsPublishedAt: now } }
      );
    }
  }

  return { checked: candidates.length, closedCount, publishedAttempts };
};

module.exports = {
  pickOfficialPublishedAttempt,
  sendScheduledAssessmentOpenings,
  createAssessment,
  updateAssessment,
  setQuestionScoring,
  deleteAssessment,
  addQuestion,
  updateQuestion,
  deleteQuestion,
  reorderQuestions,
  transitionAssessmentStatus,
  listClassAssessmentsForStaff,
  getAssessmentDetailForStaff,
  getAssessmentAttemptsRoster,
  gradeAttempt,
  bulkPublishResults,
  getAssessmentGradeHistory,
  listStudentAssessments,
  getStudentAssessmentDetail,
  startOrResumeAttempt,
  saveAttemptAnswers,
  submitAttempt,
  recordAttemptViolation,
  getStudentAttemptResult,
  listParentChildAssessments,
  autoSubmitExpiredAttempts,
  autoPublishClosedAssessments,
  getPublishedAssessmentScores,
};
