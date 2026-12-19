const { Class, Subject, Enrollment, Assignment, AssignmentSubmission, Assessment, AssessmentAttempt, StudentProgressReview } = require("../models");
const { assertId, paged, validationError } = require("../utils/http");
const clock = require("../utils/clock");
const { ACTIVE_ENROLLMENT } = require("./learningAccess");
const { loadEvaluationSummaries } = require("./sessionEvaluationService");
const { parseRange } = require("./learningProgressService");

const CLASS_STATUSES = ["OPEN", "IN_PROGRESS", "COMPLETED"];
const PUBLISHED = ["PUBLISHED", "CLOSED", "ARCHIVED"];
const REAL = { isDemo: { $ne: true } };
const emptyMetrics = () => ({ activeClasses: 0, activeStudents: 0, assignments: 0, pendingAssignments: 0,
  assessments: 0, pendingAssessments: 0, incompleteEvaluations: 0, overdueEvaluations: 0,
  incompleteFinalizations: 0, finalizationsNeedingUpdate: 0 });

const groupByClass = (entries) => {
  const byClass = new Map();
  for (const entry of entries) {
    const id = String(entry.classId);
    if (!byClass.has(id)) byClass.set(id, []);
    byClass.get(id).push(entry);
  }
  return byClass;
};

function filterDate(value, { from, until }, maximum = null) {
  const conditions = [];
  if (from !== null) conditions.push({ $gte: [value, new Date(from)] });
  if (until !== null) conditions.push({ $lt: [value, new Date(until)] });
  if (maximum) conditions.push({ $lte: [value, maximum] });
  return conditions.length ? { $expr: { $and: conditions } } : {};
}

async function countPending(model, itemField, ids, statuses, extra = {}) {
  if (!ids.length) return [];
  const items = await model.aggregate([
    { $match: { [itemField]: { $in: ids }, ...statuses, ...REAL, ...extra } },
    { $group: { _id: { classId: "$classId", id: `$${itemField}` }, count: { $sum: 1 } } },
    { $sort: { count: -1, "_id.id": 1 } },
  ]);
  return items.map(({ _id, count }) => ({ ..._id, count }));
}

async function getTeachingOverview(query, paging, teacherId = null, permissions = []) {
  const range = parseRange(query);
  const now = clock.getNow();
  const classFilter = { status: { $in: CLASS_STATUSES }, isDeleted: { $ne: true }, ...REAL };
  for (const [key, field] of [["classId", "_id"], ["subjectId", "subjectId"], ["teacherId", "teacherId"]]) {
    if (!query[key] || (teacherId && key === "teacherId")) continue;
    assertId(query[key], "Bộ lọc lớp học không hợp lệ.", "VALIDATION_ERROR");
    classFilter[field] = query[key];
  }
  if (teacherId) classFilter.teacherId = teacherId;
  if (query.status) {
    if (!CLASS_STATUSES.includes(query.status)) throw validationError("Trạng thái lớp không hợp lệ.");
    classFilter.status = query.status;
  }
  const overlap = [];
  if (range.from !== null) overlap.push({ $or: [{ endDate: null }, { endDate: { $gte: new Date(range.from) } }] });
  if (range.until !== null) overlap.push({ $or: [{ startDate: null }, { startDate: { $lt: new Date(range.until) } }] });
  if (overlap.length) classFilter.$and = overlap;
  const classes = await Class.find(classFilter).select("className teacherId teacherName subjectId status")
    .sort({ className: 1, _id: 1 }).lean();
  if (!classes.length) return { ...paged([], 0, paging), metrics: emptyMetrics(), filters: [] };

  const classIds = classes.map(({ _id }) => _id);
  const courseScope = { classId: { $in: classIds }, ...REAL, isDeleted: { $ne: true } };
  const findPublished = (model, activity) => model.find({ ...courseScope, status: { $in: PUBLISHED }, ...activity })
    .select("classId title").lean();
  const showEvaluations = !teacherId || permissions.includes("teacher.evaluation");
  const showGradebook = !teacherId || permissions.includes("teacher.gradebook");
  const [subjects, enrollments, assignments, assessments, reviews] = await Promise.all([
    Subject.find({ _id: { $in: classes.map(({ subjectId }) => subjectId) } }).select("name").lean(),
    Enrollment.find({ classId: { $in: classIds }, enrollmentStatus: { $in: ACTIVE_ENROLLMENT } })
      .select("classId studentId enrollmentStatus enrolledAt createdAt").lean(),
    findPublished(Assignment, filterDate({ $ifNull: ["$publishedAt", "$createdAt"] }, range)),
    findPublished(Assessment, filterDate("$openAt", range, now)),
    showGradebook ? StudentProgressReview.find({ classId: { $in: classIds }, ...REAL, reviewType: "FINAL_SUMMARY",
      isFinalized: true, status: { $in: ["PUBLISHED", "REVISED"] } }).select("classId studentId needsUpdate").lean() : [],
  ]);
  const sessionEnd = { $ifNull: ["$actualEndAt", "$attendanceFinalizedAt", "$endDatetime"] };
  const [pendingAssignments, pendingAssessments, evaluationSummary] = await Promise.all([
    countPending(AssignmentSubmission, "assignmentId", assignments.map(({ _id }) => _id), { workStatus: "SUBMITTED" }),
    countPending(AssessmentAttempt, "assessmentId", assessments.map(({ _id }) => _id), { status: { $in: ["SUBMITTED", "PENDING_MANUAL_GRADE"] } }),
    showEvaluations ? loadEvaluationSummaries(classes, { now, enrollments, matchSession: filterDate(sessionEnd, range) }) : new Map(),
  ]);
  const [roster, assignmentByClass, assessmentByClass, reviewByClass, pendingAssignmentByClass, pendingAssessmentByClass] =
    [enrollments, assignments, assessments, reviews, pendingAssignments, pendingAssessments].map(groupByClass);
  const subjectById = new Map(subjects.map(({ _id, name }) => [String(_id), name]));
  const titleById = new Map([...assignments, ...assessments].map(({ _id, title }) => [String(_id), title]));
  const activeStudents = new Set();

  const metrics = emptyMetrics();
  const rows = classes.map((cls) => {
    const id = String(cls._id);
    const students = roster.get(id) || [];
    const active = cls.status === "IN_PROGRESS" ? new Set(students.filter((row) => row.enrollmentStatus === "CONFIRMED")
      .map(({ studentId }) => String(studentId))) : new Set();
    for (const studentId of active) activeStudents.add(studentId);
    const currentRoster = new Set(students.map(({ studentId }) => String(studentId)));
    const finalReviews = (reviewByClass.get(id) || []).filter((review) => currentRoster.has(String(review.studentId)));
    const evaluations = evaluationSummary.get(id);
    const assignmentsToGrade = pendingAssignmentByClass.get(id) || [];
    const assessmentsToGrade = pendingAssessmentByClass.get(id) || [];
    const incomplete = (evaluations?.sessions || []).filter((session) => !session.completed);
    const needsFinalization = showGradebook && cls.status === "COMPLETED" && finalReviews.length < currentRoster.size;
    const counts = { activeClasses: Number(cls.status === "IN_PROGRESS"), activeStudents: active.size,
      assignments: assignmentByClass.get(id)?.length ?? 0, pendingAssignments: assignmentsToGrade.reduce((n, row) => n + row.count, 0),
      assessments: assessmentByClass.get(id)?.length ?? 0, pendingAssessments: assessmentsToGrade.reduce((n, row) => n + row.count, 0),
      incompleteEvaluations: incomplete.length, overdueEvaluations: evaluations?.summary.overdueSessionsCount ?? 0,
      incompleteFinalizations: Number(needsFinalization), finalizationsNeedingUpdate: finalReviews.filter((review) => review.needsUpdate).length };
    for (const key of Object.keys(metrics)) metrics[key] += counts[key];
    const subjectId = String(cls.subjectId);
    const metadata = { id, name: cls.className, status: cls.status, teacherId: String(cls.teacherId), teacherName: cls.teacherName,
      subjectId, subjectName: subjectById.get(subjectId) || "Môn học chưa xác định" };
    const task = (item) => item ? { id: String(item.id), title: titleById.get(String(item.id)) } : null;
    return { ...metadata, counts, next: { assignment: task(assignmentsToGrade[0]), assessment: task(assessmentsToGrade[0]),
      evaluation: incomplete.find((item) => item.overdue24h) || incomplete[0] || null } };
  });
  metrics.activeStudents = activeStudents.size;
  const selected = teacherId ? rows.filter(({ counts }) => counts.pendingAssignments || counts.pendingAssessments ||
    counts.incompleteEvaluations || counts.incompleteFinalizations || counts.finalizationsNeedingUpdate) : rows;
  return {
    ...paged(selected.slice(paging.skip, paging.skip + paging.pageSize), selected.length, paging),
    metrics,
    filters: !teacherId && query.options === "true" ? rows.map(({ id, name, teacherId, teacherName, subjectId, subjectName }) =>
      ({ id, name, teacherId, teacherName, subjectId, subjectName })) : [],
  };
}

module.exports = { getTeachingOverview };
