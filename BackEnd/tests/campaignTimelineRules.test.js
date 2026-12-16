const mongoose = require("mongoose");
const { connectDB, disconnectDB, clearDB } = require("./helpers/db");
const {
  User,
  ScholarshipCampaign,
  ScholarshipApplication,
  SponsorContribution,
} = require("../src/models");
const campaignService = require("../src/services/campaignService");
const contributionService = require("../src/services/contributionService");
const scholarshipService = require("../src/services/scholarshipService");
const { hashPassword } = require("../src/utils/password");

describe("Campaign Timeline Rules & Vietnam Timezone Enforcement", () => {
  let adminUser;
  let sponsorUser;
  let studentUser;

  beforeAll(async () => {
    await connectDB();
    await clearDB();

    const hashedPassword = await hashPassword("Test@123456");

    adminUser = await User.create({
      fullName: "Admin Timeline Test",
      email: "admin.timeline@test.local",
      role: "ADMIN",
      passwordHash: hashedPassword,
      status: "ACTIVE",
    });

    sponsorUser = await User.create({
      fullName: "Sponsor Timeline Test",
      email: "sponsor.timeline@test.local",
      role: "SPONSOR",
      passwordHash: hashedPassword,
      status: "ACTIVE",
    });

    studentUser = await User.create({
      fullName: "Student Timeline Test",
      email: "student.timeline@test.local",
      role: "STUDENT",
      passwordHash: hashedPassword,
      status: "ACTIVE",
    });
  });

  afterAll(async () => {
    await clearDB();
    await disconnectDB();
  });

  describe("1. Strict Inequality & Vietnam Date Boundary Validation", () => {
    it("1.1 Rejects when fundingStart == fundingEnd", async () => {
      const sameTime = new Date("2026-11-20T10:00:00.000Z");
      await expect(
        campaignService.createCampaign(adminUser._id, {
          title: "Test Equal Funding Times",
          targetBudget: 50_000_000,
          awardAmountPerStudent: 5_000_000,
          expectedSlots: 10,
          timelineMode: "SEQUENTIAL",
          fundingStart: sameTime,
          fundingEnd: sameTime,
        })
      ).rejects.toThrow("fundingStart must be before fundingEnd");
    });

    it("1.2 Rejects when fundingStart > fundingEnd", async () => {
      await expect(
        campaignService.createCampaign(adminUser._id, {
          title: "Test Inverted Funding Times",
          targetBudget: 50_000_000,
          awardAmountPerStudent: 5_000_000,
          expectedSlots: 10,
          timelineMode: "SEQUENTIAL",
          fundingStart: new Date("2026-11-25T10:00:00.000Z"),
          fundingEnd: new Date("2026-11-20T10:00:00.000Z"),
        })
      ).rejects.toThrow("fundingStart must be before fundingEnd");
    });

    it("1.3 Rejects when fundingEnd == applicationStart", async () => {
      const sameTime = new Date("2026-11-30T17:00:00.000Z");
      await expect(
        campaignService.createCampaign(adminUser._id, {
          title: "Test Equal FundingEnd and ApplicationStart",
          targetBudget: 50_000_000,
          awardAmountPerStudent: 5_000_000,
          expectedSlots: 10,
          timelineMode: "SEQUENTIAL",
          fundingStart: new Date("2026-11-01T00:00:00.000Z"),
          fundingEnd: sameTime,
          applicationStart: sameTime,
          applicationEnd: new Date("2026-12-15T00:00:00.000Z"),
        })
      ).rejects.toThrow("applicationStart must be after fundingEnd");
    });

    it("1.4 Rejects when fundingEnd and applicationStart are on the SAME Vietnam calendar day (even with different hours)", async () => {
      // 30/11/2026 in Vietnam (UTC+7):
      // 10:00 UTC = 17:00 VN (30/11)
      // 14:00 UTC = 21:00 VN (30/11)
      const fundingEndSameDay = new Date("2026-11-30T10:00:00.000Z");
      const appStartSameDay = new Date("2026-11-30T14:00:00.000Z");

      await expect(
        campaignService.createCampaign(adminUser._id, {
          title: "Test Same Vietnam Calendar Day",
          targetBudget: 50_000_000,
          awardAmountPerStudent: 5_000_000,
          expectedSlots: 10,
          timelineMode: "SEQUENTIAL",
          fundingStart: new Date("2026-11-01T00:00:00.000Z"),
          fundingEnd: fundingEndSameDay,
          applicationStart: appStartSameDay,
          applicationEnd: new Date("2026-12-15T00:00:00.000Z"),
        })
      ).rejects.toThrow("Ngày mở nhận hồ sơ phải sau ngày kết thúc gây quỹ theo múi giờ Việt Nam");
    });

    it("1.5 Accepts when applicationStart is on the NEXT Vietnam calendar day (e.g. 30/11 23:59 VN -> 01/12 00:01 VN)", async () => {
      // Keep this boundary check future dated so it also satisfies the new
      // rule that newly created campaigns cannot begin fundraising in the past.
      const nextVietnamMidnight = new Date(Date.now() + 10 * 24 * 3600 * 1000);
      nextVietnamMidnight.setUTCHours(17, 0, 0, 0);
      const fundingEndNight = new Date(nextVietnamMidnight.getTime() - 60_000);
      const appStartNextMorning = new Date(nextVietnamMidnight.getTime() + 60_000);

      const campaign = await campaignService.createCampaign(adminUser._id, {
        title: "Test Cross-Midnight Vietnam Calendar Boundary",
        targetBudget: 50_000_000,
        awardAmountPerStudent: 5_000_000,
        expectedSlots: 10,
        timelineMode: "SEQUENTIAL",
        fundingStart: new Date(fundingEndNight.getTime() - 10 * 24 * 3600 * 1000),
        fundingEnd: fundingEndNight,
        applicationStart: appStartNextMorning,
        applicationEnd: new Date(appStartNextMorning.getTime() + 10 * 24 * 3600 * 1000),
      });

      expect(campaign).toBeDefined();
      expect(campaign.status).toBe("DRAFT");
    });

    it("1.6 Rejects when applicationStart >= applicationEnd", async () => {
      await expect(
        campaignService.createCampaign(adminUser._id, {
          title: "Test Inverted Application Period",
          targetBudget: 50_000_000,
          awardAmountPerStudent: 5_000_000,
          expectedSlots: 10,
          timelineMode: "SEQUENTIAL",
          fundingStart: new Date("2026-11-01T00:00:00.000Z"),
          fundingEnd: new Date("2026-11-15T00:00:00.000Z"),
          applicationStart: new Date("2026-12-10T00:00:00.000Z"),
          applicationEnd: new Date("2026-12-05T00:00:00.000Z"),
        })
      ).rejects.toThrow("applicationStart must be before applicationEnd");
    });
  });

  describe("2. Publishing Prior to Funding Start (Pre-launch Schedule)", () => {
    let prelaunchCampaign;

    it("2.1 Allows publishing when fundingStart is in the future: status is OPEN_FOR_FUNDING but fundingStatus is NOT_STARTED", async () => {
      const farFutureStart = new Date(Date.now() + 7 * 24 * 3600 * 1000);
      const farFutureEnd = new Date(Date.now() + 14 * 24 * 3600 * 1000);
      const farFutureAppStart = new Date(Date.now() + 20 * 24 * 3600 * 1000);
      const farFutureAppEnd = new Date(Date.now() + 30 * 24 * 3600 * 1000);

      prelaunchCampaign = await campaignService.createCampaign(adminUser._id, {
        title: "Chiến dịch Mùa hè 2027 Sắp mở",
        description: "Chiến dịch công bố trước để nhà tài trợ chuẩn bị",
        eligibilityCriteria: "Học sinh vượt khó có thành tích khá giỏi",
        targetBudget: 100_000_000,
        awardAmountPerStudent: 5_000_000,
        expectedSlots: 20,
        timelineMode: "SEQUENTIAL",
        fundingStart: farFutureStart,
        fundingEnd: farFutureEnd,
        applicationStart: farFutureAppStart,
        applicationEnd: farFutureAppEnd,
      });

      const published = await campaignService.publishCampaign(adminUser._id, prelaunchCampaign._id);
      expect(published.status).toBe("OPEN_FOR_FUNDING");

      // Verify derived operational statuses
      const rawDoc = await ScholarshipCampaign.findById(prelaunchCampaign._id);
      expect(campaignService.getFundingStatus(rawDoc)).toBe("NOT_STARTED");
      expect(campaignService.isAcceptingFunding(rawDoc)).toBe(false);
    });

    it("2.2 Rejects donation creation when funding has NOT_STARTED (HTTP 409 CAMPAIGN_NOT_ACCEPTING_FUNDING)", async () => {
      await expect(
        contributionService.createContribution(sponsorUser._id, prelaunchCampaign._id, {
          amount: 500_000,
          isAnonymous: false,
        })
      ).rejects.toThrow("Campaign is not accepting contributions");
    });

    it("2.3 Automatically accepts funding when now reaches fundingStart without requiring status change", async () => {
      const rawDoc = await ScholarshipCampaign.findById(prelaunchCampaign._id);
      const simulatedNow = new Date(new Date(prelaunchCampaign.fundingStart).getTime() + 1000);

      expect(campaignService.getFundingStatus(rawDoc, simulatedNow)).toBe("OPEN");
      expect(campaignService.isAcceptingFunding(rawDoc, simulatedNow)).toBe(true);
    });
  });

  describe("3. Resume Funding & Reopen Campaign Vietnam Date Rules", () => {
    let pausedCampaign;

    beforeAll(async () => {
      const futureStart = new Date(Date.now() + 24 * 3600 * 1000);
      const futureEnd = new Date(Date.now() + 2 * 24 * 3600 * 1000);
      const futureAppStart = new Date(Date.now() + 10 * 24 * 3600 * 1000);
      const futureAppEnd = new Date(Date.now() + 20 * 24 * 3600 * 1000);

      pausedCampaign = await campaignService.createCampaign(adminUser._id, {
        title: "Chiến dịch Tạm dừng gây quỹ",
        eligibilityCriteria: "Tiêu chí bắt buộc",
        targetBudget: 50_000_000,
        awardAmountPerStudent: 5_000_000,
        expectedSlots: 10,
        timelineMode: "SEQUENTIAL",
        fundingStart: futureStart,
        fundingEnd: futureEnd,
        applicationStart: futureAppStart,
        applicationEnd: futureAppEnd,
      });

      // Model an already running historical campaign after its valid schedule
      // was authored; new campaigns now reject a past funding start.
      const storedCampaign = await ScholarshipCampaign.findById(pausedCampaign._id);
      storedCampaign.fundingStart = new Date(Date.now() - 5 * 24 * 3600 * 1000);
      storedCampaign.status = "OPEN_FOR_FUNDING";
      await storedCampaign.save();

      await campaignService.pauseFunding(adminUser._id, pausedCampaign._id, "Tạm dừng kiểm tra kỹ thuật");
    });

    it("3.1 resumeFunding rejects if newFundingEnd is on the same Vietnam calendar day as applicationStart", async () => {
      const appStart = new Date(pausedCampaign.applicationStart);
      // Construct a newFundingEnd that is on the SAME Vietnam calendar day as applicationStart
      const sameDayNewEnd = new Date(appStart.getTime() - 2 * 3600 * 1000); // 2 hours prior

      await expect(
        campaignService.resumeFunding(adminUser._id, pausedCampaign._id, {
          newFundingEnd: sameDayNewEnd.toISOString(),
        })
      ).rejects.toThrow("Thời hạn gây quỹ mới phải kết thúc trước ngày mở nhận hồ sơ theo múi giờ Việt Nam");
    });

    it("3.2 resumeFunding accepts when newFundingEnd is on a prior Vietnam calendar day", async () => {
      const appStart = new Date(pausedCampaign.applicationStart);
      const priorDayNewEnd = new Date(appStart.getTime() - 2 * 24 * 3600 * 1000); // 2 days prior

      const resumed = await campaignService.resumeFunding(adminUser._id, pausedCampaign._id, {
        newFundingEnd: priorDayNewEnd.toISOString(),
      });
      expect(resumed.isFundingPaused).toBe(false);
      expect(resumed.fundingStatus).toBe("OPEN");
    });
  });

  describe("4. Priority Criteria and Poverty Certificate Flexibility", () => {
    it("4.1 Rejects V3 priority settings for new school nomination campaigns", async () => {
      await expect(campaignService.createCampaign(adminUser._id, {
        title: "Chiến dịch Không Dùng Tiêu Chí Ưu Tiên",
        eligibilityCriteria: "Mọi học sinh hoàn cảnh khó khăn đều có thể tham gia",
        targetBudget: 20_000_000,
        awardAmountPerStudent: 2_000_000,
        expectedSlots: 10,
        priorityCriteria: [],
      })).rejects.toMatchObject({ code: "CAMPAIGN_LEGACY_POLICY_DISABLED" });
    });

    it("4.2 Historical LEGACY_DIRECT applications can omit poverty certificates", async () => {
      const now = new Date();
      const openAppCampaign = await ScholarshipCampaign.create({
        createdBy: adminUser._id,
        status: "OPEN_FOR_FUNDING",
        title: "Chiến dịch Đang Mở Nhận Hồ Sơ",
        verificationWorkflow: "LEGACY_DIRECT",
        eligibilityCriteria: "Học sinh trung học phổ thông",
        targetBudget: 20_000_000,
        awardAmountPerStudent: 2_000_000,
        expectedSlots: 10,
        timelineMode: "SEQUENTIAL",
        fundingStart: new Date(now.getTime() - 20 * 24 * 3600 * 1000),
        fundingEnd: new Date(now.getTime() - 10 * 24 * 3600 * 1000),
        applicationStart: new Date(now.getTime() - 5 * 24 * 3600 * 1000),
        applicationEnd: new Date(now.getTime() + 15 * 24 * 3600 * 1000),
      });

      // Create application with hasPovertyCertificate = false
      const app = await scholarshipService.applyForScholarship(
        studentUser._id,
        openAppCampaign._id,
        {
          fullName: "Nguyễn Văn Không Hộ Nghèo",
          phone: "0912345678",
          dateOfBirth: "2008-05-10",
          gender: "MALE",
          schoolName: "THPT Chuyên Lê Hồng Phong",
          gradeLevel: "GRADE_11",
          academicYear: "2026-2027",
          gpa: 8.5,
          hasPovertyCertificate: false,
          residenceProvinceCode: "79",
          residenceWardCode: "25747",
          documents: [],
        }
      );

      expect(app).toBeDefined();
      expect(app.hasPovertyCertificate).toBe(false);
      expect(app.status).toBe("SUBMITTED");
    });
  });

  describe("5. School nomination timeline", () => {
    const campaignInput = (overrides = {}) => ({
      title: "Chiến dịch đề cử theo tuần tự",
      targetBudget: 20_000_000,
      awardAmountPerStudent: 2_000_000,
      expectedSlots: 10,
      fundingStart: new Date(Date.now() + 2 * 24 * 3600 * 1000),
      fundingEnd: new Date(Date.now() + 4 * 24 * 3600 * 1000),
      applicationStart: new Date(Date.now() + 6 * 24 * 3600 * 1000),
      applicationEnd: new Date(Date.now() + 10 * 24 * 3600 * 1000),
      ...overrides,
    });

    it("5.1 rejects an application window that opens before fundraising ends", async () => {
      await expect(campaignService.createCampaign(adminUser._id, campaignInput({
        applicationStart: new Date(Date.now() + 3 * 24 * 3600 * 1000),
      }))).rejects.toThrow("applicationStart must be after fundingEnd");
    });

    it("5.2 calculates expected slots from the budget and ignores client supplied slots", async () => {
      const cases = [
        [50_000_000, 1_000_000, 50],
        [50_000_000, 2_000_000, 25],
        [20_000_000, 1_500_000, 13],
      ];
      for (const [targetBudget, awardAmountPerStudent, expectedSlots] of cases) {
        const campaign = await campaignService.createCampaign(adminUser._id, campaignInput({
          targetBudget,
          awardAmountPerStudent,
          expectedSlots: 999,
        }));
        expect(campaign.expectedSlots).toBe(expectedSlots);
      }
    });

    it("5.3 rejects a budget that cannot fund one slot and a past start time", async () => {
      await expect(campaignService.createCampaign(adminUser._id, campaignInput({
        targetBudget: 1_499_999,
        awardAmountPerStudent: 1_500_000,
      }))).rejects.toThrow("sufficient for at least one scholarship slot");

      await expect(campaignService.createCampaign(adminUser._id, campaignInput({
        fundingStart: new Date(Date.now() - 60_000),
      }))).rejects.toThrow("fundingStart must not be in the past");
    });

    it("5.4 forces the sequential timeline for a new school nomination campaign", async () => {
      const campaign = await campaignService.createCampaign(adminUser._id, campaignInput({ timelineMode: "SEQUENTIAL" }));
      expect(campaign.timelineMode).toBe("SEQUENTIAL");
    });

    it("5.5 does not let Admin reopen nominations before fundraising ends", async () => {
      const now = new Date();
      const campaign = await ScholarshipCampaign.create({
        createdBy: adminUser._id,
        status: "OPEN_FOR_FUNDING",
        title: "Chiến dịch chưa kết thúc gây quỹ",
        targetBudget: 20_000_000,
        awardAmountPerStudent: 2_000_000,
        expectedSlots: 10,
        verificationWorkflow: "ORGANIZATION_BASED",
        timelineMode: "SEQUENTIAL",
        fundingStart: new Date(now.getTime() - 24 * 3600 * 1000),
        fundingEnd: new Date(now.getTime() + 24 * 3600 * 1000),
        applicationStart: new Date(now.getTime() + 48 * 3600 * 1000),
        applicationEnd: new Date(now.getTime() + 72 * 3600 * 1000),
        isApplicationPaused: true,
      });

      await expect(campaignService.resumeApplications(adminUser._id, campaign._id, {}))
        .rejects.toMatchObject({ code: "FUNDING_NOT_ENDED" });
    });
  });
});
