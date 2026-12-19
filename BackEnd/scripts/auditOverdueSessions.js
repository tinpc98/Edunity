/**
 * READ-ONLY DRY-RUN AUDIT — Overdue & Stuck Sessions (FIX 09)
 * Never modifies database records, revenues, or refunds.
 *
 * Usage:
 *   node BackEnd/scripts/auditOverdueSessions.js
 *   node BackEnd/scripts/auditOverdueSessions.js --uri=mongodb://127.0.0.1:27017/edunity
 */
require("dotenv").config({ path: require("path").join(__dirname, "..", ".env") });
const mongoose = require("mongoose");
const { Class, Session, SessionAttendance } = require("../src/models");

const POST_END_GRACE_MS = 30 * 60 * 1000;

async function auditOverdueSessions(uriArg) {
  const uri = uriArg || process.env.MONGODB_URI;
  if (!uri) {
    console.log("[AUDIT] No MongoDB URI available; skipping DB connection.");
    return null;
  }

  await mongoose.connect(uri);
  const now = new Date();
  const graceCutoff = new Date(now.getTime() - POST_END_GRACE_MS);

  const [
    overdueScheduled,
    overdueWaiting,
    overdueInProgress,
    openInterrupted,
    completedUncleaned,
  ] = await Promise.all([
    Session.countDocuments({ status: "SCHEDULED", endDatetime: { $lt: now }, isDeleted: { $ne: true } }),
    Session.countDocuments({ status: "WAITING", endDatetime: { $lt: now }, isDeleted: { $ne: true } }),
    Session.countDocuments({ status: "IN_PROGRESS", endDatetime: { $lt: graceCutoff }, isDeleted: { $ne: true } }),
    Session.countDocuments({ status: "INTERRUPTED", roomState: { $ne: "ENDED" }, isDeleted: { $ne: true } }),
    Session.countDocuments({ status: "COMPLETED", roomState: { $ne: "ENDED" }, isDeleted: { $ne: true } }),
  ]);

  const summary = {
    auditedAt: now.toISOString(),
    overdueScheduled,
    overdueWaiting,
    overdueInProgress,
    openInterrupted,
    completedUncleaned,
  };

  // Specific check for "Tiếng Nhật đi làm"
  const japaneseClasses = await Class.find({ className: /Tiếng Nhật đi làm/i, isDeleted: { $ne: true } })
    .select("_id className status")
    .lean();

  const japaneseDetails = [];
  for (const cls of japaneseClasses) {
    const sessions = await Session.find({ classId: cls._id, isDeleted: { $ne: true } })
      .sort({ startDatetime: 1 })
      .select("title sessionNumber status roomState startDatetime endDatetime actualStartAt actualEndAt endReason teacherPresence")
      .lean();
    for (const s of sessions) {
      const attendanceCount = await SessionAttendance.countDocuments({ sessionId: s._id, hasVerifiedConnection: true });
      japaneseDetails.push({
        className: cls.className,
        sessionNumber: s.sessionNumber,
        title: s.title,
        status: s.status,
        roomState: s.roomState,
        startDatetime: s.startDatetime,
        endDatetime: s.endDatetime,
        actualStartAt: s.actualStartAt || null,
        actualEndAt: s.actualEndAt || null,
        endReason: s.endReason || null,
        verifiedAttendanceCount: attendanceCount,
      });
    }
  }

  console.log("[AUDIT SUMMARY]", JSON.stringify(summary, null, 2));
  console.log("[JAPANESE CLASS SESSIONS]", JSON.stringify(japaneseDetails, null, 2));
  return { summary, japaneseDetails };
}

if (require.main === module) {
  const arg = process.argv.find((a) => a.startsWith("--uri="));
  auditOverdueSessions(arg ? arg.slice(6) : undefined)
    .then(async () => {
      if (mongoose.connection.readyState !== 0) await mongoose.disconnect();
      process.exit(0);
    })
    .catch(async (err) => {
      console.error("[AUDIT ERROR]", err.message);
      if (mongoose.connection.readyState !== 0) await mongoose.disconnect();
      process.exit(1);
    });
}

module.exports = { auditOverdueSessions };
