const { FamilyLink, User } = require("../models");
const { AppError } = require("../utils/errors");
const { getStudentAge, MIN_AGE_WITHOUT_PARENT } = require("../utils/studentAge");

function checkoutMode(dateOfBirth, now = new Date()) {
  const age = getStudentAge(dateOfBirth, now);
  if (age === null) return "DOB_REQUIRED";
  return age >= MIN_AGE_WITHOUT_PARENT ? "SELF" : "PARENT";
}

async function studentCheckoutMode(studentId, session = null) {
  const student = await User.findById(studentId).select("studentProfile.dateOfBirth").session(session).lean();
  return checkoutMode(student?.studentProfile?.dateOfBirth);
}

async function hasLinkedParent(studentId, session = null) {
  const links = await FamilyLink.find({ studentId, status: "LINKED" }).select("parentId").session(session).lean();
  if (!links.length) return false;
  return Boolean(await User.exists({ _id: { $in: links.map(({ parentId }) => parentId) },
    role: "PARENT", status: "ACTIVE", isDeleted: { $ne: true } }).session(session));
}

const missingBirthDate = () => new AppError("Hãy cập nhật ngày sinh trong hồ sơ trước khi đăng ký lớp có phí.",
  "TUITION_BIRTH_DATE_REQUIRED", 403);

async function paidEnrollmentAccess(studentId, session = null) {
  const mode = await studentCheckoutMode(studentId, session);
  return mode === "PARENT" && !await hasLinkedParent(studentId, session) ? "LINK_REQUIRED" : mode;
}

async function assertPaidEnrollmentAccess(studentId, session = null) {
  const mode = await paidEnrollmentAccess(studentId, session);
  if (mode === "DOB_REQUIRED") throw missingBirthDate();
  if (mode === "LINK_REQUIRED") {
    throw new AppError("Học sinh chưa đủ 16 tuổi cần liên kết phụ huynh trước khi đăng ký lớp có phí.",
      "TUITION_PARENT_LINK_REQUIRED", 403);
  }
  return mode;
}

async function assertStudentCheckout(studentId, session = null) {
  const mode = await studentCheckoutMode(studentId, session);
  if (mode === "DOB_REQUIRED") throw missingBirthDate();
  if (mode === "PARENT") throw new AppError("Phụ huynh đã liên kết cần xác nhận và thanh toán đơn này.",
    "TUITION_PARENT_PAYMENT_REQUIRED", 403);
}

module.exports = { checkoutMode, studentCheckoutMode, paidEnrollmentAccess, assertPaidEnrollmentAccess, assertStudentCheckout };
