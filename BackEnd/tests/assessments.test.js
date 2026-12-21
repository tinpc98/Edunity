const mongoose = require("mongoose");
const request = require("supertest");
const app = require("../src/app");
const {
  Assessment,
  AssessmentAttempt,
  AssessmentQuestion,
  Class,
  Course,
  CurriculumUnit,
  DemoConfiguration,
  Enrollment,
  FamilyLink,
  GradeHistory,
  Notification,
  Session,
  Subject,
  SyllabusVersion,
  TeacherQuestion,
  TeacherSubjectAuthorization,
  User,
} = require("../src/models");
const { signAccessToken } = require("../src/utils/jwt");
const assessmentService = require("../src/services/assessmentService");
const sessionIncidentService = require("../src/services/sessionIncidentService");
const { connectDB, clearDB, syncIndexes, disconnectDB } = require("./helpers/db");
const { seedActorsAndCatalog } = require("./helpers/financialFixtures");

const auth = (user) => ({ Authorization: `Bearer ${signAccessToken(user)}` });
afterEach(() => jest.restoreAllMocks());

async function seedAssessmentFixture() {
  const { admin, teacher, student, category, course, subject } = await seedActorsAndCatalog();

  await User.updateOne(
    { _id: teacher._id },
    {
      $set: {
        "teacherProfile.verificationStatus": "VERIFIED",
        "teacherProfile.verifiedUntil": new Date(Date.now() + 90 * 24 * 3600_000),
      },
    }
  );
  const teacher2 = await User.create({
    email: "teacher2-assess@test.local",
    passwordHash: "hash",
    role: "TEACHER",
    status: "ACTIVE",
    teacherProfile: {
      fullName: "Giáo viên khác",
      verificationStatus: "VERIFIED",
      verifiedUntil: new Date(Date.now() + 90 * 24 * 3600_000),
    },
  });
  const student2 = await User.create({
    email: "student2-assess@test.local",
    passwordHash: "hash",
    role: "STUDENT",
    status: "ACTIVE",
    studentProfile: { fullName: "Học sinh ngoài lớp" },
  });
  const parent = await User.create({
    email: "parent-assess@test.local",
    passwordHash: "hash",
    role: "PARENT",
    status: "ACTIVE",
    parentProfile: { fullName: "Phụ huynh Kiểm tra" },
  });
  await FamilyLink.create({
    inviteId: new mongoose.Types.ObjectId(),
    parentId: parent._id,
    studentId: student._id,
    status: "LINKED",
    confirmedAt: new Date(),
  });

  await Subject.updateOne(
    { _id: subject._id },
    { $set: { learningSkills: [{ name: "Tư duy logic" }, { name: "Giải bài toán thực tế" }] } }
  );
  const refreshedSubject = await Subject.findById(subject._id).lean();
  const skillId = refreshedSubject.learningSkills[0]._id;

  const syllabus = await SyllabusVersion.create({
    courseId: course._id,
    versionNumber: 1,
    title: "Đề cương V4 Kiểm tra",
    status: "PUBLISHED",
    publishedAt: new Date(),
    createdBy: admin._id,
  });
  const unit = await CurriculumUnit.create({
    courseId: course._id,
    syllabusVersionId: syllabus._id,
    unitOrder: 1,
    chapter: "Chương 1",
    title: "Chuyên đề Hàm số",
    objectives: [{ title: "Xác định tập xác định", description: "Nắm vững điều kiện xác định" }],
    skills: [{ skillId, name: "Tư duy logic" }],
    createdBy: admin._id,
  });

  const now = Date.now();
  const cls = await Class.create({
    className: "Toán 10A — Kiểm tra V4",
    classType: "FREE",
    price: 0,
    courseId: course._id,
    courseTitle: course.title,
    syllabusVersionId: syllabus._id,
    subjectId: subject._id,
    categoryId: category._id,
    gradeLevel: "GRADE_10",
    teacherId: teacher._id,
    teacherName: teacher.teacherProfile?.fullName || "Giáo viên Kiểm tra",
    status: "IN_PROGRESS",
    capacity: 20,
    enrolledCount: 1,
    startDate: new Date(now - 2 * 24 * 3600_000),
    endDate: new Date(now + 30 * 24 * 3600_000),
  });

  const session = await Session.create({
    classId: cls._id,
    className: cls.className,
    teacherId: teacher._id,
    title: "Buổi 1: Hàm số bậc nhất",
    sessionNumber: 1,
    startDatetime: new Date(now + 2 * 24 * 3600_000),
    endDatetime: new Date(now + 2 * 24 * 3600_000 + 90 * 60_000),
    status: "SCHEDULED",
  });

  const enrollment = await Enrollment.create({
    classId: cls._id,
    courseId: course._id,
    teacherId: teacher._id,
    studentId: student._id,
    paymentSource: "FREE",
    enrollmentStatus: "CONFIRMED",
    confirmedAt: new Date(now - 3600_000),
  });

  return {
    admin,
    teacher: await User.findById(teacher._id),
    teacher2,
    student,
    student2,
    parent,
    cls,
    session,
    enrollment,
    unit,
    objectiveId: unit.objectives[0]._id,
    skillId,
    course,
    subject,
    category,
    syllabus,
  };
}

describe("Prompt 07 — Online Assessments, Auto-Grading, Manual Essay Grading, Auto-Submit & RBAC", () => {
  beforeAll(async () => {
    await connectDB();
    await syncIndexes();
  });

  beforeEach(clearDB);

  afterAll(async () => {
    await disconnectDB();
  });

  test("FIX 21: announced classroom assessment enforces session scope and monitors progress without answer values", async () => {
    const f = await seedAssessmentFixture();
    await Enrollment.create({
      classId: f.cls._id,
      courseId: f.course._id,
      teacherId: f.teacher._id,
      studentId: f.student2._id,
      paymentSource: "FREE",
      enrollmentStatus: "CONFIRMED",
      confirmedAt: new Date(),
    });
    await Session.updateOne({ _id: f.session._id }, { $set: { status: "IN_PROGRESS", roomState: "LIVE" } });

    const create = await request(app)
      .post(`/api/teacher/classes/${f.cls._id}/assessments`)
      .set(auth(f.teacher))
      .send({
        title: "Kiểm tra live buổi 1",
        assessmentType: "UNIT_QUIZ",
        sessionId: String(f.session._id),
        curriculumUnitId: String(f.unit._id),
        openAt: new Date(Date.now() - 5 * 60_000).toISOString(),
        closeAt: new Date(Date.now() + 60 * 60_000).toISOString(),
        durationMinutes: 30,
        maxAttempts: 1,
      });
    expect(create.status).toBe(201);
    const assessmentId = create.body.data.id;
    const question = await request(app)
      .post(`/api/teacher/assessments/${assessmentId}/questions`)
      .set(auth(f.teacher))
      .send({
        questionType: "SINGLE_CHOICE",
        prompt: "1 + 1 = ?",
        points: 10,
        options: [{ key: "A", text: "2" }, { key: "B", text: "3" }],
        correctAnswerKey: "A",
      });
    expect(question.status).toBe(201);
    const published = await request(app)
      .post(`/api/teacher/assessments/${assessmentId}/publish`)
      .set(auth(f.teacher))
      .send({ action: "PUBLISH" });
    expect(published.status).toBe(200);

    const wrongSession = await Session.create({
      classId: f.cls._id,
      className: f.cls.className,
      teacherId: f.teacher._id,
      title: "Buổi khác",
      startDatetime: new Date(Date.now() + 2 * 24 * 3600_000),
      endDatetime: new Date(Date.now() + 2 * 24 * 3600_000 + 60 * 60_000),
      status: "IN_PROGRESS",
      roomState: "LIVE",
    });
    const wrongScope = await request(app)
      .post(`/api/teacher/sessions/${wrongSession._id}/classroom-assessment`)
      .set(auth(f.teacher))
      .send({ assessmentId });
    expect(wrongScope.status).toBe(409);
    expect(wrongScope.body.code).toBe("ASSESSMENT_NOT_AVAILABLE");

    const wrongTeacher = await request(app)
      .post(`/api/teacher/sessions/${f.session._id}/classroom-assessment`)
      .set(auth(f.teacher2))
      .send({ assessmentId });
    expect(wrongTeacher.status).toBe(403);
    const parent = await request(app)
      .get(`/api/sessions/${f.session._id}/classroom-assessment`)
      .set(auth(f.parent));
    expect(parent.status).toBe(403);

    const outsideWindow = new Date(Date.now() + 30 * 60_000);
    await Assessment.updateOne({ _id: assessmentId }, { $set: { openAt: outsideWindow } });
    const tooEarly = await request(app)
      .post(`/api/teacher/sessions/${f.session._id}/classroom-assessment`)
      .set(auth(f.teacher))
      .send({ assessmentId });
    expect(tooEarly.status).toBe(409);
    expect(tooEarly.body.code).toBe("ASSESSMENT_OUTSIDE_WINDOW");
    await Assessment.updateOne({ _id: assessmentId }, { $set: { openAt: new Date(Date.now() - 5 * 60_000) } });

    const announced = await request(app)
      .post(`/api/teacher/sessions/${f.session._id}/classroom-assessment`)
      .set(auth(f.teacher))
      .send({ assessmentId });
    expect(announced.status).toBe(200);
    expect(announced.body.data.activeAssessment.id).toBe(assessmentId);

    for (const student of [f.student, f.student2]) {
      const studentState = await request(app)
        .get(`/api/sessions/${f.session._id}/classroom-assessment`)
        .set(auth(student));
      expect(studentState.status).toBe(200);
      expect(studentState.body.data.activeAssessment.id).toBe(assessmentId);
      expect(studentState.body.data.roster).toBeUndefined();
      expect(studentState.body.data.assessments).toBeUndefined();
    }

    const start = await request(app)
      .post(`/api/student/assessments/${assessmentId}/attempts`)
      .set(auth(f.student))
      .send({});
    expect(start.status).toBe(201);
    const resumed = await request(app)
      .post(`/api/student/assessments/${assessmentId}/attempts`)
      .set(auth(f.student))
      .send({});
    expect(resumed.status).toBe(201);
    expect(resumed.body.data.attemptId).toBe(start.body.data.attemptId);
    expect(resumed.body.data.resumed).toBe(true);
    const questionId = start.body.data.questions[0].questionId;
    const save = await request(app)
      .put(`/api/student/attempts/${start.body.data.attemptId}/answers`)
      .set(auth(f.student))
      .send({ answers: [{ questionId, selectedKey: "A" }] });
    expect(save.status).toBe(200);

    const concurrentWarnings = await Promise.all(["TAB_SWITCH", "WINDOW_HIDDEN", "PAGE_LEAVE"].map((type) =>
      request(app)
        .post(`/api/student/attempts/${start.body.data.attemptId}/violations`)
        .set(auth(f.student))
        .send({ type })
    ));
    expect(concurrentWarnings.filter((response) => response.body.data.recorded)).toHaveLength(1);
    expect(concurrentWarnings.filter((response) => response.body.data.deduped)).toHaveLength(2);

    const teacherRoster = await request(app)
      .get(`/api/teacher/assessments/${assessmentId}/attempts`)
      .set(auth(f.teacher));
    expect(teacherRoster.status).toBe(200);
    const activeRosterRow = teacherRoster.body.data.roster.find((row) => row.student.id === String(f.student._id));
    expect(activeRosterRow.latestAttempt.answers).toEqual([]);

    const monitor = await request(app)
      .get(`/api/sessions/${f.session._id}/classroom-assessment`)
      .set(auth(f.teacher));
    expect(monitor.status).toBe(200);
    expect(monitor.body.data.roster).toHaveLength(2);
    const inProgress = monitor.body.data.roster.find((row) => row.student.id === String(f.student._id));
    const notStarted = monitor.body.data.roster.find((row) => row.student.id === String(f.student2._id));
    expect(inProgress).toMatchObject({
      status: "IN_PROGRESS",
      answeredCount: 1,
      questionCount: 1,
      tabSwitchCount: 1,
      fullscreenExitCount: 0,
      warningCount: 1,
      warnings: [{ type: expect.stringMatching(/^(TAB_SWITCH|WINDOW_HIDDEN|PAGE_LEAVE)$/) }],
    });
    expect(inProgress.latestWarningAt).toEqual(expect.any(String));
    expect(inProgress.answers).toBeUndefined();
    expect(inProgress.selectedKey).toBeUndefined();
    expect(notStarted).toMatchObject({ status: "NOT_STARTED", answeredCount: 0, remainingSeconds: null });
  });

  test("Demo classroom reuses assessment attempts and teacher monitoring without official class status", async () => {
    jest.replaceProperty(process, "env", { ...process.env, DEMO_MODE_ENABLED: "true" });
    const f = await seedAssessmentFixture();
    await Enrollment.create({
      classId: f.cls._id,
      courseId: f.course._id,
      teacherId: f.teacher._id,
      studentId: f.student2._id,
      paymentSource: "FREE",
      enrollmentStatus: "CONFIRMED",
      confirmedAt: new Date(),
    });
    await Class.updateOne({ _id: f.cls._id }, { $set: { isDemo: true, status: "DRAFT" } });
    await Session.updateOne({ _id: f.session._id }, { $set: {
      isDemo: true, status: "IN_PROGRESS", roomState: "LIVE", actualStartAt: new Date(), demoDurationMinutes: 60,
    } });
    await DemoConfiguration.create({
      _id: "system", classId: f.cls._id, sessionId: f.session._id,
      controllerIds: [f.teacher._id], durationMinutes: 60,
    });

    const create = await request(app)
      .post(`/api/teacher/classes/${f.cls._id}/assessments`)
      .set(auth(f.teacher))
      .send({
        title: "Kiểm tra thử trong phòng",
        assessmentType: "UNIT_QUIZ",
        sessionId: String(f.session._id),
        curriculumUnitId: String(f.unit._id),
        openAt: new Date(Date.now() - 5 * 60_000).toISOString(),
        closeAt: new Date(Date.now() + 60 * 60_000).toISOString(),
        durationMinutes: 30,
        maxAttempts: 1,
      });
    expect(create.status).toBe(201);
    const assessmentId = create.body.data.id;
    expect(create.body.data).toMatchObject({ isDemo: true, autoDistributePoints: true });
    const question = await request(app)
      .post(`/api/teacher/assessments/${assessmentId}/questions`)
      .set(auth(f.teacher))
      .send({ questionType: "SINGLE_CHOICE", prompt: "2 + 2 = ?", points: 10,
        options: [{ key: "A", text: "4" }, { key: "B", text: "5" }], correctAnswerKey: "A" });
    expect(question.status).toBe(201);
    for (const number of [2, 3]) {
      await request(app).post(`/api/teacher/assessments/${assessmentId}/questions`)
        .set(auth(f.teacher)).send({ questionType: "TRUE_FALSE", prompt: `Câu ${number} của đề thử`, points: 1,
          correctAnswerKey: "TRUE" }).expect(201);
    }
    const detailPath = `/api/teacher/assessments/${assessmentId}`;
    const exactScores = (await request(app).get(detailPath).set(auth(f.teacher)).expect(200)).body.data;
    expect(exactScores.totalPoints).toBe(10);
    expect(exactScores.questions.map((item) => item.points)).toEqual([3.34, 3.33, 3.33]);
    const scoringPath = `${detailPath}/question-scoring`;
    await request(app).put(scoringPath).set(auth(f.teacher)).send({ autoDistributePoints: false }).expect(200);
    await request(app).patch(`${detailPath}/questions/${question.body.data.id}`).set(auth(f.teacher)).send({ points: 2 }).expect(200);
    const manualScores = (await request(app).get(detailPath).set(auth(f.teacher)).expect(200)).body.data;
    expect(manualScores.totalPoints).toBe(8.66);
    await request(app).put(scoringPath).set(auth(f.teacher)).send({ autoDistributePoints: true }).expect(200);
    await request(app).post(`/api/teacher/assessments/${assessmentId}/publish`)
      .set(auth(f.teacher)).send({ action: "PUBLISH" }).expect(200);
    await request(app).put(scoringPath).set(auth(f.teacher)).send({ autoDistributePoints: false }).expect(409);

    const studentList = await request(app)
      .get(`/api/student/assessments?classId=${f.cls._id}&sessionId=${f.session._id}`)
      .set(auth(f.student)).expect(200);
    expect(studentList.body.data.items).toHaveLength(1);
    expect(studentList.body.data.items[0]).toMatchObject({ canStart: true, assessment: { isDemo: true } });

    const announced = await request(app)
      .post(`/api/teacher/sessions/${f.session._id}/classroom-assessment`)
      .set(auth(f.teacher)).send({ assessmentId }).expect(200);
    expect(announced.body.data.activeAssessment.id).toBe(assessmentId);
    const studentState = await request(app)
      .get(`/api/sessions/${f.session._id}/classroom-assessment`).set(auth(f.student)).expect(200);
    expect(studentState.body.data.activeAssessment.id).toBe(assessmentId);

    const start = await request(app)
      .post(`/api/student/assessments/${assessmentId}/attempts`).set(auth(f.student)).send({}).expect(201);
    const savedAttempt = await AssessmentAttempt.findById(start.body.data.attemptId).lean();
    expect(savedAttempt).toMatchObject({ isDemo: true, classId: f.cls._id, enrollmentId: f.enrollment._id });
    const questionId = start.body.data.questions[0].questionId;
    await request(app).put(`/api/student/attempts/${start.body.data.attemptId}/answers`)
      .set(auth(f.student)).send({ answers: [{ questionId, selectedKey: "A" }] }).expect(200);

    const monitor = await request(app)
      .get(`/api/sessions/${f.session._id}/classroom-assessment`).set(auth(f.teacher)).expect(200);
    expect(monitor.body.data.roster).toHaveLength(2);
    const inProgress = monitor.body.data.roster.find((row) => row.student.id === String(f.student._id));
    expect(inProgress).toMatchObject({ status: "IN_PROGRESS", answeredCount: 1, questionCount: 3 });
    expect(inProgress.answers).toBeUndefined();
  });
  test("quick bank import excludes questions already in the draft and redistributes exact 10 points after count changes", async () => {
    const f = await seedAssessmentFixture();
    const assessmentRes = await request(app)
      .post(`/api/teacher/classes/${f.cls._id}/assessments`)
      .set(auth(f.teacher))
      .send({
        title: "Phân bổ điểm chọn nhanh",
        assessmentType: "UNIT_QUIZ",
        sessionId: String(f.session._id),
        curriculumUnitId: String(f.unit._id),
        openAt: new Date(Date.now() - 5 * 60_000).toISOString(),
        closeAt: new Date(Date.now() + 60 * 60_000).toISOString(),
        durationMinutes: 30,
        maxAttempts: 1,
      });
    expect(assessmentRes.status).toBe(201);
    const assessmentId = assessmentRes.body.data.id;

    const bankQuestions = [];
    for (const [difficulty, prompt] of [["EASY", "Câu dễ quick"], ["MEDIUM", "Câu trung bình quick"], ["HARD", "Câu khó quick"]]) {
      const created = await request(app)
        .post("/api/teacher/question-bank")
        .set(auth(f.teacher))
        .send({
          assessmentId,
          questionType: "TRUE_FALSE",
          difficulty,
          prompt,
          options: [{ key: "TRUE", text: "Đúng" }, { key: "FALSE", text: "Sai" }],
          correctAnswerKey: "TRUE",
          suggestedPoints: 1,
        });
      expect(created.status).toBe(201);
      bankQuestions.push(created.body.data);
    }

    const importResult = await request(app)
      .post(`/api/teacher/assessments/${assessmentId}/questions/import-bank`)
      .set(auth(f.teacher))
      .send({
        items: bankQuestions.map((question) => ({ questionId: question.id, points: question.suggestedPoints })),
        autoDistributePoints: true,
      });
    expect(importResult.status).toBe(200);
    expect(importResult.body.data).toMatchObject({ addedCount: 3, totalPoints: 10, questionCount: 3, autoDistributePoints: true });

    const detail = await request(app).get(`/api/teacher/assessments/${assessmentId}`).set(auth(f.teacher));
    expect(detail.body.data.questions.map((question) => question.points).sort()).toEqual([3.33, 3.33, 3.34]);
    const remainingBankQuestions = await request(app)
      .get(`/api/teacher/question-bank?assessmentId=${assessmentId}`)
      .set(auth(f.teacher));
    expect(remainingBankQuestions.body.data.total).toBe(0);

    await request(app)
      .delete(`/api/teacher/assessments/${assessmentId}/questions/${detail.body.data.questions[0].id}`)
      .set(auth(f.teacher))
      .expect(200);
    const afterDelete = await request(app).get(`/api/teacher/assessments/${assessmentId}`).set(auth(f.teacher));
    expect(afterDelete.body.data.totalPoints).toBe(10);
    expect(afterDelete.body.data.questions.map((question) => question.points)).toEqual([5, 5]);

    await request(app)
      .post(`/api/teacher/assessments/${assessmentId}/questions`)
      .set(auth(f.teacher))
      .send({
        questionType: "TRUE_FALSE",
        prompt: "Câu thêm khi đang tự chia điểm",
        points: 1,
        options: [{ key: "TRUE", text: "Đúng" }, { key: "FALSE", text: "Sai" }],
        correctAnswerKey: "TRUE",
      })
      .expect(201);
    const afterAdd = await request(app).get(`/api/teacher/assessments/${assessmentId}`).set(auth(f.teacher));
    expect(afterAdd.body.data.totalPoints).toBe(10);
    expect(afterAdd.body.data.questions.map((question) => question.points).sort()).toEqual([3.33, 3.33, 3.34]);
  });

  test("Full lifecycle: draft -> questions & reorder -> publish -> lock after start -> reload resume -> auto-grade + manual essay -> publish -> edit GradeHistory -> parent view & revocation", async () => {
    const f = await seedAssessmentFixture();
    const openAt = new Date(Date.now() - 5 * 60_000).toISOString();
    const closeAt = new Date(Date.now() + 2 * 3600_000).toISOString();

    // 1. Create draft assessment
    const createRes = await request(app)
      .post(`/api/teacher/classes/${f.cls._id}/assessments`)
      .set(auth(f.teacher))
      .send({
        title: "Kiểm tra giữa chương 1",
        assessmentType: "UNIT_QUIZ",
        sessionId: String(f.session._id),
        curriculumUnitId: String(f.unit._id),
        objectiveIds: [String(f.objectiveId)],
        skillIds: [String(f.skillId)],
        openAt,
        closeAt,
        durationMinutes: 45,
        maxAttempts: 2,
        showResultPolicy: "AFTER_GRADE_PUBLISH",
        showAnswersPolicy: "AFTER_CLOSE",
        instructions: "Làm cẩn thận và trình bày rõ câu tự luận.",
      });
    expect(createRes.status).toBe(201);
    const assessmentId = createRes.body.data.id;
    expect(createRes.body.data.status).toBe("DRAFT");
    expect(createRes.body.data.totalPoints).toBe(0);

    // Cannot publish without questions
    const emptyPub = await request(app)
      .post(`/api/teacher/assessments/${assessmentId}/publish`)
      .set(auth(f.teacher))
      .send({ action: "PUBLISH" });
    expect(emptyPub.status).toBe(409);
    expect(emptyPub.body.code).toBe("ASSESSMENT_NO_QUESTIONS");

    // 2. Add 3 questions (SINGLE_CHOICE 6pts, TRUE_FALSE 4pts, SHORT_ANSWER 10pts => total 20pts)
    const q1Res = await request(app)
      .post(`/api/teacher/assessments/${assessmentId}/questions`)
      .set(auth(f.teacher))
      .send({
        questionType: "SINGLE_CHOICE",
        prompt: "2 + 2 bằng mấy?",
        points: 6,
        options: [
          { key: "A", text: "3" },
          { key: "B", text: "4" },
          { key: "C", text: "5" },
        ],
        correctAnswerKey: "B",
        explanation: "2 + 2 = 4",
      });
    expect(q1Res.status).toBe(201);
    const q1Id = q1Res.body.data.id;

    const q2Res = await request(app)
      .post(`/api/teacher/assessments/${assessmentId}/questions`)
      .set(auth(f.teacher))
      .send({
        questionType: "TRUE_FALSE",
        prompt: "Số 0 là số nguyên.",
        points: 4,
        correctAnswerKey: "TRUE",
        explanation: "0 thuộc tập số nguyên Z.",
      });
    expect(q2Res.status).toBe(201);
    const q2Id = q2Res.body.data.id;

    const q3Res = await request(app)
      .post(`/api/teacher/assessments/${assessmentId}/questions`)
      .set(auth(f.teacher))
      .send({
        questionType: "SHORT_ANSWER",
        prompt: "Trình bày điều kiện xác định của phân thức 1/x.",
        points: 10,
        sampleAnswerGuide: "x khác 0",
      });
    expect(q3Res.status).toBe(201);
    const q3Id = q3Res.body.data.id;
    const afterQ3 = await Assessment.findById(assessmentId).lean();
    expect(afterQ3.totalPoints).toBe(20);

    // Reorder questions
    const reorderRes = await request(app)
      .put(`/api/teacher/assessments/${assessmentId}/questions/reorder`)
      .set(auth(f.teacher))
      .send({ orderedIds: [q2Id, q1Id, q3Id] });
    expect(reorderRes.status).toBe(200);
    const afterReorder = await request(app)
      .get(`/api/teacher/assessments/${assessmentId}`)
      .set(auth(f.teacher));
    expect(afterReorder.body.data.questions.map((q) => q.id)).toEqual([q2Id, q1Id, q3Id]);

    // Legacy Prompt 07 fixture tests 20-point normalization to scale 10
    await Assessment.updateOne({ _id: assessmentId }, { $set: { requireExactTenPoints: false } });
    // 3. Publish assessment
    const pubRes = await request(app)
      .post(`/api/teacher/assessments/${assessmentId}/publish`)
      .set(auth(f.teacher))
      .send({ action: "PUBLISH" });
    expect(pubRes.status).toBe(200);
    expect(pubRes.body.data.status).toBe("PUBLISHED");

    // Notification sent to student and linked parent
    const pubNotifs = await Notification.find({ type: "ASSESSMENT_PUBLISHED" }).lean();
    expect(pubNotifs.map((n) => String(n.userId)).sort()).toEqual(
      [String(f.student._id), String(f.parent._id)].sort()
    );

    // 4. Student starts attempt -> verify NO secret answer keys leaked
    const startRes = await request(app)
      .post(`/api/student/assessments/${assessmentId}/attempts`)
      .set(auth(f.student))
      .send({});
    expect(startRes.status).toBe(201);
    const attemptId = startRes.body.data.attemptId;
    const firstExpiresAt = startRes.body.data.serverExpiresAt;
    expect(startRes.body.data.questions).toHaveLength(3);
    for (const q of startRes.body.data.questions) {
      expect(q.correctAnswerKey).toBeUndefined();
      expect(q.explanation).toBeUndefined();
      expect(q.sampleAnswerGuide).toBeUndefined();
    }

    // 5. Assessment is now LOCKED against edits & deletion
    const lockedPatch = await request(app)
      .patch(`/api/teacher/assessments/${assessmentId}`)
      .set(auth(f.teacher))
      .send({ title: "Đổi đề sau khi đã làm" });
    expect(lockedPatch.status).toBe(409);
    expect(lockedPatch.body.code).toBe("ASSESSMENT_LOCKED_AFTER_ATTEMPT");

    const lockedQPatch = await request(app)
      .patch(`/api/teacher/assessments/${assessmentId}/questions/${q1Id}`)
      .set(auth(f.teacher))
      .send({ correctAnswerKey: "A" });
    expect(lockedQPatch.status).toBe(409);

    const lockedDel = await request(app)
      .delete(`/api/teacher/assessments/${assessmentId}`)
      .set(auth(f.teacher));
    expect(lockedDel.status).toBe(409);

    // Clone new version works even when locked
    const cloneRes = await request(app)
      .post(`/api/teacher/assessments/${assessmentId}/publish`)
      .set(auth(f.teacher))
      .send({ action: "CLONE_NEW_VERSION" });
    expect(cloneRes.status).toBe(200);
    expect(cloneRes.body.data.status).toBe("DRAFT");
    expect(cloneRes.body.data.versionNumber).toBe(2);

    // 6. Auto-save answers & simulate page reload (startOrResumeAttempt)
    const saveRes = await request(app)
      .put(`/api/student/attempts/${attemptId}/answers`)
      .set(auth(f.student))
      .send({
        answers: [
          { questionId: q1Id, selectedKey: "B" }, // correct (+6)
          { questionId: q2Id, selectedKey: "TRUE" }, // correct (+4)
          { questionId: q3Id, textAnswer: "Điều kiện xác định là x khác 0.", flaggedForReview: true },
        ],
      });
    expect(saveRes.status).toBe(200);

    const resumeRes = await request(app)
      .post(`/api/student/assessments/${assessmentId}/attempts`)
      .set(auth(f.student))
      .send({});
    expect(resumeRes.status).toBe(201);
    expect(resumeRes.body.data.attemptId).toBe(attemptId);
    expect(resumeRes.body.data.resumed).toBe(true);
    expect(resumeRes.body.data.serverExpiresAt).toBe(firstExpiresAt);
    expect(resumeRes.body.data.savedAnswers.find((a) => a.questionId === q1Id).selectedKey).toBe("B");

    // 7. Submit attempt (with idempotency key) -> autoScore = 10, enters PENDING_MANUAL_GRADE
    const submitRes = await request(app)
      .post(`/api/student/attempts/${attemptId}/submit`)
      .set({ ...auth(f.student), "Idempotency-Key": "sub-key-1" })
      .send({});
    expect(submitRes.status).toBe(200);
    expect(submitRes.body.data.status).toBe("PENDING_MANUAL_GRADE");
    expect(submitRes.body.data.totalScore).toBeUndefined();

    // Idempotent retry returns same result without error
    const submitRetry = await request(app)
      .post(`/api/student/attempts/${attemptId}/submit`)
      .set({ ...auth(f.student), "Idempotency-Key": "sub-key-1" })
      .send({});
    expect(submitRetry.status).toBe(200);
    expect(submitRetry.body.data.attemptId).toBe(attemptId);

    // Cannot save after submit
    const saveAfterSubmit = await request(app)
      .put(`/api/student/attempts/${attemptId}/answers`)
      .set(auth(f.student))
      .send({ answers: [{ questionId: q1Id, selectedKey: "A" }] });
    expect(saveAfterSubmit.status).toBe(409);

    // 8. Teacher cannot publish before grading essay, nor assign out-of-bounds score
    const badPub = await request(app)
      .post(`/api/teacher/attempts/${attemptId}/grade`)
      .set(auth(f.teacher))
      .send({ action: "PUBLISH", manualGrades: [] });
    expect(badPub.status).toBe(409);
    expect(badPub.body.code).toBe("ASSESSMENT_HAS_UNGRADED_ESSAYS");

    const badScore = await request(app)
      .post(`/api/teacher/attempts/${attemptId}/grade`)
      .set(auth(f.teacher))
      .send({ action: "SAVE_DRAFT", manualGrades: [{ questionId: q3Id, score: 15 }] });
    expect(badScore.status).toBe(400);

    // Save draft grade: 6/10 on essay => total 16/20 => normalized 8/10
    const draftGrade = await request(app)
      .post(`/api/teacher/attempts/${attemptId}/grade`)
      .set(auth(f.teacher))
      .send({
        action: "SAVE_DRAFT",
        manualGrades: [{ questionId: q3Id, score: 6, teacherComment: "Đúng ý chính" }],
        teacherFeedback: "Nháp nhận xét chưa công bố",
      });
    expect(draftGrade.status).toBe(200);
    expect(draftGrade.body.data.status).toBe("GRADED");
    expect(draftGrade.body.data.totalScore).toBe(16);
    expect(draftGrade.body.data.normalizedScore10).toBe(8);

    // Draft grade MUST NOT be visible to Student or Parent
    const stuDraftView = await request(app)
      .get(`/api/student/attempts/${attemptId}/result`)
      .set(auth(f.student));
    expect(stuDraftView.status).toBe(200);
    expect(stuDraftView.body.data.scoreVisible).toBe(false);
    expect(stuDraftView.body.data.totalScore).toBeNull();
    expect(stuDraftView.body.data.teacherFeedback).toBe("");

    const parentDraftView = await request(app)
      .get(`/api/parent/children/${f.student._id}/assessments`)
      .set(auth(f.parent));
    expect(parentDraftView.status).toBe(200);
    expect(parentDraftView.body.data.items[0].officialResult).toBeNull();

    // 9. Bulk publish results -> now visible to Student and Parent, answers still hidden (AFTER_CLOSE)
    const bulkPub = await request(app)
      .post(`/api/teacher/assessments/${assessmentId}/publish-results`)
      .set(auth(f.teacher))
      .send({});
    expect(bulkPub.status).toBe(200);
    expect(bulkPub.body.data.publishedCount).toBe(1);

    const stuPubView = await request(app)
      .get(`/api/student/attempts/${attemptId}/result`)
      .set(auth(f.student));
    expect(stuPubView.status).toBe(200);
    expect(stuPubView.body.data.scoreVisible).toBe(true);
    expect(stuPubView.body.data.totalScore).toBe(16);
    expect(stuPubView.body.data.normalizedScore10).toBe(8);
    expect(stuPubView.body.data.answersVisible).toBe(false); // assessment still open!
    expect(stuPubView.body.data.breakdown[0].correctAnswerKey).toBeUndefined();

    // Close assessment -> now answersVisible becomes true!
    const closeRes = await request(app)
      .post(`/api/teacher/assessments/${assessmentId}/publish`)
      .set(auth(f.teacher))
      .send({ action: "CLOSE" });
    expect(closeRes.status).toBe(200);

    const stuAfterClose = await request(app)
      .get(`/api/student/attempts/${attemptId}/result`)
      .set(auth(f.student));
    expect(stuAfterClose.status).toBe(200);
    expect(stuAfterClose.body.data.answersVisible).toBe(true);
    expect(stuAfterClose.body.data.breakdown.find((b) => b.questionId === q1Id).correctAnswerKey).toBe("B");

    // 10. Edit published grade requires reason & writes GradeHistory (ASSESSMENT_ATTEMPT)
    const editNoReason = await request(app)
      .post(`/api/teacher/attempts/${attemptId}/grade`)
      .set(auth(f.teacher))
      .send({
        action: "PUBLISH",
        manualGrades: [{ questionId: q3Id, score: 8 }],
      });
    expect(editNoReason.status).toBe(400);

    const editWithReason = await request(app)
      .post(`/api/teacher/attempts/${attemptId}/grade`)
      .set(auth(f.teacher))
      .send({
        action: "PUBLISH",
        manualGrades: [{ questionId: q3Id, score: 8, teacherComment: "Bổ sung 2 điểm lập luận" }],
        teacherFeedback: "Rất tốt, trình bày rõ ràng.",
        reason: "Chấm lại sau khi rà soát tự luận",
      });
    expect(editWithReason.status).toBe(200);
    expect(editWithReason.body.data.totalScore).toBe(18);
    expect(editWithReason.body.data.normalizedScore10).toBe(9);

    const hist = await GradeHistory.find({ entityType: "ASSESSMENT_ATTEMPT", entityId: attemptId })
      .sort({ createdAt: 1 })
      .lean();
    expect(hist.length).toBeGreaterThanOrEqual(2);
    expect(hist[hist.length - 1]).toMatchObject({
      action: "SCORE_UPDATED",
      previousValue: expect.objectContaining({ totalScore: 16, normalizedScore10: 8 }),
      newValue: expect.objectContaining({ totalScore: 18, normalizedScore10: 9 }),
      reason: "Chấm lại sau khi rà soát tự luận",
    });

    // 11. Parent sees updated published score & feedback; revoking FamilyLink immediately blocks next request
    const parentPub = await request(app)
      .get(`/api/parent/children/${f.student._id}/assessments`)
      .set(auth(f.parent));
    expect(parentPub.status).toBe(200);
    expect(parentPub.body.data.items[0].officialResult).toMatchObject({
      score: 18,
      maxScore: 20,
      normalizedScore10: 9,
      teacherFeedback: "Rất tốt, trình bày rõ ràng.",
    });

    await FamilyLink.updateOne(
      { parentId: f.parent._id, studentId: f.student._id },
      { $set: { status: "REMOVED" } }
    );
    const parentRevoked = await request(app)
      .get(`/api/parent/children/${f.student._id}/assessments`)
      .set(auth(f.parent));
    expect(parentRevoked.status).toBe(404);
  });

  test("Auto-submit cron, server deadline enforcement on save/submit, and concurrency safety", async () => {
    const f = await seedAssessmentFixture();
    const createRes = await request(app)
      .post(`/api/teacher/classes/${f.cls._id}/assessments`)
      .set(auth(f.teacher))
      .send({
        title: "Kiểm tra tự động nộp",
        assessmentType: "MID_SESSION",
        sessionId: String(f.session._id),
        openAt: new Date(Date.now() - 60_000).toISOString(),
        closeAt: new Date(Date.now() + 3600_000).toISOString(),
        durationMinutes: 10,
        maxAttempts: 1,
        showResultPolicy: "IMMEDIATE_AFTER_SUBMIT",
      });
    const assessmentId = createRes.body.data.id;

    const qRes = await request(app)
      .post(`/api/teacher/assessments/${assessmentId}/questions`)
      .set(auth(f.teacher))
      .send({
        questionType: "TRUE_FALSE",
        prompt: "1 + 1 = 2",
        points: 10,
        correctAnswerKey: "TRUE",
      });
    const qId = qRes.body.data.id;

    await request(app)
      .post(`/api/teacher/assessments/${assessmentId}/publish`)
      .set(auth(f.teacher))
      .send({ action: "PUBLISH" });

    // Concurrent start requests -> only 1 IN_PROGRESS attempt created
    const [r1, r2] = await Promise.all([
      request(app).post(`/api/student/assessments/${assessmentId}/attempts`).set(auth(f.student)).send({}),
      request(app).post(`/api/student/assessments/${assessmentId}/attempts`).set(auth(f.student)).send({}),
    ]);
    expect([r1.status, r2.status].some((s) => s === 201)).toBe(true);
    const allAttempts = await AssessmentAttempt.find({ assessmentId, studentId: f.student._id }).lean();
    expect(allAttempts).toHaveLength(1);
    const attemptId = String(allAttempts[0]._id);

    // Save answer before expiry
    await request(app)
      .put(`/api/student/attempts/${attemptId}/answers`)
      .set(auth(f.student))
      .send({ answers: [{ questionId: qId, selectedKey: "TRUE" }] });

    // Force serverExpiresAt into the past
    await AssessmentAttempt.updateOne(
      { _id: attemptId },
      { $set: { serverExpiresAt: new Date(Date.now() - 5_000) } }
    );

    // Attempting to save after expiry triggers immediate auto-submit & rejects late edit
    const lateSave = await request(app)
      .put(`/api/student/attempts/${attemptId}/answers`)
      .set(auth(f.student))
      .send({ answers: [{ questionId: qId, selectedKey: "FALSE" }] });
    expect(lateSave.status).toBe(409);
    expect(lateSave.body.code).toBe("ATTEMPT_TIME_EXPIRED_AUTO_SUBMITTED");

    const finalized = await AssessmentAttempt.findById(attemptId).lean();
    expect(finalized.autoSubmitted).toBe(true);
    expect(finalized.status).toBe("PUBLISHED"); // IMMEDIATE_AFTER_SUBMIT & objective-only
    expect(finalized.totalScore).toBe(10); // kept earlier saved TRUE answer, rejected late FALSE!

    // Cron sweep on a second expired attempt is idempotent
    const create2 = await request(app)
      .post(`/api/teacher/classes/${f.cls._id}/assessments`)
      .set(auth(f.teacher))
      .send({
        title: "Kiểm tra cron quét hết hạn",
        assessmentType: "POST_SESSION",
        sessionId: String(f.session._id),
        openAt: new Date(Date.now() - 60_000).toISOString(),
        closeAt: new Date(Date.now() + 3600_000).toISOString(),
        durationMinutes: 10,
        maxAttempts: 1,
      });
    const a2Id = create2.body.data.id;
    await request(app)
      .post(`/api/teacher/assessments/${a2Id}/questions`)
      .set(auth(f.teacher))
      .send({ questionType: "TRUE_FALSE", prompt: "2 > 1", points: 5, correctAnswerKey: "TRUE" });
    // Legacy Prompt 07 fixture tests 5-point auto-submit sweep
    await Assessment.updateOne({ _id: a2Id }, { $set: { requireExactTenPoints: false } });
    await request(app)
      .post(`/api/teacher/assessments/${a2Id}/publish`)
      .set(auth(f.teacher))
      .send({ action: "PUBLISH" });

    const s2 = await request(app)
      .post(`/api/student/assessments/${a2Id}/attempts`)
      .set(auth(f.student))
      .send({});
    await AssessmentAttempt.updateOne(
      { _id: s2.body.data.attemptId },
      { $set: { serverExpiresAt: new Date(Date.now() - 10_000) } }
    );

    const sweep1 = await assessmentService.autoSubmitExpiredAttempts();
    expect(sweep1.submittedCount).toBe(1);
    const sweep2 = await assessmentService.autoSubmitExpiredAttempts();
    expect(sweep2.submittedCount).toBe(0);
  });

  test("Multi-attempt LATEST official score, ARCHIVED score retention, demo exclusion, reschedule remap & strict RBAC", async () => {
    const f = await seedAssessmentFixture();

    const createRes = await request(app)
      .post(`/api/teacher/classes/${f.cls._id}/assessments`)
      .set(auth(f.teacher))
      .send({
        title: "Kiểm tra 2 lượt",
        assessmentType: "UNIT_QUIZ",
        sessionId: String(f.session._id),
        openAt: new Date(Date.now() - 60_000).toISOString(),
        closeAt: new Date(Date.now() + 3600_000).toISOString(),
        durationMinutes: 15,
        maxAttempts: 2,
        showResultPolicy: "IMMEDIATE_AFTER_SUBMIT",
      });
    const assessmentId = createRes.body.data.id;
    const qRes = await request(app)
      .post(`/api/teacher/assessments/${assessmentId}/questions`)
      .set(auth(f.teacher))
      .send({ questionType: "TRUE_FALSE", prompt: "Trái Đất quay quanh Mặt Trời", points: 10, correctAnswerKey: "TRUE" });
    const qId = qRes.body.data.id;

    await request(app)
      .post(`/api/teacher/assessments/${assessmentId}/publish`)
      .set(auth(f.teacher))
      .send({ action: "PUBLISH" });

    // Attempt 1: correct => 10/10
    const a1 = await request(app).post(`/api/student/assessments/${assessmentId}/attempts`).set(auth(f.student)).send({});
    await request(app)
      .put(`/api/student/attempts/${a1.body.data.attemptId}/answers`)
      .set(auth(f.student))
      .send({ answers: [{ questionId: qId, selectedKey: "TRUE" }] });
    await request(app).post(`/api/student/attempts/${a1.body.data.attemptId}/submit`).set(auth(f.student)).send({});

    // Attempt 2: wrong => 0/10 (LATEST official score must be 0, NOT 10, and only 1 row!)
    const a2 = await request(app).post(`/api/student/assessments/${assessmentId}/attempts`).set(auth(f.student)).send({});
    await request(app)
      .put(`/api/student/attempts/${a2.body.data.attemptId}/answers`)
      .set(auth(f.student))
      .send({ answers: [{ questionId: qId, selectedKey: "FALSE" }] });
    await request(app).post(`/api/student/attempts/${a2.body.data.attemptId}/submit`).set(auth(f.student)).send({});

    // 3rd attempt rejected
    const a3 = await request(app).post(`/api/student/assessments/${assessmentId}/attempts`).set(auth(f.student)).send({});
    expect(a3.status).toBe(409);

    const scoresBeforeArchive = await assessmentService.getPublishedAssessmentScores(f.cls._id);
    expect(scoresBeforeArchive).toHaveLength(1);
    expect(scoresBeforeArchive[0]).toMatchObject({
      attemptNumber: 2,
      score: 0,
      maxScore: 10,
      normalizedScore10: 0,
    });

    // Archive assessment -> scores MUST still be returned!
    await request(app)
      .post(`/api/teacher/assessments/${assessmentId}/publish`)
      .set(auth(f.teacher))
      .send({ action: "ARCHIVE" });
    const scoresAfterArchive = await assessmentService.getPublishedAssessmentScores(f.cls._id);
    expect(scoresAfterArchive).toHaveLength(1);

    // Demo class is excluded from getPublishedAssessmentScores
    const demoCls = await Class.create({
      className: "Lớp Demo Kiểm tra",
      classType: "FREE",
      price: 0,
      courseId: f.course._id,
      courseTitle: f.course.title,
      subjectId: f.subject._id,
      categoryId: f.category._id,
      teacherId: f.teacher._id,
      teacherName: f.teacher.teacherProfile?.fullName || "Giáo viên Demo",
      status: "IN_PROGRESS",
      capacity: 10,
      isDemo: true,
    });
    expect(await assessmentService.getPublishedAssessmentScores(demoCls._id)).toEqual([]);

    // Reschedule makeup session preserves assessment & remaps sessionId for open assessments
    const openAssess = await Assessment.create({
      classId: f.cls._id,
      courseId: f.course._id,
      teacherId: f.teacher._id,
      sessionId: f.session._id,
      originalSessionId: f.session._id,
      title: "Đề gắn buổi 1",
      openAt: new Date(Date.now() - 60_000),
      closeAt: new Date(Date.now() + 3600_000),
      durationMinutes: 15,
      status: "PUBLISHED",
    });
    const reqReschedule = await sessionIncidentService.requestSessionReschedule(f.teacher._id, f.session._id, {
      reason: "Giáo viên bận đột xuất",
      proposedStartDatetime: new Date(Date.now() + 5 * 24 * 3600_000).toISOString(),
      proposedEndDatetime: new Date(Date.now() + 5 * 24 * 3600_000 + 90 * 60_000).toISOString(),
    });
    const reviewed = await sessionIncidentService.reviewRescheduleRequest(f.admin._id, reqReschedule._id || reqReschedule.id || reqReschedule.requestId, {
      decision: "APPROVED",
      adminNote: "Đồng ý dạy bù",
    });
    const remapped = await Assessment.findById(openAssess._id).lean();
    expect(String(remapped.sessionId)).toBe(String(reviewed.makeupSessionId));
    expect(String(remapped.originalSessionId)).toBe(String(f.session._id));

    // Strict RBAC checks
    // 1. Unauthenticated -> 401
    expect(
      (await request(app).get("/api/student/assessments").set("Authorization", "Bearer invalid-token")).status
    ).toBe(401);
    // 2. Non-enrolled student -> 403
    expect(
      (await request(app).post(`/api/student/assessments/${assessmentId}/attempts`).set(auth(f.student2))).status
    ).toBe(403);
    // 3. Other teacher -> 403
    expect(
      (await request(app).get(`/api/teacher/classes/${f.cls._id}/assessments`).set(auth(f.teacher2))).status
    ).toBe(403);
    // 4. Admin cannot call /api/teacher/* -> 403, CAN read /api/admin/* -> 200
    expect(
      (await request(app).get(`/api/teacher/classes/${f.cls._id}/assessments`).set(auth(f.admin))).status
    ).toBe(403);
    expect(
      (await request(app).get(`/api/admin/classes/${f.cls._id}/assessments`).set(auth(f.admin))).status
    ).toBe(200);
    // 5. Parent cannot start attempt -> 403
    expect(
      (await request(app).post(`/api/student/assessments/${assessmentId}/attempts`).set(auth(f.parent))).status
    ).toBe(403);
  });

  test("FIX 05: exact 10 points, serverNow on save, violations, reopen, and private Question Bank snapshots", async () => {
    const f = await seedAssessmentFixture();

    // Create new assessment (defaults to requireExactTenPoints: true)
    const createRes = await request(app)
      .post(`/api/teacher/classes/${f.cls._id}/assessments`)
      .set(auth(f.teacher))
      .send({
        title: "Kiểm tra FIX 05",
        assessmentType: "UNIT_QUIZ",
        sessionId: String(f.session._id),
        openAt: new Date(Date.now() - 60_000).toISOString(),
        closeAt: new Date(Date.now() + 3600_000).toISOString(),
        durationMinutes: 15,
        maxAttempts: 1,
      });
    expect(createRes.status).toBe(201);
    const aId = createRes.body.data.id;
    expect(createRes.body.data.requireExactTenPoints).toBe(true);

    // Create private Question Bank items
    const b1 = await request(app)
      .post("/api/teacher/question-bank")
      .set(auth(f.teacher))
      .send({
        gradeLevel: "GRADE_10",
        subjectId: f.subject._id,
        questionType: "TRUE_FALSE",
        difficulty: "EASY",
        prompt: "Trái đất hình cầu.",
        correctAnswerKey: "TRUE",
        suggestedPoints: 5,
      });
    expect(b1.status).toBe(201);
    const bankQId = b1.body.data.id;

    // Cross-teacher access is blocked (403)
    const crossEdit = await request(app)
      .patch(`/api/teacher/question-bank/${bankQId}`)
      .set(auth(f.teacher2))
      .send({ prompt: "Bị chiếm quyền" });
    expect(crossEdit.status).toBe(403);
    const crossList = await request(app)
      .get("/api/teacher/question-bank")
      .set(auth(f.teacher2));
    expect(crossList.status).toBe(200);
    expect(crossList.body.data.items.length).toBe(0);

    // Difficulty filter works
    const filtered = await request(app)
      .get("/api/teacher/question-bank?difficulty=EASY")
      .set(auth(f.teacher));
    expect(filtered.body.data.items.length).toBe(1);

    // Import 1 question with 9.5 points -> blocked from publish
    const imp1 = await request(app)
      .post(`/api/teacher/assessments/${aId}/questions/import-bank`)
      .set(auth(f.teacher))
      .send({ items: [{ questionId: bankQId, points: 9.5 }] });
    expect(imp1.status).toBe(200);
    expect(imp1.body.data.addedCount).toBe(1);

    // Modifying bank question does NOT alter snapshot already imported into assessment
    await request(app)
      .patch(`/api/teacher/question-bank/${bankQId}`)
      .set(auth(f.teacher))
      .send({ prompt: "Nội dung mới trong ngân hàng" });
    const detailAfterBankEdit = await request(app)
      .get(`/api/teacher/assessments/${aId}`)
      .set(auth(f.teacher));
    expect(detailAfterBankEdit.body.data.questions[0].prompt).toBe("Trái đất hình cầu.");

    const pub95 = await request(app)
      .post(`/api/teacher/assessments/${aId}/publish`)
      .set(auth(f.teacher))
      .send({ action: "PUBLISH" });
    expect(pub95.status).toBe(409);
    expect(pub95.body.code).toBe("ASSESSMENT_TOTAL_POINTS_NOT_TEN");

    // Adding 1 more point -> 10.5 -> still blocked
    const qExtra = await request(app)
      .post(`/api/teacher/assessments/${aId}/questions`)
      .set(auth(f.teacher))
      .send({ questionType: "TRUE_FALSE", prompt: "1 + 1 = 2", points: 1, correctAnswerKey: "TRUE" });
    const pub105 = await request(app)
      .post(`/api/teacher/assessments/${aId}/publish`)
      .set(auth(f.teacher))
      .send({ action: "PUBLISH" });
    expect(pub105.status).toBe(409);
    expect(pub105.body.code).toBe("ASSESSMENT_TOTAL_POINTS_NOT_TEN");

    // Adjusting extra question to 0.5 -> exactly 10.0 -> publish succeeds!
    await request(app)
      .patch(`/api/teacher/assessments/${aId}/questions/${qExtra.body.data.id}`)
      .set(auth(f.teacher))
      .send({ points: 0.5 });
    const pub10 = await request(app)
      .post(`/api/teacher/assessments/${aId}/publish`)
      .set(auth(f.teacher))
      .send({ action: "PUBLISH" });
    expect(pub10.status).toBe(200);
    expect(pub10.body.data.status).toBe("PUBLISHED");

    // Start attempt -> save answers returns valid serverNow & serverExpiresAt (fixes NaN:NaN)
    const startRes = await request(app)
      .post(`/api/student/assessments/${aId}/attempts`)
      .set(auth(f.student))
      .send({});
    expect(startRes.status).toBe(201);
    const attemptId = startRes.body.data.attemptId;
    const firstQId = startRes.body.data.questions[0].questionId;

    const saveRes = await request(app)
      .put(`/api/student/attempts/${attemptId}/answers`)
      .set(auth(f.student))
      .send({ answers: [{ questionId: firstQId, selectedKey: "TRUE" }] });
    expect(saveRes.status).toBe(200);
    expect(Number.isFinite(new Date(saveRes.body.data.serverNow).getTime())).toBe(true);
    expect(Number.isFinite(new Date(saveRes.body.data.serverExpiresAt).getTime())).toBe(true);

    // Record tab switch & fullscreen exit violations with 5s dedupe
    const v1 = await request(app)
      .post(`/api/student/attempts/${attemptId}/violations`)
      .set(auth(f.student))
      .send({ type: "TAB_SWITCH" });
    expect(v1.status).toBe(200);
    expect(v1.body.data.recorded).toBe(true);
    expect(v1.body.data.tabSwitchCount).toBe(1);

    const v2 = await request(app)
      .post(`/api/student/attempts/${attemptId}/violations`)
      .set(auth(f.student))
      .send({ type: "TAB_SWITCH" });
    expect(v2.body.data.deduped).toBe(true);
    expect(v2.body.data.tabSwitchCount).toBe(1);

    const v3 = await request(app)
      .post(`/api/student/attempts/${attemptId}/violations`)
      .set(auth(f.student))
      .send({ type: "FULLSCREEN_EXIT" });
    expect(v3.body.data.recorded).toBe(true);
    expect(v3.body.data.fullscreenExitCount).toBe(1);

    // Close and Reopen assessment preserves attempts & records reopenHistory
    await request(app)
      .post(`/api/teacher/assessments/${aId}/publish`)
      .set(auth(f.teacher))
      .send({ action: "CLOSE" });
    const reopenRes = await request(app)
      .post(`/api/teacher/assessments/${aId}/reopen`)
      .set(auth(f.teacher))
      .send({
        openAt: new Date().toISOString(),
        closeAt: new Date(Date.now() + 86_400_000).toISOString(),
        note: "Mở thêm thời gian cho học sinh vắng",
      });
    expect(reopenRes.status).toBe(200);
    expect(reopenRes.body.data.status).toBe("PUBLISHED");
    expect(reopenRes.body.data.reopenHistory.length).toBe(1);
    const attemptStillExists = await AssessmentAttempt.findById(attemptId).lean();
    expect(attemptStillExists).not.toBeNull();
    expect(attemptStillExists.tabSwitchCount).toBe(1);
    expect(attemptStillExists.fullscreenExitCount).toBe(1);

    // Clone & archive bank question
    const cloneRes = await request(app)
      .post(`/api/teacher/question-bank/${bankQId}/clone`)
      .set(auth(f.teacher))
      .send({});
    expect(cloneRes.status).toBe(201);
    const archiveRes = await request(app)
      .post(`/api/teacher/question-bank/${bankQId}/archive`)
      .set(auth(f.teacher))
      .send({ archived: true });
    expect(archiveRes.status).toBe(200);
    expect(archiveRes.body.data.archivedAt).not.toBeNull();
  });

  it("FIX 13: enforces 10-min past openAt, 24h max window, 1-180 min duration (<= window), and 1-3 attempts", async () => {
    const f = await seedAssessmentFixture();
    const nowMs = Date.now();
    const base = {
      title: "FIX 13 Check",
      assessmentType: "UNIT_QUIZ",
      sessionId: String(f.session._id),
      openAt: new Date(nowMs - 10 * 60_000).toISOString(),
      closeAt: new Date(nowMs - 10 * 60_000 + 24 * 3600_000).toISOString(),
      durationMinutes: 180,
      maxAttempts: 3,
    };

    // Valid: -10m openAt, 24h window, 180m duration, 3 attempts
    const validMax = await request(app)
      .post(`/api/teacher/classes/${f.cls._id}/assessments`)
      .set(auth(f.teacher))
      .send(base);
    expect(validMax.status).toBe(201);

    // Valid: 1 min duration, 1 attempt
    const validMin = await request(app)
      .post(`/api/teacher/classes/${f.cls._id}/assessments`)
      .set(auth(f.teacher))
      .send({
        ...base,
        openAt: new Date(nowMs).toISOString(),
        closeAt: new Date(nowMs + 5 * 60_000).toISOString(),
        durationMinutes: 1,
        maxAttempts: 1,
      });
    expect(validMin.status).toBe(201);

    // Invalid: openAt > 10m in past
    const tooOld = await request(app)
      .post(`/api/teacher/classes/${f.cls._id}/assessments`)
      .set(auth(f.teacher))
      .send({ ...base, openAt: new Date(nowMs - 11 * 60_000).toISOString() });
    expect(tooOld.status).toBe(400);

    // Invalid: closeAt > 24h after openAt
    const tooLongWindow = await request(app)
      .post(`/api/teacher/classes/${f.cls._id}/assessments`)
      .set(auth(f.teacher))
      .send({
        ...base,
        openAt: new Date(nowMs).toISOString(),
        closeAt: new Date(nowMs + 25 * 3600_000).toISOString(),
      });
    expect(tooLongWindow.status).toBe(400);

    // Invalid: duration 0, 181, or > window
    for (const badDur of [0, 181]) {
      const r = await request(app)
        .post(`/api/teacher/classes/${f.cls._id}/assessments`)
        .set(auth(f.teacher))
        .send({ ...base, durationMinutes: badDur });
      expect(r.status).toBe(400);
    }
    const durExceedsWindow = await request(app)
      .post(`/api/teacher/classes/${f.cls._id}/assessments`)
      .set(auth(f.teacher))
      .send({
        ...base,
        openAt: new Date(nowMs).toISOString(),
        closeAt: new Date(nowMs + 20 * 60_000).toISOString(),
        durationMinutes: 30,
      });
    expect(durExceedsWindow.status).toBe(400);

    // Invalid: maxAttempts 0 or 4
    for (const badAtt of [0, 4]) {
      const r = await request(app)
        .post(`/api/teacher/classes/${f.cls._id}/assessments`)
        .set(auth(f.teacher))
        .send({ ...base, maxAttempts: badAtt });
      expect(r.status).toBe(400);
    }
  });

  test("FIX 17: Question bank classification by gradeLevel & subjectId, bulk-classify, and locked assessment scope", async () => {
    const f = await seedAssessmentFixture();

    const nguVan = await Subject.create({
      categoryId: f.category._id,
      categoryName: f.category.name,
      name: "Ngữ văn",
      slug: `ngu-van-fix17-${Date.now()}`,
      status: "ACTIVE",
      createdBy: f.admin._id,
    });

    // Authorize f.teacher for Ngữ văn (GRADE_6 & GRADE_7) and f.subject (GRADE_6)
    await TeacherSubjectAuthorization.create([
      {
        teacherId: f.teacher._id,
        subjectId: nguVan._id,
        categoryId: f.category._id,
        gradeLevel: "GRADE_6",
        level: "BEGINNER",
        status: "APPROVED",
        createdBy: f.admin._id,
      },
      {
        teacherId: f.teacher._id,
        subjectId: nguVan._id,
        categoryId: f.category._id,
        gradeLevel: "GRADE_7",
        level: "BEGINNER",
        status: "APPROVED",
        createdBy: f.admin._id,
      },
      {
        teacherId: f.teacher._id,
        subjectId: f.subject._id,
        categoryId: f.category._id,
        gradeLevel: "GRADE_6",
        level: "BEGINNER",
        status: "APPROVED",
        createdBy: f.admin._id,
      },
    ]);

    // Create a Grade 6 Ngữ văn course & class + assessment
    const course6 = await Course.create({
      subjectId: nguVan._id,
      subjectName: nguVan.name,
      categoryId: f.category._id,
      categoryName: f.category.name,
      title: "Ngữ văn 6 Cơ bản",
      slug: `ngu-van-6-${Date.now()}`,
      level: "BEGINNER",
      gradeLevel: "GRADE_6",
      status: "ACTIVE",
      createdBy: f.admin._id,
    });
    const cls6 = await Class.create({
      className: "Ngữ văn 6A",
      classType: "FREE",
      price: 0,
      courseId: course6._id,
      courseTitle: course6.title,
      subjectId: nguVan._id,
      categoryId: f.category._id,
      gradeLevel: "GRADE_6",
      teacherId: f.teacher._id,
      teacherName: "Giáo viên Kiểm tra",
      status: "IN_PROGRESS",
      capacity: 20,
      enrolledCount: 1,
      startDate: new Date(Date.now() - 2 * 24 * 3600_000),
      endDate: new Date(Date.now() + 30 * 24 * 3600_000),
    });

    const session6 = await Session.create({
      classId: cls6._id,
      className: cls6.className,
      teacherId: f.teacher._id,
      title: "Buổi 1 Ngữ văn 6",
      sessionNumber: 1,
      startDatetime: new Date(Date.now() + 3600_000),
      endDatetime: new Date(Date.now() + 2 * 3600_000),
      status: "SCHEDULED",
    });

    const a6Res = await request(app)
      .post(`/api/teacher/classes/${cls6._id}/assessments`)
      .set(auth(f.teacher))
      .send({
        title: "Kiểm tra Ngữ văn 6",
        assessmentType: "UNIT_QUIZ",
        sessionId: String(session6._id),
        openAt: new Date(Date.now() + 60_000).toISOString(),
        closeAt: new Date(Date.now() + 2 * 3600_000).toISOString(),
        durationMinutes: 15,
        maxAttempts: 1,
      });
    expect(a6Res.status).toBe(201);
    const a6Id = a6Res.body.data.id;

    // Assessment detail exposes classGradeLevel & classSubjectName
    const a6Detail = await request(app)
      .get(`/api/teacher/assessments/${a6Id}`)
      .set(auth(f.teacher));
    expect(a6Detail.status).toBe(200);
    expect(a6Detail.body.data.classGradeLevel).toBe("GRADE_6");
    expect(a6Detail.body.data.classSubjectName).toBe("Ngữ văn");

    // 1. Teacher creates questions in authorized grades/subjects
    const q6Van = await request(app)
      .post("/api/teacher/question-bank")
      .set(auth(f.teacher))
      .send({
        gradeLevel: "GRADE_6",
        subjectId: nguVan._id,
        questionType: "TRUE_FALSE",
        difficulty: "EASY",
        prompt: "Thánh Gióng thuộc thể loại truyền thuyết.",
        correctAnswerKey: "TRUE",
        suggestedPoints: 5,
      });
    expect(q6Van.status).toBe(201);
    expect(q6Van.body.data.gradeLevel).toBe("GRADE_6");
    expect(q6Van.body.data.subjectName).toBe("Ngữ văn");

    const q7Van = await request(app)
      .post("/api/teacher/question-bank")
      .set(auth(f.teacher))
      .send({
        gradeLevel: "GRADE_7",
        subjectId: nguVan._id,
        questionType: "TRUE_FALSE",
        difficulty: "MEDIUM",
        prompt: "Bài thơ Cảnh khuya do Hồ Chí Minh sáng tác.",
        correctAnswerKey: "TRUE",
        suggestedPoints: 5,
      });
    expect(q7Van.status).toBe(201);

    const q6Toan = await request(app)
      .post("/api/teacher/question-bank")
      .set(auth(f.teacher))
      .send({
        gradeLevel: "GRADE_6",
        subjectId: f.subject._id,
        questionType: "TRUE_FALSE",
        difficulty: "EASY",
        prompt: "Số nguyên tố nhỏ nhất là 2.",
        correctAnswerKey: "TRUE",
        suggestedPoints: 5,
      });
    expect(q6Toan.status).toBe(201);

    // Unauthorized grade is blocked (403)
    const unauthGrade = await request(app)
      .post("/api/teacher/question-bank")
      .set(auth(f.teacher))
      .send({
        gradeLevel: "GRADE_12",
        subjectId: nguVan._id,
        questionType: "TRUE_FALSE",
        difficulty: "EASY",
        prompt: "Câu hỏi lớp 12 trái phép",
        correctAnswerKey: "TRUE",
        suggestedPoints: 2,
      });
    expect(unauthGrade.status).toBe(403);

    // Missing gradeLevel/subjectId on new bank question is blocked (400)
    const missingClassif = await request(app)
      .post("/api/teacher/question-bank")
      .set(auth(f.teacher))
      .send({
        questionType: "TRUE_FALSE",
        difficulty: "EASY",
        prompt: "Thiếu phân loại",
        correctAnswerKey: "TRUE",
        suggestedPoints: 2,
      });
    expect(missingClassif.status).toBe(400);

    // 2. Legacy unclassified question + another teacher's Grade 6 Ngữ văn question
    const legacyUnclassified = await TeacherQuestion.create({
      teacherId: f.teacher._id,
      gradeLevel: null,
      subjectId: null,
      questionType: "TRUE_FALSE",
      difficulty: "EASY",
      prompt: "Câu hỏi lịch sử chưa phân loại",
      options: [{ key: "TRUE", text: "Đúng" }, { key: "FALSE", text: "Sai" }],
      correctAnswerKey: "TRUE",
      suggestedPoints: 2,
    });
    const otherTeacherQ6 = await TeacherQuestion.create({
      teacherId: f.teacher2._id,
      gradeLevel: "GRADE_6",
      subjectId: nguVan._id,
      questionType: "TRUE_FALSE",
      difficulty: "EASY",
      prompt: "Câu hỏi lớp 6 của giáo viên khác",
      options: [{ key: "TRUE", text: "Đúng" }, { key: "FALSE", text: "Sai" }],
      correctAnswerKey: "TRUE",
      suggestedPoints: 5,
    });

    // Summary shows folders per grade + unclassifiedCount
    const summaryRes = await request(app)
      .get("/api/teacher/question-bank/summary")
      .set(auth(f.teacher));
    expect(summaryRes.status).toBe(200);
    expect(summaryRes.body.data.unclassifiedCount).toBe(1);
    const folder6 = summaryRes.body.data.gradeFolders.find((g) => g.gradeLevel === "GRADE_6");
    const folder7 = summaryRes.body.data.gradeFolders.find((g) => g.gradeLevel === "GRADE_7");
    expect(folder6.count).toBe(2);
    expect(folder7.count).toBe(1);

    // Filtering by gradeLevel + subjectId + UNCLASSIFIED works
    const listGrade6Van = await request(app)
      .get(`/api/teacher/question-bank?gradeLevel=GRADE_6&subjectId=${nguVan._id}`)
      .set(auth(f.teacher));
    expect(listGrade6Van.status).toBe(200);
    expect(listGrade6Van.body.data.items.map((i) => i.id)).toEqual([q6Van.body.data.id]);

    const listUnclassified = await request(app)
      .get("/api/teacher/question-bank?gradeLevel=UNCLASSIFIED")
      .set(auth(f.teacher));
    expect(listUnclassified.status).toBe(200);
    expect(listUnclassified.body.data.items.map((i) => i.id)).toEqual([String(legacyUnclassified._id)]);

    // 3. Locked Assessment Picker API ignores spoofed gradeLevel/subjectId & returns ONLY Grade 6 Ngữ văn of f.teacher
    const pickerRes = await request(app)
      .get(`/api/teacher/question-bank?assessmentId=${a6Id}&gradeLevel=GRADE_7&subjectId=${f.subject._id}`)
      .set(auth(f.teacher));
    expect(pickerRes.status).toBe(200);
    expect(pickerRes.body.data.lockedScope.gradeLevel).toBe("GRADE_6");
    expect(pickerRes.body.data.items.map((i) => i.id)).toEqual([q6Van.body.data.id]);

    // 4. Direct import-bank API rejects wrong grade, wrong subject, unclassified, and other teacher's questions
    const impWrongGrade = await request(app)
      .post(`/api/teacher/assessments/${a6Id}/questions/import-bank`)
      .set(auth(f.teacher))
      .send({ items: [{ questionId: q7Van.body.data.id, points: 5 }] });
    expect(impWrongGrade.status).toBe(400);

    const impWrongSubject = await request(app)
      .post(`/api/teacher/assessments/${a6Id}/questions/import-bank`)
      .set(auth(f.teacher))
      .send({ items: [{ questionId: q6Toan.body.data.id, points: 5 }] });
    expect(impWrongSubject.status).toBe(400);

    const impUnclassified = await request(app)
      .post(`/api/teacher/assessments/${a6Id}/questions/import-bank`)
      .set(auth(f.teacher))
      .send({ items: [{ questionId: String(legacyUnclassified._id), points: 5 }] });
    expect(impUnclassified.status).toBe(400);

    const impOtherTeacher = await request(app)
      .post(`/api/teacher/assessments/${a6Id}/questions/import-bank`)
      .set(auth(f.teacher))
      .send({ items: [{ questionId: String(otherTeacherQ6._id), points: 5 }] });
    expect(impOtherTeacher.status).toBe(403);

    // Valid import succeeds & preserves snapshot after bank edit
    const impValid = await request(app)
      .post(`/api/teacher/assessments/${a6Id}/questions/import-bank`)
      .set(auth(f.teacher))
      .send({ items: [{ questionId: q6Van.body.data.id, points: 5 }] });
    expect(impValid.status).toBe(200);
    expect(impValid.body.data.addedCount).toBe(1);

    await request(app)
      .patch(`/api/teacher/question-bank/${q6Van.body.data.id}`)
      .set(auth(f.teacher))
      .send({ prompt: "Nội dung đã chỉnh sửa trong ngân hàng" });
    const a6AfterEdit = await request(app)
      .get(`/api/teacher/assessments/${a6Id}`)
      .set(auth(f.teacher));
    expect(a6AfterEdit.body.data.questions[0].prompt).toBe("Thánh Gióng thuộc thể loại truyền thuyết.");

    // 5. Save question from assessment into bank auto-assigns class gradeLevel & subjectId (ignores spoofed grade)
    const savedFromAssessment = await request(app)
      .post("/api/teacher/question-bank")
      .set(auth(f.teacher))
      .send({
        assessmentId: a6Id,
        gradeLevel: "GRADE_7",
        subjectId: f.subject._id,
        questionType: "TRUE_FALSE",
        difficulty: "MEDIUM",
        prompt: "Câu hỏi lưu từ đề Ngữ văn 6",
        correctAnswerKey: "FALSE",
        suggestedPoints: 5,
      });
    expect(savedFromAssessment.status).toBe(201);
    expect(savedFromAssessment.body.data.gradeLevel).toBe("GRADE_6");
    expect(savedFromAssessment.body.data.subjectId).toBe(String(nguVan._id));

    // 6. Bulk-classify historical unclassified question into Grade 6 Ngữ văn
    const bulkRes = await request(app)
      .post("/api/teacher/question-bank/bulk-classify")
      .set(auth(f.teacher))
      .send({
        questionIds: [String(legacyUnclassified._id)],
        gradeLevel: "GRADE_6",
        subjectId: nguVan._id,
      });
    expect(bulkRes.status).toBe(200);
    expect(bulkRes.body.data.updatedCount).toBe(1);

    const summaryAfterBulk = await request(app)
      .get("/api/teacher/question-bank/summary")
      .set(auth(f.teacher));
    expect(summaryAfterBulk.body.data.unclassifiedCount).toBe(0);
  });

  test("FIX 17.1: AI question generation, CSV/XLSX import with per-row errors, idempotent batch commit, and 4-method assessment assembly", async () => {
    const f = await seedAssessmentFixture();
    const aiProvider = require("../src/services/aiProvider");
    const { buildXlsxBuffer } = require("../src/utils/xlsxBuilder");

    // Authorize f.teacher for GRADE_10 + f.subject
    await TeacherSubjectAuthorization.create({
      teacherId: f.teacher._id,
      subjectId: f.subject._id,
      categoryId: f.category._id,
      gradeLevel: "GRADE_10",
      level: "BEGINNER",
      status: "APPROVED",
      createdBy: f.admin._id,
    });

    // Create a DRAFT assessment for f.cls (GRADE_10, f.subject)
    const aRes = await request(app)
      .post(`/api/teacher/classes/${f.cls._id}/assessments`)
      .set(auth(f.teacher))
      .send({
        title: "Đề kiểm tra tổng hợp 4 phương thức (FIX 17.1)",
        assessmentType: "UNIT_QUIZ",
        sessionId: String(f.session._id),
        openAt: new Date(Date.now() + 60_000).toISOString(),
        closeAt: new Date(Date.now() + 2 * 3600_000).toISOString(),
        durationMinutes: 30,
        maxAttempts: 2,
      });
    expect(aRes.status).toBe(201);
    const aId = aRes.body.data.id;

    // 1. Method 1: Manual question (2.5 pts)
    const manualRes = await request(app)
      .post(`/api/teacher/assessments/${aId}/questions`)
      .set(auth(f.teacher))
      .send({
        questionType: "TRUE_FALSE",
        difficulty: "EASY",
        prompt: "Câu 1 thủ công: Hàm số bậc nhất có đồ thị là đường thẳng.",
        correctAnswerKey: "TRUE",
        points: 2.5,
      });
    expect(manualRes.status).toBe(201);

    // 2. Method 2: From Question Bank (2.5 pts)
    const bankQ = await request(app)
      .post("/api/teacher/question-bank")
      .set(auth(f.teacher))
      .send({
        gradeLevel: "GRADE_10",
        subjectId: f.subject._id,
        questionType: "TRUE_FALSE",
        difficulty: "EASY",
        prompt: "Câu 2 từ ngân hàng: Tập xác định của đa thức là R.",
        correctAnswerKey: "TRUE",
        suggestedPoints: 2.5,
      });
    expect(bankQ.status).toBe(201);
    const impBank = await request(app)
      .post(`/api/teacher/assessments/${aId}/questions/import-bank`)
      .set(auth(f.teacher))
      .send({ items: [{ questionId: bankQ.body.data.id, points: 2.5 }] });
    expect(impBank.status).toBe(200);
    expect(impBank.body.data.addedCount).toBe(1);

    // 3. Method 3: AI Question Generation (mocked/sandbox -> preview only, never auto-saves/publishes)
    // Cap > 30 rejected
    const aiTooMany = await request(app)
      .post("/api/teacher/question-bank/ai-generate")
      .set(auth(f.teacher))
      .send({
        assessmentId: aId,
        topic: "Hàm số bậc hai",
        questionTypes: ["SINGLE_CHOICE"],
        counts: { easy: 15, medium: 10, hard: 6 },
      });
    expect(aiTooMany.status).toBe(400);

    // AI returning malformed data does not corrupt the in-progress assessment
    const spyBad = jest.spyOn(aiProvider, "generateJson").mockResolvedValueOnce({
      questions: [{ questionType: "INVALID_TYPE", prompt: "" }],
    });
    const aiMalformed = await request(app)
      .post("/api/teacher/question-bank/ai-generate")
      .set(auth(f.teacher))
      .send({
        assessmentId: aId,
        topic: "Hàm số bậc hai",
        questionTypes: ["SINGLE_CHOICE"],
        counts: { easy: 1, medium: 0, hard: 0 },
      });
    spyBad.mockRestore();
    expect(aiMalformed.status).toBe(502);

    // Existing 2 questions in assessment are untouched
    const detailAfterAiErr = await request(app)
      .get(`/api/teacher/assessments/${aId}`)
      .set(auth(f.teacher));
    expect(detailAfterAiErr.body.data.questions.length).toBe(2);
    expect(detailAfterAiErr.body.data.status).toBe("DRAFT");

    // Valid AI generation (SANDBOX mode, locked to GRADE_10 even if client tries GRADE_6)
    const aiGen = await request(app)
      .post("/api/teacher/question-bank/ai-generate")
      .set(auth(f.teacher))
      .send({
        assessmentId: aId,
        gradeLevel: "GRADE_6",
        topic: "Hàm số bậc hai",
        questionTypes: ["SINGLE_CHOICE", "SHORT_ANSWER"],
        counts: { easy: 1, medium: 1, hard: 0 },
      });
    expect(aiGen.status).toBe(200);
    expect(aiGen.body.data.scope.gradeLevel).toBe("GRADE_10");
    expect(aiGen.body.data.generatedCount).toBe(2);
    expect(aiGen.body.data.questions.length).toBe(2);

    // Commit 1 AI question (2.5 pts) with saveToBank: true
    const aiQToCommit = { ...aiGen.body.data.questions[0], suggestedPoints: 2.5 };
    const commitAi = await request(app)
      .post("/api/teacher/question-bank/batch-commit")
      .set(auth(f.teacher))
      .send({
        assessmentId: aId,
        saveToBank: true,
        questions: [aiQToCommit],
      });
    expect(commitAi.status).toBe(200);
    expect(commitAi.body.data.addedToAssessmentCount).toBe(1);
    expect(commitAi.body.data.addedToBankCount).toBe(1);
    expect(commitAi.body.data.gradeLevel).toBe("GRADE_10");

    // Resending the exact same batch-commit request does NOT save duplicates!
    const commitAiRetry = await request(app)
      .post("/api/teacher/question-bank/batch-commit")
      .set(auth(f.teacher))
      .send({
        assessmentId: aId,
        saveToBank: true,
        questions: [aiQToCommit],
      });
    expect(commitAiRetry.status).toBe(200);
    expect(commitAiRetry.body.data.addedToAssessmentCount).toBe(0);
    expect(commitAiRetry.body.data.addedToBankCount).toBe(0);
    expect(commitAiRetry.body.data.skippedDuplicateCount).toBe(1);

    // Cross-teacher cannot commit into f.teacher's assessment (403)
    const crossCommit = await request(app)
      .post("/api/teacher/question-bank/batch-commit")
      .set(auth(f.teacher2))
      .send({
        assessmentId: aId,
        questions: [aiQToCommit],
      });
    expect(crossCommit.status).toBe(403);

    // 4. Method 4: Download CSV & XLSX templates + Preview CSV (UTF-8 BOM) with mixed valid/error/HTML/dup rows
    const tplCsv = await request(app)
      .get("/api/teacher/question-bank/import-template?format=csv")
      .set(auth(f.teacher));
    expect(tplCsv.status).toBe(200);
    expect(tplCsv.headers["content-type"]).toContain("text/csv");

    const tplXlsx = await request(app)
      .get("/api/teacher/question-bank/import-template?format=xlsx")
      .set(auth(f.teacher));
    expect(tplXlsx.status).toBe(200);
    expect(tplXlsx.headers["content-type"]).toContain("spreadsheetml");

    const csvContent =
      "\uFEFFLoại câu hỏi,Nội dung câu hỏi,Đáp án A,Đáp án B,Đáp án C,Đáp án D,Đáp án đúng,Lời giải,Độ khó,Điểm gợi ý\r\n" +
      "SINGLE_CHOICE,Câu 4 từ CSV: Đỉnh parabol y = x^2 ở đâu?,(0;0),(1;1),(0;1),(1;0),A,Đỉnh ở gốc tọa độ,EASY,2.5\r\n" +
      "SINGLE_CHOICE,Câu 4 từ CSV: Đỉnh parabol y = x^2 ở đâu?,(0;0),(1;1),,,A,Trùng dòng trên,EASY,1\r\n" +
      "SINGLE_CHOICE,Câu lỗi thiếu đáp án đúng,A1,B1,,,Z,Sai đáp án,HARD,1\r\n" +
      "TRUE_FALSE,<script>alert(1)</script> Nội dung XSS,,,,,TRUE,Nguy hiểm,EASY,1\r\n" +
      "SHORT_ANSWER,Câu tự luận hợp lệ không cần A-D,,,,,Nêu định nghĩa và ví dụ,Gợi ý chấm,MEDIUM,1\r\n" +
      "TRUE_FALSE,Câu lỗi độ khó,,,,,TRUE,Giải thích,SUPER_HARD,1\r\n";

    const csvPreview = await request(app)
      .post("/api/teacher/question-bank/import-preview")
      .set(auth(f.teacher))
      .field("assessmentId", aId)
      .attach("file", Buffer.from(csvContent, "utf8"), "cau-hoi.csv");
    expect(csvPreview.status).toBe(200);
    expect(csvPreview.body.data.totalRows).toBe(6);
    expect(csvPreview.body.data.validCount).toBe(2);
    expect(csvPreview.body.data.errorCount).toBe(4);
    expect(csvPreview.body.data.duplicateCount).toBe(1);
    expect(csvPreview.body.data.errors.map((e) => e.rowNumber)).toEqual([3, 4, 5, 7]);

    // XLSX preview works using buildXlsxBuffer
    const xlsxBuf = buildXlsxBuffer("CauHoi", [
      ["Loại câu hỏi", "Nội dung câu hỏi", "Đáp án A", "Đáp án B", "Đáp án C", "Đáp án D", "Đáp án đúng", "Lời giải", "Độ khó", "Điểm gợi ý"],
      ["SINGLE_CHOICE", "Câu 4 từ XLSX: Giá trị lớn nhất của -x^2 là?", "0", "1", "-1", "2", "A", "Vì -x^2 <= 0", "EASY", 2.5],
    ]);
    const xlsxPreview = await request(app)
      .post("/api/teacher/question-bank/import-preview")
      .set(auth(f.teacher))
      .field("assessmentId", aId)
      .attach("file", xlsxBuf, "cau-hoi.xlsx");
    expect(xlsxPreview.status).toBe(200);
    expect(xlsxPreview.body.data.validCount).toBe(1);
    expect(xlsxPreview.body.data.errorCount).toBe(0);

    // Reject unsupported file extension (.xlsm)
    const badExt = await request(app)
      .post("/api/teacher/question-bank/import-preview")
      .set(auth(f.teacher))
      .field("assessmentId", aId)
      .attach("file", Buffer.from("fake"), "macro.xlsm");
    expect(badExt.status).toBe(400);

    // Commit the 1 valid XLSX question (2.5 pts) -> total becomes 2.5 + 2.5 + 2.5 + 2.5 = 10 pts!
    const commitXlsx = await request(app)
      .post("/api/teacher/question-bank/batch-commit")
      .set(auth(f.teacher))
      .send({
        assessmentId: aId,
        saveToBank: true,
        questions: xlsxPreview.body.data.validQuestions,
      });
    expect(commitXlsx.status).toBe(200);
    expect(commitXlsx.body.data.addedToAssessmentCount).toBe(1);
    expect(commitXlsx.body.data.totalPoints).toBe(10);
    expect(commitXlsx.body.data.questionCount).toBe(4);

    // Still DRAFT (never auto-published), now publishes cleanly with exact 10 points!
    const detailBeforePub = await request(app)
      .get(`/api/teacher/assessments/${aId}`)
      .set(auth(f.teacher));
    expect(detailBeforePub.body.data.status).toBe("DRAFT");

    const pubRes = await request(app)
      .post(`/api/teacher/assessments/${aId}/publish`)
      .set(auth(f.teacher))
      .send({ action: "PUBLISH" });
    expect(pubRes.status).toBe(200);
    expect(pubRes.body.data.status).toBe("PUBLISHED");
  });

  test("FIX 17.2: Blocks course-wide assessment creation, requires valid sessionId in class, preserves historical course-wide assessments", async () => {
    const f = await seedAssessmentFixture();
    const baseWindow = {
      openAt: new Date(Date.now() + 60_000).toISOString(),
      closeAt: new Date(Date.now() + 2 * 3600_000).toISOString(),
      durationMinutes: 30,
      maxAttempts: 1,
    };

    // 1. Creating assessment without sessionId or with null/empty sessionId is rejected (400)
    for (const badSession of [undefined, null, ""]) {
      const payload = { title: "Kiểm tra toàn khóa", assessmentType: "FINAL_EXAM", ...baseWindow };
      if (badSession !== undefined) payload.sessionId = badSession;
      const res = await request(app)
        .post(`/api/teacher/classes/${f.cls._id}/assessments`)
        .set(auth(f.teacher))
        .send(payload);
      expect(res.status).toBe(400);
    }

    // 2. Creating assessment with a sessionId belonging to another class is rejected (400)
    const otherSession = await Session.create({
      classId: new mongoose.Types.ObjectId(),
      className: "Lớp khác",
      teacherId: f.teacher._id,
      title: "Buổi của lớp khác",
      sessionNumber: 1,
      startDatetime: new Date(Date.now() + 3600_000),
      endDatetime: new Date(Date.now() + 2 * 3600_000),
      status: "SCHEDULED",
    });
    const wrongClassSession = await request(app)
      .post(`/api/teacher/classes/${f.cls._id}/assessments`)
      .set(auth(f.teacher))
      .send({
        title: "Sai lớp",
        assessmentType: "FINAL_EXAM",
        sessionId: String(otherSession._id),
        ...baseWindow,
      });
    expect(wrongClassSession.status).toBe(400);

    // 3. Creating FINAL_EXAM inside a valid session of the class succeeds (201)
    const validSessionExam = await request(app)
      .post(`/api/teacher/classes/${f.cls._id}/assessments`)
      .set(auth(f.teacher))
      .send({
        title: "Kiểm tra cuối khóa (tại buổi học)",
        assessmentType: "FINAL_EXAM",
        sessionId: String(f.session._id),
        ...baseWindow,
      });
    expect(validSessionExam.status).toBe(201);
    expect(validSessionExam.body.data.sessionId).toBe(String(f.session._id));

    // Detaching sessionId on update is blocked (400)
    const detachRes = await request(app)
      .patch(`/api/teacher/assessments/${validSessionExam.body.data.id}`)
      .set(auth(f.teacher))
      .send({ sessionId: null });
    expect(detachRes.status).toBe(400);

    // 4. Historical course-wide assessment (sessionId: null already in DB) is preserved in class overview & editable
    const legacy = await Assessment.create({
      classId: f.cls._id,
      courseId: f.course._id,
      teacherId: f.teacher._id,
      sessionId: null,
      assessmentType: "FINAL_EXAM",
      title: "Đề toàn khóa lịch sử",
      openAt: new Date(Date.now() + 60_000),
      closeAt: new Date(Date.now() + 2 * 3600_000),
      durationMinutes: 45,
      maxAttempts: 1,
      status: "PUBLISHED",
      totalPoints: 10,
      questionCount: 1,
    });
    const overview = await request(app)
      .get(`/api/teacher/classes/${f.cls._id}/assessments`)
      .set(auth(f.teacher));
    expect(overview.status).toBe(200);
    const legacyItem = overview.body.data.items.find((i) => i.id === String(legacy._id));
    expect(legacyItem).toBeTruthy();
    expect(legacyItem.sessionId).toBeNull();
  });
});
