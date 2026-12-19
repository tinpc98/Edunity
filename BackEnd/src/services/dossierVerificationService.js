const mongoose = require("mongoose");
const {
  User,
  ScholarshipCampaign,
  ScholarshipApplication,
  VerificationAssignment,
  VerificationOrganization,
  VerificationOrganizationMember,
  VerificationDocument,
  VerificationReport,
  VerificationReportRevision,
  VerificationSupplementRequest,
  Notification,
} = require("../models");
const { AppError, FORBIDDEN, NOT_FOUND } = require("../utils/errors");
const { validationError } = require("../utils/http");
const { computeSnapshotHash } = require("../utils/snapshotHash");
const { audit } = require("./auditService");
const pii = require("../utils/pii");
const locationService = require("./locationService");
const storage = require("./storageService");
const {
  GRADE_LEVELS,
  VALID_GENDERS,
  VALID_ID_TYPES,
  VALID_GUARDIAN_RELATIONSHIPS,
  hasNonEmpty,
  formatGradeLevelVN,
  assertValidVnPhone,
  validateIdNumberByType,
  assertValidIdNumber,
  assertValidDob,
  normalizeAndValidateAcademicYear,
  validateRequiredVerificationFields,
} = require("../utils/dossierValidation");

const EXCLUSIVE_GROUP_LABELS = {
  POVERTY_STATUS: "Mức độ hộ gia đình khó khăn",
  POVERTY_TIER: "Mức độ hộ gia đình khó khăn",
  GRADE_LEVEL_GROUP: "Khối lớp đang học",
  GRADE_GROUP: "Khối lớp đang học",
  ORPHAN_STATUS: "Tình trạng mồ côi",
  __implicit_orphan_group__: "Tình trạng mồ côi",
  LOCATION_PROVINCE: "Tỉnh / Thành phố cư trú",
};

const normalizePriorityValue = (value) =>
  String(value ?? "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .trim()
    .toLocaleLowerCase("vi-VN");

const HARDSHIP_CATEGORY_LABELS = {
  POOR_HOUSEHOLD: "Hộ nghèo",
  NEAR_POOR_HOUSEHOLD: "Hộ cận nghèo",
  ORPHANED: "Mồ côi",
  ORPHAN_BOTH: "Mồ côi cả cha và mẹ",
  ORPHAN_ONE: "Mồ côi cha hoặc mẹ",
  DISABILITY: "Khuyết tật",
  SPECIALLY_DIFFICULT: "Hoàn cảnh đặc biệt khó khăn",
};

const ORPHAN_CATEGORY_KEYS = new Set([
  "ORPHANED",
  "ORPHAN_BOTH",
  "ORPHAN_ONE",
]);

const DEFAULT_FALLBACK_HARDSHIP_KEYS = [
  "POOR_HOUSEHOLD",
  "NEAR_POOR_HOUSEHOLD",
  "ORPHAN_BOTH",
  "ORPHAN_ONE",
  "DISABILITY",
  "SPECIALLY_DIFFICULT",
];

const STANDARD_EVIDENCE_CHECKLIST = [
  {
    code: "POVERTY_CERTIFICATE",
    label: "Giấy chứng nhận hộ nghèo / hộ cận nghèo",
    title: "Giấy chứng nhận hộ nghèo / hộ cận nghèo",
    description: "Bản scan PDF hoặc ảnh chụp rõ nét có xác nhận của địa phương.",
    mandatory: false,
    acceptedDocumentTypes: ["SCHOLARSHIP_PROOF"],
  },
  {
    code: "ORPHAN_CERTIFICATE",
    label: "Giấy xác nhận mồ côi",
    title: "Giấy xác nhận mồ côi",
    description: "Giấy chứng tử hoặc xác nhận của UBND / nhà trường.",
    mandatory: false,
    acceptedDocumentTypes: ["SCHOLARSHIP_PROOF"],
  },
  {
    code: "DISABILITY_CERTIFICATE",
    label: "Giấy xác nhận khuyết tật / bệnh hiểm nghèo",
    title: "Giấy xác nhận khuyết tật / bệnh hiểm nghèo",
    description: "Giấy xác nhận mức độ khuyết tật hoặc hồ sơ bệnh án.",
    mandatory: false,
    acceptedDocumentTypes: ["SCHOLARSHIP_PROOF"],
  },
  {
    code: "HARDSHIP_CERTIFICATE",
    label: "Giấy xác nhận hoàn cảnh đặc biệt khó khăn",
    title: "Giấy xác nhận hoàn cảnh đặc biệt khó khăn",
    description: "Xác nhận của chính quyền địa phương hoặc ban giám hiệu.",
    mandatory: false,
    acceptedDocumentTypes: ["SCHOLARSHIP_PROOF"],
  },
  {
    code: "SCHOOL_CONFIRMATION",
    label: "Giấy xác nhận đang theo học / Bảng điểm",
    title: "Giấy xác nhận đang theo học / Bảng điểm",
    description: "Học bạ, bảng điểm hoặc giấy xác nhận của nhà trường.",
    mandatory: false,
    acceptedDocumentTypes: ["QUALIFICATION", "SCHOLARSHIP_PROOF"],
  },
  {
    code: "LOCAL_VERIFICATION_MINUTES",
    label: "Biên bản / phiếu xác minh tại địa phương hoặc trường học",
    title: "Biên bản / phiếu xác minh tại địa phương hoặc trường học",
    description: "Tài liệu ghi nhận kết quả xác minh thực tế.",
    mandatory: false,
    acceptedDocumentTypes: ["SCHOLARSHIP_PROOF"],
  },
  {
    code: "OTHER_CERTIFICATE",
    label: "Minh chứng xác minh khác",
    title: "Minh chứng xác minh khác",
    description: "Các tài liệu chứng minh bổ sung khác.",
    mandatory: false,
    acceptedDocumentTypes: ["SCHOLARSHIP_PROOF"],
  },
];

const CHECKLIST_CODE_TO_HARDSHIP_KEYS = {
  POVERTY_CERTIFICATE: ["POOR_HOUSEHOLD", "NEAR_POOR_HOUSEHOLD"],
  POOR_HOUSEHOLD: ["POOR_HOUSEHOLD"],
  NEAR_POOR_HOUSEHOLD: ["NEAR_POOR_HOUSEHOLD"],
  ORPHAN_CERTIFICATE: ["ORPHANED", "ORPHAN_BOTH", "ORPHAN_ONE"],
  ORPHANED: ["ORPHANED", "ORPHAN_BOTH", "ORPHAN_ONE"],
  DISABILITY_CERTIFICATE: ["DISABILITY"],
  DISABILITY: ["DISABILITY"],
  HARDSHIP_CERTIFICATE: ["SPECIALLY_DIFFICULT"],
  SPECIALLY_DIFFICULT: ["SPECIALLY_DIFFICULT"],
};

function resolveHardshipKeysForCampaign(campaign) {
  const activeCriteria = (campaign?.priorityCriteria || []).filter(
    (c) => c && c.enabled !== false,
  );
  const configuredHardshipKeys = [];

  for (const c of activeCriteria) {
    if (c.sourceField === "HARDSHIP_CATEGORY" && c.matchValue) {
      const key = String(c.matchValue).toUpperCase().trim();
      if (!configuredHardshipKeys.includes(key)) {
        configuredHardshipKeys.push(key);
      }
    } else if (c.sourceField === "IS_DISADVANTAGED") {
      if (!configuredHardshipKeys.includes("SPECIALLY_DIFFICULT")) {
        configuredHardshipKeys.push("SPECIALLY_DIFFICULT");
      }
    }
  }

  if (configuredHardshipKeys.length === 0) {
    return [...DEFAULT_FALLBACK_HARDSHIP_KEYS];
  }

  // Prevent ORPHANED from duplicating ORPHAN_BOTH / ORPHAN_ONE unless explicitly co-configured
  const hasGenericOrphan = configuredHardshipKeys.includes("ORPHANED");
  const hasSpecificOrphan =
    configuredHardshipKeys.includes("ORPHAN_BOTH") ||
    configuredHardshipKeys.includes("ORPHAN_ONE");

  if (hasGenericOrphan && !hasSpecificOrphan) {
    return configuredHardshipKeys.filter(
      (k) => k !== "ORPHAN_BOTH" && k !== "ORPHAN_ONE",
    );
  }

  return configuredHardshipKeys;
}

function resolveVerificationChecklist(campaign) {
  const configured = Array.isArray(campaign?.documentChecklist)
    ? campaign.documentChecklist
    : [];

  if (configured.length > 0) {
    return configured.map((item) => ({
      ...item,
      code: String(item.code || "").toUpperCase().trim(),
      label: item.label || item.title || item.code,
      title: item.title || item.label || item.code,
      mandatory: Boolean(item.mandatory),
    }));
  }

  // Build prioritized verification document categories dynamically from active priorityCriteria
  const criteria = (campaign?.priorityCriteria || []).filter(
    (c) => c && c.enabled !== false,
  );
  const preferredCodes = new Set();
  for (const c of criteria) {
    const val = String(c.matchValue || "").toUpperCase();
    if (
      c.sourceField === "HAS_POVERTY_CERTIFICATE" ||
      val === "POOR_HOUSEHOLD" ||
      val === "NEAR_POOR_HOUSEHOLD"
    ) {
      preferredCodes.add("POVERTY_CERTIFICATE");
    } else if (ORPHAN_CATEGORY_KEYS.has(val)) {
      preferredCodes.add("ORPHAN_CERTIFICATE");
    } else if (val === "DISABILITY") {
      preferredCodes.add("DISABILITY_CERTIFICATE");
    } else if (val === "SPECIALLY_DIFFICULT") {
      preferredCodes.add("HARDSHIP_CERTIFICATE");
    } else if (c.sourceField === "GRADE_LEVEL" || c.sourceField === "SCHOOL_NAME") {
      preferredCodes.add("SCHOOL_CONFIRMATION");
    }
  }

  if (preferredCodes.size === 0) {
    return STANDARD_EVIDENCE_CHECKLIST;
  }

  const ordered = [];
  for (const item of STANDARD_EVIDENCE_CHECKLIST) {
    if (preferredCodes.has(item.code)) {
      ordered.push(item);
    }
  }
  for (const fallbackCode of [
    "SCHOOL_CONFIRMATION",
    "LOCAL_VERIFICATION_MINUTES",
    "OTHER_CERTIFICATE",
  ]) {
    if (!preferredCodes.has(fallbackCode)) {
      const found = STANDARD_EVIDENCE_CHECKLIST.find(
        (i) => i.code === fallbackCode,
      );
      if (found) ordered.push(found);
    }
  }
  return ordered;
}

class DossierVerificationService {
  /**
   * Check access permissions for a user on an assignment.
   * - Admin has read access across all.
   * - Verifier must be ACTIVE member of the ACTIVE organization owning the current assignment.
   * - STAFF can only access dossiers specifically assigned to them (assignedMembershipId).
   * - MANAGER can access and verify any dossier within their organization.
   */
  async assertAccess(userId, assignmentId, requiredAction = "READ") {
    const assignment = await VerificationAssignment.findById(assignmentId);
    if (!assignment || assignment.isDeleted) {
      throw NOT_FOUND("Phân công xác minh không tồn tại");
    }

    if (!assignment.isCurrent) {
      throw new AppError(
        "Phân công này đã bị đóng, điều chuyển hoặc thu hồi hiệu lực",
        "ASSIGNMENT_INACTIVE",
        403,
      );
    }

    const user = await User.findById(userId);
    if (!user || user.status !== "ACTIVE" || user.isDeleted) {
      throw FORBIDDEN(
        "Tài khoản người dùng không hoạt động hoặc không tồn tại",
      );
    }

    if (user.role === "ADMIN") {
      if (
        requiredAction === "SUBMIT_REVIEW" ||
        requiredAction === "STAFF_ONLY"
      ) {
        throw FORBIDDEN(
          "Chỉ cán bộ xác minh thuộc đơn vị mới được thực hiện thao tác này",
        );
      }
      return {
        user,
        assignment,
        membership: null,
        isManager: false,
        isAdmin: true,
      };
    }

    if (user.role !== "VERIFIER") {
      throw FORBIDDEN("Bạn không có quyền truy cập chức năng xác minh");
    }

    const membership = await VerificationOrganizationMember.findOne({
      userId,
      organizationId: assignment.organizationId,
      status: "ACTIVE",
      isDeleted: { $ne: true },
    });

    if (!membership) {
      throw FORBIDDEN(
        "Bạn không phải thành viên đang hoạt động của đơn vị phụ trách hồ sơ này",
      );
    }

    const org = await VerificationOrganization.findById(
      assignment.organizationId,
    );
    if (!org || org.status !== "ACTIVE" || org.isDeleted) {
      throw FORBIDDEN("Đơn vị xác minh đang bị đình chỉ hoặc không hoạt động");
    }

    const isManager = membership.memberRole === "MANAGER";

    if (membership.memberRole === "STAFF") {
      const { STAFF_RETIRED_MESSAGE } = require("../middlewares/verifierOrgMiddleware");
      throw new AppError(STAFF_RETIRED_MESSAGE, "VERIFIER_STAFF_RETIRED", 403);
    }

    if (requiredAction !== "READ" && await ScholarshipApplication.exists({
      _id: assignment.applicationId, "nomination.organizationId": assignment.organizationId,
    })) {
      throw new AppError("Hãy cập nhật hồ sơ từ danh sách đề cử của nhà trường.", "NOMINATION_SUBMISSION_REQUIRED", 409);
    }

    return { user, assignment, membership, isManager, isAdmin: false };
  }

  /**
   * Get or initialize active VerificationReport for an assignment
   */
  async getOrCreateReport(assignment, membership = null, session = null) {
    let report = await VerificationReport.findOne({
      assignmentId: assignment._id,
      isCurrent: true,
      isDeleted: false,
    }).session(session);

    if (report) return report;

    const application = await ScholarshipApplication.findById(
      assignment.applicationId,
    ).session(session);
    if (!application) throw NOT_FOUND("Hồ sơ học bổng không tồn tại");

    const appApplicant = application.applicantInfo || {};
    const appGuardian = application.guardianInfo || {};
    const appSchool = application.schoolInfo || {};

    const initialProfile = {
      fullName: appApplicant.fullName || "",
      dob: appApplicant.dob || null,
      gender: appApplicant.gender || null,
      idType: "CCCD",
      residenceProvinceCode: appApplicant.residenceProvinceCode || "",
      residenceProvinceName: appApplicant.residenceProvinceName || "",
      residenceWardCode: appApplicant.residenceWardCode || "",
      residenceWardName: appApplicant.residenceWardName || "",
      residenceAddressDetail: appApplicant.permanentAddress || "",
      phone: appApplicant.phone || "",
      useGuardianPhone: false,
      discrepancies: [],
    };

    const initialGuardian = {
      fullName: appGuardian.fullName || "",
      relationship: appGuardian.relationship || "OTHER",
      phone: appGuardian.phone || "",
      notes: "",
    };

    const initialSchool = {
      schoolName: appSchool.schoolName || "",
      schoolId: appSchool.schoolId || null,
      gradeLevel: appSchool.gradeLevel || "",
      className: appSchool.className || "",
      academicYear: appSchool.academicYear || "",
      discrepancies: [],
    };

    // Pre-populate hardship categories from campaign priority criteria (without duplicating orphan variants)
    const campaign = await ScholarshipCampaign.findById(
      assignment.campaignId,
    ).session(session);
    const hardshipKeys = resolveHardshipKeysForCampaign(campaign);

    const initialHardship = hardshipKeys.map((key) => ({
      categoryKey: key,
      status: "NOT_ASSESSED",
      evidenceDocumentIds: [],
      notes: null,
    }));

    // Pre-populate evidence from existing application documents
    const existingDocs = await VerificationDocument.find({
      applicationId: application._id,
      status: { $ne: "REMOVED_BY_STUDENT" },
    }).session(session);

    const initialEvidence = existingDocs.map((doc) => ({
      documentId: doc._id,
      checklistItemCode: doc.checklistItemCode,
      title: doc.title,
      documentType: doc.documentType,
      status: doc.status === "APPROVED" ? "VERIFIED" : doc.status,
      rejectionReason: doc.rejectionReason,
      verificationMethod: "DIRECT_EXAMINATION",
      notes: null,
    }));

    [report] = await VerificationReport.create(
      [
        {
          applicationId: assignment.applicationId,
          campaignId: assignment.campaignId,
          assignmentId: assignment._id,
          organizationId: assignment.organizationId,
          preparedByMembershipId:
            assignment.assignedMembershipId || membership?._id || null,
          verificationStatus: "NOT_STARTED",
          verifiedProfile: initialProfile,
          verifiedGuardian: initialGuardian,
          verifiedSchoolInfo: initialSchool,
          verifiedHardshipCategories: initialHardship,
          evidenceReferences: initialEvidence,
          verificationSessions: [],
          priorityAssessment: {
            criteriaVersion: campaign?.priorityPolicyVersion || 0,
            scoreBreakdown: [],
            proposedTotalScore: 0,
            calculatedAt: new Date(),
            calculationStatus: "UP_TO_DATE",
          },
          proposedConclusion: null,
          isCurrent: true,
        },
      ],
      { session },
    );

    return report;
  }

  /**
   * GET /api/verifier/assignments/:id/verification
   * Load complete verification details (8 tabs data)
   */
  async getVerificationDetails(userId, assignmentId) {
    const { user, assignment, membership, isManager, isAdmin } =
      await this.assertAccess(userId, assignmentId, "READ");

    const application = await ScholarshipApplication.findById(
      assignment.applicationId,
    )
      .populate("studentId", "email fullName phone")
      .lean();
    if (!application) throw NOT_FOUND("Hồ sơ học bổng không tồn tại");

    const campaign = await ScholarshipCampaign.findById(
      assignment.campaignId,
    ).lean();
    if (!campaign) throw NOT_FOUND("Chiến dịch học bổng không tồn tại");

    const org = await VerificationOrganization.findById(
      assignment.organizationId,
    ).lean();
    let assignedStaff = null;
    if (assignment.assignedMembershipId) {
      assignedStaff = await VerificationOrganizationMember.findById(
        assignment.assignedMembershipId,
      )
        .populate("userId", "fullName email")
        .lean();
    }

    const report = await this.getOrCreateReport(assignment, membership);

    // Load active supplement requests
    const supplementRequests = await VerificationSupplementRequest.find({
      assignmentId: assignment._id,
    })
      .sort({ createdAt: -1 })
      .lean();

    // Load documents with signed download/preview URLs
    const rawDocuments = await VerificationDocument.find({
      applicationId: application._id,
      status: { $nin: ["REMOVED_BY_STUDENT", "SUPERSEDED"] },
    })
      .sort({ createdAt: -1 })
      .lean();
    const documents = storage.withSignedUrls(rawDocuments);
    const docById = new Map(documents.map((d) => [String(d._id), d]));

    // Synchronize hardship categories dynamically with campaign criteria to avoid ORPHANED duplicates
    const allowedHardshipKeys = resolveHardshipKeysForCampaign(campaign);
    const allowedSet = new Set(allowedHardshipKeys);
    const existingHardships = Array.isArray(report.verifiedHardshipCategories)
      ? report.verifiedHardshipCategories.map((h) =>
          typeof h.toObject === "function" ? h.toObject() : { ...h },
        )
      : [];

    const existingMap = new Map();
    for (const h of existingHardships) {
      const k = String(h.categoryKey || "").toUpperCase().trim();
      if (k) existingMap.set(k, h);
    }

    // If campaign uses ORPHANED, merge any previously assessed ORPHAN_BOTH/ORPHAN_ONE cleanly
    if (allowedSet.has("ORPHANED")) {
      for (const legacyKey of ["ORPHAN_BOTH", "ORPHAN_ONE"]) {
        const legacyItem = existingMap.get(legacyKey);
        const orphanItem = existingMap.get("ORPHANED");
        if (
          legacyItem &&
          legacyItem.status !== "NOT_ASSESSED" &&
          (!orphanItem || orphanItem.status === "NOT_ASSESSED")
        ) {
          existingMap.set("ORPHANED", {
            ...legacyItem,
            categoryKey: "ORPHANED",
          });
        }
      }
    }

    const syncedHardshipCategories = [];
    for (const key of allowedHardshipKeys) {
      const found = existingMap.get(key);
      syncedHardshipCategories.push(
        found || {
          categoryKey: key,
          status: "NOT_ASSESSED",
          evidenceDocumentIds: [],
          notes: null,
        },
      );
      existingMap.delete(key);
    }
    // Keep extra assessed items only if they were already assessed and are not unconfigured orphan duplicates
    for (const [remKey, remVal] of existingMap.entries()) {
      const isOrphanDuplicate =
        allowedSet.has("ORPHANED") && ORPHAN_CATEGORY_KEYS.has(remKey);
      if (!isOrphanDuplicate && remVal.status && remVal.status !== "NOT_ASSESSED") {
        syncedHardshipCategories.push(remVal);
      }
    }

    const activeRefIds = new Set(documents.map((d) => String(d._id)));
    const enrichedEvidenceRefs = (report.evidenceReferences || [])
      .filter((ref) => activeRefIds.has(String(ref.documentId)) || ref.status === "VERIFIED")
      .map((ref) => {
        const plainRef = typeof ref.toObject === "function" ? ref.toObject() : { ...ref };
        const matchedDoc = docById.get(String(plainRef.documentId));
        return {
          ...plainRef,
          fileUrl: matchedDoc?.files?.[0]?.url || null,
          mimeType: matchedDoc?.files?.[0]?.mimeType || null,
          files: matchedDoc?.files || [],
          checklistItemCode: matchedDoc?.checklistItemCode || plainRef.checklistItemCode,
          title: matchedDoc?.title || plainRef.title,
        };
      });

    const isOverdue = Boolean(
      assignment.deadlineAt &&
        report.verificationStatus !== "MANAGER_APPROVED" &&
        new Date(assignment.deadlineAt).getTime() < Date.now(),
    );

    const resolvedChecklist = resolveVerificationChecklist(campaign);
    const activeCriteria = (campaign.priorityCriteria || []).filter(
      (c) => c && c.enabled !== false,
    );
    const hardshipMetaMap = {};
    for (const c of activeCriteria) {
      if (c.sourceField === "HARDSHIP_CATEGORY" && c.matchValue) {
        const mk = String(c.matchValue).toUpperCase().trim();
        hardshipMetaMap[mk] = {
          categoryKey: mk,
          label: HARDSHIP_CATEGORY_LABELS[mk] || c.label || mk,
          criterionLabel: c.label,
          criterionCode: c.code,
          points: Number(c.points || 0),
          exclusiveGroup: c.exclusiveGroup || (ORPHAN_CATEGORY_KEYS.has(mk) ? "ORPHAN_STATUS" : null),
        };
      }
    }

    // Mask ID number in verifiedProfile for read response
    const profileView = report.verifiedProfile
      ? { ...report.verifiedProfile.toObject() }
      : {};
    if (profileView.idNumberCipher && !profileView.idNumberMasked) {
      try {
        const decrypted = pii.decrypt(profileView.idNumberCipher);
        profileView.idNumberMasked = pii.maskTail(decrypted);
      } catch {
        profileView.idNumberMasked = "********";
      }
    }
    delete profileView.idNumberCipher;
    delete profileView.idNumberBlindIndex;

    const guardianView = report.verifiedGuardian
      ? { ...report.verifiedGuardian.toObject() }
      : {};
    delete guardianView.idNumberCipher;

    return {
      assignment: {
        _id: assignment._id,
        applicationId: assignment.applicationId,
        campaignId: assignment.campaignId,
        organizationId: assignment.organizationId,
        organizationName: org?.name,
        assignedMembershipId: assignment.assignedMembershipId,
        assignedStaffName: assignedStaff?.userId?.fullName || null,
        status: assignment.status,
        deadlineAt: assignment.deadlineAt,
        isOverdue,
        isCurrent: assignment.isCurrent,
      },
      application: {
        _id: application._id,
        applicationCode: application.applicationCode,
        applicantInfo: application.applicantInfo,
        guardianInfo: application.guardianInfo,
        schoolInfo: application.schoolInfo,
        statement: application.statement,
        status: application.status,
        createdAt: application.createdAt,
        submittedAt: application.submittedAt,
        studentEmail: application.studentId?.email,
      },
      campaign: {
        _id: campaign._id,
        title: campaign.title,
        priorityCriteria: campaign.priorityCriteria || [],
        documentChecklist: resolvedChecklist,
        awardAmountPerStudent: campaign.awardAmountPerStudent,
        hardshipMetaMap,
      },
      report: {
        _id: report._id,
        verificationStatus: report.verificationStatus,
        handoverStatus: report.handoverStatus || "NOT_SUBMITTED",
        isSelfReviewed: Boolean(report.isSelfReviewed),
        currentBatchId: report.currentBatchId || null,
        approvedAt: report.approvedAt || null,
        approvedConclusion: report.approvedConclusion || null,
        approvedPriorityScore: report.approvedPriorityScore ?? null,
        adminAcceptedAt: report.adminAcceptedAt || null,
        adminRevisionReason: report.adminRevisionReason || null,
        adminRevisionRequestedAt: report.adminRevisionRequestedAt || null,
        verifiedProfile: profileView,
        verifiedGuardian: guardianView,
        verifiedSchoolInfo: report.verifiedSchoolInfo,
        verifiedHardshipCategories: syncedHardshipCategories,
        evidenceReferences: enrichedEvidenceRefs,
        verificationSessions: report.verificationSessions,
        priorityAssessment: report.priorityAssessment,
        proposedConclusion: report.proposedConclusion,
        conclusionReason: report.conclusionReason,
        familyCircumstancesDetail: report.familyCircumstancesDetail,
        academicEffortDetail: report.academicEffortDetail,
        supportNeedDetail: report.supportNeedDetail,
        verifierNotes: report.verifierNotes,
        startedAt: report.startedAt,
        submittedForReviewAt: report.submittedForReviewAt,
        revision: report.revision,
        updatedAt: report.updatedAt,
      },
      supplementRequests,
      documents,
      permissions: {
        canEdit:
          !isAdmin &&
          report.verificationStatus !== "READY_FOR_REVIEW" &&
          report.verificationStatus !== "MANAGER_REVIEWING" &&
          report.verificationStatus !== "MANAGER_APPROVED" &&
          (!report.handoverStatus ||
            report.handoverStatus === "NOT_SUBMITTED" ||
            report.handoverStatus === "ADMIN_REVISION_REQUIRED"),
        canSubmitForReview:
          !isAdmin &&
          (report.verificationStatus === "IN_PROGRESS" ||
            report.verificationStatus === "NEEDS_SUPPLEMENT" ||
            report.verificationStatus === "REVISION_REQUIRED"),
        isManager,
        isAdmin,
      },
    };
  }

  assertReportEditable(report, actionName = "chỉnh sửa") {
    if (
      report.verificationStatus === "READY_FOR_REVIEW" ||
      report.verificationStatus === "MANAGER_REVIEWING"
    ) {
      throw validationError(
        `Hồ sơ đã được gửi kiểm duyệt, không thể ${actionName}`,
      );
    }
    if (report.verificationStatus === "MANAGER_APPROVED") {
      throw validationError(
        `Hồ sơ đã được phê duyệt kết quả, không thể ${actionName}`,
      );
    }
    if (
      report.handoverStatus &&
      report.handoverStatus !== "NOT_SUBMITTED" &&
      report.handoverStatus !== "ADMIN_REVISION_REQUIRED"
    ) {
      throw validationError(
        `Hồ sơ đã bàn giao về Admin (${report.handoverStatus}), không thể ${actionName}`,
      );
    }
  }

  /**
   * POST /api/verifier/assignments/:id/start-verification
   */
  async startVerification(userId, assignmentId) {
    const { user, assignment, membership, isManager } = await this.assertAccess(
      userId,
      assignmentId,
      "WRITE",
    );

    const report = await this.getOrCreateReport(assignment, membership);
    if (
      report.verificationStatus === "READY_FOR_REVIEW" ||
      report.verificationStatus === "MANAGER_APPROVED"
    ) {
      throw validationError(
        "Hồ sơ đã được gửi kiểm duyệt, không thể bắt đầu lại",
      );
    }

    report.verificationStatus = "IN_PROGRESS";
    if (!report.startedAt) {
      report.startedAt = new Date();
    }
    report.preparedByMembershipId =
      assignment.assignedMembershipId || membership?._id || null;
    await report.save();

    if (assignment.status === "ASSIGNED_TO_STAFF") {
      assignment.status = "RECEIVED_BY_STAFF";
      assignment.receivedAt = new Date();
      await assignment.save();
    } else if (assignment.status === "ASSIGNED_TO_ORGANIZATION") {
      assignment.status = "RECEIVED_BY_ORGANIZATION";
      assignment.receivedAt = new Date();
      await assignment.save();
    }

    await audit({
      actorUserId: userId,
      actorType: "VERIFIER",
      action: "VERIFICATION_STARTED",
      targetType: "VerificationReport",
      targetId: report._id,
      afterState: {
        assignmentId,
        verificationStatus: report.verificationStatus,
        startedAt: report.startedAt,
      },
    });

    return {
      success: true,
      verificationStatus: report.verificationStatus,
      startedAt: report.startedAt,
    };
  }

  /**
   * PATCH /api/verifier/assignments/:id/verified-profile
   * Supplement & verify student personal profile
   */
  async updateVerifiedProfile(userId, assignmentId, body) {
    const { user, assignment, membership } = await this.assertAccess(
      userId,
      assignmentId,
      "WRITE",
    );
    const report = await this.getOrCreateReport(assignment, membership);

    this.assertReportEditable(report, "chỉnh sửa");

    const application = await ScholarshipApplication.findById(
      assignment.applicationId,
    );
    const origApplicant = application?.applicantInfo || {};

    const profile = report.verifiedProfile || {};
    if (body.fullName !== undefined) {
      const trimmedName = String(body.fullName || "").trim();
      if (trimmedName && trimmedName.length < 2) {
        throw validationError("Họ và tên học sinh phải có ít nhất 2 ký tự");
      }
      profile.fullName = trimmedName;
    }
    if (body.dob !== undefined) {
      profile.dob = body.dob ? assertValidDob(body.dob) : null;
    }
    if (body.gender !== undefined) {
      if (body.gender === null || body.gender === "") {
        profile.gender = null;
      } else {
        const g = String(body.gender).trim().toUpperCase();
        if (!VALID_GENDERS.includes(g)) {
          throw validationError("Giới tính không hợp lệ");
        }
        profile.gender = g;
      }
    }
    if (body.idType !== undefined) {
      const nextType = body.idType ? String(body.idType).trim().toUpperCase() : "CCCD";
      if (!VALID_ID_TYPES.includes(nextType)) {
        throw validationError("Loại giấy tờ định danh không hợp lệ");
      }
      profile.idType = nextType;
    }

    if (body.idNumber !== undefined && body.idNumber !== null) {
      const plainId = String(body.idNumber).trim();
      if (plainId) {
        const validatedId = assertValidIdNumber(profile.idType || "CCCD", plainId);
        profile.idNumberCipher = pii.encrypt(validatedId);
        profile.idNumberBlindIndex = pii.blindIndex(validatedId);
        profile.idNumberMasked = pii.maskTail(validatedId);
      }
    } else if (body.idType !== undefined && profile.idNumberCipher) {
      // Re-validate existing stored ID number when idType changes without re-entering idNumber
      try {
        const existingPlain = pii.decrypt(profile.idNumberCipher);
        const check = validateIdNumberByType(profile.idType || "CCCD", existingPlain);
        if (!check.valid) {
          throw validationError(check.message);
        }
      } catch (err) {
        if (err.statusCode) throw err;
      }
    }

    if (body.idIssueDate !== undefined)
      profile.idIssueDate = body.idIssueDate
        ? new Date(body.idIssueDate)
        : null;
    if (body.idIssuePlace !== undefined)
      profile.idIssuePlace = String(body.idIssuePlace || "").trim();

    // Location validation
    if (body.residenceProvinceCode !== undefined) {
      const pCode = String(body.residenceProvinceCode || "").trim();
      const wCode = body.residenceWardCode
        ? String(body.residenceWardCode).trim()
        : null;
      if (pCode) {
        const locRes = locationService.assertValidLocation(pCode, wCode, {
          requireWard: Boolean(wCode),
        });
        profile.residenceProvinceCode = pCode;
        profile.residenceProvinceName = locRes.province.name;
        if (locRes.ward) {
          profile.residenceWardCode = wCode;
          profile.residenceWardName = locRes.ward.name;
        } else {
          profile.residenceWardCode = null;
          profile.residenceWardName = null;
        }
      } else {
        profile.residenceProvinceCode = null;
        profile.residenceProvinceName = null;
        profile.residenceWardCode = null;
        profile.residenceWardName = null;
      }
    } else if (body.residenceWardCode !== undefined && profile.residenceProvinceCode) {
      const wCode = body.residenceWardCode ? String(body.residenceWardCode).trim() : null;
      if (wCode) {
        const locRes = locationService.assertValidLocation(
          profile.residenceProvinceCode,
          wCode,
          { requireWard: true },
        );
        profile.residenceWardCode = wCode;
        profile.residenceWardName = locRes.ward.name;
      } else {
        profile.residenceWardCode = null;
        profile.residenceWardName = null;
      }
    }

    if (body.residenceAddressDetail !== undefined) {
      profile.residenceAddressDetail = String(
        body.residenceAddressDetail || "",
      ).trim();
    }
    if (body.useGuardianPhone !== undefined) {
      profile.useGuardianPhone = Boolean(body.useGuardianPhone);
    }
    if (body.phone !== undefined) {
      const rawPhone = String(body.phone || "").trim();
      if (rawPhone) {
        profile.phone = assertValidVnPhone(rawPhone, "Số điện thoại học sinh");
        if (body.useGuardianPhone === undefined) {
          profile.useGuardianPhone = false;
        }
      } else {
        profile.phone = null;
      }
    }

    // Check discrepancies with original application
    const discrepancies = [];
    if (
      profile.fullName &&
      origApplicant.fullName &&
      profile.fullName !== origApplicant.fullName
    ) {
      discrepancies.push({
        field: "fullName",
        originalValue: origApplicant.fullName,
        verifiedValue: profile.fullName,
        reason: body.fullNameDiscrepancyReason || "Khác biệt họ tên khai báo",
      });
    }
    if (
      profile.dob &&
      origApplicant.dob &&
      profile.dob.toISOString() !== new Date(origApplicant.dob).toISOString()
    ) {
      discrepancies.push({
        field: "dob",
        originalValue: origApplicant.dob,
        verifiedValue: profile.dob,
        reason: body.dobDiscrepancyReason || "Khác biệt ngày sinh",
      });
    }
    if (
      profile.residenceProvinceCode &&
      origApplicant.residenceProvinceCode &&
      profile.residenceProvinceCode !== origApplicant.residenceProvinceCode
    ) {
      discrepancies.push({
        field: "residenceProvinceCode",
        originalValue: origApplicant.residenceProvinceCode,
        verifiedValue: profile.residenceProvinceCode,
        reason:
          body.locationDiscrepancyReason || "Nơi cư trú thực tế khác khai báo",
      });
    }
    profile.discrepancies = discrepancies;
    report.verifiedProfile = profile;

    if (report.verificationStatus === "NOT_STARTED") {
      report.verificationStatus = "IN_PROGRESS";
      report.startedAt = new Date();
    }

    // Automatically trigger priority score recalculation
    const campaign = await ScholarshipCampaign.findById(assignment.campaignId);
    report.priorityAssessment = this.calculatePriorityScore(report, campaign);

    await report.save();

    await audit({
      actorUserId: userId,
      actorType: "VERIFIER",
      action: "VERIFIED_PROFILE_UPDATED",
      targetType: "VerificationReport",
      targetId: report._id,
      afterState: { assignmentId, discrepanciesCount: discrepancies.length },
    });

    const resProfile = { ...profile.toObject() };
    delete resProfile.idNumberCipher;
    delete resProfile.idNumberBlindIndex;
    return {
      success: true,
      verifiedProfile: resProfile,
      priorityAssessment: report.priorityAssessment,
    };
  }

  /**
   * PATCH /api/verifier/assignments/:id/verified-guardian
   */
  async updateVerifiedGuardian(userId, assignmentId, body) {
    const { user, assignment, membership } = await this.assertAccess(
      userId,
      assignmentId,
      "WRITE",
    );
    const report = await this.getOrCreateReport(assignment, membership);

    this.assertReportEditable(report, "chỉnh sửa");

    const guardian = report.verifiedGuardian || {};
    if (body.fullName !== undefined) {
      const gName = String(body.fullName || "").trim();
      if (gName && gName.length < 2) {
        throw validationError("Họ tên người giám hộ phải có ít nhất 2 ký tự");
      }
      guardian.fullName = gName;
    }
    if (body.relationship !== undefined) {
      if (body.relationship === null || body.relationship === "") {
        guardian.relationship = null;
      } else {
        const rel = String(body.relationship).trim().toUpperCase();
        if (!VALID_GUARDIAN_RELATIONSHIPS.includes(rel)) {
          throw validationError("Quan hệ với học sinh không hợp lệ");
        }
        guardian.relationship = rel;
      }
    }
    if (body.phone !== undefined) {
      const gPhone = String(body.phone || "").trim();
      guardian.phone = gPhone ? assertValidVnPhone(gPhone, "Số điện thoại người giám hộ") : null;
    }
    if (body.idNumber !== undefined && body.idNumber !== null) {
      const plain = String(body.idNumber).trim();
      if (plain) {
        const validated = assertValidIdNumber("CCCD", plain);
        guardian.idNumberCipher = pii.encrypt(validated);
        guardian.idNumberMasked = pii.maskTail(validated);
      }
    }
    if (body.notes !== undefined) guardian.notes = String(body.notes || "").trim();

    report.verifiedGuardian = guardian;
    if (report.verificationStatus === "NOT_STARTED") {
      report.verificationStatus = "IN_PROGRESS";
      report.startedAt = new Date();
    }
    await report.save();

    await audit({
      actorUserId: userId,
      actorType: "VERIFIER",
      action: "VERIFIED_GUARDIAN_UPDATED",
      targetType: "VerificationReport",
      targetId: report._id,
      afterState: { assignmentId, relationship: guardian.relationship },
    });

    const resGuardian = { ...guardian.toObject() };
    delete resGuardian.idNumberCipher;
    return { success: true, verifiedGuardian: resGuardian };
  }

  /**
   * PATCH /api/verifier/assignments/:id/verified-school
   */
  async updateVerifiedSchool(userId, assignmentId, body) {
    const { user, assignment, membership } = await this.assertAccess(
      userId,
      assignmentId,
      "WRITE",
    );
    const report = await this.getOrCreateReport(assignment, membership);

    this.assertReportEditable(report, "chỉnh sửa");

    const application = await ScholarshipApplication.findById(
      assignment.applicationId,
    );
    const origSchool = application?.schoolInfo || {};

    const school = report.verifiedSchoolInfo || {};
    if (body.schoolName !== undefined) {
      const sName = String(body.schoolName || "").trim();
      if (sName && sName.length < 2) {
        throw validationError("Tên trường học phải có ít nhất 2 ký tự");
      }
      school.schoolName = sName;
    }
    if (body.schoolId !== undefined) school.schoolId = body.schoolId || null;
    if (body.gradeLevel !== undefined) {
      if (body.gradeLevel === null || body.gradeLevel === "") {
        school.gradeLevel = null;
      } else {
        const gLevel = String(body.gradeLevel).trim().toUpperCase();
        if (!GRADE_LEVELS.includes(gLevel)) {
          throw validationError("Cấp lớp không hợp lệ");
        }
        school.gradeLevel = gLevel;
      }
    }
    if (body.className !== undefined)
      school.className = String(body.className || "").trim();
    if (body.academicYear !== undefined) {
      const rawYear = String(body.academicYear || "").trim();
      school.academicYear = rawYear ? normalizeAndValidateAcademicYear(rawYear) : "";
    }
    if (body.studentCode !== undefined)
      school.studentCode = String(body.studentCode || "").trim();
    if (body.homeroomTeacher !== undefined)
      school.homeroomTeacher = String(body.homeroomTeacher || "").trim();
    if (body.academicPerformance !== undefined)
      school.academicPerformance = body.academicPerformance;
    if (body.conduct !== undefined) school.conduct = body.conduct;
    if (body.achievements !== undefined)
      school.achievements = String(body.achievements || "").trim();

    if (report.verificationStatus === "NOT_STARTED") {
      report.verificationStatus = "IN_PROGRESS";
      report.startedAt = new Date();
    }

    const discrepancies = [];
    if (
      school.schoolName &&
      origSchool.schoolName &&
      school.schoolName !== origSchool.schoolName
    ) {
      discrepancies.push({
        field: "schoolName",
        originalValue: origSchool.schoolName,
        verifiedValue: school.schoolName,
        reason:
          body.schoolDiscrepancyReason || "Trường học thực tế khác khai báo",
      });
    }
    if (
      school.gradeLevel &&
      origSchool.gradeLevel &&
      school.gradeLevel !== origSchool.gradeLevel
    ) {
      discrepancies.push({
        field: "gradeLevel",
        originalValue: origSchool.gradeLevel,
        verifiedValue: school.gradeLevel,
        reason: body.gradeDiscrepancyReason || "Khối lớp thực tế khác khai báo",
      });
    }
    school.discrepancies = discrepancies;
    report.verifiedSchoolInfo = school;

    // Recalculate priority score
    const campaign = await ScholarshipCampaign.findById(assignment.campaignId);
    report.priorityAssessment = this.calculatePriorityScore(report, campaign);

    await report.save();

    await audit({
      actorUserId: userId,
      actorType: "VERIFIER",
      action: "VERIFIED_SCHOOL_UPDATED",
      targetType: "VerificationReport",
      targetId: report._id,
      afterState: { assignmentId, schoolName: school.schoolName },
    });

    return {
      success: true,
      verifiedSchoolInfo: school,
      priorityAssessment: report.priorityAssessment,
    };
  }

  /**
   * PATCH /api/verifier/assignments/:id/hardship-assessment
   * Update family hardship categories and notes
   */
  async updateHardshipAssessment(userId, assignmentId, body) {
    const { user, assignment, membership } = await this.assertAccess(
      userId,
      assignmentId,
      "WRITE",
    );
    const report = await this.getOrCreateReport(assignment, membership);

    this.assertReportEditable(report, "chỉnh sửa");

    if (body.familyCircumstancesDetail !== undefined) {
      report.familyCircumstancesDetail = String(
        body.familyCircumstancesDetail,
      ).trim();
    }
    if (body.academicEffortDetail !== undefined) {
      report.academicEffortDetail = String(body.academicEffortDetail).trim();
    }
    if (body.supportNeedDetail !== undefined) {
      report.supportNeedDetail = String(body.supportNeedDetail).trim();
    }
    if (body.verifierNotes !== undefined) {
      report.verifierNotes = String(body.verifierNotes).trim();
    }

    if (Array.isArray(body.categories)) {
      // Validate mutual exclusions
      const verifiedKeys = body.categories
        .filter((c) => c.status === "VERIFIED")
        .map((c) => String(c.categoryKey).toUpperCase());

      if (
        verifiedKeys.includes("POOR_HOUSEHOLD") &&
        verifiedKeys.includes("NEAR_POOR_HOUSEHOLD")
      ) {
        throw validationError(
          "Không thể xác nhận đồng thời Hộ nghèo và Hộ cận nghèo (tiêu chí loại trừ lẫn nhau)",
        );
      }
      const verifiedOrphanCount = verifiedKeys.filter((k) =>
        ORPHAN_CATEGORY_KEYS.has(k),
      ).length;
      if (verifiedOrphanCount > 1) {
        throw validationError(
          "Không thể xác nhận đồng thời nhiều tiêu chí mồ côi trùng lặp",
        );
      }

      const existingMap = new Map();
      for (const item of report.verifiedHardshipCategories || []) {
        existingMap.set(String(item.categoryKey).toUpperCase(), item);
      }

      const verifiedPovertySet = new Set(
        verifiedKeys.filter(
          (k) => k === "POOR_HOUSEHOLD" || k === "NEAR_POOR_HOUSEHOLD",
        ),
      );
      const verifiedOrphanSet = new Set(
        verifiedKeys.filter((k) => ORPHAN_CATEGORY_KEYS.has(k)),
      );

      // Build map of VERIFIED evidence documents by matching category key so points trace back cleanly to verified proofs
      const verifiedEvidenceIdsByCategory = new Map();
      for (const ref of report.evidenceReferences || []) {
        if (ref.status === "VERIFIED" && ref.documentId) {
          const code = String(ref.checklistItemCode || "").toUpperCase();
          const mappedKeys = CHECKLIST_CODE_TO_HARDSHIP_KEYS[code] || [];
          for (const mk of mappedKeys) {
            if (!verifiedEvidenceIdsByCategory.has(mk)) {
              verifiedEvidenceIdsByCategory.set(mk, []);
            }
            verifiedEvidenceIdsByCategory.get(mk).push(ref.documentId);
          }
        }
      }

      const updated = [];
      for (const cat of body.categories) {
        const key = String(cat.categoryKey).toUpperCase();
        const existing = existingMap.get(key) || {};
        const nextStatus = cat.status || "NOT_ASSESSED";

        // If switching poverty tier to VERIFIED while old conflicting category isn't in payload, it will be cleared below
        let linkedEvidenceIds =
          cat.evidenceDocumentIds !== undefined
            ? cat.evidenceDocumentIds
            : nextStatus === "NOT_APPLICABLE" || nextStatus === "NOT_ASSESSED"
            ? []
            : existing.evidenceDocumentIds || [];
        if (
          nextStatus === "VERIFIED" &&
          (!Array.isArray(linkedEvidenceIds) || linkedEvidenceIds.length === 0)
        ) {
          const autoDocs = verifiedEvidenceIdsByCategory.get(key) || [];
          if (autoDocs.length > 0) {
            linkedEvidenceIds = autoDocs;
          }
        }
        updated.push({
          categoryKey: key,
          status: nextStatus,
          evidenceDocumentIds: Array.isArray(linkedEvidenceIds) ? linkedEvidenceIds : [],
          verifiedAt: nextStatus === "VERIFIED" ? existing.verifiedAt || new Date() : null,
          verifiedByMembershipId:
            nextStatus === "VERIFIED" ? existing.verifiedByMembershipId || membership?._id || null : null,
          notes: cat.notes ? String(cat.notes).trim() : null,
        });
        existingMap.delete(key);
      }

      // Preserve remaining categories not in payload, but strictly clear stale conflicting categories (POOR <-> NEAR_POOR, ORPHAN_*)
      const campaignForSync = await ScholarshipCampaign.findById(assignment.campaignId).lean();
      const allowedSyncSet = new Set(resolveHardshipKeysForCampaign(campaignForSync));
      for (const [remKey, remaining] of existingMap.entries()) {
        const isOrphanDup =
          allowedSyncSet.has("ORPHANED") && ORPHAN_CATEGORY_KEYS.has(remKey);
        if (isOrphanDup && remaining.status === "NOT_ASSESSED") {
          continue;
        }
        const conflictsPoverty =
          verifiedPovertySet.size > 0 &&
          (remKey === "POOR_HOUSEHOLD" || remKey === "NEAR_POOR_HOUSEHOLD") &&
          !verifiedPovertySet.has(remKey);
        const conflictsOrphan =
          verifiedOrphanSet.size > 0 &&
          ORPHAN_CATEGORY_KEYS.has(remKey) &&
          !verifiedOrphanSet.has(remKey);
        if ((conflictsPoverty || conflictsOrphan) && remaining.status === "VERIFIED") {
          updated.push({
            ...(typeof remaining.toObject === "function" ? remaining.toObject() : remaining),
            status: "NOT_APPLICABLE",
            evidenceDocumentIds: [],
            verifiedAt: null,
            verifiedByMembershipId: null,
          });
        } else {
          updated.push(remaining);
        }
      }

      report.verifiedHardshipCategories = updated;
    }

    if (report.verificationStatus === "NOT_STARTED") {
      report.verificationStatus = "IN_PROGRESS";
      report.startedAt = new Date();
    }

    // Recalculate priority score automatically
    const campaign = await ScholarshipCampaign.findById(assignment.campaignId);
    report.priorityAssessment = this.calculatePriorityScore(report, campaign);

    await report.save();

    await audit({
      actorUserId: userId,
      actorType: "VERIFIER",
      action: "HARDSHIP_ASSESSED",
      targetType: "VerificationReport",
      targetId: report._id,
      afterState: {
        assignmentId,
        proposedTotalScore: report.priorityAssessment.proposedTotalScore,
      },
    });

    return {
      success: true,
      verifiedHardshipCategories: report.verifiedHardshipCategories,
      priorityAssessment: report.priorityAssessment,
    };
  }

  /**
   * POST /api/verifier/assignments/:id/documents
   * Upload an evidence document. Status starts strictly at PENDING.
   */
  async uploadVerificationDocument(userId, assignmentId, file, body = {}) {
    const { user, assignment, membership } = await this.assertAccess(
      userId,
      assignmentId,
      "WRITE",
    );
    const report = await this.getOrCreateReport(assignment, membership);

    this.assertReportEditable(report, "tải lên thêm minh chứng");

    if (!file) throw validationError("Tệp minh chứng là bắt buộc");

    // Allowed mime types: PDF, JPG, JPEG, PNG
    const allowedMimes = [
      "application/pdf",
      "image/jpeg",
      "image/png",
      "image/jpg",
    ];
    if (!allowedMimes.includes(file.mimetype)) {
      throw validationError(
        "Định dạng tệp không được hỗ trợ. Chỉ chấp nhận PDF, JPG, PNG",
      );
    }

    const application = await ScholarshipApplication.findById(
      assignment.applicationId,
    );
    const purpose =
      body.documentType === "IDENTITY" ? "IDENTITY" : "SCHOLARSHIP_PROOF";
    const saved = await storage.savePrivateFile(
      application.studentId,
      purpose,
      file,
    );

    const doc = await VerificationDocument.create({
      userId: application.studentId,
      applicationId: application._id,
      checklistItemCode: body.checklistItemCode
        ? String(body.checklistItemCode).toUpperCase().trim()
        : null,
      title: body.title ? String(body.title).trim() : file.originalname,
      submissionSource: "ONLINE_UPLOAD",
      documentType: body.documentType || "SCHOLARSHIP_PROOF",
      files: [
        {
          side: "SINGLE",
          storageKey: saved.storageKey,
          mimeType: file.mimetype,
        },
      ],
      status: "PENDING", // STRICT: newly uploaded files are PENDING, not VERIFIED!
      uploadedAt: new Date(),
    });

    // Optional replace existing document on the same dossier
    if (body.replaceDocumentId && mongoose.isValidObjectId(body.replaceDocumentId)) {
      const oldDoc = await VerificationDocument.findOne({
        _id: body.replaceDocumentId,
        applicationId: application._id,
      });
      if (oldDoc) {
        oldDoc.status = "SUPERSEDED";
        oldDoc.supersededByDocumentId = doc._id;
        oldDoc.supersededAt = new Date();
        await oldDoc.save();

        report.evidenceReferences = (report.evidenceReferences || []).filter(
          (r) => String(r.documentId) !== String(oldDoc._id),
        );
        const verifiedOtherDocIds = new Set(
          (report.evidenceReferences || [])
            .filter((r) => r.status === "VERIFIED")
            .map((r) => String(r.documentId)),
        );
        for (const cat of report.verifiedHardshipCategories || []) {
          if (Array.isArray(cat.evidenceDocumentIds)) {
            const hadOldDoc = cat.evidenceDocumentIds.some(
              (eid) => String(eid) === String(oldDoc._id),
            );
            cat.evidenceDocumentIds = cat.evidenceDocumentIds.map((eid) =>
              String(eid) === String(oldDoc._id) ? doc._id : eid,
            );
            // Replacing an approved document with a new PENDING file must revoke prior VERIFIED score until re-verified!
            if (hadOldDoc && cat.status === "VERIFIED") {
              const hasOtherVerified = cat.evidenceDocumentIds.some((eid) =>
                verifiedOtherDocIds.has(String(eid)),
              );
              if (!hasOtherVerified) {
                cat.status = "PENDING_EVIDENCE";
                cat.verifiedAt = null;
                cat.verifiedByMembershipId = null;
              }
            }
          }
        }
      }
    }

    // Add to report evidence references
    report.evidenceReferences.push({
      documentId: doc._id,
      checklistItemCode: doc.checklistItemCode,
      title: doc.title,
      documentType: doc.documentType,
      status: "PENDING",
      verificationMethod: "DIRECT_EXAMINATION",
      notes: body.notes || null,
    });

    // Optionally associate uploaded file with a hardship criterion (strictly clearing mutual conflicts)
    if (body.hardshipCategoryKey) {
      const targetKey = String(body.hardshipCategoryKey).toUpperCase().trim();
      const targetCat = (report.verifiedHardshipCategories || []).find(
        (c) => String(c.categoryKey).toUpperCase() === targetKey,
      );
      if (targetCat) {
        if (!Array.isArray(targetCat.evidenceDocumentIds)) {
          targetCat.evidenceDocumentIds = [];
        }
        if (!targetCat.evidenceDocumentIds.some((id) => String(id) === String(doc._id))) {
          targetCat.evidenceDocumentIds.push(doc._id);
        }
        if (targetKey === "POOR_HOUSEHOLD" || targetKey === "NEAR_POOR_HOUSEHOLD") {
          const oppositeKey =
            targetKey === "POOR_HOUSEHOLD" ? "NEAR_POOR_HOUSEHOLD" : "POOR_HOUSEHOLD";
          const oppositeCat = (report.verifiedHardshipCategories || []).find(
            (c) => String(c.categoryKey).toUpperCase() === oppositeKey,
          );
          if (oppositeCat && Array.isArray(oppositeCat.evidenceDocumentIds)) {
            oppositeCat.evidenceDocumentIds = oppositeCat.evidenceDocumentIds.filter(
              (eid) => String(eid) !== String(doc._id),
            );
          }
        }
      }
    }

    // Recalculate priority score automatically (especially after document replacement)
    const campaign = await ScholarshipCampaign.findById(assignment.campaignId);
    report.priorityAssessment = this.calculatePriorityScore(report, campaign);

    await report.save();

    await audit({
      actorUserId: userId,
      actorType: "VERIFIER",
      action: "VERIFICATION_DOCUMENT_UPLOADED",
      targetType: "VerificationDocument",
      targetId: doc._id,
      afterState: {
        assignmentId,
        status: "PENDING",
        title: doc.title,
        proposedTotalScore: report.priorityAssessment?.proposedTotalScore,
      },
    });

    const signedDoc = storage.withSignedUrls([doc.toObject()])[0];
    return {
      success: true,
      document: signedDoc,
      priorityAssessment: report.priorityAssessment,
    };
  }

  /**
   * POST /api/verifier/documents/:id/verify
   * Verify or reject an evidence document
   */
  async verifyDocument(
    userId,
    assignmentId,
    documentId,
    { status, verificationMethod, rejectionReason, notes },
  ) {
    const { user, assignment, membership } = await this.assertAccess(
      userId,
      assignmentId,
      "WRITE",
    );
    const report = await this.getOrCreateReport(assignment, membership);

    this.assertReportEditable(report, "thay đổi kết quả minh chứng");

    if (!["VERIFIED", "REJECTED"].includes(status)) {
      throw validationError("Trạng thái chỉ có thể là VERIFIED hoặc REJECTED");
    }

    if (
      status === "REJECTED" &&
      (!rejectionReason || !rejectionReason.trim())
    ) {
      throw validationError(
        "Lý do từ chối minh chứng là bắt buộc khi đánh dấu REJECTED",
      );
    }

    const doc = await VerificationDocument.findById(documentId);
    if (!doc || doc.isDeleted)
      throw NOT_FOUND("Tài liệu minh chứng không tồn tại");

    doc.status = status === "VERIFIED" ? "APPROVED" : "REJECTED";
    doc.reviewedBy = userId;
    doc.reviewedAt = new Date();
    doc.reviewNote = notes || null;
    if (status === "REJECTED") {
      doc.rejectionReason = rejectionReason.trim();
    }
    await doc.save();

    // Update in report evidenceReferences
    let ref = report.evidenceReferences.find(
      (r) => String(r.documentId) === String(documentId),
    );
    if (!ref) {
      report.evidenceReferences.push({
        documentId: doc._id,
        checklistItemCode: doc.checklistItemCode,
        title: doc.title,
        documentType: doc.documentType,
        status: status,
        verifiedAt: new Date(),
        rejectionReason: status === "REJECTED" ? rejectionReason.trim() : null,
        verificationMethod: verificationMethod || "DIRECT_EXAMINATION",
        notes: notes || null,
      });
    } else {
      ref.status = status;
      ref.verifiedAt = new Date();
      ref.rejectionReason =
        status === "REJECTED" ? rejectionReason.trim() : null;
      if (verificationMethod) ref.verificationMethod = verificationMethod;
      if (notes) ref.notes = notes;
    }

    // Auto-update ONLY explicitly linked (or uniquely pre-selected) hardship categories — NEVER auto-infer POOR_HOUSEHOLD from POVERTY_CERTIFICATE!
    const docIdStr = String(doc._id);
    const verifiedDocIds = new Set(
      (report.evidenceReferences || [])
        .filter((r) => r.status === "VERIFIED")
        .map((r) => String(r.documentId)),
    );

    const linkedCats = (report.verifiedHardshipCategories || []).filter((c) =>
      (c.evidenceDocumentIds || []).some((eid) => String(eid) === docIdStr),
    );
    for (const cat of linkedCats) {
      if (status === "VERIFIED") {
        // Only auto-verify if category is NOT NOT_APPLICABLE / NOT_ASSESSED or was explicitly linked in PENDING_EVIDENCE/VERIFIED/REJECTED,
        // and no mutually conflicting category is already VERIFIED.
        const keyUpper = String(cat.categoryKey || "").toUpperCase();
        const conflictKey =
          keyUpper === "POOR_HOUSEHOLD"
            ? "NEAR_POOR_HOUSEHOLD"
            : keyUpper === "NEAR_POOR_HOUSEHOLD"
            ? "POOR_HOUSEHOLD"
            : null;
        const hasConflictVerified =
          (conflictKey &&
            report.verifiedHardshipCategories.some(
              (other) =>
                String(other.categoryKey || "").toUpperCase() === conflictKey &&
                other.status === "VERIFIED",
            )) ||
          (ORPHAN_CATEGORY_KEYS.has(keyUpper) &&
            report.verifiedHardshipCategories.some(
              (other) =>
                String(other.categoryKey || "").toUpperCase() !== keyUpper &&
                ORPHAN_CATEGORY_KEYS.has(String(other.categoryKey || "").toUpperCase()) &&
                other.status === "VERIFIED",
            ));
        if (!hasConflictVerified && cat.status !== "NOT_APPLICABLE") {
          cat.status = "VERIFIED";
          cat.verifiedAt = new Date();
          cat.verifiedByMembershipId = membership?._id || null;
        }
      } else {
        const hasOtherVerifiedEvidence = (cat.evidenceDocumentIds || []).some(
          (eid) => String(eid) !== docIdStr && verifiedDocIds.has(String(eid)),
        );
        if (!hasOtherVerifiedEvidence && (cat.status === "VERIFIED" || cat.status === "PENDING_EVIDENCE")) {
          cat.status = "REJECTED";
          cat.verifiedAt = null;
          cat.verifiedByMembershipId = null;
        }
      }
    }

    // If rejecting a POVERTY_CERTIFICATE leaves zero verified POVERTY_CERTIFICATE docs,
    // revoke any previously VERIFIED POOR_HOUSEHOLD / NEAR_POOR_HOUSEHOLD lacking other verified docs.
    if (doc.checklistItemCode === "POVERTY_CERTIFICATE") {
      const hasRemainingVerifiedPovertyDoc = (report.evidenceReferences || []).some(
        (r) => r.checklistItemCode === "POVERTY_CERTIFICATE" && r.status === "VERIFIED",
      );
      if (status === "VERIFIED" && linkedCats.length === 0) {
        // Attach cleanly ONLY if verifier ALREADY explicitly chose ONE of Hộ nghèo / Hộ cận nghèo
        const activePovertyCats = (report.verifiedHardshipCategories || []).filter(
          (c) =>
            (c.categoryKey === "POOR_HOUSEHOLD" || c.categoryKey === "NEAR_POOR_HOUSEHOLD") &&
            (c.status === "VERIFIED" || c.status === "PENDING_EVIDENCE"),
        );
        if (activePovertyCats.length === 1) {
          const chosenCat = activePovertyCats[0];
          chosenCat.status = "VERIFIED";
          chosenCat.verifiedAt = chosenCat.verifiedAt || new Date();
          chosenCat.verifiedByMembershipId = chosenCat.verifiedByMembershipId || membership?._id || null;
          if (!chosenCat.evidenceDocumentIds.some((id) => String(id) === docIdStr)) {
            chosenCat.evidenceDocumentIds.push(doc._id);
          }
        }
      } else if (status === "REJECTED" && !hasRemainingVerifiedPovertyDoc) {
        for (const cat of report.verifiedHardshipCategories || []) {
          if (
            (cat.categoryKey === "POOR_HOUSEHOLD" || cat.categoryKey === "NEAR_POOR_HOUSEHOLD") &&
            (cat.status === "VERIFIED" || cat.status === "PENDING_EVIDENCE")
          ) {
            const hasOtherVerified = (cat.evidenceDocumentIds || []).some(
              (eid) => String(eid) !== docIdStr && verifiedDocIds.has(String(eid)),
            );
            if (!hasOtherVerified) {
              cat.status = "REJECTED";
              cat.verifiedAt = null;
              cat.verifiedByMembershipId = null;
            }
          }
        }
      }
    }

    // Recalculate priority score
    const campaign = await ScholarshipCampaign.findById(assignment.campaignId);
    report.priorityAssessment = this.calculatePriorityScore(report, campaign);

    await report.save();

    await audit({
      actorUserId: userId,
      actorType: "VERIFIER",
      action:
        status === "VERIFIED"
          ? "VERIFICATION_DOCUMENT_VERIFIED"
          : "VERIFICATION_DOCUMENT_REJECTED",
      targetType: "VerificationDocument",
      targetId: doc._id,
      afterState: {
        assignmentId,
        status: doc.status,
        rejectionReason: doc.rejectionReason,
      },
    });

    return {
      success: true,
      document: doc,
      priorityAssessment: report.priorityAssessment,
    };
  }

  /**
   * POST /api/verifier/assignments/:id/supplement-requests
   * Verifier creates a supplement request for student
   */
  async createSupplementRequest(userId, assignmentId, body) {
    const { user, assignment, membership } = await this.assertAccess(
      userId,
      assignmentId,
      "WRITE",
    );
    const report = await this.getOrCreateReport(assignment, membership);

    this.assertReportEditable(report, "tạo yêu cầu bổ sung mới");

    if (!body.requestTitle || !body.requestTitle.trim()) {
      throw validationError("Tiêu đề yêu cầu bổ sung là bắt buộc");
    }
    if (!body.description || !body.description.trim()) {
      throw validationError("Mô tả nội dung cần bổ sung là bắt buộc");
    }

    const suppReq = await VerificationSupplementRequest.create({
      applicationId: assignment.applicationId,
      campaignId: assignment.campaignId,
      assignmentId: assignment._id,
      organizationId: assignment.organizationId,
      reportId: report._id,
      requestedByMembershipId:
        membership?._id || assignment.assignedMembershipId,
      requestTitle: body.requestTitle.trim(),
      requestType: body.requestType || "DOCUMENT",
      description: body.description.trim(),
      requestedChecklistItemCode: body.requestedChecklistItemCode
        ? String(body.requestedChecklistItemCode).toUpperCase().trim()
        : null,
      deadlineAt: body.deadlineAt ? new Date(body.deadlineAt) : null,
      status: "OPEN",
    });

    report.verificationStatus = "NEEDS_SUPPLEMENT";
    await report.save();

    // Update application status to NEED_MORE_INFORMATION
    await ScholarshipApplication.findByIdAndUpdate(assignment.applicationId, {
      status: "NEED_MORE_INFORMATION",
    });

    // Failsafe notification to Student
    try {
      const application = await ScholarshipApplication.findById(
        assignment.applicationId,
      );
      if (application) {
        await Notification.create({
          userId: application.studentId,
          type: "SCHOLARSHIP_SUPPLEMENT_REQUESTED",
          title: "Yêu cầu bổ sung hồ sơ học bổng",
          message:
            "Đơn vị xác minh đang cần bạn bổ sung thông tin để hoàn thiện hồ sơ học bổng.",
          data: {
            applicationId: application._id,
            supplementRequestId: suppReq._id,
            requestTitle: suppReq.requestTitle,
            deadlineAt: suppReq.deadlineAt,
          },
        });
      }
    } catch (e) {
      console.warn(
        "Failsafe notification error (student supplement):",
        e.message,
      );
    }

    await audit({
      actorUserId: userId,
      actorType: "VERIFIER",
      action: "SUPPLEMENT_REQUEST_CREATED",
      targetType: "VerificationSupplementRequest",
      targetId: suppReq._id,
      afterState: { assignmentId, requestTitle: suppReq.requestTitle },
    });

    return { success: true, supplementRequest: suppReq };
  }

  /**
   * POST /api/student/supplement-requests/:id/respond
   * Student responds to supplement request with notes and/or newly uploaded documents
   */
  async studentRespondSupplement(studentUserId, requestId, body) {
    const suppReq = await VerificationSupplementRequest.findById(requestId);
    if (!suppReq) throw NOT_FOUND("Yêu cầu bổ sung không tồn tại");

    if (suppReq.status !== "OPEN") {
      throw validationError("Yêu cầu bổ sung này đã được xử lý hoặc đã đóng");
    }

    const application = await ScholarshipApplication.findById(
      suppReq.applicationId,
    );
    if (
      !application ||
      String(application.studentId) !== String(studentUserId)
    ) {
      throw FORBIDDEN("Bạn không có quyền phản hồi yêu cầu bổ sung này");
    }

    suppReq.studentResponse = {
      responseNote: body.responseNote ? String(body.responseNote).trim() : null,
      submittedAt: new Date(),
      documentIds: Array.isArray(body.documentIds) ? body.documentIds : [],
    };
    suppReq.status = "SUBMITTED";
    await suppReq.save();

    // Check if any other OPEN supplement requests exist for this application
    const remainingOpen = await VerificationSupplementRequest.countDocuments({
      applicationId: application._id,
      status: "OPEN",
    });

    if (remainingOpen === 0) {
      await VerificationReport.findByIdAndUpdate(suppReq.reportId, {
        verificationStatus: "IN_PROGRESS",
      });
      await ScholarshipApplication.findByIdAndUpdate(application._id, {
        status: "SUBMITTED",
      });
    }

    // Failsafe notification to verifiers in organization
    try {
      const managers = await VerificationOrganizationMember.find({
        organizationId: suppReq.organizationId,
        memberRole: "MANAGER",
        status: "ACTIVE",
      }).select("userId");
      for (const mgr of managers) {
        await Notification.create({
          userId: mgr.userId,
          type: "SCHOLARSHIP_SUPPLEMENT_SUBMITTED",
          title: "Học sinh đã phản hồi yêu cầu bổ sung",
          message: `Học sinh đã nộp bổ sung thông tin cho yêu cầu: ${suppReq.requestTitle}`,
          data: {
            applicationId: application._id,
            supplementRequestId: suppReq._id,
          },
        });
      }
    } catch (e) {
      console.warn(
        "Failsafe notification error (supplement submitted):",
        e.message,
      );
    }

    await audit({
      actorUserId: studentUserId,
      actorType: "STUDENT",
      action: "SUPPLEMENT_RESPONSE_SUBMITTED",
      targetType: "VerificationSupplementRequest",
      targetId: suppReq._id,
      afterState: { status: "SUBMITTED" },
    });

    return { success: true, supplementRequest: suppReq };
  }

  /**
   * POST /api/verifier/assignments/:id/verification-sessions
   * Record a verification session / minute (paper check, school visit, local authority visit, home visit)
   */
  async createVerificationSession(userId, assignmentId, body) {
    const { user, assignment, membership } = await this.assertAccess(
      userId,
      assignmentId,
      "WRITE",
    );
    const report = await this.getOrCreateReport(assignment, membership);

    this.assertReportEditable(report, "tạo thêm biên bản");

    if (!body.method) throw validationError("Phương thức xác minh là bắt buộc");
    if (!body.findings || !body.findings.trim()) {
      throw validationError("Nội dung kết quả xác minh là bắt buộc");
    }

    const sessionCode = `SESS-${Date.now().toString().slice(-6)}`;
    const newSession = {
      sessionCode,
      sessionDate: body.sessionDate ? new Date(body.sessionDate) : new Date(),
      method: body.method,
      location: body.location ? String(body.location).trim() : null,
      participants: Array.isArray(body.participants) ? body.participants : [],
      findings: body.findings.trim(),
      discrepancies: body.discrepancies
        ? String(body.discrepancies).trim()
        : null,
      notes: body.notes ? String(body.notes).trim() : null,
      attachments: Array.isArray(body.attachments) ? body.attachments : [],
      createdByMembershipId: membership?._id || assignment.assignedMembershipId,
      createdAt: new Date(),
    };

    report.verificationSessions.push(newSession);
    await report.save();

    await audit({
      actorUserId: userId,
      actorType: "VERIFIER",
      action: "VERIFICATION_SESSION_CREATED",
      targetType: "VerificationReport",
      targetId: report._id,
      afterState: { assignmentId, sessionCode, method: body.method },
    });

    return {
      success: true,
      session:
        report.verificationSessions[report.verificationSessions.length - 1],
    };
  }

  /**
   * Pure Backend Priority Scoring Engine
   * Calculates score based ONLY on active campaign priorityCriteria, verified hardship categories,
   * and verified evidence. Strictly handles exclusiveGroup mutual exclusion.
   */
  calculatePriorityScore(report, campaign) {
    const criteria = (campaign?.priorityCriteria || []).filter(
      (c) => c && c.enabled !== false,
    );
    if (!criteria.length) {
      return {
        criteriaVersion: campaign?.priorityPolicyVersion || 0,
        scoreBreakdown: [],
        proposedTotalScore: 0,
        calculatedAt: new Date(),
        calculationStatus: "UP_TO_DATE",
      };
    }

    const verifiedProfile = report.verifiedProfile || {};
    const verifiedSchool = report.verifiedSchoolInfo || {};
    const verifiedHardships = report.verifiedHardshipCategories || [];
    const evidenceRefs = report.evidenceReferences || [];

    // Helper map of verified hardships: key -> verified item
    const verifiedHardshipMap = new Map();
    for (const h of verifiedHardships) {
      if (h.status === "VERIFIED") {
        verifiedHardshipMap.set(String(h.categoryKey).toUpperCase(), h);
      }
    }

    // Helper map of approved/verified documents
    const docStatusById = new Map();
    const verifiedDocCodes = new Set();
    const povertyDocsCount = evidenceRefs.filter(
      (doc) => String(doc.checklistItemCode || "").toUpperCase() === "POVERTY_CERTIFICATE",
    ).length;
    for (const doc of evidenceRefs) {
      if (doc.documentId) {
        docStatusById.set(String(doc.documentId), doc.status);
      }
      if (doc.status === "VERIFIED" && doc.checklistItemCode) {
        verifiedDocCodes.add(String(doc.checklistItemCode).toUpperCase());
      }
    }

    const candidateMatches = [];

    for (const criterion of criteria) {
      const expected = normalizePriorityValue(criterion.matchValue);
      let isMatched = false;
      let reason = null;
      const evidenceList = [];

      switch (criterion.sourceField) {
        case "HAS_POVERTY_CERTIFICATE": {
          // Legacy support only: never triggered from student self-declaration or inferred blindly
          const hasDoc = verifiedDocCodes.has("POVERTY_CERTIFICATE");
          if (expected === "true" && hasDoc) {
            isMatched = true;
            reason = "Đã xác minh giấy chứng nhận hộ nghèo / hộ cận nghèo hợp lệ";
            evidenceList.push("POVERTY_CERTIFICATE");
          }
          break;
        }
        case "HARDSHIP_CATEGORY": {
          const catKey = String(criterion.matchValue).toUpperCase();
          let verifiedItem = verifiedHardshipMap.get(catKey);
          if (!verifiedItem && catKey === "ORPHANED") {
            verifiedItem =
              verifiedHardshipMap.get("ORPHAN_BOTH") ||
              verifiedHardshipMap.get("ORPHAN_ONE");
          }
          if (verifiedItem) {
            const attachedIds = Array.isArray(verifiedItem.evidenceDocumentIds)
              ? verifiedItem.evidenceDocumentIds.map(String)
              : [];
            if (attachedIds.length > 0) {
              const verifiedAttachedIds = attachedIds.filter(
                (id) => docStatusById.get(id) === "VERIFIED",
              );
              if (verifiedAttachedIds.length === 0) {
                isMatched = false;
                reason = "Minh chứng đính kèm chưa được xác nhận hợp lệ";
                break;
              }
              evidenceList.push(...verifiedAttachedIds);
            } else if (
              (catKey === "POOR_HOUSEHOLD" || catKey === "NEAR_POOR_HOUSEHOLD") &&
              povertyDocsCount > 0 &&
              !verifiedDocCodes.has("POVERTY_CERTIFICATE")
            ) {
              isMatched = false;
              reason = "Giấy chứng nhận hộ nghèo / cận nghèo chưa được xác nhận hợp lệ";
              break;
            } else {
              for (const ref of evidenceRefs) {
                if (ref.status === "VERIFIED") {
                  const mapped =
                    CHECKLIST_CODE_TO_HARDSHIP_KEYS[String(ref.checklistItemCode || "").toUpperCase()] ||
                    [];
                  if (mapped.includes(catKey) && ref.documentId) {
                    evidenceList.push(String(ref.documentId));
                  }
                }
              }
            }

            isMatched = true;
            const readableLabel =
              HARDSHIP_CATEGORY_LABELS[catKey] || criterion.label || catKey;
            reason = `Đã thẩm định hoàn cảnh: ${readableLabel}`;
          }
          break;
        }
        case "IS_DISADVANTAGED": {
          // Only match from verified specially difficult hardship category, NEVER student self-declaration
          const verifiedDiff = verifiedHardshipMap.get("SPECIALLY_DIFFICULT");
          if (expected === "true" && verifiedDiff) {
            isMatched = true;
            reason = "Đã thẩm định: Hoàn cảnh đặc biệt khó khăn";
            if (verifiedDiff.evidenceDocumentIds?.length) {
              evidenceList.push(...verifiedDiff.evidenceDocumentIds.map(String));
            }
          }
          break;
        }
        case "GRADE_LEVEL": {
          if (normalizePriorityValue(verifiedSchool.gradeLevel) === expected) {
            isMatched = true;
            reason = `Khối lớp xác minh: ${formatGradeLevelVN(verifiedSchool.gradeLevel)}`;
          }
          break;
        }
        case "STUDENT_PROVINCE":
        case "SCHOOL_PROVINCE": {
          const provCode = normalizePriorityValue(
            verifiedProfile.residenceProvinceCode,
          );
          const provName = normalizePriorityValue(
            verifiedProfile.residenceProvinceName,
          );
          if (provCode === expected || provName === expected) {
            isMatched = true;
            reason = `Địa phương cư trú: ${verifiedProfile.residenceProvinceName || verifiedProfile.residenceProvinceCode}`;
          }
          break;
        }
        case "STUDENT_COMMUNE":
        case "SCHOOL_COMMUNE": {
          const wardCode = normalizePriorityValue(
            verifiedProfile.residenceWardCode,
          );
          const wardName = normalizePriorityValue(
            verifiedProfile.residenceWardName,
          );
          if (wardCode === expected || wardName === expected) {
            isMatched = true;
            reason = `Xã / Phường cư trú: ${verifiedProfile.residenceWardName || verifiedProfile.residenceWardCode}`;
          }
          break;
        }
        case "SCHOOL_NAME": {
          if (normalizePriorityValue(verifiedSchool.schoolName) === expected) {
            isMatched = true;
            reason = `Trường học: ${verifiedSchool.schoolName}`;
          }
          break;
        }
        default:
          break;
      }

      candidateMatches.push({
        criterion,
        isMatched,
        reason,
        evidenceList,
      });
    }

    // Handle exclusiveGroup mutual exclusion (including implicit orphan group):
    // If multiple criteria share the same exclusiveGroup, only the one with the highest configured points is awarded!
    const resolveExclusiveGroup = (c) => {
      if (c.exclusiveGroup) return normalizePriorityValue(c.exclusiveGroup);
      if (
        c.sourceField === "HARDSHIP_CATEGORY" &&
        ORPHAN_CATEGORY_KEYS.has(String(c.matchValue || "").toUpperCase())
      ) {
        return "__implicit_orphan_group__";
      }
      return null;
    };

    const exclusiveBest = new Map();
    for (const item of candidateMatches) {
      if (!item.isMatched) continue;
      const group = resolveExclusiveGroup(item.criterion);
      if (group) {
        const prev = exclusiveBest.get(group);
        if (
          !prev ||
          Number(item.criterion.points) > Number(prev.criterion.points)
        ) {
          exclusiveBest.set(group, item);
        }
      }
    }

    const scoreBreakdown = [];
    let totalScore = 0;

    for (const item of candidateMatches) {
      const points = Number(item.criterion.points || 0);
      const group = resolveExclusiveGroup(item.criterion);

      if (!item.isMatched) {
        scoreBreakdown.push({
          criterionCode: item.criterion.code,
          label: item.criterion.label,
          configuredPoints: points,
          awardedPoints: 0,
          verificationStatus: "UNVERIFIED",
          evidenceReferences: [],
          reason: item.reason || "Chưa xác minh hoặc không đáp ứng tiêu chí",
        });
      } else if (group && exclusiveBest.get(group) !== item) {
        // Excluded by another higher winner in the same exclusive group (humanized without exposing raw codes)
        const winnerLabel = exclusiveBest.get(group)?.criterion?.label;
        const groupKey = String(item.criterion.exclusiveGroup || group || "").trim();
        const groupLabel =
          EXCLUSIVE_GROUP_LABELS[groupKey] ||
          EXCLUSIVE_GROUP_LABELS[groupKey.toUpperCase()];
        scoreBreakdown.push({
          criterionCode: item.criterion.code,
          label: item.criterion.label,
          configuredPoints: points,
          awardedPoints: 0,
          verificationStatus: "EXCLUSIVE_EXCLUDED",
          evidenceReferences: item.evidenceList,
          reason: winnerLabel
            ? `Không cộng trùng do đã áp dụng tiêu chí "${winnerLabel}"`
            : groupLabel
              ? `Không cộng trùng trong nhóm ${groupLabel}`
              : "Không cộng trùng tiêu chí cùng nhóm ưu tiên",
        });
      } else {
        // Awarded
        totalScore += points;
        scoreBreakdown.push({
          criterionCode: item.criterion.code,
          label: item.criterion.label,
          configuredPoints: points,
          awardedPoints: points,
          verificationStatus: "VERIFIED",
          evidenceReferences: item.evidenceList,
          reason: item.reason || "Đạt tiêu chí ưu tiên",
        });
      }
    }

    return {
      criteriaVersion: Number(campaign?.priorityPolicyVersion || 0),
      scoreBreakdown,
      proposedTotalScore: totalScore,
      calculatedAt: new Date(),
      calculationStatus: "UP_TO_DATE",
    };
  }

  /**
   * GET /api/verifier/assignments/:id/priority-score
   */
  async getPriorityScore(userId, assignmentId) {
    const { user, assignment, membership } = await this.assertAccess(
      userId,
      assignmentId,
      "READ",
    );
    const report = await this.getOrCreateReport(assignment, membership);
    const campaign = await ScholarshipCampaign.findById(assignment.campaignId);

    const calculated = this.calculatePriorityScore(report, campaign);
    report.priorityAssessment = calculated;
    await report.save();

    return calculated;
  }

  /**
   * PATCH /api/verifier/assignments/:id/conclusion
   */
  async updateConclusion(
    userId,
    assignmentId,
    { proposedConclusion, conclusionReason },
  ) {
    const { user, assignment, membership } = await this.assertAccess(
      userId,
      assignmentId,
      "WRITE",
    );
    const report = await this.getOrCreateReport(assignment, membership);

    this.assertReportEditable(report, "thay đổi kết luận");

    if (
      !["ELIGIBLE", "INELIGIBLE", "UNABLE_TO_VERIFY"].includes(
        proposedConclusion,
      )
    ) {
      throw validationError(
        "Kết luận chỉ có thể là ELIGIBLE, INELIGIBLE hoặc UNABLE_TO_VERIFY",
      );
    }

    if (!conclusionReason || !conclusionReason.trim()) {
      throw validationError("Lý do và căn cứ cho đề xuất kết luận là bắt buộc");
    }

    const [application, campaign] = await Promise.all([
      ScholarshipApplication.findById(assignment.applicationId).lean(),
      ScholarshipCampaign.findById(assignment.campaignId),
    ]);

    if (proposedConclusion === "ELIGIBLE") {
      const fieldCheck = validateRequiredVerificationFields(report, application, campaign);
      if (fieldCheck.allMissingFields.length > 0) {
        throw Object.assign(
          validationError(
            `Không thể kết luận Đủ điều kiện khi còn thiếu thông tin bắt buộc: ${fieldCheck.allMissingFields.join(", ")}`,
          ),
          {
            details: {
              missingFields: fieldCheck.allMissingFields,
              missingProfileFields: fieldCheck.missingProfileFields,
              missingGuardianFields: fieldCheck.missingGuardianFields,
              missingSchoolFields: fieldCheck.missingSchoolFields,
            },
          },
        );
      }
    }

    // Ensure score matches current verified state before concluding
    if (campaign) {
      report.priorityAssessment = this.calculatePriorityScore(report, campaign);
    }
    report.proposedConclusion = proposedConclusion;
    report.conclusionReason = conclusionReason.trim();
    if (report.verificationStatus === "NOT_STARTED") {
      report.verificationStatus = "IN_PROGRESS";
      report.startedAt = new Date();
    }
    await report.save();

    await audit({
      actorUserId: userId,
      actorType: "VERIFIER",
      action: "VERIFICATION_CONCLUSION_PROPOSED",
      targetType: "VerificationReport",
      targetId: report._id,
      afterState: {
        assignmentId,
        proposedConclusion,
        conclusionReason: report.conclusionReason,
        proposedTotalScore: report.priorityAssessment?.proposedTotalScore,
      },
    });

    return {
      success: true,
      proposedConclusion: report.proposedConclusion,
      conclusionReason: report.conclusionReason,
      priorityAssessment: report.priorityAssessment,
    };
  }

  /**
   * GET /api/verifier/assignments/:id/completion-checklist
   * Check all completion criteria for submitting to manager
   */
  async getCompletionChecklist(userId, assignmentId) {
    const { user, assignment, membership } = await this.assertAccess(
      userId,
      assignmentId,
      "READ",
    );
    const report = await this.getOrCreateReport(assignment, membership);
    const [campaign, application] = await Promise.all([
      ScholarshipCampaign.findById(assignment.campaignId),
      ScholarshipApplication.findById(assignment.applicationId).lean(),
    ]);

    const checklistItems = [];
    const sessions = report.verificationSessions || [];
    const fieldCheck = validateRequiredVerificationFields(report, application, campaign);

    // 1. Profile & Residence verified (all required identity & address fields)
    checklistItems.push({
      key: "PROFILE_VERIFIED",
      label: "Thông tin định danh & cư trú",
      passed: fieldCheck.isProfileComplete,
      missingFields: fieldCheck.missingProfileFields,
      note: fieldCheck.isProfileComplete
        ? "Đã hoàn tất đầy đủ thông tin cá nhân và cư trú"
        : `Thiếu: ${fieldCheck.missingProfileFields.join(", ")}`,
    });

    // 2. Guardian verified (mandatory when minor under 18, no own phone, or policy applies)
    const guardianNote = !fieldCheck.isGuardianRequired
      ? "Không áp dụng (học sinh đủ 18 tuổi và có SĐT liên hệ riêng)"
      : fieldCheck.isGuardianComplete
      ? "Đã hoàn tất thông tin và SĐT người giám hộ"
      : `Thiếu: ${fieldCheck.missingGuardianFields.join(", ")}`;
    checklistItems.push({
      key: "GUARDIAN_VERIFIED",
      label: fieldCheck.isGuardianRequired
        ? "Thông tin người giám hộ (Bắt buộc)"
        : "Thông tin người giám hộ (nếu áp dụng)",
      passed: fieldCheck.isGuardianComplete,
      missingFields: fieldCheck.missingGuardianFields,
      note: guardianNote,
    });

    // 3. School & academic year verified
    checklistItems.push({
      key: "SCHOOL_VERIFIED",
      label: "Thông tin trường học, lớp & năm học",
      passed: fieldCheck.isSchoolComplete,
      missingFields: fieldCheck.missingSchoolFields,
      note: fieldCheck.isSchoolComplete
        ? "Đã hoàn tất thông tin trường, cấp lớp, tên lớp và năm học"
        : `Thiếu: ${fieldCheck.missingSchoolFields.join(", ")}`,
    });

    // 4. Verification session / minutes
    const hasSession = sessions.length > 0;
    checklistItems.push({
      key: "SESSION_MINUTES",
      label: "Lập biên bản xác minh",
      passed: hasSession,
      note: hasSession
        ? `Đã lập ${sessions.length} biên bản xác minh`
        : "Chưa lập biên bản xác minh nào",
    });

    // 5. Open supplement requests
    const openSupps = await VerificationSupplementRequest.countDocuments({
      assignmentId: assignment._id,
      status: "OPEN",
    });
    checklistItems.push({
      key: "SUPPLEMENTS_RESOLVED",
      label: "Không còn yêu cầu bổ sung mở",
      passed: openSupps === 0,
      note:
        openSupps === 0
          ? "Không có yêu cầu bổ sung đang chờ"
          : `Còn ${openSupps} yêu cầu bổ sung chưa hoàn tất`,
    });

    // 6. Mandatory documents (only required if ELIGIBLE)
    const mandatoryItems = (campaign?.documentChecklist || []).filter(
      (i) => i && i.mandatory,
    );
    const verifiedCodes = new Set(
      (report.evidenceReferences || [])
        .filter((r) => r.status === "VERIFIED")
        .map((r) => r.checklistItemCode),
    );
    const missingDocs = mandatoryItems.filter(
      (i) => !verifiedCodes.has(i.code),
    );
    const isDocsComplete = missingDocs.length === 0;

    checklistItems.push({
      key: "MANDATORY_DOCUMENTS",
      label: "Minh chứng bắt buộc hợp lệ",
      passed: isDocsComplete,
      note: isDocsComplete
        ? "Đầy đủ minh chứng bắt buộc"
        : `Thiếu ${missingDocs.length} minh chứng bắt buộc (${missingDocs.map((d) => d.label || d.title || d.code).join(", ")})`,
    });

    // 7. Conclusion proposed
    const hasConclusion = Boolean(
      report.proposedConclusion && report.conclusionReason,
    );
    checklistItems.push({
      key: "CONCLUSION_PROPOSED",
      label: "Đề xuất kết luận và lý do thẩm định",
      passed: hasConclusion,
      note: hasConclusion
        ? `Đã đề xuất: ${report.proposedConclusion}`
        : "Chưa chọn kết luận hoặc chưa ghi căn cứ",
    });

    let canSubmit = false;
    if (report.proposedConclusion === "ELIGIBLE") {
      canSubmit =
        fieldCheck.isProfileComplete &&
        fieldCheck.isGuardianComplete &&
        fieldCheck.isSchoolComplete &&
        hasSession &&
        openSupps === 0 &&
        isDocsComplete &&
        hasConclusion;
    } else if (
      report.proposedConclusion === "INELIGIBLE" ||
      report.proposedConclusion === "UNABLE_TO_VERIFY"
    ) {
      canSubmit = hasSession && openSupps === 0 && hasConclusion;
    }

    return {
      checklistItems,
      canSubmit,
      proposedConclusion: report.proposedConclusion,
      verificationStatus: report.verificationStatus,
      isGuardianRequired: fieldCheck.isGuardianRequired,
      missingFields: fieldCheck.allMissingFields,
      missingBySection: {
        profile: fieldCheck.missingProfileFields,
        guardian: fieldCheck.missingGuardianFields,
        school: fieldCheck.missingSchoolFields,
      },
    };
  }

  /**
   * POST /api/verifier/assignments/:id/submit-for-review
   * Staff submits dossier to Manager for review (READY_FOR_REVIEW).
   * FIX 06: When MANAGER directly verifies and passes { completeAndApprove: true },
   * immediately locks snapshot & approves with honest isSelfReviewed: true.
   */
  async submitForReview(userId, assignmentId, options = {}) {
    const { user, assignment, membership, isManager } = await this.assertAccess(
      userId,
      assignmentId,
      "WRITE",
    );

    const report = await this.getOrCreateReport(assignment, membership);

    // Allow 1-step handover if MANAGER already approved this report locally (not yet submitted to Admin)
    if (
      isManager &&
      options?.completeAndSubmitToAdmin === true &&
      report.verificationStatus === "MANAGER_APPROVED"
    ) {
      if (
        ["SUBMITTED_TO_ADMIN", "ADMIN_REVIEWING", "ADMIN_ACCEPTED", "LOCKED_IN_BATCH"].includes(
          report.handoverStatus,
        )
      ) {
        throw validationError("Hồ sơ này đã được bàn giao về Edunity trước đó");
      }
      const verificationBatchService = require("./verificationBatchService");
      const batchRes = await verificationBatchService.createAndSubmitSingleReportBatch(
        userId,
        report._id,
        { submissionNote: options.submissionNote },
      );
      return {
        success: true,
        reportId: String(report._id),
        verificationStatus: "MANAGER_APPROVED",
        handoverStatus: "SUBMITTED_TO_ADMIN",
        submittedForReviewAt: report.submittedForReviewAt,
        approvedAt: report.approvedAt,
        proposedConclusion: report.proposedConclusion,
        approvedConclusion: report.approvedConclusion,
        proposedTotalScore: report.priorityAssessment?.proposedTotalScore,
        approvedPriorityScore: report.approvedPriorityScore,
        isSelfReviewed: Boolean(report.isSelfReviewed),
        batchId: batchRes.batchId,
        batchCode: batchRes.batchCode,
        batchItemId: batchRes.batchItemId,
      };
    }

    if (report.verificationStatus === "READY_FOR_REVIEW") {
      // Allow MANAGER to finish approval (+ optional Admin handover) from READY_FOR_REVIEW cleanly
      if (isManager && (options?.completeAndApprove === true || options?.completeAndSubmitToAdmin === true)) {
        const verificationReviewService = require("./verificationReviewService");
        const approved = await verificationReviewService.approveReport(
          userId,
          report._id,
          {
            reviewNote:
              options.reviewNote ||
              "Người phụ trách đơn vị kiểm duyệt và chốt kết quả",
          },
        );
        if (options?.completeAndSubmitToAdmin === true) {
          const verificationBatchService = require("./verificationBatchService");
          const batchRes = await verificationBatchService.createAndSubmitSingleReportBatch(
            userId,
            report._id,
            { submissionNote: options.submissionNote },
          );
          return {
            success: true,
            reportId: String(report._id),
            verificationStatus: "MANAGER_APPROVED",
            handoverStatus: "SUBMITTED_TO_ADMIN",
            submittedForReviewAt: report.submittedForReviewAt,
            approvedAt: new Date(),
            proposedConclusion: report.proposedConclusion,
            approvedConclusion: approved.approvedConclusion,
            proposedTotalScore: report.priorityAssessment?.proposedTotalScore,
            approvedPriorityScore: approved.approvedPriorityScore,
            isSelfReviewed: approved.isSelfReviewed,
            batchId: batchRes.batchId,
            batchCode: batchRes.batchCode,
            batchItemId: batchRes.batchItemId,
          };
        }
        return {
          success: true,
          reportId: String(report._id),
          verificationStatus: "MANAGER_APPROVED",
          handoverStatus: report.handoverStatus || "NOT_SUBMITTED",
          submittedForReviewAt: report.submittedForReviewAt,
          approvedAt: new Date(),
          proposedConclusion: report.proposedConclusion,
          approvedConclusion: approved.approvedConclusion,
          proposedTotalScore: report.priorityAssessment?.proposedTotalScore,
          approvedPriorityScore: approved.approvedPriorityScore,
          isSelfReviewed: approved.isSelfReviewed,
        };
      }
      throw validationError("Hồ sơ này đã được gửi kiểm duyệt trước đó");
    }
    if (report.verificationStatus === "MANAGER_APPROVED") {
      throw validationError("Hồ sơ này đã được Trưởng nhóm phê duyệt kết quả");
    }

    const { canSubmit, checklistItems } = await this.getCompletionChecklist(
      userId,
      assignmentId,
    );
    if (!canSubmit) {
      const failedReasons = checklistItems
        .filter((i) => !i.passed)
        .map((i) => `${i.label}: ${i.note}`);
      throw validationError(
        `Hồ sơ chưa đủ điều kiện hoàn tất thẩm định — ${failedReasons.join("; ")}`,
      );
    }

    // Refresh priority score right before freezing the review snapshot
    const campaignForSubmit = await ScholarshipCampaign.findById(assignment.campaignId);
    if (campaignForSubmit) {
      report.priorityAssessment = this.calculatePriorityScore(report, campaignForSubmit);
    }

    // Freeze snapshot at review time
    const snapshot = {
      verifiedProfile: report.verifiedProfile,
      verifiedGuardian: report.verifiedGuardian,
      verifiedSchoolInfo: report.verifiedSchoolInfo,
      verifiedHardshipCategories: report.verifiedHardshipCategories,
      evidenceReferences: report.evidenceReferences,
      verificationSessions: report.verificationSessions,
      priorityAssessment: report.priorityAssessment,
      proposedConclusion: report.proposedConclusion,
      conclusionReason: report.conclusionReason,
      familyCircumstancesDetail: report.familyCircumstancesDetail,
      academicEffortDetail: report.academicEffortDetail,
      supportNeedDetail: report.supportNeedDetail,
      verifierNotes: report.verifierNotes,
      submittedAt: new Date(),
      submittedBy: userId,
    };

    const snapshotHash = computeSnapshotHash(snapshot);

    await VerificationReportRevision.findOneAndUpdate(
      { reportId: report._id, revisionNumber: report.revision || 1 },
      {
        applicationId: report.applicationId,
        assignmentId: report.assignmentId,
        campaignId: report.campaignId,
        organizationId: report.organizationId,
        createdByMembershipId:
          membership?._id || assignment.assignedMembershipId,
        submittedAt: new Date(),
        verifiedProfile: report.verifiedProfile,
        verifiedGuardian: report.verifiedGuardian,
        verifiedSchoolInfo: report.verifiedSchoolInfo,
        verifiedHardshipCategories: report.verifiedHardshipCategories,
        evidenceReferences: report.evidenceReferences,
        verificationSessions: report.verificationSessions,
        priorityAssessment: report.priorityAssessment,
        criteriaVersion: report.priorityAssessment?.criteriaVersion || 0,
        scoreBreakdown: report.priorityAssessment?.scoreBreakdown || [],
        totalScore: report.priorityAssessment?.proposedTotalScore || 0,
        proposedConclusion: report.proposedConclusion,
        conclusionReason: report.conclusionReason,
        familyCircumstancesDetail: report.familyCircumstancesDetail,
        academicEffortDetail: report.academicEffortDetail,
        supportNeedDetail: report.supportNeedDetail,
        verifierNotes: report.verifierNotes,
        completionChecklist: checklistItems,
        snapshotHash,
        status: "SUBMITTED",
        isCurrent: true,
      },
      { upsert: true, new: true },
    );

    report.reviewSnapshot = snapshot;
    report.verificationStatus = "READY_FOR_REVIEW";
    report.submittedForReviewAt = new Date();
    report.submittedByMembershipId =
      membership?._id || assignment.assignedMembershipId;
    await report.save();

    // Failsafe notification to organization Manager(s)
    try {
      const managers = await VerificationOrganizationMember.find({
        organizationId: assignment.organizationId,
        memberRole: "MANAGER",
        status: "ACTIVE",
      }).select("userId");

      for (const mgr of managers) {
        await Notification.create({
          userId: mgr.userId,
          type: "SCHOLARSHIP_DOSSIER_READY_FOR_REVIEW",
          title: "Hồ sơ xác minh chờ kiểm duyệt",
          message: `Cán bộ đã hoàn thành xác minh và gửi hồ sơ chờ kiểm duyệt. Đề xuất: ${report.proposedConclusion}`,
          data: {
            applicationId: assignment.applicationId,
            assignmentId: assignment._id,
            proposedConclusion: report.proposedConclusion,
          },
        });
      }
    } catch (e) {
      console.warn("Failsafe notification error (manager review):", e.message);
    }

    await audit({
      actorUserId: userId,
      actorType: "VERIFIER",
      action: "VERIFICATION_SUBMITTED_FOR_REVIEW",
      targetType: "VerificationReport",
      targetId: report._id,
      afterState: {
        assignmentId,
        verificationStatus: "READY_FOR_REVIEW",
        proposedConclusion: report.proposedConclusion,
        proposedTotalScore: report.priorityAssessment?.proposedTotalScore,
      },
    });

    if (isManager && (options?.completeAndApprove === true || options?.completeAndSubmitToAdmin === true)) {
      const verificationReviewService = require("./verificationReviewService");
      const approved = await verificationReviewService.approveReport(
        userId,
        report._id,
        {
          reviewNote:
            options.reviewNote ||
            "Người phụ trách đơn vị trực tiếp xác minh và chốt kết quả",
        },
      );
      if (options?.completeAndSubmitToAdmin === true) {
        const verificationBatchService = require("./verificationBatchService");
        const batchRes = await verificationBatchService.createAndSubmitSingleReportBatch(
          userId,
          report._id,
          { submissionNote: options.submissionNote },
        );
        return {
          success: true,
          reportId: String(report._id),
          verificationStatus: "MANAGER_APPROVED",
          handoverStatus: "SUBMITTED_TO_ADMIN",
          submittedForReviewAt: report.submittedForReviewAt,
          approvedAt: approved.approvedAt || new Date(),
          proposedConclusion: report.proposedConclusion,
          approvedConclusion: report.proposedConclusion,
          proposedTotalScore: report.priorityAssessment?.proposedTotalScore,
          approvedPriorityScore: approved.approvedPriorityScore,
          isSelfReviewed: true,
          snapshotHash: approved.snapshotHash,
          batchId: batchRes.batchId,
          batchCode: batchRes.batchCode,
          batchItemId: batchRes.batchItemId,
        };
      }
      return {
        success: true,
        reportId: String(report._id),
        verificationStatus: "MANAGER_APPROVED",
        handoverStatus: report.handoverStatus || "NOT_SUBMITTED",
        submittedForReviewAt: report.submittedForReviewAt,
        approvedAt: approved.approvedAt || new Date(),
        proposedConclusion: report.proposedConclusion,
        approvedConclusion: report.proposedConclusion,
        proposedTotalScore: report.priorityAssessment?.proposedTotalScore,
        approvedPriorityScore: approved.approvedPriorityScore,
        isSelfReviewed: true,
        snapshotHash: approved.snapshotHash,
      };
    }

    return {
      success: true,
      reportId: String(report._id),
      verificationStatus: report.verificationStatus,
      submittedForReviewAt: report.submittedForReviewAt,
      proposedConclusion: report.proposedConclusion,
      proposedTotalScore: report.priorityAssessment?.proposedTotalScore,
    };
  }

  /**
   * GET /api/admin/campaigns/:id/verification-progress
   * Admin monitoring dashboard: progress by organization
   */
  async getCampaignVerificationProgressAdmin(adminId, campaignId) {
    const admin = await User.findById(adminId);
    if (!admin || admin.role !== "ADMIN" || admin.status !== "ACTIVE") {
      throw FORBIDDEN("Chỉ Quản trị viên mới được xem tiến độ tổng thể");
    }

    const assignments = await VerificationAssignment.find({
      campaignId,
      isCurrent: true,
      isDeleted: false,
    }).lean();

    const assignmentIds = assignments.map((a) => a._id);
    const reports = await VerificationReport.find({
      assignmentId: { $in: assignmentIds },
      isCurrent: true,
    }).lean();

    const reportMap = new Map();
    for (const r of reports) {
      reportMap.set(String(r.assignmentId), r);
    }

    // Group by organization
    const orgStatsMap = new Map();
    for (const a of assignments) {
      const orgIdStr = String(a.organizationId);
      if (!orgStatsMap.has(orgIdStr)) {
        orgStatsMap.set(orgIdStr, {
          organizationId: a.organizationId,
          total: 0,
          notStarted: 0,
          inProgress: 0,
          needsSupplement: 0,
          readyForReview: 0,
          overdue: 0,
        });
      }
      const stat = orgStatsMap.get(orgIdStr);
      stat.total++;

      const rep = reportMap.get(String(a._id));
      const status = rep ? rep.verificationStatus : "NOT_STARTED";

      if (status === "READY_FOR_REVIEW") stat.readyForReview++;
      else if (status === "NEEDS_SUPPLEMENT") stat.needsSupplement++;
      else if (status === "IN_PROGRESS") stat.inProgress++;
      else stat.notStarted++;

      if (
        a.deadlineAt &&
        new Date(a.deadlineAt) < new Date() &&
        status !== "READY_FOR_REVIEW"
      ) {
        stat.overdue++;
      }
    }

    const orgIds = Array.from(orgStatsMap.keys());
    const orgs = await VerificationOrganization.find({
      _id: { $in: orgIds },
    }).lean();
    const orgInfoMap = new Map();
    for (const o of orgs) orgInfoMap.set(String(o._id), o);

    const progressByOrg = [];
    for (const [orgId, stat] of orgStatsMap.entries()) {
      const o = orgInfoMap.get(orgId);
      progressByOrg.push({
        ...stat,
        organizationName: o?.name || "Đơn vị không xác định",
        organizationCode: o?.code || null,
        completionRate:
          stat.total > 0
            ? Math.round((stat.readyForReview / stat.total) * 100)
            : 0,
      });
    }

    return {
      campaignId,
      totalAssignments: assignments.length,
      progressByOrg,
    };
  }

  /**
   * GET /api/verifier/organization/progress
   * Verifier dashboard metrics for MANAGER & STAFF
   */
  async getVerifierDashboardProgress(userId, campaignId = null) {
    const user = await User.findById(userId);
    if (!user || user.role !== "VERIFIER" || user.status !== "ACTIVE") {
      throw FORBIDDEN("Chỉ thành viên xác minh mới có quyền truy cập");
    }

    const member = await VerificationOrganizationMember.findOne({
      userId,
      status: "ACTIVE",
      isDeleted: { $ne: true },
    });
    if (!member)
      throw FORBIDDEN("Tài khoản chưa liên kết đơn vị xác minh đang hoạt động");

    const isManager = member.memberRole === "MANAGER";
    const filter = {
      organizationId: member.organizationId,
      isCurrent: true,
      isDeleted: false,
    };
    if (campaignId) filter.campaignId = campaignId;
    if (!isManager) filter.assignedMembershipId = member._id;

    const assignments = await VerificationAssignment.find(filter).lean();
    const assignmentIds = assignments.map((a) => a._id);
    const reports = await VerificationReport.find({
      assignmentId: { $in: assignmentIds },
      isCurrent: true,
    }).lean();

    const reportMap = new Map();
    for (const r of reports) reportMap.set(String(r.assignmentId), r);

    let notStarted = 0;
    let inProgress = 0;
    let needsSupplement = 0;
    let readyForReview = 0;
    let overdue = 0;
    let unassigned = 0;

    for (const a of assignments) {
      if (!a.assignedMembershipId) unassigned++;
      const rep = reportMap.get(String(a._id));
      const status = rep ? rep.verificationStatus : "NOT_STARTED";

      if (status === "READY_FOR_REVIEW") readyForReview++;
      else if (status === "NEEDS_SUPPLEMENT") needsSupplement++;
      else if (status === "IN_PROGRESS") inProgress++;
      else notStarted++;

      if (
        a.deadlineAt &&
        new Date(a.deadlineAt) < new Date() &&
        status !== "READY_FOR_REVIEW"
      ) {
        overdue++;
      }
    }

    return {
      isManager,
      total: assignments.length,
      notStarted,
      inProgress,
      needsSupplement,
      readyForReview,
      overdue,
      unassigned: isManager ? unassigned : 0,
      completionRate:
        assignments.length > 0
          ? Math.round((readyForReview / assignments.length) * 100)
          : 0,
    };
  }

  /**
   * Recalculate priority scores for editable / un-finalized reports on an active campaign
   * after controlled policy changes (never touches locked batches or awarded/closed campaigns).
   */
  async recalculateCampaignReports(campaignId) {
    const campaign = await ScholarshipCampaign.findById(campaignId).lean();
    if (!campaign) return { updatedCount: 0 };
    if (campaign.awardStatus && campaign.awardStatus !== "NOT_STARTED") {
      throw validationError(
        "Không thể tính lại điểm hàng loạt cho chiến dịch đã xét duyệt cấp phát hoặc đã giải ngân",
      );
    }

    const reports = await VerificationReport.find({
      campaignId: campaign._id,
      isCurrent: true,
      isDeleted: false,
      handoverStatus: { $in: ["NOT_SUBMITTED", "ADMIN_REVISION_REQUIRED", null] },
    });

    let updatedCount = 0;
    for (const report of reports) {
      const calculated = this.calculatePriorityScore(report, campaign);
      report.priorityAssessment = calculated;
      if (report.verificationStatus === "MANAGER_APPROVED") {
        report.approvedPriorityScore = calculated.proposedTotalScore;
        report.approvedCriteriaVersion = calculated.criteriaVersion;
      }
      await report.save();
      updatedCount += 1;
    }

    return { updatedCount, criteriaVersion: campaign.priorityPolicyVersion || 0 };
  }
}

const dossierVerificationService = new DossierVerificationService();
module.exports = dossierVerificationService;
