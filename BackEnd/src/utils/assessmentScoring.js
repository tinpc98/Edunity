const { Assessment, AssessmentQuestion } = require("../models");
const { AppError } = require("./errors");

const MAX_EQUAL_SCORE_QUESTIONS = 1000;

const distributeTenPointHundredths = (questionCount) => {
  if (!Number.isInteger(questionCount) || questionCount < 1 || questionCount > MAX_EQUAL_SCORE_QUESTIONS) {
    throw new AppError(
      `Tự phân bổ điểm yêu cầu từ 1 đến ${MAX_EQUAL_SCORE_QUESTIONS} câu hỏi.`,
      "ASSESSMENT_QUESTION_LIMIT",
      422
    );
  }
  const base = Math.floor(1000 / questionCount);
  const remainder = 1000 % questionCount;
  return Array.from({ length: questionCount }, (_, index) => base + (index < remainder ? 1 : 0));
};

async function syncAssessmentQuestionTotals(assessmentId, session = null) {
  const assessmentQuery = Assessment.findById(assessmentId).select("status autoDistributePoints");
  const questionsQuery = AssessmentQuestion.find({ assessmentId, isDeleted: { $ne: true } })
    .select("_id order points gradingMode")
    .sort({ order: 1 });
  if (session) {
    assessmentQuery.session(session);
    questionsQuery.session(session);
  }
  const [assessment, questions] = await Promise.all([assessmentQuery.lean(), questionsQuery.lean()]);

  let totalHundredths = questions.reduce((sum, question) => sum + Math.round(Number(question.points || 0) * 100), 0);
  if (assessment?.autoDistributePoints && assessment.status === "DRAFT" && questions.length > 0) {
    const scores = distributeTenPointHundredths(questions.length);
    const operations = questions.map((question, index) => ({
      updateOne: {
        filter: { _id: question._id, assessmentId },
        update: { $set: { points: scores[index] / 100 } },
      },
    }));
    await AssessmentQuestion.bulkWrite(operations, session ? { session } : {});
    totalHundredths = 1000;
  }

  const totalPoints = totalHundredths / 100;
  const questionCount = questions.length;
  const hasManualQuestions = questions.some((question) => question.gradingMode === "MANUAL");
  await Assessment.updateOne(
    { _id: assessmentId },
    { $set: { totalPoints, questionCount, hasManualQuestions } },
    session ? { session } : {}
  );
  return { totalPoints, questionCount, hasManualQuestions };
}

module.exports = {
  MAX_EQUAL_SCORE_QUESTIONS,
  distributeTenPointHundredths,
  syncAssessmentQuestionTotals,
};
