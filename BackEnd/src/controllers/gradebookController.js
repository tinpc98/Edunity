const gradebook = require("../services/gradebookService");
const { handle, parsePaging } = require("../utils/http");

const body = (req) => req.body || {};

// Teacher & Admin read endpoints (separated at router level)
exports.getClassGradebook = handle((req) =>
  gradebook.getClassGradebookForStaff(req.user, req.params.classId, req.query)
);
exports.updateGradebookConfig = handle((req) =>
  gradebook.updateGradebookConfig(req.user.id, req.params.classId, body(req))
);
exports.createOrUpdateProgressReview = handle(
  (req) => gradebook.createOrUpdateProgressReview(req.user.id, req.params.classId, body(req)),
  201
);
exports.bulkFinalizeClass = handle((req) =>
  gradebook.bulkFinalizeClass(req.user.id, req.params.classId, body(req))
);
exports.listClassProgressReviews = handle((req) =>
  gradebook.listClassProgressReviews(req.user, req.params.classId, req.query)
);
exports.getClassGradeHistory = handle((req) =>
  gradebook.getClassGradeHistory(req.user, req.params.classId, req.query, parsePaging(req.query))
);
exports.adminUnlockGradebookEdit = handle((req) =>
  gradebook.adminUnlockGradebookEdit(req.user.id, req.params.classId, body(req))
);
exports.getAdminGradeAudits = handle((req) =>
  gradebook.getAdminGradeAudits(req.query, parsePaging(req.query))
);

// Binary XLSX export
exports.exportClassGradebook = async (req, res, next) => {
  try {
    const { buffer, fileName } = await gradebook.exportClassGradebookXlsx(req.user, req.params.classId);
    res.setHeader(
      "Content-Type",
      "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
    );
    res.setHeader("Content-Disposition", `attachment; filename="${fileName}"`);
    res.setHeader("Cache-Control", "private, no-store");
    res.status(200).send(buffer);
  } catch (err) {
    next(err);
  }
};

// Student & Parent personal gradebooks
exports.getStudentClassGrades = handle((req) =>
  gradebook.getStudentClassGrades(req.user, req.params.classId)
);
exports.getParentChildClassGrades = handle((req) =>
  gradebook.getParentChildClassGrades(req.user, req.params.studentId, req.params.classId)
);
