/**
 * EDUNITY V3 — DEMO SEED SCRIPT INTEGRATION TEST (PROMPT 07)
 *
 * Verifies that the dedicated seed script `seedScholarshipDemo.js`:
 * 1. Safely runs against an isolated database.
 * 2. Seeds exactly 1 campaign with 30,000,000 VND fund and 20 target slots.
 * 3. Seeds 3 verification organizations (2 Local Authorities, 1 School) with Managers and Staff.
 * 4. Seeds 3 contributions totaling 30,000,000 VND from guest, student, and teacher.
 * 5. Seeds 30 student applications: 25 eligible (with configured ties), 2 ineligible, 1 needs supplement, 1 insufficient evidence, 1 withdrawn.
 * 6. Executes ranking, tie-breaking, budget locking (30M VND for 20 slots), and bulk disbursement with 0 duplicates.
 */

const mongoose = require("mongoose");
const { connectDB, disconnectDB } = require("./helpers/db");
const {
  seedScholarshipDemo,
  seedDualDemoCampaigns,
  assertSafeDatabaseTarget,
} = require("../scripts/seedScholarshipDemo");
const scholarshipAwardService = require("../src/services/scholarshipAwardService");
const models = require("../src/models");

const {
  User,
  VerificationOrganization,
  VerificationOrganizationMember,
  ScholarshipCampaign,
  ScholarshipFundingReconciliation,
  SponsorContribution,
  Transaction,
  ScholarshipApplication,
  VerificationAssignment,
  VerificationReport,
  ScholarshipAwardBatch,
  ScholarshipAwardBatchItem,
  Scholarship,
  ScholarshipUsage,
  Category,
  Subject,
  Course,
  Class,
  Enrollment,
} = models;
const campaignTransparencyService = require("../src/services/campaignTransparencyService");
const scholarshipPaymentService = require("../src/services/scholarshipPaymentService");
const { confirmScholarshipUsage } = require("../src/services/settlementService");

describe("EDUNITY V3 — Demo Seed Script & Allocation Verification", () => {
  beforeAll(async () => {
    await connectDB();
  }, 60000);

  afterAll(async () => {
    await disconnectDB();
  });

  it("seeds and executes full 20 slots allocation test without error", async () => {
    const result = await seedScholarshipDemo({ testAllocation: true, cleanExisting: true });

    expect(result.campaignId).toBeDefined();

    // Verify Campaign
    const campaign = await ScholarshipCampaign.findById(result.campaignId);
    expect(campaign).toBeDefined();
    expect(Number(campaign.targetBudget)).toBe(30000000);
    expect(Number(campaign.fundedAmount)).toBe(30000000);
    expect(Number(campaign.allocatedAmount)).toBe(30000000); // 20 slots * 1.5M locked
    expect(Number(campaign.awardAmountPerStudent)).toBe(1500000);
    expect(campaign.expectedSlots).toBe(20);

    // Verify Organizations
    const orgCount = await VerificationOrganization.countDocuments({
      code: { $in: ["ORG-CAMPHUC-DEMO", "ORG-DIENKHANH-DEMO", "ORG-PHANBOICHAU-DEMO"] },
    });
    expect(orgCount).toBe(3);

    // Verify Contributions
    const contributions = await SponsorContribution.find({ campaignId: campaign._id });
    expect(contributions.length).toBe(3);
    const totalContributed = contributions.reduce(
      (sum, c) => sum + parseFloat(c.amount.toString()),
      0
    );
    expect(totalContributed).toBe(30000000);

    // Verify Applications & Breakdown
    const totalApps = await ScholarshipApplication.countDocuments({ campaignId: campaign._id });
    expect(totalApps).toBe(30);

    const eligibleReports = await VerificationReport.countDocuments({
      campaignId: campaign._id,
      approvedConclusion: "ELIGIBLE",
      eligibilityForRanking: true,
    });
    expect(eligibleReports).toBe(25);

    const rejectedApps = await ScholarshipApplication.countDocuments({
      campaignId: campaign._id,
      status: "REJECTED",
    });
    expect(rejectedApps).toBe(2);

    const needsSupplementReports = await VerificationReport.countDocuments({
      campaignId: campaign._id,
      verificationStatus: "NEEDS_SUPPLEMENT",
    });
    expect(needsSupplementReports).toBe(1);

    const unableToVerifyReports = await VerificationReport.countDocuments({
      campaignId: campaign._id,
      approvedConclusion: "UNABLE_TO_VERIFY",
    });
    expect(unableToVerifyReports).toBe(2); // 1 insufficient evidence + 1 supplement closed

    const withdrawnApps = await ScholarshipApplication.countDocuments({
      campaignId: campaign._id,
      status: "WITHDRAWN",
    });
    expect(withdrawnApps).toBe(1);

    // Verify Allocation & Scholarships
    const batches = await ScholarshipAwardBatch.find({ campaignId: campaign._id });
    expect(batches.length).toBe(1);
    expect(batches[0].status).toBe("COMPLETED");
    expect(Number(batches[0].totalAllocatedAmount)).toBe(30000000);
    expect(batches[0].selectedCount).toBe(20);

    const batchItems = await ScholarshipAwardBatchItem.find({ batchId: batches[0]._id });
    expect(batchItems.length).toBe(25);
    const selectedItems = batchItems.filter((i) => i.selectionStatus === "SELECTED");
    const waitlistedItems = batchItems.filter((i) => i.selectionStatus === "WAITLISTED");
    expect(selectedItems.length).toBe(20);
    expect(waitlistedItems.length).toBe(5);

    const grantedScholarships = await Scholarship.countDocuments({
      campaignId: campaign._id,
      status: "ACTIVE",
    });
    expect(grantedScholarships).toBe(20);
  }, 45000);

  it("completes full lifecycle: verifies public transparency masking and student scholarship usage", async () => {
    const scholarship = await Scholarship.findOne({ status: "ACTIVE" });
    expect(scholarship).toBeDefined();

    const campaign = await ScholarshipCampaign.findById(scholarship.campaignId);
    expect(campaign).toBeDefined();

    // 1. Verify Public Transparency Report & Recipients
    const recipients = await campaignTransparencyService.getPublicResults(
      campaign._id,
      { page: 1, pageSize: 50 }
    );
    expect(recipients.items.length).toBe(20);
    for (const recipient of recipients.items) {
      expect(recipient.publicBeneficiaryCode).toBeDefined();
      expect(recipient.displayName).toBeDefined();
      // Strict rule: NEVER expose bank accounts, sensitive guardian data or verification reports
      expect(recipient.bankAccount).toBeUndefined();
      expect(recipient.accountNumber).toBeUndefined();
      expect(recipient.bankName).toBeUndefined();
      expect(recipient.guardianPhone).toBeUndefined();
      expect(recipient.verificationReport).toBeUndefined();
    }

    // 2. Student Uses Scholarship for Tuition Payment (Step 1: Partial 1,000,000 VND)
    const admin = await User.findOne({ role: "ADMIN" });
    const teacher = await User.findOne({ role: "TEACHER" });
    const category = await Category.create({
      name: "Demo Category",
      slug: `cat-demo-${Date.now()}`,
      createdBy: admin._id,
    });
    const subject = await Subject.create({
      categoryId: category._id,
      categoryName: category.name,
      name: "Toán học Demo",
      slug: `sub-demo-${Date.now()}`,
      createdBy: admin._id,
    });
    const course = await Course.create({
      categoryId: category._id,
      categoryName: category.name,
      subjectId: subject._id,
      subjectName: subject.name,
      title: "Khóa học Bồi dưỡng Demo",
      slug: `course-demo-${Date.now()}`,
      createdBy: admin._id,
    });

    const class1 = await Class.create({
      courseId: course._id,
      courseTitle: course.title,
      subjectId: subject._id,
      categoryId: category._id,
      teacherId: teacher ? teacher._id : admin._id,
      teacherName: "Thầy Giáo Demo",
      className: "Lớp Học Demo 1",
      classType: "PAID",
      price: 1000000,
      capacity: 30,
      status: "OPEN",
    });

    const enrollment1 = await Enrollment.create({
      studentId: scholarship.studentId,
      classId: class1._id,
      courseId: course._id,
      teacherId: teacher ? teacher._id : admin._id,
      paymentSource: "SCHOLARSHIP",
      tuitionAmount: 1000000,
      amountPaidViaPayment: 0,
      enrollmentStatus: "PENDING_PAYMENT",
      holdExpiresAt: new Date(Date.now() + 3600000),
    });

    await scholarshipPaymentService.payWithScholarship(
      scholarship.studentId,
      enrollment1._id,
      scholarship._id
    );

    const usage1 = await ScholarshipUsage.findOne({ enrollmentId: enrollment1._id });
    expect(usage1).toBeDefined();
    expect(usage1.status).toBe("CONFIRMED");

    const schAfterUse1 = await Scholarship.findById(scholarship._id);
    expect(Number(schAfterUse1.remainingAmount)).toBe(500000); // 1.5M - 1M
    expect(schAfterUse1.status).toBe("ACTIVE");

    const campAfterUse1 = await ScholarshipCampaign.findById(campaign._id);
    expect(Number(campAfterUse1.usedAmount)).toBe(1000000);

    // 3. Student Uses Remaining 500,000 VND -> Scholarship becomes EXHAUSTED
    const class2 = await Class.create({
      courseId: course._id,
      courseTitle: course.title,
      subjectId: subject._id,
      categoryId: category._id,
      teacherId: teacher ? teacher._id : admin._id,
      teacherName: "Thầy Giáo Demo",
      className: "Lớp Học Demo 2",
      classType: "PAID",
      price: 500000,
      capacity: 30,
      status: "OPEN",
    });

    const enrollment2 = await Enrollment.create({
      studentId: scholarship.studentId,
      classId: class2._id,
      courseId: course._id,
      teacherId: teacher ? teacher._id : admin._id,
      paymentSource: "SCHOLARSHIP",
      tuitionAmount: 500000,
      amountPaidViaPayment: 0,
      enrollmentStatus: "PENDING_PAYMENT",
      holdExpiresAt: new Date(Date.now() + 3600000),
    });

    await scholarshipPaymentService.payWithScholarship(
      scholarship.studentId,
      enrollment2._id,
      scholarship._id
    );

    const usage2 = await ScholarshipUsage.findOne({ enrollmentId: enrollment2._id });
    expect(usage2).toBeDefined();
    expect(usage2.status).toBe("CONFIRMED");

    const schExhausted = await Scholarship.findById(scholarship._id);
    expect(Number(schExhausted.remainingAmount)).toBe(0);
    expect(schExhausted.status).toBe("EXHAUSTED");

    const campFinal = await ScholarshipCampaign.findById(campaign._id);
    expect(Number(campFinal.usedAmount)).toBe(1500000);
  }, 45000);

  it("rejects cloud/Atlas and non-whitelisted database targets in seed guardrail", () => {
    expect(() =>
      assertSafeDatabaseTarget(
        "edunity",
        "mongodb+srv://user:pass@edunity.vm6mkfx.mongodb.net/edunity"
      )
    ).toThrow(/Atlas|cloud/i);

    expect(() =>
      assertSafeDatabaseTarget("edunity", "mongodb://127.0.0.1:27017/edunity")
    ).toThrow(/whitelist/i);

    expect(() =>
      assertSafeDatabaseTarget(
        "edunity_demo_scholarship",
        "mongodb://127.0.0.1:27017/edunity_demo_scholarship"
      )
    ).not.toThrow();
  });

  it("seeds FIX 08 dual campaigns idempotently via real services while preserving baseline data", async () => {
    const dbUri =
      mongoose.connection.client?.s?.url || "mongodb://127.0.0.1:27017/test";

    // Create a preserved non-demo baseline org to prove cleanup is strictly scoped
    const baselineOrg = await VerificationOrganization.create({
      code: "ORG-BASELINE-PRESERVED",
      name: "Trường THPT Đồng Yên (Preserved)",
      type: "SCHOOL",
      status: "ACTIVE",
      qualificationVerified: true,
      representative: { fullName: "Hiệu trưởng Đồng Yên" },
    });

    // Run twice to assert full idempotency without duplicates
    await seedDualDemoCampaigns({ dbUri, cleanExisting: true });
    const secondRun = await seedDualDemoCampaigns({ dbUri, cleanExisting: true });

    const stillPreserved = await VerificationOrganization.findById(baselineOrg._id);
    expect(stillPreserved).not.toBeNull();

    const c1 = await ScholarshipCampaign.findOne({ title: "Tiếp bước đến trường 2026" });
    const c2 = await ScholarshipCampaign.findOne({ title: "Góp dép đến trường" });
    expect(c1).not.toBeNull();
    expect(c2).not.toBeNull();
    expect(String(c1._id)).toBe(secondRun.campaign1Id);
    expect(String(c2._id)).toBe(secondRun.campaign2Id);

    // Campaign 01 assertions
    expect(c1.verificationWorkflow).toBe("ORGANIZATION_BASED");
    expect(Number(c1.targetBudget)).toBe(30000000);
    expect(Number(c1.fundedAmount)).toBe(30000000);
    expect(Number(c1.awardAmountPerStudent)).toBe(1500000);
    expect(c1.expectedSlots).toBe(20);
    expect(c1.fundingClosed).toBe(true);
    expect(c1.applicationClosed).toBe(true);
    expect(c1.fundingReconciledAt).toBeTruthy();
    expect(Number(c1.allocatedAmount)).toBe(0);
    expect(Number(c1.usedAmount)).toBe(0);
    expect(Number(c1.refundedAmount)).toBe(0);

    const c1Recons = await ScholarshipFundingReconciliation.countDocuments({ campaignId: c1._id });
    const c1Contribs = await SponsorContribution.find({ campaignId: c1._id }).select("_id").lean();
    const c1Txns = await Transaction.countDocuments({
      relatedContributionId: { $in: c1Contribs.map((c) => c._id) },
    });
    expect(c1Recons).toBe(1);
    expect(c1Contribs.length).toBe(3);
    expect(c1Txns).toBe(3);

    const c1AppCount = await ScholarshipApplication.countDocuments({ campaignId: c1._id });
    expect(c1AppCount).toBe(25);
    expect(await Scholarship.countDocuments({ campaignId: c1._id })).toBe(0);

    const readiness = await scholarshipAwardService.getSelectionReadiness(c1._id);
    expect(readiness.canBeginSelection).toBe(true);
    expect(readiness.counts.totalApplications).toBe(25);
    expect(readiness.counts.assignedCount).toBe(25);
    expect(readiness.counts.adminAcceptedCount).toBe(25);
    expect(readiness.counts.eligibleForRankingCount).toBe(25);
    expect(readiness.counts.pendingAdminReviewCount).toBe(0);
    expect(readiness.counts.adminRevisionRequiredCount).toBe(0);

    const ranking = await scholarshipAwardService.getCandidatesAndRanking(c1._id, {});
    expect(ranking.candidates.length).toBe(25);
    expect(ranking.allocation.selectedCount).toBe(20);
    expect(ranking.allocation.waitlistCount).toBe(5);
    expect(ranking.allocation.cutoffTieDetected).toBe(false);
    const uniqueScores = new Set(ranking.candidates.map((c) => c.primaryScore));
    expect(uniqueScores.size).toBe(25);

    // Campaign 02 assertions
    expect(c2.verificationWorkflow).toBe("ORGANIZATION_BASED");
    expect(Number(c2.targetBudget)).toBe(20000000);
    expect(Number(c2.fundedAmount)).toBe(20000000);
    expect(Number(c2.awardAmountPerStudent)).toBe(2000000);
    expect(c2.expectedSlots).toBe(10);
    expect(c2.fundingClosed).toBe(true);
    expect(c2.applicationClosed).toBe(false);
    expect(c2.fundingReconciledAt).toBeTruthy();
    const daysLeft = (new Date(c2.applicationEnd).getTime() - Date.now()) / (24 * 60 * 60 * 1000);
    expect(daysLeft).toBeGreaterThan(6.9);
    expect(daysLeft).toBeLessThanOrEqual(7.1);
    expect(await ScholarshipApplication.countDocuments({ campaignId: c2._id })).toBe(0);
    expect(await Scholarship.countDocuments({ campaignId: c2._id })).toBe(0);

    const totalDemoCampaigns = await ScholarshipCampaign.countDocuments({
      title: { $in: ["Tiếp bước đến trường 2026", "Góp dép đến trường"] },
    });
    expect(totalDemoCampaigns).toBe(2);
  }, 180000);
});
