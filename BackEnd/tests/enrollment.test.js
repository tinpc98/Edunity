const request = require("supertest");
const app = require("../src/app");
const mongoose = require("mongoose");
const Class = require("../src/models/Class");
const Enrollment = require("../src/models/Enrollment");
const User = require("../src/models/User");
const Course = require("../src/models/Course");
const Category = require("../src/models/Category");
const Subject = require("../src/models/Subject");
const { connectDB, disconnectDB, clearDB, syncIndexes } = require("./helpers/db");

beforeAll(async () => {
  await connectDB();
  await syncIndexes();
});

afterAll(async () => {
  await disconnectDB();
});

beforeEach(async () => {
  await clearDB();
});

describe("Enrollment API on Real DB", () => {
  let student1, student2, teacher, category, subject, course;

  beforeEach(async () => {
    const admin = await User.create({ email: "admin@test.com", passwordHash: "hashed", role: "ADMIN" });
    student1 = await User.create({ email: "s1@test.com", passwordHash: "hashed", role: "STUDENT" });
    student2 = await User.create({ email: "s2@test.com", passwordHash: "hashed", role: "STUDENT" });
    teacher = await User.create({ email: "t1@test.com", passwordHash: "hashed", role: "TEACHER" });

    category = await Category.create({ name: "Cat1", slug: "cat-1", createdBy: admin._id });
    subject = await Subject.create({
      name: "Sub1",
      slug: "sub-1",
      categoryId: category._id,
      categoryName: category.name,
      createdBy: admin._id
    });
    course = await Course.create({
      title: "Course 1",
      slug: "course-1",
      categoryId: category._id,
      categoryName: category.name,
      subjectId: subject._id,
      subjectName: subject.name,
      createdBy: admin._id
    });
  });

  const createClass = async (type, price, status, capacity) => {
    return await Class.create({
      courseId: course._id,
      courseTitle: course.title,
      teacherId: teacher._id,
      teacherName: "Teacher One",
      categoryId: category._id,
      subjectId: subject._id,
      className: `Class ${type}`,
      classType: type,
      price: price,
      capacity: capacity,
      status: status
    });
  };

  describe("POST /api/classes/:classId/enrollments", () => {
    it("should successfully enroll in a FREE class (CONFIRMED)", async () => {
      const cls = await createClass("FREE", 0, "OPEN", 10);

      const res = await request(app)
        .post(`/api/classes/${cls._id}/enrollments`)
        .set("x-user-id", student1._id.toString());

      expect(res.statusCode).toBe(201);
      expect(res.body.success).toBe(true);
      expect(res.body.data.enrollmentStatus).toBe("CONFIRMED");
      expect(res.body.data.paymentSource).toBe("FREE");

      const updatedCls = await Class.findById(cls._id);
      expect(updatedCls.enrolledCount).toBe(1);
    });

    it("should successfully enroll in a PAID class (PENDING_PAYMENT)", async () => {
      const cls = await createClass("PAID", 100, "OPEN", 10);

      const res = await request(app)
        .post(`/api/classes/${cls._id}/enrollments`)
        .set("x-user-id", student1._id.toString());

      expect(res.statusCode).toBe(201);
      expect(res.body.success).toBe(true);
      expect(res.body.data.enrollmentStatus).toBe("PENDING_PAYMENT");
      expect(res.body.data.holdExpiresAt).toBeDefined();

      const updatedCls = await Class.findById(cls._id);
      expect(updatedCls.enrolledCount).toBe(1);
    });

    it("should fail if class is not OPEN", async () => {
      const cls = await createClass("PAID", 100, "DRAFT", 10);

      const res = await request(app)
        .post(`/api/classes/${cls._id}/enrollments`)
        .set("x-user-id", student1._id.toString());

      expect(res.statusCode).toBe(400);
      expect(res.body.error).toBe("CLASS_NOT_OPEN");
    });

    it.each([
      ["has not opened", { enrollmentStart: new Date("2100-01-01T00:00:00Z") }],
      ["has closed", { enrollmentEnd: new Date("2000-01-01T00:00:00Z") }],
    ])("rejects a direct request when registration %s", async (_, window) => {
      const cls = await createClass("PAID", 100, "OPEN", 10);
      await Class.updateOne({ _id: cls._id }, { $set: window });
      const res = await request(app).post(`/api/classes/${cls._id}/enrollments`)
        .set("x-user-id", student1._id.toString());
      expect(res.statusCode).toBe(400);
      expect(res.body.error).toBe("ENROLLMENT_CLOSED");
      expect(await Enrollment.countDocuments({ classId: cls._id })).toBe(0);
      expect((await Class.findById(cls._id)).enrolledCount).toBe(0);
    });

    it("should fail if role is not STUDENT", async () => {
      const cls = await createClass("PAID", 100, "OPEN", 10);

      const res = await request(app)
        .post(`/api/classes/${cls._id}/enrollments`)
        .set("x-user-id", teacher._id.toString()); // Teacher trying to enroll

      expect(res.statusCode).toBe(403);
      expect(res.body.error).toBe("FORBIDDEN");
    });

    it("should handle race conditions: capacity 1, 5 requests -> 1 success, 4 full", async () => {
      const cls = await createClass("PAID", 100, "OPEN", 1);
      
      const students = await User.insertMany([
        { email: "s3@test.com", passwordHash: "hashed", role: "STUDENT" },
        { email: "s4@test.com", passwordHash: "hashed", role: "STUDENT" },
        { email: "s5@test.com", passwordHash: "hashed", role: "STUDENT" },
      ]);
      const allStudents = [student1, student2, ...students];

      const promises = allStudents.map(st => 
        request(app)
          .post(`/api/classes/${cls._id}/enrollments`)
          .set("x-user-id", st._id.toString())
      );

      const responses = await Promise.all(promises);
      const successes = responses.filter(r => r.statusCode === 201);
      const conflicts = responses.filter(r => r.statusCode === 409 && r.body.error === "CLASS_FULL");

      expect(successes.length).toBe(1);
      expect(conflicts.length).toBe(4);

      const updatedCls = await Class.findById(cls._id);
      expect(updatedCls.enrolledCount).toBe(1);
    });

    it("should handle duplicate enrollments idempotently for concurrent pending requests and reject second confirmed enrollment", async () => {
      const cls = await createClass("PAID", 100, "OPEN", 5);

      const promises = [
        request(app).post(`/api/classes/${cls._id}/enrollments`).set("x-user-id", student1._id.toString()),
        request(app).post(`/api/classes/${cls._id}/enrollments`).set("x-user-id", student1._id.toString())
      ];

      const responses = await Promise.all(promises);
      const successes = responses.filter(r => r.statusCode === 201);
      const duplicates = responses.filter(r => r.statusCode === 409 && r.body.error === "DUPLICATE_ENROLLMENT");

      expect(successes.length + duplicates.length).toBe(2);
      expect(successes.length).toBeGreaterThanOrEqual(1);
      expect(await Enrollment.countDocuments({ classId: cls._id, studentId: student1._id })).toBe(1);
      expect((await Class.findById(cls._id)).enrolledCount).toBe(1);

      // Once CONFIRMED, re-registering must strictly return 409 DUPLICATE_ENROLLMENT
      await Enrollment.updateOne({ classId: cls._id, studentId: student1._id }, { $set: { enrollmentStatus: "CONFIRMED", holdExpiresAt: null } });
      const secondTry = await request(app).post(`/api/classes/${cls._id}/enrollments`).set("x-user-id", student1._id.toString());
      expect(secondTry.statusCode).toBe(409);
      expect(secondTry.body.error).toBe("DUPLICATE_ENROLLMENT");
    });

    it("should allow enrollment again if old enrollment is EXPIRED", async () => {
      const cls = await createClass("PAID", 100, "OPEN", 5);
      
      // Force an expired enrollment
      await Enrollment.create({
        studentId: student1._id,
        classId: cls._id,
        courseId: course._id,
        teacherId: teacher._id,
        enrollmentStatus: "EXPIRED",
        paymentSource: "DIRECT_PAYMENT",
        tuitionAmount: mongoose.Types.Decimal128.fromString("100")
      });

      const res = await request(app)
        .post(`/api/classes/${cls._id}/enrollments`)
        .set("x-user-id", student1._id.toString());

      expect(res.statusCode).toBe(201);
    });

    it("should fallback and expire old pending enrollment if hold is past", async () => {
      const cls = await createClass("PAID", 100, "OPEN", 5);
      
      // Old pending enrollment with hold past
      await Enrollment.create({
        studentId: student1._id,
        classId: cls._id,
        courseId: course._id,
        teacherId: teacher._id,
        enrollmentStatus: "PENDING_PAYMENT",
        paymentSource: "DIRECT_PAYMENT",
        tuitionAmount: mongoose.Types.Decimal128.fromString("100"),
        holdExpiresAt: new Date(Date.now() - 1000) // expired 1s ago
      });
      // Increment class manually to match db state
      await Class.updateOne({ _id: cls._id }, { $inc: { enrolledCount: 1 } });

      const res = await request(app)
        .post(`/api/classes/${cls._id}/enrollments`)
        .set("x-user-id", student1._id.toString());

      expect(res.statusCode).toBe(201);
      // Wait, let's verify if enrolledCount is 1 (1 old expired -> 1 new created)
      const updatedCls = await Class.findById(cls._id);
      expect(updatedCls.enrolledCount).toBe(1);
    });
  });

  describe("POST /api/enrollments/:id/cancel", () => {
    it("requires an expiry on newly reserved seats", async () => {
      const cls = await createClass("PAID", 100, "OPEN", 5);
      await expect(Enrollment.create({
        studentId: student1._id,
        classId: cls._id,
        courseId: course._id,
        teacherId: teacher._id,
        paymentSource: "DIRECT_PAYMENT",
      })).rejects.toMatchObject({ errors: { holdExpiresAt: { kind: "required" } } });
      expect(await Enrollment.countDocuments({ classId: cls._id })).toBe(0);
    });

    it("should cancel PENDING_PAYMENT enrollment", async () => {
      const cls = await createClass("PAID", 100, "OPEN", 5);
      await Class.updateOne({ _id: cls._id }, { $inc: { enrolledCount: 1 } });
      const enrollment = await Enrollment.create({
        studentId: student1._id,
        classId: cls._id,
        courseId: course._id,
        teacherId: teacher._id,
        enrollmentStatus: "PENDING_PAYMENT",
        paymentSource: "DIRECT_PAYMENT",
        holdExpiresAt: new Date(Date.now() + 60_000),
        tuitionAmount: mongoose.Types.Decimal128.fromString("100"),
      });

      const res = await request(app)
        .post(`/api/enrollments/${enrollment._id}/cancel`)
        .set("x-user-id", student1._id.toString());

      expect(res.statusCode).toBe(200);
      const updatedCls = await Class.findById(cls._id);
      expect(updatedCls.enrolledCount).toBe(0);
    });

    it("should return 409 if trying to cancel CONFIRMED enrollment", async () => {
      const cls = await createClass("PAID", 100, "OPEN", 5);
      const enrollment = await Enrollment.create({
        studentId: student1._id,
        classId: cls._id,
        courseId: course._id,
        teacherId: teacher._id,
        enrollmentStatus: "CONFIRMED", // not cancellable
        paymentSource: "DIRECT_PAYMENT",
        tuitionAmount: mongoose.Types.Decimal128.fromString("100"),
      });

      const res = await request(app)
        .post(`/api/enrollments/${enrollment._id}/cancel`)
        .set("x-user-id", student1._id.toString());

      expect(res.statusCode).toBe(409);
    });
  });
});
