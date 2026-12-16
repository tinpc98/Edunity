/**
 * SEED DEMO — Nghiệp vụ Từ thiện & Học bổng Nhà trường đề cử (ORGANIZATION_BASED)
 *
 * SAFETY:
 * - Default mode is DRY-RUN (no writes). Pass --confirm to write data.
 * - Requires explicit --uri=<local-mongodb-uri> or DEMO_MONGO_URI env var.
 * - NEVER falls back to production MONGODB_URI.
 * - Strictly refuses mongodb+srv://, remote hosts, and non-demo/non-test DB names.
 * - Idempotent: safe to re-run without creating duplicate records.
 * - Never sends real email, never calls PayOS, never deletes existing data.
 *
 * USAGE:
 *   Dry-run (default):
 *     node BackEnd/scripts/seedScholarshipNominationDemo.js --uri=mongodb://127.0.0.1:27017/edunity_demo
 *   Execute (choose one mode):
 *     node BackEnd/scripts/seedScholarshipNominationDemo.js --uri=mongodb://127.0.0.1:27017/edunity_demo --mode=ready-to-nominate --confirm
 *     node BackEnd/scripts/seedScholarshipNominationDemo.js --uri=mongodb://127.0.0.1:27017/edunity_demo --mode=ready-to-review --confirm
 *     node BackEnd/scripts/seedScholarshipNominationDemo.js --uri=mongodb://127.0.0.1:27017/edunity_demo --mode=ready-to-award --confirm
 *     node BackEnd/scripts/seedScholarshipNominationDemo.js --uri=mongodb://127.0.0.1:27017/edunity_demo --mode=awarded --confirm
 */

const fs = require("fs");
const os = require("os");
const path = require("path");
const mongoose = require("mongoose");
const {
  User,
  ScholarshipCampaign,
  ScholarshipApplication,
  VerificationOrganization,
  VerificationOrganizationMember,
  VerificationBatch,
  VerificationReport,
  SponsorContribution,
  Transaction,
  Scholarship,
} = require("../src/models");
const { hashPassword } = require("../src/utils/password");
const { savePrivateFile } = require("../src/services/storageService");
const nominationService = require("../src/services/scholarshipNominationService");
const awardService = require("../src/services/scholarshipAwardService");
const verificationBatchService = require("../src/services/verificationBatchService");
const campaignService = require("../src/services/campaignService");

const DAY = 24 * 60 * 60 * 1000;
const VALID_MODES = ["ready-to-nominate", "ready-to-review", "ready-to-award", "awarded"];
const CAMPAIGN_TITLE = "[DEMO] Chắp cánh ước mơ – Học bổng nhà trường đề cử";
const DEMO_TAG = "SEED_SCHOLARSHIP_NOMINATION_DEMO_V4";
const DEMO_PASSWORD = process.env.DEMO_SEED_PASSWORD || "DemoPass@123";

const SCHOOLS = [
  {
    code: "ORG-DEMO-BINH-MINH",
    name: "THPT Demo Bình Minh",
    shortName: "THPT Bình Minh",
    quota: 8,
    managerEmail: "manager.binhminh@demo.edunity.local",
    representative: { fullName: "Nguyễn Minh Hùng (Demo)", position: "Hiệu trưởng", email: "ht.binhminh@demo.edunity.local" },
  },
  {
    code: "ORG-DEMO-HUONG-DUONG",
    name: "THPT Demo Hướng Dương",
    shortName: "THPT Hướng Dương",
    quota: 7,
    managerEmail: "manager.huongduong@demo.edunity.local",
    representative: { fullName: "Trần Thị Lan (Demo)", position: "Hiệu trưởng", email: "ht.huongduong@demo.edunity.local" },
  },
  {
    code: "ORG-DEMO-ANH-SAO",
    name: "THPT Demo Ánh Sao",
    shortName: "THPT Ánh Sao",
    quota: 5,
    managerEmail: "manager.anhsao@demo.edunity.local",
    representative: { fullName: "Lê Quốc Bảo (Demo)", position: "Hiệu trưởng", email: "ht.anhsao@demo.edunity.local" },
  },
];

const HARDSHIPS = ["POOR_HOUSEHOLD", "NEAR_POOR_HOUSEHOLD", "REMOTE_AREA", "ORPHANED"];
const LAST_NAMES = ["Nguyễn", "Trần", "Lê", "Phạm", "Hoàng", "Huỳnh", "Phan", "Vũ", "Võ", "Đặng"];
const FIRST_NAMES = ["An", "Bình", "Châu", "Dũng", "Hà", "Khánh", "Linh", "Minh", "Ngọc", "Phúc", "Quân", "Thảo", "Trang", "Uyên", "Việt"];

function buildNomineesForSchool(school, startIndex) {
  const rows = [];
  for (let i = 0; i < school.quota; i++) {
    const seq = startIndex + i + 1;
    const grade = [10, 11, 12][i % 3];
    const hardship = HARDSHIPS[(seq - 1) % HARDSHIPS.length];
    const last = LAST_NAMES[(seq - 1) % LAST_NAMES.length];
    const first = FIRST_NAMES[(seq * 3) % FIRST_NAMES.length];
    const pad = String(seq).padStart(6, "0");
    rows.push({
      fullName: `${last} Văn ${first} (Demo ${seq})`,
      dob: `${2026 - grade - 6}-0${(i % 9) + 1}-15`,
      cccd: `099208${pad}`, // Synthetic 12-digit ID, NOT a real CCCD
      email: `hs.demo.${seq}@hocsinh.demo.edunity.local`,
      phone: `090000${String(seq).padStart(4, "0")}`,
      schoolName: school.name,
      gradeLevel: String(grade),
      className: `${grade}A${(i % 3) + 1}`,
      guardianName: `Phụ huynh Demo ${seq}`,
      guardianPhone: `091000${String(seq).padStart(4, "0")}`,
      guardianRelationship: i % 2 === 0 ? "FATHER" : "MOTHER",
      hardshipCategories: hardship,
      statement: `[DỮ LIỆU GIẢ LẬP] Học sinh ${school.name} thuộc diện ${hardship}, nỗ lực vượt khó trong học tập.`,
    });
  }
  return rows;
}

function buildConfirmationPdfBuffer(schoolName, campaignTitle, nominees) {
  const lines = [
    "%PDF-1.4",
    `% DU LIEU GIA LAP - CHI DUNG KIEM THU`,
    `% Don vi: ${schoolName}`,
    `% Chien dich: ${campaignTitle}`,
    `% So hoc sinh de cu: ${nominees.length}`,
    "1 0 obj << /Type /Catalog /Pages 2 0 R >> endobj",
    "2 0 obj << /Type /Pages /Kids [3 0 R] /Count 1 >> endobj",
    "3 0 obj << /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] >> endobj",
    "trailer << /Root 1 0 R >>",
    "%%EOF",
  ];
  return Buffer.from(lines.join("\n"), "utf8");
}

function parseArgs(argv) {
  const args = { uri: process.env.DEMO_MONGO_URI || "", mode: "ready-to-nominate", confirm: false };
  for (const raw of argv) {
    if (raw.startsWith("--uri=")) args.uri = raw.slice(6).trim();
    else if (raw.startsWith("--mode=")) args.mode = raw.slice(7).trim();
    else if (raw === "--confirm") args.confirm = true;
  }
  return args;
}

function validateSafeLocalUri(uri) {
  if (!uri) {
    throw new Error("Missing MongoDB URI. Pass --uri=mongodb://127.0.0.1:27017/edunity_demo or set DEMO_MONGO_URI.");
  }
  if (/^mongodb\+srv:/i.test(uri)) {
    throw new Error("REFUSED: mongodb+srv:// (Atlas/remote) URIs are strictly forbidden.");
  }
  let parsed;
  try {
    parsed = new URL(uri);
  } catch {
    throw new Error("Invalid MongoDB URI format.");
  }
  if (!["127.0.0.1", "localhost"].includes(parsed.hostname)) {
    throw new Error(`REFUSED: Host "${parsed.hostname}" is not local (only 127.0.0.1 / localhost allowed).`);
  }
  const dbName = parsed.pathname.replace(/^\/+/, "").split("?")[0];
  if (!dbName || !/(demo|test)/i.test(dbName)) {
    throw new Error(`REFUSED: Database name "${dbName}" must contain "demo" or "test".`);
  }
  return { uri, dbName };
}

async function ensureUser({ email, role, fullName, dateOfBirth, passwordHash }) {
  let user = await User.findOne({ email });
  if (!user) {
    const profilePatch =
      role === "STUDENT"
        ? { studentProfile: { fullName, ...(dateOfBirth ? { dateOfBirth } : {}) } }
        : role === "TEACHER"
          ? { teacherProfile: { fullName, verificationStatus: "VERIFIED" } }
          : role === "SPONSOR"
            ? { sponsorProfile: { fullName } }
            : {};
    user = await User.create({
      email,
      role,
      status: "ACTIVE",
      passwordHash,
      ...profilePatch,
    });
  }
  if (role === "STUDENT" && dateOfBirth && /^hs\.demo\.\d+@hocsinh\.demo\.edunity\.local$/i.test(email)) {
    user.studentProfile = { ...(user.studentProfile?.toObject?.() || user.studentProfile || {}), fullName, dateOfBirth };
    await user.save();
  }
  return user;
}

async function seedContributions(campaign, studentDonor, teacherDonor) {
  const entries = [
    {
      key: `${DEMO_TAG}-ANON-15M`,
      amount: 15_000_000,
      isAnonymous: true,
      donorDisplayName: "Nhà hảo tâm ẩn danh (Demo)",
      contributorUserId: null,
      sponsorId: null,
    },
    {
      key: `${DEMO_TAG}-STUDENT-5M`,
      amount: 5_000_000,
      isAnonymous: false,
      donorDisplayName: "Học sinh ủng hộ (Demo)",
      contributorUserId: studentDonor._id,
      sponsorId: null,
    },
    {
      key: `${DEMO_TAG}-TEACHER-10M`,
      amount: 10_000_000,
      isAnonymous: false,
      donorDisplayName: "Giáo viên ủng hộ (Demo)",
      contributorUserId: teacherDonor._id,
      sponsorId: null,
    },
  ];

  const now = new Date();
  let total = 0;
  for (const item of entries) {
    let contrib = await SponsorContribution.findOne({ idempotencyKey: item.key });
    if (!contrib) {
      contrib = await SponsorContribution.create({
        campaignId: campaign._id,
        sponsorId: item.sponsorId,
        contributorUserId: item.contributorUserId,
        contributionSource: item.contributorUserId ? "PUBLIC_AUTHENTICATED" : "PUBLIC_GUEST",
        amount: item.amount,
        refundedAmount: 0,
        contributionStatus: "COMPLETED",
        contributedAt: now,
        completedAt: now,
        paymentReference: `DEMO-${item.key}`,
        provider: "PAYOS",
        gateway: "DEMO",
        isAnonymous: item.isAnonymous,
        donorDisplayName: item.donorDisplayName,
        donorMessage: "[DỮ LIỆU GIẢ LẬP] Đóng góp quỹ học bổng Edunity",
        idempotencyKey: item.key,
      });
    }
    const existingTx = await Transaction.findOne({
      transactionType: "SPONSOR_CONTRIBUTION",
      relatedContributionId: contrib._id,
    }).lean();
    if (!existingTx) {
      await Transaction.create({
        transactionType: "SPONSOR_CONTRIBUTION",
        status: "COMPLETED",
        amount: item.amount,
        sourceUserId: item.contributorUserId || null,
        relatedContributionId: contrib._id,
      });
    }
    total += item.amount;
  }

  campaign.fundedAmount = total;
  await campaign.save();
  return total;
}

async function runSeed({ uri, mode, confirm }) {
  if (!VALID_MODES.includes(mode)) {
    throw new Error(`Invalid mode "${mode}". Allowed: ${VALID_MODES.join(", ")}`);
  }
  const { dbName } = validateSafeLocalUri(uri);

  console.log("==================================================");
  console.log("SEED SCHOLARSHIP NOMINATION DEMO (ORGANIZATION_BASED)");
  console.log(`Target DB : ${dbName}`);
  console.log(`Mode      : ${mode}`);
  console.log(`Dry-run   : ${!confirm ? "YES (no data written; pass --confirm to execute)" : "NO (writing to local demo DB)"}`);
  console.log("==================================================");

  if (!confirm) {
    console.log("[DRY-RUN] Would seed:");
    console.log(`  - Campaign: "${CAMPAIGN_TITLE}" (30,000,000 VND / 20 slots / 1,500,000 VND each)`);
    console.log("  - Contributions: 15M anonymous + 5M student + 10M teacher = 30M (+ matching Transactions)");
    console.log("  - 3 School Orgs (quotas: 8 + 7 + 5 = 20) + 3 MANAGER accounts (no STAFF accounts)");
    if (["ready-to-review", "ready-to-award", "awarded"].includes(mode)) console.log("  - 20 synthetic nominees + confirmation PDFs + submitted batches");
    if (["ready-to-award", "awarded"].includes(mode)) console.log("  - Lists accepted through Admin review services");
    if (mode === "awarded") console.log("  - Campaign-wide award batch created and executed through scholarshipAwardService");
    return { dryRun: true, dbName, mode };
  }

  // Ensure local storage dir exists for confirmation PDF uploads
  if (!process.env.STORAGE_DIR) {
    process.env.STORAGE_DIR = fs.mkdtempSync(path.join(os.tmpdir(), "edunity-nom-demo-"));
  }

  await mongoose.connect(uri);
  await Promise.all([
    VerificationReport.init(),
    VerificationBatch.init(),
    ScholarshipApplication.init(),
    Scholarship.init(),
    SponsorContribution.init(),
    Transaction.init(),
  ]);
  const passwordHash = await hashPassword(DEMO_PASSWORD);
  const now = new Date();

  const admin = await ensureUser({ email: "admin.scholarship@demo.edunity.local", role: "ADMIN", fullName: "Admin Học bổng (Demo)", passwordHash });
  const studentDonor = await ensureUser({ email: "donor.student@demo.edunity.local", role: "STUDENT", fullName: "Học sinh Tài trợ (Demo)", passwordHash });
  const teacherDonor = await ensureUser({ email: "donor.teacher@demo.edunity.local", role: "TEACHER", fullName: "Giáo viên Tài trợ (Demo)", passwordHash });

  // Create 3 schools and one MANAGER account per school.
  const schoolContexts = [];
  for (const s of SCHOOLS) {
    let org = await VerificationOrganization.findOne({ code: s.code });
    if (!org) {
      org = await VerificationOrganization.create({
        code: s.code,
        name: s.name,
        shortName: s.shortName,
        type: "SCHOOL",
        status: "ACTIVE",
        representative: s.representative,
      });
    }
    const managerUser = await ensureUser({ email: s.managerEmail, role: "VERIFIER", fullName: `Quản lý ${s.shortName} (Demo)`, passwordHash });
    let managerMember = await VerificationOrganizationMember.findOne({ userId: managerUser._id, organizationId: org._id });
    if (!managerMember) {
      managerMember = await VerificationOrganizationMember.create({ userId: managerUser._id, organizationId: org._id, memberRole: "MANAGER", status: "ACTIVE" });
    }
    schoolContexts.push({ school: s, org, managerUser, managerMember });
  }

  // Create or load campaign
  let campaign = await ScholarshipCampaign.findOne({ title: CAMPAIGN_TITLE, isDeleted: { $ne: true } });
  if (!campaign) {
    campaign = await ScholarshipCampaign.create({
      title: CAMPAIGN_TITLE,
      description: "Hỗ trợ học sinh có hoàn cảnh khó khăn tham gia các lớp học trực tuyến trên Edunity. [DỮ LIỆU GIẢ LẬP]",
      verificationWorkflow: "ORGANIZATION_BASED",
      status: "OPEN_FOR_FUNDING",
      createdBy: admin._id,
      targetBudget: 30_000_000,
      fundedAmount: 0,
      expectedSlots: 20,
      awardAmountPerStudent: 1_500_000,
      entitlementValidityDays: 180,
      fundingStart: new Date(now.getTime() - 10 * DAY),
      fundingEnd: new Date(now.getTime() - DAY),
      applicationStart: new Date(now.getTime() - 5 * DAY),
      applicationEnd: new Date(now.getTime() + 60 * DAY),
    });
  }

  if (campaign.awardStatus !== "DISBURSED" && campaign.awardStatus !== "PARTIALLY_DISBURSED") {
    campaign.fundingStart = new Date(now.getTime() - 10 * DAY);
    campaign.fundingEnd = new Date(now.getTime() - DAY);
    campaign.fundingClosed = true;
    campaign.applicationStart = new Date(now.getTime() - 5 * DAY);
    campaign.applicationEnd = new Date(now.getTime() + 60 * DAY);
    await campaign.save();
  }

  const fundedTotal = await seedContributions(campaign, studentDonor, teacherDonor);

  if (!campaign.fundingReconciledAt) {
    await campaignService.reconcileCampaignFunding(admin._id, campaign._id, {
      reason: "Synthetic scholarship demo funding reconciliation.",
    });
  }

  // Allocate quotas via service
  await nominationService.setNominationQuotas(admin._id, campaign._id, {
    quotas: schoolContexts.map((sc) => ({ organizationId: sc.org._id, quota: sc.school.quota })),
  });

  // Seed matching synthetic student identities for the account-link confirmation workflow.
  let studentCursor = 0;
  for (const school of SCHOOLS) {
    const nominees = buildNomineesForSchool(school, studentCursor);
    for (const nominee of nominees) {
      await ensureUser({
        email: nominee.email,
        role: "STUDENT",
        fullName: nominee.fullName,
        dateOfBirth: new Date(nominee.dob),
        passwordHash,
      });
    }
    studentCursor += school.quota;
  }

  let nominatedCount = 0;
  let awardedCount = 0;

  if (["ready-to-review", "ready-to-award", "awarded"].includes(mode)) {
    let cursor = 0;
    for (const sc of schoolContexts) {
      const rows = buildNomineesForSchool(sc.school, cursor);
      cursor += sc.school.quota;
      const ctx = { userId: sc.managerUser._id, org: sc.org, member: sc.managerMember };

      const existingCount = await ScholarshipApplication.countDocuments({
        campaignId: campaign._id,
        "nomination.organizationId": sc.org._id,
        status: { $ne: "WITHDRAWN" },
      });
      if (existingCount === 0) {
        const res = await nominationService.addNominees(ctx, campaign._id, rows);
        nominatedCount += res.created.length;

        const pdfBuffer = buildConfirmationPdfBuffer(sc.school.name, CAMPAIGN_TITLE, rows);
        const stored = await savePrivateFile(sc.managerUser._id, "VERIFICATION_DOCUMENT", {
          buffer: pdfBuffer,
          originalname: `xac-nhan-${sc.school.code.toLowerCase()}.pdf`,
          mimetype: "application/pdf",
          size: pdfBuffer.length,
        });
        await nominationService.submitNominationList(ctx, campaign._id, {
          isConfirmed: true,
          confirmationDocument: {
            storageKey: stored.storageKey,
            originalFileName: `xac-nhan-${sc.school.code.toLowerCase()}.pdf`,
            mimeType: "application/pdf",
            fileSizeBytes: pdfBuffer.length,
          },
          submissionNote: `[DỮ LIỆU GIẢ LẬP] ${sc.school.name} gửi danh sách ${rows.length} học sinh đề cử.`,
        });
      } else {
        nominatedCount += existingCount;
      }
    }
  }

  if (mode === "ready-to-award" || mode === "awarded") {
    for (const sc of schoolContexts) {
      const latestBatch = await VerificationBatch.findOne({ campaignId: campaign._id, organizationId: sc.org._id, isDeleted: { $ne: true } }).sort({ version: -1 });
      const pendingLinks = await ScholarshipApplication.find({
        campaignId: campaign._id,
        "nomination.organizationId": sc.org._id,
        "nomination.accountLinkStatus": "PENDING_STUDENT_CONFIRMATION",
        "nomination.candidateUserId": { $ne: null },
      }).select("_id nomination.candidateUserId").lean();
      for (const application of pendingLinks) {
        await nominationService.confirmNominationAccountLink(
          application.nomination.candidateUserId,
          application._id,
          { accept: true }
        );
      }
      if (latestBatch && latestBatch.status !== "ACCEPTED") {
        await verificationBatchService.reviewNominationBatch(admin._id, latestBatch._id, {
          action: "ACCEPT",
          reason: "Accept demo nomination list through the normal Admin review workflow.",
        });
      }
    }
  }

  if (mode === "awarded") {
    const awardBatch = await awardService.createAndLockNominationAwardBatch(admin._id, campaign._id);
    const result = await awardService.executeNominationAwardBatch(admin._id, awardBatch._id);
    awardedCount = result.successCount || 0;
    const wrongScopeCount = await Scholarship.countDocuments({ campaignId: campaign._id, benefitScope: { $ne: "CAMPAIGN_SCOPE" } });
    if (wrongScopeCount > 0) throw new Error("Award service created demo scholarships outside CAMPAIGN_SCOPE.");
  }

  const summary = {
    dbName,
    mode,
    campaignId: String(campaign._id),
    campaignTitle: campaign.title,
    fundedAmount: fundedTotal,
    totalQuotas: SCHOOLS.reduce((s, x) => s + x.quota, 0),
    nominatedCount,
    awardedCount,
    schools: SCHOOLS.map((s) => ({ code: s.code, name: s.name, quota: s.quota, managerEmail: s.managerEmail })),
  };
  console.log("[SEED COMPLETE]", JSON.stringify(summary, null, 2));
  return summary;
}

if (require.main === module) {
  const args = parseArgs(process.argv.slice(2));
  runSeed(args)
    .then(async () => {
      if (mongoose.connection.readyState !== 0) await mongoose.disconnect();
      process.exit(0);
    })
    .catch(async (err) => {
      console.error("[SEED ERROR]", err.message);
      if (mongoose.connection.readyState !== 0) await mongoose.disconnect();
      process.exit(1);
    });
}

module.exports = { runSeed, validateSafeLocalUri, SCHOOLS, CAMPAIGN_TITLE };
