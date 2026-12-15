const mongoose = require("mongoose");
const request = require("supertest");
const app = require("../src/app");
const {
  Assessment,
  AssessmentAttempt,
  Assignment,
  AssignmentSubmission,
  Class,
  CurriculumUnit,
  Enrollment,
  FamilyLink,
  Notification,
  Session,
  SessionAttendance,
  SessionEvaluation,
  Subject,
  SyllabusVersion,
  User,
} = require("../src/models");
const { signAccessToken } = require("../src/utils/jwt");
const sessionEvaluationService = require("../src/services/sessionEvaluationService");
const attendanceCorrectionService = require("../src/services/attendanceCorrectionService");
const { connectDB, clearDB, syncIndexes, disconnectDB } = require("./helpers/db");
const { seedActorsAndCatalog } = require("./helpers/financialFixtures");

const auth = (user) => ({ Authorization: `Bearer ${signAccessToken(user)}` });

async function seedEvaluationFixture() {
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
    email: "teacher2-eval@test.local",
    passwordHash: "hash",
    role: "TEACHER",
    status: "ACTIVE",
    teacherProfile: {
      fullName: "Giáo viên lớp khác",
      verificationStatus: "VERIFIED",
      verifiedUntil: new Date(Date.now() + 90 * 24 * 3600_000),
    },
  });
  const studentAbsent = await User.create({
    email: "student-absent-eval@test.local",
    passwordHash: "hash",
    role: "STUDENT",
    status: "ACTIVE",
    studentProfile: { fullName: "Học sinh Vắng" },
  });
  const studentUnrecorded = await User.create({
    email: "student-unrec-eval@test.local",
    passwordHash: "hash",
    role: "STUDENT",
    status: "ACTIVE",
    studentProfile: { fullName: "Học sinh Thiếu Điểm Danh" },
  });
  const outsiderStudent = await User.create({
    email: "student-outsider-eval@test.local",
    passwordHash: "hash",
    role: "STUDENT",
    status: "ACTIVE",
    studentProfile: { fullName: "Học sinh Ngoài Lớp" },
  });
  const parent = await User.create({
    email: "parent-eval@test.local",
    passwordHash: "hash",
    role: "PARENT",
    status: "ACTIVE",
    parentProfile: { fullName: "Phụ huynh Đánh giá" },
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
    { $set: { learningSkills: [{ name: "Phân tích đề bài" }, { name: "Trình bày lời giải" }] } }
  );
  const refreshedSubject = await Subject.findById(subject._id).lean();
  const skillId = refreshedSubject.learningSkills[0]._id;

  const syllabus = await SyllabusVersion.create({
    courseId: course._id,
    versionNumber: 1,
    title: "Đề cương V4 Đánh giá",
    status: "PUBLISHED",
    publishedAt: new Date(),
    createdBy: admin._id,
  });
  const unit = await CurriculumUnit.create({
    courseId: course._id,
    syllabusVersionId: syllabus._id,
    unitOrder: 1,
    chapter: "Chương 1",
    title: "Chuyên đề Phương trình",
    objectives: [{ title: "Giải phương trình bậc nhất", description: "Thành thạo biến đổi tương đương" }],
    skills: [{ skillId, name: "Phân tích đề bài" }],
    createdBy: admin._id,
  });

  const now = Date.now();
  const cls = await Class.create({
    className: "Toán 9A — Đánh giá V4",
    classType: "FREE",
    price: 0,
    courseId: course._id,
    courseTitle: course.title,
    syllabusVersionId: syllabus._id,
    subjectId: subject._id,
    categoryId: category._id,
    teacherId: teacher._id,
    teacherName: teacher.teacherProfile?.fullName || "Giáo viên Đánh giá",
    status: "IN_PROGRESS",
    capacity: 20,
    enrolledCount: 3,
    startDate: new Date(now - 5 * 24 * 3600_000),
    endDate: new Date(now + 30 * 24 * 3600_000),
  });

  const session = await Session.create({
    classId: cls._id,
    className: cls.className,
    teacherId: teacher._id,
    title: "Buổi 1: Phương trình bậc nhất",
    sessionNumber: 1,
    startDatetime: new Date(now - 30 * 3600_000),
    endDatetime: new Date(now - 28 * 3600_000),
    actualEndAt: new Date(now - 28 * 3600_000), // > 24h ago for overdue test
    status: "COMPLETED",
    publishedLearning: {
      title: "Buổi 1: Phương trình bậc nhất",
      curriculumUnitId: unit._id,
      content: "Nội dung phương trình bậc nhất",
    },
  });

  const cancelledSession = await Session.create({
    classId: cls._id,
    className: cls.className,
    teacherId: teacher._id,
    title: "Buổi 2: Đã hủy",
    sessionNumber: 2,
    startDatetime: new Date(now - 26 * 3600_000),
    endDatetime: new Date(now - 25 * 3600_000),
    status: "CANCELLED",
  });

  const enrollments = await Enrollment.insertMany([
    {
      classId: cls._id,
      courseId: course._id,
      teacherId: teacher._id,
      studentId: student._id,
      paymentSource: "FREE",
      enrollmentStatus: "CONFIRMED",
      enrolledAt: new Date(now - 4 * 24 * 3600_000),
    },
    {
      classId: cls._id,
      courseId: course._id,
      teacherId: teacher._id,
      studentId: studentAbsent._id,
      paymentSource: "FREE",
      enrollmentStatus: "CONFIRMED",
      enrolledAt: new Date(now - 4 * 24 * 3600_000),
    },
    {
      classId: cls._id,
      courseId: course._id,
      teacherId: teacher._id,
      studentId: studentUnrecorded._id,
      paymentSource: "FREE",
      enrollmentStatus: "CONFIRMED",
      enrolledAt: new Date(now - 4 * 24 * 3600_000),
    },
  ]);

  // Student 1: PRESENT, Student 2: ABSENT, Student 3: no SessionAttendance record (UNRECORDED)
  const attPresent = await SessionAttendance.create({
    sessionId: session._id,
    classId: cls._id,
    studentId: student._id,
    attendanceStatus: "PRESENT",
    evaluationStatus: "FINALIZED",
    attendancePercentage: 95,
    scheduledOnlineSeconds: 5100,
    finalizedAt: new Date(now - 27 * 3600_000),
  });
  await SessionAttendance.create({
    sessionId: session._id,
    classId: cls._id,
    studentId: studentAbsent._id,
    attendanceStatus: "ABSENT",
    evaluationStatus: "FINALIZED",
    attendancePercentage: 0,
    finalizedAt: new Date(now - 27 * 3600_000),
  });

  // Linked Assignment (published score 8/10 for student 1) & Linked Assessment (draft score 7/10 — must NOT leak)
  const assignment = await Assignment.create({
    classId: cls._id,
    courseId: course._id,
    teacherId: teacher._id,
    sessionId: session._id,
    title: "Bài tập buổi 1",
    description: "Bài tập luyện tập buổi 1",
    maxScore: 10,
    dueAt: new Date(now + 24 * 3600_000),
    status: "PUBLISHED",
    publishedAt: new Date(now - 29 * 3600_000),
  });
  await AssignmentSubmission.create({
    assignmentId: assignment._id,
    classId: cls._id,
    studentId: student._id,
    enrollmentId: enrollments[0]._id,
    workStatus: "PUBLISHED",
    score: 8,
    maxScoreSnapshot: 10,
    normalizedScore10: 8,
    publishedAt: new Date(now - 10 * 3600_000),
  });

  const assessment = await Assessment.create({
    classId: cls._id,
    courseId: course._id,
    teacherId: teacher._id,
    sessionId: session._id,
    title: "Kiểm tra nhanh buổi 1",
    assessmentType: "POST_SESSION",
    openAt: new Date(now - 30 * 3600_000),
    closeAt: new Date(now - 28 * 3600_000),
    durationMinutes: 15,
    totalPoints: 10,
    questionCount: 1,
    status: "CLOSED",
  });
  await AssessmentAttempt.create({
    assessmentId: assessment._id,
    classId: cls._id,
    studentId: student._id,
    enrollmentId: enrollments[0]._id,
    attemptNumber: 1,
    startedAt: new Date(now - 29 * 3600_000),
    serverExpiresAt: new Date(now - 28 * 3600_000),
    submittedAt: new Date(now - 28.5 * 3600_000),
    status: "GRADED", // draft grade, NOT published
    totalScore: 7,
    maxScoreSnapshot: 10,
    normalizedScore10: 7,
  });

  return {
    admin,
    teacher: await User.findById(teacher._id),
    teacher2,
    student,
    studentAbsent,
    studentUnrecorded,
    outsiderStudent,
    parent,
    cls,
    session,
    cancelledSession,
    attPresent,
    unit,
    objectiveId: unit.objectives[0]._id,
    skillId,
    course,
    subject,
    category,
  };
}

describe("Prompt 08 — Session Evaluation, Evidence Aggregation, 24h Reminder, Attendance Correction & RBAC", () => {
  beforeAll(async () => {
    await connectDB();
    await syncIndexes();
  });

  beforeEach(clearDB);

  afterAll(async () => {
    await disconnectDB();
  });

  test("Workspace evidence, absent vs unrecorded distinction, draft isolation, bulk publish, edit history & RBAC", async () => {
    const f = await seedEvaluationFixture();

    // Cancelled session cannot be evaluated
    const cancelRes = await request(app)
      .get(`/api/teacher/sessions/${f.cancelledSession._id}/evaluations`)
      .set(auth(f.teacher));
    expect(cancelRes.status).toBe(409);
    expect(cancelRes.body.code).toBe("SESSION_NOT_COMPLETED");

    // 1. Load workspace: checks attendance distinction + evidence aggregation
    const wsRes = await request(app)
      .get(`/api/teacher/sessions/${f.session._id}/evaluations`)
      .set(auth(f.teacher));
    expect(wsRes.status).toBe(200);
    expect(wsRes.body.data.stats).toMatchObject({
      totalStudents: 3,
      eligible: 2,
      absent: 1,
      evaluated: 0,
    });
    const rowPresent = wsRes.body.data.items.find((i) => i.student.id === String(f.student._id));
    const rowAbsent = wsRes.body.data.items.find((i) => i.student.id === String(f.studentAbsent._id));
    const rowUnrec = wsRes.body.data.items.find((i) => i.student.id === String(f.studentUnrecorded._id));

    expect(rowPresent.evaluation.attendanceStatusSnapshot).toBe("PRESENT");
    expect(rowPresent.evidence.assignments[0]).toMatchObject({ publishedScore: 8, normalizedScore10: 8 });
    expect(rowPresent.evidence.assessments[0]).toMatchObject({
      publishedScore: null,
      draftScore: 7,
      isDraft: true,
    });
    expect(rowAbsent.evaluation.status).toBe("NOT_EVALUATED_ABSENT");
    expect(rowAbsent.evaluation.masteryLevel).toBeNull();
    // Missing attendance record MUST NOT default to ABSENT
    expect(rowUnrec.evaluation.attendanceStatusSnapshot).toBe("UNRECORDED");
    expect(rowUnrec.evaluation.status).toBe("PENDING");

    // 2. Absent student cannot be graded with masteryLevel
    const gradeAbsent = await request(app)
      .put(`/api/teacher/sessions/${f.session._id}/evaluations`)
      .set(auth(f.teacher))
      .send({
        action: "PUBLISH",
        evaluations: [
          {
            studentId: String(f.studentAbsent._id),
            masteryLevel: "NOT_ACHIEVED",
            personalComment: "Vắng mặt",
            nextPracticeContent: "Xem lại",
          },
        ],
      });
    expect(gradeAbsent.status).toBe(409);
    expect(gradeAbsent.body.code).toBe("ABSENT_STUDENT_CANNOT_BE_GRADED");

    // 3. Save draft for student 1 -> Student & Parent MUST NOT see draft!
    const draftRes = await request(app)
      .put(`/api/teacher/sessions/${f.session._id}/evaluations`)
      .set(auth(f.teacher))
      .send({
        action: "SAVE_DRAFT",
        evaluations: [
          {
            studentId: String(f.student._id),
            masteryLevel: "GOOD",
            objectiveCompletionLevel: "GOOD",
            attitudeLevel: "GOOD",
            skillIds: [String(f.skillId)],
            personalComment: "Bản nháp chưa công bố",
            nextPracticeContent: "Làm thêm bài tập nâng cao",
          },
        ],
      });
    expect(draftRes.status).toBe(200);
    expect(draftRes.body.data.updatedCount).toBe(1);

    const stuDraftCheck = await request(app)
      .get(`/api/student/sessions/${f.session._id}/evaluation`)
      .set(auth(f.student));
    expect(stuDraftCheck.status).toBe(200);
    expect(stuDraftCheck.body.data.evaluation).toBeNull();

    const parentDraftCheck = await request(app)
      .get(`/api/parent/children/${f.student._id}/evaluations`)
      .set(auth(f.parent));
    expect(parentDraftCheck.status).toBe(200);
    expect(parentDraftCheck.body.data.items).toHaveLength(0);

    // 4. Bulk publish: student 1 complete, studentUnrecorded incomplete -> skips incomplete, publishes only student 1!
    const bulkPub = await request(app)
      .put(`/api/teacher/sessions/${f.session._id}/evaluations`)
      .set(auth(f.teacher))
      .send({
        action: "PUBLISH",
        evaluations: [
          {
            studentId: String(f.student._id),
            masteryLevel: "GOOD",
            objectiveCompletionLevel: "GOOD",
            attitudeLevel: "ACHIEVED",
            skillIds: [String(f.skillId)],
            improvementAreas: ["Trình bày bước trung gian"],
            personalComment: "Hiểu bài rất tốt và tích cực phát biểu.",
            nextPracticeContent: "Làm 5 bài tập vận dụng chương 1.",
          },
          {
            studentId: String(f.studentUnrecorded._id),
            masteryLevel: "ACHIEVED",
            personalComment: "", // incomplete!
            nextPracticeContent: "",
          },
        ],
      });
    expect(bulkPub.status).toBe(200);
    expect(bulkPub.body.data.publishedCount).toBe(1);
    expect(bulkPub.body.data.skippedIncomplete).toHaveLength(1);

    // Concurrent/duplicate publish stays at 1 SessionEvaluation document
    expect(
      await SessionEvaluation.countDocuments({ sessionId: f.session._id, studentId: f.student._id })
    ).toBe(1);

    // Student & Parent now see published evaluation
    const stuPub = await request(app)
      .get(`/api/student/sessions/${f.session._id}/evaluation`)
      .set(auth(f.student));
    expect(stuPub.status).toBe(200);
    expect(stuPub.body.data.evaluation).toMatchObject({
      masteryLevel: "GOOD",
      personalComment: "Hiểu bài rất tốt và tích cực phát biểu.",
      nextPracticeContent: "Làm 5 bài tập vận dụng chương 1.",
    });

    const parentPub = await request(app)
      .get(`/api/parent/children/${f.student._id}/evaluations`)
      .set(auth(f.parent));
    expect(parentPub.status).toBe(200);
    expect(parentPub.body.data.items).toHaveLength(1);
    expect(parentPub.body.data.items[0].personalComment).toBe("Hiểu bài rất tốt và tích cực phát biểu.");

    // 5. Editing published evaluation as SAVE_DRAFT keeps old published comment visible to Student/Parent!
    const evDoc = await SessionEvaluation.findOne({ sessionId: f.session._id, studentId: f.student._id }).lean();
    await request(app)
      .patch(`/api/teacher/session-evaluations/${evDoc._id}`)
      .set(auth(f.teacher))
      .send({
        action: "SAVE_DRAFT",
        personalComment: "Nội dung sửa nháp chưa công bố lại",
      });
    const stuStillOld = await request(app)
      .get(`/api/student/sessions/${f.session._id}/evaluation`)
      .set(auth(f.student));
    expect(stuStillOld.body.data.evaluation.personalComment).toBe("Hiểu bài rất tốt và tích cực phát biểu.");

    // Re-publishing published evaluation requires editReason & records editHistory
    const editNoReason = await request(app)
      .patch(`/api/teacher/session-evaluations/${evDoc._id}`)
      .set(auth(f.teacher))
      .send({ action: "PUBLISH", personalComment: "Nhận xét đã cập nhật" });
    expect(editNoReason.status).toBe(400);
    expect(editNoReason.body.code).toBe("EDIT_REASON_REQUIRED");

    const editOk = await request(app)
      .patch(`/api/teacher/session-evaluations/${evDoc._id}`)
      .set(auth(f.teacher))
      .send({
        action: "PUBLISH",
        masteryLevel: "ACHIEVED",
        personalComment: "Nhận xét đã cập nhật sau rà soát",
        editReason: "Cập nhật sau khi chấm xong bài tập buổi 1",
      });
    expect(editOk.status).toBe(200);
    expect(editOk.body.data.editHistory).toHaveLength(1);
    expect(editOk.body.data.editHistory[0]).toMatchObject({
      reason: "Cập nhật sau khi chấm xong bài tập buổi 1",
      previousMasteryLevel: "GOOD",
      newMasteryLevel: "ACHIEVED",
    });

    // 6. Strict RBAC & Parent revocation
    expect((await request(app).get(`/api/teacher/sessions/${f.session._id}/evaluations`).set(auth(f.teacher2))).status).toBe(403);
    expect((await request(app).get(`/api/teacher/sessions/${f.session._id}/evaluations`).set(auth(f.admin))).status).toBe(403);
    expect((await request(app).get(`/api/admin/classes/${f.cls._id}/evaluations/summary`).set(auth(f.admin))).status).toBe(200);
    expect((await request(app).get(`/api/student/sessions/${f.session._id}/evaluation`).set(auth(f.outsiderStudent))).status).toBe(403);
    expect(
      (await request(app).get(`/api/student/sessions/${f.session._id}/evaluation`).set("Authorization", "Bearer bad-token")).status
    ).toBe(401);

    await FamilyLink.updateOne({ parentId: f.parent._id, studentId: f.student._id }, { $set: { status: "REMOVED" } });
    expect((await request(app).get(`/api/parent/children/${f.student._id}/evaluations`).set(auth(f.parent))).status).toBe(404);
  });

  test("reminders skip sessions before rollout and include a session ending at the rollout timestamp", async () => {
    const f = await seedEvaluationFixture();
    const now = new Date();
    const endedAt = f.session.actualEndAt;
    const historic = await Session.create({
      classId: f.cls._id,
      className: f.cls.className,
      teacherId: f.teacher._id,
      title: "Buổi trước mốc triển khai",
      sessionNumber: 3,
      status: "COMPLETED",
      startDatetime: new Date(endedAt.getTime() - 3600_000),
      endDatetime: new Date(endedAt.getTime() - 1),
    });
    const env = jest.replaceProperty(process, "env", { ...process.env, SESSION_EVALUATION_ROLLOUT_AT: endedAt.toISOString() });
    try {
      expect(await sessionEvaluationService.sendSessionEvaluationReminders(now)).toEqual({ checked: 1, reminded: 1 });
      expect(await sessionEvaluationService.sendSessionEvaluationReminders(now)).toEqual({ checked: 1, reminded: 0 });
      expect(await Notification.countDocuments({ dedupeKey: `SESSION_EVALUATION_REMINDER:${historic.id}` })).toBe(0);
      expect(await Notification.countDocuments({ dedupeKey: `SESSION_EVALUATION_REMINDER:${f.session.id}` })).toBe(1);
    } finally {
      env.restore();
    }
  });

  test("24h overdue reminder (deduplicated), attendance correction flags needsReview, and demo exclusion", async () => {
    const f = await seedEvaluationFixture();

    // 1. 24h reminder fires once for overdue completed session, ignores cancelled session, dedupes on 2nd run
    const r1 = await sessionEvaluationService.sendSessionEvaluationReminders();
    expect(r1.reminded).toBe(1);
    const r2 = await sessionEvaluationService.sendSessionEvaluationReminders();
    expect(r2.reminded).toBe(0);

    const reminders = await Notification.find({ type: "SESSION_EVALUATION_REMINDER" }).lean();
    expect(reminders).toHaveLength(1);
    expect(String(reminders[0].userId)).toBe(String(f.teacher._id));

    // 2. Publish evaluation for student 1, then approve attendance correction -> flags needsReview without overwriting comment
    await request(app)
      .put(`/api/teacher/sessions/${f.session._id}/evaluations`)
      .set(auth(f.teacher))
      .send({
        action: "PUBLISH",
        evaluations: [
          {
            studentId: String(f.student._id),
            masteryLevel: "GOOD",
            personalComment: "Nhận xét gốc không bị ghi đè.",
            nextPracticeContent: "Ôn lại bài cũ.",
          },
        ],
      });

    // Request & approve attendance correction PRESENT -> LATE
    await attendanceCorrectionService.requestCorrection(
      String(f.teacher._id),
      String(f.session._id),
      String(f.attPresent._id),
      {
        requestedStatus: "LATE",
        reason: "Vào muộn do sự cố mạng",
      }
    );
    const attDoc = await SessionAttendance.findById(f.attPresent._id).lean();
    await attendanceCorrectionService.reviewCorrection(
      f.admin._id,
      String(attDoc._id),
      String(attDoc.correctionRequest._id),
      { decision: "MANUAL", attendanceStatus: "LATE", reviewNote: "Xác nhận đi muộn" }
    );

    const flagged = await SessionEvaluation.findOne({ sessionId: f.session._id, studentId: f.student._id }).lean();
    expect(flagged.needsReview).toBe(true);
    expect(flagged.attendanceStatusSnapshot).toBe("LATE");
    expect(flagged.personalComment).toBe("Nhận xét gốc không bị ghi đè.");

    // 3. Helper for Prompt 09 returns published non-demo evaluations & excludes demo classes
    const published = await sessionEvaluationService.getPublishedSessionEvaluations(f.cls._id);
    expect(published).toHaveLength(1);
    expect(published[0].masteryLevel).toBe("GOOD");

    const demoCls = await Class.create({
      className: "Lớp Demo Đánh giá",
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
    expect(await sessionEvaluationService.getPublishedSessionEvaluations(demoCls._id)).toEqual([]);

    // 4. Admin compliance monitoring returns accurate overdue count
    const complianceRes = await request(app)
      .get("/api/admin/learning/evaluation-compliance?overdueOnly=true")
      .set(auth(f.admin));
    expect(complianceRes.status).toBe(200);
    expect(complianceRes.body.data.overdueSessionsCount).toBe(1);
  });
});
