const enrollmentService = require("../services/enrollmentService");
const enrollmentTransferService = require("../services/enrollmentTransferService");
const { serializeDecimal128 } = require("../utils/serialize");
const { ENROLLMENT_NOT_FOUND, FORBIDDEN } = require("../utils/errors");
const { parsePaging } = require("../utils/http");
const clock = require("../utils/clock");
const { getPendingScholarshipUsages } = require("../services/settlementService");
const { assertLinkedChild, notifyLinkedParents } = require("../services/familyLinkService");
const { assertPermission } = require("../services/rolePermissionService");
const Enrollment = require("../models/Enrollment");
const { isObjectIdOrHexString } = require("mongoose");
const { paidEnrollmentAccess, studentCheckoutMode } = require("../services/tuitionEnrollmentPolicy");

const createEnrollment = async (req, res, next) => {
  try {
    const studentId = req.user.id;
    const classId = req.params.classId;

    const enrollment = await enrollmentService.createEnrollment(studentId, classId, false, req.body?.scheduleVersion);
    let tuitionCheckoutMode;
    if (enrollment.enrollmentStatus === "PENDING_PAYMENT") {
      tuitionCheckoutMode = await paidEnrollmentAccess(studentId);
      await notifyLinkedParents(studentId, tuitionCheckoutMode === "PARENT" ? "Yêu cầu xác nhận đăng ký lớp có phí" : "Đăng ký lớp chờ thanh toán",
        "Mở Thanh toán & Hoàn tiền để xem lớp và hoàn tất học phí trong thời gian giữ chỗ.",
        "FAMILY_TUITION_PAYMENT_REQUIRED", enrollment._id);
    }
    
    res.status(201).json({
      success: true,
      data: serializeDecimal128({ ...enrollment.toObject(), tuitionCheckoutMode })
    });
  } catch (err) {
    next(err);
  }
};

const getMyEnrollments = async (req, res, next) => {
  try {
    const studentId = req.user.id;
    const { page, pageSize: limit } = parsePaging(req.query);

    const { items, total } = await enrollmentService.getMyEnrollments(studentId, page, limit, req.query.include === "class");
    
    res.status(200).json({
      success: true,
      data: {
        items: items.map(serializeDecimal128),
        page,
        limit,
        total
      }
    });
  } catch (err) {
    next(err);
  }
};

const getEnrollmentById = async (req, res, next) => {
  try {
    const enrollmentId = req.params.id;
    let studentId = req.user.id;
    if (req.user.role === "PARENT") {
      await assertPermission("parent.payment", req.user.role);
      if (!isObjectIdOrHexString(enrollmentId)) throw ENROLLMENT_NOT_FOUND();
      const seat = await Enrollment.findById(enrollmentId).select("studentId").lean();
      if (!seat) throw ENROLLMENT_NOT_FOUND();
      await assertLinkedChild(req.user.id, seat.studentId);
      studentId = seat.studentId;
    }

    const enrollment = await enrollmentService.getEnrollmentById(studentId, enrollmentId);
    if (!enrollment) {
      throw ENROLLMENT_NOT_FOUND();
    }
    const pendingScholarshipAmount = enrollment.enrollmentStatus === "PENDING_PAYMENT" && enrollment.paymentSource === "MIXED"
      ? (await getPendingScholarshipUsages(enrollment._id)).total : 0;

    const tuitionCheckoutMode = enrollment.enrollmentStatus === "PENDING_PAYMENT" && enrollment.paymentSource !== "FREE"
      ? await (req.user.role === "PARENT" ? studentCheckoutMode(studentId) : paidEnrollmentAccess(studentId))
      : undefined;
    res.status(200).json({
      success: true,
      data: serializeDecimal128({ ...enrollment.toObject(), pendingScholarshipAmount, tuitionCheckoutMode })
    });
  } catch (err) {
    next(err);
  }
};

const cancelEnrollment = async (req, res, next) => {
  try {
    const studentId = req.user.id;
    const enrollmentId = req.params.id;

    await enrollmentService.cancelEnrollment(studentId, enrollmentId);
    
    res.status(200).json({
      success: true,
      message: "Enrollment cancelled successfully"
    });
  } catch (err) {
    next(err);
  }
};

const getClassAvailability = async (req, res, next) => {
  try {
    const classId = req.params.classId;
    const availability = await enrollmentService.getClassAvailability(classId);

    res.status(200).json({
      success: true,
      data: serializeDecimal128(availability)
    });
  } catch (err) {
    next(err);
  }
};

const getTransferOptions = async (req, res, next) => {
  try {
    if (!req.user || req.user.role !== "STUDENT") throw FORBIDDEN("Chỉ học viên được xem lựa chọn chuyển lớp.");
    const data = await enrollmentTransferService.getTransferOptions(req.user.id, req.params.enrollmentId, clock.getNow());
    res.status(200).json({ success: true, data: serializeDecimal128(data) });
  } catch (err) {
    next(err);
  }
};

const confirmTransfer = async (req, res, next) => {
  try {
    if (!req.user || req.user.role !== "STUDENT") throw FORBIDDEN("Chỉ học viên được xác nhận chuyển lớp.");
    const idempotencyKey = req.headers["idempotency-key"] || req.body?.idempotencyKey || null;
    const data = await enrollmentTransferService.confirmTransfer(
      req.user.id,
      req.params.enrollmentId,
      { targetClassId: req.body?.targetClassId, idempotencyKey },
      clock.getNow()
    );
    res.status(200).json({ success: true, data: serializeDecimal128(data) });
  } catch (err) {
    next(err);
  }
};

const requestCancellationRefund = async (req, res, next) => {
  try {
    if (!req.user || req.user.role !== "STUDENT") throw FORBIDDEN("Chỉ học viên được yêu cầu hoàn trả.");
    const idempotencyKey = req.headers["idempotency-key"] || req.body?.idempotencyKey || null;
    const data = await enrollmentTransferService.requestCancellationRefund(
      req.user.id,
      req.params.enrollmentId,
      { reason: req.body?.reason, idempotencyKey },
      clock.getNow()
    );
    res.status(200).json({ success: true, data: serializeDecimal128(data) });
  } catch (err) {
    next(err);
  }
};

const getParentChildrenCancellationChoices = async (req, res, next) => {
  try {
    if (!req.user || req.user.role !== "PARENT") throw FORBIDDEN("Chỉ phụ huynh được truy cập.");
    const data = await enrollmentTransferService.getParentChildrenCancellationChoices(
      req.user.id,
      req.params.studentId,
      req.query || {},
      clock.getNow()
    );
    res.status(200).json({ success: true, data: serializeDecimal128(data) });
  } catch (err) {
    next(err);
  }
};

const getAdminEnrollmentTransfers = async (req, res, next) => {
  try {
    if (!req.user || req.user.role !== "ADMIN") throw FORBIDDEN("Chỉ Admin được truy cập.");
    const data = await enrollmentTransferService.listAdminEnrollmentTransfers(req.query || {}, clock.getNow());
    res.status(200).json({ success: true, data: serializeDecimal128(data) });
  } catch (err) {
    next(err);
  }
};

module.exports = {
  getTuitionEnrollmentAccess: async (req, res, next) => {
    try {
      res.set("Cache-Control", "private, no-store").json({ success: true, data: { mode: await paidEnrollmentAccess(req.user.id) } });
    } catch (error) { next(error); }
  },
  createEnrollment,
  getMyEnrollments,
  getEnrollmentById,
  cancelEnrollment,
  getClassAvailability,
  getTransferOptions,
  confirmTransfer,
  requestCancellationRefund,
  getParentChildrenCancellationChoices,
  getAdminEnrollmentTransfers,
};
