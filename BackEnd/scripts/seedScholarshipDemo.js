/**
 * EDUNITY V3 — DEDICATED CHARITY & SCHOLARSHIP DEMO SEED ENGINE (PROMPT 07)
 *
 * Implements:
 * 1. Safe Database Guardrail: Strictly prevents accidental execution on production databases.
 * 2. 1 Closed/Review-Ready Scholarship Campaign:
 *    - Fund: 30,000,000 VND
 *    - Scholarship per slot: 1,500,000 VND
 *    - Target slots: 20
 * 3. 3 Verification Organizations:
 *    - Org 1 (Local Authority / Residence): UBND Xã Cam Phúc Bắc (Khánh Hòa)
 *    - Org 2 (Local Authority / Residence): UBND Xã Diên Khánh (Khánh Hòa)
 *    - Org 3 (School): Trường THPT Phan Bội Châu
 * 4. Verification Personnel:
 *    - Respective MANAGER and STAFF user accounts for each organization.
 * 5. Donations totaling 30,000,000 VND:
 *    - Guest donation: 15,000,000 VND
 *    - Student donation: 5,000,000 VND
 *    - Teacher donation: 10,000,000 VND
 * 6. 30 Student Applications & Verification Reports:
 *    - 25 Eligible candidates (with configured tie on score 60 for tie-break testing)
 *    - 2 Ineligible candidates (INELIGIBLE)
 *    - 1 Needs Supplement candidate (NEEDS_SUPPLEMENT)
 *    - 1 Insufficient Evidence candidate (UNABLE_TO_VERIFY)
 *    - 1 Withdrawn application (WITHDRAWN)
 * 7. Verification dry-run / integration test with `--test-allocation`:
 *    - Verifies candidate aggregation, ranking, tie-breaking, budget locking (exactly 20 slots),
 *      and bulk disbursement with 0 duplicates.
 */

const path = require("path");
const dns = require("dns");
dns.setServers(["8.8.8.8", "1.1.1.1"]);
require("dotenv").config({ path: path.join(__dirname, "../.env"), quiet: true });

const mongoose = require("mongoose");
const models = require("../src/models");
const { hashPassword } = require("../src/utils/password");
const scholarshipAwardService = require("../src/services/scholarshipAwardService");
const campaignService = require("../src/services/campaignService");
const contributionService = require("../src/services/contributionService");
const scholarshipService = require("../src/services/scholarshipService");
const verificationAssignmentService = require("../src/services/verificationAssignmentService");
const dossierVerificationService = require("../src/services/dossierVerificationService");
const verificationBatchService = require("../src/services/verificationBatchService");
const locationService = require("../src/services/locationService");

const {
  User,
  VerificationOrganization,
  VerificationOrganizationMember,
  ScholarshipCampaign,
  ScholarshipFundingReconciliation,
  SponsorContribution,
  Transaction,
  ScholarshipApplication,
  PaperDossierReceipt,
  GuardianConsent,
  RefundCase,
  VerificationDocument,
  VerificationAssignment,
  VerificationAssignmentBatch,
  VerificationReport,
  VerificationReportRevision,
  VerificationReview,
  VerificationBatch,
  VerificationBatchItem,
  VerificationSupplementRequest,
  ScholarshipAwardBatch,
  ScholarshipAwardBatchItem,
  Scholarship,
  ScholarshipUsage,
  CampaignTransparencyReport,
} = models;

const DEMO_PASSWORD = "Edunity@2026";
const passwordHash = hashPassword(DEMO_PASSWORD);

// =============================================================================
// 1. SAFETY GUARDRAIL
// =============================================================================

const ALLOWED_DEMO_DATABASES = [
  "edunity_demo_v3",
  "edunity_demo_scholarship",
  "edunity_test",
  "test",
];

function assertSafeDatabaseTarget(dbName, connectionUri = "") {
  // 1. Strict Atlas / Cloud check: never allow any remote cloud cluster
  const lowerUri = (connectionUri || "").toLowerCase();
  if (
    lowerUri.includes("mongodb+srv://") ||
    lowerUri.includes(".mongodb.net") ||
    lowerUri.includes(".azure.") ||
    lowerUri.includes(".aws.") ||
    lowerUri.includes("cluster")
  ) {
    throw new Error(
      `[SECURITY CRITICAL] Refusing to run demo seed against cloud/Atlas cluster: "${connectionUri.split("@").pop()}". Demo seed is STRICTLY prohibited on MongoDB Atlas or any remote cloud database.`,
    );
  }

  // 2. Strict host check: only allow explicitly local / loopback instances
  const isLocalhost =
    lowerUri.includes("127.0.0.1") ||
    lowerUri.includes("localhost") ||
    lowerUri.includes("::1");

  if (!isLocalhost && connectionUri) {
    throw new Error(
      `[SECURITY BLOCKER] Seed demo script is strictly prohibited from running on non-local databases. Host must be localhost/127.0.0.1.`,
    );
  }

  // 3. Strict database name whitelist
  if (!ALLOWED_DEMO_DATABASES.includes(dbName)) {
    throw new Error(
      `[SECURITY BLOCKER] Database "${dbName}" is not in the explicitly permitted demo databases whitelist: [${ALLOWED_DEMO_DATABASES.join(
        ", ",
      )}]. Seeding is prohibited.`,
    );
  }

  // 4. Protection against production environment flag
  if (process.env.NODE_ENV === "production") {
    throw new Error(
      `[SECURITY BLOCKER] Refusing to seed demo data when NODE_ENV=production.`,
    );
  }
}

// =============================================================================
// 2. SEED WORKFLOW
// =============================================================================

async function seedScholarshipDemo(options = {}) {
  const { testAllocation = false, cleanExisting = true } = options;

  // STRICT RULE: Never fall back to production MONGODB_URI. Only TEST_MONGODB_URI or dedicated local demo DB.
  const dbUri =
    process.env.TEST_MONGODB_URI ||
    "mongodb://127.0.0.1:27017/edunity_demo_scholarship";

  if (mongoose.connection.readyState === 0) {
    await mongoose.connect(dbUri);
  }

  const dbName = mongoose.connection.name;
  assertSafeDatabaseTarget(dbName, dbUri);

  console.log(`[SEED] Connected to target database: "${dbName}"`);

  // Clean existing demo scholarship artifacts if requested
  if (cleanExisting) {
    console.log("[SEED] Cleaning previous demo scholarship records...");
    await ScholarshipCampaign.deleteMany({
      title: "Học Bổng Chắp Cánh Ước Mơ 2026 — Edunity V3 Demo",
    });
    await VerificationOrganization.deleteMany({
      code: {
        $in: ["ORG-CAMPHUC-DEMO", "ORG-DIENKHANH-DEMO", "ORG-PHANBOICHAU-DEMO"],
      },
    });
    await User.deleteMany({ email: /.*\.demo.*@edunity\.vn/ });
  }

  // ---------------------------------------------------------------------------
  // A. USERS SETUP
  // ---------------------------------------------------------------------------
  console.log(
    "[SEED] Creating accounts (Admin, Verifiers, Donors, Students)...",
  );

  // Admin
  const adminUser = await User.findOneAndUpdate(
    { email: "admin.v3demo@edunity.vn" },
    {
      $set: {
        fullName: "Quản Trị Viên Edunity Demo",
        passwordHash,
        role: "ADMIN",
        status: "ACTIVE",
        emailVerified: true,
      },
    },
    { upsert: true, new: true },
  );

  // Verifier Managers & Staff
  const managerCamPhuc = await User.findOneAndUpdate(
    { email: "manager.camphuc.demo@edunity.vn" },
    {
      $set: {
        fullName: "Nguyễn Văn Trưởng (Manager Cam Phúc Bắc)",
        passwordHash,
        role: "VERIFIER",
        status: "ACTIVE",
        emailVerified: true,
      },
    },
    { upsert: true, new: true },
  );

  const staffCamPhuc = await User.findOneAndUpdate(
    { email: "staff.camphuc.demo@edunity.vn" },
    {
      $set: {
        fullName: "Lê Thị Thảo (Staff Cam Phúc Bắc)",
        passwordHash,
        role: "VERIFIER",
        status: "ACTIVE",
        emailVerified: true,
      },
    },
    { upsert: true, new: true },
  );

  const managerDienKhanh = await User.findOneAndUpdate(
    { email: "manager.dienkhanh.demo@edunity.vn" },
    {
      $set: {
        fullName: "Trần Đình Trọng (Manager Diên Khánh)",
        passwordHash,
        role: "VERIFIER",
        status: "ACTIVE",
        emailVerified: true,
      },
    },
    { upsert: true, new: true },
  );

  const staffDienKhanh = await User.findOneAndUpdate(
    { email: "staff.dienkhanh.demo@edunity.vn" },
    {
      $set: {
        fullName: "Hoàng Minh Tuấn (Staff Diên Khánh)",
        passwordHash,
        role: "VERIFIER",
        status: "ACTIVE",
        emailVerified: true,
      },
    },
    { upsert: true, new: true },
  );

  const managerPhanBoiChau = await User.findOneAndUpdate(
    { email: "manager.phanboichau.demo@edunity.vn" },
    {
      $set: {
        fullName: "Phạm Hải Yến (Manager THPT Phan Bội Châu)",
        passwordHash,
        role: "VERIFIER",
        status: "ACTIVE",
        emailVerified: true,
      },
    },
    { upsert: true, new: true },
  );

  const staffPhanBoiChau = await User.findOneAndUpdate(
    { email: "staff.phanboichau.demo@edunity.vn" },
    {
      $set: {
        fullName: "Đỗ Anh Quân (Staff THPT Phan Bội Châu)",
        passwordHash,
        role: "VERIFIER",
        status: "ACTIVE",
        emailVerified: true,
      },
    },
    { upsert: true, new: true },
  );

  // Donors: Student & Teacher
  const studentDonor = await User.findOneAndUpdate(
    { email: "donor.student.demo@edunity.vn" },
    {
      $set: {
        fullName: "Nguyễn Văn Đóng Góp (Học Sinh)",
        passwordHash,
        role: "STUDENT",
        status: "ACTIVE",
        emailVerified: true,
      },
    },
    { upsert: true, new: true },
  );

  const teacherDonor = await User.findOneAndUpdate(
    { email: "donor.teacher.demo@edunity.vn" },
    {
      $set: {
        fullName: "Cô Trần Thị Mai (Giáo Viên)",
        passwordHash,
        role: "TEACHER",
        status: "ACTIVE",
        emailVerified: true,
      },
    },
    { upsert: true, new: true },
  );

  // 30 Students
  const studentUsers = [];
  for (let i = 1; i <= 30; i++) {
    const pad = String(i).padStart(2, "0");
    const stu = await User.findOneAndUpdate(
      { email: `student.v3demo${pad}@edunity.vn` },
      {
        $set: {
          fullName: `Học Sinh Demo ${pad}`,
          passwordHash,
          role: "STUDENT",
          status: "ACTIVE",
          emailVerified: true,
        },
      },
      { upsert: true, new: true },
    );
    studentUsers.push(stu);
  }

  // ---------------------------------------------------------------------------
  // B. 3 VERIFICATION ORGANIZATIONS & MEMBERSHIPS
  // ---------------------------------------------------------------------------
  console.log(
    "[SEED] Creating 3 Verification Organizations (2 Local Authorities, 1 School)...",
  );

  // Org 1: Local Authority - Cam Phúc Bắc
  const org1 = await VerificationOrganization.create({
    code: "ORG-CAMPHUC-DEMO",
    name: "UBND Xã Cam Phúc Bắc",
    shortName: "UBND Cam Phúc Bắc",
    type: "LOCAL_AUTHORITY",
    taxIdOrRegistrationNumber: "TAX-CAMPHUC-01",
    email: "ubnd.camphucbac@khanhhoa.gov.vn",
    phone: "02583856111",
    address: "Xã Cam Phúc Bắc, Khánh Hòa",
    provinceCode: "56",
    provinceName: "Khánh Hòa",
    wardCode: "22333",
    wardName: "Phường Bắc Nha Trang",
    status: "ACTIVE",
    qualificationVerified: true,
    qualificationVerifiedAt: new Date(),
    qualificationVerifiedBy: adminUser._id,
    representative: {
      fullName: "Nguyễn Văn Trưởng",
      position: "Chủ tịch UBND",
      email: "manager.camphuc.demo@edunity.vn",
      phone: "0905123456",
      idCardNumber: "056085001234",
    },
    scopes: [
      {
        scopeType: "RESIDENCE",
        provinceCode: "56",
        provinceName: "Khánh Hòa",
        coverage: "SELECTED_WARDS",
        wardCodes: ["22333"],
        wardNames: ["Phường Bắc Nha Trang"],
        status: "ACTIVE",
        effectiveFrom: new Date(),
      },
    ],
  });

  const memberOrg1Manager = await VerificationOrganizationMember.create({
    organizationId: org1._id,
    userId: managerCamPhuc._id,
    memberRole: "MANAGER",
    position: "Trưởng ban thẩm duyệt",
    status: "ACTIVE",
    joinedAt: new Date(),
  });

  const memberOrg1Staff = await VerificationOrganizationMember.create({
    organizationId: org1._id,
    userId: staffCamPhuc._id,
    memberRole: "STAFF",
    position: "Cán bộ kiểm tra thực địa",
    status: "ACTIVE",
    joinedAt: new Date(),
  });

  // Org 2: Local Authority - Diên Khánh
  const org2 = await VerificationOrganization.create({
    code: "ORG-DIENKHANH-DEMO",
    name: "UBND Xã Diên Khánh",
    shortName: "UBND Diên Khánh",
    type: "LOCAL_AUTHORITY",
    taxIdOrRegistrationNumber: "TAX-DIENKHANH-02",
    email: "ubnd.dienkhanh@khanhhoa.gov.vn",
    phone: "02583856222",
    address: "Huyện Diên Khánh, Khánh Hòa",
    provinceCode: "56",
    provinceName: "Khánh Hòa",
    wardCode: "22366",
    wardName: "Phường Nha Trang",
    status: "ACTIVE",
    qualificationVerified: true,
    qualificationVerifiedAt: new Date(),
    qualificationVerifiedBy: adminUser._id,
    representative: {
      fullName: "Trần Đình Trọng",
      position: "Phó Chủ tịch UBND",
      email: "manager.dienkhanh.demo@edunity.vn",
      phone: "0905234567",
      idCardNumber: "056085002345",
    },
    scopes: [
      {
        scopeType: "RESIDENCE",
        provinceCode: "56",
        provinceName: "Khánh Hòa",
        coverage: "SELECTED_WARDS",
        wardCodes: ["22366"],
        wardNames: ["Phường Nha Trang"],
        status: "ACTIVE",
        effectiveFrom: new Date(),
      },
    ],
  });

  const memberOrg2Manager = await VerificationOrganizationMember.create({
    organizationId: org2._id,
    userId: managerDienKhanh._id,
    memberRole: "MANAGER",
    position: "Trưởng ban thẩm duyệt",
    status: "ACTIVE",
    joinedAt: new Date(),
  });

  const memberOrg2Staff = await VerificationOrganizationMember.create({
    organizationId: org2._id,
    userId: staffDienKhanh._id,
    memberRole: "STAFF",
    position: "Cán bộ đối chiếu hồ sơ",
    status: "ACTIVE",
    joinedAt: new Date(),
  });

  // Org 3: School - THPT Phan Bội Châu
  const org3 = await VerificationOrganization.create({
    code: "ORG-PHANBOICHAU-DEMO",
    name: "Trường THPT Phan Bội Châu",
    shortName: "THPT Phan Bội Châu",
    type: "SCHOOL",
    taxIdOrRegistrationNumber: "TAX-PBC-03",
    email: "bgh@thptphanboichau.edu.vn",
    phone: "02583856333",
    address: "Nha Trang, Khánh Hòa",
    provinceCode: "56",
    provinceName: "Khánh Hòa",
    status: "ACTIVE",
    qualificationVerified: true,
    qualificationVerifiedAt: new Date(),
    qualificationVerifiedBy: adminUser._id,
    representative: {
      fullName: "Phạm Hải Yến",
      position: "Hiệu trưởng",
      email: "manager.phanboichau.demo@edunity.vn",
      phone: "0905345678",
      idCardNumber: "056085003456",
    },
    scopes: [
      {
        scopeType: "SCHOOL",
        schoolNames: ["THPT Phan Bội Châu"],
        status: "ACTIVE",
        effectiveFrom: new Date(),
      },
    ],
  });

  const memberOrg3Manager = await VerificationOrganizationMember.create({
    organizationId: org3._id,
    userId: managerPhanBoiChau._id,
    memberRole: "MANAGER",
    position: "Trưởng ban công tác học sinh",
    status: "ACTIVE",
    joinedAt: new Date(),
  });

  const memberOrg3Staff = await VerificationOrganizationMember.create({
    organizationId: org3._id,
    userId: staffPhanBoiChau._id,
    memberRole: "STAFF",
    position: "Giáo viên phụ trách học bổng",
    status: "ACTIVE",
    joinedAt: new Date(),
  });

  // ---------------------------------------------------------------------------
  // C. SCHOLARSHIP CAMPAIGN (30,000,000 VND, 1,500,000 VND/slot, 20 slots)
  // ---------------------------------------------------------------------------
  console.log("[SEED] Creating Campaign (30M VND, 20 slots @ 1.5M VND)...");

  const now = new Date();
  const pastDate = new Date(now.getTime() - 15 * 24 * 60 * 60 * 1000);
  const closedDate = new Date(now.getTime() - 2 * 24 * 60 * 60 * 1000);

  const campaign = await ScholarshipCampaign.create({
    createdBy: adminUser._id,
    title: "Học Bổng Chắp Cánh Ước Mơ 2026 — Edunity V3 Demo",
    description:
      "Chiến dịch học bổng demo toàn diện Edunity V3 theo quy trình xác minh phân tán và giải ngân tập trung.",
    targetBudget: 30000000,
    fundedAmount: 30000000,
    allocatedAmount: 0,
    usedAmount: 0,
    refundedAmount: 0,
    expectedSlots: 20,
    awardAmountPerStudent: 1500000,
    status: "CLOSED", // Applications and funding closed, ready for ranking/allocation
    applicationClosed: true,
    applicationClosedAt: closedDate,
    fundingClosed: true,
    fundingClosedAt: closedDate,
    verificationWorkflow: "ORGANIZATION_BASED",
    locationDatasetVersion: "QĐ-19/2025",
    timelineMode: "SEQUENTIAL",
    fundingStart: pastDate,
    fundingEnd: closedDate,
    applicationStart: pastDate,
    applicationEnd: closedDate,
    awardStatus: "NOT_STARTED",
    allowAnonymousDonation: true,
    publicTransparencyPublished: false,
    tieBreakRules: [
      {
        ruleCode: "POVERTY_TIER",
        label: "Ưu tiên diện hộ nghèo",
        order: 1,
      },
      {
        ruleCode: "SUBMISSION_TIME",
        label: "Ưu tiên thời gian nộp hồ sơ",
        order: 2,
      },
    ],
  });

  // ---------------------------------------------------------------------------
  // D. 3 CONTRIBUTIONS (Guest, Student, Teacher totaling 30,000,000 VND)
  // ---------------------------------------------------------------------------
  console.log("[SEED] Creating 3 Contributions totaling 30,000,000 VND...");

  await SponsorContribution.create([
    {
      campaignId: campaign._id,
      contributionSource: "PUBLIC_GUEST",
      amount: mongoose.Types.Decimal128.fromString("15000000"),
      refundedAmount: mongoose.Types.Decimal128.fromString("0"),
      contributionStatus: "COMPLETED",
      contributedAt: new Date(now.getTime() - 10 * 24 * 60 * 60 * 1000),
      completedAt: new Date(now.getTime() - 10 * 24 * 60 * 60 * 1000),
      paymentReference: "PAYOS_DEMO_GUEST_15M",
      orderCode: 888001,
      isAnonymous: true,
      donorDisplayName: "Nhà Hảo Tâm Ẩn Danh",
      donorNameSource: "ANONYMOUS",
      donorMessage: "Chúc các em học sinh vững bước đến trường!",
      receiptToken: "RECEIPT_DEMO_GUEST_01",
    },
    {
      campaignId: campaign._id,
      contributorUserId: studentDonor._id,
      contributionSource: "PUBLIC_AUTHENTICATED",
      amount: mongoose.Types.Decimal128.fromString("5000000"),
      refundedAmount: mongoose.Types.Decimal128.fromString("0"),
      contributionStatus: "COMPLETED",
      contributedAt: new Date(now.getTime() - 8 * 24 * 60 * 60 * 1000),
      completedAt: new Date(now.getTime() - 8 * 24 * 60 * 60 * 1000),
      paymentReference: "PAYOS_DEMO_STUDENT_5M",
      orderCode: 888002,
      isAnonymous: false,
      donorDisplayName: "Nguyễn Văn Đóng Góp (Học Sinh)",
      donorNameSource: "BANK_ACCOUNT",
      donorMessage:
        "Em muốn chia sẻ một phần tiền tiết kiệm cho các bạn khó khăn.",
      receiptToken: "RECEIPT_DEMO_STUDENT_01",
    },
    {
      campaignId: campaign._id,
      contributorUserId: teacherDonor._id,
      contributionSource: "PUBLIC_AUTHENTICATED",
      amount: mongoose.Types.Decimal128.fromString("10000000"),
      refundedAmount: mongoose.Types.Decimal128.fromString("0"),
      contributionStatus: "COMPLETED",
      contributedAt: new Date(now.getTime() - 5 * 24 * 60 * 60 * 1000),
      completedAt: new Date(now.getTime() - 5 * 24 * 60 * 60 * 1000),
      paymentReference: "PAYOS_DEMO_TEACHER_10M",
      orderCode: 888003,
      isAnonymous: false,
      donorDisplayName: "Cô Trần Thị Mai",
      donorNameSource: "CUSTOM",
      donorMessage: "Ủng hộ các trò nghèo hiếu học của tỉnh nhà.",
      receiptToken: "RECEIPT_DEMO_TEACHER_01",
    },
  ]);

  // ---------------------------------------------------------------------------
  // E. 30 STUDENT APPLICATIONS, ASSIGNMENTS & VERIFICATION REPORTS
  // ---------------------------------------------------------------------------
  console.log(
    "[SEED] Creating 30 Applications (25 Eligible, 2 Ineligible, 1 Supplement, 1 Insufficient, 1 Withdrawn)...",
  );

  const orgConfigs = [
    { org: org1, manager: memberOrg1Manager, staff: memberOrg1Staff },
    { org: org2, manager: memberOrg2Manager, staff: memberOrg2Staff },
    { org: org3, manager: memberOrg3Manager, staff: memberOrg3Staff },
  ];

  for (let i = 1; i <= 30; i++) {
    const student = studentUsers[i - 1];
    const pad = String(i).padStart(2, "0");
    const orgIndex = (i - 1) % 3;
    const { org, manager, staff } = orgConfigs[orgIndex];

    // Determine category and status
    let appStatus = "DOSSIER_VERIFIED";
    let reportConclusion = "ELIGIBLE";
    let handoverStatus = "ADMIN_ACCEPTED";
    let verificationStatus = "MANAGER_APPROVED";
    let eligibilityForRanking = true;
    let priorityScore = 100 - i * 2; // Default decreasing scores

    // Hardship categories config for tie breaking
    let hardshipCategories = [
      { categoryKey: "POOR_HOUSEHOLD", status: "VERIFIED" },
    ];

    if (i <= 18) {
      // 1..18: Top distinct scores (98, 96, ..., 64)
      priorityScore = 100 - i * 2;
    } else if (i === 19 || i === 20) {
      // 19 & 20: TIES CONFIGURED at score 60!
      priorityScore = 60;
      if (i === 19) {
        // App 19 has POOR_HOUSEHOLD -> tieBreakScore = 300 under POVERTY_TIER
        hardshipCategories = [
          { categoryKey: "POOR_HOUSEHOLD", status: "VERIFIED" },
        ];
      } else {
        // App 20 has NEAR_POOR_HOUSEHOLD -> tieBreakScore = 200 under POVERTY_TIER
        hardshipCategories = [
          { categoryKey: "NEAR_POOR_HOUSEHOLD", status: "VERIFIED" },
        ];
      }
    } else if (i <= 25) {
      // 21..25: Eligible candidates with lower scores (55, 50, 45, 40, 35) -> will be UNSELECTED when customSlots = 20
      priorityScore = 60 - (i - 20) * 5;
    } else if (i === 26 || i === 27) {
      // 26 & 27: INELIGIBLE
      appStatus = "REJECTED";
      reportConclusion = "INELIGIBLE";
      handoverStatus = "ADMIN_ACCEPTED";
      verificationStatus = "MANAGER_APPROVED";
      eligibilityForRanking = false;
      priorityScore = 0;
    } else if (i === 28) {
      // 28: NEEDS_SUPPLEMENT (Quá hạn bổ sung, đơn vị đã bàn giao Admin ghi nhận)
      appStatus = "NEED_MORE_INFORMATION";
      reportConclusion = "UNABLE_TO_VERIFY";
      handoverStatus = "ADMIN_ACCEPTED";
      verificationStatus = "NEEDS_SUPPLEMENT";
      eligibilityForRanking = false;
      priorityScore = 0;
    } else if (i === 29) {
      // 29: INSUFFICIENT_EVIDENCE / UNABLE_TO_VERIFY (Chưa đủ căn cứ)
      appStatus = "SUBMITTED";
      reportConclusion = "UNABLE_TO_VERIFY";
      handoverStatus = "ADMIN_ACCEPTED";
      verificationStatus = "MANAGER_APPROVED";
      eligibilityForRanking = false;
      priorityScore = 0;
    } else {
      // 30: WITHDRAWN (Học sinh rút hồ sơ, Admin nghiệm thu ghi nhận)
      appStatus = "WITHDRAWN";
      reportConclusion = "INELIGIBLE";
      handoverStatus = "ADMIN_ACCEPTED";
      verificationStatus = "NOT_STARTED";
      eligibilityForRanking = false;
      priorityScore = 0;
    }

    // Submission timestamp (earlier for lower i to allow SUBMISSION_TIME tie-breaking)
    const submittedAt = new Date(pastDate.getTime() + i * 3600 * 1000);

    const application = await ScholarshipApplication.create({
      campaignId: campaign._id,
      studentId: student._id,
      applicationCode: `APP-DEMO-${pad}`,
      verificationWorkflow: "ORGANIZATION_BASED",
      submissionMode: "HYBRID",
      status: appStatus,
      submittedAt,
      applicantInfo: {
        fullName: student.fullName,
        dob: new Date("2008-05-15"),
        gender: i % 2 === 0 ? "FEMALE" : "MALE",
        residenceProvinceCode: "56",
        residenceProvinceName: "Khánh Hòa",
        residenceWardCode: org.wardCode || "22333",
        residenceWardName: org.wardName || "Phường Bắc Nha Trang",
      },
      schoolInfo: {
        schoolName: "THPT Phan Bội Châu",
        gradeLevel: "GRADE_11",
        className: `11A${(i % 5) + 1}`,
        studentCode: `HS-PBC-${pad}`,
      },
      guardianInfo: {
        fullName: `Phụ Huynh Em ${pad}`,
        relationship: "FATHER",
        phone: `09123456${pad}`,
      },
      dossierVerification: {
        status: i <= 25 ? "VERIFIED" : i <= 27 ? "REJECTED" : "PENDING_REVIEW",
        verifiedAt: new Date(),
        note: `Đã đối chiếu thực tế qua ${org.name}.`,
      },
    });

    const assignment = await VerificationAssignment.create({
      campaignId: campaign._id,
      applicationId: application._id,
      organizationId: org._id,
      assignedMembershipId: staff._id,
      status: "RECEIVED_BY_STAFF",
      assignedByUserId: adminUser._id,
      assignedAt: new Date(pastDate.getTime() + 1000),
      isCurrent: true,
      isDeleted: false,
    });

    await VerificationReport.create({
      campaignId: campaign._id,
      applicationId: application._id,
      assignmentId: assignment._id,
      organizationId: org._id,
      preparedByMembershipId: staff._id,
      verificationStatus,
      handoverStatus,
      approvedConclusion: reportConclusion,
      approvedPriorityScore: priorityScore,
      adminAcceptedPriorityScore: priorityScore,
      approvedCriteriaVersion: 1,
      eligibilityForRanking,
      isCurrent: true,
      isDeleted: false,
      adminAcceptedAt: handoverStatus === "ADMIN_ACCEPTED" ? new Date() : null,
      adminAcceptedBy:
        handoverStatus === "ADMIN_ACCEPTED" ? adminUser._id : null,
      verifiedProfile: {
        fullName: student.fullName,
        gender: i % 2 === 0 ? "FEMALE" : "MALE",
        dob: new Date("2008-05-15"),
        phone: `09123456${pad}`,
        residenceProvinceCode: "56",
        residenceProvinceName: "Khánh Hòa",
        residenceWardCode: org.wardCode || "22333",
        residenceWardName: org.wardName || "Phường Bắc Nha Trang",
      },
      verifiedSchoolInfo: {
        schoolName: "THPT Phan Bội Châu",
        gradeLevel: "11",
        className: `11A${(i % 5) + 1}`,
        academicYear: "2025-2026",
      },
      verifiedHardshipCategories: hardshipCategories,
      priorityAssessment: {
        criteriaVersion: 1,
        proposedTotalScore: priorityScore,
        scoreBreakdown: [
          {
            criterionCode: "POVERTY_TIER",
            label: "Mức độ hoàn cảnh",
            configuredPoints: priorityScore,
            awardedPoints: priorityScore,
            verificationStatus: "VERIFIED",
          },
        ],
      },
      verificationSessions: [
        {
          sessionCode: `SES-DEMO-${pad}`,
          sessionDate: new Date(),
          method: "DIRECT_EXAMINATION",
          findings: `Đã thẩm tra hồ sơ #${pad} tại ${org.name}.`,
        },
      ],
    });
  }

  console.log("[SEED] Successfully seeded Charity & Scholarship Demo dataset!");
  console.log(`  Campaign: "${campaign.title}" (ID: ${campaign._id})`);
  console.log(`  Fund: 30,000,000 VND | Slot: 1,500,000 VND | Quota: 20 slots`);
  console.log(
    `  Organizations: 3 | Applications: 30 (25 Eligible, 2 Ineligible, 1 Supplement, 1 Insufficient, 1 Withdrawn)`,
  );

  // ---------------------------------------------------------------------------
  // F. OPTIONAL INTEGRATION TEST & VERIFICATION OF 20 SLOTS ALLOCATION
  // ---------------------------------------------------------------------------
  if (testAllocation) {
    console.log(
      "\n[TEST] Running Candidate Ranking & 20 Slots Allocation Verification...",
    );

    const readiness = await scholarshipAwardService.getSelectionReadiness(
      campaign._id,
    );
    console.log(
      `  1. Selection Readiness: canBeginSelection = ${readiness.canBeginSelection}`,
    );
    if (!readiness.canBeginSelection) {
      throw new Error(
        `Readiness check failed: ${JSON.stringify(readiness.checklist.filter((c) => !c.passed))}`,
      );
    }

    const ranking = await scholarshipAwardService.getCandidatesAndRanking(
      campaign._id,
      {
        tieBreakRuleCode: "POVERTY_TIER",
        customSlots: 20,
      },
    );
    const totalEligible =
      ranking.allocation?.totalEligible ?? ranking.candidates.length;
    console.log(`  2. Candidates Evaluated: ${totalEligible} (Expected: 25)`);
    if (totalEligible !== 25) {
      throw new Error(`Expected 25 valid candidates, found ${totalEligible}`);
    }

    // Verify tie break resolution between #19 and #20
    const cand19 = ranking.candidates.find(
      (c) => c.applicationCode === "APP-DEMO-19",
    );
    const cand20 = ranking.candidates.find(
      (c) => c.applicationCode === "APP-DEMO-20",
    );
    console.log(`  3. Tie-breaker verification on score 60:`);
    console.log(
      `     APP-DEMO-19 (Hộ nghèo): Rank = ${cand19?.rank}, TieBreakScore = ${cand19?.tieBreakScore}`,
    );
    console.log(
      `     APP-DEMO-20 (Cận nghèo): Rank = ${cand20?.rank}, TieBreakScore = ${cand20?.tieBreakScore}`,
    );

    if (!cand19 || !cand20 || cand19.rank >= cand20.rank) {
      throw new Error(
        "Tie-break resolution between APP-DEMO-19 and APP-DEMO-20 failed!",
      );
    }

    // Create & Lock Award Batch (20 slots = 30,000,000 VND)
    console.log("  4. Locking budget for 20 slots...");
    const batch = await scholarshipAwardService.createAndLockAwardBatch(
      adminUser._id,
      campaign._id,
      {
        tieBreakRuleCode: "POVERTY_TIER",
        customSlots: 20,
        lockNotes: "Chốt danh sách 20 học sinh demo theo đúng quy chế",
      },
    );

    const lockedAmount = parseFloat(batch.totalAllocatedAmount.toString());
    console.log(
      `     Batch created: ${batch.batchCode}, Status: ${batch.status}, Locked Amount: ${lockedAmount}`,
    );
    if (lockedAmount !== 30000000 || batch.selectedCount !== 20) {
      throw new Error(
        `Expected locked amount 30,000,000 and 20 slots, got ${lockedAmount}`,
      );
    }

    // Check items
    const selectedCount = await ScholarshipAwardBatchItem.countDocuments({
      batchId: batch._id,
      selectionStatus: "SELECTED",
    });
    const waitlistedCount = await ScholarshipAwardBatchItem.countDocuments({
      batchId: batch._id,
      selectionStatus: "WAITLISTED",
    });
    console.log(
      `     Selected items: ${selectedCount} (Expected: 20), Waitlisted: ${waitlistedCount} (Expected: 5)`,
    );

    // Execute bulk disbursement
    console.log("  5. Executing Bulk Disbursement...");
    const disburseResult =
      await scholarshipAwardService.executeBulkDisbursement(
        adminUser._id,
        batch._id,
        {
          isConfirmed: true,
          confirmationNotes: "Giải ngân đồng loạt 20 suất học bổng demo",
        },
      );
    console.log(
      `     Disbursement status: ${disburseResult.status}, Success: ${disburseResult.successCount}`,
    );

    const grantedScholarships = await Scholarship.countDocuments({
      campaignId: campaign._id,
      status: "ACTIVE",
    });
    console.log(
      `     Total Active Scholarships Created: ${grantedScholarships} (Expected: 20)`,
    );
    if (grantedScholarships !== 20) {
      throw new Error(
        `Expected 20 scholarships granted, found ${grantedScholarships}`,
      );
    }

    console.log("[TEST] ALL DEMO VERIFICATION CHECKS PASSED PERFECTLY!\n");
  }

  return {
    campaignId: campaign._id,
    adminUserId: adminUser._id,
  };
}

// =============================================================================
// 3. FIX 08 — DUAL-CAMPAIGN ACCEPTANCE & DEMO SEED ENGINE
// =============================================================================

const DUAL_DEMO_CAMPAIGN_TITLES = [
  "Học Bổng Chắp Cánh Ước Mơ 2026 — Edunity V3 Demo",
  "Tiếp bước đến trường",
  "Tiếp bước đến trường 2026",
  "Góp dép đến trường",
];

const DEMO_ORG_CODES = [
  "ORG-CAMPHUC-DEMO",
  "ORG-DIENKHANH-DEMO",
  "ORG-PHANBOICHAU-DEMO",
];

const DEMO_STUDENT_PROFILES = [
  {
    fullName: "Nguyễn Minh Khang",
    gender: "MALE",
    wardCode: "22390",
    schoolName: "Trường THPT Phan Bội Châu",
    grade: "GRADE_12",
    className: "12A1",
    guardianName: "Nguyễn Văn Hùng",
    relationship: "FATHER",
    hardships: ["POOR_HOUSEHOLD", "ORPHAN_BOTH", "REMOTE_AREA"],
    appHardships: ["POOR_HOUSEHOLD", "ORPHANED", "REMOTE_AREA"],
  },
  {
    fullName: "Trần Thị Bảo Ngọc",
    gender: "FEMALE",
    wardCode: "22333",
    schoolName: "Trường THPT Hoàng Hoa Thám",
    grade: "GRADE_12",
    className: "12A2",
    guardianName: "Trần Thị Lan",
    relationship: "LEGAL_GUARDIAN",
    hardships: ["POOR_HOUSEHOLD", "ORPHAN_ONE", "REMOTE_AREA", "DISABILITY"],
    appHardships: ["POOR_HOUSEHOLD", "ORPHANED", "REMOTE_AREA"],
  },
  {
    fullName: "Hoàng Gia Huy",
    gender: "MALE",
    wardCode: "22390",
    schoolName: "Trường THPT Phan Bội Châu",
    grade: "GRADE_11",
    className: "11A1",
    guardianName: "Hoàng Thị Hoa",
    relationship: "LEGAL_GUARDIAN",
    hardships: ["POOR_HOUSEHOLD", "ORPHAN_BOTH", "REMOTE_AREA"],
    appHardships: ["POOR_HOUSEHOLD", "ORPHANED", "REMOTE_AREA"],
  },
  {
    fullName: "Lê Quốc Bảo",
    gender: "MALE",
    wardCode: "22366",
    schoolName: "Trường THPT Nguyễn Văn Trỗi",
    grade: "GRADE_12",
    className: "12C1",
    guardianName: "Lê Thị Mai",
    relationship: "LEGAL_GUARDIAN",
    hardships: [
      "POOR_HOUSEHOLD",
      "ORPHAN_BOTH",
      "REMOTE_AREA",
      "SPECIALLY_DIFFICULT",
    ],
    appHardships: ["POOR_HOUSEHOLD", "ORPHANED", "REMOTE_AREA"],
  },
  {
    fullName: "Phạm Thị Thu Hà",
    gender: "FEMALE",
    wardCode: "22333",
    schoolName: "Trường THPT Hoàng Hoa Thám",
    grade: "GRADE_10",
    className: "10A3",
    guardianName: "Phạm Văn Tùng",
    relationship: "LEGAL_GUARDIAN",
    hardships: ["POOR_HOUSEHOLD", "ORPHAN_ONE", "REMOTE_AREA"],
    appHardships: ["POOR_HOUSEHOLD", "ORPHANED", "REMOTE_AREA"],
  },
  {
    fullName: "Dương Văn Nam",
    gender: "MALE",
    wardCode: "22366",
    schoolName: "Trường THPT Nguyễn Văn Trỗi",
    grade: "GRADE_11",
    className: "11C2",
    guardianName: "Dương Thị Hồng",
    relationship: "MOTHER",
    hardships: ["POOR_HOUSEHOLD", "ORPHAN_ONE", "REMOTE_AREA"],
    appHardships: ["POOR_HOUSEHOLD", "ORPHANED", "REMOTE_AREA"],
  },
  {
    fullName: "Võ Thị Khánh Linh",
    gender: "FEMALE",
    wardCode: "22390",
    schoolName: "Trường THPT Phan Bội Châu",
    grade: "GRADE_12",
    className: "12B1",
    guardianName: "Võ Văn Dũng",
    relationship: "LEGAL_GUARDIAN",
    hardships: ["POOR_HOUSEHOLD", "ORPHAN_BOTH", "SPECIALLY_DIFFICULT"],
    appHardships: ["POOR_HOUSEHOLD", "ORPHANED"],
  },
  {
    fullName: "Bùi Thị Thảo Vy",
    gender: "FEMALE",
    wardCode: "22366",
    schoolName: "Trường THPT Nguyễn Văn Trỗi",
    grade: "GRADE_10",
    className: "10C1",
    guardianName: "Bùi Thị Hạnh",
    relationship: "MOTHER",
    hardships: ["POOR_HOUSEHOLD", "ORPHAN_ONE", "REMOTE_AREA"],
    appHardships: ["POOR_HOUSEHOLD", "ORPHANED", "REMOTE_AREA"],
  },
  {
    fullName: "Đặng Hữu Phước",
    gender: "MALE",
    wardCode: "22333",
    schoolName: "Trường THCS Võ Thị Sáu",
    grade: "GRADE_9",
    className: "9A1",
    guardianName: "Đặng Thị Nga",
    relationship: "OTHER",
    hardships: ["POOR_HOUSEHOLD", "ORPHAN_BOTH", "REMOTE_AREA"],
    appHardships: ["POOR_HOUSEHOLD", "ORPHANED", "REMOTE_AREA"],
  },
  {
    fullName: "Ngô Thị Thanh Trúc",
    gender: "FEMALE",
    wardCode: "22390",
    schoolName: "Trường THPT Phan Bội Châu",
    grade: "GRADE_11",
    className: "11B2",
    guardianName: "Ngô Văn Bình",
    relationship: "FATHER",
    hardships: ["POOR_HOUSEHOLD", "ORPHAN_ONE", "DISABILITY"],
    appHardships: ["POOR_HOUSEHOLD", "ORPHANED"],
  },
  {
    fullName: "Huỳnh Thị Kim Ngân",
    gender: "FEMALE",
    wardCode: "22366",
    schoolName: "Trường THPT Nguyễn Văn Trỗi",
    grade: "GRADE_12",
    className: "12C2",
    guardianName: "Huỳnh Văn Tài",
    relationship: "FATHER",
    hardships: ["POOR_HOUSEHOLD", "ORPHAN_ONE"],
    appHardships: ["POOR_HOUSEHOLD", "ORPHANED"],
  },
  {
    fullName: "Đỗ Tuấn Kiệt",
    gender: "MALE",
    wardCode: "22333",
    schoolName: "Trường THPT Hoàng Hoa Thám",
    grade: "GRADE_10",
    className: "10A2",
    guardianName: "Đỗ Thị Cúc",
    relationship: "MOTHER",
    hardships: ["POOR_HOUSEHOLD", "ORPHAN_ONE", "SPECIALLY_DIFFICULT"],
    appHardships: ["POOR_HOUSEHOLD", "ORPHANED"],
  },
  {
    fullName: "Mai Hoàng Long",
    gender: "MALE",
    wardCode: "22366",
    schoolName: "Trường THPT Nguyễn Văn Trỗi",
    grade: "GRADE_11",
    className: "11B3",
    guardianName: "Mai Thị Yến",
    relationship: "MOTHER",
    hardships: ["POOR_HOUSEHOLD", "ORPHAN_ONE"],
    appHardships: ["POOR_HOUSEHOLD", "ORPHANED"],
  },
  {
    fullName: "Đinh Thị Hồng Nhung",
    gender: "FEMALE",
    wardCode: "22366",
    schoolName: "Trường THPT Nguyễn Văn Trỗi",
    grade: "GRADE_10",
    className: "10C2",
    guardianName: "Đinh Văn Phúc",
    relationship: "FATHER",
    hardships: ["POOR_HOUSEHOLD", "ORPHAN_ONE", "DISABILITY"],
    appHardships: ["POOR_HOUSEHOLD", "ORPHANED"],
  },
  {
    fullName: "Phan Đức Anh",
    gender: "MALE",
    wardCode: "22390",
    schoolName: "Trường THPT Phan Bội Châu",
    grade: "GRADE_11",
    className: "11A2",
    guardianName: "Phan Thị Thu",
    relationship: "MOTHER",
    hardships: ["POOR_HOUSEHOLD", "REMOTE_AREA"],
    appHardships: ["POOR_HOUSEHOLD", "REMOTE_AREA"],
  },
  {
    fullName: "Lưu Đình Khôi",
    gender: "MALE",
    wardCode: "22333",
    schoolName: "Trường THCS Võ Thị Sáu",
    grade: "GRADE_9",
    className: "9A2",
    guardianName: "Lưu Thị Hương",
    relationship: "MOTHER",
    hardships: ["POOR_HOUSEHOLD", "ORPHAN_BOTH"],
    appHardships: ["POOR_HOUSEHOLD", "ORPHANED"],
  },
  {
    fullName: "Vương Thị Mỹ Duyên",
    gender: "FEMALE",
    wardCode: "22390",
    schoolName: "Trường THPT Phan Bội Châu",
    grade: "GRADE_12",
    className: "12B2",
    guardianName: "Vương Văn Long",
    relationship: "FATHER",
    hardships: ["NEAR_POOR_HOUSEHOLD", "ORPHAN_ONE", "REMOTE_AREA"],
    appHardships: ["NEAR_POOR_HOUSEHOLD", "ORPHANED", "REMOTE_AREA"],
  },
  {
    fullName: "Lý Thị Ngọc Ánh",
    gender: "FEMALE",
    wardCode: "22333",
    schoolName: "Trường THPT Hoàng Hoa Thám",
    grade: "GRADE_10",
    className: "10B1",
    guardianName: "Lý Văn Sơn",
    relationship: "FATHER",
    hardships: ["POOR_HOUSEHOLD", "REMOTE_AREA", "SPECIALLY_DIFFICULT"],
    appHardships: ["POOR_HOUSEHOLD", "REMOTE_AREA"],
  },
  {
    fullName: "Trịnh Thị Quỳnh Như",
    gender: "FEMALE",
    wardCode: "22390",
    schoolName: "Trường THPT Phan Bội Châu",
    grade: "GRADE_11",
    className: "11B5",
    guardianName: "Trịnh Văn Hải",
    relationship: "FATHER",
    hardships: ["NEAR_POOR_HOUSEHOLD", "ORPHAN_ONE", "REMOTE_AREA"],
    appHardships: ["NEAR_POOR_HOUSEHOLD", "ORPHANED", "REMOTE_AREA"],
  },
  {
    fullName: "Tống Gia Hưng",
    gender: "MALE",
    wardCode: "22333",
    schoolName: "Trường THCS Võ Thị Sáu",
    grade: "GRADE_9",
    className: "9B1",
    guardianName: "Tống Thị Liên",
    relationship: "MOTHER",
    hardships: ["POOR_HOUSEHOLD", "REMOTE_AREA"],
    appHardships: ["POOR_HOUSEHOLD", "REMOTE_AREA"],
  },
  // 5 Waitlist profiles (scores 80, 75, 69, 61, 50 — zero tie with rank #20 = 82)
  {
    fullName: "Tạ Quang Minh",
    gender: "MALE",
    wardCode: "22333",
    schoolName: "Trường THPT Hoàng Hoa Thám",
    grade: "GRADE_10",
    className: "10B3",
    guardianName: "Tạ Thị Phương",
    relationship: "MOTHER",
    hardships: ["NEAR_POOR_HOUSEHOLD", "ORPHAN_ONE", "REMOTE_AREA"],
    appHardships: ["NEAR_POOR_HOUSEHOLD", "ORPHANED", "REMOTE_AREA"],
  },
  {
    fullName: "Cao Tiến Đạt",
    gender: "MALE",
    wardCode: "22333",
    schoolName: "Trường THPT Hoàng Hoa Thám",
    grade: "GRADE_10",
    className: "10A4",
    guardianName: "Cao Thị Tâm",
    relationship: "MOTHER",
    hardships: ["POOR_HOUSEHOLD"],
    appHardships: ["POOR_HOUSEHOLD"],
  },
  {
    fullName: "Châu Thị Tuyết Nhi",
    gender: "FEMALE",
    wardCode: "22333",
    schoolName: "Trường THCS Võ Thị Sáu",
    grade: "GRADE_9",
    className: "9B2",
    guardianName: "Châu Văn Thắng",
    relationship: "FATHER",
    hardships: ["POOR_HOUSEHOLD"],
    appHardships: ["POOR_HOUSEHOLD"],
  },
  {
    fullName: "Lâm Thị Thanh Tâm",
    gender: "FEMALE",
    wardCode: "22333",
    schoolName: "Trường THCS Võ Thị Sáu",
    grade: "GRADE_9",
    className: "9C1",
    guardianName: "Lâm Văn Thành",
    relationship: "FATHER",
    hardships: ["NEAR_POOR_HOUSEHOLD", "ORPHAN_ONE"],
    appHardships: ["NEAR_POOR_HOUSEHOLD", "ORPHANED"],
  },
  {
    fullName: "Kiều Minh Đức",
    gender: "MALE",
    wardCode: "22333",
    schoolName: "Trường THCS Võ Thị Sáu",
    grade: "GRADE_9",
    className: "9C2",
    guardianName: "Kiều Thị Đào",
    relationship: "MOTHER",
    hardships: ["NEAR_POOR_HOUSEHOLD", "REMOTE_AREA"],
    appHardships: ["NEAR_POOR_HOUSEHOLD", "REMOTE_AREA"],
  },
  // 5 clean spare students for live manual/E2E testing
  {
    fullName: "Nguyễn Thị Gia Hân",
    gender: "FEMALE",
    wardCode: "22366",
    schoolName: "Trường THPT Nguyễn Văn Trỗi",
    grade: "GRADE_11",
    className: "11A4",
    guardianName: "Nguyễn Văn Hòa",
    relationship: "FATHER",
    hardships: ["NEAR_POOR_HOUSEHOLD"],
    appHardships: ["NEAR_POOR_HOUSEHOLD"],
  },
  {
    fullName: "Phạm Nhật Minh",
    gender: "MALE",
    wardCode: "22333",
    schoolName: "Trường THPT Hoàng Hoa Thám",
    grade: "GRADE_12",
    className: "12B3",
    guardianName: "Phạm Thị Loan",
    relationship: "MOTHER",
    hardships: ["POOR_HOUSEHOLD"],
    appHardships: ["POOR_HOUSEHOLD"],
  },
  {
    fullName: "Trần Thị Minh Châu",
    gender: "FEMALE",
    wardCode: "22390",
    schoolName: "Trường THPT Phan Bội Châu",
    grade: "GRADE_10",
    className: "10B2",
    guardianName: "Trần Văn Khánh",
    relationship: "FATHER",
    hardships: ["NEAR_POOR_HOUSEHOLD", "REMOTE_AREA"],
    appHardships: ["NEAR_POOR_HOUSEHOLD", "REMOTE_AREA"],
  },
  {
    fullName: "Lê Hoàng Phúc",
    gender: "MALE",
    wardCode: "22366",
    schoolName: "Trường THPT Nguyễn Văn Trỗi",
    grade: "GRADE_9",
    className: "9B3",
    guardianName: "Lê Thị Trang",
    relationship: "MOTHER",
    hardships: ["POOR_HOUSEHOLD", "ORPHAN_ONE"],
    appHardships: ["POOR_HOUSEHOLD", "ORPHANED"],
  },
  {
    fullName: "Đào Thị Phương Anh",
    gender: "FEMALE",
    wardCode: "22333",
    schoolName: "Trường THPT Hoàng Hoa Thám",
    grade: "GRADE_12",
    className: "12C4",
    guardianName: "Đào Văn Quý",
    relationship: "FATHER",
    hardships: ["POOR_HOUSEHOLD"],
    appHardships: ["POOR_HOUSEHOLD"],
  },
];

const shiftDays = (baseDate, days) => {
  const d = new Date(baseDate.getTime() + days * 24 * 60 * 60 * 1000);
  return d;
};

const createMinimalDemoPdfBuffer = (
  label = "Edunity Demo Verification Document",
) => {
  const safeText = String(label).replace(/[()\\]/g, "");
  return Buffer.from(
    `%PDF-1.4\n1 0 obj<<>>endobj\n2 0 obj<<>>endobj\n3 0 obj<</Length ${safeText.length + 32}>>stream\nBT (${safeText}) Tj ET\nendstream\nendobj\ntrailer<< /Root 1 0 R >>\n%%EOF\n`,
    "utf8",
  );
};

async function cleanDemoCampaignArtifacts() {
  const oldCampaigns = await ScholarshipCampaign.find({
    title: { $in: DUAL_DEMO_CAMPAIGN_TITLES },
  })
    .select("_id")
    .lean();

  const campaignIds = oldCampaigns.map((c) => c._id);
  if (campaignIds.length > 0) {
    const [oldApps, oldContribs, oldScholarships] = await Promise.all([
      ScholarshipApplication.find({ campaignId: { $in: campaignIds } })
        .select("_id")
        .lean(),
      SponsorContribution.find({ campaignId: { $in: campaignIds } })
        .select("_id")
        .lean(),
      Scholarship.find({ campaignId: { $in: campaignIds } })
        .select("_id")
        .lean(),
    ]);
    const appIds = oldApps.map((a) => a._id);
    const contribIds = oldContribs.map((c) => c._id);
    const scholarshipIds = oldScholarships.map((s) => s._id);

    await Promise.all([
      ScholarshipUsage.deleteMany({
        $or: [
          { campaignId: { $in: campaignIds } },
          ...(scholarshipIds.length > 0
            ? [{ scholarshipId: { $in: scholarshipIds } }]
            : []),
        ],
      }),
      Scholarship.deleteMany({ campaignId: { $in: campaignIds } }),
      ScholarshipAwardBatchItem.deleteMany({
        campaignId: { $in: campaignIds },
      }),
      ScholarshipAwardBatch.deleteMany({ campaignId: { $in: campaignIds } }),
      VerificationBatchItem.deleteMany({ campaignId: { $in: campaignIds } }),
      VerificationBatch.deleteMany({ campaignId: { $in: campaignIds } }),
      VerificationReview.deleteMany({ campaignId: { $in: campaignIds } }),
      VerificationReportRevision.deleteMany({
        campaignId: { $in: campaignIds },
      }),
      VerificationReport.deleteMany({ campaignId: { $in: campaignIds } }),
      VerificationSupplementRequest.deleteMany({
        campaignId: { $in: campaignIds },
      }),
      VerificationAssignment.deleteMany({ campaignId: { $in: campaignIds } }),
      VerificationAssignmentBatch.deleteMany({
        campaignId: { $in: campaignIds },
      }),
      ...(appIds.length > 0
        ? [
            VerificationDocument.deleteMany({ applicationId: { $in: appIds } }),
            PaperDossierReceipt.deleteMany({ applicationId: { $in: appIds } }),
            GuardianConsent.deleteMany({ applicationId: { $in: appIds } }),
          ]
        : []),
      ScholarshipApplication.deleteMany({ campaignId: { $in: campaignIds } }),
      ScholarshipFundingReconciliation.deleteMany({
        campaignId: { $in: campaignIds },
      }),
      CampaignTransparencyReport.deleteMany({
        campaignId: { $in: campaignIds },
      }),
      ...(contribIds.length > 0
        ? [
            RefundCase.deleteMany({
              relatedContributionId: { $in: contribIds },
            }),
            Transaction.deleteMany({
              relatedContributionId: { $in: contribIds },
            }),
          ]
        : []),
      SponsorContribution.deleteMany({ campaignId: { $in: campaignIds } }),
    ]);

    await ScholarshipCampaign.deleteMany({ _id: { $in: campaignIds } });
  }

  // Clean synthetic PayOS demo references leftover if any
  await SponsorContribution.deleteMany({
    paymentReference: { $regex: /^PAYOS-DEMO-(TB|GD)-/ },
  });

  // Clean ONLY the 3 demo verification orgs + their memberships (preserve real orgs such as Trường THPT Đồng Yên)
  const oldOrgs = await VerificationOrganization.find({
    code: { $in: DEMO_ORG_CODES },
  })
    .select("_id")
    .lean();
  const orgIds = oldOrgs.map((o) => o._id);
  if (orgIds.length > 0) {
    await VerificationOrganizationMember.deleteMany({
      organizationId: { $in: orgIds },
    });
    await VerificationOrganization.deleteMany({ _id: { $in: orgIds } });
  }
}

async function upsertDualDemoAccounts() {
  const adminUser = await User.findOneAndUpdate(
    { email: "admin.v3demo@edunity.vn" },
    {
      $set: {
        email: "admin.v3demo@edunity.vn",
        passwordHash,
        mustChangePassword: false,
        role: "ADMIN",
        status: "ACTIVE",
        isDeleted: false,
        deletedAt: null,
        adminProfile: { permissions: ["ALL"], isSuperAdmin: true },
      },
    },
    { upsert: true, new: true },
  );

  const upsertVerifier = (email, fullName, phone, position) =>
    User.findOneAndUpdate(
      { email },
      {
        $set: {
          email,
          passwordHash,
          mustChangePassword: false,
          role: "VERIFIER",
          status: "ACTIVE",
          isDeleted: false,
          deletedAt: null,
          verifierProfile: { fullName, phone, position },
        },
      },
      { upsert: true, new: true },
    );

  const managerCamPhuc = await upsertVerifier(
    "manager.camphuc.demo@edunity.vn",
    "Nguyễn Văn Trưởng",
    "0905123456",
    "Trưởng ban thẩm duyệt Bắc Nha Trang",
  );
  const staffCamPhuc = await upsertVerifier(
    "staff.camphuc.demo@edunity.vn",
    "Lê Thị Thảo",
    "0905123457",
    "Cán bộ xác minh thực địa",
  );
  const managerDienKhanh = await upsertVerifier(
    "manager.dienkhanh.demo@edunity.vn",
    "Trần Đình Trọng",
    "0905223456",
    "Trưởng ban thẩm duyệt Nha Trang",
  );
  const staffDienKhanh = await upsertVerifier(
    "staff.dienkhanh.demo@edunity.vn",
    "Hoàng Minh Tuấn",
    "0905223457",
    "Cán bộ xác minh thực địa",
  );
  const managerPhanBoiChau = await upsertVerifier(
    "manager.phanboichau.demo@edunity.vn",
    "Phạm Hải Yến",
    "0905323456",
    "Phó Hiệu trưởng phụ trách học bổng",
  );
  const staffPhanBoiChau = await upsertVerifier(
    "staff.phanboichau.demo@edunity.vn",
    "Đỗ Anh Quân",
    "0905323457",
    "Giáo viên chủ nhiệm phụ trách",
  );

  const studentDonor = await User.findOneAndUpdate(
    { email: "donor.student.demo@edunity.vn" },
    {
      $set: {
        email: "donor.student.demo@edunity.vn",
        passwordHash,
        mustChangePassword: false,
        role: "STUDENT",
        status: "ACTIVE",
        isDeleted: false,
        deletedAt: null,
        studentProfile: {
          fullName: "Nguyễn Văn Đóng Góp",
          dateOfBirth: new Date("2008-05-15"),
        },
      },
    },
    { upsert: true, new: true },
  );

  const teacherDonor = await User.findOneAndUpdate(
    { email: "donor.teacher.demo@edunity.vn" },
    {
      $set: {
        email: "donor.teacher.demo@edunity.vn",
        passwordHash,
        mustChangePassword: false,
        role: "TEACHER",
        status: "ACTIVE",
        isDeleted: false,
        deletedAt: null,
        teacherProfile: {
          fullName: "Cô Trần Thị Mai",
          verificationStatus: "VERIFIED",
        },
      },
    },
    { upsert: true, new: true },
  );

  const studentUsers = [];
  for (let i = 0; i < DEMO_STUDENT_PROFILES.length; i++) {
    const pad = String(i + 1).padStart(2, "0");
    const profile = DEMO_STUDENT_PROFILES[i];
    const birthYear =
      profile.grade === "GRADE_12"
        ? 2009
        : profile.grade === "GRADE_11"
          ? 2010
          : profile.grade === "GRADE_10"
            ? 2011
            : 2012;
    const stu = await User.findOneAndUpdate(
      { email: `student.v3demo${pad}@edunity.vn` },
      {
        $set: {
          email: `student.v3demo${pad}@edunity.vn`,
          passwordHash,
          mustChangePassword: false,
          role: "STUDENT",
          status: "ACTIVE",
          isDeleted: false,
          deletedAt: null,
          studentProfile: {
            fullName: profile.fullName,
            dateOfBirth: new Date(
              `${birthYear}-03-${String((i % 20) + 5).padStart(2, "0")}`,
            ),
          },
        },
      },
      { upsert: true, new: true },
    );
    studentUsers.push({ user: stu, profile, index: i });
  }

  return {
    adminUser,
    verifiers: {
      managerCamPhuc,
      staffCamPhuc,
      managerDienKhanh,
      staffDienKhanh,
      managerPhanBoiChau,
      staffPhanBoiChau,
    },
    studentDonor,
    teacherDonor,
    studentUsers,
  };
}

async function createDemoVerificationOrgs(adminUser, verifiers) {
  const orgDefinitions = [
    {
      code: "ORG-CAMPHUC-DEMO",
      name: "UBND Phường Bắc Nha Trang (Đơn vị xác minh)",
      shortName: "UBND Bắc Nha Trang",
      type: "LOCAL_AUTHORITY",
      email: "ubnd.bacnhatrang.demo@khanhhoa.gov.vn",
      phone: "02583856111",
      address: "Phường Bắc Nha Trang, Khánh Hòa",
      wardCode: "22333",
      wardName: "Phường Bắc Nha Trang",
      manager: verifiers.managerCamPhuc,
      staff: verifiers.staffCamPhuc,
      repName: "Nguyễn Văn Trưởng",
      repPosition: "Trưởng ban thẩm duyệt",
      repPhone: "0905123456",
      scopes: [
        {
          scopeType: "RESIDENCE",
          provinceCode: "56",
          provinceName: "Khánh Hòa",
          coverage: "SELECTED_WARDS",
          wardCodes: ["22333"],
          wardNames: ["Phường Bắc Nha Trang"],
          status: "ACTIVE",
          effectiveFrom: new Date(),
        },
      ],
    },
    {
      code: "ORG-DIENKHANH-DEMO",
      name: "UBND Phường Nha Trang (Đơn vị xác minh)",
      shortName: "UBND Phường Nha Trang",
      type: "LOCAL_AUTHORITY",
      email: "ubnd.nhatrang.demo@khanhhoa.gov.vn",
      phone: "02583856222",
      address: "Phường Nha Trang, Khánh Hòa",
      wardCode: "22366",
      wardName: "Phường Nha Trang",
      manager: verifiers.managerDienKhanh,
      staff: verifiers.staffDienKhanh,
      repName: "Trần Đình Trọng",
      repPosition: "Trưởng ban thẩm duyệt",
      repPhone: "0905223456",
      scopes: [
        {
          scopeType: "RESIDENCE",
          provinceCode: "56",
          provinceName: "Khánh Hòa",
          coverage: "SELECTED_WARDS",
          wardCodes: ["22366"],
          wardNames: ["Phường Nha Trang"],
          status: "ACTIVE",
          effectiveFrom: new Date(),
        },
      ],
    },
    {
      code: "ORG-PHANBOICHAU-DEMO",
      name: "Trường THPT Phan Bội Châu",
      shortName: "THPT Phan Bội Châu",
      type: "SCHOOL",
      email: "thpt.phanboichau.demo@khanhhoa.edu.vn",
      phone: "02583856333",
      address: "Phường Tây Nha Trang, Khánh Hòa",
      wardCode: "22390",
      wardName: "Phường Tây Nha Trang",
      manager: verifiers.managerPhanBoiChau,
      staff: verifiers.staffPhanBoiChau,
      repName: "Phạm Hải Yến",
      repPosition: "Phó Hiệu trưởng",
      repPhone: "0905323456",
      scopes: [
        {
          scopeType: "SCHOOL",
          provinceCode: "56",
          provinceName: "Khánh Hòa",
          coverage: "SELECTED_WARDS",
          wardCodes: ["22390"],
          wardNames: ["Phường Tây Nha Trang"],
          schoolIds: ["SCHOOL-PBC-KH"],
          schoolNames: ["Trường THPT Phan Bội Châu"],
          status: "ACTIVE",
          effectiveFrom: new Date(),
        },
      ],
    },
  ];

  const created = {};
  for (const def of orgDefinitions) {
    const org = await VerificationOrganization.create({
      code: def.code,
      name: def.name,
      shortName: def.shortName,
      type: def.type,
      email: def.email,
      phone: def.phone,
      address: def.address,
      provinceCode: "56",
      provinceName: "Khánh Hòa",
      wardCode: def.wardCode,
      wardName: def.wardName,
      status: "ACTIVE",
      qualificationVerified: true,
      qualificationVerifiedAt: new Date(),
      qualificationVerifiedBy: adminUser._id,
      representative: {
        fullName: def.repName,
        position: def.repPosition,
        email: def.manager.email,
        phone: def.repPhone,
      },
      scopes: def.scopes,
    });

    const mgrMember = await VerificationOrganizationMember.create({
      organizationId: org._id,
      userId: def.manager._id,
      memberRole: "MANAGER",
      position: def.repPosition,
      status: "ACTIVE",
      joinedAt: new Date(),
      activatedAt: new Date(),
    });

    const staffMember = await VerificationOrganizationMember.create({
      organizationId: org._id,
      userId: def.staff._id,
      memberRole: "STAFF",
      position: "Cán bộ thẩm định",
      status: "ACTIVE",
      joinedAt: new Date(),
      activatedAt: new Date(),
    });

    created[def.code] = {
      org,
      managerUser: def.manager,
      mgrMember,
      staffUser: def.staff,
      staffMember,
    };
  }
  return created;
}

async function seedSimulatedContributionsAndReconcile(
  adminId,
  campaignId,
  donations,
  reconcileReason,
) {
  for (const item of donations) {
    await SponsorContribution.create({
      campaignId,
      sponsorId: item.userId || null,
      contributorUserId: item.userId || null,
      contributionSource: item.source,
      amount: item.amount,
      refundedAmount: 0,
      contributionStatus: "PENDING",
      paymentReference: item.paymentReference,
      orderCode: item.orderCode,
      provider: "PAYOS",
      gateway: "PAYOS",
      providerStatus: "PENDING",
      isAnonymous: Boolean(item.isAnonymous),
      donorDisplayName: item.donorDisplayName,
      donorNameSource: item.donorNameSource,
      donorMessage: item.donorMessage,
    });

    const webhookRes = await contributionService.processWebhook(
      item.paymentReference,
      "SUCCESS",
    );
    if (!webhookRes || webhookRes.contributionStatus !== "COMPLETED") {
      throw new Error(
        `Webhook simulation failed for ${item.paymentReference}: ${JSON.stringify(webhookRes)}`,
      );
    }
  }

  await campaignService.closeFunding(
    adminId,
    campaignId,
    "Hoàn tất mục tiêu gây quỹ và khóa cổng đóng góp",
  );
  await campaignService.reconcileCampaignFunding(adminId, campaignId, {
    reason: reconcileReason,
  });
}

async function seedDualDemoCampaigns(options = {}) {
  const { cleanExisting = true } = options;

  const defaultUri = "mongodb://127.0.0.1:27017/edunity_demo_scholarship";
  const dbUri = options.dbUri || process.env.TEST_MONGODB_URI || defaultUri;

  if (mongoose.connection.readyState === 0) {
    await mongoose.connect(dbUri);
  }

  const dbName = mongoose.connection.name;
  const activeUri = mongoose.connection.client?.s?.url || dbUri;
  assertSafeDatabaseTarget(dbName, activeUri);

  console.log(`[FIX 08 SEED] Connected safely to database: "${dbName}"`);

  if (cleanExisting) {
    console.log(
      "[FIX 08 SEED] Cleaning old demo campaign artifacts (real PayOS & baseline data untouched)...",
    );
    await cleanDemoCampaignArtifacts();
  }

  console.log(
    "[FIX 08 SEED] Upserting demo accounts & 3 verification organizations...",
  );
  const { adminUser, verifiers, studentDonor, teacherDonor, studentUsers } =
    await upsertDualDemoAccounts();
  const orgMap = await createDemoVerificationOrgs(adminUser, verifiers);

  const now = new Date();

  // Validate QĐ 19/2025 locations dynamically from locationService
  const loc22333 = locationService.assertValidLocation("56", "22333", {
    requireWard: true,
  });
  const loc22366 = locationService.assertValidLocation("56", "22366", {
    requireWard: true,
  });
  const loc22390 = locationService.assertValidLocation("56", "22390", {
    requireWard: true,
  });
  const wardDetails = {
    22333: loc22333.ward,
    22366: loc22366.ward,
    22390: loc22390.ward,
  };

  // =========================================================================
  // CAMPAIGN 01 — Tiếp bước đến trường 2026 (Ready for 20-slot award selection)
  // =========================================================================
  console.log("[FIX 08 SEED] Creating Campaign 01: 'Tiếp bước đến trường 2026'...");
  const c1PriorityCriteria = [
    {
      code: "POOR_HOUSEHOLD",
      label: "Hộ nghèo",
      sourceField: "HARDSHIP_CATEGORY",
      matchValue: "POOR_HOUSEHOLD",
      points: 64,
      exclusiveGroup: "POVERTY_STATUS",
      enabled: true,
      order: 1,
    },
    {
      code: "NEAR_POOR_HOUSEHOLD",
      label: "Hộ cận nghèo",
      sourceField: "HARDSHIP_CATEGORY",
      matchValue: "NEAR_POOR_HOUSEHOLD",
      points: 32,
      exclusiveGroup: "POVERTY_STATUS",
      enabled: true,
      order: 2,
    },
    {
      code: "ORPHANED",
      label: "Trẻ mồ côi (cha/mẹ hoặc cả hai)",
      sourceField: "HARDSHIP_CATEGORY",
      matchValue: "ORPHANED",
      points: 24,
      enabled: true,
      order: 3,
    },
    {
      code: "REMOTE_AREA",
      label: "Vùng sâu vùng xa",
      sourceField: "HARDSHIP_CATEGORY",
      matchValue: "REMOTE_AREA",
      points: 13,
      enabled: true,
      order: 4,
    },
    {
      code: "POVERTY_CERT",
      label: "Giấy chứng nhận hộ nghèo / cận nghèo",
      sourceField: "HAS_POVERTY_CERTIFICATE",
      matchValue: "true",
      points: 4,
      enabled: true,
      order: 5,
    },
    {
      code: "GRADE_12",
      label: "Học sinh Lớp 12 cuối cấp",
      sourceField: "GRADE_LEVEL",
      matchValue: "GRADE_12",
      points: 10,
      exclusiveGroup: "GRADE_LEVEL_GROUP",
      enabled: true,
      order: 6,
    },
    {
      code: "GRADE_11",
      label: "Học sinh Lớp 11",
      sourceField: "GRADE_LEVEL",
      matchValue: "GRADE_11",
      points: 6,
      exclusiveGroup: "GRADE_LEVEL_GROUP",
      enabled: true,
      order: 7,
    },
    {
      code: "GRADE_10",
      label: "Học sinh Lớp 10",
      sourceField: "GRADE_LEVEL",
      matchValue: "GRADE_10",
      points: 3,
      exclusiveGroup: "GRADE_LEVEL_GROUP",
      enabled: true,
      order: 8,
    },
    {
      code: "GRADE_9",
      label: "Học sinh Lớp 9",
      sourceField: "GRADE_LEVEL",
      matchValue: "GRADE_9",
      points: 1,
      exclusiveGroup: "GRADE_LEVEL_GROUP",
      enabled: true,
      order: 9,
    },
    {
      code: "SCHOOL_PBC",
      label: "Trường THPT Phan Bội Châu",
      sourceField: "SCHOOL_NAME",
      matchValue: "Trường THPT Phan Bội Châu",
      points: 7,
      enabled: true,
      order: 10,
    },
    {
      code: "SCHOOL_HHT",
      label: "Trường THPT Hoàng Hoa Thám",
      sourceField: "SCHOOL_NAME",
      matchValue: "Trường THPT Hoàng Hoa Thám",
      points: 4,
      enabled: true,
      order: 11,
    },
  ];

  const c1Created = await campaignService.createCampaign(adminUser._id, {
    title: "Tiếp bước đến trường 2026",
    description:
      "Chiến dịch học bổng hỗ trợ học sinh THCS/THPT có hoàn cảnh khó khăn tiếp tục đến trường năm học 2025-2026. Quy trình xác minh qua đối tác địa phương và nhà trường.",
    eligibilityCriteria:
      "Học sinh từ Lớp 6 đến Lớp 12 đang theo học tại các trường phổ thông, thuộc hộ nghèo/cận nghèo hoặc hoàn cảnh đặc biệt khó khăn, được đối tác xác minh trực tiếp.",
    verificationWorkflow: "ORGANIZATION_BASED",
    timelineMode: "SEQUENTIAL",
    targetBudget: 30000000,
    awardAmountPerStudent: 1500000,
    expectedSlots: 20,
    allowSlotExpansion: false,
    fundingStart: shiftDays(now, -30),
    fundingEnd: shiftDays(now, -10),
    applicationStart: shiftDays(now, -8),
    applicationEnd: shiftDays(now, 5),
    priorityCriteria: c1PriorityCriteria,
    tieBreakRules: [
      {
        ruleCode: "POVERTY_TIER",
        label: "Ưu tiên mức độ hộ nghèo / cận nghèo",
        order: 1,
      },
      {
        ruleCode: "SUBMISSION_TIME",
        label: "Ưu tiên hồ sơ nộp sớm hơn",
        order: 2,
      },
    ],
  });

  await campaignService.publishCampaign(adminUser._id, c1Created._id);

  await seedSimulatedContributionsAndReconcile(
    adminUser._id,
    c1Created._id,
    [
      {
        userId: null,
        source: "PUBLIC_GUEST",
        amount: 15000000,
        paymentReference: "PAYOS-DEMO-TB-01",
        orderCode: 991001001,
        donorDisplayName: "Quỹ Khuyến Học Khánh Hòa",
        donorNameSource: "CUSTOM",
        donorMessage: "Chúc các em học sinh vững bước đến trường.",
      },
      {
        userId: studentDonor._id,
        source: "PUBLIC_AUTHENTICATED",
        amount: 5000000,
        paymentReference: "PAYOS-DEMO-TB-02",
        orderCode: 991001002,
        donorDisplayName: "Nguyễn Văn Đóng Góp (Học sinh)",
        donorNameSource: "CUSTOM",
        donorMessage: "Ủng hộ các bạn học sinh vượt khó.",
      },
      {
        userId: teacherDonor._id,
        source: "PUBLIC_AUTHENTICATED",
        amount: 10000000,
        paymentReference: "PAYOS-DEMO-TB-03",
        orderCode: 991001003,
        donorDisplayName: "Cô Trần Thị Mai (Giáo viên)",
        donorNameSource: "CUSTOM",
        donorMessage: "Chúc mừng 20 suất học bổng Tiếp bước đến trường 2026.",
      },
    ],
    "Đối soát quỹ tài trợ chiến dịch Tiếp bước đến trường 2026 (30.000.000đ / 20 suất)",
  );

  console.log(
    "[FIX 08 SEED] Submitting & verifying 25 student dossiers for Campaign 01...",
  );
  const orgBuckets = {
    "ORG-PHANBOICHAU-DEMO": [],
    "ORG-CAMPHUC-DEMO": [],
    "ORG-DIENKHANH-DEMO": [],
  };
  const createdEntries = [];

  for (let i = 0; i < 25; i++) {
    const { user: stuUser, profile } = studentUsers[i];
    const pad = String(i + 1).padStart(2, "0");
    const dobYear =
      profile.grade === "GRADE_12"
        ? 2009
        : profile.grade === "GRADE_11"
          ? 2010
          : profile.grade === "GRADE_10"
            ? 2011
            : 2012;
    const dobIso = `${dobYear}-04-${String((i % 20) + 5).padStart(2, "0")}`;
    const phone = `09123400${pad}`;
    const guardianPhone = `09876500${pad}`;
    const ward = wardDetails[profile.wardCode];
    const orgCode =
      profile.schoolName === "Trường THPT Phan Bội Châu"
        ? "ORG-PHANBOICHAU-DEMO"
        : profile.wardCode === "22333"
          ? "ORG-CAMPHUC-DEMO"
          : "ORG-DIENKHANH-DEMO";

    const app = await scholarshipService.createDossier(
      stuUser._id,
      c1Created._id,
      {
        saveAsDraft: false,
        verificationConsent: true,
        applicantInfo: {
          fullName: profile.fullName,
          dob: dobIso,
          phone,
          email: stuUser.email,
          residenceProvinceCode: "56",
          residenceWardCode: profile.wardCode,
          permanentAddress: `Số ${10 + i} Đường 2/4, ${ward.name}, Khánh Hòa`,
          isDisadvantaged: true,
          hardshipCategories: profile.appHardships,
        },
        guardianInfo: {
          fullName: profile.guardianName,
          relationship: profile.relationship,
          phone: guardianPhone,
        },
        schoolInfo: {
          schoolName: profile.schoolName,
          gradeLevel: profile.grade,
          className: profile.className,
          academicYear: "2025-2026",
        },
        statement: `Em ${profile.fullName} (${profile.className}) cam kết sử dụng học bổng phục vụ việc học trên Edunity.`,
      },
    );

    orgBuckets[orgCode].push(app._id);
    createdEntries.push({
      index: i,
      pad,
      stuUser,
      profile,
      dobIso,
      phone,
      guardianPhone,
      app,
      orgCode,
      wardName: ward.name,
    });
  }

  // Assign all 25 applications via real bulk-assignment service
  const assignmentByAppId = new Map();
  for (const [orgCode, appIds] of Object.entries(orgBuckets)) {
    if (appIds.length === 0) continue;
    const orgInfo = orgMap[orgCode];
    await verificationAssignmentService.executeBulkAssignment(
      adminUser._id,
      c1Created._id,
      {
        applicationIds: appIds,
        organizationId: orgInfo.org._id,
        deadlineAt: shiftDays(now, 3),
        assignmentMethod: "BULK_SELECTION",
        idempotencyKey: `FIX08-ASSIGN-${c1Created._id}-${orgCode}`,
      },
    );

    const createdAssigns = await VerificationAssignment.find({
      campaignId: c1Created._id,
      organizationId: orgInfo.org._id,
      isCurrent: true,
    })
      .select("_id applicationId")
      .lean();
    for (const a of createdAssigns) {
      assignmentByAppId.set(String(a.applicationId), {
        assignmentId: a._id,
        orgCode,
      });
    }
  }

  // Walk every dossier through full Partner Verification -> Manager Handover -> Admin Acceptance
  const c1Scores = [];
  const pdfBuffer = createMinimalDemoPdfBuffer(
    "Chung nhan hoan canh hoc sinh Edunity V3",
  );

  for (const entry of createdEntries) {
    const info = assignmentByAppId.get(String(entry.app._id));
    if (!info) throw new Error(`Missing assignment for ${entry.app._id}`);
    const orgInfo = orgMap[info.orgCode];
    const mgrUserId = orgInfo.managerUser._id;

    await verificationAssignmentService.verifierReceiveAssignment(
      orgInfo.managerUser,
      orgInfo.mgrMember,
      info.assignmentId,
    );
    await dossierVerificationService.startVerification(
      mgrUserId,
      info.assignmentId,
    );

    await dossierVerificationService.updateVerifiedProfile(
      mgrUserId,
      info.assignmentId,
      {
        fullName: entry.profile.fullName,
        dob: entry.dobIso,
        gender: entry.profile.gender,
        idType: "CCCD",
        idNumber: `0563090010${entry.pad}`,
        residenceProvinceCode: "56",
        residenceWardCode: entry.profile.wardCode,
        residenceAddressDetail: `Số ${10 + entry.index} Đường 2/4, ${entry.wardName}`,
        phone: entry.phone,
      },
    );

    await dossierVerificationService.updateVerifiedGuardian(
      mgrUserId,
      info.assignmentId,
      {
        fullName: entry.profile.guardianName,
        relationship: entry.profile.relationship,
        phone: entry.guardianPhone,
      },
    );

    await dossierVerificationService.updateVerifiedSchool(
      mgrUserId,
      info.assignmentId,
      {
        schoolName: entry.profile.schoolName,
        gradeLevel: entry.profile.grade,
        className: entry.profile.className,
        academicYear: "2025-2026",
      },
    );

    const povertyCategoryKey = entry.profile.hardships.includes("NEAR_POOR_HOUSEHOLD")
      ? "NEAR_POOR_HOUSEHOLD"
      : "POOR_HOUSEHOLD";
    const otherPovertyKey =
      povertyCategoryKey === "NEAR_POOR_HOUSEHOLD"
        ? "POOR_HOUSEHOLD"
        : "NEAR_POOR_HOUSEHOLD";

    const povertyDoc =
      await dossierVerificationService.uploadVerificationDocument(
        mgrUserId,
        info.assignmentId,
        {
          buffer: pdfBuffer,
          mimetype: "application/pdf",
          originalname: `so-ho-ngheo-${entry.pad}.pdf`,
          size: pdfBuffer.length,
        },
        {
          checklistItemCode: "POVERTY_CERTIFICATE",
          hardshipCategoryKey: povertyCategoryKey,
          title: `Giấy chứng nhận hộ nghèo / cận nghèo - ${entry.profile.fullName}`,
          documentType: "SCHOLARSHIP_PROOF",
        },
      );
    await dossierVerificationService.verifyDocument(
      mgrUserId,
      info.assignmentId,
      povertyDoc.document._id,
      {
        status: "VERIFIED",
        verificationMethod: "DIRECT_EXAMINATION",
        notes: "Đã đối chiếu bản chính tại địa phương",
      },
    );

    const assessedCategories = entry.profile.hardships.map((key) => ({
      categoryKey: key,
      status: "VERIFIED",
      notes: "Đã xác minh thực tế tại gia đình và nhà trường",
    }));
    assessedCategories.push({
      categoryKey: otherPovertyKey,
      status: "NOT_APPLICABLE",
      notes: "Không thuộc diện này theo kết quả đối chiếu",
    });

    await dossierVerificationService.updateHardshipAssessment(
      mgrUserId,
      info.assignmentId,
      {
        categories: assessedCategories,
        familyCircumstancesDetail: `Gia đình học sinh ${entry.profile.fullName} thuộc diện được xác minh trực tiếp, cần hỗ trợ học bổng để duy trì học tập.`,
        academicEffortDetail: "Có ý thức chuyên cần tốt, hạnh kiểm tốt.",
        verifierNotes:
          "Đủ điều kiện tham gia xét chọn học bổng Tiếp bước đến trường 2026.",
      },
    );

    await dossierVerificationService.createVerificationSession(
      mgrUserId,
      info.assignmentId,
      {
        method: "DIRECT_EXAMINATION",
        location: `${orgInfo.org.name} & gia đình học sinh`,
        findings: `Xác nhận đúng thông tin cư trú tại ${entry.wardName}, trường ${entry.profile.schoolName} và hoàn cảnh khó khăn.`,
      },
    );

    await dossierVerificationService.updateConclusion(
      mgrUserId,
      info.assignmentId,
      {
        proposedConclusion: "ELIGIBLE",
        conclusionReason: `Hồ sơ của ${entry.profile.fullName} đủ điều kiện xét chọn và xếp hạng nhận học bổng Tiếp bước đến trường 2026.`,
      },
    );

    const submitRes = await dossierVerificationService.submitForReview(
      mgrUserId,
      info.assignmentId,
      {
        completeAndSubmitToAdmin: true,
        reviewNote: "Trưởng nhóm xác nhận hồ sơ đạt yêu cầu.",
        submissionNote:
          "Bàn giao kết quả thẩm định chính thức về Edunity Admin.",
      },
    );

    await verificationBatchService.acceptBatchItem(
      adminUser._id,
      submitRes.batchItemId,
    );
    c1Scores.push(
      submitRes.approvedPriorityScore ?? submitRes.proposedTotalScore,
    );
  }

  // Close application portal & align applicationEnd to completed date (keeps fundingEnd < applicationStart < applicationEnd < now)
  await campaignService.closeApplications(
    adminUser._id,
    c1Created._id,
    "Đóng tiếp nhận hồ sơ sau khi hoàn tất thẩm định 25 hồ sơ hợp lệ",
  );
  await ScholarshipCampaign.updateOne(
    { _id: c1Created._id },
    { $set: { applicationEnd: shiftDays(now, -1) } },
  );

  // Strict invariants check on Campaign 01 (ZERO awards allocated yet)
  const c1Readiness = await scholarshipAwardService.getSelectionReadiness(
    c1Created._id,
  );
  const c1Ranking = await scholarshipAwardService.getCandidatesAndRanking(
    c1Created._id,
    {},
  );
  const uniqueScoreCount = new Set(c1Scores).size;
  if (
    !c1Readiness.canBeginSelection ||
    c1Readiness.counts.assignedCount !== 25 ||
    c1Readiness.counts.adminAcceptedCount !== 25 ||
    c1Readiness.counts.pendingAdminReviewCount !== 0 ||
    c1Readiness.counts.adminRevisionRequiredCount !== 0
  ) {
    throw new Error(
      `Campaign 01 readiness failed: ${JSON.stringify(c1Readiness)}`,
    );
  }
  if (c1Ranking.candidates.length !== 25 || uniqueScoreCount !== 25) {
    throw new Error(
      `Expected 25 candidates with 25 distinct scores, got candidates=${c1Ranking.candidates.length}, uniqueScores=${uniqueScoreCount}`,
    );
  }
  if (c1Ranking.allocation?.cutoffTieDetected) {
    throw new Error("Unexpected cutoff tie detected in Campaign 01");
  }

  // =========================================================================
  // CAMPAIGN 02 — Góp dép đến trường (Open application portal 7 days, 0 apps)
  // =========================================================================
  console.log("[FIX 08 SEED] Creating Campaign 02: 'Góp dép đến trường'...");
  const c2PriorityCriteria = [
    {
      code: "POOR_HOUSEHOLD",
      label: "Hộ nghèo",
      sourceField: "HARDSHIP_CATEGORY",
      matchValue: "POOR_HOUSEHOLD",
      points: 45,
      exclusiveGroup: "POVERTY_STATUS",
      enabled: true,
      order: 1,
    },
    {
      code: "NEAR_POOR_HOUSEHOLD",
      label: "Hộ cận nghèo",
      sourceField: "HARDSHIP_CATEGORY",
      matchValue: "NEAR_POOR_HOUSEHOLD",
      points: 25,
      exclusiveGroup: "POVERTY_STATUS",
      enabled: true,
      order: 2,
    },
    {
      code: "ORPHANED",
      label: "Trẻ mồ côi (cha/mẹ hoặc cả hai)",
      sourceField: "HARDSHIP_CATEGORY",
      matchValue: "ORPHANED",
      points: 25,
      enabled: true,
      order: 3,
    },
    {
      code: "REMOTE_AREA",
      label: "Vùng sâu vùng xa",
      sourceField: "HARDSHIP_CATEGORY",
      matchValue: "REMOTE_AREA",
      points: 15,
      enabled: true,
      order: 4,
    },
    {
      code: "POVERTY_CERT",
      label: "Giấy chứng nhận hộ nghèo / cận nghèo",
      sourceField: "HAS_POVERTY_CERTIFICATE",
      matchValue: "true",
      points: 5,
      enabled: true,
      order: 5,
    },
    {
      code: "GRADE_12",
      label: "Học sinh Lớp 12",
      sourceField: "GRADE_LEVEL",
      matchValue: "GRADE_12",
      points: 8,
      exclusiveGroup: "GRADE_LEVEL_GROUP",
      enabled: true,
      order: 6,
    },
  ];

  const c2Created = await campaignService.createCampaign(adminUser._id, {
    title: "Góp dép đến trường",
    description:
      "Chiến dịch học bổng Góp dép đến trường hỗ trợ chi phí học tập cho học sinh vùng khó khăn và học sinh nghèo hiếu học.",
    eligibilityCriteria:
      "Học sinh từ Lớp 6 đến Lớp 12 cư trú tại địa bàn khó khăn hoặc thuộc hộ nghèo/cận nghèo, mồ côi, khuyết tật; sẵn sàng phối hợp đối tác địa phương xác minh.",
    verificationWorkflow: "ORGANIZATION_BASED",
    timelineMode: "SEQUENTIAL",
    targetBudget: 20000000,
    awardAmountPerStudent: 2000000,
    expectedSlots: 10,
    allowSlotExpansion: false,
    fundingStart: shiftDays(now, -20),
    fundingEnd: shiftDays(now, -5),
    applicationStart: shiftDays(now, -2),
    applicationEnd: shiftDays(new Date(), 7),
    priorityCriteria: c2PriorityCriteria,
    tieBreakRules: [
      {
        ruleCode: "POVERTY_TIER",
        label: "Ưu tiên mức độ hộ nghèo / cận nghèo",
        order: 1,
      },
      {
        ruleCode: "SUBMISSION_TIME",
        label: "Ưu tiên hồ sơ nộp sớm hơn",
        order: 2,
      },
    ],
  });

  await campaignService.publishCampaign(adminUser._id, c2Created._id);

  await seedSimulatedContributionsAndReconcile(
    adminUser._id,
    c2Created._id,
    [
      {
        userId: null,
        source: "PUBLIC_GUEST",
        amount: 12000000,
        paymentReference: "PAYOS-DEMO-GD-01",
        orderCode: 992001001,
        donorDisplayName: "Hội Cựu Học Sinh Khánh Hòa",
        donorNameSource: "CUSTOM",
        donorMessage: "Đồng hành cùng chiến dịch Góp dép đến trường.",
      },
      {
        userId: teacherDonor._id,
        source: "PUBLIC_AUTHENTICATED",
        amount: 8000000,
        paymentReference: "PAYOS-DEMO-GD-02",
        orderCode: 992001002,
        donorDisplayName: "Cô Trần Thị Mai (Giáo viên)",
        donorNameSource: "CUSTOM",
        donorMessage: "Gửi tặng 4 suất học bổng tới các em.",
      },
    ],
    "Đối soát quỹ tài trợ chiến dịch Góp dép đến trường (20.000.000đ / 10 suất)",
  );

  const c2AppCount = await ScholarshipApplication.countDocuments({
    campaignId: c2Created._id,
  });
  const c2AwardCount = await Scholarship.countDocuments({
    campaignId: c2Created._id,
  });
  if (c2AppCount !== 0 || c2AwardCount !== 0) {
    throw new Error(
      `Expected Campaign 02 to start empty, found apps=${c2AppCount}, awards=${c2AwardCount}`,
    );
  }

  console.log("[FIX 08 SEED] Completed cleanly!");
  console.log(
    `  - Campaign 01 ('Tiếp bước đến trường 2026'): ${c1Created._id} (25 eligible verified, 0 allocated, scores: ${Math.min(...c1Scores)}..${Math.max(...c1Scores)})`,
  );
  console.log(
    `  - Campaign 02 ('Góp dép đến trường'):       ${c2Created._id} (20,000,000 VND reconciled, open 7 days, 0 apps)`,
  );

  return {
    dbName,
    adminUserId: String(adminUser._id),
    campaign1Id: String(c1Created._id),
    campaign2Id: String(c2Created._id),
    scores: c1Scores,
  };
}

// CLI Execution
if (require.main === module) {
  const args = process.argv.slice(2);
  const testAllocation = args.includes("--test-allocation");
  const legacySingle = args.includes("--legacy-single");

  const runner = legacySingle
    ? () => seedScholarshipDemo({ testAllocation })
    : () => seedDualDemoCampaigns({ cleanExisting: true });

  runner()
    .then(() => {
      console.log("[SEED] Done.");
      process.exit(0);
    })
    .catch((err) => {
      console.error("[SEED ERROR]", err);
      process.exit(1);
    });
}

module.exports = {
  seedScholarshipDemo,
  seedDualDemoCampaigns,
  assertSafeDatabaseTarget,
};
