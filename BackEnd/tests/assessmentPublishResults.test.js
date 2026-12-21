const mongoose = require("mongoose");
const {
  Assessment,
  AssessmentAttempt,
  Class,
  DemoConfiguration,
  Enrollment,
  GradeHistory,
  Session,
  User,
} = require("../src/models");
const {
  connectDB,
  clearDB,
  syncIndexes,
  disconnectDB,
} = require("./helpers/db");
const { seedActorsAndCatalog } = require("./helpers/financialFixtures");
const assessmentService = require("../src/services/assessmentService");
const { toDec } = require("../src/utils/money");

async function seedVerifiedTeacher(email, fullName) {
  return User.create({
    email,
    passwordHash: "hash",
    role: "TEACHER",
    status: "ACTIVE",
    teacherProfile: {
      fullName,
      verificationStatus: "VERIFIED",
      verifiedUntil: new Date(Date.now() + 90 * 24 * 3600_000),
    },
  });
}

async function seedStudent(email, fullName) {
  return User.create({
    email,
    passwordHash: "hash",
    role: "STUDENT",
    status: "ACTIVE",
    studentProfile: { fullName },
  });
}

async function seedGradedAttempt({ cls, sessionDoc, teacher, student, enrollmentId, score = 4 }) {
  const assessment = await Assessment.create({
    classId: cls._id,
    courseId: cls.courseId,
    sessionId: sessionDoc._id,
    teacherId: teacher._id,
    title: "Kiểm tra 15p",
    assessmentType: "MID_SESSION",
    status: "PUBLISHED",
    isDemo: Boolean(cls.isDemo),
    totalPoints: 10,
    maxAttempts: 1,
    durationMinutes: 15,
    openAt: new Date(Date.now() - 15 * 60_000),
    closeAt: new Date(Date.now() + 45 * 60_000),
    publishedAt: new Date(Date.now() - 10 * 60_000),
    resultVisibility: "AFTER_GRADE_PUBLISH",
  });

  const attempt = await AssessmentAttempt.create({
    assessmentId: assessment._id,
    classId: cls._id,
    sessionId: sessionDoc._id,
    enrollmentId,
    studentId: student._id,
    attemptNumber: 1,
    status: "GRADED",
    isDemo: Boolean(cls.isDemo),
    startedAt: new Date(Date.now() - 8 * 60_000),
    serverExpiresAt: new Date(Date.now() + 7 * 60_000),
    submittedAt: new Date(Date.now() - 2 * 60_000),
    maxScoreSnapshot: 10,
    autoScore: score,
    manualScore: 0,
    totalScore: score,
    normalizedScore10: score,
    questionSnapshot: [],
    answers: [],
  });

  return { assessment, attempt };
}

describe("Assessment publish-results (Demo class & Official class)", () => {
  const origDemoMode = process.env.DEMO_MODE_ENABLED;

  beforeAll(async () => {
    await connectDB();
    await syncIndexes();
  });

  afterEach(async () => {
    process.env.DEMO_MODE_ENABLED = origDemoMode;
    await clearDB();
  });

  afterAll(async () => {
    process.env.DEMO_MODE_ENABLED = origDemoMode;
    await disconnectDB();
  });

  test("Demo class: bulkPublishResults succeeds for controller, is idempotent, and isolates official gradebook", async () => {
    process.env.DEMO_MODE_ENABLED = "true";
    const { category, course, subject } = await seedActorsAndCatalog();
    const ha = await seedVerifiedTeacher("ha-demo-pub@test.local", "Nguyễn Thu Hà");
    const khang = await seedVerifiedTeacher("khang-demo-pub@test.local", "Trần Minh Khang");
    const student = await seedStudent("sv-demo@test.local", "Học sinh Demo");

    const demoCls = await Class.create({
      className: "Lớp học trải nghiệm Edunity",
      classType: "FREE",
      price: toDec(0),
      courseId: course._id,
      courseTitle: course.title,
      subjectId: subject._id,
      categoryId: category._id,
      teacherId: ha._id,
      teacherName: "Nguyễn Thu Hà",
      status: "DRAFT",
      isDemo: true,
      capacity: 100,
      enrolledCount: 1,
    });

    const demoSession = await Session.create({
      classId: demoCls._id,
      className: demoCls.className,
      teacherId: ha._id,
      title: "Buổi học trải nghiệm Edunity",
      isDemo: true,
      startDatetime: new Date(Date.now() - 15 * 60_000),
      endDatetime: new Date(Date.now() + 45 * 60_000),
      status: "IN_PROGRESS",
      roomState: "LIVE",
      lifecycleState: "IN_PROGRESS",
    });

    await DemoConfiguration.create({
      _id: "system",
      classId: demoCls._id,
      sessionId: demoSession._id,
      controllerIds: [ha._id, khang._id],
      durationMinutes: 60,
    });

    const demoEnrollment = await Enrollment.create({
      classId: demoCls._id,
      courseId: course._id,
      teacherId: ha._id,
      studentId: student._id,
      paymentSource: "FREE",
      enrollmentStatus: "CONFIRMED",
    });

    const { assessment, attempt } = await seedGradedAttempt({
      cls: demoCls,
      sessionDoc: demoSession,
      teacher: ha,
      student,
      enrollmentId: demoEnrollment._id,
      score: 4,
    });

    // 1. Bulk publish by Hà succeeds
    const res1 = await assessmentService.bulkPublishResults(ha._id, assessment._id);
    expect(res1.publishedCount).toBe(1);

    const publishedAttempt = await AssessmentAttempt.findById(attempt._id).lean();
    expect(publishedAttempt.status).toBe("PUBLISHED");
    expect(publishedAttempt.totalScore).toBe(4);
    expect(publishedAttempt.publishedAt).toBeTruthy();

    // 2. Clicking bulk publish a second time is idempotent and does not duplicate GradeHistory
    const res2 = await assessmentService.bulkPublishResults(ha._id, assessment._id);
    expect(res2.publishedCount).toBe(0);

    const historyCount = await GradeHistory.countDocuments({
      entityType: "ASSESSMENT_ATTEMPT",
      entityId: attempt._id,
    });
    expect(historyCount).toBe(1);

    // 3. Another authorized Demo controller (Khang) can view roster & grade history
    const roster = await assessmentService.getAssessmentAttemptsRoster(
      { id: khang._id, role: "TEACHER" },
      assessment._id
    );
    expect(roster.summary.publishedCount).toBe(1);
    const history = await assessmentService.getAssessmentGradeHistory(
      { id: khang._id, role: "TEACHER" },
      assessment._id
    );
    expect(history.items).toHaveLength(1);

    // 4. Demo class is isolated from official gradebook published scores
    const officialScores = await assessmentService.getPublishedAssessmentScores(demoCls._id);
    expect(officialScores).toEqual([]);
  });

  test("Official class: save draft, single publish, bulk publish, grade history, and gradebook sync", async () => {
    const { category, course, subject } = await seedActorsAndCatalog();
    const teacher = await seedVerifiedTeacher("gv-official@test.local", "GV Chính Thức");
    const student1 = await seedStudent("hs1-official@test.local", "Học sinh 1");
    const student2 = await seedStudent("hs2-official@test.local", "Học sinh 2");

    const officialCls = await Class.create({
      className: "Ngữ văn 9 Chính Thức",
      classType: "PAID",
      price: toDec(500000),
      courseId: course._id,
      courseTitle: course.title,
      subjectId: subject._id,
      categoryId: category._id,
      teacherId: teacher._id,
      teacherName: "GV Chính Thức",
      status: "IN_PROGRESS",
      isDemo: false,
      capacity: 20,
      enrolledCount: 2,
    });

    const sessionDoc = await Session.create({
      classId: officialCls._id,
      className: officialCls.className,
      teacherId: teacher._id,
      title: "Buổi 1",
      isDemo: false,
      startDatetime: new Date(Date.now() - 60 * 60_000),
      endDatetime: new Date(Date.now() - 10 * 60_000),
      status: "COMPLETED",
      roomState: "ENDED",
      lifecycleState: "COMPLETED",
    });

    const [enr1, enr2] = await Enrollment.create([
      {
        classId: officialCls._id,
        courseId: course._id,
        teacherId: teacher._id,
        studentId: student1._id,
        paymentSource: "DIRECT_PAYMENT",
        enrollmentStatus: "CONFIRMED",
      },
      {
        classId: officialCls._id,
        courseId: course._id,
        teacherId: teacher._id,
        studentId: student2._id,
        paymentSource: "DIRECT_PAYMENT",
        enrollmentStatus: "CONFIRMED",
      },
    ]);

    const { assessment, attempt: att1 } = await seedGradedAttempt({
      cls: officialCls,
      sessionDoc,
      teacher,
      student: student1,
      enrollmentId: enr1._id,
      score: 4,
    });
    const att2 = await AssessmentAttempt.create({
      assessmentId: assessment._id,
      classId: officialCls._id,
      sessionId: sessionDoc._id,
      enrollmentId: enr2._id,
      studentId: student2._id,
      attemptNumber: 1,
      status: "GRADED",
      isDemo: false,
      startedAt: new Date(Date.now() - 8 * 60_000),
      serverExpiresAt: new Date(Date.now() + 7 * 60_000),
      submittedAt: new Date(Date.now() - 2 * 60_000),
      maxScoreSnapshot: 10,
      autoScore: 8,
      manualScore: 0,
      totalScore: 8,
      normalizedScore10: 8,
      questionSnapshot: [],
      answers: [],
    });

    // 1. Save draft feedback on att1
    const draft1 = await assessmentService.gradeAttempt(teacher._id, att1._id, {
      action: "SAVE_DRAFT",
      teacherFeedback: "Cần ôn thêm phần đọc hiểu",
    });
    expect(draft1.status).toBe("GRADED");

    // 2. Publish single attempt (att1)
    const pub1 = await assessmentService.gradeAttempt(teacher._id, att1._id, {
      action: "PUBLISH",
      teacherFeedback: "Cần ôn thêm phần đọc hiểu",
    });
    expect(pub1.status).toBe("PUBLISHED");

    // 3. Bulk publish remaining graded attempts (only att2 should be published)
    const bulkRes = await assessmentService.bulkPublishResults(teacher._id, assessment._id);
    expect(bulkRes.publishedCount).toBe(1);

    // 4. Repeat bulk publish -> 0 newly published, no duplicate history
    const bulkRes2 = await assessmentService.bulkPublishResults(teacher._id, assessment._id);
    expect(bulkRes2.publishedCount).toBe(0);

    const history = await assessmentService.getAssessmentGradeHistory(
      { id: teacher._id, role: "TEACHER" },
      assessment._id
    );
    expect(history.items).toHaveLength(2);

    // 5. Official gradebook sees both published scores (4 and 8)
    const scores = await assessmentService.getPublishedAssessmentScores(officialCls._id);
    expect(scores).toHaveLength(2);
    const byStudent = new Map(scores.map((s) => [String(s.studentId), s.normalizedScore10]));
    expect(byStudent.get(String(student1._id))).toBe(4);
    expect(byStudent.get(String(student2._id))).toBe(8);
  });
});
