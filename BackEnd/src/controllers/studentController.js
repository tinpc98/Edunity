const studentService = require("../services/studentService");
const { serializeDecimal128 } = require("../utils/serialize");
const { AppError } = require("../utils/errors");
const { parsePaging } = require("../utils/http");
const { flow } = require("../services/familyLinkService");

exports.getMySessions = async (req, res, next) => {
  try {
    if (req.user.role !== "STUDENT") throw new AppError("Only STUDENT can access", "FORBIDDEN", 403);
    
    const { from, to } = req.query;
    const result = await studentService.getMySessions(req.user.id, from, to);
    res.json({ success: true, data: serializeDecimal128(result) });
  } catch (err) {
    next(err);
  }
};

exports.joinSession = async (req, res, next) => {
  try {
    if (req.user.role !== "STUDENT") throw new AppError("Only STUDENT can access", "FORBIDDEN", 403);
    
    const result = await studentService.joinSession(req.user.id, req.params.id);
    res.json({ success: true, data: serializeDecimal128(result) });
  } catch (err) {
    next(err);
  }
};

exports.getMyPayments = async (req, res, next) => {
  try {
    if (req.user.role !== "STUDENT" || !flow().v4) throw new AppError("Phụ huynh quản lý giao dịch học phí.", "FORBIDDEN", 403);
    const paging = req.query.page || req.query.pageSize ? parsePaging(req.query, 10) : undefined;
    const result = await studentService.getMyPayments(req.user.id, paging);
    res.set("Cache-Control", "private, no-store").json({ success: true, data: serializeDecimal128(result) });
  } catch (error) { next(error); }
};

exports.getRecording = async (req, res, next) => {
  try {
    if (!["STUDENT", "TEACHER", "ADMIN"].includes(req.user.role)) {
      throw new AppError("Only STUDENT, TEACHER or ADMIN can access", "FORBIDDEN", 403);
    }
    const result = await studentService.getRecording(req.user, req.params.id);
    res.json({ success: true, data: result });
  } catch (err) {
    next(err);
  }
};
