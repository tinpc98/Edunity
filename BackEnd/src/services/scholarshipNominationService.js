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
  ScholarshipApplication,
  ScholarshipCampaign,
  Scholarship,
  VerificationOrganization,
  VerificationAssignment,
  VerificationReport,
  VerificationReportRevision,
  VerificationBatch,
} = require("../models");
const { SUPPORTED_GRADE_LEVELS, GUARDIAN_RELATIONSHIPS } = require("../models/constants");
const { AppError, NOT_FOUND } = require("../utils/errors");
const { validationError } = require("../utils/http");
const { encrypt, decrypt, blindIndex } = require("../utils/pii");
const { hashPasswordAsync } = require("../utils/password");
const { computeSnapshotHash } = require("../utils/snapshotHash");
const campaignService = require("./campaignService");
const locationService = require("./locationService");
const storage = require("./storageService");
const batchService = require("./verificationBatchService");
const { generateApplicationCode } = require("./scholarshipService");
const { audit } = require("./auditService");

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
  const gradeText = str(raw.gradeLevel).toUpperCase();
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
    status: { $ne: "WITHDRAWN" },
  });

const loadCampaign = async (campaignId) => {
  if (!mongoose.isValidObjectId(campaignId)) throw NOT_FOUND("Chiến dịch học bổng không tồn tại");
  return campaignService.getCampaignOrThrow(campaignId);
};

const assertAcceptingNominations = (campaign) => {
  if (!campaignService.isAcceptingApplications(campaign)) {
    throw new AppError("Chiến dịch hiện không nhận danh sách đề cử", "CAMPAIGN_NOT_ACCEPTING_APPLICATIONS", 409);
  }
};

const duplicateError = (existing) =>
  new AppError(
    existing?.nomination?.organizationId?.name
      ? `Học sinh này đã được "${existing.nomination.organizationId.name}" đề cử trong chiến dịch`
      : "Học sinh này đã có hồ sơ trong chiến dịch",
    "DUPLICATE_NOMINEE",
    409
  );

const assertNotInCampaign = async (campaignId, filter, session, excludeId = null) => {
  const query = { campaignId, ...filter };
  if (excludeId) query._id = { $ne: excludeId };
  const existing = await ScholarshipApplication.findOne(query)
    .populate("nomination.organizationId", "name")
    .session(session)
    .lean();
  if (existing) throw duplicateError(existing);
};

/**
 * Same person nominated before (matched by CCCD) or an existing student account (matched by email)
 * keeps their account; otherwise a PENDING account is created and only activated when Admin accepts.
 */
const resolveStudent = async (nominee, session) => {
  const prior = await ScholarshipApplication.findOne({ studentCccdHash: nominee.cccdHash })
    .select("studentId")
    .session(session)
    .lean();
  if (prior) return { studentId: prior.studentId, created: false };

  if (nominee.email) {
    const user = await User.findOne({ email: nominee.email }).session(session).lean();
    if (user) {
      if (user.role !== "STUDENT" || user.isDeleted) {
        throw new AppError(`Email ${nominee.email} đã được dùng cho một tài khoản không phải học sinh`, "EMAIL_IN_USE", 409);
      }
      return { studentId: user._id, created: false };
    }
  }

  // shortcut: students without email get a generated login id; upgrade if a real email is later required.
  const loginEmail = nominee.email || `hs.${crypto.randomBytes(5).toString("hex")}@hocsinh.edunity.local`;
  const [user] = await User.create(
    [
      {
        email: loginEmail,
        passwordHash: await hashPasswordAsync(crypto.randomBytes(24).toString("hex")),
        mustChangePassword: true,
        role: "STUDENT",
        status: "PENDING",
        statusReason: "Chờ Admin chấp nhận danh sách đề cử học bổng",
        studentProfile: { fullName: nominee.applicantInfo.fullName, dateOfBirth: nominee.applicantInfo.dob },
      },
    ],
    { session }
  );
  return { studentId: user._id, created: true };
};

const assertStudentFree = async (campaignId, studentId, session) => {
  await assertNotInCampaign(campaignId, { studentId }, session);
  const active = await Scholarship.findOne({ studentId, status: "ACTIVE" }).session(session).lean();
  if (active) {
    throw new AppError("Học sinh đang có học bổng còn hiệu lực, chưa thể đề cử thêm", "STUDENT_HAS_ACTIVE_SCHOLARSHIP", 409);
  }
};

const createNominee = async (ctx, campaign, nominee) => {
  const session = await mongoose.startSession();
  let application;
  try {
    await session.withTransaction(async () => {
      await assertNotInCampaign(campaign._id, { studentCccdHash: nominee.cccdHash }, session);
      const { studentId, created } = await resolveStudent(nominee, session);
      if (!created) await assertStudentFree(campaign._id, studentId, session);

      [application] = await ScholarshipApplication.create(
        [
          {
            campaignId: campaign._id,
            studentId,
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
              studentAccountCreated: created,
            },
          },
        ],
        { session }
      );
    });
  } catch (err) {
    if (err.code === 11000) throw duplicateError(null);
    throw err;
  } finally {
    session.endSession();
  }
  return application;
};

const loadOwnNominee = async (ctx, applicationId) => {
  if (!mongoose.isValidObjectId(applicationId)) throw NOT_FOUND("Không tìm thấy học sinh được đề cử");
  const app = await ScholarshipApplication.findOne({
    _id: applicationId,
    "nomination.organizationId": ctx.org._id,
  });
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
  // Login id is only shown for accounts this nomination created; existing accounts stay private
  loginEmail: app.nomination?.studentAccountCreated ? user?.email || null : null,
  accountStatus: user?.status || null,
  canIssueCredentials: Boolean(app.nomination?.studentAccountCreated && user?.status === "ACTIVE" && user?.mustChangePassword),
  credentialsIssuedAt: app.nomination?.credentialsIssuedAt || null,
  createdAt: app.createdAt,
  submittedAt: app.submittedAt || null,
});

// ======================== VERIFIER (nominating organization) ========================

const listNominationCampaigns = async (ctx) => {
  const campaigns = await ScholarshipCampaign.find({ "nominationQuotas.organizationId": ctx.org._id })
    .sort({ createdAt: -1 })
    .lean();
  return Promise.all(
    campaigns.map(async (c) => ({
      id: c._id,
      title: c.title,
      status: c.status,
      applicationStart: c.applicationStart,
      applicationEnd: c.applicationEnd,
      isAcceptingNominations: campaignService.isAcceptingApplications(c),
      quota: quotaFor(c, ctx.org._id),
      used: await countNominated(c._id, ctx.org._id),
    }))
  );
};

const getCampaignNominees = async (ctx, campaignId) => {
  const campaign = await loadCampaign(campaignId);
  const apps = await ScholarshipApplication.find({ campaignId, "nomination.organizationId": ctx.org._id })
    .sort({ createdAt: 1 })
    .lean();
  const ids = apps.map((a) => a._id);
  const [reports, users] = await Promise.all([
    VerificationReport.find({ applicationId: { $in: ids }, isCurrent: true, isDeleted: false })
      .select("applicationId handoverStatus adminRevisionReason")
      .lean(),
    User.find({ _id: { $in: apps.map((a) => a.studentId) } }).select("email status mustChangePassword").lean(),
  ]);
  const reportMap = new Map(reports.map((r) => [String(r.applicationId), r]));
  const userMap = new Map(users.map((u) => [String(u._id), u]));
  const nominees = apps.map((a) => presentNominee(a, reportMap.get(String(a._id)), userMap.get(String(a.studentId))));
  return {
    campaign: {
      id: campaign._id,
      title: campaign.title,
      status: campaign.status,
      applicationEnd: campaign.applicationEnd,
      isAcceptingNominations: campaignService.isAcceptingApplications(campaign),
    },
    quota: quotaFor(campaign, ctx.org._id),
    used: nominees.filter((n) => n.status !== "WITHDRAWN").length,
    nominees,
  };
};

/** Adds one (web form) or many (CSV) nominees. Each row succeeds or fails on its own. */
const addNominees = async (ctx, campaignId, rows) => {
  if (!Array.isArray(rows) || rows.length === 0) throw validationError("Danh sách học sinh trống");
  if (rows.length > MAX_ROWS_PER_REQUEST) throw validationError(`Mỗi lần tối đa ${MAX_ROWS_PER_REQUEST} học sinh`);

  const campaign = await loadCampaign(campaignId);
  assertAcceptingNominations(campaign);
  const quota = quotaFor(campaign, ctx.org._id);
  if (quota === 0) {
    throw new AppError("Admin chưa giao hạn mức suất cho đơn vị trong chiến dịch này", "NO_NOMINATION_QUOTA", 403);
  }

  // shortcut: quota is checked per request, two managers adding at the same instant could overshoot by a few; add a counter lock if that happens
  let used = await countNominated(campaign._id, ctx.org._id);
  const created = [];
  const errors = [];
  for (const [index, raw] of rows.entries()) {
    try {
      if (used >= quota) {
        throw new AppError(`Đơn vị đã dùng hết hạn mức ${quota} suất`, "NOMINATION_QUOTA_EXCEEDED", 409);
      }
      const app = await createNominee(ctx, campaign, parseNominee(raw));
      used += 1;
      created.push({ id: app._id, applicationCode: app.applicationCode, fullName: app.applicantInfo.fullName });
    } catch (err) {
      if (!(err instanceof AppError)) throw err;
      errors.push({ row: index + 1, fullName: str(raw?.fullName) || null, code: err.code, message: err.rawMessage });
    }
  }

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
  const app = await loadOwnNominee(ctx, applicationId);
  const report = await currentReport(app._id);
  if (!isEditable(app, report)) {
    throw new AppError("Chỉ sửa được học sinh ở trạng thái nháp hoặc được Admin yêu cầu chỉnh sửa", "NOMINEE_LOCKED", 409);
  }
  const nominee = parseNominee(raw, { requireCccd: false });
  if (nominee.cccdHash && nominee.cccdHash !== app.studentCccdHash) {
    await assertNotInCampaign(app.campaignId, { studentCccdHash: nominee.cccdHash }, null, app._id);
    app.studentCccdEnc = encrypt(nominee.cccd);
    app.studentCccdHash = nominee.cccdHash;
  }
  app.applicantInfo = nominee.applicantInfo;
  app.schoolInfo = nominee.schoolInfo;
  app.guardianInfo = nominee.guardianInfo;
  app.statement = nominee.statement;
  await app.save();
  return presentNominee(app.toObject(), report);
};

const deleteNominee = async (ctx, applicationId) => {
  const app = await loadOwnNominee(ctx, applicationId);
  if (app.status !== "DRAFT") {
    throw new AppError("Chỉ xóa được học sinh chưa gửi danh sách", "NOMINEE_LOCKED", 409);
  }
  await ScholarshipApplication.deleteOne({ _id: app._id, status: "DRAFT" });
  if (app.nomination.studentAccountCreated) {
    const stillUsed = await ScholarshipApplication.exists({ studentId: app.studentId });
    // A never-activated account made only for this draft disappears with it
    if (!stillUsed) await User.deleteOne({ _id: app.studentId, status: "PENDING" });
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
  const parsedKey = storage.parsePrivateKey(storageKey);
  if (!parsedKey || parsedKey.purpose !== "VERIFICATION_DOCUMENT") {
    throw validationError("Vui lòng tải lên văn bản xác nhận danh sách có dấu/chữ ký của đơn vị");
  }
  await storage.assertOwnedKeys(ctx.userId, [storageKey]);
  const submissionNote = str(body.submissionNote).slice(0, 1000) || "Danh sách học sinh được đơn vị đề cử";

  const campaign = await loadCampaign(campaignId);
  const apps = await ScholarshipApplication.find({
    campaignId: campaign._id,
    "nomination.organizationId": ctx.org._id,
    status: { $in: ["DRAFT", "SUBMITTED"] },
  });
  if (apps.some((a) => a.status === "DRAFT")) assertAcceptingNominations(campaign);

  const now = new Date();
  const reportIds = [];
  const session = await mongoose.startSession();
  try {
    await session.withTransaction(async () => {
      reportIds.length = 0;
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
    });
  } finally {
    session.endSession();
  }

  if (reportIds.length === 0) {
    throw validationError("Không có học sinh mới hoặc cần chỉnh sửa để gửi");
  }

  const batch = await batchService.createAndLockBatch(ctx.userId, campaign._id, {
    readyOnly: true,
    reportIds,
    submissionNote,
  });
  await VerificationBatch.updateOne(
    { _id: batch._id },
    {
      $set: {
        confirmationDocument: {
          storageKey,
          originalFileName: str(body.confirmationDocument?.originalFileName).slice(0, 255) || null,
          uploadedAt: now,
        },
      },
    }
  );
  await batchService.submitBatch(ctx.userId, batch._id, { isConfirmed: true, submissionNote });

  await audit({
    actorAdminId: ctx.userId,
    actorType: "VERIFIER",
    action: "SCHOLARSHIP_NOMINATION_LIST_SUBMITTED",
    targetType: "VerificationBatch",
    targetId: batch._id,
    afterState: { campaignId: campaign._id, organizationId: ctx.org._id, count: reportIds.length },
  });

  return { batchId: batch._id, batchCode: batch.batchCode, count: reportIds.length };
};

/**
 * Gives the organization a one-time temporary password for a student account the nomination created,
 * so it can hand it to the student. Only until the student sets their own password.
 */
const issueStudentCredentials = async (ctx, applicationId) => {
  const app = await loadOwnNominee(ctx, applicationId);
  if (!app.nomination.studentAccountCreated) {
    throw new AppError("Học sinh đã có tài khoản riêng từ trước, hãy dùng tài khoản đó", "STUDENT_HAS_OWN_ACCOUNT", 409);
  }
  const user = await User.findById(app.studentId);
  if (!user || user.isDeleted || user.status !== "ACTIVE") {
    throw new AppError("Tài khoản học sinh chỉ được kích hoạt sau khi Admin chấp nhận danh sách", "STUDENT_ACCOUNT_NOT_ACTIVE", 409);
  }
  if (!user.mustChangePassword) {
    throw new AppError("Học sinh đã tự đặt mật khẩu, không thể cấp lại", "STUDENT_PASSWORD_ALREADY_SET", 409);
  }

  const temporaryPassword = crypto.randomBytes(9).toString("base64url");
  user.passwordHash = await hashPasswordAsync(temporaryPassword);
  user.tokenVersion = (user.tokenVersion || 0) + 1;
  await user.save();
  app.nomination.credentialsIssuedAt = new Date();
  await app.save();

  await audit({
    actorAdminId: ctx.userId,
    actorType: "VERIFIER",
    action: "NOMINATED_STUDENT_CREDENTIALS_ISSUED",
    targetType: "User",
    targetId: user._id,
    afterState: { applicationId: app._id },
  });
  return { loginEmail: user.email, temporaryPassword };
};

// ======================== ADMIN (quotas) ========================

const getNominationQuotas = async (campaignId) => {
  const campaign = await loadCampaign(campaignId);
  const orgIds = (campaign.nominationQuotas || []).map((q) => q.organizationId);
  const orgs = await VerificationOrganization.find({ _id: { $in: orgIds } }).select("name code type status").lean();
  const orgMap = new Map(orgs.map((o) => [String(o._id), o]));
  const quotas = await Promise.all(
    (campaign.nominationQuotas || []).map(async (q) => {
      const org = orgMap.get(String(q.organizationId));
      return {
        organizationId: q.organizationId,
        organizationName: org?.name || null,
        organizationCode: org?.code || null,
        organizationStatus: org?.status || null,
        quota: q.quota,
        used: await countNominated(campaign._id, q.organizationId),
      };
    })
  );
  return {
    campaignId: campaign._id,
    expectedSlots: campaign.expectedSlots,
    totalQuota: quotas.reduce((sum, q) => sum + q.quota, 0),
    quotas,
  };
};

const setNominationQuotas = async (adminId, campaignId, body = {}) => {
  const campaign = await loadCampaign(campaignId);
  if (!Array.isArray(body.quotas)) throw validationError("quotas phải là một danh sách");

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

  const orgCount = await VerificationOrganization.countDocuments({
    _id: { $in: normalized.map((q) => q.organizationId) },
    isDeleted: { $ne: true },
  });
  if (orgCount !== normalized.length) throw validationError("Có đơn vị không tồn tại");

  const total = normalized.reduce((sum, q) => sum + q.quota, 0);
  if (total > campaign.expectedSlots) {
    throw validationError(`Tổng hạn mức (${total}) vượt quá số suất dự kiến của chiến dịch (${campaign.expectedSlots})`);
  }

  // A quota can never drop below what the organization has already nominated
  const usage = await ScholarshipApplication.aggregate([
    { $match: { campaignId: campaign._id, "nomination.organizationId": { $ne: null }, status: { $ne: "WITHDRAWN" } } },
    { $group: { _id: "$nomination.organizationId", used: { $sum: 1 } } },
  ]);
  for (const { _id: orgId, used } of usage) {
    const quota = normalized.find((q) => sameId(q.organizationId, orgId))?.quota || 0;
    if (quota < used) {
      const org = await VerificationOrganization.findById(orgId).select("name").lean();
      throw validationError(`Đơn vị "${org?.name || orgId}" đã đề cử ${used} học sinh, hạn mức không thể nhỏ hơn ${used}`);
    }
  }

  const before = campaign.nominationQuotas.map((q) => ({ organizationId: q.organizationId, quota: q.quota }));
  campaign.nominationQuotas = normalized;
  await campaign.save();
  await audit({
    actorAdminId: adminId,
    action: "SCHOLARSHIP_NOMINATION_QUOTAS_UPDATED",
    targetType: "ScholarshipCampaign",
    targetId: campaign._id,
    beforeState: { quotas: before },
    afterState: { quotas: normalized },
  });
  return getNominationQuotas(campaign._id);
};

module.exports = {
  parseNominee,
  listNominationCampaigns,
  getCampaignNominees,
  addNominees,
  updateNominee,
  deleteNominee,
  submitNominationList,
  issueStudentCredentials,
  getNominationQuotas,
  setNominationQuotas,
};
