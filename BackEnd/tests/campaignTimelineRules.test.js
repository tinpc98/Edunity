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
      // 30/11/2026 23:59:00 VN = 30/11/2026 16:59:00 UTC
      // 01/12/2026 00:01:00 VN = 30/11/2026 17:01:00 UTC (differ by only 2 minutes, but across calendar midnight in GMT+7)
      const fundingEndNight = new Date("2026-11-30T16:59:00.000Z");
      const appStartNextMorning = new Date("2026-11-30T17:01:00.000Z");

      const campaign = await campaignService.createCampaign(adminUser._id, {
        title: "Test Cross-Midnight Vietnam Calendar Boundary",
        targetBudget: 50_000_000,
        awardAmountPerStudent: 5_000_000,
        expectedSlots: 10,
        timelineMode: "SEQUENTIAL",
        fundingStart: new Date("2026-11-01T00:00:00.000Z"),
        fundingEnd: fundingEndNight,
        applicationStart: appStartNextMorning,
        applicationEnd: new Date("2026-12-15T00:00:00.000Z"),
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
      const pastStart = new Date(Date.now() - 5 * 24 * 3600 * 1000);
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
        fundingStart: pastStart,
        fundingEnd: futureEnd,
        applicationStart: futureAppStart,
        applicationEnd: futureAppEnd,
      });

      await campaignService.publishCampaign(adminUser._id, pausedCampaign._id);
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
    it("4.1 Allows empty priorityCriteria array ([]) without requiring priority criteria", async () => {
      const campaign = await campaignService.createCampaign(adminUser._id, {
        title: "Chiến dịch Không Dùng Tiêu Chí Ưu Tiên",
        eligibilityCriteria: "Mọi học sinh hoàn cảnh khó khăn đều có thể tham gia",
        targetBudget: 20_000_000,
        awardAmountPerStudent: 2_000_000,
        expectedSlots: 10,
        priorityCriteria: [],
      });

      expect(campaign.priorityCriteria).toEqual([]);
    });

    it("4.2 Student with hasPovertyCertificate: false can submit application without certificate upload", async () => {
      const now = new Date();
      const openAppCampaign = await campaignService.createCampaign(adminUser._id, {
        title: "Chiến dịch Đang Mở Nhận Hồ Sơ",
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

      await campaignService.publishCampaign(adminUser._id, openAppCampaign._id);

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
});
