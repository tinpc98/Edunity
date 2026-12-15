const fs = require("node:fs");
const path = require("node:path");
const express = require("express");
const app = require("../src/app");
const { AssignmentSubmission, SessionEvaluation } = require("../src/models");
const { connectDB, syncIndexes, disconnectDB } = require("./helpers/db");
const { seedTeachingOverviewFixture, password } = require("./helpers/teachingOverviewFixture");
const { sendScheduledAssessmentOpenings } = require("../src/services/assessmentService");

const productionDist = process.env.EDUNITY_OVERVIEW_TEST_DIST;
const browserSuite = productionDist ? describe : describe.skip;

browserSuite("Prompt 11 Chrome oversight and teaching workflow", () => {
  let server, browser, base;
  beforeAll(async () => {
    const client = path.resolve(productionDist);
    const index = path.join(client, "index.html");
    if (!fs.existsSync(index)) throw new Error("Build Frontend with VITE_API_BASE_URL=/api");
    await connectDB();
    await syncIndexes();
    const host = express();
    host.use((req, res, next) => req.path.startsWith("/api/") ? app(req, res, next) : next());
    host.use(express.static(client));
    host.get(/^(?!\/api\/).*/, (_req, res) => res.sendFile(index));
    server = await new Promise((resolve, reject) => {
      const listener = host.listen(0, "127.0.0.1", () => resolve(listener));
      listener.once("error", reject);
    });
    base = `http://127.0.0.1:${server.address().port}`;
    const { chromium } = require("../../FrontEnd/node_modules/@playwright/test");
    browser = await chromium.launch({ channel: "chrome" });
  });
  afterAll(async () => {
    if (browser) await browser.close();
    if (server) await new Promise((resolve) => server.close(resolve));
    await disconnectDB();
  });

  async function login(page, user) {
    await page.route((url) => url.protocol === "https:" && url.origin !== base, (route) => route.abort());
    await page.goto(`${base}/login`);
    await page.getByLabel(/Email/i).fill(user.email);
    await page.getByLabel(/Mật khẩu/i).fill(password);
    await page.getByRole("main").getByRole("button", { name: /Đăng nhập/i }).click();
    await page.waitForURL((url) => !url.pathname.endsWith("/login"), { timeout: 15_000 });
  }

  test("Admin drills down, teacher grades and publishes an evaluation from the work queue, student follows notification", async () => {
    const { expect: ui } = require("../../FrontEnd/node_modules/@playwright/test");
    const f = await seedTeachingOverviewFixture();
    await sendScheduledAssessmentOpenings();
    const admin = await browser.newPage({ viewport: { width: 1366, height: 900 } });
    const teacher = await browser.newPage({ viewport: { width: 1280, height: 900 } });
    const student = await browser.newPage({ viewport: { width: 390, height: 844 } });
    try {
      await login(admin, f.admin);
      await admin.goto(`${base}/admin#giam-sat-hoc-tap`);
      await ui(admin.getByText("Hoạt động giảng dạy và học tập", { exact: true })).toBeVisible();
      await ui(admin.getByText("Buổi quá hạn đánh giá 24 giờ", { exact: true })).toBeVisible();
      await admin.getByRole("combobox", { name: "Lớp học" }).click();
      await admin.locator(".ant-select-dropdown:visible").getByText(f.target.className, { exact: true }).click();
      await admin.getByRole("link", { name: "Bài tập (1 chờ chấm)", exact: true }).click();
      await ui(admin).toHaveURL(`${base}/admin/classes/${f.target.id}#bai-tap`);
      await ui(admin.getByRole("button", { name: "Trả bài & Công bố điểm" })).toHaveCount(0);

      await login(teacher, f.teacher);
      await teacher.goto(`${base}/teacher`);
      await ui(teacher.getByText("Công việc cần xử lý", { exact: true })).toBeVisible();
      await teacher.getByRole("link", { name: /Chấm bài tập · Bài tập đến hạn/ }).click();
      await ui(teacher).toHaveURL(new RegExp(`tab=assignments&assignmentId=${f.due.id}`));
      const grading = teacher.getByRole("dialog");
      await grading.getByText(f.student.studentProfile.fullName, { exact: true }).click();
      await ui(grading.getByText("Bài chờ chấm kiểm thử", { exact: true })).toBeVisible();
      await grading.locator(".ant-input-number-input").fill("18");
      await grading.getByRole("button", { name: "Trả bài & Công bố điểm" }).click();
      await ui.poll(async () => (await AssignmentSubmission.findById(f.submission.id).lean()).workStatus).toBe("PUBLISHED");

      await teacher.goto(`${base}/teacher`);
      await teacher.getByRole("link", { name: /Đánh giá quá hạn · Buổi cần đánh giá/ }).click();
      await ui(teacher).toHaveURL(new RegExp(`tab=evaluations&sessionId=${f.lesson.id}`));
      const evaluation = teacher.getByRole("dialog", { name: /Đánh giá buổi học/ });
      await evaluation.getByLabel(/Mức độ tiếp thu của/i).click();
      await teacher.locator(".ant-select-dropdown:visible").getByText("Tốt", { exact: true }).click();
      await evaluation.getByLabel(/Nhận xét cá nhân cho/i).fill("Nhận xét công bố từ danh sách công việc");
      await evaluation.getByLabel(/Hướng dẫn luyện tập cho/i).fill("Ôn lại bài cuối buổi");
      await evaluation.getByRole("button", { name: "Công bố", exact: true }).click();
      await ui.poll(async () => (await SessionEvaluation.findOne({ sessionId: f.lesson.id }).lean())?.status).toBe("PUBLISHED");

      await login(student, f.student);
      await student.goto(`${base}/student/notifications`);
      await student.getByText(`Bài kiểm tra đã mở: ${f.futureTest.title}`, { exact: true }).click();
      await ui(student).toHaveURL(`${base}/student/assessments?assessmentId=${f.futureTest.id}`);
      await ui(student.getByText("Chi tiết bài kiểm tra", { exact: true })).toBeVisible();
      await student.goto(`${base}/student/notifications`);
      await student.getByText("Có nhận xét mới từ giáo viên", { exact: true }).click();
      await ui(student).toHaveURL(`${base}/student/classes/${f.target.id}?sessionId=${f.lesson.id}`);
      await ui(student.getByRole("dialog").getByText("Nhận xét công bố từ danh sách công việc", { exact: true })).toBeVisible({ timeout: 15_000 });
    } finally {
      await Promise.all([admin.close(), teacher.close(), student.close()]);
    }
  }, 180_000);
});
