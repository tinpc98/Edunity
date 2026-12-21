const mongoose = require("mongoose");
const request = require("supertest");
const app = require("../src/app");
const {
  User,
  Class,
  TeacherEarning,
  Payout,
  Transaction,
} = require("../src/models");
const {
  connectDB,
  clearDB,
  syncIndexes,
  disconnectDB,
} = require("./helpers/db");
const { seedActorsAndCatalog } = require("./helpers/financialFixtures");
const payoutService = require("../src/services/payoutService");
const settlementService = require("../src/services/settlementService");
const { toDec } = require("../src/utils/money");
const pii = require("../src/utils/pii");
const { signAccessToken } = require("../src/utils/jwt");

// Minimal valid 1x1 PNG buffer (passes magic-byte check)
const VALID_PNG_BUFFER = Buffer.from(
  "89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000a49444154789c63000100000500010d0a2db40000000049454e44ae426082",
  "hex",
);

// Wednesday 10:00 Asia/Ho_Chi_Minh (neither Monday nor Friday)
const WEDNESDAY_VN = new Date("2026-12-23T03:00:00.000Z");
const HA_ID = new mongoose.Types.ObjectId("6b06611f9106f1414bc1970b");

async function seedTeacherWithAvailableEarning(
  teacherId,
  email,
  fullName,
  cls,
  amount = 500000,
) {
  const teacher = await User.create({
    _id: teacherId,
    email,
    passwordHash: "hash",
    role: "TEACHER",
    status: "ACTIVE",
    teacherProfile: {
      fullName,
      verificationStatus: "VERIFIED",
      verifiedUntil: new Date(Date.now() + 90 * 24 * 3600_000),
      bankAccount: {
        bankName: "Vietcombank",
        accountNumberEnc: pii.encrypt("0123456789"),
        accountNumberLast4: "6789",
        accountHolderName: fullName.toUpperCase(),
        status: "VERIFIED",
        submittedAt: new Date(Date.now() - 10 * 24 * 3600_000),
        payoutLockedUntil: new Date(Date.now() - 24 * 3600_000),
      },
    },
  });

  const earning = await TeacherEarning.create({
    teacherId: teacher._id,
    classId: cls._id,
    enrollmentId: new mongoose.Types.ObjectId(),
    grossAmount: toDec(amount),
    commissionRate: toDec(0.1),
    commissionAmount: toDec(amount * 0.1),
    netAmount: toDec(amount * 0.9),
    status: "AVAILABLE",
    availableAt: new Date(Date.now() - 24 * 3600_000),
    payoutId: null,
  });

  return { teacher, earning, netAmount: amount * 0.9 };
}

describe("Scoped Demo Payout Day-Window Bypass (Nguyễn Thu Hà only)", () => {
  const origNodeEnv = process.env.NODE_ENV;
  const origDemoMode = process.env.DEMO_MODE_ENABLED;

  beforeAll(async () => {
    await connectDB();
    await syncIndexes();
  });

  afterEach(async () => {
    process.env.NODE_ENV = origNodeEnv;
    process.env.DEMO_MODE_ENABLED = origDemoMode;
    await clearDB();
  });

  afterAll(async () => {
    process.env.NODE_ENV = origNodeEnv;
    process.env.DEMO_MODE_ENABLED = origDemoMode;
    await disconnectDB();
  });

  test("Allows Nguyễn Thu Hà to withdraw & Admin to complete on Wednesday ONLY when NODE_ENV=development and DEMO_MODE_ENABLED=true", async () => {
    const {
      admin,
      teacher: baseTeacher,
      category,
      course,
      subject,
    } = await seedActorsAndCatalog();
    const cls = await Class.create({
      className: "Ngữ văn 9 Demo Payout",
      classType: "PAID",
      price: toDec(500000),
      courseId: course._id,
      courseTitle: course.title,
      subjectId: subject._id,
      categoryId: category._id,
      teacherId: baseTeacher._id,
      teacherName: "GV Test",
      status: "COMPLETED",
      capacity: 20,
      enrolledCount: 1,
    });

    const ha = await seedTeacherWithAvailableEarning(
      HA_ID,
      "ha-demo@test.local",
      "Nguyễn Thu Hà",
      cls,
      500000,
    );
    const other = await seedTeacherWithAvailableEarning(
      new mongoose.Types.ObjectId(),
      "other-teacher@test.local",
      "Giáo Viên Khác",
      cls,
      500000,
    );

    // 1. Enable development + DEMO_MODE_ENABLED=true
    process.env.NODE_ENV = "development";
    process.env.DEMO_MODE_ENABLED = "true";

    // Settlement summary reports window open with demoBypassActive for Hà, closed for other teacher
    const haSummary = await settlementService.getTeacherSettlementSummary(
      ha.teacher._id,
      { now: WEDNESDAY_VN },
    );
    expect(haSummary.window.isMondayWithdrawalWindow).toBe(true);
    expect(haSummary.window.demoBypassActive).toBe(true);

    const otherSummary = await settlementService.getTeacherSettlementSummary(
      other.teacher._id,
      { now: WEDNESDAY_VN },
    );
    expect(otherSummary.window.isMondayWithdrawalWindow).toBe(false);
    expect(otherSummary.window.demoBypassActive).toBe(false);

    // Other teacher is STILL blocked on Wednesday
    await expect(
      payoutService.requestPayout(
        other.teacher._id,
        { amount: 100000 },
        { now: WEDNESDAY_VN },
      ),
    ).rejects.toMatchObject({ code: "WITHDRAWAL_WINDOW_CLOSED" });

    // Hà cannot withdraw more than available balance (450,000)
    await expect(
      payoutService.requestPayout(
        ha.teacher._id,
        { amount: 999999 },
        { now: WEDNESDAY_VN },
      ),
    ).rejects.toMatchObject({ code: "INSUFFICIENT_AVAILABLE_BALANCE" });

    // Hà CAN withdraw on Wednesday
    const haPayout = await payoutService.requestPayout(
      ha.teacher._id,
      { amount: ha.netAmount },
      { now: WEDNESDAY_VN },
    );
    expect(haPayout.status).toBe("PENDING");

    // Duplicate active request is still blocked
    await expect(
      payoutService.requestPayout(
        ha.teacher._id,
        { amount: 100000 },
        { now: WEDNESDAY_VN },
      ),
    ).rejects.toMatchObject({ code: "EXISTING_ACTIVE_PAYOUT" });

    // Admin approves & completes Hà's payout on Wednesday (not Friday)
    const approved = await payoutService.approvePayout(
      admin._id,
      haPayout.id,
      { note: "Duyệt demo" },
      { now: WEDNESDAY_VN },
    );
    expect(approved.status).toBe("APPROVED");

    const completed = await payoutService.completePayout(
      admin._id,
      haPayout.id,
      { bankReference: "DEMO-REF-2026-001", note: "Chi trả demo bảo vệ" },
      { now: WEDNESDAY_VN },
    );
    expect(completed.status).toBe("COMPLETED");

    // Re-completing same payout is idempotent and does not double-create transactions
    const completedAgain = await payoutService.completePayout(
      admin._id,
      haPayout.id,
      { bankReference: "DEMO-REF-2026-001" },
      { now: WEDNESDAY_VN },
    );
    expect(completedAgain.status).toBe("COMPLETED");

    // Admin completing another teacher's payout on Wednesday is STILL blocked
    const otherPayout = await payoutService.requestPayout(
      other.teacher._id,
      { amount: other.netAmount },
      { now: WEDNESDAY_VN, skipWindowCheck: true },
    );
    await payoutService.approvePayout(
      admin._id,
      otherPayout.id,
      {},
      { now: WEDNESDAY_VN },
    );
    await expect(
      payoutService.completePayout(
        admin._id,
        otherPayout.id,
        { bankReference: "OTHER-REF-001" },
        { now: WEDNESDAY_VN },
      ),
    ).rejects.toMatchObject({ code: "PAYOUT_EXECUTION_WINDOW_CLOSED" });

    // 2. Turn OFF Demo Mode -> Hà is ALSO strictly blocked on Wednesday
    process.env.DEMO_MODE_ENABLED = "false";
    const haSummaryOff = await settlementService.getTeacherSettlementSummary(
      ha.teacher._id,
      { now: WEDNESDAY_VN },
    );
    expect(haSummaryOff.window.isMondayWithdrawalWindow).toBe(false);
    expect(haSummaryOff.window.demoBypassActive).toBe(false);

    await expect(
      payoutService.requestPayout(
        ha.teacher._id,
        { amount: 100000 },
        { now: WEDNESDAY_VN },
      ),
    ).rejects.toMatchObject({ code: "WITHDRAWAL_WINDOW_CLOSED" });

    // Verify helper returns false in production even if DEMO_MODE_ENABLED=true
    expect(
      settlementService.canBypassPayoutDayWindowForTeacher(HA_ID, {
        NODE_ENV: "production",
        DEMO_MODE_ENABLED: "true",
      }),
    ).toBe(false);
  });

  test("Partial & repeated withdrawals from the same earning + full 4-KPI reconciliation + reject release", async () => {
    const {
      admin,
      teacher: baseTeacher,
      category,
      course,
      subject,
    } = await seedActorsAndCatalog();
    const cls = await Class.create({
      className: "Ngữ văn 9 Partial Payout",
      classType: "PAID",
      price: toDec(22222222),
      courseId: course._id,
      courseTitle: course.title,
      subjectId: subject._id,
      categoryId: category._id,
      teacherId: baseTeacher._id,
      teacherName: "GV Test",
      status: "COMPLETED",
      capacity: 20,
      enrolledCount: 1,
    });

    const ha = await seedTeacherWithAvailableEarning(
      HA_ID,
      "ha-partial@test.local",
      "Nguyễn Thu Hà",
      cls,
      22222222,
    );
    // Normalize exact 20,000,000 net on the earning + add 18,000 pending earning
    await TeacherEarning.updateOne(
      { _id: ha.earning._id },
      {
        $set: {
          grossAmount: toDec(22222222),
          commissionAmount: toDec(2222222),
          netAmount: toDec(20000000),
        },
      },
    );
    await TeacherEarning.create({
      teacherId: ha.teacher._id,
      classId: cls._id,
      enrollmentId: new mongoose.Types.ObjectId(),
      grossAmount: toDec(20000),
      commissionRate: toDec(0.1),
      commissionAmount: toDec(2000),
      netAmount: toDec(18000),
      status: "PENDING",
      availableAt: null,
      payoutId: null,
    });

    process.env.NODE_ENV = "development";
    process.env.DEMO_MODE_ENABLED = "true";

    // Initial state
    const s0 = await settlementService.getTeacherSettlementSummary(ha.teacher._id, {
      now: WEDNESDAY_VN,
    });
    expect(s0.summary.totalGross).toBe(22242222);
    expect(s0.summary.totalCommission).toBe(2224222);
    expect(s0.summary.totalNet).toBe(20018000);
    expect(s0.summary.available).toBe(20000000);
    expect(s0.summary.pendingSettlement).toBe(18000);
    expect(s0.summary.inPayout).toBe(0);
    expect(s0.summary.paidOut).toBe(0);
    expect(s0.summary.remainingUnpaid).toBe(20018000);

    // 1. Request partial 5,000,000
    const p1 = await payoutService.requestPayout(
      ha.teacher._id,
      { amount: 5000000 },
      { now: WEDNESDAY_VN },
    );
    const s1 = await settlementService.getTeacherSettlementSummary(ha.teacher._id, {
      now: WEDNESDAY_VN,
    });
    expect(s1.summary.available).toBe(15000000);
    expect(s1.summary.inPayout).toBe(5000000);
    expect(s1.summary.paidOut).toBe(0);
    expect(s1.summary.remainingUnpaid).toBe(20018000);

    // 2. Complete 5,000,000 -> earning stays AVAILABLE with 15,000,000 left
    await payoutService.approvePayout(admin._id, p1.id, {}, { now: WEDNESDAY_VN });
    await payoutService.completePayout(
      admin._id,
      p1.id,
      { bankReference: "PARTIAL-REF-001" },
      { now: WEDNESDAY_VN },
    );

    const s2 = await settlementService.getTeacherSettlementSummary(ha.teacher._id, {
      now: WEDNESDAY_VN,
    });
    expect(s2.summary.available).toBe(15000000);
    expect(s2.summary.inPayout).toBe(0);
    expect(s2.summary.paidOut).toBe(5000000);
    expect(s2.summary.remainingUnpaid).toBe(15018000);

    const earningAfter1 = await TeacherEarning.findById(ha.earning._id).lean();
    expect(earningAfter1.status).toBe("AVAILABLE");
    expect(Number(earningAfter1.paidOutAmount.toString())).toBe(5000000);
    expect(Number(earningAfter1.allocatedAmount.toString())).toBe(0);

    // 3. Re-completing p1 must NOT double-pay or create second transaction
    await payoutService.completePayout(
      admin._id,
      p1.id,
      { bankReference: "PARTIAL-REF-001" },
      { now: WEDNESDAY_VN },
    );
    const txCountAfterDup = await Transaction.countDocuments({
      transactionType: "TEACHER_PAYOUT",
      destinationUserId: ha.teacher._id,
    });
    expect(txCountAfterDup).toBe(1);
    const s2Dup = await settlementService.getTeacherSettlementSummary(ha.teacher._id, {
      now: WEDNESDAY_VN,
    });
    expect(s2Dup.summary.paidOut).toBe(5000000);
    expect(s2Dup.summary.available).toBe(15000000);

    // 4. Request 7,000,000 and REJECT -> exact 7,000,000 released back to available
    const pReject = await payoutService.requestPayout(
      ha.teacher._id,
      { amount: 7000000 },
      { now: WEDNESDAY_VN },
    );
    const sReqRej = await settlementService.getTeacherSettlementSummary(ha.teacher._id, {
      now: WEDNESDAY_VN,
    });
    expect(sReqRej.summary.available).toBe(8000000);
    expect(sReqRej.summary.inPayout).toBe(7000000);

    await payoutService.rejectPayout(admin._id, pReject.id, { note: "Thông tin tạm hoãn" });
    const sAfterRej = await settlementService.getTeacherSettlementSummary(ha.teacher._id, {
      now: WEDNESDAY_VN,
    });
    expect(sAfterRej.summary.available).toBe(15000000);
    expect(sAfterRej.summary.inPayout).toBe(0);
    expect(sAfterRej.summary.paidOut).toBe(5000000);

    // 5. Over-balance withdrawal blocked (> 15,000,000)
    await expect(
      payoutService.requestPayout(
        ha.teacher._id,
        { amount: 15000001 },
        { now: WEDNESDAY_VN },
      ),
    ).rejects.toMatchObject({ code: "INSUFFICIENT_AVAILABLE_BALANCE" });

    // 6. Second & third withdrawals from SAME earning exhaust it cleanly to PAID_OUT
    const p2 = await payoutService.requestPayout(
      ha.teacher._id,
      { amount: 7000000 },
      { now: WEDNESDAY_VN },
    );
    await payoutService.approvePayout(admin._id, p2.id, {}, { now: WEDNESDAY_VN });
    // Duplicate bankReference from p1 must be rejected
    await expect(
      payoutService.completePayout(
        admin._id,
        p2.id,
        { bankReference: "PARTIAL-REF-001" },
        { now: WEDNESDAY_VN },
      ),
    ).rejects.toMatchObject({ code: "DUPLICATE_BANK_REFERENCE" });

    await payoutService.completePayout(
      admin._id,
      p2.id,
      { bankReference: "PARTIAL-REF-002" },
      { now: WEDNESDAY_VN },
    );

    const p3 = await payoutService.requestPayout(
      ha.teacher._id,
      { amount: 8000000 },
      { now: WEDNESDAY_VN },
    );
    await payoutService.approvePayout(admin._id, p3.id, {}, { now: WEDNESDAY_VN });
    await payoutService.completePayout(
      admin._id,
      p3.id,
      { bankReference: "PARTIAL-REF-003" },
      { now: WEDNESDAY_VN },
    );

    const sFinal = await settlementService.getTeacherSettlementSummary(ha.teacher._id, {
      now: WEDNESDAY_VN,
    });
    expect(sFinal.summary.available).toBe(0);
    expect(sFinal.summary.paidOut).toBe(20000000);
    expect(sFinal.summary.remainingUnpaid).toBe(18000);
    const earningFinal = await TeacherEarning.findById(ha.earning._id).lean();
    expect(earningFinal.status).toBe("PAID_OUT");
  });

  test("Multi-earning withdrawal spans multiple earnings accurately", async () => {
    const {
      admin,
      teacher: baseTeacher,
      category,
      course,
      subject,
    } = await seedActorsAndCatalog();
    const cls = await Class.create({
      className: "Multi Earning Class",
      classType: "PAID",
      price: toDec(500000),
      courseId: course._id,
      courseTitle: course.title,
      subjectId: subject._id,
      categoryId: category._id,
      teacherId: baseTeacher._id,
      teacherName: "GV Test",
      status: "COMPLETED",
      capacity: 20,
      enrolledCount: 2,
    });

    const teacherObj = await seedTeacherWithAvailableEarning(
      new mongoose.Types.ObjectId(),
      "multi@test.local",
      "GV Multi",
      cls,
      400000, // net 360,000
    );
    const secondEarning = await TeacherEarning.create({
      teacherId: teacherObj.teacher._id,
      classId: cls._id,
      enrollmentId: new mongoose.Types.ObjectId(),
      grossAmount: toDec(500000),
      commissionRate: toDec(0.1),
      commissionAmount: toDec(50000),
      netAmount: toDec(450000),
      status: "AVAILABLE",
      availableAt: new Date(Date.now() - 12 * 3600_000),
      payoutId: null,
    });

    // Request 500,000 across 360,000 + 450,000 = 810,000
    const payout = await payoutService.requestPayout(
      teacherObj.teacher._id,
      { amount: 500000 },
      { skipWindowCheck: true },
    );
    expect(payout.allocations).toHaveLength(2);
    expect(Number(payout.allocations[0].amount.toString())).toBe(360000);
    expect(Number(payout.allocations[1].amount.toString())).toBe(140000);

    await payoutService.approvePayout(admin._id, payout.id, {});
    await payoutService.completePayout(
      admin._id,
      payout.id,
      { bankReference: "MULTI-REF-001" },
      { skipWindowCheck: true },
    );

    const e1 = await TeacherEarning.findById(teacherObj.earning._id).lean();
    const e2 = await TeacherEarning.findById(secondEarning._id).lean();
    expect(e1.status).toBe("PAID_OUT");
    expect(Number(e1.paidOutAmount.toString())).toBe(360000);
    expect(e2.status).toBe("AVAILABLE");
    expect(Number(e2.paidOutAmount.toString())).toBe(140000);

    const summary = await settlementService.getTeacherSettlementSummary(teacherObj.teacher._id);
    expect(summary.summary.paidOut).toBe(500000);
    expect(summary.summary.available).toBe(310000);
    expect(summary.summary.remainingUnpaid).toBe(310000);
  });

  test("History API sync + private PAYOUT_PROOF upload & RBAC signed URL access", async () => {
    const {
      admin,
      teacher: baseTeacher,
      category,
      course,
      subject,
    } = await seedActorsAndCatalog();
    const cls = await Class.create({
      className: "Proof & History Sync Class",
      classType: "PAID",
      price: toDec(1000000),
      courseId: course._id,
      courseTitle: course.title,
      subjectId: subject._id,
      categoryId: category._id,
      teacherId: baseTeacher._id,
      teacherName: "GV Test",
      status: "COMPLETED",
      capacity: 20,
      enrolledCount: 1,
    });

    const ha = await seedTeacherWithAvailableEarning(
      HA_ID,
      "ha-proof@test.local",
      "Nguyễn Thu Hà",
      cls,
      1000000,
    );
    const otherTeacher = await seedTeacherWithAvailableEarning(
      new mongoose.Types.ObjectId(),
      "other-proof@test.local",
      "GV Khác",
      cls,
      1000000,
    );

    process.env.NODE_ENV = "development";
    process.env.DEMO_MODE_ENABLED = "true";

    const adminToken = signAccessToken(admin);
    const haToken = signAccessToken(ha.teacher);
    const otherToken = signAccessToken(otherTeacher.teacher);

    // 1. Teacher cannot upload PAYOUT_PROOF
    const teacherUploadRes = await request(app)
      .post("/api/uploads/private")
      .set("Authorization", `Bearer ${haToken}`)
      .field("purpose", "PAYOUT_PROOF")
      .attach("file", VALID_PNG_BUFFER, { filename: "proof.png", contentType: "image/png" });
    expect(teacherUploadRes.status).toBe(403);

    // 2. Admin cannot upload invalid non-image file for PAYOUT_PROOF
    const badFileRes = await request(app)
      .post("/api/uploads/private")
      .set("Authorization", `Bearer ${adminToken}`)
      .field("purpose", "PAYOUT_PROOF")
      .attach("file", Buffer.from("not-an-image"), { filename: "bad.txt", contentType: "text/plain" });
    expect(badFileRes.status).toBe(400);

    // 3. Admin uploads valid PNG proof
    const uploadRes = await request(app)
      .post("/api/uploads/private")
      .set("Authorization", `Bearer ${adminToken}`)
      .field("purpose", "PAYOUT_PROOF")
      .attach("file", VALID_PNG_BUFFER, { filename: "receipt.png", contentType: "image/png" });
    expect(uploadRes.status).toBe(201);
    const proofDocumentKey = uploadRes.body?.data?.storageKey;
    expect(typeof proofDocumentKey).toBe("string");
    expect(proofDocumentKey).toContain("PAYOUT_PROOF");

    // 4. Create, approve & complete payout with proofDocumentKey
    const payout = await payoutService.requestPayout(
      ha.teacher._id,
      { amount: 500000 },
      { now: WEDNESDAY_VN },
    );
    await payoutService.approvePayout(admin._id, payout.id, {}, { now: WEDNESDAY_VN });
    const completed = await payoutService.completePayout(
      admin._id,
      payout.id,
      {
        bankReference: "PROOF-REF-2026-01",
        proofDocumentKey,
        note: "Đã chuyển khoản có ảnh biên lai",
      },
      { now: WEDNESDAY_VN },
    );
    expect(completed.status).toBe("COMPLETED");
    expect(completed.bankTransferProof.proofDocumentKey).toBe(proofDocumentKey);

    // 5. History sync: GET /api/teacher/payouts returns array with matching payout & no stray numeric root keys
    const teacherHistoryRes = await request(app)
      .get("/api/teacher/payouts")
      .set("Authorization", `Bearer ${haToken}`);
    expect(teacherHistoryRes.status).toBe(200);
    expect(Array.isArray(teacherHistoryRes.body.data)).toBe(true);
    expect(teacherHistoryRes.body.data).toHaveLength(1);
    expect(teacherHistoryRes.body["0"]).toBeUndefined();
    expect(teacherHistoryRes.body.data[0].bankTransferProof.proofDocumentKey).toBe(proofDocumentKey);

    const adminHistoryRes = await request(app)
      .get("/api/admin/payouts?status=COMPLETED")
      .set("Authorization", `Bearer ${adminToken}`);
    expect(adminHistoryRes.status).toBe(200);
    expect(adminHistoryRes.body.data.items.some((p) => String(p._id) === String(payout._id))).toBe(true);

    // 6. RBAC on private PAYOUT_PROOF signed URL
    const adminSignedRes = await request(app)
      .post("/api/files/signed-url")
      .set("Authorization", `Bearer ${adminToken}`)
      .send({ storageKey: proofDocumentKey });
    expect(adminSignedRes.status).toBe(200);
    expect(adminSignedRes.body?.data?.url).toContain("/api/files/");

    const ownerTeacherSignedRes = await request(app)
      .post("/api/files/signed-url")
      .set("Authorization", `Bearer ${haToken}`)
      .send({ storageKey: proofDocumentKey });
    expect(ownerTeacherSignedRes.status).toBe(200);
    expect(ownerTeacherSignedRes.body?.data?.url).toContain("/api/files/");

    const otherTeacherSignedRes = await request(app)
      .post("/api/files/signed-url")
      .set("Authorization", `Bearer ${otherToken}`)
      .send({ storageKey: proofDocumentKey });
    expect([403, 404]).toContain(otherTeacherSignedRes.status);
  });
});
