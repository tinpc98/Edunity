const mongoose = require("mongoose");
const Review = require("../src/models/Review");

const LEGACY_INDEX = "enrollmentId_1";
const REVIEWER_INDEX = "unique_review_per_reviewer_student_class";
const reviewerKey = { reviewerId: 1, studentId: 1, classId: 1 };

async function inspect() {
  const indexes = await Review.collection.indexes();
  const duplicates = await Review.aggregate([
    { $match: { reviewerId: { $type: "objectId" } } },
    { $group: { _id: { reviewerId: "$reviewerId", studentId: "$studentId", classId: "$classId" }, count: { $sum: 1 } } },
    { $match: { count: { $gt: 1 } } },
    { $count: "count" },
  ]);
  return {
    database: mongoose.connection.name,
    legacyEnrollmentIndex: indexes.some((index) => index.name === LEGACY_INDEX && index.unique && JSON.stringify(index.key) === JSON.stringify({ enrollmentId: 1 })),
    reviewerIndexReady: indexes.some((index) => index.name === REVIEWER_INDEX && index.unique),
    duplicateReviewerGroups: duplicates[0]?.count || 0,
  };
}

async function apply(dbName) {
  if (!dbName || mongoose.connection.name !== dbName) throw new Error("Confirm the exact connected database with --db=<name>.");
  const before = await inspect();
  if (before.duplicateReviewerGroups) throw new Error("Resolve duplicate reviewer, student and class reviews before changing indexes.");
  const indexes = await Review.collection.indexes();
  const conflicting = indexes.filter((index) => index.unique && JSON.stringify(index.key) === JSON.stringify({ enrollmentId: 1 }) && index.name !== LEGACY_INDEX);
  if (conflicting.length) throw new Error(`Unexpected unique enrollment indexes: ${conflicting.map((index) => index.name).join(", ")}`);
  if (!before.reviewerIndexReady) {
    await Review.collection.createIndex(reviewerKey, {
      name: REVIEWER_INDEX,
      unique: true,
      partialFilterExpression: { reviewerId: { $type: "objectId" } },
    });
  }
  if (before.legacyEnrollmentIndex) {
    try { await Review.collection.dropIndex(LEGACY_INDEX); }
    catch (error) { if (error.codeName !== "IndexNotFound") throw error; }
  }
  return inspect();
}

async function main() {
  const args = process.argv.slice(2);
  const flags = args.filter((arg) => ["--dry-run", "--verify", "--apply"].includes(arg));
  const requestedDB = args.find((arg) => arg.startsWith("--db="))?.slice(5);
  if (flags.length > 1 || args.some((arg) => !flags.includes(arg) && !/^--db=[A-Za-z0-9_-]+$/.test(arg))) {
    throw new Error("Use --dry-run, --verify or --apply --db=<name>.");
  }
  const mode = flags[0] || "--dry-run";
  const uri = process.env.EDUNITY_REVIEW_MIGRATION_URI;
  if (!uri) throw new Error("Set EDUNITY_REVIEW_MIGRATION_URI explicitly.");
  await mongoose.connect(uri, { autoIndex: false, autoCreate: false, serverSelectionTimeoutMS: 5000 });
  try {
    const result = mode === "--apply" ? await apply(requestedDB) : await inspect();
    console.log(JSON.stringify({ mode, ...result }, null, 2));
    if (mode === "--verify" && (!result.reviewerIndexReady || result.legacyEnrollmentIndex || result.duplicateReviewerGroups)) process.exitCode = 1;
  } finally {
    await mongoose.disconnect();
  }
}

if (require.main === module) {
  main().catch((error) => {
    console.error(error.name.startsWith("Mongo") ? `MongoDB operation failed (${error.code || error.name}).` : error.message);
    process.exitCode = 1;
  });
}

module.exports = { inspect, apply };
