const mongoose = require("mongoose");
const { Class, Enrollment } = require("../src/models");
const {
  validateV4ClassConstraints,
  resolveClassPolicyVersion,
  getBatchSeatMetrics,
  isV4EnrollmentPolicyEnabled,
  isV4AutoCancelEnabled,
} = require("../src/utils/classEnrollmentPolicy");

/**
 * Inspect existing classes for V3 -> V4 policy compatibility.
 * Safe by default (dry-run read-only). Optional backfill mode only tags missing enrollmentPolicyVersion as "V3"
 * on non-V4 documents without altering capacity, minimumEnrollment, fees, enrollments, or class statuses.
 */
const collectV4Preflight = async (now = new Date()) => {
  const classes = await Class.find({ isDeleted: { $ne: true } })
    .select(
      "className classType status capacity minimumEnrollment enrollmentPolicyVersion approvedEnrollmentPolicy isDemo enrollmentEnd enrolledCount scheduleVersion createdAt"
    )
    .lean();

  const nonDemoOpenOrActive = classes.filter((cls) => !cls.isDemo && ["OPEN", "IN_PROGRESS", "COMPLETED", "PENDING_APPROVAL"].includes(cls.status));
  const seatMetrics = await getBatchSeatMetrics(Enrollment, nonDemoOpenOrActive, now);

  const summary = {
    checkedAt: now.toISOString(),
    flags: {
      V4_ENROLLMENT_POLICY_ENABLED: isV4EnrollmentPolicyEnabled(),
      V4_AUTO_CANCEL_48H_ENABLED: isV4AutoCancelEnabled(),
    },
    totalActiveRecords: classes.length,
    demoClasses: 0,
    missingPolicyVersionField: 0,
    v3ProtectedClasses: 0,
    v4Classes: 0,
    editableDraftsCompatibleWithV4: 0,
    editableDraftsRequiringTeacherUpdateBeforeSubmit: [],
    v4OpenUnderfilledPastCutoff: [],
    v3OpenBelowMinimum: [],
    v4CancelledPendingChoiceCount: 0,
    v4CancelledExpiredChoicePendingCronCount: 0,
  };

  for (const cls of classes) {
    if (cls.isDemo) {
      summary.demoClasses += 1;
      continue;
    }

    if (!cls.enrollmentPolicyVersion) {
      summary.missingPolicyVersionField += 1;
    }

    const version = resolveClassPolicyVersion(cls);
    if (version === "V4") {
      summary.v4Classes += 1;
    } else {
      summary.v3ProtectedClasses += 1;
    }

    if (["DRAFT", "NEED_CHANGES"].includes(cls.status)) {
      const check = validateV4ClassConstraints({
        classType: cls.classType,
        capacity: cls.capacity,
        minimumEnrollment: cls.minimumEnrollment,
        isDemo: cls.isDemo,
      });
      if (check.valid) {
        summary.editableDraftsCompatibleWithV4 += 1;
      } else {
        summary.editableDraftsRequiringTeacherUpdateBeforeSubmit.push({
          classId: String(cls._id),
          className: cls.className,
          status: cls.status,
          classType: cls.classType,
          capacity: cls.capacity,
          minimumEnrollment: cls.minimumEnrollment,
          currentPolicyVersion: version,
          issues: check.errors.map((err) => err.code),
        });
      }
      continue;
    }

    if (cls.status === "OPEN" && cls.enrollmentEnd && new Date(cls.enrollmentEnd) <= now) {
      const metrics = seatMetrics.get(String(cls._id));
      const min = metrics ? metrics.minimumEnrollment : cls.minimumEnrollment;
      const confirmed = metrics ? metrics.confirmedCount : 0;
      if (min != null && confirmed < min) {
        const entry = {
          classId: String(cls._id),
          className: cls.className,
          policyVersion: version,
          confirmedCount: confirmed,
          minimumEnrollment: min,
          enrollmentEnd: cls.enrollmentEnd,
        };
        if (version === "V4") summary.v4OpenUnderfilledPastCutoff.push(entry);
        else summary.v3OpenBelowMinimum.push(entry);
      }
    }
  }

  summary.v4CancelledPendingChoiceCount = await Enrollment.countDocuments({
    enrollmentStatus: "CANCELLED",
    cancellationChoiceStatus: "PENDING_CHOICE",
  });
  summary.v4CancelledExpiredChoicePendingCronCount = await Enrollment.countDocuments({
    enrollmentStatus: "CANCELLED",
    cancellationChoiceStatus: "PENDING_CHOICE",
    cancellationChoiceDeadlineAt: { $lte: now },
  });

  return summary;
};

/**
 * Idempotently tag legacy documents missing `enrollmentPolicyVersion` as `"V3"`.
 * Skipped unless `dryRun === false`. Never modifies fee, capacity, minimumEnrollment, or status.
 */
const runV4MigrationPreflight = async ({ dryRun = true } = {}) => {
  const before = await collectV4Preflight();
  if (dryRun) {
    return { dryRun: true, modifiedCount: 0, report: before };
  }

  const updateResult = await Class.updateMany(
    {
      $or: [{ enrollmentPolicyVersion: { $exists: false } }, { enrollmentPolicyVersion: null }],
    },
    { $set: { enrollmentPolicyVersion: "V3" } }
  );

  const after = await collectV4Preflight();
  return {
    dryRun: false,
    modifiedCount: updateResult.modifiedCount || 0,
    report: after,
  };
};

if (require.main === module) {
  (async () => {
    const args = process.argv.slice(2);
    const apply = args[0] === "--apply-backfill-v3";
    if (args.length > 1 || (args.length === 1 && !apply && args[0] !== "--dry-run")) {
      throw new Error("Use --dry-run (default) or --apply-backfill-v3.");
    }
    const uri = process.env.MONGODB_URI;
    if (!uri) throw new Error("Set MONGODB_URI explicitly for the intended preflight database.");
    await mongoose.connect(uri, { autoIndex: false, autoCreate: false });
    try {
      if (apply) {
        const { assertMigrationAllowed } = require("./migrationPreflight");
        assertMigrationAllowed({ dbName: mongoose.connection.name, connectionUri: uri });
      }
      const result = await runV4MigrationPreflight({ dryRun: !apply });
      console.log(JSON.stringify(result, null, 2));
    } finally {
      await mongoose.disconnect();
    }
  })().catch((err) => {
    console.error("[v4EnrollmentPreflight] Failed:", err.message);
    process.exitCode = 1;
  });
}

module.exports = { collectV4Preflight, runV4MigrationPreflight };
