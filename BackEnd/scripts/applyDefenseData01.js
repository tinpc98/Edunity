/**
 * DATA 01 idempotent class seeder.
 *
 * Default mode is read-only. Applying requires the reviewed plan hash, an exact
 * database confirmation, and a verified pre-apply backup. Every class and stored
 * cover is recorded incrementally in a manifest so an interrupted run can resume.
 *
 * Dry-run:
 *   node scripts/applyDefenseData01.js --db edunity_demo_scholarship
 *
 * Apply:
 *   node scripts/applyDefenseData01.js --apply --db edunity_demo_scholarship
 *     --confirm-db edunity_demo_scholarship
 *     --confirm-plan b31bfe9c247cbb7f995c0e6ad03f4e21ed7b952d7ce198ec0cd39262b5c00aba
 *     --backup-dir <verified snapshot directory>
 */
const crypto = require("crypto");
const fs = require("fs");
const path = require("path");

process.env.DOTENV_CONFIG_QUIET = "true";
require("dotenv").config({ path: path.join(__dirname, "../.env"), quiet: true });

const mongoose = require("mongoose");
const { MongoClient, ObjectId } = mongoose.mongo;
const { verifyBackupManifest } = require("./backupRestoreClone");

const PLAN_PATH = path.join(__dirname, "defense-data01.dry-run.json");
const ASSET_DIR = path.join(__dirname, "defense-data01-assets");
const MANIFEST_NAME = "defense-data01.manifest.json";
const EXPECTED_CLASS_COUNT = 30;
const SESSION_COUNT = 12;
const EXPECTED_PLAN_HASH = "b31bfe9c247cbb7f995c0e6ad03f4e21ed7b952d7ce198ec0cd39262b5c00aba";
const TZ = "Asia/Ho_Chi_Minh";

const readArgs = (argv) => {
  const result = {};
  const boolFlags = new Set(["--apply", "--help"]);
  for (let index = 0; index < argv.length; index += 1) {
    const key = argv[index];
    if (!key.startsWith("--")) throw new Error("Unexpected positional argument");
    if (boolFlags.has(key)) {
      result[key.slice(2)] = true;
      continue;
    }
    const value = argv[index + 1];
    if (!value || value.startsWith("--")) throw new Error("Missing value for " + key);
    result[key.slice(2)] = value;
    index += 1;
  }
  return result;
};

const sha256 = (value) => crypto.createHash("sha256").update(value).digest("hex");
const hashPlan = (classes) => sha256(JSON.stringify(classes));
const asObjectId = (value) => new ObjectId(String(value));
const atomicWriteJson = (filePath, value) => {
  const tempPath = filePath + "." + process.pid + ".tmp";
  fs.writeFileSync(tempPath, JSON.stringify(value, null, 2) + "\n", "utf8");
  fs.renameSync(tempPath, filePath);
};
const safeCountSnapshot = async (db) => {
  const names = ["users", "enrollments", "payments", "transactions", "sponsorcontributions", "scholarships"];
  const counts = {};
  for (const name of names) counts[name] = await db.collection(name).countDocuments({});
  return counts;
};
const sameMap = (left, right) => Object.keys(left).every((key) => left[key] === right[key]);
const publicFileExists = (storage, storageKey) => {
  if (typeof storageKey !== "string" || !storageKey.startsWith("public/")) return false;
  const publicRoot = path.resolve(storage.getPublicDir());
  const candidate = path.resolve(publicRoot, storageKey.slice("public/".length));
  if (!candidate.startsWith(publicRoot + path.sep)) return false;
  return fs.existsSync(candidate);
};

const validatePlan = (plan, requestedDb, confirmedPlan) => {
  if (!plan || plan.planVersion !== "DATA01-DRY-RUN-V1") throw new Error("Unsupported or missing DATA 01 plan");
  if (plan.environment?.database !== requestedDb) throw new Error("Plan database differs from requested database");
  const actualHash = hashPlan(plan.proposal?.classes || []);
  if (actualHash !== plan.planSha256 || actualHash !== confirmedPlan) {
    throw new Error("Plan hash does not match the reviewed confirmation");
  }
  if (actualHash !== EXPECTED_PLAN_HASH) throw new Error("Plan differs from the user-approved DATA 01 plan");
  if (plan.proposal.classes.length !== EXPECTED_CLASS_COUNT) throw new Error("Approved plan must contain exactly 30 classes");
  if (plan.proposal.classTypes?.PAID !== 18 || plan.proposal.classTypes?.FREE !== 12) {
    throw new Error("Approved plan must contain 18 PAID and 12 FREE classes");
  }
  for (const row of plan.proposal.classes) {
    if (row.minimumEnrollment !== 5 || !Array.isArray(row.sessions) || row.sessions.length !== row.sessionCount) {
      throw new Error("Plan row fails minimum enrollment or session integrity checks");
    }
    if (!row.courseId || !Number.isInteger(row.priceVnd) || row.priceVnd < 0 ||
        (row.classType === "PAID" && row.priceVnd < 1000) ||
        (row.classType === "FREE" && row.priceVnd !== 0)) {
      throw new Error("Plan row fails course or class price integrity checks");
    }
    if (row.sessions.some((session) => !session.title || !session.description || !session.startDatetime || !session.endDatetime)) {
      throw new Error("Plan contains an incomplete session");
    }
  }
};

const validateAssets = () => {
  const assets = [];
  for (let ordinal = 1; ordinal <= EXPECTED_CLASS_COUNT; ordinal += 1) {
    const filePath = path.join(ASSET_DIR, "cover-" + String(ordinal).padStart(3, "0") + ".png");
    if (!fs.existsSync(filePath)) throw new Error("Missing class cover asset " + ordinal);
    const buffer = fs.readFileSync(filePath);
    if (buffer.length < 100000 || buffer.subarray(0, 8).toString("hex") !== "89504e470d0a1a0a") {
      throw new Error("Invalid PNG cover asset " + ordinal);
    }
    assets.push({ ordinal, filePath, buffer, sha256: sha256(buffer) });
  }
  if (new Set(assets.map((asset) => asset.sha256)).size !== EXPECTED_CLASS_COUNT) {
    throw new Error("Cover assets must be unique");
  }
  return assets;
};

const assertPlanInternalScheduleClear = (classes) => {
  const sessions = classes.flatMap((row) => row.sessions.map((session) => ({
    teacherId: row.teacherId,
    className: row.className,
    start: new Date(session.startDatetime),
    end: new Date(session.endDatetime),
  })));
  for (let left = 0; left < sessions.length; left += 1) {
    for (let right = left + 1; right < sessions.length; right += 1) {
      const a = sessions[left];
      const b = sessions[right];
      if (a.teacherId === b.teacherId && a.start < b.end && b.start < a.end) {
        throw new Error("Approved plan contains an internal teacher schedule collision");
      }
    }
  }
};

const loadOrInitializeManifest = ({ manifestPath, dbName, plan, backup }) => {
  if (fs.existsSync(manifestPath)) {
    const existing = JSON.parse(fs.readFileSync(manifestPath, "utf8"));
    if (existing.database !== dbName || existing.planSha256 !== plan.planSha256) {
      throw new Error("Existing manifest belongs to a different database or approved plan");
    }
    if (!Array.isArray(existing.classes)) existing.classes = [];
    return existing;
  }
  return {
    manifestVersion: "DATA01-APPLY-V1",
    database: dbName,
    planSha256: plan.planSha256,
    planVersion: plan.planVersion,
    backupDir: backup.backupDir,
    backupTimestamp: backup.timestamp,
    backupCollectionCount: backup.manifest.collectionCount,
    backupDocumentCount: backup.manifest.totalDocuments,
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
    status: "APPLYING",
    financialWrites: 0,
    accountChanges: 0,
    deletedExistingRecords: 0,
    classes: [],
    financialCollectionCountsBefore: null,
    financialCollectionCountsAfter: null,
  };
};

const writeManifest = (manifest, manifestPath) => {
  manifest.updatedAt = new Date().toISOString();
  atomicWriteJson(manifestPath, manifest);
};

const waitForUnique = async (fn, retries = 3) => {
  let last;
  for (let attempt = 0; attempt < retries; attempt += 1) {
    try {
      return await fn();
    } catch (error) {
      last = error;
      if (attempt < retries - 1) await new Promise((resolve) => setTimeout(resolve, 350 * (attempt + 1)));
    }
  }
  throw last;
};

async function main() {
  const args = readArgs(process.argv.slice(2));
  if (args.help) {
    process.stdout.write("Default is read-only. Use --apply with --db, --confirm-db, --confirm-plan, and --backup-dir to apply the reviewed plan.\n");
    return;
  }
  const allowed = new Set(["apply", "db", "confirm-db", "confirm-plan", "backup-dir", "plan-file"]);
  if (Object.keys(args).some((key) => !allowed.has(key))) throw new Error("Unsupported argument");
  if (!args.db) throw new Error("--db is required");
  if (!process.env.MONGODB_URI) throw new Error("MONGODB_URI is not configured");

  const planPath = args["plan-file"] ? path.resolve(args["plan-file"]) : PLAN_PATH;
  if (!fs.existsSync(planPath)) throw new Error("Reviewed DATA 01 plan file not found");
  const plan = JSON.parse(fs.readFileSync(planPath, "utf8"));

  if (!args.apply) {
    const assets = validateAssets();
    const planHash = hashPlan(plan.proposal?.classes || []);
    process.stdout.write(JSON.stringify({
      readOnly: true,
      database: plan.environment?.database,
      planSha256: planHash,
      planFile: planPath,
      plannedClasses: plan.proposal?.classes?.length || 0,
      paid: plan.proposal?.classTypes?.PAID || 0,
      free: plan.proposal?.classTypes?.FREE || 0,
      uniqueCoverFilesReady: assets.length,
      databaseWrites: 0,
    }, null, 2) + "\n");
    return;
  }

  if (args["confirm-db"] !== args.db) throw new Error("--confirm-db must exactly match --db");
  if (!args["confirm-plan"]) throw new Error("--confirm-plan is required");
  if (!args["backup-dir"]) throw new Error("--backup-dir is required");
  if (plan.environment?.database !== args.db) throw new Error("Plan database differs from requested database");
  validatePlan(plan, args.db, args["confirm-plan"]);
  assertPlanInternalScheduleClear(plan.proposal.classes);
  const assets = validateAssets();

  const backupDir = path.resolve(args["backup-dir"]);
  const verifiedBackup = verifyBackupManifest(backupDir);
  if (!verifiedBackup.verified || !verifiedBackup.manifest || verifiedBackup.manifest.dbName !== args.db) {
    throw new Error("Pre-apply backup manifest is missing, invalid, or belongs to another database");
  }
  const manifestPath = path.join(backupDir, MANIFEST_NAME);

  const client = new MongoClient(process.env.MONGODB_URI, {
    serverSelectionTimeoutMS: 10000,
    readPreference: "primary",
  });
  let connectedMongoose = false;
  try {
    await client.connect();
    const db = client.db();
    if (db.databaseName !== args.db) throw new Error("Connected database differs from the approved target");

    const manifest = loadOrInitializeManifest({
      manifestPath,
      dbName: args.db,
      plan,
      backup: { backupDir, manifest: verifiedBackup.manifest, timestamp: verifiedBackup.manifest.timestamp },
    });
    const manifestClassByKey = new Map(manifest.classes.map((item) => [item.idempotencyKey, item]));
    const approvedIds = new Set(manifest.classes.filter((item) => item.classId).map((item) => String(item.classId)));
    const knownClassIds = [...approvedIds].map(asObjectId);

    const identityQuery = {
      isDeleted: { $ne: true },
      $or: plan.proposal.classes.map((row) => ({
        teacherId: asObjectId(row.teacherId),
        courseId: asObjectId(row.courseId),
        className: row.className,
      })),
    };
    const identityMatches = await db.collection("classes").find(identityQuery, {
      projection: { _id: 1, teacherId: 1, courseId: 1, className: 1, status: 1 },
    }).toArray();
    const unmanifestedMatches = identityMatches.filter((item) => !approvedIds.has(String(item._id)));
    if (unmanifestedMatches.length) {
      throw new Error("A planned class identity already exists outside this DATA 01 manifest; refusing to duplicate it");
    }

    const plannedSessions = plan.proposal.classes.flatMap((row) => row.sessions.map((session) => ({
      teacherId: row.teacherId,
      className: row.className,
      start: new Date(session.startDatetime),
      end: new Date(session.endDatetime),
    })));
    const teachers = [...new Set(plan.proposal.classes.map((row) => row.teacherId))].map(asObjectId);
    const earliest = new Date(Math.min(...plannedSessions.map((item) => item.start.getTime())));
    const latest = new Date(Math.max(...plannedSessions.map((item) => item.end.getTime())));
    const busyFilter = {
      teacherId: { $in: teachers },
      status: { $ne: "CANCELLED" },
      lifecycleState: { $ne: "RESCHEDULED" },
      isDemo: { $ne: true },
      startDatetime: { $lt: latest },
      endDatetime: { $gt: earliest },
      ...(knownClassIds.length ? { classId: { $nin: knownClassIds } } : {}),
    };
    const busy = await db.collection("sessions").find(busyFilter, {
      projection: { teacherId: 1, classId: 1, startDatetime: 1, endDatetime: 1 },
    }).toArray();
    const actualCollisions = [];
    for (const planned of plannedSessions) {
      if (busy.some((current) =>
        String(current.teacherId) === planned.teacherId &&
        new Date(current.startDatetime) < planned.end &&
        planned.start < new Date(current.endDatetime)
      )) actualCollisions.push(planned.className);
    }
    if (actualCollisions.length) {
      throw new Error("Live schedule check found a teacher conflict; no classes were created");
    }

    const beforeCounts = await safeCountSnapshot(db);
    manifest.financialCollectionCountsBefore = manifest.financialCollectionCountsBefore || {
      users: beforeCounts.users,
      enrollments: beforeCounts.enrollments,
      payments: beforeCounts.payments,
      transactions: beforeCounts.transactions,
      sponsorcontributions: beforeCounts.sponsorcontributions,
      scholarships: beforeCounts.scholarships,
    };
    writeManifest(manifest, manifestPath);

    mongoose.set("autoIndex", false);
    await mongoose.connect(process.env.MONGODB_URI, { serverSelectionTimeoutMS: 10000, autoIndex: false });
    connectedMongoose = true;
    const models = require("../src/models");
    const teacherClassService = require("../src/services/teacherClassService");
    const sessionService = require("../src/services/sessionService");
    const adminClassService = require("../src/services/adminClassService");
    const storage = require("../src/services/storageService");
    const admin = await models.User.findOne({
      role: "ADMIN", status: "ACTIVE", isDeleted: { $ne: true },
    }).sort({ createdAt: 1 }).select("_id").lean();
    if (!admin) throw new Error("No active Admin account is available for normal class approval");
    manifest.adminActorId = String(admin._id);
    writeManifest(manifest, manifestPath);

    for (const row of plan.proposal.classes) {
      let entry = manifestClassByKey.get(row.idempotencyKey);
      if (!entry) {
        entry = {
          idempotencyKey: row.idempotencyKey,
          ordinal: row.ordinal,
          classId: null,
          className: row.className,
          teacherId: row.teacherId,
          courseId: row.courseId,
          sessionIds: [],
          coverStorageKey: null,
          coverUrl: null,
          status: "PREPARING",
        };
        manifest.classes.push(entry);
        manifestClassByKey.set(row.idempotencyKey, entry);
        writeManifest(manifest, manifestPath);
      }

      const asset = assets[row.ordinal - 1];
      if (!entry.coverStorageKey || !publicFileExists(storage, entry.coverStorageKey)) {
        const saved = await storage.savePublicFile("COVER_IMAGE", {
          buffer: asset.buffer,
          mimetype: "image/png",
          originalname: "defense-data01-cover-" + String(row.ordinal).padStart(3, "0") + ".png",
        });
        entry.coverUrl = saved.url;
        entry.coverStorageKey = "public" + saved.path.replace(/^\/uploads/, "");
        entry.coverSha256 = asset.sha256;
        writeManifest(manifest, manifestPath);
      }

      let cls = entry.classId ? await models.Class.findById(entry.classId) : null;
      if (!cls) {
        cls = await models.Class.findOne({
          teacherId: row.teacherId,
          courseId: row.courseId,
          className: row.className,
          isDeleted: { $ne: true },
        });
        if (cls && entry.classId && String(cls._id) !== String(entry.classId)) {
          throw new Error("Manifest class ID no longer matches its stable class identity");
        }
      }

      if (!cls) {
        const created = await teacherClassService.createClass(row.teacherId, {
          courseId: row.courseId,
          className: row.className,
          description: row.description,
          classType: row.classType,
          price: row.priceVnd,
          capacity: row.proposedCapacity,
          minimumEnrollment: row.minimumEnrollment,
          enrollmentStart: row.enrollmentStart,
          enrollmentEnd: row.enrollmentEnd,
          startDate: row.startDate,
          endDate: row.endDate,
          timezone: TZ,
          schedule: row.schedule,
          coverImage: entry.coverUrl,
        });
        cls = await models.Class.findById(created._id);
      } else if (
        cls.courseTitle !== row.courseTitle ||
        String(cls.teacherId) !== row.teacherId ||
        cls.className !== row.className
      ) {
        throw new Error("Existing class does not match the approved DATA 01 class plan");
      }
      entry.classId = String(cls._id);
      entry.status = cls.status;
      writeManifest(manifest, manifestPath);

      const sessions = await models.Session.find({ classId: cls._id }).sort({ startDatetime: 1 }).lean();
      if (sessions.length !== row.sessions.length) {
        throw new Error("Generated session count differs from the published curriculum for " + row.className);
      }
      for (let index = 0; index < sessions.length; index += 1) {
        const current = sessions[index];
        const wanted = row.sessions[index];
        if (String(current.startDatetime) !== String(new Date(wanted.startDatetime)) ||
            String(current.endDatetime) !== String(new Date(wanted.endDatetime))) {
          throw new Error("Generated session time differs from approved plan for " + row.className);
        }
        if (current.title !== wanted.title || current.description !== wanted.description) {
          await sessionService.updateSession(row.teacherId, current._id, {
            title: wanted.title,
            description: wanted.description,
          });
        }
      }
      entry.sessionIds = sessions.map((session) => String(session._id));
      writeManifest(manifest, manifestPath);

      cls = await models.Class.findById(cls._id);
      if (cls.status === "DRAFT" || cls.status === "NEED_CHANGES") {
        await teacherClassService.submitClass(row.teacherId, cls._id);
        cls = await models.Class.findById(cls._id);
        entry.status = cls.status;
        writeManifest(manifest, manifestPath);
      }
      if (cls.status === "PENDING_APPROVAL") {
        await adminClassService.approveClass(admin._id, cls._id, {
          reviewNote: "DATA 01: lớp dữ liệu nghiệm thu được phê duyệt qua quy trình dịch vụ hiện có.",
        });
        cls = await models.Class.findById(cls._id);
      }
      if (cls.status !== "OPEN") throw new Error("Class did not reach OPEN through the normal approval service");
      entry.status = cls.status;
      entry.completedAt = new Date().toISOString();
      writeManifest(manifest, manifestPath);
      process.stdout.write(JSON.stringify({
        applied: classPlanSummary(row),
        classId: String(cls._id),
        sessionCount: sessions.length,
        status: cls.status,
      }) + "\n");
    }

    const afterCounts = await safeCountSnapshot(db);
    manifest.financialCollectionCountsAfter = {
      users: afterCounts.users,
      enrollments: afterCounts.enrollments,
      payments: afterCounts.payments,
      transactions: afterCounts.transactions,
      sponsorcontributions: afterCounts.sponsorcontributions,
      scholarships: afterCounts.scholarships,
    };
    manifest.financialCountsUnchanged = sameMap(
      manifest.financialCollectionCountsBefore,
      manifest.financialCollectionCountsAfter
    );
    manifest.status = manifest.classes.length === EXPECTED_CLASS_COUNT &&
      manifest.classes.every((item) => item.status === "OPEN" && item.sessionIds.length === SESSION_COUNT)
      ? "COMPLETE" : "PARTIAL";
    manifest.completedAt = manifest.status === "COMPLETE" ? new Date().toISOString() : null;
    writeManifest(manifest, manifestPath);
    process.stdout.write(JSON.stringify({
      status: manifest.status,
      database: manifest.database,
      planSha256: manifest.planSha256,
      manifestPath,
      classes: manifest.classes.length,
      sessions: manifest.classes.reduce((sum, item) => sum + item.sessionIds.length, 0),
      financialCountsUnchanged: manifest.financialCountsUnchanged,
    }, null, 2) + "\n");
  } finally {
    await client.close().catch(() => {});
    if (connectedMongoose) await mongoose.disconnect().catch(() => {});
  }
}

const classPlanSummary = (row) => ({
  ordinal: row.ordinal,
  className: row.className,
  classType: row.classType,
  subjectName: row.subjectName,
  teacherId: row.teacherId,
});

if (require.main === module) {
  main().catch((error) => {
    process.stderr.write("DATA 01 apply failed: " + (error.code || error.name) + "\n");
    process.exitCode = 1;
  });
}

module.exports = { main, validatePlan, validateAssets, assertPlanInternalScheduleClear };
