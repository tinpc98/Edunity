const fs = require("node:fs");
const path = require("node:path");
const express = require("express");
const request = require("supertest");
const app = require("../src/app");
const { Class, Enrollment, FamilyLink, Notification, Payment, RefundCase, Session, SessionAttendance, Transaction, User } = require("../src/models");
const { hashPassword } = require("../src/utils/password");
const { signAccessToken } = require("../src/utils/jwt");
const { connectDB, disconnectDB, syncIndexes } = require("./helpers/db");
const { seedActorsAndCatalog, seedTuitionIncident, attachOriginalAccount } = require("./helpers/financialFixtures");
const { seedGuardian, mockSms, parentName, phone, identityImage } = require("./helpers/familyVerificationFixtures");

const dist = process.env.EDUNITY_FAMILY_TEST_DIST;
const browserTest = dist ? test : test.skip;

browserTest("Chromium family portal scopes progress and refunds by child and supports two-way messaging and notifications", async () => {
  const { chromium, expect: ui } = require("../../FrontEnd/node_modules/@playwright/test");
  const jsQR = require("../../FrontEnd/node_modules/jsqr");
  const index = path.join(path.resolve(dist), "index.html");
  if (!fs.existsSync(index)) throw new Error("Build the frontend with VITE_API_BASE_URL=/api before running the browser fixture");
  const password = "IsolatedFamilyDemo123";
  let server;
  let browser;
  const screenshots = process.env.EDUNITY_FAMILY_SCREENSHOTS;
  const dashboardScreenshots = process.env.EDUNITY_CHILDREN_SCREENSHOTS;
  const capture = async (page, name, folder = screenshots) => {
    if (!folder) return;
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.screenshot({ path: path.join(folder, name + ".png"), fullPage: true, animations: "disabled" });
  };
  try {
    await connectDB();
    await syncIndexes();
    const actors = await seedActorsAndCatalog();
    const { student, teacher, admin } = actors;
    student.studentProfile.fullName = "Nguyễn Minh Anh";
    await student.save();
    const sms = mockSms();
    await seedGuardian(student.id);
    await User.updateMany({ _id: { $in: [student.id, admin.id, teacher.id] } }, { $set: { passwordHash: hashPassword(password) } });
    const { cls, confirmed } = await seedTuitionIncident(actors);
    const payment = await Payment.findOne({ enrollmentId: confirmed.id, paymentStatus: "COMPLETED" });
    await attachOriginalAccount(payment, await Transaction.findOne({ relatedPaymentId: payment.id }));
    cls.className = "Toán 6";
    cls.courseTitle = "Toán 6";
    await cls.save();
    const secondStudent = await User.create({ email: "student-two@family.test", role: "STUDENT", passwordHash: hashPassword(password),
      studentProfile: { fullName: "Trần Gia Bảo" } });
    const classFor = async (studentId, className, completed = false) => {
      const item = await Class.create({ className, courseId: cls.courseId, courseTitle: className,
      categoryId: cls.categoryId, subjectId: cls.subjectId, teacherId: cls.teacherId, teacherName: cls.teacherName,
      classType: "FREE", status: completed ? "COMPLETED" : "OPEN", price: 0, capacity: 10 });
      await Enrollment.create({ studentId, classId: item.id, courseId: cls.courseId, teacherId: cls.teacherId,
        paymentSource: "FREE", enrollmentStatus: completed ? "COMPLETED" : "CONFIRMED" });
      return item;
    };
    const otherClass = await classFor(student.id, "Ngữ văn 6");
    const secondClass = await classFor(secondStudent.id, "Tiếng Anh 6");
    await classFor(student.id, "Lịch sử 6", true);
    const midnight = new Date(Date.now() + 86_400_000);
    midnight.setUTCHours(17, 0, 0, 0);
    const slot = (hours, minutes = 0) => new Date(+midnight + (hours * 60 + minutes) * 60_000);
    const sessionFor = (item, hours, minutes, sessionNumber, duration = 70) => ({
      classId: item.id, className: item.className, teacherId: teacher.id, title: "Buổi học kiểm thử",
      startDatetime: slot(hours, minutes), endDatetime: slot(hours, minutes + duration), sessionNumber,
    });
    await Session.create([
      sessionFor(cls, 10, 20, 3), sessionFor(otherClass, 17, 0, 3, 40), sessionFor(otherClass, 34, 20, 4),
      sessionFor(cls, 41, 0, 4), sessionFor(secondClass, 15, 15, 2, 45),
      { ...sessionFor(cls, 8, 0, 2), status: "CANCELLED" },
    ]);
    const date = (hours) => new Date(Date.now() + hours * 3_600_000);
    await Enrollment.updateOne({ studentId: student.id, classId: otherClass.id }, { $set: { enrolledAt: date(-72) } });
    const completed = await Session.create({ classId: otherClass.id, className: otherClass.className, teacherId: teacher.id,
      title: "Buổi đã học", status: "COMPLETED", startDatetime: date(-48), endDatetime: date(-47) });
    await SessionAttendance.create({ sessionId: completed.id, classId: otherClass.id, studentId: student.id,
      attendanceStatus: "PRESENT", finalizedAt: date(-46) });
    const original = await Session.create({ classId: cls.id, className: cls.className, teacherId: teacher.id,
      title: "Buổi đổi lịch kiểm thử", startDatetime: date(120), endDatetime: date(121) });
    await User.updateOne({ _id: teacher.id }, { $set: { "teacherProfile.verificationStatus": "VERIFIED" } });
    const event = await request(app).post(`/api/teacher/sessions/${original.id}/reschedule-requests`).set("Authorization", `Bearer ${signAccessToken(teacher)}`)
      .send({ proposedStartDatetime: date(144), proposedEndDatetime: date(145), reason: "Đổi giờ thực hành" }).expect(201);
    await request(app).post(`/api/admin/reschedule-requests/${event.body.data._id}/review`).set("Authorization", `Bearer ${signAccessToken(admin)}`)
      .send({ decision: "APPROVED" }).expect(200);

    const host = express();
    host.use((req, res, next) => req.path.startsWith("/api/") ? app(req, res, next) : next());
    host.use(express.static(path.resolve(dist)));
    host.get(/^(?!\/api\/).*/, (_req, res) => res.sendFile(index));
    server = await new Promise((resolve, reject) => {
      const listener = host.listen(0, "127.0.0.1", () => resolve(listener));
      listener.on("error", reject);
    });
    const base = `http://127.0.0.1:${server.address().port}`;
    browser = await chromium.launch({ channel: process.env.EDUNITY_FAMILY_TEST_BROWSER || "chrome" });
    const newPage = async () => {
      const context = await browser.newContext({ viewport: { width: 1440, height: 1050 } });
      context.setDefaultTimeout(10_000);
      await context.route(/^https:\/\/fonts\.(googleapis|gstatic)\.com\//, (route) => route.abort());
      return context.newPage();
    };
    const login = async (page, email) => {
      await page.locator("#email").fill(email);
      await page.locator("input[type=password]").fill(password);
      await page.getByRole("main").getByRole("button", { name: "Đăng nhập", exact: true }).click();
    };
    const parentPage = await newPage();
    await parentPage.goto(`${base}/register/parent`);
    await parentPage.getByLabel("Họ và tên").fill(parentName);
    await parentPage.locator("#email").fill("parent-browser@family.test");
    const passwords = parentPage.locator("input[type=password]");
    await passwords.nth(0).fill(password);
    await passwords.nth(1).fill(password);
    await parentPage.getByRole("checkbox").check();
    await parentPage.getByRole("button", { name: "Đăng ký", exact: true }).click();
    await ui(parentPage.getByText("Chưa có con đã liên kết.", { exact: true })).toBeVisible();
    await parentPage.getByRole("button", { name: "Thêm con" }).click();
    const canvas = parentPage.locator("canvas");
    await ui(canvas).toBeVisible();
    const pixels = await canvas.evaluate((element) => ({ width: element.width, height: element.height,
      rgba: Array.from(element.getContext("2d").getImageData(0, 0, element.width, element.height).data) }));
    const qr = jsQR(Uint8ClampedArray.from(pixels.rgba), pixels.width, pixels.height);
    expect(qr?.data).toMatch(/^http:\/\/127\.0\.0\.1:\d+\/student\/parents#invite=/);
    const firstCode = await parentPage.getByLabel("Mã liên kết", { exact: true }).textContent();

    const studentPage = await newPage();
    await studentPage.goto(qr.data);
    await ui(studentPage).toHaveURL(/\/login\?.*#invite=/);
    await login(studentPage, student.email);
    await ui(studentPage.getByText(parentName, { exact: true })).toBeVisible();
    await studentPage.getByRole("button", { name: "Gửi yêu cầu liên kết" }).click();
    await ui(studentPage.getByText("Chờ phụ huynh xác nhận", { exact: true })).toBeVisible();

    const parent = await User.findOne({ email: "parent-browser@family.test" });
    expect(await Notification.countDocuments({ userId: parent.id, type: "FAMILY_LINK_REQUEST" })).toBe(1);
    await parentPage.reload();
    await parentPage.getByRole("button", { name: "Xác nhận đúng con" }).click();
    await ui(parentPage.getByText("Chờ xác minh quyền hoàn tiền", { exact: true })).toBeVisible();

    await parentPage.getByRole("button", { name: "Thêm con" }).click();
    await ui(parentPage.getByLabel("Mã liên kết", { exact: true })).not.toHaveText(firstCode);
    const code = await parentPage.getByLabel("Mã liên kết", { exact: true }).textContent();
    const secondPage = await newPage();
    await secondPage.goto(`${base}/login?redirect=/student/parents`);
    await login(secondPage, secondStudent.email);
    await secondPage.getByLabel("Mã liên kết 6 chữ số").fill(code);
    await secondPage.getByRole("button", { name: "Kiểm tra mã" }).click();
    await secondPage.getByRole("button", { name: "Gửi yêu cầu liên kết" }).click();
    await ui(secondPage.getByText("Chờ phụ huynh xác nhận", { exact: true })).toBeVisible();
    const actionsOf = (id) => parentPage.waitForResponse((response) => response.ok() &&
      response.url().includes(`/api/parent/children/${id}/schedule-refunds?actionable=true`));
    const emptySecond = actionsOf(secondStudent.id);
    await parentPage.reload();
    await parentPage.getByRole("button", { name: "Xác nhận đúng con" }).click();
    const childUrl = `${base}/parent/children/${student.id}`;
    const secondUrl = `${base}/parent/children/${secondStudent.id}`;
    const choose = async (name) => {
      await parentPage.getByRole("combobox", { name: "Đổi con" }).click();
      await parentPage.getByRole("option", { name, exact: true }).click();
    };
    await ui(parentPage).toHaveURL(secondUrl);
    await ui(parentPage.getByText("Tiếng Anh 6 · Buổi 2")).toBeVisible();
    await ui(parentPage.locator("main time")).toHaveCount(1);
    expect((await (await emptySecond).json()).data.items).toEqual([]);
    await ui(parentPage.getByRole("heading", { name: "Việc cần xử lý" })).toHaveCount(0);
    await ui(parentPage.getByText("Toán 6 · Buổi 3")).toHaveCount(0);
    await capture(parentPage, "con-khong-co-yeu-cau", dashboardScreenshots || null);
    await parentPage.getByRole("link", { name: "Xem toàn bộ lịch" }).click();
    await ui(parentPage).toHaveURL(secondUrl + "/schedule");
    await parentPage.reload();
    await ui(parentPage.getByText(secondStudent.studentProfile.fullName, { exact: true })).toBeVisible();
    await ui(parentPage.locator("main time")).toHaveCount(1);
    await parentPage.getByRole("main").getByRole("link", { name: "Con đã liên kết" }).click();

    await choose(student.studentProfile.fullName);
    await ui(parentPage).toHaveURL(childUrl);
    await ui(parentPage.locator("main time")).toHaveText(["10:20–11:30", "17:00–17:40", "10:20–11:30"]);
    await ui(parentPage.getByText("Toán 6 · Buổi 3", { exact: true })).toBeVisible();
    await ui(parentPage.getByText("Tiếng Anh 6 · Buổi 2")).toHaveCount(0);
    await ui(parentPage.getByRole("main").getByRole("heading", { level: 3 }).filter({ hasText: /\d+\/\d+/ })).toHaveCount(2);
    await parentPage.getByRole("tab", { name: "Đã hoàn thành" }).click();
    await ui(parentPage.getByRole("link", { name: "Lịch sử 6" })).toBeVisible();
    await parentPage.getByRole("tab", { name: "Đang học" }).click();
    await parentPage.getByRole("link", { name: "Toán 6", exact: true }).click();
    await ui(parentPage).toHaveURL(`${base}/classes/${cls.id}`);
    await ui(parentPage.getByRole("heading", { name: /Toán 6/ })).toBeVisible();
    await parentPage.goBack();
    await parentPage.getByRole("link", { name: "Xem toàn bộ lịch" }).click();
    await ui(parentPage).toHaveURL(childUrl + "/schedule");
    await ui(parentPage.locator("main time")).toHaveCount(5);
    await parentPage.getByRole("main").getByRole("link", { name: "Con đã liên kết" }).click();

    let releaseSecond;
    const holdSecond = new Promise((resolve) => { releaseSecond = resolve; });
    const secondApi = `${base}/api/parent/children/${secondStudent.id}`;
    await parentPage.route(secondApi, async (route) => {
      const response = await route.fetch();
      await holdSecond;
      await route.fulfill({ response });
    }, { times: 1 });
    const waitingSecond = parentPage.waitForRequest(secondApi);
    await choose(secondStudent.studentProfile.fullName);
    await waitingSecond;
    try {
      await choose(student.studentProfile.fullName);
      await ui(parentPage).toHaveURL(childUrl);
    } finally {
      releaseSecond();
    }
    await ui(parentPage.getByRole("heading", { name: "Nguyễn Minh Anh" })).toBeVisible();
    await ui(parentPage.getByText("Tiếng Anh 6 · Buổi 2")).toHaveCount(0);

    await parentPage.getByRole("link", { name: "Tiến độ học tập" }).click();
    await ui(parentPage).toHaveURL(childUrl + "/progress");
    await ui(parentPage.getByText("Có mặt 1", { exact: true })).toBeVisible();
    await ui(parentPage.getByText("Tiếng Anh 6", { exact: true })).toHaveCount(0);
    await parentPage.getByRole("main").getByRole("link", { name: "Con đã liên kết" }).click();
    await require("../src/services/studentTuitionRefundService").submit(student.id, payment.id, { reason: "Học viên xin huỷ lớp" });
    await parentPage.reload();
    await parentPage.getByRole("link", { name: "Xem và xác nhận", exact: true }).click();
    await ui(parentPage.getByText("Học viên xin huỷ lớp", { exact: true })).toBeVisible();
    await parentPage.getByRole("button", { name: "Từ chối", exact: true }).click();
    await parentPage.getByRole("button", { name: "Xác nhận từ chối" }).click();
    await ui(parentPage.getByRole("button", { name: "Đồng ý gửi yêu cầu hoàn" })).toHaveCount(0);
    await parentPage.goto(childUrl);

    const otherParent = await User.create({ email: "other-parent@family.test", role: "PARENT", passwordHash: hashPassword(password) });
    const family = require("../src/services/familyLinkService");
    const otherInvite = await family.createInvite(otherParent.id);
    const otherLink = await family.sendRequest(student.id, { code: otherInvite.code, parentId: otherParent.id });
    await family.respond(otherParent.id, otherLink.id, "LINKED");
    await studentPage.goto(`${base}/student/enrollments`);
    await studentPage.getByRole("button", { name: "Xem lịch và phản hồi" }).click();
    await studentPage.getByRole("button", { name: "Yêu cầu nghỉ buổi và hoàn tiền" }).click();
    await ui(studentPage.getByText("Đã gửi yêu cầu và giữ nguyên đăng ký lớp.")).toBeVisible();
    await parentPage.reload();
    await parentPage.getByRole("link", { name: "Bắt đầu xác minh" }).click();
    await ui(parentPage).toHaveURL(new RegExp(student.id + "/refund-verification\\?request="));
    await ui(parentPage.getByRole("link", { name: "Quay lại yêu cầu hoàn tiền" })).toHaveAttribute("href", /\/parent\/refunds\//);
    await ui(parentPage.getByRole("heading", { name: "Xác minh quyền hoàn tiền" })).toBeVisible();
    await ui(parentPage.getByLabel("Họ tên theo căn cước")).toHaveValue(parentName);
    await parentPage.getByRole("combobox", { name: "Quan hệ với con" }).click();
    await parentPage.getByRole("option", { name: "Mẹ", exact: true }).click();
    await parentPage.getByLabel("Số điện thoại liên hệ").fill(phone);
    const image = async (label) => {
      const encoded = await parentPage.evaluate((text) => {
        const canvas = document.createElement("canvas");
        canvas.width = 540;
        canvas.height = 300;
        const ctx = canvas.getContext("2d");
        ctx.fillStyle = "#d8efe8";
        ctx.fillRect(0, 0, 540, 300);
        ctx.fillStyle = "#155e52";
        ctx.font = "bold 28px Arial";
        ctx.fillText("Ảnh minh họa kiểm thử", 32, 65);
        ctx.font = "22px Arial";
        ctx.fillText(text, 32, 109);
        return canvas.toDataURL("image/png").split(",")[1];
      }, label);
      return { name: "identity.png", mimeType: "image/png", buffer: encoded ? Buffer.from(encoded, "base64") : identityImage };
    };
    await parentPage.getByLabel("Mặt trước căn cước", { exact: true }).setInputFiles(await image("Mặt trước"));
    await ui(parentPage.getByText("Đã tải lên", { exact: true })).toHaveCount(1);
    await parentPage.route("**/api/uploads/private", (route) => route.fulfill({
      status: 422, json: { success: false, error: "VALIDATION_ERROR", message: "Ảnh tải lỗi trong kiểm thử." },
    }), { times: 1 });
    await parentPage.getByLabel("Mặt sau căn cước", { exact: true }).setInputFiles(await image("Mặt sau"));
    await ui(parentPage.getByRole("button", { name: "Tải lại ảnh" })).toBeVisible();
    await ui(parentPage.getByText("Đã tải lên", { exact: true })).toHaveCount(1);
    await parentPage.getByRole("button", { name: "Tải lại ảnh" }).click();
    await ui(parentPage.getByText("Đã tải lên", { exact: true })).toHaveCount(2);
    await parentPage.getByRole("button", { name: "Nhận mã OTP" }).click();
    await ui(parentPage.getByText("Mã đã được gửi đến •••• •••• 5678")).toBeVisible();
    await capture(parentPage, "phu-huynh-desktop");
    await parentPage.setViewportSize({ width: 390, height: 844 });
    expect(await parentPage.locator("body").evaluate((body) => body.scrollWidth)).toBe(390);
    const front = await parentPage.getByRole("img", { name: "Mặt trước căn cước" }).boundingBox();
    const back = await parentPage.getByRole("img", { name: "Mặt sau căn cước" }).boundingBox();
    expect(back.y).toBeGreaterThan(front.y + front.height);
    await capture(parentPage, "phu-huynh-mobile");
    await parentPage.setViewportSize({ width: 1440, height: 1050 });
    await parentPage.getByLabel("Mã OTP", { exact: true }).fill(sms.last().code === "000000" ? "000001" : "000000");
    await parentPage.getByRole("button", { name: "Xác thực và gửi hồ sơ" }).click();
    await ui(parentPage.getByText("Mã OTP không đúng.", { exact: true })).toBeVisible();
    await ui(parentPage.getByText("Đã tải lên", { exact: true })).toHaveCount(2);
    await parentPage.getByLabel("Mã OTP", { exact: true }).fill(sms.last().code);
    await parentPage.getByRole("button", { name: "Xác thực và gửi hồ sơ" }).click();
    await ui(parentPage.getByText("Chờ xét duyệt", { exact: true })).toBeVisible();
    await parentPage.reload();
    await ui(parentPage.getByText("Chờ xét duyệt", { exact: true })).toBeVisible();
    const reviewWait = actionsOf(student.id);
    await parentPage.goto(childUrl);
    await ui(parentPage.getByText("Chờ xét duyệt", { exact: true })).toBeVisible();
    expect((await (await reviewWait).json()).data.items).toEqual([]);
    await ui(parentPage.getByRole("heading", { name: "Việc cần xử lý" })).toHaveCount(0);
    const adminPage = await newPage();
    await adminPage.goto(`${base}/login?redirect=/admin/family`);
    await login(adminPage, admin.email);
    const listRow = adminPage.getByRole("row").filter({ hasText: student.studentProfile.fullName }).filter({ hasText: parentName });
    await ui(listRow.getByText(parentName)).toBeVisible();
    await adminPage.reload();
    await ui(listRow.getByText(parentName)).toBeVisible();
    await listRow.getByRole("button", { name: "Xem hồ sơ" }).click();
    await ui(adminPage.getByRole("heading", { name: "Đối chiếu hồ sơ phụ huynh" })).toBeVisible();
    await ui(adminPage.getByText("Ghi nhận liên hệ đã được đối chiếu")).toHaveCount(0);
    await ui(adminPage.getByRole("row").filter({ hasText: "Điện thoại" }).getByText("Khớp", { exact: true })).toBeVisible();
    await adminPage.getByRole("button", { name: "Mở mặt trước" }).click();
    await ui(adminPage.getByRole("dialog").getByRole("img", { name: "Mặt trước căn cước" })).toBeVisible();
    await adminPage.keyboard.press("Escape");
    await ui(adminPage.getByRole("dialog")).toBeHidden();
    await adminPage.getByRole("button", { name: "Mở mặt sau" }).click();
    await ui(adminPage.getByRole("dialog").getByRole("img", { name: "Mặt sau căn cước" })).toBeVisible();
    await adminPage.keyboard.press("Escape");
    await ui(adminPage.getByRole("dialog")).toBeHidden();
    await adminPage.getByRole("checkbox", { name: "Tôi đã đối chiếu cả hai ảnh căn cước với hồ sơ này" }).check();
    await ui(adminPage.getByRole("button", { name: "Cấp quyền hoàn tiền" })).toBeEnabled();
    await capture(adminPage, "admin-desktop");
    await adminPage.getByRole("button", { name: "Cấp quyền hoàn tiền" }).click();
    await ui(adminPage.getByText("Đã cấp quyền hoàn tiền", { exact: true })).toBeVisible();

    await parentPage.reload();
    await ui(parentPage.getByRole("heading", { name: "Việc cần xử lý" })).toBeVisible();
    await capture(parentPage, "con-co-viec-can-xu-ly", dashboardScreenshots || null);
    await parentPage.setViewportSize({ width: 390, height: 844 });
    expect(await parentPage.locator("body").evaluate((body) => body.scrollWidth)).toBe(390);
    const actionBox = await parentPage.getByRole("heading", { name: "Việc cần xử lý" }).boundingBox();
    const scheduleBox = await parentPage.getByRole("heading", { name: "Lịch học sắp tới" }).boundingBox();
    const classesBox = await parentPage.getByRole("heading", { name: "Lớp của con" }).boundingBox();
    expect(actionBox.y).toBeLessThan(scheduleBox.y);
    expect(scheduleBox.y).toBeLessThan(classesBox.y);
    await capture(parentPage, "con-co-viec-can-xu-ly-mobile", dashboardScreenshots || null);
    await parentPage.setViewportSize({ width: 1440, height: 1050 });
    await parentPage.getByRole("link", { name: "Xem yêu cầu" }).click();
    await parentPage.getByRole("button", { name: "Đồng ý yêu cầu hoàn tiền" }).click();
    await parentPage.getByRole("button", { name: "Xác nhận đồng ý", exact: true }).click();
    await ui(parentPage.getByText("Phụ huynh đã đồng ý", { exact: true })).toBeVisible();
    const done = actionsOf(student.id);
    await parentPage.getByRole("link", { name: "Quay lại Con đã liên kết" }).click();
    await ui(parentPage.getByRole("heading", { name: "Lịch học sắp tới" })).toBeVisible();
    expect((await (await done).json()).data.items).toEqual([]);
    await ui(parentPage.getByRole("heading", { name: "Việc cần xử lý" })).toHaveCount(0);
    await adminPage.goto(`${base}/admin/refunds`);
    await ui(adminPage.getByText("Phụ huynh đã đồng ý", { exact: true })).toBeVisible();
    await ui(adminPage.getByRole("button", { name: /Mở hồ sơ REF-/ })).toHaveCount(1);
    expect(await RefundCase.countDocuments({ relatedEnrollmentId: confirmed.id, scheduleScope: "SESSION" })).toBe(1);

    await adminPage.goto(`${base}/admin/permissions`);
    const refundAccess = adminPage.getByRole("switch", { name: "Admin · Xử lý hồ sơ hoàn tiền" });
    await ui(refundAccess).toBeChecked();
    await refundAccess.click();
    await adminPage.getByRole("button", { name: "Lưu thay đổi" }).click();
    await ui(adminPage.getByText("Đã lưu phân quyền.")).toBeVisible();

    await parentPage.getByRole("link", { name: "Hộp thư", exact: true }).click();
    const write = async (page, content) => {
      await page.getByPlaceholder(/^Nhập tin nhắn/).fill(content);
      await page.getByRole("button", { name: "Gửi", exact: true }).click();
      await ui(page.getByText(content, { exact: true }).last()).toBeVisible();
    };
    await parentPage.getByRole("button", { name: "Nhắn tin", exact: true }).click();
    await parentPage.getByRole("button", { name: /Nguyễn Minh Anh · Ngữ văn 6/ }).click();
    await write(parentPage, "Xin hỏi tiến độ của con");
    const teacherThread = new URL(parentPage.url()).search;
    const teacherPage = await newPage();
    await teacherPage.goto(`${base}/login?redirect=${encodeURIComponent("/teacher/messages" + teacherThread)}`);
    await login(teacherPage, teacher.email);
    await ui(teacherPage.getByText("Xin hỏi tiến độ của con", { exact: true }).last()).toBeVisible();
    await write(teacherPage, "Con đã tham gia buổi học");

    await parentPage.getByRole("button", { name: "Nhắn tin", exact: true }).click();
    await parentPage.getByRole("button", { name: /Quản trị Edunity/ }).click();
    await write(parentPage, "Nhờ hỗ trợ hồ sơ học phí");
    await adminPage.goto(`${base}/admin/messages`);
    await adminPage.getByRole("button", { name: /Nhờ hỗ trợ hồ sơ học phí/ }).click();
    await write(adminPage, "Edunity đã nhận được yêu cầu");
    await parentPage.getByRole("navigation", { name: "Cổng phụ huynh" }).getByRole("link", { name: "Thông báo", exact: true }).click();
    await parentPage.getByText("Con đã tham gia buổi học", { exact: true }).click();
    await ui(parentPage).toHaveURL(`${base}/parent/messages${teacherThread}`);
    await ui(parentPage.getByText("Con đã tham gia buổi học", { exact: true }).last()).toBeVisible();

    await User.collection.updateOne({ _id: parent._id }, { $set: { "parentProfile.fullName": "Ph? huynh c?a Nguyễn Minh Anh" } });
    await adminPage.goto(`${base}/admin/family`);
    const primaryLink = await FamilyLink.findOne({ parentId: parent._id, studentId: student._id, status: "LINKED" });
    const primaryRow = adminPage.getByRole("row").filter({ has: adminPage.locator(`a[href="/admin/family/${primaryLink.id}"]`) });
    await ui(primaryRow.getByText("Chưa cập nhật họ tên", { exact: true })).toBeVisible();
    await parentPage.goto(`${base}/parent/children/${secondStudent.id}/refund-verification`);
    await ui(parentPage.getByLabel("Họ tên theo căn cước")).toHaveValue("");
    await ui(parentPage.getByText("Tài khoản của tôi", { exact: true })).toBeVisible();

    const sandboxEnv = jest.replaceProperty(process, "env", { ...process.env, NODE_ENV: "development", FAMILY_OTP_MODE: "sandbox",
      PAYOS_ENABLED: "false", PAYOS_TUITION_ENABLED: "false", REAL_LOCAL_RUNTIME: "false", ENABLE_PAYMENT_SANDBOX: "true" });
    try {
      await FamilyLink.updateOne({ parentId: parent.id, studentId: secondStudent.id }, { $set: { otpSandboxEnabled: true } });
      sms.send.mockImplementation(async (_destination, otp, sandbox) => {
        expect(sandbox).toBe(true);
        return { sent: true, demoCode: otp };
      });
      await parentPage.reload();
      await parentPage.getByLabel("Họ tên theo căn cước").fill(parentName);
      await parentPage.getByRole("combobox", { name: "Quan hệ với con" }).click();
      await parentPage.getByRole("option", { name: "Mẹ", exact: true }).click();
      await parentPage.getByLabel("Số điện thoại liên hệ").fill(phone);
      await parentPage.getByLabel("Mặt trước căn cước", { exact: true }).setInputFiles(await image("Mặt trước sandbox"));
      await parentPage.getByLabel("Mặt sau căn cước", { exact: true }).setInputFiles(await image("Mặt sau sandbox"));
      await ui(parentPage.getByText("Đã tải lên", { exact: true })).toHaveCount(2);
      await parentPage.getByRole("button", { name: "Nhận mã OTP" }).click();
      const sandboxCode = parentPage.getByText(/^Mã OTP sandbox · \d{6}$/);
      await ui(sandboxCode).toBeVisible();
      await parentPage.getByLabel("Mã OTP", { exact: true }).fill((await sandboxCode.textContent()).slice(-6));
      await parentPage.getByRole("button", { name: "Xác thực và gửi hồ sơ" }).click();
      await ui(parentPage.getByText("Chờ xét duyệt", { exact: true })).toBeVisible();

      await adminPage.reload();
      const sandboxRow = adminPage.getByRole("row").filter({ hasText: secondStudent.studentProfile.fullName });
      await sandboxRow.getByRole("button", { name: "Xem hồ sơ" }).click();
      await ui(adminPage.getByText("Đã nhập đúng OTP sandbox", { exact: true })).toBeVisible();
      const sandboxApprove = adminPage.getByRole("button", { name: "Duyệt hồ sơ sandbox", exact: true });
      await ui(sandboxApprove).toBeDisabled();
      await adminPage.getByRole("checkbox", { name: "Tôi đã đối chiếu cả hai ảnh căn cước với hồ sơ này" }).check();
      await ui(sandboxApprove).toBeEnabled();
      await sandboxApprove.click();
      await ui(adminPage.getByText("Đã duyệt hồ sơ sandbox", { exact: true })).toBeVisible();
      await parentPage.reload();
      await ui(parentPage.getByText("Đã duyệt hồ sơ sandbox", { exact: true })).toBeVisible();

    } finally {
      sandboxEnv.restore();
    }

    await parentPage.route(secondApi, (route) => route.fulfill({ status: 503, json: {
      success: false, error: "TEST_UNAVAILABLE", message: "Không tải được thông tin của con.",
    } }), { times: 1 });
    await parentPage.goto(secondUrl);
    await ui(parentPage.getByRole("button", { name: "Thử lại", exact: true })).toBeVisible();
    await ui(parentPage.getByText("Chưa có buổi học sắp tới")).toHaveCount(0);
    await parentPage.getByRole("button", { name: "Thử lại", exact: true }).click();
    await ui(parentPage.getByText("Tiếng Anh 6 · Buổi 2")).toBeVisible();
    await parentPage.getByRole("button", { name: "Thao tác với liên kết" }).click();
    await parentPage.getByRole("menuitem", { name: "Bỏ liên kết" }).click();
    await parentPage.getByRole("dialog").getByRole("button", { name: "Bỏ liên kết", exact: true }).click();
    await ui(parentPage).toHaveURL(childUrl);
    await parentPage.goto(secondUrl + "/schedule");
    await ui(parentPage).toHaveURL(childUrl);
    await adminPage.goto(`${base}/admin/refunds`);
    await ui(adminPage.getByText("Tài khoản của bạn chưa có quyền dùng chức năng này.")).toBeVisible();
    await adminPage.goto(`${base}/admin/permissions`);
    await adminPage.getByRole("button", { name: "Khôi phục mặc định" }).click();
    await ui(refundAccess).toBeChecked();
    await adminPage.getByRole("button", { name: "Lưu thay đổi" }).click();
    await ui(adminPage.getByText("Đã lưu phân quyền.")).toBeVisible();
  } finally {
    jest.restoreAllMocks();
    if (browser) await browser.close();
    if (server) await new Promise((resolve) => server.close(resolve));
    await disconnectDB();
  }
});
