const mongoose = require("mongoose");
const request = require("supertest");
const app = require("../src/app");
const {
  Assignment,
  AssignmentSubmission,
  AuditLog,
  BankTransferEvent,
  Category,
  Class,
  Course,
  CoursePricingPolicy,
  Enrollment,
  EnrollmentTransferRequest,
  FamilyInvite,
  FamilyLink,
  Notification,
  Payment,
  PaymentReconciliation,
  RefundCase,
  Scholarship,
  ScholarshipCampaign,
  ScholarshipUsage,
  Session,
  Subject,
  TeacherEarning,
  TeacherSettlement,
  TeacherSubjectAuthorization,
  Transaction,
  User,
} = require("../src/models");
const { connectDB, disconnectDB, clearDB, syncIndexes } = require("./helpers/db");
const { signAccessToken } = require("../src/utils/jwt");
const { signContract } = require("./helpers/contract");
const { cancelUnderfilledClasses } = require("../src/services/classEnrollmentService");
const {
  processExpiredCancellationChoices,
  getTransferOptions,
  confirmTransfer,
  requestCancellationRefund,
} = require("../src/services/enrollmentTransferService");
const paymentService = require("../src/services/paymentService");
const scholarshipPaymentService = require("../src/services/scholarshipPaymentService");
const payos = require("../src/services/payosService");
const refundSourceAccount = require("../src/services/refundSourceAccount");
const tuitionRefund = require("../src/services/studentTuitionRefundService");

const DAY = 24 * 60 * 60 * 1000;
const HOUR = 60 * 60 * 1000;
const RECEIVING_ACCOUNT = "VQR000111222";
const PARENT_BANK_ACCOUNT = "002200009988";
const STUDENT_BANK_ACCOUNT = "003300007766";

const as = (user) => ({ Authorization: `Bearer ${signAccessToken(user)}` });
const toDec = (n) => mongoose.Types.Decimal128.fromString(String(n));
const toNum = (v) => (v == null ? 0 : Number(v.toString()));

describe("Edunity V4 Auto-Cancellation, 48h Transfer & Refund Workflow (Prompt 03)", () => {
  let admin;
  let teacher1;
  let teacher2;
  let category;
  let subject;
  let course1;
  let course2;

  const setFlags = ({ policy = "true", autoCancel = "true" } = {}) => {
    process.env.V4_ENROLLMENT_POLICY_ENABLED = policy;
    process.env.V4_AUTO_CANCEL_48H_ENABLED = autoCancel;
    process.env.ENABLE_PAYMENT_SANDBOX = "true";
    process.env.REAL_LOCAL_RUNTIME = "false";
    process.env.PAYOS_ENABLED = "false";
    process.env.PAYOS_TUITION_ENABLED = "false";
    process.env.PAYOS_WEBHOOK_VERIFY_ONLY = "false";
    process.env.PAYOS_TUITION_CLIENT_ID = "v4-client";
    process.env.PAYOS_TUITION_API_KEY = "v4-api";
    process.env.PAYOS_TUITION_CHECKSUM_KEY = "v4-signing-key";
    process.env.PAYOS_TUITION_EXPECTED_ACCOUNT_NUMBER = RECEIVING_ACCOUNT;
  };

  const seedCatalog = async () => {
    admin = await User.create({ email: "v4p3-admin@test.com", passwordHash: "h", role: "ADMIN", status: "ACTIVE" });
    [teacher1, teacher2] = await User.create([
      {
        email: "v4p3-t1@test.com",
        passwordHash: "h",
        role: "TEACHER",
        status: "ACTIVE",
        teacherProfile: {
          fullName: "Thầy Minh",
          verificationStatus: "VERIFIED",
          verifiedUntil: new Date(Date.now() + 365 * DAY),
        },
      },
      {
        email: "v4p3-t2@test.com",
        passwordHash: "h",
        role: "TEACHER",
        status: "ACTIVE",
        teacherProfile: {
          fullName: "Cô Thảo",
          verificationStatus: "VERIFIED",
          verifiedUntil: new Date(Date.now() + 365 * DAY),
        },
      },
    ]);
    await signContract(teacher1._id, admin._id);
    await signContract(teacher2._id, admin._id);
    category = await Category.create({ name: "Khoa học", slug: `khoa-hoc-${Date.now()}`, createdBy: admin._id });
    subject = await Subject.create({
      categoryId: category._id,
      categoryName: category.name,
      name: "Toán nâng cao",
      slug: `toan-nc-${Date.now()}`,
      createdBy: admin._id,
    });
    [course1, course2] = await Course.create([
      {
        subjectId: subject._id,
        subjectName: subject.name,
        categoryId: category._id,
        categoryName: category.name,
        title: "Đại số 10 V4",
        slug: `dai-so-10-${Date.now()}`,
        level: "BEGINNER",
        status: "ACTIVE",
        createdBy: admin._id,
      },
      {
        subjectId: subject._id,
        subjectName: subject.name,
        categoryId: category._id,
        categoryName: category.name,
        title: "Hình học 10 V4",
        slug: `hinh-hoc-10-${Date.now()}`,
        level: "BEGINNER",
        status: "ACTIVE",
        createdBy: admin._id,
      },
    ]);
    await TeacherSubjectAuthorization.create([
      { teacherId: teacher1._id, subjectId: subject._id, categoryId: category._id, level: "BEGINNER", status: "APPROVED", createdBy: admin._id, approvedBy: admin._id },
      { teacherId: teacher2._id, subjectId: subject._id, categoryId: category._id, level: "BEGINNER", status: "APPROVED", createdBy: admin._id, approvedBy: admin._id },
    ]);
    await CoursePricingPolicy.create({
      policyKey: "GLOBAL:V4P3:ALL:ANY:ANY",
      version: 1,
      name: "V4 Test Policy",
      scopeType: "GLOBAL",
      classType: "ALL",
      allowFree: true,
      minPrice: 0,
      maxPrice: 5000000,
      minSessions: 1,
      maxSessions: 50,
      effectiveFrom: new Date(Date.now() - DAY),
      status: "ACTIVE",
      createdBy: admin._id,
    });
  };

  const makeStudent = (tag, fullName = `Học viên ${tag}`) =>
    User.create({
      email: `${tag}-${Math.random().toString(36).slice(2, 7)}@stu.test`,
      passwordHash: "h",
      role: "STUDENT",
      status: "ACTIVE",
      studentProfile: { fullName },
    });

  const makeParent = (tag, fullName = `Phụ huynh ${tag}`) =>
    User.create({
      email: `${tag}-${Math.random().toString(36).slice(2, 7)}@par.test`,
      passwordHash: "h",
      role: "PARENT",
      status: "ACTIVE",
      parentProfile: { fullName },
    });

  const linkParent = async (parent, student) => {
    const invite = await FamilyInvite.create({
      parentId: parent._id,
      expiresAt: new Date(Date.now() + 3600_000),
      codeDigest: `c-${Math.random()}`,
      tokenDigest: `t-${Math.random()}`,
      consumed: true,
    });
    return FamilyLink.create({
      studentId: student._id,
      parentId: parent._id,
      inviteId: invite._id,
      status: "LINKED",
      respondedAt: new Date(),
    });
  };

  const makeV4Class = async (options = {}) => {
    const {
      teacher = teacher1,
      course = course1,
      className = "Lớp V4 Test",
      classType = "PAID",
      price = 500000,
      capacity = 20,
      minimumEnrollment = 5,
      enrollmentPolicyVersion = "V4",
      isDemo = false,
      status = "OPEN",
    } = options;
    const enrollmentEnd = Object.prototype.hasOwnProperty.call(options, "enrollmentEnd")
      ? options.enrollmentEnd
      : Object.prototype.hasOwnProperty.call(options, "startDate")
        ? new Date(options.startDate.getTime() - DAY)
        : new Date(Date.now() + 2 * DAY);
    const startDate = Object.prototype.hasOwnProperty.call(options, "startDate")
      ? options.startDate
      : new Date(enrollmentEnd.getTime() + DAY);
    const endDate = Object.prototype.hasOwnProperty.call(options, "endDate")
      ? options.endDate
      : new Date(startDate.getTime() + 7 * DAY);
    const cls = await Class.create({
      courseId: course._id,
      courseTitle: course.title,
      teacherId: teacher._id,
      teacherName: teacher.teacherProfile?.fullName || "Giáo viên",
      categoryId: category._id,
      subjectId: subject._id,
      className,
      classType,
      price: toDec(classType === "FREE" ? 0 : price),
      capacity,
      minimumEnrollment: isDemo ? null : minimumEnrollment,
      enrollmentPolicyVersion,
      isDemo,
      status,
      enrollmentStart: new Date(Date.now() - DAY),
      enrollmentEnd,
      startDate,
      endDate,
      schedule: [{ dayOfWeek: 2, startTime: "19:00", endTime: "21:00" }],
      enrolledCount: 0,
    });
    await Session.create({
      classId: cls._id,
      className: cls.className,
      teacherId: teacher._id,
      title: "Buổi 1",
      sessionNumber: 1,
      startDatetime: startDate,
      endDatetime: new Date(startDate.getTime() + 2 * HOUR),
      status: "SCHEDULED",
      roomState: "NOT_OPEN",
    });
    return cls;
  };

  // Keep test schedules consistent with the production rule: enrollment closes 24h before the real first session.
  const setClassEnrollmentCutoff = async (cls, cutoff) => {
    const sessions = await Session.find({ classId: cls._id }).sort({ startDatetime: 1 }).lean();
    const firstSessionStart = new Date(cutoff.getTime() + DAY);
    const shiftMs = firstSessionStart.getTime() - new Date(sessions[0].startDatetime).getTime();
    for (const session of sessions) {
      await Session.updateOne(
        { _id: session._id },
        {
          $set: {
            startDatetime: new Date(new Date(session.startDatetime).getTime() + shiftMs),
            endDatetime: new Date(new Date(session.endDatetime).getTime() + shiftMs),
          },
        }
      );
    }
    await Class.updateOne(
      { _id: cls._id },
      {
        $set: {
          enrollmentEnd: cutoff,
          startDate: firstSessionStart,
          ...(sessions.length > 0
            ? { endDate: new Date(new Date(sessions[sessions.length - 1].endDatetime).getTime() + shiftMs) }
            : {}),
        },
      }
    );
  };

  const confirmCashEnrollment = async ({
    student,
    payer = student,
    cls,
    amount = null,
    bankAcc = payer.role === "PARENT" ? PARENT_BANK_ACCOUNT : STUDENT_BANK_ACCOUNT,
  }) => {
    const res = await request(app).post(`/api/classes/${cls._id}/enrollments`).set(as(student));
    expect(res.statusCode).toBe(201);
    const enrollmentId = res.body.data._id || res.body.data.id;
    const payAmt = amount !== null ? amount : toNum(cls.price);

    const payment = await paymentService.createTuitionPaymentIntent(student._id, enrollmentId, payer._id);
    const paymentId = payment.paymentId || payment._id;
    const orderCode = payment.orderCode || Math.floor(100000000 + Math.random() * 899999999);
    const linkId = payment.paymentLinkId || `pl_${enrollmentId}_${Date.now()}`;
    await Payment.updateOne(
      { _id: paymentId },
      { $set: { provider: "PAYOS", channelKey: "TUITION", orderCode, paymentLinkId: linkId, amount: toDec(payAmt) } }
    );
    const evt = await BankTransferEvent.create({
      provider: "PAYOS",
      channelKey: "TUITION",
      purpose: "TUITION",
      linkedPaymentId: paymentId,
      paymentLinkId: linkId,
      orderCode,
      providerReference: `FT-${orderCode}`,
      providerEventCode: "00",
      amount: toDec(payAmt),
      currency: "VND",
      eventStatus: "DISPATCHED",
      dispatchStatus: "DISPATCHED",
      fingerprint: `fp-${orderCode}-${Math.random()}`,
      sourceAccountCipher: refundSourceAccount.encode({
        counterAccountBankId: "970422",
        counterAccountNumber: bankAcc,
        counterAccountName: payer.role === "PARENT" ? "NGUYEN PHU HUYNH" : "NGUYEN HOC VIEN",
      }),
    });

    const hook = await paymentService.processWebhook(payment.gatewayReference, "SUCCESS");
    expect(hook.result).toBe("PAYMENT_SUCCESS");
    // Attach verified bank event to ENROLLMENT_PAYMENT receipt for source account verification
    await Transaction.updateOne(
      { relatedPaymentId: paymentId, transactionType: "ENROLLMENT_PAYMENT" },
      { $set: { relatedBankEventId: evt._id } }
    );
    const enrollment = await Enrollment.findById(enrollmentId).lean();
    const updatedPayment = await Payment.findById(paymentId).lean();
    return { enrollment, payment: updatedPayment, event: evt };
  };

  const makeScholarship = async ({ student, amount = 500000, scopeCourseIds = [], expiresAt = null } = {}) => {
    const campaign = await ScholarshipCampaign.create({
      createdBy: admin._id,
      title: `Chiến dịch HB ${Math.random().toString(36).slice(2, 6)}`,
      targetBudget: toDec(amount * 5),
      fundedAmount: toDec(amount * 5),
      allocatedAmount: toDec(amount),
      usedAmount: toDec(0),
      expectedSlots: 5,
      awardAmountPerStudent: toDec(amount),
      status: "OPEN_FOR_FUNDING",
      verificationWorkflow: "LEGACY_DIRECT",
      scope: { courseIds: scopeCourseIds },
      fundingStart: new Date(Date.now() - DAY),
      fundingEnd: new Date(Date.now() + 30 * DAY),
    });
    const scholarship = await Scholarship.create({
      campaignId: campaign._id,
      applicationId: new mongoose.Types.ObjectId(),
      studentId: student._id,
      allocatedAmount: toDec(amount),
      remainingAmount: toDec(amount),
      benefitScope: scopeCourseIds.length > 0 ? "CAMPAIGN_SCOPE" : "ALL_COURSES",
      validFrom: new Date(Date.now() - DAY),
      expiresAt,
      status: "ACTIVE",
    });
    return { campaign, scholarship };
  };

  beforeAll(async () => {
    await connectDB();
    await syncIndexes();
  });

  afterAll(async () => {
    payos.resetPayosClient();
    await disconnectDB();
  });

  beforeEach(async () => {
    await clearDB();
    setFlags({ policy: "true", autoCancel: "true" });
    await seedCatalog();
  });

  // ---------------------------------------------------------------------------
  // SCENARIOS 1..6: Auto-cancellation bounds, V3 & Demo isolation, 48h window hold
  // ---------------------------------------------------------------------------
  test("Scenarios 1-6: V4 auto-cancels <5 (even with PENDING_PAYMENT holds), leaves >=5 / V3 / Demo intact, holds refunds & earnings in 48h", async () => {
    const cutoffOpen = new Date(Date.now() + DAY);
    const cutoffPast = new Date(Date.now() - HOUR);
    const futureStart = new Date(Date.now() + 2 * DAY);

    // Class underfilled (4 CONFIRMED + 2 PENDING_PAYMENT -> < 5 CONFIRMED!)
    const v4Under = await makeV4Class({ className: "V4 Thiếu 4/5", enrollmentEnd: cutoffOpen, startDate: futureStart });
    // Class ready (5 CONFIRMED -> must stay OPEN!)
    const v4Ready = await makeV4Class({ className: "V4 Đủ 5/5", enrollmentEnd: cutoffOpen, startDate: futureStart });
    // V3 legacy class with 3 CONFIRMED (min 3 -> stays OPEN!)
    const v3Class = await makeV4Class({
      className: "V3 Cũ 3/3",
      enrollmentPolicyVersion: "V3",
      minimumEnrollment: 3,
      enrollmentEnd: cutoffOpen,
      startDate: futureStart,
    });
    // Demo class with 0 confirmed (must NOT cancel!)
    const demoClass = await makeV4Class({
      className: "Demo Showcase",
      classType: "FREE",
      isDemo: true,
      enrollmentEnd: cutoffOpen,
      startDate: futureStart,
    });

    const students = await Promise.all(Array.from({ length: 14 }, (_, i) => makeStudent(`s${i}`)));
    const { scholarship: schFull } = await makeScholarship({ student: students[0], amount: 500000 });
    // Enrollment 0: 100% SCHOLARSHIP on v4Under
    const eSchRes = await request(app).post(`/api/classes/${v4Under._id}/enrollments`).set(as(students[0])).expect(201);
    await scholarshipPaymentService.payWithScholarship(students[0]._id, eSchRes.body.data._id, schFull._id);
    // Enrollments 1..3: CASH on v4Under
    await confirmCashEnrollment({ student: students[1], cls: v4Under });
    await confirmCashEnrollment({ student: students[2], cls: v4Under });
    await confirmCashEnrollment({ student: students[3], cls: v4Under });
    // Two PENDING_PAYMENT holds on v4Under (must NOT count toward 5 confirmed)
    await request(app).post(`/api/classes/${v4Under._id}/enrollments`).set(as(students[4])).expect(201);
    await request(app).post(`/api/classes/${v4Under._id}/enrollments`).set(as(students[5])).expect(201);

    // 5 confirmed on v4Ready
    for (let i = 6; i < 11; i++) {
      await confirmCashEnrollment({ student: students[i], cls: v4Ready });
    }
    // 3 confirmed on v3Class
    for (let i = 11; i < 14; i++) {
      await confirmCashEnrollment({ student: students[i], cls: v3Class });
    }

    await Promise.all([v4Under, v4Ready, v3Class, demoClass].map((cls) => setClassEnrollmentCutoff(cls, cutoffPast)));

    const runTime = new Date();
    const cancelledIds = await cancelUnderfilledClasses(runTime);
    expect(cancelledIds).toEqual([String(v4Under._id)]);

    const updatedUnder = await Class.findById(v4Under._id).lean();
    expect(updatedUnder.status).toBe("CANCELLED");
    expect(updatedUnder.enrolledCount).toBe(0);
    expect(updatedUnder.enrollmentCancellation).toMatchObject({
      reason: "LOW_ENROLLMENT",
      confirmedCount: 4,
      choiceWindowHours: 48,
      mode: "CHOICE_WINDOW",
    });

    // Unstarted sessions cancelled
    const sessions = await Session.find({ classId: v4Under._id }).lean();
    expect(sessions.every((s) => s.status === "CANCELLED")).toBe(true);

    // PENDING_PAYMENT holds cancelled immediately
    const holdEnrollments = await Enrollment.find({ _id: { $in: await Enrollment.find({ classId: v4Under._id, studentId: { $in: [students[4]._id, students[5]._id] } }).distinct("_id") } }).lean();
    expect(holdEnrollments.every((e) => e.enrollmentStatus === "CANCELLED" && e.cancellationChoiceStatus === "NONE")).toBe(true);

    // 4 CONFIRMED enrollments -> CANCELLED + PENDING_CHOICE + 48h deadline
    const confirmedEnrollments = await Enrollment.find({
      classId: v4Under._id,
      studentId: { $in: [students[0]._id, students[1]._id, students[2]._id, students[3]._id] },
    }).lean();
    expect(confirmedEnrollments).toHaveLength(4);
    for (const enr of confirmedEnrollments) {
      expect(enr.enrollmentStatus).toBe("CANCELLED");
      expect(enr.cancellationChoiceStatus).toBe("PENDING_CHOICE");
      expect(new Date(enr.cancellationChoiceDeadlineAt).getTime() - runTime.getTime()).toBe(48 * HOUR);
    }

    // TeacherEarnings put on HELD (never CANCELLED or AVAILABLE during 48h!)
    const earnings = await TeacherEarning.find({ classId: v4Under._id }).lean();
    expect(earnings).toHaveLength(4);
    expect(earnings.every((e) => e.status === "HELD" && e.settlementBlockers.includes("V4_CHOICE_WINDOW_PENDING"))).toBe(true);

    // Scenario 6: NO immediate refund or scholarship restoration inside 48h window!
    expect(await RefundCase.countDocuments({ relatedClassId: v4Under._id })).toBe(0);
    expect((await Scholarship.findById(schFull._id).lean()).remainingAmount.toString()).toBe("0");
    expect((await ScholarshipUsage.findOne({ scholarshipId: schFull._id }).lean()).isReverted).toBe(false);

    // Ready V4, V3, and Demo remain OPEN
    expect((await Class.findById(v4Ready._id).lean()).status).toBe("OPEN");
    expect((await Class.findById(v3Class._id).lean()).status).toBe("OPEN");
    expect((await Class.findById(demoClass._id).lean()).status).toBe("OPEN");
  });

  // ---------------------------------------------------------------------------
  // SCENARIOS 7..16: All 5 payment sources + target validation rules
  // ---------------------------------------------------------------------------
  test("Scenarios 7-16 & 30: Transfers preserve Payment, Payer, Scholarship (even expired post-consume), Mixed, Free & enforce target boundaries", async () => {
    const stuSelf = await makeStudent("self");
    const stuParentPaid = await makeStudent("ppaid");
    const parPayer = await makeParent("payer");
    await linkParent(parPayer, stuParentPaid);
    const stuSch = await makeStudent("sch");
    const stuMix = await makeStudent("mix");
    const stuFree = await makeStudent("free");

    const { scholarship: schFull, campaign: fullCampaign } = await makeScholarship({
      student: stuSch,
      amount: 500000,
      scopeCourseIds: [course1._id],
      // Expired right after consume -> 48h transfer still honours consumed credit inside campaign scope
      expiresAt: new Date(Date.now() + 10000),
    });
    const { scholarship: schMix } = await makeScholarship({
      student: stuMix,
      amount: 200000,
      scopeCourseIds: [course1._id],
    });

    const sourcePaid = await makeV4Class({
      className: "Nguồn PAID A",
      price: 500000,
      enrollmentEnd: new Date(Date.now() + DAY),
    });
    const targetPaidNotReady = await makeV4Class({
      className: "Đích PAID B1 (Chưa đủ 5)",
      teacher: teacher2,
      price: 500000,
      startDate: new Date(Date.now() + 4 * DAY),
    });
    const targetPaidReady = await makeV4Class({
      className: "Đích PAID B2 (Đủ 5)",
      teacher: teacher2,
      price: 500000,
      startDate: new Date(Date.now() + 5 * DAY),
    });
    // Populate 5 confirmed students in targetPaidReady so it ranks FIRST!
    for (let i = 0; i < 5; i++) {
      const dummyStu = await makeStudent(`ready${i}`);
      await confirmCashEnrollment({ student: dummyStu, cls: targetPaidReady });
    }

    const wrongCourseTarget = await makeV4Class({ course: course2, className: "Khác khóa", price: 500000 });
    const wrongFeeTarget = await makeV4Class({ className: "Khác học phí", price: 600000 });
    const closedTarget = await makeV4Class({
      className: "Đã đóng",
      price: 500000,
      enrollmentEnd: new Date(Date.now() - 5000),
    });

    const { enrollment: eSelf, payment: pSelf } = await confirmCashEnrollment({ student: stuSelf, cls: sourcePaid });
    const { enrollment: eParent, payment: pParent } = await confirmCashEnrollment({ student: stuParentPaid, payer: parPayer, cls: sourcePaid });
    const eSchPending = await request(app).post(`/api/classes/${sourcePaid._id}/enrollments`).set(as(stuSch));
    await scholarshipPaymentService.payWithScholarship(stuSch._id, eSchPending.body.data._id, schFull._id);
    const eMixPending = await request(app).post(`/api/classes/${sourcePaid._id}/enrollments`).set(as(stuMix));
    await scholarshipPaymentService.payWithScholarship(stuMix._id, eMixPending.body.data._id, schMix._id);
    const { enrollment: eMix, payment: pMix } = await (async () => {
      // Pay remaining 300k for mixed
      const payment = await paymentService.createTuitionPaymentIntent(stuMix._id, eMixPending.body.data._id, stuMix._id);
      await paymentService.processWebhook(payment.gatewayReference, "SUCCESS");
      return { enrollment: await Enrollment.findById(eMixPending.body.data._id).lean(), payment };
    })();

    // Backdate scholarship expiry & source class cutoff before auto-cancel
    await Scholarship.updateOne({ _id: schFull._id }, { $set: { expiresAt: new Date(Date.now() - 5000), status: "EXPIRED" } });
    await setClassEnrollmentCutoff(sourcePaid, new Date(Date.now() - 1000));

    // Cancel sourcePaid via V4 auto-cancel
    await cancelUnderfilledClasses(new Date());

    // Priority check: targetPaidReady (5 confirmed -> readyToStart=true) appears BEFORE targetPaidNotReady
    const optRes = await request(app)
      .get(`/api/student/enrollments/${eSelf._id}/transfer-options`)
      .set(as(stuSelf))
      .expect(200);
    expect(optRes.body.data.items.map((x) => x.classId)).toEqual([
      String(targetPaidReady._id),
      String(targetPaidNotReady._id),
    ]);

    // Scenarios 12, 13, 15, 16 validation rejections
    await request(app).post(`/api/student/enrollments/${eSelf._id}/transfer`).set(as(stuSelf)).send({ targetClassId: wrongCourseTarget._id }).expect(409);
    await request(app).post(`/api/student/enrollments/${eSelf._id}/transfer`).set(as(stuSelf)).send({ targetClassId: wrongFeeTarget._id }).expect(409);
    await request(app).post(`/api/student/enrollments/${eSelf._id}/transfer`).set(as(stuSelf)).send({ targetClassId: closedTarget._id }).expect(409);

    // Pre-enroll stuMix in targetPaidNotReady -> Scenario 16 duplicate enrollment rejection
    await confirmCashEnrollment({ student: stuMix, cls: targetPaidNotReady });
    const dupRes = await request(app).post(`/api/student/enrollments/${eMix._id}/transfer`).set(as(stuMix)).send({ targetClassId: targetPaidNotReady._id });
    expect(dupRes.statusCode).toBe(409);
    expect(dupRes.body.error).toBe("DUPLICATE_ENROLLMENT");

    await ScholarshipCampaign.updateOne({ _id: fullCampaign._id }, {
      $set: { verificationWorkflow: "ORGANIZATION_BASED", "scope.courseIds": [course2._id] },
    });
    await Scholarship.updateOne({ _id: schFull._id }, { $set: { benefitScope: "ALL_COURSES" } });
    const forbidden = await request(app)
      .post(`/api/student/enrollments/${eSchPending.body.data._id}/transfer`)
      .set(as(stuSch)).send({ targetClassId: targetPaidReady._id }).expect(409);
    expect(forbidden.body.code).toBe("CLASS_OUT_OF_SCHOLARSHIP_SCOPE");
    const scopedOptions = await request(app)
      .get(`/api/student/enrollments/${eSchPending.body.data._id}/transfer-options`).set(as(stuSch)).expect(200);
    expect(scopedOptions.body.data.items).toEqual([]);
    await ScholarshipCampaign.updateOne({ _id: fullCampaign._id }, { $set: { "scope.courseIds": [course1._id] } });

    // Execute transfers for all 4 paid types!
    const xSelf = await request(app).post(`/api/student/enrollments/${eSelf._id}/transfer`).set(as(stuSelf)).send({ targetClassId: targetPaidReady._id }).expect(200);
    const xParent = await request(app).post(`/api/student/enrollments/${eParent._id}/transfer`).set(as(stuParentPaid)).send({ targetClassId: targetPaidReady._id }).expect(200);
    const xSch = await request(app).post(`/api/student/enrollments/${eSchPending.body.data._id}/transfer`).set(as(stuSch)).send({ targetClassId: targetPaidReady._id }).expect(200);
    const xMix = await request(app).post(`/api/student/enrollments/${eMix._id}/transfer`).set(as(stuMix)).send({ targetClassId: targetPaidReady._id }).expect(200);

    // Scenario 30: Verify NO duplicate cash Payment or ENROLLMENT_PAYMENT Transaction created!
    expect(await Payment.countDocuments({ enrollmentId: xSelf.body.data.targetEnrollmentId })).toBe(0);
    expect(await Transaction.countDocuments({ relatedPaymentId: pSelf._id, transactionType: "ENROLLMENT_PAYMENT" })).toBe(1);
    expect(await Transaction.countDocuments({ relatedPaymentId: pMix._id, transactionType: "ENROLLMENT_PAYMENT" })).toBe(1);

    // Source earnings cancelled; target earnings created for teacher2 with transfer traceability
    const srcEarningSelf = await TeacherEarning.findOne({ enrollmentId: eSelf._id }).lean();
    const tgtEarningSelf = await TeacherEarning.findOne({ enrollmentId: xSelf.body.data.targetEnrollmentId }).lean();
    expect(srcEarningSelf.status).toBe("CANCELLED");
    expect(srcEarningSelf.settlementBlockers).toContain("TRANSFERRED_OUT");
    expect(tgtEarningSelf.status).toBe("PENDING");
    expect(String(tgtEarningSelf.teacherId)).toBe(String(teacher2._id));
    expect(String(tgtEarningSelf.transferredFromEnrollmentId)).toBe(String(eSelf._id));
    expect(String(tgtEarningSelf.sourcePaymentId)).toBe(String(pSelf._id));

    // Parent payer preserved on transferred enrollment!
    const newParentEnr = await Enrollment.findById(xParent.body.data.targetEnrollmentId).lean();
    expect(String(newParentEnr.tuitionPayerParentId)).toBe(String(parPayer._id));
    expect(String(newParentEnr.sourcePaymentId)).toBe(String(pParent._id));

    // ScholarshipUsage transferred cleanly without double-deduction
    const movedSchUsage = await ScholarshipUsage.findOne({ scholarshipId: schFull._id }).lean();
    expect(String(movedSchUsage.enrollmentId)).toBe(String(xSch.body.data.targetEnrollmentId));
    expect(String(movedSchUsage.originalEnrollmentId)).toBe(String(eSchPending.body.data._id));
    expect(movedSchUsage.isReverted).toBe(false);
    expect(toNum((await ScholarshipCampaign.findById(fullCampaign._id)).usedAmount)).toBe(500000);
    expect(await Transaction.countDocuments({ relatedScholarshipUsageId: movedSchUsage._id, transactionType: "SCHOLARSHIP_USAGE" })).toBe(1);

    // Mixed preserves both cash and scholarship
    const movedMixEnr = await Enrollment.findById(xMix.body.data.targetEnrollmentId).lean();
    expect(toNum(movedMixEnr.amountPaidViaPayment)).toBe(300000);
    expect(toNum(movedMixEnr.amountPaidViaScholarship)).toBe(200000);

    // Scenario 11: FREE class transfer creates zero Payment/RefundCase/TeacherEarning
    const srcFree = await makeV4Class({ className: "Nguồn FREE", classType: "FREE", enrollmentEnd: new Date(Date.now() + DAY) });
    const tgtFree = await makeV4Class({ className: "Đích FREE", classType: "FREE" });
    const freeRes = await request(app).post(`/api/classes/${srcFree._id}/enrollments`).set(as(stuFree)).expect(201);
    const historicalAssignment = await Assignment.create({
      classId: srcFree._id, courseId: srcFree.courseId, teacherId: srcFree.teacherId,
      title: "Bài tập lịch sử", description: "Điểm đã công bố thuộc lớp nguồn.",
      status: "ARCHIVED", maxScore: 20, dueAt: new Date(Date.now() - DAY),
    });
    await AssignmentSubmission.create({
      assignmentId: historicalAssignment._id, classId: srcFree._id, studentId: stuFree._id,
      enrollmentId: freeRes.body.data._id, workStatus: "PUBLISHED",
      score: 16, maxScoreSnapshot: 20, normalizedScore10: 8, publishedAt: new Date(Date.now() - HOUR),
    });
    await setClassEnrollmentCutoff(srcFree, new Date(Date.now() - 1000));
    await cancelUnderfilledClasses(new Date());
    const xFree = await request(app).post(`/api/student/enrollments/${freeRes.body.data._id}/transfer`).set(as(stuFree)).send({ targetClassId: tgtFree._id }).expect(200);
    expect((await Enrollment.findById(xFree.body.data.targetEnrollmentId).lean()).enrollmentStatus).toBe("CONFIRMED");
    expect(await TeacherEarning.countDocuments({ classId: tgtFree._id })).toBe(0);
    const studentSubmissions = await AssignmentSubmission.find({ studentId: stuFree._id }).lean();
    expect(studentSubmissions).toHaveLength(1);
    expect(studentSubmissions[0]).toMatchObject({
      classId: srcFree._id, enrollmentId: new mongoose.Types.ObjectId(freeRes.body.data._id),
      workStatus: "PUBLISHED", score: 16, normalizedScore10: 8,
    });
  });

  // ---------------------------------------------------------------------------
  // SCENARIOS 17..23 & 39: Concurrency races, idempotency, cross-choice locks, deadline enforcement
  // ---------------------------------------------------------------------------
  test("Scenarios 17-23 & 39: Atomic seat contention, concurrent transfer/refund/cron races, idempotency & deadline bypass blocking", async () => {
    const src = await makeV4Class({ className: "Nguồn Concurrency", price: 400000, enrollmentEnd: new Date(Date.now() + DAY) });
    // Target with capacity 5, 4 occupied -> strictly 1 seat left!
    const tgtOneSeat = await makeV4Class({ className: "Đích Còn 1 Chỗ", price: 400000, capacity: 5 });
    for (let i = 0; i < 4; i++) {
      await confirmCashEnrollment({ student: await makeStudent(`occ${i}`), cls: tgtOneSeat });
    }
    const tgtBackup = await makeV4Class({ className: "Đích Dự Phòng", price: 400000, capacity: 10 });

    const contenders = await Promise.all([makeStudent("c1"), makeStudent("c2"), makeStudent("c3"), makeStudent("c4")]);
    const schRace = await makeScholarship({ student: contenders[0], amount: 400000 });
    const e0Res = await request(app).post(`/api/classes/${src._id}/enrollments`).set(as(contenders[0]));
    await scholarshipPaymentService.payWithScholarship(contenders[0]._id, e0Res.body.data._id, schRace.scholarship._id);
    const enr0 = e0Res.body.data;
    const { enrollment: enr1 } = await confirmCashEnrollment({ student: contenders[1], cls: src });
    const { enrollment: enr2 } = await confirmCashEnrollment({ student: contenders[2], cls: src });
    const { enrollment: enr3 } = await confirmCashEnrollment({ student: contenders[3], cls: src });

    await setClassEnrollmentCutoff(src, new Date(Date.now() - 1000));
    await cancelUnderfilledClasses(new Date());

    // Scenario 17 & 39: 3 students race for 1 last seat -> 1 wins, 2 get 409 TARGET_CLASS_FULL & keep PENDING_CHOICE
    const raceResponses = await Promise.all([
      request(app).post(`/api/student/enrollments/${enr0._id}/transfer`).set(as(contenders[0])).send({ targetClassId: tgtOneSeat._id }),
      request(app).post(`/api/student/enrollments/${enr1._id}/transfer`).set(as(contenders[1])).send({ targetClassId: tgtOneSeat._id }),
      request(app).post(`/api/student/enrollments/${enr2._id}/transfer`).set(as(contenders[2])).send({ targetClassId: tgtOneSeat._id }),
    ]);
    const won = raceResponses.filter((r) => r.statusCode === 200);
    const fullErrs = raceResponses.filter((r) => r.statusCode === 409 && r.body.error === "TARGET_CLASS_FULL");
    expect(won).toHaveLength(1);
    expect(fullErrs).toHaveLength(2);
    expect((await Class.findById(tgtOneSeat._id).lean()).enrolledCount).toBe(5);

    // Verify failed student(s) can immediately pick backup class or refund without loss
    const loserIdx = raceResponses.findIndex((r) => r.statusCode === 409);
    const loserStu = contenders[loserIdx];
    const loserEnrId = [enr0._id, enr1._id, enr2._id][loserIdx];
    expect((await Enrollment.findById(loserEnrId).lean()).cancellationChoiceStatus).toBe("PENDING_CHOICE");
    await request(app).post(`/api/student/enrollments/${loserEnrId}/transfer`).set(as(loserStu)).send({ targetClassId: tgtBackup._id }).expect(200);

    // Scenario 20: Repeated identical request (Idempotency-Key + same target) returns 200 without duplicating Enrollment
    const retryRes = await request(app)
      .post(`/api/student/enrollments/${loserEnrId}/transfer`)
      .set(as(loserStu))
      .send({ targetClassId: tgtBackup._id });
    expect(retryRes.statusCode).toBe(200);
    expect(retryRes.body.data.idempotent).toBe(true);
    expect(await Enrollment.countDocuments({ studentId: loserStu._id, classId: tgtBackup._id })).toBe(1);

    // Scenario 21: Request refund AFTER already TRANSFERRED -> 409 CHOICE_ALREADY_RESOLVED
    const postXferRef = await request(app)
      .post(`/api/student/enrollments/${loserEnrId}/cancellation-refund`)
      .set(as(loserStu))
      .send({});
    expect(postXferRef.statusCode).toBe(409);
    expect(postXferRef.body.error).toBe("CHOICE_ALREADY_RESOLVED");

    // Scenario 18: Same student concurrently triggers transfer and refund -> 1 succeeds, 1 rejected
    const [dualXfer, dualRefund] = await Promise.all([
      request(app).post(`/api/student/enrollments/${enr3._id}/transfer`).set(as(contenders[3])).send({ targetClassId: tgtBackup._id }),
      request(app).post(`/api/student/enrollments/${enr3._id}/cancellation-refund`).set(as(contenders[3])).send({ reason: "Hoàn" }),
    ]);
    expect([dualXfer.statusCode, dualRefund.statusCode].sort()).toEqual([200, 409]);
    expect(await EnrollmentTransferRequest.countDocuments({ sourceEnrollmentId: enr3._id, status: "COMPLETED" })).toBe(1);

    // Scenario 22 & 23: Refund chosen -> transfer blocked; overdue deadline rejected directly by backend even if cron has not run!
    const expStu = await makeStudent("exp");
    const src2 = await makeV4Class({ className: "Nguồn Expired Test", price: 300000, enrollmentEnd: new Date(Date.now() + DAY) });
    const tgt2 = await makeV4Class({ className: "Đích Expired Test", price: 300000 });
    const { enrollment: enrExp } = await confirmCashEnrollment({ student: expStu, cls: src2 });
    const { enrollment: enrChosenRef } = await confirmCashEnrollment({ student: await makeStudent("cref"), cls: src2 });
    const { enrollment: enrCronRace } = await confirmCashEnrollment({ student: await makeStudent("rcron"), cls: src2 });
    await setClassEnrollmentCutoff(src2, new Date(Date.now() - 1000));
    await cancelUnderfilledClasses(new Date());

    // Chosen refund -> transfer rejected
    const refOwner = await User.findById(enrChosenRef.studentId).lean();
    await request(app).post(`/api/student/enrollments/${enrChosenRef._id}/cancellation-refund`).set(as(refOwner)).send({}).expect(200);
    const lateXferAfterRef = await request(app).post(`/api/student/enrollments/${enrChosenRef._id}/transfer`).set(as(refOwner)).send({ targetClassId: tgt2._id });
    expect(lateXferAfterRef.statusCode).toBe(409);

    // Simulate deadline expired WITHOUT running cron -> backend directly blocks transfer & manual refund!
    await Enrollment.updateOne({ _id: enrExp._id }, { $set: { cancellationChoiceDeadlineAt: new Date(Date.now() - 5000) } });
    const expiredXfer = await request(app).post(`/api/student/enrollments/${enrExp._id}/transfer`).set(as(expStu)).send({ targetClassId: tgt2._id });
    expect(expiredXfer.statusCode).toBe(409);
    expect(expiredXfer.body.error).toBe("CHOICE_DEADLINE_EXPIRED");
    const expiredRef = await request(app).post(`/api/student/enrollments/${enrExp._id}/cancellation-refund`).set(as(expStu)).send({});
    expect(expiredRef.statusCode).toBe(409);
    expect(expiredRef.body.error).toBe("CHOICE_DEADLINE_EXPIRED");

    // Scenario 19: Cron expiration race vs transfer -> atomic lock guarantees exactly one result
    const raceCronStu = await User.findById(enrCronRace.studentId).lean();
    await Enrollment.updateOne({ _id: enrCronRace._id }, {
      $set: {
        enrollmentStatus: "CANCELLED",
        cancellationChoiceStatus: "PENDING_CHOICE",
        cancellationChoiceDeadlineAt: new Date(Date.now() - 1000),
      },
    });
    const [cronRes, xferAttempt] = await Promise.all([
      processExpiredCancellationChoices(new Date()),
      confirmTransfer(raceCronStu._id, enrCronRace._id, { targetClassId: tgt2._id }, new Date()).catch((e) => e),
    ]);
    expect(cronRes.expiredProcessed).toBeGreaterThanOrEqual(1);
    expect(xferAttempt instanceof Error).toBe(true);
    expect((await Enrollment.findById(enrCronRace._id).lean()).cancellationChoiceStatus).toBe("EXPIRED_AUTO_REFUND");
  });

  // ---------------------------------------------------------------------------
  // SCENARIOS 24..29 & 34..40: Cron auto-refund, mixed restore, late webhook, A->B->C chain, unlinked parent, flag-off
  // ---------------------------------------------------------------------------
  test("Scenarios 24-29 & 34-40: 48h reminders & expiry, A->B->C multi-hop chain, late PayOS webhook, unlinked parent refund recipient, and crash recovery", async () => {
    const stuChain = await makeStudent("chain");
    const parChain = await makeParent("parchain");
    await linkParent(parChain, stuChain);
    const stuLate = await makeStudent("late");
    const stuUnlinked = await makeStudent("unlinked");
    const parUnlinkedPaid = await makeParent("parunlinked");
    const parStillLinked = await makeParent("parother");
    const unlinkedLink = await linkParent(parUnlinkedPaid, stuUnlinked);
    await linkParent(parStillLinked, stuUnlinked);

    const classA = await makeV4Class({ className: "Chuỗi A", price: 500000, enrollmentEnd: new Date(Date.now() + DAY) });
    const classB = await makeV4Class({ className: "Chuỗi B", teacher: teacher2, price: 500000 });
    const classC = await makeV4Class({ className: "Chuỗi C", teacher: teacher1, price: 500000 });

    const { scholarship: schMix } = await makeScholarship({ student: stuChain, amount: 200000 });
    const mixInit = await request(app).post(`/api/classes/${classA._id}/enrollments`).set(as(stuChain)).expect(201);
    await scholarshipPaymentService.payWithScholarship(stuChain._id, mixInit.body.data._id, schMix._id);
    const paymentMix = await paymentService.createTuitionPaymentIntent(stuChain._id, mixInit.body.data._id, parChain._id);
    const paymentMixId = paymentMix.paymentId || paymentMix._id;
    const ordMix = paymentMix.orderCode || 100000901;
    await Payment.updateOne({ _id: paymentMixId }, { $set: { provider: "PAYOS", channelKey: "TUITION", orderCode: ordMix, paymentLinkId: "pl_mix_chain" } });
    const evtMix = await BankTransferEvent.create({
      provider: "PAYOS",
      channelKey: "TUITION",
      purpose: "TUITION",
      linkedPaymentId: paymentMixId,
      paymentLinkId: "pl_mix_chain",
      orderCode: ordMix,
      providerReference: "FT-MIX-CHAIN",
      providerEventCode: "00",
      amount: toDec(300000),
      currency: "VND",
      eventStatus: "DISPATCHED",
      dispatchStatus: "DISPATCHED",
      fingerprint: "fp-mix-chain",
      sourceAccountCipher: refundSourceAccount.encode({
        counterAccountBankId: "970422",
        counterAccountNumber: PARENT_BANK_ACCOUNT,
        counterAccountName: "NGUYEN PHU HUYNH CHAIN",
      }),
    });
    await paymentService.processWebhook(paymentMix.gatewayReference, "SUCCESS");
    await Transaction.updateOne({ relatedPaymentId: paymentMixId, transactionType: "ENROLLMENT_PAYMENT" }, { $set: { relatedBankEventId: evtMix._id } });

    // Scenario 26: Late payment enrollment holds while classA cancels -> webhook arrives AFTER cancellation!
    const lateInit = await request(app).post(`/api/classes/${classA._id}/enrollments`).set(as(stuLate)).expect(201);
    const latePay = await paymentService.createTuitionPaymentIntent(stuLate._id, lateInit.body.data._id, stuLate._id);
    const latePayId = latePay.paymentId || latePay._id;
    await Payment.updateOne({ _id: latePayId }, { $set: { provider: "PAYOS", channelKey: "TUITION", orderCode: 100000902, paymentLinkId: "pl_late_cancel" } });

    // Scenario 38: Parent paid for stuUnlinked, then unlinks!
    const { enrollment: enrUnlinked } = await confirmCashEnrollment({ student: stuUnlinked, payer: parUnlinkedPaid, cls: classA });
    await request(app).delete(`/api/student/family/links/${unlinkedLink._id}`).set(as(stuUnlinked)).expect(200);

    // Auto-cancel classA
    await setClassEnrollmentCutoff(classA, new Date(Date.now() - 1000));
    await cancelUnderfilledClasses(new Date());

    // Scenario 26 & 27: Webhook (idempotent) for stuLate AFTER classA is cancelled -> NO confirm, NO reopen, routes to late refund!
    const lateHook1 = await paymentService.processWebhook(latePay.gatewayReference, "SUCCESS");
    const lateHook2 = await paymentService.processWebhook(latePay.gatewayReference, "SUCCESS");
    expect(lateHook1.result).toBe("LATE_PAYMENT_PENDING_REVIEW");
    expect(lateHook2.result).toBe("IDEMPOTENT");
    expect((await Class.findById(classA._id).lean()).status).toBe("CANCELLED");
    expect((await Enrollment.findById(lateInit.body.data._id).lean()).enrollmentStatus).toBe("CANCELLED");
    expect(await RefundCase.countDocuments({ sourcePaymentId: latePayId, reason: "LATE_PAYMENT_AFTER_CANCELLATION" })).toBe(1);
    expect(await TeacherEarning.countDocuments({ enrollmentId: lateInit.body.data._id })).toBe(0);

    // Scenario 34: 12h and 2h reminders do NOT duplicate when cron runs repeatedly
    const enrMixId = mixInit.body.data._id;
    const deadlineIn11h = new Date(Date.now() + 11 * HOUR);
    await Enrollment.updateOne({ _id: enrMixId }, { $set: { cancellationChoiceDeadlineAt: deadlineIn11h } });
    await processExpiredCancellationChoices(new Date());
    await processExpiredCancellationChoices(new Date());
    expect(await Notification.countDocuments({ userId: stuChain._id, type: "CHOICE_WINDOW_REMINDER" })).toBe(1);

    await Enrollment.updateOne({ _id: enrMixId }, { $set: { cancellationChoiceDeadlineAt: new Date(Date.now() + 90 * 60 * 1000) } });
    await processExpiredCancellationChoices(new Date());
    await processExpiredCancellationChoices(new Date());
    expect(await Notification.countDocuments({ userId: stuChain._id, type: "CHOICE_WINDOW_REMINDER" })).toBe(2);

    // Restore deadline & chain transfer A -> B
    await Enrollment.updateOne({ _id: enrMixId }, { $set: { cancellationChoiceDeadlineAt: new Date(Date.now() + 40 * HOUR) } });
    const hop1 = await request(app).post(`/api/student/enrollments/${enrMixId}/transfer`).set(as(stuChain)).send({ targetClassId: classB._id }).expect(200);
    const enrBId = hop1.body.data.targetEnrollmentId;

    // Scenario 28 & 29: Now classB reaches cutoff with < 5 confirmed -> B cancels, student transfers B -> C, then C cancels and auto-expires after 48h!
    await setClassEnrollmentCutoff(classB, new Date(Date.now() - 1000));
    await cancelUnderfilledClasses(new Date());
    const enrBAfterCancel = await Enrollment.findById(enrBId).lean();
    expect(enrBAfterCancel.cancellationChoiceStatus).toBe("PENDING_CHOICE");
    expect(String(enrBAfterCancel.transferRootEnrollmentId)).toBe(String(enrMixId));

    const hop2 = await request(app).post(`/api/student/enrollments/${enrBId}/transfer`).set(as(stuChain)).send({ targetClassId: classC._id }).expect(200);
    const enrCId = hop2.body.data.targetEnrollmentId;
    expect(String(hop2.body.data.transferRootEnrollmentId)).toBe(String(enrMixId));

    await setClassEnrollmentCutoff(classC, new Date(Date.now() - 1000));
    await cancelUnderfilledClasses(new Date());

    // Scenario 36: Turn OFF V4_AUTO_CANCEL_48H_ENABLED while enrC & enrUnlinked are still PENDING_CHOICE -> must still settle safely!
    setFlags({ policy: "false", autoCancel: "false" });
    await Enrollment.updateMany({ _id: { $in: [enrCId, enrUnlinked._id] } }, { $set: { cancellationChoiceDeadlineAt: new Date(Date.now() - 1000) } });
    await processExpiredCancellationChoices(new Date());

    // Scenario 25: Check MIXED auto-expiry created ONLY 1 RefundCase for 300k, restored 200k scholarship, NO WAITING_PARENT, recipient = parChain!
    const refChain = await RefundCase.find({ sourcePaymentId: paymentMixId, reason: "CLASS_CANCELLED_LOW_ENROLLMENT" }).lean();
    expect(refChain).toHaveLength(1);
    expect(toNum(refChain[0].eligibleAmount)).toBe(300000);
    expect(String(refChain[0].recipientUserId)).toBe(String(parChain._id));
    expect(refChain[0].status).toBe("NEEDS_REVIEW"); // Did NOT wait for WAITING_PARENT!
    expect((await Scholarship.findById(schMix._id).lean()).remainingAmount.toString()).toBe("200000");
    expect((await ScholarshipCampaign.findById(schMix.campaignId).lean()).usedAmount.toString()).toBe("0");

    // Scenarios 38 & 33: Unlinked parent retains payout recipient right on their paid tuition; blocked from child portal; second linked parent CANNOT see unlinked payer's bank info
    const refUnlinked = await RefundCase.findOne({ relatedEnrollmentId: enrUnlinked._id }).lean();
    expect(String(refUnlinked.recipientUserId)).toBe(String(parUnlinkedPaid._id));
    expect(refUnlinked.beneficiaryBankAccount.accountNumber).toBe(PARENT_BANK_ACCOUNT);
    await request(app).get(`/api/parent/children/${stuUnlinked._id}/cancellation-choices`).set(as(parUnlinkedPaid)).expect(404);
    const parentOtherView = await request(app).get(`/api/parent/children/${stuUnlinked._id}/cancellation-choices`).set(as(parStillLinked)).expect(200);
    expect(parentOtherView.body.data.items[0].refundCase.id).toBeNull();

    // Scenario 32: Parent CANNOT confirm transfer or cancellation refund on behalf of child (403)
    const parBlock = await makeParent("parblock");
    await linkParent(parBlock, stuChain);
    await request(app).post(`/api/student/enrollments/${enrCId}/transfer`).set(as(parBlock)).send({ targetClassId: classB._id }).expect(403);
    await request(app).post(`/api/student/enrollments/${enrCId}/cancellation-refund`).set(as(parBlock)).send({}).expect(403);

    // Scenario 31 & Admin endpoint: Parent payment list shows chain cleanly without doubling payment count; Admin monitoring returns accurate KPIs
    const parPayRes = await request(app).get(`/api/parent/children/${stuChain._id}/payments`).set(as(parChain)).expect(200);
    expect(parPayRes.body.data.total).toBe(1);
    const adminMon = await request(app).get("/api/admin/enrollment-transfers").set(as(admin)).expect(200);
    expect(adminMon.body.data.stats.expiredAutoRefundCount).toBeGreaterThanOrEqual(2);
    expect(adminMon.body.data.stats.transferredCount).toBeGreaterThanOrEqual(2);

    // Scenario 35: Crash-recovery sweep fixes a cancelled CHOICE_WINDOW class that has a stranded CONFIRMED enrollment
    setFlags({ policy: "true", autoCancel: "true" });
    await Enrollment.updateOne({ _id: enrUnlinked._id }, { $set: { enrollmentStatus: "CONFIRMED", cancellationChoiceStatus: "NONE" } });
    await cancelUnderfilledClasses(new Date());
    const recoveredEnr = await Enrollment.findById(enrUnlinked._id).lean();
    expect(recoveredEnr.enrollmentStatus).toBe("CANCELLED");
    expect(recoveredEnr.cancellationChoiceStatus).toBe("PENDING_CHOICE");

    // Scenario 37: Voluntary student refund request (studentTuitionRefund) STILL requires WAITING_PARENT!
    const volStu = await makeStudent("vol");
    const volPar = await makeParent("volpar");
    await linkParent(volPar, volStu);
    const openCls = await makeV4Class({ className: "Lớp Voluntary", price: 450000 });
    const { payment: pVol } = await confirmCashEnrollment({ student: volStu, payer: volPar, cls: openCls });
    const volSubmit = await tuitionRefund.submit(volStu._id, pVol._id, { reason: "Xin nghỉ tự nguyện" });
    expect(volSubmit.status).toBe("WAITING_PARENT");
  });
});
