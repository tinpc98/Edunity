const { Assessment, AssessmentAttempt, AssignmentSubmission, Session, SessionAttendance, User } = require("../../src/models");
const { hashPassword } = require("../../src/utils/password");
const { seedProgressFixture, password } = require("./learningProgressFixture");

async function seedTeachingOverviewFixture() {
  const f = await seedProgressFixture();
  const passwordHash = hashPassword(password);
  await User.updateOne({ _id: f.admin.id }, { $set: { passwordHash } });
  await User.updateOne({ _id: f.teacher.id }, { $set: { passwordHash,
    "teacherProfile.verificationStatus": "VERIFIED", "teacherProfile.verifiedUntil": f.day(90) } });
  const submission = await AssignmentSubmission.create({ assignmentId: f.due.id, classId: f.target.id,
    studentId: f.student.id, enrollmentId: f.targetEnrollment.id, workStatus: "SUBMITTED", maxScoreSnapshot: 20,
    activeVersionNumber: 1, versions: [{ versionNumber: 1, submittedAt: f.day(-1), textContent: "Bài chờ chấm kiểm thử" }] });
  await Assessment.updateOne({ _id: f.futureTest.id }, { $set: { openAt: new Date(Date.now() - 3_600_000), publishedAt: f.day(-2), closeAt: f.day(2) } });
  await AssessmentAttempt.create({ assessmentId: f.futureTest.id, classId: f.target.id, studentId: f.student.id,
    enrollmentId: f.targetEnrollment.id, status: "PENDING_MANUAL_GRADE", attemptNumber: 1, maxScoreSnapshot: 20,
    startedAt: f.day(-0.02), submittedAt: f.day(-0.01), serverExpiresAt: new Date() });
  const lesson = await Session.create({ classId: f.target.id, className: f.target.className, teacherId: f.teacher.id,
    title: "Buổi cần đánh giá", sessionNumber: 7, status: "COMPLETED", startDatetime: f.day(-2.1), endDatetime: f.day(-2), actualEndAt: f.day(-2) });
  await SessionAttendance.create({ sessionId: lesson.id, classId: f.target.id, studentId: f.student.id, attendanceStatus: "PRESENT",
    finalizedAt: f.day(-2), evaluationStatus: "FINALIZED", attendancePercentage: 100 });
  const pendingClass = await require("../../src/models").Class.create({ className: "Lớp cần tổng kết", classType: "FREE", price: 0, capacity: 20,
    courseId: f.target.courseId, courseTitle: f.target.courseTitle, subjectId: f.target.subjectId, categoryId: f.target.categoryId,
    teacherId: f.teacher.id, teacherName: f.target.teacherName, status: "COMPLETED" });
  await require("../../src/models").Enrollment.create({ classId: pendingClass.id, studentId: f.student.id, teacherId: f.teacher.id,
    courseId: f.target.courseId, paymentSource: "FREE", enrolledAt: f.day(-21), enrollmentStatus: "COMPLETED" });
  return { ...f, submission, lesson, pendingClass };
}

module.exports = { seedTeachingOverviewFixture, password };
