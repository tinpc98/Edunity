const { Types } = require("mongoose");
const {
  Assessment, AssessmentAttempt, Assignment, AssignmentSubmission, Class, Course, Enrollment, FamilyLink, Payment,
  RefundCase, ScholarshipUsage, Session, SessionAttendance, SessionEvaluation, StudentProgressReview, Subject, Transaction, User,
} = require("../../src/models");
const { hashPassword } = require("../../src/utils/password");
const { seedActorsAndCatalog } = require("./financialFixtures");

const password = "LocalProgressFixture!";

async function seedProgressFixture() {
  const { admin, student, teacher, category, subject, course } = await seedActorsAndCatalog();
  const passwordHash = hashPassword(password);
  await User.updateOne({ _id: student._id }, { $set: { passwordHash } });
  const [parent, payer, sibling, outsider] = await User.create([
    { role: "PARENT", parentProfile: { fullName: "Phụ huynh tổng quan" } },
    { role: "PARENT", parentProfile: { fullName: "Người thanh toán" } },
    { role: "STUDENT", studentProfile: { fullName: "Học sinh thứ hai" } },
    { role: "STUDENT", studentProfile: { fullName: "Học sinh ngoài liên kết" } },
  ].map((user, index) => ({ ...user, email: `progress-test-${index}@example.test`, status: "ACTIVE", passwordHash })));
  await FamilyLink.create([
    { parentId: parent._id, studentId: student._id, financialVerified: true },
    { parentId: parent._id, studentId: sibling._id },
    { parentId: payer._id, studentId: student._id },
  ].map((link) => ({ ...link, inviteId: new Types.ObjectId(), status: "LINKED", confirmedAt: new Date() })));
  const otherSubject = await Subject.create({ name: "Vật lý", slug: "progress-vat-ly", categoryId: category._id,
    categoryName: category.name, createdBy: admin._id });
  const otherCourse = await Course.create({ title: "Vật lý 12", slug: "progress-vat-ly-12", gradeLevel: "GRADE_12",
    categoryId: category._id, categoryName: category.name, subjectId: otherSubject._id, subjectName: otherSubject.name, createdBy: admin._id });
  const now = Date.now();
  const day = (offset) => new Date(now + offset * 86_400_000);
  const makeClass = (className, status, linkedCourse = course, isDemo = false) => Class.create({
    className, status, teacherId: teacher._id, teacherName: "Giáo viên kiểm thử", categoryId: category._id,
    subjectId: linkedCourse.subjectId, courseId: linkedCourse._id, courseTitle: linkedCourse.title, classType: "FREE",
    price: 0, capacity: 20, enrolledCount: 1, isDemo, startDate: day(-20), endDate: day(20),
  });
  const [source, middle, target, finished, demo, anotherMath] = await Promise.all([
    makeClass("Lớp gốc chuyển đi", "CANCELLED"), makeClass("Lớp trung gian", "CANCELLED"), makeClass("Toán đang học", "IN_PROGRESS"),
    makeClass("Vật lý đã hoàn thành", "COMPLETED", otherCourse), makeClass("Lớp mẫu cần ẩn", "IN_PROGRESS", course, true),
    makeClass("Toán chuyên đề", "OPEN"),
  ]);
  const enroll = (cls, learner, enrolledAt, options = {}) => Enrollment.create({
    classId: cls._id, courseId: cls.courseId, teacherId: teacher._id, studentId: learner._id,
    paymentSource: "FREE", enrollmentStatus: "CONFIRMED", enrolledAt, ...options,
  });
  const amounts = { tuitionAmount: 130000, amountPaidViaPayment: 100000, amountPaidViaScholarship: 30000, paymentSource: "MIXED" };
  const sourceEnrollment = await enroll(source, student, day(-16), { ...amounts, enrollmentStatus: "CANCELLED", cancellationChoiceStatus: "TRANSFERRED" });
  const middleEnrollment = await enroll(middle, student, day(-12), { ...amounts, enrollmentStatus: "CANCELLED", cancellationChoiceStatus: "TRANSFERRED",
    transferRootEnrollmentId: sourceEnrollment._id, transferInFromEnrollmentId: sourceEnrollment._id });
  const payment = await Payment.create({ purpose: "TUITION", enrollmentId: sourceEnrollment._id, payerUserId: payer._id,
    gateway: "SANDBOX", provider: "SANDBOX", gatewayReference: "synthetic-payment-reference", paymentStatus: "REFUNDED", amount: 100000 });
  const targetEnrollment = await enroll(target, student, day(-6), { ...amounts, transferRootEnrollmentId: sourceEnrollment._id,
    transferInFromEnrollmentId: middleEnrollment._id, sourcePaymentId: payment._id });
  await Enrollment.updateOne({ _id: sourceEnrollment._id }, { $set: { transferOutToEnrollmentId: middleEnrollment._id, sourcePaymentId: payment._id } });
  await Enrollment.updateOne({ _id: middleEnrollment._id }, { $set: { transferOutToEnrollmentId: targetEnrollment._id, sourcePaymentId: payment._id } });
  const finishedEnrollment = await enroll(finished, student, day(-18), { enrollmentStatus: "COMPLETED" });
  await Promise.all([enroll(demo, student, day(-5), { tuitionAmount: 900000 }), enroll(anotherMath, student, day(-3)), enroll(anotherMath, sibling, day(-3))]);

  // Deliberately disagree with the payment and approved refund amounts to verify ledger precedence.
  const [receipt, refundTx] = await Transaction.create([
    { transactionType: "ENROLLMENT_PAYMENT", sourceUserId: payer._id, relatedPaymentId: payment._id,
      relatedEnrollmentId: sourceEnrollment._id, amount: 95000, status: "COMPLETED" },
    { transactionType: "REFUND", destinationUserId: payer._id, relatedEnrollmentId: middleEnrollment._id, amount: 20000, status: "COMPLETED" },
  ]);
  await ScholarshipUsage.create({ scholarshipId: new Types.ObjectId(), enrollmentId: targetEnrollment._id, classId: target._id,
    amount: 30000, status: "CONFIRMED", originalEnrollmentId: sourceEnrollment._id });
  await RefundCase.create([
    { caseNumber: "FICTITIOUS-COMPLETED", status: "COMPLETED", relatedEnrollmentId: middleEnrollment._id, settlementTransactionId: refundTx._id, approvedAmount: 25000 },
    { caseNumber: "FICTITIOUS-PENDING", status: "PENDING_BANK_TRANSFER", relatedEnrollmentId: targetEnrollment._id, approvedAmount: 10000 },
  ].map((refund) => ({ ...refund, sourcePaymentId: payment._id, purpose: "TUITION", channelKey: "TUITION", eligibleAmount: 25000,
    recipientUserId: payer._id, originalAmount: receipt.amount, reason: "OVERPAYMENT",
    beneficiaryBankAccount: { bankName: "Synthetic bank", accountNumber: "000000999999", accountHolderName: "SYNTHETIC PAYER" },
    bankTransferProof: { referenceNumber: "synthetic-bank-proof" } })));

  const makeSession = (title, offset, sessionNumber, status = "COMPLETED") => Session.create({
    classId: target._id, className: target.className, teacherId: teacher._id, title, sessionNumber, status,
    startDatetime: day(offset), endDatetime: new Date(+day(offset) + 3_600_000),
  });
  const [before, first, second, upcoming, missed] = await Promise.all([
    makeSession("Buổi trước ngày ghi danh", -9, 1), makeSession("Buổi phân tích", -5, 2),
    makeSession("Buổi chứng minh", -3, 3), makeSession("Buổi luyện tập sắp tới", 2, 4, "SCHEDULED"),
    makeSession("Buổi học sinh vắng", -1, 5),
  ]);
  await SessionAttendance.create({ sessionId: missed._id, classId: target._id, studentId: student._id,
    attendanceStatus: "ABSENT", attendancePercentage: 0, finalizedAt: day(-1) });
  const skillId = new Types.ObjectId();
  const singleSkill = new Types.ObjectId();
  const objectiveId = new Types.ObjectId();
  for (const [index, session] of [first, second].entries()) {
    const level = index ? "GOOD" : "PARTIAL";
    await SessionAttendance.create({ sessionId: session._id, classId: target._id, studentId: student._id,
      attendanceStatus: "PRESENT", attendancePercentage: 100, finalizedAt: day(-2) });
    await SessionEvaluation.create({ classId: target._id, sessionId: session._id, studentId: student._id, teacherId: teacher._id,
      enrollmentId: targetEnrollment._id, status: "PUBLISHED", publishedAt: day(index ? -2 : -4), attendanceStatusSnapshot: "PRESENT",
      masteryLevel: level, objectiveAssessments: [{ objectiveId, title: "Lập luận toán học", level }],
      skillAssessments: [{ skillId, name: "Chứng minh", level }, ...(!index ? [{ skillId: singleSkill, name: "Mô hình hóa", level: "ACHIEVED" }] : [])],
      personalComment: index ? "Nhận xét buổi học công bố" : "Ghi nhận buổi đầu", improvementAreas: ["Trình bày các bước"], nextPracticeContent: "Luyện chứng minh" });
  }
  const makeAssignment = (cls, title, dueAt, status = "PUBLISHED") => Assignment.create({ classId: cls._id, courseId: cls.courseId,
    teacherId: teacher._id, title, description: "Bài tập kiểm thử", maxScore: 20, dueAt, status, publishedAt: day(-10) });
  const [zero, graded, old, due, previous, overdue] = await Promise.all([
    makeAssignment(target, "Bài tập điểm không", day(-2), "ARCHIVED"), makeAssignment(target, "Điểm nháp cần ẩn", day(-1)),
    makeAssignment(target, "Hạn trước khi ghi danh", day(-7)), makeAssignment(target, "Bài tập đến hạn", day(3)),
    makeAssignment(source, "Điểm ở lớp gốc", day(-13)),
    makeAssignment(target, "Bài tập quá hạn", day(-1)),
  ]);
  for (const [assignment, enrollment, workStatus, value] of [[zero, targetEnrollment, "PUBLISHED", 0],
    [graded, targetEnrollment, "GRADED", 19], [previous, sourceEnrollment, "PUBLISHED", 18]]) {
    await AssignmentSubmission.create({ assignmentId: assignment._id, classId: assignment.classId, studentId: student._id,
      enrollmentId: enrollment._id, workStatus, score: value, maxScoreSnapshot: 20,
      publishedAt: workStatus === "PUBLISHED" ? day(-1) : null, activeVersionNumber: 1,
      versions: [{ versionNumber: 1, submittedAt: day(-2), textContent: "Nội dung không trả qua dashboard" }] });
  }
  const createTest = (title, openAt, closeAt) => Assessment.create({ classId: target._id, courseId: target.courseId, teacherId: teacher._id,
    title, assessmentType: "UNIT_QUIZ", status: "PUBLISHED", openAt, closeAt, durationMinutes: 30, totalPoints: 20, questionCount: 1 });
  const [scored, futureTest] = await Promise.all([createTest("Kiểm tra đã công bố", day(-4), day(-2)), createTest("Kiểm tra sắp mở", day(3), day(4))]);
  await AssessmentAttempt.create({ assessmentId: scored._id, classId: target._id, studentId: student._id, enrollmentId: targetEnrollment._id,
    attemptNumber: 1, status: "PUBLISHED", totalScore: 16, maxScoreSnapshot: 20,
    startedAt: day(-3), submittedAt: day(-3), serverExpiresAt: day(-3), publishedAt: day(-1) });
  await StudentProgressReview.create([
    { classId: finished._id, enrollmentId: finishedEnrollment._id, reviewType: "FINAL_SUMMARY", status: "PUBLISHED", isFinalized: true,
      publishedAt: day(-2), teacherComment: "Kết quả Vật lý đã công bố", needsUpdate: true,
      metricsSnapshot: { assignmentAverage10: 7, testAverage10: 8, finalScore10: 7.6 } },
    { classId: target._id, enrollmentId: targetEnrollment._id, reviewType: "PERIODIC", status: "PUBLISHED", publishedAt: day(-1),
      teacherComment: "Nhận xét định kỳ đã công bố", strengths: ["Tư duy logic"], draftRevision: { teacherComment: "Bản sửa bí mật" } },
    { classId: target._id, enrollmentId: targetEnrollment._id, reviewType: "PERIODIC", status: "DRAFT", teacherComment: "Nhận xét nháp bí mật" },
  ].map((review) => ({ ...review, teacherId: teacher._id, studentId: student._id })));
  return { admin, student, teacher, parent, payer, sibling, outsider, target, finished, demo, source, middle, anotherMath,
    sourceEnrollment, middleEnrollment, targetEnrollment, payment, subject, otherSubject, before, upcoming, due, old, overdue, futureTest, day };
}

module.exports = { password, seedProgressFixture };
