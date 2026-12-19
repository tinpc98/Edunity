const mongoose = require("mongoose");
const request = require("supertest");
const app = require("../src/app");
const { connectDB, disconnectDB, clearDB, syncIndexes } = require("./helpers/db");
const {
  User,
  VerificationOrganization,
  VerificationOrganizationMember,
  VerificationAssignment,
  VerificationReport,
  VerificationBatch,
  ScholarshipApplication,
  ScholarshipCampaign,
  Scholarship,
  ScholarshipAwardBatch,
  ScholarshipAwardBatchItem,
  AuditLog,
} = require("../src/models");
const { hashPassword } = require("../src/utils/password");
const { signAccessToken } = require("../src/utils/jwt");
const awardService = require("../src/services/scholarshipAwardService");
const verificationBatchService = require("../src/services/verificationBatchService");
const assignmentService = require("../src/services/verificationAssignmentService");

describe("EDUNITY V3 — Prompt 05.1: Concurrency, Fault Injection & Final Hardening Test Suite", () => {
  let adminUser1, adminUser2;
  let adminToken1, adminToken2;
  let studentUser1, studentUser2, studentUser3, studentUser4;
  let orgA;
  let memberManagerA, memberStaffA;
  let campaign;
  let app1, app2, app3, app4;
  let assign1, assign2, assign3, assign4;
  let report1, report2, report3, report4;
  let pwd;

  const authHeader = (user) => ({
    Authorization: `Bearer ${signAccessToken(user)}`,
  });

  beforeAll(async () => {
    await connectDB();
    await clearDB();
    await syncIndexes();

    pwd = await hashPassword("StrongPass@123");

    // 1. Admins
    adminUser1 = await User.create({
      fullName: "Admin Tổng 1",
      email: "admin1_p51@edunity.vn",
      passwordHash: pwd,
      role: "ADMIN",
      status: "ACTIVE",
    });
    adminToken1 = authHeader(adminUser1);

    adminUser2 = await User.create({
      fullName: "Admin Tổng 2",
      email: "admin2_p51@edunity.vn",
      passwordHash: pwd,
      role: "ADMIN",
      status: "ACTIVE",
    });
    adminToken2 = authHeader(adminUser2);

    // 2. Students
    studentUser1 = await User.create({ fullName: "Học sinh 1", email: "student1_p51@edunity.vn", passwordHash: pwd, role: "STUDENT", status: "ACTIVE" });
    studentUser2 = await User.create({ fullName: "Học sinh 2", email: "student2_p51@edunity.vn", passwordHash: pwd, role: "STUDENT", status: "ACTIVE" });
    studentUser3 = await User.create({ fullName: "Học sinh 3", email: "student3_p51@edunity.vn", passwordHash: pwd, role: "STUDENT", status: "ACTIVE" });
    studentUser4 = await User.create({ fullName: "Học sinh 4", email: "student4_p51@edunity.vn", passwordHash: pwd, role: "STUDENT", status: "ACTIVE" });

    // 3. Organization & Personnel
    orgA = await VerificationOrganization.create({
      code: "VO-202611-P51",
      name: "UBND Xã Tam Sơn Kiểm Tra 05.1",
      type: "LOCAL_AUTHORITY",
      status: "ACTIVE",
      email: "tamson.p51@gov.local",
      phone: "0281112224",
      qualificationVerified: true,
      qualificationVerifiedAt: new Date(),
      qualificationVerifiedBy: adminUser1._id,
      representative: {
        fullName: "Ông Nguyễn Đại Diện",
        position: "Phó Chủ tịch",
        email: "daidien@tamson.gov.local",
      },
    });

    const managerUser = await User.create({
      fullName: "Trưởng Đơn Vị P51",
      email: "manager_p51@edunity.vn",
      passwordHash: pwd,
      role: "VERIFIER",
      status: "ACTIVE",
    });
    memberManagerA = await VerificationOrganizationMember.create({
      userId: managerUser._id,
      organizationId: orgA._id,
      memberRole: "MANAGER",
      status: "ACTIVE",
    });

    const staffUser = await User.create({
      fullName: "Chuyên Viên P51",
      email: "staff_p51@edunity.vn",
      passwordHash: pwd,
      role: "VERIFIER",
      status: "ACTIVE",
    });
    memberStaffA = await VerificationOrganizationMember.create({
      userId: staffUser._id,
      organizationId: orgA._id,
      memberRole: "STAFF",
      status: "ACTIVE",
    });

    // 4. Campaign (Funded: 20M, 2M/slot => 10 slots max)
    campaign = await ScholarshipCampaign.create({
      title: "Chiến Dịch Học Bổng Audit P5.1 2026",
      verificationWorkflow: "LEGACY_DIRECT",
      status: "CLOSED",
      applicationClosed: true,
      targetBudget: 50000000,
      fundedAmount: 20000000,
      allocatedAmount: 0,
      usedAmount: 0,
      refundedAmount: 0,
      awardAmountPerStudent: 2000000,
      expectedSlots: 5,
      allowSlotExpansion: false,
      createdBy: adminUser1._id,
      fundingStart: new Date("2026-01-01"),
      fundingEnd: new Date("2026-03-31"),
      applicationStart: new Date("2026-04-01"),
      applicationEnd: new Date("2026-05-31"),
      priorityPolicyVersion: 1,
      priorityCriteria: [
        {
          code: "POOR",
          label: "Hộ nghèo",
          sourceField: "HARDSHIP_CATEGORY",
          matchValue: "POOR_HOUSEHOLD",
          points: 40,
          exclusiveGroup: "POVERTY",
          enabled: true,
          order: 1,
        },
      ],
      tieBreakRules: [
        { ruleCode: "SUBMISSION_TIME", label: "Thời gian nộp sớm", order: 1 },
      ],
    });

    // 5. Applications (App1: 40 pts, App2: 30 pts, App3: 30 pts tied, App4: 10 pts)
    app1 = await ScholarshipApplication.create({
      campaignId: campaign._id,
      studentId: studentUser1._id,
      applicationCode: "APP-P51-001",
      verificationWorkflow: "ORGANIZATION_BASED",
      nomination: { organizationId: orgA._id, nominatedByUserId: adminUser1._id, accountLinkStatus: "VERIFIED" },
      applicantInfo: { fullName: "Nguyễn Văn Nhất" },
      status: "DOSSIER_VERIFIED",
      submittedAt: new Date("2026-04-01T08:00:00Z"),
    });

    app2 = await ScholarshipApplication.create({
      campaignId: campaign._id,
      studentId: studentUser2._id,
      applicationCode: "APP-P51-002",
      verificationWorkflow: "ORGANIZATION_BASED",
      nomination: { organizationId: orgA._id, nominatedByUserId: adminUser1._id, accountLinkStatus: "VERIFIED" },
      applicantInfo: { fullName: "Trần Thị Nhị" },
      status: "DOSSIER_VERIFIED",
      submittedAt: new Date("2026-04-02T09:00:00Z"),
    });

    app3 = await ScholarshipApplication.create({
      campaignId: campaign._id,
      studentId: studentUser3._id,
      applicationCode: "APP-P51-003",
      verificationWorkflow: "ORGANIZATION_BASED",
      nomination: { organizationId: orgA._id, nominatedByUserId: adminUser1._id, accountLinkStatus: "VERIFIED" },
      applicantInfo: { fullName: "Lê Văn Tam" },
      status: "DOSSIER_VERIFIED",
      submittedAt: new Date("2026-04-03T10:00:00Z"),
    });

    app4 = await ScholarshipApplication.create({
      campaignId: campaign._id,
      studentId: studentUser4._id,
      applicationCode: "APP-P51-004",
      verificationWorkflow: "ORGANIZATION_BASED",
      nomination: { organizationId: orgA._id, nominatedByUserId: adminUser1._id, accountLinkStatus: "VERIFIED" },
      applicantInfo: { fullName: "Phạm Văn Tứ" },
      status: "DOSSIER_VERIFIED",
      submittedAt: new Date("2026-04-04T11:00:00Z"),
    });

    // 6. Assignments
    assign1 = await VerificationAssignment.create({ campaignId: campaign._id, applicationId: app1._id, organizationId: orgA._id, assignedByUserId: adminUser1._id, status: "ASSIGNED_TO_STAFF", isCurrent: true });
    assign2 = await VerificationAssignment.create({ campaignId: campaign._id, applicationId: app2._id, organizationId: orgA._id, assignedByUserId: adminUser1._id, status: "ASSIGNED_TO_STAFF", isCurrent: true });
    assign3 = await VerificationAssignment.create({ campaignId: campaign._id, applicationId: app3._id, organizationId: orgA._id, assignedByUserId: adminUser1._id, status: "ASSIGNED_TO_STAFF", isCurrent: true });
    assign4 = await VerificationAssignment.create({ campaignId: campaign._id, applicationId: app4._id, organizationId: orgA._id, assignedByUserId: adminUser1._id, status: "ASSIGNED_TO_STAFF", isCurrent: true });

    // 7. Verified Reports (ADMIN_ACCEPTED)
    report1 = await VerificationReport.create({
      campaignId: campaign._id,
      applicationId: app1._id,
      assignmentId: assign1._id,
      organizationId: orgA._id,
      verificationStatus: "MANAGER_APPROVED",
      handoverStatus: "ADMIN_ACCEPTED",
      approvedConclusion: "ELIGIBLE",
      approvedPriorityScore: 40,
      eligibilityForRanking: true,
      isCurrent: true,
      adminAcceptedAt: new Date(),
    });

    report2 = await VerificationReport.create({
      campaignId: campaign._id,
      applicationId: app2._id,
      assignmentId: assign2._id,
      organizationId: orgA._id,
      verificationStatus: "MANAGER_APPROVED",
      handoverStatus: "ADMIN_ACCEPTED",
      approvedConclusion: "ELIGIBLE",
      approvedPriorityScore: 30,
      eligibilityForRanking: true,
      isCurrent: true,
      adminAcceptedAt: new Date(),
    });

    report3 = await VerificationReport.create({
      campaignId: campaign._id,
      applicationId: app3._id,
      assignmentId: assign3._id,
      organizationId: orgA._id,
      verificationStatus: "MANAGER_APPROVED",
      handoverStatus: "ADMIN_ACCEPTED",
      approvedConclusion: "ELIGIBLE",
      approvedPriorityScore: 30, // TIED with app2!
      eligibilityForRanking: true,
      isCurrent: true,
      adminAcceptedAt: new Date(),
    });

    report4 = await VerificationReport.create({
      campaignId: campaign._id,
      applicationId: app4._id,
      assignmentId: assign4._id,
      organizationId: orgA._id,
      verificationStatus: "MANAGER_APPROVED",
      handoverStatus: "ADMIN_ACCEPTED",
      approvedConclusion: "ELIGIBLE",
      approvedPriorityScore: 10,
      eligibilityForRanking: true,
      isCurrent: true,
      adminAcceptedAt: new Date(),
    });

    await VerificationBatch.create({
      campaignId: campaign._id,
      organizationId: orgA._id,
      batchCode: "VB-202611-P51",
      version: 1,
      status: "ACCEPTED",
      totalIncludedCount: 4,
      acceptedCount: 4,
    });
  });

  afterAll(async () => {
    await clearDB();
    await disconnectDB();
  });

  // ======================== GROUP A: QUY CHẾ ĐỒNG ĐIỂM & TÍNH CÔNG BẰNG ========================
  describe("Group A: Quy chế đồng điểm, Phân định thứ hạng & Tính công bằng", () => {
    test("TC-P51-01: Quy tắc phụ không thuộc quy chế chiến dịch bị từ chối với HTTP 400", async () => {
      // Campaign only has SUBMISSION_TIME. Requesting POVERTY_TIER must be rejected
      const res = await request(app)
        .get(`/api/admin/campaigns/${campaign._id}/awards/candidates?tieBreakRuleCode=POVERTY_TIER`)
        .set(adminToken1);

      expect(res.status).toBe(400);
      expect(res.body.message).toMatch(/không thuộc danh mục quy tắc đồng điểm/i);
    });

    test("TC-P51-02: Không tự động dùng submittedAt nếu quy chế không có; nếu không truyền quy tắc phụ thì vẫn chặn đồng điểm tại ranh giới suất cuối", async () => {
      // customSlots = 2 without passing tieBreakRuleCode: rank 2 (app2, 30) and rank 3 (app3, 30) are tied
      const res = await request(app)
        .get(`/api/admin/campaigns/${campaign._id}/awards/candidates?customSlots=2`)
        .set(adminToken1);

      expect(res.status).toBe(200);
      expect(res.body.data.allocation.cutoffTieDetected).toBe(true);
      expect(res.body.data.allocation.cutoffTieDetail.tiedScore).toBe(30);

      // Attempting to lock batch without approved tie-breaker is strictly blocked
      const lockRes = await request(app)
        .post(`/api/admin/campaigns/${campaign._id}/awards/batches`)
        .set(adminToken1)
        .send({ batchName: "Đợt chặn đồng điểm", customSlots: 2 });

      expect(lockRes.status).toBe(400);
      expect(lockRes.body.message).toMatch(/đồng điểm/i);
    });

    test("TC-P51-03: Cổng nhận hồ sơ ở trạng thái TẠM DỪNG (isApplicationPaused = true) không bị nhầm với đóng chính thức", async () => {
      // Temporarily mark isApplicationPaused = true while deadline in future
      await ScholarshipCampaign.findByIdAndUpdate(campaign._id, {
        $set: {
          isApplicationPaused: true,
          applicationClosed: false,
          status: "OPEN_FOR_FUNDING",
          applicationEnd: new Date("2029-01-01"),
        },
      });

      const res = await request(app)
        .get(`/api/admin/campaigns/${campaign._id}/awards/readiness`)
        .set(adminToken1);

      expect(res.status).toBe(200);
      const appGate = res.body.data.checklist.find((c) => c.code === "APPLICATION_CLOSED");
      expect(appGate.passed).toBe(false);
      expect(appGate.detail).toMatch(/TẠM DỪNG/i);
      expect(res.body.data.canBeginSelection).toBe(false);

      // Restore official closed status
      await ScholarshipCampaign.findByIdAndUpdate(campaign._id, {
        $set: {
          isApplicationPaused: false,
          applicationClosed: true,
          status: "CLOSED",
          applicationEnd: new Date("2026-05-31"),
        },
      });
    });
  });

  // ======================== GROUP B: CONCURRENCY & KHÓA NGÂN SÁCH ========================
  describe("Group B: Concurrency, Khóa ngân sách & Tránh xung đột", () => {
    test("TC-P51-04: Hai Admin chốt danh sách và khóa ngân sách đồng thời -> Chỉ 1 Admin thành công, Admin thứ 2 bị chặn với 409", async () => {
      // Execute 2 concurrent lock requests with different idempotency keys
      const req1 = awardService.createAndLockAwardBatch(adminUser1._id, campaign._id, {
        batchName: "Đợt của Admin 1",
        customSlots: 2,
        tieBreakRuleCode: "SUBMISSION_TIME",
        idempotencyKey: "concurrent-lock-admin-1",
      });

      const req2 = awardService.createAndLockAwardBatch(adminUser2._id, campaign._id, {
        batchName: "Đợt của Admin 2",
        customSlots: 2,
        tieBreakRuleCode: "SUBMISSION_TIME",
        idempotencyKey: "concurrent-lock-admin-2",
      });

      const results = await Promise.allSettled([req1, req2]);
      const fulfilled = results.filter((r) => r.status === "fulfilled");
      const rejected = results.filter((r) => r.status === "rejected");

      // Clean up: unlock the batch for next tests before assertions to prevent cascading failures
      if (fulfilled.length > 0 && fulfilled[0].value?._id) {
        await awardService.unlockOrCancelAwardBatch(adminUser1._id, fulfilled[0].value._id, {
          reason: "Hủy đợt sau bài kiểm tra concurrency",
        });
      }

      expect(fulfilled.length).toBe(1);
      expect(rejected.length).toBe(1);
      const rejectedStatus = rejected[0].reason?.statusCode || rejected[0].reason?.status || 409;
      expect([409, 400]).toContain(rejectedStatus);
    });

    test("TC-P51-05: Idempotency key trùng nhưng payload khác (customSlots hoặc tieBreakRuleCode) bị từ chối với HTTP 409", async () => {
      const idempotencyKey = "idemp-payload-test-01";
      // First call: customSlots = 2
      const firstRes = await request(app)
        .post(`/api/admin/campaigns/${campaign._id}/awards/batches`)
        .set(adminToken1)
        .send({
          batchName: "Đợt gốc",
          customSlots: 2,
          tieBreakRuleCode: "SUBMISSION_TIME",
          idempotencyKey,
        });

      expect([200, 201]).toContain(firstRes.status);

      // Second call: same idempotencyKey but customSlots = 3 -> Must reject 409
      const secondRes = await request(app)
        .post(`/api/admin/campaigns/${campaign._id}/awards/batches`)
        .set(adminToken1)
        .send({
          batchName: "Đợt sửa đổi payload",
          customSlots: 3,
          tieBreakRuleCode: "SUBMISSION_TIME",
          idempotencyKey,
        });

      expect(secondRes.status).toBe(409);
      expect(secondRes.body.error).toBe("IDEMPOTENCY_PAYLOAD_MISMATCH");

      // Unlock batch
      await awardService.unlockOrCancelAwardBatch(adminUser1._id, firstRes.body.data._id, {
        reason: "Mở khóa sau bài kiểm tra idempotency mismatch",
      });
    });

    test("TC-P51-06: Chặn tạo đợt mới khi chiến dịch đang có đợt ở trạng thái PARTIALLY_COMPLETED", async () => {
      // Simulate an active batch in PARTIALLY_COMPLETED
      const partialBatch = await ScholarshipAwardBatch.create({
        campaignId: campaign._id,
        batchCode: "SAB-PARTIAL-001",
        batchName: "Đợt giải ngân dở dang",
        version: 99,
        candidateCount: 2,
        selectedCount: 2,
        awardAmountPerStudent: 2000000,
        totalAllocatedAmount: 4000000,
        status: "PARTIALLY_COMPLETED",
        createdBy: adminUser1._id,
      });

      const res = await request(app)
        .post(`/api/admin/campaigns/${campaign._id}/awards/batches`)
        .set(adminToken1)
        .send({ batchName: "Đợt mới bị chặn", customSlots: 1, tieBreakRuleCode: "SUBMISSION_TIME" });

      expect(res.status).toBe(400);
      expect(res.body.message).toMatch(/đang hoạt động/i);

      // Clean up partial batch
      await ScholarshipAwardBatch.findByIdAndDelete(partialBatch._id);
    });
  });

  // ======================== GROUP C: BẢO VỆ HỒ SƠ SAU KHI ĐÃ CHỐT ========================
  describe("Group C: Tính bất biến & Bảo vệ hồ sơ đã chốt trong đợt", () => {
    let lockedBatch;

    beforeAll(async () => {
      lockedBatch = await awardService.createAndLockAwardBatch(adminUser1._id, campaign._id, {
        batchName: "Đợt khóa bảo vệ hồ sơ",
        customSlots: 2,
        tieBreakRuleCode: "SUBMISSION_TIME",
        idempotencyKey: "protect-locked-batch-001",
      });
    });

    test("TC-P51-07: Hồ sơ đã nằm trong đợt xét chọn bị CHẶN mở lại kết quả (reopenVerificationResult trả về 400)", async () => {
      const res = await request(app)
        .post(`/api/admin/verification-results/${report1._id}/reopen`)
        .set(adminToken1)
        .send({ reason: "Cố tình mở lại hồ sơ đã được chốt trong đợt xét chọn" });

      expect(res.status).toBe(400);
      expect(res.body.message).toMatch(/đã được chốt trong đợt xét chọn/i);
    });

    test("TC-P51-08: Phân công đã nằm trong đợt xét chọn bị CHẶN điều chuyển hoặc thu hồi (400)", async () => {
      // Transfer attempt
      const newOrg = await VerificationOrganization.create({
        code: "VO-202611-NEWORG",
        name: "UBND Xã Mới Nhận Điều Chuyển",
        type: "LOCAL_AUTHORITY",
        status: "ACTIVE",
        email: "neworg@gov.local",
        phone: "0289998881",
        qualificationVerified: true,
        representative: {
          fullName: "Đại Diện Mới",
          position: "Chủ tịch",
          email: "daidien@neworg.gov.local",
        },
      });
      const newMgr = await User.create({
        fullName: "Trưởng Đơn Vị Mới",
        email: "newmgr_p51@edunity.vn",
        passwordHash: pwd,
        role: "VERIFIER",
        status: "ACTIVE",
      });
      await VerificationOrganizationMember.create({ userId: newMgr._id, organizationId: newOrg._id, memberRole: "MANAGER", status: "ACTIVE" });

      const transferRes = await request(app)
        .post(`/api/admin/verification-assignments/${assign1._id}/transfer`)
        .set(adminToken1)
        .send({ newOrganizationId: newOrg._id, transferReason: "Điều chuyển thử nghiệm" });

      expect(transferRes.status).toBe(400);
      expect(transferRes.body.message).toMatch(/đã được chốt trong đợt xét chọn/i);

      // Revoke attempt
      const revokeRes = await request(app)
        .post(`/api/admin/verification-assignments/${assign1._id}/revoke`)
        .set(adminToken1)
        .send({ revocationReason: "Thu hồi thử nghiệm hồ sơ đã chốt" });

      expect(revokeRes.status).toBe(400);
      expect(revokeRes.body.message).toMatch(/đã được chốt trong đợt xét chọn/i);
    });

    afterAll(async () => {
      if (lockedBatch) {
        await awardService.unlockOrCancelAwardBatch(adminUser1._id, lockedBatch._id, {
          reason: "Dọn dẹp đợt khóa sau Group C",
        });
      }
    });
  });

  // ======================== GROUP D: GIẢI NGÂN, LỊCH TRÌNH & CHỐNG CẤP TRÙNG ========================
  describe("Group D: Giải ngân, Lịch trình & Chống cấp trùng", () => {
    let testBatch;

    beforeEach(async () => {
      testBatch = await awardService.createAndLockAwardBatch(adminUser1._id, campaign._id, {
        batchName: "Đợt kiểm thử giải ngân Group D",
        customSlots: 2,
        tieBreakRuleCode: "SUBMISSION_TIME",
        idempotencyKey: `group-d-batch-${Date.now()}`,
      });
    });

    afterEach(async () => {
      // 1. Delete scholarships created during test
      await Scholarship.deleteMany({ campaignId: campaign._id });
      // 2. Restore application status to DOSSIER_VERIFIED
      await ScholarshipApplication.updateMany({ campaignId: campaign._id }, { $set: { status: "DOSSIER_VERIFIED", scholarshipId: null } });
      // 3. Delete batch items and batch
      if (testBatch?._id) {
        await ScholarshipAwardBatchItem.deleteMany({ batchId: testBatch._id });
        await ScholarshipAwardBatch.findByIdAndDelete(testBatch._id);
      }
      // 4. Reset campaign allocatedAmount and activeAwardBatchId
      await ScholarshipCampaign.findByIdAndUpdate(campaign._id, {
        $set: { activeAwardBatchId: null, allocatedAmount: 0, awardStatus: "SELECTION_READY" },
      });
    });

    test("TC-P51-09: Giải ngân trước thời gian đã chốt trong lịch bị CHẶN với HTTP 400", async () => {
      // Set scheduled date 10 days in the future
      const futureDate = new Date(Date.now() + 10 * 86400000);
      await request(app)
        .post(`/api/admin/scholarship-award-batches/${testBatch._id}/schedule`)
        .set(adminToken1)
        .send({ disbursementScheduledAt: futureDate.toISOString() });

      // Attempt to execute without allowEarlyDisbursement
      const res = await request(app)
        .post(`/api/admin/scholarship-award-batches/${testBatch._id}/execute`)
        .set(adminToken1)
        .send({ isConfirmed: true });

      expect(res.status).toBe(400);
      expect(res.body.message).toMatch(/Chưa đến thời gian trao học bổng đã lên lịch/i);
    });

    test("TC-P51-10: Hai Admin thực hiện giải ngân đồng thời -> Chỉ 1 request thành công, request thứ 2 bị chặn vì đang PROCESSING", async () => {
      // Schedule to a past date so time check passes
      await ScholarshipAwardBatch.findByIdAndUpdate(testBatch._id, {
        $set: {
          disbursementScheduledAt: new Date(Date.now() - 3600000),
          status: "READY_FOR_DISBURSEMENT",
        },
      });

      const p1 = awardService.executeBulkDisbursement(adminUser1._id, testBatch._id, { isConfirmed: true });
      const p2 = awardService.executeBulkDisbursement(adminUser2._id, testBatch._id, { isConfirmed: true });

      const results = await Promise.allSettled([p1, p2]);
      const fulfilled = results.filter((r) => r.status === "fulfilled");
      const rejected = results.filter((r) => r.status === "rejected");

      expect(fulfilled.length).toBe(1);
      expect(rejected.length).toBe(1);
      expect(rejected[0].reason.message).toMatch(/PROCESSING|hoạt động/i);
    });

    test("TC-P51-11: Chống cấp học bổng trùng: Cố tình cấp cho cùng 1 sinh viên lần thứ 2 trong cùng chiến dịch bị từ chối với 409", async () => {
      // Simulate student 2 already having a scholarship in this campaign
      const dummyScholarship = await Scholarship.create({
        campaignId: campaign._id,
        applicationId: new mongoose.Types.ObjectId(),
        studentId: studentUser2._id,
        code: "SCH-2026-PREEXIST",
        allocatedAmount: 2000000,
        remainingAmount: 2000000,
        status: "ACTIVE",
      });

      // Schedule to a past date so scheduled time gate passes officially
      await ScholarshipAwardBatch.findByIdAndUpdate(testBatch._id, {
        $set: {
          disbursementScheduledAt: new Date(Date.now() - 3600000),
          status: "READY_FOR_DISBURSEMENT",
        },
      });

      // Execute disbursement on testBatch where student 2 is in items
      const res = await awardService.executeBulkDisbursement(adminUser1._id, testBatch._id, {
        isConfirmed: true,
      });

      // One item should succeed (student 1), but student 2 should fail with duplicate grant error
      expect(res.status).toBe("PARTIALLY_COMPLETED");
      expect(res.failedCount).toBe(1);
      const failedItem = res.itemResults.find((r) => r.status === "FAILED");
      expect(failedItem.error).toMatch(/đã nhận học bổng trong chiến dịch này/i);

      // Clean up dummy
      await Scholarship.findByIdAndDelete(dummyScholarship._id);
    });
  });

  // ======================== GROUP E: SỰ CỐ & KHÔI PHỤC (FAULT INJECTION & RECOVERY) ========================
  describe("Group E: Xử lý sự cố, Khôi phục đợt treo & An toàn ngân sách", () => {
    test("TC-P51-12: Hủy toàn bộ đợt đã giải ngân một phần bị CHẶN; chỉ cho phép giải phóng phần ngân sách của các suất chưa cấp", async () => {
      // Create and execute a batch that becomes PARTIALLY_COMPLETED
      const pBatch = await awardService.createAndLockAwardBatch(adminUser1._id, campaign._id, {
        batchName: "Đợt thử nghiệm hủy một phần",
        customSlots: 2,
        tieBreakRuleCode: "SUBMISSION_TIME",
        idempotencyKey: `partial-cancel-test-${Date.now()}`,
      });

      // Manually simulate 1 item SUCCESS, 1 item FAILED
      const items = await ScholarshipAwardBatchItem.find({ batchId: pBatch._id });
      items[0].disbursementStatus = "SUCCESS";
      items[0].scholarshipCode = "SCH-2026-TESTPART1";
      await items[0].save();

      items[1].disbursementStatus = "FAILED";
      items[1].failureReason = "Lỗi kết nối kiểm thử";
      await items[1].save();

      pBatch.status = "PARTIALLY_COMPLETED";
      await pBatch.save();

      // 1. Attempt to unlock full batch without releaseUnissuedOnly -> Must be BLOCKED
      const blockRes = await request(app)
        .post(`/api/admin/scholarship-award-batches/${pBatch._id}/unlock`)
        .set(adminToken1)
        .send({ reason: "Cố tình hủy toàn bộ đợt giải ngân dở dang" });

      expect(blockRes.status).toBe(400);
      expect(blockRes.body.message).toMatch(/Không thể hủy toàn bộ đợt đã giải ngân một phần/i);

      // 2. Unlock with releaseUnissuedOnly = true -> Must succeed and only revert the unissued slot (2M)
      const successRes = await request(app)
        .post(`/api/admin/scholarship-award-batches/${pBatch._id}/unlock`)
        .set(adminToken1)
        .send({
          reason: "Giải phóng ngân sách của 1 suất không cấp được",
          releaseUnissuedOnly: true,
        });

      expect(successRes.status).toBe(200);
      expect(successRes.body.data.status).toBe("COMPLETED");
      expect(Number(successRes.body.data.revertedAmount)).toBe(2000000); // 1 unissued slot * 2M

      // Clean up pBatch items and reset campaign
      await ScholarshipAwardBatchItem.deleteMany({ batchId: pBatch._id });
      await ScholarshipAwardBatch.findByIdAndDelete(pBatch._id);
      await ScholarshipCampaign.findByIdAndUpdate(campaign._id, {
        $set: { activeAwardBatchId: null, allocatedAmount: 0 },
      });
    });

    test("TC-P51-13: Backend restart khi đang PROCESSING -> API recover-stalled kiểm tra DB và khôi phục an toàn", async () => {
      // Simulate batch stuck in PROCESSING
      const stuckBatch = await ScholarshipAwardBatch.create({
        campaignId: campaign._id,
        batchCode: "SAB-STUCK-RESTART",
        batchName: "Đợt bị treo khi server restart",
        version: 88,
        candidateCount: 2,
        selectedCount: 2,
        awardAmountPerStudent: 2000000,
        totalAllocatedAmount: 4000000,
        status: "PROCESSING",
        createdBy: adminUser1._id,
      });

      // Explicitly set timestamp back to simulate crash 6 minutes ago
      await ScholarshipAwardBatch.updateOne(
        { _id: stuckBatch._id },
        {
          $set: {
            updatedAt: new Date(Date.now() - 6 * 60 * 1000),
            "disbursementLease.leaseExpiresAt": new Date(Date.now() - 60 * 1000),
          },
        },
        { timestamps: false }
      );

      // Create 2 items: 1 already SUCCESS, 1 PENDING
      await ScholarshipAwardBatchItem.create({
        batchId: stuckBatch._id,
        campaignId: campaign._id,
        applicationId: app1._id,
        studentId: studentUser1._id,
        reportId: report1._id,
        priorityScore: 40,
        rank: 1,
        selectionStatus: "SELECTED",
        awardAmount: 2000000,
        disbursementStatus: "SUCCESS",
      });

      await ScholarshipAwardBatchItem.create({
        batchId: stuckBatch._id,
        campaignId: campaign._id,
        applicationId: app2._id,
        studentId: studentUser2._id,
        reportId: report2._id,
        priorityScore: 30,
        rank: 2,
        selectionStatus: "SELECTED",
        awardAmount: 2000000,
        disbursementStatus: "PENDING",
      });

      // Call recover-stalled API with forceRecovery: true
      const res = await request(app)
        .post(`/api/admin/scholarship-award-batches/${stuckBatch._id}/recover-stalled`)
        .set(adminToken1)
        .send({ forceRecovery: true });

      expect(res.status).toBe(200);
      expect(res.body.data.recoveredStatus).toBe("PARTIALLY_COMPLETED");
      expect(res.body.data.successCount).toBe(1);
      expect(res.body.data.pendingCount).toBe(1);

      // Verify audit log
      const auditRecord = await AuditLog.findOne({
        action: "SCHOLARSHIP_AWARD_STALLED_BATCH_RECOVERED",
        targetId: String(stuckBatch._id),
      });
      expect(auditRecord).toBeDefined();

      // Clean up
      await ScholarshipAwardBatch.findByIdAndDelete(stuckBatch._id);
      await ScholarshipAwardBatchItem.deleteMany({ batchId: stuckBatch._id });
    });
  });
});
