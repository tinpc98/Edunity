const fs = require("node:fs");
const path = require("node:path");
const mongoose = require("mongoose");
const express = require("express");
const app = require("../src/app");
const {
  Assignment,
  AssignmentSubmission,
  Class,
  CurriculumUnit,
  Enrollment,
  FamilyLink,
  Session,
  SessionAttendance,
  Subject,
  SyllabusVersion,
  User,
} = require("../src/models");
const sessionEvaluationService = require("../src/services/sessionEvaluationService");
const { hashPassword } = require("../src/utils/password");
const { connectDB, clearDB, syncIndexes, disconnectDB } = require("./helpers/db");
const { seedActorsAndCatalog } = require("./helpers/financialFixtures");

const dist = process.env.EDUNITY_EVALUATION_TEST_DIST;
const browserSuite = dist ? describe : describe.skip;

browserSuite("Prompt 08 Full-Stack in Chrome with isolated Express and MongoDB Replica Set", () => {
  const password = "IsolatedEvalP08!";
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

  async function seedChromeEvalFixture({ hoursAgo = 2 } = {}) {
    const { admin, teacher, student, category, course, subject } = await seedActorsAndCatalog();
    const parent = await User.create({
      email: "parent-p08-chrome@test.local",
      passwordHash: hashPassword(password),
      role: "PARENT",
      status: "ACTIVE",
      parentProfile: { fullName: "Phụ huynh Chrome P08" },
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
    await Subject.updateOne({ _id: subject._id }, { $set: { learningSkills: [{ name: "Tư duy suy luận" }] } });

    const syllabus = await SyllabusVersion.create({
      courseId: course._id,
      versionNumber: 1,
      title: "Đề cương Chrome P08",
      status: "PUBLISHED",
      publishedAt: new Date(),
      createdBy: admin._id,
    });
    const unit = await CurriculumUnit.create({
      courseId: course._id,
      syllabusVersionId: syllabus._id,
      unitOrder: 1,
      chapter: "Chương 1",
      title: "Chuyên đề Đánh giá Chrome",
      objectives: [{ title: "Vận dụng định lý cơ bản" }],
      createdBy: admin._id,
    });

    const now = Date.now();
    const cls = await Class.create({
      className: "Toán 10 Chrome Đánh giá",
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
      startDate: new Date(now - 5 * 24 * 3600_000),
      endDate: new Date(now + 30 * 24 * 3600_000),
    });

    const session = await Session.create({
      classId: cls._id,
      className: cls.className,
      teacherId: teacher._id,
      title: "Buổi 1: Luyện tập tổng hợp",
      sessionNumber: 1,
      startDatetime: new Date(now - (hoursAgo + 1.5) * 3600_000),
      endDatetime: new Date(now - hoursAgo * 3600_000),
      actualEndAt: new Date(now - hoursAgo * 3600_000),
      status: "COMPLETED",
      publishedLearning: { title: "Buổi 1: Luyện tập tổng hợp", curriculumUnitId: unit._id, content: "Luyện tập" },
    });

    const enrollment = await Enrollment.create({
      classId: cls._id,
      courseId: course._id,
      teacherId: teacher._id,
      studentId: student._id,
      paymentSource: "FREE",
      enrollmentStatus: "CONFIRMED",
      confirmedAt: new Date(now - 4 * 24 * 3600_000),
    });
    await SessionAttendance.create({
      sessionId: session._id,
      classId: cls._id,
      studentId: student._id,
      attendanceStatus: "PRESENT",
      evaluationStatus: "FINALIZED",
      attendancePercentage: 100,
      scheduledOnlineSeconds: 5400,
      finalizedAt: new Date(now - hoursAgo * 3600_000),
    });
    const assignment = await Assignment.create({
      classId: cls._id,
      courseId: course._id,
      teacherId: teacher._id,
      sessionId: session._id,
      title: "Bài tập luyện tập",
      description: "Bài tập luyện tập buổi 1",
      maxScore: 10,
      dueAt: new Date(now + 24 * 3600_000),
      status: "PUBLISHED",
      publishedAt: new Date(now - (hoursAgo + 1) * 3600_000),
    });
    await AssignmentSubmission.create({
      assignmentId: assignment._id,
      classId: cls._id,
      studentId: student._id,
      enrollmentId: enrollment._id,
      workStatus: "PUBLISHED",
      score: 9,
      maxScoreSnapshot: 10,
      normalizedScore10: 9,
      publishedAt: new Date(now - hoursAgo * 3600_000),
    });
    await FamilyLink.create({
      inviteId: new mongoose.Types.ObjectId(),
      parentId: parent._id,
      studentId: student._id,
      status: "LINKED",
      confirmedAt: new Date(),
    });

    return { teacher, student, parent, cls, session };
  }

  test("Chrome full-stack: Teacher saves draft & publishes evaluation -> Student & Parent view -> Teacher edits with reason -> History & revocation", async () => {
    const { expect: ui } = require("../../FrontEnd/node_modules/@playwright/test");
    const { teacher, student, parent, cls, session } = await seedChromeEvalFixture({ hoursAgo: 2 });

    const teacherCtx = await browser.newContext();
    const studentCtx = await browser.newContext();
    const parentCtx = await browser.newContext();

    try {
      // 1. Teacher opens Đánh giá tab -> sees evidence -> saves draft -> publishes
      const tPage = await loginAs(teacherCtx, teacher.email);
      await tPage.goto(`${base}/teacher/classes/${cls._id}`);
      await tPage.getByRole("tab", { name: /Buổi học/ }).click();
      await tPage.locator(`button[aria-controls="workspace-${session.id}"]`).click();
      const workspace = tPage.locator(`#workspace-${session.id}`);
      await workspace.getByRole("tab", { name: "Đánh giá" }).click();
      const modal = workspace.getByRole("tabpanel", { name: "Đánh giá" });
      await ui(modal).toBeVisible({ timeout: 15_000 });
      await ui(modal.getByText(/Bài tập "Bài tập luyện tập": 9\/10/i)).toBeVisible({ timeout: 10_000 });

      await modal.getByLabel(/Mức độ tiếp thu của/i).click();
      await tPage.locator(".ant-select-item-option").filter({ hasText: /^Tốt$/ }).click();
      await modal.getByLabel(/Nhận xét cá nhân cho/i).fill("Học sinh nắm vững kiến thức và làm bài tập rất tốt.");
      await modal.getByLabel(/Hướng dẫn luyện tập cho/i).fill("Ôn tập thêm dạng bài nâng cao trước buổi 2.");

      await modal.getByRole("button", { name: /Lưu nháp$/i }).first().click();
      await ui(modal.getByText("Đang lưu nháp")).toBeVisible({ timeout: 10_000 });

      await modal.getByRole("button", { name: "Công bố", exact: true }).click();
      await ui(modal.getByText("Đã công bố").first()).toBeVisible({ timeout: 10_000 });
      await tPage.getByRole("tablist").first().getByRole("tab", { name: "Đánh giá", exact: true }).click();
      await ui(tPage.getByRole("button", { name: "Xem / Cập nhật" })).toBeVisible();
      await tPage.getByRole("tab", { name: /Buổi học/ }).click();

      // 2. Student opens class sessions -> clicks Buổi 1 -> sees published evaluation
      const sPage = await loginAs(studentCtx, student.email);
      await sPage.goto(`${base}/student/classes/${cls._id}`);
      await sPage.getByText("Chi tiết buổi học").first().click();
      await sPage.getByRole("dialog").getByRole("tab", { name: "Nhận xét" }).click();
      await ui(sPage.getByText("Học sinh nắm vững kiến thức và làm bài tập rất tốt.")).toBeVisible({ timeout: 15_000 });

      // 3. Parent opens Child Progress -> sees published evaluation
      const pPage = await loginAs(parentCtx, parent.email);
      await pPage.goto(`${base}/parent/children/${student._id}/progress`);
      await ui(pPage.getByText("Học sinh nắm vững kiến thức và làm bài tập rất tốt.")).toBeVisible({ timeout: 15_000 });

      // 4. Teacher edits published evaluation with reason -> history visible
      await modal.getByLabel(/Nhận xét cá nhân cho/i).fill("Nhận xét đã cập nhật: Tiến bộ rõ rệt ở phần chứng minh.");
      await modal.getByLabel(/Lý do chỉnh sửa cho/i).fill("Bổ sung chi tiết kỹ năng chứng minh");
      await modal.getByRole("button", { name: /Cập nhật công bố/i }).click();
      await ui(modal.getByText(/Lịch sử chỉnh sửa nhận xét \(1\)/i)).toBeVisible({ timeout: 15_000 });

      // Parent reloads and sees updated evaluation
      await pPage.reload();
      await ui(pPage.getByText("Nhận xét đã cập nhật: Tiến bộ rõ rệt ở phần chứng minh.")).toBeVisible({ timeout: 15_000 });

      // 5. Revoke FamilyLink -> Parent immediately loses access
      await FamilyLink.updateOne({ parentId: parent._id, studentId: student._id }, { $set: { status: "REMOVED" } });
      await pPage.reload();
      await ui(pPage.getByText("Nhận xét đã cập nhật: Tiến bộ rõ rệt ở phần chứng minh.")).toHaveCount(0, { timeout: 10_000 });
    } finally {
      await Promise.all([teacherCtx.close(), studentCtx.close(), parentCtx.close()]);
    }
  }, 180_000);

  test("Chrome full-stack: Overdue >24h session shows warning banner in Teacher UI and triggers reminder", async () => {
    const { expect: ui } = require("../../FrontEnd/node_modules/@playwright/test");
    const { teacher, cls } = await seedChromeEvalFixture({ hoursAgo: 28 });

    const sweep = await sessionEvaluationService.sendSessionEvaluationReminders();
    expect(sweep.reminded).toBe(1);

    const teacherCtx = await browser.newContext();
    try {
      const tPage = await loginAs(teacherCtx, teacher.email);
      await tPage.goto(`${base}/teacher/classes/${cls._id}`);
      await tPage.getByRole("tab", { name: "Đánh giá" }).click();
      await ui(tPage.getByText(/Quá hạn 24 giờ/i).first()).toBeVisible({ timeout: 15_000 });
    } finally {
      await teacherCtx.close();
    }
  }, 120_000);
});
