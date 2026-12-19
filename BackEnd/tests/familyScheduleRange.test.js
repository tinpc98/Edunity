const request = require("supertest");
const mongoose = require("mongoose");
const app = require("../src/app");
const models = require("../src/models");
const { signAccessToken } = require("../src/utils/jwt");
const { connectDB, disconnectDB, clearDB, syncIndexes } = require("./helpers/db");

const auth = (user) => ({ Authorization: `Bearer ${signAccessToken(user)}` });

beforeAll(async () => {
  await connectDB();
  await syncIndexes();
});

beforeEach(clearDB);
afterAll(disconnectDB);

test("linked parent can request a date range with completed and upcoming child sessions", async () => {
  const admin = await models.User.create({ email: "range-admin@example.test", passwordHash: "hash", role: "ADMIN" });
  const teacher = await models.User.create({ email: "range-teacher@example.test", passwordHash: "hash", role: "TEACHER",
    teacherProfile: { fullName: "Range Teacher" } });
  const student = await models.User.create({ email: "range-student@example.test", passwordHash: "hash", role: "STUDENT",
    studentProfile: { fullName: "Range Student" } });
  const parent = await models.User.create({ email: "range-parent@example.test", passwordHash: "hash", role: "PARENT",
    parentProfile: { fullName: "Range Parent" } });
  const category = await models.Category.create({ name: "Range Category", slug: "range-category", createdBy: admin._id });
  const subject = await models.Subject.create({ name: "Range Subject", slug: "range-subject", categoryId: category._id,
    categoryName: category.name, createdBy: admin._id });
  const course = await models.Course.create({ title: "Range Course", slug: "range-course", categoryId: category._id,
    categoryName: category.name, subjectId: subject._id, subjectName: subject.name, status: "ACTIVE", createdBy: admin._id });
  const cls = await models.Class.create({ courseId: course._id, courseTitle: course.title, teacherId: teacher._id,
    teacherName: teacher.teacherProfile.fullName, categoryId: category._id, subjectId: subject._id,
    className: "Range Class", classType: "FREE", price: 0, capacity: 10, status: "COMPLETED" });
  await models.Enrollment.create({ classId: cls._id, courseId: course._id, teacherId: teacher._id,
    studentId: student._id, enrollmentStatus: "COMPLETED", paymentSource: "FREE", tuitionAmount: 0,
    enrolledAt: new Date(Date.now() - 10 * 86_400_000) });
  await models.FamilyLink.create({ parentId: parent._id, studentId: student._id, inviteId: new mongoose.Types.ObjectId(), status: "LINKED" });

  const now = Date.now();
  const completed = await models.Session.create({ classId: cls._id, className: cls.className, teacherId: teacher._id,
    title: "Completed session", startDatetime: new Date(now - 3 * 86_400_000), endDatetime: new Date(now - 3 * 86_400_000 + 3_600_000),
    status: "COMPLETED" });
  await models.Session.create({ classId: cls._id, className: cls.className, teacherId: teacher._id,
    title: "Later session", startDatetime: new Date(now + 3 * 86_400_000), endDatetime: new Date(now + 3 * 86_400_000 + 3_600_000),
    status: "SCHEDULED" });

  const from = new Date(now - 7 * 86_400_000).toISOString();
  const to = new Date(now - 86_400_000).toISOString();
  const response = await request(app).get(`/api/parent/children/${student.id}/schedule?page=1&pageSize=100&from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}`)
    .set(auth(parent)).expect(200);

  expect(response.body.data.items).toHaveLength(1);
  expect(response.body.data.items[0]).toMatchObject({ _id: completed.id, title: "Completed session", status: "COMPLETED" });
});
