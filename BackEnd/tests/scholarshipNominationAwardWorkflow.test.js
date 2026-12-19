const mongoose = require("mongoose");
const request = require("supertest");
const app = require("../src/app");
const { connectDB, disconnectDB, clearDB } = require("./helpers/db");
const {
  User,
  VerificationOrganization,
  VerificationAssignment,
  VerificationReport,
  VerificationBatch,
  VerificationBatchItem,
  ScholarshipApplication,
  ScholarshipCampaign,
  Scholarship,
  ScholarshipAwardBatch,
  ScholarshipAwardBatchItem,
  CampaignTransparencyReport,
  Notification,
  AuditLog,
} = require("../src/models");
const awardService = require("../src/services/scholarshipAwardService");
const transparencyService = require("../src/services/campaignTransparencyService");
const { toNum } = require("../src/utils/money");
const { signAccessToken } = require("../src/utils/jwt");
const { isScholarshipAllowedForClass } = require("../src/services/scholarshipPaymentService");

describe("FIX-SCH-05 nomination award batch", () => {
  beforeAll(async () => connectDB());
  beforeEach(async () => clearDB());
  afterAll(async () => {
    await clearDB();
    await disconnectDB();
  });

  const makeFixture = async ({ zeroNominees = false } = {}) => {
    const admin = await User.create({
      email: "admin.sch05@test.local",
      role: "ADMIN",
      status: "ACTIVE",
      passwordHash: "test-hash",
      fullName: "Admin Test",
    });
    const student = zeroNominees ? null : await User.create({
      email: "student.sch05@test.local",
      role: "STUDENT",
      status: "ACTIVE",
      passwordHash: "test-hash",
      fullName: "Student Test",
    });
    const organization = await VerificationOrganization.create({
      code: `ORG-SCH05-${new mongoose.Types.ObjectId().toString().slice(-6)}`,
      name: "School Test",
      type: "SCHOOL",
      representative: { fullName: "Principal Test" },
      status: "ACTIVE",
      qualificationVerified: true,
    });
    const now = new Date();
    const campaign = await ScholarshipCampaign.create({
      title: "FIX-SCH-05 campaign",
      description: "award workflow test",
      verificationWorkflow: "ORGANIZATION_BASED",
      status: "CLOSED",
      fundingClosed: true,
      fundingEnd: new Date(now.getTime() - 4 * 86400000),
      organizationSubmissionDeadlineAt: new Date(now.getTime() - 2 * 86400000),
      fundingReconciledAt: new Date(now.getTime() - 86400000),
      targetBudget: 12000000,
      fundedAmount: 12000000,
      allocatedAmount: 0,
      usedAmount: 0,
      refundedAmount: 0,
      awardAmountPerStudent: 2000000,
      expectedSlots: 5,
      officialSlotCount: 5,
      allowSlotExpansion: false,
      entitlementValidityDays: 180,
      nominationQuotas: [{ organizationId: organization._id, quota: zeroNominees ? 0 : 1, reclaimedSlots: 0 }],
      createdBy: admin._id,
    });

    let application = null;
    let report = null;
    let assignment = null;
    if (student) {
      application = await ScholarshipApplication.create({
        campaignId: campaign._id,
        studentId: student._id,
        applicationCode: "APP-SCH05-001",
        verificationWorkflow: "ORGANIZATION_BASED",
        nomination: { organizationId: organization._id, nominatedByUserId: admin._id, accountLinkStatus: "VERIFIED" },
        applicantInfo: { fullName: student.fullName },
        status: "DOSSIER_VERIFIED",
      });
      assignment = await VerificationAssignment.create({
        campaignId: campaign._id,
        applicationId: application._id,
        organizationId: organization._id,
        assignedByUserId: admin._id,
        status: "ASSIGNED_TO_STAFF",
        isCurrent: true,
      });
      report = await VerificationReport.create({
        campaignId: campaign._id,
        applicationId: application._id,
        assignmentId: assignment._id,
        organizationId: organization._id,
        verificationStatus: "MANAGER_APPROVED",
        handoverStatus: "ADMIN_ACCEPTED",
        approvedConclusion: "ELIGIBLE",
        isCurrent: true,
        isDeleted: false,
        adminAcceptedAt: now,
      });
    }

    const verificationBatch = await VerificationBatch.create({
      campaignId: campaign._id,
      organizationId: organization._id,
      batchCode: `VB-SCH05-${new mongoose.Types.ObjectId().toString().slice(-6)}`,
      version: 1,
      status: "ACCEPTED",
      totalIncludedCount: student ? 1 : 0,
      acceptedCount: student ? 1 : 0,
      confirmationDocument: { storageKey: "test/confirmation.pdf", originalFileName: "confirmation.pdf" },
      nominationSubmission: { quotaAtSubmission: 1, nomineeCount: student ? 1 : 0, releasedSlots: student ? 0 : 1, releaseAppliedAt: now },
    });
    if (student) {
      await VerificationBatchItem.create({
        batchId: verificationBatch._id,
        campaignId: campaign._id,
        organizationId: organization._id,
        applicationId: application._id,
        assignmentId: assignment._id,
        reportId: report._id,
        approvedRevisionId: new mongoose.Types.ObjectId(),
        approvedConclusion: "ELIGIBLE",
        itemReviewStatus: "ACCEPTED",
        acceptedAt: now,
        acceptedBy: admin._id,
      });
    }
    return { admin, student, organization, campaign, application, verificationBatch };
  };

  test("locks once, executes atomically, grants campaign scope, and treats retries as idempotent", async () => {
    const { admin, campaign, application } = await makeFixture();
    const preview = await awardService.getNominationAwardReadiness(campaign._id);
    expect(preview.ready).toBe(true);
    expect(preview.totalStudents).toBe(1);

    const batch = await awardService.createAndLockNominationAwardBatch(admin._id, campaign._id);
    const repeatedLock = await awardService.createAndLockNominationAwardBatch(admin._id, campaign._id);
    expect(String(repeatedLock._id)).toBe(String(batch._id));
    expect(toNum((await ScholarshipCampaign.findById(campaign._id)).allocatedAmount)).toBe(2000000);
    expect((await awardService.getNominationAwardReadiness(campaign._id)).canGrant).toBe(true);

    const secondAdmin = await User.create({
      email: "admin2.sch05@test.local",
      role: "ADMIN",
      status: "ACTIVE",
      passwordHash: "test-hash",
      fullName: "Second Admin Test",
    });
    const results = await Promise.all([
      awardService.executeBulkDisbursement(admin._id, batch._id, { isConfirmed: true }),
      awardService.executeBulkDisbursement(secondAdmin._id, batch._id, { isConfirmed: true }),
    ]);
    expect(results.every((result) => result.status === "COMPLETED")).toBe(true);
    expect(await Scholarship.countDocuments({ campaignId: campaign._id })).toBe(1);
    expect(await ScholarshipAwardBatch.countDocuments({ campaignId: campaign._id, awardWorkflow: "CAMPAIGN_NOMINATION" })).toBe(1);
    const scholarship = await Scholarship.findOne({ campaignId: campaign._id });
    expect(scholarship.benefitScope).toBe("CAMPAIGN_SCOPE");
    expect(toNum(scholarship.allocatedAmount)).toBe(2000000);
    expect(toNum(scholarship.remainingAmount)).toBe(2000000);
    expect(toNum(scholarship.usedAmount)).toBe(0);
    expect((await ScholarshipApplication.findById(application._id)).status).toBe("APPROVED");
    expect(toNum((await ScholarshipCampaign.findById(campaign._id)).allocatedAmount)).toBe(2000000);
    expect(await Notification.countDocuments({ userId: scholarship.studentId, type: "SCHOLARSHIP_GRANTED" })).toBe(1);
    expect(await AuditLog.countDocuments({ action: "SCHOLARSHIP_NOMINATION_AWARD_BATCH_COMPLETED" })).toBe(1);

    const retry = await awardService.executeBulkDisbursement(admin._id, batch._id, { isConfirmed: true });
    expect(retry.idempotent).toBe(true);
    expect(await Scholarship.countDocuments({ campaignId: campaign._id })).toBe(1);
    expect(toNum((await ScholarshipCampaign.findById(campaign._id)).allocatedAmount)).toBe(2000000);
    await expect(awardService.unlockOrCancelAwardBatch(admin._id, batch._id, { reason: "must remain locked" }))
      .rejects.toMatchObject({ code: "AWARD_BATCH_NOT_UNLOCKABLE" });
  });

  test("unlocks only before grant, restores the reservation once, and preserves the prior list snapshot", async () => {
    const { admin, campaign } = await makeFixture();
    const batch = await awardService.createAndLockNominationAwardBatch(admin._id, campaign._id);
    const unlocked = await awardService.unlockOrCancelAwardBatch(admin._id, batch._id, { reason: "Correct school allocation" });
    expect(unlocked.status).toBe("DRAFT");
    expect(unlocked.releasedAmount).toBe(2000000);
    expect(toNum((await ScholarshipCampaign.findById(campaign._id)).allocatedAmount)).toBe(0);

    const repeatedUnlock = await awardService.unlockOrCancelAwardBatch(admin._id, batch._id, { reason: "Repeat unlock safely" });
    expect(repeatedUnlock.alreadyUnlocked).toBe(true);
    expect(repeatedUnlock.releasedAmount).toBe(0);
    expect(toNum((await ScholarshipCampaign.findById(campaign._id)).allocatedAmount)).toBe(0);
    const reopened = await ScholarshipAwardBatch.findById(batch._id);
    expect(reopened.workflowHistory).toHaveLength(1);
    expect(reopened.workflowHistory[0].candidates).toHaveLength(1);

    const relocked = await awardService.createAndLockNominationAwardBatch(admin._id, campaign._id);
    expect(String(relocked._id)).toBe(String(batch._id));
    expect(relocked.version).toBe(2);
    expect(toNum((await ScholarshipCampaign.findById(campaign._id)).allocatedAmount)).toBe(2000000);
    expect(await ScholarshipAwardBatch.countDocuments({ campaignId: campaign._id, awardWorkflow: "CAMPAIGN_NOMINATION" })).toBe(1);
  });

  test("allows a school accepted with zero students to complete the campaign award batch", async () => {
    const { admin, campaign } = await makeFixture({ zeroNominees: true });
    const state = await awardService.getNominationAwardReadiness(campaign._id);
    expect(state.ready).toBe(true);
    expect(state.totalStudents).toBe(0);
    const batch = await awardService.createAndLockNominationAwardBatch(admin._id, campaign._id);
    const result = await awardService.executeBulkDisbursement(admin._id, batch._id, { isConfirmed: true });
    expect(result.status).toBe("COMPLETED");
    expect(result.totalTarget).toBe(0);
    expect(await Scholarship.countDocuments({ campaignId: campaign._id })).toBe(0);
    expect(toNum((await ScholarshipCampaign.findById(campaign._id)).allocatedAmount)).toBe(0);
  });

  test("rechecks student verification and rolls back every award if one grant operation fails", async () => {
    const { admin, campaign, application } = await makeFixture();
    await ScholarshipApplication.updateOne({ _id: application._id }, { $set: { "nomination.accountLinkStatus": "PENDING_STUDENT_CONFIRMATION" } });
    const blocked = await awardService.getNominationAwardReadiness(campaign._id);
    expect(blocked.ready).toBe(false);
    expect(blocked.conditions.some((condition) => condition.code === "STUDENT_ACCOUNT_UNVERIFIED")).toBe(true);

    await ScholarshipApplication.updateOne({ _id: application._id }, { $set: { "nomination.accountLinkStatus": "VERIFIED" } });
    const batch = await awardService.createAndLockNominationAwardBatch(admin._id, campaign._id);
    const originalCreate = Scholarship.create;
    const createSpy = jest.spyOn(Scholarship, "create").mockRejectedValueOnce(new Error("simulated mid-award failure"));
    await expect(awardService.executeBulkDisbursement(admin._id, batch._id, { isConfirmed: true })).rejects.toThrow("simulated mid-award failure");
    createSpy.mockRestore();

    expect(await Scholarship.countDocuments({ campaignId: campaign._id })).toBe(0);
    expect((await ScholarshipApplication.findById(application._id)).status).toBe("DOSSIER_VERIFIED");
    expect((await ScholarshipAwardBatch.findById(batch._id)).status).toBe("LOCKED");
    expect(toNum((await ScholarshipCampaign.findById(campaign._id)).allocatedAmount)).toBe(2000000);
    expect(await Notification.countDocuments({ type: "SCHOLARSHIP_GRANTED" })).toBe(0);

    Scholarship.create = originalCreate;
    const retry = await awardService.executeBulkDisbursement(admin._id, batch._id, { isConfirmed: true });
    expect(retry.status).toBe("COMPLETED");
    expect(await Scholarship.countDocuments({ campaignId: campaign._id })).toBe(1);
  });

  test("blocks a campaign while any assigned school has not completed its nomination", async () => {
    const { admin, campaign } = await makeFixture();
    const outstandingSchool = await VerificationOrganization.create({
      code: `ORG-WAIT-${new mongoose.Types.ObjectId().toString().slice(-6)}`,
      name: "Outstanding School",
      type: "SCHOOL",
      representative: { fullName: "Principal Waiting" },
      status: "ACTIVE",
    });
    await ScholarshipCampaign.updateOne({ _id: campaign._id }, {
      $push: { nominationQuotas: { organizationId: outstandingSchool._id, quota: 1, reclaimedSlots: 0 } },
    });

    const readiness = await awardService.getNominationAwardReadiness(campaign._id);
    expect(readiness.ready).toBe(false);
    expect(readiness.conditions.some((condition) =>
      condition.code === "SCHOOL_NOT_COMPLETE" && String(condition.organizationId) === String(outstandingSchool._id)
    )).toBe(true);
    await expect(awardService.createAndLockNominationAwardBatch(admin._id, campaign._id))
      .rejects.toMatchObject({ code: "NOMINATION_AWARD_NOT_READY" });
    expect(await ScholarshipAwardBatch.countDocuments({ campaignId: campaign._id, awardWorkflow: "CAMPAIGN_NOMINATION" })).toBe(0);
  });

  test("enforces one nomination application per student per campaign", async () => {
    const { admin, campaign, student, organization } = await makeFixture();
    await expect(ScholarshipApplication.create({
      campaignId: campaign._id,
      studentId: student._id,
      applicationCode: "APP-SCH05-DUPLICATE",
      verificationWorkflow: "ORGANIZATION_BASED",
      nomination: { organizationId: organization._id, nominatedByUserId: admin._id, accountLinkStatus: "VERIFIED" },
      applicantInfo: { fullName: student.fullName },
      status: "DOSSIER_VERIFIED",
    })).rejects.toMatchObject({ code: 11000 });
    expect(await ScholarshipApplication.countDocuments({ campaignId: campaign._id, studentId: student._id })).toBe(1);
  });

  test("protects nomination award endpoints with Admin authorization", async () => {
    const { admin, campaign, student } = await makeFixture();
    const url = `/api/admin/campaigns/${campaign._id}/nomination-awards/readiness`;
    await request(app).get(url).expect(403);
    await request(app).get(url).set("Authorization", `Bearer ${signAccessToken(student)}`).expect(403);
    const response = await request(app).get(url)
      .set("Authorization", `Bearer ${signAccessToken(admin)}`).expect(200);
    expect(response.body.data.ready).toBe(true);
  });

  test("rechecks net funding immediately before grant and keeps the locked reservation on failure", async () => {
    const { admin, campaign } = await makeFixture();
    const batch = await awardService.createAndLockNominationAwardBatch(admin._id, campaign._id);
    await ScholarshipCampaign.updateOne({ _id: campaign._id }, { $set: { fundedAmount: 1000000 } });

    await expect(awardService.executeBulkDisbursement(admin._id, batch._id, { isConfirmed: true }))
      .rejects.toMatchObject({ code: "NOMINATION_AWARD_NOT_READY" });
    expect(await Scholarship.countDocuments({ campaignId: campaign._id })).toBe(0);
    expect((await ScholarshipAwardBatch.findById(batch._id)).status).toBe("LOCKED");
    expect(toNum((await ScholarshipCampaign.findById(campaign._id)).allocatedAmount)).toBe(2000000);
    expect(await Notification.countDocuments({ type: "SCHOLARSHIP_GRANTED" })).toBe(0);
  });

  test("does not award V3 direct applications and enforces campaign scope through the shared payment and transfer helper", async () => {
    const { campaign, admin, application } = await makeFixture();
    await ScholarshipApplication.updateOne({ _id: application._id }, { $set: { verificationWorkflow: "LEGACY_DIRECT" } });
    const nominationReadiness = await awardService.getNominationAwardReadiness(campaign._id);
    expect(nominationReadiness.ready).toBe(false);
    expect(nominationReadiness.totalStudents).toBe(0);
    expect(nominationReadiness.conditions.some((condition) => condition.code === "SCHOOL_ACCEPTANCE_INCOMPLETE")).toBe(true);
    await expect(awardService.createAndLockNominationAwardBatch(admin._id, campaign._id))
      .rejects.toMatchObject({ code: "NOMINATION_AWARD_NOT_READY" });

    await ScholarshipCampaign.updateOne({ _id: campaign._id }, { $set: { verificationWorkflow: "LEGACY_DIRECT" } });
    await expect(awardService.getNominationAwardReadiness(campaign._id))
      .rejects.toMatchObject({ code: "CAMPAIGN_NOMINATION_WORKFLOW_REQUIRED" });
    await expect(awardService.createAndLockNominationAwardBatch(admin._id, campaign._id))
      .rejects.toMatchObject({ code: "CAMPAIGN_NOMINATION_WORKFLOW_REQUIRED" });

    const campaignScope = {
      verificationWorkflow: "ORGANIZATION_BASED",
      scope: { courseIds: ["course-in-scope"], categoryIds: [] },
    };
    const legacyWideScholarship = { benefitScope: "ALL_COURSES" };
    expect(isScholarshipAllowedForClass(legacyWideScholarship, campaignScope, { courseId: "course-outside" })).toBe(false);
    expect(isScholarshipAllowedForClass(legacyWideScholarship, campaignScope, { courseId: "course-in-scope" })).toBe(true);
    expect(isScholarshipAllowedForClass(legacyWideScholarship, { verificationWorkflow: "LEGACY_DIRECT", scope: {} }, { courseId: "course-outside" })).toBe(true);
  });

  test("blocks partial transparency publication for a school campaign until its award batch completes", async () => {
    const { admin, campaign } = await makeFixture();
    await CampaignTransparencyReport.create({ campaignId: campaign._id, status: "PUBLISHED", title: "Premature test report" });
    const adminReadiness = await transparencyService.getAdminTransparency(admin._id, campaign._id);
    expect(adminReadiness.canPublish).toBe(false);
    const publicResults = await request(app).get(`/api/public/campaigns/${campaign._id}/results`).expect(200);
    expect(publicResults.body.data.isPublished).toBe(false);
    await expect(transparencyService.publishTransparencyReport(admin._id, campaign._id, { allowPartialPublish: true }))
      .rejects.toMatchObject({ code: "CAMPAIGN_AWARD_NOT_COMPLETED" });
  });

  test("includes aggregate quota and nomination progress per school without revealing pre-award results", async () => {
    const { admin, organization, campaign } = await makeFixture();
    const publicData = await transparencyService.getPublicTransparency(String(campaign._id));
    expect(publicData.isReportPublished).toBe(false);
    expect(publicData.progress.disbursedStudents).toBe(0);
    expect(publicData.financial.totalScholarshipValueGranted).toBe(0);
    expect(publicData.progress.schoolNominationProgress).toEqual([
      expect.objectContaining({
        organizationId: String(organization._id),
        schoolName: organization.name,
        quota: 1,
        nominatedCount: 1,
        acceptedCount: 1,
        awardedCount: 0,
      }),
    ]);
    expect(publicData.campaign.expectedSlots).toBe(5);
    expect(publicData.campaign.officialSlotCount).toBe(5);
    await awardService.createAndLockNominationAwardBatch(admin._id, campaign._id);
    const lockedData = await transparencyService.getPublicTransparency(String(campaign._id));
    expect(lockedData.progress.schoolNominationProgress[0].awardedCount).toBe(0);
  });

  test("FIX-SCH-06.3: creates campaign without scope, allows unrestricted course usage, and preserves historical scope restrictions", async () => {
    const admin = await User.create({
      email: "admin.sch063@test.local",
      role: "ADMIN",
      status: "ACTIVE",
      passwordHash: "test-hash",
      fullName: "Admin 063",
    });
    const token = signAccessToken(admin);
    const now = Date.now();
    const res = await request(app)
      .post("/api/admin/campaigns")
      .set("Authorization", `Bearer ${token}`)
      .send({
        title: "Chiến dịch mặc định toàn khóa học 2027",
        description: "Không cần cấu hình danh mục, môn học hay khóa học.",
        targetAudience: "Học sinh THPT vượt khó",
        eligibilityCriteria: "Được nhà trường đề cử",
        targetBudget: 20000000,
        expectedSlots: 10,
        awardAmountPerStudent: 2000000,
        entitlementValidityDays: 180,
        fundingStart: new Date(now + 86400000).toISOString(),
        fundingEnd: new Date(now + 5 * 86400000).toISOString(),
        applicationStart: new Date(now + 7 * 86400000).toISOString(),
        applicationEnd: new Date(now + 15 * 86400000).toISOString(),
      })
      .expect(201);

    const createdId = res.body.data.id || res.body.data._id;
    const saved = await ScholarshipCampaign.findById(createdId).lean();
    expect(saved.entitlementValidityDays).toBe(180);
    expect(saved.scope).toEqual({ categoryIds: [], subjectIds: [], courseIds: [] });

    const newScholarship = { benefitScope: "CAMPAIGN_SCOPE" };
    expect(isScholarshipAllowedForClass(newScholarship, saved, { courseId: new mongoose.Types.ObjectId(), subjectId: new mongoose.Types.ObjectId(), categoryId: new mongoose.Types.ObjectId() })).toBe(true);

    const allowedCourseId = new mongoose.Types.ObjectId();
    const otherCourseId = new mongoose.Types.ObjectId();
    const historicalRestrictedCampaign = {
      verificationWorkflow: "ORGANIZATION_BASED",
      scope: { categoryIds: [], subjectIds: [], courseIds: [allowedCourseId] },
    };
    expect(isScholarshipAllowedForClass(newScholarship, historicalRestrictedCampaign, { courseId: allowedCourseId })).toBe(true);
    expect(isScholarshipAllowedForClass(newScholarship, historicalRestrictedCampaign, { courseId: otherCourseId })).toBe(false);
  });
});
