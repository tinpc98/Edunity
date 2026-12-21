const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const mongoose = require("mongoose");
const request = require("supertest");
const app = require("../src/app");
const {
  Assignment,
  AssignmentSubmission,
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
  User,
} = require("../src/models");
const { signAccessToken } = require("../src/utils/jwt");
const { connectDB, clearDB, syncIndexes, disconnectDB } = require("./helpers/db");
const { seedActorsAndCatalog } = require("./helpers/financialFixtures");
const sessionService = require("../src/services/sessionService");
const assignmentService = require("../src/services/assignmentService");

const PNG_BYTES = Buffer.from([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
  0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44, 0x52,
  0x00, 0x00, 0x00, 0x01, 0x00, 0x00, 0x00, 0x01,
  0x08, 0x06, 0x00, 0x00, 0x00, 0x1f, 0x15, 0xc4,
]);
const PDF_BYTES = Buffer.from("%PDF-1.4\n1 0 obj\n<<>>\nendobj\n%%EOF\n");
const JPG_BYTES = Buffer.from([0xff, 0xd8, 0xff, 0xd9]);
const DOCX_BYTES = Buffer.concat([Buffer.from([0x50, 0x4b, 0x03, 0x04]), Buffer.from("word/document.xml")]);
const FAKE_BYTES = Buffer.from("not-a-valid-image-or-pdf");

const tokenFor = (user) => signAccessToken(user);
const auth = (user) => ({ Authorization: `Bearer ${tokenFor(user)}` });
afterEach(() => jest.restoreAllMocks());

describe("Prompt 06 — Assignments, Submissions, Grading & GradeHistory", () => {
  let tmpStorage;
  const prevStorageDir = process.env.STORAGE_DIR;

  beforeAll(async () => {
    tmpStorage = fs.mkdtempSync(path.join(os.tmpdir(), "edunity-p06-storage-"));
    process.env.STORAGE_DIR = tmpStorage;
    await connectDB();
    await syncIndexes();
  });

  beforeEach(clearDB);

  afterAll(async () => {
    await disconnectDB();
    if (prevStorageDir === undefined) delete process.env.STORAGE_DIR;
    else process.env.STORAGE_DIR = prevStorageDir;
    if (tmpStorage) fs.rmSync(tmpStorage, { recursive: true, force: true });
  });

  async function seedClassFixture({ classStatus = "IN_PROGRESS", isDemo = false } = {}) {
    const actors = await seedActorsAndCatalog();
    const { admin, teacher, student, category, course, subject } = actors;
    await User.updateOne(
      { _id: teacher._id },
      { $set: { "teacherProfile.verificationStatus": "VERIFIED", "teacherProfile.verifiedUntil": new Date(Date.now() + 90 * 24 * 3600_000) } }
    );

    const otherTeacher = await User.create({
      email: "other-teacher-p06@test.local",
      passwordHash: "hash",
      role: "TEACHER",
      status: "ACTIVE",
      teacherProfile: { fullName: "Giáo viên khác", verificationStatus: "VERIFIED" },
    });
    const student2 = await User.create({
      email: "student2-p06@test.local",
      passwordHash: "hash",
      role: "STUDENT",
      status: "ACTIVE",
      studentProfile: { fullName: "Học sinh 2" },
    });
    const outsiderStudent = await User.create({
      email: "outsider-p06@test.local",
      passwordHash: "hash",
      role: "STUDENT",
      status: "ACTIVE",
      studentProfile: { fullName: "Học sinh ngoài lớp" },
    });
    const parent = await User.create({
      email: "parent-p06@test.local",
      passwordHash: "hash",
      role: "PARENT",
      status: "ACTIVE",
      parentProfile: { fullName: "Phụ huynh 1" },
    });
    const verifier = await User.create({
      email: "verifier-p06@test.local",
      passwordHash: "hash",
      role: "VERIFIER",
      status: "ACTIVE",
    });

    await Subject.updateOne(
      { _id: subject._id },
      { $set: { learningSkills: [{ name: "Tư duy đại số" }, { name: "Giải bài toán thực tế" }] } }
    );
    const updatedSubject = await Subject.findById(subject._id).lean();
    const skill = updatedSubject.learningSkills[0];

    const syllabus = await SyllabusVersion.create({
      courseId: course._id,
      versionNumber: 1,
      title: "Đề cương V1",
      status: "PUBLISHED",
      publishedAt: new Date(),
      createdBy: admin._id,
    });
    const unit = await CurriculumUnit.create({
      courseId: course._id,
      syllabusVersionId: syllabus._id,
      unitOrder: 1,
      chapter: "Chương 1",
      title: "Phương trình bậc nhất",
      objectives: [{ title: "Giải được phương trình bậc nhất một ẩn" }],
      skills: [{ skillId: skill._id, name: skill.name }],
      createdBy: admin._id,
    });

    const now = new Date();
    const cls = await Class.create({
      className: "Toan P06",
      categoryId: category._id,
      courseId: course._id,
      courseTitle: course.title,
      subjectId: subject._id,
      teacherId: teacher._id,
      teacherName: teacher.teacherProfile?.fullName || "Giáo viên P06",
      classType: "FREE",
      price: 0,
      capacity: 20,
      enrolledCount: 2,
      status: classStatus,
      isDemo,
      syllabusVersionId: syllabus._id,
      syllabusVersionNumber: 1,
      startDate: new Date(now.getTime() - 24 * 3600_000),
      endDate: new Date(now.getTime() + 30 * 24 * 3600_000),
      schedule: [{ dayOfWeek: 2, startTime: "18:00", endTime: "19:30" }],
    });

    const lesson = await Session.create({
      classId: cls._id,
      className: cls.className,
      teacherId: teacher._id,
      title: "Buổi 1",
      sessionNumber: 1,
      startDatetime: new Date(now.getTime() + 2 * 3600_000),
      endDatetime: new Date(now.getTime() + 3 * 3600_000),
      status: "SCHEDULED",
      isDemo,
    });

    const enr1 = await Enrollment.create({
      classId: cls._id,
      courseId: course._id,
      teacherId: teacher._id,
      studentId: student._id,
      paymentSource: "FREE",
      enrollmentStatus: "CONFIRMED",
      enrolledAt: now,
    });
    const enr2 = await Enrollment.create({
      classId: cls._id,
      courseId: course._id,
      teacherId: teacher._id,
      studentId: student2._id,
      paymentSource: "FREE",
      enrollmentStatus: "CONFIRMED",
      enrolledAt: now,
    });

    const link = await FamilyLink.create({
      studentId: student._id,
      parentId: parent._id,
      inviteId: new mongoose.Types.ObjectId(),
      status: "LINKED",
      initiatedByRole: "PARENT_CLAIM",
      financialVerified: false, // Explicitly NOT financialVerified!
    });

    return {
      admin,
      teacher,
      otherTeacher,
      student,
      student2,
      outsiderStudent,
      parent,
      verifier,
      cls,
      lesson,
      unit,
      skill,
      enr1,
      enr2,
      link,
    };
  }

  test("1-4, 6: Draft/publish lifecycle, RBAC isolation, file validation, and protected downloads", async () => {
    const f = await seedClassFixture();

    // Invalid file upload rejected
    await request(app)
      .post("/api/uploads/private")
      .set(auth(f.teacher))
      .field("purpose", "ASSIGNMENT_ATTACHMENT")
      .attach("file", FAKE_BYTES, { filename: "fake.png", contentType: "image/png" })
      .expect(400);

    // Valid teacher attachment upload
    const upTeacher = await request(app)
      .post("/api/uploads/private")
      .set(auth(f.teacher))
      .field("purpose", "ASSIGNMENT_ATTACHMENT")
      .attach("file", PDF_BYTES, { filename: "de-bai.pdf", contentType: "application/pdf" })
      .expect(201);

    // Student cannot upload ASSIGNMENT_ATTACHMENT
    await request(app)
      .post("/api/uploads/private")
      .set(auth(f.student))
      .field("purpose", "ASSIGNMENT_ATTACHMENT")
      .attach("file", PDF_BYTES, { filename: "de-bai.pdf", contentType: "application/pdf" })
      .expect(403);

    // Other teacher cannot create assignment in teacher's class
    const dueAt = new Date(Date.now() + 48 * 3600_000).toISOString();
    await request(app)
      .post(`/api/teacher/classes/${f.cls._id}/assignments`)
      .set(auth(f.otherTeacher))
      .send({ title: "Unauthorized", description: "Desc", dueAt })
      .expect(403);

    // Owner creates DRAFT assignment with valid unit, objective, skill, and attachment
    const created = await request(app)
      .post(`/api/teacher/classes/${f.cls._id}/assignments`)
      .set(auth(f.teacher))
      .send({
        title: "Bài tập chương 1",
        description: "Giải các phương trình sau",
        sessionId: String(f.lesson._id),
        curriculumUnitId: String(f.unit._id),
        objectiveIds: [String(f.unit.objectives[0]._id)],
        skillIds: [String(f.skill._id)],
        maxScore: 20,
        dueAt,
        attachments: [{ storageKey: upTeacher.body.data.storageKey, fileName: "de-bai.pdf", size: upTeacher.body.data.size }],
      })
      .expect(201);

    const assignmentId = created.body.data.id;
    expect(created.body.data.status).toBe("DRAFT");
    expect(created.body.data.targetSkills).toEqual([{ skillId: String(f.skill._id), name: f.skill.name }]);

    // Student cannot see DRAFT assignment
    const listBefore = await request(app).get(`/api/student/classes/${f.cls._id}/assignments`).set(auth(f.student)).expect(200);
    expect(listBefore.body.data.items).toHaveLength(0);
    await request(app).get(`/api/student/assignments/${assignmentId}`).set(auth(f.student)).expect(404);

    // Signed URL endpoint rejects ASSIGNMENT_ATTACHMENT
    await request(app)
      .post("/api/files/signed-url")
      .set(auth(f.teacher))
      .send({ storageKey: upTeacher.body.data.storageKey })
      .expect(404);

    // Publish assignment
    await request(app)
      .post(`/api/teacher/assignments/${assignmentId}/publish`)
      .set(auth(f.teacher))
      .send({ action: "PUBLISH" })
      .expect(200);

    // Enrolled student sees published assignment; outsider & verifier & public blocked
    const listAfter = await request(app).get(`/api/student/classes/${f.cls._id}/assignments`).set(auth(f.student)).expect(200);
    expect(listAfter.body.data.items).toHaveLength(1);
    expect(listAfter.body.data.items[0].myDisplayState.code).toBe("NOT_SUBMITTED");

    await request(app).get(`/api/student/assignments/${assignmentId}`).set(auth(f.outsiderStudent)).expect(403);
    await request(app).get(`/api/student/assignments/${assignmentId}`).set(auth(f.verifier)).expect(403);
    await request(app).get(`/api/student/assignments/${assignmentId}`).set({ Authorization: "Bearer invalid-token" }).expect(401);

    // Protected download works for enrolled student and fails for outsider
    const attPath = created.body.data.attachments[0].downloadPath;
    const dl = await request(app).get(`/api${attPath}`).set(auth(f.student)).expect(200);
    expect(dl.headers["cache-control"]).toBe("private, no-store");
    await request(app).get(`/api${attPath}`).set(auth(f.outsiderStudent)).expect(403);
  });

  test("Official class attachments remain private and downloadable", async () => {
    const f = await seedClassFixture();
    await Session.updateOne({ _id: f.lesson._id }, { $set: { status: "IN_PROGRESS", roomState: "LIVE", actualStartAt: new Date() } });

    const sessionMaterial = await request(app)
      .post("/api/uploads/private")
      .set(auth(f.teacher))
      .field("purpose", "SESSION_MATERIAL")
      .attach("file", PDF_BYTES, { filename: "buoi-hoc.pdf", contentType: "application/pdf" })
      .expect(201);
    await Session.updateOne({ _id: f.lesson._id }, { $set: { contents: [{
      title: "Tài liệu buổi official",
      type: "MATERIAL",
      storageKey: sessionMaterial.body.data.storageKey,
      fileName: "buoi-hoc.pdf",
      mimeType: "application/pdf",
      size: sessionMaterial.body.data.size,
      uploadedAt: new Date(),
      order: 1,
      draft: false,
    }] } });
    const listedMaterials = (await request(app)
      .get(`/api/sessions/${f.lesson._id}/materials`)
      .set(auth(f.student))
      .expect(200)).body.data;
    const materialDownload = await request(app)
      .get(`/api${listedMaterials[0].downloadPath}`)
      .set(auth(f.student))
      .expect(200);
    expect(materialDownload.headers["content-type"]).toMatch(/^application\/pdf/);
    expect(materialDownload.body).toEqual(PDF_BYTES);

    const teacherFile = await request(app)
      .post("/api/uploads/private")
      .set(auth(f.teacher))
      .field("purpose", "ASSIGNMENT_ATTACHMENT")
      .attach("file", PDF_BYTES, { filename: "de-bai.pdf", contentType: "application/pdf" })
      .expect(201);
    const additionalFiles = [];
    for (const file of [
      { fileName: "anh-minh-hoa.jpg", mimeType: "image/jpeg", bytes: JPG_BYTES },
      { fileName: "anh-bai-tap.png", mimeType: "image/png", bytes: PNG_BYTES },
      { fileName: "phieu-hoc-tap.docx", mimeType: "application/vnd.openxmlformats-officedocument.wordprocessingml.document", bytes: DOCX_BYTES },
    ]) {
      const upload = await request(app)
        .post("/api/uploads/private")
        .set(auth(f.teacher))
        .field("purpose", "ASSIGNMENT_ATTACHMENT")
        .attach("file", file.bytes, { filename: file.fileName, contentType: file.mimeType })
        .expect(201);
      additionalFiles.push({ storageKey: upload.body.data.storageKey, fileName: file.fileName });
    }
    const assignment = (await request(app)
      .post(`/api/teacher/classes/${f.cls._id}/assignments`)
      .set(auth(f.teacher))
      .send({
        title: "Bài tập official",
        description: "Tài liệu thử nghiệm trong buổi official.",
        sessionId: String(f.lesson._id),
        dueAt: new Date(Date.now() + 24 * 3600_000).toISOString(),
        publishNow: true,
        attachments: [
          { storageKey: teacherFile.body.data.storageKey, fileName: "de-bai.pdf" },
          ...additionalFiles,
        ],
      })
      .expect(201)).body.data;
    expect(assignment.isDemo).toBe(false);

    const attachmentPath = `/api${assignment.attachments[0].downloadPath}`;
    await request(app).get(attachmentPath).set(auth(f.teacher)).expect(200);
    const studentRead = await request(app).get(attachmentPath).set(auth(f.student));
    expect(studentRead.statusCode).toBe(200);
    expect(studentRead.headers["content-type"]).toMatch(/^application\/pdf/);
    expect(studentRead.body).toEqual(PDF_BYTES);
    for (const [index, mimeType] of ["image/jpeg", "image/png", "application/vnd.openxmlformats-officedocument.wordprocessingml.document"].entries()) {
      const response = await request(app)
        .get(`/api${assignment.attachments[index + 1].downloadPath}`)
        .set(auth(f.student))
        .expect(200);
      expect(response.headers["content-type"].split(";")[0]).toBe(mimeType);
    }

    const studentFile = await request(app)
      .post("/api/uploads/private")
      .set(auth(f.student))
      .field("purpose", "SUBMISSION_FILE")
      .attach("file", PNG_BYTES, { filename: "bai-lam.png", contentType: "image/png" })
      .expect(201);
    const submission = (await request(app)
      .post(`/api/student/assignments/${assignment.id}/submissions`)
      .set(auth(f.student))
      .send({
        textContent: "Bài làm official.",
        attachments: [{ storageKey: studentFile.body.data.storageKey, fileName: "bai-lam.png" }],
      })
      .expect(201)).body.data.submission;
    const storedSubmission = await AssignmentSubmission.findById(submission.id).lean();
    expect(storedSubmission.isDemo).toBe(false);
    expect(storedSubmission.enrollmentId).toBeTruthy();
    const ownFilePath = `/api${submission.versions[0].attachments[0].downloadPath}`;
    await request(app).get(ownFilePath).set(auth(f.student)).expect(200);
    await request(app).get(ownFilePath).set(auth(f.student2)).expect(403);
  });

  test("Demo assignments remain available and submittable across Demo session cycles", async () => {
    jest.replaceProperty(process, "env", { ...process.env, DEMO_MODE_ENABLED: "true" });
    const f = await seedClassFixture({ isDemo: true, classStatus: "DRAFT" });
    const nextDemoSession = await Session.create({
      classId: f.cls._id,
      className: f.cls.className,
      teacherId: f.teacher._id,
      title: "Buổi Demo tiếp theo",
      isDemo: true,
      demoDurationMinutes: 60,
      startDatetime: new Date(),
      endDatetime: new Date(Date.now() + 60 * 60_000),
      status: "WAITING",
      roomState: "WAITING",
    });
    await DemoConfiguration.create({
      _id: "system", classId: f.cls._id, sessionId: nextDemoSession._id,
      controllerIds: [f.teacher._id], durationMinutes: 60,
    });

    const assignment = (await request(app)
      .post(`/api/teacher/classes/${f.cls._id}/assignments`)
      .set(auth(f.teacher))
      .send({
        title: "Bài tập thử Demo",
        description: "Bài tập giữ nguyên qua các buổi Demo.",
        sessionId: String(f.lesson._id),
        dueAt: new Date(Date.now() + 24 * 3600_000).toISOString(),
        publishNow: true,
      })
      .expect(201)).body.data;
    expect(assignment.isDemo).toBe(true);

    const visible = await request(app)
      .get(`/api/student/classes/${f.cls._id}/assignments?sessionId=${nextDemoSession._id}`)
      .set(auth(f.student)).expect(200);
    expect(visible.body.data.items.map((item) => item.assignment.id)).toContain(assignment.id);

    const submitted = await request(app)
      .post(`/api/student/assignments/${assignment.id}/submissions`)
      .set(auth(f.student)).send({ textContent: "Bài làm thử." }).expect(201);
    const storedSubmission = await AssignmentSubmission.findOne({ assignmentId: assignment.id, studentId: f.student._id }).lean();
    expect(storedSubmission).toMatchObject({ isDemo: true, enrollmentId: f.enr1._id });
    expect(await AssignmentSubmission.countDocuments({ assignmentId: assignment.id, isDemo: true })).toBe(1);
  });

  test("Demo class assignment APIs are blocked when Demo Mode is disabled", async () => {
    jest.replaceProperty(process, "env", { ...process.env, DEMO_MODE_ENABLED: "false" });
    const f = await seedClassFixture({ isDemo: true, classStatus: "DRAFT" });

    await request(app)
      .post(`/api/teacher/classes/${f.cls._id}/assignments`)
      .set(auth(f.teacher))
      .send({
        title: "Disabled Demo assignment",
        description: "Backend Demo Mode is disabled.",
        sessionId: String(f.lesson._id),
        dueAt: new Date(Date.now() + 24 * 3600_000).toISOString(),
        publishNow: true,
      })
      .expect(403);
  });

  test("5, 7-17: Submission versions, deadlines, late rules, idempotency, draft/publish grades, 0 score, edit history", async () => {
    const f = await seedClassFixture();
    const baseNow = new Date("2026-12-20T10:00:00.000Z");
    const dueStrict = new Date("2026-12-21T10:00:00.000Z");
    const dueLate = new Date("2026-12-21T10:00:00.000Z");

    // Assignment 1: strict deadline (no late)
    const aStrict = (
      await request(app)
        .post(`/api/teacher/classes/${f.cls._id}/assignments`)
        .set({ ...auth(f.teacher), "x-test-now": baseNow.toISOString() })
        .send({
          title: "Bài tập đóng đúng hạn",
          description: "Nội dung 1",
          sessionId: String(f.lesson._id),
          dueAt: dueStrict.toISOString(),
          maxScore: 20,
          allowLateSubmission: false,
          publishNow: true,
        })
        .expect(201)
    ).body.data;

    // Submit after strict deadline -> rejected 409
    await request(app)
      .post(`/api/student/assignments/${aStrict.id}/submissions`)
      .set({ ...auth(f.student), "x-test-now": new Date(dueStrict.getTime() + 60_000).toISOString() })
      .send({ textContent: "Quá hạn" })
      .expect(409);

    // Assignment 2: allows late submission
    const aLate = (
      await request(app)
        .post(`/api/teacher/classes/${f.cls._id}/assignments`)
        .set({ ...auth(f.teacher), "x-test-now": baseNow.toISOString() })
        .send({
          title: "Bài tập cho nộp muộn",
          description: "Nội dung 2",
          sessionId: String(f.lesson._id),
          dueAt: dueLate.toISOString(),
          maxScore: 20,
          allowLateSubmission: true,
          publishNow: true,
        })
        .expect(201)
    ).body.data;

    // Upload student PNG
    const upStudent = await request(app)
      .post("/api/uploads/private")
      .set(auth(f.student))
      .field("purpose", "SUBMISSION_FILE")
      .attach("file", PNG_BYTES, { filename: "bai-lam.png", contentType: "image/png" })
      .expect(201);

    // Student2 cannot attach Student1's file
    await request(app)
      .post(`/api/student/assignments/${aLate.id}/submissions`)
      .set({ ...auth(f.student2), "x-test-now": baseNow.toISOString() })
      .send({ attachments: [{ storageKey: upStudent.body.data.storageKey, fileName: "bai-lam.png" }] })
      .expect(403);

    // Submit v1 late (30 min after dueAt) with Idempotency-Key
    const lateTime = new Date(dueLate.getTime() + 30 * 60_000).toISOString();
    const sub1 = await request(app)
      .post(`/api/student/assignments/${aLate.id}/submissions`)
      .set({ ...auth(f.student), "x-test-now": lateTime, "Idempotency-Key": "idem-v1" })
      .send({
        textContent: "Bài làm lần 1",
        attachments: [{ storageKey: upStudent.body.data.storageKey, fileName: "bai-lam.png", size: upStudent.body.data.size }],
      })
      .expect(201);

    expect(sub1.body.data.submission.activeVersionNumber).toBe(1);
    expect(sub1.body.data.submission.isLateLatest).toBe(true);
    expect(sub1.body.data.submission.lateMinutesLatest).toBe(30);

    // Duplicate retry with same Idempotency-Key -> deduplicated, still v1
    const sub1Dup = await request(app)
      .post(`/api/student/assignments/${aLate.id}/submissions`)
      .set({ ...auth(f.student), "x-test-now": lateTime, "Idempotency-Key": "idem-v1" })
      .send({ textContent: "Bài làm lần 1" })
      .expect(201);
    expect(sub1Dup.body.data.deduplicated).toBe(true);
    expect(sub1Dup.body.data.submission.activeVersionNumber).toBe(1);

    // Assignment is now locked against maxScore / content mutation & deletion
    await request(app)
      .patch(`/api/teacher/assignments/${aLate.id}`)
      .set(auth(f.teacher))
      .send({ maxScore: 10 })
      .expect(409);
    await request(app)
      .delete(`/api/teacher/assignments/${aLate.id}`)
      .set(auth(f.teacher))
      .expect(409);

    // Teacher requests revision
    const submissionId = sub1.body.data.submission.id;
    await request(app)
      .post(`/api/teacher/submissions/${submissionId}/grade`)
      .set(auth(f.teacher))
      .send({ action: "RETURN_FOR_REVISION", returnReason: "Thiếu bước chứng minh câu 2" })
      .expect(200);

    // Student resubmits v2 -> v1 history preserved!
    const sub2 = await request(app)
      .post(`/api/student/assignments/${aLate.id}/submissions`)
      .set({ ...auth(f.student), "x-test-now": lateTime, "Idempotency-Key": "idem-v2" })
      .send({ textContent: "Bài làm lần 2 đầy đủ" })
      .expect(201);
    expect(sub2.body.data.submission.activeVersionNumber).toBe(2);
    expect(sub2.body.data.submission.versions).toHaveLength(2);

    // Reject negative and > maxScore grades
    await request(app)
      .post(`/api/teacher/submissions/${submissionId}/grade`)
      .set(auth(f.teacher))
      .send({ action: "SAVE_DRAFT", score: -1 })
      .expect(400);
    await request(app)
      .post(`/api/teacher/submissions/${submissionId}/grade`)
      .set(auth(f.teacher))
      .send({ action: "SAVE_DRAFT", score: 21 })
      .expect(400);

    // Admin cannot grade on behalf of teacher
    await request(app)
      .post(`/api/teacher/submissions/${submissionId}/grade`)
      .set(auth(f.admin))
      .send({ action: "PUBLISH", score: 15 })
      .expect(403);

    // Teacher saves DRAFT grade (16/20 -> 8.0/10, no late penalty deducted)
    await request(app)
      .post(`/api/teacher/submissions/${submissionId}/grade`)
      .set(auth(f.teacher))
      .send({ action: "SAVE_DRAFT", score: 16, teacherFeedback: "Nháp: làm tốt" })
      .expect(200);

    // Student & Parent MUST NOT see draft score or draft feedback
    const stuDraftView = await request(app)
      .get(`/api/student/assignments/${aLate.id}`)
      .set({ ...auth(f.student), "x-test-now": lateTime })
      .expect(200);
    expect(stuDraftView.body.data.submission.score).toBeNull();
    expect(stuDraftView.body.data.submission.teacherFeedback).toBe("");
    expect(stuDraftView.body.data.displayState.code).toBe("SUBMITTED_PENDING_GRADE");

    const parentDraftView = await request(app)
      .get(`/api/parent/children/${f.student._id}/assignments`)
      .set({ ...auth(f.parent), "x-test-now": lateTime })
      .expect(200);
    const parentLateRow = parentDraftView.body.data.items.find((i) => i.assignment.id === aLate.id);
    expect(parentLateRow.submission.score).toBeNull();
    expect(parentLateRow.submission.teacherFeedback).toBe("");

    // Student2 submits and receives real score 0/20 (distinct from not-submitted!)
    const subStu2 = await request(app)
      .post(`/api/student/assignments/${aLate.id}/submissions`)
      .set({ ...auth(f.student2), "x-test-now": baseNow.toISOString(), "Idempotency-Key": "s2-v1" })
      .send({ textContent: "Bài làm lạc đề" })
      .expect(201);
    await request(app)
      .post(`/api/teacher/submissions/${subStu2.body.data.submission.id}/grade`)
      .set(auth(f.teacher))
      .send({ action: "SAVE_DRAFT", score: 0, teacherFeedback: "Chưa đúng yêu cầu" })
      .expect(200);

    // Bulk publish both draft grades
    const bulk = await request(app)
      .post(`/api/teacher/assignments/${aLate.id}/publish-grades`)
      .set(auth(f.teacher))
      .send({})
      .expect(200);
    expect(bulk.body.data.publishedCount).toBe(2);

    // Student & Parent now see published scores (16/20 -> 8, and 0/20 -> 0)
    const stuPub = await request(app)
      .get(`/api/student/assignments/${aLate.id}`)
      .set({ ...auth(f.student), "x-test-now": lateTime })
      .expect(200);
    expect(stuPub.body.data.submission.score).toBe(16);
    expect(stuPub.body.data.submission.normalizedScore10).toBe(8);

    // Edit published grade without reason -> 400; with reason -> 200 + GradeHistory
    await request(app)
      .post(`/api/teacher/submissions/${submissionId}/grade`)
      .set(auth(f.teacher))
      .send({ action: "PUBLISH", score: 18, teacherFeedback: "Cộng thêm điểm sáng tạo" })
      .expect(400);

    const edited = await request(app)
      .post(`/api/teacher/submissions/${submissionId}/grade`)
      .set(auth(f.teacher))
      .send({ action: "PUBLISH", score: 18, teacherFeedback: "Cộng thêm điểm sáng tạo", reason: "Chấm bổ sung ý sáng tạo" })
      .expect(200);
    expect(edited.body.data.submission.score).toBe(18);
    expect(edited.body.data.submission.normalizedScore10).toBe(9);

    const history = await GradeHistory.find({ entityId: submissionId }).sort({ createdAt: 1 }).lean();
    expect(history).toHaveLength(2);
    expect(history[0].action).toBe("INITIAL_PUBLISH");
    expect(history[1].action).toBe("SCORE_UPDATED");
    expect(history[1].reason).toBe("Chấm bổ sung ý sáng tạo");

    // Gradebook foundation helper returns exactly 1 score per student (no double-count from resubmission!)
    const publishedScores = await assignmentService.getPublishedAssignmentScores(String(f.cls._id));
    expect(publishedScores).toHaveLength(2);
    const s1Score = publishedScores.find((r) => r.studentId === String(f.student._id));
    const s2Score = publishedScores.find((r) => r.studentId === String(f.student2._id));
    expect(s1Score).toMatchObject({ score: 18, maxScore: 20, normalizedScore10: 9, versionNumber: 2 });
    expect(s2Score).toMatchObject({ score: 0, maxScore: 20, normalizedScore10: 0, versionNumber: 1 });

    // Prompt 07 audit: archiving an assignment MUST preserve its published scores for Gradebook
    await request(app)
      .post(`/api/teacher/assignments/${aLate.id}/publish`)
      .set(auth(f.teacher))
      .send({ action: "ARCHIVE" })
      .expect(200);
    const scoresAfterArchive = await assignmentService.getPublishedAssignmentScores(String(f.cls._id));
    expect(scoresAfterArchive).toHaveLength(2);
    expect(scoresAfterArchive.find((r) => r.studentId === String(f.student._id))).toMatchObject({
      score: 18,
      normalizedScore10: 9,
    });
  });

  test("18-21: Parent read-only access without financialVerified, cross-student IDOR block, and instant FamilyLink revocation", async () => {
    const f = await seedClassFixture();
    const a = (
      await request(app)
        .post(`/api/teacher/classes/${f.cls._id}/assignments`)
        .set(auth(f.teacher))
        .send({
          title: "Bài tập gia đình",
          description: "Yêu cầu",
          sessionId: String(f.lesson._id),
          dueAt: new Date(Date.now() + 24 * 3600_000).toISOString(),
          publishNow: true,
        })
        .expect(201)
    ).body.data;

    const up = await request(app)
      .post("/api/uploads/private")
      .set(auth(f.student))
      .field("purpose", "SUBMISSION_FILE")
      .attach("file", PNG_BYTES, { filename: "anh.png", contentType: "image/png" })
      .expect(201);

    const sub = (
      await request(app)
        .post(`/api/student/assignments/${a.id}/submissions`)
        .set(auth(f.student))
        .send({ textContent: "Con đã làm xong", attachments: [{ storageKey: up.body.data.storageKey, fileName: "anh.png" }] })
        .expect(201)
    ).body.data.submission;

    await request(app)
      .post(`/api/teacher/submissions/${sub.id}/grade`)
      .set(auth(f.teacher))
      .send({ action: "PUBLISH", score: 9, teacherFeedback: "Rất tốt" })
      .expect(200);

    // Parent cannot submit on behalf of student
    await request(app)
      .post(`/api/student/assignments/${a.id}/submissions`)
      .set(auth(f.parent))
      .send({ textContent: "Phụ huynh nộp hộ" })
      .expect(403);

    // Student2 cannot download Student1's submission attachment (IDOR)
    const subAttPath = sub.versions[0].attachments[0].downloadPath;
    await request(app).get(`/api${subAttPath}`).set(auth(f.student2)).expect(403);

    // Parent (with financialVerified: false!) sees published grade & downloads attachment
    const parentList = await request(app)
      .get(`/api/parent/children/${f.student._id}/assignments`)
      .set(auth(f.parent))
      .expect(200);
    expect(parentList.body.data.items[0].submission.score).toBe(9);
    const parentDownloadPath = parentList.body.data.items[0].submission.versions[0].attachments[0].downloadPath;
    await request(app).get(`/api${parentDownloadPath}`).set(auth(f.parent)).expect(200);

    // Revoke FamilyLink -> instant denial on next request & download
    await FamilyLink.updateOne({ _id: f.link._id }, { $set: { status: "REMOVED" } });
    await request(app).get(`/api/parent/children/${f.student._id}/assignments`).set(auth(f.parent)).expect(404);
    await request(app).get(`/api${parentDownloadPath}`).set(auth(f.parent)).expect(404);
  });

  test("22-26: Draft replan retention, deadline reminder dedupe, and optimistic concurrency", async () => {
    // 1. Draft class replan preserves Assignment
    const draftFixture = await seedClassFixture({ classStatus: "DRAFT" });
    const aDraft = (
      await request(app)
        .post(`/api/teacher/classes/${draftFixture.cls._id}/assignments`)
        .set(auth(draftFixture.teacher))
        .send({
          title: "Bài gắn buổi 1",
          description: "Không được mất khi đổi lịch",
          sessionId: String(draftFixture.lesson._id),
          dueAt: new Date(Date.now() + 7 * 24 * 3600_000).toISOString(),
        })
        .expect(201)
    ).body.data;

    await sessionService.replanSessions(draftFixture.teacher._id, draftFixture.cls._id);
    const afterReplan = await Assignment.findById(aDraft.id).lean();
    expect(afterReplan).toBeTruthy();
    expect(afterReplan.isDeleted).not.toBe(true);
    expect(String(afterReplan.classId)).toBe(String(draftFixture.cls._id));

    // 2. Demo class excluded from official student global list, parent list, and gradebook helper
    await clearDB();
    jest.replaceProperty(process, "env", { ...process.env, DEMO_MODE_ENABLED: "true" });
    const demoFixture = await seedClassFixture({ isDemo: true });
    await DemoConfiguration.create({
      _id: "system", classId: demoFixture.cls._id, sessionId: demoFixture.lesson._id,
      controllerIds: [demoFixture.teacher._id], durationMinutes: 60,
    });
    const aDemo = (
      await request(app)
        .post(`/api/teacher/classes/${demoFixture.cls._id}/assignments`)
        .set(auth(demoFixture.teacher))
        .send({
          title: "Bài Demo",
          description: "Demo",
          sessionId: String(demoFixture.lesson._id),
          dueAt: new Date(Date.now() + 12 * 3600_000).toISOString(),
          publishNow: true,
        })
        .expect(201)
    ).body.data;

    const studentGlobal = await request(app).get("/api/student/assignments").set(auth(demoFixture.student)).expect(200);
    expect(studentGlobal.body.data.items).toHaveLength(0);
    const parentDemo = await request(app)
      .get(`/api/parent/children/${demoFixture.student._id}/assignments`)
      .set(auth(demoFixture.parent))
      .expect(200);
    expect(parentDemo.body.data.items).toHaveLength(0);
    expect(await assignmentService.getPublishedAssignmentScores(String(demoFixture.cls._id))).toEqual([]);
    expect(aDemo.isDemo).toBe(true);
    // 3. Deadline reminders are deduplicated & optimistic version conflict blocks stale grade overwrite
    await clearDB();
    const f = await seedClassFixture();
    const dueSoon = new Date(Date.now() + 6 * 3600_000);
    const aSoon = (
      await request(app)
        .post(`/api/teacher/classes/${f.cls._id}/assignments`)
        .set(auth(f.teacher))
        .send({
          title: "Bài sắp đến hạn",
          description: "Nhắc hạn 1 lần",
          sessionId: String(f.lesson._id),
          dueAt: dueSoon.toISOString(),
          publishNow: true,
        })
        .expect(201)
    ).body.data;

    await assignmentService.sendAssignmentDeadlineReminders(new Date());
    await assignmentService.sendAssignmentDeadlineReminders(new Date());
    const reminderCount = await Notification.countDocuments({
      userId: f.student._id,
      type: "ASSIGNMENT_DUE_SOON",
    });
    expect(reminderCount).toBe(1);

    // Optimistic version conflict on concurrent grading
    const sub = (
      await request(app)
        .post(`/api/student/assignments/${aSoon.id}/submissions`)
        .set(auth(f.student))
        .send({ textContent: "Nộp bài" })
        .expect(201)
    ).body.data.submission;

    await request(app)
      .post(`/api/teacher/submissions/${sub.id}/grade`)
      .set(auth(f.teacher))
      .send({ action: "SAVE_DRAFT", score: 8, version: sub.version })
      .expect(200);

    // Stale version fails with 409 GRADE_VERSION_CONFLICT
    await request(app)
      .post(`/api/teacher/submissions/${sub.id}/grade`)
      .set(auth(f.teacher))
      .send({ action: "PUBLISH", score: 9, version: sub.version })
      .expect(409);
  });

  test("FIX 17.2: Blocks course-wide assignment creation, requires valid sessionId in class, preserves historical course-wide assignments", async () => {
    const f = await seedClassFixture();
    const dueAt = new Date(Date.now() + 24 * 3600_000).toISOString();

    // Missing / null / empty sessionId rejected (400)
    for (const badSession of [undefined, null, ""]) {
      const payload = { title: "Bài tập toàn khóa", description: "Nội dung", dueAt };
      if (badSession !== undefined) payload.sessionId = badSession;
      await request(app)
        .post(`/api/teacher/classes/${f.cls._id}/assignments`)
        .set(auth(f.teacher))
        .send(payload)
        .expect(400);
    }

    // Session belonging to another class rejected (400)
    const otherSession = await Session.create({
      classId: new mongoose.Types.ObjectId(),
      className: "Lớp khác",
      teacherId: f.teacher._id,
      title: "Buổi lớp khác",
      sessionNumber: 1,
      startDatetime: new Date(Date.now() + 3600_000),
      endDatetime: new Date(Date.now() + 2 * 3600_000),
      status: "SCHEDULED",
    });
    await request(app)
      .post(`/api/teacher/classes/${f.cls._id}/assignments`)
      .set(auth(f.teacher))
      .send({ title: "Sai lớp", description: "Nội dung", sessionId: String(otherSession._id), dueAt })
      .expect(400);

    // Valid sessionId succeeds & detaching sessionId on update is blocked (400)
    const created = (
      await request(app)
        .post(`/api/teacher/classes/${f.cls._id}/assignments`)
        .set(auth(f.teacher))
        .send({ title: "Bài tập buổi 1", description: "Nội dung", sessionId: String(f.lesson._id), dueAt })
        .expect(201)
    ).body.data;
    expect(created.sessionId).toBe(String(f.lesson._id));

    await request(app)
      .patch(`/api/teacher/assignments/${created.id}`)
      .set(auth(f.teacher))
      .send({ sessionId: null })
      .expect(400);

    // Historical course-wide assignment (sessionId: null) still appears in class overview & remains intact
    const legacy = await Assignment.create({
      classId: f.cls._id,
      courseId: f.cls.courseId,
      teacherId: f.teacher._id,
      sessionId: null,
      title: "Bài tập toàn khóa lịch sử",
      description: "Dữ liệu cũ",
      maxScore: 10,
      dueAt: new Date(Date.now() + 24 * 3600_000),
      status: "PUBLISHED",
      publishedAt: new Date(),
    });
    const listRes = await request(app)
      .get(`/api/teacher/classes/${f.cls._id}/assignments`)
      .set(auth(f.teacher))
      .expect(200);
    const foundLegacy = listRes.body.data.items.find((i) => i.id === String(legacy._id));
    expect(foundLegacy).toBeTruthy();
    expect(foundLegacy.sessionId).toBeNull();
  });
});
