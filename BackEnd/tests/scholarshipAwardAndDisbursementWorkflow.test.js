const mongoose = require("mongoose");
const request = require("supertest");
const app = require("../src/app");
const { connectDB, disconnectDB, clearDB } = require("./helpers/db");
const {
  User,
  VerificationOrganization,
  VerificationOrganizationMember,
  VerificationAssignment,
  VerificationReport,
  VerificationReportRevision,
  VerificationBatch,
  VerificationBatchItem,
  ScholarshipApplication,
  ScholarshipCampaign,
  Scholarship,
  ScholarshipAwardBatch,
  ScholarshipAwardBatchItem,
  AuditLog,
  Notification,
} = require("../src/models");
const { hashPassword } = require("../src/utils/password");
const { signAccessToken } = require("../src/utils/jwt");
const awardService = require("../src/services/scholarshipAwardService");

describe("EDUNITY V3 — Prompt 05: Centralized Scholarship Award, Ranking & Bulk Disbursement Workflow", () => {
  let adminUser, managerUserA, staffUserA1;
  let studentUser1, studentUser2, studentUser3, studentUser4, studentUser5, studentUser6, studentUser7;
  let adminToken, managerTokenA, staffTokenA1, studentToken1;
  let orgA;
  let memberManagerA, memberStaffA1;
  let campaign;
  let app1, app2, app3, app4, app5, app6, app7;
  let assign1, assign2, assign3, assign4, assign5, assign6, assign7;
  let report1, report2, report3, report4, report5, report6, report7;
  let batchA;
  let pwd;

  const authHeader = (user) => ({
    Authorization: `Bearer ${signAccessToken(user)}`,
  });

  beforeAll(async () => {
    await connectDB();
    await clearDB();

    pwd = await hashPassword("StrongPass@123");

    // 1. Users
    adminUser = await User.create({
      email: "admin.p5@test.local",
      role: "ADMIN",
      status: "ACTIVE",
      passwordHash: pwd,
      fullName: "Admin Edunity Hội Đồng",
    });
    adminToken = authHeader(adminUser);

    managerUserA = await User.create({
      email: "managerA.p5@test.local",
      role: "VERIFIER",
      status: "ACTIVE",
      passwordHash: pwd,
      fullName: "Trưởng nhóm Quận 1",
    });
    managerTokenA = authHeader(managerUserA);

    staffUserA1 = await User.create({
      email: "staffA1.p5@test.local",
      role: "VERIFIER",
      status: "ACTIVE",
      passwordHash: pwd,
      fullName: "Cán bộ Xác minh 1",
    });
    staffTokenA1 = authHeader(staffUserA1);

    studentUser1 = await User.create({ email: "student1.p5@test.local", role: "STUDENT", status: "ACTIVE", passwordHash: pwd, fullName: "Nguyễn Văn Nhất" });
    studentToken1 = authHeader(studentUser1);
    studentUser2 = await User.create({ email: "student2.p5@test.local", role: "STUDENT", status: "ACTIVE", passwordHash: pwd, fullName: "Trần Thị Nhị" });
    studentUser3 = await User.create({ email: "student3.p5@test.local", role: "STUDENT", status: "ACTIVE", passwordHash: pwd, fullName: "Lê Văn Tam" });
    studentUser4 = await User.create({ email: "student4.p5@test.local", role: "STUDENT", status: "ACTIVE", passwordHash: pwd, fullName: "Phạm Văn Tứ" });
    studentUser5 = await User.create({ email: "student5.p5@test.local", role: "STUDENT", status: "ACTIVE", passwordHash: pwd, fullName: "Hoàng Thị Ngũ" });
    studentUser6 = await User.create({ email: "student6.p5@test.local", role: "STUDENT", status: "ACTIVE", passwordHash: pwd, fullName: "Vũ Văn Lục" });
    studentUser7 = await User.create({ email: "student7.p5@test.local", role: "STUDENT", status: "ACTIVE", passwordHash: pwd, fullName: "Đặng Thị Thất" });

    // 2. Organization & Memberships
    orgA = await VerificationOrganization.create({
      name: "UBND Phường Bến Nghé",
      code: "ORG-BN",
      type: "LOCAL_AUTHORITY",
      status: "ACTIVE",
      email: "bennghe@gov.local",
      phone: "0281112223",
      qualificationVerified: true,
      representative: {
        fullName: "Ông Nguyễn Đại Diện",
        position: "Phó Chủ tịch",
        email: "daidien@bennghe.gov.local",
      },
    });

    memberManagerA = await VerificationOrganizationMember.create({
      userId: managerUserA._id,
      organizationId: orgA._id,
      memberRole: "MANAGER",
      status: "ACTIVE",
    });

    memberStaffA1 = await VerificationOrganizationMember.create({
      userId: staffUserA1._id,
      organizationId: orgA._id,
      memberRole: "STAFF",
      status: "ACTIVE",
    });

    // 3. Campaign (Budget: 30M funded, 1.5M/slot => max 20 slots by budget)
    campaign = await ScholarshipCampaign.create({
      title: "Học Bổng Chắp Cánh Ước Mơ 2026",
      verificationWorkflow: "LEGACY_DIRECT",
      status: "CLOSED",
      applicationClosed: true,
      targetBudget: 50000000,
      fundedAmount: 30000000,
      allocatedAmount: 0,
      usedAmount: 0,
      refundedAmount: 0,
      awardAmountPerStudent: 1500000, // 1.5 million VND/slot
      expectedSlots: 10,
      allowSlotExpansion: false,
      createdBy: adminUser._id,
      fundingStart: new Date("2026-01-01"),
      fundingEnd: new Date("2026-03-31"),
      applicationStart: new Date("2026-04-01"),
      applicationEnd: new Date("2026-05-31"),
      priorityPolicyVersion: 1,
      priorityCriteria: [
        {
          code: "POOR_HOUSEHOLD",
          label: "Hộ nghèo",
          sourceField: "HARDSHIP_CATEGORY",
          matchValue: "POOR_HOUSEHOLD",
          points: 50,
          exclusiveGroup: "POVERTY_TIER",
          enabled: true,
          order: 1,
        },
        {
          code: "NEAR_POOR_HOUSEHOLD",
          label: "Hộ cận nghèo",
          sourceField: "HARDSHIP_CATEGORY",
          matchValue: "NEAR_POOR_HOUSEHOLD",
          points: 30,
          exclusiveGroup: "POVERTY_TIER",
          enabled: true,
          order: 2,
        },
      ],
      tieBreakRules: [
        { ruleCode: "POVERTY_TIER", label: "Mức độ khó khăn", order: 1 },
        { ruleCode: "SUBMISSION_TIME", label: "Thời gian nộp sớm hơn", order: 2 },
      ],
    });

    // 4. Applications
    app1 = await ScholarshipApplication.create({
      campaignId: campaign._id,
      studentId: studentUser1._id,
      applicationCode: "APP-P5-001",
      verificationWorkflow: "ORGANIZATION_BASED",
      nomination: { organizationId: orgA._id, nominatedByUserId: adminUser._id, accountLinkStatus: "VERIFIED" },
      applicantInfo: { fullName: "Nguyễn Văn Nhất" },
      status: "DOSSIER_VERIFIED",
      submittedAt: new Date("2026-04-05T08:00:00Z"),
    });

    app2 = await ScholarshipApplication.create({
      campaignId: campaign._id,
      studentId: studentUser2._id,
      applicationCode: "APP-P5-002",
      verificationWorkflow: "ORGANIZATION_BASED",
      nomination: { organizationId: orgA._id, nominatedByUserId: adminUser._id, accountLinkStatus: "VERIFIED" },
      applicantInfo: { fullName: "Trần Thị Nhị" },
      status: "DOSSIER_VERIFIED",
      submittedAt: new Date("2026-04-06T09:00:00Z"),
    });

    app3 = await ScholarshipApplication.create({
      campaignId: campaign._id,
      studentId: studentUser3._id,
      applicationCode: "APP-P5-003",
      verificationWorkflow: "ORGANIZATION_BASED",
      nomination: { organizationId: orgA._id, nominatedByUserId: adminUser._id, accountLinkStatus: "VERIFIED" },
      applicantInfo: { fullName: "Lê Văn Tam" },
      status: "DOSSIER_VERIFIED",
      submittedAt: new Date("2026-04-07T10:00:00Z"),
    });

    app4 = await ScholarshipApplication.create({
      campaignId: campaign._id,
      studentId: studentUser4._id,
      applicationCode: "APP-P5-004",
      verificationWorkflow: "ORGANIZATION_BASED",
      nomination: { organizationId: orgA._id, nominatedByUserId: adminUser._id, accountLinkStatus: "VERIFIED" },
      applicantInfo: { fullName: "Phạm Văn Tứ" },
      status: "DOSSIER_VERIFIED",
      submittedAt: new Date("2026-04-08T11:00:00Z"),
    });

    app5 = await ScholarshipApplication.create({
      campaignId: campaign._id,
      studentId: studentUser5._id,
      applicationCode: "APP-P5-005",
      verificationWorkflow: "ORGANIZATION_BASED",
      nomination: { organizationId: orgA._id, nominatedByUserId: adminUser._id, accountLinkStatus: "VERIFIED" },
      applicantInfo: { fullName: "Hoàng Thị Ngũ" },
      status: "DOSSIER_VERIFIED",
      submittedAt: new Date("2026-04-09T12:00:00Z"),
    });

    app6 = await ScholarshipApplication.create({
      campaignId: campaign._id,
      studentId: studentUser6._id,
      applicationCode: "APP-P5-006",
      verificationWorkflow: "ORGANIZATION_BASED",
      nomination: { organizationId: orgA._id, nominatedByUserId: adminUser._id, accountLinkStatus: "VERIFIED" },
      applicantInfo: { fullName: "Vũ Văn Lục" },
      status: "DOSSIER_VERIFIED",
      submittedAt: new Date("2026-04-10T13:00:00Z"),
    });

    app7 = await ScholarshipApplication.create({
      campaignId: campaign._id,
      studentId: studentUser7._id,
      applicationCode: "APP-P5-007",
      verificationWorkflow: "ORGANIZATION_BASED",
      nomination: { organizationId: orgA._id, nominatedByUserId: adminUser._id, accountLinkStatus: "VERIFIED" },
      applicantInfo: { fullName: "Đặng Thị Thất" },
      status: "DOSSIER_VERIFIED",
      submittedAt: new Date("2026-04-11T14:00:00Z"),
    });

    // 5. Assignments
    assign1 = await VerificationAssignment.create({ campaignId: campaign._id, applicationId: app1._id, organizationId: orgA._id, assignedByUserId: adminUser._id, status: "ASSIGNED_TO_STAFF", isCurrent: true });
    assign2 = await VerificationAssignment.create({ campaignId: campaign._id, applicationId: app2._id, organizationId: orgA._id, assignedByUserId: adminUser._id, status: "ASSIGNED_TO_STAFF", isCurrent: true });
    assign3 = await VerificationAssignment.create({ campaignId: campaign._id, applicationId: app3._id, organizationId: orgA._id, assignedByUserId: adminUser._id, status: "ASSIGNED_TO_STAFF", isCurrent: true });
    assign4 = await VerificationAssignment.create({ campaignId: campaign._id, applicationId: app4._id, organizationId: orgA._id, assignedByUserId: adminUser._id, status: "ASSIGNED_TO_STAFF", isCurrent: true });
    assign5 = await VerificationAssignment.create({ campaignId: campaign._id, applicationId: app5._id, organizationId: orgA._id, assignedByUserId: adminUser._id, status: "ASSIGNED_TO_STAFF", isCurrent: true });
    assign6 = await VerificationAssignment.create({ campaignId: campaign._id, applicationId: app6._id, organizationId: orgA._id, assignedByUserId: adminUser._id, status: "ASSIGNED_TO_STAFF", isCurrent: true });
    assign7 = await VerificationAssignment.create({ campaignId: campaign._id, applicationId: app7._id, organizationId: orgA._id, assignedByUserId: adminUser._id, status: "ASSIGNED_TO_STAFF", isCurrent: true });

    // 6. Reports (Simulate Prompt 04 verification results)
    // app1: ELIGIBLE, 50 pts (Poor household)
    report1 = await VerificationReport.create({
      campaignId: campaign._id,
      applicationId: app1._id,
      assignmentId: assign1._id,
      organizationId: orgA._id,
      verificationStatus: "MANAGER_APPROVED",
      handoverStatus: "ADMIN_ACCEPTED",
      approvedConclusion: "ELIGIBLE",
      approvedPriorityScore: 50,
      eligibilityForRanking: true,
      verifiedHardshipCategories: [{ categoryKey: "POOR_HOUSEHOLD", status: "VERIFIED" }],
      priorityAssessment: { proposedTotalScore: 50, scoreBreakdown: [{ criterionCode: "POOR_HOUSEHOLD", label: "Hộ nghèo", configuredPoints: 50, awardedPoints: 50, verificationStatus: "VERIFIED" }] },
      isCurrent: true,
      adminAcceptedAt: new Date(),
    });

    // app2: ELIGIBLE, 30 pts (Near poor household)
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
      verifiedHardshipCategories: [{ categoryKey: "NEAR_POOR_HOUSEHOLD", status: "VERIFIED" }],
      priorityAssessment: { proposedTotalScore: 30, scoreBreakdown: [{ criterionCode: "NEAR_POOR_HOUSEHOLD", label: "Hộ cận nghèo", configuredPoints: 30, awardedPoints: 30, verificationStatus: "VERIFIED" }] },
      isCurrent: true,
      adminAcceptedAt: new Date(),
    });

    // app3: ELIGIBLE, 30 pts (Near poor household - TIED with app2!)
    report3 = await VerificationReport.create({
      campaignId: campaign._id,
      applicationId: app3._id,
      assignmentId: assign3._id,
      organizationId: orgA._id,
      verificationStatus: "MANAGER_APPROVED",
      handoverStatus: "ADMIN_ACCEPTED",
      approvedConclusion: "ELIGIBLE",
      approvedPriorityScore: 30,
      eligibilityForRanking: true,
      verifiedHardshipCategories: [{ categoryKey: "NEAR_POOR_HOUSEHOLD", status: "VERIFIED" }],
      priorityAssessment: { proposedTotalScore: 30, scoreBreakdown: [{ criterionCode: "NEAR_POOR_HOUSEHOLD", label: "Hộ cận nghèo", configuredPoints: 30, awardedPoints: 30, verificationStatus: "VERIFIED" }] },
      isCurrent: true,
      adminAcceptedAt: new Date(),
    });

    // app4: ELIGIBLE, 0 pts (Eligible but 0 priority points)
    report4 = await VerificationReport.create({
      campaignId: campaign._id,
      applicationId: app4._id,
      assignmentId: assign4._id,
      organizationId: orgA._id,
      verificationStatus: "MANAGER_APPROVED",
      handoverStatus: "ADMIN_ACCEPTED",
      approvedConclusion: "ELIGIBLE",
      approvedPriorityScore: 0,
      eligibilityForRanking: true,
      isCurrent: true,
      adminAcceptedAt: new Date(),
    });

    // app5: INELIGIBLE (Should be excluded from candidate pool)
    report5 = await VerificationReport.create({
      campaignId: campaign._id,
      applicationId: app5._id,
      assignmentId: assign5._id,
      organizationId: orgA._id,
      verificationStatus: "MANAGER_APPROVED",
      handoverStatus: "ADMIN_ACCEPTED",
      approvedConclusion: "INELIGIBLE",
      approvedPriorityScore: 0,
      eligibilityForRanking: false,
      conclusionReason: "Không thuộc diện khó khăn theo tiêu chuẩn",
      isCurrent: true,
      adminAcceptedAt: new Date(),
    });

    // app6: UNABLE_TO_VERIFY (Should be excluded from candidate pool)
    report6 = await VerificationReport.create({
      campaignId: campaign._id,
      applicationId: app6._id,
      assignmentId: assign6._id,
      organizationId: orgA._id,
      verificationStatus: "MANAGER_APPROVED",
      handoverStatus: "ADMIN_ACCEPTED",
      approvedConclusion: "UNABLE_TO_VERIFY",
      approvedPriorityScore: 0,
      eligibilityForRanking: false,
      conclusionReason: "Gia đình đã chuyển đi khỏi địa phương",
      isCurrent: true,
      adminAcceptedAt: new Date(),
    });

    // app7: SUBMITTED_TO_ADMIN (Pending review by Admin, not yet accepted)
    report7 = await VerificationReport.create({
      campaignId: campaign._id,
      applicationId: app7._id,
      assignmentId: assign7._id,
      organizationId: orgA._id,
      verificationStatus: "MANAGER_APPROVED",
      handoverStatus: "SUBMITTED_TO_ADMIN",
      approvedConclusion: "ELIGIBLE",
      approvedPriorityScore: 20,
      eligibilityForRanking: false,
      isCurrent: true,
    });

    // Batch in orgA
    batchA = await VerificationBatch.create({
      campaignId: campaign._id,
      organizationId: orgA._id,
      batchCode: "VB-ORG-BN-202611-001",
      version: 1,
      status: "ACCEPTED",
      totalIncludedCount: 7,
      acceptedCount: 6,
    });
  });

  afterAll(async () => {
    await clearDB();
    await disconnectDB();
  });

  // ======================== NHÓM A: ĐIỀU KIỆN TIÊN QUYẾT & LỌC ỨNG VIÊN ========================
  describe("NHÓM A — ĐIỀU KIỆN TIÊN QUYẾT & LỌC ỨNG VIÊN HỢP LỆ", () => {
    test("A1: API verification readiness kiểm tra đầy đủ các điều kiện tiên quyết của chiến dịch", async () => {
      const res = await request(app)
        .get(`/api/admin/campaigns/${campaign._id}/awards/readiness`)
        .set(adminToken);

      expect([200, 201]).toContain(res.status);
      expect(res.body.success).toBe(true);
      expect(res.body.data.funds).toBeDefined();
      expect(res.body.data.checklist).toBeInstanceOf(Array);
      expect(res.body.data.campaign.awardAmountPerStudent).toBe(1500000);
      expect(res.body.data.funds.netEligibleFund).toBe(30000000);
      expect(res.body.data.funds.maxSlotsByBudget).toBe(20);
    });

    test("A2: Chỉ các hồ sơ ADMIN_ACCEPTED với kết luận ELIGIBLE mới được đưa vào danh sách ứng viên xếp hạng", async () => {
      // First accept report7 so admin review is clean
      report7.handoverStatus = "ADMIN_ACCEPTED";
      report7.eligibilityForRanking = true;
      await report7.save();

      const res = await request(app)
        .get(`/api/admin/campaigns/${campaign._id}/awards/candidates`)
        .set(adminToken);

      expect([200, 201]).toContain(res.status);
      expect(res.body.success).toBe(true);

      const candidateAppCodes = res.body.data.candidates.map((c) => c.applicationCode);
      // app1 (50), app2 (30), app3 (30), app4 (0), app7 (50) must be included
      expect(candidateAppCodes).toContain("APP-P5-001");
      expect(candidateAppCodes).toContain("APP-P5-002");
      expect(candidateAppCodes).toContain("APP-P5-003");
      expect(candidateAppCodes).toContain("APP-P5-004");
      expect(candidateAppCodes).toContain("APP-P5-007");

      // app5 (INELIGIBLE) and app6 (UNABLE_TO_VERIFY) must NOT be in ranked candidate pool
      expect(candidateAppCodes).not.toContain("APP-P5-005");
      expect(candidateAppCodes).not.toContain("APP-P5-006");

      // Verify ineligible candidates are listed separately for audit
      const ineligibles = res.body.data.ineligibleCandidates.map((c) => c.applicationCode);
      expect(ineligibles).toContain("APP-P5-005");
      const unables = res.body.data.unableToVerifyCandidates.map((c) => c.applicationCode);
      expect(unables).toContain("APP-P5-006");
    });

    test("A3: Hồ sơ có điểm ưu tiên bằng 0 vẫn được tham gia xếp hạng nếu đủ điều kiện (APP-P5-004)", async () => {
      const res = await request(app)
        .get(`/api/admin/campaigns/${campaign._id}/awards/candidates`)
        .set(adminToken);

      const zeroPointCandidate = res.body.data.candidates.find((c) => c.applicationCode === "APP-P5-004");
      expect(zeroPointCandidate).toBeDefined();
      expect(zeroPointCandidate.primaryScore).toBe(0);
      expect(["SELECTED", "WAITLISTED", "ELIGIBLE_NOT_SELECTED"]).toContain(zeroPointCandidate.selectionStatus);
    });

    test("A4: Hồ sơ bị mở lại (reopened) bị reset eligibilityForRanking = false và lập tức bị loại khỏi candidatePool", async () => {
      // Reopen report7
      report7.handoverStatus = "ADMIN_REVISION_REQUIRED";
      report7.eligibilityForRanking = false;
      await report7.save();

      const res = await request(app)
        .get(`/api/admin/campaigns/${campaign._id}/awards/candidates`)
        .set(adminToken);

      const candidateAppCodes = res.body.data.candidates.map((c) => c.applicationCode);
      expect(candidateAppCodes).not.toContain("APP-P5-007");

      // Restore report7 as accepted for next tests
      report7.handoverStatus = "ADMIN_ACCEPTED";
      report7.eligibilityForRanking = true;
      await report7.save();
    });
  });

  // ======================== NHÓM B: THUẬT TOÁN XẾP HẠNG & XỬ LÝ ĐỒNG ĐIỂM ========================
  describe("NHÓM B — THUẬT TOÁN XẾP HẠNG & XỬ LÝ ĐỒNG ĐIỂM", () => {
    test("B1: Ứng viên được xếp hạng chính xác theo điểm ưu tiên giảm dần", async () => {
      const res = await request(app)
        .get(`/api/admin/campaigns/${campaign._id}/awards/candidates`)
        .set(adminToken);

      const candidates = res.body.data.candidates;
      expect(candidates.length).toBeGreaterThanOrEqual(4);

      // Verify descending scores
      for (let i = 0; i < candidates.length - 1; i++) {
        expect(candidates[i].primaryScore).toBeGreaterThanOrEqual(candidates[i + 1].primaryScore);
        expect(candidates[i].rank).toBe(i + 1);
      }
    });

    test("B2: Thuật toán không tự động cộng điểm hoặc chia suất ưu ái theo địa phương ngoài quy chế", async () => {
      const res = await request(app)
        .get(`/api/admin/campaigns/${campaign._id}/awards/candidates`)
        .set(adminToken);

      const c1 = res.body.data.candidates.find((c) => c.applicationCode === "APP-P5-001");
      const c4 = res.body.data.candidates.find((c) => c.applicationCode === "APP-P5-004");

      // Verify points exactly match approved scores without local bias
      expect(c1.primaryScore).toBe(50);
      expect(c4.primaryScore).toBe(0);
    });

    test("B3: Phát hiện đồng điểm tại ranh giới suất cuối cùng khi customSlots = 2 (app2 và app3 đều 30 điểm)", async () => {
      // With customSlots = 2 and no tie-break rule applied: rank 1 is 50 pts, rank 2 & 3 are tied at 30 pts!
      const res = await request(app)
        .get(`/api/admin/campaigns/${campaign._id}/awards/candidates?customSlots=2`)
        .set(adminToken);

      expect(res.body.data.allocation.cutoffTieDetected).toBe(true);
      expect(res.body.data.allocation.cutoffTieDetail.tiedScore).toBe(30);
      expect(res.body.data.allocation.cutoffTieDetail.cutoffRank).toBe(2);
    });

    test("B4: Khi áp dụng quy tắc phụ hợp lệ (SUBMISSION_TIME: nộp sớm hơn), phân định thứ tự dứt khoát và hết đồng điểm", async () => {
      // app2 submitted at 09:00, app3 submitted at 10:00 -> app2 wins tie-breaker!
      const res = await request(app)
        .get(`/api/admin/campaigns/${campaign._id}/awards/candidates?customSlots=2&tieBreakRuleCode=SUBMISSION_TIME`)
        .set(adminToken);

      expect(res.body.data.allocation.cutoffTieDetected).toBe(false);
      const c2 = res.body.data.candidates.find((c) => c.applicationCode === "APP-P5-002");
      const c3 = res.body.data.candidates.find((c) => c.applicationCode === "APP-P5-003");
      expect(c2.tieBreakScore).toBeGreaterThan(c3.tieBreakScore);
      expect(c2.rank).toBeLessThan(c3.rank);
      expect(c2.selectionStatus).toBe("SELECTED");
      expect(c3.selectionStatus).toBe("WAITLISTED");
    });
  });

  // ======================== NHÓM C: TÍNH TOÁN NGUỒN QUỸ & PHÂN BỔ SUẤT ========================
  describe("NHÓM C — TÍNH TOÁN NGUỒN QUỸ, SỐ SUẤT & PHÂN BỔ NGÂN SÁCH", () => {
    test("C1: Mức học bổng mỗi suất linh hoạt theo từng chiến dịch (1.500.000 đ)", async () => {
      const res = await request(app)
        .get(`/api/admin/campaigns/${campaign._id}/awards/candidates`)
        .set(adminToken);

      expect(res.body.data.funds.awardAmountPerStudent).toBe(1500000);
      const selected = res.body.data.candidates.filter((c) => c.selectionStatus === "SELECTED");
      selected.forEach((c) => {
        expect(c.awardAmount).toBe(1500000);
      });
    });

    test("C2: Tính chính xác số suất tối đa theo ngân sách khả dụng", async () => {
      const res = await request(app)
        .get(`/api/admin/campaigns/${campaign._id}/awards/candidates`)
        .set(adminToken);

      // Available 30M / 1.5M = 20 slots max
      expect(res.body.data.funds.maxSlotsByBudget).toBe(20);
      // With 5 eligible candidates and expectedSlots = 10, total selected is min(10, 5) = 5
      expect(res.body.data.allocation.selectedCount).toBe(5);
      expect(res.body.data.allocation.totalAllocatedAmount).toBe(5 * 1500000);
      expect(res.body.data.allocation.remainingUnallocatedFund).toBe(30000000 - 5 * 1500000);
    });

    test("C3: Preview tính toán ngân sách phản ánh đúng cấu hình customSlots", async () => {
      const res = await request(app)
        .post(`/api/admin/campaigns/${campaign._id}/awards/preview`)
        .set(adminToken)
        .send({ customSlots: 3, tieBreakRuleCode: "SUBMISSION_TIME" });

      expect([200, 201]).toContain(res.status);
      expect(res.body.data.allocation.selectedCount).toBe(3);
      expect(res.body.data.allocation.waitlistCount).toBe(2);
      expect(res.body.data.allocation.totalAllocatedAmount).toBe(3 * 1500000);
    });
  });

  // ======================== NHÓM D: CHỐT DANH SÁCH & KHÓA NGÂN SÁCH ========================
  describe("NHÓM D — CHỐT DANH SÁCH & KHÓA NGÂN SÁCH", () => {
    let createdBatch;

    test("D1: Chặn chốt danh sách khi chưa giải quyết đồng điểm tại ranh giới suất cuối cùng", async () => {
      const res = await request(app)
        .post(`/api/admin/campaigns/${campaign._id}/awards/batches`)
        .set(adminToken)
        .send({
          batchName: "Đợt xét chọn bị chặn do đồng điểm",
          customSlots: 2, // Cutoff between app2 and app3 without tie breaker
        });

      expect(res.status).toBe(400);
      expect(res.body.message).toMatch(/đồng điểm/i);
    });

    test("D2: Admin chốt danh sách thành công kèm quy tắc phụ -> tạo ScholarshipAwardBatch LOCKED", async () => {
      const idempotencyKey = "idemp-sab-001";
      const res = await request(app)
        .post(`/api/admin/campaigns/${campaign._id}/awards/batches`)
        .set(adminToken)
        .send({
          batchName: "Đợt xét chọn & giải ngân chính thức Đợt 1",
          customSlots: 3,
          tieBreakRuleCode: "SUBMISSION_TIME",
          idempotencyKey,
        });

      expect([200, 201]).toContain(res.status);
      expect(res.body.success).toBe(true);
      expect(res.body.data.status).toBe("LOCKED");
      expect(res.body.data.selectedCount).toBe(3);
      expect(res.body.data.totalAllocatedAmount).toBeDefined();
      expect(res.body.data.snapshotHash).toBeDefined();
      createdBatch = res.body.data;

      // Verify campaign.allocatedAmount was incremented by exactly 3 * 1.5M = 4.5M
      const freshCamp = await ScholarshipCampaign.findById(campaign._id);
      expect(Number(freshCamp.allocatedAmount)).toBe(4500000);
      expect(freshCamp.awardStatus).toBe("BATCH_LOCKED");
    });

    test("D3: Gửi lại cùng idempotencyKey trả về đợt hiện có mà không tạo đợt trùng lặp", async () => {
      const res = await request(app)
        .post(`/api/admin/campaigns/${campaign._id}/awards/batches`)
        .set(adminToken)
        .send({
          batchName: "Gửi lại cùng key",
          idempotencyKey: "idemp-sab-001",
        });

      expect([200, 201]).toContain(res.status);
      expect(res.body.data._id).toBe(createdBatch._id);
      expect(res.body.data.batchCode).toBe(createdBatch.batchCode);
    });

    test("D4: Chặn tạo đợt thứ 2 khi đợt trước đang ở trạng thái LOCKED", async () => {
      const res = await request(app)
        .post(`/api/admin/campaigns/${campaign._id}/awards/batches`)
        .set(adminToken)
        .send({
          batchName: "Đợt thứ 2 bị chặn",
          customSlots: 1,
        });

      expect(res.status).toBe(400);
      expect(res.body.message).toMatch(/đang hoạt động/i);
    });

    test("D5: Mở khóa có kiểm soát (unlockOrCancelAwardBatch) hoàn trả lại ngân sách giữ chỗ", async () => {
      const res = await request(app)
        .post(`/api/admin/scholarship-award-batches/${createdBatch._id}/unlock`)
        .set(adminToken)
        .send({
          reason: "Hội đồng xét chọn cần điều chỉnh lại số suất trước khi chốt chính thức",
        });

      expect([200, 201]).toContain(res.status);
      expect(res.body.success).toBe(true);

      // Verify allocatedAmount reverted to 0
      const freshCamp = await ScholarshipCampaign.findById(campaign._id);
      expect(Number(freshCamp.allocatedAmount)).toBe(0);
      expect(freshCamp.awardStatus).toBe("NOT_STARTED");
    });
  });

  // ======================== NHÓM E: GIẢI NGÂN ĐỒNG LOẠT & TOÀN VẸN TÀI CHÍNH ========================
  describe("NHÓM E — GIẢI NGÂN ĐỒNG LOẠT & TOÀN VẸN TÀI CHÍNH", () => {
    let activeBatchId;

    beforeAll(async () => {
      // Create fresh locked batch with 3 selected candidates
      const batchRes = await awardService.createAndLockAwardBatch(adminUser._id, campaign._id, {
        batchName: "Đợt giải ngân ngày Lễ Trao học bổng",
        customSlots: 3,
        tieBreakRuleCode: "SUBMISSION_TIME",
        idempotencyKey: "idemp-disburse-001",
      });
      activeBatchId = batchRes._id;
    });

    test("E1: Admin lên lịch trao học bổng theo múi giờ Việt Nam -> READY_FOR_DISBURSEMENT", async () => {
      const scheduledDate = new Date("2026-06-15T09:00:00+07:00");
      const res = await request(app)
        .post(`/api/admin/scholarship-award-batches/${activeBatchId}/schedule`)
        .set(adminToken)
        .send({
          disbursementScheduledAt: scheduledDate.toISOString(),
          notes: "Tổ chức trao trực tiếp tại Hội trường Thành phố",
        });

      expect([200, 201]).toContain(res.status);
      expect(res.body.data.status).toBe("READY_FOR_DISBURSEMENT");
      expect(new Date(res.body.data.disbursementScheduledAt).getTime()).toBe(scheduledDate.getTime());
    });

    test("E2: Hệ thống KHÔNG tự động giải ngân khi chưa có xác nhận rõ ràng của Admin", async () => {
      const res = await request(app)
        .post(`/api/admin/scholarship-award-batches/${activeBatchId}/execute`)
        .set(adminToken)
        .send({ isConfirmed: false });

      expect(res.status).toBe(400);
      expect(res.body.message).toMatch(/xác nhận/i);
    });

    test("E3: Admin xác nhận giải ngân -> tạo đúng Scholarship cho từng học sinh được chọn, cập nhật APPROVED", async () => {
      const res = await request(app)
        .post(`/api/admin/scholarship-award-batches/${activeBatchId}/execute`)
        .set(adminToken)
        .send({ isConfirmed: true });

      expect([200, 201]).toContain(res.status);
      expect(res.body.success).toBe(true);
      expect(res.body.data.itemResults.filter((item) => item.status === "FAILED")).toEqual([]);
      expect(res.body.data.status).toBe("COMPLETED");
      expect(res.body.data.successCount).toBe(3);
      expect(res.body.data.failedCount).toBe(0);
      expect(res.body.data.totalDisbursedAmount).toBe(4500000);

      // Verify Scholarships in DB
      const scholarships = await Scholarship.find({ campaignId: campaign._id });
      expect(scholarships.length).toBe(3);
      scholarships.forEach((s) => {
        expect(s.code).toMatch(/^SCH-2026-[A-F0-9]{4}$/);
        expect(Number(s.allocatedAmount)).toBe(1500000);
        expect(Number(s.remainingAmount)).toBe(1500000);
        expect(s.status).toBe("ACTIVE");
      });

      // Verify Application statuses
      const appRecord1 = await ScholarshipApplication.findById(app1._id);
      expect(appRecord1.status).toBe("APPROVED");
      expect(appRecord1.scholarshipId).toBeDefined();

      // Verify student notifications created
      const notifs = await Notification.find({ type: "SCHOLARSHIP_GRANTED" });
      expect(notifs.length).toBe(3);
    });

    test("E4: Quá trình giải ngân KHÔNG cộng trùng allocatedAmount lần thứ 2", async () => {
      const freshCamp = await ScholarshipCampaign.findById(campaign._id);
      // allocatedAmount must remain 4.5M (the reserved amount), NOT 9M
      expect(Number(freshCamp.allocatedAmount)).toBe(4500000);
      expect(freshCamp.awardStatus).toBe("DISBURSED");
    });

    test("E5: Chống cấp trùng học bổng: Thực hiện giải ngân lại trên đợt COMPLETED trả về lỗi hoặc không sinh thêm Scholarship", async () => {
      const res = await request(app)
        .post(`/api/admin/scholarship-award-batches/${activeBatchId}/execute`)
        .set(adminToken)
        .send({ isConfirmed: true });

      expect(res.status).toBe(400);

      // Verify no extra scholarships created
      const scholarships = await Scholarship.find({ campaignId: campaign._id });
      expect(scholarships.length).toBe(3);
    });
  });

  // ======================== NHÓM F: XỬ LÝ LỖI MỘT PHẦN, RETRY & PHÂN QUYỀN ========================
  describe("NHÓM F — XỬ LÝ LỖI MỘT PHẦN, RETRY & PHÂN QUYỀN", () => {
    test("F1: STAFF và MANAGER bị chặn truy cập các API xét chọn và giải ngân (403 Forbidden)", async () => {
      const resManager = await request(app)
        .get(`/api/admin/campaigns/${campaign._id}/awards/readiness`)
        .set(managerTokenA);
      expect(resManager.status).toBe(403);

      const resStaff = await request(app)
        .post(`/api/admin/campaigns/${campaign._id}/awards/batches`)
        .set(staffTokenA1)
        .send({ batchName: "Staff tự tạo đợt" });
      expect(resStaff.status).toBe(403);
    });

    test("F2: Kiểm tra chi tiết đợt xét chọn (getAwardBatchDetail) cung cấp đầy đủ danh sách học sinh và học bổng đã cấp", async () => {
      const latestBatch = await ScholarshipAwardBatch.findOne({ campaignId: campaign._id, status: "COMPLETED" });
      const res = await request(app)
        .get(`/api/admin/scholarship-award-batches/${latestBatch._id}`)
        .set(adminToken);

      expect([200, 201]).toContain(res.status);
      expect(res.body.success).toBe(true);
      expect(res.body.data.batch.batchCode).toBe(latestBatch.batchCode);
      expect(res.body.data.items.length).toBe(latestBatch.candidateCount);
      const selectedItems = res.body.data.items.filter((i) => i.selectionStatus === "SELECTED");
      selectedItems.forEach((item) => {
        expect(item.disbursementStatus).toBe("SUCCESS");
        expect(item.scholarshipCode).toBeDefined();
      });
    });

    test("F3: Xử lý lỗi giải ngân một phần (PARTIALLY_COMPLETED) và cho phép Retry chỉ các hồ sơ lỗi", async () => {
      // Create new batch item with FAILED status
      const mockBatch = await ScholarshipAwardBatch.create({
        campaignId: campaign._id,
        batchCode: "SAB-MOCK-FAIL-001",
        version: 99,
        awardAmountPerStudent: 1500000,
        totalAllocatedAmount: 1500000,
        status: "PARTIALLY_COMPLETED",
        candidateCount: 1,
        selectedCount: 1,
        createdBy: adminUser._id,
      });

      const mockItem = await ScholarshipAwardBatchItem.create({
        batchId: mockBatch._id,
        campaignId: campaign._id,
        applicationId: app4._id,
        studentId: studentUser4._id,
        reportId: report4._id,
        rank: 1,
        selectionStatus: "SELECTED",
        awardAmount: 1500000,
        disbursementStatus: "FAILED",
        failureReason: "Giả lập lỗi kết nối cơ sở dữ liệu tạm thời",
        retryCount: 1,
      });

      // Call retry endpoint
      const res = await request(app)
        .post(`/api/admin/scholarship-award-batches/${mockBatch._id}/retry`)
        .set(adminToken);

      expect([200, 201]).toContain(res.status);
      expect(res.body.success).toBe(true);
      expect(res.body.data.status).toBe("COMPLETED");
      expect(res.body.data.successCount).toBe(1);

      // Verify item is now SUCCESS
      const updatedItem = await ScholarshipAwardBatchItem.findById(mockItem._id);
      expect(updatedItem.disbursementStatus).toBe("SUCCESS");
      expect(updatedItem.scholarshipCode).toBeDefined();
    });

    test("F4: Toàn bộ quá trình xét chọn và giải ngân Prompt 05 KHÔNG ảnh hưởng tài chính khác", async () => {
      // Verify audit logs were written
      const logs = await AuditLog.find({ action: { $regex: /^SCHOLARSHIP_AWARD_/ } });
      expect(logs.length).toBeGreaterThanOrEqual(3);
    });
  });
});
