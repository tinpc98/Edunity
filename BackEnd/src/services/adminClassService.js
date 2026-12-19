const mongoose = require("mongoose");
const { Category, Class, Course, Enrollment, Session, Subject, User } = require("../models");
const { AppError, CLASS_NOT_FOUND } = require("../utils/errors");
const { escapeRegex, paged } = require("../utils/http");
const auditService = require("./auditService");
const notificationService = require("./notificationService");
const audit = (...args) => auditService.audit(...args);
const notify = (...args) => notificationService.notify(...args);
const { evaluateClass, getReadiness, runInTransaction } = require("./teacherClassService");
const { captureClassSnapshots, throwFailedChecks } = require("./classCreationGateService");
const {
  DEFAULT_ENROLLMENT_POLICY,
  HOUR_MS,
  getBatchSeatMetrics,
  resolveClassPolicyVersion,
  isV4Class,
  isFixedMinimumEnrollmentClass,
  hasEnrollmentPolicy,
  enrollmentCutoff,
  policyFor,
} = require("../utils/classEnrollmentPolicy");

const NOT_DELETED = { isDeleted: { $ne: true }, isDemo: { $ne: true } };
const validationError = (msg) => new AppError(msg, "VALIDATION_ERROR", 400);

const listClasses = async (query, paging) => {
  const filter = { ...NOT_DELETED };
  if (query.status !== undefined) {
    if (!Class.schema.path("status").enumValues.includes(query.status)) {
      throw validationError("Invalid class status");
    }
    filter.status = query.status;
  }
  if (query.classType !== undefined) {
    if (!Class.schema.path("classType").enumValues.includes(query.classType)) {
      throw validationError("classType must be FREE or PAID");
    }
    filter.classType = query.classType;
  }
  if (query.enrollmentPlanStatus === "PENDING") filter["enrollmentPlan.status"] = "PENDING";
  const search = typeof query.search === "string" ? query.search.trim().slice(0, 100) : "";
  if (search) {
    const pattern = { $regex: escapeRegex(search), $options: "i" };
    filter.$or = [{ className: pattern }, { courseTitle: pattern }, { teacherName: pattern }];
  }

  const [items, total] = await Promise.all([
    Class.find(filter).sort({ createdAt: -1, _id: -1 }).skip(paging.skip).limit(paging.pageSize).lean(),
    Class.countDocuments(filter),
  ]);
  const seatMetricsMap = await getBatchSeatMetrics(Enrollment, items);
  const enriched = items.map((item) => {
    const metrics = seatMetricsMap.get(String(item._id));
    return metrics ? { ...item, ...metrics } : item;
  });
  return paged(enriched, total, paging);
};

// UC-ADM-07 bước 1
const listPendingClasses = async (paging) => {
  const filter = { status: "PENDING_APPROVAL", ...NOT_DELETED };
  const [items, total] = await Promise.all([
    Class.find(filter).sort({ updatedAt: 1 }).skip(paging.skip).limit(paging.pageSize).lean(),
    Class.countDocuments(filter),
  ]);

  const counts = await Session.aggregate([
    { $match: { classId: { $in: items.map((item) => item._id) } } },
    { $group: { _id: "$classId", count: { $sum: 1 } } },
  ]);
  const countMap = new Map(counts.map((row) => [row._id.toString(), row.count]));

  return paged(
    items.map((item) => ({ ...item, sessionCount: countMap.get(item._id.toString()) || 0 })),
    total,
    paging
  );
};

// UC-ADM-07 bước 2: Class, Course liên quan, Teacher, Schedule và kế hoạch Session
const getClassForReview = async (classId) => {
  if (!mongoose.isValidObjectId(classId)) throw CLASS_NOT_FOUND();
  const cls = await Class.findOne({ _id: classId, ...NOT_DELETED }).lean();
  if (!cls) throw CLASS_NOT_FOUND();

  const [course, teacher, sessions] = await Promise.all([
    Course.findById(cls.courseId).select("title slug description level gradeLevel subjectName categoryName status").lean(),
    User.findById(cls.teacherId).select("email status teacherProfile").lean(),
    Session.find({ classId: cls._id }).sort({ startDatetime: 1 }).lean(),
  ]);

  const profile = (teacher && teacher.teacherProfile) || {};
  const enrollmentPolicy = await require("./classEnrollmentService").describeEnrollmentPolicy(cls, sessions);
  return {
    ...cls,
    ...(enrollmentPolicy?.firstSessionAt && { startDate: enrollmentPolicy.firstSessionAt }),
    ...(enrollmentPolicy?.lastSessionAt && { endDate: enrollmentPolicy.lastSessionAt }),
    ...(enrollmentPolicy?.cutoff && { enrollmentEnd: enrollmentPolicy.cutoff }),
    ...(enrollmentPolicy && {
      confirmedCount: enrollmentPolicy.confirmedCount,
      reservedCount: enrollmentPolicy.reservedCount,
      occupiedCount: enrollmentPolicy.occupiedCount,
      availableCount: enrollmentPolicy.availableCount,
      enrollmentPolicyVersion: enrollmentPolicy.enrollmentPolicyVersion,
    }),
    enrollmentPolicy,
    course,
    teacher: teacher
      ? {
          id: teacher._id.toString(),
          email: teacher.email,
          status: teacher.status,
          fullName: profile.fullName,
          biography: profile.biography,
          qualificationSummary: profile.qualificationSummary,
          verificationStatus: profile.verificationStatus,
          ratingAverage: profile.ratingAverage,
          ratingCount: profile.ratingCount,
        }
      : null,
    sessions,
  };
};

const getClassReadiness = async (classId) => {
  if (!mongoose.isValidObjectId(classId)) throw CLASS_NOT_FOUND();
  const cls = await Class.findOne({ _id: classId, ...NOT_DELETED }).lean();
  if (!cls) throw CLASS_NOT_FOUND();
  return getReadiness(cls);
};

// BR-50 + CUR-09 + CUR-10 + TEA-07 + TEA-12: Admin cannot approve/open a class bypassing governance gates
const approveClass = async (adminId, classId, body = {}, options = {}) => {
  if (!mongoose.isValidObjectId(classId)) throw CLASS_NOT_FOUND();

  const cls = await Class.findOne({ _id: classId, ...NOT_DELETED });
  if (!cls) throw CLASS_NOT_FOUND();
  if (cls.status !== "PENDING_APPROVAL") {
    throw new AppError("Class is not pending approval", "CLASS_NOT_PENDING_APPROVAL", 409);
  }

  const { checks, course, level, enrollmentEnd, firstSessionAt } = await evaluateClass(cls, { contractVerifier: options.contractVerifier });
  throwFailedChecks(checks);

  const snapshots = await captureClassSnapshots({ course });

  const updated = await runInTransaction(async (session) => {
    const doc = await Class.findOneAndUpdate(
      // updatedAt: a class sent back, edited and resubmitted during the checks must be checked again
      { _id: classId, status: "PENDING_APPROVAL", updatedAt: cls.updatedAt, ...NOT_DELETED },
      {
        $set: {
          status: "OPEN",
          level,
          ...snapshots,
          ...(enrollmentEnd && {
            enrollmentEnd,
            approvedEnrollmentPolicy: {
              ...DEFAULT_ENROLLMENT_POLICY,
              approvedAt: new Date(),
              minimumEnrollment: cls.minimumEnrollment,
              capacity: cls.capacity,
              originalFirstSessionAt: firstSessionAt,
              policyVersion: resolveClassPolicyVersion(cls),
            },
          }),
          reviewedBy: adminId,
          reviewedAt: new Date(),
          reviewNote: body.reviewNote || null,
          updatedBy: adminId,
        },
      },
      { session, returnDocument: "after" }
    ).lean();

    if (!doc) {
      throw new AppError("Class is not pending approval", "CLASS_NOT_PENDING_APPROVAL", 409);
    }

    await audit(
      {
        actorAdminId: adminId,
        action: "CLASS_APPROVED",
        targetType: "Class",
        targetId: doc._id,
        beforeState: { status: "PENDING_APPROVAL" },
        afterState: {
          status: "OPEN",
          reviewNote: doc.reviewNote,
          syllabusVersionId: doc.syllabusVersionId ? String(doc.syllabusVersionId) : null,
          minimumEnrollment: doc.minimumEnrollment,
          enrollmentEnd: doc.enrollmentEnd,
        },
      },
      session
    );
    return doc;
  });

  await notify(updated.teacherId, "Lớp học đã được duyệt", `Lớp "${updated.className}" đã được mở tuyển sinh.`, "CLASS_APPROVED");
  return updated;
};

// A rejected class never runs: its planned sessions must leave schedules, reminders and the no-show job
const cancelUnstartedSessions = (classId, session) =>
  Session.updateMany(
    { classId, status: { $in: ["SCHEDULED", "WAITING"] } },
    { $set: { status: "CANCELLED", roomState: "CANCELLED", lifecycleState: "CANCELLED" } },
    { session }
  );

// BR-50: Admin can reject an invalid/incomplete pending class without being blocked by gates
const rejectClass = async (adminId, classId, body = {}) => {
  if (!mongoose.isValidObjectId(classId)) throw CLASS_NOT_FOUND();

  const updated = await runInTransaction(async (session) => {
    const doc = await Class.findOneAndUpdate(
      { _id: classId, status: "PENDING_APPROVAL", ...NOT_DELETED },
      {
        $set: {
          status: "REJECTED",
          reviewedBy: adminId,
          reviewedAt: new Date(),
          reviewNote: body.reviewNote || null,
          updatedBy: adminId,
        },
      },
      { session, returnDocument: "after" }
    ).lean();

    if (!doc) {
      const exists = await Class.exists({ _id: classId, ...NOT_DELETED }).session(session);
      if (!exists) throw CLASS_NOT_FOUND();
      throw new AppError("Class is not pending approval", "CLASS_NOT_PENDING_APPROVAL", 409);
    }

    await audit(
      {
        actorAdminId: adminId,
        action: "CLASS_REJECTED",
        targetType: "Class",
        targetId: doc._id,
        beforeState: { status: "PENDING_APPROVAL" },
        afterState: { status: "REJECTED", reviewNote: doc.reviewNote },
      },
      session
    );
    await cancelUnstartedSessions(doc._id, session);
    return doc;
  });

  await notify(
    updated.teacherId,
    "Lớp học bị từ chối",
    updated.reviewNote || `Lớp "${updated.className}" đã bị từ chối.`,
    "CLASS_REJECTED"
  );
  return updated;
};

const isBlank = (val) => val === undefined || val === null || (typeof val === "string" && val.trim() === "");

// BE-01.2: Admin requests changes on pending class with mandatory reviewNote and transactional consistency
const requestChanges = async (adminId, classId, body = {}) => {
  if (!mongoose.isValidObjectId(classId)) throw CLASS_NOT_FOUND();

  if (isBlank(body.reviewNote)) {
    throw validationError("reviewNote is required when requesting changes");
  }

  const reviewNote = body.reviewNote.trim();

  if (typeof mongoose.startSession !== "function") {
    throw new AppError(
      "Database session is unavailable; request-changes requires transaction support",
      "DATABASE_TRANSACTION_UNAVAILABLE",
      503
    );
  }

  let session;
  try {
    session = await mongoose.startSession();
  } catch (sessionErr) {
    throw new AppError(
      "Failed to start database transaction session for request-changes",
      "DATABASE_TRANSACTION_UNAVAILABLE",
      503,
      { originalError: sessionErr.message }
    );
  }

  let updated;
  try {
    if (!session || typeof session.withTransaction !== "function") {
      throw new AppError(
        "Database session is unavailable; request-changes requires transaction support",
        "DATABASE_TRANSACTION_UNAVAILABLE",
        503
      );
    }

    await session.withTransaction(async () => {
      // 1. Conditional atomic update inside transaction for concurrency safety
      const doc = await Class.findOneAndUpdate(
        { _id: classId, status: "PENDING_APPROVAL", ...NOT_DELETED },
        {
          $set: {
            status: "NEED_CHANGES",
            reviewedBy: adminId,
            reviewedAt: new Date(),
            reviewNote,
            updatedBy: adminId,
          },
        },
        { session, returnDocument: "after" }
      ).lean();

      if (!doc) {
        const exists = await Class.exists({ _id: classId, ...NOT_DELETED }).session(session);
        if (!exists) throw CLASS_NOT_FOUND();
        throw new AppError("Class is not pending approval", "CLASS_NOT_PENDING_APPROVAL", 409);
      }

      // 2. AuditLog recorded within the exact same transaction session (no partial writes!)
      await audit(
        {
          actorAdminId: adminId,
          action: "CLASS_CHANGES_REQUESTED",
          targetType: "Class",
          targetId: doc._id,
          beforeState: { status: "PENDING_APPROVAL" },
          afterState: { status: "NEED_CHANGES", reviewNote: doc.reviewNote },
        },
        session
      );

      updated = doc;
    });
  } finally {
    if (session && typeof session.endSession === "function") {
      await session.endSession();
    }
  }

  // 3. Post-commit side-effect: Notification is sent strictly AFTER transaction commits
  try {
    await notify(
      updated.teacherId,
      "Lớp học cần chỉnh sửa",
      updated.reviewNote,
      "CLASS_CHANGES_REQUESTED",
      {
        dedupeKey: `CLASS_CHANGES_REQUESTED:${updated._id.toString()}:${updated.reviewedAt ? new Date(updated.reviewedAt).getTime() : Date.now()}`,
      }
    );
  } catch (notifyErr) {
    // Notification failure must NOT invalidate a successfully committed transaction
    console.error(
      `[adminClassService] Failed to send notification for class ${updated._id}:`,
      notifyErr.message
    );
  }

  return updated;
};

const deleteClass = async (adminId, classId, reason = null) => {
  if (!mongoose.isValidObjectId(classId)) throw CLASS_NOT_FOUND();
  const cls = await Class.findOne({ _id: classId, ...NOT_DELETED });
  if (!cls) throw CLASS_NOT_FOUND();

  // 1. Dependency check: Enrollments (paid or confirmed or pending payment)
  const { Enrollment } = require("../models");
  const paidEnrollmentCount = await Enrollment.countDocuments({
    classId: cls._id,
    enrollmentStatus: { $in: ["CONFIRMED", "COMPLETED", "PENDING_PAYMENT"] },
  });
  if (paidEnrollmentCount > 0) {
    throw new AppError(
      "Không thể xóa lớp học vì lớp đã có học viên đăng ký hoặc thanh toán.",
      "DEPENDENCY_CONFLICT",
      409,
      { paidEnrollmentCount, recommendedAction: "CANNOT_DELETE_ACTIVE_ENROLLMENTS" }
    );
  }

  // 2. Lifecycle check: Class in progress
  if (cls.status === "IN_PROGRESS") {
    throw new AppError(
      "Không thể xóa lớp học đang trong thời gian diễn ra.",
      "DEPENDENCY_CONFLICT",
      409,
      { currentStatus: cls.status }
    );
  }

  // 3. Financial dispute / refund review check
  const { SessionRefundReview } = require("../models");
  const disputeCount = await SessionRefundReview.countDocuments({
    classId: cls._id,
    status: { $in: ["PENDING", "IN_REVIEW"] },
  });
  if (disputeCount > 0) {
    throw new AppError(
      "Không thể xóa lớp học đang có khiếu nại hoàn tiền chưa xử lý.",
      "DEPENDENCY_CONFLICT",
      409,
      { disputeCount }
    );
  }

  const beforeState = { className: cls.className, status: cls.status };

  cls.isDeleted = true;
  cls.deletedAt = new Date();
  cls.deletedBy = adminId;
  cls.deleteReason = reason || null;
  cls.status = "CANCELLED";
  cls.updatedBy = adminId;
  await cls.save();

  // Cancel any scheduled sessions
  await Session.updateMany(
    { classId: cls._id, status: "SCHEDULED" },
    { $set: { status: "CANCELLED" } }
  );

  await audit({
    actorAdminId: adminId,
    action: "CLASS_SOFT_DELETED",
    targetType: "Class",
    targetId: cls._id,
    beforeState,
    afterState: { isDeleted: true, status: "CANCELLED", deleteReason: reason || null },
  });

  return { success: true, message: "Class soft-deleted successfully", classId: cls._id };
};

const getClassRestoreConflict = async (cls) => {
  const [course, teacher, category, subject] = await Promise.all([
    Course.exists({ _id: cls.courseId ?? null, ...NOT_DELETED }),
    User.exists({ _id: cls.teacherId ?? null, role: "TEACHER", status: "ACTIVE", ...NOT_DELETED }),
    Category.exists({ _id: cls.categoryId ?? null, ...NOT_DELETED }),
    Subject.exists({ _id: cls.subjectId ?? null, ...NOT_DELETED }),
  ]);
  if (!course) return { field: "courseId", reason: "Không tìm thấy khóa học của lớp hoặc khóa học đã bị xóa." };
  if (!teacher) return { field: "teacherId", reason: "Tài khoản giáo viên phụ trách lớp không tồn tại hoặc không còn hoạt động." };
  if (!category) return { field: "categoryId", reason: "Không tìm thấy danh mục của lớp hoặc danh mục đã bị xóa." };
  if (!subject) return { field: "subjectId", reason: "Không tìm thấy môn học của lớp hoặc môn học đã bị xóa." };
  return null;
};

const restoreClass = async (adminId, classId) => {
  if (!mongoose.isValidObjectId(classId)) throw CLASS_NOT_FOUND();
  const cls = await Class.findOne({ _id: classId, isDemo: { $ne: true } });
  if (!cls) throw CLASS_NOT_FOUND();
  if (!cls.isDeleted) return cls.toObject();

  const conflict = await getClassRestoreConflict(cls);
  if (conflict) {
    throw new AppError(conflict.reason, "RESTORE_CONFLICT", 409, { [conflict.field]: cls[conflict.field] ?? null });
  }

  // 3. Restore to safe lifecycle state: DRAFT
  // Never restore directly to OPEN (requires governance check / re-schedule if needed)
  cls.isDeleted = false;
  cls.deletedAt = null;
  cls.deletedBy = null;
  cls.deleteReason = null;
  cls.status = "DRAFT";
  cls.updatedBy = adminId;
  await cls.save();

  await audit({
    actorAdminId: adminId,
    action: "CLASS_RESTORED",
    targetType: "Class",
    targetId: cls._id,
    beforeState: { isDeleted: true },
    afterState: { isDeleted: false, status: "DRAFT" },
  });

  return cls.toObject();
};

/**
 * Admin enrollment monitoring dashboard endpoint helper (Prompt 02 Section X / API Contract Nhóm 1).
 * Summarizes OPEN recruiting classes and applies classType/status/seatStatus/teacherId/deadline filters.
 */
const getEnrollmentMonitoring = async (query = {}, paging = { page: 1, pageSize: 20, skip: 0 }) => {
  const now = new Date();
  const soonCutoff = new Date(now.getTime() + 48 * HOUR_MS);
  const allMonitoredDocs = await Class.find({
    status: { $in: ["OPEN", "CANCELLED", "PENDING_APPROVAL", "IN_PROGRESS", "DRAFT", "NEED_CHANGES"] },
    ...NOT_DELETED,
  })
    .select(
      "className courseTitle courseId teacherId teacherName classType price capacity enrolledCount minimumEnrollment enrollmentPolicyVersion status enrollmentStart enrollmentEnd startDate endDate scheduleVersion enrollmentCancellation enrollmentPlan createdAt"
    )
    .sort({ enrollmentEnd: 1, startDate: 1, _id: 1 })
    .lean();

  const metricsMap = await getBatchSeatMetrics(Enrollment, allMonitoredDocs, now);
  const sessionRows = await Session.find({
    classId: { $in: allMonitoredDocs.map(({ _id }) => _id) },
    status: { $in: ["SCHEDULED", "WAITING"] },
    lifecycleState: { $ne: "RESCHEDULED" },
  }).select("classId startDatetime endDatetime").sort({ startDatetime: 1 }).lean();
  const sessionsByClass = new Map();
  for (const session of sessionRows) {
    const key = String(session.classId);
    const entry = sessionsByClass.get(key) || { first: null, last: null };
    if (!entry.first || session.startDatetime < entry.first.startDatetime) entry.first = session;
    if (!entry.last || session.endDatetime > entry.last.endDatetime) entry.last = session;
    sessionsByClass.set(key, entry);
  }
  const enrichedAll = allMonitoredDocs.map((cls) => {
    const metrics = metricsMap.get(String(cls._id));
    const planned = sessionsByClass.get(String(cls._id));
    const firstSessionAt = planned?.first?.startDatetime;
    const enrollmentEnd = cls.status === "OPEN" && firstSessionAt && (hasEnrollmentPolicy(cls) || isV4Class(cls))
      ? enrollmentCutoff(firstSessionAt, policyFor(cls))
      : cls.enrollmentEnd;
    const underfilledAtCutoff = Boolean(
      cls.status === "OPEN" && enrollmentEnd && new Date(enrollmentEnd) <= now && metrics?.minimumEnrollment != null &&
      metrics.confirmedCount < metrics.minimumEnrollment
    );
    const isClosingSoon = Boolean(
      cls.status === "OPEN" && enrollmentEnd && new Date(enrollmentEnd) > now && new Date(enrollmentEnd) <= soonCutoff
    );
    const isAtRisk = Boolean(
      cls.status === "OPEN" &&
        metrics &&
        metrics.minimumEnrollment != null &&
        metrics.confirmedCount < metrics.minimumEnrollment &&
        enrollmentEnd &&
        new Date(enrollmentEnd) <= soonCutoff
    );
    return {
      ...cls,
      ...(firstSessionAt && { startDate: firstSessionAt }),
      ...(planned?.last?.endDatetime && { endDate: planned.last.endDatetime }),
      ...(enrollmentEnd && { enrollmentEnd }),
      ...metrics,
      underfilledAtCutoff,
      isClosingSoon,
      isAtRisk,
    };
  });

  const openClasses = enrichedAll.filter((item) => item.status === "OPEN");
  const summary = {
    totalOpen: openClasses.length,
    readyToStartCount: openClasses.filter((item) => item.minimumEnrollment != null && item.isReadyToStart).length,
    underfilledCount: openClasses.filter((item) => item.minimumEnrollment != null && !item.isReadyToStart).length,
    closingSoonCount: openClasses.filter((item) => item.isClosingSoon).length,
    fullCount: openClasses.filter((item) => item.isFull).length,
    atRiskCount: openClasses.filter((item) => item.isAtRisk).length,
    cancelledLowEnrollmentCount: enrichedAll.filter(
      (item) => item.status === "CANCELLED" && item.enrollmentCancellation?.reason === "LOW_ENROLLMENT"
    ).length,
    v4OpenCount: openClasses.filter((item) => isV4Class(item)).length,
    v4UnderfilledPastCutoffCount: openClasses.filter((item) => isFixedMinimumEnrollmentClass(item) && item.underfilledAtCutoff).length,
  };

  const teacherMap = new Map();
  for (const cls of enrichedAll) {
    if (!cls.teacherId) continue;
    const tid = String(cls.teacherId);
    if (!teacherMap.has(tid)) {
      teacherMap.set(tid, { id: tid, fullName: cls.teacherName || "Giảng viên" });
    }
  }

  let filtered = enrichedAll;
  const legacyFilter = typeof query.filter === "string" ? query.filter.trim().toUpperCase() : "";
  if (legacyFilter === "AT_RISK") {
    filtered = filtered.filter((item) => item.isAtRisk);
  } else if (legacyFilter === "CANCELLED") {
    filtered = filtered.filter((item) => item.status === "CANCELLED");
  } else if (legacyFilter === "CHOICE_PENDING") {
    filtered = [];
  } else if (query.status && query.status !== "ALL") {
    if (!Class.schema.path("status").enumValues.includes(query.status)) {
      throw validationError("Invalid class status");
    }
    filtered = filtered.filter((item) => item.status === query.status);
  } else if (!query.status) {
    filtered = filtered.filter((item) => item.status === "OPEN");
  }

  if (query.classType && query.classType !== "ALL") {
    if (!["FREE", "PAID"].includes(query.classType)) {
      throw validationError("classType must be FREE or PAID");
    }
    filtered = filtered.filter((item) => item.classType === query.classType);
  }

  if (query.teacherId && query.teacherId !== "ALL") {
    if (!mongoose.isValidObjectId(query.teacherId)) {
      throw validationError("Invalid teacherId");
    }
    filtered = filtered.filter((item) => String(item.teacherId) === String(query.teacherId));
  }

  const seatStatus = typeof query.seatStatus === "string" ? query.seatStatus.trim().toUpperCase() : "";
  if (seatStatus && seatStatus !== "ALL") {
    if (seatStatus === "ENOUGH" || seatStatus === "READY") {
      filtered = filtered.filter((item) => item.minimumEnrollment != null && item.isReadyToStart);
    } else if (seatStatus === "UNDERFILLED") {
      filtered = filtered.filter((item) => item.minimumEnrollment != null && !item.isReadyToStart);
    } else if (seatStatus === "FULL") {
      filtered = filtered.filter((item) => item.isFull);
    } else if (seatStatus === "CLOSING_SOON") {
      filtered = filtered.filter((item) => item.isClosingSoon);
    } else if (seatStatus === "AT_RISK") {
      filtered = filtered.filter((item) => item.isAtRisk);
    } else if (seatStatus === "PAST_CUTOFF") {
      filtered = filtered.filter((item) => item.cutoffPassed);
    } else {
      throw validationError("Invalid seatStatus filter");
    }
  }

  const deadlineWindow = typeof query.deadlineWindow === "string" ? query.deadlineWindow.trim().toUpperCase() : "";
  if (deadlineWindow && deadlineWindow !== "ALL") {
    if (deadlineWindow === "NEXT_24H") {
      const end = new Date(now.getTime() + 24 * HOUR_MS);
      filtered = filtered.filter((item) => item.enrollmentEnd && new Date(item.enrollmentEnd) > now && new Date(item.enrollmentEnd) <= end);
    } else if (deadlineWindow === "NEXT_48H") {
      filtered = filtered.filter((item) => item.enrollmentEnd && new Date(item.enrollmentEnd) > now && new Date(item.enrollmentEnd) <= soonCutoff);
    } else if (deadlineWindow === "NEXT_7D") {
      const end = new Date(now.getTime() + 7 * 24 * HOUR_MS);
      filtered = filtered.filter((item) => item.enrollmentEnd && new Date(item.enrollmentEnd) > now && new Date(item.enrollmentEnd) <= end);
    } else if (deadlineWindow === "PAST") {
      filtered = filtered.filter((item) => item.enrollmentEnd && new Date(item.enrollmentEnd) <= now);
    }
  }

  if (query.enrollmentEndFrom) {
    const fromDate = new Date(query.enrollmentEndFrom);
    if (Number.isNaN(fromDate.getTime())) throw validationError("Invalid enrollmentEndFrom");
    filtered = filtered.filter((item) => item.enrollmentEnd && new Date(item.enrollmentEnd) >= fromDate);
  }
  if (query.enrollmentEndTo) {
    const toDate = new Date(query.enrollmentEndTo);
    if (Number.isNaN(toDate.getTime())) throw validationError("Invalid enrollmentEndTo");
    filtered = filtered.filter((item) => item.enrollmentEnd && new Date(item.enrollmentEnd) <= toDate);
  }

  const search = typeof query.search === "string" ? query.search.trim().slice(0, 100).toLowerCase() : "";
  if (search) {
    filtered = filtered.filter(
      (item) =>
        (item.className || "").toLowerCase().includes(search) ||
        (item.courseTitle || "").toLowerCase().includes(search) ||
        (item.teacherName || "").toLowerCase().includes(search)
    );
  }

  const total = filtered.length;
  const items = filtered.slice(paging.skip, paging.skip + paging.pageSize);
  const pageResult = paged(items, total, paging);

  return {
    ...pageResult,
    summary,
    teachers: [...teacherMap.values()],
  };
};

module.exports = {
  listClasses,
  listPendingClasses,
  getEnrollmentMonitoring,
  getClassForReview,
  getClassReadiness,
  approveClass,
  rejectClass,
  cancelUnstartedSessions,
  requestChanges,
  requestClassChanges: requestChanges,
  deleteClass,
  getClassRestoreConflict,
  restoreClass,
};
