const request = require("supertest");
const app = require("../src/app");
const { BankTransferEvent, FamilyLink, RolePermission, Transaction } = require("../src/models");
const { signAccessToken } = require("../src/utils/jwt");
const { connectDB, clearDB, syncIndexes, disconnectDB } = require("./helpers/db");
const { seedProgressFixture } = require("./helpers/learningProgressFixture");

const auth = (user) => ({ Authorization: `Bearer ${signAccessToken(user)}` });
const parentPath = (student, route) => `/api/parent/children/${student.id}/${route}`;

beforeAll(async () => { await connectDB(); await syncIndexes(); });
beforeEach(clearDB);
afterAll(disconnectDB);

test("Student overview groups subjects, scopes late enrollment, preserves real zero and separates official results", async () => {
  const f = await seedProgressFixture();
  const overviewPath = "/api/student/learning/overview";
  const result = await request(app).get(overviewPath).query({ studentId: f.outsider.id }).set(auth(f.student));
  expect(result.status).toBe(200);
  expect(result.headers["cache-control"]).toBe("private, no-store");
  const { subjects } = result.body.data;
  expect(subjects).toHaveLength(2);
  const math = subjects.find((subject) => subject.id === f.subject.id);
  expect(math.classes.map(({ id }) => id)).toEqual(expect.arrayContaining([f.target.id, f.anotherMath.id]));
  const active = math.classes.find(({ id }) => id === f.target.id);
  expect(active.scores).toMatchObject({ assignment: 0, assessment: 8, current: 4.8, provisional: true });
  expect(active.scorePoints.map(({ value }) => value)).toEqual([0, 8]);
  expect(active.assignment).toEqual({ completed: 2, total: 4, rate: 50 });
  expect(active.assessment).toEqual({ completed: 1, total: 2, rate: 50 });
  expect(active.program).toMatchObject({ completed: 3, total: 4 });
  expect(active.attendance).toMatchObject({ sessionsCompleted: 3, attendanceRate: 67 });
  expect(active.masteryDistribution).toBeNull();
  expect(active.attitudeDistribution).toBeNull();
  expect(active.upcoming.map(({ id }) => id)).toEqual([f.upcoming.id]);
  expect(active.pending.map(({ id, state }) => [id, state])).toEqual(expect.arrayContaining([
    [f.due.id, "TO_DO"], [f.futureTest.id, "UPCOMING"], [f.overdue.id, "OVERDUE"],
  ]));
  expect(active.skills).toEqual(expect.arrayContaining([
    expect.objectContaining({ label: "Chứng minh", trend: "IMPROVING", samples: [expect.objectContaining({ level: "PARTIAL" }), expect.objectContaining({ level: "GOOD" })] }),
    expect.objectContaining({ label: "Mô hình hóa", trend: "INSUFFICIENT_DATA" }),
  ]));
  const finished = subjects.find((subject) => subject.id === f.otherSubject.id).classes[0];
  expect(finished).toMatchObject({ id: f.finished.id, status: "COMPLETED", scores: { current: null }, official: { needsUpdate: true, snapshot: { score: 7.6 } } });
  for (const excluded of [f.demo.id, f.source.id, f.middle.id, f.old.id, "Bản sửa bí mật", "Nhận xét nháp bí mật", "Nội dung không trả qua dashboard"]) {
    expect(result.text).not.toContain(excluded);
  }

  const filtered = await request(app).get(overviewPath).query({ subjectId: f.otherSubject.id, status: "COMPLETED", from: "2020-01-01", to: "2020-01-02" }).set(auth(f.student));
  expect(filtered.body.data.subjects).toHaveLength(1);
  expect(filtered.body.data.subjects[0].classes[0].official.snapshot.score).toBe(7.6);
  expect((await request(app).get(overviewPath).query({ from: "2026-02-30" }).set(auth(f.student))).status).toBe(400);
  const outsider = await request(app).get(overviewPath).query({ classId: f.target.id }).set(auth(f.outsider));
  expect(outsider.body.data.subjects).toEqual([]);
  const deepAssessment = "/api/student/assessments";
  expect((await request(app).get(deepAssessment).query({ assessmentId: f.futureTest.id }).set(auth(f.student))).body.data.items).toHaveLength(1);
  expect((await request(app).get(deepAssessment).query({ assessmentId: f.futureTest.id }).set(auth(f.outsider))).body.data.items).toEqual([]);
});

test("Parent overview and costs enforce relationship and permissions, reconcile A → B → C and return only safe totals", async () => {
  const f = await seedProgressFixture();
  const learning = (student = f.student) => parentPath(student, "learning-summary");
  const finance = parentPath(f.student, "financial-summary");
  const result = await request(app).get(finance).set(auth(f.parent));
  expect(result.status).toBe(200);
  const ledgerReceipt = await Transaction.findOne({
    relatedPaymentId: f.payment.id, transactionType: "ENROLLMENT_PAYMENT", status: "COMPLETED",
  }).orFail();
  expect(Number(f.payment.amount) - Number(ledgerReceipt.amount)).toBe(5000);
  expect(result.body.data.totals.paidCash).toBe(Number(ledgerReceipt.amount));
  expect(result.body.data.totals).toEqual({ listedTuition: 130000, scholarshipSupported: 30000, paidCash: 95000,
    refunded: 20000, pendingRefund: 10000, netPaidCost: 75000 });
  expect(result.body.data.rowsByEnrollment).toEqual(expect.arrayContaining([
    expect.objectContaining({ enrollmentId: f.sourceEnrollment.id, paidCash: 0, transferred: true }),
    expect.objectContaining({ enrollmentId: f.middleEnrollment.id, scholarshipSupported: 0, transferred: true }),
    expect.objectContaining({ enrollmentId: f.targetEnrollment.id, paidCash: 95000, netPaidCost: 75000, transferred: false }),
  ]));
  for (const hidden of [f.payer.id, f.payment.id, "Synthetic bank", "000000999999", "synthetic-bank-proof", "synthetic-payment-reference", "beneficiaryBankAccount", "payerUserId"]) {
    expect(result.text).not.toContain(hidden);
  }
  const payerReceipt = await request(app).get(`/api/payments/${f.payment.id}`).set(auth(f.payer));
  expect(payerReceipt.status).toBe(200);
  expect(payerReceipt.body.data.gatewayReference).toBe("synthetic-payment-reference");
  const linkedReceipt = await request(app).get(`/api/payments/${f.payment.id}`).set(auth(f.parent));
  expect(linkedReceipt.status).toBe(200);
  expect(linkedReceipt.text).not.toContain("synthetic-payment-reference");
  expect(linkedReceipt.text).not.toContain(f.payer.id);
  expect((await request(app).get(learning(f.sibling)).set(auth(f.parent))).body.data.student.id).toBe(f.sibling.id);
  expect((await request(app).get(learning(f.outsider)).set(auth(f.parent))).status).toBe(404);
  expect((await request(app).get(learning()).set(auth(f.student))).status).toBe(403);
  const legacy = await request(app).get(parentPath(f.student, "progress")).set(auth(f.parent));
  expect(legacy.body.data.classes[0]).toHaveProperty("attendance");
  expect(legacy.body.data.learningSummary.subjects).toHaveLength(2);

  const rule = await RolePermission.create({ _id: "system", version: 1, overrides: { "parent.payment": false, "student.learning": false } });
  expect((await request(app).get(finance).set(auth(f.parent))).status).toBe(403);
  expect((await request(app).get(learning()).set(auth(f.parent))).status).toBe(200);
  expect((await request(app).get("/api/student/learning/overview").set(auth(f.student))).status).toBe(403);
  await rule.deleteOne();
  await FamilyLink.updateOne({ parentId: f.parent._id, studentId: f.student._id }, { $set: { status: "REMOVED" } });
  expect((await request(app).get(learning()).set(auth(f.parent))).status).toBe(404);
  expect((await request(app).get(finance).set(auth(f.parent))).status).toBe(404);
  expect((await request(app).get(learning(f.sibling)).set(auth(f.parent))).status).toBe(200);
  await FamilyLink.updateOne({ parentId: f.payer._id, studentId: f.student._id }, { $set: { status: "REMOVED" } });
  expect((await request(app).get(`/api/payments/${f.payment.id}`).set(auth(f.payer))).body.data.gatewayReference).toBe("synthetic-payment-reference");
});

test("Parent costs count separate completed bank receipts linked to the same payment once each", async () => {
  const f = await seedProgressFixture();
  const bankEvent = (fingerprint, amount, eventStatus) => ({
    provider: "PAYOS", purpose: "TUITION", channelKey: "TUITION", orderCode: 100000001,
    providerReference: fingerprint, fingerprint, amount,
    linkedPaymentId: f.payment._id, eventStatus,
  });
  const [applied, late] = await BankTransferEvent.create([
    bankEvent("fixture-applied-receipt", 95000, "DISPATCHED"),
    bankEvent("fixture-late-receipt", f.payment.amount, "EXPIRED_PAYMENT"),
  ]);
  await Transaction.updateOne({
    relatedPaymentId: f.payment.id, transactionType: "ENROLLMENT_PAYMENT", status: "COMPLETED",
  }, { $set: { relatedBankEventId: applied._id } });
  await Transaction.create({
    transactionType: "UNAPPLIED_TUITION_RECEIPT", status: "COMPLETED", amount: late.amount,
    sourceUserId: f.payer._id, relatedBankEventId: late._id,
    relatedPaymentId: f.payment._id, relatedEnrollmentId: f.sourceEnrollment._id,
  });

  const result = await request(app).get(parentPath(f.student, "financial-summary")).set(auth(f.parent));
  expect(result.status).toBe(200);
  expect(result.body.data.totals).toEqual({ listedTuition: 130000, scholarshipSupported: 30000, paidCash: 195000,
    refunded: 20000, pendingRefund: 10000, netPaidCost: 175000 });
  expect(result.body.data.rowsByEnrollment.filter((row) => row.paidCash > 0)).toEqual([
    expect.objectContaining({ enrollmentId: f.targetEnrollment.id, paidCash: 195000 }),
  ]);
});
