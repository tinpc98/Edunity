const mongoose = require("mongoose");
const request = require("supertest");
const app = require("./helpers/selfApplyApp"); // student self-apply routes are test-only now
const { connectDB, disconnectDB, clearDB } = require("./helpers/db");
const {
  User,
  VerificationOrganization,
  VerificationOrganizationMember,
  VerificationAssignment,
  VerificationAssignmentBatch,
  AuditLog,
  ScholarshipApplication,
  ScholarshipCampaign,
} = require("../src/models");
const { hashPassword } = require("../src/utils/password");
const { signAccessToken } = require("../src/utils/jwt");
const locationService = require("../src/services/locationService");
const assignmentService = require("../src/services/verificationAssignmentService");
const scholarshipService = require("../src/services/scholarshipService");

describe("EDUNITY V3 — Verification Assignment Workflow & Boundary Standardization (Prompt 02.1)", () => {
  let adminUser, studentUser1, studentUser2, managerUserA, staffUserA1, staffUserA2, managerUserB;
  let adminToken, studentToken1, studentToken2, managerTokenA, staffTokenA1, staffTokenA2, managerTokenB;
  let orgA, orgB;
  let memberManagerA, memberStaffA1, memberStaffA2, memberManagerB;
  let orgCampaign, legacyCampaign;
  let app1, app2;

  const authHeader = (user) => ({
    Authorization: `Bearer ${signAccessToken(user)}`,
  });

  beforeAll(async () => {
    await connectDB();
    await clearDB();

    const testPassword = await hashPassword("StrongPass@123");

    // 1. Users
    adminUser = await User.create({
      email: "admin.assign@test.local",
      role: "ADMIN",
      status: "ACTIVE",
      passwordHash: testPassword,
    });
    adminToken = authHeader(adminUser);

    studentUser1 = await User.create({
      email: "student1.assign@test.local",
      role: "STUDENT",
      status: "ACTIVE",
      passwordHash: testPassword,
    });
    studentToken1 = authHeader(studentUser1);

    studentUser2 = await User.create({
      email: "student2.assign@test.local",
      role: "STUDENT",
      status: "ACTIVE",
      passwordHash: testPassword,
    });
    studentToken2 = authHeader(studentUser2);

    managerUserA = await User.create({
      email: "managerA.assign@test.local",
      role: "VERIFIER",
      status: "ACTIVE",
      passwordHash: testPassword,
    });
    managerTokenA = authHeader(managerUserA);

    staffUserA1 = await User.create({
      email: "staffA1.assign@test.local",
      role: "VERIFIER",
      status: "ACTIVE",
      passwordHash: testPassword,
    });
    staffTokenA1 = authHeader(staffUserA1);

    staffUserA2 = await User.create({
      email: "staffA2.assign@test.local",
      role: "VERIFIER",
      status: "ACTIVE",
      passwordHash: testPassword,
    });
    staffTokenA2 = authHeader(staffUserA2);

    managerUserB = await User.create({
      email: "managerB.assign@test.local",
      role: "VERIFIER",
      status: "ACTIVE",
      passwordHash: testPassword,
    });
    managerTokenB = authHeader(managerUserB);

    // 2. Organizations
    // Org A covers Ward 25747 (Thủ Dầu Một) and 25750 (Phú Lợi) in Province 79 (Hồ Chí Minh)
    orgA = await VerificationOrganization.create({
      code: "VO-TEST-A",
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
          wardCodes: ["25747", "25750"],
          wardNames: ["Phường Thủ Dầu Một", "Phường Phú Lợi"],
        },
      ],
      representative: {
        fullName: "Ông Nguyễn Văn Đại Diện A",
        position: "Chủ tịch UBND",
        email: "daidienA@test.local",
      },
      audit: {
        createdBy: adminUser._id,
        createdIp: "127.0.0.1",
      },
    });

    // Org B covers Entire Province 01 (Hà Nội)
    orgB = await VerificationOrganization.create({
      code: "VO-TEST-B",
      name: "UBND Phường Ba Đình, Hà Nội",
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
      audit: {
        createdBy: adminUser._id,
        createdIp: "127.0.0.1",
      },
    });

    // 3. Memberships
    memberManagerA = await VerificationOrganizationMember.create({
      organizationId: orgA._id,
      userId: managerUserA._id,
      memberRole: "MANAGER",
      status: "ACTIVE",
      invitationStatus: "ACCEPTED",
      fullName: "Quản lý Đơn vị A",
      email: managerUserA.email,
      audit: { createdBy: adminUser._id, createdIp: "127.0.0.1" },
    });

    memberStaffA1 = await VerificationOrganizationMember.create({
      organizationId: orgA._id,
      userId: staffUserA1._id,
      memberRole: "STAFF",
      status: "ACTIVE",
      invitationStatus: "ACCEPTED",
      fullName: "Chuyên viên A1",
      email: staffUserA1.email,
      audit: { createdBy: managerUserA._id, createdIp: "127.0.0.1" },
    });

    memberStaffA2 = await VerificationOrganizationMember.create({
      organizationId: orgA._id,
      userId: staffUserA2._id,
      memberRole: "STAFF",
      status: "ACTIVE",
      invitationStatus: "ACCEPTED",
      fullName: "Chuyên viên A2",
      email: staffUserA2.email,
      audit: { createdBy: managerUserA._id, createdIp: "127.0.0.1" },
    });

    memberManagerB = await VerificationOrganizationMember.create({
      organizationId: orgB._id,
      userId: managerUserB._id,
      memberRole: "MANAGER",
      status: "ACTIVE",
      invitationStatus: "ACCEPTED",
      fullName: "Quản lý Đơn vị B",
      email: managerUserB.email,
      audit: { createdBy: adminUser._id, createdIp: "127.0.0.1" },
    });

    // 4. Campaigns
    const now = new Date();
    const futureEnd = new Date(now.getTime() + 30 * 24 * 60 * 60 * 1000);
    const pastStart = new Date(now.getTime() - 5 * 24 * 60 * 60 * 1000);

    orgCampaign = await ScholarshipCampaign.create({
      createdBy: adminUser._id,
      title: "Chiến dịch Học bổng Tiếp sức 2026 - Phân tán",
      status: "OPEN_FOR_FUNDING",
      targetBudget: 50000000,
      fundedAmount: 10000000,
      awardAmountPerStudent: 2000000,
      expectedSlots: 25,
      verificationWorkflow: "ORGANIZATION_BASED",
      fundingStart: pastStart,
      fundingEnd: futureEnd,
      applicationStart: pastStart,
      applicationEnd: futureEnd,
      documentChecklist: [
        { code: "CCCD_STUDENT", title: "CCCD Học sinh", required: true },
        { code: "TRANSCRIPT", title: "Học bạ", required: true },
      ],
      dossierPolicy: {
        allowDraftSave: true,
      },
    });

    legacyCampaign = await ScholarshipCampaign.create({
      createdBy: adminUser._id,
      title: "Chiến dịch Học bổng Truyền thống - Trực tiếp",
      status: "OPEN_FOR_FUNDING",
      targetBudget: 30000000,
      fundedAmount: 5000000,
      awardAmountPerStudent: 1500000,
      expectedSlots: 20,
      verificationWorkflow: "LEGACY_DIRECT",
      fundingStart: pastStart,
      fundingEnd: futureEnd,
      applicationStart: pastStart,
      applicationEnd: futureEnd,
      documentChecklist: [
        { code: "CCCD_STUDENT", title: "CCCD Học sinh", required: true },
        { code: "TRANSCRIPT", title: "Học bạ", required: true },
      ],
      dossierPolicy: {
        allowDraftSave: true,
      },
    });
  });

  afterAll(async () => {
    await clearDB();
    await disconnectDB();
  });

  // ==========================================
  // GROUP A: MASTER DATA & LOCATION API (QĐ 19/2025/QĐ-TTg)
  // ==========================================
  describe("Group A: Administrative Divisions Master Data & Location API", () => {
    test("A1: Master data includes exactly 34 provinces with 2-digit string codes and 3,321 wards", () => {
      const provinces = locationService.getProvinces();
      expect(provinces.length).toBe(34);
      for (const p of provinces) {
        expect(typeof p.code).toBe("string");
        expect(p.code.length).toBe(2);
        expect(p.name).toBeTruthy();
      }
      const hcm = provinces.find((p) => p.code === "79");
      expect(hcm).toBeDefined();
      expect(hcm.name).toContain("Hồ Chí Minh");

      const hn = provinces.find((p) => p.code === "01");
      expect(hn).toBeDefined();
      expect(hn.code).toBe("01"); // Leading zero preserved!

      const meta = locationService.getDatasetMetadata();
      expect(meta.documentNumber).toBe("19/2025/QĐ-TTg");
      expect(meta.totalProvinces).toBe(34);
      expect(meta.totalWards).toBe(3321);
      expect(meta.effectiveDate).toBe("2025-07-01");
    });

    test("A2: Master data preserves 5-digit ward codes with leading zeros and 13 special administrative units", () => {
      const wardsHcm = locationService.getWardsByProvince("79");
      expect(wardsHcm.length).toBe(168);
      const tdm = wardsHcm.find((w) => w.code === "25747");
      expect(tdm).toBeDefined();
      expect(tdm.name).toContain("Thủ Dầu Một");

      const wardsHn = locationService.getWardsByProvince("01");
      expect(wardsHn.length).toBe(126);
      const baDinh = wardsHn.find((w) => w.code === "00004");
      expect(baDinh).toBeDefined();
      expect(baDinh.code).toBe("00004"); // 5 digits with leading zero!

      // 13 Đặc khu
      const dacKhuList = locationService.getSpecialAdministrativeUnits();
      expect(dacKhuList.length).toBe(13);
      const vanDon = dacKhuList.find((d) => d.code === "06994");
      expect(vanDon).toBeDefined();
      expect(vanDon.name).toContain("Vân Đồn");
    });

    test("A3: GET /api/locations/provinces returns 34 provinces and metadata", async () => {
      const res = await request(app).get("/api/locations/provinces");
      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.data.length).toBe(34);
      expect(res.body.metadata).toBeDefined();
      expect(res.body.metadata.totalProvinces).toBe(34);
      expect(res.body.metadata.totalWards).toBe(3321);
    });

    test("A4: GET /api/locations/provinces/:provinceCode/wards returns wards or 404", async () => {
      const resOk = await request(app).get("/api/locations/provinces/79/wards");
      expect(resOk.status).toBe(200);
      expect(resOk.body.success).toBe(true);
      expect(resOk.body.data.length).toBe(168);

      const res404 = await request(app).get("/api/locations/provinces/999/wards");
      expect(res404.status).toBe(404);
      expect(res404.body.error).toBe("NOT_FOUND");
    });

    test("A5: Location validation helper validates province & ward correctly", () => {
      expect(locationService.validateLocation("79", "25747").valid).toBe(true);
      expect(locationService.validateLocation("79", "99999").valid).toBe(false);
      expect(locationService.validateLocation("99", "25747").valid).toBe(false);
      expect(locationService.validateLocation("", "").valid).toBe(false);
      // Merged or legacy province codes are rejected
      expect(locationService.validateLocation("02", "00001").valid).toBe(false);
    });
  });

  // ==========================================
  // GROUP B: STREAMLINED SCHOLARSHIP APPLICATION
  // ==========================================
  describe("Group B: Streamlined Scholarship Application & Workflow Versioning", () => {
    test("B1: Student can submit application for ORGANIZATION_BASED campaign without CCCD and without mandatory docs", async () => {
      const payload = {
        saveAsDraft: false,
        statement: "Em mong muốn nhận học bổng để trang trải chi phí học tập.",
        isDisadvantaged: true,
        hardshipCategories: ["POOR_HOUSEHOLD"],
        hasPovertyCertificate: true,
        applicantInfo: {
          fullName: "Nguyễn Văn Học Sinh 1",
          dob: "2008-05-15",
          phone: "0901234567",
          email: "student1.assign@test.local",
          // Notice: CCCD is completely omitted!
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
      };

      const res = await request(app)
        .post(`/api/campaigns/${orgCampaign._id}/applications`)
        .set(studentToken1)
        .send(payload);

      expect(res.status).toBe(201);
      expect(res.body.success).toBe(true);
      app1 = res.body.data;
      expect(app1.verificationWorkflow).toBe("ORGANIZATION_BASED");
      expect(app1.locationDatasetVersion).toBe("QĐ-19/2025");
      expect(app1.applicantInfo.residenceProvinceCode).toBe("79");
      expect(app1.applicantInfo.residenceWardCode).toBe("25747");
      expect(app1.status).toBe("SUBMITTED");
      expect(app1.studentCccd).toBeFalsy();
    });

    test("B2: Student 2 submits second application in same ward without student phone (using guardian phone)", async () => {
      const payload = {
        saveAsDraft: false,
        statement: "Hồ sơ của học sinh 2 cùng phường Thủ Dầu Một.",
        applicantInfo: {
          fullName: "Trần Thị Học Sinh 2",
          dob: "2009-02-20",
          phone: null, // No student phone
          residenceProvinceCode: "79",
          residenceProvinceName: "Hồ Chí Minh",
          residenceWardCode: "25747",
          residenceWardName: "Phường Thủ Dầu Một",
          permanentAddress: "45 Hai Bà Trưng",
        },
        guardianInfo: {
          fullName: "Trần Văn Mẹ",
          relationship: "MOTHER",
          phone: "0918888777", // Valid contact phone
        },
        schoolInfo: {
          schoolName: "THPT Trưng Vương",
          gradeLevel: "GRADE_10",
          className: "10A2",
        },
      };

      const res = await request(app)
        .post(`/api/campaigns/${orgCampaign._id}/applications`)
        .set(studentToken2)
        .send(payload);

      expect(res.status).toBe(201);
      app2 = res.body.data;
      expect(app2.applicantInfo.residenceWardCode).toBe("25747");
      expect(app2.status).toBe("SUBMITTED");
    });

    test("B3: Duplicate application for same campaign is rejected with 409", async () => {
      const res = await request(app)
        .post(`/api/campaigns/${orgCampaign._id}/applications`)
        .set(studentToken1)
        .send({
          saveAsDraft: false,
          applicantInfo: {
            fullName: "Nguyễn Văn Trùng Lặp",
            phone: "0901234567",
            residenceProvinceCode: "79",
            residenceWardCode: "25747",
          },
        });

      expect(res.status).toBe(409);
      expect(res.body.error).toBe("DUPLICATE_APPLICATION");
    });

    test("B4: Student registration without any contact phone is rejected with 400", async () => {
      const testPassword = await hashPassword("StrongPass@123");
      const noPhoneStudent = await User.create({
        email: "no.phone@test.local",
        role: "STUDENT",
        status: "ACTIVE",
        passwordHash: testPassword,
      });

      const res = await request(app)
        .post(`/api/campaigns/${orgCampaign._id}/applications`)
        .set(authHeader(noPhoneStudent))
        .send({
          saveAsDraft: false,
          applicantInfo: {
            fullName: "Học sinh không số ĐT",
            residenceProvinceCode: "79",
            residenceWardCode: "25747",
          },
          guardianInfo: {
            fullName: "Phụ huynh không số ĐT",
            relationship: "MOTHER",
          },
          schoolInfo: {
            schoolName: "THPT ABC",
            gradeLevel: "GRADE_10",
          },
        });

      expect(res.status).toBe(400);
      expect(res.body.error).toBe("VALIDATION_ERROR");
    });

    test("B5: Client-supplied sensitive fields (status, organizationId, assignedMembershipId) are stripped", async () => {
      const testPassword = await hashPassword("StrongPass@123");
      const sneakStudent = await User.create({
        email: "sneak@test.local",
        role: "STUDENT",
        status: "ACTIVE",
        passwordHash: testPassword,
      });

      const res = await request(app)
        .post(`/api/campaigns/${orgCampaign._id}/applications`)
        .set(authHeader(sneakStudent))
        .send({
          saveAsDraft: false,
          status: "APPROVED", // Malicious client attempt
          organizationId: orgA._id,
          assignedMembershipId: memberStaffA1._id,
          priorityScore: 100,
          awardAmount: 999999999,
          applicantInfo: {
            fullName: "Học sinh thử inject field",
            phone: "0901234567",
            residenceProvinceCode: "79",
            residenceWardCode: "25747",
          },
          guardianInfo: {
            fullName: "Phụ Huynh Sneak",
            relationship: "FATHER",
            phone: "0901234568",
          },
          schoolInfo: { schoolName: "THPT ABC", gradeLevel: "GRADE_10", className: "10A1" },
        });

      expect(res.status).toBe(201);
      expect(res.body.data.status).toBe("SUBMITTED"); // Always SUBMITTED
      expect(res.body.data.organizationId).toBeUndefined();
    });

    test("B6: Invalid location code in ORGANIZATION_BASED application is rejected with 400", async () => {
      const testPassword = await hashPassword("StrongPass@123");
      const studentUser3 = await User.create({
        email: "student3.assign@test.local",
        role: "STUDENT",
        status: "ACTIVE",
        passwordHash: testPassword,
      });

      const res = await request(app)
        .post(`/api/campaigns/${orgCampaign._id}/applications`)
        .set(authHeader(studentUser3))
        .send({
          saveAsDraft: false,
          applicantInfo: {
            fullName: "Học sinh lỗi mã địa phương",
            phone: "0901112233",
            residenceProvinceCode: "99", // Invalid!
            residenceWardCode: "99999",
          },
          guardianInfo: { fullName: "Phụ Huynh", relationship: "FATHER", phone: "0901112233" },
          schoolInfo: { schoolName: "THPT ABC", gradeLevel: "GRADE_10", className: "10B" },
        });

      expect(res.status).toBe(400);
      expect(res.body.error).toBe("INVALID_LOCATION");
    });

    test("B7: Student saves DRAFT via POST /dossiers, updates via PATCH, and submits without CCCD/docs/className", async () => {
      const testPassword = await hashPassword("StrongPass@123");
      const draftStudent = await User.create({
        email: "student.dossier.draft@test.local",
        role: "STUDENT",
        status: "ACTIVE",
        passwordHash: testPassword,
      });
      const token = authHeader(draftStudent);

      // 1. Create DRAFT via /api/campaigns/:id/dossiers (previously crashed with HTTP 500 ReferenceError: isOrgBased is not defined)
      const draftRes = await request(app)
        .post(`/api/campaigns/${orgCampaign._id}/dossiers`)
        .set(token)
        .send({
          saveAsDraft: true,
          applicantInfo: {
            fullName: "Lê Minh Draft",
            dob: "2010-08-20",
            phone: "0912345678",
            residenceProvinceCode: "79",
            residenceWardCode: "25747",
            permanentAddress: "Ấp 2, đường Nguyễn Trãi",
          },
          schoolInfo: {
            schoolName: "THCS Thủ Dầu Một",
            gradeLevel: "GRADE_9",
            // className intentionally omitted
          },
          guardianInfo: {
            fullName: "Lê Văn Cha",
            relationship: "FATHER",
            phone: "0988777666",
          },
          statement: "Em muốn tiếp tục học tập tốt.",
        });

      expect(draftRes.status).toBe(201);
      expect(draftRes.body.data.status).toBe("DRAFT");
      expect(draftRes.body.data.verificationWorkflow).toBe("ORGANIZATION_BASED");
      expect(draftRes.body.data.applicantInfo.residenceProvinceName).toContain("Hồ Chí Minh");
      expect(draftRes.body.data.applicantInfo.residenceWardName).toContain("Thủ Dầu Một");

      const draftId = draftRes.body.data._id || draftRes.body.data.id;

      // 2. Update DRAFT via PATCH
      const patchRes = await request(app)
        .patch(`/api/me/scholarship-dossiers/${draftId}`)
        .set(token)
        .send({
          verificationConsent: true,
          statement: "Em muốn tiếp tục theo học cấp THPT.",
        });
      expect(patchRes.status).toBe(200);
      expect(patchRes.body.data.verificationConsent).toBe(true);

      // 3. Submit DRAFT via POST /submit
      const submitRes = await request(app)
        .post(`/api/me/scholarship-dossiers/${draftId}/submit`)
        .set(token)
        .send({ verificationConsent: true });

      expect(submitRes.status).toBe(200);
      expect(submitRes.body.data.status).toBe("SUBMITTED");
      expect(submitRes.body.data.verificationWorkflow).toBe("ORGANIZATION_BASED");
      expect(submitRes.body.data.verificationConsent).toBe(true);

      // 4. Student sees submitted application with verificationWorkflow preserved
      const myAppsRes = await request(app)
        .get("/api/me/scholarship-applications?page=1&pageSize=20")
        .set(token);
      expect(myAppsRes.status).toBe(200);
      const found = myAppsRes.body.data.items.find(
        (it) => String(it._id || it.id) === String(draftId)
      );
      expect(found).toBeDefined();
      expect(found.status).toBe("SUBMITTED");
      expect(found.verificationWorkflow).toBe("ORGANIZATION_BASED");
    });

    test("B8: Direct submit via POST /dossiers (saveAsDraft: false) succeeds and blocks duplicates", async () => {
      const testPassword = await hashPassword("StrongPass@123");
      const directStudent = await User.create({
        email: "student.dossier.direct@test.local",
        role: "STUDENT",
        status: "ACTIVE",
        passwordHash: testPassword,
      });
      const token = authHeader(directStudent);

      const payload = {
        saveAsDraft: false,
        verificationConsent: true,
        applicantInfo: {
          fullName: "Phạm Thị Nộp Trực Tiếp",
          dob: "2008-12-05",
          phone: "0933445566",
          residenceProvinceCode: "01",
          residenceWardCode: "00004",
          permanentAddress: "Số 18 Hoàng Hoa Thám",
          isDisadvantaged: true,
          hardshipCategories: ["POOR_HOUSEHOLD"],
        },
        schoolInfo: {
          schoolName: "THPT Chu Văn An",
          gradeLevel: "GRADE_12",
          className: "12A3",
        },
        guardianInfo: {
          fullName: "Phạm Thị Mẹ",
          relationship: "MOTHER",
          phone: "0977665544",
        },
      };

      const res = await request(app)
        .post(`/api/campaigns/${orgCampaign._id}/dossiers`)
        .set(token)
        .send(payload);

      expect(res.status).toBe(201);
      expect(res.body.data.status).toBe("SUBMITTED");
      expect(res.body.data.verificationWorkflow).toBe("ORGANIZATION_BASED");
      expect(res.body.data.verificationConsent).toBe(true);

      // Duplicate attempt blocked with 409
      const dup = await request(app)
        .post(`/api/campaigns/${orgCampaign._id}/dossiers`)
        .set(token)
        .send(payload);
      expect(dup.status).toBe(409);
      expect(dup.body.error).toBe("DUPLICATE_APPLICATION");
    });

    test("B9: Mismatched wardCode for selected province or missing wardCode is rejected with 400 Vietnamese error", async () => {
      const testPassword = await hashPassword("StrongPass@123");
      const mismatchStudent = await User.create({
        email: "student.ward.mismatch@test.local",
        role: "STUDENT",
        status: "ACTIVE",
        passwordHash: testPassword,
      });
      const token = authHeader(mismatchStudent);

      // Ward 00004 belongs to Hanoi (01), NOT Ho Chi Minh (79)
      const mismatchRes = await request(app)
        .post(`/api/campaigns/${orgCampaign._id}/dossiers`)
        .set(token)
        .send({
          saveAsDraft: false,
          verificationConsent: true,
          applicantInfo: {
            fullName: "Học sinh lệch xã tỉnh",
            phone: "0901112233",
            residenceProvinceCode: "79",
            residenceWardCode: "00004",
            permanentAddress: "123 Lê Lợi",
          },
          guardianInfo: { fullName: "Phụ Huynh", relationship: "FATHER", phone: "0901112233" },
          schoolInfo: { schoolName: "THPT ABC", gradeLevel: "GRADE_10" },
        });

      expect(mismatchRes.status).toBe(400);
      expect(mismatchRes.body.error).toBe("INVALID_LOCATION");
      expect(mismatchRes.body.message).toMatch(/không tồn tại thuộc tỉnh/i);

      // Missing wardCode rejected with 400
      const missingWardRes = await request(app)
        .post(`/api/campaigns/${orgCampaign._id}/dossiers`)
        .set(token)
        .send({
          saveAsDraft: false,
          verificationConsent: true,
          applicantInfo: {
            fullName: "Học sinh thiếu xã",
            phone: "0901112233",
            residenceProvinceCode: "79",
            permanentAddress: "123 Lê Lợi",
          },
          guardianInfo: { fullName: "Phụ Huynh", relationship: "FATHER", phone: "0901112233" },
          schoolInfo: { schoolName: "THPT ABC", gradeLevel: "GRADE_10" },
        });
      expect(missingWardRes.status).toBe(400);
      expect(missingWardRes.body.message).toMatch(/xã\/phường/i);
    });

    test("B10: Grade level outside GRADE_6..GRADE_12 is rejected in ORGANIZATION_BASED scholarship dossier", async () => {
      const testPassword = await hashPassword("StrongPass@123");
      const gradeStudent = await User.create({
        email: "student.grade.invalid@test.local",
        role: "STUDENT",
        status: "ACTIVE",
        passwordHash: testPassword,
      });

      const res = await request(app)
        .post(`/api/campaigns/${orgCampaign._id}/dossiers`)
        .set(authHeader(gradeStudent))
        .send({
          saveAsDraft: false,
          verificationConsent: true,
          applicantInfo: {
            fullName: "Học sinh lớp 3",
            phone: "0901112233",
            residenceProvinceCode: "79",
            residenceWardCode: "25747",
            permanentAddress: "123 Lê Lợi",
          },
          guardianInfo: { fullName: "Phụ Huynh", relationship: "FATHER", phone: "0901112233" },
          schoolInfo: { schoolName: "Tiểu học ABC", gradeLevel: "GRADE_3" },
        });

      expect(res.status).toBe(400);
      expect(res.body.error).toBe("VALIDATION_ERROR");
      expect(res.body.message).toMatch(/Lớp 6 đến Lớp 12/);
    });

    test("B11: ORGANIZATION_BASED accepts every individual hardship category and multiple combined without any file/CCCD, keeping them unverified and unscored", async () => {
      const testPassword = await hashPassword("StrongPass@123");
      const now = new Date();
      const futureEnd = new Date(now.getTime() + 30 * 24 * 60 * 60 * 1000);
      const pastStart = new Date(now.getTime() - 5 * 24 * 60 * 60 * 1000);

      // Campaign with priorityCriteria + allowPaperDossier: false to verify zero legacy leaks & zero auto-scoring
      const hardshipCamp = await ScholarshipCampaign.create({
        createdBy: adminUser._id,
        title: "Chiến dịch Kiểm thử Hoàn cảnh FIX 02",
        status: "OPEN_FOR_FUNDING",
        targetBudget: 30000000,
        fundedAmount: 30000000,
        awardAmountPerStudent: 1500000,
        expectedSlots: 20,
        verificationWorkflow: "ORGANIZATION_BASED",
        fundingStart: pastStart,
        fundingEnd: futureEnd,
        applicationStart: pastStart,
        applicationEnd: futureEnd,
        priorityPolicyVersion: 1,
        priorityCriteria: [
          {
            code: "POOR",
            label: "Hộ nghèo",
            sourceField: "HARDSHIP_CATEGORY",
            matchValue: "POOR_HOUSEHOLD",
            points: 30,
            enabled: true,
            order: 1,
          },
          {
            code: "ORPHAN",
            label: "Mồ côi",
            sourceField: "HARDSHIP_CATEGORY",
            matchValue: "ORPHANED",
            points: 25,
            enabled: true,
            order: 2,
          },
        ],
        dossierPolicy: {
          allowDraftSave: true,
          allowPaperDossier: false,
          requireGuardianInfo: true,
          requireSchoolInfo: true,
        },
      });

      const cases = [
        { label: "poor", categories: ["POOR_HOUSEHOLD"], useDraft: false },
        { label: "near_poor", categories: ["NEAR_POOR_HOUSEHOLD"], useDraft: true },
        { label: "remote", categories: ["REMOTE_AREA"], useDraft: false },
        { label: "orphan", categories: ["ORPHANED"], useDraft: true },
        {
          label: "multi",
          categories: ["POOR_HOUSEHOLD", "NEAR_POOR_HOUSEHOLD", "REMOTE_AREA", "ORPHANED"],
          useDraft: true,
        },
      ];

      for (const c of cases) {
        const u = await User.create({
          email: `student.hardship.${c.label}@test.local`,
          role: "STUDENT",
          status: "ACTIVE",
          passwordHash: testPassword,
          studentProfile: {
            fullName: `Học sinh ${c.label}`,
            cccd: "INVALID-OLD-CCCD", // Must NOT break ORGANIZATION_BASED
          },
        });
        const tok = authHeader(u);
        const body = {
          saveAsDraft: c.useDraft,
          verificationWorkflow: "LEGACY_DIRECT", // Spoofed client field must be ignored!
          submissionMode: "HYBRID", // Must normalize safely to ONLINE even when allowPaperDossier is false
          hasPovertyCertificate: true, // Must NOT trigger legacy PDF poverty certificate check!
          verificationConsent: true,
          statement: `Tự khai hoàn cảnh ${c.label}`,
          applicantInfo: {
            fullName: `Nguyễn Văn ${c.label}`,
            dob: "2009-04-10",
            phone: "0901234567",
            residenceProvinceCode: "79",
            residenceWardCode: "25747",
            permanentAddress: "Số 10 Đường Lý Thường Kiệt",
            isDisadvantaged: true,
            hardshipCategories: c.categories,
          },
          schoolInfo: {
            schoolName: "THPT Hùng Vương",
            gradeLevel: "GRADE_11",
          },
          guardianInfo: {
            fullName: "Nguyễn Văn Cha",
            relationship: "FATHER",
            phone: "0987654321",
          },
        };

        let finalData;
        if (c.useDraft) {
          const draftRes = await request(app)
            .post(`/api/campaigns/${hardshipCamp._id}/dossiers`)
            .set(tok)
            .send(body);
          expect(draftRes.status).toBe(201);
          expect(draftRes.body.data.status).toBe("DRAFT");
          expect(draftRes.body.data.verificationWorkflow).toBe("ORGANIZATION_BASED");
          expect(draftRes.body.data.applicantInfo.isDisadvantaged).toBe(true);
          expect(draftRes.body.data.applicantInfo.hardshipCategories).toEqual(
            expect.arrayContaining(c.categories)
          );

          const draftId = draftRes.body.data._id || draftRes.body.data.id;
          const submitRes = await request(app)
            .post(`/api/me/scholarship-dossiers/${draftId}/submit`)
            .set(tok)
            .send({ verificationConsent: true, hasPovertyCertificate: true });
          expect(submitRes.status).toBe(200);
          finalData = submitRes.body.data;
        } else {
          const directRes = await request(app)
            .post(`/api/campaigns/${hardshipCamp._id}/dossiers`)
            .set(tok)
            .send(body);
          expect(directRes.status).toBe(201);
          finalData = directRes.body.data;
        }

        expect(finalData.status).toBe("SUBMITTED");
        expect(finalData.verificationWorkflow).toBe("ORGANIZATION_BASED");
        expect(finalData.hasPovertyCertificate).toBe(false);
        expect(finalData.applicantInfo.isDisadvantaged).toBe(true);
        expect(finalData.applicantInfo.hardshipCategories).toEqual(
          expect.arrayContaining(c.categories)
        );
        // Must remain UNSCORED at registration — scoring happens only after local verification
        expect(finalData.screeningResult?.scoreStatus).toBe("UNSCORED");
        expect(finalData.screeningResult?.layer2Score).toBeNull();
      }

      // All 5 submitted applications appear immediately in Admin assignment queue
      const adminGroupRes = await request(app)
        .get(`/api/admin/campaigns/${hardshipCamp._id}/assignment-groups`)
        .set(adminToken);
      expect(adminGroupRes.status).toBe(200);
      const grp = adminGroupRes.body.data.groups.find(
        (g) => g.provinceCode === "79" && g.wardCode === "25747"
      );
      expect(grp).toBeDefined();
      expect(grp.totalCount).toBe(5);
    });

    test("B12: LEGACY_DIRECT campaign still enforces poverty certificate upload even if client spoofs ORGANIZATION_BASED", async () => {
      const testPassword = await hashPassword("StrongPass@123");
      const legacyStudent = await User.create({
        email: "student.legacy.spoof@test.local",
        role: "STUDENT",
        status: "ACTIVE",
        passwordHash: testPassword,
      });

      const res = await request(app)
        .post(`/api/campaigns/${legacyCampaign._id}/dossiers`)
        .set(authHeader(legacyStudent))
        .send({
          saveAsDraft: false,
          verificationWorkflow: "ORGANIZATION_BASED", // Spoofed! Campaign in DB is LEGACY_DIRECT
          submissionMode: "HYBRID",
          hasPovertyCertificate: true,
          applicantInfo: {
            fullName: "Học sinh Legacy",
            phone: "0901234567",
            permanentAddress: "123 Lê Lợi",
          },
          guardianInfo: {
            fullName: "Phụ Huynh Legacy",
            relationship: "MOTHER",
            phone: "0987654321",
          },
          schoolInfo: {
            schoolName: "THPT Legacy",
            gradeLevel: "GRADE_12",
            className: "12A1",
          },
        });

      expect(res.status).toBe(400);
      expect(res.body.message).toMatch(/Upload the PDF poverty or near-poverty certificate/i);
    });
  });

  // ==========================================
  // GROUP C: AUTO-GROUPING & SUGGESTION MECHANISM
  // ==========================================
  describe("Group C: Auto-grouping & Suggestion Mechanism", () => {
    test("C1: Admin can fetch grouping summary by campaign", async () => {
      const res = await request(app)
        .get(`/api/admin/campaigns/${orgCampaign._id}/assignment-groups`)
        .set(adminToken);

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.data.groups.length).toBeGreaterThanOrEqual(1);

      const groupHcm = res.body.data.groups.find(
        (g) => g.provinceCode === "79" && g.wardCode === "25747"
      );
      expect(groupHcm).toBeDefined();
      expect(groupHcm.totalCount).toBeGreaterThanOrEqual(2);
      expect(groupHcm.suitablePartners.length).toBeGreaterThan(0);
      expect(groupHcm.suitablePartners[0].id.toString()).toBe(orgA._id.toString());
    });

    test("C2: Suggestions exclude suspended or disqualified organizations", async () => {
      const suspendedOrg = await VerificationOrganization.create({
        code: "VO-SUSPENDED",
        name: "UBND Tạm Ngưng Hoạt Động",
        type: "LOCAL_AUTHORITY",
        status: "SUSPENDED",
        qualificationVerified: false,
        scopes: [
          {
            scopeType: "RESIDENCE",
            coverage: "SELECTED_WARDS",
            provinceCode: "79",
            provinceName: "Hồ Chí Minh",
            wardCodes: ["25747"],
          },
        ],
        representative: { fullName: "Ông X", position: "CT" },
      });

      const res = await request(app)
        .get(`/api/admin/campaigns/${orgCampaign._id}/assignment-suggestions`)
        .query({ provinceCode: "79", wardCode: "25747" })
        .set(adminToken);

      expect(res.status).toBe(200);
      const orgIds = res.body.data.matches.map((s) => s.id.toString());
      expect(orgIds).toContain(orgA._id.toString());
      expect(orgIds).not.toContain(suspendedOrg._id.toString());
    });

    test("C3: MANUAL_ONLY scopes are excluded from auto suggestions", async () => {
      const manualOrg = await VerificationOrganization.create({
        code: "VO-MANUAL-ONLY",
        name: "Đơn vị Chỉ Phân Công Thủ Công",
        type: "LOCAL_AUTHORITY",
        status: "ACTIVE",
        qualificationVerified: true,
        scopes: [
          {
            scopeType: "RESIDENCE",
            isManualAssignmentOnly: true,
            provinceCode: "79",
            provinceName: "Hồ Chí Minh",
            wardCodes: ["25747"],
          },
        ],
        representative: { fullName: "Ông Y", position: "CT" },
      });

      const res = await request(app)
        .get(`/api/admin/campaigns/${orgCampaign._id}/assignment-suggestions`)
        .query({ provinceCode: "79", wardCode: "25747" })
        .set(adminToken);

      expect(res.status).toBe(200);
      const orgIds = res.body.data.matches.map((s) => s.id.toString());
      expect(orgIds).not.toContain(manualOrg._id.toString());
    });

    test("C4: Suggestion does NOT automatically give verifier access before assignment", async () => {
      const res = await request(app)
        .get(`/api/verifier/assignments/${app1._id}`)
        .set(managerTokenA);

      expect(res.status).toBe(404);
    });
  });

  // ==========================================
  // GROUP D: ADMIN BULK ASSIGNMENT & LIFECYCLE
  // ==========================================
  describe("Group D: Admin Bulk Assignment & Lifecycle", () => {
    let createdBatch;

    test("D0: Rejects preview or bulk assignment when deadlineAt is missing or in the past", async () => {
      const missingRes = await request(app)
        .post(`/api/admin/campaigns/${orgCampaign._id}/assignments/bulk`)
        .set(adminToken)
        .send({
          applicationIds: [app1._id, app2._id],
          organizationId: orgA._id,
        });
      expect(missingRes.status).toBe(400);

      const pastRes = await request(app)
        .post(`/api/admin/campaigns/${orgCampaign._id}/assignments/bulk`)
        .set(adminToken)
        .send({
          applicationIds: [app1._id, app2._id],
          organizationId: orgA._id,
          deadlineAt: new Date(Date.now() - 24 * 3600 * 1000).toISOString(),
        });
      expect(pastRes.status).toBe(400);
    });

    test("D1: Preview bulk assignment reports match count and warnings", async () => {
      const res = await request(app)
        .post(`/api/admin/campaigns/${orgCampaign._id}/assignments/preview`)
        .set(adminToken)
        .send({
          applicationIds: [app1._id, app2._id],
          organizationId: orgA._id,
          deadlineAt: new Date(Date.now() + 7 * 24 * 3600 * 1000).toISOString(),
        });

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.data.requestedCount).toBe(2);
      expect(res.body.data.validCount).toBe(2);
      expect(res.body.data.invalidCount).toBe(0);
    });

    test("D2: Execute bulk assignment creates assignments and batch with audit log", async () => {
      const idempotencyKey = "TEST-IDEMP-001";
      const futureDeadline = new Date(Date.now() + 7 * 24 * 3600 * 1000).toISOString();
      const res = await request(app)
        .post(`/api/admin/campaigns/${orgCampaign._id}/assignments/bulk`)
        .set(adminToken)
        .send({
          applicationIds: [app1._id, app2._id],
          organizationId: orgA._id,
          deadlineAt: futureDeadline,
          idempotencyKey,
        });

      expect(res.status).toBe(201);
      expect(res.body.success).toBe(true);
      createdBatch = res.body.data;
      expect(createdBatch.succeededCount).toBe(2);

      const assignments = await VerificationAssignment.find({
        organizationId: orgA._id,
        isCurrent: true,
      });
      expect(assignments.length).toBe(2);
      expect(assignments[0].status).toBe("ASSIGNED_TO_ORGANIZATION");

      const audit = await AuditLog.findOne({
        action: "VERIFICATION_ASSIGNMENT_BULK_EXECUTED",
        targetId: createdBatch._id,
      });
      expect(audit).toBeDefined();
    });

    test("D3: Idempotent execution returns previous batch on duplicate key with matching payload", async () => {
      const res = await request(app)
        .post(`/api/admin/campaigns/${orgCampaign._id}/assignments/bulk`)
        .set(adminToken)
        .send({
          applicationIds: [app1._id, app2._id],
          organizationId: orgA._id,
          deadlineAt: new Date(Date.now() + 7 * 24 * 3600 * 1000).toISOString(),
          idempotencyKey: "TEST-IDEMP-001",
        });

      expect(res.status).toBe(201);
      expect(res.body.data.batchCode).toBe(createdBatch.batchCode);
      expect(res.body.data.idempotencyKey).toBe("TEST-IDEMP-001");
    });

    test("D3b: Reusing idempotency key with DIFFERENT payload returns 409 conflict", async () => {
      const res = await request(app)
        .post(`/api/admin/campaigns/${orgCampaign._id}/assignments/bulk`)
        .set(adminToken)
        .send({
          applicationIds: [app1._id], // Different application list!
          organizationId: orgA._id,
          deadlineAt: new Date(Date.now() + 7 * 24 * 3600 * 1000).toISOString(),
          idempotencyKey: "TEST-IDEMP-001",
        });

      expect(res.status).toBe(409);
      expect(res.body.error).toBe("IDEMPOTENCY_CONFLICT");
    });

    test("D4: Transfer assignment to Org B archives old assignment and creates new one", async () => {
      const assignment1 = await VerificationAssignment.findOne({
        applicationId: app1._id,
        isCurrent: true,
      });

      const res = await request(app)
        .post(`/api/admin/verification-assignments/${assignment1._id}/transfer`)
        .set(adminToken)
        .send({
          newOrganizationId: orgB._id,
          transferReason: "Học sinh chuyển nơi thường trú sang địa bàn khác",
        });

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.data.organizationId.toString()).toBe(orgB._id.toString());
      expect(res.body.data.isCurrent).toBe(true);

      const oldAssignment = await VerificationAssignment.findById(assignment1._id);
      expect(oldAssignment.status).toBe("TRANSFERRED");
      expect(oldAssignment.isCurrent).toBe(false);
    });

    test("D5: Revoke assignment marks status REVOKED and isCurrent false", async () => {
      const assignment2 = await VerificationAssignment.findOne({
        applicationId: app2._id,
        isCurrent: true,
      });

      const res = await request(app)
        .post(`/api/admin/verification-assignments/${assignment2._id}/revoke`)
        .set(adminToken)
        .send({
          revocationReason: "Hồ sơ trùng lặp cần thu hồi phân công",
        });

      expect(res.status).toBe(200);
      const revoked = await VerificationAssignment.findById(assignment2._id);
      expect(revoked.status).toBe("REVOKED");
      expect(revoked.isCurrent).toBe(false);
    });

    test("D6: Legacy direct approval rejects ORGANIZATION_BASED application before verification completion", async () => {
      let err;
      try {
        await scholarshipService.approveApplication(adminUser._id, app1._id, {
          reviewNote: "Phê duyệt tắt không qua thẩm định",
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
  // GROUP E: VERIFIER INTERNAL DELEGATION
  // ==========================================
  describe("Group E: Verifier Internal Delegation (MANAGER vs STAFF)", () => {
    let activeAssignmentA;

    beforeAll(async () => {
      await assignmentService.executeBulkAssignment(
        adminUser._id,
        orgCampaign._id,
        {
          applicationIds: [app2._id],
          organizationId: orgA._id,
          deadlineAt: new Date(Date.now() + 7 * 24 * 3600 * 1000).toISOString(),
        }
      );
      activeAssignmentA = await VerificationAssignment.findOne({
        applicationId: app2._id,
        organizationId: orgA._id,
        isCurrent: true,
      });
    });

    test("E1: MANAGER receives dossier", async () => {
      const res = await request(app)
        .post(`/api/verifier/assignments/${activeAssignmentA._id}/receive`)
        .set(managerTokenA);

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.data.status).toBe("RECEIVED_BY_ORGANIZATION");
      expect(res.body.data.receivedAt).toBeDefined();
    });

    test("E2: MANAGER delegates dossier to STAFF A1", async () => {
      const res = await request(app)
        .post(`/api/verifier/assignments/bulk-assign-staff`)
        .set(managerTokenA)
        .send({
          assignmentIds: [activeAssignmentA._id],
          staffMembershipId: memberStaffA1._id,
        });

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.data.updatedCount).toBe(1);

      const updated = await VerificationAssignment.findById(activeAssignmentA._id);
      expect(updated.assignedMembershipId.toString()).toBe(memberStaffA1._id.toString());
      expect(updated.status).toBe("ASSIGNED_TO_STAFF");
    });

    test("E3: STAFF A1 can view delegated dossier", async () => {
      const res = await request(app)
        .get(`/api/verifier/assignments`)
        .set(staffTokenA1);

      expect(res.status).toBe(200);
      expect(res.body.data.items.length).toBe(1);
      expect(res.body.data.items[0]._id.toString()).toBe(activeAssignmentA._id.toString());
    });

    test("E4: STAFF A2 CANNOT view dossier delegated to STAFF A1", async () => {
      const res = await request(app)
        .get(`/api/verifier/assignments`)
        .set(staffTokenA2);

      expect(res.status).toBe(200);
      expect(res.body.data.items.length).toBe(0); // STRICT ISOLATION!
    });

    test("E5: MANAGER can reassign dossier from STAFF A1 to STAFF A2", async () => {
      const res = await request(app)
        .post(`/api/verifier/assignments/${activeAssignmentA._id}/reassign-staff`)
        .set(managerTokenA)
        .send({
          newStaffMembershipId: memberStaffA2._id,
          reason: "Điều chuyển khối lượng công việc",
        });

      expect(res.status).toBe(200);
      expect(res.body.data.assignedMembershipId.toString()).toBe(memberStaffA2._id.toString());

      const resA2 = await request(app)
        .get(`/api/verifier/assignments`)
        .set(staffTokenA2);
      expect(resA2.body.data.items.length).toBe(1);

      const resA1 = await request(app)
        .get(`/api/verifier/assignments`)
        .set(staffTokenA1);
      expect(resA1.body.data.items.length).toBe(0);
    });
  });

  // ==========================================
  // GROUP F: SECURITY & RESOURCE-BASED AUTHORIZATION
  // ==========================================
  describe("Group F: Security & Resource-Based Authorization", () => {
    test("F1: Manager of Org B cannot view assignments of Org A", async () => {
      const res = await request(app)
        .get(`/api/verifier/assignments`)
        .set(managerTokenB);

      expect(res.status).toBe(200);
      const appIds = res.body.data.items.map((i) => i.applicationId.toString());
      expect(appIds).toContain(app1._id.toString());
      expect(appIds).not.toContain(app2._id.toString());
    });

    test("F2: Suspended organization member is blocked with 403", async () => {
      orgA.status = "SUSPENDED";
      await orgA.save();

      const res = await request(app)
        .get(`/api/verifier/assignments`)
        .set(managerTokenA);

      expect(res.status).toBe(403);
      expect(res.body.error).toBe("ORGANIZATION_SUSPENDED");

      orgA.status = "ACTIVE";
      await orgA.save();
    });

    test("F3: File controller blocks unauthorized verifiers from getting signed URLs", async () => {
      const fakeStorageKey = `private/${studentUser2._id}/SCHOLARSHIP_PROOF/11111111-2222-3333-4444-555555555555.pdf`;

      // Manager B (not assigned to app2) tries to access app2's files -> isAllowed false -> 404
      const resB = await request(app)
        .post(`/api/files/signed-url`)
        .send({ storageKey: fakeStorageKey })
        .set(managerTokenB);

      expect(resB.status).toBe(404);

      // Verifier from suspended organization -> 403
      orgA.status = "SUSPENDED";
      await orgA.save();

      const resSuspended = await request(app)
        .post(`/api/files/signed-url`)
        .send({ storageKey: fakeStorageKey })
        .set(managerTokenA);

      expect(resSuspended.status).toBe(403);
      expect(resSuspended.body.error).toBe("ORGANIZATION_NOT_ACTIVE");

      orgA.status = "ACTIVE";
      await orgA.save();
    });
  });

  // ==========================================
  // GROUP G: DATABASE PARTIAL UNIQUE INDEX & CONCURRENCY
  // ==========================================
  describe("Group G: Database Partial Unique Index & Concurrency", () => {
    test("G1: Partial unique index prevents multiple active assignments for same application", async () => {
      await VerificationAssignment.init();

      const active = await VerificationAssignment.findOne({
        applicationId: app2._id,
        isCurrent: true,
        isDeleted: false,
      });
      expect(active).toBeDefined();

      let err;
      try {
        await VerificationAssignment.create({
          applicationId: app2._id,
          campaignId: orgCampaign._id,
          organizationId: orgB._id,
          assignedByUserId: adminUser._id,
          status: "ASSIGNED_TO_ORGANIZATION",
          isCurrent: true,
          isDeleted: false,
          assignmentMethod: "MANUAL",
        });
      } catch (e) {
        err = e;
      }

      expect(err).toBeDefined();
      expect(err.code).toBe(11000); // MongoDB duplicate key error!
    });
  });
});
