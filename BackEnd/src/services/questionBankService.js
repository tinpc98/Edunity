const mongoose = require("mongoose");
const {
  TeacherQuestion,
  Assessment,
  AssessmentQuestion,
  Class,
  Course,
  Subject,
  TeacherSubjectAuthorization,
} = require("../models");
const { GRADE_LEVELS } = require("../models/constants");
const { AppError, FORBIDDEN } = require("../utils/errors");
const { assertId, validationError } = require("../utils/http");
const { getVerifiedTeacher } = require("./teacherClassService");
const { syncAssessmentQuestionTotals } = require("../utils/assessmentScoring");

const NOT_DELETED = { isDeleted: { $ne: true } };
const isValidId = (id) => mongoose.Types.ObjectId.isValid(String(id || ""));

const ensureVerifiedTeacher = (teacherId) => getVerifiedTeacher(teacherId);

const escapeRegex = (s) => String(s || "").replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

const normalizeGradeLevelInput = (val) => {
  if (val === undefined) return undefined;
  if (val === null || val === "") return null;
  const str = String(val).trim();
  if (!GRADE_LEVELS.includes(str)) {
    throw validationError("Khối lớp không hợp lệ.");
  }
  return str;
};

/**
 * Resolves the teacher's allowed (gradeLevel, subjectId) scope from:
 * 1. Approved TeacherSubjectAuthorization records
 * 2. Verified teachingProfile (gradeLevels x subjects) excluding SUSPENDED authorizations
 * 3. Teacher's own classes (cls.gradeLevel || course.gradeLevel, subjectId) excluding SUSPENDED authorizations
 */
const resolveTeacherTeachingScope = async (teacherId) => {
  const teacher = await ensureVerifiedTeacher(teacherId);
  const [auths, classes] = await Promise.all([
    TeacherSubjectAuthorization.find({ teacherId }).select("subjectId gradeLevel status").lean(),
    Class.find({ teacherId, isDemo: { $ne: true }, ...NOT_DELETED })
      .select("gradeLevel subjectId courseId")
      .lean(),
  ]);

  const suspendedPairs = new Set();
  const pairSet = new Set();
  const allowedGradeSet = new Set();
  const allowedSubjectSet = new Set();

  for (const a of auths) {
    if (!a.subjectId) continue;
    const sid = String(a.subjectId);
    const gl = a.gradeLevel || null;
    if (a.status === "SUSPENDED") {
      suspendedPairs.add(`${gl || ""}::${sid}`);
    } else if (a.status === "APPROVED") {
      if (gl && GRADE_LEVELS.includes(gl)) {
        pairSet.add(`${gl}::${sid}`);
        allowedGradeSet.add(gl);
        allowedSubjectSet.add(sid);
      } else {
        allowedSubjectSet.add(sid);
      }
    }
  }

  // Fallback from verified teachingProfile
  const tp = teacher.teacherProfile?.teachingProfile;
  const profileGrades = Array.isArray(tp?.gradeLevels)
    ? tp.gradeLevels.filter((g) => GRADE_LEVELS.includes(g))
    : [];
  const profileSubjectEntries = Array.isArray(tp?.subjects)
    ? tp.subjects.map((s) => String(s || "").trim()).filter(Boolean)
    : [];

  if (profileGrades.length > 0 && profileSubjectEntries.length > 0) {
    const idEntries = profileSubjectEntries.filter(isValidId);
    const nameRegexes = profileSubjectEntries
      .filter((s) => !isValidId(s))
      .map((s) => new RegExp(`^${escapeRegex(s)}$`, "i"));
    const orClauses = [];
    if (idEntries.length) orClauses.push({ _id: { $in: idEntries } });
    if (nameRegexes.length) orClauses.push({ name: { $in: nameRegexes } });
    if (orClauses.length) {
      const matchedSubjects = await Subject.find({
        $or: orClauses,
        status: "ACTIVE",
        ...NOT_DELETED,
      })
        .select("_id")
        .lean();
      for (const sub of matchedSubjects) {
        const sid = String(sub._id);
        for (const gl of profileGrades) {
          if (suspendedPairs.has(`${gl}::${sid}`) || suspendedPairs.has(`::${sid}`)) continue;
          pairSet.add(`${gl}::${sid}`);
          allowedGradeSet.add(gl);
          allowedSubjectSet.add(sid);
        }
      }
    }
  } else {
    for (const gl of profileGrades) {
      allowedGradeSet.add(gl);
    }
  }

  // Also include grades/subjects from the teacher's own classes
  const missingGradeCourseIds = [
    ...new Set(classes.filter((c) => !c.gradeLevel && c.courseId).map((c) => String(c.courseId))),
  ];
  const courseMap = new Map();
  if (missingGradeCourseIds.length > 0) {
    const courses = await Course.find({ _id: { $in: missingGradeCourseIds } })
      .select("gradeLevel subjectId")
      .lean();
    for (const c of courses) courseMap.set(String(c._id), c);
  }
  for (const cls of classes) {
    const course = cls.courseId ? courseMap.get(String(cls.courseId)) : null;
    const gl = cls.gradeLevel || course?.gradeLevel || null;
    const sid = cls.subjectId ? String(cls.subjectId) : course?.subjectId ? String(course.subjectId) : null;
    if (gl && GRADE_LEVELS.includes(gl) && sid) {
      if (suspendedPairs.has(`${gl}::${sid}`) || suspendedPairs.has(`::${sid}`)) continue;
      pairSet.add(`${gl}::${sid}`);
      allowedGradeSet.add(gl);
      allowedSubjectSet.add(sid);
    }
  }

  const subjectDocs =
    allowedSubjectSet.size > 0
      ? await Subject.find({ _id: { $in: [...allowedSubjectSet] }, ...NOT_DELETED })
          .select("name categoryId categoryName")
          .sort({ name: 1 })
          .lean()
      : [];

  const gradeLevels = [...allowedGradeSet].sort(
    (a, b) => GRADE_LEVELS.indexOf(a) - GRADE_LEVELS.indexOf(b)
  );
  const pairs = [...pairSet].map((key) => {
    const [gradeLevel, subjectId] = key.split("::");
    return { gradeLevel, subjectId };
  });

  return {
    teacher,
    gradeLevels,
    subjects: subjectDocs.map((s) => ({
      id: String(s._id),
      name: s.name,
      categoryId: s.categoryId ? String(s.categoryId) : null,
      categoryName: s.categoryName || null,
    })),
    pairs,
    pairSet,
    allowedGradeSet,
    allowedSubjectSet,
    hasScope: pairSet.size > 0 || allowedGradeSet.size > 0 || allowedSubjectSet.size > 0,
  };
};

const assertTeacherAllowedClassification = async (
  scope,
  { gradeLevel, subjectId },
  { requireBoth = false } = {}
) => {
  if (requireBoth && (!gradeLevel || !subjectId)) {
    throw validationError("Vui lòng chọn đầy đủ khối lớp và môn học cho câu hỏi.");
  }

  if (gradeLevel !== null && gradeLevel !== undefined) {
    if (!GRADE_LEVELS.includes(gradeLevel)) {
      throw validationError("Khối lớp không hợp lệ.");
    }
    if (scope.hasScope && scope.allowedGradeSet.size > 0 && !scope.allowedGradeSet.has(gradeLevel)) {
      throw FORBIDDEN("Bạn không có quyền giảng dạy khối lớp này.");
    }
  }

  let subjectDoc = null;
  if (subjectId !== null && subjectId !== undefined) {
    if (!isValidId(subjectId)) {
      throw validationError("Môn học không hợp lệ.");
    }
    subjectDoc = await Subject.findOne({ _id: subjectId, ...NOT_DELETED }).select("name status").lean();
    if (!subjectDoc) {
      throw validationError("Không tìm thấy môn học đã chọn.");
    }
    if (scope.hasScope && scope.allowedSubjectSet.size > 0 && !scope.allowedSubjectSet.has(String(subjectId))) {
      throw FORBIDDEN("Bạn không có quyền giảng dạy môn học này.");
    }
  }

  if (gradeLevel && subjectId && scope.pairSet.size > 0) {
    if (!scope.pairSet.has(`${gradeLevel}::${String(subjectId)}`)) {
      throw FORBIDDEN("Bạn không có quyền giảng dạy môn học này ở khối lớp đã chọn.");
    }
  }

  return { subjectDoc };
};

const resolveClassClassification = async (cls) => {
  if (!cls) return { gradeLevel: null, subjectId: null, subjectName: null };
  let gradeLevel = cls.gradeLevel || null;
  let subjectId = cls.subjectId ? String(cls.subjectId) : null;
  if ((!gradeLevel || !subjectId) && cls.courseId) {
    const course = await Course.findById(cls.courseId).select("gradeLevel subjectId").lean();
    if (course) {
      gradeLevel = gradeLevel || course.gradeLevel || null;
      subjectId = subjectId || (course.subjectId ? String(course.subjectId) : null);
    }
  }
  let subjectName = null;
  if (subjectId && isValidId(subjectId)) {
    const sub = await Subject.findById(subjectId).select("name").lean();
    subjectName = sub?.name || null;
  }
  return { gradeLevel, subjectId, subjectName };
};

const normalizeQuestionPayload = (body = {}, existing = null) => {
  const questionType = body.questionType ?? existing?.questionType ?? "SINGLE_CHOICE";
  if (!TeacherQuestion.QUESTION_TYPES.includes(questionType)) {
    throw validationError("Loại câu hỏi không hợp lệ.");
  }
  const difficulty = body.difficulty ?? existing?.difficulty ?? "MEDIUM";
  if (!TeacherQuestion.DIFFICULTIES.includes(difficulty)) {
    throw validationError("Mức độ khó phải là EASY, MEDIUM hoặc HARD.");
  }
  const prompt = String(body.prompt ?? existing?.prompt ?? "").trim();
  if (!prompt) throw validationError("Nội dung câu hỏi là bắt buộc.");

  const suggestedPoints =
    body.suggestedPoints !== undefined ? Number(body.suggestedPoints) : (existing?.suggestedPoints ?? 1);
  if (!Number.isFinite(suggestedPoints) || suggestedPoints < 0.25 || suggestedPoints > 10) {
    throw validationError("Điểm gợi ý phải từ 0.25 đến 10.");
  }

  let options = [];
  let correctAnswerKey =
    body.correctAnswerKey !== undefined ? body.correctAnswerKey : existing?.correctAnswerKey ?? null;

  if (questionType === "TRUE_FALSE") {
    options = [
      { key: "TRUE", text: "Đúng" },
      { key: "FALSE", text: "Sai" },
    ];
    correctAnswerKey = String(correctAnswerKey || "TRUE").trim().toUpperCase();
    if (!["TRUE", "FALSE"].includes(correctAnswerKey)) {
      throw validationError("Đáp án câu Đúng/Sai phải là Đúng hoặc Sai.");
    }
  } else if (questionType === "SINGLE_CHOICE") {
    const rawOpts = Array.isArray(body.options) ? body.options : existing?.options || [];
    options = rawOpts
      .map((o, idx) => ({
        key: String(o?.key || String.fromCharCode(65 + idx)).trim().toUpperCase(),
        text: String(o?.text || "").trim(),
      }))
      .filter((o) => o.text.length > 0);
    if (options.length < 2) throw validationError("Câu trắc nghiệm phải có ít nhất 2 phương án trả lời.");
    correctAnswerKey = String(correctAnswerKey || "").trim().toUpperCase();
    if (!options.some((o) => o.key === correctAnswerKey)) {
      throw validationError("Vui lòng chọn đáp án đúng hợp lệ.");
    }
  } else {
    options = [];
    correctAnswerKey = null;
  }

  const normalizedGrade =
    body.gradeLevel !== undefined ? normalizeGradeLevelInput(body.gradeLevel) : (existing?.gradeLevel ?? null);

  let normalizedSubject = existing?.subjectId ?? null;
  if (body.subjectId !== undefined) {
    if (body.subjectId === null || body.subjectId === "") {
      normalizedSubject = null;
    } else if (isValidId(body.subjectId)) {
      normalizedSubject = body.subjectId;
    } else {
      throw validationError("Môn học không hợp lệ.");
    }
  }

  return {
    questionType,
    difficulty,
    prompt,
    options,
    correctAnswerKey,
    sampleAnswerGuide: String(body.sampleAnswerGuide ?? existing?.sampleAnswerGuide ?? "").trim().slice(0, 3000),
    explanation: String(body.explanation ?? existing?.explanation ?? "").trim().slice(0, 3000),
    suggestedPoints: Math.round(suggestedPoints * 100) / 100,
    gradeLevel: normalizedGrade,
    subjectId: normalizedSubject,
    courseId:
      body.courseId !== undefined
        ? isValidId(body.courseId)
          ? body.courseId
          : null
        : (existing?.courseId ?? null),
  };
};

const presentBankQuestion = (q, subjectMap = new Map()) => {
  const sid = q.subjectId ? String(q.subjectId) : null;
  return {
    id: String(q._id),
    teacherId: String(q.teacherId),
    gradeLevel: q.gradeLevel || null,
    subjectId: sid,
    subjectName: sid ? (subjectMap.get(sid) || null) : null,
    courseId: q.courseId ? String(q.courseId) : null,
    questionType: q.questionType,
    difficulty: q.difficulty || "MEDIUM",
    prompt: q.prompt,
    options: (q.options || []).map((o) => ({ key: o.key, text: o.text })),
    correctAnswerKey: q.correctAnswerKey ?? null,
    sampleAnswerGuide: q.sampleAnswerGuide || "",
    explanation: q.explanation || "",
    suggestedPoints: q.suggestedPoints,
    archivedAt: q.archivedAt || null,
    createdAt: q.createdAt,
    updatedAt: q.updatedAt,
  };
};

const loadSubjectNameMap = async (questions = []) => {
  const ids = [...new Set(questions.map((q) => (q.subjectId ? String(q.subjectId) : null)).filter(Boolean))];
  if (!ids.length) return new Map();
  const docs = await Subject.find({ _id: { $in: ids } }).select("name").lean();
  return new Map(docs.map((s) => [String(s._id), s.name]));
};

const getBankSummary = async (teacherId, query = {}) => {
  const scope = await resolveTeacherTeachingScope(teacherId);
  const match = {
    teacherId: new mongoose.Types.ObjectId(String(teacherId)),
    isDeleted: { $ne: true },
  };
  if (query.archived === "true") {
    match.archivedAt = { $ne: null };
  } else if (query.archived !== "all") {
    match.archivedAt = null;
  }

  const grouped = await TeacherQuestion.aggregate([
    { $match: match },
    {
      $group: {
        _id: {
          gradeLevel: { $ifNull: ["$gradeLevel", null] },
          subjectId: { $ifNull: ["$subjectId", null] },
        },
        count: { $sum: 1 },
      },
    },
  ]);

  let unclassifiedCount = 0;
  let totalCount = 0;
  const countByGrade = new Map();
  const extraSubjectIds = new Set();

  for (const row of grouped) {
    const gl = row._id.gradeLevel || null;
    const sid = row._id.subjectId ? String(row._id.subjectId) : null;
    const c = Number(row.count || 0);
    totalCount += c;
    if (!gl || !sid) {
      unclassifiedCount += c;
    } else {
      countByGrade.set(gl, (countByGrade.get(gl) || 0) + c);
      if (!scope.allowedSubjectSet.has(sid)) extraSubjectIds.add(sid);
    }
  }

  const allGradeSet = new Set([...scope.gradeLevels, ...countByGrade.keys()]);
  const orderedGrades = [...allGradeSet].sort(
    (a, b) => GRADE_LEVELS.indexOf(a) - GRADE_LEVELS.indexOf(b)
  );

  const extraSubjects =
    extraSubjectIds.size > 0
      ? await Subject.find({ _id: { $in: [...extraSubjectIds] } })
          .select("name categoryId categoryName")
          .lean()
      : [];

  const subjectById = new Map();
  for (const s of scope.subjects) subjectById.set(s.id, s);
  for (const s of extraSubjects) {
    const id = String(s._id);
    if (!subjectById.has(id)) {
      subjectById.set(id, {
        id,
        name: s.name,
        categoryId: s.categoryId ? String(s.categoryId) : null,
        categoryName: s.categoryName || null,
      });
    }
  }

  const gradeFolders = orderedGrades.map((gradeLevel) => ({
    gradeLevel,
    count: countByGrade.get(gradeLevel) || 0,
    authorized: !scope.hasScope || scope.allowedGradeSet.has(gradeLevel),
  }));

  return {
    totalCount,
    unclassifiedCount,
    gradeFolders,
    subjects: [...subjectById.values()].sort((a, b) => a.name.localeCompare(b.name, "vi")),
    allowedPairs: scope.pairs,
    authorizedGradeLevels: scope.gradeLevels,
  };
};

const listQuestions = async (teacherId, query = {}, paging = { page: 1, pageSize: 20, skip: 0 }) => {
  await ensureVerifiedTeacher(teacherId);
  const filter = { teacherId, ...NOT_DELETED };
  let lockedScope = null;

  // Context-locked mode for Assessment / Class question picker
  if (query.assessmentId || query.classId) {
    let cls = null;
    if (query.assessmentId) {
      assertId(query.assessmentId, "Không tìm thấy bài kiểm tra.");
      const assessment = await Assessment.findOne({ _id: query.assessmentId, ...NOT_DELETED }).lean();
      if (!assessment) throw new AppError("Không tìm thấy bài kiểm tra.", "NOT_FOUND", 404);
      if (String(assessment.teacherId) !== String(teacherId)) {
        throw FORBIDDEN("Bạn không có quyền truy cập bài kiểm tra này.");
      }
      cls = await Class.findOne({ _id: assessment.classId, ...NOT_DELETED }).lean();
    } else {
      assertId(query.classId, "Không tìm thấy lớp học.");
      cls = await Class.findOne({ _id: query.classId, ...NOT_DELETED }).lean();
    }
    if (!cls || String(cls.teacherId) !== String(teacherId)) {
      throw FORBIDDEN("Bạn không có quyền trên lớp học này.");
    }

    const classification = await resolveClassClassification(cls);
    lockedScope = classification;

    if (!classification.gradeLevel || !classification.subjectId) {
      return {
        items: [],
        total: 0,
        page: paging.page,
        pageSize: paging.pageSize,
        lockedScope,
      };
    }

    // Force exact gradeLevel + subjectId + active (never unclassified, never client override)
    filter.archivedAt = null;
    filter.gradeLevel = classification.gradeLevel;
    filter.subjectId = new mongoose.Types.ObjectId(classification.subjectId);
  } else {
    if (query.archived === "true") {
      filter.archivedAt = { $ne: null };
    } else if (query.archived !== "all") {
      filter.archivedAt = null;
    }

    if (query.gradeLevel === "UNCLASSIFIED") {
      filter.$or = [
        { gradeLevel: null },
        { gradeLevel: { $exists: false } },
        { subjectId: null },
        { subjectId: { $exists: false } },
      ];
    } else if (query.gradeLevel) {
      if (!GRADE_LEVELS.includes(String(query.gradeLevel))) {
        throw validationError("Khối lớp lọc không hợp lệ.");
      }
      filter.gradeLevel = String(query.gradeLevel);
      if (!query.subjectId) {
        filter.subjectId = { $ne: null };
      }
    }

    if (query.subjectId && isValidId(query.subjectId) && query.gradeLevel !== "UNCLASSIFIED") {
      filter.subjectId = new mongoose.Types.ObjectId(String(query.subjectId));
    }
    if (query.courseId && isValidId(query.courseId)) {
      filter.courseId = new mongoose.Types.ObjectId(String(query.courseId));
    }
  }

  if (query.difficulty && TeacherQuestion.DIFFICULTIES.includes(query.difficulty)) {
    filter.difficulty = query.difficulty;
  }
  if (query.questionType && TeacherQuestion.QUESTION_TYPES.includes(query.questionType)) {
    filter.questionType = query.questionType;
  }
  if (query.search && String(query.search).trim()) {
    const escaped = escapeRegex(String(query.search).trim());
    filter.prompt = { $regex: escaped, $options: "i" };
  }

  if (query.assessmentId) {
    const existingBankQuestions = await AssessmentQuestion.find({
      assessmentId: query.assessmentId,
      sourceBankQuestionId: { $ne: null },
      ...NOT_DELETED,
    }).select("sourceBankQuestionId").lean();
    const existingIds = existingBankQuestions.map((question) => question.sourceBankQuestionId);
    if (existingIds.length) filter._id = { $nin: existingIds };
  }

  const [items, total] = await Promise.all([
    TeacherQuestion.find(filter).sort({ updatedAt: -1 }).skip(paging.skip).limit(paging.pageSize).lean(),
    TeacherQuestion.countDocuments(filter),
  ]);

  const subjectMap = await loadSubjectNameMap(items);

  return {
    items: items.map((q) => presentBankQuestion(q, subjectMap)),
    total,
    page: paging.page,
    pageSize: paging.pageSize,
    ...(lockedScope ? { lockedScope } : {}),
  };
};

const createQuestion = async (teacherId, body = {}) => {
  const scope = await resolveTeacherTeachingScope(teacherId);

  let effectiveBody = { ...body };
  if (body.assessmentId) {
    assertId(body.assessmentId, "Không tìm thấy bài kiểm tra.");
    const assessment = await Assessment.findOne({ _id: body.assessmentId, ...NOT_DELETED }).lean();
    if (!assessment) throw new AppError("Không tìm thấy bài kiểm tra.", "NOT_FOUND", 404);
    if (String(assessment.teacherId) !== String(teacherId)) {
      throw FORBIDDEN("Bạn không có quyền trên bài kiểm tra này.");
    }
    const cls = await Class.findOne({ _id: assessment.classId, ...NOT_DELETED }).lean();
    if (!cls || String(cls.teacherId) !== String(teacherId)) {
      throw FORBIDDEN("Bạn không có quyền trên lớp học này.");
    }
    const classification = await resolveClassClassification(cls);
    if (!classification.gradeLevel || !classification.subjectId) {
      throw validationError("Lớp học chưa có đầy đủ khối lớp và môn học để lưu vào ngân hàng câu hỏi.");
    }
    effectiveBody.gradeLevel = classification.gradeLevel;
    effectiveBody.subjectId = classification.subjectId;
  } else {
    const gradeLevel = normalizeGradeLevelInput(effectiveBody.gradeLevel);
    const subjectId =
      effectiveBody.subjectId === null || effectiveBody.subjectId === "" ? null : effectiveBody.subjectId;
    await assertTeacherAllowedClassification(scope, { gradeLevel, subjectId }, { requireBoth: true });
  }

  const data = normalizeQuestionPayload(effectiveBody);
  const created = await TeacherQuestion.create({ teacherId, ...data });
  const subjectMap = await loadSubjectNameMap([created]);
  return presentBankQuestion(created, subjectMap);
};

const updateQuestion = async (teacherId, questionId, body = {}) => {
  const scope = await resolveTeacherTeachingScope(teacherId);
  assertId(questionId, "Không tìm thấy câu hỏi.");
  const q = await TeacherQuestion.findOne({ _id: questionId, ...NOT_DELETED });
  if (!q) throw new AppError("Không tìm thấy câu hỏi.", "NOT_FOUND", 404);
  if (String(q.teacherId) !== String(teacherId)) {
    throw FORBIDDEN("Bạn chỉ được chỉnh sửa câu hỏi trong ngân hàng của mình.");
  }

  const data = normalizeQuestionPayload(body, q);
  if (body.gradeLevel !== undefined || body.subjectId !== undefined) {
    await assertTeacherAllowedClassification(
      scope,
      { gradeLevel: data.gradeLevel, subjectId: data.subjectId },
      { requireBoth: Boolean(data.gradeLevel || data.subjectId) }
    );
  }

  Object.assign(q, data);
  await q.save();
  const subjectMap = await loadSubjectNameMap([q]);
  return presentBankQuestion(q, subjectMap);
};

const bulkClassifyQuestions = async (teacherId, body = {}) => {
  const scope = await resolveTeacherTeachingScope(teacherId);
  const rawIds = Array.isArray(body.questionIds) ? body.questionIds : [];
  const uniqueIds = [...new Set(rawIds.map((id) => String(id || "")).filter(isValidId))];
  if (!uniqueIds.length) {
    throw validationError("Vui lòng chọn ít nhất 1 câu hỏi để phân loại.");
  }
  if (uniqueIds.length > 200) {
    throw validationError("Chỉ có thể phân loại tối đa 200 câu hỏi mỗi lần.");
  }

  const gradeLevel = normalizeGradeLevelInput(body.gradeLevel);
  const subjectId = body.subjectId === null || body.subjectId === "" ? null : body.subjectId;
  const { subjectDoc } = await assertTeacherAllowedClassification(
    scope,
    { gradeLevel, subjectId },
    { requireBoth: true }
  );

  const docs = await TeacherQuestion.find({ _id: { $in: uniqueIds }, ...NOT_DELETED })
    .select("_id teacherId")
    .lean();

  if (docs.some((d) => String(d.teacherId) !== String(teacherId))) {
    throw FORBIDDEN("Bạn chỉ được phân loại câu hỏi trong ngân hàng của mình.");
  }
  if (docs.length !== uniqueIds.length) {
    throw new AppError("Một số câu hỏi không tồn tại hoặc đã bị xóa.", "NOT_FOUND", 404);
  }

  await TeacherQuestion.updateMany(
    { _id: { $in: uniqueIds }, teacherId, ...NOT_DELETED },
    { $set: { gradeLevel, subjectId } }
  );

  return {
    updatedCount: uniqueIds.length,
    gradeLevel,
    subjectId: String(subjectId),
    subjectName: subjectDoc?.name || null,
  };
};

const cloneQuestion = async (teacherId, questionId) => {
  await ensureVerifiedTeacher(teacherId);
  assertId(questionId, "Không tìm thấy câu hỏi.");
  const q = await TeacherQuestion.findOne({ _id: questionId, ...NOT_DELETED }).lean();
  if (!q) throw new AppError("Không tìm thấy câu hỏi.", "NOT_FOUND", 404);
  if (String(q.teacherId) !== String(teacherId)) {
    throw FORBIDDEN("Bạn không có quyền nhân bản câu hỏi của giáo viên khác.");
  }
  const cloned = await TeacherQuestion.create({
    teacherId,
    gradeLevel: q.gradeLevel || null,
    subjectId: q.subjectId || null,
    courseId: q.courseId || null,
    questionType: q.questionType,
    difficulty: q.difficulty || "MEDIUM",
    prompt: `${q.prompt} (Bản sao)`,
    options: q.options || [],
    correctAnswerKey: q.correctAnswerKey,
    sampleAnswerGuide: q.sampleAnswerGuide || "",
    explanation: q.explanation || "",
    suggestedPoints: q.suggestedPoints,
  });
  const subjectMap = await loadSubjectNameMap([cloned]);
  return presentBankQuestion(cloned, subjectMap);
};

const archiveQuestion = async (teacherId, questionId, archived = true) => {
  await ensureVerifiedTeacher(teacherId);
  assertId(questionId, "Không tìm thấy câu hỏi.");
  const q = await TeacherQuestion.findOne({ _id: questionId, ...NOT_DELETED });
  if (!q) throw new AppError("Không tìm thấy câu hỏi.", "NOT_FOUND", 404);
  if (String(q.teacherId) !== String(teacherId)) {
    throw FORBIDDEN("Bạn không có quyền lưu trữ câu hỏi của giáo viên khác.");
  }
  q.archivedAt = archived ? new Date() : null;
  await q.save();
  const subjectMap = await loadSubjectNameMap([q]);
  return presentBankQuestion(q, subjectMap);
};

const importQuestionsToAssessment = async (teacherId, assessmentId, body = {}) => {
  await ensureVerifiedTeacher(teacherId);
  assertId(assessmentId, "Không tìm thấy bài kiểm tra.");
  const assessment = await Assessment.findOne({ _id: assessmentId, ...NOT_DELETED });
  if (!assessment) throw new AppError("Không tìm thấy bài kiểm tra.", "NOT_FOUND", 404);
  if (String(assessment.teacherId) !== String(teacherId)) {
    throw FORBIDDEN("Bạn không có quyền chỉnh sửa bài kiểm tra này.");
  }
  if (assessment.lockedForEditAt || assessment.status === "ARCHIVED") {
    throw new AppError("Đề kiểm tra đã khóa chỉnh sửa câu hỏi.", "ASSESSMENT_LOCKED_AFTER_ATTEMPT", 409);
  }
  const shouldAutoDistribute = body.autoDistributePoints === true;
  if (shouldAutoDistribute && assessment.status !== "DRAFT") {
    throw new AppError("Chỉ đề nháp mới được tự phân bổ lại điểm.", "INVALID_ASSESSMENT_STATUS", 409);
  }
  const cls = await Class.findOne({ _id: assessment.classId, ...NOT_DELETED }).lean();
  if (!cls || String(cls.teacherId) !== String(teacherId)) {
    throw FORBIDDEN("Bạn không có quyền trên lớp học này.");
  }

  const classification = await resolveClassClassification(cls);
  if (!classification.gradeLevel || !classification.subjectId) {
    throw validationError("Lớp học chưa xác định khối lớp và môn học nên không thể chọn câu hỏi từ ngân hàng.");
  }

  const rawItems = Array.isArray(body.items)
    ? body.items
    : Array.isArray(body.questionIds)
      ? body.questionIds.map((id) => ({ questionId: id }))
      : [];
  if (!rawItems.length) throw validationError("Vui lòng chọn ít nhất 1 câu hỏi từ ngân hàng.");

  const ids = [...new Set(rawItems.map((item) => String(item.questionId)).filter(isValidId))];
  if (!ids.length) throw validationError("Danh sách câu hỏi không hợp lệ.");

  const bankQuestions = await TeacherQuestion.find({ _id: { $in: ids }, ...NOT_DELETED }).lean();
  const byId = new Map(bankQuestions.map((q) => [String(q._id), q]));

  // Strict server-side ownership, archive, and grade+subject classification checks
  for (const qId of ids) {
    const src = byId.get(qId);
    if (!src) {
      throw new AppError("Không tìm thấy câu hỏi trong ngân hàng.", "NOT_FOUND", 404);
    }
    if (String(src.teacherId) !== String(teacherId)) {
      throw FORBIDDEN("Bạn không thể thêm câu hỏi của giáo viên khác vào đề kiểm tra.");
    }
    if (src.archivedAt) {
      throw validationError("Không thể thêm câu hỏi đã lưu trữ vào đề kiểm tra.");
    }
    if (!src.gradeLevel || !src.subjectId) {
      throw validationError("Không thể thêm câu hỏi chưa phân loại vào đề kiểm tra.");
    }
    if (
      src.gradeLevel !== classification.gradeLevel ||
      String(src.subjectId) !== String(classification.subjectId)
    ) {
      throw validationError("Chỉ được thêm câu hỏi thuộc đúng khối lớp và môn học của lớp hiện tại.");
    }
  }

  const existingQuestions = await AssessmentQuestion.find({ assessmentId: assessment._id, ...NOT_DELETED })
    .select("order sourceBankQuestionId points gradingMode")
    .sort({ order: 1 })
    .lean();
  const existingBankIds = new Set(
    existingQuestions.filter((q) => q.sourceBankQuestionId).map((q) => String(q.sourceBankQuestionId))
  );
  let nextOrder = existingQuestions.length > 0 ? Math.max(...existingQuestions.map((q) => q.order)) + 1 : 1;

  const docsToInsert = [];
  for (const item of rawItems) {
    const qId = String(item.questionId);
    const src = byId.get(qId);
    if (!src) continue;
    if (body.skipExisting !== false && existingBankIds.has(qId)) continue;
    existingBankIds.add(qId);

    const overridePoints = item.points !== undefined ? Number(item.points) : Number(src.suggestedPoints);
    if (!Number.isFinite(overridePoints) || overridePoints < 0.25 || overridePoints > 10) {
      throw validationError("Điểm từng câu phải từ 0.25 đến 10.");
    }
    docsToInsert.push({
      assessmentId: assessment._id,
      classId: assessment.classId,
      order: nextOrder++,
      questionType: src.questionType,
      difficulty: src.difficulty || "MEDIUM",
      sourceBankQuestionId: src._id,
      prompt: src.prompt,
      options: (src.options || []).map((o) => ({ key: o.key, text: o.text })),
      correctAnswerKey: src.correctAnswerKey,
      sampleAnswerGuide: src.sampleAnswerGuide || "",
      explanation: src.explanation || "",
      points: Math.round(overridePoints * 100) / 100,
      gradingMode: src.questionType === "SHORT_ANSWER" ? "MANUAL" : "AUTO",
    });
  }

  if (docsToInsert.length > 0) {
    await AssessmentQuestion.insertMany(docsToInsert);
  }
  if (shouldAutoDistribute && docsToInsert.length > 0) {
    await Assessment.updateOne({ _id: assessment._id, status: "DRAFT" }, { $set: { autoDistributePoints: true } });
  }
  const totals = await syncAssessmentQuestionTotals(assessment._id);

  return {
    addedCount: docsToInsert.length,
    ...totals,
    autoDistributePoints: Boolean(assessment.autoDistributePoints || (shouldAutoDistribute && docsToInsert.length > 0)),
  };
};

module.exports = {
  resolveTeacherTeachingScope,
  resolveClassClassification,
  getBankSummary,
  listQuestions,
  createQuestion,
  updateQuestion,
  bulkClassifyQuestions,
  cloneQuestion,
  archiveQuestion,
  importQuestionsToAssessment,
};
