const mongoose = require("mongoose");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
process.env.STORAGE_DIR = fs.mkdtempSync(path.join(os.tmpdir(), "edunity-policy-refunds-"));
const request = require("supertest");
const app = require("../src/app");
const { BankTransferEvent, Class, ClassScheduleConsent, ClassScheduleChange, Course, Enrollment, FamilyLink, Notification,
  Payment, Payout, RefundCase, Session, TeacherEarning, Transaction, User } = require("../src/models");
const { signAccessToken } = require("../src/utils/jwt");
const { toDec } = require("../src/utils/money");
const { ENROLLMENT_CUTOFF_MS, enrollmentCutoff } = require("../src/utils/classEnrollmentPolicy");
const { assertClassCanStart, cancelUnderfilledClasses, chooseEnrollmentPlan, reviewEnrollmentPlan } = require("../src/services/classEnrollmentService");
const { respond, runScheduleConfirmations, sendEnrollmentReminders } = require("../src/services/classScheduleConsentService");
const { approveRefundCase, createRefundCase } = require("../src/services/refundService");
const { settleVerifiedTransfer } = require("../src/services/payosWebhookService");
const { collectPreflight } = require("../scripts/classEnrollmentPreflight");
const { requestPayout } = require("../src/services/payoutService");
const { verifiedBankAccount } = require("./helpers/bankAccount");
const { attachOriginalAccount } = require("./helpers/financialFixtures");
const { connectDB, disconnectDB, clearDB, syncIndexes } = require("./helpers/db");

const id = () => new mongoose.Types.ObjectId();
const as = (user) => ({ Authorization: `Bearer ${signAccessToken(user)}` });
let owner;
let otherTeacher;
let admin;
let financeAdmin;
let students;

beforeAll(async () => {
  await connectDB();
  await syncIndexes();
});
afterAll(disconnectDB);
beforeEach(async () => {
  await clearDB();
  [owner, otherTeacher, admin, financeAdmin, ...students] = await User.create([
    { email: "owner@example.test", role: "TEACHER", passwordHash: "x", teacherProfile: { fullName: "Owner", verificationStatus: "VERIFIED" } },
    { email: "other@example.test", role: "TEACHER", passwordHash: "x", teacherProfile: { fullName: "Other", verificationStatus: "VERIFIED" } },
    { email: "admin@example.test", role: "ADMIN", passwordHash: "x" },
    { email: "finance@example.test", role: "ADMIN", passwordHash: "x" },
    ...[1, 2, 3, 4].map((number) => ({ email: `student${number}@example.test`, role: "STUDENT", passwordHash: "x", studentProfile: { fullName: `Student ${number}` } })),
  ]);
});

// Deterministic future 10:00 Asia/Ho_Chi_Minh (03:00 UTC) so session + 1h never crosses midnight when run after 23:00 VN
const safeFutureMorning = (daysAhead = 1) => {
  const base = new Date(Date.now() + daysAhead * ENROLLMENT_CUTOFF_MS);
  const vnDate = new Date(base.getTime() + 7 * 3600_000);
  return new Date(Date.UTC(vnDate.getUTCFullYear(), vnDate.getUTCMonth(), vnDate.getUTCDate(), 3, 0, 0, 0));
};

const HOUR_MS = 60 * 60 * 1000;
const requestWindowKickoff = () => new Date(Date.now() + 36 * HOUR_MS);
const rescheduleDate = (first, daysAhead = 3) => {
  const local = new Date(first.getTime() + 7 * 3600_000);
  const target = new Date(Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), local.getUTCDate() + daysAhead));
  return [target.getUTCFullYear(), String(target.getUTCMonth() + 1).padStart(2, "0"), String(target.getUTCDate()).padStart(2, "0")].join("-");
};

const seedClass = async (overrides = {}, first = new Date(Date.now() + ENROLLMENT_CUTOFF_MS / 2)) => {
  // These are intentionally historical V3 records. Insert the legacy fixture without
  // running current model validation so policy workflows keep testing old classes.
  const legacyClass = new Class({
    courseId: id(), courseTitle: "Khóa học", teacherId: owner._id, teacherName: "Owner", categoryId: id(), subjectId: id(),
    className: "Lớp thử sĩ số", classType: "PAID", price: toDec(500000), capacity: 10, minimumEnrollment: 3,
    status: "OPEN", enrollmentStart: new Date(Date.now() - ENROLLMENT_CUTOFF_MS * 2),
    enrollmentEnd: enrollmentCutoff(first), startDate: first, endDate: new Date(first.getTime() + ENROLLMENT_CUTOFF_MS),
    schedule: [{ dayOfWeek: 1, startTime: "10:00", endTime: "11:00" }], ...overrides,
  });
  await Class.collection.insertOne(legacyClass.toObject());
  const cls = await Class.findById(legacyClass._id);
  const lesson = await Session.create({
    classId: cls._id, className: cls.className, teacherId: cls.teacherId,
    title: "Buổi đầu", startDatetime: first, endDatetime: new Date(first.getTime() + 3600000),
  });
  return { cls, lesson };
};

const enroll = (cls, enrollmentStatus = "CONFIRMED", paymentSource = "DIRECT_PAYMENT", studentId = id()) => Enrollment.create({
  classId: cls._id, courseId: cls.courseId, teacherId: cls.teacherId, studentId,
  enrollmentStatus, paymentSource, tuitionAmount: cls.price,
  holdExpiresAt: enrollmentStatus === "PENDING_PAYMENT" ? new Date(Date.now() + 60000) : null,
});

const choose = (user, cls, body) =>
  request(app).post(`/api/teacher/classes/${cls._id}/enrollment-plan`).set(as(user)).send(body);
const review = (user, cls, planId, body) =>
  request(app).post(`/api/admin/classes/${cls._id}/enrollment-plan/${planId}/review`).set(as(user)).send(body);

test("FIX 25.1 enforces the fixed five-student minimum and automatically cancels underfilled classes", async () => {
  const now = new Date("2031-03-01T00:00:00.000Z");
  const first = new Date(now.getTime() + 48 * HOUR_MS);
  const cutoff = enrollmentCutoff(first);
  const empty = await seedClass({ minimumEnrollment: 5 }, first);
  const four = await seedClass({ minimumEnrollment: 5 }, first);
  await Promise.all(students.map((student) => enroll(four.cls, "CONFIRMED", "FREE", student._id)));

  await expect(chooseEnrollmentPlan(owner._id, four.cls._id, { action: "CONTINUE" }, now))
    .rejects.toMatchObject({ code: "FIXED_MINIMUM_DECISION_DISABLED", statusCode: 409 });
  await expect(assertClassCanStart(four.cls._id, cutoff)).rejects.toMatchObject({ code: "FIXED_MINIMUM_CANNOT_START" });
  expect(await cancelUnderfilledClasses(cutoff)).toEqual(expect.arrayContaining([String(empty.cls._id), String(four.cls._id)]));
  expect((await Class.findById(empty.cls._id)).status).toBe("CANCELLED");
  expect((await Class.findById(four.cls._id)).status).toBe("CANCELLED");
  expect(await Enrollment.countDocuments({ classId: four.cls._id, enrollmentStatus: "CANCELLED" })).toBe(4);

  const five = await seedClass({ minimumEnrollment: 5 }, first);
  const fifthStudent = await User.create({ email: "student5@example.test", role: "STUDENT", passwordHash: "x" });
  await Promise.all([...students, fifthStudent].map((student) => enroll(five.cls, "CONFIRMED", "FREE", student._id)));
  await expect(assertClassCanStart(five.cls._id, cutoff.getTime() - 1)).rejects.toMatchObject({ code: "FIXED_MINIMUM_CANNOT_START" });
  await expect(assertClassCanStart(five.cls._id, cutoff)).resolves.toBeUndefined();
  expect(await cancelUnderfilledClasses(cutoff)).toEqual([]);
  expect((await Class.findById(five.cls._id)).status).toBe("OPEN");
});

test("FIX 25.1 rescheduling uses the exact 24-hour window, preserves kickoff time, allows 10 and 30 days, and cannot be repeated", async () => {
  const now = new Date("2031-04-01T00:00:00.000Z");
  const first = new Date(now.getTime() + 48 * HOUR_MS);
  const currentCutoff = enrollmentCutoff(first);
  const tenDayClass = await seedClass({ minimumEnrollment: 5 }, first);
  const proposed10 = rescheduleDate(first, 10);
  await expect(chooseEnrollmentPlan(owner._id, tenDayClass.cls._id, {
    action: "RESCHEDULE", proposedStartDate: proposed10, reason: "Need more enrollment time",
  }, new Date(now.getTime() - 1))).rejects.toMatchObject({ statusCode: 409 });

  const plan = await chooseEnrollmentPlan(owner._id, tenDayClass.cls._id, {
    action: "RESCHEDULE", proposedStartDate: proposed10, reason: "Need more enrollment time",
  }, now);
  expect(plan.plan.proposedFirstSessionAt.getTime() % ENROLLMENT_CUTOFF_MS)
    .toBe(first.getTime() % ENROLLMENT_CUTOFF_MS);
  await reviewEnrollmentPlan(admin._id, tenDayClass.cls._id, String(plan.plan._id), { decision: "APPROVE" }, now);
  await expect(chooseEnrollmentPlan(owner._id, tenDayClass.cls._id, {
    action: "RESCHEDULE", proposedStartDate: rescheduleDate(plan.plan.proposedFirstSessionAt, 1), reason: "Second request",
  }, now)).rejects.toMatchObject({ statusCode: 409 });

  const thirtyDayClass = await seedClass({ minimumEnrollment: 5 }, first);
  await expect(chooseEnrollmentPlan(owner._id, thirtyDayClass.cls._id, {
    action: "RESCHEDULE", proposedStartDate: rescheduleDate(first, 30), reason: "Need a longer recruitment period",
  }, now)).resolves.toMatchObject({ plan: { proposedFirstSessionAt: expect.any(Date) } });

  const nearDeadline = await seedClass({ minimumEnrollment: 5 }, first);
  await expect(chooseEnrollmentPlan(owner._id, nearDeadline.cls._id, {
    action: "RESCHEDULE", proposedStartDate: rescheduleDate(first, 30), reason: "Still within deadline",
  }, new Date(currentCutoff.getTime() - 1))).resolves.toMatchObject({ plan: { status: "PENDING" } });

  const atDeadline = await seedClass({ minimumEnrollment: 5 }, first);
  await expect(chooseEnrollmentPlan(owner._id, atDeadline.cls._id, {
    action: "RESCHEDULE", proposedStartDate: rescheduleDate(first, 30), reason: "Too late",
  }, currentCutoff)).rejects.toMatchObject({ statusCode: 409 });

  const tampered = await seedClass({ minimumEnrollment: 5 }, first);
  await expect(chooseEnrollmentPlan(owner._id, tampered.cls._id, {
    action: "RESCHEDULE", proposedFirstSessionAt: new Date(first.getTime() + 30 * ENROLLMENT_CUTOFF_MS).toISOString(),
    proposedEnrollmentEnd: new Date(first.getTime() + 29 * ENROLLMENT_CUTOFF_MS).toISOString(), reason: "Tampered time",
  }, now)).rejects.toMatchObject({ statusCode: 400 });
});

test("auto-cancel uses CONFIRMED only, preserves history and queues one refund across retries", async () => {
  const { cls, lesson } = await seedClass({ enrolledCount: 3 });
  const student = await enroll(cls, "CONFIRMED", "DIRECT_PAYMENT", students[0]._id);
  const pending = await enroll(cls, "PENDING_PAYMENT", "DIRECT_PAYMENT", students[1]._id);
  const parent = await User.create({ email: "parent@example.test", role: "PARENT", passwordHash: "x" });
  await FamilyLink.create([
    { parentId: parent._id, studentId: student.studentId, status: "LINKED", inviteId: id() },
    { parentId: parent._id, studentId: pending.studentId, status: "LINKED", inviteId: id() },
  ]);
  await enroll(cls, "PENDING_PAYMENT");
  const payment = await Payment.create({
    enrollmentId: student._id, payerUserId: student.studentId, gateway: "SANDBOX", gatewayReference: "paid-test",
    amount: cls.price, paymentStatus: "COMPLETED", paidAt: new Date(),
  });
  const earning = await TeacherEarning.create({
    teacherId: owner._id, enrollmentId: student._id, classId: cls._id,
    grossAmount: cls.price, commissionAmount: toDec(50000), netAmount: toDec(450000),
  });
  const beforeCutoff = new Date(cls.enrollmentEnd.getTime() - 1);
  expect(await cancelUnderfilledClasses(beforeCutoff)).toEqual([]);
  const results = await Promise.all([cancelUnderfilledClasses(cls.enrollmentEnd), cancelUnderfilledClasses(cls.enrollmentEnd)]);
  expect(results.flat()).toEqual([String(cls._id)]);
  expect(await Class.findById(cls._id).lean()).toMatchObject({
    status: "CANCELLED", enrolledCount: 0, enrollmentCancellation: { confirmedCount: 1, requestedBy: null },
  });
  expect((await Session.findById(lesson._id)).status).toBe("CANCELLED");
  expect((await Enrollment.findById(pending._id)).enrollmentStatus).toBe("CANCELLED");
  expect((await Enrollment.findById(student._id)).enrollmentStatus).toBe("CANCELLED");
  expect((await TeacherEarning.findById(earning._id)).status).toBe("CANCELLED");
  expect(await Notification.countDocuments({ userId: student.studentId, type: "CLASS_CANCELLED_LOW_ENROLLMENT" })).toBe(1);
  expect(await Notification.distinct("targetId", { userId: parent._id, type: "FAMILY_CLASS_CANCELLED" })).toEqual([student.studentId]);
  const cases = await RefundCase.find({ sourcePaymentId: payment._id }).lean();
  expect(cases).toHaveLength(1);
  expect(cases[0].status).toBe("WAITING_SOURCE_ACCOUNT");
  expect(await Payment.findById(payment._id).lean()).toMatchObject({ paymentStatus: "COMPLETED" });
  await expect(approveRefundCase(admin._id, cases[0]._id, {
    beneficiaryBankAccount: { bankName: "Test Bank", accountNumber: "000000123", accountHolderName: "TEST USER" },
  })).rejects.toMatchObject({ code: "TUITION_REFUND_SOURCE_REQUIRED" });
});

test("owner can choose to teach or cancel without a second admin approval, with no edits to the threshold", async () => {
  const { cls } = await seedClass();
  await choose(otherTeacher, cls, { action: "CONTINUE" }).expect(403);
  await choose(owner, cls, { action: "CONTINUE" }).expect(409);
  await enroll(cls, "CONFIRMED", "DIRECT_PAYMENT", students[0]._id);
  await expect(assertClassCanStart(cls._id, new Date())).rejects.toMatchObject({ code: "CLASS_ENROLLMENT_PLAN_UNAVAILABLE" });
  await choose(owner, cls, { action: "CONTINUE" }).expect(200);
  expect(await cancelUnderfilledClasses()).toEqual([]);
  await expect(assertClassCanStart(cls._id, new Date())).resolves.toBeUndefined();
  await request(app).patch(`/api/teacher/classes/${cls._id}`).set(as(owner)).send({ minimumEnrollment: 1 }).expect(409);
  await choose(owner, cls, { action: "CANCEL" }).expect(200);
  const cancelled = await Class.findById(cls._id).lean();
  expect(cancelled.status).toBe("CANCELLED");
  expect(cancelled.minimumEnrollment).toBe(3);
  expect(String(cancelled.enrollmentCancellation.requestedBy)).toBe(String(owner._id));
});

test("admin approves a schedule change only after overlap checks; confirmed enrollments stay attached", async () => {
  const { cls, lesson } = await seedClass({}, requestWindowKickoff());
  const existing = await enroll(cls);
  const change = await choose(owner, cls, { action: "RESCHEDULE", proposedStartDate: rescheduleDate(lesson.startDatetime), reason: "Bổ sung học viên" }).expect(200);
  const planId = change.body.data.plan._id;
  await choose(owner, cls, { action: "RESCHEDULE", proposedStartDate: rescheduleDate(lesson.startDatetime, 4), reason: "Gửi trùng" }).expect(409);
  expect(await cancelUnderfilledClasses()).toEqual([]);
  await review(owner, cls, planId, { decision: "APPROVE" }).expect(403);
  const futureStart = new Date(lesson.startDatetime.getTime() + 3 * ENROLLMENT_CUTOFF_MS);
  const conflict = await seedClass({ minimumEnrollment: null }, futureStart);
  await review(admin, cls, planId, { decision: "APPROVE" }).expect(409);
  expect((await Session.findById(lesson._id)).startDatetime).toEqual(lesson.startDatetime);
  await Session.deleteOne({ _id: conflict.lesson._id });
  await review(admin, cls, planId, { decision: "APPROVE" }).expect(200);
  expect((await Session.findById(lesson._id)).startDatetime).toEqual(futureStart);
  expect(await Class.findById(cls._id).lean()).toMatchObject({
    enrollmentEnd: enrollmentCutoff(futureStart), enrollmentPlan: { status: "APPROVED" },
  });
  expect((await Enrollment.findById(existing._id)).toObject()).toMatchObject({ enrollmentStatus: "CONFIRMED", scheduleVersion: 0 });
  expect(await ClassScheduleConsent.countDocuments({ enrollmentId: existing._id, version: 1, status: "PENDING" })).toBe(1);
  await choose(owner, cls, { action: "RESCHEDULE", proposedStartDate: rescheduleDate(futureStart), reason: "Thử dời lần hai" }).expect(409);
});

test("legacy, started and sufficiently enrolled classes are excluded; unreviewed proposals expire at cutoff", async () => {
  const { cls: legacy } = await seedClass({ minimumEnrollment: null });
  const { cls: started, lesson: startedLesson } = await seedClass();
  await Session.updateOne({ _id: startedLesson._id }, { $set: { status: "IN_PROGRESS", actualStartAt: new Date() } });
  const { cls: enough } = await seedClass();
  await Promise.all([enroll(enough), enroll(enough), enroll(enough)]);
  const { cls: pending, lesson: pendingLesson } = await seedClass({}, requestWindowKickoff());
  await choose(owner, pending, { action: "RESCHEDULE", proposedStartDate: rescheduleDate(pendingLesson.startDatetime), reason: "Thiếu sĩ số" }).expect(200);
  expect(await cancelUnderfilledClasses(pending.enrollmentEnd)).toEqual([String(pending._id)]);
  expect(await Class.countDocuments({ _id: { $in: [legacy._id, started._id, enough._id] }, status: "OPEN" })).toBe(3);
  expect((await Class.findById(pending._id)).enrollmentPlan.status).toBe("EXPIRED");
});

test("the latest schedule counts retained enrollments and never refunds a decline or timeout without a parent decision", async () => {
  const { cls, lesson } = await seedClass({ minimumEnrollment: 4, enrolledCount: 3 }, requestWindowKickoff());
  await User.updateMany({ _id: { $in: students.slice(1, 3).map(({ _id }) => _id) } },
    { $set: { refundAdultVerification: { verifiedAt: new Date(), verifiedBy: admin._id } } });
  const enrollments = await Promise.all(students.slice(0, 3).map((student) => enroll(cls, "CONFIRMED", "DIRECT_PAYMENT", student._id)));
  const payments = [];
  for (const [index, enrollment] of enrollments.entries()) {
    const payment = await Payment.create({ enrollmentId: enrollment._id, payerUserId: enrollment.studentId,
      gateway: "SANDBOX", gatewayReference: `schedule-payment-${index}`, amount: cls.price, paymentStatus: "COMPLETED" });
    payments.push(payment);
    await Transaction.create({ transactionType: "ENROLLMENT_PAYMENT", relatedEnrollmentId: enrollment._id,
      relatedPaymentId: payment._id, sourceUserId: enrollment.studentId, amount: cls.price, status: "COMPLETED" });
  }
  await RefundCase.create({
    caseNumber: "PREVIOUS-PARTIAL", purpose: "TUITION", channelKey: "TUITION", sourcePaymentId: payments[1]._id,
    relatedEnrollmentId: enrollments[1]._id, recipientUserId: students[1]._id, beneficiaryBankAccount: {
      bankName: "Test", accountNumber: "123", accountHolderName: "TEST",
    }, originalAmount: toDec(500000), eligibleAmount: toDec(200000), approvedAmount: toDec(200000),
    reason: "OTHER", status: "COMPLETED",
  });
  const proposal = await choose(owner, cls, { action: "RESCHEDULE", proposedStartDate: rescheduleDate(lesson.startDatetime), reason: "Lớp cần thêm người học" }).expect(200);
  await review(admin, cls, proposal.body.data.plan._id, { decision: "APPROVE" }).expect(200);
  const change = await ClassScheduleChange.findOne({ classId: cls._id }).lean();
  expect(change.sessions[0].previousStart).toEqual(lesson.startDatetime);
  expect(change.respondBy < change.enrollmentEnd).toBe(true);
  const consents = await ClassScheduleConsent.find({ classId: cls._id }).lean();
  const getConsent = (student) => consents.find((consent) => consent.studentId.equals(student._id));
  const list = await request(app).get("/api/student/schedule-confirmations").set(as(students[1])).expect(200);
  expect(list.body.data[0]).toMatchObject({ version: 1, paid: 500000, eligible: 300000 });
  const respond = (actor, consent, version, decision) => request(app).post(`/api/student/schedule-confirmations/${consent._id}/respond`)
    .set(as(actor)).send({ version, decision });
  await respond(students[3], getConsent(students[0]), 1, "ACCEPTED").expect(404);
  await respond(students[0], getConsent(students[0]), 0, "ACCEPTED").expect(409);
  const schedule = () => request(app).get("/api/me/sessions").set(as(students[0])).query({
    from: change.firstSessionAt.toISOString(), to: new Date(change.firstSessionAt.getTime() + ENROLLMENT_CUTOFF_MS).toISOString(),
  });
  expect((await schedule().expect(200)).body.data).toHaveLength(0);
  await respond(students[0], getConsent(students[0]), 1, "ACCEPTED").expect(200);
  expect((await schedule().expect(200)).body.data).toHaveLength(1);
  await Promise.all([1, 2].map(() => respond(students[1], getConsent(students[1]), 1, "DECLINED").expect(200)));
  await Promise.all([runScheduleConfirmations(change.respondBy), runScheduleConfirmations(change.respondBy)]);
  expect(await RefundCase.countDocuments({ reason: { $in: ["SCHEDULE_CHANGE_EXPIRED", "SCHEDULE_CHANGE_DECLINED"] } })).toBe(0);
  expect((await ClassScheduleConsent.findById(getConsent(students[1])._id)).status).toBe("PARENT_PENDING");
  expect((await ClassScheduleConsent.findById(getConsent(students[2])._id)).status).toBe("RETAINED");
  expect((await Enrollment.findById(enrollments[0]._id)).scheduleVersion).toBe(1);
  expect((await request(app).get(`/api/teacher/classes/${cls._id}`).set(as(owner))).body.data.enrollmentPolicy.confirmedCount).toBe(3);
  await choose(owner, cls, { action: "CONTINUE" }).expect(200);
  expect(await cancelUnderfilledClasses(change.enrollmentEnd)).toEqual([]);
});

test("a verified PayOS receipt after policy cancellation never reopens the seat or creates multiple refunds", async () => {
  const { cls } = await seedClass({ enrolledCount: 1 });
  const enrollment = await enroll(cls, "PENDING_PAYMENT", "DIRECT_PAYMENT", students[0]._id);
  const payment = await Payment.create({ enrollmentId: enrollment._id, payerUserId: students[0]._id, gateway: "PAYOS",
    gatewayReference: "late-policy", paymentLinkId: "link-policy-test", orderCode: 970123456, amount: cls.price, paymentStatus: "PENDING" });
  await cancelUnderfilledClasses(cls.enrollmentEnd);
  const verified = { orderCode: payment.orderCode, amount: 500000, description: "EDUNITY HP 970123456",
    accountNumber: process.env.PAYOS_TUITION_EXPECTED_ACCOUNT_NUMBER || process.env.PAYOS_EXPECTED_ACCOUNT_NUMBER || "TEST",
    reference: "P1-06-VERIFIED-LATE", currency: "VND", code: "00", paymentLinkId: "link-policy-test", transactionDateTime: new Date().toISOString() };
  await Promise.all([settleVerifiedTransfer("TUITION", verified), settleVerifiedTransfer("TUITION", verified)]);
  expect(await BankTransferEvent.countDocuments({ linkedPaymentId: payment._id })).toBe(1);
  expect(await Transaction.countDocuments({ relatedEnrollmentId: enrollment._id, transactionType: "UNAPPLIED_TUITION_RECEIPT" })).toBe(1);
  expect(await RefundCase.countDocuments({ sourcePaymentId: payment._id, reason: "LATE_PAYMENT_AFTER_CANCELLATION" })).toBe(1);
  expect((await Enrollment.findById(enrollment._id)).enrollmentStatus).toBe("CANCELLED");
  expect(await TeacherEarning.countDocuments({ enrollmentId: enrollment._id })).toBe(0);
});

test("reminders are idempotent and cancelling FREE releases seats without a refund", async () => {
  const { cls, lesson } = await seedClass({ classType: "FREE", price: toDec(0), enrolledCount: 1 },
    new Date(Date.now() + 3 * ENROLLMENT_CUTOFF_MS));
  await enroll(cls, "CONFIRMED", "FREE", students[0]._id);
  for (const hours of [48, 48, 36, 36]) await sendEnrollmentReminders(new Date(lesson.startDatetime.getTime() - hours * 3600000));
  expect(await Notification.countDocuments({ userId: owner._id, type: "CLASS_LOW_ENROLLMENT_REMINDER" })).toBe(2);
  await cancelUnderfilledClasses(cls.enrollmentEnd);
  expect(await RefundCase.countDocuments({ relatedClassId: cls._id })).toBe(0);
});

test("only the linked parent sees masked refund data and transfer actions require distinct actors", async () => {
  const { cls } = await seedClass({ enrolledCount: 1 });
  const enrollment = await enroll(cls, "CONFIRMED", "DIRECT_PAYMENT", students[0]._id);
  const [parent, outsider] = await User.create([
    { email: "refund-parent@example.test", role: "PARENT", passwordHash: "x" },
    { email: "refund-outsider@example.test", role: "PARENT", passwordHash: "x" },
  ]);
  await FamilyLink.create({ parentId: parent._id, studentId: enrollment.studentId, status: "LINKED", inviteId: id() });
  const payment = await Payment.create({ enrollmentId: enrollment._id, payerUserId: parent._id, gateway: "SANDBOX",
    gatewayReference: "transfer-policy", amount: cls.price, paymentStatus: "COMPLETED" });
  const receipt = await Transaction.create({ transactionType: "ENROLLMENT_PAYMENT", sourceUserId: parent._id,
    relatedEnrollmentId: enrollment._id, relatedPaymentId: payment._id, status: "COMPLETED", amount: cls.price });
  await attachOriginalAccount(payment, receipt, "000011112345");
  const withdrawal = await Payout.create({ teacherId: owner._id, status: "PENDING", amount: toDec(450000),
    bankAccountSnapshot: { bankName: "Test Bank", accountNumber: "123456789", accountHolderName: "TEACHER" } });
  await TeacherEarning.create({ teacherId: owner._id, classId: cls._id, enrollmentId: enrollment._id, payoutId: withdrawal._id,
    status: "AVAILABLE", grossAmount: cls.price, commissionAmount: toDec(50000), netAmount: toDec(450000) });
  await cancelUnderfilledClasses(cls.enrollmentEnd);
  expect((await Payout.findById(withdrawal._id)).status).toBe("HELD_FOR_REVIEW");
  const refund = await RefundCase.findOne({ sourcePaymentId: payment._id });
  const studentUrl = `/api/student/refunds/${refund._id}`;
  const parentUrl = `/api/parent/refund-cases/${refund._id}`;
  const adminUrl = `/api/admin/refunds/${refund._id}`;
  const post = (actor, endpoint, body = {}) => request(app).post(`${adminUrl}/${endpoint}`).set(as(actor)).send(body);
  await request(app).get(studentUrl).set(as(students[0])).expect(403);
  await request(app).get(parentUrl).set(as(outsider)).expect(404);
  await post(students[0], "approve").expect(403);
  await request(app).put(`${studentUrl}/beneficiary`).set(as(students[0]))
    .send({ bankName: "Other Bank", accountNumber: "0000", accountHolderName: "STUDENT 1" }).expect(404);
  const submitted = await request(app).get(parentUrl).set(as(parent)).expect(200);
  expect(JSON.stringify(submitted.body)).not.toContain("000011112345");
  expect(submitted.body.data.beneficiary.accountNumberMasked).toBe("•••• 2345");
  const approves = await Promise.all([admin, financeAdmin].map((actor) => post(actor, "approve")));
  expect(approves.filter(({ status }) => status === 200)).toHaveLength(1);
  const starts = await Promise.all([admin, financeAdmin].map((actor) => post(actor, "transfer-action", { action: "START" })));
  expect(starts.map(({ status }) => status).sort()).toEqual([200, 409]);
  const submitter = starts[0].status === 200 ? admin : financeAdmin;
  const checker = submitter._id.equals(admin._id) ? financeAdmin : admin;
  const checkReference = "REFUND-RETRY-TRACE";
  const check = { checkReference, transferAttemptId: starts.find(({ status }) => status === 200).body.data.transferAttemptId };
  await post(submitter, "transfer-action", { action: "CONFIRMED_NOT_SENT", ...check, note: "Sao kê xác nhận chưa ghi nợ." }).expect(200);
  await post(submitter, "transfer-action", { action: "RETRY", ...check, note: "Kiểm tra lại." }).expect(409);
  await post(checker, "transfer-action", { action: "RETRY", ...check, note: "Đã đối chiếu sao kê." }).expect(200);
  const started = await post(submitter, "transfer-action", { action: "START" }).expect(200);
  const upload = await request(app).post("/api/uploads/private").set(as(submitter)).field("purpose", "REFUND_PROOF")
    .attach("file", Buffer.from("%PDF-1.4\n%%EOF\n"), { filename: "receipt.pdf", contentType: "application/pdf" }).expect(201);
  const proof = { bankReference: "REFUND-PROOF-TEST", transferProofImage: upload.body.data.storageKey, autoVerify: true,
    transferAttemptId: started.body.data.transferAttemptId };
  const evidence = await post(submitter, "evidence", proof).expect(200);
  expect(evidence.body.data.status).toBe("AWAITING_BANK_VERIFICATION");
  await post(submitter, "verify", { bankReference: proof.bankReference, enforceDifferentAdmin: false }).expect(403);
  const unrelated = await User.create({ email: "independent@example.test", role: "ADMIN", passwordHash: "x" });
  await post(unrelated, "verify", { bankReference: "WRONG" }).expect(409);
  await post(unrelated, "verify", { bankReference: proof.bankReference }).expect(200);
  expect(await Transaction.countDocuments({ relatedPaymentId: payment._id, transactionType: "REFUND", status: "COMPLETED" })).toBe(1);
  expect((await request(app).get(parentUrl).set(as(parent)).expect(200)).body.data.status).toBe("COMPLETED");
  const finances = await request(app).get(`/api/teacher/tuition-refunds?classId=${cls._id}`).set(as(owner)).expect(200);
  expect(finances.body.data).toMatchObject({ paid: 500000, refunded: 500000, pending: 0, remaining: 0 });
  await request(app).get(`/api/teacher/tuition-refunds?classId=${cls._id}`).set(as(otherTeacher)).expect(404);
});

test("preflight reads legacy and managed classes without changing either record", async () => {
  const { cls: legacy } = await seedClass({ minimumEnrollment: null });
  await seedClass({ capacity: 2 });
  expect(await collectPreflight()).toMatchObject({ managed: 1, missingPolicy: 1, invalidRanges: 1 });
  expect((await Class.findById(legacy._id)).status).toBe("OPEN");
  expect(await RefundCase.countDocuments()).toBe(0);
});

test("new registration requires the latest schedule and cannot race past the cutoff", async () => {
  const cutoff = new Date(Date.now() + 30_000);
  const { cls } = await seedClass({ scheduleVersion: 1, enrollmentEnd: cutoff }, new Date(cutoff.getTime() + ENROLLMENT_CUTOFF_MS));
  const course = await Course.create({ title: "Khóa thử", slug: "policy-enrollment", categoryId: cls.categoryId, categoryName: "Test",
    subjectId: cls.subjectId, subjectName: "Math", status: "ACTIVE", createdBy: admin._id });
  await Class.updateOne({ _id: cls._id }, { $set: { courseId: course._id } });
  const enrollUrl = `/api/classes/${cls._id}/enrollments`;
  await request(app).post(enrollUrl).set(as(students[0])).send({ scheduleVersion: 0 }).expect(409);
  const held = await request(app).post(enrollUrl).set(as(students[0])).send({ scheduleVersion: 1 }).expect(201);
  expect(Date.parse(held.body.data.holdExpiresAt) - Date.parse(held.body.data.enrolledAt)).toBe(600_000);
  const justClosed = new Date(Date.now() - 1);
  await Class.updateOne({ _id: cls._id }, { $set: { enrollmentEnd: justClosed } });
  const [result] = await Promise.all([
    request(app).post(enrollUrl).set(as(students[1])).send({ scheduleVersion: 1 }),
    cancelUnderfilledClasses(justClosed),
  ]);
  expect(result.status).toBeGreaterThanOrEqual(400);
  expect(await Enrollment.countDocuments({ classId: cls._id, studentId: students[1]._id })).toBe(0);
});

test("acceptance at the exact deadline loses to expiry; a learner without verified financial authority retains the seat", async () => {
  const { cls, lesson } = await seedClass({ enrolledCount: 1 }, requestWindowKickoff());
  const enrollment = await enroll(cls, "CONFIRMED", "FREE", students[0]._id);
  const plan = await choose(owner, cls, { action: "RESCHEDULE", proposedStartDate: rescheduleDate(lesson.startDatetime), reason: "Bổ sung học viên" }).expect(200);
  await review(admin, cls, plan.body.data.plan._id, { decision: "APPROVE" }).expect(200);
  const consent = await ClassScheduleConsent.findOne({ enrollmentId: enrollment._id });
  const [answer] = await Promise.allSettled([
    respond(students[0]._id, consent._id, { version: 1, decision: "ACCEPTED" }, consent.respondBy),
    runScheduleConfirmations(consent.respondBy),
  ]);
  expect(answer).toMatchObject({ status: "rejected", reason: { code: "SCHEDULE_CONSENT_UNAVAILABLE" } });
  expect((await ClassScheduleConsent.findById(consent._id)).status).toBe("RETAINED");
  expect((await Class.findById(cls._id)).enrolledCount).toBe(1);
  expect(await RefundCase.countDocuments({ relatedClassId: cls._id })).toBe(0);
});

test("a review requested at the old cutoff cannot race the cron into publishing a cancelled schedule", async () => {
  const { cls, lesson } = await seedClass({}, requestWindowKickoff());
  const selected = await choose(owner, cls, { action: "RESCHEDULE", proposedStartDate: rescheduleDate(lesson.startDatetime), reason: "Bổ sung học viên" }).expect(200);
  const [reviewed, swept] = await Promise.allSettled([
    reviewEnrollmentPlan(admin._id, cls._id, selected.body.data.plan._id, { decision: "APPROVE" }, cls.enrollmentEnd),
    cancelUnderfilledClasses(cls.enrollmentEnd),
  ]);
  expect(reviewed).toMatchObject({ status: "rejected", reason: { code: "CLASS_ENROLLMENT_PLAN_UNAVAILABLE" } });
  expect(swept).toEqual({ status: "fulfilled", value: [String(cls._id)] });
  expect(await ClassScheduleChange.countDocuments({ classId: cls._id })).toBe(0);
  expect((await Session.findById(lesson._id)).status).toBe("CANCELLED");
});

test("concurrent withdrawal and class refund leave no payable request for the cancelled earning", async () => {
  const { cls } = await seedClass({ enrolledCount: 1 });
  const enrollment = await enroll(cls, "CONFIRMED", "DIRECT_PAYMENT", students[0]._id);
  await Payment.create({ enrollmentId: enrollment._id, payerUserId: enrollment.studentId,
    gateway: "SANDBOX", gatewayReference: "payout-race", amount: cls.price, paymentStatus: "COMPLETED" });
  const earning = await TeacherEarning.create({ teacherId: owner._id, enrollmentId: enrollment._id, classId: cls._id,
    status: "AVAILABLE", grossAmount: cls.price, commissionAmount: toDec(50000), netAmount: toDec(450000) });
  await User.updateOne({ _id: owner._id }, { $set: { "teacherProfile.bankAccount": verifiedBankAccount("TEST TEACHER") } });
  await Promise.allSettled([
    requestPayout(owner._id, {}, { now: new Date("2026-12-07T02:00:00Z") }),
    cancelUnderfilledClasses(cls.enrollmentEnd),
  ]);
  expect((await TeacherEarning.findById(earning._id)).status).toBe("CANCELLED");
  expect(await RefundCase.countDocuments({ relatedEnrollmentId: enrollment._id })).toBe(1);
  const withdrawals = await Payout.find({ teacherId: owner._id }).lean();
  expect(withdrawals.every(({ status }) => status === "HELD_FOR_REVIEW")).toBe(true);
});

test("an admin opening a refund concurrently with cron cannot reserve the same receipt twice", async () => {
  const { cls } = await seedClass({ enrolledCount: 1 });
  const enrollment = await enroll(cls, "CONFIRMED", "DIRECT_PAYMENT", students[0]._id);
  const payment = await Payment.create({ enrollmentId: enrollment._id, payerUserId: enrollment.studentId,
    gateway: "SANDBOX", gatewayReference: "manual-refund-race", amount: cls.price, paymentStatus: "COMPLETED" });
  await Promise.all([
    createRefundCase({ sourcePaymentId: payment._id, reason: "OTHER", beneficiaryBankAccount: {
      bankName: "TEST", accountNumber: "01234567", accountHolderName: "STUDENT",
    } }, { actorId: admin._id, actorRole: "ADMIN" }),
    cancelUnderfilledClasses(cls.enrollmentEnd),
  ]);
  expect(await RefundCase.countDocuments({ sourcePaymentId: payment._id })).toBe(1);
  expect((await Class.findById(cls._id)).status).toBe("CANCELLED");
});
