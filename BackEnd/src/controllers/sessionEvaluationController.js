const evaluations = require("../services/sessionEvaluationService");
const { handle, parsePaging } = require("../utils/http");

const body = (req) => req.body || {};

// Teacher & Admin read endpoints (separated at router level)
exports.getSessionEvaluations = handle((req) =>
  evaluations.getSessionEvaluationsForStaff(req.user, req.params.sessionId)
);
exports.upsertSessionEvaluations = handle((req) =>
  evaluations.upsertSessionEvaluations(req.user.id, req.params.sessionId, body(req))
);
exports.updateSingleEvaluation = handle((req) =>
  evaluations.updateSingleEvaluation(req.user.id, req.params.evaluationId, body(req))
);
exports.getClassEvaluationsSummary = handle((req) =>
  evaluations.getClassEvaluationsSummary(req.user, req.params.classId)
);
exports.getAdminEvaluationCompliance = handle((req) =>
  evaluations.getAdminEvaluationCompliance(req.query, parsePaging(req.query))
);

// Student
exports.listStudentClassEvaluations = handle((req) =>
  evaluations.listStudentClassEvaluations(req.user, req.params.classId, parsePaging(req.query))
);
exports.getStudentSessionEvaluation = handle((req) =>
  evaluations.getStudentSessionEvaluation(req.user, req.params.sessionId)
);

// Parent
exports.listParentChildEvaluations = handle((req) =>
  evaluations.listParentChildEvaluations(req.user, req.params.studentId, req.query, parsePaging(req.query))
);
