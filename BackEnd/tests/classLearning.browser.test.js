const fs = require("node:fs");
const path = require("node:path");
const os = require("node:os");
const express = require("express");
const app = require("../src/app");
const { Category, Class, Enrollment, FamilyLink, Session, SessionAttendance, Subject, User } = require("../src/models");
const { Types } = require("mongoose");
const { signAccessToken } = require("../src/utils/jwt");
const { hashPassword } = require("../src/utils/password");
const { createDraftVersion } = require("../src/services/syllabusService");
const { connectDB, disconnectDB, syncIndexes } = require("./helpers/db");
const { seedActorsAndCatalog } = require("./helpers/financialFixtures");

const dist = process.env.EDUNITY_LEARNING_TEST_DIST;
const browserTest = dist ? test : test.skip;

browserTest("Chrome walks Admin syllabus, teacher publishing, student materials and live parent revocation", async () => {
  const { chromium, expect: ui } = require("../../FrontEnd/node_modules/@playwright/test");
  const index = path.join(path.resolve(dist), "index.html");
  if (!fs.existsSync(index)) throw new Error("Build the frontend with VITE_API_BASE_URL=/api");
  const oldStorage = process.env.STORAGE_DIR;
  const scratch = fs.mkdtempSync(path.join(os.tmpdir(), "edunity-curriculum-browser-"));
  process.env.STORAGE_DIR = scratch;
  let server;
  let browser;
  try {
    await connectDB(); await syncIndexes();
    const { admin, teacher, student, course, subject, category } = await seedActorsAndCatalog();
    await Category.updateOne({ _id: category.id }, { $set: { slug: "trung-hoc-pho-thong" } });
    await Subject.updateOne({ _id: subject.id }, { $set: { slug: "toan-thpt" } });
    const password = "PrivateCurriculumDemo2026";
    const passwordHash = hashPassword(password);
    await User.updateMany({ _id: { $in: [admin.id, teacher.id, student.id] } }, { $set: { passwordHash } });
    await User.updateOne({ _id: teacher.id }, { $set: { "teacherProfile.verificationStatus": "VERIFIED" } });
    const parent = await User.create({ role: "PARENT", status: "ACTIVE", email: "learning-browser-parent@example.test",
      passwordHash, parentProfile: { fullName: "Phụ huynh kiểm thử" } });
    const link = await FamilyLink.create({ parentId: parent.id, studentId: student.id, status: "LINKED", inviteId: new Types.ObjectId() });
    const version = await createDraftVersion(admin.id, course.id, { title: "Đề cương kiểm thử Toán", units: [{ title: "Ứng dụng đạo hàm", chapter: "Chương đạo hàm" }] });
    const starts = new Date(Date.now() + 3 * 86400000);
    const cls = await Class.create({ className: "Lớp kiểm thử đề cương", classType: "FREE", price: 0, capacity: 10, status: "OPEN",
      courseId: course.id, courseTitle: course.title, teacherId: teacher.id, teacherName: teacher.teacherProfile.fullName,
      categoryId: category.id, subjectId: subject.id, startDate: starts, endDate: new Date(+starts + 7 * 86400000) });
    const lesson = await Session.create({ classId: cls.id, className: cls.className, teacherId: teacher.id, sessionNumber: 1,
      title: "Buổi học kiểm thử", startDatetime: starts, endDatetime: new Date(+starts + 3600_000) });
    await Enrollment.create({ classId: cls.id, courseId: course.id, teacherId: teacher.id, studentId: student.id,
      paymentSource: "FREE", enrollmentStatus: "CONFIRMED" });
    const host = express();
    host.use((req, res, next) => req.path.startsWith("/api/") ? app(req, res, next) : next());
    host.use(express.static(path.resolve(dist)));
    host.get(/^(?!\/api\/).*/, (_req, res) => res.sendFile(index));
    server = await new Promise((resolve, reject) => {
      const listener = host.listen(0, "127.0.0.1", () => resolve(listener));
      listener.on("error", reject);
    });
    const origin = `http://127.0.0.1:${server.address().port}`;
    browser = await chromium.launch({ channel: process.env.EDUNITY_FAMILY_TEST_BROWSER || "chrome" });
    const login = async (account, destination, viewport = { width: 1366, height: 900 }) => {
      const page = await browser.newPage({ viewport });
      page.setDefaultTimeout(15_000);
      await page.route((url) => url.origin !== origin && url.protocol === "https:", (route) => route.abort());
      await page.goto(`${origin}/login?redirect=${encodeURIComponent(destination)}`);
      await page.locator("#email").fill(account.email);
      await page.locator("input[type=password]").fill(password);
      await page.getByRole("main").getByRole("button", { name: "Đăng nhập", exact: true }).click();
      await ui(page).toHaveURL(`${origin}${destination}`);
      return page;
    };
    const adminPage = await login(admin, "/admin/courses");
    await adminPage.getByRole("row").filter({ hasText: course.title }).getByTitle("Xem chi tiết").click();
    await adminPage.getByRole("button", { name: "Công bố đề cương" }).click();
    await adminPage.getByRole("tooltip").getByRole("button", { name: /^(OK|Đồng ý)$/i }).click();
    await ui(adminPage.getByText("Đã công bố", { exact: true })).toBeVisible();
    await adminPage.goto(`${origin}/admin/classes/${cls.id}`);
    await adminPage.getByText("Đề cương cố định của lớp", { exact: true }).click();
    await adminPage.getByRole("combobox", { name: "Chọn đề cương cố định" }).click();
    await adminPage.locator(".ant-select-dropdown:visible").getByText(/Đề cương kiểm thử Toán/).click();
    await adminPage.getByRole("button", { name: "Gắn đề cương" }).click();
    await ui(adminPage.getByText("Đề cương kiểm thử Toán", { exact: true })).toBeVisible();
    expect(String((await Class.findById(cls.id).lean()).syllabusVersionId)).toBe(String(version._id));

    const teacherPage = await login(teacher, `/teacher/classes/${cls.id}`);
    await teacherPage.getByRole("tab", { name: /Buổi học/ }).click();
    const card = teacherPage.getByRole("region", { name: "Buổi 1 · Buổi học kiểm thử" });
    const editor = card.locator(`#workspace-${lesson.id}`);
    await ui(editor.getByRole("tab", { name: "Nội dung" })).toBeVisible();
    await card.getByRole("button", { name: "Thu gọn", exact: true }).click();
    await ui(editor).toBeHidden();
    await card.getByRole("button", { name: "Xem chi tiết", exact: true }).click();
    await card.getByRole("button", { name: "AI soạn giáo án Buổi học kiểm thử" }).click();
    const aiDraft = teacherPage.getByRole("dialog", { name: /Bản nháp giáo án/ });
    await ui(aiDraft.getByLabel("Nội dung giáo án")).toHaveValue(/\[SANDBOX\]/);
    await teacherPage.keyboard.press("Escape");
    await ui(aiDraft).toBeHidden();
    await editor.getByRole("combobox", { name: "Chuyên đề" }).click();
    await teacherPage.locator(".ant-select-dropdown:visible").getByText(/Ứng dụng đạo hàm/).click();
    await editor.getByLabel("Nội dung buổi học", { exact: true }).fill("Sử dụng đạo hàm để xét tính đơn điệu.");
    await editor.getByRole("button", { name: "Lưu bản nháp" }).click();
    await ui.poll(async () => (await Session.findById(lesson.id).select("+learningDraft").lean()).learningDraft?.content)
      .toBe("Sử dụng đạo hàm để xét tính đơn điệu.");
    await editor.getByRole("tab", { name: "Tài liệu" }).click();
    await editor.locator("input[type=file]").setInputFiles({ name: "noi-dung.pdf", mimeType: "application/pdf", buffer: Buffer.from("%PDF-1.4 learning fixture") });
    await ui(editor.getByText("Bản nháp", { exact: true })).toBeVisible();
    await editor.getByRole("button", { name: "Đổi tên noi-dung.pdf" }).click();
    const rename = teacherPage.getByRole("dialog", { name: "Đổi tên tài liệu" });
    await rename.getByLabel("Tên tài liệu").fill("Tài liệu đạo hàm");
    await rename.getByRole("button", { name: "Lưu tên tài liệu" }).click();
    await ui(editor.getByText("Tài liệu đạo hàm", { exact: true })).toBeVisible();
    const studentHeaders = { Authorization: `Bearer ${signAccessToken(student)}` };
    const draftLesson = await teacherPage.request.get(`${origin}/api/sessions/${lesson.id}/learning-content`, { headers: studentHeaders });
    expect((await draftLesson.json()).data.content).toBeNull();
    const draftFiles = await teacherPage.request.get(`${origin}/api/sessions/${lesson.id}/materials`, { headers: studentHeaders });
    expect((await draftFiles.json()).data).toEqual([]);
    await editor.getByRole("tab", { name: "Nội dung" }).click();
    await editor.getByRole("button", { name: "Công bố nội dung" }).click();
    await ui(editor.getByText("Có bản công bố", { exact: true })).toBeVisible();
    await teacherPage.setViewportSize({ width: 390, height: 844 });
    await editor.getByRole("tab", { name: "Điểm danh" }).click();
    await ui(editor.getByText("Buổi học chưa diễn ra", { exact: true })).toBeVisible();
    await ui(editor.getByRole("row").filter({ hasText: student.studentProfile.fullName }).getByText("Chưa ghi nhận", { exact: true })).toBeVisible();
    expect(await SessionAttendance.countDocuments({ sessionId: lesson.id })).toBe(0);

    const studentPage = await login(student, `/student/classes/${cls.id}`, { width: 390, height: 844 });
    await studentPage.getByText("Đề cương và nội dung buổi học", { exact: true }).click();
    await ui(studentPage.getByText("Chương đạo hàm", { exact: true })).toBeVisible();
    await studentPage.getByRole("button", { name: "Buổi học kiểm thử", exact: true }).click();
    const studentModal = studentPage.getByRole("dialog");
    await ui(studentModal.getByText("Sử dụng đạo hàm để xét tính đơn điệu.", { exact: true })).toBeVisible();
    const publishedFiles = await studentPage.request.get(`${origin}/api/sessions/${lesson.id}/materials`, { headers: studentHeaders });
    expect((await publishedFiles.json()).data).toEqual([expect.objectContaining({ title: "Tài liệu đạo hàm", draft: false, downloadPath: expect.any(String) })]);
    const materialsTab = studentModal.getByRole("tab", { name: "Tài liệu" });
    await materialsTab.click();
    await ui(materialsTab).toHaveAttribute("aria-selected", "true");
    await ui(studentModal.getByText("Tài liệu đạo hàm", { exact: true })).toBeVisible();
    const download = studentPage.waitForEvent("download");
    await studentModal.getByRole("button", { name: "Tải Tài liệu đạo hàm" }).click();
    expect((await download).suggestedFilename()).toBe("noi-dung.pdf");

    const parentPage = await login(parent, `/parent/children/${student.id}/progress`, { width: 390, height: 844 });
    await parentPage.getByText("Đề cương và nội dung buổi học", { exact: true }).click();
    await parentPage.getByRole("button", { name: "Buổi học kiểm thử", exact: true }).click();
    await ui(parentPage.getByText("Sử dụng đạo hàm để xét tính đơn điệu.", { exact: true })).toBeVisible();
    const parentHeaders = { Authorization: `Bearer ${signAccessToken(parent)}` };
    const pathToMaterials = `/sessions/${lesson.id}/materials?studentId=${student.id}`;
    const materials = await parentPage.request.get(`${origin}/api${pathToMaterials}`, { headers: parentHeaders });
    const material = (await materials.json()).data[0];
    expect(material).toMatchObject({ title: "Tài liệu đạo hàm", url: null, uploadedAt: expect.any(String) });
    expect((await parentPage.request.get(`${origin}/api${material.downloadPath}`, { headers: parentHeaders })).status()).toBe(200);
    expect((await studentPage.request.delete(`${origin}/api/student/family/links/${link.id}`, {
      headers: { Authorization: `Bearer ${signAccessToken(student)}` },
    })).status()).toBe(200);
    expect((await parentPage.request.get(`${origin}/api${material.downloadPath}`, { headers: parentHeaders })).status()).toBe(404);
    await ui(parentPage).toHaveURL(`${origin}/parent`, { timeout: 20_000 });
  } finally {
    if (browser) await browser.close();
    if (server) await new Promise((resolve) => server.close(resolve));
    await disconnectDB();
    if (oldStorage === undefined) delete process.env.STORAGE_DIR;
    else process.env.STORAGE_DIR = oldStorage;
    if (path.dirname(scratch) === os.tmpdir() && !fs.lstatSync(scratch).isSymbolicLink()) fs.rmSync(scratch, { recursive: true, force: true });
  }
});
