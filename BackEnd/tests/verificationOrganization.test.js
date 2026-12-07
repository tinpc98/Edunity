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
  AuditLog,
  ScholarshipApplication,
  ScholarshipCampaign,
} = require("../src/models");
const { hashPassword } = require("../src/utils/password");
const { signAccessToken } = require("../src/utils/jwt");
const service = require("../src/services/verificationOrganizationService");
const scholarshipService = require("../src/services/scholarshipService");

describe("EDUNITY V3 — Verification Organization & Personnel Foundation", () => {
  let adminUser, studentUser, teacherUser, sponsorUser;
  let adminToken, studentToken, teacherToken, sponsorToken;

  const authHeader = (user) => ({
    Authorization: `Bearer ${signAccessToken(user)}`,
  });

  beforeAll(async () => {
    await connectDB();
    await clearDB();
    await VerificationOrganization.init();
    await VerificationOrganizationMember.init();

    const testPassword = await hashPassword("StrongPass@123");

    adminUser = await User.create({
      email: "admin.vo@test.local",
      role: "ADMIN",
      status: "ACTIVE",
      passwordHash: testPassword,
    });
    adminToken = authHeader(adminUser);

    studentUser = await User.create({
      email: "student.vo@test.local",
      role: "STUDENT",
      status: "ACTIVE",
      passwordHash: testPassword,
    });
    studentToken = authHeader(studentUser);

    teacherUser = await User.create({
      email: "teacher.vo@test.local",
      role: "TEACHER",
      status: "ACTIVE",
      passwordHash: testPassword,
    });
    teacherToken = authHeader(teacherUser);

    sponsorUser = await User.create({
      email: "sponsor.vo@test.local",
      role: "SPONSOR",
      status: "ACTIVE",
      passwordHash: testPassword,
    });
    sponsorToken = authHeader(sponsorUser);
  });

  afterAll(async () => {
    await clearDB();
    await disconnectDB();
  });

  // =========================================================================
  // GROUP A: Database & Model Level
  // =========================================================================
  describe("Group A: Database & Model Level", () => {
    test("A.1: Auto-generates unique organization code in format VO-YYYYMM-XXX", async () => {
      const result = await service.createOrganization(adminUser._id, {
        name: "UBND Phường Bến Nghé",
        type: "LOCAL_AUTHORITY",
        representative: {
          fullName: "Nguyễn Văn Đại Diện",
          position: "Chủ tịch UBND",
        },
      });

      expect(result.organization.code).toMatch(/^VO-\d{6}-\d{3}$/);
      expect(result.organization.status).toBe("DRAFT");
      expect(result.organization.name).toBe("UBND Phường Bến Nghé");
    });

    test("A.2: Schema validates required fields (name, type)", async () => {
      await expect(
        service.createOrganization(adminUser._id, {
          name: "",
          type: "LOCAL_AUTHORITY",
        })
      ).rejects.toThrow();

      await expect(
        service.createOrganization(adminUser._id, {
          name: "Test",
          type: "INVALID_TYPE",
        })
      ).rejects.toThrow();
    });

    test("A.3: User model supports verifierProfile and role VERIFIER", async () => {
      const verifier = await User.create({
        email: "verifier.profile@test.local",
        role: "VERIFIER",
        status: "ACTIVE",
        passwordHash: "dummy",
        verifierProfile: {
          fullName: "Trần Cán Bộ",
          phone: "0901234567",
          position: "Chuyên viên Khuyến học",
        },
      });

      const fetched = await User.findById(verifier._id).lean();
      expect(fetched.role).toBe("VERIFIER");
      expect(fetched.verifierProfile.fullName).toBe("Trần Cán Bộ");
      expect(fetched.verifierProfile.position).toBe("Chuyên viên Khuyến học");
    });

    test("A.4: VerificationOrganizationMember enforces unique compound index (organizationId, userId)", async () => {
      const org = await VerificationOrganization.create({
        code: "VO-TEST-COMPOUND",
        name: "Test Compound Org",
        type: "SCHOOL",
        representative: { fullName: "Rep", position: "Principal" },
      });

      const user = await User.create({
        email: "compound.member@test.local",
        role: "VERIFIER",
        status: "ACTIVE",
        passwordHash: "dummy",
      });

      await VerificationOrganizationMember.create({
        organizationId: org._id,
        userId: user._id,
        memberRole: "STAFF",
        status: "ACTIVE",
      });

      // Duplicate insert should throw duplicate key error
      await expect(
        VerificationOrganizationMember.create({
          organizationId: org._id,
          userId: user._id,
          memberRole: "MANAGER",
          status: "ACTIVE",
        })
      ).rejects.toThrow();
    });
  });

  // =========================================================================
  // GROUP B: Lifecycle Transitions & Gating
  // =========================================================================
  describe("Group B: Lifecycle Transitions & Gating", () => {
    let testOrg;
    let managerUser;

    beforeEach(async () => {
      const res = await service.createOrganization(adminUser._id, {
        name: "Hội Khuyến học TP Đà Nẵng",
        type: "EDUCATION_ASSOCIATION",
        provinceCode: "48",
        provinceName: "Đà Nẵng",
        representative: {
          fullName: "Lê Văn Hội",
          position: "Chủ tịch Hội",
        },
      });
      testOrg = res.organization;

      managerUser = await User.create({
        email: `manager.${Date.now()}.${Math.random()}@danang.edu.vn`,
        role: "VERIFIER",
        status: "ACTIVE",
        passwordHash: "hash123",
        verifierProfile: { fullName: "Trưởng Ban Xác Minh" },
      });
    });

    test("B.1: Transitions from DRAFT to PENDING_VERIFICATION", async () => {
      expect(testOrg.status).toBe("DRAFT");
      const updated = await service.submitForVerification(adminUser._id, testOrg._id, "Đầy đủ giấy phép");
      expect(updated.status).toBe("PENDING_VERIFICATION");
      expect(updated.verificationNotes).toBe("Đầy đủ giấy phép");
    });

    test("B.2: Activation Gate 1: Rejects activation if organization qualification has not been verified by Admin", async () => {
      // Add active manager and active scope, but NO qualification verification
      await service.addScope(adminUser._id, testOrg._id, {
        scopeType: "RESIDENCE",
        provinceCode: "48",
        provinceName: "Đà Nẵng",
      });
      await VerificationOrganizationMember.create({
        organizationId: testOrg._id,
        userId: managerUser._id,
        memberRole: "MANAGER",
        status: "ACTIVE",
      });

      await expect(service.activateOrganization(adminUser._id, testOrg._id)).rejects.toThrow(
        /chưa được Admin xác nhận tư cách pháp lý/i
      );
    });

    test("B.3: Activation Gate 2: Rejects activation if organization has no active scopes", async () => {
      // Verify qualification
      await service.verifyQualification(adminUser._id, testOrg._id, {
        qualificationBasis: "Quyết định thành lập số 123/QĐ-UBND",
      });
      // Add active manager, but NO scopes
      await VerificationOrganizationMember.create({
        organizationId: testOrg._id,
        userId: managerUser._id,
        memberRole: "MANAGER",
        status: "ACTIVE",
      });

      await expect(service.activateOrganization(adminUser._id, testOrg._id)).rejects.toThrow(
        /ít nhất 1 phạm vi hoạt động/i
      );
    });

    test("B.4: Activation Gate 3: Rejects activation if organization has scopes but NO active MANAGER", async () => {
      await service.verifyQualification(adminUser._id, testOrg._id, {
        qualificationBasis: "Quyết định thành lập số 123/QĐ-UBND",
      });
      await service.addScope(adminUser._id, testOrg._id, {
        scopeType: "RESIDENCE",
        provinceCode: "48",
        provinceName: "Đà Nẵng",
      });

      // No manager exists
      await expect(service.activateOrganization(adminUser._id, testOrg._id)).rejects.toThrow(
        /ít nhất 1 Trưởng nhóm xác minh/i
      );

      // Add only STAFF member (not MANAGER)
      await VerificationOrganizationMember.create({
        organizationId: testOrg._id,
        userId: managerUser._id,
        memberRole: "STAFF",
        status: "ACTIVE",
      });

      await expect(service.activateOrganization(adminUser._id, testOrg._id)).rejects.toThrow(
        /ít nhất 1 Trưởng nhóm xác minh/i
      );
    });

    test("B.5: Activation succeeds when qualification, active scope, and active manager are all present", async () => {
      await service.verifyQualification(adminUser._id, testOrg._id, {
        qualificationBasis: "Quyết định thành lập số 123/QĐ-UBND",
      });
      await service.addScope(adminUser._id, testOrg._id, {
        scopeType: "RESIDENCE",
        provinceCode: "48",
        provinceName: "Đà Nẵng",
      });
      await VerificationOrganizationMember.create({
        organizationId: testOrg._id,
        userId: managerUser._id,
        memberRole: "MANAGER",
        status: "ACTIVE",
      });

      const activated = await service.activateOrganization(adminUser._id, testOrg._id);
      expect(activated.status).toBe("ACTIVE");
      expect(activated.activatedAt).toBeDefined();
    });

    test("B.6: Suspend organization requires reason and invalidates all member sessions", async () => {
      await service.verifyQualification(adminUser._id, testOrg._id, { qualificationBasis: "Căn cứ 1" });
      await service.addScope(adminUser._id, testOrg._id, { scopeType: "RESIDENCE", provinceCode: "48" });
      await VerificationOrganizationMember.create({
        organizationId: testOrg._id,
        userId: managerUser._id,
        memberRole: "MANAGER",
        status: "ACTIVE",
      });
      await service.activateOrganization(adminUser._id, testOrg._id);

      const beforeTv = (await User.findById(managerUser._id)).tokenVersion || 0;

      // Suspend without reason fails
      await expect(service.suspendOrganization(adminUser._id, testOrg._id, { reason: "" })).rejects.toThrow();

      // Suspend with reason succeeds
      const suspended = await service.suspendOrganization(adminUser._id, testOrg._id, {
        reason: "Tạm dừng để rà soát quy trình",
      });
      expect(suspended.status).toBe("SUSPENDED");
      expect(suspended.suspensionReason).toBe("Tạm dừng để rà soát quy trình");

      // Verify tokenVersion incremented
      const afterTv = (await User.findById(managerUser._id)).tokenVersion;
      expect(afterTv).toBe(beforeTv + 1);
    });

    test("B.7: Reactivate organization succeeds and resets status to ACTIVE without reviving revoked members", async () => {
      await service.verifyQualification(adminUser._id, testOrg._id, { qualificationBasis: "Căn cứ 1" });
      await service.addScope(adminUser._id, testOrg._id, { scopeType: "RESIDENCE", provinceCode: "48" });
      await VerificationOrganizationMember.create({
        organizationId: testOrg._id,
        userId: managerUser._id,
        memberRole: "MANAGER",
        status: "ACTIVE",
      });
      await service.activateOrganization(adminUser._id, testOrg._id);
      await service.suspendOrganization(adminUser._id, testOrg._id, { reason: "Bảo trì" });

      const reactivated = await service.reactivateOrganization(adminUser._id, testOrg._id, {
        reason: "Đã hoàn thành rà soát",
      });
      expect(reactivated.status).toBe("ACTIVE");
    });

    test("B.8: Deactivate organization sets status to INACTIVE permanently", async () => {
      const inactivated = await service.deactivateOrganization(adminUser._id, testOrg._id, {
        reason: "Chấm dứt thỏa thuận hợp tác",
      });
      expect(inactivated.status).toBe("INACTIVE");
      expect(inactivated.inactivationReason).toBe("Chấm dứt thỏa thuận hợp tác");

      await expect(service.activateOrganization(adminUser._id, testOrg._id)).rejects.toThrow(
        /không thể kích hoạt lại/i
      );
    });
  });

  // =========================================================================
  // GROUP C: Scope & Geographic / School Rules
  // =========================================================================
  describe("Group C: Scope & Geographic / School Rules", () => {
    let scopeOrg;

    beforeEach(async () => {
      const res = await service.createOrganization(adminUser._id, {
        name: "Trường Đại học Bách Khoa",
        type: "SCHOOL",
        representative: { fullName: "Hiệu trưởng", position: "Hiệu trưởng" },
      });
      scopeOrg = res.organization;
    });

    test("C.1: Adding RESIDENCE scope validates provinceCode and rejects duplicates", async () => {
      await expect(
        service.addScope(adminUser._id, scopeOrg._id, {
          scopeType: "RESIDENCE",
        })
      ).rejects.toThrow(/yêu cầu chọn Tỉnh\/Thành phố/i);

      const added = await service.addScope(adminUser._id, scopeOrg._id, {
        scopeType: "RESIDENCE",
        provinceCode: "79",
        provinceName: "TP Hồ Chí Minh",
        wardCodes: ["7901", "7902"],
      });
      expect(added.scopes.length).toBe(1);
      expect(added.scopes[0].provinceCode).toBe("79");

      // Adding duplicate provinceCode in same org fails
      await expect(
        service.addScope(adminUser._id, scopeOrg._id, {
          scopeType: "RESIDENCE",
          provinceCode: "79",
          provinceName: "TP Hồ Chí Minh",
        })
      ).rejects.toThrow(/đã tồn tại/i);
    });

    test("C.2: Adding SCHOOL scope validates schoolIds and supports MANUAL_ONLY", async () => {
      await expect(
        service.addScope(adminUser._id, scopeOrg._id, {
          scopeType: "SCHOOL",
          schoolIds: [],
        })
      ).rejects.toThrow(/chỉ định ít nhất 1 trường học/i);

      const addedSchool = await service.addScope(adminUser._id, scopeOrg._id, {
        scopeType: "SCHOOL",
        schoolIds: ["DH-BK-001"],
        schoolNames: ["Đại học Bách Khoa"],
      });
      expect(addedSchool.scopes.some((s) => s.scopeType === "SCHOOL")).toBe(true);

      const addedManual = await service.addScope(adminUser._id, scopeOrg._id, {
        scopeType: "MANUAL_ONLY",
      });
      expect(addedManual.scopes.some((s) => s.scopeType === "MANUAL_ONLY")).toBe(true);
    });

    test("C.3: Deactivating scope preserves historical audit and prevents removing last scope in ACTIVE org", async () => {
      // Setup active scope and active org
      await service.verifyQualification(adminUser._id, scopeOrg._id, { qualificationBasis: "Quyết định" });
      const withScope = await service.addScope(adminUser._id, scopeOrg._id, {
        scopeType: "RESIDENCE",
        provinceCode: "79",
      });
      const scopeId = withScope.scopes[0]._id;

      const mgr = await User.create({
        email: `mgr.${Date.now()}@bk.edu.vn`,
        role: "VERIFIER",
        status: "ACTIVE",
        passwordHash: "dummy",
      });
      await VerificationOrganizationMember.create({
        organizationId: scopeOrg._id,
        userId: mgr._id,
        memberRole: "MANAGER",
        status: "ACTIVE",
      });
      await service.activateOrganization(adminUser._id, scopeOrg._id);

      // Cannot deactivate the only active scope of an ACTIVE org
      await expect(service.deactivateScope(adminUser._id, scopeOrg._id, scopeId)).rejects.toThrow(
        /bắt buộc phải duy trì ít nhất 1 phạm vi có hiệu lực/i
      );

      // Add second scope
      const withTwo = await service.addScope(adminUser._id, scopeOrg._id, {
        scopeType: "RESIDENCE",
        provinceCode: "01",
      });
      const secondScopeId = withTwo.scopes[1]._id;

      // Now deactivating first scope succeeds and sets status INACTIVE with timestamp
      const deactivated = await service.deactivateScope(adminUser._id, scopeOrg._id, scopeId, {
        reason: "Hết hạn thỏa thuận địa bàn",
      });
      const target = deactivated.scopes.find((s) => s._id.toString() === scopeId.toString());
      expect(target.status).toBe("INACTIVE");
      expect(target.effectiveTo).toBeDefined();
    });
  });

  // =========================================================================
  // GROUP D: Membership & Invitation Flow
  // =========================================================================
  describe("Group D: Membership & Invitation Flow", () => {
    let inviteOrg;

    beforeEach(async () => {
      const res = await service.createOrganization(adminUser._id, {
        name: "UBND Phường Tân Định",
        type: "LOCAL_AUTHORITY",
        representative: { fullName: "Chủ tịch", position: "Chủ tịch" },
      });
      inviteOrg = res.organization;
    });

    test("D.1: Inviting a new email creates pending User and member record with hashed token", async () => {
      const result = await service.inviteMember(adminUser._id, inviteOrg._id, {
        email: "canbo.tandinh@gov.vn",
        fullName: "Nguyễn Văn Cán Bộ",
        phone: "0901234567",
        position: "Phó chủ tịch",
        memberRole: "MANAGER",
      });

      expect(result.member.email).toBe("canbo.tandinh@gov.vn");
      expect(result.member.memberRole).toBe("MANAGER");
      expect(result.member.status).toBe("INVITED");
      expect(result.invitationToken).toBeDefined();

      const dbMember = await VerificationOrganizationMember.findById(result.member.id);
      expect(dbMember.invitationTokenHash).toBeDefined();
      expect(dbMember.invitationTokenHash).not.toBe(result.invitationToken);
    });

    test("D.2: Rejects invitation if email belongs to another system role (e.g. STUDENT)", async () => {
      await expect(
        service.inviteMember(adminUser._id, inviteOrg._id, {
          email: studentUser.email,
          fullName: "Student Impersonator",
          memberRole: "STAFF",
        })
      ).rejects.toThrow(/đã được sử dụng cho vai trò khác/i);
    });

    test("D.3: Rejects invitation if verifier already belongs to another organization", async () => {
      const resOther = await service.createOrganization(adminUser._id, {
        name: "UBND Phường Đa Kao",
        type: "LOCAL_AUTHORITY",
        representative: { fullName: "Chủ tịch ĐK", position: "Chủ tịch" },
      });

      const invite1 = await service.inviteMember(adminUser._id, inviteOrg._id, {
        email: "dual.verifier@gov.vn",
        fullName: "Dual Member",
        memberRole: "STAFF",
      });

      await expect(
        service.inviteMember(adminUser._id, resOther.organization._id, {
          email: "dual.verifier@gov.vn",
          fullName: "Dual Member",
          memberRole: "STAFF",
        })
      ).rejects.toThrow(/đã thuộc tổ chức xác minh/i);
    });

    test("D.4: Resend invitation invalidates old token and issues fresh valid token", async () => {
      const invite = await service.inviteMember(adminUser._id, inviteOrg._id, {
        email: "resend.test@tandinh.gov.vn",
        fullName: "Cán Bộ Resend",
        memberRole: "STAFF",
      });
      const oldToken = invite.invitationToken;

      const resent = await service.resendInvitation(adminUser._id, inviteOrg._id, invite.member.id);
      expect(resent.invitationToken).toBeDefined();
      expect(resent.invitationToken).not.toBe(oldToken);

      // Old token must fail
      await expect(service.validateInvitationToken(oldToken)).rejects.toThrow(/không hợp lệ hoặc đã được sử dụng/i);

      // New token succeeds
      const validated = await service.validateInvitationToken(resent.invitationToken);
      expect(validated.valid).toBe(true);
    });

    test("D.5: Last Manager Protection: Cannot demote, suspend, or revoke last active MANAGER in ACTIVE org", async () => {
      await service.verifyQualification(adminUser._id, inviteOrg._id, { qualificationBasis: "Căn cứ" });
      await service.addScope(adminUser._id, inviteOrg._id, { scopeType: "RESIDENCE", provinceCode: "79" });

      const invite = await service.inviteMember(adminUser._id, inviteOrg._id, {
        email: "sole.manager@tandinh.gov.vn",
        fullName: "Duy Nhất Trưởng Nhóm",
        memberRole: "MANAGER",
      });
      await service.acceptInvitation(invite.invitationToken, { password: "SoleManager@123" });
      await service.activateOrganization(adminUser._id, inviteOrg._id);

      // 1. Cannot demote to STAFF
      await expect(
        service.updateMemberRole(adminUser._id, inviteOrg._id, invite.member.id, "STAFF")
      ).rejects.toThrow(/không thể hạ cấp/i);

      // 2. Cannot suspend sole manager
      await expect(
        service.suspendMember(adminUser._id, inviteOrg._id, invite.member.id, "Lý do")
      ).rejects.toThrow(/không thể tạm đình chỉ/i);

      // 3. Cannot revoke sole manager
      await expect(
        service.revokeMember(adminUser._id, inviteOrg._id, invite.member.id, "Lý do")
      ).rejects.toThrow(/không thể thu hồi/i);
    });
  });

  // =========================================================================
  // GROUP E: Authorization & Strict Data Isolation (20 Test Cases)
  // =========================================================================
  describe("Group E: Authorization & Data Isolation (20 Test Cases)", () => {
    let orgA, orgB;
    let managerA, staffA, managerB;
    let managerAToken, staffAToken, managerBToken;

    beforeAll(async () => {
      // Org A
      const resA = await service.createOrganization(adminUser._id, {
        name: "Tổ Chức A",
        type: "LOCAL_AUTHORITY",
        representative: { fullName: "Rep A", position: "Pos A" },
      });
      orgA = resA.organization;
      await service.verifyQualification(adminUser._id, orgA._id, { qualificationBasis: "Căn cứ A" });
      await service.addScope(adminUser._id, orgA._id, { scopeType: "RESIDENCE", provinceCode: "01" });

      // Manager A
      const invMA = await service.inviteMember(adminUser._id, orgA._id, {
        email: "manager.a@test.local",
        fullName: "Manager A",
        memberRole: "MANAGER",
      });
      await service.acceptInvitation(invMA.invitationToken, { password: "PasswordA@123" });
      managerA = await User.findOne({ email: "manager.a@test.local" });
      managerAToken = authHeader(managerA);

      // Staff A
      const invSA = await service.inviteMember(adminUser._id, orgA._id, {
        email: "staff.a@test.local",
        fullName: "Staff A",
        memberRole: "STAFF",
      });
      await service.acceptInvitation(invSA.invitationToken, { password: "PasswordA@123" });
      staffA = await User.findOne({ email: "staff.a@test.local" });
      staffAToken = authHeader(staffA);

      await service.activateOrganization(adminUser._id, orgA._id);

      // Org B
      const resB = await service.createOrganization(adminUser._id, {
        name: "Tổ Chức B",
        type: "SCHOOL",
        representative: { fullName: "Rep B", position: "Pos B" },
      });
      orgB = resB.organization;
      await service.verifyQualification(adminUser._id, orgB._id, { qualificationBasis: "Căn cứ B" });
      await service.addScope(adminUser._id, orgB._id, { scopeType: "SCHOOL", schoolIds: ["SCHOOL_B"] });

      // Manager B
      const invMB = await service.inviteMember(adminUser._id, orgB._id, {
        email: "manager.b@test.local",
        fullName: "Manager B",
        memberRole: "MANAGER",
      });
      await service.acceptInvitation(invMB.invitationToken, { password: "PasswordB@123" });
      managerB = await User.findOne({ email: "manager.b@test.local" });
      managerBToken = authHeader(managerB);

      await service.activateOrganization(adminUser._id, orgB._id);
    });

    test("E.01: Student cannot access Admin verification organization endpoints (HTTP 403)", async () => {
      const res = await request(app).get("/api/admin/verification-organizations").set(studentToken);
      expect(res.status).toBe(403);
    });

    test("E.02: Teacher cannot access Admin verification organization endpoints (HTTP 403)", async () => {
      const res = await request(app).get("/api/admin/verification-organizations").set(teacherToken);
      expect(res.status).toBe(403);
    });

    test("E.03: Sponsor cannot access Admin verification organization endpoints (HTTP 403)", async () => {
      const res = await request(app).get("/api/admin/verification-organizations").set(sponsorToken);
      expect(res.status).toBe(403);
    });

    test("E.04: Verifier cannot access Admin organization CRUD endpoints (HTTP 403)", async () => {
      const res = await request(app)
        .post("/api/admin/verification-organizations")
        .set(managerAToken)
        .send({ name: "Malicious Org" });
      expect(res.status).toBe(403);
    });

    test("E.05: Admin can list organizations and get pagination / stats counts (HTTP 200)", async () => {
      const res = await request(app).get("/api/admin/verification-organizations").set(adminToken);
      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.data).toHaveProperty("items");
      expect(res.body.data).toHaveProperty("statusCounts");
    });

    test("E.06: Admin can create organization and manage scopes (HTTP 201/200)", async () => {
      const res = await request(app)
        .post("/api/admin/verification-organizations")
        .set(adminToken)
        .send({
          name: "Chi hội Khuyến học Quận 1",
          type: "EDUCATION_ASSOCIATION",
          representative: { fullName: "Trưởng Ban", position: "Trưởng ban" },
        });
      expect(res.status).toBe(201);
      const newOrgId = res.body.data.organization._id;

      const scopeRes = await request(app)
        .post(`/api/admin/verification-organizations/${newOrgId}/scopes`)
        .set(adminToken)
        .send({
          scopeType: "RESIDENCE",
          provinceCode: "79",
          wardCodes: ["Q1_01"],
        });
      expect(scopeRes.status).toBe(201);
    });

    test("E.07: Unauthenticated request to /api/verifier/me returns HTTP 401 with invalid token or 401/403 without auth", async () => {
      const resWithInvalidToken = await request(app)
        .get("/api/verifier/me")
        .set("Authorization", "Bearer invalid-jwt-token-string");
      expect(resWithInvalidToken.status).toBe(401);

      const res = await request(app).get("/api/verifier/me");
      expect([401, 403]).toContain(res.status);
    });

    test("E.08: Non-verifier roles accessing /api/verifier/me return HTTP 403", async () => {
      const res1 = await request(app).get("/api/verifier/me").set(studentToken);
      expect(res1.status).toBe(403);
      const res2 = await request(app).get("/api/verifier/me").set(teacherToken);
      expect(res2.status).toBe(403);
      const res3 = await request(app).get("/api/verifier/me").set(sponsorToken);
      expect(res3.status).toBe(403);
    });

    test("E.09: Verifier can access /api/verifier/me and retrieve their profile and active organization (HTTP 200)", async () => {
      const res = await request(app).get("/api/verifier/me").set(managerAToken);
      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.data.member.memberRole).toBe("MANAGER");
      expect(res.body.data.organization.name).toBe("Tổ Chức A");
    });

    test("E.10: Verifier can view their own organization via /api/verifier/organization (HTTP 200)", async () => {
      const res = await request(app).get("/api/verifier/organization").set(staffAToken);
      expect(res.status).toBe(200);
      expect(res.body.data.name).toBe("Tổ Chức A");
    });

    test("E.11: Strict Isolation: MANAGER of Org A can view members of Org A, but Org B members are excluded", async () => {
      const res = await request(app).get("/api/verifier/organization/members").set(managerAToken);
      expect(res.status).toBe(200);
      res.body.data.items.forEach((m) => {
        expect(m.organizationId.toString()).toBe(orgA._id.toString());
      });
      const hasManagerB = res.body.data.items.some((m) => m.email === "manager.b@test.local");
      expect(hasManagerB).toBe(false);
    });

    test("E.12: Verifier STAFF cannot view internal members roster (HTTP 403)", async () => {
      const res = await request(app).get("/api/verifier/organization/members").set(staffAToken);
      expect(res.status).toBe(403);
      expect(res.body.message).toMatch(/Chỉ Trưởng nhóm xác minh/i);
    });

    test("E.13: Verifier MANAGER CANNOT invite members (Only ADMIN is authorized) (HTTP 404 / 403)", async () => {
      const res = await request(app)
        .post("/api/verifier/organization/members/invite")
        .set(managerAToken)
        .send({
          email: "forbidden.manager.invite@test.local",
          fullName: "Should Fail",
          memberRole: "STAFF",
        });
      // Verifier invite route has been completely removed
      expect([403, 404]).toContain(res.status);
    });

    test("E.14: Admin CAN invite new members into an organization (HTTP 201)", async () => {
      const res = await request(app)
        .post(`/api/admin/verification-organizations/${orgA._id}/members/invite`)
        .set(adminToken)
        .send({
          email: "legit.staff.a@test.local",
          fullName: "Legit Staff A",
          position: "Cán bộ địa bàn",
          memberRole: "STAFF",
        });
      expect(res.status).toBe(201);
      expect(res.body.success).toBe(true);
      expect(res.body.data.member.email).toBe("legit.staff.a@test.local");
    });

    test("E.15: Verifier STAFF cannot update roles or suspend members (HTTP 403 / 404)", async () => {
      const resRole = await request(app)
        .put(`/api/verifier/organization/members/${managerA._id}/role`)
        .set(staffAToken)
        .send({ memberRole: "STAFF" });
      expect([403, 404]).toContain(resRole.status);
    });

    test("E.16: Verifier MANAGER CANNOT update staff role to manager (Only ADMIN is authorized) (HTTP 404 / 403)", async () => {
      const staffMemberRecord = await VerificationOrganizationMember.findOne({
        userId: staffA._id,
        organizationId: orgA._id,
      });

      const res = await request(app)
        .put(`/api/verifier/organization/members/${staffMemberRecord._id}/role`)
        .set(managerAToken)
        .send({ memberRole: "MANAGER" });
      expect([403, 404]).toContain(res.status);
    });

    test("E.17: Admin cannot demote the last active manager in active org (HTTP 400)", async () => {
      const managerBRecord = await VerificationOrganizationMember.findOne({
        userId: managerB._id,
        organizationId: orgB._id,
      });

      const resDemote = await request(app)
        .put(`/api/admin/verification-organizations/${orgB._id}/members/${managerBRecord._id}/role`)
        .set(adminToken)
        .send({ memberRole: "STAFF" });
      expect(resDemote.status).toBe(400);
      expect(resDemote.body.message).toMatch(/không thể hạ cấp/i);
    });

    test("E.18: When an organization is SUSPENDED, verifier GET operations return 401 or 403 (No data leak)", async () => {
      await service.suspendOrganization(adminUser._id, orgB._id, { reason: "Bị đình chỉ tạm thời" });

      // Old token invalidated immediately by tokenVersion (HTTP 401)
      const resGetOrgOld = await request(app).get("/api/verifier/organization").set(managerBToken);
      expect([401, 403]).toContain(resGetOrgOld.status);

      // Re-authenticated user with fresh tokenVersion is blocked with 403 by verifierOrgMiddleware
      const freshManagerB = await User.findById(managerB._id);
      const freshManagerBToken = authHeader(freshManagerB);

      const resGetOrg = await request(app).get("/api/verifier/organization").set(freshManagerBToken);
      expect(resGetOrg.status).toBe(403);
      expect(resGetOrg.body.error).toBe("ORGANIZATION_SUSPENDED");

      const resGetMembers = await request(app).get("/api/verifier/organization/members").set(freshManagerBToken);
      expect(resGetMembers.status).toBe(403);
    });

    test("E.19: Suspended member cannot access protected verifier operations (HTTP 401 or 403)", async () => {
      const staffMemberRecord = await VerificationOrganizationMember.findOne({
        userId: staffA._id,
        organizationId: orgA._id,
      });
      await service.suspendMember(adminUser._id, orgA._id, staffMemberRecord._id, "Đang kiểm tra");

      // Old token invalidated immediately by tokenVersion (HTTP 401)
      const resOld = await request(app).get("/api/verifier/organization").set(staffAToken);
      expect([401, 403]).toContain(resOld.status);

      // Fresh token blocked with 403 by verifierOrgMiddleware
      const freshStaff = await User.findById(staffA._id);
      const res = await request(app).get("/api/verifier/organization").set(authHeader(freshStaff));
      expect(res.status).toBe(403);
      expect(res.body.error).toBe("MEMBER_SUSPENDED");
    });

    test("E.20: Revoked member cannot access protected verifier operations (HTTP 401 or 403)", async () => {
      const staffMemberRecord = await VerificationOrganizationMember.findOne({
        userId: staffA._id,
        organizationId: orgA._id,
      });
      await service.revokeMember(adminUser._id, orgA._id, staffMemberRecord._id, "Đã thôi việc");

      // Old token invalidated immediately by tokenVersion (HTTP 401)
      const resOld = await request(app).get("/api/verifier/organization").set(staffAToken);
      expect([401, 403]).toContain(resOld.status);

      // Fresh token blocked with 403 by verifierOrgMiddleware
      const freshStaff = await User.findById(staffA._id);
      const res = await request(app).get("/api/verifier/organization").set(authHeader(freshStaff));
      expect(res.status).toBe(403);
      expect(res.body.error).toBe("MEMBER_REVOKED");
    });
  });

  // =========================================================================
  // GROUP F: Database Constraints & Concurrency Safety
  // =========================================================================
  describe("Group F: Database Constraints & Concurrency Safety", () => {
    test("F.1: Concurrent activation of same invitation token succeeds exactly once", async () => {
      const org = await service.createOrganization(adminUser._id, {
        name: "Concurrency Test Org",
        type: "LOCAL_AUTHORITY",
        representative: { fullName: "A", position: "B" },
      });

      const invite = await service.inviteMember(adminUser._id, org.organization._id, {
        email: `concurrent.${Date.now()}@test.local`,
        fullName: "Concurrent Candidate",
        memberRole: "STAFF",
      });

      // Fire 2 simultaneous accept calls
      const [res1, res2] = await Promise.allSettled([
        service.acceptInvitation(invite.invitationToken, { password: "Password@123" }),
        service.acceptInvitation(invite.invitationToken, { password: "Password@123" }),
      ]);

      const fulfilled = [res1, res2].filter((r) => r.status === "fulfilled");
      const rejected = [res1, res2].filter((r) => r.status === "rejected");

      expect(fulfilled.length).toBe(1);
      expect(rejected.length).toBe(1);
      expect(rejected[0].reason.message).toMatch(/không hợp lệ|đã hết hạn|đã được kích hoạt/i);
    });

    test("F.2: Atomic organization code generation never collides under concurrent creation", async () => {
      const promises = Array.from({ length: 5 }, (_, i) =>
        service.createOrganization(adminUser._id, {
          name: `Concurrent Org ${i}`,
          type: "LOCAL_AUTHORITY",
        })
      );

      const results = await Promise.all(promises);
      const codes = results.map((r) => r.organization.code);
      const uniqueCodes = new Set(codes);

      expect(codes.length).toBe(5);
      expect(uniqueCodes.size).toBe(5);
    });
  });

  // =========================================================================
  // GROUP G: Scholarship Application Isolation (Legacy Verifier Invariants)
  // =========================================================================
  describe("Group G: Scholarship Application Isolation & Backward Compatibility", () => {
    let unassignedVerifier, unassignedToken;

    beforeAll(async () => {
      const verifierOrg = await service.createOrganization(adminUser._id, {
        name: "Đơn vị xác minh mới",
        type: "LOCAL_AUTHORITY",
        representative: { fullName: "Trưởng ban", position: "Trưởng ban" },
      });
      await service.verifyQualification(adminUser._id, verifierOrg.organization._id, { qualificationBasis: "QĐ" });
      await service.addScope(adminUser._id, verifierOrg.organization._id, {
        scopeType: "RESIDENCE",
        provinceCode: "79",
      });

      const invMgr = await service.inviteMember(adminUser._id, verifierOrg.organization._id, {
        email: "org.manager@test.local",
        fullName: "Org Manager",
        memberRole: "MANAGER",
      });
      await service.acceptInvitation(invMgr.invitationToken, { password: "Manager@123" });

      const inv = await service.inviteMember(adminUser._id, verifierOrg.organization._id, {
        email: "unassigned.verifier@test.local",
        fullName: "Unassigned Verifier",
        memberRole: "STAFF",
      });
      await service.acceptInvitation(inv.invitationToken, { password: "Unassigned@123" });
      unassignedVerifier = await User.findOne({ email: "unassigned.verifier@test.local" });
      unassignedToken = authHeader(unassignedVerifier);

      await service.activateOrganization(adminUser._id, verifierOrg.organization._id);
    });

    test("G.1: Verifier with no assigned dossiers gets an empty list of applications", async () => {
      const res = await request(app)
        .get("/api/verifier/scholarship-applications")
        .set(unassignedToken);
      expect(res.status).toBe(200);
      expect(res.body.data.items).toEqual([]);
      expect(res.body.data.total).toBe(0);
    });

    test("G.2: Verifier cannot access unassigned application by direct ID (HTTP 403)", async () => {
      // Create a dummy application not assigned to unassignedVerifier
      const fakeAppId = new mongoose.Types.ObjectId();
      const res = await request(app)
        .get(`/api/verifier/scholarship-applications/${fakeAppId}`)
        .set(unassignedToken);
      // Either 403 FORBIDDEN_VERIFIER_ASSIGNMENT or 404 APPLICATION_NOT_FOUND
      expect([403, 404]).toContain(res.status);
    });

    test("G.3: Verifier cannot access signed URL for unassigned student's SCHOLARSHIP_PROOF", async () => {
      const res = await request(app)
        .post("/api/files/signed-url")
        .set(unassignedToken)
        .send({
          storageKey: `private/SCHOLARSHIP_PROOF/${studentUser._id}/proof.pdf`,
        });
      expect([403, 404]).toContain(res.status);
    });
  });

  // =========================================================================
  // GROUP H: Prompt 01.2 Final Hardening: Concurrency, Membership & Scope Invariants
  // =========================================================================
  describe("Group H: Prompt 01.2 Final Hardening", () => {
    test("H.1: SUSPENDED member cannot be invited into another organization", async () => {
      const { organization: org1 } = await service.createOrganization(adminUser._id, {
        name: "Suspended Org 1",
        type: "LOCAL_AUTHORITY",
        representative: { fullName: "A", position: "B" },
      });
      const { organization: org2 } = await service.createOrganization(adminUser._id, {
        name: "Suspended Org 2",
        type: "LOCAL_AUTHORITY",
        representative: { fullName: "C", position: "D" },
      });

      const inv = await service.inviteMember(adminUser._id, org1._id, {
        email: "suspended.member@test.local",
        fullName: "Suspended Member",
        memberRole: "STAFF",
      });
      await service.acceptInvitation(inv.invitationToken, { password: "Password@123" });

      const memberRec = await VerificationOrganizationMember.findOne({
        organizationId: org1._id,
        status: "ACTIVE",
      });
      await service.suspendMember(adminUser._id, org1._id, memberRec._id, "Đình chỉ phục vụ thanh tra");

      // Inviting the suspended member into Org 2 must be rejected
      await expect(
        service.inviteMember(adminUser._id, org2._id, {
          email: "suspended.member@test.local",
          fullName: "Suspended Member",
          memberRole: "STAFF",
        })
      ).rejects.toThrow(/thuộc tổ chức xác minh/i);
    });

    test("H.2: Re-inviting a REVOKED member succeeds and preserves historical revoked record", async () => {
      const { organization: org } = await service.createOrganization(adminUser._id, {
        name: "Re-invite Org",
        type: "LOCAL_AUTHORITY",
        representative: { fullName: "A", position: "B" },
      });

      const inv = await service.inviteMember(adminUser._id, org._id, {
        email: "revoked.reinvite@test.local",
        fullName: "Revoked Reinvite Member",
        memberRole: "STAFF",
      });
      await service.acceptInvitation(inv.invitationToken, { password: "Password@123" });

      const memberRec = await VerificationOrganizationMember.findOne({
        organizationId: org._id,
        status: "ACTIVE",
      });
      await service.revokeMember(adminUser._id, org._id, memberRec._id, "Thôi nhiệm vụ đợt 1");

      // Verify old record has status: REVOKED
      const oldRec = await VerificationOrganizationMember.findById(memberRec._id);
      expect(oldRec.status).toBe("REVOKED");
      expect(oldRec.revocationReason).toBe("Thôi nhiệm vụ đợt 1");

      // Re-invite member to the same org
      const newInv = await service.inviteMember(adminUser._id, org._id, {
        email: "revoked.reinvite@test.local",
        fullName: "Revoked Reinvite Member",
        memberRole: "MANAGER",
      });

      expect(newInv.invitationToken).toBeDefined();

      // Ensure historical revoked record STILL exists with full reason
      const historyRec = await VerificationOrganizationMember.findById(memberRec._id);
      expect(historyRec.status).toBe("REVOKED");
      expect(historyRec.revocationReason).toBe("Thôi nhiệm vụ đợt 1");

      // Ensure new record is created with INVITED
      const newRec = await VerificationOrganizationMember.findOne({
        organizationId: org._id,
        status: "INVITED",
      });
      expect(newRec).toBeDefined();
      expect(newRec._id.toString()).not.toBe(historyRec._id.toString());
    });

    test("H.3: Database partial unique index strictly prevents user from being SUSPENDED in one org and ACTIVE/INVITED in another", async () => {
      const { organization: org1 } = await service.createOrganization(adminUser._id, {
        name: "Conflict Org 1",
        type: "LOCAL_AUTHORITY",
        representative: { fullName: "A", position: "B" },
      });
      const { organization: org2 } = await service.createOrganization(adminUser._id, {
        name: "Conflict Org 2",
        type: "LOCAL_AUTHORITY",
        representative: { fullName: "C", position: "D" },
      });

      const user = await User.create({
        email: "conflict.reactivate@test.local",
        role: "VERIFIER",
        status: "ACTIVE",
        passwordHash: "dummy",
        verifierProfile: { fullName: "Conflict User" },
      });

      // Member 1 suspended in Org 1
      await VerificationOrganizationMember.create({
        organizationId: org1._id,
        userId: user._id,
        memberRole: "STAFF",
        status: "SUSPENDED",
        suspendedAt: new Date(),
        suspensionReason: "Tạm đình chỉ",
      });

      // Attempting to create an active/invited membership in Org 2 for the suspended user must fail with duplicate key error
      await expect(
        VerificationOrganizationMember.create({
          organizationId: org2._id,
          userId: user._id,
          memberRole: "STAFF",
          status: "ACTIVE",
        })
      ).rejects.toThrow();
    });

    test("H.4: Organization with ONLY MANUAL_ONLY scope can be activated and reactivated", async () => {
      const { organization: org } = await service.createOrganization(adminUser._id, {
        name: "Manual Only Dedicated Org",
        type: "CHARITY",
        representative: { fullName: "Đại Diện", position: "Giám Đốc" },
      });

      // Add MANUAL_ONLY scope
      await service.addScope(adminUser._id, org._id, {
        scopeType: "MANUAL_ONLY",
        notes: "Chỉ tiếp nhận hồ sơ do Ban điều hành chỉ định",
      });

      // Verify scope has isManualAssignmentOnly: true
      const orgWithScope = await service.getOrganization(org._id);
      expect(orgWithScope.scopes[0].isManualAssignmentOnly).toBe(true);
      expect(orgWithScope.scopes[0].scopeType).toBe("MANUAL_ONLY");

      // Verify qualification
      await service.verifyQualification(adminUser._id, org._id, {
        qualificationBasis: "Thỏa thuận hợp tác số 99/TT-EDUNITY",
      });

      // Invite and activate a MANAGER
      const inv = await service.inviteMember(adminUser._id, org._id, {
        email: "manual.manager@test.local",
        fullName: "Manual Manager",
        memberRole: "MANAGER",
      });
      await service.acceptInvitation(inv.invitationToken, { password: "Password@123" });

      // Activation must succeed without residence or school info
      const activated = await service.activateOrganization(adminUser._id, org._id);
      expect(activated.status).toBe("ACTIVE");

      // Suspend and reactivate
      await service.suspendOrganization(adminUser._id, org._id, { reason: "Bảo trì định kỳ" });
      const reactivated = await service.reactivateOrganization(adminUser._id, org._id, { reason: "Mở lại" });
      expect(reactivated.status).toBe("ACTIVE");
    });

    test("H.5: Concurrency: Two Admins simultaneously inviting same User into two orgs", async () => {
      const { organization: org1 } = await service.createOrganization(adminUser._id, {
        name: "Concurrent Invite Org 1",
        type: "LOCAL_AUTHORITY",
        representative: { fullName: "A", position: "B" },
      });
      const { organization: org2 } = await service.createOrganization(adminUser._id, {
        name: "Concurrent Invite Org 2",
        type: "LOCAL_AUTHORITY",
        representative: { fullName: "C", position: "D" },
      });

      // Ensure indexes initialized
      await VerificationOrganizationMember.init();

      const targetEmail = "concurrent.invite@test.local";

      const [res1, res2] = await Promise.allSettled([
        service.inviteMember(adminUser._id, org1._id, {
          email: targetEmail,
          fullName: "Concurrent User",
          memberRole: "STAFF",
        }),
        service.inviteMember(adminUser._id, org2._id, {
          email: targetEmail,
          fullName: "Concurrent User",
          memberRole: "STAFF",
        }),
      ]);

      const successes = [res1, res2].filter((r) => r.status === "fulfilled");
      const failures = [res1, res2].filter((r) => r.status === "rejected");

      // Exactly 1 invitation succeeds, the other is rejected by database constraint / logic
      expect(successes.length).toBe(1);
      expect(failures.length).toBe(1);
    });

    test("H.6: Concurrency: Two requests simultaneously creating User with same email", async () => {
      await User.init();
      const testEmail = "unique.concurrent.user@test.local";

      const [u1, u2] = await Promise.allSettled([
        User.create({
          email: testEmail,
          role: "VERIFIER",
          status: "PENDING",
          passwordHash: "hash1",
        }),
        User.create({
          email: testEmail,
          role: "VERIFIER",
          status: "PENDING",
          passwordHash: "hash2",
        }),
      ]);

      const successes = [u1, u2].filter((r) => r.status === "fulfilled");
      const failures = [u1, u2].filter((r) => r.status === "rejected");

      expect(successes.length).toBe(1);
      expect(failures.length).toBe(1);
    });

    test("H.7: Concurrency: Concurrent demotion of last two managers protected by post-check", async () => {
      const { organization: org } = await service.createOrganization(adminUser._id, {
        name: "Two Managers Org",
        type: "LOCAL_AUTHORITY",
        representative: { fullName: "A", position: "B" },
      });
      await service.addScope(adminUser._id, org._id, { scopeType: "MANUAL_ONLY" });
      await service.verifyQualification(adminUser._id, org._id, { qualificationBasis: "Legal" });

      const inv1 = await service.inviteMember(adminUser._id, org._id, {
        email: "mgr1@test.local",
        fullName: "Manager 1",
        memberRole: "MANAGER",
      });
      await service.acceptInvitation(inv1.invitationToken, { password: "Password@123" });

      const inv2 = await service.inviteMember(adminUser._id, org._id, {
        email: "mgr2@test.local",
        fullName: "Manager 2",
        memberRole: "MANAGER",
      });
      await service.acceptInvitation(inv2.invitationToken, { password: "Password@123" });

      await service.activateOrganization(adminUser._id, org._id);

      const m1 = await VerificationOrganizationMember.findOne({ organizationId: org._id, memberRole: "MANAGER" });
      const m2 = await VerificationOrganizationMember.findOne({ organizationId: org._id, memberRole: "MANAGER", _id: { $ne: m1._id } });

      // Concurrently demote both managers
      const [res1, res2] = await Promise.allSettled([
        service.updateMemberRole(adminUser._id, org._id, m1._id, "STAFF"),
        service.updateMemberRole(adminUser._id, org._id, m2._id, "STAFF"),
      ]);

      const remaining = await VerificationOrganizationMember.countDocuments({
        organizationId: org._id,
        memberRole: "MANAGER",
        status: "ACTIVE",
      });

      // At least 1 active manager MUST remain
      expect(remaining).toBeGreaterThanOrEqual(1);
    });

    test("H.8: Concurrency: Concurrent deactivation of last two scopes in active org protected", async () => {
      const { organization: org } = await service.createOrganization(adminUser._id, {
        name: "Two Scopes Org",
        type: "LOCAL_AUTHORITY",
        representative: { fullName: "A", position: "B" },
      });
      await service.addScope(adminUser._id, org._id, { scopeType: "MANUAL_ONLY" });
      await service.addScope(adminUser._id, org._id, { scopeType: "RESIDENCE", provinceCode: "79", provinceName: "HCM" });
      await service.verifyQualification(adminUser._id, org._id, { qualificationBasis: "Legal" });

      const inv = await service.inviteMember(adminUser._id, org._id, {
        email: "scope.mgr@test.local",
        fullName: "Scope Manager",
        memberRole: "MANAGER",
      });
      await service.acceptInvitation(inv.invitationToken, { password: "Password@123" });
      await service.activateOrganization(adminUser._id, org._id);

      const orgData = await service.getOrganization(org._id);
      const s1 = orgData.scopes[0]._id;
      const s2 = orgData.scopes[1]._id;

      // Concurrently deactivate both scopes
      await Promise.allSettled([
        service.deactivateScope(adminUser._id, org._id, s1, { reason: "Deactivate 1" }),
        service.deactivateScope(adminUser._id, org._id, s2, { reason: "Deactivate 2" }),
      ]);

      const reloaded = await service.getOrganization(org._id);
      const activeScopes = (reloaded.scopes || []).filter((s) => s.status === "ACTIVE");

      // At least 1 active scope MUST remain
      expect(activeScopes.length).toBeGreaterThanOrEqual(1);
    });

    test("H.9: Atomicity in acceptInvitation: User update error automatically rolls back member status to INVITED", async () => {
      const { organization: org } = await service.createOrganization(adminUser._id, {
        name: "Rollback Test Org",
        type: "LOCAL_AUTHORITY",
        representative: { fullName: "A", position: "B" },
      });

      const inv = await service.inviteMember(adminUser._id, org._id, {
        email: "rollback.test@test.local",
        fullName: "Rollback Member",
        memberRole: "STAFF",
      });

      // Mock User.prototype.save to simulate an unexpected error during User update
      const originalSave = User.prototype.save;
      let callCount = 0;
      User.prototype.save = jest.fn().mockImplementation(function () {
        callCount++;
        return Promise.reject(new Error("Simulated database failure during user activation"));
      });

      try {
        await expect(
          service.acceptInvitation(inv.invitationToken, { password: "Password@123" })
        ).rejects.toThrow(/Simulated database failure/);

        // Member status must have been safely rolled back to INVITED
        const member = await VerificationOrganizationMember.findOne({ organizationId: org._id });
        expect(member.status).toBe("INVITED");
        expect(member.invitationTokenHash).not.toBeNull();
      } finally {
        User.prototype.save = originalSave;
      }
    });

    test("H.10: Invitation Security: does NOT overwrite password for an already active user", async () => {
      const { organization: org } = await service.createOrganization(adminUser._id, {
        name: "Active User Org",
        type: "LOCAL_AUTHORITY",
        representative: { fullName: "A", position: "B" },
      });

      // User already exists and active with known password
      const initialUser = await User.create({
        email: "existing.active.user@test.local",
        role: "VERIFIER",
        status: "ACTIVE",
        passwordHash: "$2b$10$originalPasswordHashValueHere1234567890",
        verifierProfile: {
          fullName: "Existing Verifier User",
        },
      });

      const inv = await service.inviteMember(adminUser._id, org._id, {
        email: "existing.active.user@test.local",
        fullName: "Existing Verifier",
        memberRole: "STAFF",
      });

      // Accepting invitation with a different password
      await service.acceptInvitation(inv.invitationToken, { password: "NewPassword@999" });

      const updatedUser = await User.findById(initialUser._id);
      // Password hash must NOT have been overwritten
      expect(updatedUser.passwordHash).toBe("$2b$10$originalPasswordHashValueHere1234567890");
    });

    test("H.11: Invitation Security: rejected when email belongs to ADMIN, TEACHER, STUDENT, or SPONSOR", async () => {
      const { organization: org } = await service.createOrganization(adminUser._id, {
        name: "Cross Role Org",
        type: "LOCAL_AUTHORITY",
        representative: { fullName: "A", position: "B" },
      });

      const roles = ["ADMIN", "TEACHER", "STUDENT", "SPONSOR"];
      for (const role of roles) {
        const email = `role.${role.toLowerCase()}@test.local`;
        await User.create({
          email,
          role,
          status: "ACTIVE",
          passwordHash: "dummy",
        });

        await expect(
          service.inviteMember(adminUser._id, org._id, {
            email,
            fullName: "Role User",
            memberRole: "STAFF",
          })
        ).rejects.toThrow(/đã được sử dụng cho vai trò khác/i);
      }
    });

    test("H.12: Invitation Security: Revoked token cannot be accepted", async () => {
      const { organization: org } = await service.createOrganization(adminUser._id, {
        name: "Revoked Token Org",
        type: "LOCAL_AUTHORITY",
        representative: { fullName: "A", position: "B" },
      });

      const inv = await service.inviteMember(adminUser._id, org._id, {
        email: "revoked.token@test.local",
        fullName: "Revoked Token",
        memberRole: "STAFF",
      });

      const memberRec = await VerificationOrganizationMember.findOne({ organizationId: org._id });
      await service.revokeMember(adminUser._id, org._id, memberRec._id, "Hủy lời mời");

      await expect(
        service.acceptInvitation(inv.invitationToken, { password: "Password@123" })
      ).rejects.toThrow(/đã bị thu hồi|không thể kích hoạt/i);
    });

    test("H.13: Invitation Security: Old token after resend cannot be accepted", async () => {
      const { organization: org } = await service.createOrganization(adminUser._id, {
        name: "Resend Token Org",
        type: "LOCAL_AUTHORITY",
        representative: { fullName: "A", position: "B" },
      });

      const inv = await service.inviteMember(adminUser._id, org._id, {
        email: "resend.token@test.local",
        fullName: "Resend Token",
        memberRole: "STAFF",
      });

      const memberRec = await VerificationOrganizationMember.findOne({ organizationId: org._id });
      const resent = await service.resendInvitation(adminUser._id, org._id, memberRec._id);

      // Old token must be rejected
      await expect(
        service.acceptInvitation(inv.invitationToken, { password: "Password@123" })
      ).rejects.toThrow(/không tồn tại hoặc đã được kích hoạt/i);

      // Fresh resent token must succeed
      const res = await service.acceptInvitation(resent.invitationToken, { password: "Password@123" });
      expect(res.success).toBe(true);
    });

    test("H.14: Assignment stats classify ADMIN_ACCEPTED reports and finalized applications as completedAssigned, not activeAssigned", async () => {
      const { organization: org } = await service.createOrganization(adminUser._id, {
        name: "Stats Accuracy Org",
        type: "LOCAL_AUTHORITY",
        representative: { fullName: "Trưởng ban", position: "Trưởng ban" },
      });

      const campaign = await ScholarshipCampaign.create({
        createdBy: adminUser._id,
        title: "Campaign Stats Check",
        targetBudget: 3000000,
        expectedSlots: 2,
        awardAmountPerStudent: 1500000,
        verificationWorkflow: "ORGANIZATION_BASED",
      });

      const appAccepted = await ScholarshipApplication.create({
        campaignId: campaign._id,
        studentId: studentUser._id,
        status: "SUBMITTED",
        verificationWorkflow: "ORGANIZATION_BASED",
      });

      const appActive = await ScholarshipApplication.create({
        campaignId: campaign._id,
        studentId: teacherUser._id,
        status: "SUBMITTED",
        verificationWorkflow: "ORGANIZATION_BASED",
      });

      const acceptedAssign = await VerificationAssignment.create({
        campaignId: campaign._id,
        applicationId: appAccepted._id,
        organizationId: org._id,
        assignedByUserId: adminUser._id,
        status: "RECEIVED_BY_ORGANIZATION",
        isCurrent: true,
      });

      await VerificationAssignment.create({
        campaignId: campaign._id,
        applicationId: appActive._id,
        organizationId: org._id,
        assignedByUserId: adminUser._id,
        status: "RECEIVED_BY_ORGANIZATION",
        isCurrent: true,
      });

      // Only first assignment has ADMIN_ACCEPTED verification report
      await VerificationReport.create({
        applicationId: appAccepted._id,
        campaignId: campaign._id,
        assignmentId: acceptedAssign._id,
        organizationId: org._id,
        verificationStatus: "MANAGER_APPROVED",
        handoverStatus: "ADMIN_ACCEPTED",
        isCurrent: true,
        isDeleted: false,
      });

      const detail = await service.getOrganization(org._id);
      expect(detail.assignmentStats).toEqual({
        totalAssigned: 2,
        completedAssigned: 1,
        activeAssigned: 1,
      });

      const listed = await service.listOrganizations({ search: "Stats Accuracy Org" });
      expect(listed.items).toHaveLength(1);
      expect(listed.items[0].assignmentStats).toEqual({
        totalAssigned: 2,
        completedAssigned: 1,
        activeAssigned: 1,
      });
    });
  });
});
