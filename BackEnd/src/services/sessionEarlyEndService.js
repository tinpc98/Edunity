const mongoose = require("mongoose");
const { SessionEarlyEnd, User } = require("../models");
const { AppError } = require("../utils/errors");
const { paged, validationError } = require("../utils/http");
const { notify } = require("./notificationService");

const MINUTE = 60_000;
const thresholds = Object.freeze({ reason: 5, notify: 15, review: 30 });
const preview = (scheduledEndAt, now) => {
  const earlyByMs = Math.max(0, scheduledEndAt.getTime() - now.getTime());
  return {
    scheduledEndAt, serverNow: now, earlyByMs,
    reasonRequired: earlyByMs >= thresholds.reason * MINUTE,
    notifyRequired: earlyByMs >= thresholds.notify * MINUTE,
    reviewRequired: earlyByMs >= thresholds.review * MINUTE,
    thresholds,
  };
};

const validate = (scheduledEndAt, now, input) => {
  const policy = preview(scheduledEndAt, now);
  if (!policy.earlyByMs) return null;
  const reason = typeof input === "string" ? input.trim() : "";
  if (policy.reasonRequired && !reason) {
    throw new AppError("Nhập lý do khi kết thúc buổi học sớm từ 5 phút.", "SESSION_EARLY_END_REASON_REQUIRED", 400);
  }
  if (reason.length > 500) throw validationError("Lý do tối đa 500 ký tự.");
  return { ...policy, reason: reason || undefined };
};

const record = async (lesson, cls, students, policy, session) => {
  if (!policy) return;
  const { earlyByMs, reason, reasonRequired, notifyRequired, reviewRequired, scheduledEndAt, serverNow } = policy;
  const teacher = await User.findById(lesson.teacherId).select("teacherProfile.fullName").session(session).lean();
  const teacherName = teacher?.teacherProfile?.fullName ||
    (String(cls.teacherId) === String(lesson.teacherId) ? cls.teacherName : undefined);
  const admins = notifyRequired ? await User.find({
    role: "ADMIN", status: "ACTIVE", isDeleted: { $ne: true },
  }).select("_id").session(session).lean() : [];
  const recipients = notifyRequired ? [...new Set(students.map(({ studentId }) => String(studentId)))] : [];
  await SessionEarlyEnd.create([{
    sessionId: lesson._id, classId: lesson.classId, teacherId: lesson.teacherId, teacherName,
    className: cls.className || lesson.className, sessionTitle: lesson.title, source: "TEACHER_MANUAL",
    scheduledEndAt, actualEndAt: serverNow, earlyByMs, reason, reasonRequired,
    notifiedAt: notifyRequired ? serverNow : undefined, notifiedStudentCount: recipients.length, notifiedAdminCount: admins.length,
    reviewStatus: reviewRequired ? "PENDING" : "NOT_REQUIRED",
  }], { session });

  const options = (audience) => ({ session, throwOnError: true, sessionId: lesson._id, dedupeKey: `early-end:${lesson._id}:${audience}` });
  const description = `Buổi "${lesson.title}" của lớp "${cls.className || lesson.className}" kết thúc sớm ${Math.floor(earlyByMs / MINUTE)} phút.`;
  for (const studentId of recipients) {
    await notify(studentId, "Buổi học đã kết thúc sớm", description, "SESSION_ENDED_EARLY", options("student"));
  }
  const actualEndLabel = serverNow.toLocaleString("vi-VN", { timeZone: "Asia/Ho_Chi_Minh" });
  for (const admin of admins) {
    await notify(admin._id, reviewRequired ? "Buổi kết thúc sớm cần xem xét" : "Giáo viên kết thúc buổi học sớm",
      `${teacherName || "Giáo viên"}. ${description} Giờ kết thúc thực tế: ${actualEndLabel}. Lý do: ${reason}`,
      "ADMIN_SESSION_ENDED_EARLY", options("admin"));
  }
};

const list = async (query, paging) => {
  const filter = {};
  if (query.status) {
    if (!["NOT_REQUIRED", "PENDING", "REVIEWED"].includes(query.status)) throw validationError("Trạng thái xem xét không hợp lệ.");
    filter.reviewStatus = query.status;
  }
  const [items, total] = await Promise.all([
    SessionEarlyEnd.find(filter).sort({ actualEndAt: -1, _id: -1 }).skip(paging.skip).limit(paging.pageSize)
      .populate("reviewedBy", "email").lean(),
    SessionEarlyEnd.countDocuments(filter),
  ]);
  return paged(items, total, paging);
};

const review = async (adminId, id, body) => {
  if (!mongoose.isObjectIdOrHexString(id)) throw new AppError("Không tìm thấy bản ghi kết thúc sớm.", "SESSION_EARLY_END_NOT_FOUND", 404);
  const reviewNote = typeof body.reviewNote === "string" ? body.reviewNote.trim() : "";
  if (!reviewNote || reviewNote.length > 1000) throw validationError("Nhập ghi chú xem xét từ 1 đến 1.000 ký tự.");
  const updated = await SessionEarlyEnd.findOneAndUpdate({ _id: id, reviewStatus: "PENDING" }, {
    $set: { reviewStatus: "REVIEWED", reviewedBy: adminId, reviewedAt: new Date(), reviewNote },
  }, { returnDocument: "after" }).lean();
  if (!updated) throw new AppError("Bản ghi không còn chờ xem xét.", "SESSION_EARLY_END_NOT_PENDING", 409);
  return updated;
};

module.exports = { preview, validate, record, list, review };
