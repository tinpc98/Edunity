const fs = require("node:fs");
const path = require("node:path");
const mongoose = require("mongoose");
const express = require("express");
const app = require("../src/app");
const {
  Assessment,
  AssessmentAttempt,
  AssessmentQuestion,
  Class,
  CurriculumUnit,
  Enrollment,
  FamilyLink,
  Session,
  Subject,
  SyllabusVersion,
  User,
} = require("../src/models");
const assessmentService = require("../src/services/assessmentService");
const { hashPassword } = require("../src/utils/password");
const { connectDB, clearDB, syncIndexes, disconnectDB } = require("./helpers/db");
const { seedActorsAndCatalog } = require("./helpers/financialFixtures");

const dist = process.env.EDUNITY_ASSESSMENT_TEST_DIST;
const browserSuite = dist ? describe : describe.skip;

browserSuite("Prompt 07 Full-Stack in Chrome with isolated Express and MongoDB Replica Set", () => {
  const password = "IsolatedAssessmentP07!";
  let server;
  let browser;
  let base;

  beforeAll(async () => {
    const client = path.resolve(dist);
    const index = path.join(client, "index.html");
    if (!fs.existsSync(index)) throw new Error("Build frontend with VITE_API_BASE_URL=/api first");

    await connectDB();
    await syncIndexes();

    const host = express();
    host.use((req, res, next) => (req.path.startsWith("/api/") ? app(req, res, next) : next()));
    host.use(express.static(client));
    host.get(/^(?!\/api\/).*/, (_req, res) => res.sendFile(index));
    server = await new Promise((resolve, reject) => {
      const listener = host.listen(0, "127.0.0.1", () => resolve(listener));
      listener.on("error", reject);
    });
    base = `http://127.0.0.1:${server.address().port}`;
    const { chromium } = require("../../FrontEnd/node_modules/@playwright/test");
    browser = await chromium.launch({ channel: process.env.EDUNITY_FAMILY_TEST_BROWSER || "chrome" });
  });

  beforeEach(clearDB);

  afterAll(async () => {
    if (browser) await browser.close();
    if (server) await new Promise((resolve) => server.close(resolve));
    await disconnectDB();
  });

  async function loginAs(context, email) {
    const page = await context.newPage();
    await page.goto(`${base}/login`);
    await page.getByLabel(/Email/i).fill(email);
    await page.getByLabel(/Mật khẩu/i).fill(password);
    await page.getByRole("main").getByRole("button", { name: /Đăng nhập/i }).click();
    await page.waitForURL((url) => !url.pathname.endsWith("/login"), { timeout: 15_000 });
    return page;
  }

  async function seedChromeFixture() {
    const { admin, teacher, student, category, course, subject } = await seedActorsAndCatalog();
    const parent = await User.create({
      email: "parent-p07-chrome@test.local",
      passwordHash: hashPassword(password),
      role: "PARENT",
      status: "ACTIVE",
      parentProfile: { fullName: "Phụ huynh Chrome P07" },
    });
    await User.updateOne(
      { _id: teacher._id },
      {
        $set: {
          passwordHash: hashPassword(password),
          "teacherProfile.verificationStatus": "VERIFIED",
          "teacherProfile.verifiedUntil": new Date(Date.now() + 90 * 24 * 3600_000),
        },
      }
    );
    await User.updateOne({ _id: student._id }, { $set: { passwordHash: hashPassword(password) } });
    await Subject.updateOne({ _id: subject._id }, { $set: { learningSkills: [{ name: "Tư duy đại số" }] } });
    const syllabus = await SyllabusVersion.create({
      courseId: course._id,
      versionNumber: 1,
      title: "Đề cương Chrome P07",
      status: "PUBLISHED",
      publishedAt: new Date(),
      createdBy: admin._id,
    });
    await CurriculumUnit.create({
      courseId: course._id,
      syllabusVersionId: syllabus._id,
      unitOrder: 1,
      chapter: "Chương 1",
      title: "Chuyên đề Kiểm tra Chrome",
      objectives: [{ title: "Giải phương trình cơ bản" }],
      createdBy: admin._id,
    });

    const now = Date.now();
    const cls = await Class.create({
      className: "Toán 10 Chrome Kiểm tra",
      classType: "FREE",
      price: 0,
      courseId: course._id,
      courseTitle: course.title,
      syllabusVersionId: syllabus._id,
      subjectId: subject._id,
      categoryId: category._id,
      teacherId: teacher._id,
      teacherName: teacher.teacherProfile?.fullName || "Giáo viên Chrome",
      status: "IN_PROGRESS",
      capacity: 20,
      enrolledCount: 1,
      startDate: new Date(now - 2 * 24 * 3600_000),
      endDate: new Date(now + 30 * 24 * 3600_000),
    });
    const lesson = await Session.create({
      classId: cls._id,
      className: cls.className,
      teacherId: teacher._id,
      title: "Buổi 1: Ôn tập",
      sessionNumber: 1,
      startDatetime: new Date(now + 24 * 3600_000),
      endDatetime: new Date(now + 25 * 3600_000),
      status: "SCHEDULED",
    });
    await Enrollment.create({
      classId: cls._id,
      courseId: course._id,
      teacherId: teacher._id,
      studentId: student._id,
      paymentSource: "FREE",
      enrollmentStatus: "CONFIRMED",
      confirmedAt: new Date(now - 3600_000),
    });
    await FamilyLink.create({
      inviteId: new mongoose.Types.ObjectId(),
      parentId: parent._id,
      studentId: student._id,
      status: "LINKED",
      confirmedAt: new Date(),
    });
    return { teacher, student, parent, cls, course, lesson };
  }

  test("Chrome full-stack: Teacher creates & publishes -> Student answers, reloads & submits -> Teacher grades essay & publishes -> Student & Parent view -> Revoke FamilyLink", async () => {
    const { expect: ui } = require("../../FrontEnd/node_modules/@playwright/test");
    const { teacher, student, parent, cls, lesson } = await seedChromeFixture();

    const teacherCtx = await browser.newContext();
    const studentCtx = await browser.newContext();
    const parentCtx = await browser.newContext();

    try {
      // 1. Teacher creates assessment and adds MCQ + True/False + Short Answer questions
      const tPage = await loginAs(teacherCtx, teacher.email);
      await tPage.goto(`${base}/teacher/classes/${cls._id}`);
      await tPage.getByRole("tab", { name: /Buổi học/ }).click();
      const workspace = tPage.locator(`#workspace-${lesson.id}`);
      await workspace.getByRole("tab", { name: "Kiểm tra" }).click();
      await workspace.getByRole("button", { name: /Tạo bài kiểm tra$/i }).click();

      const editorDialog = tPage.getByRole("dialog", { name: /Tạo bài kiểm tra mới/i });
      await editorDialog.getByLabel(/Tiêu đề bài kiểm tra/i).fill("Kiểm tra giữa chương Chrome");
      await editorDialog.getByRole("button", { name: /Tạo đề kiểm tra/i }).click();

      // Question Manager modal opens automatically after creating draft
      const qManager = tPage.getByRole("dialog", { name: /Quản lý câu hỏi/i });
      await ui(qManager).toBeVisible({ timeout: 15_000 });

      // Add Q1: SINGLE_CHOICE (6 pts)
      await qManager.getByRole("button", { name: /Thêm câu hỏi/i }).click();
      let qModal = tPage.getByRole("dialog", { name: /Thêm câu hỏi mới/i });
      await qModal.getByLabel(/Điểm tối đa của câu/i).fill("6");
      await qModal.getByLabel(/Nội dung câu hỏi/i).fill("3 + 5 bằng bao nhiêu?");
      await qModal.getByLabel(/Phương án A/i).fill("7");
      await qModal.getByLabel(/Phương án B/i).fill("8");
      await qModal.getByRole("radio", { name: "B", exact: true }).check();
      await qModal.getByRole("button", { name: /Lưu câu hỏi/i }).click();
      await ui(qManager.getByText("3 + 5 bằng bao nhiêu?")).toBeVisible({ timeout: 10_000 });

      // Add Q2: TRUE_FALSE (4 pts)
      await qManager.getByRole("button", { name: /Thêm câu hỏi/i }).click();
      qModal = tPage.getByRole("dialog", { name: /Thêm câu hỏi mới/i });
      await qModal.getByLabel(/Dạng câu hỏi/i).click();
      await tPage.locator(".ant-select-item-option").filter({ hasText: "Đúng / Sai" }).click();
      await qModal.getByLabel(/Điểm tối đa của câu/i).fill("4");
      await qModal.getByLabel(/Nội dung câu hỏi/i).fill("Số 10 chia hết cho 2.");
      await qModal.getByRole("button", { name: /Lưu câu hỏi/i }).click();
      await ui(qManager.getByText("Số 10 chia hết cho 2.")).toBeVisible({ timeout: 10_000 });

      // Add Q3: SHORT_ANSWER (10 pts)
      await qManager.getByRole("button", { name: /Thêm câu hỏi/i }).click();
      qModal = tPage.getByRole("dialog", { name: /Thêm câu hỏi mới/i });
      await qModal.getByLabel(/Dạng câu hỏi/i).click();
      await tPage.locator(".ant-select-item-option").filter({ hasText: "Trả lời ngắn / Tự luận" }).click();
      await qModal.getByLabel(/Điểm tối đa của câu/i).fill("10");
      await qModal.getByLabel(/Nội dung câu hỏi/i).fill("Nêu tính chất giao hoán của phép cộng.");
      await qModal.getByRole("button", { name: /Lưu câu hỏi/i }).click();
      await ui(qManager.getByText("Nêu tính chất giao hoán của phép cộng.")).toBeVisible({ timeout: 10_000 });

      // Close question manager and publish assessment
      await qManager.getByRole("button", { name: "Đóng", exact: true }).last().click();
      await tPage.getByRole("button", { name: /Công bố đề/i }).click();
      await tPage.locator(".ant-popover").getByRole("button", { name: "Công bố", exact: true }).click();
      await ui(tPage.getByText("Đã công bố").first()).toBeVisible({ timeout: 10_000 });
      expect(await Assessment.countDocuments({ classId: cls._id, sessionId: lesson._id, title: "Kiểm tra giữa chương Chrome" })).toBe(1);
      await tPage.getByRole("tablist").first().getByRole("tab", { name: "Kiểm tra", exact: true }).click();
      await ui(tPage.getByText("Kiểm tra giữa chương Chrome", { exact: true }).filter({ visible: true })).toBeVisible();

      // 2. Student opens /student/assessments, starts, answers, reloads page, resumes & submits
      const sPage = await loginAs(studentCtx, student.email);
      await sPage.goto(`${base}/student/assessments`);
      await ui(sPage.getByText("Kiểm tra giữa chương Chrome")).toBeVisible({ timeout: 15_000 });
      await sPage.goto(`${base}/student/classes/${cls._id}?sessionId=${lesson.id}`);
      const studentLesson = sPage.getByRole("dialog");
      await studentLesson.getByRole("tab", { name: "Kiểm tra" }).click();
      await studentLesson.getByRole("button", { name: /Bắt đầu làm bài/i }).click();

      let taker = sPage.getByRole("dialog", { name: /Kiểm tra giữa chương Chrome/i });
      await ui(taker).toBeVisible({ timeout: 15_000 });
      await taker.getByRole("radio", { name: /B\.\s*8/i }).check();
      await taker.getByRole("button", { name: /Câu tiếp/i }).click();
      await taker.getByRole("radio", { name: /Đúng/i }).check();
      await taker.getByRole("button", { name: /Câu tiếp/i }).click();
      await taker.getByLabel(/Trả lời câu 3/i).fill("a + b = b + a với mọi số thực.");
      await taker.getByRole("button", { name: /Lưu nháp/i }).click();
      await ui(taker.getByText(/Đã lưu lúc/i)).toBeVisible({ timeout: 10_000 });

      // Reload page to verify recovery without losing answers
      await sPage.goto(`${base}/student/assessments`);
      await ui(sPage.getByRole("button", { name: /Tiếp tục làm bài/i })).toBeVisible({ timeout: 15_000 });
      await sPage.getByRole("button", { name: /Tiếp tục làm bài/i }).click();
      taker = sPage.getByRole("dialog", { name: /Kiểm tra giữa chương Chrome/i });
      await ui(taker.getByText("Đã trả lời: 3/3 câu")).toBeVisible({ timeout: 10_000 });

      await taker.getByRole("button", { name: /Nộp bài/i }).click();
      await sPage.getByRole("button", { name: /Nộp bài ngay/i }).click();
      await ui(sPage.getByText(/đang chờ giáo viên chấm/i)).toBeVisible({ timeout: 15_000 });

      // 3. Teacher grades the Short Answer (6/10 => total 16/20 => 8/10) and publishes
      await tPage.reload();
      await tPage.getByRole("tab", { name: "Kiểm tra" }).click();
      await tPage.getByRole("button", { name: /Chấm bài & Kết quả/i }).click();
      const gradeDialog = tPage.getByRole("dialog", { name: /Chấm bài & Kết quả/i });
      await ui(gradeDialog).toBeVisible({ timeout: 15_000 });
      await gradeDialog.getByRole("button", { name: "Chấm bài", exact: true }).click();
      await gradeDialog.getByLabel(/Điểm câu 3/i).fill("6");
      await gradeDialog.getByLabel(/Nhận xét chung/i).fill("Làm bài chắc chắn, trình bày tốt.");
      await gradeDialog.getByRole("button", { name: /Lưu & Công bố điểm/i }).click();
      await ui(gradeDialog.getByText(/16\/20/i)).toBeVisible({ timeout: 15_000 });

      // 4. Student sees published score 16/20 (Thang 10: 8)
      await sPage.goto(`${base}/student/assessments`);
      await ui(sPage.getByText(/16\/20/i)).toBeVisible({ timeout: 15_000 });

      // 5. Parent sees published score & feedback on Child Progress Page
      const pPage = await loginAs(parentCtx, parent.email);
      await pPage.goto(`${base}/parent/children/${student._id}/progress`);
      await ui(pPage.getByText("Kiểm tra giữa chương Chrome")).toBeVisible({ timeout: 15_000 });
      await ui(pPage.getByText(/16\/20/i)).toBeVisible({ timeout: 10_000 });
      await ui(pPage.getByText("Làm bài chắc chắn, trình bày tốt.")).toBeVisible({ timeout: 10_000 });
      await pPage.getByText("Đề cương và nội dung buổi học", { exact: true }).click();
      await pPage.getByRole("button", { name: "Buổi 1: Ôn tập", exact: true }).click();
      const parentLesson = pPage.getByRole("dialog", { name: "Buổi 1: Ôn tập" });
      await parentLesson.getByRole("tab", { name: "Kiểm tra" }).click();
      await ui(parentLesson.getByText(/16\/20/i)).toBeVisible();

      // 6. Revoke FamilyLink -> Parent immediately loses access on reload
      await FamilyLink.updateOne({ parentId: parent._id, studentId: student._id }, { $set: { status: "REMOVED" } });
      await pPage.reload();
      await ui(pPage.getByText("Kiểm tra giữa chương Chrome")).toHaveCount(0, { timeout: 10_000 });
    } finally {
      await Promise.all([teacherCtx.close(), studentCtx.close(), parentCtx.close()]);
    }
  }, 180_000);

  test("Chrome full-stack: Expired attempt auto-submits cleanly via backend sweep", async () => {
    const { expect: ui } = require("../../FrontEnd/node_modules/@playwright/test");
    const { teacher, student, cls, course } = await seedChromeFixture();

    const assessment = await Assessment.create({
      classId: cls._id,
      courseId: course._id,
      teacherId: teacher._id,
      title: "Kiểm tra hết giờ tự nộp",
      assessmentType: "MID_SESSION",
      openAt: new Date(Date.now() - 60_000),
      closeAt: new Date(Date.now() + 3600_000),
      durationMinutes: 10,
      maxAttempts: 1,
      showResultPolicy: "IMMEDIATE_AFTER_SUBMIT",
      totalPoints: 10,
      questionCount: 1,
      hasManualQuestions: false,
      status: "PUBLISHED",
      publishedAt: new Date(),
    });
    await AssessmentQuestion.create({
      assessmentId: assessment._id,
      classId: cls._id,
      order: 1,
      questionType: "TRUE_FALSE",
      prompt: "5 > 3",
      options: [
        { key: "TRUE", text: "Đúng" },
        { key: "FALSE", text: "Sai" },
      ],
      correctAnswerKey: "TRUE",
      points: 10,
      gradingMode: "AUTO",
    });

    const studentCtx = await browser.newContext();
    try {
      const sPage = await loginAs(studentCtx, student.email);
      await sPage.goto(`${base}/student/assessments`);
      await sPage.getByRole("button", { name: /Bắt đầu làm bài/i }).click();
      const taker = sPage.getByRole("dialog", { name: /Kiểm tra hết giờ tự nộp/i });
      await ui(taker).toBeVisible({ timeout: 15_000 });
      await taker.getByRole("radio", { name: /Đúng/i }).check();
      await taker.getByRole("button", { name: /Lưu nháp/i }).click();
      await ui(taker.getByText(/Đã lưu lúc/i)).toBeVisible({ timeout: 10_000 });

      // Simulate server deadline expiry & cron auto-submit
      await AssessmentAttempt.updateMany(
        { assessmentId: assessment._id, studentId: student._id },
        { $set: { serverExpiresAt: new Date(Date.now() - 5_000) } }
      );
      const sweep = await assessmentService.autoSubmitExpiredAttempts();
      expect(sweep.submittedCount).toBe(1);

      await sPage.reload();
      await ui(sPage.getByText(/10\/10/i)).toBeVisible({ timeout: 15_000 });
    } finally {
      await studentCtx.close();
    }
  }, 120_000);
});
