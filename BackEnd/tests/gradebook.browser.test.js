const fs = require("node:fs");
const path = require("node:path");
const mongoose = require("mongoose");
const express = require("express");
const app = require("../src/app");
const {
  Assessment,
  AssessmentAttempt,
  Assignment,
  AssignmentSubmission,
  Class,
  Enrollment,
  FamilyLink,
  GradebookConfig,
  Session,
  SessionAttendance,
  SessionEvaluation,
  User,
} = require("../src/models");
const { hashPassword } = require("../src/utils/password");
const { connectDB, clearDB, syncIndexes, disconnectDB } = require("./helpers/db");
const { seedActorsAndCatalog } = require("./helpers/financialFixtures");

const dist = process.env.EDUNITY_GRADEBOOK_TEST_DIST;
const browserSuite = dist ? describe : describe.skip;

browserSuite("Prompt 09 Full-Stack in Chrome with isolated Express and MongoDB Replica Set", () => {
  const password = "IsolatedGradebookP09!";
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

  test("Chrome full-stack: Teacher views gradebook 8.6 -> adjusts weights 50/50 (8.5) -> publishes final summary -> Student & Parent view -> Export XLSX", async () => {
    const { expect: ui } = require("../../FrontEnd/node_modules/@playwright/test");
    const { admin, teacher, student, category, course, subject } = await seedActorsAndCatalog();
    const parent = await User.create({
      email: "parent-p09-chrome@test.local",
      passwordHash: hashPassword(password),
      role: "PARENT",
      status: "ACTIVE",
      parentProfile: { fullName: "Phụ huynh Chrome P09" },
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
    await User.updateOne({ _id: admin._id }, { $set: { passwordHash: hashPassword(password) } });

    const now = Date.now();
    const cls = await Class.create({
      className: "Toán 10 Chrome Bảng điểm",
      classType: "FREE",
      price: 0,
      courseId: course._id,
      courseTitle: course.title,
      subjectId: subject._id,
      categoryId: category._id,
      teacherId: teacher._id,
      teacherName: teacher.teacherProfile?.fullName || "GV Chrome",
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
      title: "Buổi 1",
      sessionNumber: 1,
      startDatetime: new Date(now - 3 * 24 * 3600_000),
      endDatetime: new Date(now - 3 * 24 * 3600_000 + 3600_000),
      actualEndAt: new Date(now - 3 * 24 * 3600_000 + 3600_000),
      status: "COMPLETED",
    });
    const enroll = await Enrollment.create({
      classId: cls._id,
      courseId: course._id,
      teacherId: teacher._id,
      studentId: student._id,
      paymentSource: "FREE",
      enrollmentStatus: "CONFIRMED",
      enrolledAt: new Date(now - 4 * 24 * 3600_000),
    });
    await SessionAttendance.create({
      sessionId: session._id,
      classId: cls._id,
      studentId: student._id,
      attendanceStatus: "PRESENT",
      evaluationStatus: "FINALIZED",
      attendancePercentage: 100,
    });
    await SessionEvaluation.create({
      sessionId: session._id,
      classId: cls._id,
      teacherId: teacher._id,
      studentId: student._id,
      enrollmentId: enroll._id,
      attendanceStatusSnapshot: "PRESENT",
      status: "PUBLISHED",
      masteryLevel: "GOOD",
      personalComment: "Tiếp thu tốt.",
      nextPracticeContent: "Ôn lại bài cũ.",
      publishedAt: new Date(now - 2 * 24 * 3600_000),
    });
    const assign = await Assignment.create({
      classId: cls._id,
      courseId: course._id,
      teacherId: teacher._id,
      title: "Bài tập 1",
      description: "Mô tả",
      maxScore: 20,
      dueAt: new Date(now - 24 * 3600_000),
      status: "PUBLISHED",
    });
    await AssignmentSubmission.create({
      assignmentId: assign._id,
      classId: cls._id,
      studentId: student._id,
      enrollmentId: enroll._id,
      workStatus: "PUBLISHED",
      activeVersionNumber: 1,
      versions: [{ versionNumber: 1, submittedAt: new Date(now - 48 * 3600_000), textContent: "OK" }],
      score: 16,
      maxScoreSnapshot: 20,
      normalizedScore10: 8,
      publishedAt: new Date(now - 24 * 3600_000),
    });
    const assess = await Assessment.create({
      classId: cls._id,
      courseId: course._id,
      teacherId: teacher._id,
      title: "Kiểm tra 1",
      assessmentType: "UNIT_QUIZ",
      openAt: new Date(now - 48 * 3600_000),
      closeAt: new Date(now - 24 * 3600_000),
      durationMinutes: 30,
      totalPoints: 20,
      questionCount: 1,
      status: "CLOSED",
    });
    await AssessmentAttempt.create({
      assessmentId: assess._id,
      classId: cls._id,
      studentId: student._id,
      enrollmentId: enroll._id,
      attemptNumber: 1,
      startedAt: new Date(now - 36 * 3600_000),
      serverExpiresAt: new Date(now - 35 * 3600_000),
      submittedAt: new Date(now - 35.5 * 3600_000),
      status: "PUBLISHED",
      autoScore: 18,
      totalScore: 18,
      maxScoreSnapshot: 20,
      normalizedScore10: 9,
      publishedAt: new Date(now - 24 * 3600_000),
    });
    await FamilyLink.create({
      inviteId: new mongoose.Types.ObjectId(),
      parentId: parent._id,
      studentId: student._id,
      status: "LINKED",
      confirmedAt: new Date(),
    });

    const teacherCtx = await browser.newContext({ acceptDownloads: true });
    const studentCtx = await browser.newContext();
    const parentCtx = await browser.newContext();
    const adminCtx = await browser.newContext();

    try {
      // 1. Teacher opens Bảng điểm tab -> sees 8.6/10 -> adjusts weight to 50/50 -> sees 8.5/10 -> publishes final summary
      const tPage = await loginAs(teacherCtx, teacher.email);
      await tPage.goto(`${base}/teacher/classes/${cls._id}`);
      await tPage.getByRole("tab", { name: "Bảng điểm" }).click();
      await ui(tPage.getByText("8.6/10")).toBeVisible({ timeout: 15_000 });

      await tPage.getByRole("tab", { name: /Cấu hình trọng số/i }).click();
      await tPage.getByLabel(/Trọng số Bài tập/i).fill("50");
      await tPage.getByLabel(/Lý do thay đổi trọng số/i).fill("Cân bằng 50/50 cho lớp Chrome");
      await tPage.getByRole("button", { name: /Lưu cấu hình trọng số/i }).click();

      await tPage.getByRole("tab", { name: /Bảng điểm chi tiết/i }).click();
      await ui(tPage.getByText("8.5/10")).toBeVisible({ timeout: 15_000 });

      await tPage.getByRole("button", { name: "Định kỳ", exact: true }).click();
      const periodic = tPage.getByRole("dialog", { name: /Nhận xét định kỳ/i });
      await periodic.getByLabel(/Nhận xét tổng kết/i).fill("Nhận xét giai đoạn từ bản nháp.");
      await periodic.getByRole("button", { name: "Lưu nháp" }).click();
      await ui(periodic).not.toBeVisible();
      await tPage.getByRole("button", { name: "Định kỳ", exact: true }).click();
      await periodic.getByRole("combobox", { name: "Chọn nhận xét định kỳ" }).click();
      await tPage.getByText("Nhận xét định kỳ · Bản nháp", { exact: true }).click();
      await ui(periodic.getByLabel(/Nhận xét tổng kết/i)).toHaveValue("Nhận xét giai đoạn từ bản nháp.");
      await periodic.getByRole("button", { name: "Công bố nhận xét" }).click();
      await ui(periodic).not.toBeVisible();

      // Publish Final Summary
      await tPage.getByRole("button", { name: "Tổng kết", exact: true }).click();
      const modal = tPage.getByRole("dialog", { name: /Tổng kết khóa học/i });
      await ui(modal).toBeVisible({ timeout: 10_000 });
      await modal.getByLabel(/Nhận xét tổng kết/i).fill("Hoàn thành tốt khóa học với kết quả 8.5/10.");
      await modal.getByRole("button", { name: /Công bố tổng kết/i }).click();
      await ui(tPage.getByText("Đã tổng kết").first()).toBeVisible({ timeout: 15_000 });

      // Verify Excel Export downloads cleanly
      const [download] = await Promise.all([
        tPage.waitForEvent("download"),
        tPage.getByRole("button", { name: /Xuất Excel/i }).click(),
      ]);
      expect(download.suggestedFilename()).toMatch(/\.xlsx$/);

      // 2. Student views personal gradebook & finalized summary
      const sPage = await loginAs(studentCtx, student.email);
      await sPage.goto(`${base}/student/classes/${cls._id}`);
      await ui(sPage.getByText("Kết quả chính thức")).toBeVisible({ timeout: 15_000 });
      await ui(sPage.getByText("Hoàn thành tốt khóa học với kết quả 8.5/10.")).toBeVisible({ timeout: 10_000 });

      // 3. Parent views child's class gradebook & finalized summary
      const pPage = await loginAs(parentCtx, parent.email);
      await pPage.goto(`${base}/parent/children/${student._id}/progress`);
      await ui(pPage.getByText("Hoàn thành tốt khóa học với kết quả 8.5/10.")).toBeVisible({ timeout: 15_000 });
      await ui(pPage.getByText("Nhận xét giai đoạn từ bản nháp.")).toBeVisible();
      await ui(sPage.getByText("Nhận xét giai đoạn từ bản nháp.")).toBeVisible();

      await GradebookConfig.updateOne({ classId: cls._id }, {
        $set: { firstFinalizedAt: new Date(now - 8 * 24 * 3600_000) },
      });
      const aPage = await loginAs(adminCtx, admin.email);
      await aPage.goto(`${base}/admin/classes/${cls._id}`);
      await aPage.getByRole("button", { name: "Mở quyền sửa điểm" }).click();
      const unlock = aPage.getByRole("dialog", { name: /Mở quyền chỉnh sửa điểm/ });
      await unlock.getByPlaceholder(/phúc khảo/).fill("Phúc khảo trên lớp kiểm thử");
      await unlock.getByRole("button", { name: "Xác nhận mở quyền" }).click();
      await ui(aPage.getByText(/Đang mở quyền sửa đến/)).toBeVisible();
    } finally {
      await Promise.all([teacherCtx.close(), studentCtx.close(), parentCtx.close(), adminCtx.close()]);
    }
  }, 180_000);
});
