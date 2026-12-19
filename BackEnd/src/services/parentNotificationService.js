const models = require("../models");
const { ParentContact, ParentPhoneLink, ParentNotificationOutbox, ParentPhoneQuota } = require("../models/parentRegistrationModels");
const { invitationToken, enqueue, active } = require("./parentPhoneLinkService");
const provider = require("./parentDeliveryProvider");
const { notify } = require("./notificationService");
const pii = require("../utils/pii");

const TEXT = {
  PARENT_LINK_CONFIRMED: "Liên kết phụ huynh đã được xác nhận.",
  PARENT_LINK_REVOKED: "Một liên kết phụ huynh đã được thu hồi. Mở Edunity để xem trạng thái.",
  STUDENT_CLASS_ENROLLED: "Con đã ghi danh lớp học thành công.",
  STUDENT_PAYMENT_CONFIRMED: "Học phí của con đã được ghi nhận.",
  STUDENT_CLASS_REMINDER: "Con có buổi học sắp bắt đầu.",
  STUDENT_ABSENT: "Kết quả điểm danh đã ghi nhận con vắng một buổi học.",
  STUDENT_LATE: "Kết quả điểm danh đã ghi nhận con đi muộn.",
  STUDENT_ASSIGNMENT_MISSING: "Con có bài tập quá hạn chưa nộp.",
  STUDENT_ASSESSMENT_PUBLISHED: "Có điểm kiểm tra mới đã công bố.",
  STUDENT_TEACHER_REVIEW_PUBLISHED: "Có nhận xét mới của giáo viên.",
  STUDENT_AI_EVALUATION_PUBLISHED: "Có đánh giá AI đã được giáo viên công bố.",
  STUDENT_CLASS_COMPLETED: "Có kết quả cuối khóa đã công bố.",
  STUDENT_REFUND_REQUESTED: "Edunity có yêu cầu hoàn tiền cần xem xét qua quy trình xác minh hiện tại.",
};
const EVENT_MAP = {
  ENROLLMENT_CONFIRMED: "STUDENT_CLASS_ENROLLED",
  ASSESSMENT_GRADED: "STUDENT_ASSESSMENT_PUBLISHED",
  ASSESSMENT_GRADE_UPDATED: "STUDENT_ASSESSMENT_PUBLISHED",
  FINAL_SUMMARY_PUBLISHED: "STUDENT_TEACHER_REVIEW_PUBLISHED",
  PERIODIC_REVIEW_PUBLISHED: "STUDENT_TEACHER_REVIEW_PUBLISHED",
  COURSE_COMMENT: "STUDENT_TEACHER_REVIEW_PUBLISHED",
};
const BOTH_CHANNELS = new Set(["STUDENT_CLASS_REMINDER", "STUDENT_ABSENT", "STUDENT_LATE", "STUDENT_ASSIGNMENT_MISSING",
  "STUDENT_CLASS_COMPLETED", "STUDENT_AI_EVALUATION_PUBLISHED"]);
const dayMs = 86_400_000;
const fromStarterKey = "parent-notifications:activated-at";

async function activatedAt(now) {
  const row = await ParentPhoneQuota.findOneAndUpdate({ _id: fromStarterKey }, { $setOnInsert: { createdAt: now } },
    { upsert: true, returnDocument: "after" }).lean();
  return row.createdAt;
}

async function authorizedLink(id, channel, event) {
  const isInvite = event === "PARENT_LINK_INVITED";
  const isRevoked = event === "PARENT_LINK_REVOKED";
  const row = await ParentPhoneLink.findOne({ _id: id, status: isInvite ? "PENDING_VERIFICATION" : isRevoked ? "REVOKED" : "ACTIVE",
    ...(isInvite && { expiresAt: { $gt: new Date() } }) }).select("+nonce").lean();
  if (!row || !await models.User.exists({ _id: row.studentId, role: "STUDENT", ...active })) return null;
  const contact = await ParentContact.findOne({ _id: row.contactId, accountStatus: { $ne: "SUSPENDED" } }).select("+phoneCipher").lean();
  if (!contact) return null;
  if (contact.parentUserId && !await models.User.exists({ _id: contact.parentUserId, role: "PARENT", ...active })) return null;
  if (isInvite) return channel === "SMS" ? { row, contact } : null;
  if (!contact.phoneVerifiedAt || (row.webLinkId && !isRevoked &&
      !await models.FamilyLink.exists({ _id: row.webLinkId, status: "LINKED", studentId: row.studentId, parentId: contact.parentUserId }))) return null;
  if (channel === "IN_APP" && (!contact.parentUserId || !row.webLinkId || contact.preferences?.inApp === false)) return null;
  if (channel === "SMS" && (!row.notificationConsentAt || !contact.preferences?.sms)) return null;
  if (event === "STUDENT_WEEKLY_REPORT" && contact.preferences?.weekly === false) return null;
  if (!["PARENT_LINK_CONFIRMED", "PARENT_LINK_REVOKED", "STUDENT_WEEKLY_REPORT", "STUDENT_REFUND_REQUESTED"].includes(event) &&
      contact.preferences?.alerts === false) return null;
  return { row, contact };
}

async function classScope(studentId) {
  const enrollment = await models.Enrollment.find({ studentId, enrollmentStatus: { $in: ["CONFIRMED", "COMPLETED"] } })
    .select("classId enrolledAt").lean();
  const classes = await models.Class.find({ _id: { $in: enrollment.map((row) => row.classId) },
    isDemo: { $ne: true }, isDeleted: { $ne: true }, status: { $in: ["OPEN", "IN_PROGRESS", "COMPLETED"] } })
    .select("status").lean();
  const identifiers = classes.map((row) => row._id);
  return { identifiers, classes, enrollments: enrollment };
}

async function publishedFinal(studentId, classId) {
  if (!await models.Class.exists({ _id: classId, status: "COMPLETED", isDemo: { $ne: true }, isDeleted: { $ne: true } }) ||
      !await models.Enrollment.exists({ classId, studentId, enrollmentStatus: { $in: ["CONFIRMED", "COMPLETED"] } })) return false;
  return models.StudentProgressReview.exists({ studentId, classId, reviewType: "FINAL_SUMMARY",
    status: { $in: ["PUBLISHED", "REVISED"] }, isFinalized: true, publishedAt: { $type: "date" }, isDemo: { $ne: true } });
}

async function publishedAi(studentId, evaluationId) {
  // Installed by the independent AI-report module when present.
  const model = models.FinalReportAiEvaluation;
  if (!model) return false;
  const evaluation = await model.findOne({ _id: evaluationId, studentId, status: "COMPLETED",
    publishedAt: { $type: "date" }, source: { $ne: "DEMO_SIMULATION" } }).lean();
  return Boolean(evaluation && await publishedFinal(studentId, evaluation.classId));
}

async function collectForLink(row, from, now) {
  const since = new Date(Math.max(+from, +row.acceptedAt, +now - dayMs));
  const { identifiers, classes, enrollments } = await classScope(row.studentId);
  const student = row.studentId;
  const aiSource = models.FinalReportAiEvaluation;
  const [notices, attendance, dueWork, reminders, payments, finalReviews, refunds, scheduleRefunds, aiEvaluations] = await Promise.all([
    models.Notification.find({ userId: student, type: { $in: Object.keys(EVENT_MAP) },
      createdAt: { $gte: since } }).select("type classId createdAt").limit(200).lean(),
    models.SessionAttendance.find({ studentId: student, classId: { $in: identifiers },
      evaluationStatus: "FINALIZED", attendanceStatus: { $in: ["ABSENT", "LATE"] }, finalizedAt: { $gte: since } })
      .select("sessionId attendanceStatus finalizedAt").limit(100).lean(),
    models.Assignment.find({ classId: { $in: classes.filter((entry) => entry.status === "IN_PROGRESS").map((entry) => entry._id) },
      $or: [{ dueAt: { $gte: since, $lte: now } }, { lateUntil: { $gte: since, $lte: now } }],
      status: { $in: ["PUBLISHED", "CLOSED"] }, isDeleted: { $ne: true }, isDemo: { $ne: true } })
      .select("classId dueAt lateUntil").limit(100).lean(),
    models.Session.find({ classId: { $in: identifiers }, status: "SCHEDULED", startDatetime: { $gte: now,
      $lte: new Date(+now + 30 * 60_000) }, isDemo: { $ne: true }, "rescheduleMetadata.rescheduledToSessionId": null })
      .select("startDatetime").limit(30).lean(),
    models.Payment.find({ enrollmentId: { $in: enrollments.map((entry) => entry._id) }, purpose: "TUITION",
      paymentStatus: "COMPLETED", paidAt: { $gte: since } }).select("paidAt").limit(50).lean(),
    models.StudentProgressReview.find({ studentId: student, classId: { $in: classes.filter(({ status }) => status === "COMPLETED").map(({ _id }) => _id) },
      reviewType: "FINAL_SUMMARY", isFinalized: true, status: { $in: ["PUBLISHED", "REVISED"] }, isDemo: { $ne: true },
      publishedAt: { $gte: since } }).select("classId publishedAt version").limit(100).lean(),
    models.RefundCase.find({ relatedEnrollmentId: { $in: enrollments.map(({ _id }) => _id) }, status: "WAITING_PARENT",
      createdAt: { $gte: since } }).select("createdAt").limit(30).lean(),
    models.ScheduleRefundRequest.find({ studentId: student, status: "PENDING", createdAt: { $gte: since } })
      .select("createdAt").limit(30).lean(),
    aiSource ? aiSource.find({ studentId: student, classId: { $in: identifiers }, status: "COMPLETED",
      publishedAt: { $gte: since }, source: { $ne: "DEMO_SIMULATION" } }).select("publishedAt").limit(50).lean() : [],
  ]);
  const [hosted, submissions] = await Promise.all([
    models.Session.find({ _id: { $in: attendance.map((entry) => entry.sessionId) }, status: "COMPLETED",
      actualStartAt: { $type: "date" }, attendanceFinalizedAt: { $type: "date" }, isDemo: { $ne: true } }).select("_id").lean(),
    models.AssignmentSubmission.find({ studentId: student, assignmentId: { $in: dueWork.map(({ _id }) => _id) } })
      .select("assignmentId workStatus latestSubmittedAt resubmitDueAt").lean(),
  ]);
  const realSessions = new Set(hosted.map((entry) => String(entry._id)));
  const submitted = new Map(submissions.map((entry) => [String(entry.assignmentId), entry]));
  const enrolled = new Map(enrollments.map((entry) => [String(entry.classId), entry.enrolledAt]));
  const events = [
    ...notices.map((item) => [EVENT_MAP[item.type], item._id, item.createdAt]),
    ...attendance.filter((item) => realSessions.has(String(item.sessionId))).map((item) =>
      [item.attendanceStatus === "ABSENT" ? "STUDENT_ABSENT" : "STUDENT_LATE", item.sessionId, item.finalizedAt]),
    ...dueWork.filter((item) => {
      const submission = submitted.get(String(item._id));
      return !(submission?.latestSubmittedAt || ["SUBMITTED", "RESUBMITTED", "GRADED", "PUBLISHED"].includes(submission?.workStatus)) &&
        +new Date(enrolled.get(String(item.classId)) || 0) <= +item.dueAt &&
        +new Date(submission?.resubmitDueAt || item.lateUntil || item.dueAt) <= +now;
    }).map((item) => ["STUDENT_ASSIGNMENT_MISSING", item._id, item.lateUntil || item.dueAt]),
    ...reminders.map((item) => ["STUDENT_CLASS_REMINDER", item._id, now]),
    ...payments.map((item) => ["STUDENT_PAYMENT_CONFIRMED", item._id, item.paidAt]),
    ...finalReviews.map((item) => ["STUDENT_CLASS_COMPLETED", `${item.classId}:${item.version || 1}`, item.publishedAt]),
    ...refunds.map((item) => ["STUDENT_REFUND_REQUESTED", `tuition:${item._id}`, item.createdAt]),
    ...scheduleRefunds.map((item) => ["STUDENT_REFUND_REQUESTED", `schedule:${item._id}`, item.createdAt]),
    ...aiEvaluations.map((item) => ["STUDENT_AI_EVALUATION_PUBLISHED", item._id, item.publishedAt]),
  ];
  for (const [event, id, at] of events) {
    await enqueue(row, event, id, "SMS", null, at);
    if (row.webLinkId && BOTH_CHANNELS.has(event)) await enqueue(row, event, id, "IN_APP", null, at);
  }
}

async function collectRecent(now = new Date(), { batch = 40 } = {}) {
  const started = await activatedAt(now);
  const cursorId = "parent-notifications:link-cursor";
  const cursor = await ParentPhoneQuota.findById(cursorId).lean();
  const rows = await ParentPhoneLink.find({ status: "ACTIVE", ...(cursor?.lastLinkId && { _id: { $gt: cursor.lastLinkId } }) })
    .sort({ _id: 1 }).limit(batch).lean();
  for (const row of rows) {
    const contact = await ParentContact.findById(row.contactId).select("preferences phoneVerifiedAt accountStatus").lean();
    if (contact?.phoneVerifiedAt && contact.accountStatus !== "SUSPENDED" && (contact.preferences?.sms || row.webLinkId)) {
      await collectForLink(row, started, now);
    }
  }
  await ParentPhoneQuota.updateOne({ _id: cursorId }, { $set: {
    lastLinkId: rows.length === batch ? rows.at(-1)._id : null,
  } }, { upsert: true });
}

function localDate(now) {
  return new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Ho_Chi_Minh" }).format(now);
}

async function weeklyRollup(row, from, to) {
  const { identifiers } = await classScope(row.studentId);
  const range = { $gte: from, $lt: to };
  const sessions = await models.Session.find({ classId: { $in: identifiers }, status: "COMPLETED", isDemo: { $ne: true },
    startDatetime: range }).select("_id").lean();
  const [student, attendance, assignments, tests, overview] = await Promise.all([
    models.User.findById(row.studentId).select("studentProfile.fullName").lean(),
    models.SessionAttendance.find({ studentId: row.studentId, sessionId: { $in: sessions.map((session) => session._id) },
      evaluationStatus: { $in: ["FINALIZED", "EXCUSED"] } }).select("attendanceStatus").lean(),
    models.AssignmentSubmission.countDocuments({ studentId: row.studentId, classId: { $in: identifiers }, isDemo: { $ne: true },
      latestSubmittedAt: range, workStatus: { $in: ["SUBMITTED", "RESUBMITTED", "GRADED", "PUBLISHED"] } }),
    models.AssessmentAttempt.distinct("assessmentId", { studentId: row.studentId, classId: { $in: identifiers },
      isDemo: { $ne: true }, submittedAt: range }),
    require("./learningProgressService").getOverview(row.studentId, { from: localDate(new Date(+from - 7 * dayMs)),
      to: localDate(to) }),
  ]);
  const points = overview.subjects.flatMap((subject) => subject.classes.flatMap((cls) => cls.scorePoints));
  const average = (start, end) => {
    const values = points.filter((point) => +new Date(point.date) >= +start && +new Date(point.date) < +end).map(({ value }) => value).filter(Number.isFinite);
    return values.length ? values.reduce((sum, value) => sum + value, 0) / values.length : null;
  };
  const score = average(from, to);
  const previous = average(new Date(+from - 7 * dayMs), from);
  const absent = attendance.filter((entry) => entry.attendanceStatus === "ABSENT").length;
  const attended = attendance.filter((entry) => ["PRESENT", "LATE"].includes(entry.attendanceStatus)).length;
  if (!(sessions.length || assignments || tests.length || score !== null)) return null;
  return `${(student?.studentProfile?.fullName || "Học sinh").slice(0, 70)}: ${attended}/${sessions.length} buổi, vắng ${absent}, nộp ${assignments} bài tập, làm ${tests.length} bài kiểm tra.` +
    (score === null ? "" : ` Điểm TB đã công bố ${score.toFixed(1)}/10.`) +
    (score !== null && previous !== null ? ` So với tuần trước ${score >= previous ? "+" : ""}${(score - previous).toFixed(1)}.` : "");
}

async function queueWeekly(now = new Date()) {
  const date = localDate(now);
  const cutoff = new Date(`${date}T20:00:00+07:00`);
  const rows = await ParentPhoneLink.find({ status: "ACTIVE", acceptedAt: { $lte: now } }).sort({ _id: 1 }).lean();
  const sentContacts = new Set();
  for (const row of rows) {
    for (const channel of ["SMS", "IN_APP"]) {
      const key = `${row.contactId}:${channel}`;
      if (sentContacts.has(key) || !await authorizedLink(row._id, channel, "STUDENT_WEEKLY_REPORT")) continue;
      await enqueue(row, "STUDENT_WEEKLY_REPORT", date, channel, null, cutoff);
      sentContacts.add(key);
    }
  }
}

async function render(job, scope) {
  if (job.event === "PARENT_LINK_INVITED") {
    if (String(scope.row.revision) !== job.entity || !scope.row.nonce) return null;
    const url = provider.webUrl("/parent/confirm-link", invitationToken(scope.row.nonce));
    return `EDUNITY: Số này vừa được khai báo để liên kết với một học sinh. Xác nhận hoặc từ chối tại ${url}`;
  }
  if (job.event === "STUDENT_WEEKLY_REPORT") {
    const since = new Date(+job.occurredAt - 7 * dayMs);
    const rows = await ParentPhoneLink.find({ contactId: scope.contact._id, status: "ACTIVE",
      acceptedAt: { $lte: job.occurredAt } }).sort({ _id: 1 }).limit(10).lean();
    const summaries = [];
    for (const row of rows) if (await authorizedLink(row._id, job.channel, job.event)) {
      const message = await weeklyRollup(row, new Date(Math.max(+since, +row.acceptedAt)), job.occurredAt);
      if (message) summaries.push(message);
    }
    if (!summaries.length) return null;
    return `EDUNITY – Học tập tuần qua\n${summaries.join("\n")}\n${provider.webUrl("/parent")}`;
  }
  if (job.event === "STUDENT_CLASS_COMPLETED" && !await publishedFinal(scope.row.studentId, job.entity.split(":")[0])) return null;
  if (job.event === "STUDENT_AI_EVALUATION_PUBLISHED" && !await publishedAi(scope.row.studentId, job.entity)) return null;
  if (job.event === "STUDENT_CLASS_REMINDER" && !await models.Session.exists({ _id: job.entity, status: "SCHEDULED",
    startDatetime: { $gt: new Date() } })) return null;
  if (["STUDENT_ABSENT", "STUDENT_LATE"].includes(job.event) &&
      (!await models.Session.exists({ _id: job.entity, status: "COMPLETED", actualStartAt: { $type: "date" }, isDemo: { $ne: true } }) ||
       !await models.SessionAttendance.exists({ sessionId: job.entity, studentId: scope.row.studentId, evaluationStatus: "FINALIZED",
         attendanceStatus: job.event === "STUDENT_ABSENT" ? "ABSENT" : "LATE" }))) return null;
  if (job.event === "STUDENT_ASSIGNMENT_MISSING" &&
      await models.AssignmentSubmission.exists({ assignmentId: job.entity, studentId: scope.row.studentId, latestSubmittedAt: { $type: "date" } })) return null;
  if (job.event === "STUDENT_REFUND_REQUESTED") {
    const [kind, id] = job.entity.split(":");
    const open = kind === "schedule"
      ? await models.ScheduleRefundRequest.exists({ _id: id, studentId: scope.row.studentId, status: "PENDING" })
      : await models.RefundCase.exists({ _id: id, status: "WAITING_PARENT",
        relatedEnrollmentId: { $in: await models.Enrollment.distinct("_id", { studentId: scope.row.studentId }) } });
    if (!open) return null;
  }
  const text = TEXT[job.event];
  return text ? `EDUNITY: ${text}${job.channel === "SMS" ? ` ${provider.webUrl("/parent")}` : ""}` : null;
}

async function runOutbox({ limit = 10, now = new Date() } = {}) {
  await ParentNotificationOutbox.updateMany({ status: "PROCESSING", leaseUntil: { $lte: now } },
    { $set: { status: "FAILED", failedAt: now, errorCode: "DELIVERY_UNCERTAIN", leaseUntil: null } });
  for (let i = 0; i < limit; i++) {
    const job = await ParentNotificationOutbox.findOneAndUpdate({ status: "PENDING", availableAt: { $lte: now } },
      { $set: { status: "PROCESSING", leaseUntil: new Date(Date.now() + 120_000) }, $inc: { attempts: 1 } },
      { sort: { availableAt: 1, _id: 1 }, returnDocument: "after" }).lean();
    if (!job) break;
    let result;
    let deferred = false;
    try {
      const initial = await authorizedLink(job.linkId, job.channel, job.event);
      if (!initial && job.event === "PARENT_LINK_INVITED") {
        const link = await ParentPhoneLink.findOne({ _id: job.linkId, status: "PENDING_VERIFICATION", expiresAt: { $gt: now } })
          .select("studentId").lean();
        deferred = Boolean(link && await models.User.exists({ _id: link.studentId, status: "PENDING",
          pendingParentRegistration: { $type: "string" }, isDeleted: { $ne: true } }));
      }
      const content = initial && await render(job, initial);
      // Re-read consent and link state after rendering, immediately before delivery.
      const scope = content && await authorizedLink(job.linkId, job.channel, job.event);
      if (deferred) result = { status: "PENDING", availableAt: new Date(+now + 60_000) };
      else if (!scope || (job.event === "PARENT_LINK_INVITED" && String(scope.row.revision) !== job.entity)) result = { status: "CANCELLED" };
      else if (job.channel === "SMS") {
        const receipt = await provider.sendSms(pii.decrypt(scope.contact.phoneCipher), content, job.event);
        result = { status: "SENT", sentAt: new Date(), providerMessageId: receipt.messageId };
      } else {
        await notify(scope.contact.parentUserId, "Thông báo học tập", content, job.event, {
          targetId: scope.row.studentId, dedupeKey: job.key, throwOnError: true,
        });
        result = { status: "DELIVERED", sentAt: new Date() };
      }
    } catch (error) {
      const errorCode = error.code || "PARENT_DELIVERY_FAILED";
      const retry = job.attempts < 3 && (job.channel === "IN_APP" ||
        ["PARENT_DELIVERY_UNAVAILABLE", "SMS_PROVIDER_THROTTLED"].includes(errorCode));
      result = retry ? { status: "PENDING", availableAt: new Date(Date.now() + job.attempts * 120_000), errorCode } :
        { status: "FAILED", failedAt: new Date(), errorCode };
    }
    await ParentNotificationOutbox.updateOne({ _id: job._id, status: "PROCESSING", attempts: job.attempts },
      { $set: { ...result, leaseUntil: null }, ...(deferred && { $inc: { attempts: -1 } }) });
  }
}

module.exports = { collectRecent, queueWeekly, runOutbox };
