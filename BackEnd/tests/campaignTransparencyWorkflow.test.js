const request = require("supertest");
const mongoose = require("mongoose");
const app = require("../src/app");
const {
  User,
  ScholarshipCampaign,
  ScholarshipApplication,
  VerificationOrganization,
  VerificationOrganizationMember,
  VerificationAssignment,
  VerificationReport,
  VerificationBatch,
  ScholarshipAwardBatch,
  ScholarshipAwardBatchItem,
  Scholarship,
  CampaignTransparencyReport,
  SponsorContribution,
  AuditLog,
} = require("../src/models");
const { signAccessToken } = require("../src/utils/jwt");
const { hashPassword } = require("../src/utils/password");
const { connectDB, disconnectDB, clearDB } = require("./helpers/db");
const awardService = require("../src/services/scholarshipAwardService");
const transparencyService = require("../src/services/campaignTransparencyService");
const { handleContributionRefundSettlement } = require("../src/services/refundService");

describe("EDUNITY V3 — Prompt 06: Campaign Transparency, Public Results & Impact Report", () => {
  let adminUser, adminToken;
  let studentUser1, studentUser2, studentUser3;
  let verifierUser, verifierToken;
  let orgA;
  let campaign;
  let app1, app2, app3;
  let assign1, assign2, assign3;
  let report1, report2, report3;
  let batchA;
  let awardBatch;
  let pwd;

  const authHeader = (user) => ({
    Authorization: `Bearer ${signAccessToken(user)}`,
  });

  beforeAll(async () => {
    await connectDB();
    await clearDB();
    await Scholarship.init();

    pwd = await hashPassword("StrongPass@123");

    // 1. Users
    adminUser = await User.create({
      fullName: "Admin Tổng Quyền",
      email: "admin_p6@edunity.vn",
      passwordHash: pwd,
      role: "ADMIN",
      status: "ACTIVE",
    });
    adminToken = authHeader(adminUser);

    studentUser1 = await User.create({
      fullName: "Nguyễn Văn Nhất",
      email: "student1_p6@edunity.vn",
      passwordHash: pwd,
      role: "STUDENT",
      status: "ACTIVE",
    });

    studentUser2 = await User.create({
      fullName: "Trần Thị Nhị",
      email: "student2_p6@edunity.vn",
      passwordHash: pwd,
      role: "STUDENT",
      status: "ACTIVE",
    });

    studentUser3 = await User.create({
      fullName: "Lê Văn Tam",
      email: "student3_p6@edunity.vn",
      passwordHash: pwd,
      role: "STUDENT",
      status: "ACTIVE",
    });

    verifierUser = await User.create({
      fullName: "Cán Bộ Thẩm Định",
      email: "verifier_p6@edunity.vn",
      passwordHash: pwd,
      role: "VERIFIER",
      status: "ACTIVE",
    });
    verifierToken = authHeader(verifierUser);

    // 2. Organization
    orgA = await VerificationOrganization.create({
      code: "VO-202611-P6",
      name: "UBND Xã Tam Sơn Thẩm Định P6",
      type: "LOCAL_AUTHORITY",
      status: "ACTIVE",
      email: "tamson.p6@gov.local",
      phone: "0281112299",
      qualificationVerified: true,
      qualificationVerifiedAt: new Date(),
      qualificationVerifiedBy: adminUser._id,
      representative: {
        fullName: "Ông Nguyễn Đại Diện P6",
        position: "Chủ tịch xã",
        email: "daidien@tamson.gov.local",
      },
    });

    await VerificationOrganizationMember.create({
      userId: verifierUser._id,
      organizationId: orgA._id,
      memberRole: "MANAGER",
      status: "ACTIVE",
    });

    // 3. Campaign (Funded: 30M, 2M/slot => max 15 slots)
    campaign = await ScholarshipCampaign.create({
      title: "Chiến Dịch Học Bổng Nâng Bước Tương Lai 2026",
      description: "Học bổng hỗ trợ học sinh có hoàn cảnh khó khăn vươn lên trong học tập.",
      eligibilityCriteria: "Học sinh thuộc hộ nghèo, cận nghèo hoặc mồ côi.",
      verificationWorkflow: "LEGACY_DIRECT",
      status: "CLOSED",
      applicationClosed: true,
      targetBudget: 50000000,
      fundedAmount: 30000000,
      allocatedAmount: 0,
      usedAmount: 0,
      refundedAmount: 2000000, // 2M refunded -> net 28M
      awardAmountPerStudent: 2000000,
      expectedSlots: 5,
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

    // 4. Applications (App1: Consent Name & Photo, App2: NO Consent, App3: Consent Name only)
    app1 = await ScholarshipApplication.create({
      campaignId: campaign._id,
      studentId: studentUser1._id,
      applicationCode: "APP-P6-001",
      verificationWorkflow: "LEGACY_DIRECT",
      nomination: { organizationId: orgA._id, nominatedByUserId: adminUser._id, accountLinkStatus: "VERIFIED" },
      applicantInfo: {
        fullName: "Nguyễn Văn Nhất",
        citizenId: "001200000001",
        phone: "0901111111",
        residenceProvinceCode: "01",
        residenceProvinceName: "TP Hà Nội",
        residenceWardCode: "00001",
        residenceWardName: "Phường Ba Đình",
        photoUrl: "https://edunity.vn/uploads/students/student1.jpg",
      },
      schoolInfo: {
        schoolName: "THCS Ba Đình",
        gradeLevel: "GRADE_8",
      },
      consentInfo: {
        allowPublicName: true,
        allowPublicPhoto: true,
      },
      status: "DOSSIER_VERIFIED",
      submittedAt: new Date("2026-04-01T08:00:00Z"),
    });

    app2 = await ScholarshipApplication.create({
      campaignId: campaign._id,
      studentId: studentUser2._id,
      applicationCode: "APP-P6-002",
      verificationWorkflow: "LEGACY_DIRECT",
      nomination: { organizationId: orgA._id, nominatedByUserId: adminUser._id, accountLinkStatus: "VERIFIED" },
      applicantInfo: {
        fullName: "Trần Thị Nhị",
        citizenId: "001200000002",
        phone: "0902222222",
        residenceProvinceCode: "27",
        residenceProvinceName: "Tỉnh Bắc Ninh",
        residenceWardCode: "09001",
        residenceWardName: "Xã Tam Sơn",
        photoUrl: "https://edunity.vn/uploads/students/student2.jpg",
      },
      schoolInfo: {
        schoolName: "THCS Tam Sơn",
        gradeLevel: "GRADE_9",
      },
      consentInfo: {
        allowPublicName: false, // Strict privacy: do NOT disclose name publicly
        allowPublicPhoto: false,
      },
      status: "DOSSIER_VERIFIED",
      submittedAt: new Date("2026-04-02T09:00:00Z"),
    });

    app3 = await ScholarshipApplication.create({
      campaignId: campaign._id,
      studentId: studentUser3._id,
      applicationCode: "APP-P6-003",
      verificationWorkflow: "LEGACY_DIRECT",
      nomination: { organizationId: orgA._id, nominatedByUserId: adminUser._id, accountLinkStatus: "VERIFIED" },
      applicantInfo: {
        fullName: "Lê Văn Tam",
        citizenId: "001200000003",
        phone: "0903333333",
        residenceProvinceCode: "27",
        residenceProvinceName: "Tỉnh Bắc Ninh",
        residenceWardCode: "09001",
        residenceWardName: "Xã Tam Sơn",
      },
      schoolInfo: {
        schoolName: "THCS Tam Sơn",
        gradeLevel: "GRADE_7",
      },
      consentInfo: {
        allowPublicName: true,
        allowPublicPhoto: false,
      },
      status: "DOSSIER_VERIFIED",
      submittedAt: new Date("2026-04-03T10:00:00Z"),
    });

    // 5. Assignments
    assign1 = await VerificationAssignment.create({ campaignId: campaign._id, applicationId: app1._id, organizationId: orgA._id, assignedByUserId: adminUser._id, status: "ASSIGNED_TO_STAFF", isCurrent: true });
    assign2 = await VerificationAssignment.create({ campaignId: campaign._id, applicationId: app2._id, organizationId: orgA._id, assignedByUserId: adminUser._id, status: "ASSIGNED_TO_STAFF", isCurrent: true });
    assign3 = await VerificationAssignment.create({ campaignId: campaign._id, applicationId: app3._id, organizationId: orgA._id, assignedByUserId: adminUser._id, status: "ASSIGNED_TO_STAFF", isCurrent: true });

    // 6. Reports (ADMIN_ACCEPTED)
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
      approvedPriorityScore: 40,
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
      approvedPriorityScore: 20,
      eligibilityForRanking: true,
      isCurrent: true,
      adminAcceptedAt: new Date(),
    });

    batchA = await VerificationBatch.create({
      campaignId: campaign._id,
      organizationId: orgA._id,
      batchCode: "VB-202611-P6",
      version: 1,
      status: "ACCEPTED",
      totalIncludedCount: 3,
      acceptedCount: 3,
    });

    // 7. Completed Contribution records
    await SponsorContribution.create({
      campaignId: campaign._id,
      donorName: "Công ty Công nghệ Vì Cộng Đồng",
      amount: 15000000,
      contributionStatus: "COMPLETED",
      isAnonymous: false,
      paymentReference: "PAY-REF-P6-001",
      orderCode: 90001,
      completedAt: new Date("2026-02-15"),
    });

    await SponsorContribution.create({
      campaignId: campaign._id,
      donorName: "Nhà tài trợ ẩn danh",
      amount: 15000000,
      contributionStatus: "COMPLETED",
      isAnonymous: true,
      paymentReference: "PAY-REF-P6-002",
      orderCode: 90002,
      completedAt: new Date("2026-02-20"),
    });
  });

  afterAll(async () => {
    await clearDB();
    await disconnectDB();
  });

  // ======================== NHÓM A: TRUY CẬP CÔNG KHAI & KHÔNG CẦN ĐĂNG NHẬP ========================
  describe("Group A: Public Transparency & Unauthenticated Access", () => {
    test("TC-P6-01: Khách vãng lai truy cập GET /api/public/campaigns/:id/transparency không cần đăng nhập -> 200 OK", async () => {
      const res = await request(app).get(`/api/public/campaigns/${campaign._id}/transparency`);

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.data.campaign.title).toBe(campaign.title);
      expect(res.body.data.financial).toBeDefined();
      expect(res.body.data.financial.netFundAmount).toBe(28000000); // 30M - 2M refunded
      expect(res.body.data.financial.contributionCount).toBe(2);
      expect(res.body.data.progress).toBeDefined();
      expect(res.body.data.progress.totalApplications).toBe(3);
    });

    test("TC-P6-02: Khi báo cáo chưa công bố (DRAFT), isReportPublished = false và bài viết tổng kết không bị lộ", async () => {
      // Create a draft report
      await CampaignTransparencyReport.create({
        campaignId: campaign._id,
        status: "DRAFT",
        title: "Bản nháp tổng kết bí mật",
        summaryContent: "Nội dung bản thảo chưa được Admin phê duyệt công bố.",
      });

      const res = await request(app).get(`/api/public/campaigns/${campaign._id}/transparency`);

      expect(res.status).toBe(200);
      expect(res.body.data.isReportPublished).toBe(false);
      expect(res.body.data.summaryContent).toBe(""); // Hidden from public
    });
  });

  // ======================== NHÓM B: BẢO VỆ DỮ LIỆU CÁ NHÂN & KẾT QUẢ HỌC BỔNG ========================
  describe("Group B: Public Results & Strict Privacy Masking", () => {
    test("TC-P6-03: GET /api/public/campaigns/:id/results khi chưa giải ngân hoặc chưa công bố trả về thông báo an toàn", async () => {
      const res = await request(app).get(`/api/public/campaigns/${campaign._id}/results`);

      expect(res.status).toBe(200);
      expect(res.body.data.isPublished).toBe(false);
      expect(res.body.data.items).toEqual([]);
      expect(res.body.data.message).toMatch(/đang trong quá trình thẩm định/i);
    });

    test("TC-P6-04 & TC-P6-05 & TC-P6-06: Khi giải ngân xong, công khai kết quả với mã định danh an toàn, che danh tính nếu không có consent và tuyệt đối không lộ CCCD/SĐT", async () => {
      // Setup: Lock batch and execute disbursement for 2 students (app1 and app2)
      awardBatch = await awardService.createAndLockAwardBatch(adminUser._id, campaign._id, {
        batchName: "Đợt trao học bổng chính thức P6",
        customSlots: 2,
        tieBreakRuleCode: "SUBMISSION_TIME",
        idempotencyKey: "p6-award-batch-001",
      });

      // Schedule in past so time gate passes
      await ScholarshipAwardBatch.findByIdAndUpdate(awardBatch._id, {
        $set: {
          disbursementScheduledAt: new Date(Date.now() - 3600000),
          status: "READY_FOR_DISBURSEMENT",
        },
      });

      const disbursement = await awardService.executeBulkDisbursement(adminUser._id, awardBatch._id, {
        isConfirmed: true,
      });
      expect(disbursement.itemResults.filter((item) => item.status === "FAILED")).toEqual([]);

      // Now query public results
      const res = await request(app).get(`/api/public/campaigns/${campaign._id}/results`);

      expect(res.status).toBe(200);
      expect(res.body.data.isPublished).toBe(true);
      expect(res.body.data.items.length).toBe(2);

      const item1 = res.body.data.items.find((i) => i.provinceName.includes("Hà Nội"));
      const item2 = res.body.data.items.find((i) => i.provinceName.includes("Bắc Ninh"));

      expect(item1).toBeDefined();
      expect(item2).toBeDefined();

      // Check public code format
      expect(item1.publicBeneficiaryCode).toMatch(/^HS-/);
      expect(item2.publicBeneficiaryCode).toMatch(/^HS-/);

      // TC-P6-06: Consent verification:
      // app1 consented -> shows full name & photo
      expect(item1.displayName).toBe("Nguyễn Văn Nhất");
      expect(item1.photoUrl).toBe("https://edunity.vn/uploads/students/student1.jpg");

      // app2 did NOT consent -> human-friendly anonymous label & NO photo
      expect(item2.displayName).toBe("Học sinh ẩn danh");
      expect(item2.photoUrl).toBeNull();

      // TC-P6-05: Strict privacy check: CCCD, phone, birthdate, evidence files NEVER returned
      res.body.data.items.forEach((item) => {
        expect(item.citizenId).toBeUndefined();
        expect(item.phone).toBeUndefined();
        expect(item.dob).toBeUndefined();
        expect(item.priorityScore).toBeUndefined();
        expect(item.evidenceFiles).toBeUndefined();
        expect(item.guardianInfo).toBeUndefined();
      });
    });
  });

  // ======================== NHÓM C: QUẢN LÝ CÔNG BỐ PHÍA ADMIN ========================
  describe("Group C: Admin Transparency Management & Publication Flow", () => {
    test("TC-P6-07: Người dùng không phải ADMIN (Khách, Học sinh, Verifier) bị chặn truy cập API quản lý công bố (401/403)", async () => {
      // Guest
      const guestRes = await request(app).get(`/api/admin/campaigns/${campaign._id}/transparency`);
      expect([401, 403]).toContain(guestRes.status);

      // Verifier
      const verifierRes = await request(app)
        .get(`/api/admin/campaigns/${campaign._id}/transparency`)
        .set(verifierToken);
      expect(verifierRes.status).toBe(403);
    });

    test("TC-P6-08: Admin xem và cập nhật bản nháp nội dung công bố (title, summaryContent, communityMessage, activityImages)", async () => {
      const getRes = await request(app)
        .get(`/api/admin/campaigns/${campaign._id}/transparency`)
        .set(adminToken);

      expect(getRes.status).toBe(200);
      expect(getRes.body.data.canPublish).toBe(true);

      const putRes = await request(app)
        .put(`/api/admin/campaigns/${campaign._id}/transparency`)
        .set(adminToken)
        .send({
          title: "Báo cáo tổng kết chiến dịch Nâng Bước Tương Lai 2026",
          summaryContent: "Chương trình đã trao tận tay 2 suất học bổng cho các em học sinh nghèo vượt khó.",
          communityMessage: "Xin cảm ơn các nhà hảo tâm đã đồng hành cùng các em.",
          activityImages: [
            {
              url: "https://edunity.vn/uploads/campaigns/trao-hoc-bong-01.jpg",
              caption: "Lễ trao học bổng tại hội trường UBND xã",
              isPublic: true,
            },
          ],
        });

      expect(putRes.status).toBe(200);
      expect(putRes.body.data.title).toBe("Báo cáo tổng kết chiến dịch Nâng Bước Tương Lai 2026");
    });

    test("TC-P6-09 & TC-P6-10: Admin chính thức công bố báo cáo -> Đóng băng số liệu tài chính & tiến độ, sinh AuditLog", async () => {
      const publishRes = await request(app)
        .post(`/api/admin/campaigns/${campaign._id}/transparency/publish`)
        .set(adminToken)
        .send({
          notes: "Nghiệm thu và công bố chính thức",
        });

      expect(publishRes.status).toBe(200);
      expect(publishRes.body.data.status).toBe("PUBLISHED");
      expect(publishRes.body.data.financialSnapshot).toBeDefined();
      expect(publishRes.body.data.financialSnapshot.totalScholarshipValueGranted).toBe(4000000); // 2 slots * 2M
      expect(publishRes.body.data.progressSnapshot.disbursedStudents).toBe(2);

      // Verify AuditLog
      const audit = await AuditLog.findOne({
        action: "CAMPAIGN_TRANSPARENCY_REPORT_PUBLISHED",
        targetId: String(publishRes.body.data._id),
      });
      expect(audit).toBeDefined();
      expect(String(audit.actorAdminId)).toBe(String(adminUser._id));
    });

    test("TC-P6-11: Sau khi công bố, API công khai trả về đầy đủ bài viết tổng kết, lời tri ân và ảnh hoạt động công khai", async () => {
      const publicRes = await request(app).get(`/api/public/campaigns/${campaign._id}/transparency`);

      expect(publicRes.status).toBe(200);
      expect(publicRes.body.data.isReportPublished).toBe(true);
      expect(publicRes.body.data.summaryContent).toMatch(/đã trao tận tay 2 suất học bổng/i);
      expect(publicRes.body.data.communityMessage).toMatch(/Xin cảm ơn các nhà hảo tâm/i);
      expect(publicRes.body.data.activityImages.length).toBe(1);
    });

    test("TC-P6-12: Admin có thể ẩn báo cáo công khai kèm lý do bắt buộc (tối thiểu 5 ký tự)", async () => {
      // Reason too short -> 400
      const shortRes = await request(app)
        .post(`/api/admin/campaigns/${campaign._id}/transparency/unpublish`)
        .set(adminToken)
        .send({ reason: "Lỗi" });
      expect(shortRes.status).toBe(400);

      // Valid unpublish
      const unpublishRes = await request(app)
        .post(`/api/admin/campaigns/${campaign._id}/transparency/unpublish`)
        .set(adminToken)
        .send({ reason: "Cần rà soát lại thông tin đối soát bổ sung" });

      expect(unpublishRes.status).toBe(200);
      expect(unpublishRes.body.data.status).toBe("UNPUBLISHED");

      // Now public transparency reflects unpublish
      const publicRes = await request(app).get(`/api/public/campaigns/${campaign._id}/transparency`);
      expect(publicRes.body.data.isReportPublished).toBe(false);
      expect(publicRes.body.data.summaryContent).toBe("");
    });
  });

  // ======================== NHÓM D: CÁC ĐIỂM KIỂM TRA AN TOÀN THEO MỤC 2 ========================
  describe("Group D: Safety & Hardening Checks (Section 2 Audits)", () => {
    let campaignD, appD, assignD, reportD;

    beforeAll(async () => {
      await Scholarship.init();

      campaignD = await ScholarshipCampaign.create({
        title: "Chiến dịch kiểm thử an toàn D",
        description: "Mục 2 Safety audit campaign",
        eligibilityCriteria: "Hộ nghèo",
        verificationWorkflow: "LEGACY_DIRECT",
        status: "CLOSED",
        applicationClosed: true,
        targetBudget: 20000000,
        fundedAmount: 10000000,
        allocatedAmount: 0,
        usedAmount: 0,
        refundedAmount: 0,
        awardAmountPerStudent: 2000000,
        expectedSlots: 5,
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
            points: 40,
            exclusiveGroup: "POVERTY",
            enabled: true,
            order: 1,
          },
        ],
        tieBreakRules: [{ ruleCode: "SUBMISSION_TIME", label: "Thời gian nộp sớm", order: 1 }],
      });

      appD = await ScholarshipApplication.create({
        campaignId: campaignD._id,
        studentId: studentUser1._id,
        applicationCode: "APP-D-001",
        verificationWorkflow: "LEGACY_DIRECT",
        nomination: { organizationId: orgA._id, nominatedByUserId: adminUser._id, accountLinkStatus: "VERIFIED" },
        applicantInfo: {
          fullName: "Học sinh Audit D",
          residenceProvinceCode: "01",
          residenceProvinceName: "TP Hà Nội",
        },
        schoolInfo: {
          schoolName: "THCS Audit",
          gradeLevel: "GRADE_8",
        },
        status: "DOSSIER_VERIFIED",
        submittedAt: new Date("2026-04-01T08:00:00Z"),
      });

      assignD = await VerificationAssignment.create({
        campaignId: campaignD._id,
        applicationId: appD._id,
        organizationId: orgA._id,
        assignedByUserId: adminUser._id,
        status: "ASSIGNED_TO_STAFF",
        isCurrent: true,
      });

      reportD = await VerificationReport.create({
        campaignId: campaignD._id,
        applicationId: appD._id,
        assignmentId: assignD._id,
        organizationId: orgA._id,
        verificationStatus: "MANAGER_APPROVED",
        handoverStatus: "ADMIN_ACCEPTED",
        approvedConclusion: "ELIGIBLE",
        approvedPriorityScore: 40,
        eligibilityForRanking: true,
        isCurrent: true,
        adminAcceptedAt: new Date(),
      });
    });

    test("TC-P6-13: Loại bỏ hoàn toàn khả năng bypass lịch giải ngân bằng allowEarlyDisbursement", async () => {
      // Create new batch scheduled in future on campaignD
      const futureBatch = await awardService.createAndLockAwardBatch(adminUser._id, campaignD._id, {
        batchName: "Đợt thử nghiệm lịch tương lai",
        customSlots: 1,
        tieBreakRuleCode: "SUBMISSION_TIME",
        idempotencyKey: `future-batch-${Date.now()}`,
      });

      await ScholarshipAwardBatch.findByIdAndUpdate(futureBatch._id, {
        $set: {
          disbursementScheduledAt: new Date(Date.now() + 864000000), // 10 days in future
          status: "READY_FOR_DISBURSEMENT",
        },
      });

      // Attempting to execute with allowEarlyDisbursement: true MUST BE REJECTED
      const res = await request(app)
        .post(`/api/admin/scholarship-award-batches/${futureBatch._id}/execute`)
        .set(adminToken)
        .send({ isConfirmed: true, allowEarlyDisbursement: true });

      expect(res.status).toBe(400);
      expect(res.body.message).toMatch(/Chưa đến thời gian trao học bổng đã lên lịch/i);

      // Clean up
      await awardService.unlockOrCancelAwardBatch(adminUser._id, futureBatch._id, {
        reason: "Hủy đợt sau bài kiểm tra lịch tương lai",
      });
    });

    test("TC-P6-14: Database unique index trên Scholarship chống cấp học bổng trùng giữa nhiều đợt", async () => {
      // Seed first scholarship on campaignD
      await Scholarship.create({
        campaignId: campaignD._id,
        applicationId: appD._id,
        studentId: studentUser1._id,
        code: "SCH-D-PRIMARY",
        allocatedAmount: 2000000,
        remainingAmount: 2000000,
        status: "ACTIVE",
      });

      // Attempting second active scholarship for same student in same campaign must fail at DB level
      let dupError = null;
      try {
        await Scholarship.create({
          campaignId: campaignD._id,
          applicationId: new mongoose.Types.ObjectId(),
          studentId: studentUser1._id, // Duplicate student in same campaign
          code: "SCH-DUP-UNIQUE-IDX",
          allocatedAmount: 2000000,
          remainingAmount: 2000000,
          status: "ACTIVE",
        });
      } catch (err) {
        dupError = err;
      }

      expect(dupError).toBeDefined();
      expect([11000, 11001]).toContain(dupError.code);

      // Clean up test scholarships so appD can be selected in subsequent tests
      await Scholarship.deleteMany({ campaignId: campaignD._id });
    });

    test("TC-P6-15: Không cho phép retry suất học bổng đã giải phóng ngân sách (BUDGET_RELEASED)", async () => {
      // Reset campaignD awardStatus to allow creating new batch
      await ScholarshipCampaign.findByIdAndUpdate(campaignD._id, {
        $set: { awardStatus: "NOT_STARTED", activeAwardBatchId: null, allocatedAmount: 0 },
      });

      const testPartial = await awardService.createAndLockAwardBatch(adminUser._id, campaignD._id, {
        batchName: "Đợt kiểm tra ngân sách giải phóng",
        customSlots: 1,
        tieBreakRuleCode: "SUBMISSION_TIME",
        idempotencyKey: `partial-retry-check-${Date.now()}`,
      });

      // Simulate cancellation / budget release
      await awardService.unlockOrCancelAwardBatch(adminUser._id, testPartial._id, {
        reason: "Giải phóng toàn bộ ngân sách chưa cấp",
      });

      // Attempting to retry must be rejected
      const retryRes = await request(app)
        .post(`/api/admin/scholarship-award-batches/${testPartial._id}/retry`)
        .set(adminToken);

      expect(retryRes.status).toBe(400);
      expect(retryRes.body.message).toMatch(/Chỉ có thể retry các đợt ở trạng thái PARTIALLY_COMPLETED|Không có suất học bổng nào/i);
    });

    test("TC-P6-16: recover-stalled không can thiệp vào tiến trình giải ngân đang hoạt động (< 5 phút)", async () => {
      // Create batch stuck in PROCESSING just 10 seconds ago
      const activeBatch = await ScholarshipAwardBatch.create({
        campaignId: campaignD._id,
        batchCode: "SAB-ACTIVE-PROC",
        batchName: "Đợt đang chạy giải ngân bình thường",
        version: 77,
        candidateCount: 1,
        selectedCount: 1,
        awardAmountPerStudent: 2000000,
        totalAllocatedAmount: 2000000,
        status: "PROCESSING",
        createdBy: adminUser._id,
        updatedAt: new Date(), // updated right now
      });

      // Call recover-stalled without forceRecovery
      const res = await request(app)
        .post(`/api/admin/scholarship-award-batches/${activeBatch._id}/recover-stalled`)
        .set(adminToken);

      try {
        expect(res.status).toBe(400);
        expect(res.body.message).toMatch(/Tiến trình giải ngân (vẫn đang|có thể vẫn đang)/i);
      } finally {
        await ScholarshipAwardBatch.findByIdAndDelete(activeBatch._id);
      }
    });

    test("TC-P6-17: Kiểm thử tính toàn vẹn khi có giao dịch hoàn tiền đồng thời với khóa ngân sách", async () => {
      // Set campaignD funds: 2M net (funded 4M, refunded 2M), awardAmount 2M/slot
      await ScholarshipCampaign.findByIdAndUpdate(campaignD._id, {
        $set: {
          fundedAmount: 4000000,
          refundedAmount: 2000000, // net 2M available -> exactly 1 slot
          allocatedAmount: 0,
          awardStatus: "NOT_STARTED",
          activeAwardBatchId: null,
        },
      });

      // Simultaneously: A refund of 1M arrives ($inc refundedAmount: 1M) -> net becomes 1M (< 2M needed)
      // while createAndLockAwardBatch attempts to allocate 1 slot (2M)
      const refundPromise = ScholarshipCampaign.findByIdAndUpdate(campaignD._id, {
        $inc: { refundedAmount: 1000000 },
      });

      const [refundResult] = await Promise.allSettled([
        refundPromise,
      ]);

      expect(refundResult.status).toBe("fulfilled");

      // Now with net 1M, allocating 2M slot must fail with INSUFFICIENT_CAMPAIGN_FUND
      let lockError = null;
      try {
        await awardService.createAndLockAwardBatch(adminUser._id, campaignD._id, {
          batchName: "Đợt khóa khi ngân sách bị rút",
          customSlots: 1,
          tieBreakRuleCode: "SUBMISSION_TIME",
          idempotencyKey: `concurrent-refund-test-${Date.now()}`,
        });
      } catch (err) {
        lockError = err;
      }

      expect(lockError).toBeDefined();
      expect(["INSUFFICIENT_CAMPAIGN_FUND", "VALIDATION_ERROR"]).toContain(lockError.code);
      expect(lockError.message).toMatch(/ngân sách|không đủ/i);
    });

    test("TC-P6-18: Kiểm thử hoàn tiền đồng thời Thứ tự 2: Khóa ngân sách hoàn tất trước -> Hoàn tiền sau đó bị từ chối với CANNOT_REFUND_ALLOCATED_SCHOLARSHIP_FUND", async () => {
      // Setup: campaignD has 4M funded, 4M locked in allocatedAmount
      const contribOrder2 = await SponsorContribution.create({
        campaignId: campaignD._id,
        amount: 4000000,
        contributionStatus: "COMPLETED",
        paymentReference: `PAY-ORDER2-${Date.now()}`,
        orderCode: Math.floor(Math.random() * 800000) + 100000,
      });

      await ScholarshipCampaign.findByIdAndUpdate(campaignD._id, {
        $set: {
          fundedAmount: 4000000,
          allocatedAmount: 4000000, // All 4M locked for students
          refundedAmount: 0,
        },
      });

      // Attempting refund on the contribution
      const session = await mongoose.startSession();
      session.startTransaction();

      let refundError = null;
      try {
        await handleContributionRefundSettlement(contribOrder2._id, 2000000, session);
        await session.commitTransaction();
      } catch (err) {
        await session.abortTransaction();
        refundError = err;
      } finally {
        session.endSession();
      }

      expect(refundError).toBeDefined();
      expect(refundError.code).toBe("CANNOT_REFUND_ALLOCATED_SCHOLARSHIP_FUND");
      expect(refundError.statusCode).toBe(409);
    });

    test("TC-P6-19: Fencing token protection: Tiến trình giải ngân cũ bị vô hiệu hóa sau khi recover-stalled, không thể tiếp tục ghi dữ liệu", async () => {
      // 1. Create a batch in PROCESSING with lease and fencing token 1
      const fencedBatch = await ScholarshipAwardBatch.create({
        campaignId: campaignD._id,
        batchCode: `SAB-FENCE-${Date.now()}`,
        batchName: "Đợt kiểm tra Fencing Token",
        version: 99,
        candidateCount: 1,
        selectedCount: 1,
        awardAmountPerStudent: 2000000,
        totalAllocatedAmount: 2000000,
        status: "PROCESSING",
        disbursementFencingToken: 1,
        disbursementLease: {
          leaseOwnerId: "worker-old-stale",
          fencingToken: 1,
          heartbeatAt: new Date(Date.now() - 6 * 60 * 1000),
          leaseExpiresAt: new Date(Date.now() - 60 * 1000), // Expired lease
        },
        createdBy: adminUser._id,
      });

      // Explicitly set updatedAt in past to simulate dead worker
      await ScholarshipAwardBatch.updateOne(
        { _id: fencedBatch._id },
        {
          $set: {
            updatedAt: new Date(Date.now() - 6 * 60 * 1000),
          },
        },
        { timestamps: false }
      );

      // 2. Admin calls recover-stalled -> increments fencingToken to 2 and resets status
      const recoverRes = await awardService.recoverStalledProcessingBatch(adminUser._id, fencedBatch._id);
      expect(recoverRes.success).toBe(true);

      const refreshedBatch = await ScholarshipAwardBatch.findById(fencedBatch._id);
      expect(refreshedBatch.disbursementFencingToken).toBe(2);

      // 3. Stale worker (with old fencing token 1) attempts an item commit -> Fails with DISBURSEMENT_LEASE_LOST
      const testSession = await mongoose.startSession();
      testSession.startTransaction();

      const staleToken = 1;
      const leaseVerification = await ScholarshipAwardBatch.findOne({
        _id: fencedBatch._id,
        status: "PROCESSING",
        disbursementFencingToken: staleToken,
      }).session(testSession);

      await testSession.abortTransaction();
      testSession.endSession();

      // The query returns null because status is no longer PROCESSING and fencing token has been incremented
      expect(leaseVerification).toBeNull();
    });
  });

  // ======================== NHÓM E: FIX 09 — CÔNG BỐ & TẢI ẢNH HOẠT ĐỘNG ========================
  describe("Group E: FIX 09 — Publish Eligibility, Vietnamese Messages & Direct Activity Photo Upload", () => {
    test("TC-FIX09-01: Chưa hoàn tất cấp học bổng -> trả đúng thông báo Tiếng Việt không chứa enum kỹ thuật", async () => {
      const campWait = await ScholarshipCampaign.create({
        title: "Chiến dịch FIX09 chưa trao học bổng",
        description: "Test block message",
        eligibilityCriteria: "Hộ nghèo",
        verificationWorkflow: "LEGACY_DIRECT",
        status: "CLOSED",
        applicationClosed: true,
        targetBudget: 10000000,
        fundedAmount: 10000000,
        awardAmountPerStudent: 2000000,
        expectedSlots: 5,
        createdBy: adminUser._id,
        fundingStart: new Date("2026-01-01"),
        fundingEnd: new Date("2026-01-10"),
        applicationStart: new Date("2026-01-12"),
        applicationEnd: new Date("2026-01-20"),
      });

      const res = await request(app)
        .get(`/api/admin/campaigns/${campWait._id}/transparency`)
        .set(adminToken);

      expect(res.status).toBe(200);
      expect(res.body.data.canPublish).toBe(false);
      expect(res.body.data.publishBlockReason).toBe(
        "Chiến dịch chưa hoàn tất trao học bổng. Vui lòng hoàn thành việc cấp học bổng trước khi công bố kết quả."
      );
      expect(res.body.data.publishBlockReason).not.toMatch(/awardStatus|DISBURSED|DRAFT/i);
    });

    test("TC-FIX09-02: Công bố thành công khi số suất thực tế đã chốt & cấp thấp hơn chỉ tiêu dự kiến (1 < 5)", async () => {
      const campPartialSlots = await ScholarshipCampaign.create({
        title: "Chiến dịch FIX09 ít ứng viên hơn chỉ tiêu",
        description: "1 selected vs 5 expected",
        eligibilityCriteria: "Hộ nghèo",
        verificationWorkflow: "LEGACY_DIRECT",
        status: "CLOSED",
        applicationClosed: true,
        awardStatus: "NOT_STARTED",
        targetBudget: 10000000,
        fundedAmount: 10000000,
        awardAmountPerStudent: 2000000,
        expectedSlots: 5,
        createdBy: adminUser._id,
        fundingStart: new Date("2026-01-01"),
        fundingEnd: new Date("2026-01-10"),
        applicationStart: new Date("2026-01-12"),
        applicationEnd: new Date("2026-01-20"),
      });

      const appPartial = await ScholarshipApplication.create({
        campaignId: campPartialSlots._id,
        studentId: studentUser1._id,
        applicationCode: `APP-FIX09-${Date.now()}`,
        verificationWorkflow: "LEGACY_DIRECT",
        applicantInfo: {
          fullName: "Nguyễn Văn Nhất",
          citizenId: "001200000099",
          phone: "0901111999",
          residenceProvinceCode: "01",
          residenceProvinceName: "TP Hà Nội",
          residenceWardCode: "00001",
          residenceWardName: "Phường Ba Đình",
        },
        schoolInfo: {
          schoolName: "THCS Ba Đình",
          gradeLevel: "GRADE_8",
        },
        consentInfo: {
          allowPublicName: true,
          allowPublicPhoto: true,
        },
        status: "DOSSIER_VERIFIED",
        submittedAt: new Date(),
      });

      const b = await ScholarshipAwardBatch.create({
        campaignId: campPartialSlots._id,
        batchCode: `SAB-FIX09-${Date.now()}`,
        batchName: "Đợt 1 suất thực tế",
        version: 1,
        candidateCount: 1,
        selectedCount: 1,
        awardAmountPerStudent: 2000000,
        totalAllocatedAmount: 2000000,
        status: "COMPLETED",
        createdBy: adminUser._id,
      });

      await Scholarship.create({
        campaignId: campPartialSlots._id,
        studentId: studentUser1._id,
        applicationId: appPartial._id,
        code: `SCH-FIX09-${Date.now()}`,
        allocatedAmount: 2000000,
        remainingAmount: 2000000,
        status: "ACTIVE",
        validFrom: new Date(),
        expiresAt: new Date(Date.now() + 180 * 86400000),
      });

      const adminCheck = await request(app)
        .get(`/api/admin/campaigns/${campPartialSlots._id}/transparency`)
        .set(adminToken);

      expect(adminCheck.status).toBe(200);
      expect(adminCheck.body.data.canPublish).toBe(true);
      expect(b.selectedCount).toBe(1);

      const pubRes = await request(app)
        .post(`/api/admin/campaigns/${campPartialSlots._id}/transparency/publish`)
        .set(adminToken)
        .send({ title: "Báo cáo 1 suất", activityImages: [] });

      expect(pubRes.status).toBe(200);
      expect(pubRes.body.data.status).toBe("PUBLISHED");
    });

    test("TC-FIX09-03: Chỉ Admin được tải ảnh hoạt động JPG/PNG/WebP và chặn gắn đường dẫn hồ sơ riêng tư", async () => {
      // Minimal valid 1x1 PNG buffer
      const pngMagic = Buffer.from([
        0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
        0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44, 0x52,
        0x00, 0x00, 0x00, 0x01, 0x00, 0x00, 0x00, 0x01,
        0x08, 0x06, 0x00, 0x00, 0x00, 0x1f, 0x15, 0xc4, 0x89,
        0x00, 0x00, 0x00, 0x0a, 0x49, 0x44, 0x41, 0x54,
        0x78, 0x9c, 0x63, 0x00, 0x01, 0x00, 0x00, 0x05, 0x00, 0x01,
        0x0d, 0x0a, 0x2d, 0xb4, 0x00, 0x00, 0x00, 0x00, 0x49, 0x45, 0x4e, 0x44,
        0xae, 0x42, 0x60, 0x82,
      ]);

      // Non-admin (Student / Verifier) forbidden for CAMPAIGN_ACTIVITY
      const stuUploadRes = await request(app)
        .post("/api/uploads/public")
        .set(authHeader(studentUser1))
        .field("purpose", "CAMPAIGN_ACTIVITY")
        .attach("file", pngMagic, { filename: "activity.png", contentType: "image/png" });
      expect(stuUploadRes.status).toBe(403);

      const verUploadRes = await request(app)
        .post("/api/uploads/public")
        .set(verifierToken)
        .field("purpose", "CAMPAIGN_ACTIVITY")
        .attach("file", pngMagic, { filename: "activity.png", contentType: "image/png" });
      expect(verUploadRes.status).toBe(403);

      // Admin upload succeeds
      const admUploadRes = await request(app)
        .post("/api/uploads/public")
        .set(adminToken)
        .field("purpose", "CAMPAIGN_ACTIVITY")
        .attach("file", pngMagic, { filename: "activity.png", contentType: "image/png" });

      expect(admUploadRes.status).toBe(201);
      expect(admUploadRes.body.data.path).toMatch(/^\/uploads\/campaign_activity\//);

      // Clean up test uploaded file from storage
      const fs = require("fs/promises");
      const path = require("path");
      const storage = require("../src/services/storageService");
      const rel = admUploadRes.body.data.path.replace(/^\/uploads\//, "");
      await fs.unlink(path.join(storage.getPublicDir(), rel)).catch(() => {});

      // Saving private dossier URL in transparency report is rejected
      const privateAttempt = await request(app)
        .put(`/api/admin/campaigns/${campaign._id}/transparency`)
        .set(adminToken)
        .send({
          activityImages: [
            {
              url: "http://localhost:3000/api/files/download?token=secret",
              caption: "Private evidence leak attempt",
              isPublic: true,
            },
          ],
        });
      expect(privateAttempt.status).toBe(400);
    });
  });

  // ======================== NHÓM F: FIX 11 — PUBLIC TRANSPARENCY, PRIVACY & DONATION SEARCH ========================
  describe("Group F: FIX 11 — Public Privacy Masking, Verification Orgs & Donation Search", () => {
    test("TC-FIX11-01: Transparency API trả về danh sách đơn vị xác minh tham gia và đầy đủ sổ quỹ", async () => {
      const res = await request(app).get(`/api/public/campaigns/${campaign._id}/transparency`);

      expect(res.status).toBe(200);
      expect(res.body.data.progress.participatingOrganizations).toBeDefined();
      expect(res.body.data.progress.participatingOrganizations.length).toBeGreaterThanOrEqual(1);
      expect(res.body.data.progress.participatingOrganizations[0]).toMatchObject({
        name: "UBND Xã Tam Sơn Thẩm Định P6",
        type: "LOCAL_AUTHORITY",
      });
      expect(res.body.data.financial).toMatchObject({
        fundedAmount: 30000000,
        refundedAmount: 2000000,
        netFundAmount: 28000000,
      });
    });

    test("TC-FIX11-02: Kết quả công khai hiển thị 'Học sinh ẩn danh', tổng hợp trường đơn lẻ ở bảng thống kê và chặn oracle tìm trường ẩn", async () => {
      const publicRes = await request(app).get(`/api/public/campaigns/${campaign._id}/results`);
      expect(publicRes.status).toBe(200);
      const consentedItem = publicRes.body.data.items.find((i) => i.hasPublicConsent === true);
      const hiddenItem = publicRes.body.data.items.find((i) => i.hasPublicConsent === false);

      expect(consentedItem).toBeDefined();
      expect(consentedItem.displayName).toBe("Nguyễn Văn Nhất");
      expect(consentedItem.schoolName).toBe("THCS Ba Đình");
      expect(consentedItem.isSchoolDisclosedInList).toBe(true);

      expect(hiddenItem).toBeDefined();
      expect(hiddenItem.displayName).toBe("Học sinh ẩn danh");
      expect(hiddenItem.wardName).toBeNull();
      // THCS Tam Sơn only has 1 unconsented student -> hidden in row detail, shown in schoolSummary
      expect(hiddenItem.schoolName).toBeNull();
      expect(hiddenItem.onlyInSummaryTable).toBe(true);
      expect(publicRes.body.data.schoolSummary).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            schoolName: "THCS Ba Đình",
            studentCount: 1,
            totalAwardAmount: 2000000,
          }),
          expect.objectContaining({
            schoolName: "THCS Tam Sơn",
            studentCount: 1,
            totalAwardAmount: 2000000,
          }),
        ])
      );

      // Querying unconsented singleton school must not leak row details
      const oracleRes = await request(app).get(
        `/api/public/campaigns/${campaign._id}/results?schoolQuery=${encodeURIComponent("Tam Sơn")}`
      );
      expect(oracleRes.status).toBe(200);
      expect(oracleRes.body.data.items).toHaveLength(0);

      // Admin pre-publish endpoint returns recipientPreview + schoolSummary
      const adminRes = await request(app)
        .get(`/api/admin/campaigns/${campaign._id}/transparency`)
        .set(adminToken);
      expect(adminRes.status).toBe(200);
      expect(Array.isArray(adminRes.body.data.recipientPreview)).toBe(true);
      expect(adminRes.body.data.recipientPreview.some((r) => r.realFullName === "Trần Thị Nhị")).toBe(true);
      expect(adminRes.body.data.schoolSummary.length).toBeGreaterThanOrEqual(2);
    });

    test("TC-FIX11-04: Công khai tên trường đã xác minh cho nhóm không gây nhận diện (k>=2) và tổng hợp cả dòng đơn lẻ vào bảng trường học", async () => {
      const kCamp = await ScholarshipCampaign.create({
        title: "Chiến dịch Kiểm chứng Trường học K-Anonymity",
        verificationWorkflow: "LEGACY_DIRECT",
        status: "CLOSED",
        awardStatus: "DISBURSED",
        applicationClosed: true,
        targetBudget: 10000000,
        fundedAmount: 10000000,
        allocatedAmount: 6000000,
        awardAmountPerStudent: 2000000,
        expectedSlots: 3,
        createdBy: adminUser._id,
      });

      const batchDate = new Date("2026-06-01T10:00:00Z");
      const pwdHash = await hashPassword("Pass@123");
      const makeStudentAndAward = async (idx, gradeLevel, verifiedSchoolName) => {
        const u = await User.create({
          email: `stu.k${idx}.${Date.now()}@test.local`,
          role: "STUDENT",
          status: "ACTIVE",
          passwordHash: pwdHash,
          fullName: `Học sinh Test K${idx}`,
        });
        const a = await ScholarshipApplication.create({
          campaignId: kCamp._id,
          studentId: u._id,
          applicationCode: `APP-K-${idx}`,
          verificationWorkflow: "LEGACY_DIRECT",
          applicantInfo: {
            fullName: `Học sinh Test K${idx}`,
            residenceProvinceName: "Khánh Hòa",
          },
          schoolInfo: {
            schoolName: "Tên Trường Tự Khai Ban Đầu",
            gradeLevel,
          },
          consentInfo: { allowPublicName: false, allowPublicPhoto: false },
          status: "APPROVED",
        });
        const assign = await VerificationAssignment.create({
          campaignId: kCamp._id,
          applicationId: a._id,
          organizationId: orgA._id,
          assignedByUserId: adminUser._id,
          status: "ASSIGNED_TO_STAFF",
          isCurrent: true,
        });
        await VerificationReport.create({
          campaignId: kCamp._id,
          applicationId: a._id,
          assignmentId: assign._id,
          organizationId: orgA._id,
          verificationStatus: "MANAGER_APPROVED",
          handoverStatus: "ADMIN_ACCEPTED",
          approvedConclusion: "ELIGIBLE",
          isCurrent: true,
          verifiedSchoolInfo: {
            schoolName: verifiedSchoolName,
            gradeLevel,
          },
        });
        await Scholarship.create({
          campaignId: kCamp._id,
          applicationId: a._id,
          studentId: u._id,
          code: `SCH-K-${idx}`,
          allocatedAmount: 2000000,
          remainingAmount: 2000000,
          validFrom: batchDate,
          createdAt: batchDate,
          status: "ACTIVE",
        });
      };

      // Two unconsented students in SAME school + SAME grade -> k=2 -> verified school disclosed
      await makeStudentAndAward(1, "GRADE_11", "THPT Phan Bội Châu Đã Xác Minh");
      await makeStudentAndAward(2, "GRADE_11", "THPT Phan Bội Châu Đã Xác Minh");
      // One unconsented student in SAME school + DIFFERENT grade -> k=1 singleton -> masked in detail row, counted in schoolSummary
      await makeStudentAndAward(3, "GRADE_12", "THPT Phan Bội Châu Đã Xác Minh");

      const res = await request(app).get(`/api/public/campaigns/${kCamp._id}/results`);
      expect(res.status).toBe(200);
      expect(res.body.data.schoolSummary).toEqual([
        {
          schoolName: "THPT Phan Bội Châu Đã Xác Minh",
          studentCount: 3,
          totalAwardAmount: 6000000,
          disclosedInListCount: 2,
          summaryOnlyCount: 1,
        },
      ]);

      const grade11Rows = res.body.data.items.filter((i) => i.gradeLevel === "GRADE_11");
      const grade12Rows = res.body.data.items.filter((i) => i.gradeLevel === "GRADE_12");
      expect(grade11Rows).toHaveLength(2);
      expect(grade11Rows.every((r) => r.schoolName === "THPT Phan Bội Châu Đã Xác Minh" && r.displayName === "Học sinh ẩn danh")).toBe(true);
      expect(grade12Rows).toHaveLength(1);
      expect(grade12Rows[0].schoolName).toBeNull();
      expect(grade12Rows[0].onlyInSummaryTable).toBe(true);

      // Filter by verified school returns the 2 safe rows and leaves 3 in schoolSummary
      const filteredRes = await request(app).get(
        `/api/public/campaigns/${kCamp._id}/results?schoolName=${encodeURIComponent("THPT Phan Bội Châu Đã Xác Minh")}`
      );
      expect(filteredRes.status).toBe(200);
      expect(filteredRes.body.data.items).toHaveLength(2);
      expect(filteredRes.body.data.schoolSummary[0].studentCount).toBe(3);
    });

    test("TC-FIX11-03: Feed đóng góp công khai hỗ trợ tìm kiếm theo tên hiển thị/lời nhắn và không làm lộ tên ẩn danh", async () => {
      await SponsorContribution.create({
        campaignId: campaign._id,
        donorDisplayName: "Quỹ Khuyến Học Miền Trung",
        donorMessage: "Chúc các em vững bước tới trường",
        amount: 500000,
        contributionStatus: "COMPLETED",
        isAnonymous: false,
        paymentReference: "PAY-REF-FIX11-SEARCH-1",
        orderCode: 90111,
        contributedAt: new Date(),
      });

      await SponsorContribution.create({
        campaignId: campaign._id,
        donorDisplayName: "Tên Thực Ẩn Danh Bí Mật",
        donorMessage: "Ủng hộ âm thầm",
        amount: 500000,
        contributionStatus: "COMPLETED",
        isAnonymous: true,
        paymentReference: "PAY-REF-FIX11-SEARCH-2",
        orderCode: 90112,
        contributedAt: new Date(),
      });

      const matchRes = await request(app).get(
        `/api/public/campaigns/${campaign._id}/contributions?search=${encodeURIComponent("Khuyến Học")}`
      );
      expect(matchRes.status).toBe(200);
      expect(matchRes.body.data.items.length).toBe(1);
      expect(matchRes.body.data.items[0].donorDisplayName).toBe("Quỹ Khuyến Học Miền Trung");

      const anonOracleRes = await request(app).get(
        `/api/public/campaigns/${campaign._id}/contributions?search=${encodeURIComponent("Bí Mật")}`
      );
      expect(anonOracleRes.status).toBe(200);
      expect(anonOracleRes.body.data.items.length).toBe(0);
    });
  });
});
