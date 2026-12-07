const mongoose = require("mongoose");
const request = require("supertest");
const app = require("../src/app");
const { connectDB, disconnectDB, clearDB } = require("./helpers/db");
const {
  User,
  VerificationOrganization,
  VerificationOrganizationMember,
  VerificationAssignment,
  VerificationDocument,
  VerificationReport,
  VerificationReportRevision,
  VerificationReview,
  VerificationBatch,
  VerificationBatchItem,
  ScholarshipApplication,
  ScholarshipCampaign,
  Scholarship,
  AuditLog,
  Notification,
} = require("../src/models");
const { hashPassword } = require("../src/utils/password");
const { signAccessToken } = require("../src/utils/jwt");
const pii = require("../src/utils/pii");
const dossierVerificationService = require("../src/services/dossierVerificationService");
const verificationReviewService = require("../src/services/verificationReviewService");
const verificationBatchService = require("../src/services/verificationBatchService");

describe("EDUNITY V3 — Prompt 04: Manager Review, Handover Batch & Admin Reception Workflow", () => {
  let adminUser, managerUserA, staffUserA1, staffUserA2, managerUserB, staffUserB1;
  let studentUser1, studentUser2, studentUser3, studentUser4;
  let adminToken, managerTokenA, staffTokenA1, staffTokenA2, managerTokenB, staffTokenB1, studentToken1;
  let orgA, orgB;
  let memberManagerA, memberStaffA1, memberStaffA2, memberManagerB, memberStaffB1;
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

    pwd = await hashPassword("StrongPass@123");

    // 1. Users
    adminUser = await User.create({ email: "admin.p4@test.local", role: "ADMIN", status: "ACTIVE", passwordHash: pwd });
    adminToken = authHeader(adminUser);

    managerUserA = await User.create({ email: "managerA.p4@test.local", role: "VERIFIER", status: "ACTIVE", passwordHash: pwd, fullName: "Trưởng nhóm A" });
    managerTokenA = authHeader(managerUserA);

    staffUserA1 = await User.create({ email: "staffA1.p4@test.local", role: "VERIFIER", status: "ACTIVE", passwordHash: pwd, fullName: "Cán bộ A1" });
    staffTokenA1 = authHeader(staffUserA1);

    staffUserA2 = await User.create({ email: "staffA2.p4@test.local", role: "VERIFIER", status: "ACTIVE", passwordHash: pwd, fullName: "Cán bộ A2" });
    staffTokenA2 = authHeader(staffUserA2);

    managerUserB = await User.create({ email: "managerB.p4@test.local", role: "VERIFIER", status: "ACTIVE", passwordHash: pwd, fullName: "Trưởng nhóm B" });
    managerTokenB = authHeader(managerUserB);

    staffUserB1 = await User.create({ email: "staffB1.p4@test.local", role: "VERIFIER", status: "ACTIVE", passwordHash: pwd, fullName: "Cán bộ B1" });
    staffTokenB1 = authHeader(staffUserB1);

    studentUser1 = await User.create({ email: "student1.p4@test.local", role: "STUDENT", status: "ACTIVE", passwordHash: pwd, fullName: "Học sinh 1" });
    studentToken1 = authHeader(studentUser1);
    studentUser2 = await User.create({ email: "student2.p4@test.local", role: "STUDENT", status: "ACTIVE", passwordHash: pwd, fullName: "Học sinh 2" });
    studentUser3 = await User.create({ email: "student3.p4@test.local", role: "STUDENT", status: "ACTIVE", passwordHash: pwd, fullName: "Học sinh 3" });
    studentUser4 = await User.create({ email: "student4.p4@test.local", role: "STUDENT", status: "ACTIVE", passwordHash: pwd, fullName: "Học sinh 4" });

    // 2. Organizations
    orgA = await VerificationOrganization.create({
      name: "UBND Phường An Khánh",
      code: "ORG-AK",
      type: "LOCAL_AUTHORITY",
      status: "ACTIVE",
      email: "ankhanh@gov.local",
      phone: "0281234567",
      address: "123 Lương Định Của",
      provinceCode: "79",
      provinceName: "Thành phố Hồ Chí Minh",
      wardCode: "26830",
      wardName: "Phường An Khánh",
      qualificationVerified: true,
      representative: {
        fullName: "Nguyễn Văn Đại Diện",
        position: "Chủ tịch UBND",
        email: "daidien@ankhanh.gov.local",
      },
    });

    orgB = await VerificationOrganization.create({
      name: "Trường THPT Chuyên Lê Hồng Phong",
      code: "ORG-LHP",
      type: "SCHOOL",
      status: "ACTIVE",
      email: "lehongphong@edu.local",
      phone: "0289876543",
      address: "235 Nguyễn Văn Cừ",
      provinceCode: "79",
      provinceName: "Thành phố Hồ Chí Minh",
      wardCode: "27208",
      wardName: "Phường Chợ Quán",
      qualificationVerified: true,
      representative: {
        fullName: "Trần Thị Hiệu Trưởng",
        position: "Hiệu trưởng",
        email: "hieutruong@lhp.edu.local",
      },
    });

    // 3. Memberships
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

    memberStaffA2 = await VerificationOrganizationMember.create({
      userId: staffUserA2._id,
      organizationId: orgA._id,
      memberRole: "STAFF",
      status: "ACTIVE",
    });

    memberManagerB = await VerificationOrganizationMember.create({
      userId: managerUserB._id,
      organizationId: orgB._id,
      memberRole: "MANAGER",
      status: "ACTIVE",
    });

    memberStaffB1 = await VerificationOrganizationMember.create({
      userId: staffUserB1._id,
      organizationId: orgB._id,
      memberRole: "STAFF",
      status: "ACTIVE",
    });

    // 4. Campaign
    campaign = await ScholarshipCampaign.create({
      title: "Học Bổng Khuyến Học V3 2026",
      verificationWorkflow: "ORGANIZATION_BASED",
      status: "OPEN_FOR_FUNDING",
      targetBudget: 50000000,
      expectedSlots: 10,
      awardAmountPerStudent: 5000000,
      fundedAmount: 50000000,
      allocatedAmount: 0,
      usedAmount: 0,
      refundedAmount: 0,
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
          exclusiveGroup: "POVERTY_TIER",
          enabled: true,
          order: 1,
        },
        {
          code: "ORPHAN",
          label: "Mồ côi cả cha lẫn mẹ",
          sourceField: "HARDSHIP_CATEGORY",
          matchValue: "ORPHAN",
          points: 30,
          exclusiveGroup: "SPECIAL_DIFFICULTY",
          enabled: true,
          order: 2,
        },
      ],
    });

    // 5. Applications
    app1 = await ScholarshipApplication.create({
      campaignId: campaign._id,
      studentId: studentUser1._id,
      applicationCode: "APP-P4-001",
      verificationWorkflow: "ORGANIZATION_BASED",
      applicantInfo: {
        fullName: "Nguyễn Văn Một",
        dob: new Date("2008-01-01"),
        residenceProvinceCode: "79",
        residenceProvinceName: "TP Hồ Chí Minh",
        residenceWardCode: "26830",
        residenceWardName: "Phường An Khánh",
      },
      status: "SUBMITTED",
    });

    app2 = await ScholarshipApplication.create({
      campaignId: campaign._id,
      studentId: studentUser2._id,
      applicationCode: "APP-P4-002",
      verificationWorkflow: "ORGANIZATION_BASED",
      applicantInfo: {
        fullName: "Trần Thị Hai",
        dob: new Date("2008-02-02"),
        residenceProvinceCode: "79",
        residenceProvinceName: "TP Hồ Chí Minh",
        residenceWardCode: "26830",
        residenceWardName: "Phường An Khánh",
      },
      status: "SUBMITTED",
    });

    app3 = await ScholarshipApplication.create({
      campaignId: campaign._id,
      studentId: studentUser3._id,
      applicationCode: "APP-P4-003",
      verificationWorkflow: "ORGANIZATION_BASED",
      applicantInfo: {
        fullName: "Lê Văn Ba",
        dob: new Date("2008-03-03"),
        residenceProvinceCode: "79",
        residenceProvinceName: "TP Hồ Chí Minh",
        residenceWardCode: "26830",
        residenceWardName: "Phường An Khánh",
      },
      status: "SUBMITTED",
    });

    app4 = await ScholarshipApplication.create({
      campaignId: campaign._id,
      studentId: studentUser4._id,
      applicationCode: "APP-P4-004",
      verificationWorkflow: "ORGANIZATION_BASED",
      applicantInfo: {
        fullName: "Phạm Văn Bốn",
        dob: new Date("2008-04-04"),
        residenceProvinceCode: "79",
        residenceProvinceName: "TP Hồ Chí Minh",
        residenceWardCode: "27208",
        residenceWardName: "Phường Chợ Quán",
      },
      status: "SUBMITTED",
    });

    // 6. Assignments
    assign1 = await VerificationAssignment.create({
      campaignId: campaign._id,
      applicationId: app1._id,
      organizationId: orgA._id,
      assignedMembershipId: memberStaffA1._id,
      assignedByUserId: adminUser._id,
      status: "ASSIGNED_TO_STAFF",
      isCurrent: true,
    });

    assign2 = await VerificationAssignment.create({
      campaignId: campaign._id,
      applicationId: app2._id,
      organizationId: orgA._id,
      assignedMembershipId: memberStaffA1._id,
      assignedByUserId: adminUser._id,
      status: "ASSIGNED_TO_STAFF",
      isCurrent: true,
    });

    assign3 = await VerificationAssignment.create({
      campaignId: campaign._id,
      applicationId: app3._id,
      organizationId: orgA._id,
      assignedMembershipId: memberStaffA2._id,
      assignedByUserId: adminUser._id,
      status: "ASSIGNED_TO_STAFF",
      isCurrent: true,
    });

    assign4 = await VerificationAssignment.create({
      campaignId: campaign._id,
      applicationId: app4._id,
      organizationId: orgB._id,
      assignedMembershipId: memberStaffB1._id,
      assignedByUserId: adminUser._id,
      status: "ASSIGNED_TO_STAFF",
      isCurrent: true,
    });

    // 7. Initialize Reports
    report1 = await dossierVerificationService.getOrCreateReport(assign1, memberStaffA1);
    report2 = await dossierVerificationService.getOrCreateReport(assign2, memberStaffA1);
    report3 = await dossierVerificationService.getOrCreateReport(assign3, memberStaffA2);
    report4 = await dossierVerificationService.getOrCreateReport(assign4, memberStaffB1);
  });

  afterAll(async () => {
    await clearDB();
    await disconnectDB();
  });

  // ======================== NHÓM A: MANAGER REVIEW & PHÊ DUYỆT ========================
  describe("NHÓM A — MANAGER REVIEW & PHÊ DUYỆT KẾT QUẢ", () => {
    beforeAll(async () => {
      // Setup report1 ready for review
      report1.verifiedProfile = {
        fullName: "Nguyễn Văn Một",
        dob: new Date("2008-01-01"),
        gender: "MALE",
        idType: "CCCD",
        idNumberCipher: pii.encrypt("079208000123"),
        idNumberMasked: "********0123",
        phone: "0901234567",
        residenceProvinceCode: "79",
        residenceProvinceName: "TP Hồ Chí Minh",
        residenceWardCode: "26830",
        residenceWardName: "Phường An Khánh",
        residenceAddressDetail: "12 Đường 10, Phường An Khánh",
      };
      report1.verifiedGuardian = {
        fullName: "Nguyễn Văn Cha",
        relationship: "FATHER",
        phone: "0901234567",
      };
      report1.verifiedSchoolInfo = {
        schoolName: "THPT Thủ Dầu Một",
        gradeLevel: "GRADE_11",
        className: "11A1",
        academicYear: "2026-2027",
      };
      report1.proposedConclusion = "ELIGIBLE";
      report1.conclusionReason = "Hoàn cảnh gia đình khó khăn, có giấy chứng nhận hộ nghèo hợp lệ";
      report1.priorityAssessment = {
        criteriaVersion: 1,
        proposedTotalScore: 40,
        scoreBreakdown: [
          {
            criterionCode: "POOR_HOUSEHOLD",
            label: "Hộ nghèo",
            configuredPoints: 40,
            awardedPoints: 40,
            verificationStatus: "VERIFIED",
          },
        ],
      };
      report1.verificationStatus = "READY_FOR_REVIEW";
      report1.submittedForReviewAt = new Date();
      report1.submittedByMembershipId = memberStaffA1._id;
      report1.revision = 1;
      await report1.save();

      // Create initial revision
      await VerificationReportRevision.create({
        reportId: report1._id,
        revisionNumber: 1,
        applicationId: app1._id,
        assignmentId: assign1._id,
        campaignId: campaign._id,
        organizationId: orgA._id,
        createdByMembershipId: memberStaffA1._id,
        totalScore: 40,
        proposedConclusion: "ELIGIBLE",
        conclusionReason: report1.conclusionReason,
        status: "SUBMITTED",
      });
    });

    test("A1: MANAGER của Đơn vị A xem đúng hàng đợi hồ sơ chờ kiểm duyệt của đơn vị mình", async () => {
      const res = await request(app)
        .get("/api/verifier/reviews")
        .set(managerTokenA);

      expect([200, 201]).toContain(res.status);
      expect(res.body.success).toBe(true);
      expect(res.body.data.items).toBeInstanceOf(Array);
      const found = res.body.data.items.find((i) => String(i.reportId) === String(report1._id));
      expect(found).toBeDefined();
      expect(found.proposedConclusion).toBe("ELIGIBLE");
      expect(found.proposedTotalScore).toBe(40);
    });

    test("A2: STAFF không được phép phê duyệt kết quả hồ sơ (403 Forbidden)", async () => {
      const res = await request(app)
        .post(`/api/verifier/reviews/${report1._id}/approve`)
        .set(staffTokenA1)
        .send({ reviewNote: "Staff tự duyệt" });

      expect(res.status).toBe(403);
    });

    test("A3: MANAGER của Đơn vị B không được phê duyệt hồ sơ của Đơn vị A (403 Forbidden)", async () => {
      const res = await request(app)
        .post(`/api/verifier/reviews/${report1._id}/approve`)
        .set(managerTokenB)
        .send({ reviewNote: "Manager B duyệt trộm" });

      expect(res.status).toBe(403);
    });

    test("A4: Chặn phê duyệt khi phiên bản bị stale (expectedRevisionNumber không khớp)", async () => {
      const res = await request(app)
        .post(`/api/verifier/reviews/${report1._id}/approve`)
        .set(managerTokenA)
        .send({ expectedRevisionNumber: 999, reviewNote: "Duyệt stale" });

      expect(res.status).toBe(409);
      expect(res.body.code).toBe("STALE_REVISION");
    });

    test("A5: MANAGER Đơn vị A phê duyệt kết quả thành công -> MANAGER_APPROVED", async () => {
      const res = await request(app)
        .post(`/api/verifier/reviews/${report1._id}/approve`)
        .set(managerTokenA)
        .send({
          reviewNote: "Đã kiểm tra minh chứng hộ nghèo và đồng ý với đề xuất ELIGIBLE",
        });

      expect([200, 201]).toContain(res.status);
      expect(res.body.success).toBe(true);
      expect(res.body.data.verificationStatus).toBe("MANAGER_APPROVED");
      expect(res.body.data.approvedConclusion).toBe("ELIGIBLE");
      expect(res.body.data.approvedPriorityScore).toBe(40);

      // Verify DB persistence
      const updatedRep = await VerificationReport.findById(report1._id);
      expect(updatedRep.verificationStatus).toBe("MANAGER_APPROVED");
      expect(updatedRep.approvedConclusion).toBe("ELIGIBLE");
      expect(updatedRep.approvedPriorityScore).toBe(40);
      expect(updatedRep.approvedAt).toBeDefined();
      expect(String(updatedRep.approvedByMembershipId)).toBe(String(memberManagerA._id));
      expect(updatedRep.approvedSnapshotHash).toBeDefined();

      // Verify review history created
      const reviewDoc = await VerificationReview.findOne({
        reportId: report1._id,
        reviewLevel: "MANAGER",
        decision: "ACCEPTED",
      });
      expect(reviewDoc).toBeDefined();
      expect(String(reviewDoc.reviewerUserId)).toBe(String(managerUserA._id));
    });

    test("A6: Hồ sơ có điểm ưu tiên bằng 0 vẫn được phê duyệt ELIGIBLE nếu đủ điều kiện", async () => {
      // Setup report2: 0 points but ELIGIBLE
      report2.verifiedProfile = {
        fullName: "Trần Thị Hai",
        dob: new Date("2008-02-02"),
        gender: "FEMALE",
        idType: "CCCD",
        idNumberCipher: pii.encrypt("079208000456"),
        idNumberMasked: "********0456",
        phone: "0902234567",
        residenceProvinceCode: "79",
        residenceProvinceName: "TP Hồ Chí Minh",
        residenceWardCode: "26830",
        residenceWardName: "Phường An Khánh",
        residenceAddressDetail: "45 Đường 2, Phường An Khánh",
      };
      report2.verifiedGuardian = {
        fullName: "Trần Văn Cha",
        relationship: "FATHER",
        phone: "0902234568",
      };
      report2.verifiedSchoolInfo = {
        schoolName: "THPT Thủ Dầu Một",
        gradeLevel: "GRADE_11",
        className: "11A2",
        academicYear: "2026-2027",
      };
      report2.proposedConclusion = "ELIGIBLE";
      report2.conclusionReason = "Đáp ứng chuẩn học lực và cư trú dù không có diện ưu tiên đặc biệt";
      report2.priorityAssessment = { criteriaVersion: 1, proposedTotalScore: 0, scoreBreakdown: [] };
      report2.verificationStatus = "READY_FOR_REVIEW";
      report2.submittedForReviewAt = new Date();
      report2.submittedByMembershipId = memberStaffA1._id;
      report2.revision = 1;
      await report2.save();

      const res = await request(app)
        .post(`/api/verifier/reviews/${report2._id}/approve`)
        .set(managerTokenA)
        .send({ reviewNote: "Phê duyệt hồ sơ 0 điểm đủ điều kiện" });

      expect([200, 201]).toContain(res.status);
      expect(res.body.data.verificationStatus).toBe("MANAGER_APPROVED");
      expect(res.body.data.approvedPriorityScore).toBe(0);
      expect(res.body.data.approvedConclusion).toBe("ELIGIBLE");
    });

    test("A7: Phê duyệt hồ sơ INELIGIBLE và UNABLE_TO_VERIFY với lý do bắt buộc", async () => {
      // Setup report3: UNABLE_TO_VERIFY
      report3.verifiedProfile = { fullName: "Lê Văn Ba" };
      report3.proposedConclusion = "UNABLE_TO_VERIFY";
      report3.conclusionReason = "Gia đình đã chuyển đi khỏi địa chỉ tạm trú, không liên lạc được qua 3 lần xác minh";
      report3.priorityAssessment = { criteriaVersion: 1, proposedTotalScore: 0, scoreBreakdown: [] };
      report3.verificationStatus = "READY_FOR_REVIEW";
      report3.submittedForReviewAt = new Date();
      report3.submittedByMembershipId = memberStaffA2._id;
      report3.revision = 1;
      await report3.save();

      const res = await request(app)
        .post(`/api/verifier/reviews/${report3._id}/approve`)
        .set(managerTokenA)
        .send({ reviewNote: "Đồng ý kết luận không thể xác minh" });

      expect([200, 201]).toContain(res.status);
      expect(res.body.data.approvedConclusion).toBe("UNABLE_TO_VERIFY");
    });

    test("A8: Thao tác phê duyệt của MANAGER KHÔNG tự động tạo Scholarship hoặc thay đổi tài chính", async () => {
      const camp = await ScholarshipCampaign.findById(campaign._id);
      expect(Number(camp.fundedAmount)).toBe(50000000);
      expect(Number(camp.allocatedAmount)).toBe(0);
      expect(Number(camp.usedAmount)).toBe(0);

      const scholarshipCount = await Scholarship.countDocuments({ campaignId: campaign._id });
      expect(scholarshipCount).toBe(0);
    });
  });

  // ======================== NHÓM B: REVISION WORKFLOW ========================
  describe("NHÓM B — QUY TRÌNH YÊU CẦU CHỈNH SỬA & RESUBMISSION", () => {
    let testReportB;
    let testAssignB;

    beforeAll(async () => {
      const studentRev = await User.create({
        email: "student.rev@test.local",
        role: "STUDENT",
        status: "ACTIVE",
        passwordHash: pwd,
        fullName: "Học sinh Cần Sửa",
      });

      const testAppB = await ScholarshipApplication.create({
        campaignId: campaign._id,
        studentId: studentRev._id,
        applicationCode: "APP-REV-001",
        verificationWorkflow: "ORGANIZATION_BASED",
        applicantInfo: { fullName: "Học sinh Cần Sửa" },
        status: "SUBMITTED",
      });

      testAssignB = await VerificationAssignment.create({
        campaignId: campaign._id,
        applicationId: testAppB._id,
        organizationId: orgA._id,
        assignedMembershipId: memberStaffA1._id,
        assignedByUserId: adminUser._id,
        status: "ASSIGNED_TO_STAFF",
        isCurrent: true,
      });

      testReportB = await dossierVerificationService.getOrCreateReport(testAssignB, memberStaffA1);
      testReportB.verifiedProfile = {
        fullName: "Học sinh Cần Sửa",
        dob: new Date("2008-01-01"),
        gender: "MALE",
        idType: "CCCD",
        idNumberCipher: pii.encrypt("079208000999"),
        idNumberMasked: "********0999",
        phone: "0903334444",
        residenceProvinceCode: "79",
        residenceProvinceName: "TP Hồ Chí Minh",
        residenceWardCode: "26830",
        residenceWardName: "Phường An Khánh",
        residenceAddressDetail: "99 Đường 9, Phường An Khánh",
      };
      testReportB.verifiedGuardian = {
        fullName: "Nguyễn Văn Cha",
        relationship: "FATHER",
        phone: "0901234567",
      };
      testReportB.verifiedSchoolInfo = {
        schoolName: "THPT Thủ Dầu Một",
        gradeLevel: "GRADE_11",
        className: "11A1",
        academicYear: "2026-2027",
      };
      testReportB.verificationSessions = [
        {
          sessionCode: "SS-001",
          sessionDate: new Date(),
          method: "LOCAL_AUTHORITY_VISIT",
          participants: ["Nguyễn Văn Cha"],
          findings: "Đã làm việc tại UBND xã, xác nhận hoàn cảnh đúng thực tế",
          createdByMembershipId: memberStaffA1._id,
        },
      ];
      testReportB.proposedConclusion = "ELIGIBLE";
      testReportB.conclusionReason = "Ban đầu đề xuất đủ điều kiện";
      testReportB.verificationStatus = "READY_FOR_REVIEW";
      testReportB.submittedForReviewAt = new Date();
      testReportB.submittedByMembershipId = memberStaffA1._id;
      testReportB.revision = 1;
      await testReportB.save();

      await VerificationReportRevision.create({
        reportId: testReportB._id,
        revisionNumber: 1,
        applicationId: testAppB._id,
        assignmentId: testAssignB._id,
        campaignId: campaign._id,
        organizationId: orgA._id,
        createdByMembershipId: memberStaffA1._id,
        totalScore: 0,
        proposedConclusion: "ELIGIBLE",
        conclusionReason: "Bản ban đầu",
        status: "SUBMITTED",
      });
    });

    test("B1: MANAGER yêu cầu chỉnh sửa với lý do cụ thể và nhóm nội dung", async () => {
      const res = await request(app)
        .post(`/api/verifier/reviews/${testReportB._id}/request-revision`)
        .set(managerTokenA)
        .send({
          requestedRevisionFields: ["EVIDENCE", "HARDSHIP"],
          reviewNote: "Giấy chứng nhận hộ nghèo đã hết hạn từ 2024, yêu cầu cán bộ xác minh lại bản mới nhất",
        });

      expect([200, 201]).toContain(res.status);
      expect(res.body.success).toBe(true);
      expect(res.body.data.verificationStatus).toBe("REVISION_REQUIRED");
      expect(res.body.data.revision).toBe(2);

      const reviewDoc = await VerificationReview.findOne({
        reportId: testReportB._id,
        decision: "REVISION_REQUIRED",
      });
      expect(reviewDoc).toBeDefined();
      expect(reviewDoc.requestedRevisionFields).toContain("EVIDENCE");
    });

    test("B2: STAFF được phép chỉnh sửa lại thông tin khi trạng thái là REVISION_REQUIRED", async () => {
      // Staff updates profile & conclusion
      const res = await request(app)
        .patch(`/api/verifier/assignments/${testAssignB._id}/verified-profile`)
        .set(staffTokenA1)
        .send({ fullName: "Học sinh Đã Cập Nhật Minh Chứng 2026" });

      expect([200, 201]).toContain(res.status);
      expect(res.body.success).toBe(true);
    });

    test("B3: STAFF gửi lại hồ sơ -> trạng thái quay về READY_FOR_REVIEW với revisionNumber = 2", async () => {
      // Set conclusion before submit
      await dossierVerificationService.updateConclusion(staffUserA1._id, testAssignB._id, {
        proposedConclusion: "ELIGIBLE",
        conclusionReason: "Đã bổ sung giấy xác nhận hộ nghèo năm 2026 được UBND xã cấp",
      });

      const res = await request(app)
        .post(`/api/verifier/assignments/${testAssignB._id}/submit-for-review`)
        .set(staffTokenA1);

      expect([200, 201]).toContain(res.status);
      expect(res.body.success).toBe(true);
      expect(res.body.data.verificationStatus).toBe("READY_FOR_REVIEW");

      // Verify 2 revisions exist in DB
      const revisions = await VerificationReportRevision.find({ reportId: testReportB._id }).sort({ revisionNumber: 1 });
      expect(revisions.length).toBe(2);
      expect(revisions[0].revisionNumber).toBe(1);
      expect(revisions[1].revisionNumber).toBe(2);
      expect(revisions[1].status).toBe("SUBMITTED");
    });

    test("B4: MANAGER kiểm duyệt và phê duyệt phiên bản v2 thành công", async () => {
      const res = await request(app)
        .post(`/api/verifier/reviews/${testReportB._id}/approve`)
        .set(managerTokenA)
        .send({ reviewNote: "Phiên bản v2 đã đầy đủ giấy tờ hợp lệ 2026" });

      expect([200, 201]).toContain(res.status);
      expect(res.body.data.verificationStatus).toBe("MANAGER_APPROVED");

      const rev2 = await VerificationReportRevision.findOne({ reportId: testReportB._id, revisionNumber: 2 });
      expect(rev2.status).toBe("APPROVED");
    });
  });

  // ======================== NHÓM C: VERIFICATION BATCH (CHỐT KẾT QUẢ ĐƠN VỊ) ========================
  describe("NHÓM C — CHỐT DANH SÁCH BÀN GIAO CỦA ĐƠN VỊ", () => {
    test("C1: Batch summary thống kê chính xác số lượng hồ sơ và kết luận của đơn vị", async () => {
      const res = await request(app)
        .get(`/api/verifier/campaigns/${campaign._id}/batch-summary`)
        .set(managerTokenA);

      expect([200, 201]).toContain(res.status);
      expect(res.body.success).toBe(true);
      const counts = res.body.data.counts;
      expect(counts.currentActiveAssigned).toBeGreaterThanOrEqual(3);
      expect(counts.statusCounts.MANAGER_APPROVED).toBeGreaterThanOrEqual(3);
      expect(res.body.data.canFinalize).toBe(true);
    });

    test("C2: Preview danh sách bàn giao kiểm tra số lượng và cảnh báo lỗi nếu có", async () => {
      const res = await request(app)
        .post(`/api/verifier/campaigns/${campaign._id}/batches/preview`)
        .set(managerTokenA);

      expect([200, 201]).toContain(res.status);
      expect(res.body.success).toBe(true);
      expect(res.body.data.items).toBeInstanceOf(Array);
      expect(res.body.data.items.length).toBeGreaterThanOrEqual(3);
      expect(res.body.data.canFinalize).toBe(true);
    });

    test("C3: MANAGER chốt danh sách bàn giao thành công -> VerificationBatch LOCKED", async () => {
      const idempotencyKey = "idemp-batch-ak-001";
      const res = await request(app)
        .post(`/api/verifier/campaigns/${campaign._id}/batches`)
        .set(managerTokenA)
        .send({
          submissionNote: "Chốt đợt bàn giao kết quả đợt 1 Phường An Khánh",
          idempotencyKey,
        });

      expect(res.status).toBe(201);
      expect(res.body.success).toBe(true);
      const batch = res.body.data;
      expect(batch.status).toBe("LOCKED");
      expect(batch.batchCode).toMatch(/^VB-ORG-AK/);
      expect(batch.totalIncludedCount).toBeGreaterThanOrEqual(3);
      expect(batch.lockedAt).toBeDefined();

      // Check batch items created
      const items = await VerificationBatchItem.find({ batchId: batch._id });
      expect(items.length).toBe(batch.totalIncludedCount);

      // Check reports handoverStatus
      const rep = await VerificationReport.findById(report1._id);
      expect(rep.handoverStatus).toBe("LOCKED_IN_BATCH");
      expect(String(rep.currentBatchId)).toBe(String(batch._id));
    });

    test("C4: Gửi lại cùng idempotencyKey trả về batch hiện có mà không tạo batch trùng", async () => {
      const idempotencyKey = "idemp-batch-ak-001";
      const res = await request(app)
        .post(`/api/verifier/campaigns/${campaign._id}/batches`)
        .set(managerTokenA)
        .send({
          submissionNote: "Chốt lại với key cũ",
          idempotencyKey,
        });

      expect([200, 201]).toContain(res.status);
      expect(res.body.data.status).toBe("LOCKED");
      expect(res.body.data.batchCode).toMatch(/^VB-ORG-AK/);
    });
  });

  // ======================== NHÓM D: BÀN GIAO ADMIN ========================
  describe("NHÓM D — GỬI KẾT QUẢ CHÍNH THỨC VỀ ADMIN EDUNITY", () => {
    let createdBatchA;

    beforeAll(async () => {
      createdBatchA = await VerificationBatch.findOne({
        campaignId: campaign._id,
        organizationId: orgA._id,
        status: "LOCKED",
      });
    });

    test("D1: STAFF không được phép gửi danh sách về Admin (403 Forbidden)", async () => {
      const res = await request(app)
        .post(`/api/verifier/batches/${createdBatchA._id}/submit`)
        .set(staffTokenA1)
        .send({ isConfirmed: true });

      expect(res.status).toBe(403);
    });

    test("D2: Chặn gửi nếu MANAGER chưa xác nhận trách nhiệm đối với kết quả bàn giao", async () => {
      const res = await request(app)
        .post(`/api/verifier/batches/${createdBatchA._id}/submit`)
        .set(managerTokenA)
        .send({ isConfirmed: false });

      expect(res.status).toBe(400);
    });

    test("D3: MANAGER gửi chính thức về Admin -> Batch chuyển sang SUBMITTED_TO_ADMIN", async () => {
      const res = await request(app)
        .post(`/api/verifier/batches/${createdBatchA._id}/submit`)
        .set(managerTokenA)
        .send({
          isConfirmed: true,
          submissionNote: "Đơn vị chính thức bàn giao kết quả cho Admin Edunity",
        });

      expect([200, 201]).toContain(res.status);
      expect(res.body.success).toBe(true);

      const batchInDb = await VerificationBatch.findById(createdBatchA._id);
      expect(batchInDb.status).toBe("SUBMITTED_TO_ADMIN");
      expect(batchInDb.submittedAt).toBeDefined();

      // Check reports handoverStatus
      const rep = await VerificationReport.findById(report1._id);
      expect(rep.handoverStatus).toBe("SUBMITTED_TO_ADMIN");

      // Verify notification for Admin
      const notif = await Notification.findOne({
        userId: adminUser._id,
        type: "VERIFICATION_BATCH_SUBMITTED_TO_ADMIN",
      });
      expect(notif).toBeDefined();
    });

    test("D4: Chặn gửi lại danh sách đã nộp (status không còn là LOCKED)", async () => {
      const res = await request(app)
        .post(`/api/verifier/batches/${createdBatchA._id}/submit`)
        .set(managerTokenA)
        .send({ isConfirmed: true });

      expect(res.status).toBe(400);
    });
  });

  // ======================== NHÓM E: ADMIN REVIEW & TIẾP NHẬN ========================
  describe("NHÓM E — ADMIN KIỂM TRA, CHẤP NHẬN & TRẢ HỒ SƠ", () => {
    let submittedBatch;
    let batchItem1, batchItem2, batchItem3;

    beforeAll(async () => {
      submittedBatch = await VerificationBatch.findOne({
        campaignId: campaign._id,
        organizationId: orgA._id,
        status: "SUBMITTED_TO_ADMIN",
      });

      batchItem1 = await VerificationBatchItem.findOne({ batchId: submittedBatch._id, reportId: report1._id });
      batchItem2 = await VerificationBatchItem.findOne({ batchId: submittedBatch._id, reportId: report2._id });
      batchItem3 = await VerificationBatchItem.findOne({ batchId: submittedBatch._id, reportId: report3._id });
    });

    test("E1: Admin xem toàn cảnh kết quả xác minh toàn chiến dịch và danh sách các đợt bàn giao", async () => {
      const res = await request(app)
        .get(`/api/admin/campaigns/${campaign._id}/verification-results`)
        .set(adminToken);

      expect([200, 201]).toContain(res.status);
      expect(res.body.success).toBe(true);
      expect(res.body.data.stats).toBeDefined();
      expect(res.body.data.stats.unitsSubmitted).toBeGreaterThanOrEqual(1);
      expect(res.body.data.items).toBeInstanceOf(Array);
    });

    test("E2: Admin chấp nhận hồ sơ 1 -> ADMIN_ACCEPTED, eligibilityForRanking = true", async () => {
      const res = await request(app)
        .post(`/api/admin/verification-batch-items/${batchItem1._id}/accept`)
        .set(adminToken);

      expect([200, 201]).toContain(res.status);
      expect(res.body.success).toBe(true);
      expect(res.body.data.handoverStatus).toBe("ADMIN_ACCEPTED");
      expect(res.body.data.eligibilityForRanking).toBe(true);

      const rep = await VerificationReport.findById(report1._id);
      expect(rep.handoverStatus).toBe("ADMIN_ACCEPTED");
      expect(rep.eligibilityForRanking).toBe(true);
      expect(rep.adminAcceptedAt).toBeDefined();
      expect(String(rep.adminAcceptedBy)).toBe(String(adminUser._id));

      // ScholarshipApplication status transitions to DOSSIER_VERIFIED (NOT APPROVED!)
      const appDoc = await ScholarshipApplication.findById(app1._id);
      expect(appDoc.status).toBe("DOSSIER_VERIFIED");
      expect(appDoc.dossierVerification.status).toBe("VERIFIED");
    });

    test("E3: Admin trả lại hồ sơ 3 về đơn vị vì cần làm rõ lý do -> ADMIN_REVISION_REQUIRED", async () => {
      const res = await request(app)
        .post(`/api/admin/verification-batch-items/${batchItem3._id}/request-revision`)
        .set(adminToken)
        .send({
          reason: "Yêu cầu đơn vị xác minh thêm qua Hội khuyến học xã trước khi kết luận UNABLE_TO_VERIFY",
        });

      expect([200, 201]).toContain(res.status);
      expect(res.body.success).toBe(true);
      expect(res.body.data.handoverStatus).toBe("ADMIN_REVISION_REQUIRED");
      expect(res.body.data.verificationStatus).toBe("REVISION_REQUIRED");

      const rep = await VerificationReport.findById(report3._id);
      expect(rep.handoverStatus).toBe("ADMIN_REVISION_REQUIRED");
      expect(rep.eligibilityForRanking).toBe(false);
      expect(rep.adminRevisionReason).toContain("Hội khuyến học xã");

      // Batch status reflects partial acceptance / revision required
      const updatedBatch = await VerificationBatch.findById(submittedBatch._id);
      expect(updatedBatch.status).toBe("PARTIALLY_ACCEPTED");
    });

    test("E4: Admin chấp nhận hồ sơ 2 (0 điểm ELIGIBLE) -> ADMIN_ACCEPTED", async () => {
      const res = await request(app)
        .post(`/api/admin/verification-batch-items/${batchItem2._id}/accept`)
        .set(adminToken);

      expect([200, 201]).toContain(res.status);
      expect(res.body.data.handoverStatus).toBe("ADMIN_ACCEPTED");
      expect(res.body.data.eligibilityForRanking).toBe(true);
    });

    test("E5: Mở lại có kiểm soát một kết quả đã ADMIN_ACCEPTED", async () => {
      const res = await request(app)
        .post(`/api/admin/verification-results/${report2._id}/reopen`)
        .set(adminToken)
        .send({
          reason: "Phát hiện học sinh đã chuyển trường sang địa bàn khác, cần thẩm định lại",
        });

      expect([200, 201]).toContain(res.status);
      expect(res.body.success).toBe(true);
      expect(res.body.data.eligibilityForRanking).toBe(false);

      const rep = await VerificationReport.findById(report2._id);
      expect(rep.eligibilityForRanking).toBe(false);
      expect(rep.handoverStatus).toBe("ADMIN_REVISION_REQUIRED");
    });
  });

  // ======================== NHÓM F: CHUẨN BỊ CONTRACT PROMPT 05 & TÀI CHÍNH ========================
  describe("NHÓM F — CONTRACT DỮ LIỆU ĐẦU VÀO PROMPT 05 & TOÀN VẸN TÀI CHÍNH", () => {
    test("F1: API verification-readiness cung cấp đầy đủ hợp đồng dữ liệu cho Prompt 05", async () => {
      const res = await request(app)
        .get(`/api/admin/campaigns/${campaign._id}/verification-readiness`)
        .set(adminToken);

      expect([200, 201]).toContain(res.status);
      expect(res.body.success).toBe(true);
      expect(res.body.data.checklist).toBeInstanceOf(Array);
      expect(res.body.data.candidatesForRanking).toBeInstanceOf(Array);

      // Verify contract fields
      if (res.body.data.candidatesForRanking.length > 0) {
        const candidate = res.body.data.candidatesForRanking[0];
        expect(candidate.campaignId).toBeDefined();
        expect(candidate.applicationId).toBeDefined();
        expect(candidate.studentId).toBeDefined();
        expect(candidate.organizationId).toBeDefined();
        expect(candidate.acceptedConclusion).toBe("ELIGIBLE");
        expect(candidate.acceptedPriorityScore).toBeDefined();
        expect(candidate.criteriaVersion).toBeDefined();
        expect(candidate.eligibilityForRanking).toBe(true);
      }
    });

    test("F2: Toàn bộ quá trình Prompt 04 KHÔNG thay đổi số liệu tài chính hay số dư học sinh", async () => {
      const camp = await ScholarshipCampaign.findById(campaign._id);
      expect(Number(camp.fundedAmount)).toBe(50000000);
      expect(Number(camp.allocatedAmount)).toBe(0);
      expect(Number(camp.usedAmount)).toBe(0);
      expect(Number(camp.refundedAmount)).toBe(0);

      const scholarships = await Scholarship.countDocuments({ campaignId: campaign._id });
      expect(scholarships).toBe(0);
    });
  });

  // ======================== NHÓM G: FIX 16 — LUỒNG ADMIN ORGANIZATION_BASED & CHẶN HỒ SƠ GIẤY ========================
  describe("NHÓM G — FIX 16: ADMIN ORGANIZATION_BASED REVIEW & PAPER REMOVAL GUARDS", () => {
    test("G1: Chặn tiếp nhận hồ sơ giấy và chặn yêu cầu học sinh nộp lại khi đã bàn giao ORGANIZATION_BASED", async () => {
      // Student 3 report3 was already handed over then returned for revision by Admin in E3
      const paperRes = await request(app)
        .post("/api/admin/paper-dossiers")
        .set(adminToken)
        .send({
          applicationId: app3._id.toString(),
          postalInfo: {
            deliveryMethod: "POSTAL_MAIL",
            carrierName: "VNPost",
            trackingNumber: "VN99887766",
            senderName: "Nguyen Van C",
          },
        });
      expect(paperRes.status).toBe(409);
      expect(paperRes.body.error).toBe("PAPER_DOSSIER_NOT_ALLOWED_FOR_ORG_WORKFLOW");

      const reqInfoRes = await request(app)
        .post(`/api/admin/scholarship-applications/${app3._id}/request-information`)
        .set(adminToken)
        .send({ reviewNote: "Yeu cau hoc sinh nop lai" });
      expect(reqInfoRes.status).toBe(409);
      expect(reqInfoRes.body.error).toBe("USE_PARTNER_REVISION_WORKFLOW");
    });

    test("G2: adminGetApplication & adminListApplications trả batchItemId, PENDING_ADMIN_REVIEW & pendingAdminReview", async () => {
      // Re-submit report2 back to Admin so we inspect SUBMITTED_TO_ADMIN item via Admin APIs
      await VerificationReport.updateOne(
        { _id: report2._id },
        {
          $set: {
            verificationSessions: [
              {
                sessionCode: "SS-REV-002",
                sessionDate: new Date(),
                method: "LOCAL_AUTHORITY_VISIT",
                participants: ["Trần Văn Cha"],
                findings: "Xac minh bo sung theo yeu cau Admin",
                createdByMembershipId: memberStaffA1._id,
              },
            ],
          },
        }
      );
      await dossierVerificationService.updateConclusion(staffUserA1._id, assign2._id, {
        proposedConclusion: "ELIGIBLE",
        conclusionReason: "Cap nhat lai ket luan theo yeu cau Admin",
      });
      await dossierVerificationService.submitForReview(staffUserA1._id, assign2._id);
      await verificationReviewService.approveReport(managerUserA._id, report2._id, {
        reviewNote: "Da ra soat lai va duyet",
      });
      const handover = await verificationBatchService.createAndSubmitSingleReportBatch(
        managerUserA._id,
        report2._id,
        { submissionNote: "Gui lai phien ban moi" }
      );

      const listRes = await request(app)
        .get(`/api/admin/scholarship-applications?campaignId=${campaign._id}&status=PENDING_ADMIN_REVIEW`)
        .set(adminToken);
      expect(listRes.status).toBe(200);
      expect(listRes.body.data.counts.pendingAdminReview).toBeGreaterThanOrEqual(1);
      expect(listRes.body.data.items.some((it) => String(it._id) === String(app2._id))).toBe(true);

      const detailRes = await request(app)
        .get(`/api/admin/scholarship-applications/${app2._id}`)
        .set(adminToken);
      expect(detailRes.status).toBe(200);
      expect(detailRes.body.data.verificationReport.batchItemId).toBe(handover.batchItemId);
      expect(detailRes.body.data.verificationReport.handoverStatus).toBe("SUBMITTED_TO_ADMIN");
    });

    test("G3: Chặn chấp nhận kết quả áp dụng phiên bản tiêu chí cũ khi chiến dịch đã nâng cấp policyVersion", async () => {
      const freshReport2 = await VerificationReport.findById(report2._id);
      const freshItem = await VerificationBatchItem.findOne({
        reportId: report2._id,
        isDeleted: false,
      }).sort({ createdAt: -1 });

      // Simulate campaign upgraded priorityPolicyVersion while item stayed on older version
      const prevVersion = campaign.priorityPolicyVersion || 0;
      await ScholarshipCampaign.updateOne(
        { _id: campaign._id },
        { $set: { priorityPolicyVersion: Math.max(2, (freshReport2.approvedCriteriaVersion || 0) + 1) } }
      );

      const blockedRes = await request(app)
        .post(`/api/admin/verification-batch-items/${freshItem._id}/accept`)
        .set(adminToken);
      expect(blockedRes.status).toBe(400);
      expect(blockedRes.body.message).toMatch(/bộ tiêu chí cũ/i);

      // Restore campaign version and accept cleanly -> app2 becomes DOSSIER_VERIFIED again
      await ScholarshipCampaign.updateOne(
        { _id: campaign._id },
        { $set: { priorityPolicyVersion: prevVersion } }
      );
      const okRes = await request(app)
        .post(`/api/admin/verification-batch-items/${freshItem._id}/accept`)
        .set(adminToken);
      expect(okRes.status).toBe(200);
      expect(okRes.body.data.handoverStatus).toBe("ADMIN_ACCEPTED");
      const acceptedApp2 = await ScholarshipApplication.findById(app2._id);
      expect(acceptedApp2.status).toBe("DOSSIER_VERIFIED");
    });
  });
});
