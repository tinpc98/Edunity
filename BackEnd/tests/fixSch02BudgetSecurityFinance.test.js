const fs = require("fs");
const os = require("os");
const path = require("path");
process.env.STORAGE_DIR = fs.mkdtempSync(path.join(os.tmpdir(), "edunity-fixsch02-"));

const request = require("supertest");
const app = require("../src/app");
const { connectDB, disconnectDB, clearDB, syncIndexes } = require("./helpers/db");
const {
  User,
  Category,
  Subject,
  Course,
  Class,
  Enrollment,
  Payment,
  Transaction,
  TeacherEarning,
  BankTransferEvent,
  PaymentReconciliation,
  RefundCase,
  SponsorContribution,
  ScholarshipCampaign,
  Scholarship,
  ScholarshipUsage,
  ScholarshipApplication,
  VerificationOrganization,
  VerificationOrganizationMember,
  VerificationBatch,
  VerificationAssignment,
  VerificationReport,
} = require("../src/models");
const { hashPassword } = require("../src/utils/password");
const { signAccessToken } = require("../src/utils/jwt");
const { toNum, toDec } = require("../src/utils/money");
const financeService = require("../src/services/financeService");
const refundService = require("../src/services/refundService");
const reservationService = require("../src/services/reservationService");
const refundSourceAccount = require("../src/services/refundSourceAccount");
const refundPortalService = require("../src/services/refundPortalService");
const { dispatchBankTransferEvent } = require("../src/services/financialDispatchService");

const PDF_BYTES = Buffer.from("%PDF-1.4\n1 0 obj\n<<>>\nendobj\ntrailer\n<<>>\n%%EOF\n");
const DAY = 24 * 60 * 60 * 1000;
const as = (user) => ({ Authorization: `Bearer ${signAccessToken(user)}` });

const buildNominee = (overrides = {}) => ({
  fullName: "Nguyễn Văn Học Trò",
  dob: "2010-04-15",
  cccd: "079210000101",
  schoolName: "THPT Chu Văn An",
  gradeLevel: "10",
  className: "10A1",
  guardianName: "Nguyễn Văn Phụ Huynh",
  guardianPhone: "0901234567",
  guardianRelationship: "FATHER",
  hardshipCategories: "POOR_HOUSEHOLD",
  statement: "Hoàn cảnh khó khăn vươn lên học tốt",
  ...overrides,
});

describe("FIX-SCH-02 — Budget, Post-Funding Quotas, Account Security, PayOS Reconciliation & Scholarship Balances", () => {
  let pwd;
  let admin, admin2;
  let orgA, orgB;
  let managerA, managerB, retiredStaffA;
  let activeStudent, otherStudent, teacher;
  let scopedCourse, outsideCourse, scopedClass, outsideClass;

  beforeAll(async () => {
    await connectDB();
    await syncIndexes();
    await clearDB();
    pwd = await hashPassword("StrongPass@123");

    admin = await User.create({ email: "admin1.fix02@test.local", role: "ADMIN", status: "ACTIVE", passwordHash: pwd });
    admin2 = await User.create({ email: "admin2.fix02@test.local", role: "ADMIN", status: "ACTIVE", passwordHash: pwd });
    managerA = await User.create({ email: "mgr.a.fix02@test.local", role: "VERIFIER", status: "ACTIVE", passwordHash: pwd, verifierProfile: { fullName: "Quản lý A" } });
    managerB = await User.create({ email: "mgr.b.fix02@test.local", role: "VERIFIER", status: "ACTIVE", passwordHash: pwd, verifierProfile: { fullName: "Quản lý B" } });
    retiredStaffA = await User.create({ email: "staff.a.fix02@test.local", role: "VERIFIER", status: "ACTIVE", passwordHash: pwd, verifierProfile: { fullName: "Chuyên viên Cũ" } });

    activeStudent = await User.create({
      email: "student.active.fix02@test.local",
      role: "STUDENT",
      status: "ACTIVE",
      passwordHash: pwd,
      studentProfile: { fullName: "Lê Minh Chính Chủ", dateOfBirth: new Date("2010-08-20") },
    });
    otherStudent = await User.create({
      email: "student.other.fix02@test.local",
      role: "STUDENT",
      status: "ACTIVE",
      passwordHash: pwd,
      studentProfile: { fullName: "Phạm Thị Học Viên", dateOfBirth: new Date("2009-03-10") },
    });
    teacher = await User.create({
      email: "teacher.fix02@test.local",
      role: "TEACHER",
      status: "ACTIVE",
      passwordHash: pwd,
      teacherProfile: { fullName: "Thầy Giáo Toán", verificationStatus: "VERIFIED" },
    });

    orgA = await VerificationOrganization.create({
      code: "ORG-F02-A",
      name: "Trường THPT Fix02 A",
      type: "SCHOOL",
      status: "ACTIVE",
      representative: { fullName: "Hiệu trưởng A", phone: "0901000001" },
    });
    orgB = await VerificationOrganization.create({
      code: "ORG-F02-B",
      name: "Trường THPT Fix02 B",
      type: "SCHOOL",
      status: "ACTIVE",
      representative: { fullName: "Hiệu trưởng B", phone: "0901000002" },
    });

    await VerificationOrganizationMember.create({ organizationId: orgA._id, userId: managerA._id, memberRole: "MANAGER", status: "ACTIVE" });
    await VerificationOrganizationMember.create({ organizationId: orgA._id, userId: retiredStaffA._id, memberRole: "STAFF", status: "ACTIVE" });
    await VerificationOrganizationMember.create({ organizationId: orgB._id, userId: managerB._id, memberRole: "MANAGER", status: "ACTIVE" });

    const cat = await Category.create({ name: "Toán THPT", slug: "toan-thpt-f02", createdBy: admin._id });
    const subj = await Subject.create({ name: "Toán 10", slug: "toan-10-f02", categoryId: cat._id, categoryName: cat.name, createdBy: admin._id });
    scopedCourse = await Course.create({
      title: "Toán 10 Trọng Tâm",
      slug: "toan-10-trong-tam-f02",
      categoryId: cat._id,
      categoryName: cat.name,
      subjectId: subj._id,
      subjectName: subj.name,
      level: "BEGINNER",
      createdBy: admin._id,
    });
    outsideCourse = await Course.create({
      title: "Tiếng Anh Giao Tiếp",
      slug: "tieng-anh-f02",
      categoryId: cat._id,
      categoryName: cat.name,
      subjectId: subj._id,
      subjectName: subj.name,
      level: "BEGINNER",
      createdBy: admin._id,
    });
    scopedClass = await Class.create({
      className: "Lớp Toán 10A",
      courseId: scopedCourse._id,
      courseTitle: scopedCourse.title,
      subjectId: subj._id,
      categoryId: cat._id,
      teacherId: teacher._id,
      teacherName: "Thầy Giáo Toán",
      classType: "PAID",
      price: toDec(1000000),
      capacity: 15,
      minimumEnrollment: 5,
      enrolledCount: 0,
      status: "OPEN",
      startDate: new Date(Date.now() + 10 * DAY),
      endDate: new Date(Date.now() + 40 * DAY),
    });
    outsideClass = await Class.create({
      className: "Lớp Tiếng Anh Ngoài Phạm Vi",
      courseId: outsideCourse._id,
      courseTitle: outsideCourse.title,
      subjectId: subj._id,
      categoryId: cat._id,
      teacherId: teacher._id,
      teacherName: "Thầy Giáo Toán",
      classType: "PAID",
      price: toDec(1000000),
      capacity: 15,
      minimumEnrollment: 5,
      enrolledCount: 0,
      status: "OPEN",
      startDate: new Date(Date.now() + 10 * DAY),
      endDate: new Date(Date.now() + 40 * DAY),
    });
  });

  afterAll(async () => {
    await clearDB();
    await disconnectDB();
    fs.rmSync(process.env.STORAGE_DIR, { recursive: true, force: true });
  });

  describe("Group A — Campaign Budget, Post-Funding Quotas & Concurrency", () => {
    let camp23M;

    test("A1: Blocks quota allocation while campaign is DRAFT or still in funding phase", async () => {
      const openCamp = await ScholarshipCampaign.create({
        title: "Chiến dịch Đang Gây Quỹ",
        createdBy: admin._id,
        verificationWorkflow: "ORGANIZATION_BASED",
        status: "OPEN_FOR_FUNDING",
        targetBudget: toDec(30000000),
        fundedAmount: toDec(30000000),
        expectedSlots: 20,
        awardAmountPerStudent: toDec(1500000),
        fundingStart: new Date(Date.now() - 5 * DAY),
        fundingEnd: new Date(Date.now() + 10 * DAY),
        fundingClosed: false,
      });

      const res = await request(app)
        .put(`/api/admin/campaigns/${openCamp._id}/nomination-quotas`)
        .set(as(admin))
        .send({ quotas: [{ organizationId: orgA._id, quota: 5 }] });
      expect(res.status).toBe(409);
      expect(res.body.code).toBe("FUNDING_NOT_ENDED");
    });

    test("A2: 23M actual net fund at 1.5M/slot allows max 15 slots (500k remainder), blocks 16 slots, blocks 0-fund allocation, and caps over-funded campaign at expectedSlots", async () => {
      camp23M = await ScholarshipCampaign.create({
        title: "Chiến dịch 23 Triệu Thực Nhận",
        createdBy: admin._id,
        verificationWorkflow: "ORGANIZATION_BASED",
        status: "OPEN_FOR_FUNDING",
        targetBudget: toDec(30000000),
        fundedAmount: toDec(23000000),
        expectedSlots: 20,
        awardAmountPerStudent: toDec(1500000),
        fundingStart: new Date(Date.now() - 20 * DAY),
        fundingEnd: new Date(Date.now() - 1 * DAY),
        fundingClosed: true,
        applicationStart: new Date(Date.now() - 1 * DAY),
        applicationEnd: new Date(Date.now() + 20 * DAY),
      });

      // Block 16 slots
      const overRes = await request(app)
        .put(`/api/admin/campaigns/${camp23M._id}/nomination-quotas`)
        .set(as(admin))
        .send({ quotas: [{ organizationId: orgA._id, quota: 10 }, { organizationId: orgB._id, quota: 6 }] });
      expect(overRes.status).toBe(400);
      expect(overRes.body.code).toBe("QUOTA_EXCEEDS_AVAILABLE_SLOTS");

      // Allow 15 slots
      const okRes = await request(app)
        .put(`/api/admin/campaigns/${camp23M._id}/nomination-quotas`)
        .set(as(admin))
        .send({ quotas: [{ organizationId: orgA._id, quota: 10 }, { organizationId: orgB._id, quota: 5 }] });
      expect(okRes.status).toBe(200);
      expect(okRes.body.data.officialSlots).toBe(15);
      expect(okRes.body.data.unallocatedRemainder).toBe(500000);

      // Zero-fund campaign blocked
      const zeroCamp = await ScholarshipCampaign.create({
        title: "Chiến dịch 0 Đồng",
        createdBy: admin._id,
        verificationWorkflow: "ORGANIZATION_BASED",
        status: "CLOSED",
        targetBudget: toDec(15000000),
        fundedAmount: toDec(0),
        expectedSlots: 10,
        awardAmountPerStudent: toDec(1500000),
        fundingStart: new Date(Date.now() - 10 * DAY),
        fundingEnd: new Date(Date.now() - 1 * DAY),
        fundingClosed: true,
      });
      const zeroRes = await request(app)
        .put(`/api/admin/campaigns/${zeroCamp._id}/nomination-quotas`)
        .set(as(admin))
        .send({ quotas: [{ organizationId: orgA._id, quota: 1 }] });
      expect(zeroRes.status).toBe(409);
      expect(zeroRes.body.code).toBe("INSUFFICIENT_CAMPAIGN_BUDGET");

      // Over-funded campaign without allowSlotExpansion stays capped at expectedSlots = 10
      const overFundedCamp = await ScholarshipCampaign.create({
        title: "Chiến dịch Vượt Mục Tiêu",
        createdBy: admin._id,
        verificationWorkflow: "ORGANIZATION_BASED",
        status: "OPEN_FOR_FUNDING",
        targetBudget: toDec(15000000),
        fundedAmount: toDec(25000000),
        expectedSlots: 10,
        allowSlotExpansion: false,
        awardAmountPerStudent: toDec(1500000),
        fundingStart: new Date(Date.now() - 10 * DAY),
        fundingEnd: new Date(Date.now() - 1 * DAY),
        fundingClosed: true,
      });
      const exceedCapRes = await request(app)
        .put(`/api/admin/campaigns/${overFundedCamp._id}/nomination-quotas`)
        .set(as(admin))
        .send({ quotas: [{ organizationId: orgA._id, quota: 11 }] });
      expect(exceedCapRes.status).toBe(400);
      expect(exceedCapRes.body.code).toBe("QUOTA_EXCEEDS_AVAILABLE_SLOTS");
    });

    test("A3: Concurrent Admin quota updates with expectedVersion detect conflict and never exceed official slots", async () => {
      const fresh = await ScholarshipCampaign.findById(camp23M._id).lean();
      const [r1, r2] = await Promise.all([
        request(app)
          .put(`/api/admin/campaigns/${camp23M._id}/nomination-quotas`)
          .set(as(admin))
          .send({ expectedVersion: fresh.__v, quotas: [{ organizationId: orgA._id, quota: 2 }, { organizationId: orgB._id, quota: 2 }] }),
        request(app)
          .put(`/api/admin/campaigns/${camp23M._id}/nomination-quotas`)
          .set(as(admin2))
          .send({ expectedVersion: fresh.__v, quotas: [{ organizationId: orgA._id, quota: 9 }, { organizationId: orgB._id, quota: 6 }] }),
      ]);
      const statuses = [r1.status, r2.status].sort();
      expect(statuses).toEqual([200, 409]);

      const after = await ScholarshipCampaign.findById(camp23M._id).lean();
      const totalQuota = after.nominationQuotas.reduce((s, q) => s + q.quota, 0);
      expect(totalQuota).toBeLessThanOrEqual(15);
    });

    test("A4: Real concurrency on MongoMemoryReplSet — 1 remaining slot with 2 simultaneous nominee requests accepts ONLY 1; CSV overflow & duplicate requests handled safely", async () => {
      // Set orgA quota to 1, orgB quota to 2
      const setRes = await request(app)
        .put(`/api/admin/campaigns/${camp23M._id}/nomination-quotas`)
        .set(as(admin))
        .send({ quotas: [{ organizationId: orgA._id, quota: 1 }, { organizationId: orgB._id, quota: 2 }] });
      expect(setRes.status).toBe(200);

      // Fire 2 concurrent requests against orgA's single remaining slot
      const [n1, n2] = await Promise.all([
        request(app)
          .post(`/api/verifier/nominations/campaigns/${camp23M._id}/nominees`)
          .set(as(managerA))
          .send({ nominees: [buildNominee({ fullName: "HS Đồng Thời 1", cccd: "079210000201" })] }),
        request(app)
          .post(`/api/verifier/nominations/campaigns/${camp23M._id}/nominees`)
          .set(as(managerA))
          .send({ nominees: [buildNominee({ fullName: "HS Đồng Thời 2", cccd: "079210000202" })] }),
      ]);

      const totalCreated = (n1.body.data?.created?.length || 0) + (n2.body.data?.created?.length || 0);
      expect(totalCreated).toBe(1);

      const countInDb = await ScholarshipApplication.countDocuments({
        campaignId: camp23M._id,
        "nomination.organizationId": orgA._id,
      });
      expect(countInDb).toBe(1);

      // Cannot lower orgA quota below 1 already nominated
      const lowerRes = await request(app)
        .put(`/api/admin/campaigns/${camp23M._id}/nomination-quotas`)
        .set(as(admin))
        .send({ quotas: [{ organizationId: orgA._id, quota: 0 }, { organizationId: orgB._id, quota: 2 }] });
      expect(lowerRes.status).toBe(400);

      // Multi-row CSV into orgB (quota 2) with 3 rows + duplicate CCCD
      const csvBatchRes = await request(app)
        .post(`/api/verifier/nominations/campaigns/${camp23M._id}/nominees`)
        .set(as(managerB))
        .send({
          nominees: [
            buildNominee({ fullName: "CSV HS 1", cccd: "079210000301" }),
            buildNominee({ fullName: "CSV HS Trùng", cccd: "079210000301" }),
            buildNominee({ fullName: "CSV HS 2", cccd: "079210000302" }),
            buildNominee({ fullName: "CSV HS Vượt Hạn Mức", cccd: "079210000303" }),
          ],
        });
      expect(csvBatchRes.status).toBe(201);
      expect(csvBatchRes.body.data.created).toHaveLength(2);
      expect(csvBatchRes.body.data.errors.map((e) => e.code)).toEqual([
        "DUPLICATE_NOMINEE",
        "NOMINATION_QUOTA_EXCEEDED",
      ]);
    });
  });

  describe("Group B — Student Account Security, Ownership Confirmation & Single-Use Activation", () => {
    let secCamp;

    beforeAll(async () => {
      secCamp = await ScholarshipCampaign.create({
        title: "Chiến dịch Bảo Mật Tài Khoản",
        createdBy: admin._id,
        verificationWorkflow: "ORGANIZATION_BASED",
        status: "OPEN_FOR_FUNDING",
        targetBudget: toDec(15000000),
        fundedAmount: toDec(15000000),
        expectedSlots: 10,
        awardAmountPerStudent: toDec(1500000),
        fundingStart: new Date(Date.now() - 20 * DAY),
        fundingEnd: new Date(Date.now() - 1 * DAY),
        fundingClosed: true,
        applicationStart: new Date(Date.now() - 1 * DAY),
        applicationEnd: new Date(Date.now() + 20 * DAY),
      });
      await request(app)
        .put(`/api/admin/campaigns/${secCamp._id}/nomination-quotas`)
        .set(as(admin))
        .send({ quotas: [{ organizationId: orgA._id, quota: 5 }] });
    });

    test("B1: Matching email does NOT auto-bind without student confirmation; mismatched identity flags NEEDS_ACCOUNT_VERIFICATION; active student session & password remain untouched", async () => {
      const existingTokenHeader = as(activeStudent);
      const beforeUser = await User.findById(activeStudent._id).select("+passwordHash").lean();

      const res = await request(app)
        .post(`/api/verifier/nominations/campaigns/${secCamp._id}/nominees`)
        .set(as(managerA))
        .send({
          nominees: [
            // Case B: Matching name + DOB + email of activeStudent -> PENDING_STUDENT_CONFIRMATION
            buildNominee({
              fullName: "Lê Minh Chính Chủ",
              dob: "2010-08-20",
              cccd: "079210000401",
              email: activeStudent.email,
            }),
            // Case C: Email belongs to otherStudent ("Phạm Thị Học Viên") but school entered wrong person name -> NEEDS_ACCOUNT_VERIFICATION
            buildNominee({
              fullName: "Người Khác Hoàn Toàn",
              dob: "2011-01-01",
              cccd: "079210000402",
              email: otherStudent.email,
            }),
            // Case A: Brand new student without prior account -> NEW_PENDING_ACCOUNT
            buildNominee({
              fullName: "Học Sinh Mới Tinh",
              dob: "2011-02-02",
              cccd: "079210000403",
            }),
          ],
        });

      expect(res.status).toBe(201);
      expect(res.body.data.created).toHaveLength(3);

      const caseBApp = await ScholarshipApplication.findOne({ "applicantInfo.fullName": "Lê Minh Chính Chủ", campaignId: secCamp._id }).lean();
      expect(caseBApp.nomination.accountLinkStatus).toBe("PENDING_STUDENT_CONFIRMATION");
      expect(String(caseBApp.studentId)).not.toBe(String(activeStudent._id)); // Isolated holding ID until student confirms!

      const caseCApp = await ScholarshipApplication.findOne({ "applicantInfo.fullName": "Người Khác Hoàn Toàn", campaignId: secCamp._id }).lean();
      expect(caseCApp.nomination.accountLinkStatus).toBe("NEEDS_ACCOUNT_VERIFICATION");
      expect(String(caseCApp.studentId)).not.toBe(String(otherStudent._id));

      // Manager cannot reset password of activeStudent or Case C student
      const resetAttempt = await request(app)
        .post(`/api/verifier/nominations/nominees/${caseBApp._id}/issue-credentials`)
        .set(as(managerA));
      expect(resetAttempt.status).toBe(409);
      expect(resetAttempt.body.code).toBe("STUDENT_HAS_OWN_ACCOUNT");

      // Active student's passwordHash, tokenVersion, and live session remain 100% intact
      const afterUser = await User.findById(activeStudent._id).select("+passwordHash").lean();
      expect(afterUser.passwordHash).toBeTruthy();
      expect(afterUser.passwordHash).toBe(beforeUser.passwordHash);
      expect(afterUser.tokenVersion).toBe(beforeUser.tokenVersion);
      const meCheck = await request(app).get("/api/auth/me").set(existingTokenHeader);
      expect(meCheck.status).toBe(200);

      // Cross-school manager cannot access or modify orgA's nominee
      const crossPatch = await request(app)
        .patch(`/api/verifier/nominations/nominees/${caseBApp._id}`)
        .set(as(managerB))
        .send(buildNominee({ fullName: "Hack Trường Khác" }));
      expect(crossPatch.status).toBe(404);

      const changedIdentity = await request(app)
        .patch(`/api/verifier/nominations/nominees/${caseBApp._id}`)
        .set(as(managerA))
        .send(buildNominee({ fullName: "Học Sinh Khác", dob: "2010-08-20", email: activeStudent.email }));
      expect(changedIdentity.body.code).toBe("NOMINEE_IDENTITY_LOCKED");
      const pending = await request(app).get("/api/me/scholarship-nominations/pending-links").set(as(activeStudent));
      expect(pending.body.data.map((item) => item.id)).toContain(String(caseBApp._id));
      const stranger = await request(app).get("/api/me/scholarship-nominations/pending-links").set(as(otherStudent));
      expect(stranger.body.data).toEqual([]);
    });

    test("B2: Nominee activation remains single-use and V3 award candidates stay blocked for school campaigns", async () => {
      const upload = await request(app)
        .post("/api/uploads/private")
        .set(as(managerA))
        .field("purpose", "VERIFICATION_DOCUMENT")
        .attach("file", PDF_BYTES, { filename: "cong-van-b2.pdf", contentType: "application/pdf" });
      expect(upload.status).toBe(201);

      const sub = await request(app)
        .post(`/api/verifier/nominations/campaigns/${secCamp._id}/submit`)
        .set(as(managerA))
        .send({ isConfirmed: true, confirmationDocument: { storageKey: upload.body.data.storageKey, originalFileName: "cong-van-b2.pdf" } });
      expect(sub.status).toBe(200);

      const accept = await request(app)
        .post(`/api/admin/verification-batches/${sub.body.data.batchId}/bulk-accept`)
        .set(as(admin))
        .send({});
      expect(accept.status).toBe(200);

      // The old campaign-wide V3 selection route is disabled for school nomination campaigns.
      const candRes = await request(app).get(`/api/admin/campaigns/${secCamp._id}/awards/candidates`).set(as(admin));
      expect(candRes.status).toBe(409);
      expect(candRes.body.code).toBe("NOMINATION_AWARD_WORKFLOW_DISABLED");

      // Issue one-time activation token for Case A
      const caseAApp = await ScholarshipApplication.findOne({ "applicantInfo.fullName": "Học Sinh Mới Tinh", campaignId: secCamp._id }).lean();
      const issueRes = await request(app)
        .post(`/api/verifier/nominations/nominees/${caseAApp._id}/issue-credentials`)
        .set(as(managerA));
      expect(issueRes.status).toBe(200);
      expect(issueRes.body.data.temporaryPassword).toBeUndefined();
      const token = issueRes.body.data.activationToken;

      // Immediate resend within 60s is rate-limited
      const spamRes = await request(app)
        .post(`/api/verifier/nominations/nominees/${caseAApp._id}/issue-credentials`)
        .set(as(managerA));
      expect(spamRes.status).toBe(429);

      // Consume token once -> succeeds
      const act1 = await request(app)
        .post("/api/auth/activate-nominated-student")
        .send({ token, password: "MySecretPass@2026" });
      expect(act1.status).toBe(200);

      // Replay same token -> rejected (single-use)
      const act2 = await request(app)
        .post("/api/auth/activate-nominated-student")
        .send({ token, password: "AnotherPass@2026" });
      expect(act2.status).toBe(400);
      expect(act2.body.code).toBe("INVALID_ACTIVATION_TOKEN");

      // Manager can NEVER issue credentials again once student set password
      const postActIssue = await request(app)
        .post(`/api/verifier/nominations/nominees/${caseAApp._id}/issue-credentials`)
        .set(as(managerA));
      expect(postActIssue.status).toBe(409);
      expect(postActIssue.body.code).toBe("STUDENT_PASSWORD_ALREADY_SET");

      const caseBApp = await ScholarshipApplication.findOne({ "nomination.candidateUserId": activeStudent._id, campaignId: secCamp._id });
      const confirmed = await request(app)
        .post(`/api/me/scholarship-nominations/${caseBApp._id}/confirm-link`)
        .set(as(activeStudent));
      expect(confirmed.status).toBe(200);
      const ready = await request(app).get(`/api/admin/campaigns/${secCamp._id}/awards/candidates`).set(as(admin));
      expect(ready.status).toBe(409);
    });

    test("B3: 28 historical applications without a school nomination remain stored and ineligible", async () => {
      const source = await ScholarshipApplication.findOne({
        campaignId: secCamp._id, "nomination.accountLinkStatus": "VERIFIED",
      }).lean();
      const report = await VerificationReport.findOne({ applicationId: source._id }).lean();
      const historical = await ScholarshipApplication.insertMany(Array.from({ length: 28 }, (_, index) => ({
        campaignId: secCamp._id, studentId: new ScholarshipApplication()._id,
        applicationCode: `F02-HISTORY-${index}`, status: "DOSSIER_VERIFIED",
        verificationWorkflow: "ORGANIZATION_BASED", applicantInfo: source.applicantInfo,
      })));
      for (const entry of historical) {
        const assignment = await VerificationAssignment.create({
          campaignId: secCamp._id, applicationId: entry._id, organizationId: orgA._id,
          assignedByUserId: admin._id, status: "ASSIGNED_TO_STAFF", isCurrent: true,
        });
        await VerificationReport.create({ ...report, _id: undefined, applicationId: entry._id, assignmentId: assignment._id });
      }
      const result = await request(app).get(`/api/admin/campaigns/${secCamp._id}/awards/candidates`).set(as(admin));
      expect(result.status).toBe(409);
      expect(await ScholarshipApplication.countDocuments({ applicationCode: /^F02-HISTORY-/ })).toBe(28);
    });
  });

  describe("Group C — PayOS Donation Reconciliation & Guest Donor Refund", () => {
    test("C1: Resolving DONATION reconciliation as RESOLVED_APPROVED updates fundedAmount & officialSlotCount atomically and prevents duplicate crediting", async () => {
      const reconCamp = await ScholarshipCampaign.create({
        title: "Chiến dịch Đối Soát PayOS",
        createdBy: admin._id,
        verificationWorkflow: "ORGANIZATION_BASED",
        status: "OPEN_FOR_FUNDING",
        targetBudget: toDec(15000000),
        fundedAmount: toDec(1500000), // 1 slot initially
        officialSlotCount: 1,
        expectedSlots: 10,
        awardAmountPerStudent: toDec(1500000),
        fundingStart: new Date(Date.now() - 5 * DAY),
        fundingEnd: new Date(Date.now() + 5 * DAY),
      });

      const contrib = await SponsorContribution.create({
        campaignId: reconCamp._id,
        donorName: "Nhà hảo tâm vãng lai",
        amount: toDec(3000000),
        contributionStatus: "PENDING",
        contributionSource: "PUBLIC_GUEST",
        orderCode: 880011,
        paymentReference: "PAYREF-880011",
      });

      const bte = await BankTransferEvent.create({
        provider: "PAYOS",
        channelKey: "DONATION",
        purpose: "DONATION",
        providerReference: "REF-880011",
        providerEventCode: "00",
        eventStatus: "NEEDS_REVIEW",
        fingerprint: "fp-fix02-880011",
        orderCode: 880011,
        amount: toDec(3000000),
        contributionId: contrib._id,
      });

      const recon = await PaymentReconciliation.create({
        eventId: bte._id,
        purpose: "DONATION",
        channelKey: "DONATION",
        orderCode: 880011,
        contributionId: contrib._id,
        campaignId: reconCamp._id,
        reason: "LATE_PAYMENT_REVIEW",
        expectedAmount: toDec(3000000),
        receivedAmount: toDec(3000000),
      });

      // Concurrent duplicate approve calls -> only one succeeds, fundedAmount increases once to 4.5M (3 slots)
      const [res1, res2] = await Promise.allSettled([
        financeService.resolveReconciliation(recon._id.toString(), admin, {
          outcome: "RESOLVED_APPROVED",
          note: "Xác nhận tiền về tài khoản quỹ học bổng",
        }),
        financeService.resolveReconciliation(recon._id.toString(), admin2, {
          outcome: "RESOLVED_APPROVED",
          note: "Bấm duyệt lần 2 đồng thời",
        }),
      ]);

      const fulfilled = [res1, res2].filter((r) => r.status === "fulfilled");
      const rejected = [res1, res2].filter((r) => r.status === "rejected");
      expect(fulfilled).toHaveLength(1);
      expect(rejected).toHaveLength(1);

      const updatedCamp = await ScholarshipCampaign.findById(reconCamp._id).lean();
      expect(toNum(updatedCamp.fundedAmount)).toBe(4500000);
      expect(updatedCamp.officialSlotCount).toBe(3);

      const txCount = await Transaction.countDocuments({
        relatedContributionId: contrib._id,
        transactionType: "SPONSOR_CONTRIBUTION",
      });
      expect(txCount).toBe(1);
    });

    test("C2: Guest donor (sponsorId = null) RESOLVED_REFUNDED creates valid RefundCase without fake User, enforces verified source account, and flags budget conflict without cancelling student scholarships", async () => {
      const guestCamp = await ScholarshipCampaign.create({
        title: "Chiến dịch Hoàn Tiền Khách Vãng Lai",
        createdBy: admin._id,
        verificationWorkflow: "ORGANIZATION_BASED",
        status: "CLOSED",
        targetBudget: toDec(3000000),
        fundedAmount: toDec(3000000),
        allocatedAmount: toDec(3000000), // Already committed to scholarships!
        expectedSlots: 2,
        awardAmountPerStudent: toDec(1500000),
        fundingClosed: true,
      });

      const guestContrib = await SponsorContribution.create({
        campaignId: guestCamp._id,
        sponsorId: null,
        contributorUserId: null,
        donorName: "Khách Vãng Lai Ẩn Danh",
        donorEmail: "guest@donor.local",
        amount: toDec(1500000),
        contributionStatus: "COMPLETED",
        contributionSource: "PUBLIC_GUEST",
        orderCode: 880022,
        paymentReference: "PAYREF-880022",
      });

      // Event 1: No verified counter-account info -> RefundCase must enter WAITING_SOURCE_ACCOUNT
      const bteUnverified = await BankTransferEvent.create({
        provider: "PAYOS",
        channelKey: "DONATION",
        purpose: "DONATION",
        providerReference: "REF-880022",
        providerEventCode: "00",
        eventStatus: "NEEDS_REVIEW",
        fingerprint: "fp-fix02-880022",
        orderCode: 880022,
        amount: toDec(1500000),
      });

      const reconGuest = await PaymentReconciliation.create({
        eventId: bteUnverified._id,
        purpose: "DONATION",
        channelKey: "DONATION",
        orderCode: 880022,
        contributionId: guestContrib._id,
        campaignId: guestCamp._id,
        reason: "NEEDS_REVIEW",
        receivedAmount: toDec(1500000),
      });

      await Transaction.create({
        transactionType: "SPONSOR_CONTRIBUTION", relatedContributionId: guestContrib._id,
        relatedBankEventId: bteUnverified._id, amount: toDec(1500000), status: "COMPLETED",
      });
      await financeService.resolveReconciliation(reconGuest._id.toString(), admin, {
        outcome: "RESOLVED_REFUNDED",
        note: "Khách chuyển nhầm số tiền, lập hồ sơ hoàn",
      });

      const rfCase = await RefundCase.findOne({ relatedReconciliationId: reconGuest._id }).lean();
      expect(rfCase).toBeTruthy();
      expect(rfCase.recipientUserId).toBeNull();
      expect(rfCase.guestDonorInfo.donorName).toBe("Khách Vãng Lai Ẩn Danh");
      expect(rfCase.status).toBe("WAITING_SOURCE_ACCOUNT");
      expect(rfCase.fundingConflictWarning).toBe(true); // Threatens 3M allocatedAmount!

      // refundedAmount is NOT incremented prematurely
      const campAfterCreate = await ScholarshipCampaign.findById(guestCamp._id).lean();
      expect(toNum(campAfterCreate.refundedAmount)).toBe(0);

      // Cannot approve refund without verified source account
      await expect(
        refundService.approveRefundCase(admin._id.toString(), rfCase._id.toString(), {})
      ).rejects.toMatchObject({ statusCode: 409 });

      // Even with verified source account, cannot auto-approve when netEligibleFund - refund < allocatedAmount
      const cipher = refundSourceAccount.encode({
        counterAccountBankId: "970422",
        counterAccountBankName: "MB Bank",
        counterAccountNumber: "012345678999",
        counterAccountName: "NGUYEN VAN KHACH",
      });
      await BankTransferEvent.updateOne({ _id: bteUnverified._id }, { $set: { sourceAccountCipher: cipher } });
      const reconciledSource = await request(app).post(`/api/admin/refunds/${rfCase._id}/source-account`).set(as(admin));
      expect(reconciledSource.status).toBe(200);
      await expect(refundService.approveRefundCase(admin._id, String(rfCase._id)))
        .rejects.toMatchObject({ code: "CANNOT_REFUND_ALLOCATED_SCHOLARSHIP_FUND", statusCode: 409 });

      const bteVerified = await BankTransferEvent.create({
        provider: "PAYOS",
        channelKey: "DONATION",
        purpose: "DONATION",
        providerReference: "REF-880033",
        providerEventCode: "00",
        eventStatus: "NEEDS_REVIEW",
        fingerprint: "fp-fix02-880033",
        orderCode: 880033,
        amount: toDec(1500000),
        sourceAccountCipher: cipher,
      });
      const reconVerified = await PaymentReconciliation.create({
        eventId: bteVerified._id,
        purpose: "DONATION",
        channelKey: "DONATION",
        orderCode: 880033,
        contributionId: guestContrib._id,
        campaignId: guestCamp._id,
        reason: "NEEDS_REVIEW",
        receivedAmount: toDec(1500000),
      });
      await financeService.resolveReconciliation(reconVerified._id.toString(), admin, {
        outcome: "RESOLVED_REFUNDED",
        note: "Hoàn tiền có tài khoản nguồn xác thực",
      });
      const rfVerified = await RefundCase.findOne({ relatedReconciliationId: reconVerified._id }).lean();
      expect(rfVerified.status).toBe("NEEDS_REVIEW");
      expect(rfVerified.beneficiaryBankAccount.accountNumber).toBe("012345678999");

      expect(rfVerified.unappliedReceipt).toBe(true);
      await refundService.approveRefundCase(admin._id.toString(), rfVerified._id.toString(), {});
      expect((await RefundCase.findById(rfVerified._id)).status).toBe("PENDING_BANK_TRANSFER");
      expect((await PaymentReconciliation.findById(reconVerified._id)).status).toBe("IN_REVIEW");
      expect(toNum((await ScholarshipCampaign.findById(guestCamp._id)).refundedAmount)).toBe(0);
      const started = await refundPortalService.transferAction(admin._id, rfVerified._id, { action: "START" });
      const proof = await request(app).post("/api/uploads/private").set(as(admin))
        .field("purpose", "REFUND_PROOF")
        .attach("file", PDF_BYTES, { filename: "fixture-refund.pdf", contentType: "application/pdf" });
      expect(proof.status).toBe(201);
      await refundService.submitRefundProof(admin._id, String(rfVerified._id), {
        bankReference: "TEST-REFUND-880033", transferAttemptId: started.transferAttemptId,
        transferProofImage: proof.body.data.storageKey,
      });
      await refundService.verifyAndCompleteRefund(admin2._id, String(rfVerified._id));
      expect((await PaymentReconciliation.findById(reconVerified._id)).status).toBe("RESOLVED_REFUNDED");
      expect(toNum((await ScholarshipCampaign.findById(guestCamp._id)).refundedAmount)).toBe(0);
      expect(await RefundCase.countDocuments({ relatedBankEventId: bteVerified._id })).toBe(1);
    });

    test("C3: PayOS dispatch, duplicate delivery and Admin approval record the same bank receipt once", async () => {
      const campaign = await ScholarshipCampaign.create({
        title: "Đối soát đồng thời", createdBy: admin._id, status: "OPEN_FOR_FUNDING",
        targetBudget: toDec(3000000), awardAmountPerStudent: toDec(1500000), expectedSlots: 2,
        fundingStart: new Date(Date.now() - DAY), fundingEnd: new Date(Date.now() + DAY),
      });
      const contribution = await SponsorContribution.create({
        campaignId: campaign._id, donationPurpose: "DONATION", contributionSource: "PUBLIC_GUEST",
        amount: toDec(1500000), orderCode: 880044, paymentReference: "PAYREF-880044",
      });
      const event = await BankTransferEvent.create({
        provider: "PAYOS", channelKey: "DONATION", purpose: "DONATION", providerEventCode: "00",
        providerReference: "REF-880044", fingerprint: "fp-fix02-880044", orderCode: 880044,
        amount: toDec(1500000), contributionId: contribution._id,
        eventStatus: "READY_FOR_DISPATCH", dispatchStatus: "PENDING_DISPATCH",
      });
      const reconciliation = await PaymentReconciliation.create({
        eventId: event._id, purpose: "DONATION", channelKey: "DONATION", orderCode: 880044,
        contributionId: contribution._id, campaignId: campaign._id,
        reason: "NEEDS_REVIEW", receivedAmount: event.amount,
      });
      await Promise.all([
        dispatchBankTransferEvent(event._id),
        financeService.resolveReconciliation(String(reconciliation._id), admin, {
          outcome: "RESOLVED_APPROVED", note: "Xác nhận khoản quyên góp đã nhận.",
        }),
      ]);
      await dispatchBankTransferEvent(event._id);
      const funded = await ScholarshipCampaign.findById(campaign._id);
      expect(toNum(funded.fundedAmount)).toBe(1500000);
      expect(funded.officialSlotCount).toBe(1);
      expect(await Transaction.countDocuments({ relatedContributionId: contribution._id, transactionType: "SPONSOR_CONTRIBUTION" })).toBe(1);
      expect((await BankTransferEvent.findById(event._id)).linkedTransactionIds).toHaveLength(1);
    });
  });

  describe("Group D — Scholarship Payment, Scope Safety Latch, Expiry & Balance Restoration", () => {
    test("D1: Scope safety latch blocks ORGANIZATION_BASED scholarship outside campaign.scope; 100% & MIXED hold/expiry/refund keep allocatedAmount & usedAmount exact", async () => {
      const payCamp = await ScholarshipCampaign.create({
        title: "Chiến dịch Thanh Toán Học Bổng",
        createdBy: admin._id,
        verificationWorkflow: "ORGANIZATION_BASED",
        scope: { courseIds: [scopedCourse._id], subjectIds: [], categoryIds: [] },
        status: "CLOSED",
        targetBudget: toDec(3000000),
        fundedAmount: toDec(3000000),
        allocatedAmount: toDec(1500000),
        usedAmount: toDec(0),
        expectedSlots: 2,
        awardAmountPerStudent: toDec(1500000),
        fundingClosed: true,
      });

      const sch = await Scholarship.create({
        campaignId: payCamp._id,
        applicationId: new ScholarshipApplication()._id,
        studentId: activeStudent._id,
        code: "SCH-F02-001",
        allocatedAmount: toDec(1500000),
        remainingAmount: toDec(1500000),
        status: "ACTIVE",
        benefitScope: "ALL_COURSES", // Legacy hardcoded value still blocked by safety latch!
        validFrom: new Date(Date.now() - DAY),
        expiresAt: new Date(Date.now() + 30 * DAY),
      });

      // 1. Outside scope class is blocked even though benefitScope === "ALL_COURSES"
      const outEnroll = await Enrollment.create({
        studentId: activeStudent._id,
        classId: outsideClass._id,
        courseId: outsideCourse._id,
        teacherId: teacher._id,
        paymentSource: "SCHOLARSHIP",
        tuitionAmount: toDec(1000000),
        enrollmentStatus: "PENDING_PAYMENT",
        holdExpiresAt: new Date(Date.now() + 15 * 60000),
      });
      const outPayRes = await request(app)
        .post(`/api/enrollments/${outEnroll._id}/scholarship-payment`)
        .set(as(activeStudent))
        .send({ scholarshipId: sch._id.toString() });
      expect(outPayRes.status).toBe(409);
      expect(outPayRes.body.code).toBe("CLASS_OUT_OF_SCHOLARSHIP_SCOPE");

      // 2. 100% Scholarship payment on scopedClass (1.0M tuition out of 1.5M scholarship)
      const inEnroll = await Enrollment.create({
        studentId: activeStudent._id,
        classId: scopedClass._id,
        courseId: scopedCourse._id,
        teacherId: teacher._id,
        paymentSource: "SCHOLARSHIP",
        tuitionAmount: toDec(1000000),
        enrollmentStatus: "PENDING_PAYMENT",
        holdExpiresAt: new Date(Date.now() + 15 * 60000),
      });
      const okPay = await request(app)
        .post(`/api/enrollments/${inEnroll._id}/scholarship-payment`)
        .set(as(activeStudent))
        .send({ scholarshipId: sch._id.toString() });
      expect(okPay.status).toBe(200);
      expect(okPay.body.data.paymentSource).toBe("SCHOLARSHIP");

      let freshCamp = await ScholarshipCampaign.findById(payCamp._id).lean();
      let freshSch = await Scholarship.findById(sch._id).lean();
      expect(toNum(freshSch.remainingAmount)).toBe(500000);
      expect(toNum(freshCamp.allocatedAmount)).toBe(1500000); // allocated includes used!
      expect(toNum(freshCamp.usedAmount)).toBe(1000000);
      expect(await TeacherEarning.countDocuments({ enrollmentId: inEnroll._id })).toBe(1);

      // 3. MIXED hold (500k remaining scholarship applied to 1.0M class), then scholarship passes expiresAt BEFORE releaseReservation!
      const mixedClass = await Class.create({
        ...scopedClass.toObject(), _id: undefined, className: "Lớp Toán 10B", enrolledCount: 1,
      });
      const mixedEnroll = await Enrollment.create({
        studentId: activeStudent._id,
        classId: mixedClass._id,
        courseId: scopedCourse._id,
        teacherId: teacher._id,
        paymentSource: "MIXED",
        tuitionAmount: toDec(1000000),
        enrollmentStatus: "PENDING_PAYMENT",
        holdExpiresAt: new Date(Date.now() + 15 * 60000),
      });

      const mixPay = await request(app)
        .post(`/api/enrollments/${mixedEnroll._id}/scholarship-payment`)
        .set(as(activeStudent))
        .send({ scholarshipId: sch._id.toString() });
      expect(mixPay.status).toBe(200);
      expect(mixPay.body.data.paymentSource).toBe("MIXED");
      expect(toNum((await Scholarship.findById(sch._id)).remainingAmount)).toBe(0);

      // Expire the scholarship timestamp while MIXED hold is PENDING, then release hold
      await Scholarship.updateOne({ _id: sch._id }, { $set: { expiresAt: new Date(Date.now() - 1000) } });
      await Enrollment.updateOne({ _id: mixedEnroll._id }, { $set: { holdExpiresAt: new Date(Date.now() - 1000) } });
      const released = await reservationService.releaseReservation(mixedEnroll._id.toString(), "EXPIRED");
      expect(released).toBe(true);

      freshSch = await Scholarship.findById(sch._id).lean();
      freshCamp = await ScholarshipCampaign.findById(payCamp._id).lean();
      expect(freshSch.status).toBe("EXPIRED"); // Never reactivated!
      expect(toNum(freshCamp.usedAmount)).toBe(1000000); // Only the 1.0M confirmed enrollment is used
      expect(toNum(freshCamp.allocatedAmount)).toBe(1000000); // 500k unused expired hold returned to campaign!

      // 4. Now refund/restore the 1.0M confirmed enrollment on the EXPIRED scholarship -> both usedAmount and allocatedAmount drop to 0 cleanly!
      const { restoreConsumedScholarship } = require("../src/services/scholarshipBalanceService");
      await restoreConsumedScholarship(inEnroll._id);

      freshSch = await Scholarship.findById(sch._id).lean();
      freshCamp = await ScholarshipCampaign.findById(payCamp._id).lean();
      expect(freshSch.status).toBe("EXPIRED");
      expect(toNum(freshSch.usedAmount)).toBe(0);
      expect(toNum(freshCamp.usedAmount)).toBe(0);
      expect(toNum(freshCamp.allocatedAmount)).toBe(0);
    });
  });

  describe("Group E — Confirmation Document Access Control (createSignedUrl)", () => {
    let docStorageKey;
    let replacementManagerA;

    beforeAll(async () => {
      const upload = await request(app)
        .post("/api/uploads/private")
        .set(as(managerA))
        .field("purpose", "VERIFICATION_DOCUMENT")
        .attach("file", PDF_BYTES, { filename: "cong-van-truong-a.pdf", contentType: "application/pdf" });
      docStorageKey = upload.body.data.storageKey;

      await VerificationBatch.create({
        batchCode: "VB-FIX02-DOC-01",
        campaignId: new ScholarshipCampaign()._id,
        organizationId: orgA._id,
        status: "SUBMITTED_TO_ADMIN",
        confirmationDocument: {
          storageKey: docStorageKey,
          originalFileName: "cong-van-truong-a.pdf",
          uploadedByUserId: managerA._id,
          uploadedAt: new Date(),
        },
      });
    });

    test("E1: Current MANAGER and ADMIN can access school batch confirmationDocument; other school MANAGER, retired STAFF, and replaced/revoked old MANAGER are denied", async () => {
      // 1. Current MANAGER A can view
      const okMgrA = await request(app)
        .post("/api/files/signed-url")
        .set(as(managerA))
        .send({ storageKey: docStorageKey });
      expect(okMgrA.status).toBe(200);
      expect(okMgrA.body.data.url).toContain("/api/files/download");

      // 2. Other school MANAGER B is denied (404)
      const denyMgrB = await request(app)
        .post("/api/files/signed-url")
        .set(as(managerB))
        .send({ storageKey: docStorageKey });
      expect(denyMgrB.status).toBe(404);

      // 3. Retired STAFF A is denied (403 VERIFIER_STAFF_RETIRED)
      const denyStaff = await request(app)
        .post("/api/files/signed-url")
        .set(as(retiredStaffA))
        .send({ storageKey: docStorageKey });
      expect(denyStaff.status).toBe(403);
      expect(denyStaff.body.code).toBe("VERIFIER_STAFF_RETIRED");

      // 4. Replace MANAGER A with replacementManagerA
      const replaceRes = await request(app)
        .post(`/api/admin/verification-organizations/${orgA._id}/manager/replace`)
        .set(as(admin))
        .send({
          email: "mgr.a.replacement.fix02@test.local",
          fullName: "Quản lý A Kế Nhiệm",
          temporaryPassword: "StrongPass@123",
          reason: "Bàn giao công tác",
        });
      expect(replaceRes.status).toBe(201);
      replacementManagerA = await User.findOne({ email: "mgr.a.replacement.fix02@test.local" });

      // Old revoked MANAGER A (even with a newly minted token after tokenVersion bump, and even though parsed.ownerId === managerA._id!) is DENIED!
      const freshOldManager = await User.findById(managerA._id);
      const denyRevokedOldMgr = await request(app)
        .post("/api/files/signed-url")
        .set(as(freshOldManager))
        .send({ storageKey: docStorageKey });
      expect(denyRevokedOldMgr.status).toBe(403);

      // New active MANAGER A CAN view the batch confirmationDocument uploaded by previous manager!
      const okNewMgrA = await request(app)
        .post("/api/files/signed-url")
        .set(as(replacementManagerA))
        .send({ storageKey: docStorageKey });
      expect(okNewMgrA.status).toBe(200);
      expect(okNewMgrA.body.data.url).toContain("/api/files/download");

      // 5. ADMIN can still view
      const okAdmin = await request(app)
        .post("/api/files/signed-url")
        .set(as(admin))
        .send({ storageKey: docStorageKey });
      expect(okAdmin.status).toBe(200);
    });
  });
});
