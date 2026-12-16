/**
 * Scholarship nomination: a school/agency (VERIFIER organization, account provisioned by Admin)
 * nominates its students and vouches for them with a stamped confirmation letter.
 * Students no longer apply themselves. Admin only sets per-organization quotas and checks the letter;
 * the submitted list then flows through the existing VerificationBatch → Admin accept → award pipeline.
 */
const crypto = require("crypto");
const mongoose = require("mongoose");
const {
  User,
  AuditLog,
  ScholarshipApplication,
  ScholarshipCampaign,
  Scholarship,
  ScholarshipAwardBatch,
  VerificationOrganization,
  VerificationAssignment,
  VerificationReport,
  VerificationReportRevision,
  VerificationBatch,
  VerificationBatchItem,
} = require("../models");
const { SUPPORTED_GRADE_LEVELS, GUARDIAN_RELATIONSHIPS } = require("../models/constants");
const { AppError, NOT_FOUND, FORBIDDEN } = require("../utils/errors");
const { validationError } = require("../utils/http");
const { encrypt, decrypt, blindIndex } = require("../utils/pii");
const { hashPasswordAsync, MIN_PASSWORD_LENGTH, MAX_PASSWORD_LENGTH } = require("../utils/password");
const { toNum } = require("../utils/money");
const { computeSnapshotHash } = require("../utils/snapshotHash");
const campaignService = require("./campaignService");
const {
  isCampaignFundingEnded,
  getCampaignPendingDonationRefunds,
  calculateCampaignBudget,
} = require("./campaignBudgetService");
const locationService = require("./locationService");
const storage = require("./storageService");
const batchService = require("./verificationBatchService");
const { generateApplicationCode } = require("./scholarshipService");
const { audit } = require("./auditService");
const { notify, notifyAdmins } = require("./notificationService");

const ACTIVATION_TOKEN_TTL_MS = 24 * 60 * 60 * 1000;
const ACTIVATION_RESEND_COOLDOWN_MS = 60 * 1000;
const MAX_ACTIVATION_ISSUES = 5;
const hashActivationToken = (token) => crypto.createHash("sha256").update(token).digest("hex");

const normalizePersonName = (name) =>
  String(name || "")
    .normalize("NFC")
    .trim()
    .replace(/\s+/g, " ")
    .toLowerCase();

const sameCalendarDate = (a, b) => {
  if (!a || !b) return false;
  const da = new Date(a);
  const db = new Date(b);
  if (Number.isNaN(da.getTime()) || Number.isNaN(db.getTime())) return false;
  return da.toISOString().slice(0, 10) === db.toISOString().slice(0, 10);
};

const GRADES = SUPPORTED_GRADE_LEVELS.filter((g) => g.startsWith("GRADE_"));
const HARDSHIP_CATEGORIES = ["POOR_HOUSEHOLD", "NEAR_POOR_HOUSEHOLD", "REMOTE_AREA", "ORPHANED"];
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const MAX_ROWS_PER_REQUEST = 500;
const NOMINATION_REASON = "Đơn vị đề cử và chịu trách nhiệm xác nhận học sinh đủ điều kiện nhận học bổng";

const str = (v) => (v === undefined || v === null ? "" : String(v).trim());
const sameId = (a, b) => String(a) === String(b);
const maskCccd = (cccd) => (cccd ? `********${cccd.slice(-4)}` : null);
const safeDecrypt = (value) => {
  try {
    return value ? decrypt(value) : null;
  } catch {
    return null;
  }
};

/** Validates one nominee row (from the web form or a CSV line). */
const parseNominee = (raw, { requireCccd = true } = {}) => {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) throw validationError("Dữ liệu học sinh không hợp lệ");

  const fullName = str(raw.fullName);
  if (fullName.length < 2 || fullName.length > 120) throw validationError("Họ tên học sinh phải từ 2 đến 120 ký tự");

  const dobText = str(raw.dob);
  const dob = new Date(dobText);
  if (!/^\d{4}-\d{2}-\d{2}/.test(dobText) || Number.isNaN(dob.getTime()) || dob > new Date()) {
    throw validationError("Ngày sinh không hợp lệ (định dạng YYYY-MM-DD)");
  }

  const cccd = str(raw.cccd);
  if (cccd || requireCccd) {
    if (!/^\d{12}$/.test(cccd)) throw validationError("Số định danh cá nhân (CCCD) phải gồm đúng 12 chữ số");
  }

  const email = str(raw.email).toLowerCase() || null;
  if (email && (email.length > 160 || !EMAIL_PATTERN.test(email))) throw validationError("Email học sinh không hợp lệ");

  const phone = str(raw.phone) || null;
  if (phone && !/^\d{10}$/.test(phone)) throw validationError("Số điện thoại học sinh phải gồm đúng 10 chữ số");

  const schoolName = str(raw.schoolName);
  if (schoolName.length < 2 || schoolName.length > 200) throw validationError("Tên trường phải từ 2 đến 200 ký tự");

  // CSV users type "6".."12"; the web form sends GRADE_6..GRADE_12
  const gradeText = str(raw.gradeLevel).toUpperCase().replace(/^LỚP\s+/, "");
  const gradeLevel = /^\d{1,2}$/.test(gradeText) ? `GRADE_${Number(gradeText)}` : gradeText;
  if (!GRADES.includes(gradeLevel)) throw validationError("Lớp học phải từ lớp 6 đến lớp 12");

  const className = str(raw.className) || null;
  if (className && className.length > 50) throw validationError("Tên lớp tối đa 50 ký tự");

  const provinceCode = str(raw.residenceProvinceCode) || null;
  const wardCode = str(raw.residenceWardCode) || null;
  let residence = {};
  if (wardCode && !provinceCode) throw validationError("Vui lòng chọn tỉnh/thành phố trước khi chọn xã/phường");
  if (provinceCode) {
    const loc = locationService.assertValidLocation(provinceCode, wardCode);
    residence = {
      residenceProvinceCode: provinceCode,
      residenceProvinceName: loc.province.name,
      residenceWardCode: wardCode,
      residenceWardName: loc.ward ? loc.ward.name : null,
    };
  }

  const guardianName = str(raw.guardianName) || null;
  if (guardianName && guardianName.length > 120) throw validationError("Họ tên người giám hộ tối đa 120 ký tự");
  const guardianPhone = str(raw.guardianPhone) || null;
  if (guardianPhone && !/^\d{10}$/.test(guardianPhone)) throw validationError("Số điện thoại người giám hộ phải gồm đúng 10 chữ số");
  const guardianRelationship = str(raw.guardianRelationship).toUpperCase() || "OTHER";
  if (!GUARDIAN_RELATIONSHIPS.includes(guardianRelationship)) throw validationError("Quan hệ với học sinh không hợp lệ");

  const hardshipCategories = (Array.isArray(raw.hardshipCategories) ? raw.hardshipCategories : str(raw.hardshipCategories).split(/[;,|]/))
    .map((c) => str(c).toUpperCase())
    .filter(Boolean);
  if (hardshipCategories.some((c) => !HARDSHIP_CATEGORIES.includes(c))) {
    throw validationError(`Diện khó khăn chỉ nhận: ${HARDSHIP_CATEGORIES.join(", ")}`);
  }

  const statement = str(raw.statement);
  if (statement.length > 2000) throw validationError("Hoàn cảnh học sinh tối đa 2000 ký tự");

  return {
    cccd: cccd || null,
    cccdHash: cccd ? blindIndex(cccd) : null,
    email,
    applicantInfo: {
      fullName,
      dob,
      phone,
      email,
      ...residence,
      isDisadvantaged: hardshipCategories.length > 0,
      hardshipCategories: [...new Set(hardshipCategories)],
    },
    schoolInfo: { schoolName, gradeLevel, className },
    guardianInfo: guardianName || guardianPhone
      ? { fullName: guardianName, relationship: guardianRelationship, phone: guardianPhone }
      : null,
    statement,
  };
};

const quotaFor = (campaign, orgId) =>
  (campaign.nominationQuotas || []).find((q) => sameId(q.organizationId, orgId))?.quota || 0;

const countNominated = (campaignId, orgId) =>
  ScholarshipApplication.countDocuments({
    campaignId,
    "nomination.organizationId": orgId,
    status: { $nin: ["WITHDRAWN", "REJECTED"] },
  });

const awardIsLocked = (campaign) => Boolean(campaign.activeAwardBatchId ||
  ["BATCH_LOCKED", "DISBURSED", "PARTIALLY_DISBURSED"].includes(campaign.awardStatus));

const lockNominationCampaign = async (campaignId, session, expectedVersion = null) => {
  const filter = { _id: campaignId, isDeleted: { $ne: true } };
  if (expectedVersion === 0) filter.$or = [{ __v: 0 }, { __v: { $exists: false } }];
  else if (expectedVersion !== null) filter.__v = expectedVersion;
  const campaign = await ScholarshipCampaign.findOneAndUpdate(
    filter,
    { $inc: { __v: 1 } },
    { session, returnDocument: "after" }
  );
  if (!campaign) {
    if (expectedVersion !== null && await ScholarshipCampaign.exists({
      _id: campaignId, isDeleted: { $ne: true },
    }).session(session)) {
      throw new AppError("Dữ liệu chiến dịch vừa thay đổi. Vui lòng tải lại.",
        "CONCURRENT_QUOTA_UPDATE_CONFLICT", 409);
    }
    throw NOT_FOUND("Không tìm thấy chiến dịch học bổng");
  }
  return campaign;
};

const nominationBatches = (campaignId, organizationId) => VerificationBatch.find({
  campaignId, organizationId, isDeleted: { $ne: true }, "confirmationDocument.storageKey": { $exists: true },
  status: { $nin: ["CANCELLED", "DRAFT"] },
}).sort({ version: -1, createdAt: -1 });

const nominationDraft = (campaignId, organizationId) => VerificationBatch.findOne({
  campaignId, organizationId, status: "DRAFT", isDeleted: { $ne: true }, "confirmationDocument.storageKey": { $exists: true },
});

const submittedQuotaSchools = (campaignId, session = null) => VerificationBatch.distinct("organizationId", {
  campaignId, isDeleted: { $ne: true }, "confirmationDocument.storageKey": { $exists: true },
  status: { $nin: ["DRAFT", "CANCELLED"] },
}).session(session);

const getNominationState = async (campaign, organizationId, { session = null, includeHistory = false } = {}) => {
  const applications = await ScholarshipApplication.find({
    campaignId: campaign._id, "nomination.organizationId": organizationId,
    status: { $nin: ["WITHDRAWN", "REJECTED"] },
  }).select("_id studentId status nomination.accountLinkStatus").session(session).lean();
  const historyQuery = nominationBatches(campaign._id, organizationId).session(session).lean();
  const batches = await (includeHistory ? historyQuery : historyQuery.limit(1));
  const batch = batches[0];
  const ids = applications.map((app) => app._id);
  const revision = ids.length > 0 && await VerificationReport.exists({
    applicationId: { $in: ids }, isCurrent: true, isDeleted: false, handoverStatus: "ADMIN_REVISION_REQUIRED",
  }).session(session);
  const approved = applications.filter((app) => app.status === "APPROVED");
  const issued = approved.length > 0 && await Scholarship.exists({
    campaignId: campaign._id, status: { $in: ["ACTIVE", "EXHAUSTED", "EXPIRED"] },
    $or: approved.map((app) => ({ applicationId: app._id, studentId: app.studentId })),
  }).session(session);
  const quota = quotaFor(campaign, organizationId);
  const submissionDeadline = campaign.organizationSubmissionDeadlineAt || campaign.applicationEnd || null;
  const now = new Date();
  const beforeDeadline = !submissionDeadline || new Date(submissionDeadline) >= now;
  const fundingEnded = isCampaignFundingEnded(campaign, now);
  const started = campaign.status !== "DRAFT" && (!campaign.applicationStart || new Date(campaign.applicationStart) <= now);
  const revisionRequested = Boolean(revision || batch?.status === "REVISION_REQUIRED");
  const zeroRevision = revisionRequested && batch?.nominationSubmission?.nomineeCount === 0;
  const pendingReview = batch && (["SUBMITTED_TO_ADMIN", "ADMIN_REVIEWING"].includes(batch.status) ||
    (batch.status === "PARTIALLY_ACCEPTED" && batch.acceptedCount + batch.revisionRequiredCount < batch.totalIncludedCount));
  const locked = awardIsLocked(campaign) || Boolean(issued);
  const canAdd = fundingEnded && !locked && quota > applications.length && (zeroRevision ||
    (!batch && beforeDeadline && campaignService.isAcceptingApplications(campaign, now)));
  const canEditDrafts = fundingEnded && !locked && (zeroRevision ||
    (!batch && beforeDeadline && campaignService.isAcceptingApplications(campaign, now)));
  const recovery = batch?.status === "LOCKED" && !batch.nominationSubmission;
  const canSubmit = fundingEnded && !locked && !pendingReview && (revisionRequested || recovery ||
    (!batch && quota > 0 && started && beforeDeadline));

  let nominationStatus = applications.length > 0 ? "IN_PREPARATION" : "NOT_STARTED";
  if (pendingReview) nominationStatus = batch.status === "SUBMITTED_TO_ADMIN" ? "SUBMITTED" : "ADMIN_REVIEWING";
  else if (revisionRequested) nominationStatus = "REVISION_REQUIRED";
  else if (batch?.status === "ACCEPTED") nominationStatus = "ACCEPTED";
  if (locked) nominationStatus = issued ? "AWARDED" : "CAMPAIGN_LOCKED";

  return {
    quota, used: applications.length, remaining: Math.max(0, quota - applications.length),
    submissionDeadline, nominationStatus, canAdd, canEditDrafts, canSubmit, locked, batch, batches,
    pendingCount: applications.filter((app) => app.status === "DRAFT").length,
    acceptedCount: applications.filter((app) => ["DOSSIER_VERIFIED", "APPROVED"].includes(app.status)).length,
    unverifiedAccountCount: applications.filter((app) =>
      app.status === "DOSSIER_VERIFIED" && app.nomination?.accountLinkStatus !== "VERIFIED").length,
  };
};

const presentNominationCampaign = (campaign, state) => ({
  id: campaign._id,
  title: campaign.title,
  status: campaign.status,
  awardAmountPerStudent: toNum(campaign.awardAmountPerStudent),
  applicationEnd: campaign.applicationEnd,
  submissionDeadline: state.submissionDeadline,
  nominationStatus: state.nominationStatus,
  isAcceptingNominations: state.canAdd,
  canSubmit: state.canSubmit,
  quota: state.quota,
  used: state.used,
  remaining: state.remaining,
});

const loadCampaign = async (campaignId) => {
  if (!mongoose.isValidObjectId(campaignId)) throw NOT_FOUND("Chiến dịch học bổng không tồn tại");
  return campaignService.getCampaignOrThrow(campaignId);
};

const duplicateError = () =>
  new AppError(
    "Học sinh này đã có hồ sơ trong chiến dịch",
    "DUPLICATE_NOMINEE",
    409
  );

const assertNotInCampaign = async (campaignId, filter, session, excludeId = null) => {
  const query = { campaignId, ...filter };
  if (excludeId) query._id = { $ne: excludeId };
  if (await ScholarshipApplication.exists(query).session(session)) throw duplicateError();
};

const createIsolatedPendingStudent = async (nominee, session, emailOverride = null) => {
  const loginEmail =
    emailOverride || `hs.${crypto.randomBytes(6).toString("hex")}@hocsinh.edunity.local`;
  const [user] = await User.create(
    [
      {
        email: loginEmail,
        passwordHash: await hashPasswordAsync(crypto.randomBytes(24).toString("hex")),
        mustChangePassword: true,
        role: "STUDENT",
        status: "PENDING",
        statusReason: "Chờ Admin chấp nhận danh sách đề cử học bổng",
        studentProfile: {
          fullName: nominee.applicantInfo.fullName,
          dateOfBirth: nominee.applicantInfo.dob,
        },
      },
    ],
    { session }
  );
  return user;
};

const identityMatchesStudent = (nominee, existingUser) => {
  if (!existingUser || existingUser.isDeleted || existingUser.role !== "STUDENT") return false;
  const existingName = normalizePersonName(existingUser.studentProfile?.fullName);
  const nomineeName = normalizePersonName(nominee.applicantInfo?.fullName);
  if (!existingName || !nomineeName || existingName !== nomineeName) return false;
  return Boolean(existingUser.studentProfile?.dateOfBirth && nominee.applicantInfo?.dob &&
    sameCalendarDate(existingUser.studentProfile.dateOfBirth, nominee.applicantInfo.dob));
};

/**
 * Distinguishes three strict account-linking cases without auto-binding or leaking existing account PII:
 * A. New student (no prior CCCD or existing email) -> creates PENDING student account (NEW_PENDING_ACCOUNT).
 * B. Existing Edunity STUDENT with matching identity -> keeps existing user untouched, creates isolated
 *    holding record, and sets PENDING_STUDENT_CONFIRMATION requiring student ownership confirmation.
 * C. Conflicting or mismatched identity (non-student email, name/DOB mismatch, CCCD vs email conflict) ->
 *    creates isolated holding record and marks NEEDS_ACCOUNT_VERIFICATION (blocked from final award).
 */
const resolveStudent = async (nominee, session) => {
  const priorApps = await ScholarshipApplication.find({
      studentCccdHash: nominee.cccdHash,
      status: { $nin: ["WITHDRAWN", "REJECTED"] },
    })
      .select("studentId applicantInfo nomination")
      .session(session)
      .lean();
  const emailUser = nominee.email ? await User.findOne({ email: nominee.email }).session(session).lean() : null;

  // Case A: Brand-new student with neither prior CCCD dossier nor existing user email
  if (priorApps.length === 0 && !emailUser) {
    const createdUser = await createIsolatedPendingStudent(nominee, session, nominee.email || null);
    return {
      studentId: createdUser._id,
      created: true,
      accountLinkStatus: "NEW_PENDING_ACCOUNT",
      candidateUserId: null,
      accountLinkReason: null,
    };
  }

  // Evaluate prior CCCD records if present
  let priorCandidateUser = null;
  if (priorApps.length > 0) {
    const resolvedPriorUserIds = [
      ...new Set(
        priorApps
          .map((p) => {
            if (p.nomination?.accountLinkStatus !== "VERIFIED") return "UNVERIFIED";
            return p.studentId ? String(p.studentId) : null;
          })
          .filter(Boolean)
      ),
    ];

    if (resolvedPriorUserIds.length !== 1 || resolvedPriorUserIds[0] === "UNVERIFIED") {
      const holdUser = await createIsolatedPendingStudent(nominee, session, null);
      return {
        studentId: holdUser._id,
        created: false,
        accountLinkStatus: "NEEDS_ACCOUNT_VERIFICATION",
        candidateUserId: null,
        accountLinkReason: "Cần xác minh tài khoản học sinh do hồ sơ định danh trước đó chưa đồng nhất",
      };
    }

    const priorName = normalizePersonName(priorApps[0].applicantInfo?.fullName);
    const currentName = normalizePersonName(nominee.applicantInfo?.fullName);
    if (priorName && currentName && priorName !== currentName) {
      const holdUser = await createIsolatedPendingStudent(nominee, session, null);
      return {
        studentId: holdUser._id,
        created: false,
        accountLinkStatus: "NEEDS_ACCOUNT_VERIFICATION",
        candidateUserId: null,
        accountLinkReason: "Thông tin họ tên mâu thuẫn với hồ sơ định danh trong hệ thống",
      };
    }

    priorCandidateUser = await User.findById(resolvedPriorUserIds[0]).session(session).lean();
    if (!identityMatchesStudent(nominee, priorCandidateUser)) {
      const holdUser = await createIsolatedPendingStudent(nominee, session, null);
      return {
        studentId: holdUser._id,
        created: false,
        accountLinkStatus: "NEEDS_ACCOUNT_VERIFICATION",
        candidateUserId: null,
        accountLinkReason: "Thông tin định danh không khớp với tài khoản hệ thống, cần xác minh",
      };
    }
  }

  // Evaluate emailUser if provided
  if (emailUser) {
    if (!identityMatchesStudent(nominee, emailUser)) {
      const holdUser = await createIsolatedPendingStudent(nominee, session, null);
      return {
        studentId: holdUser._id,
        created: false,
        accountLinkStatus: "NEEDS_ACCOUNT_VERIFICATION",
        candidateUserId: null,
        accountLinkReason: "Thông tin định danh không khớp với tài khoản đã đăng ký email này, cần xác minh tài khoản",
      };
    }
    if (priorCandidateUser && String(priorCandidateUser._id) !== String(emailUser._id)) {
      const holdUser = await createIsolatedPendingStudent(nominee, session, null);
      return {
        studentId: holdUser._id,
        created: false,
        accountLinkStatus: "NEEDS_ACCOUNT_VERIFICATION",
        candidateUserId: null,
        accountLinkReason: "Thông tin CCCD và email thuộc hai tài khoản khác nhau, cần xác minh tài khoản",
      };
    }
  }

  // Case B: Existing STUDENT account matches identity, but requires student ownership confirmation
  const candidateUser = emailUser || priorCandidateUser;
  if (!candidateUser || candidateUser.status !== "ACTIVE") {
    const holdUser = await createIsolatedPendingStudent(nominee, session, null);
    return {
      studentId: holdUser._id,
      created: false,
      accountLinkStatus: "NEEDS_ACCOUNT_VERIFICATION",
      candidateUserId: null,
      accountLinkReason: "Tài khoản ứng viên hiện không đủ điều kiện liên kết tự động, cần xác minh",
    };
  }

  const holdUser = await createIsolatedPendingStudent(nominee, session, null);
  return {
    studentId: holdUser._id,
    created: false,
    accountLinkStatus: "PENDING_STUDENT_CONFIRMATION",
    candidateUserId: candidateUser._id,
    accountLinkReason: "Chờ học sinh đăng nhập tài khoản Edunity xác nhận liên kết đề cử",
  };
};

const assertStudentFree = async (campaignId, studentId, session, excludeApplicationId = null) => {
  await assertNotInCampaign(
    campaignId,
    {
      $or: [{ studentId }, { "nomination.candidateUserId": studentId }],
      status: { $ne: "WITHDRAWN" },
    },
    session,
    excludeApplicationId
  );
  const active = await Scholarship.findOne({ studentId, status: "ACTIVE" }).session(session).lean();
  if (active) {
    throw new AppError("Học sinh đang có học bổng còn hiệu lực, chưa thể đề cử thêm", "STUDENT_HAS_ACTIVE_SCHOLARSHIP", 409);
  }
};

const createNominee = async (ctx, campaignId, nominee) => {
  const session = await mongoose.startSession();
  let application;
  let notifyCandidateId = null;
  let campaignTitle = "";
  try {
    await session.withTransaction(async () => {
      // Atomic document write lock on ScholarshipCampaign serializes concurrent quota checks
      const lockedCampaign = await lockNominationCampaign(campaignId, session);
      campaignTitle = lockedCampaign.title || "";

      const quota = quotaFor(lockedCampaign, ctx.org._id);
      if (quota === 0) {
        throw new AppError("Admin chưa giao hạn mức suất cho đơn vị trong chiến dịch này", "NO_NOMINATION_QUOTA", 403);
      }

      const state = await getNominationState(lockedCampaign, ctx.org._id, { session });
      const usedInSession = state.used;
      if (!state.canEditDrafts) {
        throw new AppError("Danh sách đề cử hiện đã khóa hoặc ngoài thời hạn lập danh sách.", "NOMINEE_LOCKED", 409);
      }
      if (usedInSession >= quota) {
        throw new AppError(`Đơn vị đã dùng hết hạn mức ${quota} suất`, "NOMINATION_QUOTA_EXCEEDED", 409);
      }

      await assertNotInCampaign(
        lockedCampaign._id,
        { studentCccdHash: nominee.cccdHash, status: { $ne: "WITHDRAWN" } },
        session
      );
      const resolved = await resolveStudent(nominee, session);
      if (resolved.candidateUserId) {
        await assertStudentFree(lockedCampaign._id, resolved.candidateUserId, session);
        notifyCandidateId = resolved.candidateUserId;
      } else if (!resolved.created) {
        await assertStudentFree(lockedCampaign._id, resolved.studentId, session);
      }

      [application] = await ScholarshipApplication.create(
        [
          {
            campaignId: lockedCampaign._id,
            studentId: resolved.studentId,
            verificationWorkflow: "ORGANIZATION_BASED",
            locationDatasetVersion: locationService.datasetVersion,
            applicationCode: generateApplicationCode(),
            applicantInfo: nominee.applicantInfo,
            schoolInfo: nominee.schoolInfo,
            guardianInfo: nominee.guardianInfo,
            studentCccdEnc: encrypt(nominee.cccd),
            studentCccdHash: nominee.cccdHash,
            statement: nominee.statement,
            // The organization collects the family's consent as part of its stamped confirmation letter
            verificationConsent: true,
            verificationConsentAt: new Date(),
            status: "DRAFT",
            dossierVerification: { status: "NOT_SUBMITTED", checklistVerified: false },
            nomination: {
              organizationId: ctx.org._id,
              nominatedByUserId: ctx.userId,
              studentAccountCreated: resolved.created,
              accountLinkStatus: resolved.accountLinkStatus,
              accountLinkReason: resolved.accountLinkReason,
              candidateUserId: resolved.candidateUserId,
            },
          },
        ],
        { session }
      );
      await User.updateOne(
        { _id: resolved.studentId, status: "PENDING" },
        { $set: { nominationProvisioningApplicationId: application._id } },
        { session }
      );
    });
  } catch (err) {
    if (err.code === 11000) throw duplicateError();
    throw err;
  } finally {
    await session.endSession();
  }

  if (notifyCandidateId && application) {
    void notify(
      notifyCandidateId,
      "Xác nhận liên kết đề cử học bổng",
      `Đơn vị "${ctx.org.name}" vừa đề cử bạn trong chiến dịch "${campaignTitle}". Vui lòng kiểm tra và xác nhận liên kết tài khoản.`,
      "SCHOLARSHIP_NOMINATION_LINK_CONFIRMATION",
      { targetId: application._id }
    ).catch(() => {});
  }
  return application;
};

const loadOwnNominee = async (ctx, applicationId, session = null) => {
  if (!mongoose.isValidObjectId(applicationId)) throw NOT_FOUND("Không tìm thấy học sinh được đề cử");
  const app = await ScholarshipApplication.findOne({
    _id: applicationId,
    "nomination.organizationId": ctx.org._id,
  }).session(session);
  if (!app) throw NOT_FOUND("Không tìm thấy học sinh được đề cử");
  return app;
};

const currentReport = (applicationId, session = null) =>
  VerificationReport.findOne({ applicationId, isCurrent: true, isDeleted: false }).session(session);

const isEditable = (app, report) =>
  app.status === "DRAFT" || (app.status === "SUBMITTED" && report?.handoverStatus === "ADMIN_REVISION_REQUIRED");

const presentNominee = (app, report = null, user = null) => ({
  id: app._id,
  applicationCode: app.applicationCode,
  status: app.status,
  handoverStatus: report?.handoverStatus || null,
  adminRevisionReason: report?.handoverStatus === "ADMIN_REVISION_REQUIRED" ? report.adminRevisionReason : null,
  editable: isEditable(app, report),
  fullName: app.applicantInfo?.fullName,
  dob: app.applicantInfo?.dob,
  email: app.applicantInfo?.email || null,
  phone: app.applicantInfo?.phone || null,
  cccdMasked: maskCccd(safeDecrypt(app.studentCccdEnc)),
  residenceProvinceCode: app.applicantInfo?.residenceProvinceCode || null,
  residenceProvinceName: app.applicantInfo?.residenceProvinceName || null,
  residenceWardCode: app.applicantInfo?.residenceWardCode || null,
  residenceWardName: app.applicantInfo?.residenceWardName || null,
  hardshipCategories: app.applicantInfo?.hardshipCategories || [],
  schoolName: app.schoolInfo?.schoolName,
  gradeLevel: app.schoolInfo?.gradeLevel,
  className: app.schoolInfo?.className || null,
  guardianName: app.guardianInfo?.fullName || null,
  guardianPhone: app.guardianInfo?.phone || null,
  guardianRelationship: app.guardianInfo?.relationship || null,
  statement: app.statement || "",
  studentAccountCreated: Boolean(app.nomination?.studentAccountCreated),
  accountLinkStatus: app.nomination?.accountLinkStatus || "NEEDS_ACCOUNT_VERIFICATION",
  accountLinkReason: app.nomination?.accountLinkReason || null,
  // Login id is only shown for accounts this nomination created; existing accounts stay strictly private
  loginEmail: sameId(user?.nominationProvisioningApplicationId, app._id) ? user.email : null,
  accountStatus: sameId(user?.nominationProvisioningApplicationId, app._id) ? user.status : null,
  accountActivatedAt: app.nomination?.accountActivatedAt || null,
  canIssueCredentials: Boolean(
    app.nomination?.studentAccountCreated &&
      sameId(user?.nominationProvisioningApplicationId, app._id) &&
      user?.status === "ACTIVE" &&
      user?.mustChangePassword &&
      !app.nomination?.accountActivatedAt
  ),
  credentialsIssuedAt: app.nomination?.credentialsIssuedAt || null,
  createdAt: app.createdAt,
  submittedAt: app.submittedAt || null,
});

// ======================== VERIFIER (nominating organization) ========================

const listNominationCampaigns = async (ctx) => {
  const recordedCampaigns = await VerificationBatch.distinct("campaignId", {
    organizationId: ctx.org._id, isDeleted: { $ne: true }, "confirmationDocument.storageKey": { $exists: true },
  });
  const campaigns = await ScholarshipCampaign.find({
    isDeleted: { $ne: true },
    $or: [{ "nominationQuotas.organizationId": ctx.org._id }, { _id: { $in: recordedCampaigns } }],
  })
    .sort({ createdAt: -1 })
    .lean();
  return Promise.all(
    campaigns.map(async (campaign) => presentNominationCampaign(campaign, await getNominationState(campaign, ctx.org._id)))
  );
};

const getCampaignNominees = async (ctx, campaignId) => {
  const campaign = await loadCampaign(campaignId);
  const state = await getNominationState(campaign, ctx.org._id, { includeHistory: true });
  if (!state.batch && !campaign.nominationQuotas.some((row) => sameId(row.organizationId, ctx.org._id))) {
    throw NOT_FOUND("Không tìm thấy chiến dịch được phân bổ cho nhà trường");
  }
  const apps = await ScholarshipApplication.find({ campaignId, "nomination.organizationId": ctx.org._id })
    .sort({ createdAt: 1 })
    .lean();
  const ids = apps.map((a) => a._id);
  const [reports, users] = await Promise.all([
    VerificationReport.find({ applicationId: { $in: ids }, isCurrent: true, isDeleted: false })
      .select("applicationId handoverStatus adminRevisionReason")
      .lean(),
    User.find({ _id: { $in: apps.map((a) => a.studentId) } })
      .select("email status mustChangePassword +nominationProvisioningApplicationId").lean(),
  ]);
  const reportMap = new Map(reports.map((r) => [String(r.applicationId), r]));
  const userMap = new Map(users.map((u) => [String(u._id), u]));
  const awards = await Scholarship.find({
    campaignId: campaign._id, applicationId: { $in: ids }, status: { $in: ["ACTIVE", "EXHAUSTED", "EXPIRED"] },
  }).select("applicationId studentId").lean();
  const awardOwners = new Map(awards.map((award) => [String(award.applicationId), award.studentId]));
  const nominees = apps.map((a) => {
    const nominee = presentNominee(a, reportMap.get(String(a._id)), userMap.get(String(a.studentId)));
    nominee.editable = !state.locked && nominee.editable && (a.status !== "DRAFT" || state.canEditDrafts);
    nominee.hasAward = a.status === "APPROVED" && sameId(awardOwners.get(String(a._id)), a.studentId);
    return nominee;
  });
  const draft = await nominationDraft(campaign._id, ctx.org._id).select("confirmationDocument").lean();
  return {
    campaign: presentNominationCampaign(campaign, state),
    quota: state.quota,
    used: state.used,
    pendingCount: state.batch?.status === "LOCKED" ? state.batch.totalIncludedCount :
      state.pendingCount + nominees.filter((n) => n.handoverStatus === "ADMIN_REVISION_REQUIRED").length,
    draftConfirmationDocument: draft?.confirmationDocument || null,
    submissions: state.batches.map((batch) => ({
      id: batch._id, batchCode: batch.batchCode, version: batch.version, status: batch.status,
      submittedAt: batch.submittedAt, count: batch.totalIncludedCount, confirmationDocument: batch.confirmationDocument, submissionNote: batch.submissionNote || null,
      revisionReason: batch.reopenReason, acceptedAt: batch.nominationSubmission?.releaseAppliedAt,
      releasedSlots: batch.nominationSubmission?.releasedSlots || 0,
    })),
    nominees,
  };
};

const readConfirmationDocument = (document) => {
  const storageKey = str(document?.storageKey);
  if (storage.parsePrivateKey(storageKey)?.purpose !== "VERIFICATION_DOCUMENT") {
    throw validationError("Vui lòng tải lên văn bản xác nhận danh sách có dấu/chữ ký của đơn vị");
  }
  return { storageKey, originalFileName: str(document?.originalFileName).slice(0, 255) || null, uploadedAt: new Date() };
};

const saveDraftConfirmation = async (ctx, campaignId, document) => {
  if (!mongoose.isValidObjectId(campaignId)) throw NOT_FOUND("Không tìm thấy chiến dịch học bổng");
  const confirmationDocument = readConfirmationDocument(document);
  await storage.assertOwnedKeys(ctx.userId, [confirmationDocument.storageKey]);
  return mongoose.connection.transaction(async (session) => {
    const campaign = await lockNominationCampaign(campaignId, session);
    const state = await getNominationState(campaign, ctx.org._id, { session });
    if (!state.canSubmit) throw new AppError("Danh sách hiện đã khóa hoặc ngoài thời hạn gửi.", "NOMINATION_LIST_LOCKED", 409);
    const draft = await nominationDraft(campaign._id, ctx.org._id).session(session);
    if (draft) {
      draft.confirmationDocument = confirmationDocument;
      await draft.save({ session });
    } else {
      await VerificationBatch.create([{
        batchCode: `VB-NHAP-${new mongoose.Types.ObjectId()}`, campaignId: campaign._id,
        organizationId: ctx.org._id, preparedByMembershipId: ctx.member._id, confirmationDocument,
      }], { session });
    }
    return confirmationDocument;
  });
};

const listNominationAwards = async (ctx) => {
  const apps = await ScholarshipApplication.find({
    "nomination.organizationId": ctx.org._id, status: "APPROVED",
  }).select("campaignId studentId applicantInfo.fullName applicationCode").lean();
  const byId = new Map(apps.map((app) => [String(app._id), app]));
  const awards = await Scholarship.find({
    applicationId: { $in: apps.map((app) => app._id) }, status: { $in: ["ACTIVE", "EXHAUSTED", "EXPIRED"] },
  }).select("campaignId applicationId studentId code allocatedAmount validFrom status")
    .populate({ path: "campaignId", select: "title", match: { isDeleted: { $ne: true } } })
    .sort({ validFrom: -1 }).lean();
  return awards.flatMap((award) => {
    const app = byId.get(String(award.applicationId));
    if (!app || !award.campaignId || !sameId(award.studentId, app.studentId) || !sameId(award.campaignId._id, app.campaignId)) {
      return [];
    }
    return [{
      id: award._id, campaignId: award.campaignId._id, campaignTitle: award.campaignId.title,
      studentName: app.applicantInfo?.fullName, applicationCode: app.applicationCode,
      code: award.code, amount: toNum(award.allocatedAmount), validFrom: award.validFrom, status: award.status,
    }];
  });
};

/** Adds one (web form) or many (CSV) nominees. Each row succeeds or fails on its own. */
const addNominees = async (ctx, campaignId, rows) => {
  if (!Array.isArray(rows) || rows.length === 0) throw validationError("Danh sách học sinh trống");
  if (rows.length > MAX_ROWS_PER_REQUEST) throw validationError(`Mỗi lần tối đa ${MAX_ROWS_PER_REQUEST} học sinh`);

  const campaign = await loadCampaign(campaignId);
  const quota = quotaFor(campaign, ctx.org._id);
  if (quota === 0) {
    throw new AppError("Admin chưa giao hạn mức suất cho đơn vị trong chiến dịch này", "NO_NOMINATION_QUOTA", 403);
  }
  if (!(await getNominationState(campaign, ctx.org._id)).canEditDrafts) {
    throw new AppError("Danh sách đề cử hiện đã khóa hoặc ngoài thời hạn lập danh sách.", "NOMINEE_LOCKED", 409);
  }

  const created = [];
  const errors = [];
  for (const [index, raw] of rows.entries()) {
    try {
      const app = await createNominee(ctx, campaign._id, parseNominee(raw));
      created.push({
        id: app._id,
        applicationCode: app.applicationCode,
        fullName: app.applicantInfo.fullName,
        accountLinkStatus: app.nomination?.accountLinkStatus || "VERIFIED",
      });
    } catch (err) {
      if (!(err instanceof AppError)) throw err;
      errors.push({ row: index + 1, fullName: str(raw?.fullName) || null, code: err.code, message: err.rawMessage });
    }
  }

  const used = await countNominated(campaign._id, ctx.org._id);
  if (created.length > 0) {
    await audit({
      actorAdminId: ctx.userId,
      actorType: "VERIFIER",
      action: "SCHOLARSHIP_NOMINEES_ADDED",
      targetType: "ScholarshipCampaign",
      targetId: campaign._id,
      afterState: { organizationId: ctx.org._id, count: created.length },
    });
  }
  return { created, errors, quota, used };
};

const updateNominee = async (ctx, applicationId, raw) => {
  const session = await mongoose.startSession();
  let updatedApp;
  let reportDoc;
  try {
    await session.withTransaction(async () => {
      if (!mongoose.isValidObjectId(applicationId)) throw NOT_FOUND("Không tìm thấy học sinh được đề cử");
      const app = await ScholarshipApplication.findOne({
        _id: applicationId,
        "nomination.organizationId": ctx.org._id,
      }).session(session);
      if (!app) throw NOT_FOUND("Không tìm thấy học sinh được đề cử");
      const campaign = await lockNominationCampaign(app.campaignId, session);
      const state = await getNominationState(campaign, ctx.org._id, { session });
      reportDoc = await currentReport(app._id, session);
      if (state.locked || !isEditable(app, reportDoc) || (app.status === "DRAFT" && !state.canEditDrafts)) {
        throw new AppError("Chỉ sửa được học sinh ở trạng thái nháp hoặc được Admin yêu cầu chỉnh sửa", "NOMINEE_LOCKED", 409);
      }
      const nominee = parseNominee(raw, { requireCccd: false });
      if ((nominee.cccdHash && nominee.cccdHash !== app.studentCccdHash) ||
          normalizePersonName(nominee.applicantInfo.fullName) !== normalizePersonName(app.applicantInfo?.fullName) ||
          !sameCalendarDate(nominee.applicantInfo.dob, app.applicantInfo?.dob) ||
          nominee.email !== (app.applicantInfo?.email || null)) {
        throw new AppError(
          "Không thể sửa thông tin định danh hoặc email sau khi tạo đề cử. Với hồ sơ nháp, hãy xóa hồ sơ và đề cử lại.",
          "NOMINEE_IDENTITY_LOCKED",
          409
        );
      }
      app.applicantInfo = nominee.applicantInfo;
      app.schoolInfo = nominee.schoolInfo;
      app.guardianInfo = nominee.guardianInfo;
      app.statement = nominee.statement;
      await app.save({ session });
      updatedApp = app;
    });
  } finally {
    await session.endSession();
  }
  return presentNominee(updatedApp.toObject(), reportDoc);
};

const deleteNominee = async (ctx, applicationId) => {
  const session = await mongoose.startSession();
  try {
    await session.withTransaction(async () => {
      if (!mongoose.isValidObjectId(applicationId)) throw NOT_FOUND("Không tìm thấy học sinh được đề cử");
      const app = await ScholarshipApplication.findOne({
        _id: applicationId,
        "nomination.organizationId": ctx.org._id,
      }).session(session);
      if (!app) throw NOT_FOUND("Không tìm thấy học sinh được đề cử");
      const campaign = await lockNominationCampaign(app.campaignId, session);
      const state = await getNominationState(campaign, ctx.org._id, { session });
      if (app.status !== "DRAFT" || !state.canEditDrafts) {
        throw new AppError("Chỉ xóa được học sinh chưa gửi danh sách", "NOMINEE_LOCKED", 409);
      }
      const deleted = await ScholarshipApplication.deleteOne({ _id: app._id, status: "DRAFT" }).session(session);
      if (deleted.deletedCount !== 1) {
        throw new AppError("Chỉ xóa được học sinh chưa gửi danh sách", "NOMINEE_LOCKED", 409);
      }
      const cleanupTemporaryUser =
        app.nomination?.studentAccountCreated ||
        ["PENDING_STUDENT_CONFIRMATION", "NEEDS_ACCOUNT_VERIFICATION"].includes(app.nomination?.accountLinkStatus);
      if (cleanupTemporaryUser) {
        const stillUsed = await ScholarshipApplication.exists({ studentId: app.studentId }).session(session);
        if (!stillUsed) await User.deleteOne({
          _id: app.studentId, status: "PENDING", nominationProvisioningApplicationId: app._id,
        }).session(session);
      }
    });
  } finally {
    await session.endSession();
  }
  return { deleted: true };
};

/** Verified snapshot = what the organization declared; the organization vouches for it. */
const reportFieldsFromApplication = (app, campaign, ctx, now) => {
  const cccd = safeDecrypt(app.studentCccdEnc);
  const criteriaVersion = campaign.priorityPolicyVersion || 0;
  return {
    verifiedProfile: {
      fullName: app.applicantInfo?.fullName,
      dob: app.applicantInfo?.dob || null,
      idType: "PERSONAL_ID",
      idNumberCipher: app.studentCccdEnc,
      idNumberBlindIndex: app.studentCccdHash,
      idNumberMasked: maskCccd(cccd),
      residenceProvinceCode: app.applicantInfo?.residenceProvinceCode || null,
      residenceProvinceName: app.applicantInfo?.residenceProvinceName || null,
      residenceWardCode: app.applicantInfo?.residenceWardCode || null,
      residenceWardName: app.applicantInfo?.residenceWardName || null,
      phone: app.applicantInfo?.phone || null,
    },
    verifiedGuardian: app.guardianInfo
      ? {
          fullName: app.guardianInfo.fullName,
          relationship: app.guardianInfo.relationship || "OTHER",
          phone: app.guardianInfo.phone,
        }
      : {},
    verifiedSchoolInfo: {
      schoolName: app.schoolInfo?.schoolName,
      gradeLevel: app.schoolInfo?.gradeLevel,
      className: app.schoolInfo?.className || null,
    },
    verifiedHardshipCategories: (app.applicantInfo?.hardshipCategories || []).map((categoryKey) => ({
      categoryKey,
      status: "VERIFIED",
    })),
    supportNeedDetail: app.statement || null,
    priorityAssessment: { criteriaVersion, proposedTotalScore: 0, calculatedAt: now },
    proposedConclusion: "ELIGIBLE",
    conclusionReason: NOMINATION_REASON,
    startedAt: now,
    submittedForReviewAt: now,
    submittedByMembershipId: ctx.member._id,
  };
};

/** Same end state as a Manager approval (verificationReviewService.approveReport), done in one step. */
const approveNominationReport = async (report, campaign, ctx, now, session) => {
  const snapshot = {
    reportId: report._id,
    revisionNumber: report.revision || 1,
    applicationId: report.applicationId,
    assignmentId: report.assignmentId,
    campaignId: report.campaignId,
    organizationId: report.organizationId,
    verifiedProfile: report.verifiedProfile,
    verifiedGuardian: report.verifiedGuardian,
    verifiedSchoolInfo: report.verifiedSchoolInfo,
    verifiedHardshipCategories: report.verifiedHardshipCategories,
    priorityAssessment: report.priorityAssessment,
    proposedConclusion: report.proposedConclusion,
    conclusionReason: report.conclusionReason,
    supportNeedDetail: report.supportNeedDetail,
    approvedAt: now,
    approvedByMembershipId: ctx.member._id,
    isSelfReviewed: true,
  };
  const snapshotHash = computeSnapshotHash(snapshot);
  const criteriaVersion = campaign.priorityPolicyVersion || 0;

  const revision = await VerificationReportRevision.findOneAndUpdate(
    { reportId: report._id, revisionNumber: report.revision || 1 },
    {
      applicationId: report.applicationId,
      assignmentId: report.assignmentId,
      campaignId: report.campaignId,
      organizationId: report.organizationId,
      createdByMembershipId: ctx.member._id,
      submittedAt: now,
      verifiedProfile: report.verifiedProfile,
      verifiedGuardian: report.verifiedGuardian,
      verifiedSchoolInfo: report.verifiedSchoolInfo,
      verifiedHardshipCategories: report.verifiedHardshipCategories,
      priorityAssessment: report.priorityAssessment,
      criteriaVersion,
      totalScore: 0,
      proposedConclusion: "ELIGIBLE",
      conclusionReason: NOMINATION_REASON,
      supportNeedDetail: report.supportNeedDetail,
      snapshotHash,
      status: "APPROVED",
      isCurrent: true,
    },
    { upsert: true, returnDocument: "after", session }
  );

  Object.assign(report, {
    verificationStatus: "MANAGER_APPROVED",
    currentApprovedRevisionId: revision._id,
    approvedByMembershipId: ctx.member._id,
    approvedAt: now,
    approvedConclusion: "ELIGIBLE",
    approvedPriorityScore: 0,
    approvedCriteriaVersion: criteriaVersion,
    approvedSnapshotHash: snapshotHash,
    isSelfReviewed: true,
  });
  await report.save({ session });
};

/**
 * Sends every draft (and every nominee Admin sent back for correction) to Admin as one handover
 * batch, together with the organization's stamped confirmation letter.
 */
const submitNominationList = async (ctx, campaignId, body = {}) => {
  if (body.isConfirmed !== true) {
    throw validationError("Vui lòng xác nhận đơn vị chịu trách nhiệm về danh sách đề cử");
  }
  const storageKey = str(body.confirmationDocument?.storageKey);
  const confirmationDocument = readConfirmationDocument(body.confirmationDocument);
  const submissionNote = str(body.submissionNote).slice(0, 1000) || "Danh sách học sinh được đơn vị đề cử";

  if (!mongoose.isValidObjectId(campaignId)) throw NOT_FOUND("Kh?ng t?m th?y chi?n d?ch h?c b?ng");
  const now = new Date();
  const result = await mongoose.connection.transaction(async (session) => {
    const campaign = await lockNominationCampaign(campaignId, session);
    const existing = await nominationBatches(campaign._id, ctx.org._id)
      .findOne({ "confirmationDocument.storageKey": storageKey, submittedAt: { $ne: null } }).session(session);
    if (existing) {
      await storage.assertOwnedKeys(ctx.userId, [storageKey]);
      return { batch: existing, alreadySubmitted: true };
    }
    const draft = await nominationDraft(campaign._id, ctx.org._id).session(session);
    const attachedDocument = draft?.confirmationDocument?.storageKey === storageKey
      ? draft.confirmationDocument
      : confirmationDocument;
    if (attachedDocument === confirmationDocument) await storage.assertOwnedKeys(ctx.userId, [storageKey]);
    else if (!await storage.privateFileExists(storageKey)) throw validationError("Không tìm thấy công văn nháp");

    const state = await getNominationState(campaign, ctx.org._id, { session });
    if (!state.batch && state.quota === 0) {
      throw new AppError("Nh? tr??ng ch?a ???c ph?n b? su?t trong chi?n d?ch n?y.", "NO_NOMINATION_QUOTA", 403);
    }
    if (!state.canSubmit) {
      throw new AppError("Danh s?ch hi?n ?? kh?a ho?c ngo?i th?i h?n g?i.", "NOMINATION_LIST_LOCKED", 409);
    }
    if (state.used === 0 && body.confirmNoNominees !== true) {
      throw validationError("Vui l?ng x?c nh?n nh? tr??ng ho?n th?nh v?i 0 h?c sinh");
    }
    const quotaSnapshot = { quotaAtSubmission: state.quota, nomineeCount: state.used };
    if (state.batch?.status === "LOCKED") {
      const batch = await VerificationBatch.findOneAndUpdate(
        { _id: state.batch._id, status: "LOCKED" },
        { $set: {
          status: "SUBMITTED_TO_ADMIN", submittedAt: now, submittedByMembershipId: ctx.member._id,
          confirmationDocument: attachedDocument, nominationSubmission: quotaSnapshot, submissionNote,
        } },
        { session, returnDocument: "after" }
      );
      if (!batch) throw new AppError("Danh s?ch v?a thay ??i.", "NOMINATION_LIST_CHANGED", 409);
      await VerificationReport.updateMany({ currentBatchId: batch._id, organizationId: ctx.org._id },
        { $set: { handoverStatus: "SUBMITTED_TO_ADMIN" } }, { session });
      if (draft) await VerificationBatch.updateOne({ _id: draft._id }, { $set: { status: "CANCELLED" } }, { session });
      return { batch };
    }
    const apps = await ScholarshipApplication.find({
      campaignId: campaign._id,
      "nomination.organizationId": ctx.org._id,
      status: { $in: ["DRAFT", "SUBMITTED"] },
    }).session(session);
    const reportIds = [];
    for (const app of apps) {
      let report = await currentReport(app._id, session);
      if (app.status === "DRAFT") {
        const [assignment] = await VerificationAssignment.create(
          [
            {
              campaignId: campaign._id,
              applicationId: app._id,
              organizationId: ctx.org._id,
              assignedMembershipId: ctx.member._id,
              assignedByUserId: ctx.userId,
              receivedByMembershipId: ctx.member._id,
              receivedAt: now,
              status: "RECEIVED_BY_ORGANIZATION",
              assignmentMethod: "MANUAL",
              assignmentReason: "Đơn vị tự đề cử học sinh",
            },
          ],
          { session }
        );
        [report] = await VerificationReport.create(
          [
            {
              applicationId: app._id,
              campaignId: campaign._id,
              assignmentId: assignment._id,
              organizationId: ctx.org._id,
              preparedByMembershipId: ctx.member._id,
              revision: 1,
              ...reportFieldsFromApplication(app, campaign, ctx, now),
            },
          ],
          { session }
        );
        await approveNominationReport(report, campaign, ctx, now, session);
        await ScholarshipApplication.updateOne(
          { _id: app._id, status: "DRAFT" },
          {
            $set: {
              status: "SUBMITTED",
              submittedAt: now,
              "dossierVerification.status": "PENDING_REVIEW",
            },
          },
          { session }
        );
      } else if (report?.handoverStatus === "ADMIN_REVISION_REQUIRED") {
        Object.assign(report, reportFieldsFromApplication(app, campaign, ctx, now));
        await approveNominationReport(report, campaign, ctx, now, session);
      } else if (
        !(report?.verificationStatus === "MANAGER_APPROVED" && report?.handoverStatus === "NOT_SUBMITTED")
      ) {
        continue; // already handed over or accepted
      }
      reportIds.push(report._id);
    }
    if (reportIds.length === 0 && state.used > 0) {
      throw validationError("Kh?ng c? h?c sinh m?i ho?c c?n ch?nh s?a ?? g?i");
    }
    const batch = await batchService.createAndLockBatch(ctx.userId, campaign._id, {
      readyOnly: true, reportIds, submissionNote,
    }, { session, confirmationDocument: attachedDocument, quotaSnapshot, draft });
    await audit({
      actorAdminId: ctx.userId, actorType: "VERIFIER",
      action: "SCHOLARSHIP_NOMINATION_LIST_SUBMITTED", targetType: "VerificationBatch",
      targetId: batch._id,
      afterState: { campaignId: campaign._id, organizationId: ctx.org._id, count: reportIds.length },
    }, session);
    return { batch };
  });
  if (!result.alreadySubmitted) {
    await notifyAdmins("Nh? tr??ng ?? g?i danh s?ch ?? c?",
      `??t ${result.batch.batchCode} c?a ${ctx.org.name} ?? ???c g?i ?? ki?m tra.`,
      "VERIFICATION_BATCH_SUBMITTED_TO_ADMIN", { targetId: result.batch._id });
  }
  return { batchId: result.batch._id, batchCode: result.batch.batchCode, count: result.batch.totalIncludedCount };
};

/**
 * Issues a single-use, time-limited activation token for a newly provisioned nominated student account.
 * Strictly prohibits resetting passwords, bumping tokenVersion, revoking sessions, or returning
 * plaintext passwords for existing or already-activated student accounts.
 */
const issueStudentCredentials = async (ctx, applicationId) => {
  return mongoose.connection.transaction(async (session) => {
    const app = await loadOwnNominee(ctx, applicationId, session);
    if (!app.nomination?.studentAccountCreated) {
      throw new AppError(
        "Học sinh đã có tài khoản riêng hoặc đang chờ xác minh chủ sở hữu, nhà trường không được cấp hay đặt lại mật khẩu",
        "STUDENT_HAS_OWN_ACCOUNT",
        409
      );
    }
    if (
      app.nomination?.accountLinkStatus === "NEEDS_ACCOUNT_VERIFICATION" ||
      app.nomination?.accountLinkStatus === "PENDING_STUDENT_CONFIRMATION"
    ) {
      throw new AppError(
        "Hồ sơ học sinh chưa hoàn tất xác minh chủ sở hữu tài khoản",
        "STUDENT_ACCOUNT_UNVERIFIED",
        409
      );
    }

    const user = await User.findOne({
      _id: app.studentId, role: "STUDENT", nominationProvisioningApplicationId: app._id,
    }).session(session);
    if (!user || user.isDeleted || user.status !== "ACTIVE") {
      throw new AppError(
        "Tài khoản học sinh chỉ được kích hoạt sau khi Admin chấp nhận danh sách",
        "STUDENT_ACCOUNT_NOT_ACTIVE",
        409
      );
    }
    if (!user.mustChangePassword || app.nomination?.accountActivatedAt) {
      throw new AppError(
        "Học sinh đã kích hoạt tài khoản và tự đặt mật khẩu, nhà trường không được phép đặt lại mật khẩu",
        "STUDENT_PASSWORD_ALREADY_SET",
        409
      );
    }

    const now = Date.now();
    const lastIssued = app.nomination?.lastActivationIssuedAt
      ? new Date(app.nomination.lastActivationIssuedAt).getTime()
      : 0;
    if (lastIssued && now - lastIssued < ACTIVATION_RESEND_COOLDOWN_MS) {
      throw new AppError(
        "Vui lòng đợi ít nhất 60 giây trước khi yêu cầu mã kích hoạt mới",
        "ACTIVATION_RATE_LIMITED",
        429
      );
    }
    const issueCount = Number(app.nomination?.activationIssueCount || 0);
    if (issueCount >= MAX_ACTIVATION_ISSUES) {
      throw new AppError(
        "Đã vượt quá giới hạn số lần tạo liên kết kích hoạt cho học sinh này. Vui lòng liên hệ Admin hỗ trợ",
        "ACTIVATION_LIMIT_EXCEEDED",
        429
      );
    }

    const activationToken = crypto.randomBytes(32).toString("base64url");
    const activationTokenHash = hashActivationToken(activationToken);
    const activationExpiresAt = new Date(now + ACTIVATION_TOKEN_TTL_MS);
    const issuedAt = new Date(now);

    const issued = await User.updateOne(
      { _id: user._id, role: "STUDENT", status: "ACTIVE", mustChangePassword: true, nominationProvisioningApplicationId: app._id },
      {
        $set: {
          activationTokenHash,
          activationTokenExpiresAt: activationExpiresAt,
          activationTokenPurpose: "NOMINATED_STUDENT_ACTIVATION",
          activationApplicationId: app._id,
        },
      },
      { session }
    );
    if (!issued.matchedCount) {
      throw new AppError("Tài khoản đã được kích hoạt.", "STUDENT_PASSWORD_ALREADY_SET", 409);
    }

    app.nomination.credentialsIssuedAt = issuedAt;
    app.nomination.lastActivationIssuedAt = issuedAt;
    app.nomination.activationIssueCount = issueCount + 1;
    await app.save({ session });

    await audit({
      actorAdminId: ctx.userId,
      actorType: "VERIFIER",
      action: "NOMINATED_STUDENT_ACTIVATION_ISSUED",
      targetType: "User",
      targetId: user._id,
      afterState: {
        applicationId: app._id,
        expiresAt: activationExpiresAt,
        issueCount: issueCount + 1,
      },
    }, session);

    return {
      loginEmail: user.email,
      activationToken,
      activationPath: `/activate-student-account#${activationToken}`,
      expiresAt: activationExpiresAt,
    };
  });
};

/**
 * Student consumes the one-time activation token to set their password for the first time.
 * Token is hashed at rest, bound to purpose NOMINATED_STUDENT_ACTIVATION, expires in 24h,
 * and is atomically invalidated upon single use.
 */
const activateNominatedStudentAccount = async ({ token, password } = {}) => {
  if (typeof token !== "string" || !/^[A-Za-z0-9_-]{43}$/.test(token)) {
    throw new AppError(
      "Liên kết kích hoạt không hợp lệ hoặc đã hết hạn",
      "INVALID_ACTIVATION_TOKEN",
      400
    );
  }
  if (
    typeof password !== "string" ||
    password.length < MIN_PASSWORD_LENGTH ||
    password.length > MAX_PASSWORD_LENGTH
  ) {
    throw validationError(`Mật khẩu phải có từ ${MIN_PASSWORD_LENGTH} đến ${MAX_PASSWORD_LENGTH} ký tự`);
  }

  const tokenHash = hashActivationToken(token);
  const now = new Date();
  const passwordHash = await hashPasswordAsync(password);

  const session = await mongoose.startSession();
  let activatedUser;
  try {
    await session.withTransaction(async () => {
      activatedUser = await User.findOneAndUpdate(
        {
          role: "STUDENT",
          status: "ACTIVE",
          isDeleted: { $ne: true },
          mustChangePassword: true,
          activationTokenHash: tokenHash,
          activationTokenPurpose: "NOMINATED_STUDENT_ACTIVATION",
          activationTokenExpiresAt: { $gt: now },
        },
        {
          $set: {
            passwordHash,
            mustChangePassword: false,
          },
          $unset: {
            activationTokenHash: "",
            activationTokenExpiresAt: "",
            activationTokenPurpose: "",
            activationApplicationId: "",
          },
        },
        {
          session,
          returnDocument: "before",
          projection: { _id: 1, email: 1, activationApplicationId: 1 },
        }
      );

      if (!activatedUser) {
        throw new AppError(
          "Liên kết kích hoạt không hợp lệ, đã được sử dụng hoặc đã hết hạn",
          "INVALID_ACTIVATION_TOKEN",
          400
        );
      }

      const linked = await ScholarshipApplication.updateOne(
          {
            _id: activatedUser.activationApplicationId,
            studentId: activatedUser._id,
            "nomination.studentAccountCreated": true,
            "nomination.accountLinkStatus": "NEW_PENDING_ACCOUNT",
          },
          {
            $set: {
              "nomination.accountActivatedAt": now,
              "nomination.accountLinkStatus": "VERIFIED",
              "nomination.accountVerifiedAt": now,
              "nomination.accountVerifiedBy": activatedUser._id,
            },
          },
          { session }
      );
      if (!linked.matchedCount) {
        throw new AppError("Liên kết kích hoạt không hợp lệ.", "INVALID_ACTIVATION_TOKEN", 400);
      }

      await AuditLog.create(
        [
          {
            actorAdminId: activatedUser._id,
            actorType: "SYSTEM",
            action: "NOMINATED_STUDENT_ACCOUNT_ACTIVATED",
            targetType: "User",
            targetId: activatedUser._id,
            afterState: {
              applicationId: activatedUser.activationApplicationId || null,
              activatedAt: now,
            },
          },
        ],
        { session }
      );
    });
  } finally {
    await session.endSession();
  }

  return {
    activated: true,
    loginEmail: activatedUser.email,
  };
};

/**
 * Existing Edunity STUDENT confirms or rejects ownership of a school nomination dossier.
 * MANAGER cannot confirm on behalf of the student.
 */
const listPendingNominationLinks = async (studentUserId) => {
  const applications = await ScholarshipApplication.find({
    "nomination.candidateUserId": studentUserId,
    "nomination.accountLinkStatus": "PENDING_STUDENT_CONFIRMATION",
    status: { $nin: ["WITHDRAWN", "REJECTED", "APPROVED"] },
  })
    .select("campaignId nomination.organizationId")
    .populate("campaignId", "title")
    .populate("nomination.organizationId", "name")
    .lean();
  return applications.map((app) => ({
    id: app._id,
    campaignTitle: app.campaignId?.title || null,
    organizationName: app.nomination?.organizationId?.name || null,
  }));
};

const confirmNominationAccountLink = async (studentUserId, applicationId, { accept = true } = {}) => {
  if (!mongoose.isValidObjectId(applicationId)) throw NOT_FOUND("Không tìm thấy hồ sơ đề cử");

  const session = await mongoose.startSession();
  let result;
  try {
    await session.withTransaction(async () => {
      const app = await ScholarshipApplication.findById(applicationId).session(session);
      if (!app?.nomination || ["WITHDRAWN", "REJECTED", "APPROVED"].includes(app.status)) {
        throw NOT_FOUND("Không tìm thấy hồ sơ đề cử");
      }

      if (
        app.nomination.accountLinkStatus !== "PENDING_STUDENT_CONFIRMATION" ||
        !app.nomination.candidateUserId ||
        String(app.nomination.candidateUserId) !== String(studentUserId)
      ) {
        throw FORBIDDEN("Bạn không có yêu cầu xác nhận liên kết đề cử hợp lệ cho hồ sơ này");
      }

      const now = new Date();
      if (!accept) {
        app.nomination.accountLinkStatus = "NEEDS_ACCOUNT_VERIFICATION";
        app.nomination.candidateUserId = null;
        app.nomination.accountLinkReason = "Chủ tài khoản đã từ chối liên kết hồ sơ đề cử";
        await app.save({ session });
        await AuditLog.create(
          [
            {
              actorAdminId: studentUserId,
              actorType: "SYSTEM",
              action: "NOMINATION_ACCOUNT_LINK_REJECTED",
              targetType: "ScholarshipApplication",
              targetId: app._id,
              afterState: { accountLinkStatus: "NEEDS_ACCOUNT_VERIFICATION" },
            },
          ],
          { session }
        );
        result = { applicationId: app._id, accountLinkStatus: "NEEDS_ACCOUNT_VERIFICATION" };
        return;
      }

      const studentUser = await User.findById(studentUserId).session(session).lean();
      if (!identityMatchesStudent(app, studentUser) || studentUser.status !== "ACTIVE") {
        throw FORBIDDEN("Tài khoản học sinh không hợp lệ để xác nhận liên kết");
      }

      await assertStudentFree(app.campaignId, studentUser._id, session, app._id);

      const previousHoldingUserId = app.studentId;
      app.studentId = studentUser._id;
      app.nomination.accountLinkStatus = "VERIFIED";
      app.nomination.accountLinkReason = null;
      app.nomination.candidateUserId = null;
      app.nomination.accountVerifiedAt = now;
      app.nomination.accountVerifiedBy = studentUser._id;
      await app.save({ session });

      if (previousHoldingUserId && String(previousHoldingUserId) !== String(studentUser._id)) {
        const stillUsed = await ScholarshipApplication.exists({ studentId: previousHoldingUserId }).session(session);
        if (!stillUsed) {
          await User.deleteOne({
            _id: previousHoldingUserId, status: "PENDING", nominationProvisioningApplicationId: app._id,
          }).session(session);
        }
      }

      await AuditLog.create(
        [
          {
            actorAdminId: studentUser._id,
            actorType: "SYSTEM",
            action: "NOMINATION_ACCOUNT_LINK_CONFIRMED",
            targetType: "ScholarshipApplication",
            targetId: app._id,
            afterState: { studentId: studentUser._id, accountLinkStatus: "VERIFIED" },
          },
        ],
        { session }
      );
      result = { applicationId: app._id, studentId: studentUser._id, accountLinkStatus: "VERIFIED" };
    });
  } finally {
    await session.endSession();
  }
  return result;
};

/**
 * Admin manually resolves an account conflict (NEEDS_ACCOUNT_VERIFICATION) after identity verification.
 */
const adminResolveNominationAccount = async (adminId, applicationId, { mode, targetStudentId, reason } = {}) => {
  if (!mongoose.isValidObjectId(applicationId)) throw NOT_FOUND("Không tìm thấy hồ sơ đề cử");
  const cleanReason = str(reason);
  if (!cleanReason) throw validationError("Vui lòng nhập lý do xác minh tài khoản học sinh");
  if (!["PROVISION_NEW", "BIND_EXISTING"].includes(mode)) {
    throw validationError("mode phải là PROVISION_NEW hoặc BIND_EXISTING");
  }

  const session = await mongoose.startSession();
  let result;
  try {
    await session.withTransaction(async () => {
      const app = await ScholarshipApplication.findById(applicationId).session(session);
      if (!app || !app.nomination) throw NOT_FOUND("Không tìm thấy hồ sơ đề cử");
      const now = new Date();
      const beforeStatus = app.nomination.accountLinkStatus;
      if (beforeStatus !== "NEEDS_ACCOUNT_VERIFICATION" || !["DRAFT", "SUBMITTED", "DOSSIER_VERIFIED"].includes(app.status) || app.scholarshipId) {
        throw new AppError("Hồ sơ không ở trạng thái xử lý xung đột tài khoản.", "NOMINATION_ACCOUNT_LOCKED", 409);
      }

      if (mode === "PROVISION_NEW") {
        const holding = await User.exists({
          _id: app.studentId, role: "STUDENT", status: "PENDING", nominationProvisioningApplicationId: app._id,
        }).session(session);
        if (!holding) throw validationError("Không có tài khoản chờ kích hoạt được tạo riêng cho hồ sơ này.");
        app.nomination.studentAccountCreated = true;
        app.nomination.accountLinkStatus = "NEW_PENDING_ACCOUNT";
        app.nomination.accountLinkReason = null;
        app.nomination.candidateUserId = null;
        app.nomination.accountVerifiedAt = now;
        app.nomination.accountVerifiedBy = adminId;
        if (app.status === "DOSSIER_VERIFIED") {
          await User.updateOne(
            { _id: app.studentId, status: "PENDING" },
            { $set: { status: "ACTIVE", statusReason: null, statusChangedAt: now, statusChangedBy: adminId } },
            { session }
          );
        }
        await app.save({ session });
      } else {
        if (!mongoose.isValidObjectId(targetStudentId)) {
          throw validationError("targetStudentId không hợp lệ");
        }
        const targetUser = await User.findById(targetStudentId).session(session).lean();
        if (!identityMatchesStudent(app, targetUser) || targetUser.status !== "ACTIVE") {
          throw validationError("Tài khoản đích phải đang hoạt động và khớp họ tên, ngày sinh trong hồ sơ.");
        }
        await assertStudentFree(app.campaignId, targetUser._id, session, app._id);

        app.nomination.studentAccountCreated = false;
        app.nomination.accountLinkStatus = "PENDING_STUDENT_CONFIRMATION";
        app.nomination.accountLinkReason = "Admin đã kiểm tra thông tin. Chờ học sinh xác nhận bằng tài khoản Edunity.";
        app.nomination.candidateUserId = targetUser._id;
        await app.save({ session });
      }

      await AuditLog.create(
        [
          {
            actorAdminId: adminId,
            actorType: "ADMIN",
          action: "ADMIN_NOMINATION_ACCOUNT_REVIEWED",
            targetType: "ScholarshipApplication",
            targetId: app._id,
            beforeState: { accountLinkStatus: beforeStatus },
            afterState: {
              mode,
            studentId: app.nomination.candidateUserId || app.studentId,
              accountLinkStatus: app.nomination.accountLinkStatus,
              reason: cleanReason,
            },
          },
        ],
        { session }
      );
      result = {
        applicationId: app._id,
        studentId: app.studentId,
        accountLinkStatus: app.nomination.accountLinkStatus,
      };
    });
  } finally {
    await session.endSession();
  }
  return result;
};

// ======================== ADMIN (quotas) ========================

const isPastNominationDeadline = (campaign, now = new Date()) => {
  const deadline = campaign.organizationSubmissionDeadlineAt || campaign.applicationEnd;
  return Boolean(deadline && deadline < now);
};

const isQuotaFrozen = async (campaign, session) =>
  awardIsLocked(campaign) ||
  Boolean(await ScholarshipAwardBatch.exists({
    campaignId: campaign._id,
    status: { $in: ["LOCKED", "READY_FOR_DISBURSEMENT", "PROCESSING", "COMPLETED", "PARTIALLY_COMPLETED"] },
  }).session(session)) ||
  Boolean(await Scholarship.exists({ campaignId: campaign._id }).session(session));

const getQuotaBudget = async (campaign, session = null) => {
  const budget = calculateCampaignBudget(campaign, await getCampaignPendingDonationRefunds(campaign._id, session));
  const officialSlots = Math.min(budget.effectiveOfficialSlots, budget.maxSlotsByAvailableFund);
  const totalQuota = campaign.nominationQuotas.reduce((sum, row) => sum + row.quota, 0);
  const remainingSlots = Math.max(0, officialSlots - totalQuota);
  const [returned] = await VerificationBatch.aggregate([
    { $match: { campaignId: campaign._id, "nominationSubmission.releaseAppliedAt": { $type: "date" } } },
    { $group: { _id: null, slots: { $sum: "$nominationSubmission.releasedSlots" } } },
  ]).session(session);
  const reclaimed = campaign.nominationQuotas.reduce((sum, row) => sum + (row.reclaimedSlots || 0), 0);
  const returnedSlotsAvailable = Math.min(remainingSlots,
    Math.max(0, (returned?.slots || 0) + reclaimed - (campaign.reallocatedReturnedSlots || 0)));
  return { budget, officialSlots, totalQuota, remainingSlots, returnedSlotsAvailable };
};

const assertQuotaCanChange = async (campaign, session) => {
  if (!isCampaignFundingEnded(campaign)) {
    throw new AppError("Chỉ được phân bổ hạn mức sau khi kết thúc gây quỹ.", "FUNDING_NOT_ENDED", 409);
  }
  if (await isQuotaFrozen(campaign, session)) {
    throw new AppError("Danh sách cấp học bổng đã khóa hoặc chiến dịch đã cấp học bổng.", "CAMPAIGN_AWARDS_LOCKED", 409);
  }
};

const parseQuotaVersion = (value) => {
  const version = value == null ? null : Number(value);
  if (version !== null && (!Number.isSafeInteger(version) || version < 0)) {
    throw validationError("Phiên bản hạn mức không hợp lệ");
  }
  return version;
};

const readQuotaReason = (value) => {
  const reason = str(value);
  if (reason.length < 5 || reason.length > 1000) {
    throw validationError("Vui lòng nhập lý do từ 5 đến 1.000 ký tự.");
  }
  return reason;
};

const getNominationQuotas = async (campaignId) => {
  const campaign = await loadCampaign(campaignId);
  const { budget, officialSlots, totalQuota, remainingSlots, returnedSlotsAvailable } = await getQuotaBudget(campaign);
  const canAdjust = isCampaignFundingEnded(campaign) && !await isQuotaFrozen(campaign, null);
  const isOverdue = isPastNominationDeadline(campaign);
  const orgIds = (campaign.nominationQuotas || []).map((q) => q.organizationId);
  const orgs = await VerificationOrganization.find({ _id: { $in: orgIds } }).select("name code type status").lean();
  const orgMap = new Map(orgs.map((o) => [String(o._id), o]));
  const lockedOrgs = new Set((await submittedQuotaSchools(campaign._id)).map(String));
  const quotas = await Promise.all(
    (campaign.nominationQuotas || []).map(async (q) => {
      const org = orgMap.get(String(q.organizationId));
      const locked = lockedOrgs.has(String(q.organizationId));
      const used = await countNominated(campaign._id, q.organizationId);
      return {
        organizationId: q.organizationId,
        organizationName: org?.name || null,
        organizationCode: org?.code || null,
        organizationStatus: org?.status || null,
        quota: q.quota,
        locked,
        used,
        reclaimedSlots: q.reclaimedSlots || 0,
        reclaimableSlots: canAdjust && isOverdue && !locked ? Math.max(0, q.quota - used) : 0,
      };
    })
  );
  return {
    campaignId: campaign._id,
    version: campaign.__v || 0,
    expectedSlots: campaign.expectedSlots,
    officialSlots,
    netEligibleFund: budget.netEligibleFund,
    unallocatedRemainder: budget.unallocatedRemainder,
    isFundingEnded: isCampaignFundingEnded(campaign),
    canAdjust,
    isOverdue,
    totalQuota,
    remainingSlots,
    returnedSlotsAvailable,
    quotas,
  };
};

const setNominationQuotas = async (adminId, campaignId, body = {}) => {
  if (!mongoose.isValidObjectId(campaignId)) throw NOT_FOUND("Không tìm thấy chiến dịch học bổng");
  if (!Array.isArray(body.quotas)) throw validationError("quotas phải là một danh sách");
  const version = parseQuotaVersion(body.expectedVersion);

  const normalized = [];
  const seen = new Set();
  for (const item of body.quotas) {
    const orgId = str(item?.organizationId);
    const quota = Number(item?.quota);
    if (!mongoose.isValidObjectId(orgId)) throw validationError("Đơn vị không hợp lệ");
    if (!Number.isInteger(quota) || quota < 0) throw validationError("Hạn mức phải là số nguyên không âm");
    if (seen.has(orgId)) throw validationError("Mỗi đơn vị chỉ được khai báo một hạn mức");
    seen.add(orgId);
    if (quota > 0) normalized.push({ organizationId: new mongoose.Types.ObjectId(orgId), quota });
  }

  const session = await mongoose.startSession();
  try {
    await session.withTransaction(async () => {
      const lockedCampaign = await lockNominationCampaign(campaignId, session, version);
      await assertQuotaCanChange(lockedCampaign, session);
      const { budget, officialSlots: maxAllocatableSlots, totalQuota, remainingSlots, returnedSlotsAvailable } =
        await getQuotaBudget(lockedCampaign, session);
      if (!(budget.awardAmountPerStudent > 0)) {
        throw validationError("Gi? tr? m?i su?t h?c b?ng c?a chi?n d?ch kh?ng h?p l?");
      }
      const total = normalized.reduce((sum, q) => sum + q.quota, 0);

      if (total > 0 && maxAllocatableSlots <= 0) {
        throw new AppError(
          "Ngân sách thực nhận khả dụng của chiến dịch chưa đủ cho bất kỳ suất học bổng nào.",
          "INSUFFICIENT_CAMPAIGN_BUDGET",
          409
        );
      }
      if (total > maxAllocatableSlots) {
        throw new AppError(
          `Tổng hạn mức phân bổ (${total} suất) vượt quá số suất chính thức đủ ngân sách thực tế (${maxAllocatableSlots} suất).`,
          "QUOTA_EXCEEDS_AVAILABLE_SLOTS",
          400
        );
      }

      // 4. Every receiving organization must exist and be ACTIVE
      if (normalized.length > 0) {
        const activeOrgsCount = await VerificationOrganization.countDocuments({
          _id: { $in: normalized.map((q) => q.organizationId) },
          status: "ACTIVE",
          isDeleted: { $ne: true },
        }).session(session);
        if (activeOrgsCount !== normalized.length) {
          throw validationError("Tất cả đơn vị nhận hạn mức phải tồn tại và đang ở trạng thái hoạt động (ACTIVE)");
        }
      }

      // 5. Never drop quota below what an organization has already nominated/accepted
      const usage = await ScholarshipApplication.aggregate([
        {
          $match: {
            campaignId: lockedCampaign._id,
            "nomination.organizationId": { $ne: null },
            status: { $nin: ["WITHDRAWN", "REJECTED"] },
          },
        },
        { $group: { _id: "$nomination.organizationId", used: { $sum: 1 } } },
      ]).session(session);

      for (const { _id: orgId, used } of usage) {
        const quota = normalized.find((q) => sameId(q.organizationId, orgId))?.quota || 0;
        if (quota < used) {
          const org = await VerificationOrganization.findById(orgId).select("name").session(session).lean();
          throw validationError(`Đơn vị "${org?.name || orgId}" đã đề cử ${used} học sinh, hạn mức không thể nhỏ hơn ${used}`);
        }
      }

      const before = lockedCampaign.nominationQuotas.map((row) => row.toObject());
      const netIncrease = total - totalQuota;
      const quotaChanged = normalized.some((row) => row.quota !== quotaFor(lockedCampaign, row.organizationId)) ||
        before.some((row) => row.quota > 0 && !normalized.some((next) => sameId(row.organizationId, next.organizationId)));
      const postDeadlineReturnOnly = body.useReturnedSlots === true && netIncrease > 0 &&
        netIncrease <= returnedSlotsAvailable &&
        normalized.every((row) => row.quota >= quotaFor(lockedCampaign, row.organizationId)) &&
        before.every((row) => row.quota === 0 || normalized.some((next) => sameId(row.organizationId, next.organizationId)));
      if (isPastNominationDeadline(lockedCampaign) && quotaChanged && !postDeadlineReturnOnly) {
        throw new AppError("Đã quá hạn gửi danh sách. Hãy dùng thao tác thu hồi cho phần suất chưa cam kết.",
          "NOMINATION_DEADLINE_PASSED", 409);
      }
      const submittedOrganizations = await submittedQuotaSchools(lockedCampaign._id, session);
      const retained = [];
      for (const orgId of submittedOrganizations) {
        const currentQuota = quotaFor(lockedCampaign, orgId);
        const requestedQuota = normalized.find((row) => sameId(row.organizationId, orgId))?.quota || 0;
        if (requestedQuota !== currentQuota) {
          throw new AppError("Hạn mức của nhà trường đã gửi danh sách chỉ thay đổi khi chấp nhận và trả suất dư.",
            "NOMINATION_QUOTA_LOCKED", 409);
        }
        if (currentQuota === 0) retained.push({ organizationId: orgId, quota: 0 });
      }
      for (const row of before.filter((item) => item.reclaimedSlots > 0)) {
        const next = normalized.find((item) => sameId(item.organizationId, row.organizationId)) ||
          retained.find((item) => sameId(item.organizationId, row.organizationId));
        if (next) Object.assign(next, { reclaimedSlots: row.reclaimedSlots, reclaimedAt: row.reclaimedAt });
        else retained.push({ ...row, quota: 0 });
      }
      if (body.useReturnedSlots === true && (netIncrease <= 0 || netIncrease > returnedSlotsAvailable)) {
        throw new AppError("Số suất điều chuyển phải nằm trong phần suất đã trả hoặc thu hồi còn khả dụng.",
          "RETURNED_NOMINATION_SLOTS_UNAVAILABLE", 409);
      }
      const returnedSlotsUsed = body.useReturnedSlots === true ? netIncrease :
        Math.max(0, netIncrease - (remainingSlots - returnedSlotsAvailable));
      const reason = returnedSlotsUsed > 0 ? readQuotaReason(body.reason) : str(body.reason) || null;
      lockedCampaign.reallocatedReturnedSlots += returnedSlotsUsed;
      lockedCampaign.nominationQuotas = [...normalized, ...retained];
      await lockedCampaign.save({ session });

      await AuditLog.create(
        [
          {
            actorAdminId: adminId,
            actorType: "ADMIN",
            action: returnedSlotsUsed ? "SCHOLARSHIP_NOMINATION_RETURNED_SLOTS_REALLOCATED" : "SCHOLARSHIP_NOMINATION_QUOTAS_UPDATED",
            targetType: "ScholarshipCampaign",
            targetId: lockedCampaign._id,
            beforeState: { quotas: before },
            afterState: {
              quotas: normalized,
              totalQuota: total,
              maxAllocatableSlots,
              netEligibleFund: budget.netEligibleFund,
              returnedSlotsUsed,
              reason,
            },
          },
        ],
        { session }
      );
    });
  } finally {
    await session.endSession();
  }

  return getNominationQuotas(campaignId);
};

const reclaimOverdueQuota = async (adminId, campaignId, organizationId, body = {}) => {
  if (!mongoose.isValidObjectId(campaignId) || !mongoose.isValidObjectId(organizationId)) {
    throw NOT_FOUND("Không tìm thấy chiến dịch hoặc đơn vị");
  }
  const reason = readQuotaReason(body.reason);
  const version = parseQuotaVersion(body.expectedVersion);
  await mongoose.connection.transaction(async (session) => {
    const campaign = await lockNominationCampaign(campaignId, session, version);
    await assertQuotaCanChange(campaign, session);
    if (!isPastNominationDeadline(campaign)) {
      throw new AppError("Nhà trường chưa quá hạn gửi danh sách.", "NOMINATION_DEADLINE_OPEN", 409);
    }
    const submitted = await submittedQuotaSchools(campaign._id, session);
    if (submitted.some((id) => sameId(id, organizationId))) {
      throw new AppError("Nhà trường đã gửi danh sách. Hạn mức chỉ giảm khi danh sách được nghiệm thu.",
        "NOMINATION_QUOTA_LOCKED", 409);
    }
    const row = campaign.nominationQuotas.find((item) => sameId(item.organizationId, organizationId));
    const committed = await countNominated(campaign._id, organizationId).session(session);
    const before = row?.quota || 0;
    if (before <= committed) {
      throw new AppError("Nhà trường không còn suất trống có thể thu hồi.", "NO_RECLAIMABLE_NOMINATION_SLOTS", 409);
    }
    const reclaimedSlots = before - committed;
    row.quota = committed;
    row.reclaimedSlots = (row.reclaimedSlots || 0) + reclaimedSlots;
    row.reclaimedAt = new Date();
    await campaign.save({ session });
    await audit({
      actorAdminId: adminId, action: "SCHOLARSHIP_NOMINATION_QUOTA_RECLAIMED",
      targetType: "ScholarshipCampaign", targetId: campaign._id,
      beforeState: { organizationId, quota: before },
      afterState: { organizationId, quota: committed, reclaimedSlots, reason },
    }, session);
  });
  return getNominationQuotas(campaignId);
};

const getAdminNominationOverview = async (campaignId) => {
  const campaign = await loadCampaign(campaignId);
  if (campaign.verificationWorkflow === "LEGACY_DIRECT") {
    throw new AppError("Chiến dịch này dùng quy trình hồ sơ lịch sử.", "CAMPAIGN_NOMINATION_WORKFLOW_REQUIRED", 409);
  }
  const [historyOrgIds, { budget, officialSlots, totalQuota, remainingSlots, returnedSlotsAvailable }, locked] = await Promise.all([
    submittedQuotaSchools(campaign._id),
    getQuotaBudget(campaign),
    isQuotaFrozen(campaign, null),
  ]);
  const rowByOrg = new Map(campaign.nominationQuotas.map((row) => [String(row.organizationId), row]));
  const orgIds = [...new Set([...rowByOrg.keys(), ...historyOrgIds.map(String)])];
  const schools = await VerificationOrganization.find({ _id: { $in: orgIds } }).select("name").sort({ name: 1 }).lean();
  const organizations = await Promise.all(schools.map(async (school) => {
    const state = await getNominationState(campaign, school._id, { includeHistory: true });
    const quota = rowByOrg.get(String(school._id));
    const releasedSlots = state.batches.reduce((sum, batch) => sum + (batch.nominationSubmission?.releasedSlots || 0), 0);
    const reclaimedSlots = quota?.reclaimedSlots || 0;
    const fullyReclaimed = reclaimedSlots > 0 && !state.batch && state.quota === 0 && state.used === 0;
    const complete = !["SUBMITTED", "ADMIN_REVIEWING", "REVISION_REQUIRED"].includes(state.nominationStatus) &&
      (fullyReclaimed || (state.batch?.status === "ACCEPTED" && state.acceptedCount === state.used));
    return {
      organizationId: school._id, organizationName: school.name, quota: state.quota,
      nominatedCount: state.used, acceptedCount: state.acceptedCount, unverifiedAccountCount: state.unverifiedAccountCount,
      releasedSlots, reclaimedSlots, fullyReclaimed, complete, status: state.nominationStatus,
      submittedAt: state.batch?.submittedAt || null, batchId: state.batch?._id || null,
      batchStatus: state.batch?.status || null,
    };
  }));
  const completedSchools = organizations.filter((row) => row.complete).length;
  const unverifiedCount = organizations.reduce((sum, row) => sum + row.unverifiedAccountCount, 0);
  const acceptedCount = organizations.reduce((sum, row) => sum + row.acceptedCount, 0);
  const fundingEnded = isCampaignFundingEnded(campaign);
  const conditions = [
    { key: "FUNDING_ENDED", met: fundingEnded },
    { key: "FUNDING_RECONCILED", met: Boolean(campaign.fundingReconciledAt) },
    { key: "SLOTS_AVAILABLE", met: officialSlots > 0 },
    { key: "ALL_SCHOOLS_COMPLETE", met: organizations.length > 0 && completedSchools === organizations.length },
    { key: "ACCOUNTS_VERIFIED", met: unverifiedCount === 0 },
    { key: "QUOTAS_WITHIN_BUDGET", met: totalQuota <= officialSlots },
  ];
  return {
    organizations, completedSchools, unverifiedCount, acceptedCount, netEligibleFund: budget.netEligibleFund, officialSlots, totalQuota,
    remainingSlots, returnedSlotsAvailable, fundingEnded, locked, conditions,
  };
};

const getAdminSchoolNominees = async (campaignId, organizationId) => {
  if (!mongoose.isValidObjectId(organizationId)) throw NOT_FOUND("Không tìm thấy nhà trường");
  const campaign = await loadCampaign(campaignId);
  if (campaign.verificationWorkflow === "LEGACY_DIRECT") {
    throw new AppError("Chiến dịch này dùng quy trình hồ sơ lịch sử.", "CAMPAIGN_NOMINATION_WORKFLOW_REQUIRED", 409);
  }
  const org = await VerificationOrganization.findById(organizationId).select("name").lean();
  if (!org) throw NOT_FOUND("Không tìm thấy nhà trường");
  const participation = campaign.nominationQuotas.some((row) => sameId(row.organizationId, org._id)) ||
    await nominationBatches(campaign._id, org._id).findOne().select("_id");
  if (!participation) throw NOT_FOUND("Không tìm thấy trường được phân bổ trong chiến dịch");
  const detail = await getCampaignNominees({ org }, campaignId);
  const latest = detail.submissions[0];
  const items = latest ? await VerificationBatchItem.find({
    batchId: latest.id, itemReviewStatus: { $in: ["SUBMITTED", "ADMIN_REVIEWING"] }, isDeleted: false,
  }).select("applicationId").lean() : [];
  const reviewItemByApp = new Map(items.map((item) => [String(item.applicationId), item._id]));
  return {
    organizationName: org.name, acceptedCount: detail.nominees.filter((row) => ["DOSSIER_VERIFIED", "APPROVED"].includes(row.status) || row.handoverStatus === "ADMIN_ACCEPTED").length, releasedSlots: detail.submissions.reduce((sum, sub) => sum + (sub.releasedSlots || 0), 0),
    ...detail,
    nominees: detail.nominees.map((row) => ({ ...row, reviewItemId: reviewItemByApp.get(String(row.id)) || null })),
  };
};

module.exports = {
  parseNominee,
  listNominationCampaigns,
  listNominationAwards,
  getCampaignNominees,
  addNominees,
  updateNominee,
  deleteNominee,
  submitNominationList,
  saveDraftConfirmation,
  issueStudentCredentials,
  activateNominatedStudentAccount,
  listPendingNominationLinks,
  confirmNominationAccountLink,
  adminResolveNominationAccount,
  getNominationQuotas,
  setNominationQuotas,
  reclaimOverdueQuota,
  getAdminNominationOverview,
  getAdminSchoolNominees,
  getAdminSchoolNomineeDetail: require("./scholarshipNominationDossierService").getAdminSchoolNomineeDetail,
};
