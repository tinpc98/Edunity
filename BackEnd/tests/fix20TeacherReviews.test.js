const request = require("supertest");
const mongoose = require("mongoose");
const app = require("../src/app");
const models = require("../src/models");
const { connectDB, disconnectDB, clearDB, syncIndexes } = require("./helpers/db");
const { signAccessToken } = require("../src/utils/jwt");

const auth = (user) => ({ Authorization: `Bearer ${signAccessToken(user)}` });
const postReview = (classId, user, body) => request(app)
  .post(`/api/classes/${classId}/reviews`).set(auth(user)).send(body);

beforeAll(async () => {
  await connectDB({ dbName: "edunity_fix20_teacher_reviews" });
  await syncIndexes();
});

beforeEach(async () => clearDB());
afterAll(async () => disconnectDB());

async function completedClassFixture() {
  const admin = await models.User.create({ email: "fix20-admin@example.test", passwordHash: "hash", role: "ADMIN" });
  const teacher = await models.User.create({ email: "fix20-teacher@example.test", passwordHash: "hash", role: "TEACHER",
    teacherProfile: { fullName: "Fix 20 Teacher", biography: "Background summary", qualificationSummary: "Teaching degree",
      verificationStatus: "VERIFIED", teachingProfile: { degree: "BACHELOR", yearsOfExperience: 8,
        subjects: ["Mathematics"], gradeLevels: ["GRADE_10"] }, ratingAverage: 0, ratingCount: 0 } });
  const student = await models.User.create({ email: "fix20-student@example.test", passwordHash: "hash", role: "STUDENT",
    studentProfile: { fullName: "Private Student Name" } });
  const otherStudent = await models.User.create({ email: "fix20-other-student@example.test", passwordHash: "hash", role: "STUDENT" });
  const parent = await models.User.create({ email: "fix20-parent@example.test", passwordHash: "hash", role: "PARENT",
    parentProfile: { fullName: "Private Parent Name" } });
  const unrelatedParent = await models.User.create({ email: "fix20-unrelated-parent@example.test", passwordHash: "hash", role: "PARENT" });
  const category = await models.Category.create({ name: "Fix 20 Category", slug: "fix20-category", createdBy: admin._id });
  const subject = await models.Subject.create({ name: "Fix 20 Subject", slug: "fix20-subject", categoryId: category._id,
    categoryName: category.name, createdBy: admin._id });
  const course = await models.Course.create({ title: "Fix 20 Course", slug: "fix20-course", categoryId: category._id,
    categoryName: category.name, subjectId: subject._id, subjectName: subject.name, status: "ACTIVE", createdBy: admin._id });
  const cls = await models.Class.create({ courseId: course._id, courseTitle: course.title, teacherId: teacher._id,
    teacherName: teacher.teacherProfile.fullName, categoryId: category._id, subjectId: subject._id,
    className: "Fix 20 Completed Class", classType: "FREE", price: 0, capacity: 20,
    status: "COMPLETED", completedAt: new Date() });
  const session = await models.Session.create({ classId: cls._id, className: cls.className, teacherId: teacher._id,
    title: "Completed lesson", startDatetime: new Date(Date.now() - 3_600_000), endDatetime: new Date(Date.now() - 1_800_000),
    status: "COMPLETED" });
  const enrollment = await models.Enrollment.create({ classId: cls._id, courseId: course._id, teacherId: teacher._id,
    studentId: student._id, enrollmentStatus: "COMPLETED", paymentSource: "DIRECT_PAYMENT", tuitionAmount: 500,
    tuitionPayerParentId: unrelatedParent._id });
  await models.FamilyLink.create({ parentId: parent._id, studentId: student._id, inviteId: new mongoose.Types.ObjectId(), status: "LINKED" });
  return { admin, teacher, student, otherStudent, parent, unrelatedParent, category, subject, course, cls, session, enrollment };
}

const seedHistoricalParentReview = (fixture, rating = 5) => models.Review.create({
  enrollmentId: fixture.enrollment._id,
  studentId: fixture.student._id,
  reviewerId: fixture.parent._id,
  reviewerRole: "PARENT",
  teacherId: fixture.teacher._id,
  classId: fixture.cls._id,
  rating,
  ratingDetails: { teachingQuality: rating, teachingMethod: rating, attitudeSupport: rating, overallSatisfaction: rating },
  comment: "Historical parent review",
  isHidden: false,
});

test("completed student reviews remain allowed while new parent reviews are blocked and historical ones remain readable", async () => {
  const f = await completedClassFixture();
  expect(await models.SessionAttendance.countDocuments({ classId: f.cls._id, studentId: f.student._id })).toBe(0);

  await seedHistoricalParentReview(f);
  const studentReview = await postReview(f.cls.id, f.student, {
    teachingQuality: 4, teachingMethod: 3, attitudeSupport: 4, overallSatisfaction: 4, comment: "Hữu ích và dễ hiểu.",
  }).expect(201);
  await postReview(f.cls.id, f.parent, {
    studentId: f.student.id, teachingQuality: 5, teachingMethod: 4, attitudeSupport: 5, overallSatisfaction: 5,
    comment: "Gia đình thấy con tiến bộ.",
  }).expect(403).expect((res) => expect(res.body.error).toBe("FORBIDDEN"));
  expect(studentReview.body.data.reviewerRole).toBe("STUDENT");
  expect(await models.Review.countDocuments({ classId: f.cls._id })).toBe(2);
  expect(await models.User.findById(f.teacher._id).lean()).toMatchObject({
    teacherProfile: { ratingAverage: 4.5, ratingCount: 2 },
  });

  const studentOwn = await request(app).get("/api/me/reviews").set(auth(f.student)).expect(200);
  const parentOwn = await request(app).get("/api/me/reviews").set(auth(f.parent)).expect(200);
  expect(studentOwn.body.data.classReviews).toHaveLength(1);
  expect(studentOwn.body.data.classReviews[0].comment).toBe("Hữu ích và dễ hiểu.");
  expect(parentOwn.body.data.classReviews).toHaveLength(1);
  expect(parentOwn.body.data.classReviews[0].comment).toBe("Historical parent review");
});

test("review API blocks classes before full completion, cancelled classes, non-enrolled students, and unlinked parents", async () => {
  const f = await completedClassFixture();
  await models.Class.updateOne({ _id: f.cls._id }, { $set: { status: "IN_PROGRESS" } });
  await postReview(f.cls.id, f.student, { rating: 5 }).expect(403).expect((res) => expect(res.body.error).toBe("REVIEW_NOT_ALLOWED"));
  await models.Class.updateOne({ _id: f.cls._id }, { $set: { status: "COMPLETED" } });
  await postReview(f.cls.id, f.otherStudent, { rating: 5 }).expect(403).expect((res) => expect(res.body.error).toBe("REVIEW_NOT_ALLOWED"));
  await postReview(f.cls.id, f.unrelatedParent, { studentId: f.student.id, rating: 5 }).expect(403)
    .expect((res) => expect(res.body.error).toBe("FORBIDDEN"));
  await models.Enrollment.updateOne({ _id: f.enrollment._id }, { $set: { enrollmentStatus: "CONFIRMED" } });
  await postReview(f.cls.id, f.student, { rating: 5 }).expect(403)
    .expect((res) => expect(res.body.error).toBe("REVIEW_NOT_ALLOWED"));
  await models.Enrollment.updateOne({ _id: f.enrollment._id }, { $set: { enrollmentStatus: "COMPLETED" } });
  await models.Class.updateOne({ _id: f.cls._id }, { $set: { status: "CANCELLED" } });
  await postReview(f.cls.id, f.student, { rating: 5 }).expect(403).expect((res) => expect(res.body.error).toBe("REVIEW_NOT_ALLOWED"));
  expect(await models.Review.countDocuments()).toBe(0);
});

test("simultaneous duplicate submissions are rejected and teacher aggregates are accurate and anonymous", async () => {
  const f = await completedClassFixture();
  const submissions = await Promise.all([
    postReview(f.cls.id, f.student, { teachingQuality: 3, teachingMethod: 3, attitudeSupport: 4, overallSatisfaction: 3 }),
    postReview(f.cls.id, f.student, { teachingQuality: 5, teachingMethod: 5, attitudeSupport: 5, overallSatisfaction: 5 }),
  ]);
  expect(submissions.map((result) => result.status).sort()).toEqual([201, 409]);
  await seedHistoricalParentReview(f, 5);

  const persistedReviews = await models.Review.find({ classId: f.cls._id, isHidden: { $ne: true }, isDeleted: { $ne: true } }).lean();
  const average = (values) => Math.round(values.reduce((sum, value) => sum + value, 0) / values.length * 100) / 100;
  const ratingDistribution = Object.fromEntries([1, 2, 3, 4, 5].map((rating) => [
    rating,
    persistedReviews.filter((review) => review.rating === rating).length,
  ]));
  const teacherView = await request(app).get(`/api/teachers/${f.teacher.id}/reviews`).expect(200);
  expect(teacherView.body.data).toMatchObject({
    ratingAverage: average(persistedReviews.map((review) => review.rating)),
    ratingCount: persistedReviews.length,
    ratingDistribution,
    reviewerCounts: { STUDENT: 1, PARENT: 1 },
    criterionAverages: {
      teachingQuality: average(persistedReviews.map((review) => review.ratingDetails.teachingQuality)),
      teachingMethod: average(persistedReviews.map((review) => review.ratingDetails.teachingMethod)),
      attitudeSupport: average(persistedReviews.map((review) => review.ratingDetails.attitudeSupport)),
      overallSatisfaction: average(persistedReviews.map((review) => review.ratingDetails.overallSatisfaction)),
    },
  });
  const publicItems = teacherView.body.data.items;
  expect(publicItems.map((item) => item.reviewerRole).sort()).toEqual(["PARENT", "STUDENT"]);
  expect(JSON.stringify(publicItems)).not.toContain("Private Student Name");
  expect(JSON.stringify(publicItems)).not.toContain("Private Parent Name");
  expect(JSON.stringify(publicItems)).not.toContain(f.parent.email);
  const fiveStar = await request(app).get(`/api/teachers/${f.teacher.id}/reviews?classId=${f.cls.id}&rating=5`).expect(200);
  expect(fiveStar.body.data.items).toHaveLength(1);
  expect(fiveStar.body.data.items[0].reviewerRole).toBe("PARENT");
  expect(await models.Notification.countDocuments({ userId: f.teacher._id, type: "REVIEW_CREATED" })).toBe(1);
});

test("public teacher profile and class cards use published teacher-wide reviews", async () => {
  const f = await completedClassFixture();
  await postReview(f.cls.id, f.student, {
    teachingQuality: 5, teachingMethod: 4, attitudeSupport: 5, overallSatisfaction: 5,
  }).expect(201);
  const openClass = await models.Class.create({
    courseId: f.course._id, courseTitle: f.course.title, teacherId: f.teacher._id,
    teacherName: f.teacher.teacherProfile.fullName, categoryId: f.category._id, subjectId: f.subject._id,
    className: "Public OPEN Class", classType: "FREE", price: 0, capacity: 20, status: "OPEN",
    ratingAverage: 0, ratingCount: 0,
  });

  const profile = await request(app).get(`/api/teachers/${f.teacher.id}`).expect(200);
  expect(profile.body.data).toMatchObject({
    fullName: "Fix 20 Teacher", biography: "Background summary", qualificationSummary: "Teaching degree",
    isVerified: true, experienceYears: 8, subjects: ["Mathematics"], gradeLevels: ["GRADE_10"],
    completedClassCount: 1, ratingAvailable: true, ratingAverage: 5, ratingCount: 1,
  });

  const catalog = await request(app).get(`/api/classes?teacherId=${f.teacher.id}`).expect(200);
  const publicClass = catalog.body.data.items.find((item) => item.id === openClass.id);
  expect(publicClass).toMatchObject({
    ratingAverage: 0, ratingCount: 0, teacherRatingAverage: 5, teacherRatingCount: 1, teacherRatingAvailable: true,
  });
  const detail = await request(app).get(`/api/classes/${openClass.id}`).expect(200);
  expect(detail.body.data).toMatchObject({ teacherRatingAverage: 5, teacherRatingCount: 1, teacherRatingAvailable: true });
  expect(detail.body.data.teacher).toMatchObject({ ratingAverage: 5, ratingCount: 1 });
});
