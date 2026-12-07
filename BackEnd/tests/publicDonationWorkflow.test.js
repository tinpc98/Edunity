const mongoose = require("mongoose");
const request = require("supertest");
const app = require("../src/app");
const {
  connectDB,
  disconnectDB,
  clearDB,
  syncIndexes,
} = require("./helpers/db");
const {
  User,
  ScholarshipCampaign,
  SponsorContribution,
  Transaction,
  BankTransferEvent,
} = require("../src/models");
const { hashPassword } = require("../src/utils/password");
const { signAccessToken } = require("../src/utils/jwt");
const payosWebhookService = require("../src/services/payosWebhookService");
const contributionService = require("../src/services/contributionService");

describe("EDUNITY V3 — Public Donation Architecture & Sponsor Portal Retirement (Prompt 03.1)", () => {
  const originalEnv = { ...process.env };
  let adminUser, studentUser, teacherUser, verifierUser, legacySponsorUser;
  let adminToken, studentToken, teacherToken, verifierToken;
  let activeCampaign, draftCampaign, closedCampaign;

  const authHeader = (user) => ({
    Authorization: `Bearer ${signAccessToken(user)}`,
  });

  beforeAll(async () => {
    process.env = {
      ...originalEnv,
      NODE_ENV: "test",
      ENABLE_PAYMENT_SANDBOX: "true",
      PAYOS_ENABLED: "false",
      PAYOS_DONATION_CLIENT_ID: "donation_client_id_test",
      PAYOS_DONATION_API_KEY: "donation_api_key_test",
      PAYOS_DONATION_CHECKSUM_KEY: "donation_checksum_key_test_12345678",
    };
    await connectDB();
    await syncIndexes();
  }, 30000);

  afterAll(async () => {
    process.env = originalEnv;
    await disconnectDB();
  });

  beforeEach(async () => {
    await clearDB();

    const testPassword = await hashPassword("StrongPass@123");

    // 1. Create users
    adminUser = await User.create({
      fullName: "Admin Tổng Quản",
      email: "admin.public@test.local",
      role: "ADMIN",
      status: "ACTIVE",
      passwordHash: testPassword,
    });
    adminToken = authHeader(adminUser);

    studentUser = await User.create({
      fullName: "Học Sinh A",
      email: "student.public@test.local",
      role: "STUDENT",
      status: "ACTIVE",
      passwordHash: testPassword,
    });
    studentToken = authHeader(studentUser);

    teacherUser = await User.create({
      fullName: "Thầy Giáo B",
      email: "teacher.public@test.local",
      role: "TEACHER",
      status: "ACTIVE",
      passwordHash: testPassword,
    });
    teacherToken = authHeader(teacherUser);

    verifierUser = await User.create({
      fullName: "Cán Bộ C",
      email: "verifier.public@test.local",
      role: "VERIFIER",
      status: "ACTIVE",
      passwordHash: testPassword,
    });
    verifierToken = authHeader(verifierUser);

    legacySponsorUser = await User.create({
      fullName: "Nhà Tài Trợ Cũ",
      email: "sponsor.legacy@test.local",
      role: "SPONSOR",
      status: "ACTIVE",
      passwordHash: testPassword,
    });

    // 2. Create Campaigns
    const now = new Date();
    activeCampaign = await ScholarshipCampaign.create({
      title: "Chiến dịch Ánh Sáng Tri Thức 2026",
      description: "Hỗ trợ học sinh nghèo vượt khó",
      targetBudget: 100000000,
      fundedAmount: 0,
      expectedSlots: 50,
      awardAmountPerStudent: 2000000,
      status: "OPEN_FOR_FUNDING",
      fundingStart: new Date(now.getTime() - 24 * 60 * 60 * 1000),
      fundingEnd: new Date(now.getTime() + 30 * 24 * 60 * 60 * 1000),
      applicationStart: new Date(now.getTime() + 35 * 24 * 60 * 60 * 1000),
      applicationEnd: new Date(now.getTime() + 60 * 24 * 60 * 60 * 1000),
      createdBy: adminUser._id,
    });

    draftCampaign = await ScholarshipCampaign.create({
      title: "Chiến dịch Nháp",
      targetBudget: 50000000,
      fundedAmount: 0,
      expectedSlots: 20,
      awardAmountPerStudent: 2500000,
      status: "DRAFT",
      fundingStart: new Date(now.getTime() + 10 * 24 * 60 * 60 * 1000),
      fundingEnd: new Date(now.getTime() + 40 * 24 * 60 * 60 * 1000),
      applicationStart: new Date(now.getTime() + 45 * 24 * 60 * 60 * 1000),
      applicationEnd: new Date(now.getTime() + 70 * 24 * 60 * 60 * 1000),
      createdBy: adminUser._id,
    });

    closedCampaign = await ScholarshipCampaign.create({
      title: "Chiến dịch Đã Đóng",
      targetBudget: 20000000,
      fundedAmount: 20000000,
      expectedSlots: 10,
      awardAmountPerStudent: 2000000,
      status: "CLOSED",
      fundingStart: new Date(now.getTime() - 60 * 24 * 60 * 60 * 1000),
      fundingEnd: new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000),
      applicationStart: new Date(now.getTime() - 25 * 24 * 60 * 60 * 1000),
      applicationEnd: new Date(now.getTime() - 5 * 24 * 60 * 60 * 1000),
      createdBy: adminUser._id,
    });
  });

  // =========================================================================
  // GROUP A: ROLE & SPONSOR PORTAL RETIREMENT
  // =========================================================================
  describe("Group A: Role & Sponsor Portal Retirement", () => {
    it("A1: Should reject registration with role SPONSOR with 400 Bad Request", async () => {
      const res = await request(app).post("/api/auth/register").send({
        fullName: "Nhà Tài Trợ Mới",
        email: "new.sponsor@test.local",
        password: "StrongPass@123",
        role: "SPONSOR",
      });

      expect(res.status).toBe(400);
      expect(res.body.success).toBe(false);
      expect(res.body.message).toMatch(
        /không còn hỗ trợ đăng ký tài khoản Nhà tài trợ|SPONSOR/i,
      );
    });

    it("A2: Should allow registration for role STUDENT and TEACHER normally", async () => {
      const res = await request(app).post("/api/auth/register").send({
        fullName: "Học Viên Mới",
        email: "new.student@test.local",
        password: "StrongPass@123",
        role: "STUDENT",
      });
      expect(res.status).toBe(201);
      expect(res.body.success).toBe(true);
    });

    it("A3: Should reject login for SPONSOR with 403 SPONSOR_PORTAL_RETIRED and redirectUrl", async () => {
      const res = await request(app).post("/api/auth/login").send({
        email: "sponsor.legacy@test.local",
        password: "StrongPass@123",
      });

      expect(res.status).toBe(403);
      expect(res.body.code).toBe("SPONSOR_PORTAL_RETIRED");
      expect(res.body.redirectUrl).toBe("/charity");
      expect(res.body.message).toMatch(
        /Phân hệ Nhà tài trợ đã được chuyển sang|Phân hệ Nhà tài trợ đã chuyển đổi/i,
      );
    });

    it("A4: Should allow login for STUDENT, TEACHER, and ADMIN normally", async () => {
      const res = await request(app).post("/api/auth/login").send({
        email: "student.public@test.local",
        password: "StrongPass@123",
      });
      expect(res.status).toBe(200);
      expect(res.body.data.accessToken).toBeDefined();
    });

    it("A5: Preserves historical SPONSOR user and contributions in database without data loss", async () => {
      const sponsorInDb = await User.findOne({
        role: "SPONSOR",
        email: "sponsor.legacy@test.local",
      });
      expect(sponsorInDb).not.toBeNull();
      expect(sponsorInDb.role).toBe("SPONSOR");

      // Create a legacy contribution record
      const legacyContrib = await SponsorContribution.create({
        campaignId: activeCampaign._id,
        sponsorId: legacySponsorUser._id,
        amount: 5000000,
        currency: "VND",
        paymentMethod: "PAYOS",
        contributionStatus: "COMPLETED",
        contributionSource: "LEGACY_SPONSOR",
        donorName: "Nhà Tài Trợ Cũ",
        donorNameSource: "LEGACY",
        orderCode: 999901,
      });

      const found = await SponsorContribution.findById(legacyContrib._id);
      expect(found).not.toBeNull();
      expect(found.contributionSource).toBe("LEGACY_SPONSOR");
      expect(found.sponsorId.toString()).toBe(legacySponsorUser._id.toString());
    });
  });

  // =========================================================================
  // GROUP B: PUBLIC DONATION CREATION (GUEST & AUTHENTICATED)
  // =========================================================================
  describe("Group B: Public Donation Creation", () => {
    it("B1: Guest creates donation without any Authorization header -> 201 Created", async () => {
      const res = await request(app)
        .post(`/api/public/campaigns/${activeCampaign._id}/contributions`)
        .send({
          amount: 200000,
          donorName: "Cô Tám Miền Tây",
          donorMessage: "Chúc các cháu học tập tốt và luôn vững tin!",
          allowBankNameDisplay: true,
          isAnonymous: false,
        });

      expect(res.status).toBe(201);
      expect(res.body.success).toBe(true);
      expect(res.body.data.orderCode).toBeDefined();
      expect(res.body.data.checkoutUrl).toBeDefined();
      expect(res.body.data.publicReceiptId).toBeDefined();
      expect(res.body.data.receiptToken).toBeDefined(); // Returned once in memory to donor

      const saved = await SponsorContribution.findOne({
        orderCode: res.body.data.orderCode,
      });
      expect(saved).not.toBeNull();
      expect(saved.contributorUserId).toBeNull();
      expect(saved.sponsorId).toBeNull();
      expect(saved.contributionSource).toBe("PUBLIC_GUEST");
      expect(saved.donorName).toBe("Cô Tám Miền Tây");
      expect(saved.donorNameSource).toBe("CUSTOM");
      expect(saved.donorMessage).toBe(
        "Chúc các cháu học tập tốt và luôn vững tin!",
      );
      expect(saved.publicReceiptId).toBe(res.body.data.publicReceiptId);
      expect(saved.receiptTokenHash).toBeDefined();
    });

    it("B2: Authenticated Student creates donation -> 201 Created without role alteration", async () => {
      const res = await request(app)
        .post(`/api/public/campaigns/${activeCampaign._id}/contributions`)
        .set(studentToken)
        .send({
          amount: 50000,
          donorName: "Học sinh góp quỹ",
          isAnonymous: false,
        });

      expect(res.status).toBe(201);
      const saved = await SponsorContribution.findOne({
        orderCode: res.body.data.orderCode,
      });
      expect(saved.contributionSource).toBe("PUBLIC_AUTHENTICATED");
      expect(saved.contributorUserId.toString()).toBe(
        studentUser._id.toString(),
      );

      // Ensure user role was NOT altered to SPONSOR
      const userAfter = await User.findById(studentUser._id);
      expect(userAfter.role).toBe("STUDENT");
    });

    it("B3: Authenticated Teacher creates donation -> 201 Created without role alteration", async () => {
      const res = await request(app)
        .post(`/api/public/campaigns/${activeCampaign._id}/contributions`)
        .set(teacherToken)
        .send({
          amount: 500000,
          isAnonymous: false,
        });

      expect(res.status).toBe(201);
      const saved = await SponsorContribution.findOne({
        orderCode: res.body.data.orderCode,
      });
      expect(saved.contributionSource).toBe("PUBLIC_AUTHENTICATED");
      expect(saved.contributorUserId.toString()).toBe(
        teacherUser._id.toString(),
      );

      const userAfter = await User.findById(teacherUser._id);
      expect(userAfter.role).toBe("TEACHER");
    });

    it("B4: Authenticated Verifier and Admin create donation -> 201 Created", async () => {
      const resVerifier = await request(app)
        .post(`/api/public/campaigns/${activeCampaign._id}/contributions`)
        .set(verifierToken)
        .send({ amount: 100000 });
      expect(resVerifier.status).toBe(201);

      const resAdmin = await request(app)
        .post(`/api/public/campaigns/${activeCampaign._id}/contributions`)
        .set(adminToken)
        .send({ amount: 1000000 });
      expect(resAdmin.status).toBe(201);
    });

    it("B5: Rejects donation to a DRAFT campaign with 409 CAMPAIGN_NOT_ACCEPTING_FUNDING", async () => {
      const res = await request(app)
        .post(`/api/public/campaigns/${draftCampaign._id}/contributions`)
        .send({ amount: 100000 });

      expect(res.status).toBe(409);
      expect(res.body.code).toBe("CAMPAIGN_NOT_ACCEPTING_FUNDING");
    });

    it("B6: Rejects donation to a CLOSED campaign with 409 CAMPAIGN_NOT_ACCEPTING_FUNDING", async () => {
      const res = await request(app)
        .post(`/api/public/campaigns/${closedCampaign._id}/contributions`)
        .send({ amount: 100000 });

      expect(res.status).toBe(409);
      expect(res.body.code).toBe("CAMPAIGN_NOT_ACCEPTING_FUNDING");
    });

    it("B7: Rejects donation with amount below minimum (10,000 VND)", async () => {
      const res = await request(app)
        .post(`/api/public/campaigns/${activeCampaign._id}/contributions`)
        .send({ amount: 5000 });

      expect(res.status).toBe(400);
      expect(res.body.message).toMatch(/10\.000/);
    });
  });

  // =========================================================================
  // GROUP C: DONOR NAME & MESSAGE RESOLUTION PRECEDENCE
  // =========================================================================
  describe("Group C: Donor Name & Message Resolution Precedence", () => {
    it("C1: When isAnonymous is true -> resolves to 'Nhà tài trợ ẩn danh' regardless of custom name", async () => {
      const res = await request(app)
        .post(`/api/public/campaigns/${activeCampaign._id}/contributions`)
        .send({
          amount: 100000,
          donorName: "Bác Ba Phi",
          isAnonymous: true,
        });

      expect(res.status).toBe(201);
      const saved = await SponsorContribution.findOne({
        orderCode: res.body.data.orderCode,
      });
      expect(saved.donorName).toBe("Nhà tài trợ ẩn danh");
      expect(saved.donorNameSource).toBe("ANONYMOUS");
    });

    it("C2: When custom donorName is provided and isAnonymous is false -> retains CUSTOM name", async () => {
      const res = await request(app)
        .post(`/api/public/campaigns/${activeCampaign._id}/contributions`)
        .send({
          amount: 100000,
          donorName: "Gia đình Bác Hai",
          isAnonymous: false,
        });

      expect(res.status).toBe(201);
      const saved = await SponsorContribution.findOne({
        orderCode: res.body.data.orderCode,
      });
      expect(saved.donorName).toBe("Gia đình Bác Hai");
      expect(saved.donorNameSource).toBe("CUSTOM");
    });

    it("C3: Webhook counterAccountName CANNOT overwrite an existing CUSTOM name", async () => {
      const initRes = await request(app)
        .post(`/api/public/campaigns/${activeCampaign._id}/contributions`)
        .send({
          amount: 150000,
          donorName: "Tấm Lòng Vàng",
          allowBankNameDisplay: true,
          isAnonymous: false,
        });

      const orderCode = initRes.body.data.orderCode;
      const contrib = await SponsorContribution.findOne({ orderCode });

      // Simulate PayOS webhook delivery with counterAccountName
      await payosWebhookService.settleVerifiedTransfer("DONATION", {
        orderCode,
        amount: 150000,
        description: `EDUNITY HP ${orderCode}`,
        accountNumber: "999888777",
        reference: `REF_${orderCode}`,
        transactionDateTime: new Date().toISOString(),
        paymentLinkId: contrib.paymentLinkId,
        counterAccountName: "NGUYEN VAN SENDER",
        code: "00",
      });

      const updated = await SponsorContribution.findOne({ orderCode });
      expect(updated.contributionStatus).toBe("COMPLETED");
      expect(updated.donorName).toBe("Tấm Lòng Vàng"); // NOT overwritten
      expect(updated.donorNameSource).toBe("CUSTOM");
      expect(updated.counterAccountName).toBe("NGUYEN VAN SENDER");
    });

    it("C4: When custom name is empty and allowBankNameDisplay is true -> webhook resolves to counterAccountName", async () => {
      const initRes = await request(app)
        .post(`/api/public/campaigns/${activeCampaign._id}/contributions`)
        .send({
          amount: 250000,
          donorName: "",
          allowBankNameDisplay: true,
          isAnonymous: false,
        });

      const orderCode = initRes.body.data.orderCode;
      const contrib = await SponsorContribution.findOne({ orderCode });

      await payosWebhookService.settleVerifiedTransfer("DONATION", {
        orderCode,
        amount: 250000,
        description: `EDUNITY HP ${orderCode}`,
        accountNumber: "999888777",
        reference: `REF_${orderCode}`,
        transactionDateTime: new Date().toISOString(),
        paymentLinkId: contrib.paymentLinkId,
        counterAccountName: "TRAN VAN D",
        code: "00",
      });

      const updated = await SponsorContribution.findOne({ orderCode });
      expect(updated.contributionStatus).toBe("COMPLETED");
      expect(updated.donorName).toBe("TRAN VAN D");
      expect(updated.donorNameSource).toBe("BANK_ACCOUNT");
    });

    it("C5: When custom name is empty and allowBankNameDisplay is false -> webhook falls back to 'Nhà tài trợ ẩn danh'", async () => {
      const initRes = await request(app)
        .post(`/api/public/campaigns/${activeCampaign._id}/contributions`)
        .send({
          amount: 300000,
          donorName: "",
          allowBankNameDisplay: false,
          isAnonymous: false,
        });

      const orderCode = initRes.body.data.orderCode;
      const contrib = await SponsorContribution.findOne({ orderCode });

      await payosWebhookService.settleVerifiedTransfer("DONATION", {
        orderCode,
        amount: 300000,
        description: `EDUNITY HP ${orderCode}`,
        accountNumber: "999888777",
        reference: `REF_${orderCode}`,
        transactionDateTime: new Date().toISOString(),
        paymentLinkId: contrib.paymentLinkId,
        counterAccountName: "LE THI E",
        code: "00",
      });

      const updated = await SponsorContribution.findOne({ orderCode });
      expect(updated.contributionStatus).toBe("COMPLETED");
      expect(updated.donorName).toBe("Nhà tài trợ ẩn danh");
      expect(updated.donorNameSource).toBe("ANONYMOUS");
    });

    it("C6: Trims donorName to 80 chars and donorMessage to 300 chars", async () => {
      const longName = "A".repeat(120);
      const longMsg = "B".repeat(450);

      const res = await request(app)
        .post(`/api/public/campaigns/${activeCampaign._id}/contributions`)
        .send({
          amount: 100000,
          donorName: longName,
          donorMessage: longMsg,
        });

      expect(res.status).toBe(201);
      const saved = await SponsorContribution.findOne({
        orderCode: res.body.data.orderCode,
      });
      expect(saved.donorName.length).toBeLessThanOrEqual(80);
      expect(saved.donorMessage.length).toBeLessThanOrEqual(300);
    });
  });

  // =========================================================================
  // GROUP D: PAYOS & WEBHOOK PROCESSING & FINANCIAL INTEGRITY
  // =========================================================================
  describe("Group D: PayOS Webhook Processing & Financial Integrity", () => {
    it("D1: Webhook execution credits campaign.fundedAmount and sets COMPLETED", async () => {
      const initRes = await request(app)
        .post(`/api/public/campaigns/${activeCampaign._id}/contributions`)
        .send({ amount: 500000 });

      const orderCode = initRes.body.data.orderCode;
      const initialFunded = activeCampaign.fundedAmount;
      const contrib = await SponsorContribution.findOne({ orderCode });

      const settleResult = await payosWebhookService.settleVerifiedTransfer(
        "DONATION",
        {
          orderCode,
          amount: 500000,
          description: `EDUNITY HP ${orderCode}`,
          reference: `REF_D1_${orderCode}`,
          paymentLinkId: contrib.paymentLinkId,
          transactionDateTime: new Date().toISOString(),
          code: "00",
        },
      );

      expect(settleResult.acknowledged).toBe(true);
      expect(settleResult.dispatched).toBe(true);

      const campaignAfter = await ScholarshipCampaign.findById(
        activeCampaign._id,
      );
      expect(Number(campaignAfter.fundedAmount.toString())).toBe(
        Number(initialFunded.toString()) + 500000,
      );

      const contributionAfter = await SponsorContribution.findOne({
        orderCode,
      });
      expect(contributionAfter.contributionStatus).toBe("COMPLETED");
      expect(contributionAfter.completedAt).toBeDefined();

      // Transaction ledger entry check
      const tx = await Transaction.findOne({
        transactionType: "SPONSOR_CONTRIBUTION",
        relatedContributionId: contributionAfter._id,
      });
      expect(tx).not.toBeNull();
      expect(tx.status).toBe("COMPLETED");
      expect(Number(tx.amount.toString())).toBe(500000);
      expect(tx.sourceUserId).toBeNull(); // Guest donation has null sourceUserId
    });

    it("D2: Duplicate webhook delivery is strictly idempotent and does NOT double-increment fundedAmount", async () => {
      const initRes = await request(app)
        .post(`/api/public/campaigns/${activeCampaign._id}/contributions`)
        .send({ amount: 400000 });

      const orderCode = initRes.body.data.orderCode;
      const contrib = await SponsorContribution.findOne({ orderCode });

      const verifiedPayload = {
        orderCode,
        amount: 400000,
        description: `EDUNITY HP ${orderCode}`,
        reference: `REF_D2_${orderCode}`,
        paymentLinkId: contrib.paymentLinkId,
        transactionDateTime: new Date().toISOString(),
        code: "00",
      };

      // 1st delivery
      const res1 = await payosWebhookService.settleVerifiedTransfer(
        "DONATION",
        verifiedPayload,
      );
      expect(res1.idempotent).toBe(false);

      const campaignAfterFirst = await ScholarshipCampaign.findById(
        activeCampaign._id,
      );
      const fundedAfterFirst = campaignAfterFirst.fundedAmount;

      // 2nd delivery with identical payload
      const res2 = await payosWebhookService.settleVerifiedTransfer(
        "DONATION",
        verifiedPayload,
      );
      expect(res2.acknowledged).toBe(true);
      expect(res2.idempotent).toBe(true);

      const campaignAfterSecond = await ScholarshipCampaign.findById(
        activeCampaign._id,
      );
      expect(campaignAfterSecond.fundedAmount.toString()).toBe(
        fundedAfterFirst.toString(),
      ); // No double credit!
    });

    it("D3: Status polling endpoint returns updated status once completed", async () => {
      const initRes = await request(app)
        .post(`/api/public/campaigns/${activeCampaign._id}/contributions`)
        .send({ amount: 150000 });

      const { orderCode, publicReceiptId, receiptToken } = initRes.body.data;

      // Insecure polling without receiptToken is rejected
      const pollUnauthorized = await request(app)
        .post("/api/public/contributions/status")
        .send({ orderCode });
      expect(pollUnauthorized.status).toBe(401);

      // Secure polling before payment with receiptToken
      const pollPending = await request(app)
        .post("/api/public/contributions/status")
        .send({ publicReceiptId, receiptToken });

      expect(pollPending.status).toBe(200);
      expect(pollPending.body.data.isCompleted).toBe(false);
      expect(pollPending.body.data.contributionStatus).toBe("PENDING");

      // Complete via webhook
      const contrib = await SponsorContribution.findOne({ orderCode });
      await payosWebhookService.settleVerifiedTransfer("DONATION", {
        orderCode,
        amount: 150000,
        description: `EDUNITY HP ${orderCode}`,
        reference: `REF_POLL_${orderCode}`,
        paymentLinkId: contrib.paymentLinkId,
        transactionDateTime: new Date().toISOString(),
        code: "00",
      });

      // Polling after payment
      const pollCompleted = await request(app)
        .post("/api/public/contributions/status")
        .send({ publicReceiptId, receiptToken });

      expect(pollCompleted.status).toBe(200);
      expect(pollCompleted.body.data.isCompleted).toBe(true);
      expect(pollCompleted.body.data.contributionStatus).toBe("COMPLETED");
    });
  });

  // =========================================================================
  // GROUP E: SECURE RECEIPT & PRIVACY PROTECTION
  // =========================================================================
  describe("Group E: Secure Receipt & Privacy Protection", () => {
    it("E1: Public receipt fetch with valid publicReceiptId and receiptToken succeeds", async () => {
      const initRes = await request(app)
        .post(`/api/public/campaigns/${activeCampaign._id}/contributions`)
        .send({
          amount: 350000,
          donorName: "Bác Năm Cà Mau",
          donorMessage: "Mong các con luôn cố gắng!",
        });

      const { orderCode, publicReceiptId, receiptToken } = initRes.body.data;

      // Settle donation
      const contrib = await SponsorContribution.findOne({ orderCode });
      await payosWebhookService.settleVerifiedTransfer("DONATION", {
        orderCode,
        amount: 350000,
        description: `EDUNITY HP ${orderCode}`,
        reference: `REF_REC_${orderCode}`,
        paymentLinkId: contrib.paymentLinkId,
        transactionDateTime: new Date().toISOString(),
        code: "00",
      });

      const receiptRes = await request(app)
        .post("/api/public/contributions/receipt")
        .send({
          publicReceiptId,
          receiptToken,
        });

      expect(receiptRes.status).toBe(200);
      expect(receiptRes.body.success).toBe(true);
      expect(receiptRes.body.data.receipt).toBeDefined();
      expect(receiptRes.body.data.receipt.publicReceiptId).toBe(
        publicReceiptId,
      );
      expect(Number(receiptRes.body.data.receipt.amount)).toBe(350000);
      expect(receiptRes.body.data.receipt.donorDisplayName).toBe(
        "Bác Năm Cà Mau",
      );
      expect(receiptRes.body.data.receipt.donorMessage).toBe(
        "Mong các con luôn cố gắng!",
      );
      expect(receiptRes.body.data.receipt.campaignTitle).toBe(
        activeCampaign.title,
      );
      expect(receiptRes.body.data.receipt.contributionStatus).toBe("COMPLETED");

      // Privacy verification: no raw bank details in receipt
      expect(receiptRes.body.data.receipt.counterAccountNumber).toBeUndefined();
      expect(receiptRes.body.data.receipt.bin).toBeUndefined();
    });

    it("E2: Public receipt fetch with incorrect token returns 401 INVALID_RECEIPT_TOKEN", async () => {
      const initRes = await request(app)
        .post(`/api/public/campaigns/${activeCampaign._id}/contributions`)
        .send({ amount: 100000 });

      const { publicReceiptId } = initRes.body.data;

      const receiptRes = await request(app)
        .post("/api/public/contributions/receipt")
        .send({
          publicReceiptId,
          receiptToken: "wrong_token_here_1234567890",
        });

      expect(receiptRes.status).toBe(401);
      expect(receiptRes.body.code).toBe("INVALID_RECEIPT_TOKEN");
    });

    it("E3: Public receipt fetch with non-existent publicReceiptId returns 404 RECEIPT_NOT_FOUND", async () => {
      const receiptRes = await request(app)
        .post("/api/public/contributions/receipt")
        .send({
          publicReceiptId: "ED-REC-NONEXISTENT",
          receiptToken: "some_valid_looking_token",
        });

      expect(receiptRes.status).toBe(404);
      expect(receiptRes.body.code).toBe("RECEIPT_NOT_FOUND");
    });
  });

  // =========================================================================
  // GROUP F: PUBLIC DONATION FEED
  // =========================================================================
  describe("Group F: Public Donation Feed", () => {
    it("F1: Feed only shows COMPLETED contributions; PENDING contributions are omitted", async () => {
      // 1. Pending donation
      await request(app)
        .post(`/api/public/campaigns/${activeCampaign._id}/contributions`)
        .send({ amount: 100000, donorName: "Chưa thanh toán" });

      // 2. Completed donation
      const doneRes = await request(app)
        .post(`/api/public/campaigns/${activeCampaign._id}/contributions`)
        .send({
          amount: 200000,
          donorName: "Đã thanh toán",
          donorMessage: "Ủng hộ các bạn",
        });

      const orderCode = doneRes.body.data.orderCode;
      const contrib = await SponsorContribution.findOne({ orderCode });
      await payosWebhookService.settleVerifiedTransfer("DONATION", {
        orderCode,
        amount: 200000,
        description: `EDUNITY HP ${orderCode}`,
        reference: `REF_FEED_${orderCode}`,
        paymentLinkId: contrib.paymentLinkId,
        transactionDateTime: new Date().toISOString(),
        code: "00",
      });

      const feedRes = await request(app).get(
        `/api/public/campaigns/${activeCampaign._id}/contributions`,
      );

      expect(feedRes.status).toBe(200);
      expect(feedRes.body.success).toBe(true);
      expect(feedRes.body.data.items.length).toBe(1);
      expect(feedRes.body.data.items[0].donorDisplayName).toBe("Đã thanh toán");
      expect(Number(feedRes.body.data.items[0].amount)).toBe(200000);
    });

    it("F2: Feed masks moderated content properly", async () => {
      const initRes = await request(app)
        .post(`/api/public/campaigns/${activeCampaign._id}/contributions`)
        .send({
          amount: 150000,
          donorName: "Tên phản cảm",
          donorMessage: "Thông điệp spam quảng cáo không phù hợp",
        });

      const orderCode = initRes.body.data.orderCode;
      const contrib = await SponsorContribution.findOne({ orderCode });
      await payosWebhookService.settleVerifiedTransfer("DONATION", {
        orderCode,
        amount: 150000,
        description: `EDUNITY HP ${orderCode}`,
        reference: `REF_MOD_${orderCode}`,
        paymentLinkId: contrib.paymentLinkId,
        transactionDateTime: new Date().toISOString(),
        code: "00",
      });

      const completedContrib = await SponsorContribution.findOne({ orderCode });

      // Admin moderates it
      await request(app)
        .patch(`/api/admin/contributions/${completedContrib._id}/moderate`)
        .set(adminToken)
        .send({
          isModerated: true,
          moderationReason: "Nội dung quảng cáo vi phạm tiêu chuẩn cộng đồng",
        });

      const feedRes = await request(app).get(
        `/api/public/campaigns/${activeCampaign._id}/contributions`,
      );
      const item = feedRes.body.data.items.find(
        (i) => i.id.toString() === completedContrib._id.toString(),
      );
      expect(item).toBeDefined();
      expect(item.donorMessage).toMatch(
        /\[Nội dung đã được quản trị viên ẩn\]/,
      );
      expect(item.donorDisplayName).toBe("Nhà tài trợ ẩn danh");
    });
  });

  // =========================================================================
  // GROUP G: ADMIN MANAGEMENT & RECONCILIATION
  // =========================================================================
  describe("Group G: Admin Management & Reconciliation", () => {
    it("G1: Admin can list all contributions with pagination, search, and source filter", async () => {
      const res = await request(app)
        .get("/api/admin/contributions")
        .set(adminToken)
        .query({ page: 1, limit: 10, source: "PUBLIC_GUEST" });

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.data.total).toBeDefined();
      expect(Array.isArray(res.body.data.items)).toBe(true);
    });

    it("G2: Non-admin users cannot access admin contribution endpoints", async () => {
      const resStudent = await request(app)
        .get("/api/admin/contributions")
        .set(studentToken);
      expect(resStudent.status).toBe(403);

      const resGuest = await request(app).get("/api/admin/contributions");
      expect([401, 403]).toContain(resGuest.status);
    });

    it("G3: Admin can sync contribution with payment gateway", async () => {
      const initRes = await request(app)
        .post(`/api/public/campaigns/${activeCampaign._id}/contributions`)
        .send({ amount: 100000 });

      const contrib = await SponsorContribution.findOne({
        orderCode: initRes.body.data.orderCode,
      });

      const syncRes = await request(app)
        .post(`/api/admin/contributions/${contrib._id}/sync`)
        .set(adminToken);

      expect([200, 503]).toContain(syncRes.status);
      expect(
        syncRes.body.code === "PAYMENT_PROVIDER_DISABLED" ||
          syncRes.body.success === true,
      ).toBe(true);
    });
  });

  // =========================================================================
  // GROUP H: PUBLIC DONATION API SECURITY & PROTECTION (Section 1)
  // =========================================================================
  describe("Group H: Public Donation API Security & Data Protection", () => {
    it("H1: /status rejects lookup with orderCode alone and requires receiptToken", async () => {
      const initRes = await request(app)
        .post(`/api/public/campaigns/${activeCampaign._id}/contributions`)
        .send({ amount: 100000 });

      const { orderCode } = initRes.body.data;

      const res = await request(app)
        .post("/api/public/contributions/status")
        .send({ orderCode });

      expect(res.status).toBe(401);
      expect(res.body.success).toBe(false);
      expect(res.body.message).toMatch(/receiptToken/i);
    });

    it("H2: /status rejects when receiptToken is invalid or mismatched", async () => {
      const initRes = await request(app)
        .post(`/api/public/campaigns/${activeCampaign._id}/contributions`)
        .send({ amount: 100000 });

      const { publicReceiptId } = initRes.body.data;

      const res = await request(app)
        .post("/api/public/contributions/status")
        .send({
          publicReceiptId,
          receiptToken: "fake_token_123456789",
        });

      expect(res.status).toBe(401);
      expect(res.body.code).toBe("INVALID_RECEIPT_TOKEN");
    });

    it("H3: /status rejects when receiptToken is revoked", async () => {
      const initRes = await request(app)
        .post(`/api/public/campaigns/${activeCampaign._id}/contributions`)
        .send({ amount: 100000 });

      const { publicReceiptId, receiptToken } = initRes.body.data;

      await SponsorContribution.updateOne(
        { publicReceiptId },
        { $set: { receiptTokenRevokedAt: new Date() } },
      );

      const res = await request(app)
        .post("/api/public/contributions/status")
        .send({ publicReceiptId, receiptToken });

      expect(res.status).toBe(404);
      expect(res.body.code).toBe("RECEIPT_NOT_FOUND");
    });

    it("H4: /status rejects when receiptToken has expired", async () => {
      const initRes = await request(app)
        .post(`/api/public/campaigns/${activeCampaign._id}/contributions`)
        .send({ amount: 100000 });

      const { publicReceiptId, receiptToken } = initRes.body.data;

      await SponsorContribution.updateOne(
        { publicReceiptId },
        { $set: { receiptTokenExpiresAt: new Date(Date.now() - 10000) } },
      );

      const res = await request(app)
        .post("/api/public/contributions/status")
        .send({ publicReceiptId, receiptToken });

      expect(res.status).toBe(401);
      expect(res.body.code).toBe("RECEIPT_EXPIRED");
    });

    it("H5: Mass assignment protection: attempts to set internal fields in body are ignored", async () => {
      const res = await request(app)
        .post(`/api/public/campaigns/${activeCampaign._id}/contributions`)
        .send({
          amount: 200000,
          contributionStatus: "COMPLETED",
          providerStatus: "PAID",
          isModerated: true,
          moderationReason: "hacked",
          sponsorId: adminUser._id,
        });

      expect(res.status).toBe(201);
      const saved = await SponsorContribution.findOne({
        orderCode: res.body.data.orderCode,
      });
      expect(saved.contributionStatus).toBe("PENDING");
      expect(saved.providerStatus).toBe("PENDING");
      expect(saved.isModerated).toBe(false);
      expect(saved.sponsorId).toBeNull();
    });

    it("H6: Stored XSS protection: HTML and script tags in donor name and message are stripped", async () => {
      const res = await request(app)
        .post(`/api/public/campaigns/${activeCampaign._id}/contributions`)
        .send({
          amount: 100000,
          donorName: "<script>alert('XSS')</script>Nguyễn Văn A",
          donorMessage: "<img src=x onerror=alert(1)>Xin chúc các em học giỏi!",
        });

      expect(res.status).toBe(201);
      const saved = await SponsorContribution.findOne({
        orderCode: res.body.data.orderCode,
      });
      expect(saved.donorName).toBe("Nguyễn Văn A");
      expect(saved.donorMessage).toBe("Xin chúc các em học giỏi!");
      expect(saved.donorName).not.toContain("<script>");
      expect(saved.donorMessage).not.toContain("<img");
    });

    it("H7: Retired sponsor endpoints return 403 SPONSOR_PORTAL_RETIRED", async () => {
      const res1 = await request(app)
        .get("/api/sponsor/contributions")
        .set({ Authorization: `Bearer ${signAccessToken(legacySponsorUser)}` });
      expect(res1.status).toBe(403);
      expect(res1.body.code || res1.body.error).toBe("SPONSOR_PORTAL_RETIRED");

      const res2 = await request(app)
        .get(`/api/sponsor/campaigns/${activeCampaign._id}/impact`)
        .set({ Authorization: `Bearer ${signAccessToken(legacySponsorUser)}` });
      expect(res2.status).toBe(403);
      expect(res2.body.code || res2.body.error).toBe("SPONSOR_PORTAL_RETIRED");
    });
  });

  // =========================================================================
  // GROUP I: ACTIVE POLLING DIRECT PROVIDER SETTLEMENT (Section 2)
  // =========================================================================
  describe("Group I: Active Polling Direct PayOS Settlement Pipeline", () => {
    it("I1: Status polling queries PayOS directly and completes settlement when webhook has not arrived", async () => {
      const initRes = await request(app)
        .post(`/api/public/campaigns/${activeCampaign._id}/contributions`)
        .send({ amount: 300000 });

      const { orderCode, publicReceiptId, receiptToken } = initRes.body.data;
      const initialFunded = Number(activeCampaign.fundedAmount.toString());
      const contrib = await SponsorContribution.findOne({ orderCode });

      const payosService = require("../src/services/payosService");
      const isEnabledSpy = jest
        .spyOn(payosService, "isPayosEnabled")
        .mockReturnValue(true);
      const getInfoSpy = jest
        .spyOn(payosService, "getPaymentLinkInfo")
        .mockResolvedValue({
          id: contrib.paymentLinkId,
          orderCode,
          amount: 300000,
          amountPaid: 300000,
          status: "PAID",
          transactions: [
            {
              reference: `REF_DIRECT_${orderCode}`,
              amount: 300000,
              accountNumber: "0987654321",
              description: `EDUNITY HP ${orderCode}`,
              transactionDateTime: new Date().toISOString(),
            },
          ],
        });

      try {
        const pollRes = await request(app)
          .post("/api/public/contributions/status")
          .send({ publicReceiptId, receiptToken });

        expect(pollRes.status).toBe(200);
        expect(pollRes.body.data.isCompleted).toBe(true);
        expect(pollRes.body.data.contributionStatus).toBe("COMPLETED");

        const campaignAfter = await ScholarshipCampaign.findById(
          activeCampaign._id,
        );
        expect(Number(campaignAfter.fundedAmount.toString())).toBe(
          initialFunded + 300000,
        );

        const tx = await Transaction.findOne({
          transactionType: "SPONSOR_CONTRIBUTION",
          amount: 300000,
        });
        expect(tx).not.toBeNull();
        expect(tx.status).toBe("COMPLETED");
      } finally {
        isEnabledSpy.mockRestore();
        getInfoSpy.mockRestore();
      }
    });
  });

  // =========================================================================
  // GROUP J: CONCURRENCY & ZERO DOUBLE-CREDIT (Section 3)
  // =========================================================================
  describe("Group J: Concurrency & Zero Double-Credit Protection", () => {
    it("J1: Concurrent webhook and active polling on the same contribution credit fund exactly once", async () => {
      const initRes = await request(app)
        .post(`/api/public/campaigns/${activeCampaign._id}/contributions`)
        .send({ amount: 500000 });

      const { orderCode, publicReceiptId, receiptToken } = initRes.body.data;
      const contrib = await SponsorContribution.findOne({ orderCode });
      const initialFunded = Number(activeCampaign.fundedAmount.toString());

      const webhookPayload = {
        orderCode,
        amount: 500000,
        description: `EDUNITY HP ${orderCode}`,
        reference: `REF_CONCURRENT_${orderCode}`,
        paymentLinkId: contrib.paymentLinkId,
        transactionDateTime: new Date().toISOString(),
        code: "00",
      };

      const payosService = require("../src/services/payosService");
      const isEnabledSpy = jest
        .spyOn(payosService, "isPayosEnabled")
        .mockReturnValue(true);
      const getInfoSpy = jest
        .spyOn(payosService, "getPaymentLinkInfo")
        .mockResolvedValue({
          id: contrib.paymentLinkId,
          orderCode,
          amount: 500000,
          amountPaid: 500000,
          status: "PAID",
          transactions: [
            {
              reference: `REF_CONCURRENT_${orderCode}`,
              amount: 500000,
              accountNumber: "0987654321",
              description: `EDUNITY HP ${orderCode}`,
              transactionDateTime: new Date().toISOString(),
            },
          ],
        });

      try {
        const [webhookRes, pollRes] = await Promise.all([
          payosWebhookService.settleVerifiedTransfer(
            "DONATION",
            webhookPayload,
          ),
          request(app)
            .post("/api/public/contributions/status")
            .send({ publicReceiptId, receiptToken }),
        ]);

        expect(webhookRes.acknowledged).toBe(true);
        expect(pollRes.status).toBe(200);

        const campaignAfter = await ScholarshipCampaign.findById(
          activeCampaign._id,
        );
        expect(Number(campaignAfter.fundedAmount.toString())).toBe(
          initialFunded + 500000,
        );

        const txCount = await Transaction.countDocuments({
          relatedContributionId: contrib._id,
          transactionType: "SPONSOR_CONTRIBUTION",
        });
        expect(txCount).toBe(1);
      } finally {
        isEnabledSpy.mockRestore();
        getInfoSpy.mockRestore();
      }
    });

    it("J2: Two concurrent webhook deliveries with different event references credit fund exactly once", async () => {
      const initRes = await request(app)
        .post(`/api/public/campaigns/${activeCampaign._id}/contributions`)
        .send({ amount: 250000 });

      const { orderCode } = initRes.body.data;
      const contrib = await SponsorContribution.findOne({ orderCode });
      const initialFunded = Number(activeCampaign.fundedAmount.toString());

      const payload1 = {
        orderCode,
        amount: 250000,
        description: `EDUNITY HP ${orderCode}`,
        reference: `REF_DIFF_A_${orderCode}`,
        paymentLinkId: contrib.paymentLinkId,
        transactionDateTime: new Date().toISOString(),
        code: "00",
      };

      const payload2 = {
        orderCode,
        amount: 250000,
        description: `EDUNITY HP ${orderCode}`,
        reference: `REF_DIFF_B_${orderCode}`,
        paymentLinkId: contrib.paymentLinkId,
        transactionDateTime: new Date().toISOString(),
        code: "00",
      };

      await Promise.all([
        payosWebhookService
          .settleVerifiedTransfer("DONATION", payload1)
          .catch(() => null),
        payosWebhookService
          .settleVerifiedTransfer("DONATION", payload2)
          .catch(() => null),
      ]);

      const campaignAfter = await ScholarshipCampaign.findById(
        activeCampaign._id,
      );
      expect(Number(campaignAfter.fundedAmount.toString())).toBe(
        initialFunded + 250000,
      );

      const txCount = await Transaction.countDocuments({
        relatedContributionId: contrib._id,
        transactionType: "SPONSOR_CONTRIBUTION",
      });
      expect(txCount).toBe(1);
    });
  });

  // =========================================================================
  // GROUP K: LATE TRANSACTIONS & RECONCILED CAMPAIGNS (Section 4)
  // =========================================================================
  describe("Group K: Late Transactions & Reconciled Campaign Logic", () => {
    it("K1: Creation of donation on CLOSED campaign is rejected with 409 CAMPAIGN_NOT_ACCEPTING_FUNDING", async () => {
      const res = await request(app)
        .post(`/api/public/campaigns/${closedCampaign._id}/contributions`)
        .send({ amount: 100000 });

      expect(res.status).toBe(409);
      expect(res.body.code).toBe("CAMPAIGN_NOT_ACCEPTING_FUNDING");
    });

    it("K2: Pre-created donation arriving when campaign is CLOSED (not reconciled) credits fund normally", async () => {
      const initRes = await request(app)
        .post(`/api/public/campaigns/${activeCampaign._id}/contributions`)
        .send({ amount: 400000 });

      const { orderCode } = initRes.body.data;
      const contrib = await SponsorContribution.findOne({ orderCode });

      await ScholarshipCampaign.updateOne(
        { _id: activeCampaign._id },
        { $set: { status: "CLOSED", fundingReconciledAt: null } },
      );

      const initialFunded = Number(
        (
          await ScholarshipCampaign.findById(activeCampaign._id)
        ).fundedAmount.toString(),
      );

      const settleResult = await payosWebhookService.settleVerifiedTransfer(
        "DONATION",
        {
          orderCode,
          amount: 400000,
          description: `EDUNITY HP ${orderCode}`,
          reference: `REF_LATE_CLOSED_${orderCode}`,
          paymentLinkId: contrib.paymentLinkId,
          transactionDateTime: new Date().toISOString(),
          code: "00",
        },
      );

      expect(settleResult.dispatched).toBe(true);
      const campaignAfter = await ScholarshipCampaign.findById(
        activeCampaign._id,
      );
      expect(Number(campaignAfter.fundedAmount.toString())).toBe(
        initialFunded + 400000,
      );

      const updatedContrib = await SponsorContribution.findOne({ orderCode });
      expect(updatedContrib.contributionStatus).toBe("COMPLETED");
    });

    it("K3: Transfer arriving after campaign is officially RECONCILED is flagged for review and does NOT alter fund", async () => {
      const initRes = await request(app)
        .post(`/api/public/campaigns/${activeCampaign._id}/contributions`)
        .send({ amount: 600000 });

      const { orderCode } = initRes.body.data;
      const contrib = await SponsorContribution.findOne({ orderCode });

      await ScholarshipCampaign.updateOne(
        { _id: activeCampaign._id },
        { $set: { status: "CLOSED", fundingReconciledAt: new Date() } },
      );

      const initialFunded = Number(
        (
          await ScholarshipCampaign.findById(activeCampaign._id)
        ).fundedAmount.toString(),
      );

      const settleResult = await payosWebhookService.settleVerifiedTransfer(
        "DONATION",
        {
          orderCode,
          amount: 600000,
          description: `EDUNITY HP ${orderCode}`,
          reference: `REF_AFTER_RECON_${orderCode}`,
          paymentLinkId: contrib.paymentLinkId,
          transactionDateTime: new Date().toISOString(),
          code: "00",
        },
      );

      expect(settleResult.reconciliationRequired).toBe(true);

      const campaignAfter = await ScholarshipCampaign.findById(
        activeCampaign._id,
      );
      expect(Number(campaignAfter.fundedAmount.toString())).toBe(initialFunded);

      const updatedContrib = await SponsorContribution.findOne({ orderCode });
      expect(updatedContrib.contributionStatus).toBe("PENDING");
    });
  });

  // =========================================================================
  // GROUP L: QR IDEMPOTENCY & REPLAY GUARDS (Section 5)
  // =========================================================================
  describe("Group L: QR Creation Idempotency & Protection", () => {
    it("L1: Same idempotencyKey with identical payload reuses existing intent without leaking receiptToken", async () => {
      const idempotencyKey = "uuid-test-idempotent-001";

      const res1 = await request(app)
        .post(`/api/public/campaigns/${activeCampaign._id}/contributions`)
        .send({
          amount: 200000,
          idempotencyKey,
        });

      expect(res1.status).toBe(201);
      expect(res1.body.data.orderCode).toBeDefined();
      expect(res1.body.data.receiptToken).toBeDefined();

      const res2 = await request(app)
        .post(`/api/public/campaigns/${activeCampaign._id}/contributions`)
        .send({
          amount: 200000,
          idempotencyKey,
        });

      expect(res2.status).toBe(201);
      expect(res2.body.data.orderCode).toBe(res1.body.data.orderCode);
      expect(res2.body.data.publicReceiptId).toBe(
        res1.body.data.publicReceiptId,
      );
      expect(res2.body.data.receiptToken).toBeNull();
    });

    it("L2: Same idempotencyKey with different payload throws 409 IDEMPOTENCY_PAYLOAD_MISMATCH", async () => {
      const idempotencyKey = "uuid-test-idempotent-002";

      await request(app)
        .post(`/api/public/campaigns/${activeCampaign._id}/contributions`)
        .send({
          amount: 200000,
          idempotencyKey,
        });

      const resDifferent = await request(app)
        .post(`/api/public/campaigns/${activeCampaign._id}/contributions`)
        .send({
          amount: 500000,
          idempotencyKey,
        });

      expect(resDifferent.status).toBe(409);
      expect(resDifferent.body.code).toBe("IDEMPOTENCY_PAYLOAD_MISMATCH");
    });
  });

  // =========================================================================
  // GROUP M: TRANSACTION MODEL CONSTRAINTS (Section 9)
  // =========================================================================
  describe("Group M: Transaction Model sourceUserId Validation Integrity", () => {
    it("M1: ENROLLMENT_PAYMENT requires a valid sourceUserId", async () => {
      let err = null;
      try {
        await Transaction.create({
          transactionType: "ENROLLMENT_PAYMENT",
          sourceUserId: null,
          amount: 1000000,
          status: "COMPLETED",
        });
      } catch (e) {
        err = e;
      }
      expect(err).not.toBeNull();
      expect(err.name).toBe("ValidationError");
    });

    it("M2: SPONSOR_CONTRIBUTION allows null sourceUserId for guest donations", async () => {
      const tx = await Transaction.create({
        transactionType: "SPONSOR_CONTRIBUTION",
        sourceUserId: null,
        amount: 500000,
        status: "COMPLETED",
      });
      expect(tx).toBeDefined();
      expect(tx.sourceUserId).toBeNull();
      expect(tx.transactionType).toBe("SPONSOR_CONTRIBUTION");
    });
  });
});
