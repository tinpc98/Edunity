const mongoose = require("mongoose");
const { TeacherQuestion, Assessment, AssessmentQuestion, Class } = require("../models");
const { AppError, FORBIDDEN } = require("../utils/errors");
const { assertId, validationError } = require("../utils/http");
const { getVerifiedTeacher } = require("./teacherClassService");

const NOT_DELETED = { isDeleted: { $ne: true } };
const isValidId = (id) => mongoose.Types.ObjectId.isValid(String(id || ""));

const ensureVerifiedTeacher = (teacherId) => getVerifiedTeacher(teacherId);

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

  const suggestedPoints = body.suggestedPoints !== undefined ? Number(body.suggestedPoints) : (existing?.suggestedPoints ?? 1);
  if (!Number.isFinite(suggestedPoints) || suggestedPoints < 0.25 || suggestedPoints > 10) {
    throw validationError("Điểm gợi ý phải từ 0.25 đến 10.");
  }

  let options = [];
  let correctAnswerKey = body.correctAnswerKey !== undefined ? body.correctAnswerKey : existing?.correctAnswerKey ?? null;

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

  return {
    questionType,
    difficulty,
    prompt,
    options,
    correctAnswerKey,
    sampleAnswerGuide: String(body.sampleAnswerGuide ?? existing?.sampleAnswerGuide ?? "").trim().slice(0, 3000),
    explanation: String(body.explanation ?? existing?.explanation ?? "").trim().slice(0, 3000),
    suggestedPoints: Math.round(suggestedPoints * 100) / 100,
    subjectId: body.subjectId !== undefined ? (isValidId(body.subjectId) ? body.subjectId : null) : (existing?.subjectId ?? null),
    courseId: body.courseId !== undefined ? (isValidId(body.courseId) ? body.courseId : null) : (existing?.courseId ?? null),
  };
};

const presentBankQuestion = (q) => ({
  id: String(q._id),
  teacherId: String(q.teacherId),
  subjectId: q.subjectId ? String(q.subjectId) : null,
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
});

const listQuestions = async (teacherId, query = {}, paging = { page: 1, pageSize: 20, skip: 0 }) => {
  await ensureVerifiedTeacher(teacherId);
  const filter = { teacherId, ...NOT_DELETED };
  if (query.archived === "true") {
    filter.archivedAt = { $ne: null };
  } else if (query.archived !== "all") {
    filter.archivedAt = null;
  }
  if (query.difficulty && TeacherQuestion.DIFFICULTIES.includes(query.difficulty)) {
    filter.difficulty = query.difficulty;
  }
  if (query.questionType && TeacherQuestion.QUESTION_TYPES.includes(query.questionType)) {
    filter.questionType = query.questionType;
  }
  if (query.subjectId && isValidId(query.subjectId)) filter.subjectId = query.subjectId;
  if (query.courseId && isValidId(query.courseId)) filter.courseId = query.courseId;
  if (query.search && String(query.search).trim()) {
    const escaped = String(query.search).trim().replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    filter.prompt = { $regex: escaped, $options: "i" };
  }

  const [items, total] = await Promise.all([
    TeacherQuestion.find(filter).sort({ updatedAt: -1 }).skip(paging.skip).limit(paging.pageSize).lean(),
    TeacherQuestion.countDocuments(filter),
  ]);

  return {
    items: items.map(presentBankQuestion),
    total,
    page: paging.page,
    pageSize: paging.pageSize,
  };
};

const createQuestion = async (teacherId, body = {}) => {
  await ensureVerifiedTeacher(teacherId);
  const data = normalizeQuestionPayload(body);
  const created = await TeacherQuestion.create({ teacherId, ...data });
  return presentBankQuestion(created);
};

const updateQuestion = async (teacherId, questionId, body = {}) => {
  await ensureVerifiedTeacher(teacherId);
  assertId(questionId, "Không tìm thấy câu hỏi.");
  const q = await TeacherQuestion.findOne({ _id: questionId, ...NOT_DELETED });
  if (!q) throw new AppError("Không tìm thấy câu hỏi.", "NOT_FOUND", 404);
  if (String(q.teacherId) !== String(teacherId)) {
    throw FORBIDDEN("Bạn chỉ được chỉnh sửa câu hỏi trong ngân hàng của mình.");
  }
  const data = normalizeQuestionPayload(body, q);
  Object.assign(q, data);
  await q.save();
  return presentBankQuestion(q);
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
    subjectId: q.subjectId,
    courseId: q.courseId,
    questionType: q.questionType,
    difficulty: q.difficulty || "MEDIUM",
    prompt: `${q.prompt} (Bản sao)`,
    options: q.options || [],
    correctAnswerKey: q.correctAnswerKey,
    sampleAnswerGuide: q.sampleAnswerGuide || "",
    explanation: q.explanation || "",
    suggestedPoints: q.suggestedPoints,
  });
  return presentBankQuestion(cloned);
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
  return presentBankQuestion(q);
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
  const cls = await Class.findOne({ _id: assessment.classId, ...NOT_DELETED }).lean();
  if (!cls || String(cls.teacherId) !== String(teacherId)) {
    throw FORBIDDEN("Bạn không có quyền trên lớp học này.");
  }

  const rawItems = Array.isArray(body.items) ? body.items : Array.isArray(body.questionIds) ? body.questionIds.map((id) => ({ questionId: id })) : [];
  if (!rawItems.length) throw validationError("Vui lòng chọn ít nhất 1 câu hỏi từ ngân hàng.");

  const ids = [...new Set(rawItems.map((item) => String(item.questionId)).filter(isValidId))];
  const bankQuestions = await TeacherQuestion.find({ _id: { $in: ids }, teacherId, ...NOT_DELETED }).lean();
  const byId = new Map(bankQuestions.map((q) => [String(q._id), q]));

  const existingQuestions = await AssessmentQuestion.find({ assessmentId: assessment._id, ...NOT_DELETED })
    .select("order sourceBankQuestionId points gradingMode")
    .sort({ order: 1 })
    .lean();
  const existingBankIds = new Set(existingQuestions.filter((q) => q.sourceBankQuestionId).map((q) => String(q.sourceBankQuestionId)));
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

  const allQuestions = await AssessmentQuestion.find({ assessmentId: assessment._id, ...NOT_DELETED })
    .select("points gradingMode")
    .lean();
  const totalHundredths = allQuestions.reduce((acc, q) => acc + Math.round(Number(q.points || 0) * 100), 0);
  const totalPoints = totalHundredths / 100;
  const hasManualQuestions = allQuestions.some((q) => q.gradingMode === "MANUAL");
  await Assessment.updateOne(
    { _id: assessment._id },
    { $set: { totalPoints, questionCount: allQuestions.length, hasManualQuestions } }
  );

  return {
    addedCount: docsToInsert.length,
    totalPoints,
    questionCount: allQuestions.length,
  };
};

module.exports = {
  listQuestions,
  createQuestion,
  updateQuestion,
  cloneQuestion,
  archiveQuestion,
  importQuestionsToAssessment,
};
