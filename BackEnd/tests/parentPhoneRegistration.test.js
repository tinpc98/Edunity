const fs = require("node:fs/promises");
const os = require("node:os");
const path = require("node:path");
const request = require("supertest");
const app = require("../src/app");
const models = require("../src/models");
const { connectDB, syncIndexes, disconnectDB } = require("./helpers/db");
const { signAccessToken } = require("../src/utils/jwt");
const { hashPassword } = require("../src/utils/password");
const { getZonedParts } = require("../src/utils/timezone");
const delivery = require("../src/services/parentDeliveryProvider");
const otp = require("../src/services/parentOtpService");
const jobs = require("../src/services/parentNotificationService");
const migration = require("../scripts/migrateParentPhoneIndex");

const password = "Test-parent-phone-42!";
const phone = "+84987000151";
const phoneTwo = "+84987000152";
const auth = (user) => ({ Authorization: `Bearer ${signAccessToken(user)}` });
const access = (res) => ({ Authorization: `Bearer ${res.body.data.authSession?.accessToken || res.body.data.accessToken}` });
const post = (route, body) => request(app).post(`/api${route}`).send(body);
const get = (route, headers) => request(app).get(`/api${route}`).set(headers);
const parent = (number = phone) => ({ phone: number, relationship: "MOTHER" });
const register = (name, number, fields = {}) => post("/auth/register", { role: "STUDENT", fullName: name,
  email: `${name.toLowerCase().replaceAll(" ", "-")}@example.test`, password, dateOfBirth: "2012-11-25",
  schoolGrade: 8, parent: parent(number), ...fields });
const v = "/parent-links/invitation";
let inbox, legacy, studentA, studentB, parentA, studentC, studentD;

beforeAll(async () => {
  await connectDB({ dbName: "edunity_dev_parent_registration" });
  await syncIndexes();
  inbox = await fs.mkdtemp(path.join(process.env.EDUNITY_TEST_MONGO_TMP || os.tmpdir(), "edunity-parent-sms-"));
  process.env.PARENT_NOTIFICATION_MODE = "local";
  process.env.PARENT_LOCAL_INBOX_DIR = inbox;
  process.env.PARENT_INVITE_BASE_URL = "http://127.0.0.1:5173";
  legacy = await models.User.create({ role: "PARENT", email: "legacy-parent@example.test", passwordHash: hashPassword(password),
    parentProfile: { fullName: "Phụ huynh cũ" } });
});
afterEach(() => jest.restoreAllMocks());
afterAll(async () => {
  delete process.env.PARENT_NOTIFICATION_MODE;
  delete process.env.PARENT_LOCAL_INBOX_DIR;
  delete process.env.PARENT_INVITE_BASE_URL;
  if (inbox) for (const file of await fs.readdir(inbox)) await fs.unlink(path.join(inbox, file));
  if (inbox) await fs.rmdir(inbox);
  await disconnectDB();
});

async function messages(number, event) {
  const rows = await Promise.all((await fs.readdir(inbox)).map(async (file) => JSON.parse(await fs.readFile(path.join(inbox, file), "utf8"))));
  return rows.filter((row) => row.phone === number && row.event === event).sort((a, b) => a.sentAt.localeCompare(b.sentAt));
}
const lastCode = async (number, event) => (await messages(number, event)).at(-1)?.text.match(/\b\d{6}\b/)?.[0];
const inviteToken = (row) => new URL(row.text.match(/https?:\/\/\S+/)[0]).hash.slice(1);

test("registration requires a contact and atomically reuses a normalized number for separate invitation records", async () => {
  await register("Missing Parent", phone, { parent: undefined }).expect(400);
  await register("Wrong Parent", "094", {}).expect(400);
  const [a, b] = await Promise.all([
    register("Student First", "098 700 0151").expect(201),
    register("Student Second", "84 987 000 151").expect(201),
  ]);
  [studentA, studentB] = await Promise.all([a, b].map((row) => models.User.findById(row.body.data.userId).orFail()));
  expect(a.body.data.parentInvitation).toMatchObject({ status: "PENDING_VERIFICATION", phoneMasked: expect.stringContaining("0151") });
  expect(a.text).not.toContain(phone);
  expect(await models.ParentContact.countDocuments({ phoneHash: otp.phoneHash(phone) })).toBe(1);
  expect(await models.ParentPhoneLink.countDocuments({ status: "PENDING_VERIFICATION", studentId: { $in: [studentA.id, studentB.id] } })).toBe(2);
  expect(await models.FamilyLink.exists({ studentId: studentA.id })).toBeNull();
  expect(await models.ParentNotificationOutbox.countDocuments({ event: "PARENT_LINK_INVITED" })).toBe(2);
  expect(a.headers["cache-control"]).toContain("no-store");
  expect(a.body.data.authSession).toMatchObject({
    user: { userId: studentA.id, role: "STUDENT", email: studentA.email, fullName: "Student First" },
  });
  expect(a.body.data.authSession.accessToken).toBeTruthy();
  expect(a.body.data.authSession.refreshToken).toBeTruthy();
  await get("/auth/me", access(a)).expect(200);
  const refreshed = await post("/auth/refresh", { refreshToken: a.body.data.authSession.refreshToken }).expect(200);
  expect(refreshed.body.data.refreshToken).not.toBe(a.body.data.authSession.refreshToken);
  await post("/auth/logout", { refreshToken: refreshed.body.data.refreshToken }).expect(200);
  await post("/auth/refresh", { refreshToken: refreshed.body.data.refreshToken }).expect(401);
  await post("/auth/login", { email: studentA.email, password }).expect(200);
  const duplicate = await register("Student First", phone);
  expect(duplicate.status).toBe(409);
  expect(duplicate.body.error).toBe("DUPLICATE_EMAIL");
});

test("failed delivery keeps signup and retries without blind resends after provider ambiguity", async () => {
  const [a, b] = await Promise.all([register("Student Concurrent", phoneTwo), register("Student Concurrent", phoneTwo)]);
  expect([a.status, b.status].sort()).toEqual([201, 409]);
  studentC = await models.User.findOne({ email: "student-concurrent@example.test" }).orFail();
  const failing = jest.spyOn(delivery, "sendSms").mockRejectedValue(Object.assign(new Error(), { code: "SMS_DELIVERY_UNCERTAIN" }));
  await jobs.runOutbox({ limit: 10 });
  const job = await models.ParentNotificationOutbox.findOne({ linkId: (await models.ParentPhoneLink.findOne({ studentId: studentC.id })).id });
  expect(job.status).toBe("FAILED");
  expect(job.attempts).toBe(1);
  expect(failing).toHaveBeenCalledTimes(3);
  await jobs.runOutbox({ limit: 10 });
  expect(failing).toHaveBeenCalledTimes(3);
  await post("/auth/login", { email: studentC.email, password }).expect(200);
});

test("offline parent proves phone ownership and separately accepts one child before opening an account", async () => {
  const aLink = await models.ParentPhoneLink.findOne({ studentId: studentA.id }).orFail();
  await models.ParentPhoneLink.updateOne({ _id: aLink.id }, { $set: { invitedAt: new Date(Date.now() - 61_000) } });
  await post(`/student/parent-links/${aLink.id}/resend`, {}).set(auth(studentB)).expect(404);
  await post(`/student/parent-links/${aLink.id}/resend`, {}).set(auth(studentA)).expect(202);
  await post(`/student/parent-links/${aLink.id}/resend`, {}).set(auth(studentA)).expect(429);
  await jobs.runOutbox();
  const token = inviteToken((await messages(phone, "PARENT_LINK_INVITED")).at(-1));
  const preview = await post(`${v}/preview`, { token }).expect(200);
  expect(preview.text).not.toContain("Student First");
  expect(preview.text).not.toContain(phone);
  const challenge = (await post(`${v}/request-otp`, { token }).expect(202)).body.data;
  expect(challenge.demoCode).toBeUndefined();
  await post(`${v}/request-otp`, { token }).expect(429);
  const code = await lastCode(phone, "PARENT_LINK_CONFIRMATION");
  await post("/auth/parent/verify-otp", { phone, challengeId: challenge.challengeId, code }).expect(400);
  const verified = await post(`${v}/verify-otp`, { token, challengeId: challenge.challengeId, code }).expect(200);
  expect(verified.body.data.student).toMatchObject({ fullName: "Student First", schoolGrade: 8 });
  const proof = verified.body.data.proof;
  await post(`${v}/accept`, { token, proof, notifications: true }).expect(200);
  await post(`${v}/accept`, { token, proof, notifications: true }).expect(404);
  expect(await models.ParentContact.findOne({ phoneHash: otp.phoneHash(phone) }).lean()).toMatchObject({ accountStatus: "PHONE_VERIFIED" });
  expect(await models.FamilyLink.exists({ studentId: studentA.id })).toBeNull();
  expect(await models.ParentPhoneLink.exists({ studentId: studentB.id, status: "PENDING_VERIFICATION" })).toBeTruthy();
  await jobs.runOutbox();
  expect(await messages(phone, "PARENT_LINK_CONFIRMED")).toHaveLength(1);
});

test("website login creates a single phone-only account, activates only accepted links and grants no refund authority", async () => {
  const firstChallenge = (await post("/auth/parent/request-otp", { phone }).expect(202)).body.data;
  expect(firstChallenge.demoCode).toBeUndefined();
  const code = await lastCode(phone, "PARENT_LOGIN");
  const payload = { phone, challengeId: firstChallenge.challengeId, code };
  const requests = await Promise.all([post("/auth/parent/verify-otp", payload), post("/auth/parent/verify-otp", payload)]);
  const signIn = requests.find((response) => response.status === 200);
  expect(requests.map((response) => response.status).sort()).toEqual([200, 400]);
  expect(signIn.body.data.user.email).toBe("");
  parentA = await models.User.findById(signIn.body.data.user.userId).orFail();
  expect(parentA.email).toBeUndefined();
  expect(parentA.passwordHash).toBeUndefined();
  const web = await models.FamilyLink.findOne({ parentId: parentA.id, studentId: studentA.id }).orFail();
  expect(web.financialVerified).toBe(false);
  expect(await require("../src/services/familyLinkService").findAuthority(studentA.id)).toBeNull();
  await get(`/parent/children/${studentB.id}/learning-summary`, access(signIn)).expect(404);
  const pending = await get("/parent/link-requests", access(signIn)).expect(200);
  expect(pending.body.data).toHaveLength(1);
  await post(`/parent/link-requests/${pending.body.data[0].id}/accept`, { notifications: true }).set(access(signIn)).expect(200);
  expect(await models.FamilyLink.countDocuments({ parentId: parentA.id, status: "LINKED" })).toBe(2);
  await get(`/parent/children/${studentB.id}/learning-summary`, access(signIn)).expect(200);
  await request(app).delete(`/api/student/family/links/${web.id}`).set(auth(studentA)).expect(403);
  const secret = { proof: signIn.body.data.setupProof, password };
  await post("/auth/parent/setup-password", secret).set(access(signIn)).expect(200);
  await post("/auth/parent/setup-password", { ...secret, password: "Another-test-only-777!" }).set(access(signIn)).expect(400);
  await post("/auth/parent/login", { phone, password }).expect(200);
  await post("/auth/login", { email: legacy.email, password }).expect(200);
});

test("OTP has limited attempts, expires and can only reset passwords through the reset purpose", async () => {
  const resetChallenge = (await post("/auth/parent/forgot-password", { phone }).expect(202)).body.data;
  const code = await lastCode(phone, "PARENT_PASSWORD_RESET");
  const wrong = code === "999999" ? "999998" : "999999";
  await post("/auth/parent/verify-reset", { phone: phoneTwo, challengeId: resetChallenge.challengeId, code }).expect(400);
  await post("/auth/parent/verify-otp", { phone, challengeId: resetChallenge.challengeId, code }).expect(400);
  for (let i = 0; i < 5; i++) {
    await post("/auth/parent/verify-reset", { phone, challengeId: resetChallenge.challengeId, code: wrong }).expect(400);
  }
  await post("/auth/parent/verify-reset", { phone, challengeId: resetChallenge.challengeId, code }).expect(400);
  await models.ParentOtp.updateOne({ challengeId: resetChallenge.challengeId }, { $set: { sentAt: new Date(Date.now() - 61_000) } });
  const second = (await post("/auth/parent/forgot-password", { phone }).expect(202)).body.data;
  const fresh = await lastCode(phone, "PARENT_PASSWORD_RESET");
  await models.ParentOtp.updateOne({ challengeId: second.challengeId }, { $set: { expiresAt: new Date(0) } });
  await post("/auth/parent/verify-reset", { phone, challengeId: second.challengeId, code: fresh }).expect(400);
  await models.ParentOtp.updateOne({ challengeId: second.challengeId }, { $set: { expiresAt: new Date(Date.now() + 60_000) } });
  const proof = (await post("/auth/parent/verify-reset", { phone, challengeId: second.challengeId, code: fresh }).expect(200)).body.data.proof;
  const original = await post("/auth/parent/login", { phone, password }).expect(200);
  const updated = "A-new-parent-test-88!";
  await post("/auth/parent/reset-password", { proof, password: updated }).expect(200);
  await post("/auth/parent/reset-password", { proof, password }).expect(400);
  await post("/auth/parent/login", { phone, password }).expect(401);
  await post("/auth/refresh", { refreshToken: original.body.data.refreshToken }).expect(401);
  await post("/auth/parent/login", { phone, password: updated }).expect(200);
});

test("rejected links stay closed and production rejects the local inbox", async () => {
  const result = await register("Student Rejected", "+84987000153").expect(201);
  studentD = await models.User.findById(result.body.data.userId).orFail();
  await jobs.runOutbox();
  const number = "+84987000153";
  const token = inviteToken((await messages(number, "PARENT_LINK_INVITED")).at(-1));
  const challenge = (await post(`${v}/request-otp`, { token }).expect(202)).body.data;
  const code = await lastCode(number, "PARENT_LINK_CONFIRMATION");
  const { proof } = (await post(`${v}/verify-otp`, { token, challengeId: challenge.challengeId, code }).expect(200)).body.data;
  await post(`${v}/reject`, { token, proof }).expect(200);
  await post(`${v}/preview`, { token }).expect(404);
  const row = await models.ParentPhoneLink.findOne({ studentId: studentD.id }).orFail();
  await post(`/student/parent-links/${row.id}/resend`, {}).set(auth(studentD)).expect(429);
  const env = jest.replaceProperty(process, "env", { ...process.env, NODE_ENV: "production", PARENT_NOTIFICATION_MODE: "local" });
  try { expect(() => delivery.assertAvailable()).toThrow("PARENT_DELIVERY_UNAVAILABLE"); }
  finally { env.restore(); }
});

test("existing accounts and documents survive the explicit unique-email index migration", async () => {
  // A former unique index can be installed only while at most one user lacks email.
  await models.User.collection.updateOne({ _id: legacy._id }, { $set: { phone: "+84987000341" } });
  await models.User.collection.updateOne({ _id: studentD._id }, { $set: { phone: "0987 000 341" } });
  const before = await models.User.findById(legacy.id).lean();
  const totalBefore = await models.User.countDocuments();
  await models.User.collection.createIndex({ email: 1 }, { unique: true, name: "email_1" });
  expect(await migration.inspect()).toMatchObject({ legacyEmailIndex: true, legacyPhoneConflictGroups: 1 });
  await expect(migration.apply("another-db")).rejects.toThrow("Confirm the exact connected database");
  expect(await migration.apply(models.User.db.name)).toMatchObject({ legacyEmailIndex: false, replacementReady: true });
  await expect(models.User.create({ role: "PARENT", email: legacy.email, passwordHash: hashPassword(password) }))
    .rejects.toMatchObject({ code: 11000, keyPattern: { email: 1 } });
  expect(await models.User.countDocuments()).toBe(totalBefore);
  expect(await models.User.findById(legacy.id).lean()).toEqual(before);
});

test("a verified legacy parent can add a phone without changing the account, and suspended users cannot use OTP", async () => {
  const headers = auth(legacy);
  const newPhone = "+84987000255";
  const issued = await post("/auth/parent/phone/new/request-otp", { phone: newPhone }).set(headers).expect(202);
  const payload = { phone: newPhone, challengeId: issued.body.data.challengeId, code: await lastCode(newPhone, "PARENT_PHONE_CHANGE") };
  const confirmed = await post("/auth/parent/phone/new/verify-otp", payload).set(headers).expect(200);
  await post("/auth/parent/phone/change", { phone: newPhone, proof: confirmed.body.data.proof, password: "bad" }).set(headers).expect(401);
  await post("/auth/parent/phone/change", { phone: newPhone, proof: confirmed.body.data.proof, password }).set(headers).expect(200);
  expect((await post("/auth/login", { email: legacy.email, password }).expect(200)).body.data.user.userId).toBe(legacy.id);
  expect((await post("/auth/parent/login", { phone: newPhone, password }).expect(200)).body.data.user.userId).toBe(legacy.id);
  const challenge = (await post("/auth/parent/request-otp", { phone: newPhone }).expect(202)).body.data;
  const code = await lastCode(newPhone, "PARENT_LOGIN");
  await models.User.updateOne({ _id: legacy.id }, { $set: { status: "SUSPENDED" } });
  await post("/auth/parent/verify-otp", { phone: newPhone, challengeId: challenge.challengeId, code }).expect(403);
  await models.User.updateOne({ _id: legacy.id }, { $set: { status: "ACTIVE" } });
});

test("published, attendance and weekly events use MongoDB data, dedupe and stop after Admin suspension", async () => {
  const { teacher, category, subject, course } = await require("./helpers/financialFixtures").seedActorsAndCatalog();
  const now = new Date();
  const recently = new Date(+now - 60_000);
  const start = new Date(+now - 120_000);
  const completed = await models.Class.create({ teacherId: teacher.id, teacherName: "Giáo viên", courseId: course.id,
    courseTitle: course.title, categoryId: category.id, subjectId: subject.id, className: "Kết quả đã xuất bản",
    status: "COMPLETED", classType: "FREE", price: 0, capacity: 10, startDate: start, endDate: recently });
  const running = await models.Class.create({ teacherId: teacher.id, teacherName: "Giáo viên", courseId: course.id,
    courseTitle: course.title, categoryId: category.id, subjectId: subject.id, className: "Bài tập đang học",
    status: "IN_PROGRESS", classType: "FREE", price: 0, capacity: 10, startDate: start });
  const enrollmentFields = { teacherId: teacher.id, courseId: course.id, studentId: studentA.id, paymentSource: "FREE",
    enrolledAt: new Date(+start - 86_400_000) };
  const finalEnrollment = await models.Enrollment.create({ ...enrollmentFields, classId: completed.id, enrollmentStatus: "COMPLETED" });
  await models.Enrollment.create({ ...enrollmentFields, classId: running.id, enrollmentStatus: "CONFIRMED" });
  await models.Assignment.create({ classId: running.id, teacherId: teacher.id, courseId: course.id,
    title: "Bài chưa nộp", description: "Kiểm thử học tập", status: "PUBLISHED", dueAt: recently, publishedAt: start });
  const session = await models.Session.create({ classId: completed.id, className: completed.className, teacherId: teacher.id,
    title: "Buổi đã hoàn thành", startDatetime: start, endDatetime: recently, actualStartAt: start, actualEndAt: recently,
    attendanceFinalizedAt: recently, status: "COMPLETED", roomState: "ENDED" });
  await models.SessionAttendance.create({ sessionId: session.id, classId: completed.id, studentId: studentA.id,
    attendanceStatus: "ABSENT", evaluationStatus: "FINALIZED", finalizedAt: recently });
  const final = await models.StudentProgressReview.create({ classId: completed.id, teacherId: teacher.id, studentId: studentA.id,
    enrollmentId: finalEnrollment.id, status: "DRAFT", reviewType: "FINAL_SUMMARY", teacherComment: "nháp riêng tư" });
  const link = await models.ParentPhoneLink.findOne({ studentId: studentA.id }).orFail();
  const currentParent = await models.User.findById(parentA.id).orFail();
  const savePreferences = (inApp) => request(app).patch("/api/parent/notification-preferences").set(auth(currentParent)).send({ inApp }).expect(200);
  await savePreferences(false);
  await require("../src/services/familyLinkService").notifyLinkedParents(studentA.id, "Thông báo tùy chọn",
    "Có bài tập mới.", "ASSIGNMENT_PUBLISHED", "muted-assignment");
  expect(await models.Notification.countDocuments({ userId: parentA.id, title: "Thông báo tùy chọn" })).toBe(0);
  await savePreferences(true);
  await models.ParentPhoneLink.updateOne({ _id: link.id }, { $set: { acceptedAt: new Date(+start - 86_400_000) } });
  await jobs.collectRecent(new Date(+start - 360_000));
  await jobs.collectRecent(now);
  await jobs.runOutbox();
  expect(await messages(phone, "STUDENT_ABSENT")).toHaveLength(1);
  expect(await messages(phone, "STUDENT_ASSIGNMENT_MISSING")).toHaveLength(1);
  expect(await messages(phone, "STUDENT_CLASS_COMPLETED")).toHaveLength(0);
  await models.StudentProgressReview.updateOne({ _id: final.id }, { $set: { status: "PUBLISHED", publishedAt: recently,
    isFinalized: true, metricsSnapshot: { finalScore10: 8.3 } } });
  await require("../src/services/notificationService").notify(studentA.id, "Thông báo kiểm thử", "Điểm đã công bố", "ASSESSMENT_GRADED");
  await jobs.collectRecent(new Date(Date.now() + 1000));
  await jobs.collectRecent(new Date(Date.now() + 1000));
  await jobs.runOutbox();
  expect(await messages(phone, "STUDENT_CLASS_COMPLETED")).toHaveLength(1);
  expect(await messages(phone, "STUDENT_ASSESSMENT_PUBLISHED")).toHaveLength(1);
  const report = await messages(phone, "STUDENT_CLASS_COMPLETED");
  expect(report[0].text).not.toContain("nháp riêng tư");
  const { Schema, model } = require("mongoose");
  const fixture = model("ParentAiPublicationFixture", new Schema({
    studentId: Schema.Types.ObjectId, classId: Schema.Types.ObjectId, status: String, source: String, publishedAt: Date,
  }));
  models.FinalReportAiEvaluation = fixture;
  try {
    const evaluation = await fixture.create({ studentId: studentA.id, classId: completed.id, status: "COMPLETED", source: "PROVIDER" });
    await jobs.collectRecent(new Date(Date.now() + 1000));
    await jobs.runOutbox();
    expect(await messages(phone, "STUDENT_AI_EVALUATION_PUBLISHED")).toHaveLength(0);
    await fixture.updateOne({ _id: evaluation._id }, { $set: { publishedAt: new Date() } });
    await jobs.collectRecent(new Date(Date.now() + 1000));
    await jobs.runOutbox();
    expect(await messages(phone, "STUDENT_AI_EVALUATION_PUBLISHED")).toHaveLength(1);
  } finally {
    delete models.FinalReportAiEvaluation;
  }
  const date = new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Ho_Chi_Minh" }).format(new Date(+now + 86_400_000));
  const nextDate = new Date(`${date}T20:00:00+07:00`);
  await jobs.queueWeekly(nextDate);
  await jobs.runOutbox();
  expect((await messages(phone, "STUDENT_WEEKLY_REPORT"))[0]?.text).toContain("Student First");
  await models.ParentNotificationOutbox.create({ key: "revocation-test-delivery", linkId: link.id,
    event: "STUDENT_TEACHER_REVIEW_PUBLISHED", entity: final.id, channel: "SMS", status: "PENDING" });
  const admin = await models.User.findOne({ role: "ADMIN" }).orFail();
  await post(`/admin/parent-links/${link.id}/review`, { action: "SUSPEND", reason: "Kiểm tra tranh chấp có ghi nhận" })
    .set(auth(admin)).expect(200);
  await jobs.runOutbox();
  expect((await models.ParentNotificationOutbox.findOne({ key: "revocation-test-delivery" })).status).toBe("CANCELLED");
  const parentAfterReset = await models.User.findById(parentA.id).orFail();
  await get(`/parent/children/${studentA.id}/learning-summary`, auth(parentAfterReset)).expect(404);
  await get(`/parent/children/${studentB.id}/learning-summary`, auth(parentAfterReset)).expect(200);
  expect((await get(`/admin/parent-links/${link.id}/history`, auth(admin)).expect(200)).body.data.items[0].action).toBe("PARENT_PHONE_SUSPEND");
});

test("newly declared parent numbers can use sandbox login while their child links are pending", async () => {
  jest.replaceProperty(process, "env", { ...process.env, NODE_ENV: "development", PARENT_LOGIN_OTP_MODE: "sandbox" });
  const declarations = [
    { name: "Student Sandbox One", declaredPhone: "+84987000361", loginPhone: "098 700 0361" },
    { name: "Student Sandbox Two", declaredPhone: "0987000362", loginPhone: "+84987000362" },
  ];

  for (const { name, declaredPhone, loginPhone } of declarations) {
    const signup = await register(name, declaredPhone).expect(201);
    const studentId = signup.body.data.userId;
    const issued = await post("/auth/parent/request-otp", { phone: loginPhone }).expect(202);
    const { challengeId, demoCode } = issued.body.data;
    expect(demoCode).toMatch(/^\d{6}$/);
    const signIn = await post("/auth/parent/verify-otp", { phone: loginPhone, challengeId, code: demoCode }).expect(200);
    expect(signIn.body.data.user.role).toBe("PARENT");
    expect((await get("/parent/link-requests", access(signIn)).expect(200)).body.data).toHaveLength(1);
    await get(`/parent/children/${studentId}/learning-summary`, access(signIn)).expect(404);
  }
});

test("terminal mode delivers login OTP privately and only activates a registered parent number", async () => {
  jest.replaceProperty(process, "env", { ...process.env, NODE_ENV: "development", PARENT_LOGIN_OTP_MODE: "terminal",
    PARENT_NOTIFICATION_MODE: "off" });
  const terminal = jest.spyOn(delivery, "usesLocalTerminal").mockReturnValue(false);
  const writeTerminalCode = jest.spyOn(delivery, "sendTerminalLoginCode").mockImplementation(() => {});
  const registered = "+84987000363";
  const unknown = "+84987000364";
  await register("Student Terminal OTP", registered).expect(201);
  await post("/auth/parent/request-otp", { phone: registered }).expect(503);
  terminal.mockReturnValue(true);
  await post("/auth/parent/request-otp", { phone: registered }).set("Origin", "https://external.example").expect(403);
  expect(writeTerminalCode).not.toHaveBeenCalled();

  for (const [phone, expected] of [[registered, 200], [unknown, 404]]) {
    const issued = (await post("/auth/parent/request-otp", { phone }).expect(202)).body.data;
    const code = writeTerminalCode.mock.lastCall[1];
    expect(issued.delivery).toBe("terminal");
    expect(issued.demoCode).toBeUndefined();
    expect(code).toMatch(/^\d{6}$/);
    const payload = { phone, challengeId: issued.challengeId, code };
    await post("/auth/parent/verify-otp", payload).set("Origin", "https://external.example").expect(403);
    await post("/auth/parent/verify-otp", payload).expect(expected);
    await post("/auth/parent/verify-otp", payload).expect(400);
  }
  expect(await models.ParentContact.exists({ phoneHash: otp.phoneHash(unknown) })).toBeNull();
});

test("a student without a school grade can register, sign in, and enroll in an eligible class", async () => {
  const signup = await register("Student Without Grade", "+84987000991", {
    schoolGrade: undefined,
  }).expect(201);
  const student = await models.User.findById(signup.body.data.userId).orFail();
  expect(student.studentProfile.schoolGrade).toBeUndefined();

  const session = await post("/auth/login", {
    email: student.email,
    password,
  }).expect(200);

  const admin = await models.User.create({
    email: "fix19-class-admin@example.test",
    passwordHash: "fixture-hash",
    role: "ADMIN",
  });
  const teacher = await models.User.create({
    email: "fix19-class-teacher@example.test",
    passwordHash: "fixture-hash",
    role: "TEACHER",
    teacherProfile: { fullName: "Fix 19 Teacher" },
  });
  const category = await models.Category.create({
    name: "Fix 19 Category",
    slug: "fix-19-category",
    createdBy: admin._id,
  });
  const subject = await models.Subject.create({
    name: "Fix 19 Subject",
    slug: "fix-19-subject",
    categoryId: category._id,
    categoryName: category.name,
    createdBy: admin._id,
  });
  const course = await models.Course.create({
    title: "Fix 19 Course",
    slug: "fix-19-course",
    categoryId: category._id,
    categoryName: category.name,
    subjectId: subject._id,
    subjectName: subject.name,
    createdBy: admin._id,
  });
  const cls = await models.Class.create({
    courseId: course._id,
    courseTitle: course.title,
    teacherId: teacher._id,
    teacherName: teacher.teacherProfile.fullName,
    categoryId: category._id,
    subjectId: subject._id,
    className: "Fix 19 Open Class",
    classType: "FREE",
    price: 0,
    capacity: 10,
    enrollmentStart: new Date(Date.now() - 24 * 60 * 60 * 1000),
    enrollmentEnd: new Date(Date.now() + 24 * 60 * 60 * 1000),
    status: "OPEN",
  });

  const enrollment = await post(`/classes/${cls._id}/enrollments`, {})
    .set(access(session))
    .expect(201);
  expect(enrollment.body.data.enrollmentStatus).toBe("CONFIRMED");
  expect(enrollment.body.data.paymentSource).toBe("FREE");
});

test("students can omit parent details starting on their sixteenth birthday and link later", async () => {
  const { year, month, day } = getZonedParts(new Date());
  const birthday = new Date(Date.UTC(year - 16, month - 1, day)).toISOString().slice(0, 10);
  const justUnder = new Date(Date.UTC(year - 16, month - 1, day + 1)).toISOString().slice(0, 10);
  const youngerSignup = await register("Just Under Sixteen", phone, {
    dateOfBirth: justUnder,
    parent: undefined,
  }).expect(400);
  expect(youngerSignup.body.error).toBe("STUDENT_PARENT_CONTACT_REQUIRED");

  const signupFields = { dateOfBirth: birthday, parent: undefined };
  const outboxSize = await models.ParentNotificationOutbox.countDocuments();
  const contacts = await models.ParentContact.countDocuments();
  const signup = await register("Exactly Sixteen", phone, signupFields).expect(201);
  expect(signup.body.data.status).toBe("ACTIVE");
  expect(signup.body.data.parentInvitation).toBeUndefined();
  const studentId = signup.body.data.userId;
  const student = await models.User.findById(studentId).orFail();
  expect(student.studentProfile.dateOfBirth.toISOString().slice(0, 10)).toBe(birthday);
  expect(await models.ParentPhoneLink.exists({ studentId })).toBeNull();
  expect(await models.ParentContact.countDocuments()).toBe(contacts);
  expect(await models.ParentNotificationOutbox.countDocuments()).toBe(outboxSize);
  await get("/auth/me", access(signup)).expect(200);
  await register("Exactly Sixteen", phone, signupFields).expect(409);

  const declared = await post("/student/parent-links", parent("+84987000992"))
    .set(access(signup)).expect(201);
  expect(declared.body.data.status).toBe("PENDING_VERIFICATION");
});
