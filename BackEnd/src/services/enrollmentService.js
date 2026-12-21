const mongoose = require("mongoose");
const Class = require("../models/Class");
const Enrollment = require("../models/Enrollment");
const User = require("../models/User");
const Course = require("../models/Course");
const {
  AppError,
  CLASS_FULL,
  ENROLLMENT_CLOSED,
  CLASS_NOT_OPEN,
  CLASS_NOT_FOUND,
  DUPLICATE_ENROLLMENT,
  FORBIDDEN,
  ENROLLMENT_NOT_FOUND,
  ENROLLMENT_NOT_CANCELLABLE
} = require("../utils/errors");
const { releaseReservation } = require("./reservationService");
const { notify, notifyTeacherOfEnrollment } = require("./notificationService");
const { assertPaidEnrollmentAccess, studentCheckoutMode } = require("./tuitionEnrollmentPolicy");
const {
  isEnrollmentClosed,
  isV4Class,
  isV4AutoCancelEnabled,
  getBatchSeatMetrics,
  V4_HOLD_MINUTES,
} = require("../utils/classEnrollmentPolicy");

/**
 * CUR-09 integration point (owner of the snapshot shape: Châu — coursePricingPolicyService).
 * Tín does NOT re-implement the snapshot logic here: the single source of truth is
 * coursePricingPolicyService.buildEnrollmentSnapshotFromClass (dev handover, Châu §8).
 * The guard below only tolerates the module being absent on branches that predate CUR-09
 * (where Enrollment has no snapshot fields either). Any other load/runtime error propagates
 * so enrollment creation fails closed instead of silently writing a divergent snapshot.
 */
let buildEnrollmentSnapshotFromClass = null;
try {
  ({ buildEnrollmentSnapshotFromClass } = require("./coursePricingPolicyService"));
} catch (err) {
  const missingThisModule =
    err && err.code === "MODULE_NOT_FOUND" &&
    String(err.message || "").startsWith("Cannot find module './coursePricingPolicyService'");
  if (!missingThisModule) throw err;
}

const extractCur09Snapshot = (targetClass) =>
  typeof buildEnrollmentSnapshotFromClass === "function"
    ? buildEnrollmentSnapshotFromClass(targetClass)
    : {};

const createEnrollment = async (studentId, classId, retried = false, scheduleVersion) => {
  if (!mongoose.isValidObjectId(classId) || !mongoose.isValidObjectId(studentId)) {
    throw CLASS_NOT_FOUND();
  }

  const student = await User.findById(studentId);
  if (!student || student.role !== "STUDENT") {
    throw FORBIDDEN("Only STUDENT can enroll");
  }

  // Check active enrollment first
  const activeEnrollment = await Enrollment.findOne({
    studentId,
    classId,
    enrollmentStatus: { $in: ["PENDING_PAYMENT", "CONFIRMED", "COMPLETED"] }
  });
  if (activeEnrollment) {
    // BR-38/39: a PENDING_PAYMENT hold that has already expired must not block
    // re-registration — release it here and retry once, instead of surfacing
    // a DUPLICATE_ENROLLMENT for a seat that is no longer actually held.
    if (
      !retried &&
      activeEnrollment.enrollmentStatus === "PENDING_PAYMENT" &&
      activeEnrollment.holdExpiresAt &&
      activeEnrollment.holdExpiresAt <= new Date()
    ) {
      await releaseReservation(activeEnrollment._id, "EXPIRED");
      return await createEnrollment(studentId, classId, true, scheduleVersion);
    }
    if (activeEnrollment.enrollmentStatus === "PENDING_PAYMENT" && activeEnrollment.holdExpiresAt > new Date()) {
      if (activeEnrollment.paymentSource !== "FREE") await assertPaidEnrollmentAccess(studentId);
      return activeEnrollment;
    }
    const err = DUPLICATE_ENROLLMENT();
    err.details = {
      existingEnrollmentId: activeEnrollment._id.toString(),
      enrollmentStatus: activeEnrollment.enrollmentStatus
    };
    throw err;
  }

  const session = await mongoose.startSession();
  
  let newEnrollment = null;
  
  try {
    await session.withTransaction(async () => {
      // 1. Fetch class info
      const targetClass = await Class.findById(classId).session(session);
      if (!targetClass) {
        throw CLASS_NOT_FOUND();
      }

      // 1b. Validate parent Course status: must be ACTIVE and not deleted
      if (targetClass.courseId) {
        const parentCourse = await Course.findOne({
          _id: targetClass.courseId,
          status: "ACTIVE",
          isDeleted: { $ne: true },
        }).session(session);
        if (!parentCourse) {
          throw new AppError("Course not found or inactive", "COURSE_NOT_ACTIVE", 400);
        }
      }

      // 2. Validate class status & enrollment window
      // BR-15 related (class must be OPEN)
      if (targetClass.status !== "OPEN") {
        throw CLASS_NOT_OPEN();
      }
      // Safety gate: do not accept real registrations for V4 classes before Prompt 03 transfer/refund flow is ready.
      if (isV4Class(targetClass) && !isV4AutoCancelEnabled()) {
        throw new AppError(
          "Lớp học chưa mở nhận đăng ký do quy trình xử lý hoàn/chuyển học phí khi hủy lớp chưa được kích hoạt.",
          "V4_ENROLLMENT_NOT_READY",
          409
        );
      }
      if (targetClass.scheduleVersion > 0 && scheduleVersion !== targetClass.scheduleVersion) {
        throw new AppError("Lịch khai giảng đã đổi. Hãy mở lịch mới trước khi đăng ký.", "CLASS_SCHEDULE_CHANGED", 409);
      }

      const now = new Date();
      if (
        (targetClass.enrollmentStart && now < targetClass.enrollmentStart) ||
        isEnrollmentClosed(targetClass, now)
      ) {
        throw ENROLLMENT_CLOSED();
      }

      // 3. Prepare enrollment data
      const isFree = targetClass.classType === "FREE";
      // BR-10: FREE=0, PAID>0. snapshot price.
      const tuitionAmount = targetClass.price; 
      
      let holdExpiresAt = null;
      let enrollmentStatus = "PENDING_PAYMENT";
      let paymentSource = "DIRECT_PAYMENT";

      if (isFree) {
        enrollmentStatus = "CONFIRMED";
        paymentSource = "FREE";
      } else {
        await assertPaidEnrollmentAccess(studentId, session);
        holdExpiresAt = new Date(now.getTime() + V4_HOLD_MINUTES * 60 * 1000);
      }

      // 4. Update capacity - atomic operation
      // BR-11: enrolledCount < capacity
      const updatedClass = await Class.findOneAndUpdate(
        { 
          _id: classId, 
          $expr: { $lt: ["$enrolledCount", "$capacity"] } 
        },
        { $inc: { enrolledCount: 1 } },
        { session, returnDocument: "after" }
      );

      if (!updatedClass) {
        // If not updated, it could be because class is full or doesn't exist
        // We already checked existence, so it's full.
        throw CLASS_FULL();
      }

      // 5. Create Enrollment (CUR-09: copy immutable syllabus and pricing policy snapshots)
      const cur09Snapshot = extractCur09Snapshot(targetClass);
      const enrollmentDoc = new Enrollment({
        classId: targetClass._id,
        courseId: targetClass.courseId, // denormalized
        teacherId: targetClass.teacherId, // denormalized
        studentId: studentId,
        enrollmentStatus,
        paymentSource,
        tuitionAmount,
        enrolledAt: now,
        scheduleVersion: targetClass.scheduleVersion ?? 0,
        holdExpiresAt,
        ...cur09Snapshot,
      });

      try {
        newEnrollment = await enrollmentDoc.save({ session });
      } catch (err) {
        // BR-31: unique index on studentId + classId with active status
        if (err.code === 11000) {
          throw DUPLICATE_ENROLLMENT();
        }
        throw err;
      }
    });

    // A FREE class is confirmed immediately: tell the student and the teacher
    if (newEnrollment && newEnrollment.enrollmentStatus === "CONFIRMED") {
      const cls = await Class.findById(newEnrollment.classId).select("className").lean();
      await notify(
        studentId,
        "Đăng ký lớp thành công",
        `Bạn đã được ghi danh vào lớp "${cls ? cls.className : ""}".`,
        "ENROLLMENT_CONFIRMED"
      );
      await notifyTeacherOfEnrollment(newEnrollment._id);
    }
    return newEnrollment;
  } catch (err) {
    // Concurrent request lost the race at the DB unique-index level (both passed the
    // pre-check above before either had saved yet) — apply expired-hold recovery cleanly once.
    if (["DUPLICATE_ENROLLMENT", "CLASS_FULL"].includes(err.code) && !retried) {
      const existing = await Enrollment.findOne({ studentId, classId, enrollmentStatus: "PENDING_PAYMENT" });
      if (existing && existing.holdExpiresAt && existing.holdExpiresAt <= new Date()) {
        await releaseReservation(existing._id, "EXPIRED");
        // Try creating again after expiring the old one (only once)
        return await createEnrollment(studentId, classId, true, scheduleVersion);
      }
      if (err.code === "CLASS_FULL") {
        const expiredHold = await Enrollment.findOne({
          classId,
          enrollmentStatus: "PENDING_PAYMENT",
          holdExpiresAt: { $lte: new Date() },
        })
          .select("_id")
          .lean();
        if (expiredHold && (await releaseReservation(expiredHold._id, "EXPIRED"))) {
          return await createEnrollment(studentId, classId, true, scheduleVersion);
        }
      }
      if (existing?.holdExpiresAt > new Date()) {
        if (existing.paymentSource !== "FREE") await assertPaidEnrollmentAccess(studentId);
        return existing;
      }
      if (existing) {
        const err = DUPLICATE_ENROLLMENT();
        err.details = {
          existingEnrollmentId: existing._id.toString(),
          enrollmentStatus: existing.enrollmentStatus
        };
        throw err;
      }
    }
    throw err;
  } finally {
    session.endSession();
  }
};

const getMyEnrollments = async (studentId, page = 1, limit = 20, includeClass = false) => {
  const skip = (page - 1) * limit;
  const total = await Enrollment.countDocuments({ studentId });
  const now = new Date();
  const items = await Enrollment.find({ studentId })
    .sort({ createdAt: -1 })
    .skip(skip)
    .limit(limit)
    .populate("classId", "className courseId courseTitle teacherName subjectName coverImage classType price startDate endDate schedule status capacity enrolledCount enrollmentPolicyVersion enrollmentCancellation.reason enrollmentCancellation.cancelledAt enrollmentCancellation.choiceDeadlineAt enrollmentCancellation.mode")
    .populate({
      path: "transferOutToEnrollmentId",
      select: "classId enrollmentStatus",
      populate: { path: "classId", select: "className teacherName startDate" },
    })
    .populate(
      "cancellationRefundCaseId",
      "caseNumber status eligibleAmount approvedAmount recipientUserId"
    )
    .lean();
  
  if (includeClass) {
    const Session = require("../models/Session");
    for (const item of items) {
      if (item.classId) {
        item.class = {
          id: item.classId._id.toString(),
          className: item.classId.className,
          courseTitle: item.classId.courseTitle,
          teacherName: item.classId.teacherName,
          subjectName: item.classId.subjectName,
          coverImage: item.classId.coverImage,
          startDate: item.classId.startDate,
          endDate: item.classId.endDate,
          schedule: item.classId.schedule || [],
          status: item.classId.status
        };
        const nextSession = await Session.findOne({
          classId: item.classId._id, 
          status: "SCHEDULED",
          startDatetime: { $gte: now },
          scheduleVersion: { $in: [null, item.scheduleVersion ?? 0] },
        }).sort({ startDatetime: 1 }).lean();
        
        item.nextSession = nextSession ? {
          ...nextSession,
          id: nextSession._id.toString()
        } : null;
      }
    }
  }

  const mode = items.some((item) => item.enrollmentStatus === "PENDING_PAYMENT" && item.paymentSource !== "FREE")
    ? await studentCheckoutMode(studentId) : undefined;
  for (const item of items) {
    item.serverNow = now;
    if (item.enrollmentStatus === "PENDING_PAYMENT" && item.paymentSource !== "FREE") item.tuitionCheckoutMode = mode;
    if (item.transferOutToEnrollmentId && item.transferOutToEnrollmentId.classId) {
      item.transferredToClass = {
        enrollmentId: item.transferOutToEnrollmentId._id.toString(),
        classId: item.transferOutToEnrollmentId.classId._id.toString(),
        className: item.transferOutToEnrollmentId.classId.className,
        teacherName: item.transferOutToEnrollmentId.classId.teacherName,
        startDate: item.transferOutToEnrollmentId.classId.startDate,
      };
    }
    if (item.cancellationRefundCaseId && typeof item.cancellationRefundCaseId === "object") {
      const ref = item.cancellationRefundCaseId;
      item.cancellationRefundSummary = {
        id: ref._id ? ref._id.toString() : null,
        caseNumber: ref.caseNumber || null,
        status: ref.status || null,
        eligibleAmount: ref.eligibleAmount ?? null,
        recipientIsParent: Boolean(ref.recipientUserId && String(ref.recipientUserId) !== String(studentId)),
      };
      item.cancellationRefundCaseId = ref._id || item.cancellationRefundCaseId;
    }
  }
  
  return { items, page, limit, total };
};

const getEnrollmentById = async (studentId, enrollmentId) => {
  if (!mongoose.isValidObjectId(enrollmentId)) throw ENROLLMENT_NOT_FOUND();
  const enrollment = await Enrollment.findOne({ _id: enrollmentId, studentId }).populate(
    "classId",
    "-reviewedBy -reviewedAt -reviewNote -updatedBy -isDeleted -deletedAt -deletedBy -enrollmentPlan -enrollmentCancellation -approvedEnrollmentPolicy -scheduleResponseUntil -enrollmentDecisionRevision"
  );
  return enrollment;
};

const cancelEnrollment = async (studentId, enrollmentId) => {
  if (!mongoose.isValidObjectId(enrollmentId)) throw ENROLLMENT_NOT_FOUND();
  
  const enrollment = await Enrollment.findOne({ _id: enrollmentId, studentId });
  if (!enrollment) {
    throw ENROLLMENT_NOT_FOUND();
  }

  if (enrollment.enrollmentStatus !== "PENDING_PAYMENT") {
    throw ENROLLMENT_NOT_CANCELLABLE();
  }

  const success = await releaseReservation(enrollmentId, "CANCELLED");
  return success;
};

const getClassAvailability = async (classId) => {
  if (!mongoose.isValidObjectId(classId)) throw CLASS_NOT_FOUND();
  const targetClass = await Class.findById(classId).lean();
  if (!targetClass) throw CLASS_NOT_FOUND();

  const now = new Date();
  const metricsMap = await getBatchSeatMetrics(Enrollment, [targetClass], now);
  const metrics = metricsMap.get(String(targetClass._id));

  return {
    capacity: metrics.capacity,
    enrolledCount: targetClass.enrolledCount,
    confirmedCount: metrics.confirmedCount,
    reservedCount: metrics.reservedCount,
    occupiedCount: metrics.occupiedCount,
    availableCount: metrics.availableCount,
    remaining: metrics.availableCount,
    minimumEnrollment: metrics.minimumEnrollment,
    missingToMinimum: metrics.missingToMinimum,
    isReadyToStart: metrics.isReadyToStart,
    isFull: metrics.isFull,
    enrollmentOpen: metrics.enrollmentOpen,
    v4EnrollmentBlocked: metrics.v4EnrollmentBlocked,
    enrollmentState: metrics.enrollmentState,
    enrollmentPolicyVersion: metrics.enrollmentPolicyVersion,
    enrollmentStart: targetClass.enrollmentStart || null,
    enrollmentEnd: targetClass.enrollmentEnd || null,
    classType: targetClass.classType,
    price: targetClass.price,
  };
};

module.exports = {
  createEnrollment,
  getMyEnrollments,
  getEnrollmentById,
  cancelEnrollment,
  getClassAvailability
};
