const mongoose = require("mongoose");
const { Class, ClassScheduleConsent, RefundCase } = require("../src/models");

async function collectPreflight() {
  const [missingPolicy, managed, invalidRanges, missingCutoff, managedWithoutSnapshot, revisions, pendingConsents, policyRefunds] = await Promise.all([
    Class.countDocuments({ minimumEnrollment: null }),
    Class.countDocuments({ minimumEnrollment: { $gte: 1 } }),
    Class.countDocuments({ minimumEnrollment: { $gte: 1 }, $expr: { $gt: ["$minimumEnrollment", "$capacity"] } }),
    Class.countDocuments({ minimumEnrollment: { $gte: 1 }, status: "OPEN", enrollmentEnd: null }),
    Class.countDocuments({ minimumEnrollment: { $gte: 1 }, status: "OPEN", approvedEnrollmentPolicy: null }),
    Class.countDocuments({ scheduleVersion: { $gt: 0 } }),
    ClassScheduleConsent.countDocuments({ status: "PENDING" }),
    RefundCase.countDocuments({ originKey: { $exists: true } }),
  ]);
  return { missingPolicy, managed, invalidRanges, missingCutoff, managedWithoutSnapshot, revisions, pendingConsents, policyRefunds };
}

if (require.main === module) {
  (async () => {
    const uri = process.env.P106_PREFLIGHT_MONGO_URI;
    if (!uri) throw new Error("Set P106_PREFLIGHT_MONGO_URI to a read-only staging connection");
    await mongoose.connect(uri, { autoIndex: false, autoCreate: false, serverSelectionTimeoutMS: 10000 });
    try {
      const result = await collectPreflight();
      process.stdout.write(JSON.stringify(result, null, 2) + "\n");
      if (result.invalidRanges || result.missingCutoff) process.exitCode = 2;
    } finally {
      await mongoose.disconnect();
    }
  })().catch((error) => {
    console.error("P1-06 preflight could not complete", error.name);
    process.exitCode = 1;
  });
}

module.exports = { collectPreflight };
