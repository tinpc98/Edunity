const request = require("supertest");
const app = require("../src/app");
const { connectDB, disconnectDB, clearDB } = require("./helpers/db");
const {
  User,
  VerificationOrganization,
  VerificationAssignment,
  VerificationReport,
  ScholarshipApplication,
  ScholarshipCampaign,
  Scholarship,
  ScholarshipAwardBatch,
  ScholarshipAwardBatchItem,
  AuditLog,
} = require("../src/models");
const { hashPassword } = require("../src/utils/password");
const { signAccessToken } = require("../src/utils/jwt");

describe("EDUNITY V3 — FIX 10: Scholarship History, Selection Adjustment, Budget Guard & Lock Enforcement", () => {
  let adminUser, verifierUser;
  let adminToken, verifierToken;
  let stu1, stu2, stu3, stu4, stu5;
  let stu1Token;
  let priorCamp1, priorCamp2, currentCamp;
  let app1, app2, app3, app4, app5;
  let orgA;

  const authHeader = (user) => ({
    Authorization: `Bearer ${signAccessToken(user)}`,
  });

  beforeAll(async () => {
    await connectDB();
    await clearDB();
    await Scholarship.init();

    const pwd = await hashPassword("StrongPass@123");

    adminUser = await User.create({
      email: "admin.fix10@test.local",
      role: "ADMIN",
      status: "ACTIVE",
      passwordHash: pwd,
      fullName: "Admin FIX 10",
    });
    adminToken = authHeader(adminUser);

    verifierUser = await User.create({
      email: "verifier.fix10@test.local",
      role: "VERIFIER",
      status: "ACTIVE",
      passwordHash: pwd,
      fullName: "Verifier FIX 10",
    });
    verifierToken = authHeader(verifierUser);

    stu1 = await User.create({ email: "stu1.fix10@test.local", role: "STUDENT", status: "ACTIVE", passwordHash: pwd, fullName: "Nguyễn Thị An (Hạng 1)" });
    stu1Token = authHeader(stu1);
    stu2 = await User.create({ email: "stu2.fix10@test.local", role: "STUDENT", status: "ACTIVE", passwordHash: pwd, fullName: "Trần Văn Bình (Hạng 2)" });
    stu3 = await User.create({ email: "stu3.fix10@test.local", role: "STUDENT", status: "ACTIVE", passwordHash: pwd, fullName: "Lê Hoàng Cúc (Hạng 3)" });
    stu4 = await User.create({ email: "stu4.fix10@test.local", role: "STUDENT", status: "ACTIVE", passwordHash: pwd, fullName: "Phạm Minh Dũng (Hạng 4)" });
    stu5 = await User.create({ email: "stu5.fix10@test.local", role: "STUDENT", status: "ACTIVE", passwordHash: pwd, fullName: "Võ Thu Hà (Hạng 5)" });

    orgA = await VerificationOrganization.create({
      name: "UBND Xã Tam Sơn",
      code: "VO-FIX10",
      type: "LOCAL_AUTHORITY",
      status: "ACTIVE",
      email: "tamson.fix10@gov.local",
      phone: "0289998887",
      qualificationVerified: true,
      representative: {
        fullName: "Ông Nguyễn Văn Đại",
        position: "Chủ tịch UBND",
        email: "daidien.tamson@gov.local",
      },
    });

    priorCamp1 = await ScholarshipCampaign.create({
      title: "Chiến dịch Mùa Thu 2025",
      verificationWorkflow: "ORGANIZATION_BASED",
      status: "CLOSED",
      targetBudget: 10000000,
      fundedAmount: 10000000,
      awardAmountPerStudent: 1000000,
      expectedSlots: 5,
      createdBy: adminUser._id,
    });

    priorCamp2 = await ScholarshipCampaign.create({
      title: "Chiến dịch Tết Ấm 2026",
      verificationWorkflow: "ORGANIZATION_BASED",
      status: "CLOSED",
      targetBudget: 10000000,
      fundedAmount: 10000000,
      awardAmountPerStudent: 1500000,
      expectedSlots: 5,
      createdBy: adminUser._id,
    });

    // Current campaign: 3,000,000 funded, 1,500,000 per slot => max 2 official slots, 4 verified candidates
    currentCamp = await ScholarshipCampaign.create({
      title: "Tiếp bước đến trường FIX 10",
      verificationWorkflow: "ORGANIZATION_BASED",
      status: "CLOSED",
      applicationClosed: true,
      targetBudget: 3000000,
      fundedAmount: 3000000,
      officialEligibleFunding: 3000000,
      officialSlotCount: 2,
      awardAmountPerStudent: 1500000,
      expectedSlots: 2,
      allowSlotExpansion: false,
      createdBy: adminUser._id,
      fundingStart: new Date("2026-01-01"),
      fundingEnd: new Date("2026-01-10"),
      applicationStart: new Date("2026-01-11"),
      applicationEnd: new Date("2026-01-20"),
    });

    // Prior applications & scholarships for stu1 (2 prior awards) + stu2 (1 exhausted award)
    const priorApp1 = await ScholarshipApplication.create({
      campaignId: priorCamp1._id,
      studentId: stu1._id,
      applicationCode: "APP-PRIOR-1",
      status: "APPROVED",
    });
    const priorApp2 = await ScholarshipApplication.create({
      campaignId: priorCamp2._id,
      studentId: stu1._id,
      applicationCode: "APP-PRIOR-2",
      status: "APPROVED",
    });
    const priorAppStu2 = await ScholarshipApplication.create({
      campaignId: priorCamp1._id,
      studentId: stu2._id,
      applicationCode: "APP-PRIOR-STU2",
      status: "APPROVED",
    });

    await Scholarship.create([
      {
        campaignId: priorCamp1._id,
        applicationId: priorApp1._id,
        studentId: stu1._id,
        code: "SCH-PRIOR-01",
        allocatedAmount: 1000000,
        remainingAmount: 0,
        status: "EXHAUSTED",
        validFrom: new Date("2025-10-15T08:00:00Z"),
        expiresAt: new Date("2026-04-15T08:00:00Z"),
      },
      {
        campaignId: priorCamp2._id,
        applicationId: priorApp2._id,
        studentId: stu1._id,
        code: "SCH-PRIOR-02",
        allocatedAmount: 1500000,
        remainingAmount: 500000,
        status: "ACTIVE",
        validFrom: new Date("2026-02-01T08:00:00Z"),
        expiresAt: new Date("2026-12-31T23:59:59Z"),
      },
      {
        campaignId: priorCamp1._id,
        applicationId: priorAppStu2._id,
        studentId: stu2._id,
        code: "SCH-PRIOR-03",
        allocatedAmount: 1000000,
        remainingAmount: 0,
        status: "EXHAUSTED",
        validFrom: new Date("2025-10-16T08:00:00Z"),
        expiresAt: new Date("2026-04-16T08:00:00Z"),
      },
    ]);

    const createCandidateFixture = async (student, code, score) => {
      const appDoc = await ScholarshipApplication.create({
        campaignId: currentCamp._id,
        studentId: student._id,
        applicationCode: code,
        verificationWorkflow: "ORGANIZATION_BASED",
        applicantInfo: {
          fullName: student.fullName,
          residenceProvinceCode: "27",
          residenceProvinceName: "Tỉnh Bắc Ninh",
          residenceWardCode: "09001",
          residenceWardName: "Xã Tam Sơn",
        },
        schoolInfo: { schoolName: "THCS Tam Sơn", gradeLevel: "GRADE_8" },
        status: "DOSSIER_VERIFIED",
        submittedAt: new Date("2026-01-15T08:00:00Z"),
      });

      const assignDoc = await VerificationAssignment.create({
        campaignId: currentCamp._id,
        applicationId: appDoc._id,
        organizationId: orgA._id,
        assignedByUserId: adminUser._id,
        isCurrent: true,
        isDeleted: false,
      });

      await VerificationReport.create({
        campaignId: currentCamp._id,
        applicationId: appDoc._id,
        assignmentId: assignDoc._id,
        organizationId: orgA._id,
        verificationStatus: "MANAGER_APPROVED",
        handoverStatus: "ADMIN_ACCEPTED",
        approvedConclusion: "ELIGIBLE",
        eligibilityForRanking: true,
        approvedPriorityScore: score,
        adminAcceptedPriorityScore: score,
        verifiedProfile: {
          fullName: student.fullName,
          residenceProvinceCode: "27",
          residenceProvinceName: "Tỉnh Bắc Ninh",
          residenceWardCode: "09001",
          residenceWardName: "Xã Tam Sơn",
        },
        verifiedSchoolInfo: { schoolName: "THCS Tam Sơn", gradeLevel: "GRADE_8" },
        isCurrent: true,
        isDeleted: false,
      });

      return appDoc;
    };

    app1 = await createCandidateFixture(stu1, "APP-F10-001", 90);
    app2 = await createCandidateFixture(stu2, "APP-F10-002", 80);
    app3 = await createCandidateFixture(stu3, "APP-F10-003", 70);
    app4 = await createCandidateFixture(stu4, "APP-F10-004", 60);
    app5 = await createCandidateFixture(stu5, "APP-F10-005", 50);
  });

  afterAll(async () => {
    await disconnectDB();
  });

  test("FIX10-01: Lấy đúng lịch sử học bổng thực tế và KHÔNG tự động loại học sinh đã từng nhận", async () => {
    const res = await request(app)
      .get(`/api/admin/campaigns/${currentCamp._id}/awards/candidates`)
      .set(adminToken);

    expect(res.status).toBe(200);
    const { candidates, allocation } = res.body.data;
    expect(candidates.length).toBe(5);
    expect(allocation.selectedCount).toBe(2);
    expect(allocation.maxSelectableSlots).toBe(2);
    expect(allocation.totalAllocatedAmount).toBe(3000000);

    const cand1 = candidates.find((c) => String(c.applicationId) === String(app1._id));
    expect(cand1).toBeDefined();
    expect(cand1.rank).toBe(1);
    expect(cand1.selectionStatus).toBe("SELECTED");
    expect(cand1.selectionSource).toBe("SYSTEM_RECOMMENDED");
    expect(cand1.scholarshipHistory.totalReceivedCount).toBe(2);
    expect(cand1.scholarshipHistory.totalReceivedAmount).toBe(2500000);
    expect(cand1.scholarshipHistory.totalRemainingBalance).toBe(500000);
    expect(cand1.scholarshipHistory.records.length).toBe(2);
    expect(cand1.scholarshipHistory.latestCampaignTitle).toBe("Chiến dịch Tết Ấm 2026");

    const cand3 = candidates.find((c) => String(c.applicationId) === String(app3._id));
    expect(cand3.scholarshipHistory.totalReceivedCount).toBe(0);
    expect(cand3.selectionStatus).toBe("WAITLISTED");
  });

  test("FIX10-02: API chi tiết lịch sử học bổng từng học sinh & phân quyền ADMIN", async () => {
    const forbiddenRes = await request(app)
      .get(`/api/admin/campaigns/${currentCamp._id}/awards/students/${stu1._id}/history`)
      .set(verifierToken);
    expect(forbiddenRes.status).toBe(403);

    const stuForbidden = await request(app)
      .post(`/api/admin/campaigns/${currentCamp._id}/awards/adjust-selection`)
      .set(stu1Token)
      .send({ applicationId: app1._id, action: "MOVE_TO_WAITLIST", reasonText: "Test" });
    expect(stuForbidden.status).toBe(403);

    const okRes = await request(app)
      .get(`/api/admin/campaigns/${currentCamp._id}/awards/students/${stu1._id}/history`)
      .set(adminToken);
    expect(okRes.status).toBe(200);
    expect(okRes.body.data.totalReceivedCount).toBe(2);
    expect(okRes.body.data.records[0].code).toBe("SCH-PRIOR-02");
  });

  test("FIX10-03: Chuyển học sinh khỏi danh sách được chọn bắt buộc nhập lý do, giữ nguyên điểm/hạng gốc, tự động đề xuất người thay thế hợp lệ & ghi AuditLog", async () => {
    const noReasonRes = await request(app)
      .post(`/api/admin/campaigns/${currentCamp._id}/awards/adjust-selection`)
      .set(adminToken)
      .send({
        applicationId: app1._id,
        action: "MOVE_TO_WAITLIST",
        reasonCode: "OTHER",
        reasonText: "",
      });
    expect(noReasonRes.status).toBe(400);

    const moveRes = await request(app)
      .post(`/api/admin/campaigns/${currentCamp._id}/awards/adjust-selection`)
      .set(adminToken)
      .send({
        applicationId: app1._id,
        action: "MOVE_TO_WAITLIST",
        reasonCode: "RECEIVED_RECENT_SCHOLARSHIP",
        reasonText: "Đã nhận học bổng ở chiến dịch gần đây (Tết Ấm 2026)",
      });

    expect(moveRes.status).toBe(200);
    const { adjustedCandidate, recommendedReplacement, rankingData } = moveRes.body.data;

    expect(adjustedCandidate.selectionStatus).toBe("WAITLISTED");
    expect(adjustedCandidate.selectionSource).toBe("ADMIN_ADJUSTED");
    expect(adjustedCandidate.rank).toBe(1);
    expect(adjustedCandidate.primaryScore).toBe(90);

    // Budget and slots update dynamically
    expect(rankingData.allocation.selectedCount).toBe(1);
    expect(rankingData.allocation.vacantSlots).toBe(1);
    expect(rankingData.allocation.totalAllocatedAmount).toBe(1500000);

    // Recommended replacement must be rank #3 (app3), NEVER app1 itself
    expect(recommendedReplacement).not.toBeNull();
    expect(String(recommendedReplacement.applicationId)).toBe(String(app3._id));

    const logs = await AuditLog.find({
      targetType: "ScholarshipCampaign",
      targetId: currentCamp._id,
      action: "SCHOLARSHIP_SELECTION_MOVED_TO_WAITLIST",
    });
    expect(logs.length).toBe(1);
    expect(logs[0].afterState.reasonText).toContain("Tết Ấm 2026");
  });

  test("FIX10-04: Xác nhận thay thế từ dự phòng & chống vượt số suất / nguồn quỹ khả dụng", async () => {
    const promoteRes = await request(app)
      .post(`/api/admin/campaigns/${currentCamp._id}/awards/adjust-selection`)
      .set(adminToken)
      .send({
        applicationId: app3._id,
        action: "PROMOTE_FROM_WAITLIST",
        reasonText: "Xác nhận đưa ứng viên hạng 3 thay thế suất trống",
      });

    expect(promoteRes.status).toBe(200);
    const { adjustedCandidate, rankingData } = promoteRes.body.data;
    expect(adjustedCandidate.selectionStatus).toBe("SELECTED");
    expect(adjustedCandidate.selectionSource).toBe("ADMIN_ADJUSTED");
    expect(adjustedCandidate.rank).toBe(3);
    expect(adjustedCandidate.primaryScore).toBe(70);
    expect(rankingData.allocation.selectedCount).toBe(2);
    expect(rankingData.allocation.vacantSlots).toBe(0);
    expect(rankingData.allocation.totalAllocatedAmount).toBe(3000000);

    // Attempt to restore app1 or promote app4 when 2/2 slots are full -> blocked (400)
    const overBudgetRes = await request(app)
      .post(`/api/admin/campaigns/${currentCamp._id}/awards/adjust-selection`)
      .set(adminToken)
      .send({
        applicationId: app4._id,
        action: "PROMOTE_FROM_WAITLIST",
        reasonText: "Thử vượt ngân sách",
      });
    expect(overBudgetRes.status).toBe(400);
    expect(overBudgetRes.body.message).toMatch(/vượt giới hạn|ngân sách khả dụng/i);
  });

  test("FIX10-05: Không chọn trong đợt này & Khôi phục vào danh sách được chọn khi còn suất trống", async () => {
    const excludeRes = await request(app)
      .post(`/api/admin/campaigns/${currentCamp._id}/awards/adjust-selection`)
      .set(adminToken)
      .send({
        applicationId: app3._id,
        action: "EXCLUDE_THIS_ROUND",
        reasonCode: "OTHER_SUPPORT",
        reasonText: "Đã được hỗ trợ từ nguồn khác",
      });
    expect(excludeRes.status).toBe(200);
    expect(excludeRes.body.data.adjustedCandidate.selectionStatus).toBe("ELIGIBLE_NOT_SELECTED");
    expect(excludeRes.body.data.rankingData.allocation.selectedCount).toBe(1);
    expect(excludeRes.body.data.rankingData.allocation.eligibleNotSelectedCount).toBe(1);

    // Next recommended replacement must skip excluded app3 and suggest app4
    expect(String(excludeRes.body.data.recommendedReplacement.applicationId)).toBe(String(app4._id));

    // Restore app1 into the vacant slot
    const restoreRes = await request(app)
      .post(`/api/admin/campaigns/${currentCamp._id}/awards/adjust-selection`)
      .set(adminToken)
      .send({
        applicationId: app1._id,
        action: "RESTORE_TO_SELECTED",
        reasonText: "Khôi phục bạn Hạng 1 vào danh sách được chọn",
      });
    expect(restoreRes.status).toBe(200);
    expect(restoreRes.body.data.adjustedCandidate.selectionStatus).toBe("SELECTED");
    expect(restoreRes.body.data.rankingData.allocation.selectedCount).toBe(2);
    expect(restoreRes.body.data.rankingData.allocation.totalAllocatedAmount).toBe(3000000);
  });

  test("FIX10-06: Sau khi chốt danh sách và khóa quỹ thì cấm điều chỉnh trực tiếp; mở khóa cho phép điều chỉnh lại; sau khi cấp học bổng thì không thể thay thế", async () => {
    // 1. Exclude app1 and promote app4 so batch contains app2 + app4 (ADMIN_ADJUSTED)
    await request(app)
      .post(`/api/admin/campaigns/${currentCamp._id}/awards/adjust-selection`)
      .set(adminToken)
      .send({
        applicationId: app1._id,
        action: "MOVE_TO_WAITLIST",
        reasonCode: "VOLUNTARY_YIELD",
        reasonText: "Học sinh tự nguyện nhường suất",
      });

    await request(app)
      .post(`/api/admin/campaigns/${currentCamp._id}/awards/adjust-selection`)
      .set(adminToken)
      .send({
        applicationId: app4._id,
        action: "PROMOTE_FROM_WAITLIST",
        reasonText: "Bổ sung thay thế app4",
      });

    // 2. Lock batch
    const lockRes = await request(app)
      .post(`/api/admin/campaigns/${currentCamp._id}/awards/batches`)
      .set(adminToken)
      .send({ batchName: "Đợt FIX 10 Khoá kiểm chứng" });

    expect(lockRes.status).toBe(201);
    const batchId = lockRes.body.data._id;

    // Verify locked item preserves selectionSource & reason
    const lockedApp4Item = await ScholarshipAwardBatchItem.findOne({
      batchId,
      applicationId: app4._id,
    });
    expect(lockedApp4Item.selectionStatus).toBe("SELECTED");
    expect(lockedApp4Item.selectionSource).toBe("ADMIN_ADJUSTED");

    // GET candidates while LOCKED MUST still report the 2 locked selected candidates (not collapse to 0)
    const lockedViewRes = await request(app)
      .get(`/api/admin/campaigns/${currentCamp._id}/awards/candidates`)
      .set(adminToken);
    expect(lockedViewRes.status).toBe(200);
    expect(lockedViewRes.body.data.campaign.isSelectionLocked).toBe(true);
    expect(lockedViewRes.body.data.allocation.selectedCount).toBe(2);
    expect(lockedViewRes.body.data.allocation.totalAllocatedAmount).toBe(3000000);

    // 3. Direct adjustment MUST be blocked while locked (409)
    const blockedRes = await request(app)
      .post(`/api/admin/campaigns/${currentCamp._id}/awards/adjust-selection`)
      .set(adminToken)
      .send({
        applicationId: app4._id,
        action: "MOVE_TO_WAITLIST",
        reasonText: "Thử sửa sau khi khóa",
      });
    expect(blockedRes.status).toBe(409);

    // 4. Controlled unlock re-enables adjustments
    const unlockRes = await request(app)
      .post(`/api/admin/scholarship-award-batches/${batchId}/unlock`)
      .set(adminToken)
      .send({ reason: "Mở khóa có kiểm soát để rà soát lại danh sách" });
    expect(unlockRes.status).toBe(200);

    const adjustAfterUnlock = await request(app)
      .post(`/api/admin/campaigns/${currentCamp._id}/awards/adjust-selection`)
      .set(adminToken)
      .send({
        applicationId: app4._id,
        action: "MOVE_TO_WAITLIST",
        reasonCode: "NEED_RECHECK",
        reasonText: "Cần kiểm tra lại thông tin",
      });
    expect(adjustAfterUnlock.status).toBe(200);

    // Promote app5 and re-lock + disburse cleanly
    await request(app)
      .post(`/api/admin/campaigns/${currentCamp._id}/awards/adjust-selection`)
      .set(adminToken)
      .send({
        applicationId: app5._id,
        action: "PROMOTE_FROM_WAITLIST",
        reasonText: "Thay thế bằng app5",
      });

    const lock2Res = await request(app)
      .post(`/api/admin/campaigns/${currentCamp._id}/awards/batches`)
      .set(adminToken)
      .send({ batchName: "Đợt FIX 10 Giải ngân chính thức" });
    expect(lock2Res.status).toBe(201);
    const batch2Id = lock2Res.body.data._id;

    const disbRes = await request(app)
      .post(`/api/admin/scholarship-award-batches/${batch2Id}/execute`)
      .set(adminToken)
      .send({ isConfirmed: true });
    expect(disbRes.status).toBe(200);
    expect(disbRes.body.data.successCount).toBe(2);

    // After disbursement, app2 & app5 received active scholarships in THIS campaign -> never selectable/adjustable
    const postDisbCandidates = await request(app)
      .get(`/api/admin/campaigns/${currentCamp._id}/awards/candidates`)
      .set(adminToken);
    expect(postDisbCandidates.status).toBe(200);
    const postAppIds = postDisbCandidates.body.data.candidates.map((c) => String(c.applicationId));
    expect(postAppIds).not.toContain(String(app2._id));
    expect(postAppIds).not.toContain(String(app5._id));
  });
});
