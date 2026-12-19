const mongoose = require("mongoose");
const request = require("supertest");
const app = require("../src/app");
const {
  Assessment,
  AssessmentAttempt,
  Assignment,
  AssignmentSubmission,
  AuditLog,
  Class,
  Enrollment,
  FamilyLink,
  GradeHistory,
  GradebookConfig,
  Notification,
  RolePermission,
  Session,
  SessionAttendance,
  StudentProgressReview,
  User,
} = require("../src/models");
const { signAccessToken } = require("../src/utils/jwt");
const gradebookService = require("../src/services/gradebookService");
const { sanitizeSpreadsheetCell } = require("../src/utils/xlsxBuilder");
const { connectDB, clearDB, syncIndexes, disconnectDB } = require("./helpers/db");
const { seedActorsAndCatalog } = require("./helpers/financialFixtures");

const auth = (user) => ({ Authorization: `Bearer ${signAccessToken(user)}` });

async function seedGradebookFixture() {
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
    email: "teacher2-gb@test.local",
    passwordHash: "hash",
    role: "TEACHER",
    status: "ACTIVE",
    teacherProfile: {
      fullName: "GV Khác",
      verificationStatus: "VERIFIED",
      verifiedUntil: new Date(Date.now() + 90 * 24 * 3600_000),
    },
  });
  const lateStudent = await User.create({
    email: "student-late-gb@test.local",
    passwordHash: "hash",
    role: "STUDENT",
    status: "ACTIVE",
    studentProfile: { fullName: "=SUM(A1:A2) Học sinh vào muộn" }, // tests formula injection neutralization too!
  });
  const outsider = await User.create({
    email: "outsider-gb@test.local",
    passwordHash: "hash",
    role: "STUDENT",
    status: "ACTIVE",
    studentProfile: { fullName: "Học sinh ngoài lớp" },
  });
  const parent = await User.create({
    email: "parent-gb@test.local",
    passwordHash: "hash",
    role: "PARENT",
    status: "ACTIVE",
    parentProfile: { fullName: "Phụ huynh Bảng điểm" },
  });
  await FamilyLink.create({
    inviteId: new mongoose.Types.ObjectId(),
    parentId: parent._id,
    studentId: student._id,
    status: "LINKED",
    confirmedAt: new Date(),
  });

  const now = Date.now();
  const cls = await Class.create({
    className: "Toán 10A — Bảng điểm V4",
    classType: "FREE",
    price: 0,
    courseId: course._id,
    courseTitle: course.title,
    subjectId: subject._id,
    categoryId: category._id,
    teacherId: teacher._id,
    teacherName: teacher.teacherProfile?.fullName || "GV Bảng điểm",
    status: "IN_PROGRESS",
    capacity: 20,
    enrolledCount: 2,
    startDate: new Date(now - 10 * 24 * 3600_000),
    endDate: new Date(now + 20 * 24 * 3600_000),
  });

  // Session 1 ended 5 days ago; lateStudent enrolled 1 day ago
  const session1 = await Session.create({
    classId: cls._id,
    className: cls.className,
    teacherId: teacher._id,
    title: "Buổi 1",
    sessionNumber: 1,
    startDatetime: new Date(now - 5 * 24 * 3600_000 - 3600_000),
    endDatetime: new Date(now - 5 * 24 * 3600_000),
    actualEndAt: new Date(now - 5 * 24 * 3600_000),
    status: "COMPLETED",
  });

  const enroll1 = await Enrollment.create({
    classId: cls._id,
    courseId: course._id,
    teacherId: teacher._id,
    studentId: student._id,
    paymentSource: "FREE",
    enrollmentStatus: "CONFIRMED",
    enrolledAt: new Date(now - 9 * 24 * 3600_000),
  });
  const enrollLate = await Enrollment.create({
    classId: cls._id,
    courseId: course._id,
    teacherId: teacher._id,
    studentId: lateStudent._id,
    paymentSource: "FREE",
    enrollmentStatus: "CONFIRMED",
    enrolledAt: new Date(now - 1 * 24 * 3600_000), // AFTER session1 ended!
  });

  await SessionAttendance.create({
    sessionId: session1._id,
    classId: cls._id,
    studentId: student._id,
    attendanceStatus: "PRESENT",
    evaluationStatus: "FINALIZED",
    attendancePercentage: 100,
    finalizedAt: new Date(now - 5 * 24 * 3600_000),
  });

  // Archived assignment (maxScore 20, student1 gets 16/20 => 8/10) -> must still count!
  const assign1 = await Assignment.create({
    classId: cls._id,
    courseId: course._id,
    teacherId: teacher._id,
    title: "Bài tập 1 (Archived)",
    description: "Mô tả bài tập 1",
    maxScore: 20,
    dueAt: new Date(now - 2 * 24 * 3600_000),
    status: "ARCHIVED",
    publishedAt: new Date(now - 6 * 24 * 3600_000),
    archivedAt: new Date(now - 1 * 24 * 3600_000),
  });
  const sub1 = await AssignmentSubmission.create({
    assignmentId: assign1._id,
    classId: cls._id,
    studentId: student._id,
    enrollmentId: enroll1._id,
    workStatus: "PUBLISHED",
    activeVersionNumber: 1,
    versions: [{ versionNumber: 1, submittedAt: new Date(now - 3 * 24 * 3600_000), textContent: "Bài làm 1" }],
    score: 16,
    maxScoreSnapshot: 20,
    normalizedScore10: 8,
    publishedAt: new Date(now - 2 * 24 * 3600_000),
  });

  // Published assessment (totalPoints 20, student1 gets 18/20 => 9/10)
  // Default 40/60 => 8 * 0.4 + 9 * 0.6 = 3.2 + 5.4 = 8.6!
  const assess1 = await Assessment.create({
    classId: cls._id,
    courseId: course._id,
    teacherId: teacher._id,
    title: "Kiểm tra 1",
    assessmentType: "UNIT_QUIZ",
    openAt: new Date(now - 4 * 24 * 3600_000),
    closeAt: new Date(now - 2 * 24 * 3600_000),
    durationMinutes: 30,
    totalPoints: 20,
    questionCount: 1,
    status: "CLOSED",
    publishedAt: new Date(now - 4 * 24 * 3600_000),
  });
  const attempt1 = await AssessmentAttempt.create({
    assessmentId: assess1._id,
    classId: cls._id,
    studentId: student._id,
    enrollmentId: enroll1._id,
    attemptNumber: 1,
    startedAt: new Date(now - 3 * 24 * 3600_000),
    serverExpiresAt: new Date(now - 3 * 24 * 3600_000 + 1800_000),
    submittedAt: new Date(now - 3 * 24 * 3600_000 + 900_000),
    status: "PUBLISHED",
    autoScore: 18,
    totalScore: 18,
    maxScoreSnapshot: 20,
    normalizedScore10: 9,
    publishedAt: new Date(now - 2 * 24 * 3600_000),
  });

  return {
    admin,
    teacher: await User.findById(teacher._id),
    teacher2,
    student,
    lateStudent,
    outsider,
    parent,
    cls,
    session1,
    enroll1,
    enrollLate,
    assign1,
    sub1,
    assess1,
    attempt1,
    course,
    subject,
    category,
  };
}

describe("Prompt 09 — Gradebook, Weights, Progress Reviews, Final Summary, 7-Day Edit Lock & Excel Export", () => {
  beforeAll(async () => {
    await connectDB();
    await syncIndexes();
  });

  beforeEach(clearDB);

  afterAll(async () => {
    await disconnectDB();
  });

  test("40/60 scoring with ARCHIVED retention, late-enrollment scope, weight validation, finalization snapshot & 7-day lock + Admin unlock", async () => {
    const f = await seedGradebookFixture();

    // 1. Default 40/60 calculation: 8 * 0.4 + 9 * 0.6 = 8.6 (even though assign1 is ARCHIVED)
    const gbRes = await request(app)
      .get(`/api/teacher/classes/${f.cls._id}/gradebook`)
      .set(auth(f.teacher));
    expect(gbRes.status).toBe(200);
    const row1 = gbRes.body.data.rows.find((r) => r.student.id === String(f.student._id));
    const rowLate = gbRes.body.data.rows.find((r) => r.student.id === String(f.lateStudent._id));

    expect(row1.assignmentAverage10).toBe(8);
    expect(row1.testAverage10).toBe(9);
    expect(row1.finalScore10).toBe(8.6);
    expect(row1.attendance.sessionsCompleted).toBe(1);
    expect(row1.attendance.attendanceRate).toBe(100);

    // Late student joined AFTER session1 ended -> 0 sessions in scope, and missing both groups => finalScore10 null (NOT 0!)
    expect(rowLate.attendance.sessionsCompleted).toBe(0);
    expect(rowLate.finalScore10).toBeNull();
    expect(rowLate.isProvisional).toBe(true);

    // Also verify sessionEvaluationService.resolveSessionRoster excludes lateStudent from session1!
    const evalWs = await request(app)
      .get(`/api/teacher/sessions/${f.session1._id}/evaluations`)
      .set(auth(f.teacher));
    expect(evalWs.status).toBe(200);
    expect(evalWs.body.data.items.map((i) => i.student.id)).toEqual([String(f.student._id)]);

    // 2. Weight validation: sum != 100 rejected, retroactive ZERO_AFTER_DEADLINE rejected, 50/50 accepted with GradeHistory
    const badSum = await request(app)
      .put(`/api/teacher/classes/${f.cls._id}/gradebook-config`)
      .set(auth(f.teacher))
      .send({ assignmentWeight: 40, testWeight: 50, reason: "Sai tổng" });
    expect(badSum.status).toBe(400);
    expect(badSum.body.code).toBe("INVALID_WEIGHT_SUM");

    const badRetro = await request(app)
      .put(`/api/teacher/classes/${f.cls._id}/gradebook-config`)
      .set(auth(f.teacher))
      .send({
        assignmentWeight: 40,
        testWeight: 60,
        missingPolicy: "ZERO_AFTER_DEADLINE",
        applyRetroactively: true,
        reason: "Áp dụng hồi tố",
      });
    expect(badRetro.status).toBe(409);
    expect(badRetro.body.code).toBe("RETROACTIVE_POLICY_FORBIDDEN");

    const cfgOk = await request(app)
      .put(`/api/teacher/classes/${f.cls._id}/gradebook-config`)
      .set(auth(f.teacher))
      .send({ assignmentWeight: 50, testWeight: 50, reason: "Cân bằng 50/50 theo chương trình lớp" });
    expect(cfgOk.status).toBe(200);
    expect(cfgOk.body.data.assignmentWeight).toBe(50);

    // Recompute: 8 * 0.5 + 9 * 0.5 = 8.5
    const gb5050 = await request(app)
      .get(`/api/teacher/classes/${f.cls._id}/gradebook`)
      .set(auth(f.teacher));
    expect(gb5050.body.data.rows.find((r) => r.student.id === String(f.student._id)).finalScore10).toBe(8.5);

    // 3. Finalization blocked if a pending-grade submission exists
    const assignPending = await Assignment.create({
      classId: f.cls._id,
      courseId: f.course._id,
      teacherId: f.teacher._id,
      title: "Bài tập chờ chấm",
      description: "Mô tả",
      maxScore: 10,
      dueAt: new Date(Date.now() + 24 * 3600_000),
      status: "PUBLISHED",
    });
    const subPending = await AssignmentSubmission.create({
      assignmentId: assignPending._id,
      classId: f.cls._id,
      studentId: f.student._id,
      enrollmentId: f.enroll1._id,
      workStatus: "SUBMITTED",
      maxScoreSnapshot: 10,
      activeVersionNumber: 1,
      versions: [{ versionNumber: 1, submittedAt: new Date(), textContent: "Chờ chấm" }],
    });

    const blockedFinal = await request(app)
      .post(`/api/teacher/classes/${f.cls._id}/progress-reviews`)
      .set(auth(f.teacher))
      .send({
        studentId: String(f.student._id),
        reviewType: "FINAL_SUMMARY",
        teacherComment: "Tổng kết khóa học",
        publishNow: true,
      });
    expect(blockedFinal.status).toBe(409);
    expect(blockedFinal.body.code).toBe("SCORE_NOT_READY_TO_FINALIZE");

    // Grade & publish subPending (10/10) -> now assignment avg = (8 + 10)/2 = 9, test avg = 9, 50/50 => 9.0
    await request(app)
      .post(`/api/teacher/submissions/${subPending._id}/grade`)
      .set(auth(f.teacher))
      .send({ action: "PUBLISH", score: 10, teacherFeedback: "Xuất sắc" });

    // Publish FINAL_SUMMARY -> freezes snapshot = 9.0
    const finalOk = await request(app)
      .post(`/api/teacher/classes/${f.cls._id}/progress-reviews`)
      .set(auth(f.teacher))
      .send({
        studentId: String(f.student._id),
        reviewType: "FINAL_SUMMARY",
        teacherComment: "Hoàn thành xuất sắc chương trình lớp.",
        strengths: ["Tư duy tốt"],
        practicePlan: "Tiếp tục ôn luyện chuyên đề nâng cao.",
        publishNow: true,
      });
    expect(finalOk.status).toBe(201);
    expect(finalOk.body.data.isFinalized).toBe(true);
    expect(finalOk.body.data.metricsSnapshot.finalScore10).toBe(9);

    // Changing weight after finalization flags needsUpdate WITHOUT mutating frozen snapshot!
    await request(app)
      .put(`/api/teacher/classes/${f.cls._id}/gradebook-config`)
      .set(auth(f.teacher))
      .send({ assignmentWeight: 100, testWeight: 0, reason: "Thử trọng số 100/0" });
    const frozenReview = await StudentProgressReview.findById(finalOk.body.data.id).lean();
    expect(frozenReview.needsUpdate).toBe(true);
    expect(frozenReview.metricsSnapshot.weightsSnapshot.assignmentWeight).toBe(50);
    const studentBeforeGradeCorrection = await request(app)
      .get(`/api/student/classes/${f.cls._id}/grades`)
      .set(auth(f.student));
    expect(studentBeforeGradeCorrection.status).toBe(200);
    expect(studentBeforeGradeCorrection.body.data.finalScore10).toBe(9);

    const parentBeforeGradeCorrection = await request(app)
      .get(`/api/parent/children/${f.student._id}/classes/${f.cls._id}/grades`)
      .set(auth(f.parent));
    expect(parentBeforeGradeCorrection.status).toBe(200);
    expect(parentBeforeGradeCorrection.body.data.finalScore10).toBe(9);

    // 4. OD-08 7-day post-finalization edit window enforcement across ALL grading APIs
    const eightDaysAgo = new Date(Date.now() - 8 * 24 * 3600_000);
    await GradebookConfig.updateOne(
      { classId: f.cls._id },
      { $set: { firstFinalizedAt: eightDaysAgo, editUnlockUntil: null } }
    );
    await StudentProgressReview.updateOne({ _id: finalOk.body.data.id }, { $set: { firstPublishedAt: eightDaysAgo } });

    const expiredAssignGrade = await request(app)
      .post(`/api/teacher/submissions/${f.sub1._id}/grade`)
      .set(auth(f.teacher))
      .send({ action: "PUBLISH", score: 18, reason: "Sửa quá 7 ngày" });
    expect(expiredAssignGrade.status).toBe(409);
    expect(expiredAssignGrade.body.code).toBe("GRADE_EDIT_WINDOW_EXPIRED");

    const expiredAssessGrade = await request(app)
      .post(`/api/teacher/attempts/${f.attempt1._id}/grade`)
      .set(auth(f.teacher))
      .send({ action: "PUBLISH", teacherFeedback: "Sửa quá 7 ngày", reason: "Quá hạn" });
    expect(expiredAssessGrade.status).toBe(409);
    expect(expiredAssessGrade.body.code).toBe("GRADE_EDIT_WINDOW_EXPIRED");

    await AssignmentSubmission.updateOne({ _id: f.sub1._id }, { $set: { workStatus: "GRADED" } });
    await AssessmentAttempt.updateOne({ _id: f.attempt1._id }, { $set: { status: "GRADED" } });
    for (const path of [
      `/api/teacher/assignments/${f.assign1._id}/publish-grades`,
      `/api/teacher/assessments/${f.assess1._id}/publish-results`,
    ]) {
      const expiredBulk = await request(app).post(path).set(auth(f.teacher));
      expect(expiredBulk.status).toBe(409);
      expect(expiredBulk.body.code).toBe("GRADE_EDIT_WINDOW_EXPIRED");
    }
    await AssignmentSubmission.updateOne({ _id: f.sub1._id }, { $set: { workStatus: "PUBLISHED" } });
    await AssessmentAttempt.updateOne({ _id: f.attempt1._id }, { $set: { status: "PUBLISHED" } });

    const expiredConfig = await request(app)
      .put(`/api/teacher/classes/${f.cls._id}/gradebook-config`)
      .set(auth(f.teacher))
      .send({ assignmentWeight: 40, testWeight: 60, reason: "Quá hạn" });
    expect(expiredConfig.status).toBe(409);
    expect(expiredConfig.body.code).toBe("GRADE_EDIT_WINDOW_EXPIRED");

    const lateSubmission = await AssignmentSubmission.create({ assignmentId: f.assign1._id, classId: f.cls._id,
      studentId: f.lateStudent._id, enrollmentId: f.enrollLate._id, workStatus: "PUBLISHED", score: 12, maxScoreSnapshot: 20,
      activeVersionNumber: 1, publishedAt: new Date(), versions: [{ versionNumber: 1, submittedAt: new Date(), textContent: "Bài làm muộn" }] });
    const lateFinal = await request(app).post(`/api/teacher/classes/${f.cls._id}/progress-reviews`).set(auth(f.teacher)).send({
      studentId: f.lateStudent.id, reviewType: "FINAL_SUMMARY", teacherComment: "Khóa học đã hoàn thành", publishNow: true,
    });
    expect(lateFinal.status).toBe(201);
    expect(lateFinal.body.data.metricsSnapshot.finalScore10).toBe(6);
    const lateCorrection = await request(app).post(`/api/teacher/submissions/${lateSubmission.id}/grade`).set(auth(f.teacher)).send({
      action: "PUBLISH", score: 14, reason: "Phúc khảo trong hạn của học sinh thứ hai",
    });
    expect(lateCorrection.status).toBe(200);
    expect(await StudentProgressReview.findById(lateFinal.body.data.id).lean()).toMatchObject({
      needsUpdate: true, metricsSnapshot: { finalScore10: 6 },
    });

    // Admin unlocks edit window temporarily -> writes AuditLog + GradeHistory -> Teacher can edit again!
    const unlockRes = await request(app)
      .post(`/api/admin/learning/classes/${f.cls._id}/gradebook-unlock`)
      .set(auth(f.admin))
      .send({ reason: "Phúc khảo theo đơn của giáo viên", expiresInHours: 24 });
    expect(unlockRes.status).toBe(200);
    expect(await AuditLog.exists({ action: "GRADEBOOK_EDIT_UNLOCKED", targetId: f.cls._id })).toBeTruthy();
    expect(await GradeHistory.exists({ classId: f.cls._id, action: "ADMIN_EDIT_UNLOCKED" })).toBeTruthy();

    const afterUnlockEdit = await request(app)
      .post(`/api/teacher/submissions/${f.sub1._id}/grade`)
      .set(auth(f.teacher))
      .send({ action: "PUBLISH", score: 18, reason: "Phúc khảo sau khi Admin mở quyền" });
    expect(afterUnlockEdit.status).toBe(200);
    const awaitingPublication = await StudentProgressReview.findById(finalOk.body.data.id).lean();
    expect(awaitingPublication).toMatchObject({ status: "PUBLISHED", metricsSnapshot: { finalScore10: 9 }, needsUpdate: true });
    expect(await Notification.countDocuments({ userId: { $in: [f.student._id, f.parent._id] }, type: "FINAL_SUMMARY_PUBLISHED" })).toBe(2);
    expect(await GradeHistory.exists({ entityId: awaitingPublication._id, action: "FINAL_SUMMARY_ADJUSTED" })).toBeNull();
    const republish = await request(app).post(`/api/teacher/classes/${f.cls._id}/progress-reviews`).set(auth(f.teacher)).send({
      studentId: f.student.id, reviewType: "FINAL_SUMMARY", teacherComment: "Tổng kết sau phúc khảo", reason: "Xác nhận điểm mới", publishNow: true,
    });
    expect(republish.status).toBe(201);
    const updatedReview = await StudentProgressReview.findById(finalOk.body.data.id).lean();
    expect(updatedReview).toMatchObject({ status: "REVISED", metricsSnapshot: { finalScore10: 9.5 }, needsUpdate: false });
    expect(updatedReview.revisionHistory.at(-1).metricsSnapshot.finalScore10).toBe(9);
    expect(updatedReview.firstPublishedAt.getTime()).toBe(eightDaysAgo.getTime());
    expect(await GradeHistory.exists({ entityId: updatedReview._id, action: "FINAL_SUMMARY_ADJUSTED" })).toBeTruthy();
    expect(await Notification.countDocuments({
      userId: { $in: [f.student._id, f.parent._id] },
      type: "FINAL_SUMMARY_PUBLISHED",
    })).toBe(4);

    await GradebookConfig.updateOne({ classId: f.cls._id }, { $set: { editUnlockUntil: new Date(Date.now() - 1000) } });
    const afterGrantExpiry = await request(app).post(`/api/teacher/submissions/${f.sub1._id}/grade`).set(auth(f.teacher)).send({
      action: "PUBLISH", score: 17, reason: "Thử sửa sau khi hết quyền tạm",
    });
    expect(afterGrantExpiry.body.code).toBe("GRADE_EDIT_WINDOW_EXPIRED");

    // 5. Excel Export (.xlsx magic header PK\x03\x04) & Formula Injection Neutralization
    expect(sanitizeSpreadsheetCell("=SUM(A1:A2)")).toBe("'=SUM(A1:A2)");
    expect(sanitizeSpreadsheetCell("+1+1")).toBe("'+1+1");
    const exportRes = await request(app)
      .get(`/api/teacher/classes/${f.cls._id}/gradebook/export`)
      .set(auth(f.teacher))
      .buffer(true)
      .parse((res, cb) => {
        const chunks = [];
        res.on("data", (c) => chunks.push(c));
        res.on("end", () => cb(null, Buffer.concat(chunks)));
      });
    expect(exportRes.status).toBe(200);
    expect(exportRes.headers["content-type"]).toContain("spreadsheetml.sheet");
    expect(exportRes.body.slice(0, 2).toString("utf8")).toBe("PK");

    // 6. Student, Parent, Admin RBAC + FamilyLink Revocation + Demo exclusion
    const stuRes = await request(app)
      .get(`/api/student/classes/${f.cls._id}/grades`)
      .set(auth(f.student));
    expect(stuRes.status).toBe(200);
    expect(stuRes.body.data.isFinalized).toBe(true);
    expect(stuRes.body.data.finalScore10).toBe(9.5);

    const parentRes = await request(app)
      .get(`/api/parent/children/${f.student._id}/classes/${f.cls._id}/grades`)
      .set(auth(f.parent));
    expect(parentRes.status).toBe(200);
    expect(parentRes.body.data.finalScore10).toBe(9.5);

    await FamilyLink.updateOne({ parentId: f.parent._id, studentId: f.student._id }, { $set: { status: "REMOVED" } });
    expect(
      (await request(app).get(`/api/parent/children/${f.student._id}/classes/${f.cls._id}/grades`).set(auth(f.parent))).status
    ).toBe(404);

    // Strict RBAC
    expect((await request(app).get(`/api/teacher/classes/${f.cls._id}/gradebook`).set(auth(f.teacher2))).status).toBe(403);
    expect((await request(app).get(`/api/teacher/classes/${f.cls._id}/gradebook`).set(auth(f.admin))).status).toBe(403);
    expect((await request(app).get(`/api/admin/classes/${f.cls._id}/gradebook`).set(auth(f.admin))).status).toBe(200);
    expect((await request(app).get(`/api/student/classes/${f.cls._id}/grades`).set(auth(f.outsider))).status).toBe(403);
    expect(
      (await request(app).get(`/api/student/classes/${f.cls._id}/grades`).set("Authorization", "Bearer bad")).status
    ).toBe(401);

    // Demo class excluded from Prompt 10 helper
    const demoCls = await Class.create({
      className: "Lớp Demo Bảng điểm",
      classType: "FREE",
      price: 0,
      courseId: f.course._id,
      courseTitle: f.course.title,
      subjectId: f.subject._id,
      categoryId: f.category._id,
      teacherId: f.teacher._id,
      teacherName: "GV Demo",
      status: "IN_PROGRESS",
      capacity: 10,
      isDemo: true,
    });
    expect(await gradebookService.getStudentClassSummaryForProgress(demoCls._id, f.student._id)).toBeNull();
  });

  test("Finalization checks unpublished work and periodic review drafts stay private", async () => {
    const f = await seedGradebookFixture();
    const reviewsPath = `/api/teacher/classes/${f.cls._id}/progress-reviews`;
    const publishFinal = (studentId) => request(app).post(reviewsPath).set(auth(f.teacher)).send({
      studentId: String(studentId), reviewType: "FINAL_SUMMARY", teacherComment: "Tổng kết", publishNow: true,
    });
    const gradePath = `/api/teacher/classes/${f.cls._id}/gradebook`;

    const missingGroups = await publishFinal(f.lateStudent._id);
    expect(missingGroups.status).toBe(409);
    expect(missingGroups.body.code).toBe("SCORE_NOT_READY_TO_FINALIZE");

    const { _id, createdAt, updatedAt, ...attempt } = f.attempt1.toObject();
    const second = await AssessmentAttempt.create({ ...attempt, attemptNumber: 2, status: "GRADED", publishedAt: null });
    const laterAttempt = await publishFinal(f.student._id);
    expect(laterAttempt.status).toBe(409);
    expect(laterAttempt.body.message).toContain("bài kiểm tra đã chấm chưa công bố");

    await Assessment.updateOne({ _id: f.assess1._id }, { $set: { scoringMethod: "HIGHEST" } });
    await AssessmentAttempt.updateOne({ _id: second._id }, { $set: { status: "PUBLISHED", totalScore: 12 } });
    const highest = await request(app).get(gradePath).set(auth(f.teacher));
    const highestRow = highest.body.data.rows.find((row) => row.student.id === String(f.student._id));
    expect(highestRow.cells[String(f.assess1._id)]).toMatchObject({ attemptNumber: 1, normalizedScore10: 9 });

    await AssignmentSubmission.updateOne({ _id: f.sub1._id }, { $set: { workStatus: "GRADED" } });
    const matrix = await request(app).get(gradePath).set(auth(f.teacher));
    const studentRow = matrix.body.data.rows.find((row) => row.student.id === String(f.student._id));
    expect(studentRow.cells[String(f.assign1._id)]).toMatchObject({ state: "GRADED_DRAFT", score: null, draftScore: 16 });
    expect(studentRow.finalizationChecklist.blockers).toContain("Còn 1 bài tập đã chấm chưa công bố.");

    const periodic = { studentId: String(f.student._id), reviewType: "PERIODIC", periodLabel: "Tuần 1", teacherComment: "Bản công bố" };
    const initial = await request(app).post(reviewsPath).set(auth(f.teacher)).send({ ...periodic, publishNow: true });
    expect(initial.status).toBe(201);
    const edit = { ...periodic, reviewId: initial.body.data.id, periodLabel: "Tuần 1 cập nhật", teacherComment: "Bản sửa chưa công bố" };
    const draft = await request(app).post(reviewsPath).set(auth(f.teacher)).send({ ...edit, publishNow: false });
    expect(draft.body.data.draftRevision).toMatchObject({ periodLabel: edit.periodLabel, teacherComment: edit.teacherComment });
    const childGrades = `/api/parent/children/${f.student._id}/classes/${f.cls._id}/grades`;
    const parent = await request(app).get(childGrades).set(auth(f.parent));
    expect(parent.body.data.periodicReviews[0]).toMatchObject({ periodLabel: periodic.periodLabel, teacherComment: periodic.teacherComment });
    expect(parent.body.data.periodicReviews[0]).not.toHaveProperty("draftRevision");

    const noReason = await request(app).post(reviewsPath).set(auth(f.teacher)).send({ ...edit, publishNow: true });
    expect(noReason.body.code).toBe("EDIT_REASON_REQUIRED");
    const revised = await request(app).post(reviewsPath).set(auth(f.teacher)).send({ ...edit, publishNow: true, reason: "Cập nhật tuần học" });
    expect(revised.body.data).toMatchObject({ status: "REVISED", teacherComment: edit.teacherComment, draftRevision: null });
    expect(await GradeHistory.exists({ entityId: initial.body.data.id, action: "PERIODIC_REVIEW_REVISED" })).toBeTruthy();

    await RolePermission.create({ _id: "system", version: 1, overrides: { "teacher.gradebook": false, "parent.learning": false } });
    expect((await request(app).get(gradePath).set(auth(f.teacher))).status).toBe(403);
    expect((await request(app).get(childGrades).set(auth(f.parent))).status).toBe(403);
  });

  test("final review stays locked at 9/10 sessions, then publishes to student, parent, and parent overview at 10/10", async () => {
    const f = await seedGradebookFixture();
    const now = Date.now();
    const completedSessions = Array.from({ length: 8 }, (_, index) => ({
      classId: f.cls._id,
      className: f.cls.className,
      teacherId: f.teacher._id,
      title: `Buổi ${index + 2}`,
      sessionNumber: index + 2,
      startDatetime: new Date(now - (9 - index) * 86_400_000),
      endDatetime: new Date(now - (9 - index) * 86_400_000 + 3_600_000),
      actualEndAt: new Date(now - (9 - index) * 86_400_000 + 3_600_000),
      status: "COMPLETED",
    }));
    await Session.create([
      ...completedSessions,
      {
        classId: f.cls._id, className: f.cls.className, teacherId: f.teacher._id,
        title: "Buổi 10", sessionNumber: 10,
        startDatetime: new Date(now + 86_400_000), endDatetime: new Date(now + 90_000_000), status: "SCHEDULED",
      },
      {
        classId: f.cls._id, className: f.cls.className, teacherId: f.teacher._id,
        title: "Buổi đã hủy", sessionNumber: 11,
        startDatetime: new Date(now - 2 * 86_400_000), endDatetime: new Date(now - 2 * 86_400_000 + 3_600_000), status: "CANCELLED",
      },
    ]);

    const reviewsPath = `/api/teacher/classes/${f.cls._id}/progress-reviews`;
    const reportPath = `/api/teacher/classes/${f.cls._id}/gradebook`;
    const payload = { studentId: String(f.student._id), reviewType: "FINAL_SUMMARY", teacherComment: "Tổng kết chương trình", publishNow: true };
    const atNine = await request(app).get(reportPath).set(auth(f.teacher));
    expect(atNine.body.data.finalReviewReadiness).toMatchObject({ canReview: false, completedCount: 9, totalCount: 10, pendingCount: 1 });
    expect(atNine.body.data.finalReviewReadiness.reason).toContain("1 buổi học chưa hoàn thành");
    const earlyDraft = await request(app).post(reviewsPath).set(auth(f.teacher)).send({ ...payload, publishNow: false });
    expect(earlyDraft.status).toBe(409);
    expect(earlyDraft.body.code).toBe("CLASS_PROGRAM_NOT_COMPLETE");
    const earlyPublish = await request(app).post(reviewsPath).set(auth(f.teacher)).send(payload);
    expect(earlyPublish.status).toBe(409);
    expect(await StudentProgressReview.countDocuments({ classId: f.cls._id, reviewType: "FINAL_SUMMARY" })).toBe(0);

    await Session.updateOne({ classId: f.cls._id, sessionNumber: 10 }, { $set: { status: "COMPLETED", actualEndAt: new Date() } });
    await Class.updateOne({ _id: f.cls._id }, { $set: { status: "COMPLETED" } });
    const atTen = await request(app).get(reportPath).set(auth(f.teacher));
    expect(atTen.body.data.finalReviewReadiness).toMatchObject({ canReview: true, completedCount: 10, totalCount: 10, pendingCount: 0, reason: null });

    const draft = await request(app).post(reviewsPath).set(auth(f.teacher)).send({ ...payload, publishNow: false });
    expect(draft.status).toBe(201);
    expect(draft.body.data.status).toBe("DRAFT");
    const studentGradesPath = `/api/student/classes/${f.cls._id}/grades`;
    const parentGradesPath = `/api/parent/children/${f.student._id}/classes/${f.cls._id}/grades`;
    expect((await request(app).get(studentGradesPath).set(auth(f.student))).body.data.finalReview).toBeNull();
    expect((await request(app).get(parentGradesPath).set(auth(f.parent))).body.data.finalReview).toBeNull();

    const published = await request(app).post(reviewsPath).set(auth(f.teacher)).send({
      ...payload, reviewId: draft.body.data.id, publishNow: true,
      strengths: ["Tư duy tốt"], areasToImprove: ["Luyện thêm"], practicePlan: "Ôn tập theo chủ đề.",
    });
    expect(published.status).toBe(201);
    expect(published.body.data.isFinalized).toBe(true);
    const studentReport = await request(app).get(studentGradesPath).set(auth(f.student));
    const parentReport = await request(app).get(parentGradesPath).set(auth(f.parent));
    expect(studentReport.body.data.finalReview).toMatchObject({ teacherComment: payload.teacherComment, strengths: ["Tư duy tốt"] });
    expect(parentReport.body.data.finalReview).toMatchObject({ teacherComment: payload.teacherComment, practicePlan: "Ôn tập theo chủ đề." });

    const revised = await request(app).post(reviewsPath).set(auth(f.teacher)).send({
      ...payload, reviewId: published.body.data.id, teacherComment: "Đã cập nhật nhận xét", publishNow: true, reason: "Rà soát cuối khóa",
    });
    expect(revised.status).toBe(201);
    expect((await request(app).get(studentGradesPath).set(auth(f.student))).body.data.finalReview.teacherComment).toBe("Đã cập nhật nhận xét");
    expect((await request(app).get(parentGradesPath).set(auth(f.parent))).body.data.finalReview.teacherComment).toBe("Đã cập nhật nhận xét");

    const overview = await request(app).get(`/api/parent/children/${f.student._id}/learning-summary`).set(auth(f.parent));
    const overviewClass = overview.body.data.subjects.flatMap((subject) => subject.classes).find((item) => item.id === String(f.cls._id));
    expect(overview.status).toBe(200);
    expect(overviewClass.official).toMatchObject({ text: "Đã cập nhật nhận xét", snapshot: { score: expect.any(Number) } });
    expect(overviewClass.official).not.toHaveProperty("draftRevision");
  });
});
