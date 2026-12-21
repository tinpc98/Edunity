const assessments = require("../services/assessmentService");
const questionBank = require("../services/questionBankService");
const questionImport = require("../services/questionImportService");
const { handle, parsePaging } = require("../utils/http");

const body = (req) => req.body || {};
const idempotencyKeyOf = (req) => {
  const val = typeof req.get === "function" ? req.get("idempotency-key") : req.headers && req.headers["idempotency-key"];
  return val !== undefined ? val : undefined;
};

// Teacher & Admin read endpoints (separated at router level)
exports.listClassAssessments = handle((req) =>
  assessments.listClassAssessmentsForStaff(req.user, req.params.classId, req.query, parsePaging(req.query))
);
exports.createAssessment = handle(
  (req) => assessments.createAssessment(req.user.id, req.params.classId, body(req)),
  201
);
exports.getAssessmentDetail = handle((req) =>
  assessments.getAssessmentDetailForStaff(req.user, req.params.assessmentId)
);
exports.updateAssessment = handle((req) =>
  assessments.updateAssessment(req.user.id, req.params.assessmentId, body(req))
);
exports.setQuestionScoring = handle((req) =>
  assessments.setQuestionScoring(req.user.id, req.params.assessmentId, body(req).autoDistributePoints)
);
exports.deleteAssessment = handle((req) =>
  assessments.deleteAssessment(req.user.id, req.params.assessmentId)
);
exports.addQuestion = handle(
  (req) => assessments.addQuestion(req.user.id, req.params.assessmentId, body(req)),
  201
);
exports.updateQuestion = handle((req) =>
  assessments.updateQuestion(req.user.id, req.params.assessmentId, req.params.questionId, body(req))
);
exports.deleteQuestion = handle((req) =>
  assessments.deleteQuestion(req.user.id, req.params.assessmentId, req.params.questionId)
);
exports.reorderQuestions = handle((req) =>
  assessments.reorderQuestions(req.user.id, req.params.assessmentId, body(req).orderedIds)
);
exports.publishAssessment = handle((req) =>
  assessments.transitionAssessmentStatus(req.user.id, req.params.assessmentId, body(req).action, body(req))
);
exports.reopenAssessment = handle((req) =>
  assessments.transitionAssessmentStatus(req.user.id, req.params.assessmentId, "REOPEN", body(req))
);
exports.importBankQuestions = handle((req) =>
  questionBank.importQuestionsToAssessment(req.user.id, req.params.assessmentId, body(req))
);

// Teacher Question Bank
exports.getBankSummary = handle((req) =>
  questionBank.getBankSummary(req.user.id, req.query)
);
exports.listBankQuestions = handle((req) =>
  questionBank.listQuestions(req.user.id, req.query, parsePaging(req.query))
);
exports.createBankQuestion = handle((req) =>
  questionBank.createQuestion(req.user.id, body(req)),
  201
);
exports.bulkClassifyBankQuestions = handle((req) =>
  questionBank.bulkClassifyQuestions(req.user.id, body(req))
);
exports.aiGenerateQuestions = handle((req) =>
  questionImport.generateQuestionsWithAi(req.user.id, body(req))
);
exports.downloadQuestionImportTemplate = (req, res, next) => {
  try {
    const tpl = questionImport.getImportTemplate(req.query?.format);
    res.setHeader("Content-Type", tpl.contentType);
    res.setHeader("Content-Disposition", `attachment; filename="${tpl.fileName}"`);
    res.status(200).send(tpl.buffer);
  } catch (err) {
    next(err);
  }
};
exports.previewQuestionSpreadsheet = handle((req) =>
  questionImport.previewSpreadsheetQuestions(req.user.id, req.file, body(req))
);
exports.commitBatchQuestions = handle((req) =>
  questionImport.commitBatchQuestions(req.user.id, body(req))
);
exports.updateBankQuestion = handle((req) =>
  questionBank.updateQuestion(req.user.id, req.params.questionId, body(req))
);
exports.cloneBankQuestion = handle((req) =>
  questionBank.cloneQuestion(req.user.id, req.params.questionId),
  201
);
exports.archiveBankQuestion = handle((req) =>
  questionBank.archiveQuestion(req.user.id, req.params.questionId, body(req).archived !== false)
);
exports.getAssessmentAttempts = handle((req) =>
  assessments.getAssessmentAttemptsRoster(req.user, req.params.assessmentId, req.query)
);
exports.gradeAttempt = handle((req) =>
  assessments.gradeAttempt(req.user.id, req.params.attemptId, body(req))
);
exports.bulkPublishResults = handle((req) =>
  assessments.bulkPublishResults(req.user.id, req.params.assessmentId)
);
exports.getAssessmentGradeHistory = handle((req) =>
  assessments.getAssessmentGradeHistory(req.user, req.params.assessmentId)
);

// Student
exports.listStudentAssessments = handle((req) =>
  assessments.listStudentAssessments(req.user, req.query, parsePaging(req.query))
);
exports.getStudentAssessmentDetail = handle((req) =>
  assessments.getStudentAssessmentDetail(req.user, req.params.assessmentId)
);
exports.startAttempt = handle(
  (req) =>
    assessments.startOrResumeAttempt(req.user, req.params.assessmentId, {
      idempotencyKey: idempotencyKeyOf(req),
    }),
  201
);
exports.saveAttemptAnswers = handle((req) =>
  assessments.saveAttemptAnswers(req.user, req.params.attemptId, body(req))
);
exports.submitAttempt = handle((req) =>
  assessments.submitAttempt(req.user, req.params.attemptId, {
    idempotencyKey: idempotencyKeyOf(req),
  })
);
exports.recordViolation = handle((req) =>
  assessments.recordAttemptViolation(req.user, req.params.attemptId, body(req))
);
exports.getStudentAttemptResult = handle((req) =>
  assessments.getStudentAttemptResult(req.user, req.params.attemptId)
);

// Parent
exports.listParentChildAssessments = handle((req) =>
  assessments.listParentChildAssessments(req.user, req.params.studentId, req.query, parsePaging(req.query))
);
