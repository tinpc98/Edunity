const request = require("supertest");
const mongoose = require("mongoose");
const app = require("../src/app");
const { AuditLog, Class, ClassScheduleConsent, Enrollment, FamilyInvite, FamilyLink, Notification, Payment, RefundCase, Scholarship, ScholarshipUsage,
  RolePermission, ScheduleRefundRequest, Session, SessionAttendance, SessionRescheduleRequest, TeacherEarning, Transaction, User } = require("../src/models");
const { connectDB, disconnectDB, clearDB, syncIndexes } = require("./helpers/db");
const { seedActorsAndCatalog, bankSnapshot, attachOriginalAccount } = require("./helpers/financialFixtures");
const { signAccessToken } = require("../src/utils/jwt");
const { runScheduleConfirmations } = require("../src/services/classScheduleConsentService");
const { initializeFamilyIndexes } = require("../src/config/familyIndexes");
const { seedGuardian, mockSms, parentName, phone, identityImage } = require("./helpers/familyVerificationFixtures");

const day = 86_400_000;
const later = (days) => new Date(Date.now() + days * day);
const account = (role, name) => User.create({ email: `${name}@family.test`, role, passwordHash: "fixture",
  ...(role === "PARENT" ? { parentProfile: { fullName: name === "Parent" ? parentName : name } } : { studentProfile: { fullName: name } }) });
const api = (user, method, path, body) => {
  const call = request(app)[method](`/api${path}`).set("Authorization", `Bearer ${signAccessToken(user)}`);
  return body ? call.send(body) : call;
};
const data = (response) => response.body.data;

const originalActivation = process.env.FAMILY_LINK_V4_ACTIVATED_AT;
beforeAll(async () => {
  // This suite also verifies the original single-use invite and scheduled cutover compatibility.
  process.env.FAMILY_LINK_V4_ACTIVATED_AT = new Date(Date.now() + 86_400_000).toISOString();
  await connectDB();
  await syncIndexes();
});
beforeEach(clearDB);
afterEach(() => jest.restoreAllMocks());
afterAll(async () => {
  if (originalActivation === undefined) delete process.env.FAMILY_LINK_V4_ACTIVATED_AT;
  else process.env.FAMILY_LINK_V4_ACTIVATED_AT = originalActivation;
  await disconnectDB();
});

test("the OTP demo cannot be enabled on the ordinary test database", () => {
  const { enableLocalOtpDemo } = require("../src/services/smsService");
  jest.replaceProperty(process, "env", { ...process.env, NODE_ENV: "development" });
  expect(enableLocalOtpDemo).toThrow("isolated demo database");
});

test("a parent with payment permission can only read a linked child's canonical scholarship balance and usage history", async () => {
  const { admin, student } = await seedActorsAndCatalog();
  const parent = await account("PARENT", "Parent");
  await link(parent, student);
  const campaignId = new mongoose.Types.ObjectId();
  const applicationId = new mongoose.Types.ObjectId();
  const scholarship = await Scholarship.create({
    campaignId,
    applicationId,
    studentId: student.id,
    allocatedAmount: 1000,
    remainingAmount: 600,
    usedAmount: 400,
    benefitScope: "CAMPAIGN_SCOPE",
    status: "ACTIVE",
  });
  await ScholarshipUsage.create({
    scholarshipId: scholarship.id,
    enrollmentId: new mongoose.Types.ObjectId(),
    classId: new mongoose.Types.ObjectId(),
    amount: 400,
    status: "CONFIRMED",
  });
  const result = data(await api(parent, "get", `/parent/children/${student.id}/scholarships`).expect(200));
  expect(result).toHaveLength(1);
  expect(result[0]).toMatchObject({ benefitScope: "CAMPAIGN_SCOPE", status: "ACTIVE" });
  expect(Number(result[0].remainingAmount)).toBe(600);
  expect(result[0].usageHistory).toEqual([expect.objectContaining({ amount: 400, status: "CONFIRMED" })]);
  const unrelated = await account("STUDENT", "UnlinkedChild");
  await api(parent, "get", `/parent/children/${unrelated.id}/scholarships`).expect(404);
  await api(admin, "get", `/parent/children/${student.id}/scholarships`).expect(403);
});

async function invite(parent) { return data(await api(parent, "post", "/parent/family/invites").expect(201)); }
async function submit(student, parent, secret, expected = 201) {
  return api(student, "post", "/student/family/requests", { ...secret, parentId: parent.id }).expect(expected);
}
async function link(parent, student, type = "code") {
  const issued = await invite(parent);
  const secret = { [type]: issued[type] };
  expect(data(await api(student, "post", "/student/family/invite/preview", secret).expect(200)).parent.id).toBe(parent.id);
  const sent = data(await submit(student, parent, secret));
  await api(parent, "post", `/parent/family/requests/${sent.id}/respond`, { decision: "LINKED" }).expect(200);
  return sent.id;
}
const parentPath = (studentId) => `/parent/children/${studentId}/refund-verification`;
const actionsPath = (studentId) => `/parent/children/${studentId}/schedule-refunds?actionable=true`;
const adminPath = (id) => `/admin/family/links/${id}/refund-verification`;
const read = async (actor, path) => data(await api(actor, "get", path).expect(200));
const photo = async (parent, side) => data(await api(parent, "post", "/uploads/private")
  .field("purpose", "FAMILY_REFUND_IDENTITY").attach("file", identityImage, { filename: side + ".png", contentType: "image/png" }).expect(201)).storageKey;
async function draft(parent, studentId, fields = {}) {
  const url = parentPath(studentId);
  const { revision } = await read(parent, url);
  return data(await api(parent, "post", url + "/evidence", { revision, fullName: parentName, relationship: "MOTHER", phone, ...fields }).expect(201));
}
const decideAuthority = (admin, linkId, body) => api(admin, "put", `/admin/family/links/${linkId}/authority`, body);
const revoke = (admin, linkId) => decideAuthority(admin, linkId, { verified: false, note: "Thu hồi để kiểm thử" });
async function grant(admin, parent, studentId, linkId) {
  const sms = mockSms();
  await seedGuardian(studentId);
  const url = parentPath(studentId);
  await draft(parent, studentId, { frontKey: await photo(parent, "front"), backKey: await photo(parent, "back") });
  await api(parent, "post", url + "/otp").expect(200).expect(({ body }) => expect(body.data.demoCode).toBeUndefined());
  const { revision } = await read(parent, url);
  await api(parent, "post", url + "/submit", { revision, code: sms.last().code }).expect(200);
  const { reviewVersion } = await read(admin, adminPath(linkId));
  await decideAuthority(admin, linkId, { verified: true, reviewVersion, identityChecked: true }).expect(200);
}

test("local OTP sandbox allows Admin to approve a submitted test dossier without granting refund authority", async () => {
  const { admin, student } = await seedActorsAndCatalog();
  const parent = await account("PARENT", "Parent");
  const linkId = await link(parent, student);
  const url = parentPath(student.id);
  const alias = "Phụ huynh Nguyễn Minh Anh";
  const fullName = "Nguyễn Thu Hà";
  const adminUsers = "/admin/users?role=PARENT";
  await User.updateOne({ _id: parent.id }, {
    $set: { "parentProfile.displayName": alias }, $unset: { "parentProfile.fullName": "" },
  });
  expect((await read(admin, adminUsers)).items).toContainEqual(expect.objectContaining({ id: parent.id, fullName: alias }));

  const env = jest.replaceProperty(process, "env", { ...process.env, NODE_ENV: "development", FAMILY_OTP_MODE: "sandbox" });
  try {
    expect((await read(parent, url)).otpSandbox).toBe(false);
    await FamilyLink.updateOne({ _id: linkId }, { $set: { otpSandboxEnabled: true } });
    expect(await read(parent, url)).toMatchObject({ otpSandbox: true, defaultName: null, declaration: { fullName: null, phone: null } });
    const drafted = await draft(parent, student.id, {
      fullName, phone: "0987654321", frontKey: await photo(parent, "front"), backKey: await photo(parent, "back"),
    });
    expect(drafted.contactIssue).toBeNull();
    await api(parent, "post", url + "/otp").set("Host", "edunity.example").expect(403);
    const otp = data(await api(parent, "post", url + "/otp").expect(200));
    expect(otp.demoCode).toMatch(/^\d{6}$/);
    expect(otp.phoneMasked).toContain("4321");
    const wrong = otp.demoCode === "000000" ? "000001" : "000000";
    await api(parent, "post", url + "/submit", { revision: (await read(parent, url)).revision, code: wrong }).expect(400);
    expect((await read(admin, adminUsers)).items).toContainEqual(expect.objectContaining({ id: parent.id, fullName: alias }));
    const unsubmitted = await read(admin, adminPath(linkId));
    expect(unsubmitted.approvalIssue).toBeTruthy();
    await decideAuthority(admin, linkId, { verified: true, reviewVersion: unsubmitted.reviewVersion, identityChecked: true }).expect(409);
    const result = data(await api(parent, "post", url + "/submit", {
      revision: (await read(parent, url)).revision, code: otp.demoCode,
    }).expect(200));
    expect(result).toMatchObject({ stage: "PENDING_REVIEW", defaultName: fullName, financialVerified: false });
    expect((await read(admin, adminUsers)).items).toContainEqual(expect.objectContaining({ id: parent.id, fullName }));
    const detail = await read(admin, adminPath(linkId));
    expect(detail).toMatchObject({ stage: "PENDING_REVIEW", sandbox: true, approvalIssue: null,
      source: { label: null }, evidence: { FRONT: true, BACK: true } });
    expect(detail.rows.every(({ result: comparison }) => comparison === "MISSING")).toBe(true);
    expect(detail.demoCode).toBeUndefined();
    const review = { decision: "APPROVE", reviewVersion: detail.reviewVersion };
    await api(admin, "put", adminPath(linkId) + "/decision", review).expect(409);
    const approve = () => api(admin, "put", adminPath(linkId) + "/decision", { ...review, identityChecked: true });
    expect(data(await approve().expect(200))).toMatchObject({ decision: "APPROVE", financialVerified: false });
    await approve().expect(200);
    expect(await AuditLog.countDocuments({ targetId: linkId, action: "FAMILY_REFUND_SANDBOX_APPROVED" })).toBe(1);
    expect(await read(admin, adminPath(linkId))).toMatchObject({ stage: "SANDBOX_APPROVED", approvalIssue: null,
      decision: { identityChecked: true } });
    expect(await read(parent, url)).toMatchObject({ stage: "SANDBOX_APPROVED", financialVerified: false });
    expect((await read(admin, "/admin/family/links")).items).toContainEqual(expect.objectContaining({
      id: linkId, verificationStage: "SANDBOX_APPROVED", financialVerified: false,
    }));
    expect(await require("../src/services/familyLinkService").findAuthority(student.id)).toBeNull();
    expect(await RefundCase.countDocuments()).toBe(0);
  } finally {
    env.restore();
  }
  expect(await read(parent, url)).toMatchObject({ stage: "REVERIFY", otpSandbox: false, financialVerified: false });
  expect(await require("../src/services/familyLinkService").findAuthority(student.id)).toBeNull();
});

async function paidClass(actors, { names = "Lớp đổi lịch", minimumEnrollment = null, paid = 240000, subsidy = 120000 } = {}) {
  const { teacher, student, course, category, subject } = actors;
  // Keep the class-opening fixture away from the Vietnam midnight boundary.
  const now = new Date().setUTCHours(2, 0, 0, 0);
  const date = (days, hours = 0) => new Date(now + days * day + 3_600_000 * hours);
  await User.updateOne({ _id: teacher.id }, { $set: { "teacherProfile.verificationStatus": "VERIFIED" } });
  const cls = await Class.create({ className: names, courseId: course.id, courseTitle: course.title, categoryId: category.id, subjectId: subject.id,
    status: "OPEN", classType: "PAID", price: paid + subsidy, capacity: 10, enrolledCount: 1, minimumEnrollment, teacherId: teacher.id,
    teacherName: "Test", enrollmentStart: date(-1), enrollmentEnd: date(2), startDate: date(3), endDate: date(8) });
  const lesson = (days) => ({ classId: cls.id, className: cls.className, teacherId: teacher.id, title: `Buổi ${days}`, startDatetime: date(days), endDatetime: date(days, 1) });
  const [first, second] = await Session.create([lesson(3), lesson(5)]);
  const enrollment = await Enrollment.create({ classId: cls.id, courseId: course.id, teacherId: teacher.id, studentId: student.id,
    enrollmentStatus: "CONFIRMED", paymentSource: subsidy ? "MIXED" : "DIRECT_PAYMENT", tuitionAmount: paid + subsidy,
    amountPaidViaPayment: paid, amountPaidViaScholarship: subsidy });
  const payment = await Payment.create({ purpose: "TUITION", channelKey: "TUITION", enrollmentId: enrollment.id, payerUserId: student.id,
    gateway: "SANDBOX", gatewayReference: `family-${enrollment.id}`, amount: paid, paymentStatus: "COMPLETED" });
  await Transaction.create({ transactionType: "ENROLLMENT_PAYMENT", relatedEnrollmentId: enrollment.id, relatedPaymentId: payment.id,
    sourceUserId: student.id, amount: paid, status: "COMPLETED" });
  return { cls, first, second, enrollment, payment };
}

async function moveSession(actors, session, days) {
  const start = later(days);
  start.setUTCHours(2, 0, 0, 0);
  const sent = data(await api(actors.teacher, "post", `/teacher/sessions/${session.id}/reschedule-requests`, {
    proposedStartDatetime: start, proposedEndDatetime: new Date(+start + 3_600_000), reason: "Lịch thay đổi để kiểm thử",
  }).expect(201));
  await api(actors.admin, "post", `/admin/reschedule-requests/${sent._id || sent.id}/review`, { decision: "APPROVED" }).expect(200);
  return SessionRescheduleRequest.findById(sent._id || sent.id);
}

const sessionDecline = (student, event, body = {}) => api(student, "post", `/student/reschedule-requests/${event.id}/respond`, { status: "CANNOT_ATTEND", ...body });

test("parent registration, single-use QR and PIN, rate limit, cancellation, rejection and family isolation", async () => {
  const registration = (role, name) => request(app).post("/api/auth/register").send({ role, email: `${name}@register-family.test`,
    password: "TestOnly4321", fullName: "Phụ huynh kiểm thử" });
  await registration("PARENT", "parent").expect(201);
  await registration("ADMIN", "admin").expect(400);
  await registration("VERIFIER", "verifier").expect(400);
  const { student, ...catalog } = await seedActorsAndCatalog();
  const [parent, outsider, second, third, limited] = await Promise.all([account("PARENT", "Parent"), account("PARENT", "Outsider"),
    account("STUDENT", "Second"), account("STUDENT", "Third"), account("STUDENT", "Limited")]);
  const issued = await invite(parent);
  const race = await Promise.all([api(student, "post", "/student/family/requests", { token: issued.token, parentId: parent.id }),
    api(second, "post", "/student/family/requests", { code: issued.code, parentId: parent.id })]);
  expect(race.map((value) => value.status).sort()).toEqual([201, 404]);
  const id = data(race.find((value) => value.status === 201)).id;
  expect(await Notification.countDocuments({ userId: parent.id, targetId: id, type: "FAMILY_LINK_REQUEST" })).toBe(1);
  await api(outsider, "post", `/parent/family/requests/${id}/respond`, { decision: "LINKED" }).expect(404);
  const winner = race[0].status === 201 ? student : second;
  await api(winner, "delete", `/student/family/links/${id}`).expect(200);
  await api(parent, "post", `/parent/family/requests/${id}/respond`, { decision: "LINKED" }).expect(409);
  const decline = data(await submit(third, parent, { code: (await invite(parent)).code }));
  await api(parent, "post", `/parent/family/requests/${decline.id}/respond`, { decision: "DECLINED" }).expect(200);
  const firstLink = await link(parent, student, "token");
  await link(parent, second);
  const firstClass = await paidClass({ ...catalog, student }, { names: "Lớp của con thứ nhất" });
  const secondClass = await paidClass({ ...catalog, student: second }, { names: "Lớp của con thứ hai" });
  expect(data(await api(parent, "get", `/parent/children/${student.id}`).expect(200)).classes.map((item) => item._id)).toEqual([firstClass.cls.id]);
  expect(data(await api(parent, "get", `/parent/children/${second.id}`).expect(200)).classes.map((item) => item._id)).toEqual([secondClass.cls.id]);
  await api(outsider, "get", `/parent/children/${student.id}`).expect(404);
  await api(student, "delete", `/student/family/links/${firstLink}`).expect(200);
  await api(parent, "get", `/parent/children/${student.id}`).expect(404);
  expect(data(await api(parent, "get", "/parent/family").expect(200)).map((item) => item.student.id)).toEqual([second.id]);
  const expiring = await invite(outsider);
  await FamilyInvite.updateMany({ parentId: outsider.id }, { $set: { expiresAt: later(-1) } });
  await api(third, "post", "/student/family/invite/preview", { token: expiring.token }).expect(404);
  await submit(third, parent, { token: issued.token }, 404);
  for (let i = 0; i < 10; i++) await api(limited, "post", "/student/family/invite/preview", { code: "00000X" }).expect(404);
  await api(limited, "post", "/student/family/invite/preview", { code: "00000X" }).expect(429);
});

test("opening-date refund waits for linkage and authority, keeps attendance access, then submits exactly one actual cash case", async () => {
  const actors = await seedActorsAndCatalog();
  const { admin, student, teacher } = actors;
  const { cls, enrollment, payment } = await paidClass(actors, { minimumEnrollment: 2 });
  await attachOriginalAccount(payment, await Transaction.findOne({ relatedPaymentId: payment.id }));
  const parent = await account("PARENT", "Parent");
  const plan = data(await api(teacher, "post", `/teacher/classes/${cls.id}/enrollment-plan`, { action: "RESCHEDULE", delayDays: 2, reason: "Thiếu sĩ số" }).expect(200)).plan;
  await api(admin, "post", `/admin/classes/${cls.id}/enrollment-plan/${plan._id}/review`, { decision: "APPROVE" }).expect(200);
  const consent = await ClassScheduleConsent.findOne({ enrollmentId: enrollment.id });
  const response = await api(student, "post", `/student/schedule-confirmations/${consent.id}/respond`, { version: 1, decision: "DECLINED" }).expect(200);
  expect(data(response).status).toBe("WAITING_LINK");
  await runScheduleConfirmations(consent.respondBy);
  expect(await Enrollment.findById(enrollment.id).lean()).toMatchObject({ enrollmentStatus: "CONFIRMED", scheduleVersion: 1 });
  expect(await RefundCase.countDocuments({ relatedEnrollmentId: enrollment.id })).toBe(0);
  await api(student, "put", `/student/refunds/${data(response).id}/beneficiary`, bankSnapshot).expect(404);
  await api(admin, "post", "/finance/admin/refunds", { sourcePaymentId: payment.id, reason: "OTHER", beneficiaryBankAccount: bankSnapshot }).expect(409);
  const linkId = await link(parent, student);
  const otherParent = await account("PARENT", "Outsider");
  await link(otherParent, student);
  const detail = `/parent/schedule-refunds/${data(response).id}`;
  expect(data(await api(parent, "get", detail).expect(200))).toMatchObject({ status: "WAITING_VERIFICATION", scope: "CLASS", paid: 240000, eligible: 240000 });
  expect(await read(parent, actionsPath(student.id))).toMatchObject({ total: 1, items: [
    { id: data(response).id, studentId: student.id, action: "START_VERIFICATION", scope: "CLASS", eligible: 240000 },
  ] });
  await draft(parent, student.id);
  expect((await read(parent, actionsPath(student.id))).items[0].action).toBe("CONTINUE_VERIFICATION");
  await api(parent, "post", `${detail}/decision`, { decision: "APPROVED" }).expect(403);
  await Class.updateOne({ _id: cls.id }, { $set: { status: "IN_PROGRESS" } });
  await grant(admin, parent, student.id, linkId);
  expect((await read(parent, actionsPath(student.id))).items[0].action).toBe("DECIDE");
  expect((await read(otherParent, actionsPath(student.id))).items).toHaveLength(0);
  expect(data(await api(parent, "get", detail).expect(200)).canDecide).toBe(true);
  const results = await Promise.all([1, 2].map(() => api(parent, "post", `${detail}/decision`, { decision: "APPROVED" }).expect(200)));
  const refundId = data(results[0]).refundId;
  expect(data(results[1]).refundId).toBe(refundId);
  expect(await RefundCase.countDocuments({ relatedEnrollmentId: enrollment.id })).toBe(1);
  expect(await Enrollment.findById(enrollment.id).lean()).toMatchObject({ enrollmentStatus: "CONFIRMED" });
  expect(data(await api(admin, "get", "/finance/admin/refunds").expect(200)).items).toEqual(expect.arrayContaining([
    expect.objectContaining({ _id: refundId, eligibleAmount: 240000, status: "NEEDS_REVIEW" }),
  ]));
  await api(student, "put", `/student/refunds/${refundId}/beneficiary`, bankSnapshot).expect(404);
  const finance = `/finance/admin/refunds/${refundId}`;
  await api(parent, "put", `/parent/refunds/${refundId}/beneficiary`, bankSnapshot).expect(404);
  expect((await read(parent, actionsPath(student.id))).items).toHaveLength(0);
  await revoke(admin, linkId).expect(200);
  await api(admin, "post", `${finance}/approve`, {}).expect(200);
  expect(await Enrollment.findById(enrollment.id).lean()).toMatchObject({ enrollmentStatus: "CANCELLED" });
  const started = await api(admin, "post", `/admin/refunds/${refundId}/transfer-action`, { action: "START" }).expect(200);
  const upload = await request(app).post("/api/uploads/private").set("Authorization", `Bearer ${signAccessToken(admin)}`)
    .field("purpose", "REFUND_PROOF").attach("file", Buffer.from("%PDF-1.4\n%%EOF\n"), { filename: "fixture.pdf", contentType: "application/pdf" }).expect(201);
  const proof = { bankReference: "FAMILY-REFUND-TEST", transferProofImage: data(upload).storageKey, transferAttemptId: data(started).transferAttemptId };
  await api(admin, "post", `${finance}/evidence`, proof).expect(200);
  await api(admin, "post", `${finance}/verify`, { bankReference: proof.bankReference }).expect(403);
  const checker = await account("ADMIN", "Checker");
  await api(checker, "post", `${finance}/verify`, { bankReference: proof.bankReference }).expect(200);
  expect(await RefundCase.findById(refundId).lean()).toMatchObject({ status: "COMPLETED" });
  expect(await Transaction.countDocuments({ relatedPaymentId: payment.id, transactionType: "REFUND", status: "COMPLETED" })).toBe(1);
});

test("child schedule selects the nearest three eligible lessons across classes and scopes the full schedule", async () => {
  const { student, teacher, course, category, subject } = await seedActorsAndCatalog();
  const [parent, second, outsider] = await Promise.all([
    account("PARENT", "Parent"), account("STUDENT", "SecondChild"), account("PARENT", "Outsider"),
  ]);
  await link(parent, student);
  await link(parent, second);
  const classFor = async (enrolled, className, { scheduleVersion = 0, complete = false } = {}) => {
    const cls = await Class.create({ className, courseTitle: className, courseId: course.id, categoryId: category.id,
      subjectId: subject.id, teacherId: teacher.id, teacherName: "Fixture", classType: "FREE",
      status: complete ? "COMPLETED" : "OPEN", capacity: 10 });
    const enrollment = await Enrollment.create({ studentId: enrolled.id, classId: cls.id, teacherId: teacher.id, courseId: course.id,
      paymentSource: "FREE", enrollmentStatus: complete ? "COMPLETED" : "CONFIRMED", scheduleVersion });
    return { cls, enrollment };
  };
  const math = await classFor(student, "Toán 6", { scheduleVersion: 2 });
  const literature = await classFor(student, "Ngữ văn 6");
  const graduated = await classFor(student, "Lịch sử 6", { complete: true });
  const geography = await classFor(second, "Địa lý 6");
  const testStart = Date.now();
  const lesson = (cls, hours, options = {}) => Session.create({
    classId: cls.id, className: cls.className, teacherId: teacher.id, title: "Buổi học",
    startDatetime: new Date(testStart + hours * 3_600_000), endDatetime: new Date(testStart + (hours + 1) * 3_600_000),
    ...options,
  });
  const first = await lesson(math.cls, 3, { sessionNumber: 3, scheduleVersion: 2 });
  const sameSlot = await lesson(math.cls, 3, { sessionNumber: 3, scheduleVersion: 2 });
  const secondSlot = await lesson(literature.cls, 6);
  const displaced = await lesson(math.cls, 1, { sessionNumber: 4, scheduleVersion: 2, lifecycleState: "RESCHEDULED" });
  const third = await lesson(math.cls, 32, { scheduleSource: "MAKEUP", scheduleVersion: 2,
    rescheduleMetadata: { rescheduledFromSessionId: displaced.id } });
  await Session.updateOne({ _id: displaced.id }, { $set: { "rescheduleMetadata.rescheduledToSessionId": third.id } });
  const fourth = await lesson(literature.cls, 56, { sessionNumber: 8 });
  const childTwo = await lesson(geography.cls, 2, { sessionNumber: 5 });
  const onLeave = await lesson(math.cls, 1, { scheduleVersion: 2, scheduleSource: "MAKEUP" });
  await ScheduleRefundRequest.create({ scope: "SESSION", eventId: onLeave.id, studentId: student.id, enrollmentId: math.enrollment.id,
    classId: math.cls.id, scheduleVersion: 2, effectiveSessionId: onLeave.id, status: "APPROVED" });
  await Promise.all([
    lesson(math.cls, 1, { scheduleVersion: 1 }),
    lesson(math.cls, 1, { scheduleVersion: 2, status: "CANCELLED" }),
    lesson(math.cls, 1, { scheduleVersion: 2, lifecycleState: "AUTO_COMPLETED" }),
    lesson(math.cls, -1, { scheduleVersion: 2 }),
    lesson(graduated.cls, 2),
  ]);
  const child = (id) => `/parent/children/${id}`;
  const preview = await read(parent, child(student.id));
  expect(preview.classes).toEqual(expect.arrayContaining([expect.objectContaining({ className: "Lịch sử 6", enrollmentStatus: "COMPLETED" })]));
  expect(preview.sessions.map((row) => row._id)).toEqual([first.id, secondSlot.id, third.id]);
  expect(preview.sessions[0]).toMatchObject({ className: "Toán 6", sessionNumber: 3 });
  expect(preview.sessions[1]).toMatchObject({ className: "Ngữ văn 6", sessionNumber: null });
  const full = await read(parent, child(student.id) + "/schedule?pageSize=10");
  expect(full.student.id).toBe(student.id);
  expect(full.items.map((row) => row._id)).toEqual([first.id, secondSlot.id, third.id, fourth.id]);
  expect(full.items.some((row) => row._id === sameSlot.id)).toBe(false);
  const pageTwo = await read(parent, child(student.id) + "/schedule?pageSize=2&page=2");
  expect(pageTwo.items.map((row) => row._id)).toEqual([third.id, fourth.id]);
  expect((await read(parent, child(second.id))).sessions.map((row) => row._id)).toEqual([childTwo.id]);
  expect((await read(parent, actionsPath(second.id))).items).toEqual([]);
  await api(outsider, "get", child(student.id) + "/schedule").expect(404);
  await api(outsider, "get", actionsPath(student.id)).expect(404);
});

test("parents see their linked child's finalized attendance and can exchange messages with authorized contacts", async () => {
  const { student, teacher, admin, course, category, subject } = await seedActorsAndCatalog();
  const [parent, otherParent, otherStudent, otherTeacher] = await Promise.all([
    account("PARENT", "Parent"), account("PARENT", "OtherParent"), account("STUDENT", "OtherStudent"), account("TEACHER", "OtherTeacher"),
  ]);
  const linkId = await link(parent, student);
  const cls = await Class.create({ className: "Ôn tập Toán", courseTitle: "Toán", courseId: course.id, categoryId: category.id,
    subjectId: subject.id, teacherId: teacher.id, teacherName: "Fixture", classType: "FREE", status: "IN_PROGRESS", capacity: 10 });
  await Enrollment.create([student, otherStudent].map((item) => ({ studentId: item.id, classId: cls.id, teacherId: teacher.id,
    courseId: course.id, paymentSource: "FREE", enrollmentStatus: "CONFIRMED", enrolledAt: later(-6) })));
  const [completed, provisional] = await Session.create([0, 1].map((offset) => ({
    classId: cls.id, className: cls.className, teacherId: teacher.id, title: `Buổi ${offset + 1}`, sessionNumber: offset + 1,
    startDatetime: later(-4 + offset), endDatetime: later(-3.9 + offset), status: "COMPLETED",
  })));
  await SessionAttendance.create([
    { sessionId: completed.id, classId: cls.id, studentId: student.id, attendanceStatus: "LATE", finalizedAt: later(-3) },
    { sessionId: provisional.id, classId: cls.id, studentId: student.id, attendanceStatus: "ABSENT" },
    { sessionId: completed.id, classId: cls.id, studentId: otherStudent.id, attendanceStatus: "ABSENT", finalizedAt: later(-3) },
  ]);
  const progress = `/parent/children/${student.id}/progress`;
  expect(await read(parent, progress)).toMatchObject({ student: { id: student.id }, classes: [
    { _id: cls.id, completed: 2, upcoming: 0, attendance: { PRESENT: 0, LATE: 1, ABSENT: 0, EXCUSED: 0, NOT_EVALUATED: 1 } },
  ] });
  await api(otherParent, "get", progress).expect(404);
  const contacts = await read(parent, "/parent/message-contacts");
  expect(contacts.teachers).toEqual([expect.objectContaining({ participantId: teacher.id, studentId: student.id, classId: cls.id })]);
  expect(contacts.admin.participantId).toBe(admin.id);

  const open = { participantId: teacher.id, classId: cls.id, studentId: student.id };
  await api(parent, "post", "/conversations", { ...open, studentId: otherStudent.id }).expect(403);
  await api(parent, "post", "/conversations", { ...open, participantId: otherTeacher.id }).expect(403);
  await api(otherParent, "post", "/conversations", open).expect(403);
  const [first, repeated] = await Promise.all([0, 1].map(() => api(parent, "post", "/conversations", open).expect(200)));
  expect(data(first).id).toBe(data(repeated).id);
  const teacherThread = `/conversations/${data(first).id}`;
  const support = data(await api(parent, "post", "/conversations", { participantId: admin.id }).expect(200));
  const adminThread = `/conversations/${support.id}`;
  for (const [contact, thread] of [[teacher, teacherThread], [admin, adminThread]]) {
    await api(parent, "post", thread + "/messages", { content: "Xin trao đổi" }).expect(201);
    await api(contact, "post", thread + "/messages", { content: "Edunity đã nhận" }).expect(201);
    expect((await read(parent, thread + "/messages")).items.map((item) => item.content)).toEqual(["Xin trao đổi", "Edunity đã nhận"]);
    await api(otherParent, "get", thread + "/messages").expect(404);
    expect(await Notification.exists({ userId: parent.id, type: "NEW_MESSAGE", targetId: thread.split("/").at(-1) })).toBeTruthy();
  }
  await api(parent, "delete", `/parent/family/links/${linkId}`).expect(200);
  await api(parent, "post", teacherThread + "/messages", { content: "Liên kết đã gỡ" }).expect(403);
  await api(teacher, "post", teacherThread + "/messages", { content: "Liên kết đã gỡ" }).expect(403);
  await api(admin, "put", "/admin/permissions", { version: 0, overrides: { "parent.messaging": false } }).expect(200);
  await api(parent, "get", adminThread + "/messages").expect(403);
});

test("the task list keeps every pending request and changes its action when Admin asks for a supplement", async () => {
  const actors = await seedActorsAndCatalog();
  const { admin, student } = actors;
  const { first, second } = await paidClass(actors);
  const parent = await account("PARENT", "Parent");
  const linkId = await link(parent, student);
  await link(await account("PARENT", "OtherParent"), student);
  const events = [await moveSession(actors, first, 4), await moveSession(actors, second, 6)];
  const requestIds = [];
  for (const event of events) {
    const { refundRequest } = data(await sessionDecline(student, event).expect(200));
    requestIds.push(refundRequest.id);
  }
  const firstPage = await read(parent, actionsPath(student.id) + "&pageSize=1");
  const secondPage = await read(parent, actionsPath(student.id) + "&pageSize=1&page=2");
  expect(firstPage.total).toBe(2);
  expect([...firstPage.items, ...secondPage.items].map((item) => item.id)).toEqual([...requestIds].reverse());
  const sms = mockSms();
  const url = parentPath(student.id);
  await seedGuardian(student.id);
  await draft(parent, student.id, { frontKey: await photo(parent, "front"), backKey: await photo(parent, "back") });
  await api(parent, "post", url + "/otp").expect(200);
  const { revision } = await read(parent, url);
  await api(parent, "post", url + "/submit", { revision, code: sms.last().code }).expect(200);
  expect((await read(parent, actionsPath(student.id))).items).toEqual([]);
  const detail = adminPath(linkId);
  const { reviewVersion } = await read(admin, detail);
  await api(admin, "put", detail + "/decision", {
    decision: "NEEDS_SUPPLEMENT", reviewVersion, note: "Bổ sung ảnh mặt trước rõ hơn.",
  }).expect(200);
  const { items } = await read(parent, actionsPath(student.id));
  expect(items.map((item) => item.action)).toEqual(["SUPPLEMENT_VERIFICATION", "SUPPLEMENT_VERIFICATION"]);
});

test("a revised opening date reopens the same moved session for a fresh decision without reusing the stale request", async () => {
  const actors = await seedActorsAndCatalog();
  const { student, teacher, admin } = actors;
  const { cls, second, enrollment } = await paidClass(actors, { minimumEnrollment: 2 });
  const parent = await account("PARENT", "Parent");
  await grant(admin, parent, student.id, await link(parent, student));
  const event = await moveSession(actors, second, 6);
  const old = data(await sessionDecline(student, event).expect(200)).refundRequest;
  const plan = data(await api(teacher, "post", `/teacher/classes/${cls.id}/enrollment-plan`, { action: "RESCHEDULE", delayDays: 2, reason: "Dời khai giảng" }).expect(200)).plan;
  await api(admin, "post", `/admin/classes/${cls.id}/enrollment-plan/${plan._id}/review`, { decision: "APPROVE" }).expect(200);
  await api(parent, "post", `/parent/schedule-refunds/${old.id}/decision`, { decision: "APPROVED" }).expect(409);
  const [change] = data(await api(student, "get", "/student/reschedule-requests").expect(200));
  expect(change.id).toBe(event.id);
  const current = data(await sessionDecline(student, event, { newStart: change.newStart }).expect(200)).refundRequest;
  expect(current.id).not.toBe(old.id);
  await api(parent, "post", `/parent/schedule-refunds/${current.id}/decision`, { decision: "APPROVED" }).expect(200);
  expect(await RefundCase.countDocuments({ relatedEnrollmentId: enrollment.id })).toBe(1);
});

test("a session refund preserves the rest of the enrollment; stale and revoked decisions are blocked", async () => {
  const actors = await seedActorsAndCatalog();
  const { student, admin, teacher } = actors;
  const { cls, enrollment, first, second, payment } = await paidClass(actors);
  await attachOriginalAccount(payment, await Transaction.findOne({ relatedPaymentId: payment.id }));
  const earning = await TeacherEarning.create({ classId: cls.id, teacherId: teacher.id, enrollmentId: enrollment.id,
    grossAmount: 360000, commissionRate: 0.1, commissionAmount: 36000, netAmount: 324000 });
  const parent = await account("PARENT", "Parent");
  const linkId = await link(parent, student);
  await link(await account("PARENT", "OtherParent"), student);
  await grant(admin, parent, student.id, linkId);
  const event = await moveSession(actors, first, 4);
  expect(data(await api(student, "get", "/student/reschedule-requests").expect(200))).toHaveLength(1);
  const { refundRequest } = data(await sessionDecline(student, event).expect(200));
  expect(refundRequest.status).toBe("WAITING_PARENT");
  const action = (id, decision) => api(parent, "post", `/parent/schedule-refunds/${id}/decision`, { decision });
  await revoke(admin, linkId).expect(200);
  await action(refundRequest.id, "APPROVED").expect(403);
  await FamilyLink.updateOne({ _id: linkId }, { $unset: { "refundVerification.otp.lastSentAt": "" } });
  await grant(admin, parent, student.id, linkId);
  const next = await moveSession(actors, await Session.findById(event.makeupSessionId), 6);
  await action(refundRequest.id, "APPROVED").expect(409);
  expect(data(await api(parent, "get", `/parent/schedule-refunds/${refundRequest.id}`).expect(200)).status).toBe("STALE");
  const nextRequest = data(await sessionDecline(student, next).expect(200)).refundRequest;
  await action(nextRequest.id, "DECLINED").expect(200);
  await action(nextRequest.id, "APPROVED").expect(409);
  expect(await Notification.countDocuments({ userId: student.id, targetId: nextRequest.id, type: "FAMILY_REFUND_RESPONSE" })).toBe(1);
  const finalEvent = await moveSession(actors, second, 7);
  const finalRequest = data(await sessionDecline(student, finalEvent).expect(200)).refundRequest;
  const approved = data(await action(finalRequest.id, "APPROVED").expect(200));
  const refund = await RefundCase.findById(approved.refundId);
  expect(refund.eligibleAmount.toString()).toBe("120000");
  expect(refund.scheduleScope).toBe("SESSION");
  expect(await RefundCase.countDocuments()).toBe(1);
  expect((await Enrollment.findById(enrollment.id)).enrollmentStatus).toBe("CONFIRMED");
  const makeup = await Session.findById(finalEvent.makeupSessionId);
  const scheduleRefunds = require("../src/services/scheduleRefundService");
  expect(await scheduleRefunds.hasApprovedLeave(makeup, student.id)).toBe(false);
  await api(admin, "post", `/admin/refunds/${approved.refundId}/approve`, {}).expect(200);
  expect(await scheduleRefunds.hasApprovedLeave(makeup, student.id)).toBe(true);
  await api(student, "post", `/sessions/${finalEvent.makeupSessionId}/join`, {}).expect(403);
  await require("../src/services/sessionPresenceService").finalizeSessionAttendance(finalEvent.makeupSessionId);
  expect(await SessionAttendance.findOne({ sessionId: finalEvent.makeupSessionId, studentId: student.id }).lean()).toMatchObject({ attendanceStatus: "EXCUSED" });
  expect((await TeacherEarning.findById(earning.id)).grossAmount.toString()).toBe("240000");
});

test("parent declaration uses the accepted source per child, compares complete phone values and never overwrites it", async () => {
  const { admin, student } = await seedActorsAndCatalog();
  const parent = await account("PARENT", "Parent");
  const connectId = await link(parent, student);
  const url = parentPath(student.id);
  const detail = adminPath(connectId);
  const sms = mockSms();
  await seedGuardian(student.id, {}, { accepted: false });
  expect((await read(admin, detail)).stage).toBe("NOT_SUBMITTED");
  const declared = await draft(parent, student.id);
  expect(declared.contactIssue.code).toBe("FAMILY_VERIFIED_CONTACT_REQUIRED");
  await api(parent, "post", url + "/otp").expect(409);
  await api(parent, "post", url + "/submit", { revision: declared.revision, requestContactReview: true }).expect(200);
  const missing = await read(admin, detail);
  expect(missing.stage).toBe("CONTACT_REVIEW");
  expect(missing.rows.every((row) => row.result === "MISSING")).toBe(true);
  await decideAuthority(admin, connectId, { verified: true, reviewVersion: missing.reviewVersion, identityChecked: true }).expect(409);
  const { revision: source } = await seedGuardian(student.id);
  const mismatch = await draft(parent, student.id, { phone: "0988845678" });
  expect(mismatch.contactIssue.code).toBe("FAMILY_PHONE_MISMATCH");
  await api(parent, "post", url + "/otp").expect(409);
  await api(parent, "post", url + "/submit", { revision: mismatch.revision, requestContactReview: true }).expect(200);
  const comparison = await read(admin, detail);
  expect(comparison.rows.find((row) => row.field === "PHONE")).toEqual({
    field: "PHONE", declared: "•••• •••• 5678", verified: "•••• •••• 5678", result: "MISMATCH",
  });
  expect(JSON.stringify(comparison)).not.toContain("0988845678");
  expect(JSON.stringify(comparison)).not.toContain(phone);
  expect((await require("../src/models").VerificationReportRevision.findById(source.id)).verifiedGuardian.phone).toBe(phone);
  expect(sms.send).not.toHaveBeenCalled();
  await api(admin, "put", detail + "/decision", {
    decision: "REJECT", reviewVersion: comparison.reviewVersion, note: "Liên hệ đã khai chưa khớp hồ sơ.",
  }).expect(200);
  expect(await read(parent, url)).toMatchObject({ stage: "REJECTED", decisionNote: "Liên hệ đã khai chưa khớp hồ sơ." });
});

test("OTP expiry, supplement, private sides, stale decisions and duplicate approval are scoped to the linked child", async () => {
  const actors = await seedActorsAndCatalog();
  const { admin, student } = actors;
  const [parent, outsider, second] = await Promise.all([
    account("PARENT", "Parent"), account("PARENT", "Outsider"), account("STUDENT", "ChildTwo"),
  ]);
  const broken = "Ph? huynh c?a Nguyễn Minh Anh";
  await User.collection.updateOne({ _id: parent._id }, { $set: { "parentProfile.fullName": broken } });
  await User.updateOne({ _id: student.id }, { $set: { "studentProfile.fullName": "Nguyễn Minh Anh" } });
  const linkId = await link(parent, student);
  const secondLink = await link(parent, second);
  await link(await account("PARENT", "OtherParent"), second);
  const detail = adminPath(linkId);
  const url = parentPath(student.id);
  expect((await read(parent, url)).defaultName).toBeNull();
  expect((await read(admin, detail)).parent.fullName).toBeNull();
  expect((await read(admin, "/admin/family/links")).items.find((item) => item.id === linkId).parent.fullName).toBe("Chưa cập nhật họ tên");
  expect((await User.collection.findOne({ _id: parent._id })).parentProfile.fullName).toBe(broken);
  await api(outsider, "get", url).expect(404);
  await api(outsider, "get", url + "/evidence/FRONT").expect(404);
  await api(outsider, "get", detail).expect(403);
  const { report } = await seedGuardian(student.id);
  await seedGuardian(second.id);
  const frontKey = await photo(parent, "front");
  const backKey = await photo(parent, "back");
  await draft(parent, student.id, { frontKey, phone: "+84 912 345 678" });
  await api(parent, "post", "/files/signed-url", { storageKey: frontKey }).expect(404);
  await api(admin, "post", "/files/signed-url", { storageKey: frontKey }).expect(404);
  const legacyUrl = new URL(require("../src/services/storageService").createSignedUrl(frontKey).url);
  await request(app).get(legacyUrl.pathname + legacyUrl.search).expect(403);
  await api(parent, "get", url + "/evidence/FRONT").expect("Cache-Control", /no-store/).expect(200);
  const { AppError } = require("../src/utils/errors");
  const testEnv = { ...process.env };
  for (const key of ["TWILIO_ACCOUNT_SID", "TWILIO_AUTH_TOKEN", "TWILIO_FROM_NUMBER"]) delete testEnv[key];
  const env = jest.replaceProperty(process, "env", testEnv);
  try {
    await api(parent, "post", url + "/otp").expect(503).expect(({ body }) => expect(body.error).toBe("SMS_CONFIGURATION_MISSING"));
    expect((await read(parent, url)).otp.requested).toBe(false);
  } finally {
    env.restore();
  }
  const sms = mockSms();
  sms.send.mockRejectedValueOnce(new AppError("SMS test delivery failed", "SMS_DELIVERY_FAILED", 502));
  await api(parent, "post", url + "/otp").expect(502);
  expect((await read(parent, url)).otp.requested).toBe(false);
  await FamilyLink.updateOne({ _id: linkId }, { $unset: { "refundVerification.otp.lastSentAt": "" } });
  await api(parent, "post", url + "/otp").expect(200);
  expect(sms.last().destination).toBe("+84912345678");
  await api(parent, "post", url + "/otp").expect(429);
  const submit = (revision, code) => api(parent, "post", url + "/submit", { revision, code });
  await submit((await read(parent, url)).revision, sms.last().code).expect(400);
  await draft(parent, student.id, { backKey });
  const wrongCode = sms.last().code === "000000" ? "000001" : "000000";
  await submit((await read(parent, url)).revision, wrongCode).expect(400).expect(({ body }) => expect(body.error).toBe("OTP_INVALID"));
  await FamilyLink.updateOne({ _id: linkId }, { $set: { "refundVerification.otp.expiresAt": new Date(0) } });
  await submit((await read(parent, url)).revision, sms.last().code).expect(409).expect(({ body }) => expect(body.error).toBe("OTP_EXPIRED"));
  await FamilyLink.updateOne({ _id: linkId }, { $unset: { "refundVerification.otp.lastSentAt": "" } });
  await api(parent, "post", url + "/otp").expect(200);
  const snapshot = await read(parent, url);
  const submits = await Promise.all([submit(snapshot.revision, sms.last().code), submit(snapshot.revision, sms.last().code)]);
  expect(submits.map(({ status }) => status)).toEqual([200, 200]);
  const first = await read(admin, detail);
  expect(first.stage).toBe("PENDING_REVIEW");
  expect(first.rows.map(({ result }) => result)).toEqual(["MATCH", "MATCH", "MATCH"]);
  await api(admin, "put", "/admin/permissions", { version: 0, overrides: { "admin.family": false } }).expect(200);
  await api(admin, "get", detail + "/evidence/FRONT?version=" + first.reviewVersion).expect(403);
  await decideAuthority(admin, linkId, { verified: true, reviewVersion: first.reviewVersion, identityChecked: true }).expect(403);
  await api(admin, "put", "/admin/permissions", { version: 1, overrides: {} }).expect(200);
  await api(admin, "get", detail + "/evidence/FRONT?version=" + first.reviewVersion).expect(200);
  await api(outsider, "get", detail + "/evidence/BACK?version=" + first.reviewVersion).expect(403);
  await api(admin, "put", detail + "/decision", { decision: "APPROVE", reviewVersion: first.reviewVersion }).expect(409);
  await api(admin, "put", detail + "/decision", { decision: "NEEDS_SUPPLEMENT", reviewVersion: first.reviewVersion, note: "Vui lòng gửi lại ảnh mặt sau." }).expect(200);
  expect(await read(parent, url)).toMatchObject({ stage: "NEEDS_SUPPLEMENT", decisionNote: "Vui lòng gửi lại ảnh mặt sau." });
  const replacement = await photo(parent, "replacement");
  await draft(parent, student.id, { backKey: replacement });
  await FamilyLink.updateOne({ _id: linkId }, { $unset: { "refundVerification.otp.lastSentAt": "" } });
  await api(parent, "post", url + "/otp").expect(200);
  await submit((await read(parent, url)).revision, sms.last().code).expect(200);
  await api(admin, "get", detail + "/evidence/BACK?version=" + first.reviewVersion).expect(409);
  await decideAuthority(admin, linkId, { verified: true, reviewVersion: first.reviewVersion, identityChecked: true }).expect(409);
  const current = await read(admin, detail);
  const decision = { verified: true, reviewVersion: current.reviewVersion, identityChecked: true };
  const grants = await Promise.all([decideAuthority(admin, linkId, decision), decideAuthority(admin, linkId, decision)]);
  expect(grants.map(({ status }) => status)).toEqual([200, 200]);
  expect(await AuditLog.countDocuments({ targetId: linkId, action: "FAMILY_REFUND_APPROVED" })).toBe(1);
  expect(await RefundCase.countDocuments()).toBe(0);
  expect(await read(parent, url)).toMatchObject({ stage: "APPROVED", financialVerified: true, declaration: { fullName: parentName } });
  expect(await read(parent, parentPath(second.id))).toMatchObject({ stage: "NOT_SUBMITTED", financialVerified: false });
  expect(await read(admin, adminPath(secondLink))).toMatchObject({ stage: "NOT_SUBMITTED" });
  const secondClass = await paidClass({ ...actors, student: second });
  const moved = await moveSession(actors, secondClass.first, 4);
  const refundRequest = data(await sessionDecline(second, moved).expect(200)).refundRequest;
  for (const decision of ["APPROVED", "DECLINED"]) {
    await api(parent, "post", `/parent/schedule-refunds/${refundRequest.id}/decision`, { decision }).expect(403);
  }
  await require("../src/models").VerificationReport.updateOne({ _id: report.id }, { $set: { handoverStatus: "ADMIN_REVISION_REQUIRED" } });
  expect(await read(parent, url)).toMatchObject({ stage: "REVERIFY", financialVerified: false, otp: { verifiedAt: null } });
});

test("matrix overrides apply to in-use tokens and every refund alias; default restoration is versioned and audited", async () => {
  const { admin, student, teacher } = await seedActorsAndCatalog();
  const admin2 = await account("ADMIN", "AdminB");
  const matrix = data(await api(admin, "get", "/admin/permissions").expect(200));
  expect(matrix.roles).toHaveLength(6);
  await api(student, "put", "/admin/permissions", { version: 0, overrides: {} }).expect(403);
  await api(admin, "put", "/admin/permissions", { version: 0, overrides: { "admin.permissions": false } }).expect(400);
  const saves = await Promise.all([admin, admin2].map((actor) => api(actor, "put", "/admin/permissions", { version: 0, overrides: { "admin.refund": false } })));
  expect(saves.map((value) => value.status).sort()).toEqual([200, 409]);
  const override = await RolePermission.findById("system").lean();
  expect(override.version).toBe(1);
  for (const endpoint of ["/admin/refunds", "/admin/finance/refunds", "/finance/admin/refunds", "/admin/schedule-refunds"]) {
    await api(admin, "get", endpoint).expect(403);
  }
  expect(data(await api(admin, "get", "/me/permissions").expect(200)).permissions).not.toContain("admin.refund");
  await api(admin, "put", "/admin/permissions", { version: 1, overrides: {} }).expect(200);
  await api(admin, "get", "/finance/admin/refunds").expect(200);
  expect(await AuditLog.countDocuments({ action: "ROLE_PERMISSION_CHANGED", "afterState.action": "admin.refund" })).toBe(2);
  const [sponsor, verifier, parent] = await Promise.all([account("SPONSOR", "Sponsor"), account("VERIFIER", "Verifier"), account("PARENT", "Parent")]);
  await api(admin, "put", "/admin/permissions", { version: 2, overrides: { "sponsor.contributions": false, "verifier.dossiers": false,
    "teacher.schedule": false, "parent.invite": false, "student.schedule": false } }).expect(200);
  await api(sponsor, "get", "/sponsor/contributions").expect(403);
  await api(verifier, "get", "/verifier/assignments").expect(403);
  await api(verifier, "get", "/verifier/scholarship-applications").expect(403);
  await api(verifier, "post", "/files/signed-url", { storageKey: `private/${student.id}/SCHOLARSHIP_PROOF/00000000-0000-0000-0000-000000000000.pdf` }).expect(403);
  await api(teacher, "post", `/teacher/sessions/${student.id}/incident-reports`, { requestedAction: "RESCHEDULE_SESSION" }).expect(403);
  await api(teacher, "post", `/teacher/sessions/${student.id}/reschedule-requests`, {}).expect(403);
  await api(parent, "post", "/parent/family/invites").expect(403);
  await api(student, "get", "/student/reschedule-requests").expect(403);
  await api(student, "get", "/student/schedule-confirmations").expect(403);
  await api(admin, "put", "/admin/permissions", { version: 3, overrides: {} }).expect(200);
  await api(sponsor, "get", "/sponsor/contributions").expect(200);
  await api(parent, "post", "/parent/family/invites").expect(201);
  expect(await FamilyLink.countDocuments()).toBe(0);
  expect(await ScheduleRefundRequest.countDocuments()).toBe(0);
});

test("initializes over legacy invite and refund indexes while retaining existing requests and used PIN history", async () => {
  const { student } = await seedActorsAndCatalog();
  const parent = await account("PARENT", "Parent");
  const invites = FamilyInvite.collection;
  const requests = ScheduleRefundRequest.collection;
  const legacyEventIndex = { enrollmentId: 1, scope: 1, eventId: 1 };
  await invites.createIndex({ codeDigest: 1 }, { unique: true, partialFilterExpression: { consumed: false } });
  await requests.createIndex(legacyEventIndex, { unique: true });
  const expiresAt = new Date(Date.now() + 600_000);
  await invites.insertMany([1, 2].map((number) => ({ parentId: parent._id, expiresAt, codeDigest: "legacy-reused-pin",
    tokenDigest: `legacy-token-${number}`, consumed: true })));
  const event = { enrollmentId: student._id, scope: "SESSION", eventId: parent._id };
  await requests.insertOne({ ...event, scheduleVersion: 0 });

  await Promise.all([initializeFamilyIndexes(), initializeFamilyIndexes()]);
  expect(await invites.countDocuments({ codeDigest: "legacy-reused-pin" })).toBe(2);
  expect(await invites.indexes()).toEqual(expect.arrayContaining([
    expect.objectContaining({ name: "codeDigest_1", partialFilterExpression: { consumed: false } }),
    expect.objectContaining({ name: "family_invite_reserved_code", unique: true }),
  ]));
  const reserved = { parentId: parent._id, expiresAt, codeDigest: "reserved-pin", codeReservedUntilExpiry: true };
  await invites.insertOne({ ...reserved, tokenDigest: "reserved-old-token", consumed: true });
  await expect(invites.insertOne({ ...reserved, tokenDigest: "reserved-new-token", consumed: false })).rejects.toMatchObject({ code: 11000 });
  await requests.insertOne({ ...event, scheduleVersion: 1 });
  await expect(requests.insertOne({ ...event, scheduleVersion: 1 })).rejects.toMatchObject({ code: 11000 });
  expect(await requests.countDocuments(event)).toBe(2);
});
