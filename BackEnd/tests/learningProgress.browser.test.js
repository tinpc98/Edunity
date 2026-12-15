const fs = require("node:fs");
const path = require("node:path");
const express = require("express");
const app = require("../src/app");
const { signAccessToken } = require("../src/utils/jwt");
const { connectDB, syncIndexes, disconnectDB } = require("./helpers/db");
const { password, seedProgressFixture } = require("./helpers/learningProgressFixture");

const dist = process.env.EDUNITY_PROGRESS_TEST_DIST;
const browserSuite = dist ? describe : describe.skip;

browserSuite("Prompt 10 Chrome Full-Stack", () => {
  let server;
  let browser;
  let base;
  beforeAll(async () => {
    const client = path.resolve(dist);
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
    await page.goto(`${base}/login`);
    await submitCredentials(page, user);
  }

  async function submitCredentials(page, user) {
    await page.getByLabel(/Email/i).fill(user.email);
    await page.getByLabel(/Mật khẩu/i).fill(password);
    await page.getByRole("main").getByRole("button", { name: /Đăng nhập/i }).click();
    await page.waitForURL((url) => !url.pathname.endsWith("/login"), { timeout: 15_000 });
  }

  test("Student tracks two subjects, parent checks net tuition and loses access when the link is revoked", async () => {
    const { expect: ui } = require("../../FrontEnd/node_modules/@playwright/test");
    const f = await seedProgressFixture();
    const student = await browser.newPage({ viewport: { width: 1280, height: 900 } });
    const parent = await browser.newPage({ viewport: { width: 390, height: 844 } });
    const sandbox = jest.replaceProperty(process, "env", { ...process.env, AI_ENABLED: "false" });
    try {
      await login(student, f.student);
      await student.getByRole("link", { name: "Tổng quan học tập" }).filter({ visible: true }).click();
      await ui(student.getByRole("heading", { name: "Toán", exact: true })).toBeVisible();
      await ui(student.getByRole("heading", { name: "Vật lý", exact: true })).toBeVisible();
      await ui(student.getByText("7,6/10", { exact: true })).toBeVisible();
      await ui(student.getByText(/Tổng kết đang chờ cập nhật/)).toBeVisible();
      await student.getByRole("link", { name: "Bài tập đến hạn" }).click();
      await ui(student.getByRole("dialog").getByText("Bài tập đến hạn", { exact: true })).toBeVisible();
      await student.goto(`${base}/student/learning`);
      await student.getByRole("link", { name: "Kiểm tra sắp mở" }).click();
      await ui(student.getByText("Chi tiết bài kiểm tra", { exact: true })).toBeVisible();
      await ui(student.getByText("Kiểm tra sắp mở", { exact: true })).toBeVisible();

      await login(parent, f.parent);
      const childPath = `/parent/children/${f.student.id}`;
      await parent.goto(`${base}${childPath}/progress`);
      await ui(parent.getByRole("heading", { name: "Tiến độ học tập" })).toBeVisible();
      await ui(parent.getByText("Nhận xét định kỳ đã công bố", { exact: true })).toBeVisible();
      const costs = parent.getByText("Chi phí học tập", { exact: true });
      await ui(costs).toBeVisible();
      await ui(parent.getByText("Chi phí thực trả ròng", { exact: true })).toBeVisible();
      await ui(parent.getByText("75.000 đ", { exact: true })).toBeVisible();
      await parent.getByRole("button", { name: "Mở trợ lý AI" }).click();
      const chat = parent.getByRole("dialog", { name: "Trợ lý AI Edunity" });
      await chat.getByRole("textbox", { name: "Câu hỏi cho trợ lý" }).fill("Cho tôi xem tiến độ học của con.");
      await chat.getByRole("button", { name: "Gửi", exact: true }).click();
      await ui(chat.getByText(/\[SANDBOX\].*tiến độ học của con/)).toBeVisible();
      await chat.getByRole("button", { name: "Đóng trợ lý" }).click();
      await parent.getByRole("combobox", { name: "Chọn con" }).click();
      await parent.getByText("Học sinh thứ hai", { exact: true }).click();
      await ui(parent).toHaveURL(`${base}/parent/children/${f.sibling.id}/progress`);
      await ui(parent.getByText("Vật lý đã hoàn thành", { exact: true })).toHaveCount(0);
      await parent.goto(`${base}${childPath}/progress`);
      await ui(costs).toBeVisible();

      const link = await require("../src/models").FamilyLink.findOne({ parentId: f.parent._id, studentId: f.student._id });
      const removed = await student.request.delete(`${base}/api/student/family/links/${link.id}`, {
        headers: { Authorization: `Bearer ${signAccessToken(f.student)}` },
      });
      expect(removed.status()).toBe(200);
      const headers = { Authorization: `Bearer ${signAccessToken(f.parent)}` };
      expect((await parent.request.get(`${base}/api${childPath}/learning-summary`, { headers })).status()).toBe(404);
      expect((await parent.request.get(`${base}/api${childPath}/financial-summary`, { headers })).status()).toBe(404);
      await parent.reload();
      await ui(parent.getByText("Vật lý đã hoàn thành", { exact: true })).toHaveCount(0);
      await ui(costs).toHaveCount(0);

      await parent.getByRole("navigation", { name: "Cổng phụ huynh" })
        .getByRole("link", { name: "Con đã liên kết", exact: true }).click();
      await ui(parent.getByRole("heading", { name: "Học sinh thứ hai", exact: true })).toBeVisible();
      const documentStart = await parent.evaluate(() => performance.timeOrigin);
      await parent.getByRole("button", { name: "Đăng xuất", exact: true }).click();
      await parent.getByRole("banner").getByRole("button", { name: "Đăng nhập", exact: true }).click();
      await ui(parent).toHaveURL(`${base}/login`);
      await submitCredentials(parent, f.payer);
      await ui(parent).toHaveURL(new RegExp(`${childPath}$`));
      await ui(parent.getByText("Học sinh thứ hai", { exact: true })).toHaveCount(0);
      await parent.getByRole("main").getByRole("link", { name: /Tiến độ học tập/ }).click();
      await ui(parent.getByText("75.000 đ", { exact: true })).toBeVisible();
      expect(await parent.evaluate(() => performance.timeOrigin)).toBe(documentStart);
    } finally {
      sandbox.restore();
      await Promise.all([student.close(), parent.close()]);
    }
  }, 180_000);
});
