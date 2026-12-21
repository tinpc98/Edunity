const request = require("supertest");
const app = require("../src/app");
const { BankProofRegistry, BankTransferEvent, Class, Enrollment, FamilyLink, Notification, Payment, RefundCase, Transaction, User } = require("../src/models");
const { connectDB, disconnectDB, clearDB, syncIndexes } = require("./helpers/db");
const { seedActorsAndCatalog } = require("./helpers/financialFixtures");
const { signAccessToken } = require("../src/utils/jwt");
const { expireEnrollmentTransaction } = require("../src/jobs/expireEnrollmentsJob");
const payos = require("../src/services/payosService");
const tuitionRefund = require("../src/services/studentTuitionRefundService");
const { checkoutMode } = require("../src/services/tuitionEnrollmentPolicy");

const data = (response) => response.body.data;
const http = (actor, method, path, body) => {
  const call = request(app)[method](`/api${path}`).set("Authorization", `Bearer ${signAccessToken(actor)}`);
  return body ? call.send(body) : call;
};
const receivingAccount = "VQR000111222";
const originalAccount = "002200006789";
const substitutedAccount = { bankName: "ACB", accountNumber: "000000001234", accountHolderName: "PHU HUYNH" };

beforeAll(async () => { await connectDB(); await syncIndexes(); });
beforeEach(async () => {
  await clearDB();
  jest.replaceProperty(process, "env", { ...process.env, ENABLE_PAYMENT_SANDBOX: "true", REAL_LOCAL_RUNTIME: "false",
    PAYOS_ENABLED: "false", PAYOS_TUITION_ENABLED: "false", PAYOS_WEBHOOK_VERIFY_ONLY: "false",
    PAYOS_TUITION_CLIENT_ID: "refund-fixture-client", PAYOS_TUITION_API_KEY: "refund-fixture-api",
    PAYOS_TUITION_CHECKSUM_KEY: "refund-fixture-signing-key", PAYOS_TUITION_EXPECTED_ACCOUNT_NUMBER: receivingAccount });
  payos.resetPayosClient();
  const adapter = payos.createPaymentLink;
  jest.spyOn(payos, "createPaymentLink").mockImplementation(async (input) => ({ ...(await adapter(input)), gateway: "PAYOS", provider: "PAYOS" }));
});
afterEach(() => { jest.restoreAllMocks(); payos.resetPayosClient(); });
afterAll(disconnectDB);

async function fixture() {
  const actors = await seedActorsAndCatalog();
  const { teacher, subject, category, course } = actors;
  const start = Date.now();
  const cls = await Class.create({ courseId: course.id, teacherId: teacher.id, categoryId: category.id,
    courseTitle: course.title, subjectId: subject.id, teacherName: "Giáo viên thử nghiệm", className: "Ôn thi đại học",
    classType: "PAID", capacity: 1, status: "OPEN", price: 240000, enrollmentStart: new Date(start - 3_600_000),
    enrollmentEnd: new Date(start + 86_400_000), startDate: new Date(start + 2 * 86_400_000), endDate: new Date(start + 4 * 86_400_000) });
  const [parent, outsider, verifier] = await User.create([
    { role: "PARENT", email: "parent@tuition.test", passwordHash: "test", parentProfile: { fullName: "Nguyễn Thị Lan" } },
    { role: "PARENT", email: "outside@tuition.test", passwordHash: "test", parentProfile: { fullName: "Trần Thị Hoa" } },
    { role: "ADMIN", email: "verifier@tuition.test", passwordHash: "test" },
  ]);
  await User.collection.updateOne({ _id: parent._id }, { $set: { "parentProfile.bankAccount": substitutedAccount } });
  return { ...actors, cls, parent, outsider, verifier };
}

async function link(parent, student) {
  const invite = data(await http(student, "post", "/student/family/invites").expect(201));
  const { link: sent } = data(await http(parent, "post", "/parent/family/requests", { code: invite.code }).expect(201));
  await http(student, "post", `/student/family/requests/${sent.id}/respond`, { decision: "LINKED" }).expect(200);
  return sent.id;
}

async function book({ student, cls }) {
  return data(await http(student, "post", `/classes/${cls.id}/enrollments`).expect(201));
}

async function intentFor(actor, enrollmentId) {
  return data(await http(actor, "post", `/enrollments/${enrollmentId}/payments`).expect(201));
}

async function paidWebhook(intent, overrides = {}) {
  const details = { orderCode: intent.orderCode, amount: intent.amount, description: `EDUNITY HP ${intent.orderCode}`, accountNumber: receivingAccount,
    virtualAccountNumber: "000099992222", reference: `RECEIPT-${intent.orderCode}`, transactionDateTime: new Date().toISOString(),
    currency: "VND", paymentLinkId: intent.paymentLinkId, code: "00", counterAccountBankId: "970422",
    counterAccountNumber: originalAccount, counterAccountName: "NGUOI CHUYEN KHAC HOC VIEN", ...overrides };
  const signature = await payos.signWebhookDataForChannel("TUITION", details);
  return () => request(app).post("/api/payments/webhooks/payos/tuition").send({ code: "00", success: true, data: details, signature });
}

test("the student and linked parent reuse one checkout while tuition history stays with the parent", async () => {
  const actors = await fixture();
  const { student, cls, parent, outsider } = actors;
  const otherStudent = await User.create({ email: "other-student@tuition.test", role: "STUDENT", passwordHash: "test" });
  const first = await book(actors);
  const id = first._id || first.id;
  expect(Date.parse(first.holdExpiresAt) - Date.parse(first.enrolledAt)).toBe(600_000);
  expect(await FamilyLink.countDocuments()).toBe(0);
  const rebook = await book(actors);
  expect(rebook).toMatchObject({ _id: id, holdExpiresAt: first.holdExpiresAt });
  expect(await Enrollment.countDocuments()).toBe(1);
  await http(otherStudent, "post", `/enrollments/${id}/payments`).expect(404);
  await http(parent, "post", `/enrollments/${id}/payments`).expect(404);
  const intent = await intentFor(student, id);
  expect(intent.qrCode).toBeTruthy();
  expect(await intentFor(student, id)).toMatchObject({ paymentId: intent.paymentId, holdExpiresAt: first.holdExpiresAt });
  expect(data(await http(student, "get", "/me/payments").expect(200).expect("Cache-Control", "private, no-store")))
    .toEqual([expect.objectContaining({ id: intent.paymentId, paidByParent: false })]);
  expect(data(await http(otherStudent, "get", "/me/payments").expect(200))).toEqual([]);
  await http(student, "get", `/enrollments/${id}/payments`).expect(403);
  await http(student, "get", `/parent/children/${student.id}/payments`).expect(403);
  await link(parent, student);
  expect(data(await http(parent, "get", `/parent/children/${student.id}/payments`).expect(200)).holds)
    .toEqual([expect.objectContaining({ id, holdExpiresAt: first.holdExpiresAt })]);
  expect(await intentFor(parent, id)).toMatchObject({ paymentId: intent.paymentId, holdExpiresAt: first.holdExpiresAt });
  expect(String((await Payment.findById(intent.paymentId)).payerUserId)).toBe(student.id);
  expect(await Payment.countDocuments({ enrollmentId: id })).toBe(1);
  const refreshed = data(await http(student, "get", `/enrollments/${id}`).expect(200));
  expect(refreshed.holdExpiresAt).toBe(first.holdExpiresAt);
  await http(outsider, "get", `/payments/${intent.paymentId}`).expect(404);
  await http(otherStudent, "get", `/payments/${intent.paymentId}`).expect(404);
  await http(parent, "get", `/payments/${intent.paymentId}`).expect(200);
  expect(data(await http(student, "get", `/payments/${intent.paymentId}`).expect(200))).toMatchObject({
    paymentStatus: "PENDING", enrollmentStatus: "PENDING_PAYMENT", paymentId: intent.paymentId,
  });
  // A previously issued student intent can still be tracked without exposing its checkout details to a minor.
  await User.updateOne({ _id: student.id }, { $set: { "studentProfile.dateOfBirth": new Date(Date.UTC(new Date().getUTCFullYear() - 12, 0, 1)) } });
  const restrictedIntent = data(await http(student, "get", `/payments/${intent.paymentId}`).expect(200));
  expect(restrictedIntent.paymentStatus).toBe("PENDING");
  expect(restrictedIntent.qrCode).toBeUndefined();
  expect(restrictedIntent.checkoutUrl).toBeUndefined();
  await http(student, "post", `/enrollments/${id}/payments`).expect(403);
  await Enrollment.updateOne({ _id: id }, { $set: { holdExpiresAt: new Date(1) } });
  expect(await expireEnrollmentTransaction(id)).toBe(true);
  expect(await expireEnrollmentTransaction(id)).toBe(false);
  expect((await Class.findById(cls.id)).enrolledCount).toBe(0);
  expect((await Enrollment.findById(id)).enrollmentStatus).toBe("EXPIRED");
  await http(parent, "post", `/enrollments/${id}/payments`).expect(409);
  await http(student, "post", `/enrollments/${id}/payments`).expect(409);
  expect((await Payment.findById(intent.paymentId)).paymentStatus).not.toBe("COMPLETED");
});

test("paid enrollment before 16 requires an active parent link and a parent checkout", async () => {
  const actors = await fixture();
  const { student, parent, outsider, cls } = actors;
  const birthday = new Date(Date.UTC(new Date().getUTCFullYear() - 12, 0, 1));
  await User.updateOne({ _id: student.id }, { $set: { "studentProfile.dateOfBirth": birthday } });
  const enrollmentUrl = `/classes/${cls.id}/enrollments`;
  expect(data(await http(student, "get", "/me/tuition-enrollment-access").expect(200)).mode).toBe("LINK_REQUIRED");
  expect((await http(student, "post", enrollmentUrl).expect(403)).body.code).toBe("TUITION_PARENT_LINK_REQUIRED");
  expect(await Enrollment.countDocuments()).toBe(0);
  expect((await Class.findById(cls.id)).enrolledCount).toBe(0);
  await http(student, "patch", "/me/profile", { dateOfBirth: "2000-01-01" }).expect(409);

  const values = cls.toObject();
  const free = await Class.create({ ...values, _id: undefined, className: "Lớp học miễn phí", classType: "FREE", price: 0 });
  expect(data(await http(student, "post", `/classes/${free.id}/enrollments`).expect(201)).enrollmentStatus).toBe("CONFIRMED");

  const relationship = await link(parent, student);
  const request = data(await http(student, "post", enrollmentUrl).expect(201));
  expect(request).toMatchObject({ enrollmentStatus: "PENDING_PAYMENT", tuitionCheckoutMode: "PARENT" });
  const id = request._id;
  expect(data(await http(parent, "get", `/parent/children/${student.id}/payments`).expect(200)).holds)
    .toEqual([expect.objectContaining({ id })]);
  await http(student, "post", `/enrollments/${id}/payments`).expect(403);
  expect((await http(student, "post", `/enrollments/${id}/scholarship-payment`, {}).expect(403)).body.code)
    .toBe("TUITION_PARENT_PAYMENT_REQUIRED");
  await http(outsider, "post", `/enrollments/${id}/payments`).expect(404);
  await http(outsider, "post", `/enrollments/${id}/scholarship-payment`, {}).expect(404);
  expect(await Payment.countDocuments({ enrollmentId: id })).toBe(0);

  const intent = await intentFor(parent, id);
  expect(intent.qrCode).toBeTruthy();
  expect(String((await Payment.findById(intent.paymentId)).payerUserId)).toBe(parent.id);
  const studentView = data(await http(student, "get", `/payments/${intent.paymentId}`).expect(200));
  expect(studentView.qrCode).toBeUndefined();
  expect(studentView.checkoutUrl).toBeUndefined();
  await (await paidWebhook(intent))().expect(200);
  expect((await Enrollment.findById(id)).enrollmentStatus).toBe("CONFIRMED");

  await http(student, "delete", `/student/family/links/${relationship}`).expect(200);
  await http(parent, "get", `/parent/children/${student.id}/payments`).expect(404);
});

test("paid enrollment uses the Vietnam birthday boundary and asks for a missing date of birth", async () => {
  const birthday = new Date("2010-12-21T00:00:00Z");
  expect(checkoutMode(birthday, new Date("2026-12-20T16:59:59Z"))).toBe("PARENT");
  expect(checkoutMode(birthday, new Date("2026-12-20T17:00:00Z"))).toBe("SELF");
  const { student, cls } = await fixture();
  await User.updateOne({ _id: student.id }, { $unset: { "studentProfile.dateOfBirth": 1 } });
  const route = `/classes/${cls.id}/enrollments`;
  expect((await http(student, "post", route).expect(403)).body.code).toBe("TUITION_BIRTH_DATE_REQUIRED");
  await http(student, "patch", "/me/profile", { dateOfBirth: "2000-01-01" }).expect(200);
  expect(data(await http(student, "post", route).expect(201)).tuitionCheckoutMode).toBe("SELF");
});

test("parent confirmation routes a student refund to the signed MB receipt and preserves four-eye manual settlement", async () => {
  const actors = await fixture();
  const { student, parent, outsider, admin, verifier, cls } = actors;
  await link(parent, student);
  const enrollment = await book(actors);
  const enrollmentId = enrollment._id || enrollment.id;
  const intent = await intentFor(parent, enrollmentId);
  const webhook = await paidWebhook(intent);
  await Promise.all([webhook().expect(200), webhook().expect(200)]);
  const otherReceipt = await paidWebhook(intent, { reference: "OTHER-TRANSFER-SAME-AMOUNT", counterAccountNumber: substitutedAccount.accountNumber });
  await otherReceipt().expect(200);
  const event = await BankTransferEvent.findOne({ providerReference: `RECEIPT-${intent.orderCode}` }).lean();
  expect(event.sourceAccountCipher).toBeUndefined();
  expect(JSON.stringify(event.metadata)).not.toContain(originalAccount);
  expect(await Transaction.countDocuments({ relatedEnrollmentId: enrollmentId, transactionType: "ENROLLMENT_PAYMENT" })).toBe(1);
  expect((await Class.findById(cls.id)).enrolledCount).toBe(1);
  const reason = { reason: "Không thể tiếp tục học", beneficiaryBankAccount: substitutedAccount, amount: 1 };
  const path = `/parent/payments/${intent.paymentId}/refund-request`;
  await http(student, "post", `/student/payments/${intent.paymentId}/refund-request`, reason).expect(403);
  await http(outsider, "post", path, reason).expect(404);
  expect(data(await http(parent, "get", path).expect(200))).toMatchObject({ eligible: 240000, canSubmit: true });
  const first = String((await tuitionRefund.submit(student.id, intent.paymentId, reason)).id);
  const firstPath = `/parent/refund-cases/${first}`;
  const pendingPath = `/parent/children/${student.id}/refund-actions`;
  expect(data(await http(parent, "get", pendingPath).expect(200)).items).toEqual([
    expect.objectContaining({ id: first, className: cls.className, status: "WAITING_PARENT" }),
  ]);
  await http(outsider, "get", pendingPath).expect(404);
  expect(await Notification.countDocuments({ userId: parent.id, type: "FAMILY_TUITION_REFUND_CONFIRM", targetId: first })).toBe(1);
  await http(outsider, "get", firstPath).expect(404);
  await http(outsider, "post", firstPath + "/decision", { decision: "APPROVE" }).expect(404);
  const masked = data(await http(parent, "get", firstPath).expect(200));
  expect(masked).toMatchObject({ studentId: student.id, className: cls.className, eligibleAmount: 240000,
    reasonDetails: reason.reason, status: "WAITING_PARENT", beneficiary: { bankName: "MB Bank", accountNumberMasked: "•••• 6789" } });
  expect(JSON.stringify(masked)).not.toContain(originalAccount);
  await http(admin, "post", `/admin/refunds/${first}/approve`, { beneficiaryBankAccount: substitutedAccount }).expect(409);
  await http(parent, "post", firstPath + "/decision", { decision: "DECLINE" }).expect(200);
  expect(data(await http(parent, "get", pendingPath).expect(200)).items).toEqual([]);
  expect((await Enrollment.findById(enrollmentId)).enrollmentStatus).toBe("CONFIRMED");

  const [one, two] = await Promise.all([http(parent, "post", path, reason).expect(201), http(parent, "post", path, reason).expect(201)]);
  expect(data(one)).toEqual(data(two));
  expect(data(one).status).toBe("NEEDS_REVIEW");
  const id = data(one).id;
  const adminPath = `/admin/refunds/${id}`;
  const parentPath = `/parent/refund-cases/${id}/decision`;
  const decisions = await Promise.all([1, 2].map(() => http(parent, "post", parentPath, { decision: "APPROVE", beneficiaryBankAccount: substitutedAccount }).expect(200)));
  expect(decisions.map(({ body }) => body.data.status)).toEqual(["NEEDS_REVIEW", "NEEDS_REVIEW"]);
  expect((await Enrollment.findById(enrollmentId)).enrollmentStatus).toBe("CONFIRMED");
  expect(await Transaction.countDocuments({ transactionType: "REFUND" })).toBe(0);
  const approved = data(await http(admin, "post", adminPath + "/approve", { beneficiaryBankAccount: substitutedAccount }).expect(200));
  expect(approved).toMatchObject({ status: "PENDING_BANK_TRANSFER", sourceAccountReference: event.providerReference,
    beneficiaryBankAccount: { bankName: "MB Bank", bankId: "970422", accountNumber: originalAccount } });
  expect((await Enrollment.findById(enrollmentId)).enrollmentStatus).toBe("CANCELLED");
  const transfer = (actor, payload) => http(actor, "post", adminPath + "/transfer-action", payload);
  const firstStart = await transfer(admin, { action: "START" }).expect(200);
  await transfer(admin, { action: "START" }).expect(409);
  await transfer(admin, { action: "CONFIRMED_NOT_SENT", note: "Timeout" }).expect(409);
  await transfer(verifier, { action: "RETRY", note: "Timeout", checkReference: "NO-PROOF" }).expect(409);
  const check = { transferAttemptId: data(firstStart).transferAttemptId, checkReference: "BANK-TRACE-001",
    note: "Đã kiểm tra lệnh cũ với ngân hàng, không phát sinh bút toán" };
  await transfer(admin, { action: "CONFIRMED_NOT_SENT", ...check }).expect(200);
  await transfer(admin, { action: "RETRY", ...check }).expect(409);
  await transfer(verifier, { action: "RETRY", ...check, checkReference: "OTHER" }).expect(409);
  await transfer(verifier, { action: "RETRY", ...check }).expect(200);
  const secondStart = await transfer(admin, { action: "START" }).expect(200);
  await transfer(admin, { action: "CONFIRMED_NOT_SENT", ...check }).expect(409);
  expect(data(firstStart).status).toBe("TRANSFER_IN_PROGRESS");
  const upload = data(await http(admin, "post", "/uploads/private").field("purpose", "REFUND_PROOF")
    .attach("file", Buffer.from("%PDF-1.4\n%%EOF\n"), { filename: "proof.pdf", contentType: "application/pdf" }).expect(201));
  const proof = { bankReference: "PROOF-MB-6789", transferProofImage: upload.storageKey, beneficiaryAccount: substitutedAccount.accountNumber,
    transferAttemptId: data(secondStart).transferAttemptId };
  await http(admin, "post", adminPath + "/evidence", { ...proof, transferAttemptId: check.transferAttemptId }).expect(409);
  await http(admin, "post", adminPath + "/evidence", proof).expect(200);
  expect((await RefundCase.findById(id)).status).toBe("AWAITING_BANK_VERIFICATION");
  await http(admin, "post", adminPath + "/verify", { bankReference: proof.bankReference }).expect(403);
  await http(verifier, "post", adminPath + "/verify", { bankReference: proof.bankReference }).expect(200);
  await http(verifier, "post", adminPath + "/verify", { bankReference: proof.bankReference }).expect(200);
  expect((await RefundCase.findById(id)).status).toBe("COMPLETED");
  expect(await Transaction.countDocuments({ transactionType: "REFUND" })).toBe(1);
  expect((await BankProofRegistry.findOne({ entityId: id })).accountNumber).toBe(originalAccount);
});

test("a missing source account waits for provider reconciliation by exact receipt reference", async () => {
  const actors = await fixture();
  const { student, parent, admin } = actors;
  await link(parent, student);
  const enrollment = await book(actors);
  const intent = await intentFor(parent, enrollment._id || enrollment.id);
  const signed = await paidWebhook(intent, { counterAccountBankId: "", counterAccountNumber: "" });
  await signed().expect(200);
  const submitted = data(await http(parent, "post", `/parent/payments/${intent.paymentId}/refund-request`, { reason: "Không thể học" }).expect(201));
  const { id } = submitted;
  expect(submitted.status).toBe("WAITING_SOURCE_ACCOUNT");
  const path = `/admin/refunds/${id}`;
  await http(admin, "post", path + "/approve", { beneficiaryBankAccount: substitutedAccount }).expect(409);
  await http(admin, "post", path + "/source-account", { beneficiaryBankAccount: substitutedAccount }).expect(409);
  expect((await RefundCase.findById(id)).beneficiaryBankAccount).toBeUndefined();
  process.env.PAYOS_TUITION_ENABLED = "true";
  const lookup = jest.spyOn(payos, "getPaymentLinkInfo").mockResolvedValue({ id: intent.paymentLinkId, orderCode: intent.orderCode,
    status: "PAID", transactions: [
      { reference: "WRONG-TRANSFER", amount: intent.amount, counterAccountBankId: "970416", counterAccountNumber: substitutedAccount.accountNumber },
      { reference: `RECEIPT-${intent.orderCode}`, amount: intent.amount, counterAccountBankId: "970422", counterAccountNumber: originalAccount },
    ] });
  await http(admin, "post", path + "/source-account", {}).expect(200);
  expect(lookup).toHaveBeenCalledWith("TUITION", intent.paymentLinkId);
  const refund = await RefundCase.findById(id);
  expect(refund.beneficiaryBankAccount.accountNumber).toBe(originalAccount);
  expect(String(refund.sourceAccountVerifiedBy)).toBe(admin.id);
  expect(refund.sourceAccountVerifiedAt).toBeInstanceOf(Date);
  expect(refund.sourceAccountReference).toBe(`RECEIPT-${intent.orderCode}`);
});

const browserTest = process.env.EDUNITY_TUITION_TEST_DIST ? test : test.skip;
browserTest("Chrome opens checkout after student enrollment and keeps refund management with the linked parent", async () => {
  const express = require("express");
  const path = require("node:path");
  const { chromium, expect: ui } = require("../../FrontEnd/node_modules/@playwright/test");
  const { hashPassword } = require("../src/utils/password");
  const { student, parent, cls } = await fixture();
  const password = "IsolatedTuition123!";
  await User.updateMany({ _id: { $in: [student._id, parent._id] } }, { $set: { passwordHash: hashPassword(password) } });
  const dist = path.resolve(process.env.EDUNITY_TUITION_TEST_DIST);
  const host = express();
  host.use((req, res, next) => req.path.startsWith("/api/") ? app(req, res, next) : next());
  host.use(express.static(dist));
  host.get(/^(?!\/api\/).*/, (_req, res) => res.sendFile(path.join(dist, "index.html")));
  const server = await new Promise((resolve, reject) => {
    const listener = host.listen(0, "127.0.0.1", () => resolve(listener));
    listener.on("error", reject);
  });
  let browser;
  try {
    const base = `http://127.0.0.1:${server.address().port}`;
    browser = await chromium.launch({ channel: process.env.EDUNITY_FAMILY_TEST_BROWSER || "chrome" });
    const signIn = async (actor, redirect) => {
      const page = await browser.newPage();
      await page.route(/^https:\/\/fonts\.(googleapis|gstatic)\.com\//, (route) => route.abort());
      await page.goto(`${base}/login?redirect=${encodeURIComponent(redirect)}`);
      await page.locator("#email").fill(actor.email);
      await page.locator("input[type=password]").fill(password);
      await page.getByRole("main").getByRole("button", { name: "Đăng nhập", exact: true }).click();
      await ui(page).toHaveURL(base + redirect);
      return page;
    };
    await link(parent, student);
    const studentPage = await signIn(student, `/classes/${cls.id}`);
    await studentPage.getByRole("button", { name: "Đăng ký ngay", exact: true }).click();
    await ui(studentPage.getByTestId("payment-qr-code-container")).toBeVisible();
    const orderText = await studentPage.getByTestId("payment-order-code").textContent();
    const enrollment = await Enrollment.findOne({ studentId: student.id });
    await studentPage.reload();
    await ui(studentPage.getByTestId("payment-order-code")).toHaveText(orderText);
    const parentPage = await signIn(parent, `/parent/children/${student.id}/payments`);
    await parentPage.getByRole("button", { name: "Thanh toán", exact: true }).click();
    await ui(parentPage.getByTestId("payment-qr-panel")).toBeVisible();
    await ui(parentPage.getByTestId("payment-order-code")).toHaveText(orderText);
    expect((await Enrollment.findById(enrollment.id)).holdExpiresAt).toEqual(enrollment.holdExpiresAt);
    const payment = await Payment.findOne({ enrollmentId: enrollment.id });
    const webhook = await paidWebhook({ orderCode: payment.orderCode, paymentLinkId: payment.paymentLinkId, amount: Number(payment.amount) });
    await webhook().expect(200);
    await ui(studentPage.getByTestId("payment-result-primary-btn")).toHaveText("Vào lớp của tôi");
    await studentPage.goto(`${base}/student/payments`);
    await ui(studentPage.getByText("Phụ huynh quản lý học phí", { exact: true })).toBeVisible();
    await ui(studentPage.getByRole("button", { name: "Đề nghị hoàn học phí" })).toHaveCount(0);
    await parentPage.goto(`${base}/parent/children/${student.id}/payments`);
    await parentPage.getByRole("button", { name: "Đề nghị hoàn học phí", exact: true }).click();
    await parentPage.getByLabel("Lý do đề nghị hoàn học phí").fill("Không thể tham gia lớp ôn thi");
    await parentPage.getByRole("button", { name: "Gửi Edunity xét duyệt", exact: true }).click();
    await ui(parentPage.getByText("Chờ Edunity xét duyệt", { exact: true })).toBeVisible();
    const refund = await RefundCase.findOne({ studentRequested: true });
    await ui(parentPage).toHaveURL(`${base}/parent/refund-cases/${refund.id}`);
    await ui(parentPage.getByText("MB Bank · •••• 6789", { exact: true })).toBeVisible();
    await ui(parentPage.getByRole("textbox")).toHaveCount(0);
    expect((await Enrollment.findById(enrollment.id)).enrollmentStatus).toBe("CONFIRMED");
  } finally {
    if (browser) await browser.close();
    await new Promise((resolve) => server.close(resolve));
  }
});
