/**
 * DATA 01 read-only planner. No MongoDB or storage writes are performed.
 *
 * Usage (from BackEnd):
 *   node scripts/prepareDefenseData01.js --db edunity_demo_scholarship
 *   node scripts/prepareDefenseData01.js --db edunity_demo_scholarship --out scripts/defense-data01.dry-run.json
 *
 * Apply remains disabled until the user reviews the plan and confirms the target
 * test database, backup, and exact data changes.
 */
const crypto = require("crypto");
const fs = require("fs");
const path = require("path");

process.env.DOTENV_CONFIG_QUIET = "true";
require("dotenv").config({ path: path.join(__dirname, "../.env"), quiet: true });
const { MongoClient } = require("mongoose").mongo;

const TZ = "Asia/Ho_Chi_Minh";
const CLASS_COUNT = 30;
const GRADE_LEVELS = ["GRADE_6", "GRADE_7", "GRADE_8", "GRADE_9", "GRADE_10", "GRADE_11", "GRADE_12"];
const WEEKDAYS = [1, 2, 3, 4, 5, 6, 0];
const WEEKLY_STARTS = ["15:30", "17:30", "19:30"];
const SESSION_MINUTES = 90;
const SESSION_COUNT = 12;

const readArgs = (argv) => {
  const args = {};
  for (let i = 0; i < argv.length; i += 1) {
    const key = argv[i];
    if (!key.startsWith("--")) throw new Error("Unexpected positional argument");
    if (key === "--help") {
      args.help = true;
      continue;
    }
    const value = argv[i + 1];
    if (!value || value.startsWith("--")) throw new Error("Missing value for " + key);
    args[key.slice(2)] = value;
    i += 1;
  }
  return args;
};

const localDay = (date) => new Intl.DateTimeFormat("en-CA", {
  timeZone: TZ, year: "numeric", month: "2-digit", day: "2-digit",
}).format(date);
const addDays = (key, count) => {
  const [year, month, day] = key.split("-").map(Number);
  return new Date(Date.UTC(year, month - 1, day + count)).toISOString().slice(0, 10);
};
const weekday = (key) => {
  const [year, month, day] = key.split("-").map(Number);
  return new Date(Date.UTC(year, month - 1, day)).getUTCDay();
};
const nextWeekday = (key, day) => addDays(key, (day - weekday(key) + 7) % 7);
const atVnTime = (key, time) => new Date(key + "T" + time + ":00+07:00");
const plusMinutes = (time, minutes) => {
  const [hour, minute] = time.split(":").map(Number);
  const total = hour * 60 + minute + minutes;
  return String(Math.floor(total / 60)).padStart(2, "0") + ":" + String(total % 60).padStart(2, "0");
};
const overlaps = (a, b) => a.start < b.end && b.start < a.end;
const sha256 = (value) => crypto.createHash("sha256").update(value).digest("hex");
const median = (values) => {
  const sorted = [...values].sort((a, b) => a - b);
  if (!sorted.length) return null;
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[middle] : Math.round((sorted[middle - 1] + sorted[middle]) / 2);
};

async function main() {
  const args = readArgs(process.argv.slice(2));
  if (args.help) {
    process.stdout.write("Read-only planner. Use --db <configured database> [--out <new file>].\n");
    return;
  }
  if (Object.keys(args).some((key) => !["db", "out"].includes(key))) {
    throw new Error("Only --db and --out are supported; this planner cannot apply data");
  }
  if (!args.db) throw new Error("--db is required");
  if (!process.env.MONGODB_URI) throw new Error("MONGODB_URI is not configured");

  const client = new MongoClient(process.env.MONGODB_URI, {
    serverSelectionTimeoutMS: 10000,
    readPreference: "secondaryPreferred",
  });
  try {
    await client.connect();
    const db = client.db();
    if (db.databaseName !== args.db) throw new Error("Requested database differs from configured default");
    const now = new Date();
    const [categories, subjects, users, courses] = await Promise.all([
      db.collection("categories").find({ status: "ACTIVE", isDeleted: { $ne: true } }, { projection: { _id: 1 } }).toArray(),
      db.collection("subjects").find({ status: "ACTIVE", isDeleted: { $ne: true } }, { projection: { name: 1, categoryId: 1 } }).toArray(),
      db.collection("users").find({
        role: "TEACHER", status: "ACTIVE", isDeleted: { $ne: true },
        "teacherProfile.verificationStatus": "VERIFIED",
        $or: [
          { "teacherProfile.verifiedUntil": { $exists: false } },
          { "teacherProfile.verifiedUntil": null },
          { "teacherProfile.verifiedUntil": { $gt: now } },
        ],
      }, { projection: { "teacherProfile.fullName": 1 } }).toArray(),
      db.collection("courses").find({
        status: "ACTIVE", isDeleted: { $ne: true }, gradeLevel: { $in: GRADE_LEVELS },
      }, { projection: {
        title: 1, subjectId: 1, categoryId: 1, gradeLevel: 1, description: 1,
        learningObjectives: 1, syllabus: 1, publishedSyllabusVersionId: 1,
      } }).toArray(),
    ]);

    const activeCategoryIds = new Set(categories.map((x) => String(x._id)));
    const activeSubjects = subjects.filter((x) => activeCategoryIds.has(String(x.categoryId)));
    const subjectById = new Map(activeSubjects.map((x) => [String(x._id), x]));
    const activeCourses = courses.filter((x) => activeCategoryIds.has(String(x.categoryId)) && subjectById.has(String(x.subjectId)));
    const teacherById = new Map(users.map((x) => [String(x._id), x]));
    const teacherIds = users.map((x) => x._id);

    const [contracts, approvals, versions, existingClasses] = await Promise.all([
      db.collection("teachercontracts").find({
        teacherId: { $in: teacherIds }, status: { $in: ["ACTIVE", "SIGNED"] },
        effectiveFrom: { $lte: now }, expiresAt: { $gt: now },
      }, { projection: { teacherId: 1 } }).toArray(),
      db.collection("teachersubjectauthorizations").find({
        teacherId: { $in: teacherIds }, status: "APPROVED",
      }, { projection: { teacherId: 1, subjectId: 1, gradeLevel: 1 } }).toArray(),
      db.collection("syllabusversions").find({ status: "PUBLISHED", isDeleted: { $ne: true } }, {
        projection: { title: 1, versionNumber: 1, courseId: 1 },
      }).toArray(),
      db.collection("classes").find({ isDeleted: { $ne: true } }, { projection: { teacherId: 1 } }).toArray(),
    ]);

    const contractedIds = new Set(contracts.map((x) => String(x.teacherId)));
    const qualifiedTeachers = users.filter((x) => contractedIds.has(String(x._id)));
    const qualifiedTeacherIds = new Set(qualifiedTeachers.map((x) => String(x._id)));
    const approvedByScope = new Map();
    for (const auth of approvals) {
      const key = String(auth.subjectId) + ":" + (auth.gradeLevel || "");
      if (!approvedByScope.has(key)) approvedByScope.set(key, new Set());
      if (qualifiedTeacherIds.has(String(auth.teacherId))) approvedByScope.get(key).add(String(auth.teacherId));
    }

    const versionById = new Map(versions.map((x) => [String(x._id), x]));
    const versionIds = versions.map((x) => x._id);
    const units = versionIds.length ? await db.collection("curriculumunits").find({
      syllabusVersionId: { $in: versionIds }, isDeleted: { $ne: true },
    }, { projection: {
      syllabusVersionId: 1, unitOrder: 1, title: 1, description: 1, learningObjectives: 1,
    } }).sort({ unitOrder: 1 }).toArray() : [];
    const unitsByVersionId = new Map();
    for (const unit of units) {
      const key = String(unit.syllabusVersionId);
      if (!unitsByVersionId.has(key)) unitsByVersionId.set(key, []);
      unitsByVersionId.get(key).push(unit);
    }

    const eligibleRows = activeCourses.map((course) => {
      const subject = subjectById.get(String(course.subjectId));
      const key = String(course.subjectId) + ":" + (course.gradeLevel || "");
      const teacherList = [...(approvedByScope.get(key) || [])]
        .map((id) => teacherById.get(id)).filter(Boolean);
      const version = course.publishedSyllabusVersionId
        ? versionById.get(String(course.publishedSyllabusVersionId)) : null;
      const matchingVersion = version && String(version.courseId) === String(course._id) ? version : null;
      const unitList = matchingVersion ? unitsByVersionId.get(String(matchingVersion._id)) || [] : [];
      return { course, subject, teacherList, version: matchingVersion, unitList };
    }).filter((x) => x.teacherList.length);

    const syllabusRows = eligibleRows.filter((x) => x.version && x.unitList.length >= 8);
    const pairs = syllabusRows.flatMap((row) => row.teacherList.map((teacher) => ({
      course: row.course, subject: row.subject, teacher, version: row.version, units: row.unitList,
    })));
    const teacherClassCounts = new Map();
    for (const item of existingClasses) {
      const key = String(item.teacherId);
      teacherClassCounts.set(key, (teacherClassCounts.get(key) || 0) + 1);
    }

    const startWindow = addDays(localDay(now), 42);
    // A slot can start up to six days after the first window date, then runs for
    // SESSION_COUNT weekly occurrences. Include the full latest possible end date.
    const finalWindow = addDays(startWindow, 6 + 7 * (SESSION_COUNT - 1));
    const busySessions = pairs.length ? await db.collection("sessions").find({
      teacherId: { $in: [...new Set(pairs.map((x) => x.teacher._id))] },
      status: { $ne: "CANCELLED" }, lifecycleState: { $ne: "RESCHEDULED" }, isDemo: { $ne: true },
      startDatetime: { $lt: atVnTime(addDays(finalWindow, 1), "23:59") },
      endDatetime: { $gt: atVnTime(startWindow, "00:00") },
    }, { projection: { teacherId: 1, startDatetime: 1, endDatetime: 1 } }).toArray() : [];
    const busyByTeacher = new Map();
    for (const session of busySessions) {
      const key = String(session.teacherId);
      if (!busyByTeacher.has(key)) busyByTeacher.set(key, []);
      busyByTeacher.get(key).push({ start: new Date(session.startDatetime), end: new Date(session.endDatetime) });
    }
    const proposedByTeacher = new Map();
    const selectedByPair = new Map();
    const selectedByTeacher = new Map();
    const selectedBySubject = new Map();
    const classPlan = [];

    const findSlot = (teacherId, sessionCount) => {
      const busy = busyByTeacher.get(teacherId) || [];
      const proposed = proposedByTeacher.get(teacherId) || [];
      for (const day of WEEKDAYS) {
        const firstDate = nextWeekday(startWindow, day);
        for (const start of WEEKLY_STARTS) {
          const end = plusMinutes(start, SESSION_MINUTES);
          const occurrences = Array.from({ length: sessionCount }, (_, week) => {
            const date = addDays(firstDate, week * 7);
            return { start: atVnTime(date, start), end: atVnTime(date, end), date };
          });
          if (occurrences.every((slot) =>
            !busy.some((item) => overlaps(slot, item)) && !proposed.some((item) => overlaps(slot, item))
          )) return { day, start, end, firstDate, occurrences };
        }
      }
      return null;
    };

    while (classPlan.length < CLASS_COUNT && pairs.length) {
      const ranked = [...pairs].sort((a, b) => {
        const aPair = String(a.teacher._id) + ":" + String(a.course._id);
        const bPair = String(b.teacher._id) + ":" + String(b.course._id);
        return (selectedByPair.get(aPair) || 0) - (selectedByPair.get(bPair) || 0)
          || (selectedBySubject.get(a.subject.name) || 0) - (selectedBySubject.get(b.subject.name) || 0)
          || (teacherClassCounts.get(String(a.teacher._id)) + (selectedByTeacher.get(String(a.teacher._id)) || 0))
            - (teacherClassCounts.get(String(b.teacher._id)) + (selectedByTeacher.get(String(b.teacher._id)) || 0))
          || a.course.title.localeCompare(b.course.title, "vi")
          || String(a.teacher._id).localeCompare(String(b.teacher._id));
      });
      let chosen = null;
      let slot = null;
      for (const candidate of ranked) {
        const pairKey = String(candidate.teacher._id) + ":" + String(candidate.course._id);
        if ((selectedByPair.get(pairKey) || 0) >= 2) continue;
        const found = findSlot(String(candidate.teacher._id), candidate.units.length);
        if (found) { chosen = candidate; slot = found; break; }
      }
      if (!chosen) break;

      const ordinal = classPlan.length + 1;
      const pairKey = String(chosen.teacher._id) + ":" + String(chosen.course._id);
      const section = (selectedByPair.get(pairKey) || 0) + 1;
      const classType = (ordinal - 1) % 5 < 3 ? "PAID" : "FREE";
      const topics = chosen.units;
      const firstAt = slot.occurrences[0].start;
      const lastDate = slot.occurrences[slot.occurrences.length - 1].date;
      const enrollmentEnd = new Date(firstAt.getTime() - 24 * 60 * 60 * 1000);
      const className = chosen.course.title + " – Nhóm " + section;
      const topicLine = topics.map((x) => x.title).filter(Boolean);
      const description = "Lớp " + chosen.course.title + " dành cho khối " +
        chosen.course.gradeLevel.replace("GRADE_", "") + ", theo " + chosen.version.title +
        ". Học sinh học lần lượt " + topicLine.length + " chuyên đề đã xuất bản: " +
        topicLine.slice(0, 3).join("; ") + (topicLine.length > 3 ? "; …" : "") + ".";
      const idempotencyKey = sha256("DATA01:" + String(chosen.teacher._id) + ":" +
        String(chosen.course._id) + ":SECTION:" + section);
      const planned = {
        ordinal,
        idempotencyKey,
        teacherId: String(chosen.teacher._id),
        teacherName: chosen.teacher.teacherProfile?.fullName || "Giáo viên đã xác minh",
        courseId: String(chosen.course._id),
        courseTitle: chosen.course.title,
        subjectId: String(chosen.subject._id),
        subjectName: chosen.subject.name,
        gradeLevel: chosen.course.gradeLevel,
        syllabusVersionId: String(chosen.version._id),
        className,
        description,
        classType,
        proposedCapacity: classType === "PAID" ? 20 : 35,
        minimumEnrollment: 5,
        enrollmentStart: atVnTime(addDays(localDay(now), 1), "00:00").toISOString(),
        enrollmentEnd: enrollmentEnd.toISOString(),
        startDate: atVnTime(slot.firstDate, "00:00").toISOString(),
        endDate: atVnTime(lastDate, "00:00").toISOString(),
        timezone: TZ,
        schedule: [{ dayOfWeek: slot.day, startTime: slot.start, endTime: slot.end }],
        sessionCount: topics.length,
        sessions: topics.map((unit, index) => ({
          sessionNumber: index + 1,
          title: unit.title,
          description: unit.learningObjectives || unit.description || unit.title,
          startDatetime: slot.occurrences[index]?.start.toISOString() || null,
          endDatetime: slot.occurrences[index]?.end.toISOString() || null,
        })),
        coverAssetStatus: "MISSING",
        finalStatusAfterNormalTeacherAndAdminApproval: "OPEN",
      };
      classPlan.push(planned);
      selectedByPair.set(pairKey, section);
      const teacherKey = String(chosen.teacher._id);
      selectedByTeacher.set(teacherKey, (selectedByTeacher.get(teacherKey) || 0) + 1);
      selectedBySubject.set(chosen.subject.name, (selectedBySubject.get(chosen.subject.name) || 0) + 1);
      if (!proposedByTeacher.has(teacherKey)) proposedByTeacher.set(teacherKey, []);
      proposedByTeacher.get(teacherKey).push(...slot.occurrences.map(({ start, end }) => ({ start, end })));
    }

    const activeSubjectsWithoutTeacher = activeSubjects
      .filter((subject) => !eligibleRows.some((row) => String(row.subject._id) === String(subject._id)))
      .map((subject) => subject.name).sort((a, b) => a.localeCompare(b, "vi"));
    const activeSubjectsWithoutPublishedUnits = activeSubjects
      .filter((subject) => !syllabusRows.some((row) => String(row.subject._id) === String(subject._id)))
      .map((subject) => subject.name).sort((a, b) => a.localeCompare(b, "vi"));
    const types = classPlan.reduce((result, item) => {
      result[item.classType] = (result[item.classType] || 0) + 1;
      return result;
    }, {});
    const coverage = [...new Set(classPlan.map((item) => item.subjectName))].sort((a, b) => a.localeCompare(b, "vi"));
    const distribution = [...new Set(classPlan.map((item) => item.teacherId))].map((teacherId) => {
      const row = classPlan.find((item) => item.teacherId === teacherId);
      return { teacherId, teacherName: row.teacherName, plannedClasses: classPlan.filter((item) => item.teacherId === teacherId).length };
    }).sort((a, b) => b.plannedClasses - a.plannedClasses || a.teacherName.localeCompare(b.teacherName, "vi"));
    const paidPrices = await db.collection("classes").find({
      classType: "PAID", isDemo: { $ne: true }, isDeleted: { $ne: true }, price: { $exists: true },
    }, { projection: { price: 1 } }).toArray();
    const validPrices = paidPrices.map((item) => Number(item.price?.toString?.() || item.price))
      .filter((amount) => Number.isInteger(amount) && amount >= 1000 && amount <= 5000000);
    const paidPriceReference = median(validPrices);
    for (const item of classPlan) item.priceVnd = item.classType === "PAID" ? paidPriceReference : 0;

    const result = {
      planVersion: "DATA01-DRY-RUN-V1",
      generatedAt: now.toISOString(),
      planSha256: sha256(JSON.stringify(classPlan)),
      environment: {
        database: db.databaseName,
        nodeEnvironment: process.env.NODE_ENV || "unspecified",
        readOnly: true,
        databaseWrites: 0,
        fileWrites: 0,
        transactions: 0,
        paymentOrFinancialWrites: 0,
        accountChanges: 0,
        deletions: 0,
      },
      window: { targetFirstSessionFromLocalDate: startWindow, targetLastSessionByLocalDate: finalWindow },
      inventory: {
        activeVerifiedTeachers: users.length,
        activeVerifiedTeachersWithCurrentContract: qualifiedTeachers.length,
        activeSubjects: activeSubjects.length,
        activeCoursesInGrades6To12: activeCourses.length,
        eligibleCoursesWithApprovedTeacher: eligibleRows.length,
        coursesWithPublishedSyllabusAndAtLeastEightUnits: syllabusRows.length,
        distinctTeacherCoursePairsWithPublishedSyllabus: pairs.length,
        scheduledSessionsIncludedInCollisionCheck: busySessions.length,
      },
      proposal: {
        requestedClasses: CLASS_COUNT,
        plannedClasses: classPlan.length,
        classTypes: types,
        paidPriceReferenceMedianVnd: paidPriceReference,
        minimumEnrollment: 5,
        subjectsCovered: coverage,
        teacherDistribution: distribution,
        classes: classPlan,
      },
      blockers: [
        ...(classPlan.length !== CLASS_COUNT ? ["Schedule and curriculum preflight produced only " + classPlan.length + " of 30 planned classes."] : []),
        ...(types.PAID !== 18 || types.FREE !== 12 ? ["The requested 18 paid / 12 free split was not reached."] : []),
        ...(activeSubjectsWithoutTeacher.length ? ["No verified contracted teacher with approved authorization: " + activeSubjectsWithoutTeacher.join(", ") + "."] : []),
        ...(activeSubjectsWithoutPublishedUnits.length ? ["No eligible published curriculum with at least 8 units: " + activeSubjectsWithoutPublishedUnits.join(", ") + "."] : []),
        "Thirty unique, topic-matched class-cover image files are not available in this proposal.",
        "The schedule must be rechecked immediately before apply.",
      ],
      approvalGate: {
        applyEnabled: false,
        reason: "Review this exact plan, confirm the test database and backup, and authorize apply before any database write.",
      },
    };
    const json = JSON.stringify(result, null, 2) + "\n";
    if (args.out) {
      const outputPath = path.resolve(process.cwd(), args.out);
      fs.writeFileSync(outputPath, json, { encoding: "utf8", flag: "w" });
      process.stdout.write(JSON.stringify({
        readOnly: true,
        planFile: outputPath,
        planSha256: result.planSha256,
        plannedClasses: classPlan.length,
        classTypes: types,
      }, null, 2) + "\n");
    } else {
      process.stdout.write(json);
    }
  } finally {
    await client.close();
  }
}

if (require.main === module) {
  main().catch((error) => {
    process.stderr.write("DATA 01 read-only planner failed: " + (error.code || error.name) + "\n");
    process.exitCode = 1;
  });
}

module.exports = { main, localDay, addDays, weekday, overlaps };
