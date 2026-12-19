const mongoose = require("mongoose");
const { Class, ClassScheduleChange, ClassScheduleConsent, Enrollment, Session, User } = require("../models");
const { AppError, CLASS_NOT_FOUND, FORBIDDEN } = require("../utils/errors");
const { validationError } = require("../utils/http");
const {
  HOUR_MS,
  V4_MINIMUM_ENROLLMENT,
  enrollmentCutoff,
  firstSessionStart,
  hasEnrollmentPolicy,
  policyFor,
  isV4Class,
  isFixedMinimumEnrollmentClass,
  isV4AutoCancelEnabled,
  computeSeatMetrics,
} = require("../utils/classEnrollmentPolicy");
const { getZonedParts, parseDateTimeInZone, zonedWallTimeToUtc } = require("../utils/timezone");
const { runInTeacherScheduleTx } = require("../utils/teacherScheduleLock");
const { audit } = require("./auditService");
const { notify, notifyAdmins } = require("./notificationService");
const { notifyLinkedParents } = require("./familyLinkService");
const { releaseReservation } = require("./reservationService");
const { queueClassCancellationRefund, restoreConsumedScholarship, holdCancelledEnrollmentEarning, holdV4ChoiceWindowEarning, confirmedTuition } = require("./refundService");

const notDeleted = { isDeleted: { $ne: true } };
const plannedStatuses = ["SCHEDULED", "WAITING"];
const beganStatuses = ["IN_PROGRESS", "COMPLETED", "INTERRUPTED"];
const DAY_MS = 24 * HOUR_MS;
const confirmed = (cls) => ({
  classId: cls._id, enrollmentStatus: "CONFIRMED",
  ...(cls.scheduleVersion > 0 && { scheduleVersion: cls.scheduleVersion }),
});
const confirmedCountOf = (cls, session = null) => Enrollment.countDocuments(confirmed(cls)).session(session);
const reservedCountOf = (cls, session = null, now = new Date()) =>
  Enrollment.countDocuments({
    classId: cls._id,
    enrollmentStatus: "PENDING_PAYMENT",
    holdExpiresAt: { $gt: now },
    ...(cls.scheduleVersion > 0 && { scheduleVersion: cls.scheduleVersion }),
  }).session(session);
const seatMetricsOf = async (cls, session = null, now = new Date()) => {
  const [confirmedCount, reservedCount] = await Promise.all([
    confirmedCountOf(cls, session),
    reservedCountOf(cls, session, now),
  ]);
  return computeSeatMetrics(cls, { confirmedCount, reservedCount, now });
};
const pendingConsent = (cls) => ({ classId: cls._id, version: cls.scheduleVersion, status: "PENDING" });
const hasManagedEnrollmentPolicy = (cls) => hasEnrollmentPolicy(cls) || isV4Class(cls);
const minimumEnrollmentOf = (cls) => isV4Class(cls) ? V4_MINIMUM_ENROLLMENT : cls.minimumEnrollment;
const cutoffForClass = (cls, first) => first && hasManagedEnrollmentPolicy(cls)
  ? enrollmentCutoff(first, policyFor(cls))
  : cls.enrollmentEnd;
const localDateString = (value) => {
  const parts = getZonedParts(value);
  return [parts.year, String(parts.month).padStart(2, "0"), String(parts.day).padStart(2, "0")].join("-");
};
const canContinue = (cls, count) => {
  if (isFixedMinimumEnrollmentClass(cls)) return count >= minimumEnrollmentOf(cls);
  return count >= cls.minimumEnrollment || (count > 0 && cls.enrollmentPlan?.action === "CONTINUE" && cls.enrollmentPlan.status === "CHOSEN");
};
const hasBegun = (sessions) => sessions.some((item) => item.actualStartAt || beganStatuses.includes(item.status));
const canRequestReschedule = (cls, sessions, first, confirmedCount, now) => {
  const cutoff = cutoffForClass(cls, first);
  return Boolean(
    cls.status === "OPEN" && !cls.isDemo && hasManagedEnrollmentPolicy(cls) && first && first > now &&
    !hasBegun(sessions) && confirmedCount < minimumEnrollmentOf(cls) && (cls.scheduleVersion ?? 0) === 0 &&
    cls.enrollmentPlan?.status !== "PENDING" && cutoff && now >= new Date(cutoff.getTime() - DAY_MS) && now < cutoff
  );
};
const plannedSessions = (sessions) => sessions.filter(
  ({ status, lifecycleState }) => plannedStatuses.includes(status) && lifecycleState !== "RESCHEDULED"
);
const planError = (message) => new AppError(message, "CLASS_ENROLLMENT_PLAN_UNAVAILABLE", 409);
const runInTransaction = (callback) => require("./teacherClassService").runInTransaction(callback);
const activeClassFilter = (cls) => ({ _id: cls._id, status: "OPEN", updatedAt: cls.updatedAt, ...notDeleted });

const describeEnrollmentPolicy = async (cls, sessions, now = new Date()) => {
  if (!hasManagedEnrollmentPolicy(cls)) return null;
  const firstSessionAt = firstSessionStart(plannedSessions(sessions));
  const lastSessionAt = plannedSessions(sessions).reduce(
    (last, item) => (!last || item.endDatetime > last ? item.endDatetime : last), null
  );
  const metrics = await seatMetricsOf(cls, null, now);
  const { confirmedCount, reservedCount, occupiedCount, availableCount, isReadyToStart, enrollmentPolicyVersion } = metrics;
  const fixedMinimumPolicy = isFixedMinimumEnrollmentClass(cls);
  const cutoff = cls.status === "OPEN" || cls.status === "CANCELLED" || cls.status === "IN_PROGRESS" || cls.status === "COMPLETED"
    ? (cls.status === "OPEN" && firstSessionAt ? cutoffForClass(cls, firstSessionAt) : cls.enrollmentEnd)
    : firstSessionAt && enrollmentCutoff(firstSessionAt, policyFor(cls));
  const v4 = isV4Class(cls);
  const autoCancelEnabled = fixedMinimumPolicy || isV4AutoCancelEnabled();
  const minRequired = minimumEnrollmentOf(cls);
  const canReschedule = canRequestReschedule(cls, sessions, firstSessionAt, confirmedCount, now);
  return {
    minimumEnrollment: minRequired,
    enrollmentPolicyVersion,
    isV4Policy: v4,
    fixedMinimumPolicy,
    autoCancelEnabled: v4 ? autoCancelEnabled : true,
    confirmedCount,
    reservedCount,
    occupiedCount,
    availableCount,
    isReadyToStart,
    underfilledAtCutoff: Boolean(
      !cls.isDemo && cls.status === "OPEN" && cutoff && new Date(cutoff) <= now && confirmedCount < minRequired
    ),
    missingCount: Math.max(0, minRequired - confirmedCount),
    cutoff,
    firstSessionAt,
    lastSessionAt,
    canReschedule,
    canReviewPlan: Boolean(
      cls.status === "OPEN" && cls.enrollmentPlan?.status === "PENDING" &&
      (cls.scheduleVersion ?? 0) === 0 && cutoff && now < cutoff && firstSessionAt > now &&
      confirmedCount < minRequired && !hasBegun(sessions)
    ),
    canContinue: fixedMinimumPolicy ? false : (confirmedCount > 0 || (!!cutoff && now < cutoff)),
    canCancelUnderfilled: fixedMinimumPolicy ? false : (v4 ? autoCancelEnabled : true),
    enrollmentCancellation: cls.status === "CANCELLED" && cls.enrollmentCancellation?.reason === "LOW_ENROLLMENT" ? {
      reason: cls.enrollmentCancellation.reason || null,
      cancelledAt: cls.enrollmentCancellation.cancelledAt || null,
      confirmedCount: cls.enrollmentCancellation.confirmedCount ?? null,
      choiceWindowHours: cls.enrollmentCancellation.choiceWindowHours ?? null,
      choiceDeadlineAt: cls.enrollmentCancellation.choiceDeadlineAt || null,
      mode: cls.enrollmentCancellation.mode || null,
    } : null,
    ...(cls.status === "CANCELLED" && fixedMinimumPolicy ? await (async () => {
      const counts = await Enrollment.aggregate([
        { $match: { classId: cls._id, enrollmentStatus: "CANCELLED", cancellationChoiceStatus: { $in: ["PENDING_CHOICE", "TRANSFERRED", "REFUND_SELECTED", "EXPIRED_AUTO_REFUND"] } } },
        { $group: { _id: "$cancellationChoiceStatus", count: { $sum: 1 } } },
      ]);
      const byStatus = Object.fromEntries(counts.map((c) => [c._id, c.count]));
      return {
        choiceSummary: {
          pendingChoiceCount: byStatus.PENDING_CHOICE || 0,
          transferredCount: byStatus.TRANSFERRED || 0,
          refundSelectedCount: byStatus.REFUND_SELECTED || 0,
          expiredAutoRefundCount: byStatus.EXPIRED_AUTO_REFUND || 0,
        },
      };
    })() : {}),
    policy: policyFor(cls),
    pendingConfirmations: cls.scheduleVersion > 0 ? await ClassScheduleConsent.countDocuments(pendingConsent(cls)) : 0,
    canChoosePlan: cls.status === "OPEN" && firstSessionAt > now && !hasBegun(sessions) && confirmedCount < minRequired,
  };
};

const readClassState = async (classId, session) => {
  if (!mongoose.isObjectIdOrHexString(classId)) throw CLASS_NOT_FOUND();
  const cls = await Class.findOne({ _id: classId, ...notDeleted }).session(session).lean();
  if (!cls) throw CLASS_NOT_FOUND();
  const sessions = await Session.find({ classId: cls._id }).session(session).lean();
  const planned = plannedSessions(sessions);
  const first = firstSessionStart(planned);
  return { cls, sessions, planned, first, beforeTeaching: cls.status === "OPEN" && !hasBegun(sessions) && Boolean(first) };
};

const saveClass = async (cls, fields, session) => {
  const updated = await Class.updateOne(activeClassFilter(cls), { $set: fields }, { session });
  if (updated.matchedCount !== 1) throw planError("Lớp vừa thay đổi. Hãy tải lại để xem trạng thái mới nhất.");
};

const record = (cls, action, afterState, session, adminId = null) => audit({
  actorAdminId: adminId,
  action,
  targetType: "Class",
  targetId: cls._id,
  afterState,
}, session);

const notifyClassMember = (userId, cls, kind, title, content, key, session) => notify(
  userId, title, content, kind,
  { session, dedupeKey: `${kind}:${cls._id}:${key}`, throwOnError: true }
);

const cancelManagedEnrollment = async (enrollment, cls, reason, now, session, scheduleRequest, skipRefund = false) => {
  if (enrollment.enrollmentStatus === "PENDING_PAYMENT") {
    if (await releaseReservation(enrollment._id, "CANCELLED", { session })) {
      await Enrollment.updateOne({ _id: enrollment._id }, { $set: { cancellationReason: reason } }, { session });
    }
    return null;
  }
  const updated = await Enrollment.updateOne({ _id: enrollment._id, enrollmentStatus: "CONFIRMED" }, {
    $set: { enrollmentStatus: "CANCELLED", holdExpiresAt: null, cancellationReason: reason },
  }, { session });
  if (updated.modifiedCount !== 1) return null;
  await Class.updateOne({ _id: cls._id, enrolledCount: { $gt: 0 } }, { $inc: { enrolledCount: -1 } }, { session });
  const refund = skipRefund ? null : await queueClassCancellationRefund(enrollment, cls.className, now, session, reason, scheduleRequest);
  await restoreConsumedScholarship(enrollment._id, now, session);
  await holdCancelledEnrollmentEarning(enrollment, skipRefund ? "ENROLLMENT_REFUNDED" : reason, now, session);
  return refund;
};

const cancelClass = async (cls, confirmedCount, now, session, requestedBy = null, plan = cls.enrollmentPlan) => {
  const cancellation = { reason: "LOW_ENROLLMENT", cancelledAt: now, confirmedCount, requestedBy };
  const fields = { status: "CANCELLED", enrollmentCancellation: cancellation };
  if (requestedBy) fields.updatedBy = requestedBy;
  if (plan) {
    fields.enrollmentPlan = plan.status === "PENDING"
      ? { ...plan, status: "EXPIRED", reviewedAt: now }
      : plan;
  }
  await saveClass(cls, fields, session);
  await require("./adminClassService").cancelUnstartedSessions(cls._id, session);
  await ClassScheduleConsent.updateMany(
    { classId: cls._id, status: "PENDING" }, { $set: { status: "CANCELLED", respondedAt: now } }, { session }
  );
  await require("./scheduleRefundService").supersede({ classId: cls._id }, session);

  const enrollments = await Enrollment.find({
    classId: cls._id, enrollmentStatus: { $in: ["CONFIRMED", "PENDING_PAYMENT"] },
  }).session(session).lean();
  let queuedRefund = false;
  for (const enrollment of enrollments) {
    const refund = await cancelManagedEnrollment(enrollment, cls, "CLASS_CANCELLED_LOW_ENROLLMENT", now, session);
    if (refund) queuedRefund = true;
    await notifyClassMember(
      enrollment.studentId, cls, "CLASS_CANCELLED_LOW_ENROLLMENT", "Lớp học đã hủy do thiếu sĩ số",
      `Lớp "${cls.className}" đã hủy trước khai giảng.${refund ? " Hồ sơ hoàn học phí đã được chuyển xử lý." : ""}`,
      "student", session
    );
    if (enrollment.enrollmentStatus === "CONFIRMED") {
      await notifyLinkedParents(enrollment.studentId, "Lớp học của con đã hủy",
        `Lớp "${cls.className}" đã hủy do thiếu sĩ số.${refund ? " Hồ sơ hoàn học phí đã được chuyển xử lý." : ""}`,
        "FAMILY_CLASS_CANCELLED", cls._id, { session });
    }
  }
  if (queuedRefund) {
    const admins = await User.find({ role: "ADMIN", status: "ACTIVE", ...notDeleted }).select("_id").session(session).lean();
    for (const admin of admins) {
      await notifyClassMember(admin._id, cls, "REFUND_REQUESTED", "Hồ sơ hoàn học phí chờ xử lý",
        `Lớp "${cls.className}" đã hủy do thiếu sĩ số. Hãy kiểm tra hồ sơ hoàn học phí trong trang Quản lý hoàn tiền.`,
        "admin", session);
    }
  }
  await Class.updateOne({ _id: cls._id }, { $set: { enrolledCount: 0 } }, { session });
  await notifyClassMember(
    cls.teacherId, cls, "CLASS_CANCELLED_LOW_ENROLLMENT", "Lớp học đã hủy do thiếu sĩ số",
    `Lớp "${cls.className}" đã hủy với ${confirmedCount}/${cls.minimumEnrollment} học viên xác nhận.`,
    "teacher", session
  );
  await record(cls, "CLASS_CANCELLED_LOW_ENROLLMENT", { ...cancellation, minimumEnrollment: cls.minimumEnrollment }, session);
};

const cancelUnderfilledV4Class = async (cls, confirmedCount, now, session, requestedBy = null, plan = cls.enrollmentPlan) => {
  const CHOICE_HOURS = 48;
  const choiceDeadlineAt = new Date(now.getTime() + CHOICE_HOURS * HOUR_MS);
  const cancellation = {
    reason: "LOW_ENROLLMENT",
    cancelledAt: now,
    confirmedCount,
    requestedBy,
    choiceWindowHours: CHOICE_HOURS,
    choiceDeadlineAt,
    mode: "CHOICE_WINDOW",
  };
  const fields = { status: "CANCELLED", enrollmentCancellation: cancellation, enrolledCount: 0 };
  if (requestedBy) fields.updatedBy = requestedBy;
  if (plan) {
    fields.enrollmentPlan = plan.status === "PENDING"
      ? { ...plan, status: "EXPIRED", reviewedAt: now }
      : plan;
  }
  await saveClass(cls, fields, session);
  await require("./adminClassService").cancelUnstartedSessions(cls._id, session);
  await ClassScheduleConsent.updateMany(
    { classId: cls._id, status: "PENDING" }, { $set: { status: "CANCELLED", respondedAt: now } }, { session }
  );
  await require("./scheduleRefundService").supersede({ classId: cls._id }, session);

  const enrollments = await Enrollment.find({
    classId: cls._id,
    enrollmentStatus: { $in: ["CONFIRMED", "PENDING_PAYMENT"] },
  }).session(session).lean();

  for (const enrollment of enrollments) {
    if (enrollment.enrollmentStatus === "PENDING_PAYMENT") {
      if (await releaseReservation(enrollment._id, "CANCELLED", { session })) {
        await Enrollment.updateOne(
          { _id: enrollment._id },
          { $set: { cancellationReason: "CLASS_CANCELLED_LOW_ENROLLMENT" } },
          { session }
        );
      }
      await notifyClassMember(
        enrollment.studentId, cls, "CLASS_CANCELLED_LOW_ENROLLMENT",
        "Lớp học đã hủy do thiếu sĩ số",
        `Lớp "${cls.className}" đã hủy trước khai giảng. Giữ chỗ thanh toán của bạn đã được giải phóng.`,
        `pending:${enrollment._id}`, session
      );
      continue;
    }

    const tuitionSource = await confirmedTuition(enrollment, session);
    const updated = await Enrollment.updateOne(
      { _id: enrollment._id, enrollmentStatus: "CONFIRMED" },
      {
        $set: {
          enrollmentStatus: "CANCELLED",
          holdExpiresAt: null,
          cancellationReason: "CLASS_CANCELLED_LOW_ENROLLMENT",
          cancellationChoiceStatus: "PENDING_CHOICE",
          cancellationChoiceOpenedAt: now,
          cancellationChoiceDeadlineAt: choiceDeadlineAt,
          cancellationChosenAt: null,
          ...(tuitionSource?.payment?._id && !enrollment.sourcePaymentId
            ? { sourcePaymentId: tuitionSource.payment._id }
            : {}),
        },
      },
      { session }
    );
    if (updated.modifiedCount !== 1) continue;

    // Hold teacher earning without cancelling until student settles or 48h expires; DO NOT refund or restore scholarship yet.
    await holdV4ChoiceWindowEarning(enrollment, "CLASS_CANCELLED_LOW_ENROLLMENT", now, session);

    await notifyClassMember(
      enrollment.studentId, cls, "CLASS_CANCELLED_LOW_ENROLLMENT",
      "Lớp học đã hủy - Chọn lớp mới hoặc hoàn tiền trong 48 giờ",
      `Lớp "${cls.className}" chưa đủ 5 học sinh nên đã bị hủy. Bạn có 48 giờ để chọn chuyển sang lớp phù hợp hoặc yêu cầu hoàn trả.`,
      `choice:${enrollment._id}`, session
    );
    await notifyLinkedParents(
      enrollment.studentId,
      "Lớp học của con đã hủy do thiếu sĩ số",
      `Lớp "${cls.className}" đã hủy do chưa đủ 5 học sinh. Học sinh có 48 giờ để chọn chuyển lớp hoặc yêu cầu hoàn trả.`,
      "FAMILY_CLASS_CANCELLED_48H",
      `${cls._id}:${enrollment._id}`,
      { session }
    );
  }

  await Class.updateOne({ _id: cls._id }, { $set: { enrolledCount: 0 } }, { session });
  await notifyClassMember(
    cls.teacherId, cls, "CLASS_CANCELLED_LOW_ENROLLMENT", "Lớp học đã hủy do thiếu sĩ số",
    `Lớp "${cls.className}" đã hủy với ${confirmedCount}/${V4_MINIMUM_ENROLLMENT} học viên xác nhận. Học viên có 48 giờ chọn chuyển lớp hoặc hoàn trả.`,
    "teacher", session
  );
  await record(cls, "CLASS_CANCELLED_LOW_ENROLLMENT_V4_CHOICE", { ...cancellation, minimumEnrollment: V4_MINIMUM_ENROLLMENT }, session);
};

const proposedDates = (cls, first, body, now) => {
  const policy = policyFor(cls);
  if ((cls.scheduleVersion ?? 0) > 0) throw planError("Lớp đã được dời khai giảng thành công trước đó.");
  const currentCutoff = cutoffForClass(cls, first);
  const windowOpensAt = currentCutoff && new Date(currentCutoff.getTime() - DAY_MS);
  if (!currentCutoff || now < windowOpensAt || now >= currentCutoff) {
    throw planError("Chỉ được gửi và duyệt đề nghị trong 24 giờ trước hạn chốt tuyển sinh.");
  }
  const dateOnly = typeof body.proposedStartDate === "string"
    ? body.proposedStartDate
    : body.proposedFirstSessionAt instanceof Date
      ? localDateString(body.proposedFirstSessionAt)
      : null;
  if (!dateOnly || !/^\d{4}-\d{2}-\d{2}$/.test(dateOnly)) {
    throw validationError("Ngày khai giảng mới phải có định dạng YYYY-MM-DD.");
  }
  const selectedDay = getZonedParts(parseDateTimeInZone(dateOnly, "proposedStartDate"));
  const originalTime = getZonedParts(first);
  const proposedFirstSessionAt = zonedWallTimeToUtc({
    year: selectedDay.year, month: selectedDay.month, day: selectedDay.day,
    hour: originalTime.hour, minute: originalTime.minute, second: originalTime.second,
    millisecond: first.getUTCMilliseconds(),
  });
  if (!(proposedFirstSessionAt > first)) {
    throw validationError("Ngày khai giảng mới phải sau ngày khai giảng hiện tại.");
  }
  const proposedEnrollmentEnd = enrollmentCutoff(proposedFirstSessionAt, policy);
  if (proposedEnrollmentEnd.getTime() < now.getTime() + (policy.responseHours ?? 48) * HOUR_MS) {
    throw validationError(`Hạn chốt mới phải còn ít nhất ${policy.responseHours ?? 48} giờ để học viên xác nhận.`);
  }
  return { proposedFirstSessionAt, proposedEnrollmentEnd };
};
const chooseEnrollmentPlan = async (teacherId, classId, body, now = new Date()) => {
  const { action } = body;
  if (!["CONTINUE", "CANCEL", "RESCHEDULE"].includes(action)) throw validationError("Phương án xử lý không hợp lệ.");
  const reason = typeof body.reason === "string" ? body.reason.trim() : "";
  if (reason.length > 1000) throw validationError("Lý do tối đa 1.000 ký tự.");
  if (action === "RESCHEDULE" && !reason) throw validationError("Nhập lý do dời lịch.");

  const result = await runInTransaction(async (session) => {
    const { cls, sessions, first, beforeTeaching } = await readClassState(classId, session);
    if (String(cls.teacherId) !== String(teacherId)) throw FORBIDDEN("Bạn chỉ được xử lý lớp của mình.");
    if (action === "CANCEL" && cls.status === "CANCELLED" && cls.enrollmentCancellation?.reason === "LOW_ENROLLMENT") {
      return { status: cls.status, plan: cls.enrollmentPlan };
    }
    if (!beforeTeaching || !hasManagedEnrollmentPolicy(cls) || first <= now) {
      throw planError("Chỉ xử lý lớp áp dụng sĩ số tối thiểu trước khi bắt đầu giảng dạy.");
    }
    const v4 = isV4Class(cls);
    const fixedMinimumPolicy = isFixedMinimumEnrollmentClass(cls);
    const minRequired = minimumEnrollmentOf(cls);
    const confirmedCount = await confirmedCountOf(cls, session);
    if (confirmedCount >= minRequired) throw planError("Lớp đã đủ sĩ số tối thiểu.");
    if (fixedMinimumPolicy && action !== "RESCHEDULE") {
      throw new AppError(
        "Chính sách sĩ số tối thiểu 5 không cho phép tiếp tục dạy hoặc hủy thủ công khi chưa đủ học sinh xác nhận.",
        "FIXED_MINIMUM_DECISION_DISABLED",
        409
      );
    }
    if (v4 && action === "CANCEL") {
      if (!isV4AutoCancelEnabled() && !fixedMinimumPolicy) {
        throw new AppError(
          "Cơ chế hủy lớp thiếu sĩ số và lựa chọn chuyển lớp/hoàn tiền 48 giờ chưa được kích hoạt.",
          "V4_AUTO_CANCEL_DISABLED",
          409
        );
      }
      if (now < cls.enrollmentEnd) {
        await saveClass(cls, {
          enrollmentPlan: {
            _id: new mongoose.Types.ObjectId(),
            action: "CANCEL",
            status: "CHOSEN",
            reason,
            confirmedCount,
            minimumEnrollment: minRequired,
            firstSessionAt: first,
            requestedAt: now,
          },
        }, session);
        return { status: cls.status, className: cls.className, plan: cls.enrollmentPlan };
      }
      const plan = {
        _id: new mongoose.Types.ObjectId(),
        action: "CANCEL",
        status: "CHOSEN",
        reason,
        confirmedCount,
        minimumEnrollment: minRequired,
        firstSessionAt: first,
        requestedAt: now,
      };
      await cancelUnderfilledV4Class(cls, confirmedCount, now, session, teacherId, plan);
      return { status: "CANCELLED", plan };
    }
    if (action === "CONTINUE" && confirmedCount === 0 && now >= cls.enrollmentEnd) {
      throw planError("Cần ít nhất một học viên hợp lệ để tiếp tục dạy.");
    }
    if (action === "RESCHEDULE" && !canRequestReschedule(cls, sessions, first, confirmedCount, now)) {
      throw planError("Chỉ được dời một lần trong 24 giờ trước hạn chốt khi chưa đủ 5 học sinh xác nhận.");
    }
    if (action === "RESCHEDULE" && cls.enrollmentPlan?.status === "PENDING") {
      throw planError("Lớp đã có yêu cầu dời lịch đang chờ Admin duyệt.");
    }
    const plan = {
      _id: new mongoose.Types.ObjectId(),
      action,
      status: action === "RESCHEDULE" ? "PENDING" : "CHOSEN",
      reason,
      ...(action === "RESCHEDULE" && proposedDates(cls, first, body, now)),
      confirmedCount,
      minimumEnrollment: cls.minimumEnrollment,
      firstSessionAt: first,
      requestedAt: now,
    };
    if (action === "CANCEL" && now >= cls.enrollmentEnd) {
      await cancelClass(cls, confirmedCount, now, session, teacherId, plan);
      return { status: "CANCELLED", plan };
    }
    await saveClass(cls, { enrollmentPlan: plan }, session);
    await record(cls, "CLASS_ENROLLMENT_PLAN_SELECTED", { ...plan, teacherId }, session);
    if (action === "CONTINUE") {
      const students = await Enrollment.distinct("studentId", confirmed(cls)).session(session);
      for (const studentId of students) {
        await notifyClassMember(studentId, cls, "CLASS_LOW_ENROLLMENT_CONTINUES", "Lớp vẫn khai giảng theo lịch",
          `Giáo viên xác nhận tiếp tục tổ chức lớp "${cls.className}" theo lịch và học phí đã công bố.`,
          `continues:${cls.scheduleVersion ?? 0}`, session);
      }
    }
    return { status: cls.status, className: cls.className, plan };
  });
  if (result.plan?.status === "PENDING") {
    await notifyAdmins("Yêu cầu dời lịch và gia hạn tuyển sinh", `Lớp "${result.className}" cần duyệt phương án dời lịch.`, "CLASS_ENROLLMENT_PLAN_REQUESTED");
  }
  return result;
};

const reviewEnrollmentPlan = async (adminId, classId, planId, body, now = new Date()) => {
  if (!mongoose.isObjectIdOrHexString(classId)) throw CLASS_NOT_FOUND();
  const target = await Class.findOne({ _id: classId, ...notDeleted }).select("teacherId").lean();
  if (!target) throw CLASS_NOT_FOUND();
  const { decision } = body;
  const note = typeof body.reviewNote === "string" ? body.reviewNote.trim() : "";
  if (!["APPROVE", "REJECT"].includes(decision) || note.length > 1000 || (decision === "REJECT" && !note)) {
    throw validationError("Chọn quyết định hợp lệ và nhập lý do nếu từ chối.");
  }
  return runInTeacherScheduleTx(target.teacherId, async (session) => {
    const { cls, planned, first, beforeTeaching } = await readClassState(classId, session);
    const plan = cls.enrollmentPlan;
    if (!beforeTeaching || !hasManagedEnrollmentPolicy(cls) || plan?.status !== "PENDING" || String(plan._id) !== planId || first <= now) {
      throw planError("Yêu cầu đã được xử lý hoặc lớp đã đến giờ khai giảng.");
    }
    const enrollmentPlan = { ...plan, status: decision === "APPROVE" ? "APPROVED" : "REJECTED", reviewedAt: now, reviewNote: note };
    if (decision === "REJECT") {
      await saveClass(cls, { enrollmentPlan }, session);
      await record(cls, "CLASS_ENROLLMENT_PLAN_REJECTED", enrollmentPlan, session, adminId);
      await notifyClassMember(cls.teacherId, cls, "CLASS_ENROLLMENT_PLAN_REVIEWED", "Yêu cầu dời lịch bị từ chối", note, planId, session);
      return { status: cls.status, plan: enrollmentPlan };
    }
    if (await confirmedCountOf(cls, session) >= minimumEnrollmentOf(cls)) {
      throw planError("Lớp đã đủ sĩ số. Hãy từ chối yêu cầu gia hạn do thiếu sĩ số.");
    }
    if (first.getTime() !== plan.firstSessionAt.getTime()) throw planError("Lịch hiện tại đã thay đổi. Hãy gửi lại đề nghị.");
    const { proposedFirstSessionAt, proposedEnrollmentEnd: enrollmentEnd } = proposedDates(cls, first, {
      proposedFirstSessionAt: plan.proposedFirstSessionAt,
    }, now);
    const shift = (date) => new Date(date.getTime() + proposedFirstSessionAt.getTime() - first.getTime());
    const version = (cls.scheduleVersion ?? 0) + 1;
    const respondBy = new Date(now.getTime() + policyFor(cls).responseHours * HOUR_MS);
    const moved = planned.map((item) => ({
      _id: item._id,
      label: item.title,
      previousStart: item.startDatetime,
      previousEnd: item.endDatetime,
      startDatetime: shift(item.startDatetime),
      endDatetime: shift(item.endDatetime),
    }));
    const { assertNoTeacherOverlap } = require("./sessionService");
    await assertNoTeacherOverlap(cls.teacherId, moved, planned.map(({ _id }) => _id), session);
    const weekly = new Map();
    for (const item of moved) {
      const start = getZonedParts(item.startDatetime);
      const end = getZonedParts(item.endDatetime);
      if (start.day !== end.day || start.month !== end.month || start.year !== end.year) {
        throw validationError("Lịch mới có buổi học qua nửa đêm. Hãy chọn giờ khai giảng khác.");
      }
      const clock = (part) => [part.hour, part.minute].map((value) => String(value).padStart(2, "0")).join(":");
      const slot = { dayOfWeek: new Date(Date.UTC(start.year, start.month - 1, start.day)).getUTCDay(), startTime: clock(start), endTime: clock(end) };
      weekly.set(JSON.stringify(slot), slot);
    }
    await saveClass(cls, {
      enrollmentPlan, enrollmentEnd, scheduleVersion: version, scheduleResponseUntil: respondBy,
      startDate: proposedFirstSessionAt,
      endDate: new Date(Math.max(...moved.map(({ endDatetime }) => endDatetime.getTime()))),
      schedule: [...weekly.values()],
      updatedBy: adminId,
    }, session);
    await Session.bulkWrite(moved.map(({ _id, startDatetime, endDatetime }) => ({
      updateOne: {
        filter: { _id, status: { $in: plannedStatuses } },
        update: { $set: {
          startDatetime, endDatetime, status: "SCHEDULED", roomState: "NOT_OPEN",
          lifecycleState: "SCHEDULED", preOpenedAt: null, scheduleVersion: version,
        } },
      },
    })), { session });
    await require("./scheduleRefundService").supersede({ classId: cls._id, $or: [
      { scope: "CLASS" }, { effectiveSessionId: { $in: moved.map(({ _id }) => _id) } },
    ] }, session);
    await record(cls, "CLASS_ENROLLMENT_PLAN_APPROVED", { ...enrollmentPlan, enrollmentEnd }, session, adminId);
    const [change] = await ClassScheduleChange.create([{
      classId: cls._id, version, planId, reason: plan.reason, previousFirstSessionAt: first, firstSessionAt: proposedFirstSessionAt,
      previousEnrollmentEnd: cls.enrollmentEnd, enrollmentEnd, respondBy, reviewedBy: adminId, reviewedAt: now, reviewNote: note,
      sessions: moved.map((item) => ({
        sessionId: item._id, title: item.label, previousStart: item.previousStart, previousEnd: item.previousEnd,
        nextStart: item.startDatetime, nextEnd: item.endDatetime,
      })),
    }], { session });
    const affected = await Enrollment.find({
      classId: cls._id, enrollmentStatus: { $in: ["CONFIRMED", "PENDING_PAYMENT"] },
    }).session(session).lean();
    const consents = [];
    for (const enrollment of affected) {
      if (enrollment.enrollmentStatus === "CONFIRMED") {
        consents.push({ classId: cls._id, enrollmentId: enrollment._id, studentId: enrollment.studentId,
          scheduleChangeId: change._id, version, respondBy });
        await notifyLinkedParents(enrollment.studentId, "Lịch khai giảng của con đã thay đổi",
          `Lớp "${cls.className}" có lịch mới. Học viên cần phản hồi trong trang đăng ký của mình.`,
          "FAMILY_CLASS_RESCHEDULED", change._id, { session });
      } else {
        await cancelManagedEnrollment(enrollment, cls, "SCHEDULE_CHANGE_SUPERSEDED", now, session);
      }
      await notifyClassMember(
        enrollment.studentId, cls, "CLASS_SCHEDULE_CONFIRMATION", "Lịch khai giảng đã thay đổi",
        enrollment.enrollmentStatus === "CONFIRMED"
          ? `Lớp "${cls.className}" có lịch mới. Hãy phản hồi trong Đơn đăng ký của tôi trước hạn hiển thị.`
          : `Giữ chỗ theo lịch cũ của lớp "${cls.className}" đã kết thúc. Bạn có thể đăng ký theo lịch mới.`,
        planId, session
      );
    }
    if (consents.length) await ClassScheduleConsent.insertMany(consents, { session });
    await notifyClassMember(cls.teacherId, cls, "CLASS_ENROLLMENT_PLAN_REVIEWED", "Lịch khai giảng mới đã được duyệt",
      `Lớp "${cls.className}" đã công bố lịch mới và mở thời gian xác nhận cho học viên.`, planId, session);
    return { status: cls.status, plan: enrollmentPlan, enrollmentEnd };
  });
};

/** Identify fixed-minimum OPEN classes past their real-session cutoff with fewer than five confirmed learners. */
const evaluateUnderfilledV4Classes = async (now = new Date()) => {
  const docs = await Class.find({
    status: "OPEN",
    isDemo: { $ne: true },
    $or: [{ enrollmentPolicyVersion: "V4" }, { minimumEnrollment: V4_MINIMUM_ENROLLMENT }],
    ...notDeleted,
  })
    .select("className enrollmentEnd minimumEnrollment scheduleVersion enrolledCount enrollmentPlan capacity status")
    .lean();

  const underfilled = [];
  for (const cls of docs) {
    const sessions = await Session.find({ classId: cls._id }).select("startDatetime endDatetime status lifecycleState actualStartAt").lean();
    const first = firstSessionStart(plannedSessions(sessions));
    const cutoff = cutoffForClass(cls, first);
    if (!cutoff || cutoff > now) continue;
    const confirmedCount = await confirmedCountOf(cls);
    const minRequired = minimumEnrollmentOf(cls);
    if (confirmedCount >= minRequired) continue;
    underfilled.push({
      classId: String(cls._id),
      className: cls.className,
      confirmedCount,
      minimumEnrollment: minRequired,
      enrollmentEnd: cls.enrollmentEnd,
      autoCancelGateEnabled: true,
      requiresPrompt03TransferWorkflow: true,
    });
  }
  return underfilled;
};

const cancelUnderfilledClasses = async (now = new Date()) => {
  const candidates = Class.find({
    status: "OPEN", isDemo: { $ne: true },
    $or: [
      { enrollmentEnd: { $lte: now }, minimumEnrollment: { $gte: 1 } },
      { enrollmentPolicyVersion: "V4" },
      { minimumEnrollment: V4_MINIMUM_ENROLLMENT },
    ],
    ...notDeleted,
  }).select("_id").lean().cursor();
  const cancelled = [];
  for await (const candidate of candidates) {
    try {
      const action = await runInTransaction(async (session) => {
        const { cls, sessions, first, beforeTeaching } = await readClassState(candidate._id, session);
        const fixedMinimumPolicy = isFixedMinimumEnrollmentClass(cls);
        const cutoff = fixedMinimumPolicy ? cutoffForClass(cls, first) : cls.enrollmentEnd;
        if (!beforeTeaching || cls.isDemo || !cutoff || cutoff > now) return;
        const plan = cls.enrollmentPlan;
        const count = await confirmedCountOf(cls, session);
        if (fixedMinimumPolicy) {
          if (count >= minimumEnrollmentOf(cls)) {
            if (plan?.status === "PENDING") {
              await saveClass(cls, { enrollmentPlan: { ...plan, status: "EXPIRED", reviewedAt: now } }, session);
            }
            return;
          }
          await cancelUnderfilledV4Class(cls, count, now, session, plan?.action === "CANCEL" ? cls.teacherId : null, plan);
          return "CANCELLED";
        }
        if (cls.scheduleVersion > 0 && await ClassScheduleConsent.exists(pendingConsent(cls)).session(session)) return;
        if (canContinue(cls, count)) {
          if (plan?.status === "PENDING") {
            await saveClass(cls, { enrollmentPlan: { ...plan, status: "EXPIRED", reviewedAt: now } }, session);
          }
          return;
        }
        await cancelClass(cls, count, now, session, plan?.action === "CANCEL" ? cls.teacherId : null);
        return "CANCELLED";
      });
      if (action === "CANCELLED") cancelled.push(String(candidate._id));
    } catch (error) {
      console.error(`[classEnrollmentService] Could not evaluate class ${candidate._id}:`, error.message);
    }
  }

  // Crash-recovery sweep: ensure any cancelled choice-window class has no stranded active enrollments.
  const incompleteCancelledChoiceWindow = await Class.find({
    status: "CANCELLED",
    "enrollmentCancellation.mode": "CHOICE_WINDOW",
    ...notDeleted,
  }).select("_id className enrollmentCancellation").lean();

  for (const cls of incompleteCancelledChoiceWindow) {
    const strandedCount = await Enrollment.countDocuments({
      classId: cls._id,
      enrollmentStatus: { $in: ["CONFIRMED", "PENDING_PAYMENT"] },
    });
    if (strandedCount === 0) continue;
    try {
      await runInTransaction(async (session) => {
        const lockedCls = await Class.findById(cls._id).session(session).lean();
        if (!lockedCls || lockedCls.status !== "CANCELLED") return;
        const deadlineAt = lockedCls.enrollmentCancellation?.choiceDeadlineAt || new Date(now.getTime() + 48 * HOUR_MS);
        const rows = await Enrollment.find({
          classId: lockedCls._id,
          enrollmentStatus: { $in: ["CONFIRMED", "PENDING_PAYMENT"] },
        }).session(session).lean();
        for (const enrollment of rows) {
          if (enrollment.enrollmentStatus === "PENDING_PAYMENT") {
            if (await releaseReservation(enrollment._id, "CANCELLED", { session })) {
              await Enrollment.updateOne({ _id: enrollment._id }, { $set: { cancellationReason: "CLASS_CANCELLED_LOW_ENROLLMENT" } }, { session });
            }
          } else {
            const tuitionSource = await confirmedTuition(enrollment, session);
            const res = await Enrollment.updateOne(
              { _id: enrollment._id, enrollmentStatus: "CONFIRMED" },
              {
                $set: {
                  enrollmentStatus: "CANCELLED",
                  holdExpiresAt: null,
                  cancellationReason: "CLASS_CANCELLED_LOW_ENROLLMENT",
                  cancellationChoiceStatus: "PENDING_CHOICE",
                  cancellationChoiceOpenedAt: lockedCls.enrollmentCancellation?.cancelledAt || now,
                  cancellationChoiceDeadlineAt: deadlineAt,
                  cancellationChosenAt: null,
                  ...(tuitionSource?.payment?._id && !enrollment.sourcePaymentId
                    ? { sourcePaymentId: tuitionSource.payment._id }
                    : {}),
                },
              },
              { session }
            );
            if (res.modifiedCount === 1) {
              await holdV4ChoiceWindowEarning(enrollment, "CLASS_CANCELLED_LOW_ENROLLMENT", now, session);
            }
          }
        }
        await Class.updateOne({ _id: lockedCls._id }, { $set: { enrolledCount: 0 } }, { session });
      });
    } catch (err) {
      console.error(`[classEnrollmentService] Recovery sweep error for class ${cls._id}:`, err.message);
    }
  }
  return cancelled;
};

const assertClassCanStart = async (classId, now) => {
  const cls = await Class.findOne({ _id: classId, ...notDeleted })
    .select("status enrollmentEnd minimumEnrollment enrollmentPlan scheduleVersion enrollmentPolicyVersion isDemo")
    .lean();
  if (!cls || cls.status !== "OPEN" || cls.isDemo || !hasManagedEnrollmentPolicy(cls)) return;
  const sessions = await Session.find({ classId }).select("startDatetime endDatetime status lifecycleState actualStartAt").lean();
  if (hasBegun(sessions)) return;
  const pending = cls.scheduleVersion > 0 && await ClassScheduleConsent.exists(pendingConsent(cls));
  const confirmedCount = await confirmedCountOf(cls);
  if (isFixedMinimumEnrollmentClass(cls)) {
    const first = firstSessionStart(plannedSessions(sessions));
    const cutoff = cutoffForClass(cls, first);
    if (!cutoff || now < cutoff || pending || confirmedCount < minimumEnrollmentOf(cls)) {
      throw new AppError(
        "Lớp chỉ được khai giảng sau hạn chốt tuyển sinh và khi đã đủ sĩ số xác nhận tối thiểu.",
        "FIXED_MINIMUM_CANNOT_START",
        409
      );
    }
    return;
  }
  if (!cls.enrollmentEnd || now < cls.enrollmentEnd || pending || !canContinue(cls, confirmedCount)) {
    throw planError("Lớp chưa đủ điều kiện khai giảng theo chính sách sĩ số.");
  }
};

const syncCutoffAfterSessionReschedule = async (cls, originalId, proposedStart, now, session) => {
  if (cls.status !== "OPEN" || cls.isDemo || !hasManagedEnrollmentPolicy(cls)) return;
  const sessions = await Session.find({ classId: cls._id }).session(session).lean();
  if (hasBegun(sessions)) return;
  const currentFirst = firstSessionStart(plannedSessions(sessions));
  const remaining = plannedSessions(sessions).filter(({ _id }) => !_id.equals(originalId));
  const first = firstSessionStart([...remaining, { startDatetime: proposedStart }]);
  const currentCutoff = cutoffForClass(cls, currentFirst);
  const cutoff = cutoffForClass(cls, first);
  if (currentCutoff && now >= currentCutoff && cutoff > currentCutoff) {
    throw planError("Không thể kéo dài hạn tuyển sinh sau khi đã quá hạn chốt.");
  }
  if (cutoff.getTime() === currentCutoff?.getTime()) return;
  throw planError("Thay đổi ngày khai giảng phải thực hiện qua quy trình duyệt dời lịch của lớp.");
};
module.exports = {
  describeEnrollmentPolicy,
  chooseEnrollmentPlan,
  reviewEnrollmentPlan,
  evaluateUnderfilledV4Classes,
  cancelUnderfilledV4Class,
  cancelUnderfilledClasses,
  assertClassCanStart,
  syncCutoffAfterSessionReschedule,
  cancelManagedEnrollment,
  confirmedCountOf,
  reservedCountOf,
  seatMetricsOf,
};
