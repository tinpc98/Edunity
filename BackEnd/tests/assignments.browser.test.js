const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const mongoose = require("mongoose");
const express = require("express");
const app = require("../src/app");
const {
  Assignment,
  Class,
  CurriculumUnit,
  Enrollment,
  FamilyLink,
  Session,
  Subject,
  SyllabusVersion,
  User,
} = require("../src/models");
const { hashPassword } = require("../src/utils/password");
const { connectDB, clearDB, syncIndexes, disconnectDB } = require("./helpers/db");
const { seedActorsAndCatalog } = require("./helpers/financialFixtures");

const dist = process.env.EDUNITY_ASSIGNMENT_TEST_DIST;
const browserSuite = dist ? describe : describe.skip;

const PNG_BYTES = Buffer.from([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
  0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44, 0x52,
  0x00, 0x00, 0x00, 0x01, 0x00, 0x00, 0x00, 0x01,
  0x08, 0x06, 0x00, 0x00, 0x00, 0x1f, 0x15, 0xc4,
]);

browserSuite("Prompt 06 Full-Stack in Chrome with isolated Express and MongoDB Replica Set", () => {
  const password = "IsolatedAssignmentP06!";
  let server;
  let browser;
  let base;
  let tmpStorage;
  let tmpSamplePng;
  const prevStorageDir = process.env.STORAGE_DIR;

  beforeAll(async () => {
    const client = path.resolve(dist);
    const index = path.join(client, "index.html");
    if (!fs.existsSync(index)) throw new Error("Build frontend with VITE_API_BASE_URL=/api first");
    tmpStorage = fs.mkdtempSync(path.join(os.tmpdir(), "edunity-p06-browser-storage-"));
    tmpSamplePng = path.join(tmpStorage, "bai-lam-test.png");
    fs.writeFileSync(tmpSamplePng, PNG_BYTES);
    process.env.STORAGE_DIR = tmpStorage;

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
    if (prevStorageDir === undefined) delete process.env.STORAGE_DIR;
    else process.env.STORAGE_DIR = prevStorageDir;
    if (tmpStorage) fs.rmSync(tmpStorage, { recursive: true, force: true });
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

  test("Chrome full-stack: Teacher creates & publishes -> Student submits image -> Return for revision -> Resubmit -> Grade & Publish -> Parent views -> Revoke FamilyLink", async () => {
    const { expect: ui } = require("../../FrontEnd/node_modules/@playwright/test");
    const { admin, teacher, student, category, course, subject } = await seedActorsAndCatalog();
    const parent = await User.create({
      email: "parent-p06-chrome@test.local",
      passwordHash: hashPassword(password),
      role: "PARENT",
      status: "ACTIVE",
      parentProfile: { fullName: "Phụ huynh Chrome" },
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
    await User.updateOne(
      { _id: student._id },
      { $set: { passwordHash: hashPassword(password) } }
    );
    await Subject.updateOne({ _id: subject._id }, { $set: { learningSkills: [{ name: "Phân tích biểu thức" }] } });
    const syllabus = await SyllabusVersion.create({
      courseId: course._id,
      versionNumber: 1,
      title: "Đề cương Chrome",
      status: "PUBLISHED",
      publishedAt: new Date(),
      createdBy: admin._id,
    });
    await CurriculumUnit.create({
      courseId: course._id,
      syllabusVersionId: syllabus._id,
      unitOrder: 1,
      chapter: "Chương 1",
      title: "Chuyên đề 1",
      createdBy: admin._id,
    });

    const now = new Date();
    const cls = await Class.create({
      className: "Lớp Bài Tập Chrome",
      categoryId: category._id,
      courseId: course._id,
      courseTitle: course.title,
      subjectId: subject._id,
      teacherId: teacher._id,
      teacherName: teacher.teacherProfile?.fullName || "Giáo viên Chrome",
      classType: "FREE",
      price: 0,
      capacity: 20,
      enrolledCount: 1,
      status: "IN_PROGRESS",
      syllabusVersionId: syllabus._id,
      syllabusVersionNumber: 1,
      startDate: new Date(now.getTime() - 24 * 3600_000),
      endDate: new Date(now.getTime() + 30 * 24 * 3600_000),
      schedule: [{ dayOfWeek: 3, startTime: "18:00", endTime: "19:30" }],
    });
    const lesson = await Session.create({
      classId: cls._id,
      className: cls.className,
      teacherId: teacher._id,
      title: "Buổi 1 Chrome",
      sessionNumber: 1,
      startDatetime: new Date(now.getTime() + 2 * 3600_000),
      endDatetime: new Date(now.getTime() + 3 * 3600_000),
      status: "SCHEDULED",
    });
    await Enrollment.create({
      classId: cls._id,
      courseId: course._id,
      teacherId: teacher._id,
      studentId: student._id,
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
      financialVerified: false,
    });

    const teacherCtx = await browser.newContext({ viewport: { width: 1366, height: 900 } });
    const studentCtx = await browser.newContext({ viewport: { width: 1366, height: 900 } });
    const parentCtx = await browser.newContext({ viewport: { width: 1366, height: 900 } });

    try {
      // 1. Teacher creates & publishes assignment
      const tPage = await loginAs(teacherCtx, teacher.email);
      await tPage.goto(`${base}/teacher/classes/${cls._id}`);
      await tPage.getByRole("tab", { name: /Buổi học/ }).click();
      const workspace = tPage.locator(`#workspace-${lesson.id}`);
      await workspace.getByRole("tab", { name: "Bài tập" }).click();
      await workspace.getByRole("button", { name: /Giao bài tập/i }).click();
      await tPage.getByLabel("Tiêu đề bài tập").fill("Bài tập Chrome Full-Stack");
      await tPage.getByLabel("Nội dung và yêu cầu").fill("Nộp ảnh bài giải và trình bày các bước.");
      await tPage.getByRole("button", { name: "Tạo & Công bố ngay" }).click();
      await ui(workspace.getByText("Bài tập Chrome Full-Stack")).toBeVisible({ timeout: 10_000 });
      expect(await Assignment.countDocuments({ classId: cls._id, sessionId: lesson._id, title: "Bài tập Chrome Full-Stack" })).toBe(1);
      await tPage.getByRole("tablist").first().getByRole("tab", { name: "Bài tập", exact: true }).click();
      await ui(tPage.getByText("Bài tập Chrome Full-Stack", { exact: true }).filter({ visible: true })).toBeVisible();

      // 2. Student opens /student/assignments, uploads PNG + enters text, and submits
      const sPage = await loginAs(studentCtx, student.email);
      await sPage.goto(`${base}/student/assignments`);
      await ui(sPage.getByText("Bài tập Chrome Full-Stack")).toBeVisible({ timeout: 10_000 });
      await sPage.goto(`${base}/student/classes/${cls._id}?sessionId=${lesson.id}`);
      const lessonDialog = sPage.getByRole("dialog");
      await lessonDialog.getByRole("tab", { name: "Bài tập" }).click();
      await lessonDialog.getByRole("button", { name: "Mở bài tập", exact: true }).click();
      await sPage.getByPlaceholder("Nhập câu trả lời hoặc nội dung bài làm của bạn...").fill("Bài nộp lần 1 của học sinh");
      await sPage.locator('input[type="file"]').setInputFiles(tmpSamplePng);
      await ui(sPage.getByText("bai-lam-test.png", { exact: true })).toBeVisible({ timeout: 10_000 });
      await sPage.getByRole("button", { name: /Xác nhận nộp bài/i }).click();
      await ui(sPage.getByText("Phiên bản #1")).toBeVisible({ timeout: 10_000 });

      // 3. Teacher requests revision
      await tPage.getByRole("button", { name: "Xem & Chấm bài" }).click();
      await tPage.getByText(student.studentProfile?.fullName || student.email).first().click();
      await ui(tPage.getByText("Bài nộp lần 1 của học sinh")).toBeVisible({ timeout: 10_000 });
      await tPage.getByPlaceholder("Nhập lý do yêu cầu học sinh làm lại...").fill("Cần trình bày thêm bước kiểm tra kết quả");
      await tPage.getByRole("button", { name: /Yêu cầu làm lại/i }).click();
      await ui(tPage.getByText("Yêu cầu làm lại").first()).toBeVisible({ timeout: 10_000 });

      // 4. Student sees revision warning & resubmits v2
      await sPage.goto(`${base}/student/assignments`);
      await sPage.getByRole("button", { name: /Làm \/ Nộp bài/i }).click();
      await ui(sPage.getByText("Cần trình bày thêm bước kiểm tra kết quả")).toBeVisible({ timeout: 10_000 });
      await sPage.getByPlaceholder("Nhập câu trả lời hoặc nội dung bài làm của bạn...").fill("Bài nộp lần 2 đã bổ sung đầy đủ");
      await sPage.getByRole("button", { name: /Xác nhận nộp bài/i }).click();
      await ui(sPage.getByText("Phiên bản #2")).toBeVisible({ timeout: 10_000 });

      // 5. Teacher grades & publishes (9.5/10)
      await tPage.reload();
      await tPage.getByRole("tab", { name: "Bài tập" }).click();
      await tPage.getByRole("button", { name: "Xem & Chấm bài" }).click();
      await tPage.getByText(student.studentProfile?.fullName || student.email).first().click();
      await ui(tPage.getByText("Bài nộp lần 2 đã bổ sung đầy đủ")).toBeVisible({ timeout: 10_000 });
      await tPage.getByRole("dialog").locator(".ant-input-number-input").fill("9.5");
      await tPage.getByPlaceholder("Nhập nhận xét chi tiết cho học sinh...").fill("Trình bày rất rõ ràng!");
      await tPage.getByRole("button", { name: "Trả bài & Công bố điểm" }).click();
      await ui(tPage.getByText("9.5/10").first()).toBeVisible({ timeout: 10_000 });

      // 6. Student sees published grade & feedback
      await sPage.reload();
      await ui(sPage.getByText("Điểm: 9.5/10")).toBeVisible({ timeout: 10_000 });

      // 7. Parent views published assignment score on Child Progress page
      const pPage = await loginAs(parentCtx, parent.email);
      await pPage.goto(`${base}/parent/children/${student._id}/progress`);
      await ui(pPage.getByText("Bài tập Chrome Full-Stack")).toBeVisible({ timeout: 10_000 });
      await ui(pPage.getByText("Trình bày rất rõ ràng!")).toBeVisible({ timeout: 10_000 });
      await pPage.getByText("Đề cương và nội dung buổi học", { exact: true }).click();
      await pPage.getByRole("button", { name: "Buổi 1 Chrome", exact: true }).click();
      const parentLesson = pPage.getByRole("dialog", { name: "Buổi 1 Chrome" });
      await parentLesson.getByRole("tab", { name: "Bài tập" }).click();
      await ui(parentLesson.getByText("Trình bày rất rõ ràng!")).toBeVisible();

      // 8. Revoke FamilyLink -> Parent immediately loses access
      await FamilyLink.updateOne({ _id: link._id }, { $set: { status: "REMOVED" } });
      await pPage.reload();
      await ui(pPage.getByText("Bài tập Chrome Full-Stack")).toHaveCount(0, { timeout: 10_000 });
    } finally {
      await teacherCtx.close();
      await studentCtx.close();
      await parentCtx.close();
    }
  }, 120_000);
});
