const request = require("supertest");
const app = require("../src/app");
const { connectDB, clearDB, disconnectDB } = require("./helpers/db");
const {
  User,
  ScholarshipCampaign,
  Scholarship,
  ScholarshipApplication,
  VerificationOrganization,
  VerificationOrganizationMember,
} = require("../src/models");
const { signAccessToken } = require("../src/utils/jwt");
const scholarshipService = require("../src/services/scholarshipService");
const paperDossierService = require("../src/services/paperDossierService");
const verificationAssignmentService = require("../src/services/verificationAssignmentService");
const aiChatKnowledge = require("../src/services/aiChatKnowledge");

const auth = (user) => ({
  Authorization: `Bearer ${signAccessToken(user)}`,
});

describe("FIX-SCH-01 — Retire STAFF, Single Active MANAGER, Block V3 Self-Apply & Sync AI", () => {
  let adminUser;
  let studentUser;
  let orgA;
  let orgB;
  let managerAUser;
  let managerBUser;
  let legacyStaffUser;
  let legacyStaffMember;
  let campaign;

  beforeAll(async () => {
    await connectDB();
    await clearDB();

    adminUser = await User.create({
      email: "admin.fixsch01@test.vn",
      passwordHash: "hash",
      role: "ADMIN",
      status: "ACTIVE",
    });

    studentUser = await User.create({
      email: "student.fixsch01@test.vn",
      passwordHash: "hash",
      role: "STUDENT",
      status: "ACTIVE",
      studentProfile: { fullName: "Nguyễn Văn Học Sinh" },
    });

    orgA = await VerificationOrganization.create({
      code: "SCH-FIX01-A",
      name: "Trường THPT Fix01 A",
      type: "SCHOOL",
      status: "ACTIVE",
      email: "thpta@school.vn",
      provinceCode: "01",
      provinceName: "TP Hà Nội",
      representative: { fullName: "Hiệu trưởng A", phone: "0901000001" },
    });

    orgB = await VerificationOrganization.create({
      code: "SCH-FIX01-B",
      name: "Trường THPT Fix01 B",
      type: "SCHOOL",
      status: "ACTIVE",
      email: "thptb@school.vn",
      provinceCode: "01",
      provinceName: "TP Hà Nội",
      representative: { fullName: "Hiệu trưởng B", phone: "0901000002" },
    });

    managerAUser = await User.create({
      email: "manager.a@school.vn",
      passwordHash: "hash",
      role: "VERIFIER",
      status: "ACTIVE",
      verifierProfile: { fullName: "Quản lý A" },
    });

    managerBUser = await User.create({
      email: "manager.b@school.vn",
      passwordHash: "hash",
      role: "VERIFIER",
      status: "ACTIVE",
      verifierProfile: { fullName: "Quản lý B" },
    });

    await VerificationOrganizationMember.create({
      organizationId: orgA._id,
      userId: managerAUser._id,
      memberRole: "MANAGER",
      status: "ACTIVE",
      joinedAt: new Date(),
    });

    await VerificationOrganizationMember.create({
      organizationId: orgB._id,
      userId: managerBUser._id,
      memberRole: "MANAGER",
      status: "ACTIVE",
      joinedAt: new Date(),
    });

    // Historical STAFF account preserved in DB
    legacyStaffUser = await User.create({
      email: "legacy.staff@school.vn",
      passwordHash: "hash",
      role: "VERIFIER",
      status: "ACTIVE",
      verifierProfile: { fullName: "Chuyên viên Cũ" },
    });

    legacyStaffMember = await VerificationOrganizationMember.create({
      organizationId: orgA._id,
      userId: legacyStaffUser._id,
      memberRole: "STAFF",
      status: "ACTIVE",
      joinedAt: new Date(),
    });

    const now = Date.now();
    campaign = await ScholarshipCampaign.create({
      title: "Chiến dịch Học bổng Đề cử FIX-SCH-01",
      createdBy: adminUser._id,
      verificationWorkflow: "ORGANIZATION_BASED",
      targetBudget: 15000000,
      fundedAmount: 15000000,
      expectedSlots: 10,
      awardAmountPerStudent: 1500000,
      status: "OPEN_FOR_FUNDING",
      fundingStart: new Date(now - 5 * 86400000),
      fundingEnd: new Date(now + 10 * 86400000),
      applicationStart: new Date(now - 2 * 86400000),
      applicationEnd: new Date(now + 15 * 86400000),
      nominationQuotas: [
        { organizationId: orgA._id, quota: 3 },
        { organizationId: orgB._id, quota: 2 },
      ],
    });
  });

  afterAll(async () => {
    await clearDB();
    await disconnectDB();
  });

  describe("A. Single MANAGER & STAFF Retirement", () => {
    test("Admin cannot create or invite a STAFF member", async () => {
      const res = await request(app)
        .post(`/api/admin/verification-organizations/${orgA._id}/members/invite`)
        .set(auth(adminUser))
        .send({
          email: "new.staff@school.vn",
          fullName: "Nhân sự mới",
          memberRole: "STAFF",
          temporaryPassword: "Password@123",
        });

      expect(res.status).toBe(400);
      expect(res.body.code).toBe("VERIFIER_STAFF_RETIRED");
    });

    test("Admin cannot create a second active MANAGER in the same school (including concurrent requests)", async () => {
      const orgC = await VerificationOrganization.create({
        code: "SCH-FIX01-C",
        name: "Trường THPT Fix01 C",
        type: "SCHOOL",
        status: "ACTIVE",
        email: "thptc@school.vn",
        provinceCode: "01",
        provinceName: "TP Hà Nội",
        representative: { fullName: "Hiệu trưởng C", phone: "0901000003" },
      });

      const [r1, r2] = await Promise.all([
        request(app)
          .post(`/api/admin/verification-organizations/${orgC._id}/members/invite`)
          .set(auth(adminUser))
          .send({
            email: "mgr.c1@school.vn",
            fullName: "Quản lý C1",
            memberRole: "MANAGER",
            temporaryPassword: "Password@123",
          }),
        request(app)
          .post(`/api/admin/verification-organizations/${orgC._id}/members/invite`)
          .set(auth(adminUser))
          .send({
            email: "mgr.c2@school.vn",
            fullName: "Quản lý C2",
            memberRole: "MANAGER",
            temporaryPassword: "Password@123",
          }),
      ]);

      const statuses = [r1.status, r2.status].sort();
      expect(statuses).toEqual([201, 409]);

      const activeManagers = await VerificationOrganizationMember.countDocuments({
        organizationId: orgC._id,
        memberRole: "MANAGER",
        status: "ACTIVE",
      });
      expect(activeManagers).toBe(1);
    });

    test("Admin cannot demote MANAGER to STAFF or auto-promote STAFF to MANAGER", async () => {
      const managerMember = await VerificationOrganizationMember.findOne({
        organizationId: orgA._id,
        userId: managerAUser._id,
      });

      const demoteRes = await request(app)
        .put(`/api/admin/verification-organizations/${orgA._id}/members/${managerMember._id}/role`)
        .set(auth(adminUser))
        .send({ memberRole: "STAFF" });
      expect(demoteRes.status).toBe(400);
      expect(demoteRes.body.code).toBe("VERIFIER_STAFF_RETIRED");

      const promoteRes = await request(app)
        .put(`/api/admin/verification-organizations/${orgA._id}/members/${legacyStaffMember._id}/role`)
        .set(auth(adminUser))
        .send({ memberRole: "MANAGER" });
      expect(promoteRes.status).toBe(400);
      expect(promoteRes.body.code).toBe("STAFF_PROMOTION_DISABLED");
    });

    test("Historical STAFF account is blocked with 403 VERIFIER_STAFF_RETIRED across verifier APIs while DB record is preserved", async () => {
      const meRes = await request(app).get("/api/verifier/me").set(auth(legacyStaffUser));
      expect(meRes.status).toBe(403);
      expect(meRes.body.code).toBe("VERIFIER_STAFF_RETIRED");
      expect(meRes.body.message).toMatch(/Vai trò chuyên viên không còn được sử dụng/i);

      const nomRes = await request(app)
        .get("/api/verifier/nominations/campaigns")
        .set(auth(legacyStaffUser));
      expect(nomRes.status).toBe(403);
      expect(nomRes.body.code).toBe("VERIFIER_STAFF_RETIRED");

      // Record still preserved
      const preserved = await VerificationOrganizationMember.findById(legacyStaffMember._id);
      expect(preserved).toBeTruthy();
      expect(preserved.memberRole).toBe("STAFF");
    });

    test("Admin can replace MANAGER atomically, revoking old manager and preserving history", async () => {
      const res = await request(app)
        .post(`/api/admin/verification-organizations/${orgB._id}/manager/replace`)
        .set(auth(adminUser))
        .send({
          email: "manager.b.new@school.vn",
          fullName: "Quản lý B Mới",
          temporaryPassword: "Password@123",
          reason: "Điều chuyển công tác",
        });

      expect(res.status).toBe(201);
      expect(res.body.data.member.memberRole).toBe("MANAGER");
      expect(res.body.data.revokedManagerCount).toBe(1);

      const activeCount = await VerificationOrganizationMember.countDocuments({
        organizationId: orgB._id,
        memberRole: "MANAGER",
        status: "ACTIVE",
      });
      expect(activeCount).toBe(1);

      const oldMember = await VerificationOrganizationMember.findOne({
        organizationId: orgB._id,
        userId: managerBUser._id,
      });
      expect(oldMember.status).toBe("REVOKED");
    });
  });

  describe("B. Block Student Self-Application & Legacy V3 Admin Intake", () => {
    test("Student self-apply routes return 403 SELF_APPLY_DISABLED with official message", async () => {
      const applyRes = await request(app)
        .post(`/api/campaigns/${campaign._id}/applications`)
        .set(auth(studentUser))
        .send({ statement: "Test" });
      expect(applyRes.status).toBe(403);
      expect(applyRes.body.code).toBe("SELF_APPLY_DISABLED");
      expect(applyRes.body.message).toContain("nhà trường đề cử");

      const dossierRes = await request(app)
        .post(`/api/campaigns/${campaign._id}/dossiers`)
        .set(auth(studentUser))
        .send({ saveAsDraft: true });
      expect(dossierRes.status).toBe(403);
      expect(dossierRes.body.code).toBe("SELF_APPLY_DISABLED");
    });

    test("Service layer directly blocks student self-apply, paper dossier intake, and V3 bulk assignment on ORGANIZATION_BASED campaigns", async () => {
      await expect(
        scholarshipService.applyForScholarship(studentUser._id, campaign._id, {})
      ).rejects.toMatchObject({ code: "SELF_APPLY_DISABLED", statusCode: 403 });

      await expect(
        paperDossierService.intakePaperDossier(adminUser._id, {
          campaignId: campaign._id.toString(),
          postalInfo: { senderName: "Test", senderPhone: "0901234567" },
        })
      ).rejects.toMatchObject({ code: "PAPER_DOSSIER_DISABLED", statusCode: 403 });

      await expect(
        verificationAssignmentService.executeBulkAssignment(adminUser._id, campaign._id.toString(), {
          applicationIds: [new ScholarshipApplication()._id.toString()],
          organizationId: orgA._id.toString(),
          deadlineAt: new Date(Date.now() + 86400000).toISOString(),
        })
      ).rejects.toMatchObject({ code: "LEGACY_ASSIGNMENT_DISABLED", statusCode: 403 });
    });

    test("Student can still view previously awarded scholarships", async () => {
      await Scholarship.create({
        campaignId: campaign._id,
        applicationId: new ScholarshipApplication()._id,
        studentId: studentUser._id,
        allocatedAmount: 1500000,
        remainingAmount: 1500000,
        usedAmount: 0,
        status: "ACTIVE",
        validFrom: new Date(Date.now() - 86400000),
        expiresAt: new Date(Date.now() + 90 * 86400000),
      });

      const res = await request(app).get("/api/me/scholarships").set(auth(studentUser));
      expect(res.status).toBe(200);
      expect(res.body.data.length).toBe(1);
    });
  });

  describe("C. AI Knowledge Synchronization", () => {
    test("AI chat knowledge reflects school nomination, single MANAGER, public donation without login, and no retired Sponsor Portal", () => {
      expect(aiChatKnowledge.POLICY).toContain("không tự nộp đơn xin học bổng");
      expect(aiChatKnowledge.POLICY).toContain("MANAGER");
      expect(aiChatKnowledge.POLICY).toContain("không cần đăng nhập");
      expect(aiChatKnowledge.ROLE_GUIDES.STUDENT).toContain("Học bổng của tôi");
      expect(aiChatKnowledge.ROLE_GUIDES.SPONSOR).toContain("/campaigns");
    });
  });
});
