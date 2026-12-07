const { AppError } = require("./errors");

const DEFAULT_MINIMUM_ENROLLMENT = 3;
const HOUR_MS = 60 * 60 * 1000;
const DEFAULT_ENROLLMENT_POLICY = Object.freeze({
  cutoffHours: 24, reminderHours: [48, 36], maxReschedules: 1, maxDelayDays: 7, responseHours: 48,
});
const ENROLLMENT_CUTOFF_MS = DEFAULT_ENROLLMENT_POLICY.cutoffHours * HOUR_MS;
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

module.exports = {
  DEFAULT_MINIMUM_ENROLLMENT,
  DEFAULT_ENROLLMENT_POLICY,
  HOUR_MS,
  policyFor,
  ENROLLMENT_CUTOFF_MS,
  hasEnrollmentPolicy,
  enrollmentCutoff,
  firstSessionStart,
  isEnrollmentClosed,
  classEnrollmentWindow,
};
