const { Session, Enrollment, Payment } = require("../models");
const sessionService = require("./sessionService");
const { paged, validationError } = require("../utils/http");
const { addCalendarDays, getZonedParts, parseDateTimeInZone, zonedWallTimeToUtc } = require("../utils/timezone");

const SCHEDULE_TIMEZONE = "Asia/Ho_Chi_Minh";

class StudentService {
  async getMySessions(studentId, fromDate, toDate, now = new Date()) {
    // 1. Get confirmed enrollments
    const enrollments = await Enrollment.find({
      studentId,
      enrollmentStatus: "CONFIRMED"
    }).lean();
    
    if (!enrollments.length) return [];
    
    const classIds = enrollments.map(e => e.classId);
    const scheduleVersions = new Map(enrollments.map((item) => [String(item.classId), item.scheduleVersion ?? 0]));
    
    // 2. Default date range: today to 14 days later (plus active sessions crossing midnight)
    const filter = { classId: { $in: classIds } };
    if (fromDate || toDate) {
      const from = parseDateTimeInZone(fromDate, "from", SCHEDULE_TIMEZONE);
      const to = parseDateTimeInZone(toDate, "to", SCHEDULE_TIMEZONE);
      if (fromDate && !from) throw validationError("from is not a valid date");
      if (toDate && !to) throw validationError("to is not a valid date");
      filter.startDatetime = {
        ...(from ? { $gte: from } : {}),
        ...(to ? { $lte: to } : {}),
      };
    } else {
      const { year, month, day } = getZonedParts(now, SCHEDULE_TIMEZONE);
      const today = { year, month, day };
      const from = zonedWallTimeToUtc(today, SCHEDULE_TIMEZONE);
      const to = zonedWallTimeToUtc(addCalendarDays(today, 14), SCHEDULE_TIMEZONE);
      filter.$or = [
        { startDatetime: { $gte: from, $lte: to } },
        {
          status: { $in: ["SCHEDULED", "WAITING", "IN_PROGRESS", "INTERRUPTED"] },
          endDatetime: { $gte: now },
          startDatetime: { $lte: to },
        },
      ];
    }

    const sessions = await Session.find(filter).select("-contents").sort({ startDatetime: 1 }).lean();
    
    return sessions.filter((item) => !(item.scheduleVersion > 0) ||
      scheduleVersions.get(String(item.classId)) === item.scheduleVersion).map(s => {
      const start = new Date(s.startDatetime);
      const end = new Date(s.endDatetime);
      // Earliest moment a Teacher may press Start (startSession); the clock never opens the room by itself
      const windowStart = new Date(start.getTime() - 10 * 60 * 1000);
      // A Student can join only after the Teacher started teaching (same rule as POST /sessions/:id/join)
      const isJoinableStatus = s.status === "IN_PROGRESS" && s.roomState === "LIVE";
      const canJoin = isJoinableStatus && now >= windowStart && now <= end;
      
      return {
        ...s,
        id: s._id.toString(),
        canJoin
      };
    });
  }

  // Kept for the existing student screens; same checks and response as POST /sessions/:id/join
  async joinSession(studentId, sessionId) {
    return sessionService.joinSession({ id: studentId, role: "STUDENT" }, sessionId);
  }

  async getMyPayments(studentId, paging) {
    const relatedIds = await Enrollment.distinct("_id", { studentId });
    const filter = { purpose: { $ne: "DONATION" }, enrollmentId: { $in: relatedIds } };
    const query = Payment.find(filter).select("enrollmentId payerUserId amount paymentStatus purpose currency gateway gatewayReference paidAt createdAt")
      .sort({ createdAt: -1, _id: -1 });
    if (paging) query.skip(paging.skip).limit(paging.pageSize);
    const [payments, total] = await Promise.all([
      query.lean(),
      paging ? Payment.countDocuments(filter) : null,
    ]);
    
    const enrollmentIds = payments.map(p => p.enrollmentId);
    const enrollments = await Enrollment.find({ _id: { $in: enrollmentIds }, studentId })
      .populate("classId", "className")
      .lean();
      
    const enrollmentMap = enrollments.reduce((acc, e) => {
      acc[e._id.toString()] = e;
      return acc;
    }, {});
    
    const items = payments.map(p => {
      const e = enrollmentMap[String(p.enrollmentId)];
      const { payerUserId, gatewayReference, ...payment } = p;
      const byParent = String(payerUserId) !== String(studentId);
      return {
        ...payment,
        gatewayReference: byParent ? null : gatewayReference,
        paidByParent: byParent,
        id: p._id.toString(),
        classId: e?.classId?._id || null,
        className: e && e.classId ? e.classId.className : "Unknown Class",
        enrollmentStatus: e ? e.enrollmentStatus : "UNKNOWN"
      };
    });
    return paging ? paged(items, total, paging) : items;
  }
  /**
   * Who may watch a recording: an Admin, the Teacher who owns the Session, and a Student whose enrollment in the
   * class is CONFIRMED or COMPLETED (a finished class must not lock its students out of the replays).
   */
  async getRecording(user, sessionId) {
    const mongoose = require("mongoose");
    const { AppError, FORBIDDEN } = require("../utils/errors");
    const storageService = require("./storageService");
    const demoAccess = require("./demoAccess");

    if (!mongoose.isValidObjectId(sessionId)) throw new AppError("Session not found", "SESSION_NOT_FOUND", 404);
    const session = await Session.findById(sessionId).lean();
    if (!session) throw new AppError("Session not found", "SESSION_NOT_FOUND", 404);
    
    if (user.role === "TEACHER") {
      if (session.teacherId.toString() !== user.id.toString()) throw FORBIDDEN("Not the teacher of this session");
      if (session.isDemo) await demoAccess.assertController(session, user.id, true);
    } else if (user.role !== "ADMIN") {
      const enrollment = session.isDemo
        ? user.role === "STUDENT" && await demoAccess.studentEligible(session, user.id) &&
          await require("../models").SessionAttendance.exists({ sessionId, studentId: user.id, hasVerifiedConnection: true })
        : await Enrollment.exists({
        studentId: user.id,
        classId: session.classId,
        enrollmentStatus: { $in: ["CONFIRMED", "COMPLETED"] },
      });
      if (!enrollment) throw FORBIDDEN("Not enrolled in this class");
    }
    
    if (!session.recording) throw new AppError("No recording available", "RECORDING_NOT_FOUND", 404);
    
    if (session.recording.status !== "AVAILABLE") {
      return {
        sessionId: session._id.toString(),
        status: session.recording.status,
        durationSeconds: session.recording.durationSeconds,
        availableAt: session.recording.availableAt,
        playbackUrl: null,
        expiresAt: null
      };
    }
    
    const signed = storageService.createSignedUrl(session.recording.storageKey);
    return {
      sessionId: session._id.toString(),
      status: session.recording.status,
      durationSeconds: session.recording.durationSeconds,
      availableAt: session.recording.availableAt,
      playbackUrl: signed ? signed.url : null,
      expiresAt: signed ? signed.expiresAt : null
    };
  }
}

module.exports = new StudentService();
