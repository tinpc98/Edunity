const crypto = require("crypto");
const mongoose = require("mongoose");
const {
  AuditLog,
  Class,
  Course,
  Enrollment,
  EnrollmentTransferRequest,
  FamilyLink,
  Payment,
  RefundCase,
  Scholarship,
  ScholarshipCampaign,
  ScholarshipUsage,
  TeacherEarning,
  TeacherSettlement,
  User,
} = require("../models");
const {
  AppError,
  ENROLLMENT_NOT_FOUND,
  FORBIDDEN,
  DUPLICATE_ENROLLMENT,
  VALIDATION_ERROR,
} = require("../utils/errors");
const { toNum, toDec } = require("../utils/money");
const {
  V4_MINIMUM_ENROLLMENT,
  isV4Class,
  getBatchSeatMetrics,
  isEnrollmentClosed,
} = require("../utils/classEnrollmentPolicy");
const { notify, notifyAdmins } = require("./notificationService");
const { notifyLinkedParents, assertLinkedChild } = require("./familyLinkService");
const { releaseReservation } = require("./reservationService");
const { isClassInCampaignScope } = require("./scholarshipPaymentService");
const { createTeacherEarning } = require("./settlementService");
const {
  confirmedTuition,
  queueClassCancellationRefund,
  restoreConsumedScholarship,
  holdCancelledEnrollmentEarning,
} = require("./refundService");
const { parsePaging, paged } = require("../utils/http");

let buildEnrollmentSnapshotFromClass = null;
try {
  ({ buildEnrollmentSnapshotFromClass } = require("./coursePricingPolicyService"));
} catch (err) {
  const missingModule =
    err &&
    err.code === "MODULE_NOT_FOUND" &&
    String(err.message || "").startsWith("Cannot find module './coursePricingPolicyService'");
  if (!missingModule) throw err;
}

const CHOICE_WINDOW_HOURS = 48;
const CHOICE_WINDOW_MS = CHOICE_WINDOW_HOURS * 60 * 60 * 1000;
const HOUR_MS = 60 * 60 * 1000;
const NOT_DELETED = { isDeleted: { $ne: true } };

const ACTIVE_REFUND_CASE_STATUSES = [
  "WAITING_PARENT",
  "WAITING_SOURCE_ACCOUNT",
  "NEEDS_REVIEW",
  "IN_REVIEW",
  "APPROVED",
  "PENDING_BANK_TRANSFER",
  "AWAITING_BANK_VERIFICATION",
  "TRANSFER_FAILED",
  "TRANSFER_IN_PROGRESS",
  "COMPLETED",
];

const sameId = (a, b) => a != null && b != null && String(a) === String(b);

const generateTransferCode = () => {
  const datePart = new Date().toISOString().slice(0, 10).replace(/-/g, "");
  const rand = crypto.randomBytes(3).toString("hex").toUpperCase();
  return `XFER-${datePart}-${rand}`;
};

const extractCur09Snapshot = (cls) =>
  typeof buildEnrollmentSnapshotFromClass === "function" ? buildEnrollmentSnapshotFromClass(cls) : {};

const normalizeIdempotencyKey = (rawKey, fallback) => {
  if (typeof rawKey === "string" && rawKey.trim()) {
    return rawKey.trim().slice(0, 128);
  }
  return fallback;
};

const resolveSourceFinancials = async (enrollment, session = null) => {
  const tuitionAmount = toNum(enrollment.tuitionAmount);
  const cashInfo = await confirmedTuition(enrollment, session);
  const payment = cashInfo ? cashInfo.payment : null;
  const paidViaPayment = cashInfo ? cashInfo.amount : toNum(enrollment.amountPaidViaPayment);
  const activeUsages = await ScholarshipUsage.find({
    enrollmentId: enrollment._id,
    status: "CONFIRMED",
    isReverted: false,
  })
    .session(session || null)
    .lean();
  const usageScholarshipTotal = activeUsages.reduce((sum, u) => sum + toNum(u.amount), 0);
  const paidViaScholarship = Math.max(
    toNum(enrollment.amountPaidViaScholarship),
    usageScholarshipTotal
  );
  const originalPayerUserId =
    payment?.payerUserId ||
    enrollment.tuitionPayerParentId ||
    (paidViaPayment > 0 ? enrollment.studentId : null);

  return {
    tuitionAmount,
    payment,
    paidViaPayment,
    paidViaScholarship,
    activeUsages,
    originalPayerUserId,
    sourcePaymentId: payment?._id || enrollment.sourcePaymentId || null,
  };
};

const formatChoiceLabels = (choiceStatus, refundCase = null) => {
  const choiceLabelMap = {
    NONE: "Không áp dụng",
    PENDING_CHOICE: "Đang chờ học sinh chọn phương án trong 48 giờ",
    TRANSFERRED: "Đã chuyển sang lớp học mới",
    REFUND_SELECTED: "Đã chọn yêu cầu hoàn trả học phí",
    EXPIRED_AUTO_REFUND: "Hết hạn 48 giờ - tự động lập hồ sơ hoàn trả",
  };
  const refundStatusLabelMap = {
    WAITING_SOURCE_ACCOUNT: "Chờ đối soát tài khoản gốc để hoàn tiền",
    NEEDS_REVIEW: "Chờ Admin kiểm tra hồ sơ hoàn tiền",
    IN_REVIEW: "Đang thẩm định hồ sơ hoàn tiền",
    APPROVED: "Đã duyệt hoàn tiền",
    PENDING_BANK_TRANSFER: "Chờ chuyển khoản hoàn tiền",
    AWAITING_BANK_VERIFICATION: "Chờ xác minh chứng từ chuyển khoản",
    TRANSFER_IN_PROGRESS: "Đang thực hiện chuyển khoản hoàn tiền",
    TRANSFER_FAILED: "Chuyển khoản hoàn tiền cần kiểm tra lại",
    COMPLETED: "Đã hoàn tiền thành công",
    REJECTED: "Yêu cầu hoàn tiền bị từ chối",
    CANCELLED: "Hồ sơ hoàn tiền đã hủy",
  };
  return {
    choiceStatusLabel: choiceLabelMap[choiceStatus] || choiceStatus,
    refundStatusLabel: refundCase ? refundStatusLabelMap[refundCase.status] || refundCase.status : null,
  };
};

const buildFinancialSnapshotPayload = (enrollment, fin) => ({
  tuitionAmount: toDec(fin.tuitionAmount),
  paidViaPayment: toDec(fin.paidViaPayment),
  paidViaScholarship: toDec(fin.paidViaScholarship),
  paymentSource: enrollment.paymentSource,
  sourcePaymentId: fin.sourcePaymentId,
  originalPayerUserId: fin.originalPayerUserId,
});

const serializeTransferResult = async (transferReq, { sourceEnrollment = null, targetEnrollment = null, targetClass = null, refundCase = null } = {}) => {
  const srcEnr = sourceEnrollment || (await Enrollment.findById(transferReq.sourceEnrollmentId).lean());
  const tgtEnr = targetEnrollment || (transferReq.targetEnrollmentId ? await Enrollment.findById(transferReq.targetEnrollmentId).lean() : null);
  const tgtCls = targetClass || (transferReq.targetClassId ? await Class.findById(transferReq.targetClassId).select("className courseTitle teacherName classType price startDate endDate schedule enrollmentStart enrollmentEnd capacity enrolledCount status enrollmentPolicyVersion").lean() : null);
  const ref = refundCase || (transferReq.refundCaseId ? await RefundCase.findById(transferReq.refundCaseId).select("caseNumber status eligibleAmount approvedAmount recipientUserId").lean() : null);
  return {
    requestId: String(transferReq._id),
    transferCode: transferReq.transferCode,
    choiceMode: transferReq.choiceMode,
    status: transferReq.status,
    sourceEnrollmentId: String(transferReq.sourceEnrollmentId),
    targetEnrollmentId: tgtEnr ? String(tgtEnr._id) : null,
    transferRootEnrollmentId: String(transferReq.transferRootEnrollmentId),
    sourceClassId: String(transferReq.sourceClassId),
    targetClassId: tgtCls ? String(tgtCls._id) : null,
    cancellationChoiceStatus: srcEnr?.cancellationChoiceStatus || null,
    cancellationChosenAt: srcEnr?.cancellationChosenAt || transferReq.resolvedAt,
    resolvedAt: transferReq.resolvedAt,
    targetClass: tgtCls
      ? {
          id: String(tgtCls._id),
          className: tgtCls.className,
          courseTitle: tgtCls.courseTitle,
          teacherName: tgtCls.teacherName,
          startDate: tgtCls.startDate,
          endDate: tgtCls.endDate,
          schedule: tgtCls.schedule || [],
          price: toNum(tgtCls.price),
          classType: tgtCls.classType,
        }
      : null,
    refundCase: ref
      ? {
          id: String(ref._id),
          caseNumber: ref.caseNumber,
          status: ref.status,
          eligibleAmount: toNum(ref.eligibleAmount),
          recipientUserId: String(ref.recipientUserId),
        }
      : null,
  };
};

const validateScholarshipForTargetClass = async (usages, targetClass, session) => {
  if (!usages || usages.length === 0) return;
  for (const usage of usages) {
    const scholarship = await Scholarship.findById(usage.scholarshipId).session(session || null).lean();
    if (!scholarship) {
      throw new AppError("Không tìm thấy hồ sơ học bổng gốc.", "SCHOLARSHIP_NOT_FOUND", 409);
    }
    if (scholarship.status === "REVOKED") {
      throw new AppError("Học bổng đã bị thu hồi, không thể chuyển sang lớp học mới.", "SCHOLARSHIP_REVOKED", 409);
    }
    const campaign = await ScholarshipCampaign.findById(scholarship.campaignId).session(session || null).lean();
    if (!campaign || (scholarship.benefitScope !== "ALL_COURSES" && !isClassInCampaignScope(campaign, targetClass))) {
      throw new AppError(
        "Lớp học đích nằm ngoài phạm vi áp dụng của học bổng đã sử dụng.",
        "CLASS_OUT_OF_SCHOLARSHIP_SCOPE",
        409
      );
    }
  }
};

const getTransferOptions = async (studentId, enrollmentId, now = new Date()) => {
  if (!mongoose.isValidObjectId(enrollmentId)) throw ENROLLMENT_NOT_FOUND();
  const enrollment = await Enrollment.findOne({ _id: enrollmentId, studentId }).lean();
  if (!enrollment) throw ENROLLMENT_NOT_FOUND();

  const sourceClass = await Class.findById(enrollment.classId)
    .select(
      "className courseId courseTitle teacherId teacherName classType price startDate endDate enrollmentEnd enrollmentPolicyVersion isDemo enrollmentCancellation"
    )
    .lean();
  if (!sourceClass) throw ENROLLMENT_NOT_FOUND();

  if (
    enrollment.enrollmentStatus !== "CANCELLED" ||
    !enrollment.cancellationChoiceStatus ||
    enrollment.cancellationChoiceStatus === "NONE"
  ) {
    throw new AppError(
      "Đơn đăng ký này không thuộc diện lựa chọn chuyển lớp hoặc hoàn tiền.",
      "INVALID_TRANSFER_STATE",
      409
    );
  }

  const fin = await resolveSourceFinancials(enrollment, null);
  const deadlineAt = enrollment.cancellationChoiceDeadlineAt
    ? new Date(enrollment.cancellationChoiceDeadlineAt)
    : null;
  const expired = Boolean(deadlineAt && deadlineAt <= now);
  const isPending = enrollment.cancellationChoiceStatus === "PENDING_CHOICE";
  const remainingSeconds = deadlineAt ? Math.max(0, Math.floor((deadlineAt.getTime() - now.getTime()) / 1000)) : 0;

  let scholarshipRevoked = false;
  const activeScholarshipRecords = [];
  for (const usage of fin.activeUsages) {
    const scholarship = await Scholarship.findById(usage.scholarshipId).lean();
    if (!scholarship || scholarship.status === "REVOKED") {
      scholarshipRevoked = true;
      continue;
    }
    const campaign = await ScholarshipCampaign.findById(scholarship.campaignId).lean();
    activeScholarshipRecords.push({ scholarship, campaign });
  }

  let options = [];
  if (isPending && !expired && !scholarshipRevoked) {
    const sourceTuition = toNum(enrollment.tuitionAmount);
    const activeDuplicates = new Set(
      (
        await Enrollment.distinct("classId", {
          studentId,
          enrollmentStatus: { $in: ["CONFIRMED", "COMPLETED", "PENDING_PAYMENT"] },
          $or: [
            { enrollmentStatus: { $in: ["CONFIRMED", "COMPLETED"] } },
            { holdExpiresAt: { $gt: now } },
          ],
        })
      ).map(String)
    );

    const parentCourseActive = enrollment.courseId
      ? await Course.exists({ _id: enrollment.courseId, status: "ACTIVE", ...NOT_DELETED })
      : true;

    if (parentCourseActive) {
      const candidates = await Class.find({
        _id: { $ne: enrollment.classId },
        courseId: enrollment.courseId,
        status: "OPEN",
        isDemo: { $ne: true },
        classType: sourceClass.classType,
        enrollmentPolicyVersion: isV4Class(sourceClass) ? "V4" : { $in: ["V3", "V4", null] },
        enrollmentEnd: { $gt: now },
        $or: [{ enrollmentStart: null }, { enrollmentStart: { $lte: now } }],
        ...NOT_DELETED,
      })
        .select(
          "className courseId courseTitle teacherId teacherName classType price capacity enrolledCount schedule scheduleVersion enrollmentStart enrollmentEnd startDate endDate minimumEnrollment enrollmentPolicyVersion status isDemo"
        )
        .lean();

      const seatMetricsMap = await getBatchSeatMetrics(Enrollment, candidates, now);
      const eligibleCandidates = [];

      for (const candidate of candidates) {
        if (toNum(candidate.price) !== sourceTuition) continue;
        if (activeDuplicates.has(String(candidate._id))) continue;
        const metrics = seatMetricsMap.get(String(candidate._id));
        if (!metrics || metrics.availableCount <= 0 || isEnrollmentClosed(candidate, now)) continue;

        let scopeOk = true;
        for (const { scholarship, campaign } of activeScholarshipRecords) {
          if (!campaign || (scholarship.benefitScope !== "ALL_COURSES" && !isClassInCampaignScope(campaign, candidate))) {
            scopeOk = false;
            break;
          }
        }
        if (!scopeOk) continue;

        eligibleCandidates.push({
          classId: String(candidate._id),
          className: candidate.className,
          courseTitle: candidate.courseTitle,
          teacherId: String(candidate.teacherId),
          teacherName: candidate.teacherName,
          isSameTeacher: sameId(candidate.teacherId, sourceClass.teacherId),
          classType: candidate.classType,
          price: toNum(candidate.price),
          schedule: candidate.schedule || [],
          startDate: candidate.startDate,
          endDate: candidate.endDate,
          enrollmentEnd: candidate.enrollmentEnd,
          capacity: metrics.capacity,
          confirmedCount: metrics.confirmedCount,
          reservedCount: metrics.reservedCount,
          availableCount: metrics.availableCount,
          minimumEnrollment: metrics.minimumEnrollment,
          isReadyToStart: metrics.isReadyToStart,
          enrollmentState: metrics.enrollmentState,
          scheduleVersion: candidate.scheduleVersion ?? 0,
        });
      }

      eligibleCandidates.sort((a, b) => {
        if (a.isReadyToStart !== b.isReadyToStart) return a.isReadyToStart ? -1 : 1;
        const startA = a.startDate ? new Date(a.startDate).getTime() : Number.MAX_SAFE_INTEGER;
        const startB = b.startDate ? new Date(b.startDate).getTime() : Number.MAX_SAFE_INTEGER;
        if (startA !== startB) return startA - startB;
        if (b.confirmedCount !== a.confirmedCount) return b.confirmedCount - a.confirmedCount;
        return String(a.className).localeCompare(String(b.className));
      });
      options = eligibleCandidates;
    }
  }

  let refundCase = null;
  if (enrollment.cancellationRefundCaseId) {
    refundCase = await RefundCase.findById(enrollment.cancellationRefundCaseId)
      .select("caseNumber status eligibleAmount approvedAmount recipientUserId")
      .lean();
  }
  const transferOutClass = enrollment.transferOutToEnrollmentId
    ? await Enrollment.findById(enrollment.transferOutToEnrollmentId)
        .populate("classId", "className teacherName startDate schedule")
        .lean()
    : null;

  const isParentPaid =
    fin.originalPayerUserId && !sameId(fin.originalPayerUserId, studentId);

  return {
    sourceEnrollmentId: String(enrollment._id),
    transferRootEnrollmentId: String(enrollment.transferRootEnrollmentId || enrollment._id),
    sourceClass: {
      id: String(sourceClass._id),
      className: sourceClass.className,
      courseId: String(sourceClass.courseId),
      courseTitle: sourceClass.courseTitle,
      teacherName: sourceClass.teacherName,
      price: toNum(sourceClass.price),
      classType: sourceClass.classType,
      cancelledAt: sourceClass.enrollmentCancellation?.cancelledAt || null,
      cancellationReason: enrollment.cancellationReason || "CLASS_CANCELLED_LOW_ENROLLMENT",
    },
    choiceStatus: enrollment.cancellationChoiceStatus,
    ...formatChoiceLabels(enrollment.cancellationChoiceStatus, refundCase),
    deadlineAt,
    chosenAt: enrollment.cancellationChosenAt || null,
    serverNow: now,
    remainingSeconds,
    expired,
    canChoose: isPending && !expired,
    canTransfer: isPending && !expired && options.length > 0 && !scholarshipRevoked,
    canRequestRefund: isPending && !expired,
    scholarshipRevoked,
    financialSummary: {
      paymentSource: enrollment.paymentSource,
      tuitionAmount: fin.tuitionAmount,
      paidViaPayment: fin.paidViaPayment,
      paidViaScholarship: fin.paidViaScholarship,
      isFree: enrollment.paymentSource === "FREE" || fin.tuitionAmount === 0,
      refundRecipientRole: isParentPaid ? "PARENT" : "STUDENT",
    },
    refundCase: refundCase
      ? {
          id: String(refundCase._id),
          caseNumber: refundCase.caseNumber,
          status: refundCase.status,
          eligibleAmount: toNum(refundCase.eligibleAmount),
        }
      : null,
    transferredToClass: transferOutClass?.classId
      ? {
          enrollmentId: String(transferOutClass._id),
          classId: String(transferOutClass.classId._id),
          className: transferOutClass.classId.className,
          teacherName: transferOutClass.classId.teacherName,
          startDate: transferOutClass.classId.startDate,
        }
      : null,
    items: options,
  };
};

const confirmTransfer = async (
  studentId,
  enrollmentId,
  { targetClassId, idempotencyKey: rawKey } = {},
  now = new Date()
) => {
  if (!mongoose.isValidObjectId(enrollmentId)) throw ENROLLMENT_NOT_FOUND();
  if (!mongoose.isValidObjectId(targetClassId)) {
    throw VALIDATION_ERROR("Lớp học đích không hợp lệ.");
  }

  const explicitKey = typeof rawKey === "string" && rawKey.trim() ? rawKey.trim().slice(0, 128) : null;
  const effectiveKey = explicitKey || `TRANSFER:${enrollmentId}:${targetClassId}`;

  const session = await mongoose.startSession();
  let responsePayload = null;
  let notifyPayload = null;

  try {
    await session.withTransaction(async () => {
      if (explicitKey) {
        const existingByKey = await EnrollmentTransferRequest.findOne({
          studentId,
          idempotencyKey: effectiveKey,
        })
          .session(session)
          .lean();
        if (existingByKey) {
          if (
            existingByKey.status === "COMPLETED" &&
            existingByKey.choiceMode === "TRANSFER" &&
            sameId(existingByKey.sourceEnrollmentId, enrollmentId) &&
            sameId(existingByKey.targetClassId, targetClassId)
          ) {
            responsePayload = {
              ...(await serializeTransferResult(existingByKey)),
              idempotent: true,
            };
            return;
          }
          throw new AppError("Khóa yêu cầu đã được sử dụng cho thao tác khác.", "IDEMPOTENCY_CONFLICT", 409);
        }
      }

      const sourceEnrollment = await Enrollment.findOne({ _id: enrollmentId, studentId })
        .session(session)
        .lean();
      if (!sourceEnrollment) throw ENROLLMENT_NOT_FOUND();

      if (sourceEnrollment.cancellationChoiceStatus === "TRANSFERRED") {
        const existingCompleted = await EnrollmentTransferRequest.findOne({
          sourceEnrollmentId: sourceEnrollment._id,
          status: "COMPLETED",
        })
          .session(session)
          .lean();
        if (
          existingCompleted &&
          existingCompleted.choiceMode === "TRANSFER" &&
          sameId(existingCompleted.targetClassId, targetClassId)
        ) {
          responsePayload = {
            ...(await serializeTransferResult(existingCompleted, { sourceEnrollment })),
            idempotent: true,
          };
          return;
        }
        throw new AppError(
          "Đơn đăng ký này đã hoàn tất lựa chọn trước đó.",
          "CHOICE_ALREADY_RESOLVED",
          409
        );
      }

      if (
        sourceEnrollment.enrollmentStatus !== "CANCELLED" ||
        sourceEnrollment.cancellationChoiceStatus !== "PENDING_CHOICE"
      ) {
        if (["REFUND_SELECTED", "EXPIRED_AUTO_REFUND"].includes(sourceEnrollment.cancellationChoiceStatus)) {
          throw new AppError(
            "Đơn đăng ký đã được chuyển sang xử lý hoàn trả, không thể chuyển lớp.",
            "CHOICE_ALREADY_RESOLVED",
            409
          );
        }
        throw new AppError(
          "Đơn đăng ký này không ở trạng thái được phép chuyển lớp.",
          "INVALID_TRANSFER_STATE",
          409
        );
      }

      if (
        !sourceEnrollment.cancellationChoiceDeadlineAt ||
        new Date(sourceEnrollment.cancellationChoiceDeadlineAt) <= now
      ) {
        throw new AppError(
          "Đã quá thời hạn 48 giờ lựa chọn chuyển lớp hoặc hoàn tiền.",
          "CHOICE_DEADLINE_EXPIRED",
          409
        );
      }

      if (sameId(targetClassId, sourceEnrollment.classId)) {
        throw new AppError("Không thể chuyển sang chính lớp học đã bị hủy.", "TARGET_CLASS_INVALID", 400);
      }

      const [sourceClass, targetClass] = await Promise.all([
        Class.findById(sourceEnrollment.classId).session(session).lean(),
        Class.findOne({ _id: targetClassId, ...NOT_DELETED }).session(session).lean(),
      ]);

      if (!targetClass) {
        throw new AppError("Không tìm thấy lớp học đích.", "TARGET_CLASS_NOT_FOUND", 404);
      }
      if (targetClass.isDemo) {
        throw new AppError("Không thể chuyển sang lớp học thử (Demo).", "TARGET_CLASS_DEMO_FORBIDDEN", 409);
      }
      if (!sameId(targetClass.courseId, sourceEnrollment.courseId)) {
        throw new AppError("Lớp học đích phải thuộc cùng khóa học.", "TARGET_CLASS_COURSE_MISMATCH", 409);
      }
      if (isV4Class(sourceClass) && !isV4Class(targetClass)) {
        throw new AppError(
          "Lớp học đích phải áp dụng cùng chính sách bảo vệ học viên.",
          "TARGET_CLASS_POLICY_INCOMPATIBLE",
          409
        );
      }
      if (
        targetClass.classType !== sourceClass.classType ||
        toNum(targetClass.price) !== toNum(sourceEnrollment.tuitionAmount)
      ) {
        throw new AppError(
          "Lớp học đích phải có cùng mức học phí đã ghi nhận.",
          "TARGET_CLASS_FEE_MISMATCH",
          409
        );
      }
      if (targetClass.status !== "OPEN" || isEnrollmentClosed(targetClass, now)) {
        throw new AppError("Lớp học đích đã đóng tuyển sinh hoặc không còn mở.", "TARGET_CLASS_CLOSED", 409);
      }
      if (targetClass.enrollmentStart && new Date(targetClass.enrollmentStart) > now) {
        throw new AppError("Lớp học đích chưa mở tuyển sinh.", "TARGET_CLASS_NOT_OPEN_YET", 409);
      }
      if (targetClass.courseId) {
        const courseActive = await Course.exists({
          _id: targetClass.courseId,
          status: "ACTIVE",
          ...NOT_DELETED,
        }).session(session);
        if (!courseActive) {
          throw new AppError("Khóa học của lớp đích không còn hoạt động.", "COURSE_NOT_ACTIVE", 400);
        }
      }

      // Check existing enrollment in target class; expire stale hold if already past deadline.
      const existingTargetEnrollment = await Enrollment.findOne({
        studentId,
        classId: targetClass._id,
        enrollmentStatus: { $in: ["PENDING_PAYMENT", "CONFIRMED", "COMPLETED"] },
      }).session(session);

      if (existingTargetEnrollment) {
        if (
          existingTargetEnrollment.enrollmentStatus === "PENDING_PAYMENT" &&
          existingTargetEnrollment.holdExpiresAt &&
          new Date(existingTargetEnrollment.holdExpiresAt) <= now
        ) {
          await releaseReservation(existingTargetEnrollment._id, "EXPIRED", { session });
        } else {
          throw DUPLICATE_ENROLLMENT("Bạn đã có đăng ký hoạt động ở lớp học đích này.");
        }
      }

      const fin = await resolveSourceFinancials(sourceEnrollment, session);

      if (fin.sourcePaymentId) {
        const blockingRefund = await RefundCase.exists({
          sourcePaymentId: fin.sourcePaymentId,
          reason: { $ne: "LATE_PAYMENT_AFTER_CANCELLATION" },
          unappliedReceipt: { $ne: true },
          status: { $in: ACTIVE_REFUND_CASE_STATUSES },
        }).session(session);
        if (blockingRefund) {
          throw new AppError(
            "Khoản học phí này đã gắn với hồ sơ hoàn tiền, không thể chuyển lớp.",
            "REFUND_ALREADY_EXISTS",
            409
          );
        }
      }

      if (["SCHOLARSHIP", "MIXED"].includes(sourceEnrollment.paymentSource) || fin.activeUsages.length > 0) {
        await validateScholarshipForTargetClass(fin.activeUsages, targetClass, session);
      }

      // Atomic CAS claim on source enrollment
      const claimedSource = await Enrollment.findOneAndUpdate(
        {
          _id: sourceEnrollment._id,
          studentId,
          enrollmentStatus: "CANCELLED",
          cancellationChoiceStatus: "PENDING_CHOICE",
          cancellationChoiceDeadlineAt: { $gt: now },
        },
        {
          $set: {
            cancellationChoiceStatus: "TRANSFERRED",
            cancellationChosenAt: now,
          },
        },
        { session, returnDocument: "after" }
      );
      if (!claimedSource) {
        throw new AppError(
          "Trạng thái lựa chọn hoặc thời hạn chuyển lớp vừa thay đổi.",
          "CHOICE_CONCURRENT_CONFLICT",
          409
        );
      }

      // Atomic capacity check and increment on target class
      const occupiedTarget = await Class.findOneAndUpdate(
        {
          _id: targetClass._id,
          status: "OPEN",
          ...NOT_DELETED,
          enrollmentEnd: { $gt: now },
          $expr: { $lt: ["$enrolledCount", "$capacity"] },
        },
        { $inc: { enrolledCount: 1 } },
        { session, returnDocument: "after" }
      );
      if (!occupiedTarget) {
        throw new AppError(
          "Lớp học đích vừa hết chỗ. Vui lòng chọn lớp khác hoặc yêu cầu hoàn trả.",
          "TARGET_CLASS_FULL",
          409
        );
      }

      const rootId = sourceEnrollment.transferRootEnrollmentId || sourceEnrollment._id;
      const resolvedPayerParentId =
        fin.originalPayerUserId && !sameId(fin.originalPayerUserId, studentId)
          ? fin.originalPayerUserId
          : sourceEnrollment.tuitionPayerParentId || null;

      let targetEnrollment;
      try {
        [targetEnrollment] = await Enrollment.create(
          [
            {
              classId: targetClass._id,
              courseId: targetClass.courseId,
              teacherId: targetClass.teacherId,
              studentId,
              enrollmentStatus: "CONFIRMED",
              paymentSource: sourceEnrollment.paymentSource,
              tuitionAmount: sourceEnrollment.tuitionAmount,
              amountPaidViaPayment: toDec(fin.paidViaPayment),
              amountPaidViaScholarship: toDec(fin.paidViaScholarship),
              ...(resolvedPayerParentId ? { tuitionPayerParentId: resolvedPayerParentId } : {}),
              enrolledAt: now,
              scheduleVersion: targetClass.scheduleVersion ?? 0,
              holdExpiresAt: null,
              transferRootEnrollmentId: rootId,
              transferInFromEnrollmentId: sourceEnrollment._id,
              sourcePaymentId: fin.sourcePaymentId,
              ...extractCur09Snapshot(targetClass),
            },
          ],
          { session }
        );
      } catch (err) {
        if (err && err.code === 11000) {
          throw DUPLICATE_ENROLLMENT("Bạn đã có đăng ký hoạt động ở lớp học đích này.");
        }
        throw err;
      }

      await Enrollment.updateOne(
        { _id: sourceEnrollment._id },
        {
          $set: {
            transferOutToEnrollmentId: targetEnrollment._id,
            ...(fin.sourcePaymentId && !sourceEnrollment.sourcePaymentId
              ? { sourcePaymentId: fin.sourcePaymentId }
              : {}),
          },
        },
        { session }
      );

      // Re-link active CONFIRMED ScholarshipUsage without losing history or reverting/re-consuming expired credits
      for (const usage of fin.activeUsages) {
        await ScholarshipUsage.updateOne(
          { _id: usage._id, status: "CONFIRMED", isReverted: false },
          {
            $set: {
              enrollmentId: targetEnrollment._id,
              classId: targetClass._id,
              lastTransferredAt: now,
              ...(usage.originalEnrollmentId ? {} : { originalEnrollmentId: sourceEnrollment._id }),
              ...(usage.originalClassId ? {} : { originalClassId: sourceEnrollment.classId }),
            },
            $push: {
              transferHistory: {
                fromEnrollmentId: sourceEnrollment._id,
                toEnrollmentId: targetEnrollment._id,
                fromClassId: sourceEnrollment.classId,
                toClassId: targetClass._id,
                transferredAt: now,
              },
            },
          },
          { session }
        );
      }

      // Transition source TeacherEarning to CANCELLED (TRANSFERRED_OUT) and create target earning without duplicating revenue
      const sourceEarning = await TeacherEarning.findOne({ enrollmentId: sourceEnrollment._id }).session(session);
      if (sourceEarning && sourceEarning.status !== "PAID_OUT") {
        sourceEarning.status = "CANCELLED";
        sourceEarning.settlementBlockers.addToSet("TRANSFERRED_OUT");
        sourceEarning.settlementAuditTrail.push({
          action: "V4_TRANSFER_OUT_CANCELLED",
          note: `Học viên chuyển sang lớp "${targetClass.className}" (${targetClass._id})`,
          timestamp: now,
        });
        await sourceEarning.save({ session });
        await TeacherSettlement.updateOne(
          { earningId: sourceEarning._id },
          {
            $set: { status: "HELD" },
            $push: {
              auditLogs: {
                action: "V4_TRANSFER_OUT_CANCELLED",
                note: `Chuyển lớp sang ${targetClass._id}`,
                timestamp: now,
              },
            },
          },
          { session }
        );
      }

      if (fin.tuitionAmount > 0) {
        const targetEarning = await createTeacherEarning(targetEnrollment, fin.tuitionAmount, session, {
          settlementHoldRequired: true,
        });
        await TeacherEarning.updateOne(
          { _id: targetEarning._id },
          {
            $set: {
              sourcePaymentId: fin.sourcePaymentId,
              transferredFromEnrollmentId: sourceEnrollment._id,
              transferredFromEarningId: sourceEarning?._id || null,
            },
          },
          { session }
        );
      }

      const [transferReq] = await EnrollmentTransferRequest.create(
        [
          {
            transferCode: generateTransferCode(),
            sourceEnrollmentId: sourceEnrollment._id,
            targetEnrollmentId: targetEnrollment._id,
            transferRootEnrollmentId: rootId,
            sourceClassId: sourceEnrollment.classId,
            targetClassId: targetClass._id,
            studentId,
            requestedByUserId: studentId,
            choiceMode: "TRANSFER",
            status: "COMPLETED",
            idempotencyKey: effectiveKey,
            deadlineAt: sourceEnrollment.cancellationChoiceDeadlineAt,
            resolvedAt: now,
            financialSnapshot: buildFinancialSnapshotPayload(sourceEnrollment, fin),
          },
        ],
        { session }
      );

      await AuditLog.create(
        [
          {
            actorAdminId: null,
            actorType: "SYSTEM",
            action: "ENROLLMENT_TRANSFERRED_V4",
            targetType: "Enrollment",
            targetId: targetEnrollment._id,
            afterState: {
              actorUserId: studentId,
              sourceEnrollmentId: sourceEnrollment._id,
              targetEnrollmentId: targetEnrollment._id,
              sourceClassId: sourceClass._id,
              targetClassId: targetClass._id,
              transferRequestId: transferReq._id,
              paymentSource: sourceEnrollment.paymentSource,
            },
          },
        ],
        { session }
      );

      await notify(
        studentId,
        "Chuyển lớp thành công",
        `Bạn đã được chuyển từ lớp "${sourceClass.className}" sang lớp "${targetClass.className}" và giữ nguyên toàn bộ quyền lợi học phí.`,
        "ENROLLMENT_TRANSFERRED",
        {
          session,
          targetId: targetEnrollment._id,
          dedupeKey: `xfer-student:${sourceEnrollment._id}:${targetEnrollment._id}`,
          throwOnError: true,
        }
      );

      await notifyLinkedParents(
        studentId,
        "Học sinh đã xác nhận chuyển lớp",
        `Học sinh đã chuyển từ lớp "${sourceClass.className}" sang lớp "${targetClass.className}". Không phát sinh thanh toán lại.`,
        "FAMILY_ENROLLMENT_TRANSFERRED",
        targetEnrollment._id,
        { session }
      );

      await notify(
        targetClass.teacherId,
        "Có học viên chuyển vào lớp",
        `Một học viên vừa chuyển vào lớp "${targetClass.className}" từ lớp hủy do thiếu sĩ số.`,
        "ENROLLMENT_TRANSFERRED_IN",
        {
          session,
          targetId: targetClass._id,
          dedupeKey: `xfer-teacher-in:${targetEnrollment._id}`,
          throwOnError: true,
        }
      );

      notifyPayload = { transferReq, sourceEnrollment: claimedSource, targetEnrollment, targetClass };
    });

    if (responsePayload) return responsePayload;
    return await serializeTransferResult(notifyPayload.transferReq, notifyPayload);
  } finally {
    await session.endSession();
  }
};

const resolveCancellationToRefund = async ({
  enrollmentId,
  mode, // "REFUND_SELECTED" | "EXPIRED_AUTO_REFUND"
  actorStudentId = null,
  reasonNote = "",
  idempotencyKey: rawKey = null,
  now = new Date(),
}) => {
  const isManual = mode === "REFUND_SELECTED";
  const choiceMode = isManual ? "REFUND" : "EXPIRED_AUTO_REFUND";
  const effectiveKey = normalizeIdempotencyKey(
    rawKey,
    `${choiceMode}:${enrollmentId}`
  );

  const session = await mongoose.startSession();
  let responsePayload = null;
  let postCommitClassName = null;
  let postCommitRefundCreated = false;

  try {
    await session.withTransaction(async () => {
      if (isManual && rawKey && typeof rawKey === "string" && rawKey.trim()) {
        const existingByKey = await EnrollmentTransferRequest.findOne({
          studentId: actorStudentId,
          idempotencyKey: effectiveKey,
        })
          .session(session)
          .lean();
        if (existingByKey) {
          if (
            existingByKey.status === "COMPLETED" &&
            existingByKey.choiceMode === "REFUND" &&
            sameId(existingByKey.sourceEnrollmentId, enrollmentId)
          ) {
            responsePayload = {
              ...(await serializeTransferResult(existingByKey)),
              idempotent: true,
            };
            return;
          }
          throw new AppError("Khóa yêu cầu đã được sử dụng cho thao tác khác.", "IDEMPOTENCY_CONFLICT", 409);
        }
      }

      const enrollmentFilter = actorStudentId
        ? { _id: enrollmentId, studentId: actorStudentId }
        : { _id: enrollmentId };
      const enrollment = await Enrollment.findOne(enrollmentFilter).session(session).lean();
      if (!enrollment) throw ENROLLMENT_NOT_FOUND();

      if (enrollment.cancellationChoiceStatus === mode) {
        const existingReq = await EnrollmentTransferRequest.findOne({
          sourceEnrollmentId: enrollment._id,
          status: "COMPLETED",
        })
          .session(session)
          .lean();
        if (existingReq) {
          responsePayload = {
            ...(await serializeTransferResult(existingReq, { sourceEnrollment: enrollment })),
            idempotent: true,
          };
          return;
        }
      }

      if (
        enrollment.enrollmentStatus !== "CANCELLED" ||
        enrollment.cancellationChoiceStatus !== "PENDING_CHOICE"
      ) {
        if (["TRANSFERRED", "REFUND_SELECTED", "EXPIRED_AUTO_REFUND"].includes(enrollment.cancellationChoiceStatus)) {
          throw new AppError(
            "Đơn đăng ký này đã được xử lý trước đó.",
            "CHOICE_ALREADY_RESOLVED",
            409
          );
        }
        throw new AppError(
          "Đơn đăng ký này không ở trạng thái chờ lựa chọn.",
          "INVALID_CHOICE_STATE",
          409
        );
      }

      const deadline = enrollment.cancellationChoiceDeadlineAt
        ? new Date(enrollment.cancellationChoiceDeadlineAt)
        : null;
      if (isManual) {
        if (!deadline || deadline <= now) {
          throw new AppError(
            "Đã quá thời hạn 48 giờ lựa chọn. Hệ thống sẽ tự động xử lý hoàn trả.",
            "CHOICE_DEADLINE_EXPIRED",
            409
          );
        }
      } else if (!deadline || deadline > now) {
        return;
      }

      const casFilter = {
        _id: enrollment._id,
        enrollmentStatus: "CANCELLED",
        cancellationChoiceStatus: "PENDING_CHOICE",
        ...(isManual
          ? { cancellationChoiceDeadlineAt: { $gt: now } }
          : { cancellationChoiceDeadlineAt: { $lte: now } }),
      };

      const claimed = await Enrollment.findOneAndUpdate(
        casFilter,
        {
          $set: {
            cancellationChoiceStatus: mode,
            cancellationChosenAt: now,
          },
        },
        { session, returnDocument: "after" }
      );
      if (!claimed) {
        if (!isManual) return;
        throw new AppError("Trạng thái lựa chọn hoặc thời hạn vừa thay đổi.", "CHOICE_CONCURRENT_CONFLICT", 409);
      }

      const cls = await Class.findById(enrollment.classId).select("className").session(session).lean();
      const className = cls?.className || "Lớp học";
      postCommitClassName = className;

      const fin = await resolveSourceFinancials(enrollment, session);
      const refund = await queueClassCancellationRefund(
        enrollment,
        className,
        now,
        session,
        "CLASS_CANCELLED_LOW_ENROLLMENT"
      );
      await restoreConsumedScholarship(enrollment._id, now, session);
      await holdCancelledEnrollmentEarning(enrollment, "CLASS_CANCELLED_LOW_ENROLLMENT", now, session);

      if (refund) {
        postCommitRefundCreated = true;
        await Enrollment.updateOne(
          { _id: enrollment._id },
          {
            $set: {
              cancellationRefundCaseId: refund._id,
              ...(fin.sourcePaymentId && !enrollment.sourcePaymentId ? { sourcePaymentId: fin.sourcePaymentId } : {}),
            },
          },
          { session }
        );
      }

      const rootId = enrollment.transferRootEnrollmentId || enrollment._id;
      const [transferReq] = await EnrollmentTransferRequest.create(
        [
          {
            transferCode: generateTransferCode(),
            sourceEnrollmentId: enrollment._id,
            targetEnrollmentId: null,
            transferRootEnrollmentId: rootId,
            sourceClassId: enrollment.classId,
            targetClassId: null,
            studentId: enrollment.studentId,
            requestedByUserId: actorStudentId || null,
            choiceMode,
            status: "COMPLETED",
            idempotencyKey: effectiveKey,
            deadlineAt: deadline || now,
            resolvedAt: now,
            failureReason: reasonNote ? String(reasonNote).trim().slice(0, 500) : null,
            refundCaseId: refund?._id || null,
            financialSnapshot: buildFinancialSnapshotPayload(enrollment, fin),
          },
        ],
        { session }
      );

      await AuditLog.create(
        [
          {
            actorAdminId: null,
            actorType: "SYSTEM",
            action: isManual ? "ENROLLMENT_CANCELLATION_REFUND_SELECTED_V4" : "ENROLLMENT_CANCELLATION_EXPIRED_AUTO_REFUND_V4",
            targetType: "Enrollment",
            targetId: enrollment._id,
            afterState: {
              actorUserId: actorStudentId || null,
              cancellationChoiceStatus: mode,
              refundCaseId: refund?._id || null,
              transferRequestId: transferReq._id,
            },
          },
        ],
        { session }
      );

      const scholarMsg =
        fin.paidViaScholarship > 0
          ? " Quyền lợi học bổng đã sử dụng đã được xử lý khôi phục theo quy định."
          : "";
      const refundMsg = refund
        ? ` Hồ sơ hoàn tiền #${refund.caseNumber} đã được lập.`
        : enrollment.paymentSource === "FREE"
        ? " Đăng ký lớp miễn phí đã được đóng."
        : "";

      await notify(
        enrollment.studentId,
        isManual ? "Đã ghi nhận yêu cầu hoàn trả" : "Hết hạn chọn lớp - tự động hoàn trả",
        `${isManual ? "Bạn đã chọn hoàn trả" : "Hết thời hạn 48 giờ lựa chọn"} cho lớp "${className}".${refundMsg}${scholarMsg}`,
        isManual ? "CANCELLATION_REFUND_SELECTED" : "CANCELLATION_CHOICE_EXPIRED",
        {
          session,
          targetId: enrollment._id,
          dedupeKey: `choice-refund-student:${enrollment._id}`,
          throwOnError: true,
        }
      );

      await notifyLinkedParents(
        enrollment.studentId,
        isManual ? "Học sinh đã chọn hoàn trả học phí" : "Hết hạn chọn lớp - hệ thống lập hoàn trả",
        `Lớp "${className}" của học sinh đã chuyển sang xử lý hoàn trả.${refundMsg}${scholarMsg}`,
        "FAMILY_CANCELLATION_REFUND_QUEUED",
        enrollment._id,
        { session }
      );

      responsePayload = await serializeTransferResult(transferReq, {
        sourceEnrollment: claimed,
        refundCase: refund,
      });
    });

    if (postCommitRefundCreated) {
      await notifyAdmins(
        "Hồ sơ hoàn học phí mới từ lớp hủy V4",
        `Học sinh đã chuyển sang hoàn tiền từ lớp "${postCommitClassName}". Vui lòng kiểm tra trong Quản lý hoàn tiền.`,
        "REFUND_REQUESTED"
      ).catch(() => {});
    }

    return responsePayload;
  } finally {
    await session.endSession();
  }
};

const requestCancellationRefund = async (
  studentId,
  enrollmentId,
  { reason = "", idempotencyKey = null } = {},
  now = new Date()
) => {
  if (!mongoose.isValidObjectId(enrollmentId)) throw ENROLLMENT_NOT_FOUND();
  return resolveCancellationToRefund({
    enrollmentId,
    mode: "REFUND_SELECTED",
    actorStudentId: studentId,
    reasonNote: reason,
    idempotencyKey,
    now,
  });
};

const processExpiredCancellationChoices = async (now = new Date()) => {
  const result = { remindersSent: 0, expiredProcessed: 0, errors: [] };

  // 1. Reminders at <= 12h and <= 2h before deadline (idempotent via dedupeKey)
  const twelveHoursLater = new Date(now.getTime() + 12 * HOUR_MS);
  const approaching = await Enrollment.find({
    enrollmentStatus: "CANCELLED",
    cancellationChoiceStatus: "PENDING_CHOICE",
    cancellationChoiceDeadlineAt: { $gt: now, $lte: twelveHoursLater },
  })
    .populate("classId", "className")
    .select("studentId classId cancellationChoiceDeadlineAt")
    .lean();

  for (const item of approaching) {
    const remainingMs = new Date(item.cancellationChoiceDeadlineAt).getTime() - now.getTime();
    const windowTag = remainingMs <= 2 * HOUR_MS ? "2H" : "12H";
    const remainingText = windowTag === "2H" ? "dưới 2 giờ" : "dưới 12 giờ";
    const className = item.classId?.className || "Lớp học";
    try {
      const notifRes = await notify(
        item.studentId,
        "Nhắc hạn chọn lớp hoặc hoàn trả",
        `Còn ${remainingText} để bạn chọn lớp học khác thay thế cho lớp "${className}" bị hủy do thiếu sĩ số. Nếu quá 48 giờ, hệ thống sẽ tự động xử lý hoàn trả.`,
        "CHOICE_WINDOW_REMINDER",
        {
          targetId: item._id,
          dedupeKey: `choice-reminder:${item._id}:${windowTag}`,
        }
      );
      if (notifRes && notifRes.success && !notifRes.deduped) {
        result.remindersSent += 1;
      }
      await notifyLinkedParents(
        item.studentId,
        "Nhắc hạn lựa chọn lớp học của con",
        `Còn ${remainingText} để học sinh chọn chuyển lớp cho lớp "${className}" bị hủy.`,
        "FAMILY_CHOICE_WINDOW_REMINDER",
        `${item._id}:${windowTag}`
      );
    } catch (err) {
      result.errors.push({ enrollmentId: String(item._id), phase: "REMINDER", error: err.message });
    }
  }

  // 2. Auto-expire overdue PENDING_CHOICE enrollments (fixed 48h window, no extension)
  const expiredEnrollments = await Enrollment.find({
    enrollmentStatus: "CANCELLED",
    cancellationChoiceStatus: "PENDING_CHOICE",
    cancellationChoiceDeadlineAt: { $lte: now },
  })
    .select("_id")
    .lean();

  for (const candidate of expiredEnrollments) {
    try {
      const processed = await resolveCancellationToRefund({
        enrollmentId: candidate._id,
        mode: "EXPIRED_AUTO_REFUND",
        now,
      });
      if (processed) result.expiredProcessed += 1;
    } catch (err) {
      result.errors.push({
        enrollmentId: String(candidate._id),
        phase: "EXPIRE",
        error: err.message,
      });
    }
  }

  // 3. Recovery sweep: any EXPIRED_AUTO_REFUND / REFUND_SELECTED missing completed EnrollmentTransferRequest (crash recovery)
  const unresolvedRefundChoices = await Enrollment.find({
    enrollmentStatus: "CANCELLED",
    cancellationChoiceStatus: { $in: ["REFUND_SELECTED", "EXPIRED_AUTO_REFUND"] },
  })
    .select("_id")
    .lean();

  for (const row of unresolvedRefundChoices) {
    const hasCompletedReq = await EnrollmentTransferRequest.exists({
      sourceEnrollmentId: row._id,
      status: "COMPLETED",
    });
    if (hasCompletedReq) continue;
    try {
      const s = await mongoose.startSession();
      await s.withTransaction(async () => {
        const enr = await Enrollment.findById(row._id).session(s).lean();
        if (!enr) return;
        const cls = await Class.findById(enr.classId).select("className").session(s).lean();
        const fin = await resolveSourceFinancials(enr, s);
        const refund = await queueClassCancellationRefund(
          enr,
          cls?.className || "Lớp học",
          now,
          s,
          "CLASS_CANCELLED_LOW_ENROLLMENT"
        );
        await restoreConsumedScholarship(enr._id, now, s);
        await holdCancelledEnrollmentEarning(enr, "CLASS_CANCELLED_LOW_ENROLLMENT", now, s);
        const choiceMode = enr.cancellationChoiceStatus === "REFUND_SELECTED" ? "REFUND" : "EXPIRED_AUTO_REFUND";
        await EnrollmentTransferRequest.updateOne(
          { sourceEnrollmentId: enr._id, status: "COMPLETED" },
          {
            $setOnInsert: {
              transferCode: generateTransferCode(),
              sourceEnrollmentId: enr._id,
              transferRootEnrollmentId: enr.transferRootEnrollmentId || enr._id,
              sourceClassId: enr.classId,
              studentId: enr.studentId,
              choiceMode,
              status: "COMPLETED",
              idempotencyKey: `${choiceMode}:${enr._id}`,
              deadlineAt: enr.cancellationChoiceDeadlineAt || now,
              resolvedAt: enr.cancellationChosenAt || now,
              refundCaseId: refund?._id || enr.cancellationRefundCaseId || null,
              financialSnapshot: buildFinancialSnapshotPayload(enr, fin),
            },
          },
          { upsert: true, session: s }
        );
      });
      await s.endSession();
    } catch (err) {
      result.errors.push({ enrollmentId: String(row._id), phase: "RECOVERY", error: err.message });
    }
  }

  return result;
};

const getParentChildrenCancellationChoices = async (parentId, studentId, query = {}, now = new Date()) => {
  const link = await assertLinkedChild(parentId, studentId);
  const enrollments = await Enrollment.find({
    studentId,
    enrollmentStatus: "CANCELLED",
    cancellationChoiceStatus: { $in: ["PENDING_CHOICE", "TRANSFERRED", "REFUND_SELECTED", "EXPIRED_AUTO_REFUND"] },
  })
    .populate("classId", "className courseTitle teacherName classType price enrollmentCancellation")
    .populate({
      path: "transferOutToEnrollmentId",
      select: "classId enrollmentStatus enrolledAt",
      populate: { path: "classId", select: "className teacherName startDate endDate status" },
    })
    .populate(
      "cancellationRefundCaseId",
      "caseNumber status eligibleAmount approvedAmount recipientUserId sourcePaymentId updatedAt"
    )
    .sort({ cancellationChoiceOpenedAt: -1, createdAt: -1 })
    .lean();

  const statusFilter = query.status && String(query.status).trim().toUpperCase();
  const filtered = statusFilter && statusFilter !== "ALL"
    ? enrollments.filter((e) => e.cancellationChoiceStatus === statusFilter)
    : enrollments;

  const items = [];
  for (const e of filtered) {
    const fin = await resolveSourceFinancials(e, null);
    const deadlineAt = e.cancellationChoiceDeadlineAt ? new Date(e.cancellationChoiceDeadlineAt) : null;
    const isParentViewerPayer = fin.originalPayerUserId && sameId(fin.originalPayerUserId, parentId);
    const payerIsOtherParent =
      fin.originalPayerUserId &&
      !sameId(fin.originalPayerUserId, parentId) &&
      !sameId(fin.originalPayerUserId, studentId);

    const ref = e.cancellationRefundCaseId || null;
    const labels = formatChoiceLabels(e.cancellationChoiceStatus, ref);

    items.push({
      enrollmentId: String(e._id),
      sourceClass: e.classId
        ? {
            id: String(e.classId._id),
            className: e.classId.className,
            courseTitle: e.classId.courseTitle,
            teacherName: e.classId.teacherName,
            price: toNum(e.classId.price),
            classType: e.classId.classType,
            cancelledAt: e.classId.enrollmentCancellation?.cancelledAt || null,
          }
        : null,
      cancellationReason: e.cancellationReason || "CLASS_CANCELLED_LOW_ENROLLMENT",
      choiceStatus: e.cancellationChoiceStatus,
      ...labels,
      deadlineAt,
      chosenAt: e.cancellationChosenAt || null,
      remainingSeconds: deadlineAt ? Math.max(0, Math.floor((deadlineAt.getTime() - now.getTime()) / 1000)) : 0,
      serverNow: now,
      canConfirmTransfer: false, // OD-03: Parents never confirm class transfer on behalf of student
      paymentSummary: {
        paymentSource: e.paymentSource,
        tuitionAmount: fin.tuitionAmount,
        paidViaPayment: fin.paidViaPayment,
        paidViaScholarship: fin.paidViaScholarship,
        isViewerOriginalPayer: Boolean(isParentViewerPayer),
        payerRole: payerIsOtherParent ? "OTHER_PARENT" : isParentViewerPayer ? "SELF" : "STUDENT",
      },
      transferredTo: e.transferOutToEnrollmentId?.classId
        ? {
            enrollmentId: String(e.transferOutToEnrollmentId._id),
            classId: String(e.transferOutToEnrollmentId.classId._id),
            className: e.transferOutToEnrollmentId.classId.className,
            teacherName: e.transferOutToEnrollmentId.classId.teacherName,
            startDate: e.transferOutToEnrollmentId.classId.startDate,
            status: e.transferOutToEnrollmentId.classId.status,
          }
        : null,
      refundCase: ref
        ? {
            // Parents never see another payer's private refundCase paymentId/bank info, only safe status summary
            id: payerIsOtherParent ? null : String(ref._id),
            caseNumber: ref.caseNumber,
            status: ref.status,
            eligibleAmount: toNum(ref.eligibleAmount),
            approvedAmount: ref.approvedAmount != null ? toNum(ref.approvedAmount) : null,
            canViewOwnRefundDetail: Boolean(isParentViewerPayer || !payerIsOtherParent),
          }
        : null,
    });
  }

  return {
    student: {
      id: String(studentId),
      fullName: link.studentId?.studentProfile?.fullName || "",
    },
    serverNow: now,
    items,
  };
};

const listAdminEnrollmentTransfers = async (query = {}, now = new Date()) => {
  const paging = parsePaging(query);
  const statusFilter = query.status && String(query.status).trim().toUpperCase();
  const filter = {
    enrollmentStatus: "CANCELLED",
    cancellationChoiceStatus: { $in: ["PENDING_CHOICE", "TRANSFERRED", "REFUND_SELECTED", "EXPIRED_AUTO_REFUND"] },
  };
  if (statusFilter && statusFilter !== "ALL") {
    filter.cancellationChoiceStatus = statusFilter;
  }

  const [
    cancelledV4ClassesCount,
    totalAffected,
    pendingChoiceCount,
    transferredCount,
    refundSelectedCount,
    expiredAutoRefundCount,
    pendingAmountEnrollments,
    reconRequiredCount,
  ] = await Promise.all([
    Class.countDocuments({
      status: "CANCELLED",
      enrollmentPolicyVersion: "V4",
      "enrollmentCancellation.reason": "LOW_ENROLLMENT",
      ...NOT_DELETED,
    }),
    Enrollment.countDocuments({
      enrollmentStatus: "CANCELLED",
      cancellationChoiceStatus: { $in: ["PENDING_CHOICE", "TRANSFERRED", "REFUND_SELECTED", "EXPIRED_AUTO_REFUND"] },
    }),
    Enrollment.countDocuments({ enrollmentStatus: "CANCELLED", cancellationChoiceStatus: "PENDING_CHOICE" }),
    Enrollment.countDocuments({ enrollmentStatus: "CANCELLED", cancellationChoiceStatus: "TRANSFERRED" }),
    Enrollment.countDocuments({ enrollmentStatus: "CANCELLED", cancellationChoiceStatus: "REFUND_SELECTED" }),
    Enrollment.countDocuments({ enrollmentStatus: "CANCELLED", cancellationChoiceStatus: "EXPIRED_AUTO_REFUND" }),
    Enrollment.find({
      enrollmentStatus: "CANCELLED",
      cancellationChoiceStatus: "PENDING_CHOICE",
      amountPaidViaPayment: { $gt: 0 },
    })
      .select("amountPaidViaPayment")
      .lean(),
    require("../models/PaymentReconciliation").countDocuments({
      reason: "LATE_PAYMENT_REVIEW",
      status: { $in: ["NEEDS_REVIEW", "IN_REVIEW"] },
    }),
  ]);

  const pendingAmountTotal = pendingAmountEnrollments.reduce(
    (sum, item) => sum + toNum(item.amountPaidViaPayment),
    0
  );

  const [rows, filteredTotal] = await Promise.all([
    Enrollment.find(filter)
      .populate("studentId", "email studentProfile.fullName")
      .populate("classId", "className courseTitle teacherName price enrollmentCancellation")
      .populate({
        path: "transferOutToEnrollmentId",
        select: "classId",
        populate: { path: "classId", select: "className teacherName startDate" },
      })
      .populate("cancellationRefundCaseId", "caseNumber status eligibleAmount approvedAmount recipientUserId")
      .populate("sourcePaymentId", "payerUserId orderCode amount paymentStatus")
      .sort({ cancellationChoiceOpenedAt: -1, updatedAt: -1, _id: -1 })
      .skip(paging.skip)
      .limit(paging.pageSize)
      .lean(),
    Enrollment.countDocuments(filter),
  ]);

  const requestDocs = await EnrollmentTransferRequest.find({
    sourceEnrollmentId: { $in: rows.map((r) => r._id) },
    status: "COMPLETED",
  })
    .select("sourceEnrollmentId transferCode choiceMode resolvedAt financialSnapshot")
    .lean();
  const reqBySource = new Map(requestDocs.map((d) => [String(d.sourceEnrollmentId), d]));

  const payerIds = new Set();
  rows.forEach((r) => {
    const pid = r.sourcePaymentId?.payerUserId || r.tuitionPayerParentId;
    if (pid) payerIds.add(String(pid));
  });
  const payers = payerIds.size
    ? await User.find({ _id: { $in: [...payerIds] } })
        .select("email role studentProfile.fullName parentProfile.fullName parentProfile.displayName")
        .lean()
    : [];
  const payerMap = new Map(payers.map((u) => [String(u._id), u]));

  const items = rows.map((row) => {
    const reqDoc = reqBySource.get(String(row._id));
    const payerId = row.sourcePaymentId?.payerUserId || row.tuitionPayerParentId || null;
    const payerUser = payerId ? payerMap.get(String(payerId)) : null;
    const ref = row.cancellationRefundCaseId || null;
    const labels = formatChoiceLabels(row.cancellationChoiceStatus, ref);
    return {
      enrollmentId: String(row._id),
      transferCode: reqDoc?.transferCode || null,
      student: row.studentId
        ? {
            id: String(row.studentId._id),
            fullName: row.studentId.studentProfile?.fullName || row.studentId.email,
            email: row.studentId.email,
          }
        : null,
      sourceClass: row.classId
        ? {
            id: String(row.classId._id),
            className: row.classId.className,
            courseTitle: row.classId.courseTitle,
            teacherName: row.classId.teacherName,
            cancelledAt: row.classId.enrollmentCancellation?.cancelledAt || null,
          }
        : null,
      targetClass: row.transferOutToEnrollmentId?.classId
        ? {
            id: String(row.transferOutToEnrollmentId.classId._id),
            className: row.transferOutToEnrollmentId.classId.className,
            teacherName: row.transferOutToEnrollmentId.classId.teacherName,
            startDate: row.transferOutToEnrollmentId.classId.startDate,
          }
        : null,
      payer: payerUser
        ? {
            id: String(payerUser._id),
            role: payerUser.role,
            fullName:
              payerUser.parentProfile?.displayName ||
              payerUser.parentProfile?.fullName ||
              payerUser.studentProfile?.fullName ||
              payerUser.email,
          }
        : null,
      paymentSource: row.paymentSource,
      paidViaPayment: toNum(row.amountPaidViaPayment),
      paidViaScholarship: toNum(row.amountPaidViaScholarship),
      tuitionAmount: toNum(row.tuitionAmount),
      choiceStatus: row.cancellationChoiceStatus,
      ...labels,
      deadlineAt: row.cancellationChoiceDeadlineAt,
      chosenAt: row.cancellationChosenAt,
      serverNow: now,
      sourcePaymentId: row.sourcePaymentId ? String(row.sourcePaymentId._id) : null,
      refundCase: ref
        ? {
            id: String(ref._id),
            caseNumber: ref.caseNumber,
            status: ref.status,
            eligibleAmount: toNum(ref.eligibleAmount),
          }
        : null,
    };
  });

  return {
    stats: {
      cancelledV4ClassesCount,
      totalAffectedEnrollments: totalAffected,
      pendingChoiceCount,
      transferredCount,
      refundSelectedCount,
      expiredAutoRefundCount,
      pendingCashAmount: pendingAmountTotal,
      reconciliationRequiredCount: reconRequiredCount,
    },
    ...paged(items, filteredTotal, paging),
  };
};

module.exports = {
  CHOICE_WINDOW_HOURS,
  CHOICE_WINDOW_MS,
  getTransferOptions,
  confirmTransfer,
  requestCancellationRefund,
  resolveCancellationToRefund,
  processExpiredCancellationChoices,
  getParentChildrenCancellationChoices,
  listAdminEnrollmentTransfers,
  resolveSourceFinancials,
};
