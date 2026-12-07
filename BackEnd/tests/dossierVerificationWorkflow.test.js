const mongoose = require("mongoose");
const request = require("supertest");
const path = require("path");
const app = require("../src/app");
const { connectDB, disconnectDB, clearDB } = require("./helpers/db");
const {
  User,
  VerificationOrganization,
  VerificationOrganizationMember,
  VerificationAssignment,
  VerificationDocument,
  VerificationReport,
  VerificationSupplementRequest,
  ScholarshipApplication,
  ScholarshipCampaign,
  AuditLog,
  Notification,
} = require("../src/models");
const { hashPassword } = require("../src/utils/password");
const { signAccessToken } = require("../src/utils/jwt");
const pii = require("../src/utils/pii");
const locationService = require("../src/services/locationService");
const scholarshipService = require("../src/services/scholarshipService");
const dossierVerificationService = require("../src/services/dossierVerificationService");

describe("EDUNITY V3 — Prompt 03: Verification Dossier Toolkit & Priority Scoring", () => {
  let adminUser, studentUser1, studentUser2, managerUserA, staffUserA1, staffUserA2, managerUserB;
  let adminToken, studentToken1, studentToken2, managerTokenA, staffTokenA1, staffTokenA2, managerTokenB;
  let orgA, orgB;
  let memberManagerA, memberStaffA1, memberStaffA2, memberManagerB;
  let campaignOrg, campaignWith60Pts;
  let app1, app2;
  let assignment1, assignment2;

  const authHeader = (user) => ({
    Authorization: `Bearer ${signAccessToken(user)}`,
  });

  beforeAll(async () => {
    await connectDB();
    await clearDB();

    const testPassword = await hashPassword("StrongPass@123");

    // 1. Users
    adminUser = await User.create({
      email: "admin.verif@test.local",
      role: "ADMIN",
      status: "ACTIVE",
      passwordHash: testPassword,
    });
    adminToken = authHeader(adminUser);

    studentUser1 = await User.create({
      email: "student1.verif@test.local",
      role: "STUDENT",
      status: "ACTIVE",
      passwordHash: testPassword,
    });
    studentToken1 = authHeader(studentUser1);

    studentUser2 = await User.create({
      email: "student2.verif@test.local",
      role: "STUDENT",
      status: "ACTIVE",
      passwordHash: testPassword,
    });
    studentToken2 = authHeader(studentUser2);

    managerUserA = await User.create({
      email: "managerA.verif@test.local",
      role: "VERIFIER",
      status: "ACTIVE",
      passwordHash: testPassword,
    });
    managerTokenA = authHeader(managerUserA);

    staffUserA1 = await User.create({
      email: "staffA1.verif@test.local",
      role: "VERIFIER",
      status: "ACTIVE",
      passwordHash: testPassword,
    });
    staffTokenA1 = authHeader(staffUserA1);

    staffUserA2 = await User.create({
      email: "staffA2.verif@test.local",
      role: "VERIFIER",
      status: "ACTIVE",
      passwordHash: testPassword,
    });
    staffTokenA2 = authHeader(staffUserA2);

    managerUserB = await User.create({
      email: "managerB.verif@test.local",
      role: "VERIFIER",
      status: "ACTIVE",
      passwordHash: testPassword,
    });
    managerTokenB = authHeader(managerUserB);

    // 2. Organizations
    orgA = await VerificationOrganization.create({
      code: "VO-VERIF-A",
      name: "UBND Phường Thủ Dầu Một",
      shortName: "UBND TDM",
      type: "LOCAL_AUTHORITY",
      status: "ACTIVE",
      qualificationVerified: true,
      scopes: [
        {
          scopeType: "RESIDENCE",
          coverage: "SELECTED_WARDS",
          provinceCode: "79",
          provinceName: "Hồ Chí Minh",
          wardCodes: ["25747"],
          wardNames: ["Phường Thủ Dầu Một"],
        },
      ],
      representative: {
        fullName: "Ông Nguyễn Văn Đại Diện A",
        position: "Chủ tịch UBND",
        email: "daidienA@test.local",
      },
    });

    orgB = await VerificationOrganization.create({
      code: "VO-VERIF-B",
      name: "UBND Phường Ba Đình",
      shortName: "UBND BĐ",
      type: "LOCAL_AUTHORITY",
      status: "ACTIVE",
      qualificationVerified: true,
      scopes: [
        {
          scopeType: "RESIDENCE",
          coverage: "ENTIRE_PROVINCE",
          provinceCode: "01",
          provinceName: "Hà Nội",
          wardCodes: [],
          wardNames: [],
        },
      ],
      representative: {
        fullName: "Bà Trần Thị Đại Diện B",
        position: "Chủ tịch UBND",
        email: "daidienB@test.local",
      },
    });

    // 3. Memberships
    memberManagerA = await VerificationOrganizationMember.create({
      organizationId: orgA._id,
      userId: managerUserA._id,
      memberRole: "MANAGER",
      status: "ACTIVE",
    });

    memberStaffA1 = await VerificationOrganizationMember.create({
      organizationId: orgA._id,
      userId: staffUserA1._id,
      memberRole: "STAFF",
      status: "ACTIVE",
    });

    memberStaffA2 = await VerificationOrganizationMember.create({
      organizationId: orgA._id,
      userId: staffUserA2._id,
      memberRole: "STAFF",
      status: "ACTIVE",
    });

    memberManagerB = await VerificationOrganizationMember.create({
      organizationId: orgB._id,
      userId: managerUserB._id,
      memberRole: "MANAGER",
      status: "ACTIVE",
    });

    // 4. Campaigns (Campaign 1: 40 pts for Poverty; Campaign 2: 60 pts for Poverty)
    const now = new Date();
    campaignOrg = await ScholarshipCampaign.create({
      createdBy: adminUser._id,
      title: "Học bổng Nâng bước Tương lai 2026",
      status: "OPEN_FOR_FUNDING",
      verificationWorkflow: "ORGANIZATION_BASED",
      targetBudget: 50_000_000,
      awardAmountPerStudent: 5_000_000,
      expectedSlots: 10,
      fundingStart: new Date(now.getTime() - 20 * 24 * 3600 * 1000),
      fundingEnd: new Date(now.getTime() - 10 * 24 * 3600 * 1000),
      applicationStart: new Date(now.getTime() - 5 * 24 * 3600 * 1000),
      applicationEnd: new Date(now.getTime() + 15 * 24 * 3600 * 1000),
      priorityPolicyVersion: 1,
      documentChecklist: [
        {
          code: "POVERTY_CERTIFICATE",
          title: "Giấy chứng nhận hộ nghèo / cận nghèo",
          required: true,
          acceptedMode: "ONLINE",
        },
        {
          code: "TRANSCRIPT",
          title: "Bảng điểm / Học bạ năm học gần nhất",
          required: false,
          acceptedMode: "ONLINE",
        },
      ],
      priorityCriteria: [
        {
          code: "POOR_HOUSEHOLD",
          label: "Hộ nghèo",
          sourceField: "HARDSHIP_CATEGORY",
          matchValue: "POOR_HOUSEHOLD",
          points: 40,
          exclusiveGroup: "POVERTY_TIER",
          enabled: true,
          order: 1,
        },
        {
          code: "NEAR_POOR_HOUSEHOLD",
          label: "Hộ cận nghèo",
          sourceField: "HARDSHIP_CATEGORY",
          matchValue: "NEAR_POOR_HOUSEHOLD",
          points: 20,
          exclusiveGroup: "POVERTY_TIER",
          enabled: true,
          order: 2,
        },
        {
          code: "HAS_POVERTY_CERT",
          label: "Có chứng nhận hộ nghèo",
          sourceField: "HAS_POVERTY_CERTIFICATE",
          matchValue: "true",
          points: 10,
          enabled: true,
          order: 3,
        },
        {
          code: "GRADE_11_BONUS",
          label: "Khối 11",
          sourceField: "GRADE_LEVEL",
          matchValue: "GRADE_11",
          points: 5,
          enabled: true,
          order: 4,
        },
      ],
    });

    campaignWith60Pts = await ScholarshipCampaign.create({
      createdBy: adminUser._id,
      title: "Học bổng Vùng cao 2026 (Cấu hình 60 điểm)",
      status: "OPEN_FOR_FUNDING",
      verificationWorkflow: "ORGANIZATION_BASED",
      targetBudget: 60_000_000,
      awardAmountPerStudent: 6_000_000,
      expectedSlots: 10,
      fundingStart: new Date(now.getTime() - 20 * 24 * 3600 * 1000),
      fundingEnd: new Date(now.getTime() - 10 * 24 * 3600 * 1000),
      applicationStart: new Date(now.getTime() - 5 * 24 * 3600 * 1000),
      applicationEnd: new Date(now.getTime() + 15 * 24 * 3600 * 1000),
      priorityPolicyVersion: 2,
      priorityCriteria: [
        {
          code: "POOR_HOUSEHOLD",
          label: "Hộ nghèo",
          sourceField: "HARDSHIP_CATEGORY",
          matchValue: "POOR_HOUSEHOLD",
          points: 60, // 60 points here!
          exclusiveGroup: "POVERTY_TIER",
          enabled: true,
          order: 1,
        },
      ],
    });

    // 5. Applications
    app1 = await ScholarshipApplication.create({
      campaignId: campaignOrg._id,
      studentId: studentUser1._id,
      applicationCode: "APP-VERIF-001",
      verificationWorkflow: "ORGANIZATION_BASED",
      status: "SUBMITTED",
      applicantInfo: {
        fullName: "Nguyễn Văn Học Sinh 1",
        dob: new Date("2008-05-15"),
        gender: "MALE",
        phone: "0901234567",
        residenceProvinceCode: "79",
        residenceProvinceName: "Hồ Chí Minh",
        residenceWardCode: "25747",
        residenceWardName: "Phường Thủ Dầu Một",
        permanentAddress: "123 Lê Duẩn, Phường Thủ Dầu Một",
      },
      guardianInfo: {
        fullName: "Nguyễn Văn Phụ Huynh 1",
        relationship: "FATHER",
        phone: "0909999888",
      },
      schoolInfo: {
        schoolName: "THPT Chuyên Lê Hồng Phong",
        gradeLevel: "GRADE_11",
        className: "11A1",
      },
      hasPovertyCertificate: true,
      hardshipCategories: ["POOR_HOUSEHOLD"],
    });

    app2 = await ScholarshipApplication.create({
      campaignId: campaignOrg._id,
      studentId: studentUser2._id,
      applicationCode: "APP-VERIF-002",
      verificationWorkflow: "ORGANIZATION_BASED",
      status: "SUBMITTED",
      applicantInfo: {
        fullName: "Trần Thị Học Sinh 2",
        dob: new Date("2009-02-20"),
        gender: "FEMALE",
        phone: "0902222333",
        residenceProvinceCode: "79",
        residenceProvinceName: "Hồ Chí Minh",
        residenceWardCode: "25747",
        residenceWardName: "Phường Thủ Dầu Một",
        permanentAddress: "45 Hai Bà Trưng",
      },
      guardianInfo: {
        fullName: "Trần Văn Mẹ",
        relationship: "MOTHER",
        phone: "0918888777",
      },
      schoolInfo: {
        schoolName: "THPT Trưng Vương",
        gradeLevel: "GRADE_10",
        className: "10A2",
      },
    });

    // 6. Assignments (Assignment 1 is delegated to Staff A1; Assignment 2 is delegated to Staff A2)
    assignment1 = await VerificationAssignment.create({
      campaignId: campaignOrg._id,
      applicationId: app1._id,
      organizationId: orgA._id,
      assignedMembershipId: memberStaffA1._id,
      assignedByUserId: adminUser._id,
      status: "ASSIGNED_TO_STAFF",
      isCurrent: true,
      deadlineAt: new Date(now.getTime() + 10 * 24 * 3600 * 1000),
    });

    assignment2 = await VerificationAssignment.create({
      campaignId: campaignOrg._id,
      applicationId: app2._id,
      organizationId: orgA._id,
      assignedMembershipId: memberStaffA2._id,
      assignedByUserId: adminUser._id,
      status: "ASSIGNED_TO_STAFF",
      isCurrent: true,
      deadlineAt: new Date(now.getTime() + 10 * 24 * 3600 * 1000),
    });
  });

  afterAll(async () => {
    await clearDB();
    await disconnectDB();
  });

  // ==========================================
  // GROUP 0: ADMINISTRATIVE DIVISIONS POST-MERGER AUDIT
  // ==========================================
  describe("Group 0: Administrative Divisions Post-Merger Special Units Audit", () => {
    test("0.1: Đặc khu Phú Quý is correctly mapped to Lâm Đồng (Province 68)", () => {
      const wardsLd = locationService.getWardsByProvince("68");
      const phuQuy = wardsLd.find((w) => w.code === "23272");
      expect(phuQuy).toBeDefined();
      expect(phuQuy.name).toContain("Phú Quý");
      expect(phuQuy.provinceCode).toBe("68");
    });

    test("0.2: Đặc khu Phú Quốc, Thổ Châu, Kiên Hải are correctly mapped to An Giang (Province 91)", () => {
      const wardsAg = locationService.getWardsByProvince("91");
      const phuQuoc = wardsAg.find((w) => w.code === "31078");
      const thoChau = wardsAg.find((w) => w.code === "31105");
      const kienHai = wardsAg.find((w) => w.code === "31108");

      expect(phuQuoc).toBeDefined();
      expect(phuQuoc.name).toContain("Phú Quốc");
      expect(phuQuoc.provinceCode).toBe("91");

      expect(thoChau).toBeDefined();
      expect(thoChau.name).toContain("Thổ Châu");
      expect(thoChau.provinceCode).toBe("91");

      expect(kienHai).toBeDefined();
      expect(kienHai.name).toContain("Kiên Hải");
      expect(kienHai.provinceCode).toBe("91");
    });
  });

  // ==========================================
  // GROUP A: AUTHORIZATION & RESOURCE ISOLATION
  // ==========================================
  describe("Group A: Authorization & Resource Isolation (STAFF vs MANAGER vs Cross-Org)", () => {
    test("A1: STAFF A1 can view dossier assigned to them", async () => {
      const res = await request(app)
        .get(`/api/verifier/assignments/${assignment1._id}/verification`)
        .set(staffTokenA1);

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.data.assignment._id).toBe(assignment1._id.toString());
      expect(res.body.data.application.applicantInfo.fullName).toBe("Nguyễn Văn Học Sinh 1");
      expect(res.body.data.permissions.canEdit).toBe(true);
    });

    test("A2: STAFF A1 CANNOT view dossier assigned to STAFF A2 (403 Forbidden)", async () => {
      const res = await request(app)
        .get(`/api/verifier/assignments/${assignment2._id}/verification`)
        .set(staffTokenA1);

      expect(res.status).toBe(403);
      expect(res.body.error).toBe("FORBIDDEN");
    });

    test("A3: MANAGER of Org A can view dossiers assigned to any staff in Org A", async () => {
      const res = await request(app)
        .get(`/api/verifier/assignments/${assignment2._id}/verification`)
        .set(managerTokenA);

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.data.permissions.isManager).toBe(true);
    });

    test("A4: MANAGER of Org B CANNOT view dossiers of Org A (403 Forbidden)", async () => {
      const res = await request(app)
        .get(`/api/verifier/assignments/${assignment1._id}/verification`)
        .set(managerTokenB);

      expect(res.status).toBe(403);
      expect(res.body.error).toBe("FORBIDDEN");
    });

    test("A5: Admin can view verification details in read-only mode", async () => {
      const res = await request(app)
        .get(`/api/verifier/assignments/${assignment1._id}/verification`)
        .set(adminToken);

      expect(res.status).toBe(200);
      expect(res.body.data.permissions.isAdmin).toBe(true);
      expect(res.body.data.permissions.canEdit).toBe(false); // Admin cannot tamper directly
    });

    test("A6: Revoked membership loses access immediately (403)", async () => {
      const testPassword = await hashPassword("StrongPass@123");
      const revokedUser = await User.create({
        email: "revoked.staff@test.local",
        role: "VERIFIER",
        status: "ACTIVE",
        passwordHash: testPassword,
      });
      const revokedMember = await VerificationOrganizationMember.create({
        organizationId: orgA._id,
        userId: revokedUser._id,
        memberRole: "STAFF",
        status: "REVOKED",
        revocationReason: "Vi phạm quy chế bảo mật",
      });

      const revokedAssignment = await VerificationAssignment.create({
        campaignId: campaignOrg._id,
        applicationId: app1._id,
        organizationId: orgA._id,
        assignedMembershipId: revokedMember._id,
        assignedByUserId: adminUser._id,
        status: "ASSIGNED_TO_STAFF",
        isCurrent: false,
      });

      const res = await request(app)
        .get(`/api/verifier/assignments/${revokedAssignment._id}/verification`)
        .set(authHeader(revokedUser));

      expect(res.status).toBe(403);
    });
  });

  // ==========================================
  // GROUP B: VERIFIED PROFILE & GUARDIAN
  // ==========================================
  describe("Group B: Verified Profile & Guardian (PII Protection & Discrepancies)", () => {
    test("B1: STAFF A1 starts verification, transitioning report status to IN_PROGRESS", async () => {
      const res = await request(app)
        .post(`/api/verifier/assignments/${assignment1._id}/start-verification`)
        .set(staffTokenA1);

      expect(res.status).toBe(200);
      expect(res.body.data.verificationStatus).toBe("IN_PROGRESS");
      expect(res.body.data.startedAt).toBeDefined();

      const updatedAssignment = await VerificationAssignment.findById(assignment1._id);
      expect(updatedAssignment.status).toBe("RECEIVED_BY_STAFF");
    });

    test("B2: STAFF A1 supplements verifiedProfile with encrypted CCCD without altering original registration", async () => {
      const res = await request(app)
        .patch(`/api/verifier/assignments/${assignment1._id}/verified-profile`)
        .set(staffTokenA1)
        .send({
          fullName: "Nguyễn Văn Học Sinh 1 (Đã đối soát)",
          gender: "MALE",
          phone: "0901234567",
          idType: "CCCD",
          idNumber: "079208001234", // Plaintext sent by verifier
          idIssueDate: "2024-06-10",
          idIssuePlace: "Cục Cảnh sát QLHC về TTXH",
          residenceProvinceCode: "79",
          residenceWardCode: "25747",
          residenceAddressDetail: "123 Lê Duẩn, Phường Thủ Dầu Một",
          fullNameDiscrepancyReason: "Chuẩn hóa theo họ tên trên thẻ CCCD",
        });

      expect(res.status).toBe(200);
      expect(res.body.data.verifiedProfile.fullName).toBe("Nguyễn Văn Học Sinh 1 (Đã đối soát)");
      expect(res.body.data.verifiedProfile.idNumberMasked).toBe("********1234"); // Masked in response!
      expect(res.body.data.verifiedProfile.idNumberCipher).toBeUndefined(); // Cipher hidden from client

      // Verify DB storage: encrypted cipher in DB, not plaintext!
      const report = await VerificationReport.findOne({ assignmentId: assignment1._id, isCurrent: true });
      expect(report.verifiedProfile.idNumberCipher).toBeDefined();
      expect(report.verifiedProfile.idNumberCipher.startsWith("v1:")).toBe(true);
      expect(pii.decrypt(report.verifiedProfile.idNumberCipher)).toBe("079208001234");

      // Verify original application was NOT silently overwritten
      const origApp = await ScholarshipApplication.findById(app1._id);
      expect(origApp.applicantInfo.fullName).toBe("Nguyễn Văn Học Sinh 1");

      // Verify discrepancy recorded
      expect(report.verifiedProfile.discrepancies.length).toBeGreaterThan(0);
      expect(report.verifiedProfile.discrepancies[0].field).toBe("fullName");
    });

    test("B3: STAFF A1 supplements verified guardian information", async () => {
      const res = await request(app)
        .patch(`/api/verifier/assignments/${assignment1._id}/verified-guardian`)
        .set(staffTokenA1)
        .send({
          fullName: "Nguyễn Văn Phụ Huynh 1",
          relationship: "FATHER",
          phone: "0909999888",
          notes: "Lao động tự do, thu nhập không ổn định",
        });

      expect(res.status).toBe(200);
      expect(res.body.data.verifiedGuardian.fullName).toBe("Nguyễn Văn Phụ Huynh 1");
      expect(res.body.data.verifiedGuardian.relationship).toBe("FATHER");
    });

    test("B4: STAFF A1 supplements verified school information", async () => {
      const res = await request(app)
        .patch(`/api/verifier/assignments/${assignment1._id}/verified-school`)
        .set(staffTokenA1)
        .send({
          schoolName: "THPT Chuyên Lê Hồng Phong",
          gradeLevel: "GRADE_11",
          className: "11A1",
          academicYear: "2026-2027",
          studentCode: "HS-110022",
          homeroomTeacher: "Thầy Lê Văn C",
          academicPerformance: "EXCELLENT",
          conduct: "GOOD",
          achievements: "Giải ba học sinh giỏi cấp tỉnh môn Toán",
        });

      expect(res.status).toBe(200);
      expect(res.body.data.verifiedSchoolInfo.gradeLevel).toBe("GRADE_11");
      expect(res.body.data.verifiedSchoolInfo.academicPerformance).toBe("EXCELLENT");
    });
  });

  // ==========================================
  // GROUP C: EVIDENCE MANAGEMENT
  // ==========================================
  describe("Group C: Evidence Management (Upload PENDING, Verify, Reject)", () => {
    let uploadedDocId;

    test("C1: Newly uploaded document starts strictly at status PENDING", async () => {
      const buffer = Buffer.from("%PDF-1.4 simulated pdf document content");
      const res = await request(app)
        .post(`/api/verifier/assignments/${assignment1._id}/documents`)
        .set(staffTokenA1)
        .field("title", "Giấy chứng nhận hộ nghèo 2026")
        .field("checklistItemCode", "POVERTY_CERTIFICATE")
        .attach("file", buffer, "giay_ho_ngheo.pdf");

      expect(res.status).toBe(201);
      expect(res.body.success).toBe(true);
      expect(res.body.data.document.status).toBe("PENDING"); // STRICT: must be PENDING!
      uploadedDocId = res.body.data.document._id;

      const report = await VerificationReport.findOne({ assignmentId: assignment1._id, isCurrent: true });
      const ref = report.evidenceReferences.find((r) => r.documentId.toString() === uploadedDocId.toString());
      expect(ref).toBeDefined();
      expect(ref.status).toBe("PENDING");
    });

    test("C2: Upload file with invalid MIME type is rejected with 400", async () => {
      const buffer = Buffer.from("malicious script");
      const res = await request(app)
        .post(`/api/verifier/assignments/${assignment1._id}/documents`)
        .set(staffTokenA1)
        .field("title", "File nguy hại")
        .attach("file", buffer, "script.exe");

      expect(res.status).toBe(400);
      expect(res.body.error).toBe("VALIDATION_ERROR");
    });

    test("C3: Verifier rejects document with mandatory reason", async () => {
      const res = await request(app)
        .post(`/api/verifier/assignments/${assignment1._id}/documents/${uploadedDocId}/verify`)
        .set(staffTokenA1)
        .send({
          status: "REJECTED",
          rejectionReason: "Ảnh chụp bị mờ con dấu xác nhận của UBND xã",
        });

      expect(res.status).toBe(200);
      expect(res.body.data.document.status).toBe("REJECTED");
      expect(res.body.data.document.rejectionReason).toBe("Ảnh chụp bị mờ con dấu xác nhận của UBND xã");
    });

    test("C4: Verifier marks document as VERIFIED", async () => {
      const res = await request(app)
        .post(`/api/verifier/assignments/${assignment1._id}/documents/${uploadedDocId}/verify`)
        .set(staffTokenA1)
        .send({
          status: "VERIFIED",
          verificationMethod: "DIRECT_EXAMINATION",
          notes: "Đã đối chiếu bản gốc có mộc đỏ hợp lệ",
        });

      expect(res.status).toBe(200);
      expect(res.body.data.document.status).toBe("APPROVED");
    });
  });

  // ==========================================
  // GROUP D: PRIORITY SCORING ENGINE (BACKEND ENGINE)
  // ==========================================
  describe("Group D: Priority Scoring Engine (Dynamic Config, Exclusive Groups, No Hardcoding)", () => {
    test("D1: Hardship assessment updates verifiedHardshipCategories & calculates score dynamically", async () => {
      const res = await request(app)
        .patch(`/api/verifier/assignments/${assignment1._id}/hardship-assessment`)
        .set(staffTokenA1)
        .send({
          categories: [
            { categoryKey: "POOR_HOUSEHOLD", status: "VERIFIED", notes: "Gia đình có sổ hộ nghèo số 123/2026" },
            { categoryKey: "NEAR_POOR_HOUSEHOLD", status: "NOT_APPLICABLE" },
          ],
          familyCircumstancesDetail: "Bố mẹ làm thuê thu nhập bấp bênh, nhà ở tạm bợ",
          academicEffortDetail: "Chăm ngoan, đi bộ 5km đến trường mỗi ngày",
        });

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);

      // In campaignOrg:
      // POOR_HOUSEHOLD = 40 pts
      // HAS_POVERTY_CERTIFICATE = 10 pts
      // GRADE_11_BONUS = 5 pts
      // Total = 40 + 10 + 5 = 55 pts!
      const breakdown = res.body.data.priorityAssessment.scoreBreakdown;
      const poorItem = breakdown.find((b) => b.criterionCode === "POOR_HOUSEHOLD");
      const grade11Item = breakdown.find((b) => b.criterionCode === "GRADE_11_BONUS");

      expect(poorItem).toBeDefined();
      expect(poorItem.awardedPoints).toBe(40);
      expect(poorItem.verificationStatus).toBe("VERIFIED");

      expect(grade11Item).toBeDefined();
      expect(grade11Item.awardedPoints).toBe(5);

      expect(res.body.data.priorityAssessment.proposedTotalScore).toBe(55);
    });

    test("D2: Mutual exclusion in exclusiveGroup: only the highest points awarded, others EXCLUSIVE_EXCLUDED", async () => {
      // If someone marks both POOR_HOUSEHOLD (40) and NEAR_POOR_HOUSEHOLD (20):
      // The scoring engine awards ONLY 40, and excludes 20 with EXCLUSIVE_EXCLUDED!
      const report = await VerificationReport.findOne({ assignmentId: assignment1._id, isCurrent: true });
      report.verifiedHardshipCategories = [
        { categoryKey: "POOR_HOUSEHOLD", status: "VERIFIED" },
        { categoryKey: "NEAR_POOR_HOUSEHOLD", status: "VERIFIED" },
      ];
      const calculated = dossierVerificationService.calculatePriorityScore(report, campaignOrg);

      const poor = calculated.scoreBreakdown.find((b) => b.criterionCode === "POOR_HOUSEHOLD");
      const nearPoor = calculated.scoreBreakdown.find((b) => b.criterionCode === "NEAR_POOR_HOUSEHOLD");

      expect(poor.awardedPoints).toBe(40);
      expect(nearPoor.awardedPoints).toBe(0);
      expect(nearPoor.verificationStatus).toBe("EXCLUSIVE_EXCLUDED");
    });

    test("D3: Campaign configured with 60 points for Poverty dynamically awards 60 points (not hardcoded 40)", () => {
      const reportMock = {
        verifiedHardshipCategories: [{ categoryKey: "POOR_HOUSEHOLD", status: "VERIFIED" }],
        evidenceReferences: [{ checklistItemCode: "POVERTY_CERTIFICATE", status: "VERIFIED" }],
      };
      const calculated = dossierVerificationService.calculatePriorityScore(reportMock, campaignWith60Pts);
      const poor = calculated.scoreBreakdown.find((b) => b.criterionCode === "POOR_HOUSEHOLD");

      expect(poor).toBeDefined();
      expect(poor.configuredPoints).toBe(60);
      expect(poor.awardedPoints).toBe(60);
      expect(calculated.proposedTotalScore).toBe(60);
    });

    test("D4: Rejecting document automatically recalculates priority score and revokes ungrounded points", async () => {
      const docs = await VerificationDocument.find({ applicationId: app1._id });
      const povDoc = docs.find((d) => d.checklistItemCode === "POVERTY_CERTIFICATE");

      // Reject the document
      await request(app)
        .post(`/api/verifier/assignments/${assignment1._id}/documents/${povDoc._id}/verify`)
        .set(staffTokenA1)
        .send({
          status: "REJECTED",
          rejectionReason: "Phát hiện con dấu giả mạo",
        });

      const reportAfter = await VerificationReport.findOne({ assignmentId: assignment1._id, isCurrent: true });
      const breakdown = reportAfter.priorityAssessment.scoreBreakdown;
      const certItem = breakdown.find((b) => b.criterionCode === "HAS_POVERTY_CERT");

      expect(certItem.awardedPoints).toBe(0); // Revoked!
      expect(certItem.verificationStatus).toBe("UNVERIFIED");
    });

    test("D5: 0 points dossier is still eligible (score 0 does not imply ineligible)", () => {
      const zeroDossier = {
        verifiedHardshipCategories: [],
        evidenceReferences: [],
      };
      const calculated = dossierVerificationService.calculatePriorityScore(zeroDossier, campaignOrg);
      expect(calculated.proposedTotalScore).toBe(0);
      // Checklist does not fail eligibility purely for 0 points
    });
  });

  // ==========================================
  // GROUP E: SUPPLEMENT REQUESTS & STUDENT RESPONSE
  // ==========================================
  describe("Group E: Supplement Requests & Student Response", () => {
    let requestId;

    test("E1: Staff creates supplement request -> notification created for student", async () => {
      const res = await request(app)
        .post(`/api/verifier/assignments/${assignment1._id}/supplement-requests`)
        .set(staffTokenA1)
        .send({
          requestTitle: "Bổ sung ảnh chụp có dấu mộc giấy chứng nhận hộ nghèo",
          requestType: "DOCUMENT",
          description: "Vui lòng chụp lại trang có dấu đỏ của UBND xã và tải lên hệ thống trước ngày 05/12/2026",
          requestedChecklistItemCode: "POVERTY_CERTIFICATE",
        });

      expect(res.status).toBe(201);
      expect(res.body.success).toBe(true);
      expect(res.body.data.supplementRequest.status).toBe("OPEN");
      requestId = res.body.data.supplementRequest._id;

      // Report status transitions to NEEDS_SUPPLEMENT
      const report = await VerificationReport.findOne({ assignmentId: assignment1._id, isCurrent: true });
      expect(report.verificationStatus).toBe("NEEDS_SUPPLEMENT");

      // Application status transitions to NEED_MORE_INFORMATION
      const application = await ScholarshipApplication.findById(app1._id);
      expect(application.status).toBe("NEED_MORE_INFORMATION");

      // Verify student received notification
      const notif = await Notification.findOne({
        userId: studentUser1._id,
        type: "SCHOLARSHIP_SUPPLEMENT_REQUESTED",
      });
      expect(notif).toBeDefined();
    });

    test("E2: Student views open supplement request", async () => {
      const res = await request(app)
        .get(`/api/student/scholarship-applications/${app1._id}/supplement-requests`)
        .set(studentToken1);

      expect(res.status).toBe(200);
      expect(res.body.data.length).toBeGreaterThan(0);
      expect(res.body.data[0]._id).toBe(requestId.toString());
      expect(res.body.data[0].status).toBe("OPEN");
    });

    test("E3: Student responds to supplement request on the same dossier", async () => {
      const res = await request(app)
        .post(`/api/student/supplement-requests/${requestId}/respond`)
        .set(studentToken1)
        .send({
          responseNote: "Em đã xin lại xác nhận của xã và đính kèm lại bản scan rõ nét ạ.",
        });

      expect(res.status).toBe(200);
      expect(res.body.data.supplementRequest.status).toBe("SUBMITTED");

      // Since all open requests are resolved, report transitions back to IN_PROGRESS
      const report = await VerificationReport.findOne({ assignmentId: assignment1._id, isCurrent: true });
      expect(report.verificationStatus).toBe("IN_PROGRESS");
    });
  });

  // ==========================================
  // GROUP F: VERIFICATION SESSIONS / MINUTES
  // ==========================================
  describe("Group F: Verification Sessions / Minutes", () => {
    test("F1: Staff creates paper check verification minute", async () => {
      const res = await request(app)
        .post(`/api/verifier/assignments/${assignment1._id}/verification-sessions`)
        .set(staffTokenA1)
        .send({
          method: "DIRECT_EXAMINATION",
          location: "Bộ phận Một cửa UBND Phường Thủ Dầu Một",
          participants: ["Nguyễn Văn Staff 1", "Đại diện Hội khuyến học phường"],
          findings: "Đã đối chiếu trực tiếp bản gốc CCCD và giấy tờ học sinh cung cấp, thông tin khớp đúng.",
        });

      expect(res.status).toBe(201);
      expect(res.body.success).toBe(true);
      expect(res.body.data.session.sessionCode).toContain("SESS-");
      expect(res.body.data.session.method).toBe("DIRECT_EXAMINATION");
    });

    test("F2: Staff creates school visit verification minute", async () => {
      const res = await request(app)
        .post(`/api/verifier/assignments/${assignment1._id}/verification-sessions`)
        .set(staffTokenA1)
        .send({
          method: "SCHOOL_VISIT",
          location: "Văn phòng BGH THPT Chuyên Lê Hồng Phong",
          participants: ["Nguyễn Văn Staff 1", "Thầy Lê Văn C (GVCN)"],
          findings: "Nhà trường xác nhận học sinh đang học lớp 11A1, hạnh kiểm tốt, gia cảnh khó khăn nhưng luôn nỗ lực.",
        });

      expect(res.status).toBe(201);
      const report = await VerificationReport.findOne({ assignmentId: assignment1._id, isCurrent: true });
      expect(report.verificationSessions.length).toBe(2);
    });
  });

  // ==========================================
  // GROUP G: COMPLETION CHECKLIST & SUBMISSION FOR REVIEW
  // ==========================================
  describe("Group G: Completion Checklist & Submit to Manager Review", () => {
    test("G1: Completion checklist blocks submission when conclusion is not yet proposed", async () => {
      const res = await request(app)
        .get(`/api/verifier/assignments/${assignment1._id}/completion-checklist`)
        .set(staffTokenA1);

      expect(res.status).toBe(200);
      expect(res.body.data.canSubmit).toBe(false);
      const conclusionItem = res.body.data.checklistItems.find((i) => i.key === "CONCLUSION_PROPOSED");
      expect(conclusionItem.passed).toBe(false);
    });

    test("G2: Verifier updates proposed conclusion to ELIGIBLE with justification", async () => {
      // Re-verify poverty certificate first so all mandatory documents are valid
      const docs = await VerificationDocument.find({ applicationId: app1._id });
      const povDoc = docs.find((d) => d.checklistItemCode === "POVERTY_CERTIFICATE");
      await request(app)
        .post(`/api/verifier/assignments/${assignment1._id}/documents/${povDoc._id}/verify`)
        .set(staffTokenA1)
        .send({ status: "VERIFIED", notes: "Đã kiểm tra lại hợp lệ" });

      const res = await request(app)
        .patch(`/api/verifier/assignments/${assignment1._id}/conclusion`)
        .set(staffTokenA1)
        .send({
          proposedConclusion: "ELIGIBLE",
          conclusionReason: "Hồ sơ đầy đủ minh chứng hợp lệ, hoàn cảnh khó khăn thật sự, tinh thần hiếu học tốt.",
        });

      expect(res.status).toBe(200);
      expect(res.body.data.proposedConclusion).toBe("ELIGIBLE");
    });

    test("G3: Completion checklist passes and enables submission to Manager", async () => {
      const res = await request(app)
        .get(`/api/verifier/assignments/${assignment1._id}/completion-checklist`)
        .set(staffTokenA1);

      expect(res.status).toBe(200);
      expect(res.body.data.canSubmit).toBe(true);
    });

    test("G4: Staff submits dossier to Manager for review -> status: READY_FOR_REVIEW", async () => {
      const res = await request(app)
        .post(`/api/verifier/assignments/${assignment1._id}/submit-for-review`)
        .set(staffTokenA1);

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.data.verificationStatus).toBe("READY_FOR_REVIEW");

      const report = await VerificationReport.findOne({ assignmentId: assignment1._id, isCurrent: true });
      expect(report.verificationStatus).toBe("READY_FOR_REVIEW");
      expect(report.submittedForReviewAt).toBeDefined();
      expect(report.reviewSnapshot).toBeDefined();
      expect(report.reviewSnapshot.proposedConclusion).toBe("ELIGIBLE");

      // Verify Manager of Org A received notification
      const notif = await Notification.findOne({
        userId: managerUserA._id,
        type: "SCHOLARSHIP_DOSSIER_READY_FOR_REVIEW",
      });
      expect(notif).toBeDefined();
    });

    test("G5: Submitted dossier is locked: attempts to modify profile return 400", async () => {
      const res = await request(app)
        .patch(`/api/verifier/assignments/${assignment1._id}/verified-profile`)
        .set(staffTokenA1)
        .send({
          fullName: "Nguyễn Văn Cố Sửa Khi Đã Gửi",
        });

      expect(res.status).toBe(400);
      expect(res.body.message).toContain("đã được gửi kiểm duyệt");
    });
  });

  // ==========================================
  // GROUP H: CENTRALIZED AWARDING SAFETY GATE
  // ==========================================
  describe("Group H: Safety Gates & Rejection of Legacy Direct Approval", () => {
    test("H1: Direct legacy approval of ORGANIZATION_BASED application is strictly rejected with 409 ORGANIZATION_AWARD_BATCH_REQUIRED", async () => {
      let err;
      try {
        await scholarshipService.approveApplication(adminUser._id, app1._id, {
          reviewNote: "Cố duyệt tắt hồ sơ xác minh phân tán",
        });
      } catch (e) {
        err = e;
      }

      expect(err).toBeDefined();
      expect(err.statusCode).toBe(409);
      expect(err.code).toBe("ORGANIZATION_AWARD_BATCH_REQUIRED");
    });
  });

  // ==========================================
  // GROUP I: FIX 15 REGRESSION SUITE (VALIDATION, 40-PT NEAR-POOR SCORING, DOC REPLACE/REJECT, NO POVERTY_CERT)
  // ==========================================
  describe("Group I: FIX 15 Verification Validation & Near-Poor Scoring Hardening", () => {
    const campaignService = require("../src/services/campaignService");
    let fix15Campaign;
    let fix15Student;
    let fix15App;
    let fix15Assign;

    beforeAll(async () => {
      const pwd = await hashPassword("StrongPass@123");
      fix15Student = await User.create({
        email: "student.fix15@test.local",
        role: "STUDENT",
        status: "ACTIVE",
        passwordHash: pwd,
      });

      const now = new Date();
      fix15Campaign = await campaignService.createCampaign(adminUser._id, {
        title: "Chiến dịch FIX 15 Test 2026",
        description: "Test priority rules without duplicate certificate bonus",
        eligibilityCriteria: "Học sinh lớp 6-12 có hoàn cảnh khó khăn",
        verificationWorkflow: "ORGANIZATION_BASED",
        timelineMode: "SEQUENTIAL",
        targetBudget: 25_000_000,
        awardAmountPerStudent: 2_500_000,
        expectedSlots: 10,
        fundingStart: new Date(now.getTime() - 20 * 24 * 3600 * 1000),
        fundingEnd: new Date(now.getTime() - 10 * 24 * 3600 * 1000),
        applicationStart: new Date(now.getTime() - 5 * 24 * 3600 * 1000),
        applicationEnd: new Date(now.getTime() + 15 * 24 * 3600 * 1000),
        priorityCriteria: [
          {
            code: "POOR_HOUSEHOLD",
            label: "Hộ nghèo",
            sourceField: "HARDSHIP_CATEGORY",
            matchValue: "POOR_HOUSEHOLD",
            points: 50,
            exclusiveGroup: "POVERTY_STATUS",
            enabled: true,
            order: 1,
          },
          {
            code: "NEAR_POOR_HOUSEHOLD",
            label: "Hộ cận nghèo",
            sourceField: "HARDSHIP_CATEGORY",
            matchValue: "NEAR_POOR_HOUSEHOLD",
            points: 30,
            exclusiveGroup: "POVERTY_STATUS",
            enabled: true,
            order: 2,
          },
          {
            code: "GRADE_12",
            label: "Học sinh Lớp 12 cuối cấp",
            sourceField: "GRADE_LEVEL",
            matchValue: "GRADE_12",
            points: 10,
            exclusiveGroup: "GRADE_LEVEL_GROUP",
            enabled: true,
            order: 3,
          },
        ],
      });

      await campaignService.publishCampaign(adminUser._id, fix15Campaign._id);

      fix15App = await ScholarshipApplication.create({
        campaignId: fix15Campaign._id,
        studentId: fix15Student._id,
        applicationCode: "APP-FIX15-001",
        verificationWorkflow: "ORGANIZATION_BASED",
        status: "SUBMITTED",
        applicantInfo: {
          fullName: "Phạm Minh Thư",
          dob: new Date("2009-04-10"), // minor under 18
          phone: null,
          residenceProvinceCode: "79",
          residenceProvinceName: "Hồ Chí Minh",
          residenceWardCode: "25747",
          residenceWardName: "Phường Thủ Dầu Một",
          permanentAddress: "",
          hardshipCategories: ["POOR_HOUSEHOLD", "NEAR_POOR_HOUSEHOLD"], // self-declared should NEVER score directly
        },
        guardianInfo: {
          fullName: "Phạm Văn Bố",
          relationship: "FATHER",
          phone: "0912345678",
        },
        schoolInfo: {
          schoolName: "THPT Nguyễn Thị Minh Khai",
          gradeLevel: "GRADE_12",
          className: "",
        },
      });

      fix15Assign = await VerificationAssignment.create({
        campaignId: fix15Campaign._id,
        applicationId: fix15App._id,
        organizationId: orgA._id,
        assignedMembershipId: memberStaffA1._id,
        assignedByUserId: adminUser._id,
        status: "ASSIGNED_TO_STAFF",
        isCurrent: true,
      });
    });

    test("I1: campaignService rejects duplicate independent HAS_POVERTY_CERTIFICATE criterion", async () => {
      let err;
      try {
        await campaignService.createCampaign(adminUser._id, {
          title: "Invalid Dup Criterion",
          targetBudget: 10_000_000,
          awardAmountPerStudent: 1_000_000,
          expectedSlots: 10,
          priorityCriteria: [
            {
              code: "POVERTY_CERT",
              label: "Giấy chứng nhận hộ nghèo / cận nghèo",
              sourceField: "HAS_POVERTY_CERTIFICATE",
              matchValue: "true",
              points: 5,
            },
          ],
        });
      } catch (e) {
        err = e;
      }
      expect(err).toBeDefined();
      expect(err.statusCode).toBe(400);
    });

    test("I2: Format validation rejects malformed CCCD/phone/academicYear while incomplete draft save still succeeds", async () => {
      // Invalid CCCD
      const badCccd = await request(app)
        .patch(`/api/verifier/assignments/${fix15Assign._id}/verified-profile`)
        .set(staffTokenA1)
        .send({ idType: "CCCD", idNumber: "12345" });
      expect(badCccd.status).toBe(400);

      // Invalid phone
      const badPhone = await request(app)
        .patch(`/api/verifier/assignments/${fix15Assign._id}/verified-profile`)
        .set(staffTokenA1)
        .send({ phone: "99999" });
      expect(badPhone.status).toBe(400);

      // Partial valid draft save succeeds even before gender/address/CCCD are complete
      const okDraft = await request(app)
        .patch(`/api/verifier/assignments/${fix15Assign._id}/verified-profile`)
        .set(staffTokenA1)
        .send({
          fullName: "Phạm Minh Thư",
          useGuardianPhone: true,
          idType: "BIRTH_CERTIFICATE",
          idNumber: "KS-2009/123",
        });
      expect(okDraft.status).toBe(200);

      // Invalid academic year rejected
      const badYear = await request(app)
        .patch(`/api/verifier/assignments/${fix15Assign._id}/verified-school`)
        .set(staffTokenA1)
        .send({ schoolName: "THPT Nguyễn Thị Minh Khai", gradeLevel: "GRADE_12", academicYear: "2026" });
      expect(badYear.status).toBe(400);
    });

    test("I3: Concluding ELIGIBLE is strictly blocked with missing fields list until all 14 required fields are completed", async () => {
      const blocked = await request(app)
        .patch(`/api/verifier/assignments/${fix15Assign._id}/conclusion`)
        .set(staffTokenA1)
        .send({
          proposedConclusion: "ELIGIBLE",
          conclusionReason: "Thử kết luận khi thiếu thông tin",
        });
      expect(blocked.status).toBe(400);
      expect(blocked.body.details.missingFields).toContain("Giới tính");
      expect(blocked.body.details.missingFields).toContain("Địa chỉ chi tiết");
      expect(blocked.body.details.missingFields).toContain("Tên lớp");
      expect(blocked.body.details.missingFields).toContain("Năm học");

      // Complete all remaining required fields
      const profDone = await request(app)
        .patch(`/api/verifier/assignments/${fix15Assign._id}/verified-profile`)
        .set(staffTokenA1)
        .send({
          gender: "FEMALE",
          residenceProvinceCode: "79",
          residenceWardCode: "25747",
          residenceAddressDetail: "12 Nguyễn Văn Cừ, TDM",
        });
      expect(profDone.status).toBe(200);

      const guardDone = await request(app)
        .patch(`/api/verifier/assignments/${fix15Assign._id}/verified-guardian`)
        .set(staffTokenA1)
        .send({
          fullName: "Phạm Văn Bố",
          relationship: "FATHER",
          phone: "0912345678",
        });
      expect(guardDone.status).toBe(200);

      const schoolDone = await request(app)
        .patch(`/api/verifier/assignments/${fix15Assign._id}/verified-school`)
        .set(staffTokenA1)
        .send({
          schoolName: "THPT Nguyễn Thị Minh Khai",
          gradeLevel: "GRADE_12",
          className: "12A3",
          academicYear: "2026-2027",
        });
      expect(schoolDone.status).toBe(200);

      // Self-declared hardship does NOT score poverty! Only GRADE_12 (10 pts) scores right now.
      expect(schoolDone.body.data.priorityAssessment.proposedTotalScore).toBe(10);
      const gradeRow = schoolDone.body.data.priorityAssessment.scoreBreakdown.find(
        (b) => b.criterionCode === "GRADE_12",
      );
      expect(gradeRow.reason).toContain("Lớp 12");
      expect(gradeRow.reason).not.toContain("GRADE_12");
    });

    test("I4: Near-poor + verified certificate + GRADE_12 awards EXACTLY 40 points (not 65), switching POOR <-> NEAR_POOR, replacing & rejecting doc recalculate cleanly", async () => {
      // Upload POVERTY_CERTIFICATE linked to NEAR_POOR_HOUSEHOLD
      const up1 = await request(app)
        .post(`/api/verifier/assignments/${fix15Assign._id}/documents`)
        .set(staffTokenA1)
        .field("title", "Giấy chứng nhận hộ cận nghèo 2026")
        .field("checklistItemCode", "POVERTY_CERTIFICATE")
        .field("hardshipCategoryKey", "NEAR_POOR_HOUSEHOLD")
        .attach("file", Buffer.from("%PDF-1.4 can ngheo"), "can_ngheo.pdf");
      expect(up1.status).toBe(201);
      const doc1Id = up1.body.data.document._id;

      // Verify document -> MUST NOT auto-promote POOR_HOUSEHOLD (must NOT score 50 or 65!)
      const ver1 = await request(app)
        .post(`/api/verifier/assignments/${fix15Assign._id}/documents/${doc1Id}/verify`)
        .set(staffTokenA1)
        .send({ status: "VERIFIED", notes: "Xác nhận hộ cận nghèo hợp lệ" });
      expect(ver1.status).toBe(200);
      expect(ver1.body.data.priorityAssessment.proposedTotalScore).toBe(40); // 30 (NEAR_POOR) + 10 (GRADE_12)

      // Also save hardship NEAR_POOR_HOUSEHOLD explicitly -> still 40 points, POOR_HOUSEHOLD remains 0!
      const h1 = await request(app)
        .patch(`/api/verifier/assignments/${fix15Assign._id}/hardship-assessment`)
        .set(staffTokenA1)
        .send({
          categories: [{ categoryKey: "NEAR_POOR_HOUSEHOLD", status: "VERIFIED", evidenceDocumentIds: [doc1Id] }],
        });
      expect(h1.status).toBe(200);
      expect(h1.body.data.priorityAssessment.proposedTotalScore).toBe(40);

      // Switch NEAR_POOR_HOUSEHOLD -> POOR_HOUSEHOLD (partial payload) must invalidate NEAR_POOR & score 60
      const h2 = await request(app)
        .patch(`/api/verifier/assignments/${fix15Assign._id}/hardship-assessment`)
        .set(staffTokenA1)
        .send({
          categories: [{ categoryKey: "POOR_HOUSEHOLD", status: "VERIFIED", evidenceDocumentIds: [doc1Id] }],
        });
      expect(h2.status).toBe(200);
      expect(h2.body.data.priorityAssessment.proposedTotalScore).toBe(60);

      // Switch back POOR_HOUSEHOLD -> NEAR_POOR_HOUSEHOLD cleanly -> 40 points again, no stale POOR_HOUSEHOLD!
      const h3 = await request(app)
        .patch(`/api/verifier/assignments/${fix15Assign._id}/hardship-assessment`)
        .set(staffTokenA1)
        .send({
          categories: [{ categoryKey: "NEAR_POOR_HOUSEHOLD", status: "VERIFIED", evidenceDocumentIds: [doc1Id] }],
        });
      expect(h3.status).toBe(200);
      expect(h3.body.data.priorityAssessment.proposedTotalScore).toBe(40);

      // Check zero raw codes like POVERTY_STATUS or GRADE_12 anywhere in scoreBreakdown labels/reasons
      const textFields = h3.body.data.priorityAssessment.scoreBreakdown
        .map((b) => `${b.label || ""} ${b.reason || ""}`)
        .join(" ");
      expect(textFields).not.toContain("POVERTY_STATUS");
      expect(textFields).not.toContain("GRADE_12");

      // Replace doc1 with new PENDING upload -> drops score back to 10 (grade 12 only) until re-verified!
      const up2 = await request(app)
        .post(`/api/verifier/assignments/${fix15Assign._id}/documents`)
        .set(staffTokenA1)
        .field("title", "Bản thay thế giấy chứng nhận hộ cận nghèo")
        .field("checklistItemCode", "POVERTY_CERTIFICATE")
        .field("hardshipCategoryKey", "NEAR_POOR_HOUSEHOLD")
        .field("replaceDocumentId", doc1Id)
        .attach("file", Buffer.from("%PDF-1.4 new can ngheo"), "can_ngheo_new.pdf");
      expect(up2.status).toBe(201);
      expect(up2.body.data.priorityAssessment.proposedTotalScore).toBe(10);
      const doc2Id = up2.body.data.document._id;

      // Verify doc2 -> restores to 40!
      const ver2 = await request(app)
        .post(`/api/verifier/assignments/${fix15Assign._id}/documents/${doc2Id}/verify`)
        .set(staffTokenA1)
        .send({ status: "VERIFIED" });
      expect(ver2.status).toBe(200);
      expect(ver2.body.data.priorityAssessment.proposedTotalScore).toBe(40);

      // Reject doc2 -> drops to 10!
      const rej2 = await request(app)
        .post(`/api/verifier/assignments/${fix15Assign._id}/documents/${doc2Id}/verify`)
        .set(staffTokenA1)
        .send({ status: "REJECTED", rejectionReason: "Tài liệu không hợp lệ" });
      expect(rej2.status).toBe(200);
      expect(rej2.body.data.priorityAssessment.proposedTotalScore).toBe(10);

      // Re-verify doc2 -> 40, conclude ELIGIBLE & submit
      await request(app)
        .post(`/api/verifier/assignments/${fix15Assign._id}/documents/${doc2Id}/verify`)
        .set(staffTokenA1)
        .send({ status: "VERIFIED" });
      await request(app)
        .post(`/api/verifier/assignments/${fix15Assign._id}/verification-sessions`)
        .set(staffTokenA1)
        .send({ method: "LOCAL_AUTHORITY_VISIT", findings: "Đã xác minh trực tiếp tại UBND" });
      const concl = await request(app)
        .patch(`/api/verifier/assignments/${fix15Assign._id}/conclusion`)
        .set(staffTokenA1)
        .send({ proposedConclusion: "ELIGIBLE", conclusionReason: "Đủ điều kiện hộ cận nghèo lớp 12" });
      expect(concl.status).toBe(200);
      expect(concl.body.data.priorityAssessment.proposedTotalScore).toBe(40);

      const submitRes = await request(app)
        .post(`/api/verifier/assignments/${fix15Assign._id}/submit-for-review`)
        .set(staffTokenA1);
      expect(submitRes.status).toBe(200);
      expect(submitRes.body.data.proposedTotalScore).toBe(40);
    });
  });
});
