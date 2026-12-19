// EDU-CORE-P2-01: one source for Home class eligibility, teacher reputation and class recommendation ranking.
const mongoose = require("mongoose");
const { Class, Course, Enrollment, Review, User } = require("../models");
const { CLASS_NOT_FOUND, FORBIDDEN } = require("../utils/errors");
const {
  hasEnrollmentPolicy,
  isEnrollmentClosed,
  isV4Class,
  isV4AutoCancelEnabled,
  getBatchSeatMetrics,
  HOUR_MS,
} = require("../utils/classEnrollmentPolicy");
const { toPublic } = require("../utils/publicView");

const NOT_DELETED = { isDeleted: { $ne: true } };

const RECOMMENDATION_CONFIG = Object.freeze({
  reputation: { priorRating: 4.0, priorWeight: 5 }, // Bayesian C and M
  weights: { reputation: 0.4, urgency: 0.3, need: 0.2, freshness: 0.1 },
  urgencyWindowHours: 168,
  freshnessWindowHours: 168,
  homeLimit: 8,
  perTeacherLimit: 2,
});

const INELIGIBLE_REASONS = Object.freeze({
  NOT_APPROVED: "Lớp đang chờ Admin phê duyệt hoặc chưa được phê duyệt.",
  CANCELLED: "Lớp đã bị hủy.",
  ENROLLMENT_SUSPENDED: "Lớp đang có yêu cầu hủy, tạm dừng tuyển sinh.",
  STARTED: "Lớp đã khai giảng.",
  COURSE_INACTIVE: "Khóa học chuẩn không còn hoạt động.",
  TEACHER_INACTIVE: "Tài khoản giáo viên không ở trạng thái hoạt động hợp lệ.",
  ENROLLMENT_NOT_STARTED: "Chưa đến thời điểm mở tuyển sinh.",
  ENROLLMENT_CLOSED: "Đã hết hạn tuyển sinh.",
  FULL: "Lớp đã hết chỗ.",
  INVALID_SCHEDULE: "Lớp chưa có lịch học hợp lệ.",
});

const clamp = (value, min = 0, max = 100) => (Number.isFinite(value) ? Math.min(max, Math.max(min, value)) : min);
const toTime = (value) => {
  const time = value ? new Date(value).getTime() : NaN;
  return Number.isFinite(time) ? time : null;
};

// Same rule the public catalog has always used: a class starting today (Vietnam time) is still "upcoming".
const upcomingStartCutoff = (now = new Date()) => {
  const tzOffsetMs = 420 * 60 * 1000; // UTC+7
  const localNow = new Date(now.getTime() + tzOffsetMs);
  const startOfTodayUtc = new Date(
    Date.UTC(localNow.getUTCFullYear(), localNow.getUTCMonth(), localNow.getUTCDate()) - tzOffsetMs
  );
  return process.env.NODE_ENV === "test" && process.env.ALLOW_SAME_DAY_CLASS_START !== "true" ? now : startOfTodayUtc;
};

// --- P2-01B: teacher reputation -------------------------------------------------------------

const weightedRating = (average, count, { priorRating, priorWeight } = RECOMMENDATION_CONFIG.reputation) => {
  const v = Number.isFinite(count) && count > 0 ? count : 0;
  const r = Number.isFinite(average) ? average : 0;
  return v === 0 ? priorRating : (r * v + priorRating * priorWeight) / (v + priorWeight);
};

const reputationScore = (average, count) => clamp(((weightedRating(average, count) - 1) / 4) * 100);

/**
 * Valid reviews per teacher: visible (not hidden/deleted), backed by an enrollment of that student in that class
 * that is still CONFIRMED/COMPLETED, on a class the teacher actually owns, not written by the teacher,
 * one per (class, student). createReview already enforces attendance and one review per enrollment.
 */
const getTeacherRatingStats = async (teacherIds) => {
  const ids = [...new Set(teacherIds.map(String))].filter(mongoose.isValidObjectId).map((id) => new mongoose.Types.ObjectId(id));
  if (!ids.length) return new Map();
  const rows = await Review.aggregate([
    { $match: { teacherId: { $in: ids }, isDeleted: { $ne: true }, isHidden: { $ne: true } } },
    { $match: { $expr: { $ne: ["$studentId", "$teacherId"] } } },
    { $lookup: { from: Enrollment.collection.name, localField: "enrollmentId", foreignField: "_id", as: "enrollment" } },
    { $unwind: "$enrollment" },
    { $lookup: { from: Class.collection.name, localField: "classId", foreignField: "_id", as: "cls" } },
    { $unwind: "$cls" },
    {
      $match: {
        "enrollment.enrollmentStatus": { $in: ["CONFIRMED", "COMPLETED"] },
        $expr: {
          $and: [
            { $eq: ["$enrollment.studentId", "$studentId"] },
            { $eq: ["$enrollment.classId", "$classId"] },
            { $eq: ["$cls.teacherId", "$teacherId"] },
          ],
        },
      },
    },
    { $sort: { updatedAt: -1, _id: -1 } },
    { $group: { _id: { teacherId: "$teacherId", classId: "$classId", studentId: "$studentId" }, rating: { $first: "$rating" } } },
    { $group: { _id: "$_id.teacherId", average: { $avg: "$rating" }, count: { $sum: 1 } } },
  ]);
  const stats = new Map(ids.map((id) => [id.toString(), { ratingAverage: 0, ratingCount: 0 }]));
  for (const row of rows) stats.set(row._id.toString(), { ratingAverage: row.average, ratingCount: row.count });
  return stats;
};

const describeReputation = ({ ratingAverage, ratingCount }) => ({
  ratingAverage: ratingCount > 0 ? Math.round(ratingAverage * 100) / 100 : 0,
  ratingCount,
  hasRatings: ratingCount > 0,
  weightedRating: weightedRating(ratingAverage, ratingCount),
  reputationScore: reputationScore(ratingAverage, ratingCount),
});

// --- P2-01A: eligibility --------------------------------------------------------------------

/** Every reason a class cannot be shown on Home right now; empty = eligible. Mirrors createEnrollment's checks. */
const ineligibilityReasons = (
  cls,
  { courseActive, teacherActive },
  now = new Date(),
  { includeUpcomingEnrollment = false } = {}
) => {
  const reasons = [];
  if (cls.isDeleted || cls.status === "CANCELLED") reasons.push("CANCELLED");
  else if (["IN_PROGRESS", "COMPLETED"].includes(cls.status)) reasons.push("STARTED");
  else if (cls.status !== "OPEN") reasons.push("NOT_APPROVED");
  if (cls.status === "OPEN" && cls.enrollmentPlan?.action === "CANCEL" && ["CHOSEN", "PENDING", "APPROVED"].includes(cls.enrollmentPlan.status)) {
    reasons.push("ENROLLMENT_SUSPENDED");
  }
  if (isV4Class(cls) && !isV4AutoCancelEnabled()) {
    reasons.push("V4_ENROLLMENT_NOT_READY");
  }
  if (!courseActive) reasons.push("COURSE_INACTIVE");
  if (!teacherActive) reasons.push("TEACHER_INACTIVE");
  if (!includeUpcomingEnrollment && cls.enrollmentStart && now < new Date(cls.enrollmentStart)) {
    reasons.push("ENROLLMENT_NOT_STARTED");
  }
  if (isEnrollmentClosed(cls, now)) reasons.push("ENROLLMENT_CLOSED");
  if (!(Number(cls.enrolledCount) < Number(cls.capacity))) reasons.push("FULL");
  if (!cls.schedule?.length || toTime(cls.startDate) === null) reasons.push("INVALID_SCHEDULE");
  else if (cls.status === "OPEN" && new Date(cls.startDate) < upcomingStartCutoff(now)) reasons.push("STARTED");
  return [...new Set(reasons)];
};

// --- P2-01C: recommendation score -----------------------------------------------------------

const urgencyScore = (enrollmentEnd, now, windowHours = RECOMMENDATION_CONFIG.urgencyWindowHours) => {
  const end = toTime(enrollmentEnd);
  if (end === null) return 0; // legacy class without a deadline
  return clamp(100 * (1 - (end - now.getTime()) / HOUR_MS / windowHours));
};

const needScore = (confirmedCount, minimumEnrollment) => {
  if (!Number.isInteger(minimumEnrollment) || minimumEnrollment < 1 || !Number.isFinite(confirmedCount)) return 0;
  return confirmedCount < minimumEnrollment ? clamp((confirmedCount / minimumEnrollment) * 100) : 0;
};

/** Enrollment opens at approval (reviewedAt) or at enrollmentStart if later. Never updatedAt: edits must not refresh it. */
const enrollmentOpenedAt = (cls) => {
  const times = [toTime(cls.reviewedAt), toTime(cls.enrollmentStart)].filter((t) => t !== null);
  return times.length ? new Date(Math.max(...times)) : null;
};

const freshnessScore = (openedAt, now, windowHours = RECOMMENDATION_CONFIG.freshnessWindowHours) => {
  const opened = toTime(openedAt);
  if (opened === null) return 0;
  return clamp(100 * (1 - (now.getTime() - opened) / HOUR_MS / windowHours));
};

const scoreBreakdown = ({ reputation, urgency, need, freshness }, weights = RECOMMENDATION_CONFIG.weights) => {
  const parts = {
    reputation: { score: reputation, weight: weights.reputation, points: reputation * weights.reputation },
    urgency: { score: urgency, weight: weights.urgency, points: urgency * weights.urgency },
    need: { score: need, weight: weights.need, points: need * weights.need },
    freshness: { score: freshness, weight: weights.freshness, points: freshness * weights.freshness },
  };
  const total = clamp(Object.values(parts).reduce((sum, part) => sum + part.points, 0));
  return { parts, total };
};

const compareRanked = (a, b) =>
  b.recommendationScore - a.recommendationScore ||
  b.reputationScore - a.reputationScore ||
  (toTime(a.cls.startDate) ?? Infinity) - (toTime(b.cls.startDate) ?? Infinity) ||
  String(a.cls._id).localeCompare(String(b.cls._id));

// Home explicitly prioritizes the teacher's real review average, then the number of valid reviews.
const compareHomePriority = (a, b) =>
  (b.reputation?.ratingAverage || 0) - (a.reputation?.ratingAverage || 0) ||
  (b.reputation?.ratingCount || 0) - (a.reputation?.ratingCount || 0) ||
  compareRanked(a, b);

const rankForHome = (ranked) => [...ranked].sort(compareHomePriority);

/** Eligibility + scores for every class given, in 4 queries regardless of how many classes (no N+1). */
const evaluateClasses = async (classes, now = new Date(), options = {}) => {
  if (!classes.length) return [];
  const [activeCourseIds, activeTeachers, ratingStats, seatMetricsMap] = await Promise.all([
    Course.distinct("_id", { _id: { $in: classes.map((c) => c.courseId) }, status: "ACTIVE", ...NOT_DELETED }),
    User.distinct("_id", {
      _id: { $in: classes.map((c) => c.teacherId) }, role: "TEACHER", status: "ACTIVE",
      "teacherProfile.verificationStatus": "VERIFIED", ...NOT_DELETED,
    }),
    getTeacherRatingStats(classes.map((c) => c.teacherId)),
    getBatchSeatMetrics(Enrollment, classes, now),
  ]);
  const courseSet = new Set(activeCourseIds.map(String));
  const teacherSet = new Set(activeTeachers.map(String));

  return classes.map((cls) => {
    const reputation = describeReputation(ratingStats.get(String(cls.teacherId)) || { ratingAverage: 0, ratingCount: 0 });
    const seatMetrics = seatMetricsMap.get(String(cls._id));
    const confirmedCount = seatMetrics ? seatMetrics.confirmedCount : null;
    const { parts, total } = scoreBreakdown({
      reputation: reputation.reputationScore,
      urgency: urgencyScore(cls.enrollmentEnd, now),
      need: hasEnrollmentPolicy(cls) ? needScore(confirmedCount, cls.minimumEnrollment) : 0,
      freshness: freshnessScore(enrollmentOpenedAt(cls), now),
    });
    return {
      cls,
      reasons: ineligibilityReasons(
        cls,
        { courseActive: courseSet.has(String(cls.courseId)), teacherActive: teacherSet.has(String(cls.teacherId)) },
        now,
        options
      ),
      reputation,
      reputationScore: reputation.reputationScore,
      confirmedCount: confirmedCount ?? null,
      seatMetrics,
      parts,
      recommendationScore: total,
    };
  });
};

/**
 * Eligible classes matching `query`, ranked best first. Ranking happens on the full set, before any limit or page.
 * shortcut: loads every OPEN class matching the query into memory; move scoring into an aggregation if OPEN classes reach the tens of thousands.
 */
const rankEligibleClasses = async (query = {}, now = new Date(), options = {}) => {
  // The caller's own status filter may narrow further; eligibility still requires OPEN
  const classes = await Class.find({ status: "OPEN", ...NOT_DELETED, ...query }).lean();
  const evaluated = await evaluateClasses(classes, now, options);
  return evaluated.filter((item) => item.reasons.length === 0).sort(compareRanked);
};

/** Home "Lớp học đề xuất": top N, at most K per teacher. `capped` = classes skipped only because of K. */
const selectRecommended = (ranked, { limit = RECOMMENDATION_CONFIG.homeLimit, perTeacher = RECOMMENDATION_CONFIG.perTeacherLimit } = {}) => {
  const selected = [];
  const capped = new Set();
  const perTeacherCount = new Map();
  const selectedIds = new Set();
  const selectedSubjects = new Set();
  const selectedGrades = new Set();
  const originalOrder = new Map(ranked.map((item, index) => [String(item.cls._id), index]));

  const canSelect = (item) => (perTeacherCount.get(String(item.cls.teacherId)) || 0) < perTeacher;
  const select = (item) => {
    const id = String(item.cls._id);
    if (selectedIds.has(id) || selected.length >= limit) return false;
    const teacherId = String(item.cls.teacherId);
    const used = perTeacherCount.get(teacherId) || 0;
    if (used >= perTeacher) return false;
    selectedIds.add(id);
    perTeacherCount.set(teacherId, used + 1);
    if (item.cls.subjectId) selectedSubjects.add(String(item.cls.subjectId));
    if (item.cls.gradeLevel) selectedGrades.add(String(item.cls.gradeLevel));
    selected.push(item);
    return true;
  };

  // If both price types are available, reserve one of each before filling the remaining slots.
  for (const classType of ["FREE", "PAID"]) {
    const candidate = ranked.find((item) => item.cls.classType === classType && !selectedIds.has(String(item.cls._id)) && canSelect(item));
    if (candidate) select(candidate);
  }

  // Prefer new teachers, subjects and grades before allowing repeats in those dimensions.
  for (const item of ranked) {
    if (selected.length >= limit) break;
    const subjectId = item.cls.subjectId ? String(item.cls.subjectId) : null;
    const gradeLevel = item.cls.gradeLevel ? String(item.cls.gradeLevel) : null;
    const addsVariety = !perTeacherCount.has(String(item.cls.teacherId)) ||
      (subjectId && !selectedSubjects.has(subjectId)) ||
      (gradeLevel && !selectedGrades.has(gradeLevel));
    if (!selectedIds.has(String(item.cls._id)) && canSelect(item) && addsVariety) select(item);
  }

  // Fill any remaining slots while retaining the per-teacher limit.
  for (const item of ranked) {
    if (selected.length >= limit) break;
    if (selectedIds.has(String(item.cls._id))) continue;
    if (canSelect(item)) select(item);
    else capped.add(String(item.cls._id));
  }

  selected.sort((a, b) => originalOrder.get(String(a.cls._id)) - originalOrder.get(String(b.cls._id)));
  return { selected, capped };
};

// Public card fields: the teacher's real rating only. Internal scores never leave the server here.
const toPublicRanked = (item) => ({
  ...toPublic(item.cls),
  ...(item.seatMetrics || {}),
  confirmedCount: item.confirmedCount ?? undefined,
  teacherRatingAverage: item.reputation.ratingAverage,
  teacherRatingCount: item.reputation.ratingCount,
});

const getRecommendedClasses = async (now = new Date()) => {
  const { selected } = selectRecommended(rankForHome(await rankEligibleClasses({}, now, { includeUpcomingEnrollment: true })));
  return { items: selected.map(toPublicRanked), total: selected.length };
};

const round1 = (value) => Math.round(value * 10) / 10;

// P2-01F: owner-only explanation, built from the same ranking and selection as Home.
const getClassRecommendationStatus = async (teacherId, classId, now = new Date()) => {
  if (!mongoose.isValidObjectId(classId)) throw CLASS_NOT_FOUND();
  const cls = await Class.findOne({ _id: classId, ...NOT_DELETED }).lean();
  if (!cls) throw CLASS_NOT_FOUND();
  if (String(cls.teacherId) !== String(teacherId)) throw FORBIDDEN();

  const [own] = await evaluateClasses([cls], now, { includeUpcomingEnrollment: true });
  let state = "INELIGIBLE";
  let notSelectedReason = null;
  if (own.reasons.length === 0) {
    const { selected, capped } = selectRecommended(
      rankForHome(await rankEligibleClasses({}, now, { includeUpcomingEnrollment: true }))
    );
    if (selected.some((item) => String(item.cls._id) === String(cls._id))) state = "RECOMMENDED";
    else {
      state = "ELIGIBLE_NOT_SELECTED";
      notSelectedReason = capped.has(String(cls._id)) ? "TEACHER_LIMIT" : "LOW_SCORE";
    }
  }
  const { weights } = RECOMMENDATION_CONFIG;
  const part = (key) => ({ score: round1(own.parts[key].score), points: round1(own.parts[key].points), maxPoints: weights[key] * 100 });
  return {
    classId: cls._id.toString(),
    state,
    eligible: own.reasons.length === 0,
    reasons: own.reasons.map((code) => ({ code, message: INELIGIBLE_REASONS[code] })),
    notSelectedReason,
    teacherRating: {
      ratingAverage: own.reputation.ratingAverage,
      ratingCount: own.reputation.ratingCount,
      hasRatings: own.reputation.hasRatings,
    },
    reputationScore: round1(own.reputationScore),
    breakdown: {
      reputation: part("reputation"),
      urgency: part("urgency"),
      need: part("need"),
      freshness: part("freshness"),
    },
    recommendationScore: round1(own.recommendationScore),
    minimumEnrollment: hasEnrollmentPolicy(cls) ? cls.minimumEnrollment : null,
    confirmedCount: own.confirmedCount,
    limits: { homeLimit: RECOMMENDATION_CONFIG.homeLimit, perTeacherLimit: RECOMMENDATION_CONFIG.perTeacherLimit },
    evaluatedAt: now,
  };
};

module.exports = {
  RECOMMENDATION_CONFIG,
  INELIGIBLE_REASONS,
  upcomingStartCutoff,
  weightedRating,
  reputationScore,
  getTeacherRatingStats,
  describeReputation,
  ineligibilityReasons,
  urgencyScore,
  needScore,
  enrollmentOpenedAt,
  freshnessScore,
  scoreBreakdown,
  compareRanked,
  rankForHome,
  evaluateClasses,
  rankEligibleClasses,
  selectRecommended,
  toPublicRanked,
  getRecommendedClasses,
  getClassRecommendationStatus,
};
