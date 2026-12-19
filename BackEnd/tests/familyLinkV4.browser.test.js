const fs = require("node:fs");
const path = require("node:path");
const express = require("express");
const app = require("../src/app");
const { Notification, Payment, RefundCase, User } = require("../src/models");
const { signAccessToken } = require("../src/utils/jwt");
const { hashPassword } = require("../src/utils/password");
const { connectDB, clearDB, syncIndexes, disconnectDB } = require("./helpers/db");
const { seedActorsAndCatalog, seedTuitionIncident } = require("./helpers/financialFixtures");

const dist = process.env.EDUNITY_FAMILY_TEST_DIST;
const browserSuite = dist ? describe : describe.skip;

browserSuite("Prompt 04 in Chrome with an isolated backend and MongoDB Replica Set", () => {
  const password = "IsolatedV4FamilyFixture123";
  const activation = process.env.FAMILY_LINK_V4_ACTIVATED_AT;
  let server;
  let browser;
  let base;

  beforeAll(async () => {
    const client = path.resolve(dist);
    const index = path.join(client, "index.html");
    if (!fs.existsSync(index)) throw new Error("Build the frontend with VITE_API_BASE_URL=/api first");
    delete process.env.FAMILY_LINK_V4_ACTIVATED_AT;
    await connectDB();
    await syncIndexes();
    const host = express();
    host.use((req, res, next) => req.path.startsWith("/api/") ? app(req, res, next) : next());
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
    if (activation === undefined) delete process.env.FAMILY_LINK_V4_ACTIVATED_AT;
    else process.env.FAMILY_LINK_V4_ACTIVATED_AT = activation;
    if (browser) await browser.close();
    if (server) await new Promise((resolve) => server.close(resolve));
    await disconnectDB();
  });

  test.each([
    { label: "desktop with manual code", viewport: { width: 1366, height: 900 }, camera: false },
    { label: "mobile with a QR camera stream", viewport: { width: 390, height: 844 }, camera: true },
  ])("$label: preview, claim, confirm, revoke, and retain own financial history", async ({ viewport, camera }) => {
    const { expect: ui } = require("../../FrontEnd/node_modules/@playwright/test");
    const jsQR = require("../../FrontEnd/node_modules/jsqr");
    const actors = await seedActorsAndCatalog();
    const { student } = actors;
    student.passwordHash = hashPassword(password);
    await student.save();
    const parent = await User.create({ email: "jr-parent@family.example.test", role: "PARENT", passwordHash: hashPassword(password),
      parentProfile: { fullName: "Phụ huynh kiểm thử" }, status: "ACTIVE" });
    const { confirmed } = await seedTuitionIncident(actors);
    const payment = await Payment.findOneAndUpdate({ enrollmentId: confirmed.id }, { $set: { payerUserId: parent.id } }, { returnDocument: "after" });
    const refund = await RefundCase.create({ purpose: "TUITION", channelKey: "TUITION", caseNumber: "REF-P04-FIXTURE",
      sourcePaymentId: payment.id, relatedEnrollmentId: confirmed.id, recipientUserId: parent.id, status: "NEEDS_REVIEW", reason: "OTHER",
      originKey: "family-v4-browser-fixture", originalAmount: "3000", eligibleAmount: "3000" });

    const contexts = [];
    const signIn = async (user, target) => {
      const context = await browser.newContext({ viewport, hasTouch: camera });
      contexts.push(context);
      if (!camera) await context.grantPermissions(["clipboard-read", "clipboard-write"], { origin: base });
      context.setDefaultTimeout(15_000);
      await context.route(/^https:\/\/fonts\.(googleapis|gstatic)\.com\//, (route) => route.abort());
      const page = await context.newPage();
      await page.goto(`${base}/login?redirect=${encodeURIComponent(target)}`);
      await page.locator("#email").fill(user.email);
      await page.locator("input[type=password]").fill(password);
      await page.getByRole("main").getByRole("button", { name: "Đăng nhập", exact: true }).click();
      await ui(page).toHaveURL(`${base}${target}`);
      return page;
    };
    try {
      let studentPage = await signIn(student, "/student/parents");
      const parentPage = await signIn(parent, "/parent");
      const getAsParent = (url) => parentPage.request.get(`${base}/api${url}`, { headers: { Authorization: `Bearer ${signAccessToken(parent)}` } });
      const canvas = studentPage.locator("canvas");
      await ui(canvas).toBeVisible();
      const pixels = await canvas.evaluate((element) => ({ width: element.width, height: element.height,
        image: element.toDataURL(), rgba: Array.from(element.getContext("2d").getImageData(0, 0, element.width, element.height).data) }));
      const decoded = JSON.parse(jsQR(Uint8ClampedArray.from(pixels.rgba), pixels.width, pixels.height).data);
      expect(decoded).toEqual({ v: 4, type: "EDU_FAMILY_LINK", token: expect.stringMatching(/^[\w-]{32}$/) });
      const code = await studentPage.getByLabel("Mã liên kết", { exact: true }).textContent();
      expect(code).toMatch(/^\d{10}$/);
      if (!camera) {
        await studentPage.getByRole("button", { name: "Sao chép mã", exact: true }).click();
        await ui(studentPage.getByText("Đã sao chép mã liên kết.", { exact: true })).toBeVisible();
        expect(await studentPage.evaluate(() => navigator.clipboard.readText())).toBe(code);
      }
      await studentPage.reload();
      await ui(studentPage.getByLabel("Mã liên kết", { exact: true })).toHaveText(code);
      expect(await studentPage.locator("canvas").evaluate((element) => element.toDataURL())).toBe(pixels.image);
      if (camera) await studentPage.context().close();
      else await studentPage.goto(`${base}/`);

      await parentPage.getByRole("button", { name: "Thêm con", exact: true }).click();
      const parentDialog = parentPage.getByRole("dialog", { name: "Thêm con" });
      const previewCode = async (value) => {
        await parentDialog.getByLabel("Mã liên kết 10 chữ số").fill(value);
        await parentDialog.getByRole("button", { name: "Kiểm tra mã" }).click();
      };
      if (camera) {
        await parentPage.evaluate((src) => {
          navigator.mediaDevices.getUserMedia = async () => {
            const img = new Image();
            img.src = src;
            await img.decode();
            const frame = document.createElement("canvas");
            frame.width = frame.height = 320;
            const context = frame.getContext("2d");
            const draw = () => {
              context.fillStyle = "#fff";
              context.fillRect(0, 0, 320, 320);
              context.drawImage(img, 40, 40, 240, 240);
            };
            draw();
            const stream = frame.captureStream(15);
            const timer = window.setInterval(() => {
              if (stream.active) draw();
              else window.clearInterval(timer);
            }, 70);
            return stream;
          };
        }, pixels.image);
        await parentDialog.getByRole("button", { name: "Mở camera" }).click();
      } else {
        await previewCode(code);
      }
      await ui(parentDialog.getByText("Học viên kiểm t***", { exact: true })).toBeVisible();
      await ui(parentDialog.getByText(student.studentProfile.fullName, { exact: true })).toHaveCount(0);
      await parentDialog.getByRole("button", { name: "Gửi yêu cầu liên kết" }).click();
      await ui(parentPage.getByText("Đã gửi yêu cầu liên kết. Vui lòng chờ con xác nhận.", { exact: true })).toBeVisible();
      await ui(parentPage.getByText("Chờ học sinh xác nhận", { exact: true })).toBeVisible();
      expect((await getAsParent(`/parent/children/${student.id}/progress`)).status()).toBe(404);
      expect(await Notification.countDocuments({ userId: student.id, type: "FAMILY_LINK_REQUEST" })).toBe(1);

      if (camera) studentPage = await signIn(student, "/student");
      const requestDialog = studentPage.getByRole("dialog", { name: "Yêu cầu liên kết phụ huynh" });
      await ui(requestDialog.getByText("Phụ huynh kiểm thử", { exact: true })).toBeVisible({ timeout: 15_000 });
      await ui(studentPage).toHaveURL(`${base}${camera ? "/student" : "/"}`);
      await requestDialog.getByRole("button", { name: "Đồng ý", exact: true }).click();
      await ui(requestDialog).toBeHidden();
      await studentPage.goto(`${base}/student/parents`);
      await ui(studentPage.getByLabel("Mã liên kết", { exact: true })).toHaveText(code);
      expect(await studentPage.locator("canvas").evaluate((element) => element.toDataURL())).toBe(pixels.image);
      await ui(studentPage.getByText("Phụ huynh kiểm thử", { exact: true })).toBeVisible();
      await parentPage.reload();
      await ui(parentPage).toHaveURL(`${base}/parent/children/${student.id}`);
      await ui(parentPage.getByText(student.studentProfile.fullName, { exact: true }).first()).toBeVisible();
      expect((await getAsParent(`/parent/children/${student.id}/progress`)).status()).toBe(200);
      await parentPage.goto(`${base}/parent/children/${student.id}/progress`);
      await ui(parentPage.getByRole("heading", { name: "Tiến độ học tập" })).toBeVisible();

      await studentPage.getByRole("button", { name: "Bỏ liên kết", exact: true }).click();
      await studentPage.getByRole("tooltip").getByRole("button", { name: "Bỏ liên kết", exact: true }).click();
      await ui(studentPage.getByText("Chưa có phụ huynh đã liên kết")).toBeVisible();
      expect((await getAsParent(`/parent/children/${student.id}/progress`)).status()).toBe(404);
      await ui(parentPage).toHaveURL(`${base}/parent`, { timeout: 20_000 });
      await parentPage.goto(`${base}/parent/payments`);
      const refundLink = parentPage.getByRole("link", { name: /REF-P04-FIXTURE/ });
      await ui(refundLink).toBeVisible();
      await refundLink.click();
      await ui(parentPage).toHaveURL(`${base}/parent/refund-cases/${refund.id}`);
      await ui(parentPage.getByText("REF-P04-FIXTURE", { exact: true })).toBeVisible();

      if (!camera) {
        await parentPage.goto(`${base}/parent`);
        await parentPage.getByRole("button", { name: "Thêm con", exact: true }).click();
        await previewCode(code);
        await parentDialog.getByRole("button", { name: "Gửi yêu cầu liên kết" }).click();
        await ui(requestDialog).toBeVisible({ timeout: 15_000 });
        await requestDialog.getByRole("button", { name: "Không đồng ý", exact: true }).click();
        await ui(requestDialog).toBeHidden();
        expect((await getAsParent(`/parent/children/${student.id}/progress`)).status()).toBe(404);
        await ui(parentPage.getByText("Đã từ chối", { exact: true })).toBeVisible({ timeout: 20_000 });

        await studentPage.reload();
        await ui(studentPage.getByLabel("Mã liên kết", { exact: true })).toHaveText(code);
        await ui(requestDialog).toHaveCount(0);
        await studentPage.getByRole("button", { name: "Đổi mã", exact: true }).click();
        await studentPage.getByRole("tooltip").getByRole("button", { name: "Đổi mã", exact: true }).click();
        const displayed = studentPage.getByLabel("Mã liên kết", { exact: true });
        await ui(displayed).not.toHaveText(code);
        await parentPage.getByRole("button", { name: "Thêm con", exact: true }).click();
        await previewCode(code);
        await ui(parentDialog.getByRole("alert")).toBeVisible();
        await previewCode(await displayed.textContent());
        await ui(parentDialog.getByText("Học viên kiểm t***", { exact: true })).toBeVisible();
      }
    } finally {
      await Promise.all(contexts.map((context) => context.close()));
    }
  });
});
