const { Class, Enrollment } = require("../models");
const { AppError, FORBIDDEN } = require("../utils/errors");
const { assertId } = require("../utils/http");
const { assertPermission } = require("./rolePermissionService");
const { assertLinkedChild } = require("./familyLinkService");
const demo = require("./demoAccess");

const ACTIVE_ENROLLMENT = ["CONFIRMED", "COMPLETED"];
const PUBLIC_SYLLABUS = ["OPEN", "IN_PROGRESS", "COMPLETED"];
const isClassTeacher = (user, cls) => user?.role === "TEACHER" && String(cls.teacherId) === String(user.id);
const classMissing = () => new AppError("Không tìm thấy lớp học.", "CLASS_NOT_FOUND", 404);

async function loadLearningClass(classId) {
  assertId(classId, "Không tìm thấy lớp học.", "CLASS_NOT_FOUND");
  const cls = await Class.findOne({ _id: classId, isDeleted: { $ne: true } }).lean();
  if (!cls) throw classMissing();
  if (cls.isDemo) demo.assertEnabled();
  return cls;
}

async function authorizeLearning(user, cls, { studentId, lesson, publicSyllabus = false } = {}) {
  if (publicSyllabus && !studentId && PUBLIC_SYLLABUS.includes(cls.status)) return {};
  if (!user) throw new AppError("Bạn cần đăng nhập để xem nội dung của lớp.", "UNAUTHORIZED", 401);
  if (user.role === "ADMIN") return {};
  if (isClassTeacher(user, cls)) {
    if (lesson?.isDemo) await demo.assertController(lesson, user.id);
    return { canReadDraft: true };
  }
  if (user.role === "STUDENT" && (cls.isDemo || lesson?.isDemo)) {
    const eligibleSession = !lesson || await demo.studentEligible(lesson, user.id, { allowCompleted: true });
    const enrollment = eligibleSession ? await demo.getStudentEnrollment(cls._id, user.id) : null;
    if (enrollment) return { enrollment };
  }
  if (cls.isDemo || lesson?.isDemo || ![...PUBLIC_SYLLABUS, "CANCELLED"].includes(cls.status)) throw FORBIDDEN("Bạn chưa có quyền học tập ở lớp này.");
  let learnerId = user.id;
  if (user.role === "PARENT") {
    if (!studentId) throw FORBIDDEN("Chọn học sinh đã liên kết để xem nội dung học tập.");
    await assertPermission("parent.children", user.role);
    await assertPermission("parent.learning", user.role);
    await assertLinkedChild(user.id, studentId);
    learnerId = studentId;
  } else if (user.role !== "STUDENT") {
    throw FORBIDDEN("Bạn chưa có quyền học tập ở lớp này.");
  } else {
    await assertPermission("student.learning", user.role);
  }
  const enrollment = await Enrollment.findOne({ classId: cls._id, studentId: learnerId, enrollmentStatus: { $in: ACTIVE_ENROLLMENT } })
    .select("studentId scheduleVersion enrolledAt").lean();
  if (!enrollment) throw new AppError("Học sinh chưa có quyền tham gia lớp này.", "NOT_ENROLLED", 403);
  return { enrollment };
}

module.exports = { loadLearningClass, authorizeLearning, isClassTeacher, ACTIVE_ENROLLMENT };
