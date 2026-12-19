const assignments = require("../services/assignmentService");
const { handle, parsePaging } = require("../utils/http");

const body = (req) => req.body || {};
const idempotencyKeyOf = (req) => {
  const val = typeof req.get === "function" ? req.get("idempotency-key") : req.headers && req.headers["idempotency-key"];
  return val !== undefined ? val : undefined;
};

exports.listClassAssignments = handle((req) =>
  assignments.listClassAssignmentsForStaff(req.user, req.params.classId, req.query, parsePaging(req.query))
);
exports.createAssignment = handle(
  (req) => assignments.createAssignment(req.user.id, req.params.classId, body(req)),
  201
);
exports.getAssignmentDetail = handle((req) =>
  assignments.getAssignmentDetailForStaff(req.user, req.params.assignmentId)
);
exports.updateAssignment = handle((req) =>
  assignments.updateAssignment(req.user.id, req.params.assignmentId, body(req))
);
exports.deleteAssignment = handle((req) =>
  assignments.deleteAssignment(req.user.id, req.params.assignmentId)
);
exports.publishAssignment = handle((req) =>
  assignments.transitionAssignmentStatus(req.user.id, req.params.assignmentId, body(req).action)
);
exports.getAssignmentSubmissions = handle((req) =>
  assignments.getAssignmentSubmissionsRoster(req.user, req.params.assignmentId, req.query)
);
exports.getAssignmentGradeHistory = handle((req) =>
  assignments.getAssignmentGradeHistory(req.user, req.params.assignmentId)
);
exports.gradeSubmission = handle((req) =>
  assignments.gradeSubmission(req.user.id, req.params.submissionId, body(req))
);
exports.bulkPublishGrades = handle((req) =>
  assignments.bulkPublishGrades(req.user.id, req.params.assignmentId, body(req))
);

exports.listStudentAssignments = handle((req) =>
  assignments.listStudentAssignments(req.user, req.query, parsePaging(req.query))
);
exports.listStudentClassAssignments = handle((req) =>
  assignments.listStudentClassAssignments(req.user, req.params.classId, req.query, parsePaging(req.query))
);
exports.getStudentAssignmentDetail = handle((req) =>
  assignments.getStudentAssignmentDetail(req.user, req.params.assignmentId)
);
exports.saveStudentDraft = handle((req) =>
  assignments.saveStudentDraft(req.user, req.params.assignmentId, body(req))
);
exports.submitAssignment = handle(
  (req) =>
    assignments.submitAssignment(req.user, req.params.assignmentId, body(req), {
      idempotencyKey: idempotencyKeyOf(req),
    }),
  201
);

exports.listParentChildAssignments = handle((req) =>
  assignments.listParentChildAssignments(req.user, req.params.studentId, req.query, parsePaging(req.query))
);
exports.getParentChildAssignmentDetail = handle((req) =>
  assignments.getParentChildAssignmentDetail(req.user, req.params.studentId, req.params.assignmentId)
);

exports.downloadAssignmentAttachment = async (req, res, next) => {
  try {
    const { buffer, mimeType, fileName } = await assignments.downloadAssignmentAttachment(
      req.user,
      req.params.assignmentId,
      req.params.attachmentId,
      req.query.studentId
    );
    res.set("Cache-Control", "private, no-store");
    res.attachment(fileName).type(mimeType).send(buffer);
  } catch (error) {
    next(error);
  }
};

exports.downloadSubmissionAttachment = async (req, res, next) => {
  try {
    const { buffer, mimeType, fileName } = await assignments.downloadSubmissionAttachment(
      req.user,
      req.params.submissionId,
      req.params.attachmentId,
      req.query.studentId
    );
    res.set("Cache-Control", "private, no-store");
    res.attachment(fileName).type(mimeType).send(buffer);
  } catch (error) {
    next(error);
  }
};
