const { execFile } = require("node:child_process");
const path = require("node:path");
const { promisify } = require("node:util");
const mongoose = require("mongoose");
const request = require("supertest");
const app = require("../src/app");
const {
  Category,
  Class,
  Course,
  Enrollment,
  FamilyInvite,
  FamilyLink,
  Notification,
  Payment,
  RefundCase,
  Scholarship,
  ScholarshipApplication,
  ScholarshipCampaign,
  ScholarshipUsage,
  Session,
  Subject,
  TeacherContract,
  User,
} = require("../src/models");
const { connectDB, disconnectDB, clearDB, syncIndexes } = require("./helpers/db");
const { signAccessToken } = require("../src/utils/jwt");
const { signContract } = require("./helpers/contract");
const { releaseReservation } = require("../src/services/reservationService");
const {
  assertClassCanStart,
  cancelUnderfilledClasses,
  evaluateUnderfilledV4Classes,
} = require("../src/services/classEnrollmentService");
const scholarshipPaymentService = require("../src/services/scholarshipPaymentService");
const paymentService = require("../src/services/paymentService");
const payos = require("../src/services/payosService");
const { runV4MigrationPreflight } = require("../scripts/v4EnrollmentPreflight");

const as = (user) => ({ Authorization: `Bearer ${signAccessToken(user)}` });
const toDec = (n) => mongoose.Types.Decimal128.fromString(String(n));

const DAY = 24 * 60 * 60 * 1000;
const HOUR = 60 * 60 * 1000;

const futureDayIso = (daysFromNow) => {
  const d = new Date(Date.now() + daysFromNow * DAY);
  d.setUTCHours(0, 0, 0, 0);
  return d.toISOString();
};

describe("Edunity V4 Enrollment & Capacity Policy (Prompt 02)", () => {
  let admin;
  let teacher;
  let student;
  let category;
  let subject;
  let course;

  const setFlags = ({ policy = "true", autoCancel = "true" } = {}) => {
    process.env.V4_ENROLLMENT_POLICY_ENABLED = policy;
    process.env.V4_AUTO_CANCEL_48H_ENABLED = autoCancel;
    process.env.ENABLE_PAYMENT_SANDBOX = "true";
    process.env.REAL_LOCAL_RUNTIME = "false";
    process.env.PAYOS_ENABLED = "false";
    process.env.PAYOS_TUITION_ENABLED = "false";
  };

  const restoreDefaultFlags = () => {
    delete process.env.V4_ENROLLMENT_POLICY_ENABLED;
    delete process.env.V4_AUTO_CANCEL_48H_ENABLED;
  };

  const seedBaseCatalog = async () => {
    admin = await User.create({
      email: "v4-admin@test.com",
      passwordHash: "hash",
      role: "ADMIN",
      status: "ACTIVE",
    });
    teacher = await User.create({
      email: "v4-teacher@test.com",
      passwordHash: "hash",
      role: "TEACHER",
      status: "ACTIVE",
      teacherProfile: {
        fullName: "Nguyễn Minh Tuấn",
        verificationStatus: "VERIFIED",
        verifiedUntil: new Date(Date.now() + 365 * DAY),
        teachingProfile: {
          degree: "BACHELOR",
          yearsOfExperience: 3,
          subjects: ["Toán học"],
          gradeLevels: ["GRADE_10"],
        },
      },
    });
    await signContract(teacher._id, admin._id);
    student = await User.create({
      email: "v4-student@test.com",
      passwordHash: "hash",
      role: "STUDENT",
      status: "ACTIVE",
      studentProfile: { fullName: "Lê Minh An", dateOfBirth: new Date("2000-01-01") },
    });
    category = await Category.create({
      name: "Trung học phổ thông",
      slug: "thpt-v4-test",
      status: "ACTIVE",
      createdBy: admin._id,
    });
    subject = await Subject.create({
      name: "Toán học",
      slug: "toan-hoc-v4-test",
      categoryId: category._id,
      categoryName: category.name,
      status: "ACTIVE",
      createdBy: admin._id,
    });
    course = await Course.create({
      title: "Đại số 10 Nâng cao V4",
      slug: "dai-so-10-v4-test",
      categoryId: category._id,
      categoryName: category.name,
      subjectId: subject._id,
      subjectName: subject.name,
      gradeLevel: "GRADE_10",
      level: "INTERMEDIATE",
      status: "ACTIVE",
      createdBy: admin._id,
    });
  };

  const makeScheduleBody = (daysOffset = 10, startTime = "19:00", endTime = "21:00") => {
    const start = new Date(Date.now() + daysOffset * DAY);
    start.setUTCHours(0, 0, 0, 0);
    const end = new Date(start.getTime() + 14 * DAY);
    const dayOfWeek = start.getUTCDay();
    return {
      enrollmentStart: new Date(Date.now() + DAY).toISOString(),
      startDate: start.toISOString(),
      endDate: end.toISOString(),
      schedule: [{ dayOfWeek, startTime, endTime }],
    };
  };

  const baseClassPayload = (overrides = {}) => ({
    courseId: course._id.toString(),
    className: "Lớp Toán 10 V4",
    description: "Lớp thử nghiệm chính sách V4",
    classType: "PAID",
    price: 500000,
    capacity: 15,
    ...makeScheduleBody(10),
    ...overrides,
  });

  const insertLegacyClass = async (fields) => {
    const legacy = new Class(fields);
    await Class.collection.insertOne(legacy.toObject());
    return Class.findById(legacy._id);
  };

  const createOpenV4Class = async (overrides = {}) => {
    const firstStart = new Date(Date.now() + 3 * DAY);
    const cutoff = new Date(firstStart.getTime() - 24 * HOUR);
    const cls = await Class.create({
      courseId: course._id,
      courseTitle: course.title,
      teacherId: teacher._id,
      teacherName: teacher.teacherProfile.fullName,
      categoryId: category._id,
      subjectId: subject._id,
      gradeLevel: "GRADE_10",
      className: overrides.className || "Lớp Mở V4",
      description: "Mô tả lớp mở",
      classType: overrides.classType || "PAID",
      price: overrides.classType === "FREE" ? toDec(0) : toDec(overrides.price ?? 400000),
      capacity: overrides.capacity ?? 20,
      minimumEnrollment: overrides.minimumEnrollment ?? 5,
      enrollmentPolicyVersion: overrides.enrollmentPolicyVersion || "V4",
      enrollmentStart: overrides.enrollmentStart || new Date(Date.now() - DAY),
      enrollmentEnd: overrides.enrollmentEnd || cutoff,
      startDate: overrides.startDate || firstStart,
      endDate: overrides.endDate || new Date(firstStart.getTime() + 14 * DAY),
      status: overrides.status || "OPEN",
      enrolledCount: overrides.enrolledCount ?? 0,
      isDemo: overrides.isDemo || false,
      schedule: [{ dayOfWeek: firstStart.getUTCDay(), startTime: "19:00", endTime: "21:00" }],
      approvedEnrollmentPolicy: {
        cutoffHours: 24,
        reminderHours: [48, 36],
        maxReschedules: 1,
        responseHours: 48,
        approvedAt: new Date(),
        minimumEnrollment: overrides.minimumEnrollment ?? 5,
        capacity: overrides.capacity ?? 20,
        originalFirstSessionAt: firstStart,
        policyVersion: overrides.enrollmentPolicyVersion || "V4",
      },
    });
    const sessionDoc = await Session.create({
      classId: cls._id,
      className: cls.className,
      teacherId: teacher._id,
      title: "Buổi 1",
      startDatetime: firstStart,
      endDatetime: new Date(firstStart.getTime() + 2 * HOUR),
      status: "SCHEDULED",
    });
    return { cls, firstSession: sessionDoc };
  };

  beforeAll(async () => {
    await connectDB();
    await syncIndexes();
  });

  beforeEach(async () => {
    await clearDB();
    await seedBaseCatalog();
    setFlags({ policy: "true", autoCancel: "true" });
  });

  afterEach(() => {
    jest.restoreAllMocks();
    restoreDefaultFlags();
  });

  afterAll(async () => {
    restoreDefaultFlags();
    await disconnectDB();
  });

  // ---------------------------------------------------------------------------
  // 1-5 & TC-ENROLL-01: Capacity bounds, min=5 lock, FREE->PAID switch, spoofing
  // ---------------------------------------------------------------------------
  test("1 & 2 & TC-ENROLL-01: PAID capacity 4/21 rejected vs 5/20 accepted; FREE 4/36 rejected vs 5/35 accepted", async () => {
    for (const badPaid of [4, 21]) {
      const res = await request(app)
        .post("/api/teacher/classes")
        .set(as(teacher))
        .send(baseClassPayload({ classType: "PAID", capacity: badPaid }));
      expect(res.statusCode).toBe(400);
      expect(res.body.error).toBe("V4_CAPACITY_OUT_OF_RANGE");
    }

    for (const goodPaid of [5, 20]) {
      const res = await request(app)
        .post("/api/teacher/classes")
        .set(as(teacher))
        .send(baseClassPayload({ className: `PAID-${goodPaid}`, classType: "PAID", capacity: goodPaid }));
      expect(res.statusCode).toBe(201);
      expect(res.body.data.capacity).toBe(goodPaid);
      expect(res.body.data.minimumEnrollment).toBe(5);
      expect(res.body.data.enrollmentPolicyVersion).toBe("V4");
    }

    for (const badFree of [4, 36]) {
      const res = await request(app)
        .post("/api/teacher/classes")
        .set(as(teacher))
        .send(baseClassPayload({ classType: "FREE", price: 0, capacity: badFree }));
      expect(res.statusCode).toBe(400);
      expect(res.body.error).toBe("V4_CAPACITY_OUT_OF_RANGE");
    }

    for (const goodFree of [5, 35]) {
      const res = await request(app)
        .post("/api/teacher/classes")
        .set(as(teacher))
        .send(baseClassPayload({ className: `FREE-${goodFree}`, classType: "FREE", price: 0, capacity: goodFree }));
      expect(res.statusCode).toBe(201);
      expect(res.body.data.capacity).toBe(goodFree);
      expect(res.body.data.minimumEnrollment).toBe(5);
      expect(res.body.data.enrollmentPolicyVersion).toBe("V4");
    }
  });

  test("3 & 4 & 5: Switching FREE(30)->PAID rejected; min=1/3 rejected; isDemo & enrollmentPolicyVersion spoofing rejected", async () => {
    const created = await request(app)
      .post("/api/teacher/classes")
      .set(as(teacher))
      .send(baseClassPayload({ classType: "FREE", price: 0, capacity: 30 }));
    expect(created.statusCode).toBe(201);
    const id = created.body.data._id || created.body.data.id;

    // Switching FREE -> PAID while capacity=30 > 20 must fail cleanly without mutating DB
    const switchRes = await request(app)
      .patch(`/api/teacher/classes/${id}`)
      .set(as(teacher))
      .send({ classType: "PAID", price: 300000 });
    expect(switchRes.statusCode).toBe(400);
    expect(switchRes.body.error).toBe("V4_CAPACITY_OUT_OF_RANGE");
    expect((await Class.findById(id).lean()).classType).toBe("FREE");

    // Lowering capacity to 20 allows switch to PAID
    const okSwitch = await request(app)
      .patch(`/api/teacher/classes/${id}`)
      .set(as(teacher))
      .send({ classType: "PAID", price: 300000, capacity: 20 });
    expect(okSwitch.statusCode).toBe(200);
    expect(okSwitch.body.data.classType).toBe("PAID");

    // Trying to overwrite minimumEnrollment to 1 or 3 via POST or PATCH must fail
    for (const badMin of [1, 3]) {
      const postMin = await request(app)
        .post("/api/teacher/classes")
        .set(as(teacher))
        .send(baseClassPayload({ minimumEnrollment: badMin }));
      expect(postMin.statusCode).toBe(400);
      expect(postMin.body.error).toBe("V4_MINIMUM_LOCKED");

      const patchMin = await request(app)
        .patch(`/api/teacher/classes/${id}`)
        .set(as(teacher))
        .send({ minimumEnrollment: badMin });
      expect(patchMin.statusCode).toBe(400);
      expect(patchMin.body.error).toBe("V4_MINIMUM_LOCKED");
    }

    // Spoofing isDemo or enrollmentPolicyVersion blocked on both POST and PATCH
    for (const spoof of [{ isDemo: true }, { enrollmentPolicyVersion: "V3" }]) {
      const postSpoof = await request(app)
        .post("/api/teacher/classes")
        .set(as(teacher))
        .send(baseClassPayload(spoof));
      expect(postSpoof.statusCode).toBe(403);

      const patchSpoof = await request(app)
        .patch(`/api/teacher/classes/${id}`)
        .set(as(teacher))
        .send(spoof);
      expect(patchSpoof.statusCode).toBe(403);
    }
  });

  // ---------------------------------------------------------------------------
  // 6, 7, 8 & TC-ENROLL-06: Versioning V3 -> V4, DRAFT/NEED_CHANGES upgrade, Demo
  // ---------------------------------------------------------------------------
  test("6 & 7 & TC-ENROLL-06: Legacy V3 DRAFT/NEED_CHANGES require upgrade on submit; V3 PENDING/OPEN stay protected", async () => {
    // 1. Create V3 drafts + pending + open class while V4 flag is OFF
    setFlags({ policy: "false", autoCancel: "false" });
    const draftRes = await request(app)
      .post("/api/teacher/classes")
      .set(as(teacher))
      .send(baseClassPayload({ className: "Draft V3", capacity: 30 }));
    expect(draftRes.statusCode).toBe(201);
    const draftId = draftRes.body.data._id || draftRes.body.data.id;
    expect(draftRes.body.data.minimumEnrollment).toBe(5);
    await Class.collection.updateOne({ _id: new mongoose.Types.ObjectId(draftId) }, { $set: { minimumEnrollment: 3 } });

    const pendingDraftRes = await request(app)
      .post("/api/teacher/classes")
      .set(as(teacher))
      .send(
        baseClassPayload({
          className: "Submitted Before V4",
          capacity: 30,
          ...makeScheduleBody(11, "14:00", "16:00"),
        })
      );
    expect(pendingDraftRes.statusCode).toBe(201);
    const preSubmittedId = pendingDraftRes.body.data._id || pendingDraftRes.body.data.id;
    const preSubRes = await request(app).post(`/api/teacher/classes/${preSubmittedId}/submit`).set(as(teacher));
    if (preSubRes.statusCode !== 200) {
      throw new Error(`Submit failed (${preSubRes.statusCode}): ${JSON.stringify(preSubRes.body)}`);
    }
    await Class.collection.updateOne({ _id: new mongoose.Types.ObjectId(preSubmittedId) }, { $set: { minimumEnrollment: 3 } });

    // Also a NEED_CHANGES legacy draft
    const needChanges = await insertLegacyClass({
      courseId: course._id,
      courseTitle: course.title,
      teacherId: teacher._id,
      teacherName: teacher.teacherProfile.fullName,
      categoryId: category._id,
      subjectId: subject._id,
      gradeLevel: "GRADE_10",
      level: "INTERMEDIATE",
      className: "NeedChanges V3",
      description: "Cần sửa",
      classType: "PAID",
      price: toDec(350000),
      capacity: 25,
      minimumEnrollment: 3,
      enrollmentPolicyVersion: "V3",
      enrollmentStart: new Date(Date.now() + DAY),
      startDate: new Date(futureDayIso(12)),
      endDate: new Date(futureDayIso(24)),
      schedule: makeScheduleBody(12).schedule,
      status: "NEED_CHANGES",
    });
    const ncStart = new Date(Date.now() + 12 * DAY);
    await Session.create({
      classId: needChanges._id,
      className: needChanges.className,
      teacherId: teacher._id,
      title: "Buổi 1",
      startDatetime: ncStart,
      endDatetime: new Date(ncStart.getTime() + 2 * HOUR),
      status: "SCHEDULED",
    });

    // Existing OPEN V3 class with only 3 confirmed students past cutoff (kept safe!)
    const oldOpen = await insertLegacyClass({
      courseId: course._id,
      courseTitle: course.title,
      teacherId: teacher._id,
      teacherName: teacher.teacherProfile.fullName,
      categoryId: category._id,
      subjectId: subject._id,
      gradeLevel: "GRADE_10",
      className: "V3 Đang Mở",
      classType: "PAID",
      price: toDec(400000),
      capacity: 30,
      minimumEnrollment: 3,
      enrollmentPolicyVersion: "V3",
      enrollmentStart: new Date(Date.now() - 5 * DAY),
      enrollmentEnd: new Date(Date.now() - HOUR),
      startDate: new Date(Date.now() + 23 * HOUR),
      endDate: new Date(Date.now() + 10 * DAY),
      status: "OPEN",
      enrolledCount: 3,
    });

    // 2. Enable V4 policy
    setFlags({ policy: "true", autoCancel: "false" });

    // Draft is NOT silently rewritten on GET
    const getDraft = await request(app).get(`/api/teacher/classes/${draftId}`).set(as(teacher));
    expect(getDraft.statusCode).toBe(200);
    expect(getDraft.body.data.minimumEnrollment).toBe(3);
    expect(getDraft.body.data.capacity).toBe(30);

    // Readiness fails CLASS_ENROLLMENT_POLICY and blocks submit
    const draftSubmit = await request(app).post(`/api/teacher/classes/${draftId}/submit`).set(as(teacher));
    expect(draftSubmit.statusCode).toBe(400);
    const ncSubmit = await request(app).post(`/api/teacher/classes/${needChanges._id}/submit`).set(as(teacher));
    expect(ncSubmit.statusCode).toBe(400);

    // Updating draft & NEED_CHANGES to V4 constraints allows submit and upgrades policyVersion -> V4
    const fixDraft = await request(app)
      .patch(`/api/teacher/classes/${draftId}`)
      .set(as(teacher))
      .send({ capacity: 18, minimumEnrollment: 5 });
    expect(fixDraft.statusCode).toBe(200);
    const okDraftSubmit = await request(app).post(`/api/teacher/classes/${draftId}/submit`).set(as(teacher));
    expect(okDraftSubmit.statusCode).toBe(200);
    expect(okDraftSubmit.body.data.enrollmentPolicyVersion).toBe("V4");
    expect(okDraftSubmit.body.data.minimumEnrollment).toBe(5);

    // Previously submitted V3 PENDING_APPROVAL class is STILL approvable by Admin without being blocked by V4
    const adminApproveV3 = await request(app).post(`/api/admin/classes/${preSubmittedId}/approve`).set(as(admin)).send({});
    expect(adminApproveV3.statusCode).toBe(200);
    expect(adminApproveV3.body.data.enrollmentPolicyVersion).toBe("V3");
    expect(adminApproveV3.body.data.minimumEnrollment).toBe(3);
    expect(adminApproveV3.body.data.capacity).toBe(30);

    // Previously OPEN V3 class with min=3 is untouched & NOT auto-cancelled for < 5
    const s1 = await User.insertMany([
      { email: "v3-1@test.com", passwordHash: "h", role: "STUDENT", status: "ACTIVE" },
      { email: "v3-2@test.com", passwordHash: "h", role: "STUDENT", status: "ACTIVE" },
      { email: "v3-3@test.com", passwordHash: "h", role: "STUDENT", status: "ACTIVE" },
    ]);
    await Enrollment.insertMany(
      s1.map((u) => ({
        classId: oldOpen._id,
        courseId: course._id,
        teacherId: teacher._id,
        studentId: u._id,
        enrollmentStatus: "CONFIRMED",
        paymentSource: "DIRECT_PAYMENT",
        tuitionAmount: toDec(400000),
      }))
    );
    await Session.create({
      classId: oldOpen._id,
      className: oldOpen.className,
      teacherId: teacher._id,
      title: "Buổi 1",
      startDatetime: oldOpen.startDate,
      endDatetime: new Date(oldOpen.startDate.getTime() + HOUR),
      status: "SCHEDULED",
    });
    const cancelledV3 = await cancelUnderfilledClasses(new Date());
    expect(cancelledV3).toEqual([]);
    expect((await Class.findById(oldOpen._id).lean()).status).toBe("OPEN");
  });

  test("8 & 21: Demo class exempt from V4 bounds; turning V4 flag off does not erase saved V4 policy", async () => {
    const demoClass = await Class.create({
      courseId: course._id,
      courseTitle: course.title,
      teacherId: teacher._id,
      teacherName: teacher.teacherProfile.fullName,
      categoryId: category._id,
      subjectId: subject._id,
      className: "Lớp Demo Hệ Thống",
      classType: "FREE",
      price: toDec(0),
      capacity: 100,
      minimumEnrollment: null,
      isDemo: true,
      status: "OPEN",
      enrollmentEnd: new Date(Date.now() - HOUR),
    });
    expect(demoClass.isDemo).toBe(true);
    expect(demoClass.capacity).toBe(100);
    expect(await cancelUnderfilledClasses(new Date())).toEqual([]);
    expect((await Class.findById(demoClass._id).lean()).status).toBe("OPEN");

    // Create V4 class when flag ON, then toggle flag OFF -> V4 policy preserved
    const v4Res = await request(app)
      .post("/api/teacher/classes")
      .set(as(teacher))
      .send(baseClassPayload({ className: "V4 Preserved", capacity: 12 }));
    expect(v4Res.statusCode).toBe(201);
    const v4Id = v4Res.body.data._id || v4Res.body.data.id;

    setFlags({ policy: "false", autoCancel: "false" });
    // Previously saved V4 class still enforces V4 bounds when edited
    const badPatchAfterFlagOff = await request(app)
      .patch(`/api/teacher/classes/${v4Id}`)
      .set(as(teacher))
      .send({ capacity: 25, minimumEnrollment: 3 });
    expect(badPatchAfterFlagOff.statusCode).toBe(400);
    expect((await Class.findById(v4Id).lean()).enrollmentPolicyVersion).toBe("V4");
    expect((await Class.findById(v4Id).lean()).minimumEnrollment).toBe(5);

    // Brand new class created with flag OFF uses V3
    const v3New = await request(app)
      .post("/api/teacher/classes")
      .set(as(teacher))
      .send(baseClassPayload({ className: "New V3 When Off", capacity: 28 }));
    expect(v3New.statusCode).toBe(201);
    expect(v3New.body.data.enrollmentPolicyVersion).toBe("V3");
    expect(v3New.body.data.minimumEnrollment).toBe(5);
  });

  // ---------------------------------------------------------------------------
  // 9, 10, 11 & TC-ENROLL-02: Confirmed vs Pending Hold Breakdown & Expiry
  // ---------------------------------------------------------------------------
  test("9 & 10 & 11 & TC-ENROLL-02: 4 CONFIRMED + 2 PENDING_PAYMENT != 5; hold expiration releases capacity; 5 CONFIRMED unlocks readiness", async () => {
    const { cls } = await createOpenV4Class({ capacity: 20 });
    const students = await User.insertMany(
      Array.from({ length: 7 }, (_, i) => ({
        email: `seat-s-${i}@test.com`,
        passwordHash: "h",
        role: "STUDENT",
        status: "ACTIVE",
        studentProfile: { fullName: `Học viên ${i}`, dateOfBirth: new Date("2000-01-01") },
      }))
    );

    // 4 CONFIRMED
    for (let i = 0; i < 4; i += 1) {
      await Enrollment.create({
        classId: cls._id,
        courseId: course._id,
        teacherId: teacher._id,
        studentId: students[i]._id,
        enrollmentStatus: "CONFIRMED",
        paymentSource: "DIRECT_PAYMENT",
        tuitionAmount: cls.price,
      });
    }
    await Class.updateOne({ _id: cls._id }, { $set: { enrolledCount: 4 } });

    // 2 PENDING_PAYMENT via API
    const holdRes1 = await request(app).post(`/api/classes/${cls._id}/enrollments`).set(as(students[4]));
    const holdRes2 = await request(app).post(`/api/classes/${cls._id}/enrollments`).set(as(students[5]));
    expect(holdRes1.statusCode).toBe(201);
    expect(holdRes2.statusCode).toBe(201);

    const holdDurationMs = Date.parse(holdRes1.body.data.holdExpiresAt) - Date.parse(holdRes1.body.data.enrolledAt);
    expect(holdDurationMs).toBe(10 * 60 * 1000);

    // Check Availability API (Student view) & Teacher Detail API
    const availRes = await request(app).get(`/api/classes/${cls._id}/availability`);
    expect(availRes.statusCode).toBe(200);
    expect(availRes.body.data).toMatchObject({
      capacity: 20,
      confirmedCount: 4,
      reservedCount: 2,
      occupiedCount: 6,
      availableCount: 14,
      minimumEnrollment: 5,
      missingToMinimum: 1,
      isReadyToStart: false,
      enrollmentState: "UNDERFILLED",
    });

    const teacherDetail = await request(app).get(`/api/teacher/classes/${cls._id}`).set(as(teacher));
    expect(teacherDetail.statusCode).toBe(200);
    expect(teacherDetail.body.data.enrollmentPolicy).toMatchObject({
      confirmedCount: 4,
      reservedCount: 2,
      occupiedCount: 6,
      availableCount: 14,
      missingCount: 1,
      isReadyToStart: false,
      canContinue: false,
    });

    // Expire hold #2 then release as EXPIRED -> frees seat
    await Enrollment.updateOne({ _id: holdRes2.body.data._id }, { $set: { holdExpiresAt: new Date(Date.now() - 1000) } });
    await releaseReservation(holdRes2.body.data._id, "EXPIRED");
    const afterRelease = await request(app).get(`/api/classes/${cls._id}/availability`);
    expect(afterRelease.body.data).toMatchObject({
      confirmedCount: 4,
      reservedCount: 1,
      occupiedCount: 5,
      availableCount: 15,
      isReadyToStart: false,
    });

    // Confirm 5th student -> reaches READY_TO_START
    await Enrollment.create({
      classId: cls._id,
      courseId: course._id,
      teacherId: teacher._id,
      studentId: students[6]._id,
      enrollmentStatus: "CONFIRMED",
      paymentSource: "FREE",
      tuitionAmount: toDec(0),
    });
    await Class.updateOne({ _id: cls._id }, { $inc: { enrolledCount: 1 } });

    const readyAvail = await request(app).get(`/api/classes/${cls._id}/availability`);
    expect(readyAvail.body.data).toMatchObject({
      confirmedCount: 5,
      reservedCount: 1,
      occupiedCount: 6,
      availableCount: 14,
      missingToMinimum: 0,
      isReadyToStart: true,
      enrollmentState: "READY_TO_START",
    });
  });

  // ---------------------------------------------------------------------------
  // 12 & 13 & TC-ENROLL-04: Concurrency 10 students -> 2 seats + duplicate guard
  // ---------------------------------------------------------------------------
  test("12 & 13 & TC-ENROLL-04: 10 concurrent students compete for last 2 seats -> exact 2 succeed, 8 CLASS_FULL; CONFIRMED duplicate blocked", async () => {
    const { cls } = await createOpenV4Class({ capacity: 7, classType: "PAID" });
    const seedConfirmed = await User.insertMany(
      Array.from({ length: 5 }, (_, i) => ({
        email: `race-base-${i}@test.com`,
        passwordHash: "h",
        role: "STUDENT",
        status: "ACTIVE",
      }))
    );
    await Enrollment.insertMany(
      seedConfirmed.map((u) => ({
        classId: cls._id,
        courseId: course._id,
        teacherId: teacher._id,
        studentId: u._id,
        enrollmentStatus: "CONFIRMED",
        paymentSource: "DIRECT_PAYMENT",
        tuitionAmount: cls.price,
      }))
    );
    await Class.updateOne({ _id: cls._id }, { $set: { enrolledCount: 5 } });

    const racers = await User.insertMany(
      Array.from({ length: 10 }, (_, i) => ({
        email: `racer-${i}@test.com`,
        passwordHash: "h",
        role: "STUDENT",
        status: "ACTIVE",
        studentProfile: { fullName: `Học viên ${i}`, dateOfBirth: new Date("2000-01-01") },
      }))
    );

    const results = await Promise.all(
      racers.map((u) => request(app).post(`/api/classes/${cls._id}/enrollments`).set(as(u)))
    );
    const created = results.filter((r) => r.statusCode === 201);
    const fullRejected = results.filter((r) => r.statusCode === 409 && r.body.error === "CLASS_FULL");

    expect(created).toHaveLength(2);
    expect(fullRejected).toHaveLength(8);
    expect((await Class.findById(cls._id).lean()).enrolledCount).toBe(7);

    // Duplicate enrollment on already CONFIRMED account is rejected 409
    const dupRes = await request(app).post(`/api/classes/${cls._id}/enrollments`).set(as(seedConfirmed[0]));
    expect(dupRes.statusCode).toBe(409);
    expect(dupRes.body.error).toBe("DUPLICATE_ENROLLMENT");
    expect((await Class.findById(cls._id).lean()).enrolledCount).toBe(7);
  });

  // ---------------------------------------------------------------------------
  // 14, 15, 16 & TC-ENROLL-03: Scholarship 100%, Mixed, Parent Checkout
  // ---------------------------------------------------------------------------
  test("14 & 15 & 16 & TC-ENROLL-03: 100% scholarship, mixed scholarship+cash, and parent payment all confirm and increment confirmedCount", async () => {
    const { cls } = await createOpenV4Class({ capacity: 10, price: 400000 });
    const [fullStu, mixStu, childStu, parentUser] = await User.create([
      { email: "sch-full@test.com", passwordHash: "h", role: "STUDENT", status: "ACTIVE",
        studentProfile: { fullName: "Học viên A", dateOfBirth: new Date("2000-01-01") } },
      { email: "sch-mix@test.com", passwordHash: "h", role: "STUDENT", status: "ACTIVE",
        studentProfile: { fullName: "Học viên B", dateOfBirth: new Date("2000-01-01") } },
      { email: "child-pay@test.com", passwordHash: "h", role: "STUDENT", status: "ACTIVE",
        studentProfile: { fullName: "Học viên C", dateOfBirth: new Date(Date.UTC(new Date().getUTCFullYear() - 12, 0, 1)) } },
      { email: "parent-pay@test.com", passwordHash: "h", role: "PARENT", status: "ACTIVE", parentProfile: { fullName: "Phụ huynh A" } },
    ]);

    const campaign = await ScholarshipCampaign.create({
      createdBy: admin._id,
      title: "Quỹ Khuyến học V4",
      targetBudget: toDec(5000000),
      fundedAmount: toDec(5000000),
      expectedSlots: 10,
      awardAmountPerStudent: toDec(400000),
      status: "OPEN_FOR_FUNDING",
      scope: { courseIds: [course._id] },
    });
    const [app1, app2, childApplication] = await ScholarshipApplication.create([
      { campaignId: campaign._id, studentId: fullStu._id, status: "APPROVED", submittedAt: new Date() },
      { campaignId: campaign._id, studentId: mixStu._id, status: "APPROVED", submittedAt: new Date() },
      { campaignId: campaign._id, studentId: childStu._id, status: "APPROVED", submittedAt: new Date() },
    ]);
    const schFull = await Scholarship.create({
      campaignId: campaign._id,
      applicationId: app1._id,
      studentId: fullStu._id,
      allocatedAmount: toDec(400000),
      remainingAmount: toDec(400000),
      status: "ACTIVE",
    });
    const schMix = await Scholarship.create({
      campaignId: campaign._id,
      applicationId: app2._id,
      studentId: mixStu._id,
      allocatedAmount: toDec(250000),
      remainingAmount: toDec(250000),
      status: "ACTIVE",
    });

    // 14. Student 1: reserve & pay 100% scholarship
    const e1 = await request(app).post(`/api/classes/${cls._id}/enrollments`).set(as(fullStu)).expect(201);
    const s1Pay = await scholarshipPaymentService.payWithScholarship(fullStu._id, e1.body.data._id, schFull._id);
    expect(Number(s1Pay.remainingDue.toString())).toBe(0);
    expect(s1Pay.enrollmentStatus).toBe("CONFIRMED");
    expect(s1Pay.paymentSource).toBe("SCHOLARSHIP");

    // 15. Student 2: mixed scholarship (250k) + remaining 150k cash
    const e2 = await request(app).post(`/api/classes/${cls._id}/enrollments`).set(as(mixStu)).expect(201);
    const s2Mix = await scholarshipPaymentService.payWithScholarship(mixStu._id, e2.body.data._id, schMix._id);
    expect(s2Mix.enrollmentStatus).toBe("PENDING_PAYMENT");
    expect(s2Mix.paymentSource).toBe("MIXED");
    expect(Number(s2Mix.remainingDue.toString())).toBe(150000);

    // Before cash settles: still 1 confirmed, 1 reserved!
    let avail = await request(app).get(`/api/classes/${cls._id}/availability`);
    expect(avail.body.data.confirmedCount).toBe(1);
    expect(avail.body.data.reservedCount).toBe(1);

    // Complete mixed cash portion via sandbox payment intent + processWebhook
    jest.spyOn(payos, "createPaymentLink").mockResolvedValue({
      orderCode: 100090001,
      checkoutUrl: "https://sandbox.test/checkout/1",
      paymentLinkId: "plink-mix-1",
      gateway: "PAYOS",
      provider: "PAYOS",
    });
    const mixIntent = await paymentService.createTuitionPaymentIntent(mixStu._id, e2.body.data._id);
    const mixPayment = await Payment.findById(mixIntent._id || mixIntent.paymentId).lean();
    await paymentService.processWebhook(mixPayment.gatewayReference, "SUCCESS");

    // 16. Parent pays for linked child
    const inv = await FamilyInvite.create({
      parentId: parentUser._id,
      codeDigest: "digest-fam-v4-1",
      tokenDigest: "token-fam-v4-1",
      expiresAt: new Date(Date.now() + HOUR),
      consumed: true,
    });
    await FamilyLink.create({
      parentId: parentUser._id,
      studentId: childStu._id,
      inviteId: inv._id,
      status: "LINKED",
    });
    const e3 = await request(app).post(`/api/classes/${cls._id}/enrollments`).set(as(childStu)).expect(201);
    const childScholarship = await Scholarship.create({ campaignId: campaign._id, applicationId: childApplication._id,
      studentId: childStu._id, allocatedAmount: toDec(100000), remainingAmount: toDec(100000), status: "ACTIVE" });
    const childDiscount = await request(app).post(`/api/enrollments/${e3.body.data._id}/scholarship-payment`)
      .set(as(parentUser)).send({ scholarshipId: childScholarship.id }).expect(200);
    expect(Number(childDiscount.body.data.remainingDue)).toBe(300000);
    payos.createPaymentLink.mockResolvedValue({
      orderCode: 100090002,
      checkoutUrl: "https://sandbox.test/checkout/2",
      paymentLinkId: "plink-parent-1",
      gateway: "PAYOS",
      provider: "PAYOS",
    });
    const parentIntentRes = await request(app)
      .post(`/api/enrollments/${e3.body.data._id}/payments`)
      .set(as(parentUser));
    expect(parentIntentRes.statusCode).toBe(201);
    expect(Number(parentIntentRes.body.data.amount)).toBe(300000);
    const parentPaymentId = parentIntentRes.body.data.paymentId || parentIntentRes.body.data._id;
    const parentPayment = await Payment.findById(parentPaymentId).lean();
    await paymentService.processWebhook(parentPayment.gatewayReference, "SUCCESS");

    avail = await request(app).get(`/api/classes/${cls._id}/availability`);
    expect(avail.body.data.confirmedCount).toBe(3);
    expect(avail.body.data.reservedCount).toBe(0);
    expect(avail.body.data.missingToMinimum).toBe(2);
  });

  // ---------------------------------------------------------------------------
  // 17, 18, 19, 20, 22 & TC-ENROLL-05: Cutoff, Start Blocking, Auto-Cancel Safety Gate
  // ---------------------------------------------------------------------------
  test("17, 18, 19, 20, 22 & TC-ENROLL-05: closed cutoff blocks enrollment/start/decisions and auto-cancels below five", async () => {
    const pastCutoff = new Date(Date.now() - HOUR);
    const futureFirst = new Date(Date.now() + 23 * HOUR);
    const { cls, firstSession } = await createOpenV4Class({
      capacity: 20,
      enrollmentEnd: pastCutoff,
      startDate: futureFirst,
    });
    await Session.updateOne({ _id: firstSession._id }, { $set: {
      startDatetime: futureFirst, endDatetime: new Date(futureFirst.getTime() + 2 * HOUR),
    } });
    // Add 4 confirmed students (< 5)
    const stus = await User.insertMany(
      Array.from({ length: 4 }, (_, i) => ({ email: `under-${i}@test.com`, passwordHash: "h", role: "STUDENT", status: "ACTIVE" }))
    );
    await Enrollment.insertMany(
      stus.map((u) => ({
        classId: cls._id,
        courseId: course._id,
        teacherId: teacher._id,
        studentId: u._id,
        enrollmentStatus: "CONFIRMED",
        paymentSource: "DIRECT_PAYMENT",
        tuitionAmount: cls.price,
      }))
    );
    await Class.updateOne({ _id: cls._id }, { $set: { enrolledCount: 4 } });

    // 18. Enrollment past cutoff fails
    const lateEnroll = await request(app).post(`/api/classes/${cls._id}/enrollments`).set(as(student));
    expect(lateEnroll.statusCode).toBe(400);
    expect(lateEnroll.body.error).toBe("ENROLLMENT_CLOSED");

    // 19. Starting class with 4/5 confirmed fails
    await expect(assertClassCanStart(cls._id, new Date())).rejects.toMatchObject({
      code: "FIXED_MINIMUM_CANNOT_START",
      statusCode: 409,
    });

    // 20. Teacher calling CONTINUE, CANCEL (both flag false/true), and post-cutoff RESCHEDULE all rejected cleanly
    const contRes = await request(app)
      .post(`/api/teacher/classes/${cls._id}/enrollment-plan`)
      .set(as(teacher))
      .send({ action: "CONTINUE", reason: "Vẫn muốn dạy" });
    expect(contRes.statusCode).toBe(409);
    expect(contRes.body.error).toBe("FIXED_MINIMUM_DECISION_DISABLED");

    setFlags({ policy: "true", autoCancel: "false" });
    const cancelOffRes = await request(app)
      .post(`/api/teacher/classes/${cls._id}/enrollment-plan`)
      .set(as(teacher))
      .send({ action: "CANCEL" });
    expect(cancelOffRes.statusCode).toBe(409);
    expect(cancelOffRes.body.error).toBe("FIXED_MINIMUM_DECISION_DISABLED");

    // Policy flags remain unchanged; the fixed minimum still controls this class.
    const { cls: futureV4 } = await createOpenV4Class({ capacity: 15, className: "Future V4 Safe Gate" });
    const blockedEnroll = await request(app).post(`/api/classes/${futureV4._id}/enrollments`).set(as(student));
    expect(blockedEnroll.statusCode).toBe(409);
    expect(blockedEnroll.body.error).toBe("V4_ENROLLMENT_NOT_READY");

    const postCutoffReschedule = await request(app)
      .post(`/api/teacher/classes/${cls._id}/enrollment-plan`)
      .set(as(teacher))
      .send({
        action: "RESCHEDULE",
        reason: "Né hạn chốt",
        proposedStartDate: "2031-03-20",
      });
    expect(postCutoffReschedule.statusCode).toBe(409);

    const detected = await evaluateUnderfilledV4Classes(new Date());
    expect(detected).toEqual(
      expect.arrayContaining([expect.objectContaining({ classId: String(cls._id), confirmedCount: 4, minimumEnrollment: 5 })]),
    );
    const cronCancelled = await cancelUnderfilledClasses(new Date());
    expect(cronCancelled).toEqual([String(cls._id)]);
    expect((await Class.findById(cls._id).lean()).status).toBe("CANCELLED");
    expect(await RefundCase.countDocuments({ relatedClassId: cls._id })).toBe(0);
    expect(await ScholarshipUsage.countDocuments({ classId: cls._id })).toBe(0);

  });

  // ---------------------------------------------------------------------------
  // 23 & 24: Admin Monitoring RBAC/Filters, DTO Sync, Preflight Dry-Run
  // ---------------------------------------------------------------------------
  test("teacher configuration advertises ten minutes in V4 with a different legacy hold setting", async () => {
    const env = jest.replaceProperty(process, "env", { ...process.env, SEAT_HOLD_MINUTES: "17" });
    try {
      const loadPolicy = () => request(app).get("/api/teacher/classes/enrollment-policy").set(as(teacher));
      setFlags({ policy: "true" });
      const v4 = await loadPolicy().expect(200);
      expect(v4.body.data).toMatchObject({ policyVersion: "V4", holdMinutes: 10, cutoffHours: 24 });
      setFlags({ policy: "false" });
      const legacy = await loadPolicy().expect(200);
      expect(legacy.body.data).toMatchObject({ policyVersion: "V3", holdMinutes: 17 });
    } finally {
      env.restore();
    }
  });

  test("23 & 24: Admin monitoring RBAC/filters/KPIs match backend counts; catalog/availability match; preflight dry-run is non-destructive", async () => {
    const soonCutoff = new Date(Date.now() + 12 * HOUR);
    const { cls: underSoon, firstSession: underSoonSession } = await createOpenV4Class({
      className: "PAID Thiếu Sắp Chốt",
      classType: "PAID",
      capacity: 15,
      enrollmentEnd: soonCutoff,
      startDate: new Date(Date.now() + 36 * HOUR),
    });
    await Session.updateOne({ _id: underSoonSession._id }, { $set: {
      startDatetime: new Date(Date.now() + 36 * HOUR), endDatetime: new Date(Date.now() + 36 * HOUR + 2 * HOUR),
    } });
    const { cls: readyFullFree, firstSession: readyFullSession } = await createOpenV4Class({
      className: "FREE Đủ Sĩ Số Đầy Chỗ",
      classType: "FREE",
      capacity: 5,
      enrollmentEnd: new Date(Date.now() + 5 * DAY),
      startDate: new Date(Date.now() + 6 * DAY),
    });
    await Session.updateOne({ _id: readyFullSession._id }, { $set: {
      startDatetime: new Date(Date.now() + 6 * DAY), endDatetime: new Date(Date.now() + 6 * DAY + 2 * HOUR),
    } });
    const freeStus = await User.insertMany(
      Array.from({ length: 5 }, (_, i) => ({ email: `full-f-${i}@test.com`, passwordHash: "h", role: "STUDENT", status: "ACTIVE" }))
    );
    await Enrollment.insertMany(
      freeStus.map((u) => ({
        classId: readyFullFree._id,
        courseId: course._id,
        teacherId: teacher._id,
        studentId: u._id,
        enrollmentStatus: "CONFIRMED",
        paymentSource: "FREE",
        tuitionAmount: toDec(0),
      }))
    );
    await Class.updateOne({ _id: readyFullFree._id }, { $set: { enrolledCount: 5 } });

    // RBAC check
    expect((await request(app).get("/api/admin/classes/enrollment-monitoring").set(as(student))).statusCode).toBe(403);
    expect((await request(app).get("/api/admin/classes/enrollment-monitoring").set(as(teacher))).statusCode).toBe(403);

    const monAll = await request(app).get("/api/admin/classes/enrollment-monitoring").set(as(admin));
    expect(monAll.statusCode).toBe(200);
    expect(monAll.body.data.summary).toMatchObject({
      totalOpen: 2,
      readyToStartCount: 1,
      underfilledCount: 1,
      closingSoonCount: 1,
      fullCount: 1,
      atRiskCount: 1,
      v4OpenCount: 2,
    });

    // Filters
    const filterPaidUnder = await request(app)
      .get(`/api/admin/classes/enrollment-monitoring?classType=PAID&seatStatus=UNDERFILLED&teacherId=${teacher._id}&deadlineWindow=NEXT_24H`)
      .set(as(admin));
    expect(filterPaidUnder.statusCode).toBe(200);
    expect(filterPaidUnder.body.data.items).toHaveLength(1);
    expect(filterPaidUnder.body.data.items[0]._id).toBe(String(underSoon._id));

    // Teacher policy endpoint + Public catalog detail match exact counts
    const policyRes = await request(app).get("/api/teacher/classes/enrollment-policy").set(as(teacher));
    expect(policyRes.statusCode).toBe(200);
    expect(policyRes.body.data).toMatchObject({
      policyVersion: "V4",
      v4PolicyEnabled: true,
      limits: {
        PAID: { minimumEnrollment: 5, minimumFixed: true, minCapacity: 5, maxCapacity: 20 },
        FREE: { minimumEnrollment: 5, minimumFixed: true, minCapacity: 5, maxCapacity: 35 },
      },
    });

    const catDetail = await request(app).get(`/api/classes/${readyFullFree._id}`);
    expect(catDetail.statusCode).toBe(200);
    expect(catDetail.body.data).toMatchObject({
      confirmedCount: 5,
      reservedCount: 0,
      availableCount: 0,
      isFull: true,
      isReadyToStart: true,
    });

    // Dry-run preflight leaves counts untouched
    const { insertedId } = await Class.collection.insertOne({
      courseId: course._id,
      courseTitle: course.title,
      teacherId: teacher._id,
      teacherName: "Legacy",
      categoryId: category._id,
      subjectId: subject._id,
      className: "Legacy Missing PolicyVersion",
      classType: "PAID",
      price: toDec(300000),
      capacity: 25,
      minimumEnrollment: 3,
      status: "DRAFT",
      enrolledCount: 0,
    });
    const dryRun = await runV4MigrationPreflight({ dryRun: true });
    expect(dryRun.dryRun).toBe(true);
    expect(dryRun.modifiedCount).toBe(0);
    expect(dryRun.report.missingPolicyVersionField).toBe(1);
    expect(dryRun.report.editableDraftsRequiringTeacherUpdateBeforeSubmit.length).toBeGreaterThanOrEqual(1);

    const { host, port, name } = mongoose.connection;
    const { replicaSet } = mongoose.connection.getClient().options;
    expect(host).toBe("127.0.0.1");
    expect(replicaSet).toBeTruthy();
    const { stdout } = await promisify(execFile)(process.execPath, [
      path.join(__dirname, "../scripts/v4EnrollmentPreflight.js"), "--dry-run",
    ], {
      env: { ...process.env, MONGODB_URI: `mongodb://${host}:${port}/${name}?replicaSet=${replicaSet}` },
    });
    expect(JSON.parse(stdout)).toMatchObject({
      dryRun: true, modifiedCount: 0, report: { missingPolicyVersionField: 1 },
    });
    const legacy = await Class.collection.findOne({ _id: insertedId });
    expect(legacy).not.toHaveProperty("enrollmentPolicyVersion");
    expect(legacy).toMatchObject({ status: "DRAFT", capacity: 25, minimumEnrollment: 3 });
  });
});
