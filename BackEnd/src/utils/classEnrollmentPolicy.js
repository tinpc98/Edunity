const { AppError } = require("./errors");

const DEFAULT_MINIMUM_ENROLLMENT = 5;
const V4_MINIMUM_ENROLLMENT = 5;
const V4_CAPACITY_RANGES = Object.freeze({
  PAID: Object.freeze({ min: 5, max: 20 }),
  FREE: Object.freeze({ min: 5, max: 35 }),
});
const V4_HOLD_MINUTES = 10;
const HOUR_MS = 60 * 60 * 1000;
const DEFAULT_ENROLLMENT_POLICY = Object.freeze({
  cutoffHours: 24, reminderHours: [48, 36], maxReschedules: 1, responseHours: 48,
});
const ENROLLMENT_CUTOFF_MS = DEFAULT_ENROLLMENT_POLICY.cutoffHours * HOUR_MS;

const isV4EnrollmentPolicyEnabled = () =>
  String(process.env.V4_ENROLLMENT_POLICY_ENABLED || "").trim().toLowerCase() === "true";

const isV4AutoCancelEnabled = () =>
  String(process.env.V4_AUTO_CANCEL_48H_ENABLED || "").trim().toLowerCase() === "true";

const resolveClassPolicyVersion = (cls) =>
  cls && cls.enrollmentPolicyVersion === "V4" ? "V4" : "V3";

const isV4Class = (cls) =>
  Boolean(cls && !cls.isDemo && resolveClassPolicyVersion(cls) === "V4");

// FIX 25.1: the fixed minimum of five also applies to V3 classes created after
// the default changed. Keep feature flags scoped to policy rollout; they do not
// re-enable the old underfilled CONTINUE path for these classes.
const isFixedMinimumEnrollmentClass = (cls) =>
  Boolean(cls && !cls.isDemo && (isV4Class(cls) || Number(cls.minimumEnrollment) === V4_MINIMUM_ENROLLMENT));

const shouldEnforceV4OnClass = (cls) =>
  isV4Class(cls) ||
  Boolean(
    cls &&
      !cls.isDemo &&
      isV4EnrollmentPolicyEnabled() &&
      ["DRAFT", "NEED_CHANGES"].includes(cls.status)
  );

const getV4CapacityRange = (classType) =>
  classType === "FREE" ? V4_CAPACITY_RANGES.FREE : V4_CAPACITY_RANGES.PAID;

/** Validate V4 fixed minimum (5) and PAID/FREE capacity bounds. Exempts demo classes. */
const validateV4ClassConstraints = ({ classType, capacity, minimumEnrollment, isDemo = false }) => {
  if (isDemo) return { valid: true, errors: [] };
  const errors = [];
  if (!["FREE", "PAID"].includes(classType)) {
    errors.push({
      code: "VALIDATION_ERROR",
      field: "classType",
      message: "Loại lớp phải là trả phí hoặc miễn phí.",
    });
    return { valid: false, errors };
  }
  const { min, max } = getV4CapacityRange(classType);
  if (!Number.isInteger(minimumEnrollment) || minimumEnrollment !== V4_MINIMUM_ENROLLMENT) {
    errors.push({
      code: "V4_MINIMUM_LOCKED",
      field: "minimumEnrollment",
      message: `Sĩ số tối thiểu của lớp học là cố định ${V4_MINIMUM_ENROLLMENT} học sinh.`,
      expected: V4_MINIMUM_ENROLLMENT,
    });
  }
  if (!Number.isInteger(capacity) || capacity < min || capacity > max) {
    const typeLabel = classType === "FREE" ? "miễn phí" : "trả học phí";
    errors.push({
      code: "V4_CAPACITY_OUT_OF_RANGE",
      field: "capacity",
      message: `Lớp ${typeLabel} phải có sĩ số tối đa từ ${min} đến ${max} học sinh.`,
      min,
      max,
    });
  }
  return { valid: errors.length === 0, errors };
};

const assertV4ClassConstraints = (cls) => {
  const { valid, errors } = validateV4ClassConstraints(cls || {});
  if (!valid && errors.length > 0) {
    const primary = errors[0];
    throw new AppError(primary.message, primary.code, 400, { errors });
  }
};

const buildTeacherPolicyConfig = (holdMinutes = V4_HOLD_MINUTES) => {
  const v4PolicyEnabled = isV4EnrollmentPolicyEnabled();
  const v4AutoCancelEnabled = isV4AutoCancelEnabled();
  return {
    policyVersion: v4PolicyEnabled ? "V4" : "V3",
    v4PolicyEnabled,
    v4AutoCancelEnabled,
    cutoffHours: DEFAULT_ENROLLMENT_POLICY.cutoffHours,
    holdMinutes: v4PolicyEnabled ? V4_HOLD_MINUTES : holdMinutes,
    limits: v4PolicyEnabled
      ? {
          PAID: {
            minimumEnrollment: V4_MINIMUM_ENROLLMENT,
            minimumFixed: true,
            minCapacity: V4_CAPACITY_RANGES.PAID.min,
            maxCapacity: V4_CAPACITY_RANGES.PAID.max,
          },
          FREE: {
            minimumEnrollment: V4_MINIMUM_ENROLLMENT,
            minimumFixed: true,
            minCapacity: V4_CAPACITY_RANGES.FREE.min,
            maxCapacity: V4_CAPACITY_RANGES.FREE.max,
          },
        }
      : {
          PAID: {
            minimumEnrollment: DEFAULT_MINIMUM_ENROLLMENT,
            minimumFixed: true,
            minCapacity: DEFAULT_MINIMUM_ENROLLMENT,
            maxCapacity: null,
          },
          FREE: {
            minimumEnrollment: DEFAULT_MINIMUM_ENROLLMENT,
            minimumFixed: true,
            minCapacity: DEFAULT_MINIMUM_ENROLLMENT,
            maxCapacity: null,
          },
        },
  };
};

const policyFor = (cls) => cls.approvedEnrollmentPolicy || DEFAULT_ENROLLMENT_POLICY;
const hasEnrollmentPolicy = (cls) => Number.isInteger(cls.minimumEnrollment);
const enrollmentCutoff = (firstSessionAt, policy = DEFAULT_ENROLLMENT_POLICY) =>
  new Date(new Date(firstSessionAt).getTime() - policy.cutoffHours * HOUR_MS);
const firstSessionStart = (sessions) => sessions.reduce(
  (first, item) => (!first || item.startDatetime < first ? item.startDatetime : first), null
);
const isEnrollmentClosed = (cls, now) => hasEnrollmentPolicy(cls)
  ? !cls.enrollmentEnd || cls.enrollmentEnd <= now
  : Boolean(cls.enrollmentEnd && cls.enrollmentEnd < now);

const classEnrollmentWindow = (cls, sessions, now) => {
  if (!hasEnrollmentPolicy(cls) || !sessions.length) return null;
  const firstSessionAt = firstSessionStart(sessions);
  const cutoff = enrollmentCutoff(firstSessionAt, policyFor(cls));
  if (cls.enrollmentStart >= cutoff || now >= cutoff) {
    throw new AppError("Thời điểm chốt tuyển sinh phải sau ngày mở tuyển sinh và còn ở tương lai.", "CLASS_ENROLLMENT_CUTOFF_INVALID", 400);
  }
  return cutoff;
};

/**
 * Compute uniform seat breakdown distinguishing confirmed registrations from temporary payment holds.
 * Never counts PENDING_PAYMENT holds toward confirmedCount / readiness to start.
 */
const computeSeatMetrics = (cls, { confirmedCount = 0, reservedCount = 0, now = new Date() } = {}) => {
  const capacity = Math.max(0, Number(cls?.capacity || 0));
  const confirmed = Math.max(0, Number(confirmedCount || 0));
  const reserved = Math.max(0, Number(reservedCount || 0));
  const occupiedCount = confirmed + reserved;
  // Guard with Class.enrolledCount so atomic seat-limit checks and synthetic tests stay consistent.
  const storedOccupied = Math.max(0, Number(cls?.enrolledCount || 0));
  const effectiveOccupied = Math.max(occupiedCount, storedOccupied);
  const availableCount = Math.max(0, capacity - effectiveOccupied);
  const effectiveMinimum = cls?.isDemo
    ? null
    : (isV4Class(cls)
        ? V4_MINIMUM_ENROLLMENT
        : (Number.isInteger(cls?.minimumEnrollment) ? cls.minimumEnrollment : null));
  const missingToMinimum = effectiveMinimum != null ? Math.max(0, effectiveMinimum - confirmed) : 0;
  const isReadyToStart = effectiveMinimum != null ? confirmed >= effectiveMinimum : true;
  const isFull = availableCount <= 0;
  const closed = isEnrollmentClosed(cls || {}, now);
  const notOpenYet = Boolean(cls?.enrollmentStart && new Date(cls.enrollmentStart) > now);
  const v4EnrollmentBlocked = Boolean(isV4Class(cls) && !isV4AutoCancelEnabled());
  const enrollmentOpen =
    cls?.status === "OPEN" && !notOpenYet && !closed && !isFull && !v4EnrollmentBlocked;
  const cutoffPassed = Boolean(cls?.enrollmentEnd && new Date(cls.enrollmentEnd) <= now);
  const underfilledAtCutoff = Boolean(
    !cls?.isDemo &&
      cls?.status === "OPEN" &&
      cutoffPassed &&
      effectiveMinimum != null &&
      confirmed < effectiveMinimum
  );

  let enrollmentState = "OPEN_ENROLLING";
  if (cls?.status === "CANCELLED") enrollmentState = "CANCELLED";
  else if (cls?.status === "COMPLETED") enrollmentState = "COMPLETED";
  else if (cls?.status === "IN_PROGRESS") enrollmentState = "IN_PROGRESS";
  else if (cls?.status !== "OPEN") enrollmentState = "CLOSED";
  else if (notOpenYet) enrollmentState = "NOT_OPEN_YET";
  else if (closed) enrollmentState = "CLOSED";
  else if (isFull) enrollmentState = "FULL";
  else if (effectiveMinimum != null && isReadyToStart) enrollmentState = "READY_TO_START";
  else if (effectiveMinimum != null) enrollmentState = "UNDERFILLED";

  return {
    enrollmentPolicyVersion: resolveClassPolicyVersion(cls),
    confirmedCount: confirmed,
    reservedCount: reserved,
    occupiedCount,
    availableCount,
    remaining: availableCount,
    capacity,
    minimumEnrollment: effectiveMinimum,
    missingToMinimum,
    isReadyToStart,
    isFull,
    enrollmentOpen,
    v4EnrollmentBlocked,
    cutoffPassed,
    underfilledAtCutoff,
    enrollmentState,
  };
};

/** Single-query aggregate seat metrics across multiple classes to avoid N+1 database calls. */
const getBatchSeatMetrics = async (EnrollmentModel, classes, now = new Date()) => {
  const result = new Map();
  if (!Array.isArray(classes) || classes.length === 0) return result;
  const ids = classes.map((cls) => cls._id).filter(Boolean);
  const rows = await EnrollmentModel.aggregate([
    {
      $match: {
        classId: { $in: ids },
        enrollmentStatus: { $in: ["CONFIRMED", "PENDING_PAYMENT"] },
      },
    },
    {
      $group: {
        _id: {
          classId: "$classId",
          status: "$enrollmentStatus",
          scheduleVersion: "$scheduleVersion",
        },
        count: { $sum: 1 },
        activeHoldCount: {
          $sum: {
            $cond: [
              {
                $and: [
                  { $eq: ["$enrollmentStatus", "PENDING_PAYMENT"] },
                  { $gt: ["$holdExpiresAt", now] },
                ],
              },
              1,
              0,
            ],
          },
        },
      },
    },
  ]);

  const byClass = new Map();
  for (const row of rows) {
    const key = String(row._id.classId);
    if (!byClass.has(key)) byClass.set(key, []);
    byClass.get(key).push(row);
  }

  for (const cls of classes) {
    const key = String(cls._id);
    const classRows = byClass.get(key) || [];
    const targetVersion = Number(cls.scheduleVersion || 0);
    let confirmedCount = 0;
    let reservedCount = 0;
    for (const row of classRows) {
      if (targetVersion > 0 && row._id.scheduleVersion !== targetVersion) continue;
      if (row._id.status === "CONFIRMED") confirmedCount += row.count;
      else if (row._id.status === "PENDING_PAYMENT") reservedCount += row.activeHoldCount;
    }
    result.set(key, computeSeatMetrics(cls, { confirmedCount, reservedCount, now }));
  }
  return result;
};

module.exports = {
  DEFAULT_MINIMUM_ENROLLMENT,
  V4_MINIMUM_ENROLLMENT,
  V4_CAPACITY_RANGES,
  V4_HOLD_MINUTES,
  DEFAULT_ENROLLMENT_POLICY,
  HOUR_MS,
  policyFor,
  ENROLLMENT_CUTOFF_MS,
  hasEnrollmentPolicy,
  enrollmentCutoff,
  firstSessionStart,
  isEnrollmentClosed,
  classEnrollmentWindow,
  isV4EnrollmentPolicyEnabled,
  isV4AutoCancelEnabled,
  resolveClassPolicyVersion,
  isV4Class,
  isFixedMinimumEnrollmentClass,
  shouldEnforceV4OnClass,
  getV4CapacityRange,
  validateV4ClassConstraints,
  assertV4ClassConstraints,
  buildTeacherPolicyConfig,
  computeSeatMetrics,
  getBatchSeatMetrics,
};
