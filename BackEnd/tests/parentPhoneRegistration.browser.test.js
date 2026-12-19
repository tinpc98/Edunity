const fs = require("node:fs/promises");
const path = require("node:path");
const os = require("node:os");
const { randomBytes } = require("node:crypto");
const express = require("express");
const app = require("../src/app");
const { connectDB, disconnectDB, syncIndexes } = require("./helpers/db");
const { runOutbox } = require("../src/services/parentNotificationService");
const delivery = require("../src/services/parentDeliveryProvider");

const dist = process.env.EDUNITY_PARENT_BROWSER_DIST;
const browserSuite = dist ? describe : describe.skip;
const phone = "0987000266";
const password = randomBytes(15).toString("hex");

browserSuite("Parent phone registration and account via Chromium", () => {
  let server, browser, inbox, base;
  const screenshots = process.env.EDUNITY_PARENT_BROWSER_SCREENSHOTS;

  beforeAll(async () => {
    await connectDB({ dbName: "edunity_dev_parent_browser" });
    await syncIndexes();
    inbox = await fs.mkdtemp(path.join(process.env.EDUNITY_TEST_MONGO_TMP || os.tmpdir(), "edunity-parent-browser-inbox-"));
    process.env.PARENT_NOTIFICATION_MODE = "local";
    process.env.PARENT_LOCAL_INBOX_DIR = inbox;
    const client = path.resolve(dist);
    const index = path.join(client, "index.html");
    await fs.access(index);
    if (screenshots) await fs.mkdir(screenshots, { recursive: true });
    const host = express();
    host.use((req, res, next) => req.path.startsWith("/api/") ? app(req, res, next) : next());
    host.use(express.static(client));
    host.get(/^(?!\/api\/).*/, (_req, res) => res.sendFile(index));
    server = await new Promise((resolve, reject) => {
      const listener = host.listen(0, "127.0.0.1", () => resolve(listener));
      listener.once("error", reject);
    });
    base = `http://127.0.0.1:${server.address().port}`;
    process.env.PARENT_INVITE_BASE_URL = base;
    const { chromium } = require("../../FrontEnd/node_modules/@playwright/test");
    browser = await chromium.launch({ channel: "chrome" });
  });

  afterAll(async () => {
    if (browser) await browser.close();
    if (server) await new Promise((resolve) => server.close(resolve));
    if (inbox) {
      for (const file of await fs.readdir(inbox)) await fs.unlink(path.join(inbox, file));
      await fs.rmdir(inbox);
    }
    delete process.env.PARENT_NOTIFICATION_MODE;
    delete process.env.PARENT_LOCAL_INBOX_DIR;
    delete process.env.PARENT_INVITE_BASE_URL;
    await disconnectDB();
  });

  async function message(event) {
    const files = await fs.readdir(inbox);
    const messages = await Promise.all(files.map(async (file) => JSON.parse(await fs.readFile(path.join(inbox, file), "utf8"))));
    return messages.filter((entry) => entry.event === event).sort((a, b) => a.sentAt.localeCompare(b.sentAt)).at(-1)?.text;
  }

  const capture = (page, name) => screenshots && page.screenshot({ path: path.join(screenshots, name), fullPage: true });

  test("FIX26 student registration creates a durable session, redirects, guards auth pages and shows duplicate email", async () => {
    const { expect: ui } = require("../../FrontEnd/node_modules/@playwright/test");
    const student = await browser.newPage({ viewport: { width: 1320, height: 960 } });
    const duplicate = await browser.newPage({ viewport: { width: 390, height: 844 } });
    const email = "fix26-student-browser@example.test";
    const studentName = "Học Sinh FIX 26";
    const phoneNumber = "0987000269";
    const pageErrors = [];
    student.on("pageerror", (error) => pageErrors.push(error.message));
    try {
      await student.goto(base);
      await student.getByRole("button", { name: "Đăng ký miễn phí" }).click();
      await student.getByLabel("Họ và tên", { exact: true }).fill(studentName);
      await student.getByLabel("Ngày sinh").fill("2012-08-04");
      await student.getByLabel("Email", { exact: true }).fill(email);
      await student.getByLabel("Mật khẩu", { exact: true }).fill(password);
      await student.getByLabel("Xác nhận mật khẩu", { exact: true }).fill(password);
      await student.getByRole("checkbox").check();
      await student.getByRole("button", { name: "Tiếp tục", exact: true }).click();
      await student.getByLabel("Số điện thoại phụ huynh").fill(phoneNumber);
      await student.getByLabel("Mối quan hệ với học sinh").click();
      await student.getByText("Mẹ", { exact: true }).last().click();
      const signupResponsePromise = student.waitForResponse((response) =>
        new URL(response.url()).pathname === "/api/auth/register" && response.request().method() === "POST",
      );
      await student.getByRole("button", { name: "Đăng ký tài khoản", exact: true }).click();
      const signupResponse = await signupResponsePromise;
      expect(signupResponse.status()).toBe(201);
      expect(signupResponse.headers()["cache-control"]).toContain("no-store");
      const signup = (await signupResponse.json()).data;
      await ui(student).toHaveURL(`${base}/student`);
      await ui(student.getByText("Đăng ký tài khoản thành công", { exact: true })).toBeVisible();
      expect(signup.authSession).toMatchObject({
        user: { userId: signup.userId, role: "STUDENT", email, fullName: studentName },
      });

      const persisted = await student.evaluate(() => JSON.parse(localStorage.getItem("edunity-auth") || "{}").state);
      expect(persisted).toMatchObject({
        user: { userId: signup.userId, role: "STUDENT" },
        accessToken: signup.authSession.accessToken,
        refreshToken: signup.authSession.refreshToken,
      });
      await student.locator("header button").last().click();
      await ui(student.getByText(studentName, { exact: true })).toBeVisible();
      await ui(student.getByText(email, { exact: true })).toBeVisible();

      await student.reload();
      await ui(student).toHaveURL(`${base}/student`);
      await student.goBack();
      await ui(student).not.toHaveURL(/\/register/);
      await student.goForward();
      await ui(student).toHaveURL(`${base}/student`);
      await student.goto(`${base}/register`);
      await ui(student).toHaveURL(`${base}/student`);
      await student.goto(`${base}/login`);
      await ui(student).toHaveURL(`${base}/student`);

      await duplicate.goto(`${base}/register`);
      await duplicate.getByLabel("Họ và tên", { exact: true }).fill("Người Đăng Ký Trùng");
      await duplicate.getByLabel("Ngày sinh").fill("2012-08-04");
      await duplicate.getByLabel("Email", { exact: true }).fill(email);
      await duplicate.getByLabel("Mật khẩu", { exact: true }).fill(password);
      await duplicate.getByLabel("Xác nhận mật khẩu", { exact: true }).fill(password);
      await duplicate.getByRole("checkbox").check();
      await duplicate.getByRole("button", { name: "Tiếp tục", exact: true }).click();
      await duplicate.getByLabel("Số điện thoại phụ huynh").fill("0987000270");
      await duplicate.getByLabel("Mối quan hệ với học sinh").click();
      await duplicate.getByText("Mẹ", { exact: true }).last().click();
      const duplicateResponse = duplicate.waitForResponse((response) =>
        new URL(response.url()).pathname === "/api/auth/register" && response.request().method() === "POST",
      );
      await duplicate.getByRole("button", { name: "Đăng ký tài khoản", exact: true }).click();
      const duplicateResult = await duplicateResponse;
      expect(duplicateResult.status()).toBe(409);
      expect((await duplicateResult.json()).error).toBe("DUPLICATE_EMAIL");
      await ui(duplicate.getByText("Email này đã được sử dụng.", { exact: true })).toBeVisible();
      expect(pageErrors).toEqual([]);
    } finally {
      await Promise.all([student.close(), duplicate.close()]);
    }
  }, 180_000);

  test("two-step signup, invitation without a web account, OTP login, password setup and email login entry", async () => {
    const { expect: ui } = require("../../FrontEnd/node_modules/@playwright/test");
    const student = await browser.newPage({ viewport: { width: 1320, height: 960 } });
    const parent = await browser.newPage({ viewport: { width: 390, height: 844 } });
    const visitor = await browser.newPage({ viewport: { width: 390, height: 844 } });
    const pageErrors = [];
    const failedRequests = [];
    const originalNodeEnv = process.env.NODE_ENV;
    const originalLoginOtpMode = process.env.PARENT_LOGIN_OTP_MODE;
    const terminalAvailable = jest.spyOn(delivery, "usesLocalTerminal").mockReturnValue(true);
    const writeTerminalCode = jest.spyOn(delivery, "sendTerminalLoginCode").mockImplementation(() => {});
    for (const page of [student, parent, visitor]) {
      page.on("pageerror", (error) => pageErrors.push(error.message));
      page.on("requestfailed", (request) => failedRequests.push(`${request.method()} ${request.url()}: ${request.failure()?.errorText}`));
    }
    try {
      await student.goto(base);
      await student.getByRole("button", { name: "Đăng ký miễn phí" }).click();
      await ui(student.getByRole("heading", { name: "Thông tin học sinh" })).toBeVisible();
      await student.getByLabel("Họ và tên", { exact: true }).fill("Học Sinh Kiểm Thử");
      await student.getByLabel("Ngày sinh").fill("2012-08-04");
      await student.getByLabel("Email", { exact: true }).fill("browser-parent-phone@example.test");
      await student.getByLabel("Mật khẩu", { exact: true }).fill(password);
      await student.getByLabel("Xác nhận mật khẩu", { exact: true }).fill(password);
      await student.getByRole("checkbox").check();
      await student.getByRole("button", { name: "Tiếp tục", exact: true }).click();
      await ui(student.getByRole("heading", { name: "Thông tin phụ huynh" })).toBeVisible();
      await student.getByLabel("Số điện thoại phụ huynh").fill(phone);
      await student.getByLabel("Mối quan hệ với học sinh").click();
      await student.getByText("Mẹ", { exact: true }).last().click();
      await capture(student, "01-student-parent-step.png");
      const registrationResponse = student.waitForResponse((response) =>
        new URL(response.url()).pathname === "/api/auth/register" && response.request().method() === "POST",
        { timeout: 10_000 },
      );
      await student.getByRole("button", { name: "Đăng ký tài khoản", exact: true }).click();
      let registered;
      try {
        registered = await registrationResponse;
      } catch (error) {
        const formState = await student.locator("form").evaluate((form) => ({
          fields: Array.from(form.querySelectorAll("input")).map((input) => ({ name: input.name, type: input.type, value: input.value, required: input.required, disabled: input.disabled })),
          buttons: Array.from(form.querySelectorAll("button")).map((button) => ({ text: button.innerText, type: button.type, disabled: button.disabled })),
        }));
        const validationErrors = await student.locator(".ant-form-item-explain-error").allTextContents();
        throw new Error(`${error.message}\nVisible form: ${await student.locator("body").innerText()}\nForm state: ${JSON.stringify(formState)}\nValidation: ${JSON.stringify(validationErrors)}\nFailed requests: ${JSON.stringify(failedRequests)}`);
      }
      expect(registered.status()).toBe(201);
      expect(registered.headers()["cache-control"]).toContain("no-store");
      const registration = (await registered.json()).data;
      expect(registration.authSession).toMatchObject({
        user: { userId: registration.userId, role: "STUDENT", email: "browser-parent-phone@example.test", fullName: "Học Sinh Kiểm Thử" },
      });
      await ui(student).toHaveURL(`${base}/student`);
      await ui(student.getByText("Đăng ký tài khoản thành công", { exact: true })).toBeVisible();
      await student.locator("header button").last().click();
      await ui(student.getByText("Học Sinh Kiểm Thử", { exact: true })).toBeVisible();
      await ui(student.getByText("browser-parent-phone@example.test", { exact: true })).toBeVisible();
      const persisted = await student.evaluate(() => JSON.parse(localStorage.getItem("edunity-auth") || "{}").state);
      expect(persisted).toMatchObject({
        user: { userId: registration.userId, role: "STUDENT" },
        accessToken: registration.authSession.accessToken,
        refreshToken: registration.authSession.refreshToken,
      });
      await student.reload();
      await ui(student).toHaveURL(`${base}/student`);
      await student.goBack();
      await ui(student).not.toHaveURL(/\/register/);
      await student.goForward();
      await ui(student).toHaveURL(`${base}/student`);
      await student.goto(`${base}/register`);
      await ui(student).toHaveURL(`${base}/student`);
      await student.goto(`${base}/login`);
      await ui(student).toHaveURL(`${base}/student`);

      await visitor.goto(`${base}/register`);
      await visitor.getByLabel("Họ và tên", { exact: true }).fill("Người Đăng Ký Trùng");
      await visitor.getByLabel("Ngày sinh").fill("2012-08-04");
      await visitor.getByLabel("Email", { exact: true }).fill("browser-parent-phone@example.test");
      await visitor.getByLabel("Mật khẩu", { exact: true }).fill(password);
      await visitor.getByLabel("Xác nhận mật khẩu", { exact: true }).fill(password);
      await visitor.getByRole("checkbox").check();
      await visitor.getByRole("button", { name: "Tiếp tục", exact: true }).click();
      await visitor.getByLabel("Số điện thoại phụ huynh").fill("0987000268");
      await visitor.getByLabel("Mối quan hệ với học sinh").click();
      await visitor.getByText("Mẹ", { exact: true }).last().click();
      const duplicateResponse = visitor.waitForResponse((response) =>
        new URL(response.url()).pathname === "/api/auth/register" && response.request().method() === "POST",
        { timeout: 10_000 },
      );
      await visitor.getByRole("button", { name: "Đăng ký tài khoản", exact: true }).click();
      const duplicate = await duplicateResponse;
      expect(duplicate.status()).toBe(409);
      expect((await duplicate.json()).error).toBe("DUPLICATE_EMAIL");
      await ui(visitor.getByText("Email này đã được sử dụng.", { exact: true })).toBeVisible();

      await runOutbox();
      const invitation = await message("PARENT_LINK_INVITED");
      expect(invitation).toBeTruthy();
      await parent.goto(invitation.match(/https?:\/\/\S+/)[0]);
      await ui(parent.getByRole("heading", { name: "Xác nhận liên kết phụ huynh" })).toBeVisible();
      await ui(parent.getByText("Học Sinh Kiểm Thử", { exact: true })).toHaveCount(0);
      await parent.getByRole("button", { name: "Nhận mã OTP" }).click();
      const otp = await parent.getByLabel("Mã xác thực 6 chữ số");
      await ui(otp).toHaveAttribute("autocomplete", "one-time-code");
      await capture(parent, "02-invitation-otp.png");
      await otp.fill((await message("PARENT_LINK_CONFIRMATION")).match(/\b\d{6}\b/)[0]);
      await parent.getByRole("button", { name: "Xác thực", exact: true }).click();
      await ui(parent.getByText("Học Sinh Kiểm Thử", { exact: true })).toBeVisible();
      await parent.getByRole("checkbox", { name: "Nhận thông báo học tập qua điện thoại" }).check();
      await parent.getByRole("button", { name: "Đồng ý liên kết" }).click();
      await ui(parent.getByRole("heading", { name: "Liên kết thành công" })).toBeVisible();
      await capture(parent, "03-confirmed.png");
      await parent.getByRole("link", { name: "Truy cập Edunity" }).click();
      await parent.getByLabel("Số điện thoại", { exact: true }).fill(phone);
      process.env.NODE_ENV = "development";
      process.env.PARENT_LOGIN_OTP_MODE = "terminal";
      const issued = parent.waitForResponse((res) => new URL(res.url()).pathname === "/api/auth/parent/request-otp" && res.request().method() === "POST");
      await parent.getByRole("button", { name: "Nhận mã OTP" }).click();
      const challenge = await issued;
      expect(challenge.status()).toBe(202);
      expect(challenge.headers()["cache-control"]).toContain("no-store");
      const code = writeTerminalCode.mock.lastCall[1];
      await ui(parent.getByText("Mở cửa sổ terminal đang chạy backend Edunity để lấy mã OTP.")).toBeVisible();
      await ui(parent.getByLabel("Mã xác thực 6 chữ số")).toHaveValue(code);
      await parent.getByRole("button", { name: "Xác thực", exact: true }).click();
      await ui(parent.getByRole("dialog", { name: "Thiết lập mật khẩu đăng nhập" })).toBeVisible();
      await parent.getByLabel("Mật khẩu mới", { exact: true }).fill(password);
      await parent.getByLabel("Xác nhận mật khẩu", { exact: true }).fill(password);
      await parent.getByRole("button", { name: "Thiết lập mật khẩu", exact: true }).click();
      await ui(parent).toHaveURL(`${base}/parent`);
      await parent.goto(`${base}/parent/children`);
      await ui(parent.getByRole("heading", { name: "Học Sinh Kiểm Thử" })).toBeVisible();
      await capture(parent, "04-linked-child.png");
      await visitor.goto(`${base}/login`);
      await visitor.getByRole("link", { name: "Đăng nhập dành cho phụ huynh" }).click();
      await visitor.getByText("Bằng mật khẩu", { exact: true }).click();
      await visitor.getByLabel("Số điện thoại", { exact: true }).fill(phone);
      await visitor.getByLabel("Mật khẩu", { exact: true }).fill(password);
      await visitor.getByRole("main").getByRole("button", { name: "Đăng nhập", exact: true }).click();
      await ui(visitor).toHaveURL(`${base}/parent`);
      expect(await parent.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
      expect(pageErrors).toEqual([]);
    } finally {
      process.env.NODE_ENV = originalNodeEnv;
      terminalAvailable.mockRestore();
      writeTerminalCode.mockRestore();
      if (originalLoginOtpMode === undefined) delete process.env.PARENT_LOGIN_OTP_MODE;
      else process.env.PARENT_LOGIN_OTP_MODE = originalLoginOtpMode;
      await Promise.all([student.close(), parent.close(), visitor.close()]);
    }
  }, 180_000);

  test("OTP from the local terminal signs a newly registered parent in through the browser", async () => {
    const { expect: ui } = require("../../FrontEnd/node_modules/@playwright/test");
    const page = await browser.newPage();
    const phone = "0987000267";
    const env = jest.replaceProperty(process, "env", { ...process.env, NODE_ENV: "development", PARENT_LOGIN_OTP_MODE: "terminal" });
    const available = jest.spyOn(delivery, "usesLocalTerminal").mockReturnValue(true);
    const terminal = jest.spyOn(delivery, "sendTerminalLoginCode").mockImplementation(() => {});
    try {
      const registered = await page.request.post(`${base}/api/auth/register`, { data: {
        role: "STUDENT", email: "browser-parent-terminal@example.test", fullName: "Học Sinh Kiểm Thử Terminal",
        password, dateOfBirth: "2012-08-04", schoolGrade: 8, parent: { phone, relationship: "MOTHER" },
      } });
      expect(registered.status()).toBe(201);
      await page.goto(`${base}/login/parent`);
      await page.getByLabel("Số điện thoại", { exact: true }).fill(phone);
      const issued = page.waitForResponse((response) => response.url() === `${base}/api/auth/parent/request-otp`);
      await page.getByRole("button", { name: "Nhận mã OTP" }).click();
      const challenge = await issued;
      expect(challenge.status()).toBe(202);
      expect((await challenge.json()).data.demoCode).toBeUndefined();
      await ui(page.getByText("Mở cửa sổ terminal đang chạy backend Edunity để lấy mã OTP.")).toBeVisible();
      const input = page.getByLabel("Mã xác thực 6 chữ số");
      await ui(input).toHaveValue("");
      await input.fill(terminal.mock.lastCall[1]);
      await page.getByRole("button", { name: "Xác thực", exact: true }).click();
      await page.getByRole("button", { name: "Để sau", exact: true }).click();
      await ui(page).toHaveURL(`${base}/parent`);
    } finally {
      terminal.mockRestore();
      available.mockRestore();
      env.restore();
      await page.close();
    }
  }, 90_000);
});
