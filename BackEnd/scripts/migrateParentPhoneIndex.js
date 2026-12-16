const mongoose = require("mongoose");
const User = require("../src/models/User");
const { normalizeVietnameseMobile, legacyPhonePaths, legacyPhoneProfiles } = require("../src/utils/vietnameseMobile");

const REPLACEMENT = "unique_user_email_present";
const LEGACY = "email_1";
const key = { email: 1 };
const filter = { email: { $type: "string" } };
const isEmail = (item) => JSON.stringify(item.key) === JSON.stringify(key) && item.unique === true;
const isReplacement = (item) => item.name === REPLACEMENT && isEmail(item) &&
  JSON.stringify(item.partialFilterExpression) === JSON.stringify(filter);

async function countPhoneConflicts() {
  const projection = Object.fromEntries(legacyPhonePaths.map((field) => [field, 1]));
  const query = { isDeleted: { $ne: true }, $or: legacyPhonePaths.map((field) => ({ [field]: { $type: "string" } })) };
  const counts = new Map();
  for await (const user of User.collection.find(query, { projection })) {
    const values = [user.phone, ...legacyPhoneProfiles.map((profile) => user[profile]?.phone)];
    const phones = new Set(values.map(normalizeVietnameseMobile).filter(Boolean));
    for (const phone of phones) counts.set(phone, (counts.get(phone) || 0) + 1);
  }
  return [...counts.values()].filter((count) => count > 1).length;
}

async function inspect() {
  const indexes = await User.collection.indexes();
  const [missingParent, legacyParents, duplicates, phoneConflicts] = await Promise.all([
    User.aggregate([{ $match: { role: "STUDENT", isDeleted: { $ne: true } } },
      { $lookup: { from: "parentphonelinks", localField: "_id", foreignField: "studentId", as: "phoneLinks" } },
      { $lookup: { from: "familylinks", let: { student: "$_id" }, pipeline: [
        { $match: { status: "LINKED", $expr: { $eq: ["$studentId", "$$student"] } } }, { $limit: 1 },
      ], as: "familyLinks" } }, { $match: { phoneLinks: { $size: 0 }, familyLinks: { $size: 0 } } }, { $count: "count" }]),
    User.countDocuments({ role: "PARENT", phoneContactId: null }),
    User.aggregate([{ $match: filter }, { $group: { _id: { $toLower: { $trim: { input: "$email" } } }, count: { $sum: 1 } } },
      { $match: { count: { $gt: 1 } } }, { $count: "count" }]),
    countPhoneConflicts(),
  ]);
  const legacy = indexes.find((entry) => entry.name === LEGACY);
  const replacement = indexes.find((entry) => entry.name === REPLACEMENT);
  return {
    database: mongoose.connection.name,
    studentsWithoutLink: missingParent[0]?.count || 0,
    unboundLegacyParents: legacyParents,
    emailConflictGroups: duplicates[0]?.count || 0,
    legacyPhoneConflictGroups: phoneConflicts,
    legacyEmailIndex: Boolean(legacy),
    unknownEmailIndexes: indexes.filter((entry) => (isEmail(entry) && ![LEGACY, REPLACEMENT].includes(entry.name)) ||
      (entry.name === LEGACY && (!isEmail(entry) || entry.sparse || entry.partialFilterExpression)) ||
      (entry.name === REPLACEMENT && !isReplacement(entry))).map((entry) => entry.name),
    replacementReady: Boolean(replacement && isReplacement(replacement)),
  };
}

async function apply(dbName) {
  if (!dbName || mongoose.connection.name !== dbName) throw new Error("Confirm the exact connected database with --db=<name>.");
  const before = await inspect();
  if (before.emailConflictGroups || before.unknownEmailIndexes.length) throw new Error("Resolve the reported email or index conflicts first.");
  if (!before.replacementReady) await User.collection.createIndex(key, {
    name: REPLACEMENT, unique: true, partialFilterExpression: filter,
  });
  const indexes = await User.collection.indexes();
  if (!indexes.some(isReplacement)) throw new Error("The replacement unique index is not ready.");
  if (before.legacyEmailIndex) {
    try { await User.collection.dropIndex(LEGACY); }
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
  const uri = process.env.EDUNITY_PARENT_MIGRATION_URI;
  if (!uri) throw new Error("Set EDUNITY_PARENT_MIGRATION_URI explicitly.");
  await mongoose.connect(uri, { autoIndex: false, autoCreate: false, serverSelectionTimeoutMS: 5000 });
  try {
    const result = mode === "--apply" ? await apply(requestedDB) : await inspect();
    console.log(JSON.stringify({ mode, ...result }, null, 2));
    if (mode === "--verify" && (!result.replacementReady || result.legacyEmailIndex || result.emailConflictGroups || result.unknownEmailIndexes.length)) process.exitCode = 1;
  } finally { await mongoose.disconnect(); }
}

if (require.main === module) {
  main().catch((error) => {
    console.error(error.name.startsWith("Mongo") ? `MongoDB operation failed (${error.code || error.name}).` : error.message);
    process.exitCode = 1;
  });
}

module.exports = { inspect, apply };
