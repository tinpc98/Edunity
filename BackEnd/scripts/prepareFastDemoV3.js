/**
 * EDUNITY V3 — SAFE 5-MINUTE DEFENSE DEMO PREPARER (FIX 06)
 *
 * Strictly guarded against production / cloud / Atlas databases:
 *   - Only runs on localhost/127.0.0.1 with an explicit test/demo DB name.
 *   - Never deletes existing organizations, users, or dossiers.
 *   - Never bypasses financial reconciliation or centralized award rules.
 *
 * Usage (on local test/demo MongoDB):
 *   MONGODB_URI="mongodb://127.0.0.1:27017/edunity_demo_v3" node BackEnd/scripts/prepareFastDemoV3.js
 */

require("dotenv").config({ quiet: true });
const mongoose = require("mongoose");
const {
  User,
  ScholarshipCampaign,
  ScholarshipApplication,
  ScholarshipFundingReconciliation,
  SponsorContribution,
  VerificationOrganization,
  VerificationOrganizationMember,
} = require("../src/models");
const { hashPasswordAsync } = require("../src/utils/password");
const { toDec } = require("../src/utils/money");

const ALLOWED_LOCAL_DEMO_DBS = new Set([
  "edunity_demo_v3",
  "edunity_demo_scholarship",
  "edunity_test",
  "test",
]);

function assertSafeLocalDemoDb(uri) {
  const lower = String(uri || "").toLowerCase();
  if (process.env.NODE_ENV === "production") {
    throw new Error("[BLOCKED] Refusing to run demo script with NODE_ENV=production.");
  }
  if (
    lower.includes("mongodb+srv://") ||
    lower.includes(".mongodb.net") ||
    lower.includes(".aws.") ||
    lower.includes(".azure.") ||
    lower.includes("cluster")
  ) {
    throw new Error("[BLOCKED] Refusing to run demo script against cloud/Atlas cluster.");
  }
  const isLocal =
    lower.includes("127.0.0.1") || lower.includes("localhost") || lower.includes("::1");
  if (!isLocal) {
    throw new Error("[BLOCKED] Demo script only runs on localhost/127.0.0.1.");
  }
  const dbName = mongoose.connection.name;
  if (!ALLOWED_LOCAL_DEMO_DBS.has(dbName)) {
    throw new Error(
      `[BLOCKED] Database "${dbName}" is not in allowed local demo DB list: ${Array.from(ALLOWED_LOCAL_DEMO_DBS).join(", ")}`
    );
  }
}

async function main() {
  const uri = process.env.DEMO_MONGODB_URI || process.env.MONGODB_URI;
  if (!uri) {
    throw new Error("Please set DEMO_MONGODB_URI or MONGODB_URI pointing to a local test DB.");
  }

  await mongoose.connect(uri);
  assertSafeLocalDemoDb(uri);

  const demoPassHash = await hashPasswordAsync("Demo@2026!");

  // 1. Admin demo account (upsert without overwriting existing)
  let admin = await User.findOne({ email: "admin.demo5m@edunity.test" });
  if (!admin) {
    admin = await User.create({
      email: "admin.demo5m@edunity.test",
      passwordHash: demoPassHash,
      role: "ADMIN",
      status: "ACTIVE",
      permissions: ["SCHOLARSHIP_FINAL_APPROVE"],
    });
  }

  // 2. Demo student account
  let student = await User.findOne({ email: "student.demo5m@edunity.test" });
  if (!student) {
    student = await User.create({
      email: "student.demo5m@edunity.test",
      passwordHash: demoPassHash,
      role: "STUDENT",
      status: "ACTIVE",
      studentProfile: {
        fullName: "Nguyễn Minh Khang (Demo)",
        phoneNumber: "0911222333",
        dateOfBirth: new Date("2009-08-20"),
        school: "THPT Thủ Dầu Một",
        grade: "GRADE_11",
      },
    });
  }

  // 3. Demo campaign (funded & reconciled realistically, ready for instant verification -> award -> publish)
  let campaign = await ScholarshipCampaign.findOne({
    title: "Học bổng Tiếp sức đến trường — Demo 5 phút",
  });
  const now = new Date();
  if (!campaign) {
    campaign = await ScholarshipCampaign.create({
      createdBy: admin._id,
      title: "Học bổng Tiếp sức đến trường — Demo 5 phút",
      description:
        "Chiến dịch mẫu phục vụ trình bày quy trình xác minh & giải ngân tập trung Edunity V3 trong 5 phút.",
      verificationWorkflow: "ORGANIZATION_BASED",
      targetBudget: toDec(10000000),
      expectedSlots: 5,
      awardAmountPerStudent: toDec(2000000),
      fundedAmount: toDec(10000000),
      refundedAmount: toDec(0),
      allocatedAmount: toDec(0),
      usedAmount: toDec(0),
      status: "OPEN_FOR_APPLICATIONS",
      fundingStatus: "CLOSED",
      isAcceptingFunding: false,
      applicationStatus: "OPEN",
      isAcceptingApplications: true,
      fundingStart: new Date(now.getTime() - 10 * 86400000),
      fundingEnd: new Date(now.getTime() - 2 * 86400000),
      applicationStart: new Date(now.getTime() - 2 * 86400000),
      applicationEnd: new Date(now.getTime() + 7 * 86400000),
      fundingReconciledAt: new Date(now.getTime() - 86400000),
      fundingReconciledBy: admin._id,
      officialSlotCount: 5,
      priorityCriteria: [
        { code: "POOR_HOUSEHOLD", label: "Hộ nghèo", points: 40, enabled: true },
        { code: "NEAR_POOR_HOUSEHOLD", label: "Hộ cận nghèo", points: 25, enabled: true },
        { code: "REMOTE_AREA", label: "Vùng sâu, vùng xa", points: 20, enabled: true },
        { code: "ORPHANED", label: "Mồ côi cha mẹ", points: 30, enabled: true },
      ],
      priorityPolicyVersion: 1,
    });

    await SponsorContribution.create({
      campaignId: campaign._id,
      amount: toDec(10000000),
      status: "PAID",
      donorType: "GUEST",
      donorName: "Nhà hảo tâm Demo Edunity",
      paidAt: new Date(now.getTime() - 5 * 86400000),
      paymentMethod: "PAYOS",
      orderCode: Math.floor(100000000 + Math.random() * 899999999),
    });

    await ScholarshipFundingReconciliation.create({
      campaignId: campaign._id,
      reconciledBy: admin._id,
      reconciledAt: new Date(now.getTime() - 86400000),
      grossPaidAmount: toDec(10000000),
      refundedAmount: toDec(0),
      netFundedAmount: toDec(10000000),
      awardAmountPerStudent: toDec(2000000),
      officialSlotCount: 5,
      status: "FINALIZED",
    });
  }

  // 4. Unassigned student dossier ready for 1-click org creation + assignment demo
  let dossier = await ScholarshipApplication.findOne({
    campaignId: campaign._id,
    studentId: student._id,
  });
  if (!dossier) {
    dossier = await ScholarshipApplication.create({
      campaignId: campaign._id,
      studentId: student._id,
      applicationCode: "APP-DEMO5M-0001",
      verificationWorkflow: "ORGANIZATION_BASED",
      verificationConsent: true,
      verificationConsentAt: now,
      status: "SUBMITTED",
      submittedAt: now,
      submissionMode: "ONLINE",
      applicantInfo: {
        fullName: "Nguyễn Minh Khang (Demo)",
        dob: new Date("2009-08-20"),
        phone: "0911222333",
        email: "student.demo5m@edunity.test",
        residenceProvinceCode: "79",
        residenceProvinceName: "Hồ Chí Minh",
        residenceWardCode: "25747",
        residenceWardName: "Phường Thủ Dầu Một",
        permanentAddress: "45 Đường Yersin",
        isDisadvantaged: true,
        hardshipCategories: ["POOR_HOUSEHOLD", "REMOTE_AREA"],
      },
      schoolInfo: {
        schoolName: "THPT Thủ Dầu Một",
        gradeLevel: "GRADE_11",
        className: "11A1",
      },
      guardianInfo: {
        fullName: "Nguyễn Văn Thành",
        relationship: "FATHER",
        phone: "0988111222",
      },
      isDisadvantaged: true,
      hardshipCategories: ["POOR_HOUSEHOLD", "REMOTE_AREA"],
      hasPovertyCertificate: false,
      statement: "Em mong muốn nhận học bổng để trang trải chi phí học tập năm học mới.",
      screeningResult: { scoreStatus: "UNSCORED", layer2Score: null, priorityCriteria: [] },
    });
  }

  // 5. Optional multi-staff org (1 MANAGER + 1 STAFF) to prove multi-staff orgs still work
  let multiOrg = await VerificationOrganization.findOne({ code: "VO-DEMO5M-MULTI" });
  if (!multiOrg) {
    multiOrg = await VerificationOrganization.create({
      code: "VO-DEMO5M-MULTI",
      name: "UBND Phường Bến Nghé (Demo nhiều nhân sự)",
      type: "LOCAL_AUTHORITY",
      provinceCode: "79",
      provinceName: "Hồ Chí Minh",
      status: "ACTIVE",
      qualificationVerified: true,
      qualificationBasis: "ADMIN_CONFIRMED_APPROVAL",
      qualificationVerifiedAt: now,
      qualificationVerifiedBy: admin._id,
      activatedAt: now,
      activatedBy: admin._id,
      createdBy: admin._id,
      scopes: [
        {
          scopeType: "RESIDENCE",
          coverage: "ENTIRE_PROVINCE",
          provinceCode: "79",
          provinceName: "Hồ Chí Minh",
          status: "ACTIVE",
          createdBy: admin._id,
        },
      ],
    });

    for (const acc of [
      { email: "manager.multi.demo5m@edunity.test", fullName: "Trần Trưởng Nhóm (Demo)", role: "MANAGER" },
      { email: "staff.multi.demo5m@edunity.test", fullName: "Lê Chuyên Viên (Demo)", role: "STAFF" },
    ]) {
      let u = await User.findOne({ email: acc.email });
      if (!u) {
        u = await User.create({
          email: acc.email,
          passwordHash: demoPassHash,
          role: "VERIFIER",
          status: "ACTIVE",
          mustChangePassword: false,
          verifierProfile: { fullName: acc.fullName },
        });
      }
      await VerificationOrganizationMember.findOneAndUpdate(
        { organizationId: multiOrg._id, userId: u._id },
        {
          organizationId: multiOrg._id,
          userId: u._id,
          memberRole: acc.role,
          status: "ACTIVE",
          joinedAt: now,
          invitedBy: admin._id,
        },
        { upsert: true }
      );
    }
  }

  console.log("✅ 5-minute Demo Data Ready (Local Test DB Only):", {
    database: mongoose.connection.name,
    campaignId: String(campaign._id),
    campaignTitle: campaign.title,
    dossierCode: dossier.applicationCode,
    accounts: {
      admin: "admin.demo5m@edunity.test / Demo@2026!",
      student: "student.demo5m@edunity.test / Demo@2026!",
      multiOrgManager: "manager.multi.demo5m@edunity.test / Demo@2026!",
      multiOrgStaff: "staff.multi.demo5m@edunity.test / Demo@2026!",
    },
  });

  await mongoose.disconnect();
}

main().catch((err) => {
  console.error(err.message || err);
  process.exit(1);
});
