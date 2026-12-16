const { Subject } = require("../models");
const { assertId, validationError } = require("../utils/http");
const clock = require("../utils/clock");
const family = require("./familyLinkService");
const { getStudentClassSummariesForProgress } = require("./gradebookService");
const { loadPublishedEvaluations } = require("./sessionEvaluationService");

const DAY = 86_400_000;
const LEVELS = ["VERY_GOOD", "GOOD_UNDERSTANDING", "AVERAGE", "NEEDS_CONSOLIDATION", "NEEDS_SUPPORT", "NOT_ACHIEVED", "PARTIAL", "ACHIEVED", "GOOD"];
const SUBMITTED_ASSIGNMENT = new Set(["SUBMITTED", "GRADED", "GRADED_DRAFT", "PUBLISHED"]);
const LEARNING_STATUS = ["UPCOMING", "ACTIVE", "COMPLETED"];

function parseRange(query) {
  function startOfDay(value) {
    if (value == null || value === "") return null;
    const utc = typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value) ? Date.parse(`${value}T00:00:00Z`) : NaN;
    if (!Number.isFinite(utc) || new Date(utc).toISOString().slice(0, 10) !== value) {
      throw validationError("Ngày lọc phải có định dạng YYYY-MM-DD.");
    }
    return utc - 7 * 3_600_000;
  }
  const from = startOfDay(query.from);
  const to = startOfDay(query.to);
  if (from !== null && to !== null && from > to) throw validationError("Ngày kết thúc phải từ ngày bắt đầu trở đi.");
  return { from, until: to === null ? null : to + DAY };
}

function inRange(date, { from, until }) {
  if (from === null && until === null) return true;
  if (!date) return false;
  const time = +new Date(date);
  return (from === null || time >= from) && (until === null || time < until);
}

function statusOf(cls) {
  if (cls.status === "COMPLETED" || cls.enrollmentStatus === "COMPLETED") return "COMPLETED";
  return cls.status === "OPEN" ? "UPCOMING" : "ACTIVE";
}

const forClass = (items) => {
  const groups = new Map();
  for (const item of items) {
    const id = String(item.classId);
    if (!groups.has(id)) groups.set(id, []);
    groups.get(id).push(item);
  }
  return groups;
};

const completion = (completed, total) => ({ completed, total, rate: total ? Math.round(100 * completed / total) : null });

function ratingSeries(evaluations, kind) {
  const byId = new Map();
  for (const entry of evaluations) {
    const ratings = kind === "SKILL" ? entry.skillAssessments : entry.objectiveAssessments;
    for (const rating of ratings) {
      const id = String(kind === "SKILL" ? rating.skillId : rating.objectiveId);
      const label = kind === "SKILL" ? rating.name : rating.title;
      if (!byId.has(id)) byId.set(id, { id, label, samples: new Map() });
      if (LEVELS.includes(rating.level)) {
        byId.get(id).samples.set(entry.sessionId, { date: entry.occurredAt, level: rating.level });
      }
    }
  }
  return [...byId.values()].map(({ id, label, samples }) => {
    const measurements = [...samples.values()].sort((a, b) => +new Date(a.date) - +new Date(b.date));
    const last = measurements.at(-1)?.level;
    const first = measurements[0]?.level;
    const movement = LEVELS.indexOf(last) - LEVELS.indexOf(first);
    return { id, label, samples: measurements, trend: measurements.length < 2 ? "INSUFFICIENT_DATA"
      : movement > 0 ? "IMPROVING" : movement < 0 ? "NEEDS_ATTENTION" : "STABLE" };
  });
}

function reviewContent(review) {
  return {
    id: review.id, label: review.periodLabel, publishedAt: review.publishedAt, text: review.teacherComment,
    strengths: review.strengths, improvements: review.areasToImprove, practice: review.practicePlan,
    knowledge: review.academicKnowledge, tasks: review.taskCompletion, attitude: review.studyAttitude, progress: review.progressSummary,
  };
}

function classProgress(cls, { gradebook, sources }, upcoming, publishedEvaluations, range, now) {
  const classId = String(cls._id);
  const row = gradebook.rows[0];
  const status = statusOf(cls);
  const assignments = new Map(sources.assignments.map((a) => [String(a._id), a]));
  const tests = new Map(sources.assessments.map((a) => [String(a._id), a]));
  const submissions = new Map(sources.submissions.map((s) => [String(s.assignmentId), s]));
  const finishedTests = new Set(sources.attempts.filter((a) => a.submittedAt || ["GRADED", "PUBLISHED", "PENDING_MANUAL_GRADE", "SUBMITTED"].includes(a.status))
    .map((a) => String(a.assessmentId)));
  const activeTests = new Set(sources.attempts.filter((a) => a.status === "IN_PROGRESS").map((a) => String(a.assessmentId)));
  const pending = [];
  const points = [];
  for (const col of gradebook.columns) {
    const cell = row.cells[col.id];
    if (!cell) continue;
    if (cell.state === "PUBLISHED" && cell.publishedAt && cell.normalizedScore10 !== null && inRange(cell.publishedAt, range)) {
      points.push({ id: col.id, title: col.title, kind: col.kind, value: cell.normalizedScore10, date: cell.publishedAt });
    }
    if (status === "COMPLETED" || col.archived) continue;
    if (col.kind === "ASSIGNMENT") {
      const submission = submissions.get(col.id);
      if (SUBMITTED_ASSIGNMENT.has(submission?.workStatus)) continue;
      const due = submission?.resubmitDueAt || assignments.get(col.id).dueAt;
      if (!inRange(due, range)) continue;
      pending.push({ id: col.id, classId, kind: col.kind, title: col.title, due,
        state: due < now ? "OVERDUE" : submission?.workStatus === "RETURNED_FOR_REVISION" ? "REVISION" : "TO_DO" });
    } else {
      const test = tests.get(col.id);
      if (finishedTests.has(col.id) && !activeTests.has(col.id)) continue;
      const due = test.closeAt;
      if (!inRange(due, range)) continue;
      pending.push({ id: col.id, classId, kind: col.kind, title: col.title, due, opensAt: test.openAt,
        state: test.status === "CLOSED" || due < now ? "OVERDUE" : test.openAt > now ? "UPCOMING" :
          activeTests.has(col.id) ? "IN_PROGRESS" : "TO_DO" });
    }
  }

  const sessions = new Map(sources.sessions.map((session) => [String(session._id), session]));
  const allEvaluations = publishedEvaluations.flatMap((entry) => {
    const session = sessions.get(entry.sessionId);
    if (!session) return [];
    const occurredAt = session.actualEndAt || session.endDatetime || entry.publishedAt;
    return inRange(occurredAt, range) ? [{ ...entry, occurredAt, sessionTitle: session.title }] : [];
  });
  const comments = [
    ...allEvaluations.map((ev) => ({ id: ev.evaluationId, label: ev.sessionTitle, sessionId: ev.sessionId,
      publishedAt: ev.publishedAt, text: ev.personalComment, mastery: ev.masteryLevel,
      strengths: ev.skillsAchieved.map(({ name }) => name), improvements: ev.improvementAreas, practice: ev.nextPracticeContent })),
    ...sources.reviews.filter((review) => review.reviewType === "PERIODIC" && inRange(review.publishedAt, range))
      .map((review) => reviewContent({ ...review, id: String(review._id) })),
  ].sort((a, b) => +new Date(b.publishedAt) - +new Date(a.publishedAt));

  const final = row.finalSummary?.isFinalized ? row.finalSummary : null;
  const distributions = (field, levels) => {
    const values = allEvaluations.map((item) => item[field]).filter((value) => levels.includes(value));
    if (!values.length) return null;
    return Object.fromEntries(levels.map((level) => [level, values.filter((value) => value === level).length]));
  };
  return {
    id: classId, name: cls.className, courseTitle: cls.courseTitle, teacherName: cls.teacherName || null, status,
    scores: { assignment: row.assignmentAverage10, assessment: row.testAverage10, current: row.finalScore10,
      provisional: row.isProvisional, reason: row.provisionalReason },
    official: final ? { ...reviewContent(final), needsUpdate: final.needsUpdate,
      snapshot: final.metricsSnapshot && { assignment: final.metricsSnapshot.assignmentAverage10,
        assessment: final.metricsSnapshot.testAverage10, score: final.metricsSnapshot.finalScore10,
        attendanceRate: final.metricsSnapshot.attendanceRate } } : null,
    program: completion(sessions.size, sessions.size + upcoming.length),
    assignment: completion([...assignments.keys()].filter((id) => SUBMITTED_ASSIGNMENT.has(submissions.get(id)?.workStatus)).length, assignments.size),
    assessment: completion([...tests.keys()].filter((id) => finishedTests.has(id)).length, tests.size),
    attendance: row.attendance,
    masteryDistribution: distributions("masteryLevel", ["VERY_GOOD", "GOOD_UNDERSTANDING", "AVERAGE", "NEEDS_CONSOLIDATION", "NEEDS_SUPPORT"]),
    attitudeDistribution: distributions("attitudeLevel", ["VERY_ACTIVE", "ACTIVE", "MEETS_REQUIREMENTS", "NEEDS_IMPROVEMENT", "NEEDS_MORE_PRACTICE"]),
    scorePoints: points.sort((a, b) => +new Date(a.date) - +new Date(b.date)),
    skills: ratingSeries(allEvaluations, "SKILL"), objectives: ratingSeries(allEvaluations, "OBJECTIVE"),
    comments: comments.slice(0, 20), pending,
    upcoming: upcoming.filter((session) => inRange(session.startDatetime, range)).map((session) => ({
      id: String(session._id), title: session.title, startsAt: session.startDatetime,
    })),
  };
}

async function getOverview(studentId, query = {}) {
  const range = parseRange(query);
  if (query.subjectId) assertId(query.subjectId, "Môn học không hợp lệ.", "VALIDATION_ERROR");
  if (query.classId) assertId(query.classId, "Lớp học không hợp lệ.", "VALIDATION_ERROR");
  if (query.status && !LEARNING_STATUS.includes(query.status)) throw validationError("Trạng thái học tập không hợp lệ.");
  const roster = await family.childClasses(studentId, { learningDetails: true });
  const classes = roster.filter((cls) => (!query.subjectId || String(cls.subjectId) === query.subjectId) &&
    (!query.classId || String(cls._id) === query.classId) && (!query.status || statusOf(cls) === query.status));
  const now = clock.getNow();
  const [subjects, grades, upcoming, evaluations] = await Promise.all([
    roster.length ? Subject.find({ _id: { $in: roster.map((cls) => cls.subjectId) } }).select("name").lean() : [],
    getStudentClassSummariesForProgress(classes, studentId),
    family.upcomingSessions(studentId, classes, now),
    loadPublishedEvaluations(classes.map(({ _id }) => _id), studentId),
  ]);
  const subjectNames = new Map(subjects.map(({ _id, name }) => [String(_id), name]));
  const bySubject = new Map();
  const schedules = forClass(upcoming);
  const comments = forClass(evaluations);
  for (const cls of classes) {
    const classId = String(cls._id);
    if (!grades.has(classId)) continue;
    const overview = classProgress(cls, grades.get(classId), schedules.get(classId) || [], comments.get(classId) || [], range, now);
    const id = cls.subjectId ? String(cls.subjectId) : null;
    if (!bySubject.has(id)) bySubject.set(id, { id, name: subjectNames.get(id) || "Môn học chưa xác định", classes: [] });
    bySubject.get(id).classes.push(overview);
  }
  return {
    subjects: [...bySubject.values()],
    availableSubjects: [...new Set(roster.map((cls) => String(cls.subjectId)).filter((id) => subjectNames.has(id)))]
      .map((id) => ({ id, name: subjectNames.get(id) })),
    availableClasses: roster.map((cls) => ({ id: String(cls._id), name: cls.className,
      subjectId: cls.subjectId ? String(cls.subjectId) : null })),
    dateRange: { from: query.from || null, to: query.to || null },
  };
}

module.exports = { getOverview, parseRange, inRange };
