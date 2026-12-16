const crypto = require("node:crypto");
const mongoose = require("mongoose");
const {
  User,
  VerificationOrganization,
  VerificationOrganizationMember,
  VerificationAssignment,
  AuditLog,
  RefreshToken,
} = require("../models");
const { AppError, FORBIDDEN, NOT_FOUND } = require("../utils/errors");
const { validationError } = require("../utils/http");
const { hashPasswordAsync } = require("../utils/password");
const { audit } = require("./auditService");
const { STAFF_RETIRED_MESSAGE } = require("../middlewares/verifierOrgMiddleware");

const SINGLE_MANAGER_MESSAGE =
  "Mỗi nhà trường chỉ được có một tài khoản MANAGER đang hoạt động. Vui lòng sử dụng chức năng thay thế MANAGER nếu cần đổi người phụ trách.";

/**
 * Execute an organization-scoped mutation inside a MongoDB transaction while
 * taking a write lock on the parent VerificationOrganization document so
 * concurrent MANAGER creations/activations/replacements serialize atomically.
 */
const runInOrgTransaction = async (orgId, work) => {
  const session = await mongoose.startSession();
  try {
    let result;
    await session.withTransaction(async () => {
      const lockedOrg = await VerificationOrganization.findOneAndUpdate(
        { _id: orgId, isDeleted: { $ne: true } },
        { $inc: { __v: 1 } },
        { session, returnDocument: "after" },
      );
      if (!lockedOrg) throw NOT_FOUND("Tổ chức không tồn tại");
      result = await work(session, lockedOrg);
    });
    return result;
  } finally {
    await session.endSession();
  }
};

const INVITATION_EXPIRY_DAYS = 7;
const hashToken = (token) =>
  crypto.createHash("sha256").update(token).digest("hex");

/**
 * Shared helper calculating current assignment statistics per organization.
 * A dossier counts as completed (not active/in-progress) once Admin has accepted
 * its active VerificationReport (ADMIN_ACCEPTED), its assignment status is COMPLETED,
 * or the underlying ScholarshipApplication has reached a verified/final status.
 */
const computeOrgAssignmentStatsMap = async (orgIds) => {
  if (!Array.isArray(orgIds) || orgIds.length === 0) return {};

  const rows = await VerificationAssignment.aggregate([
    {
      $match: {
        organizationId: { $in: orgIds },
        isCurrent: true,
        isDeleted: { $ne: true },
        status: { $nin: ["REVOKED", "TRANSFERRED", "TRANSFERRED_OUT"] },
      },
    },
    {
      $lookup: {
        from: "verificationreports",
        let: { appId: "$applicationId" },
        pipeline: [
          {
            $match: {
              $expr: {
                $and: [
                  { $eq: ["$applicationId", "$$appId"] },
                  { $eq: ["$isCurrent", true] },
                  { $ne: ["$isDeleted", true] },
                ],
              },
            },
          },
          { $project: { handoverStatus: 1 } },
        ],
        as: "currentReports",
      },
    },
    {
      $lookup: {
        from: "scholarshipapplications",
        localField: "applicationId",
        foreignField: "_id",
        pipeline: [{ $project: { status: 1 } }],
        as: "applications",
      },
    },
    {
      $addFields: {
        repHandover: { $arrayElemAt: ["$currentReports.handoverStatus", 0] },
        appStatus: { $arrayElemAt: ["$applications.status", 0] },
      },
    },
    {
      $project: {
        organizationId: 1,
        isCompleted: {
          $or: [
            { $eq: ["$status", "COMPLETED"] },
            { $eq: ["$repHandover", "ADMIN_ACCEPTED"] },
            {
              $in: [
                "$appStatus",
                [
                  "DOSSIER_VERIFIED",
                  "APPROVED",
                  "AWARDED",
                  "IN_USE",
                  "REJECTED",
                  "WITHDRAWN",
                ],
              ],
            },
          ],
        },
      },
    },
    {
      $group: {
        _id: { organizationId: "$organizationId", isCompleted: "$isCompleted" },
        count: { $sum: 1 },
      },
    },
  ]);

  const map = {};
  rows.forEach((row) => {
    const orgId = row._id.organizationId.toString();
    if (!map[orgId]) {
      map[orgId] = {
        totalAssigned: 0,
        activeAssigned: 0,
        completedAssigned: 0,
      };
    }
    map[orgId].totalAssigned += row.count;
    if (row._id.isCompleted) {
      map[orgId].completedAssigned += row.count;
    } else {
      map[orgId].activeAssigned += row.count;
    }
  });

  return map;
};

// Atomic Sequence model for concurrency-safe unique code generation
const orgSequenceSchema = new mongoose.Schema(
  {
    _id: { type: String, required: true },
    seq: { type: Number, default: 0 },
  },
  { collection: "verification_org_sequences" },
);
const OrgSequence =
  mongoose.models.VerificationOrgSequence ||
  mongoose.model("VerificationOrgSequence", orgSequenceSchema);

/**
 * Auto-generate Organization Code: VO-YYYYMM-XXX
 * Uses atomic sequence counter to guarantee collision-free generation under concurrency.
 */
const generateOrgCode = async () => {
  const now = new Date();
  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, "0");
  const prefix = `VO-${year}${month}-`;

  const existingCount = await VerificationOrganization.countDocuments({
    code: new RegExp(`^${prefix}`),
  });

  const record = await OrgSequence.findOneAndUpdate(
    { _id: prefix },
    { $inc: { seq: 1 } },
    { upsert: true, returnDocument: "after" },
  );

  let seqNum = record.seq;
  if (seqNum <= existingCount) {
    const updated = await OrgSequence.findOneAndUpdate(
      { _id: prefix },
      { $set: { seq: existingCount + 1 } },
      { returnDocument: "after" },
    );
    seqNum = updated.seq;
  }

  let candidate = `${prefix}${String(seqNum).padStart(3, "0")}`;
  while (await VerificationOrganization.exists({ code: candidate })) {
    const bumped = await OrgSequence.findOneAndUpdate(
      { _id: prefix },
      { $inc: { seq: 1 } },
      { returnDocument: "after" },
    );
    candidate = `${prefix}${String(bumped.seq).padStart(3, "0")}`;
  }
  return candidate;
};

/**
 * 1. List organizations (Admin)
 */
const listOrganizations = async ({
  search,
  status,
  type,
  provinceCode,
  page = 1,
  limit = 10,
}) => {
  const query = { isDeleted: { $ne: true } };

  if (status) {
    const statuses = String(status)
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);
    query.status = statuses.length > 1 ? { $in: statuses } : statuses[0];
  }
  if (type) {
    query.type = type;
  }
  const andConditions = [];
  if (provinceCode) {
    andConditions.push({
      $or: [{ provinceCode }, { "scopes.provinceCode": provinceCode }],
    });
  }
  if (search) {
    const s = search.trim().replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const regex = new RegExp(s, "i");
    andConditions.push({
      $or: [
        { name: regex },
        { shortName: regex },
        { code: regex },
        { email: regex },
        { "representative.fullName": regex },
      ],
    });
  }
  if (andConditions.length > 0) {
    query.$and = andConditions;
  }

  const pageNum = Math.max(1, parseInt(page, 10) || 1);
  const limitNum = Math.max(1, Math.min(100, parseInt(limit, 10) || 10));
  const skip = (pageNum - 1) * limitNum;

  const [items, total, statusCounts] = await Promise.all([
    VerificationOrganization.find(query)
      .sort({ createdAt: -1 })
      .skip(skip)
      .limit(limitNum)
      .lean(),
    VerificationOrganization.countDocuments(query),
    VerificationOrganization.aggregate([
      { $match: { isDeleted: { $ne: true } } },
      { $group: { _id: "$status", count: { $sum: 1 } } },
    ]),
  ]);

  // Aggregate member counts and assignment counts for returned organizations
  const orgIds = items.map((o) => o._id);
  const [memberCounts, assignmentStatsMap] = await Promise.all([
    VerificationOrganizationMember.aggregate([
      {
        $match: {
          organizationId: { $in: orgIds },
          isDeleted: { $ne: true },
        },
      },
      {
        $group: {
          _id: {
            organizationId: "$organizationId",
            status: "$status",
            role: "$memberRole",
          },
          count: { $sum: 1 },
        },
      },
    ]),
    computeOrgAssignmentStatsMap(orgIds),
  ]);

  const statsMap = {};
  memberCounts.forEach((m) => {
    const orgId = m._id.organizationId.toString();
    if (!statsMap[orgId]) {
      statsMap[orgId] = { activeMembers: 0, managers: 0, staff: 0, invited: 0 };
    }
    if (m._id.status === "ACTIVE") {
      statsMap[orgId].activeMembers += m.count;
      if (m._id.role === "MANAGER") statsMap[orgId].managers += m.count;
      if (m._id.role === "STAFF") statsMap[orgId].staff += m.count;
    } else if (m._id.status === "INVITED") {
      statsMap[orgId].invited += m.count;
    }
  });

  const enrichedItems = items.map((org) => {
    const stats = statsMap[org._id.toString()] || {
      activeMembers: 0,
      managers: 0,
      staff: 0,
      invited: 0,
    };
    const assignmentStats = assignmentStatsMap[org._id.toString()] || {
      totalAssigned: 0,
      activeAssigned: 0,
      completedAssigned: 0,
    };
    return {
      ...org,
      memberStats: stats,
      assignmentStats,
    };
  });

  const countsObj = {
    TOTAL: 0,
    DRAFT: 0,
    PENDING_VERIFICATION: 0,
    ACTIVE: 0,
    SUSPENDED: 0,
    INACTIVE: 0,
  };
  statusCounts.forEach((sc) => {
    if (sc._id && countsObj[sc._id] !== undefined) {
      countsObj[sc._id] = sc.count;
      countsObj.TOTAL += sc.count;
    }
  });

  return {
    items: enrichedItems,
    pagination: {
      page: pageNum,
      limit: limitNum,
      total,
      totalPages: Math.ceil(total / limitNum),
    },
    statusCounts: countsObj,
  };
};

/**
 * 2. Get single organization
 */
const getOrganization = async (orgId) => {
  const query = mongoose.isValidObjectId(orgId)
    ? { _id: orgId, isDeleted: { $ne: true } }
    : { code: orgId.toUpperCase(), isDeleted: { $ne: true } };

  const org = await VerificationOrganization.findOne(query)
    .populate("createdBy", "email role")
    .populate("activatedBy", "email role")
    .populate("suspendedBy", "email role")
    .lean();

  if (!org) {
    throw NOT_FOUND("Tổ chức xác minh không tồn tại");
  }

  // Fetch member stats and accurate assignment stats
  const [
    activeMembers,
    activeManagers,
    activeStaff,
    invitedCount,
    assignmentStatsMap,
  ] = await Promise.all([
    VerificationOrganizationMember.countDocuments({
      organizationId: org._id,
      status: "ACTIVE",
      isDeleted: { $ne: true },
    }),
    VerificationOrganizationMember.countDocuments({
      organizationId: org._id,
      memberRole: "MANAGER",
      status: "ACTIVE",
      isDeleted: { $ne: true },
    }),
    VerificationOrganizationMember.countDocuments({
      organizationId: org._id,
      memberRole: "STAFF",
      status: "ACTIVE",
      isDeleted: { $ne: true },
    }),
    VerificationOrganizationMember.countDocuments({
      organizationId: org._id,
      status: "INVITED",
      isDeleted: { $ne: true },
    }),
    computeOrgAssignmentStatsMap([org._id]),
  ]);

  const assignmentStats = assignmentStatsMap[org._id.toString()] || {
    totalAssigned: 0,
    activeAssigned: 0,
    completedAssigned: 0,
  };

  return {
    ...org,
    memberStats: {
      activeMembers,
      managers: activeManagers,
      staff: activeStaff,
      invited: invitedCount,
    },
    assignmentStats,
  };
};

/**
 * 3. Create organization (Admin)
 */
const createOrganization = async (adminId, payload) => {
  const {
    code,
    name,
    shortName,
    type,
    taxIdOrRegistrationNumber,
    description,
    email,
    phone,
    address,
    provinceCode,
    provinceName,
    wardCode,
    wardName,
    website,
    representative,
    scopes,
    documents,
    firstManager,
    adminConfirmedApproval,
  } = payload || {};

  if (!name || !name.trim()) throw validationError("Tên tổ chức là bắt buộc");
  if (!type) throw validationError("Loại hình tổ chức là bắt buộc");

  let finalCode =
    (code && code.trim().toUpperCase()) || (await generateOrgCode());

  // Check code uniqueness
  const existingCode = await VerificationOrganization.findOne({
    code: finalCode,
  });
  if (existingCode) {
    throw validationError(`Mã tổ chức "${finalCode}" đã tồn tại`);
  }

  const validScopes = Array.isArray(scopes)
    ? scopes.map((s) => ({
        scopeType: s.scopeType,
        coverage:
          s.scopeType === "RESIDENCE" && s.coverage === "ENTIRE_PROVINCE"
            ? "ENTIRE_PROVINCE"
            : "SELECTED_WARDS",
        isManualAssignmentOnly:
          s.scopeType === "MANUAL_ONLY" || Boolean(s.isManualAssignmentOnly),
        provinceCode: s.provinceCode || null,
        provinceName: s.provinceName || null,
        wardCodes: Array.isArray(s.wardCodes) ? s.wardCodes : [],
        wardNames: Array.isArray(s.wardNames) ? s.wardNames : [],
        schoolIds: Array.isArray(s.schoolIds) ? s.schoolIds : [],
        schoolNames: Array.isArray(s.schoolNames) ? s.schoolNames : [],
        notes: s.notes || null,
        status: s.status || "ACTIVE",
        effectiveFrom: s.effectiveFrom || new Date(),
        createdBy: adminId,
      }))
    : [];

  const validDocs = Array.isArray(documents)
    ? documents.map((d) => ({
        documentType: d.documentType,
        title: d.title,
        storageKey: d.storageKey,
        originalFileName: d.originalFileName || null,
        mimeType: d.mimeType || null,
        fileSizeBytes: d.fileSizeBytes || 0,
        verificationStatus: d.verificationStatus || "PENDING",
        notes: d.notes || null,
        uploadedBy: adminId,
      }))
    : [];

  const rep = representative || {};

  const organization = await VerificationOrganization.create({
    code: finalCode,
    name: name.trim(),
    shortName: shortName?.trim() || null,
    type,
    taxIdOrRegistrationNumber: taxIdOrRegistrationNumber?.trim() || null,
    description: description?.trim() || null,
    email: email?.trim().toLowerCase() || null,
    phone: phone?.trim() || null,
    address: address?.trim() || null,
    provinceCode: provinceCode || null,
    provinceName: provinceName || null,
    wardCode: wardCode || null,
    wardName: wardName || null,
    website: website?.trim() || null,
    representative: {
      fullName: rep.fullName ? rep.fullName.trim() : "",
      position: rep.position ? rep.position.trim() : "",
      email: rep.email?.trim().toLowerCase() || null,
      phone: rep.phone?.trim() || null,
      idCardNumber: rep.idCardNumber?.trim() || null,
    },
    scopes: validScopes,
    documents: validDocs,
    status: "DRAFT",
    createdBy: adminId,
  });

  await audit({
    actorAdminId: adminId,
    actorType: "ADMIN",
    action: "VERIFICATION_ORG_CREATED",
    targetType: "VerificationOrganization",
    targetId: organization._id,
    afterState: {
      code: organization.code,
      name: organization.name,
      status: organization.status,
    },
  });

  // Optionally create/invite first manager if provided
  let createdManager = null;
  if (firstManager && firstManager.email) {
    try {
      createdManager = await inviteMember(adminId, organization._id, {
        email: firstManager.email,
        fullName: firstManager.fullName,
        phone: firstManager.phone,
        position: firstManager.position || "Người phụ trách xác minh",
        memberRole: "MANAGER",
        temporaryPassword: firstManager.temporaryPassword,
      });
    } catch (err) {
      if (firstManager.temporaryPassword) {
        // Direct provisioning mode: clean up draft org and surface exact error to Admin
        await VerificationOrganization.deleteOne({ _id: organization._id });
        throw err;
      }
      // Legacy invite mode: return organization even if manager invite fails
      createdManager = { error: err.message };
    }
  }

  // FIX 06: Single-step Admin confirmation & activation (only when Admin explicitly checks consent)
  if (adminConfirmedApproval === true) {
    const now = new Date();
    organization.qualificationVerified = true;
    organization.qualificationBasis = "ADMIN_CONFIRMED_APPROVAL";
    organization.qualificationNotes =
      "Admin đã kiểm tra thông tin và chấp thuận đơn vị tham gia xác minh hồ sơ học bổng";
    organization.qualificationVerifiedAt = now;
    organization.qualificationVerifiedBy = adminId;
    organization.verifiedAt = now;
    organization.verifiedBy = adminId;
    organization.updatedBy = adminId;

    await audit({
      actorAdminId: adminId,
      actorType: "ADMIN",
      action: "VERIFICATION_ORG_QUALIFICATION_VERIFIED",
      targetType: "VerificationOrganization",
      targetId: organization._id,
      afterState: {
        qualificationVerified: true,
        qualificationBasis: organization.qualificationBasis,
      },
    });

    const hasActiveScope = (organization.scopes || []).some(
      (s) => s.status === "ACTIVE",
    );
    const hasActiveManager =
      createdManager?.member?.status === "ACTIVE" &&
      createdManager?.member?.memberRole === "MANAGER";

    if (hasActiveScope && hasActiveManager) {
      organization.status = "ACTIVE";
      organization.activatedAt = now;
      organization.activatedBy = adminId;

      await audit({
        actorAdminId: adminId,
        actorType: "ADMIN",
        action: "VERIFICATION_ORG_ACTIVATED",
        targetType: "VerificationOrganization",
        targetId: organization._id,
        afterState: { status: "ACTIVE", activatedAt: now },
      });
    } else {
      organization.status = "PENDING_VERIFICATION";
    }

    await organization.save();
  }

  return {
    organization,
    firstManager: createdManager,
  };
};

/**
 * 4. Update organization (Admin)
 */
const updateOrganization = async (adminId, orgId, payload) => {
  const org = await VerificationOrganization.findById(orgId);
  if (!org || org.isDeleted) {
    throw NOT_FOUND("Tổ chức xác minh không tồn tại");
  }

  const beforeState = org.toObject();

  const allowedFields = [
    "name",
    "shortName",
    "type",
    "taxIdOrRegistrationNumber",
    "description",
    "email",
    "phone",
    "address",
    "provinceCode",
    "provinceName",
    "wardCode",
    "wardName",
    "website",
  ];

  allowedFields.forEach((field) => {
    if (payload[field] !== undefined) {
      org[field] = payload[field];
    }
  });

  if (payload.representative) {
    if (payload.representative.fullName) {
      org.representative.fullName = payload.representative.fullName.trim();
    }
    if (payload.representative.position) {
      org.representative.position = payload.representative.position.trim();
    }
    if (payload.representative.email !== undefined) {
      org.representative.email =
        payload.representative.email?.trim().toLowerCase() || null;
    }
    if (payload.representative.phone !== undefined) {
      org.representative.phone = payload.representative.phone?.trim() || null;
    }
    if (payload.representative.idCardNumber !== undefined) {
      org.representative.idCardNumber =
        payload.representative.idCardNumber?.trim() || null;
    }
  }

  org.updatedBy = adminId;
  await org.save();

  await audit({
    actorAdminId: adminId,
    actorType: "ADMIN",
    action: "VERIFICATION_ORG_UPDATED",
    targetType: "VerificationOrganization",
    targetId: org._id,
    beforeState: { name: beforeState.name, type: beforeState.type },
    afterState: { name: org.name, type: org.type },
  });

  return getOrganization(org._id);
};

/**
 * 5. Lifecycle Transitions:
 *    DRAFT -> PENDING_VERIFICATION -> ACTIVE -> SUSPENDED -> INACTIVE
 */

// Submit organization for verification (DRAFT -> PENDING_VERIFICATION)
const submitForVerification = async (actorId, orgId, notes) => {
  const org = await VerificationOrganization.findById(orgId);
  if (!org || org.isDeleted) throw NOT_FOUND("Tổ chức không tồn tại");

  if (org.status !== "DRAFT") {
    throw validationError(
      `Chỉ tổ chức ở trạng thái DRAFT mới có thể gửi xác minh. Trạng thái hiện tại: ${org.status}`,
    );
  }

  if (
    !org.representative ||
    !org.representative.fullName ||
    !org.representative.position
  ) {
    throw validationError(
      "Tổ chức cần hoàn thiện thông tin người đại diện (họ tên, chức vụ) trước khi gửi xác minh",
    );
  }

  org.status = "PENDING_VERIFICATION";
  org.verificationNotes = notes || null;
  org.updatedBy = actorId;
  await org.save();

  await audit({
    actorAdminId: actorId,
    actorType: "ADMIN",
    action: "VERIFICATION_ORG_SUBMITTED_FOR_VERIFICATION",
    targetType: "VerificationOrganization",
    targetId: org._id,
    afterState: { status: org.status },
  });

  return getOrganization(org._id);
};

// Admin verifies organization legal standing and cooperation agreement
const verifyQualification = async (adminId, orgId, payload = {}) => {
  const { qualificationBasis, notes } = payload;
  if (!qualificationBasis || !qualificationBasis.trim()) {
    throw validationError(
      "Căn cứ xác nhận tư cách pháp lý và thỏa thuận hợp tác là bắt buộc",
    );
  }

  const org = await VerificationOrganization.findById(orgId);
  if (!org || org.isDeleted) throw NOT_FOUND("Tổ chức không tồn tại");

  if (
    !org.representative ||
    !org.representative.fullName ||
    !org.representative.position
  ) {
    throw validationError(
      "Tổ chức cần hoàn thiện thông tin người đại diện trước khi xác nhận tư cách",
    );
  }

  org.qualificationVerified = true;
  org.qualificationVerifiedBy = adminId;
  org.qualificationVerifiedAt = new Date();
  org.qualificationBasis = qualificationBasis.trim();
  org.qualificationNotes = notes?.trim() || null;

  if (org.status === "DRAFT") {
    org.status = "PENDING_VERIFICATION";
  }
  org.updatedBy = adminId;
  await org.save();

  await audit({
    actorAdminId: adminId,
    actorType: "ADMIN",
    action: "VERIFICATION_ORG_QUALIFICATION_VERIFIED",
    targetType: "VerificationOrganization",
    targetId: org._id,
    afterState: {
      status: org.status,
      qualificationVerified: true,
      qualificationBasis: org.qualificationBasis,
    },
  });

  return getOrganization(org._id);
};

// Activate organization (PENDING_VERIFICATION -> ACTIVE)
const activateOrganization = async (adminId, orgId) => {
  const org = await VerificationOrganization.findById(orgId);
  if (!org || org.isDeleted) throw NOT_FOUND("Tổ chức không tồn tại");

  if (org.status === "ACTIVE") {
    throw validationError("Tổ chức đã ở trạng thái ACTIVE");
  }
  if (org.status === "INACTIVE") {
    throw validationError(
      "Tổ chức đã ngưng hoạt động (INACTIVE), không thể kích hoạt lại",
    );
  }

  // Activation Gating Invariants:
  // 1. Qualification must be verified by Admin
  if (!org.qualificationVerified) {
    throw new AppError(
      "Tổ chức chưa được Admin xác nhận tư cách pháp lý và thỏa thuận hợp tác.",
      "ORGANIZATION_NOT_QUALIFIED",
      400,
    );
  }

  // 2. Representative info must be complete
  if (
    !org.representative ||
    !org.representative.fullName ||
    !org.representative.position
  ) {
    throw validationError(
      "Thông tin người đại diện (họ tên, chức vụ) là bắt buộc để kích hoạt tổ chức",
    );
  }

  // 3. Must have at least 1 ACTIVE scope
  const activeScopes = (org.scopes || []).filter((s) => s.status === "ACTIVE");
  if (activeScopes.length === 0) {
    throw new AppError(
      "Tổ chức cần ít nhất 1 phạm vi hoạt động (Scope) có hiệu lực để được kích hoạt.",
      "ORGANIZATION_ACTIVATION_NO_SCOPE",
      400,
    );
  }

  // 4. Must have at least 1 ACTIVE MANAGER
  const activeManagerCount =
    await VerificationOrganizationMember.countDocuments({
      organizationId: org._id,
      memberRole: "MANAGER",
      status: "ACTIVE",
      isDeleted: { $ne: true },
    });

  if (activeManagerCount === 0) {
    throw new AppError(
      "Tổ chức cần ít nhất 1 Trưởng nhóm xác minh (MANAGER) đã kích hoạt tài khoản để kích hoạt tổ chức.",
      "ORGANIZATION_ACTIVATION_NO_ACTIVE_MANAGER",
      400,
    );
  }

  const beforeStatus = org.status;
  org.status = "ACTIVE";
  org.activatedAt = new Date();
  org.activatedBy = adminId;
  org.updatedBy = adminId;
  await org.save();

  await audit({
    actorAdminId: adminId,
    actorType: "ADMIN",
    action: "VERIFICATION_ORG_ACTIVATED",
    targetType: "VerificationOrganization",
    targetId: org._id,
    beforeState: { status: beforeStatus },
    afterState: { status: org.status, activatedAt: org.activatedAt },
  });

  return getOrganization(org._id);
};

// Suspend organization (ACTIVE -> SUSPENDED)
const suspendOrganization = async (adminId, orgId, { reason }) => {
  if (!reason || !reason.trim()) {
    throw validationError("Lý do tạm đình chỉ là bắt buộc");
  }

  const org = await VerificationOrganization.findById(orgId);
  if (!org || org.isDeleted) throw NOT_FOUND("Tổ chức không tồn tại");

  if (org.status !== "ACTIVE") {
    throw validationError(
      `Chỉ có thể tạm đình chỉ tổ chức đang hoạt động (ACTIVE). Trạng thái hiện tại: ${org.status}`,
    );
  }

  org.status = "SUSPENDED";
  org.suspendedAt = new Date();
  org.suspendedBy = adminId;
  org.suspensionReason = reason.trim();
  org.updatedBy = adminId;
  await org.save();

  // Invalidate tokens and sessions for all members in this organization
  const members = await VerificationOrganizationMember.find({
    organizationId: org._id,
    isDeleted: { $ne: true },
  }).select("userId");
  const userIds = members.map((m) => m.userId).filter(Boolean);
  if (userIds.length > 0) {
    await Promise.all([
      User.updateMany({ _id: { $in: userIds } }, { $inc: { tokenVersion: 1 } }),
      RefreshToken.updateMany(
        { userId: { $in: userIds }, revokedAt: null },
        { $set: { revokedAt: new Date() } },
      ),
    ]);
  }

  await audit({
    actorAdminId: adminId,
    actorType: "ADMIN",
    action: "VERIFICATION_ORG_SUSPENDED",
    targetType: "VerificationOrganization",
    targetId: org._id,
    beforeState: { status: "ACTIVE" },
    afterState: { status: "SUSPENDED", suspensionReason: org.suspensionReason },
  });

  return getOrganization(org._id);
};

// Reactivate organization (SUSPENDED -> ACTIVE)
const reactivateOrganization = async (adminId, orgId, { reason }) => {
  const org = await VerificationOrganization.findById(orgId);
  if (!org || org.isDeleted) throw NOT_FOUND("Tổ chức không tồn tại");

  if (org.status !== "SUSPENDED") {
    throw validationError(
      `Chỉ có thể mở lại tổ chức đang bị tạm đình chỉ (SUSPENDED). Trạng thái hiện tại: ${org.status}`,
    );
  }

  // Check gating conditions again
  const activeScopes = (org.scopes || []).filter((s) => s.status === "ACTIVE");
  if (activeScopes.length === 0) {
    throw new AppError(
      "Tổ chức cần ít nhất 1 phạm vi hoạt động có hiệu lực để được mở lại.",
      "ORGANIZATION_ACTIVATION_NO_SCOPE",
      400,
    );
  }

  const activeManagerCount =
    await VerificationOrganizationMember.countDocuments({
      organizationId: org._id,
      memberRole: "MANAGER",
      status: "ACTIVE",
      isDeleted: { $ne: true },
    });

  if (activeManagerCount === 0) {
    throw new AppError(
      "Tổ chức cần ít nhất 1 Trưởng nhóm xác minh (MANAGER) đang hoạt động để mở lại.",
      "ORGANIZATION_ACTIVATION_NO_ACTIVE_MANAGER",
      400,
    );
  }

  org.status = "ACTIVE";
  org.reactivatedAt = new Date();
  org.reactivatedBy = adminId;
  org.reactivationReason = reason?.trim() || null;
  org.updatedBy = adminId;
  await org.save();

  // Explicitly note: REVOKED or SUSPENDED members are NOT automatically reactivated!

  await audit({
    actorAdminId: adminId,
    actorType: "ADMIN",
    action: "VERIFICATION_ORG_REACTIVATED",
    targetType: "VerificationOrganization",
    targetId: org._id,
    beforeState: { status: "SUSPENDED" },
    afterState: { status: "ACTIVE", reactivatedAt: org.reactivatedAt },
  });

  return getOrganization(org._id);
};

// Deactivate organization permanently (ACTIVE / SUSPENDED -> INACTIVE)
const deactivateOrganization = async (adminId, orgId, { reason }) => {
  if (!reason || !reason.trim()) {
    throw validationError("Lý do ngừng hợp tác là bắt buộc");
  }

  const org = await VerificationOrganization.findById(orgId);
  if (!org || org.isDeleted) throw NOT_FOUND("Tổ chức không tồn tại");

  if (org.status === "INACTIVE") {
    throw validationError("Tổ chức đã ở trạng thái ngừng hoạt động (INACTIVE)");
  }

  const beforeStatus = org.status;
  org.status = "INACTIVE";
  org.inactivatedAt = new Date();
  org.inactivatedBy = adminId;
  org.inactivationReason = reason.trim();
  org.updatedBy = adminId;
  await org.save();

  // Invalidate tokens for all members
  const members = await VerificationOrganizationMember.find({
    organizationId: org._id,
    isDeleted: { $ne: true },
  }).select("userId");
  const userIds = members.map((m) => m.userId).filter(Boolean);
  if (userIds.length > 0) {
    await Promise.all([
      User.updateMany({ _id: { $in: userIds } }, { $inc: { tokenVersion: 1 } }),
      RefreshToken.updateMany(
        { userId: { $in: userIds }, revokedAt: null },
        { $set: { revokedAt: new Date() } },
      ),
    ]);
  }

  await audit({
    actorAdminId: adminId,
    actorType: "ADMIN",
    action: "VERIFICATION_ORG_INACTIVATED",
    targetType: "VerificationOrganization",
    targetId: org._id,
    beforeState: { status: beforeStatus },
    afterState: {
      status: "INACTIVE",
      inactivationReason: org.inactivationReason,
    },
  });

  return getOrganization(org._id);
};

/**
 * 6. Scope Management
 */
const addScope = async (actorId, orgId, scopeData) => {
  const {
    scopeType,
    provinceCode,
    provinceName,
    wardCodes,
    wardNames,
    schoolIds,
    schoolNames,
    notes,
  } = scopeData || {};
  if (!scopeType) throw validationError("Loại phạm vi (scopeType) là bắt buộc");

  const org = await VerificationOrganization.findById(orgId);
  if (!org || org.isDeleted) throw NOT_FOUND("Tổ chức không tồn tại");

  if (scopeType === "RESIDENCE") {
    if (!provinceCode) {
      throw validationError(
        "Phạm vi địa bàn hành chính yêu cầu chọn Tỉnh/Thành phố",
      );
    }
    const isDuplicate = org.scopes.some(
      (s) =>
        s.status === "ACTIVE" &&
        s.scopeType === "RESIDENCE" &&
        s.provinceCode === provinceCode,
    );
    if (isDuplicate) {
      throw validationError(
        `Phạm vi địa bàn tỉnh/thành (${provinceName || provinceCode}) đã tồn tại trong tổ chức`,
      );
    }
  } else if (scopeType === "SCHOOL") {
    if (!Array.isArray(schoolIds) || schoolIds.length === 0) {
      throw validationError(
        "Phạm vi cơ sở giáo dục yêu cầu chỉ định ít nhất 1 trường học",
      );
    }
    const isDuplicate = org.scopes.some(
      (s) =>
        s.status === "ACTIVE" &&
        s.scopeType === "SCHOOL" &&
        schoolIds.some((id) => s.schoolIds.includes(id)),
    );
    if (isDuplicate) {
      throw validationError(
        "Trường học này đã được cấu hình trong phạm vi hoạt động của tổ chức",
      );
    }
  } else if (scopeType === "MANUAL_ONLY") {
    const isDuplicate = org.scopes.some(
      (s) => s.status === "ACTIVE" && s.scopeType === "MANUAL_ONLY",
    );
    if (isDuplicate) {
      throw validationError(
        "Phạm vi MANUAL_ONLY đã được cấu hình trong tổ chức",
      );
    }
  }

  const coverage =
    scopeData?.coverage === "ENTIRE_PROVINCE"
      ? "ENTIRE_PROVINCE"
      : "SELECTED_WARDS";

  const newScope = {
    scopeType,
    coverage: scopeType === "RESIDENCE" ? coverage : "SELECTED_WARDS",
    isManualAssignmentOnly:
      scopeType === "MANUAL_ONLY" || Boolean(scopeData?.isManualAssignmentOnly),
    provinceCode: provinceCode || null,
    provinceName: provinceName || null,
    wardCodes: Array.isArray(wardCodes) ? wardCodes : [],
    wardNames: Array.isArray(wardNames) ? wardNames : [],
    schoolIds: Array.isArray(schoolIds) ? schoolIds : [],
    schoolNames: Array.isArray(schoolNames) ? schoolNames : [],
    notes: notes || null,
    status: "ACTIVE",
    effectiveFrom: new Date(),
    createdBy: actorId,
  };

  org.scopes.push(newScope);
  org.updatedBy = actorId;
  await org.save();

  await audit({
    actorAdminId: actorId,
    actorType: "ADMIN",
    action: "VERIFICATION_SCOPE_ADDED",
    targetType: "VerificationOrganization",
    targetId: org._id,
    afterState: { scopeType, provinceCode, schoolIds },
  });

  return getOrganization(org._id);
};

const updateScope = async (actorId, orgId, scopeId, updateData) => {
  const org = await VerificationOrganization.findById(orgId);
  if (!org || org.isDeleted) throw NOT_FOUND("Tổ chức không tồn tại");

  const scope = org.scopes.id(scopeId);
  if (!scope) throw NOT_FOUND("Phạm vi hoạt động không tồn tại");

  const allowedFields = [
    "scopeType",
    "coverage",
    "provinceCode",
    "provinceName",
    "wardCodes",
    "wardNames",
    "schoolIds",
    "schoolNames",
    "notes",
    "status",
    "effectiveTo",
  ];

  allowedFields.forEach((field) => {
    if (updateData[field] !== undefined) {
      scope[field] = updateData[field];
    }
  });

  // Protection: If org is ACTIVE, cannot set last active scope to INACTIVE
  if (org.status === "ACTIVE") {
    const activeScopesCount = org.scopes.filter(
      (s) => s.status === "ACTIVE",
    ).length;
    if (activeScopesCount === 0) {
      throw validationError(
        "Tổ chức đang hoạt động (ACTIVE) bắt buộc phải duy trì ít nhất 1 phạm vi có hiệu lực.",
      );
    }
  }

  org.updatedBy = actorId;
  await org.save();

  // Concurrency check: Ensure at least 1 scope remains active if org is ACTIVE
  if (org.status === "ACTIVE") {
    const reloaded = await VerificationOrganization.findById(orgId);
    const activeCount = (reloaded.scopes || []).filter(
      (s) => s.status === "ACTIVE",
    ).length;
    if (activeCount === 0) {
      scope.status = "ACTIVE";
      scope.effectiveTo = null;
      scope.deactivatedBy = null;
      scope.deactivatedAt = null;
      await org.save();
      throw validationError(
        "Xung đột đồng thời: Tổ chức đang hoạt động bắt buộc phải duy trì ít nhất 1 phạm vi có hiệu lực.",
      );
    }
  }

  await audit({
    actorAdminId: actorId,
    actorType: "ADMIN",
    action: "VERIFICATION_SCOPE_UPDATED",
    targetType: "VerificationOrganization",
    targetId: org._id,
    afterState: { scopeId, status: scope.status },
  });

  return getOrganization(org._id);
};

const deactivateScope = async (actorId, orgId, scopeId, payload = {}) => {
  const org = await VerificationOrganization.findById(orgId);
  if (!org || org.isDeleted) throw NOT_FOUND("Tổ chức không tồn tại");

  const scope = org.scopes.id(scopeId);
  if (!scope) throw NOT_FOUND("Phạm vi hoạt động không tồn tại");

  if (org.status === "ACTIVE" && scope.status === "ACTIVE") {
    const activeRemaining = org.scopes.filter(
      (s) => s.status === "ACTIVE" && s._id.toString() !== scopeId.toString(),
    ).length;
    if (activeRemaining === 0) {
      throw validationError(
        "Tổ chức đang hoạt động (ACTIVE) bắt buộc phải duy trì ít nhất 1 phạm vi có hiệu lực.",
      );
    }
  }

  scope.status = "INACTIVE";
  scope.effectiveTo = new Date();
  scope.deactivatedBy = actorId;
  scope.deactivatedAt = new Date();
  if (payload.reason) {
    scope.notes = `${scope.notes ? scope.notes + " | " : ""}Lý do vô hiệu hóa: ${payload.reason.trim()}`;
  }

  org.updatedBy = actorId;
  await org.save();

  // Concurrency check: Ensure at least 1 scope remains active if org is ACTIVE
  if (org.status === "ACTIVE") {
    const reloaded = await VerificationOrganization.findById(orgId);
    const activeCount = (reloaded.scopes || []).filter(
      (s) => s.status === "ACTIVE",
    ).length;
    if (activeCount === 0) {
      scope.status = "ACTIVE";
      scope.effectiveTo = null;
      scope.deactivatedBy = null;
      scope.deactivatedAt = null;
      await org.save();
      throw validationError(
        "Xung đột đồng thời: Tổ chức đang hoạt động bắt buộc phải duy trì ít nhất 1 phạm vi có hiệu lực.",
      );
    }
  }

  await audit({
    actorAdminId: actorId,
    actorType: "ADMIN",
    action: "VERIFICATION_SCOPE_DEACTIVATED",
    targetType: "VerificationOrganization",
    targetId: org._id,
    afterState: { scopeId, status: "INACTIVE" },
  });

  return getOrganization(org._id);
};

const removeScope = async (actorId, orgId, scopeId) => {
  const org = await VerificationOrganization.findById(orgId);
  if (!org || org.isDeleted) throw NOT_FOUND("Tổ chức không tồn tại");

  const scope = org.scopes.id(scopeId);
  if (!scope) throw NOT_FOUND("Phạm vi hoạt động không tồn tại");

  // If org is ACTIVE, enforce deactivation to preserve history
  if (org.status === "ACTIVE") {
    return deactivateScope(actorId, orgId, scopeId, {
      reason: "Admin requested scope removal",
    });
  }

  org.scopes.pull(scopeId);
  org.updatedBy = actorId;
  await org.save();

  await audit({
    actorAdminId: actorId,
    actorType: "ADMIN",
    action: "VERIFICATION_SCOPE_REMOVED",
    targetType: "VerificationOrganization",
    targetId: org._id,
    afterState: { removedScopeId: scopeId },
  });

  return getOrganization(org._id);
};

/**
 * 7. Document Management
 */
const addDocument = async (actorId, orgId, docData) => {
  const {
    documentType,
    title,
    storageKey,
    originalFileName,
    mimeType,
    fileSizeBytes,
    notes,
  } = docData || {};
  if (!documentType || !title || !storageKey) {
    throw validationError(
      "Thông tin tài liệu (loại tài liệu, tiêu đề, storageKey) là bắt buộc",
    );
  }

  const org = await VerificationOrganization.findById(orgId);
  if (!org || org.isDeleted) throw NOT_FOUND("Tổ chức không tồn tại");

  const newDoc = {
    documentType,
    title: title.trim(),
    storageKey: storageKey.trim(),
    originalFileName: originalFileName || null,
    mimeType: mimeType || null,
    fileSizeBytes: fileSizeBytes || 0,
    verificationStatus: "PENDING",
    notes: notes || null,
    uploadedBy: actorId,
    uploadedAt: new Date(),
  };

  org.documents.push(newDoc);
  org.updatedBy = actorId;
  await org.save();

  await audit({
    actorAdminId: actorId,
    actorType: "ADMIN",
    action: "VERIFICATION_DOCUMENT_ADDED",
    targetType: "VerificationOrganization",
    targetId: org._id,
    afterState: { documentType, title, storageKey },
  });

  return getOrganization(org._id);
};

const verifyDocument = async (adminId, orgId, docId, { status, notes }) => {
  if (!["VERIFIED", "REJECTED"].includes(status)) {
    throw validationError(
      "Trạng thái xét duyệt tài liệu phải là VERIFIED hoặc REJECTED",
    );
  }

  const org = await VerificationOrganization.findById(orgId);
  if (!org || org.isDeleted) throw NOT_FOUND("Tổ chức không tồn tại");

  const doc = org.documents.id(docId);
  if (!doc) throw NOT_FOUND("Tài liệu không tồn tại");

  doc.verificationStatus = status;
  doc.verifiedBy = adminId;
  doc.verifiedAt = new Date();
  if (notes !== undefined) doc.notes = notes;

  org.updatedBy = adminId;
  await org.save();

  await audit({
    actorAdminId: adminId,
    actorType: "ADMIN",
    action: "VERIFICATION_DOCUMENT_VERIFIED",
    targetType: "VerificationOrganization",
    targetId: org._id,
    afterState: { docId, verificationStatus: status },
  });

  return getOrganization(org._id);
};

/**
 * 8. Member Management & Invitation Flow
 */
const listMembers = async (
  orgId,
  { status, memberRole, page = 1, limit = 20 } = {},
) => {
  const query = {
    organizationId: orgId,
    isDeleted: { $ne: true },
  };
  if (status) query.status = status;
  if (memberRole) query.memberRole = memberRole;

  const pageNum = Math.max(1, parseInt(page, 10) || 1);
  const limitNum = Math.max(1, Math.min(100, parseInt(limit, 10) || 20));
  const skip = (pageNum - 1) * limitNum;

  const [members, total] = await Promise.all([
    VerificationOrganizationMember.find(query)
      .populate("userId", "email role status verifierProfile")
      .populate("invitedBy", "email role")
      .sort({ createdAt: -1 })
      .skip(skip)
      .limit(limitNum)
      .lean(),
    VerificationOrganizationMember.countDocuments(query),
  ]);

  return {
    items: members.map((m) => ({
      id: m._id,
      organizationId: m.organizationId,
      userId: m.userId?._id,
      email: m.userId?.email,
      fullName: m.userId?.verifierProfile?.fullName || null,
      phone: m.userId?.verifierProfile?.phone || null,
      position: m.position || m.userId?.verifierProfile?.position || null,
      avatarUrl: m.userId?.verifierProfile?.avatarUrl || null,
      userStatus: m.userId?.status,
      memberRole: m.memberRole,
      status: m.status,
      invitedAt: m.invitedAt,
      joinedAt: m.joinedAt,
      invitationExpiresAt: m.invitationExpiresAt,
      suspendedAt: m.suspendedAt,
      suspensionReason: m.suspensionReason,
      revokedAt: m.revokedAt,
      revocationReason: m.revocationReason,
    })),
    pagination: {
      page: pageNum,
      limit: limitNum,
      total,
      totalPages: Math.ceil(total / limitNum),
    },
  };
};

const inviteMember = async (
  actorId,
  orgId,
  { email, fullName, phone, position, memberRole = "MANAGER", temporaryPassword },
) => {
  if (!email || !email.trim()) throw validationError("Email là bắt buộc");
  if (!fullName || !fullName.trim())
    throw validationError("Họ tên là bắt buộc");
  if (memberRole !== "MANAGER") {
    throw new AppError(STAFF_RETIRED_MESSAGE, "VERIFIER_STAFF_RETIRED", 400);
  }

  const isDirectProvision = Boolean(
    temporaryPassword !== undefined &&
      temporaryPassword !== null &&
      String(temporaryPassword).trim() !== "",
  );
  if (isDirectProvision) {
    const pwStr = String(temporaryPassword);
    if (pwStr.length < 8 || pwStr.length > 128) {
      throw validationError("Mật khẩu tạm thời phải có từ 8 đến 128 ký tự");
    }
  }

  const cleanEmail = email.trim().toLowerCase();
  const passwordHashPrecomputed = isDirectProvision
    ? await hashPasswordAsync(String(temporaryPassword))
    : null;

  return runInOrgTransaction(orgId, async (session, org) => {
    const existingManager = await VerificationOrganizationMember.findOne({
      organizationId: org._id,
      memberRole: "MANAGER",
      status: { $in: ["ACTIVE", "INVITED"] },
      isDeleted: { $ne: true },
    }).session(session);

    if (existingManager) {
      throw new AppError(
        SINGLE_MANAGER_MESSAGE,
        "SINGLE_MANAGER_LIMIT_EXCEEDED",
        409,
      );
    }

    // Check if User already exists
    let user = await User.findOne({ email: cleanEmail }).session(session);

    if (user) {
      if (user.role !== "VERIFIER") {
        throw new AppError(
          `Email "${cleanEmail}" đã được sử dụng cho vai trò khác (${user.role}). Mỗi người dùng chỉ được dùng 1 vai trò hệ thống.`,
          "EMAIL_ALREADY_IN_USE_FOR_ANOTHER_ROLE",
          400,
        );
      }

      const existingInThisOrg = await VerificationOrganizationMember.findOne({
        organizationId: org._id,
        userId: user._id,
        status: { $in: ["ACTIVE", "INVITED", "SUSPENDED"] },
        isDeleted: { $ne: true },
      }).session(session);

      if (existingInThisOrg) {
        throw new AppError(
          `Người dùng "${cleanEmail}" đã là thành viên của tổ chức này (${existingInThisOrg.status}).`,
          "ALREADY_MEMBER_OF_ORGANIZATION",
          400,
        );
      }

      const otherOrgMembership = await VerificationOrganizationMember.findOne({
        userId: user._id,
        organizationId: { $ne: org._id },
        status: { $in: ["ACTIVE", "INVITED", "SUSPENDED"] },
        isDeleted: { $ne: true },
      })
        .populate("organizationId", "name code")
        .session(session);

      if (otherOrgMembership) {
        throw new AppError(
          `Nhân sự "${cleanEmail}" đã thuộc tổ chức xác minh "${otherOrgMembership.organizationId?.name || otherOrgMembership.organizationId}". Hiện tại mỗi nhân sự chỉ được thuộc 1 tổ chức.`,
          "VERIFIER_ALREADY_ASSIGNED_TO_ANOTHER_ORG",
          400,
        );
      }

      if (isDirectProvision) {
        user.passwordHash = passwordHashPrecomputed;
        user.status = "ACTIVE";
        user.mustChangePassword = true;
        user.verifierProfile = {
          ...(user.verifierProfile || {}),
          fullName: fullName.trim(),
          phone: phone?.trim() || user.verifierProfile?.phone || null,
          position: position?.trim() || user.verifierProfile?.position || null,
        };
        await user.save({ session });
      }
    } else if (isDirectProvision) {
      const createdUsers = await User.create(
        [
          {
            email: cleanEmail,
            role: "VERIFIER",
            status: "ACTIVE",
            mustChangePassword: true,
            passwordHash: passwordHashPrecomputed,
            verifierProfile: {
              fullName: fullName.trim(),
              phone: phone?.trim() || null,
              position: position?.trim() || null,
            },
          },
        ],
        { session },
      );
      user = createdUsers[0];
    } else {
      const createdUsers = await User.create(
        [
          {
            email: cleanEmail,
            role: "VERIFIER",
            status: "PENDING",
            passwordHash:
              "INVITED_PENDING_ACTIVATION_" + crypto.randomBytes(16).toString("hex"),
            verifierProfile: {
              fullName: fullName.trim(),
              phone: phone?.trim() || null,
              position: position?.trim() || null,
            },
          },
        ],
        { session },
      );
      user = createdUsers[0];
    }

    if (isDirectProvision) {
      const now = new Date();
      const [member] = await VerificationOrganizationMember.create(
        [
          {
            organizationId: org._id,
            userId: user._id,
            memberRole: "MANAGER",
            position: position?.trim() || null,
            status: "ACTIVE",
            invitationTokenHash: null,
            invitationExpiresAt: null,
            invitedBy: actorId,
            invitedAt: now,
            joinedAt: now,
          },
        ],
        { session },
      );

      await AuditLog.create(
        [
          {
            actorAdminId: actorId,
            actorType: "ADMIN",
            action: "VERIFICATION_MEMBER_CREATED_DIRECT",
            targetType: "VerificationOrganizationMember",
            targetId: member._id,
            afterState: {
              email: cleanEmail,
              memberRole: "MANAGER",
              organizationId: org._id,
              status: "ACTIVE",
              mustChangePassword: true,
            },
          },
        ],
        { session },
      );

      return {
        member: {
          id: member._id,
          organizationId: member.organizationId,
          userId: user._id,
          email: user.email,
          fullName: user.verifierProfile?.fullName,
          position: member.position,
          memberRole: member.memberRole,
          status: member.status,
          joinedAt: member.joinedAt,
          mustChangePassword: true,
        },
        directProvisioned: true,
      };
    }

    const rawToken = crypto.randomBytes(32).toString("base64url");
    const invitationTokenHash = hashToken(rawToken);
    const invitationExpiresAt = new Date(
      Date.now() + INVITATION_EXPIRY_DAYS * 24 * 60 * 60 * 1000,
    );

    const [member] = await VerificationOrganizationMember.create(
      [
        {
          organizationId: org._id,
          userId: user._id,
          memberRole: "MANAGER",
          position: position?.trim() || null,
          status: "INVITED",
          invitationTokenHash,
          invitationExpiresAt,
          invitedBy: actorId,
          invitedAt: new Date(),
        },
      ],
      { session },
    );

    await AuditLog.create(
      [
        {
          actorAdminId: actorId,
          actorType: "ADMIN",
          action: "VERIFICATION_MEMBER_INVITED",
          targetType: "VerificationOrganizationMember",
          targetId: member._id,
          afterState: { email: cleanEmail, memberRole: "MANAGER", organizationId: org._id },
        },
      ],
      { session },
    );

    return {
      member: {
        id: member._id,
        organizationId: member.organizationId,
        userId: user._id,
        email: user.email,
        fullName: user.verifierProfile?.fullName,
        position: member.position,
        memberRole: member.memberRole,
        status: member.status,
        invitationExpiresAt: member.invitationExpiresAt,
      },
      invitationToken: rawToken,
    };
  });
};

/**
 * Atomically replace the active/invited/suspended MANAGER of a school/organization.
 * Revokes previous manager(s) while preserving full historical records and audit trail,
 * invalidates their tokens, and provisions/invites the new MANAGER in one transaction.
 */
const replaceManager = async (
  actorId,
  orgId,
  { email, fullName, phone, position, temporaryPassword, reason },
) => {
  if (!email || !email.trim()) throw validationError("Email là bắt buộc");
  if (!fullName || !fullName.trim()) throw validationError("Họ tên là bắt buộc");

  const isDirectProvision = Boolean(
    temporaryPassword !== undefined &&
      temporaryPassword !== null &&
      String(temporaryPassword).trim() !== "",
  );
  if (isDirectProvision) {
    const pwStr = String(temporaryPassword);
    if (pwStr.length < 8 || pwStr.length > 128) {
      throw validationError("Mật khẩu tạm thời phải có từ 8 đến 128 ký tự");
    }
  }

  const cleanEmail = email.trim().toLowerCase();
  const passwordHashPrecomputed = isDirectProvision
    ? await hashPasswordAsync(String(temporaryPassword))
    : null;

  return runInOrgTransaction(orgId, async (session, org) => {
    const now = new Date();
    const revokeReason = reason?.trim() || "Thay thế người quản lý đơn vị";

    const currentManagers = await VerificationOrganizationMember.find({
      organizationId: org._id,
      memberRole: "MANAGER",
      status: { $in: ["ACTIVE", "INVITED", "SUSPENDED"] },
      isDeleted: { $ne: true },
    })
      .populate("userId", "email")
      .session(session);

    const sameActive = currentManagers.find(
      (m) => m.status === "ACTIVE" && m.userId?.email?.toLowerCase() === cleanEmail,
    );
    if (sameActive) {
      throw new AppError(
        `Người dùng "${cleanEmail}" hiện đã là MANAGER đang hoạt động của đơn vị này.`,
        "ALREADY_MEMBER_OF_ORGANIZATION",
        400,
      );
    }

    const revokedIds = [];
    for (const prev of currentManagers) {
      prev.status = "REVOKED";
      prev.revokedAt = now;
      prev.revokedBy = actorId;
      prev.revocationReason = revokeReason;
      await prev.save({ session });
      revokedIds.push({ memberId: prev._id, userId: prev.userId?._id || prev.userId });

      const prevUserId = prev.userId?._id || prev.userId;
      await User.findByIdAndUpdate(
        prevUserId,
        { $inc: { tokenVersion: 1 } },
        { session },
      );
      await RefreshToken.updateMany(
        { userId: prevUserId, revokedAt: null },
        { $set: { revokedAt: now } },
        { session },
      );
    }

    let user = await User.findOne({ email: cleanEmail }).session(session);
    if (user) {
      if (user.role !== "VERIFIER") {
        throw new AppError(
          `Email "${cleanEmail}" đã được sử dụng cho vai trò khác (${user.role}). Mỗi người dùng chỉ được dùng 1 vai trò hệ thống.`,
          "EMAIL_ALREADY_IN_USE_FOR_ANOTHER_ROLE",
          400,
        );
      }

      const otherOrgMembership = await VerificationOrganizationMember.findOne({
        userId: user._id,
        organizationId: { $ne: org._id },
        status: { $in: ["ACTIVE", "INVITED", "SUSPENDED"] },
        isDeleted: { $ne: true },
      })
        .populate("organizationId", "name code")
        .session(session);

      if (otherOrgMembership) {
        throw new AppError(
          `Nhân sự "${cleanEmail}" đã thuộc tổ chức xác minh "${otherOrgMembership.organizationId?.name || otherOrgMembership.organizationId}".`,
          "VERIFIER_ALREADY_ASSIGNED_TO_ANOTHER_ORG",
          400,
        );
      }

      const existingStaffInOrg = await VerificationOrganizationMember.findOne({
        organizationId: org._id,
        userId: user._id,
        memberRole: "STAFF",
        status: { $in: ["ACTIVE", "INVITED", "SUSPENDED"] },
        isDeleted: { $ne: true },
      }).session(session);

      if (existingStaffInOrg) {
        throw new AppError(
          "Không tự động nâng tài khoản chuyên viên (STAFF) thành MANAGER. Vui lòng sử dụng email tài khoản MANAGER mới.",
          "STAFF_PROMOTION_DISABLED",
          400,
        );
      }

      if (isDirectProvision) {
        user.passwordHash = passwordHashPrecomputed;
        user.status = "ACTIVE";
        user.mustChangePassword = true;
        user.verifierProfile = {
          ...(user.verifierProfile || {}),
          fullName: fullName.trim(),
          phone: phone?.trim() || user.verifierProfile?.phone || null,
          position: position?.trim() || user.verifierProfile?.position || null,
        };
        await user.save({ session });
      }
    } else if (isDirectProvision) {
      const [created] = await User.create(
        [
          {
            email: cleanEmail,
            role: "VERIFIER",
            status: "ACTIVE",
            mustChangePassword: true,
            passwordHash: passwordHashPrecomputed,
            verifierProfile: {
              fullName: fullName.trim(),
              phone: phone?.trim() || null,
              position: position?.trim() || null,
            },
          },
        ],
        { session },
      );
      user = created;
    } else {
      const [created] = await User.create(
        [
          {
            email: cleanEmail,
            role: "VERIFIER",
            status: "PENDING",
            passwordHash:
              "INVITED_PENDING_ACTIVATION_" + crypto.randomBytes(16).toString("hex"),
            verifierProfile: {
              fullName: fullName.trim(),
              phone: phone?.trim() || null,
              position: position?.trim() || null,
            },
          },
        ],
        { session },
      );
      user = created;
    }

    let member;
    let invitationToken = null;
    if (isDirectProvision) {
      const [createdMember] = await VerificationOrganizationMember.create(
        [
          {
            organizationId: org._id,
            userId: user._id,
            memberRole: "MANAGER",
            position: position?.trim() || null,
            status: "ACTIVE",
            invitationTokenHash: null,
            invitationExpiresAt: null,
            invitedBy: actorId,
            invitedAt: now,
            joinedAt: now,
          },
        ],
        { session },
      );
      member = createdMember;
    } else {
      invitationToken = crypto.randomBytes(32).toString("base64url");
      const invitationTokenHash = hashToken(invitationToken);
      const invitationExpiresAt = new Date(
        Date.now() + INVITATION_EXPIRY_DAYS * 24 * 60 * 60 * 1000,
      );
      const [createdMember] = await VerificationOrganizationMember.create(
        [
          {
            organizationId: org._id,
            userId: user._id,
            memberRole: "MANAGER",
            position: position?.trim() || null,
            status: "INVITED",
            invitationTokenHash,
            invitationExpiresAt,
            invitedBy: actorId,
            invitedAt: now,
          },
        ],
        { session },
      );
      member = createdMember;
    }

    await AuditLog.create(
      [
        {
          actorAdminId: actorId,
          actorType: "ADMIN",
          action: "VERIFICATION_MANAGER_REPLACED",
          targetType: "VerificationOrganization",
          targetId: org._id,
          beforeState: { revokedManagers: revokedIds },
          afterState: {
            newManagerMemberId: member._id,
            newManagerUserId: user._id,
            email: cleanEmail,
            status: member.status,
            reason: revokeReason,
          },
        },
      ],
      { session },
    );

    return {
      member: {
        id: member._id,
        organizationId: member.organizationId,
        userId: user._id,
        email: user.email,
        fullName: user.verifierProfile?.fullName,
        position: member.position,
        memberRole: member.memberRole,
        status: member.status,
        joinedAt: member.joinedAt,
        invitationExpiresAt: member.invitationExpiresAt,
        mustChangePassword: isDirectProvision ? true : undefined,
      },
      directProvisioned: isDirectProvision,
      ...(invitationToken ? { invitationToken } : {}),
      revokedManagerCount: revokedIds.length,
    };
  });
};

const resendInvitation = async (actorId, orgId, memberId) => {
  const member = await VerificationOrganizationMember.findOne({
    _id: memberId,
    organizationId: orgId,
    isDeleted: { $ne: true },
  }).populate("userId", "email verifierProfile");

  if (!member) throw NOT_FOUND("Thành viên không tồn tại");

  if (member.status !== "INVITED") {
    throw validationError(
      `Chỉ có thể gửi lại lời mời cho thành viên ở trạng thái INVITED. Trạng thái hiện tại: ${member.status}`,
    );
  }

  const rawToken = crypto.randomBytes(32).toString("base64url");
  member.invitationTokenHash = hashToken(rawToken);
  member.invitationExpiresAt = new Date(
    Date.now() + INVITATION_EXPIRY_DAYS * 24 * 60 * 60 * 1000,
  );
  member.lastResentAt = new Date();
  await member.save();

  await audit({
    actorAdminId: actorId,
    actorType: "ADMIN",
    action: "VERIFICATION_MEMBER_INVITATION_RESENT",
    targetType: "VerificationOrganizationMember",
    targetId: member._id,
    afterState: { memberId, lastResentAt: member.lastResentAt },
  });

  return {
    success: true,
    invitationToken: rawToken,
    invitationExpiresAt: member.invitationExpiresAt,
  };
};

const validateInvitationToken = async (token) => {
  if (!token || typeof token !== "string") {
    throw validationError("Mã mời không hợp lệ");
  }

  const tokenHash = hashToken(token.trim());
  const member = await VerificationOrganizationMember.findOne({
    invitationTokenHash: tokenHash,
    status: "INVITED",
    isDeleted: { $ne: true },
  })
    .populate("organizationId", "name code type provinceName status")
    .populate("userId", "email verifierProfile");

  if (!member) {
    throw new AppError(
      "Lời mời không hợp lệ hoặc đã được sử dụng.",
      "INVALID_INVITATION_TOKEN",
      400,
    );
  }

  if (member.invitationExpiresAt && member.invitationExpiresAt < new Date()) {
    throw new AppError(
      "Lời mời đã hết hạn. Vui lòng liên hệ quản trị viên để nhận mã mời mới.",
      "INVITATION_TOKEN_EXPIRED",
      400,
    );
  }

  return {
    valid: true,
    member: {
      id: member._id,
      memberRole: member.memberRole,
      position: member.position,
      expiresAt: member.invitationExpiresAt,
    },
    organization: member.organizationId,
    user: {
      email: member.userId.email,
      fullName: member.userId.verifierProfile?.fullName,
      phone: member.userId.verifierProfile?.phone,
    },
  };
};

const acceptInvitation = async (token, { password, fullName, phone }) => {
  if (!password || password.length < 8) {
    throw validationError("Mật khẩu phải có ít nhất 8 ký tự");
  }

  if (!token || typeof token !== "string") {
    throw validationError("Mã mời không hợp lệ");
  }

  const tokenHash = hashToken(token.trim());

  const candidate = await VerificationOrganizationMember.findOne({
    invitationTokenHash: tokenHash,
    isDeleted: { $ne: true },
  });

  if (!candidate) {
    throw new AppError(
      "Lời mời không tồn tại hoặc đã được kích hoạt trước đó.",
      "INVALID_INVITATION_TOKEN",
      400,
    );
  }
  if (candidate.memberRole === "STAFF") {
    throw new AppError(STAFF_RETIRED_MESSAGE, "VERIFIER_STAFF_RETIRED", 403);
  }
  if (candidate.status === "REVOKED") {
    throw new AppError(
      "Lời mời này đã bị thu hồi.",
      "INVITATION_REVOKED",
      400,
    );
  }
  if (
    candidate.invitationExpiresAt &&
    candidate.invitationExpiresAt < new Date()
  ) {
    throw new AppError(
      "Lời mời đã hết hạn. Vui lòng liên hệ quản trị viên để nhận mã mời mới.",
      "INVITATION_TOKEN_EXPIRED",
      400,
    );
  }
  if (candidate.status !== "INVITED") {
    throw new AppError(
      "Lời mời không thể kích hoạt.",
      "INVALID_INVITATION_TOKEN",
      400,
    );
  }

  const passwordHashPrecomputed = await hashPasswordAsync(password);

  return runInOrgTransaction(candidate.organizationId, async (session) => {
    const existingActiveManager = await VerificationOrganizationMember.findOne({
      organizationId: candidate.organizationId,
      _id: { $ne: candidate._id },
      memberRole: "MANAGER",
      status: "ACTIVE",
      isDeleted: { $ne: true },
    }).session(session);

    if (existingActiveManager) {
      throw new AppError(
        SINGLE_MANAGER_MESSAGE,
        "SINGLE_MANAGER_LIMIT_EXCEEDED",
        409,
      );
    }

    const member = await VerificationOrganizationMember.findOneAndUpdate(
      {
        _id: candidate._id,
        invitationTokenHash: tokenHash,
        status: "INVITED",
        invitationExpiresAt: { $gte: new Date() },
        isDeleted: { $ne: true },
      },
      {
        $set: {
          status: "ACTIVE",
          joinedAt: new Date(),
          activatedAt: new Date(),
          invitationTokenHash: null,
          invitationExpiresAt: null,
        },
      },
      { session, returnDocument: "after" },
    );

    if (!member) {
      throw new AppError(
        "Lời mời không tồn tại hoặc đã được kích hoạt trước đó.",
        "INVALID_INVITATION_TOKEN",
        400,
      );
    }

    const user = await User.findById(member.userId).session(session);
    if (!user || user.isDeleted) {
      throw NOT_FOUND("Tài khoản người dùng không tồn tại");
    }

    const isNewAccount =
      user.status === "PENDING" ||
      (user.passwordHash &&
        user.passwordHash.startsWith("INVITED_PENDING_ACTIVATION_"));

    if (isNewAccount) {
      user.passwordHash = passwordHashPrecomputed;
      user.status = "ACTIVE";
    }
    if (!user.verifierProfile) user.verifierProfile = {};
    if (fullName?.trim()) user.verifierProfile.fullName = fullName.trim();
    if (phone?.trim()) user.verifierProfile.phone = phone.trim();
    user.tokenVersion = (user.tokenVersion || 0) + 1;
    await user.save({ session });

    await AuditLog.create(
      [
        {
          actorAdminId: user._id,
          actorType: "VERIFIER",
          action: "VERIFICATION_MEMBER_INVITATION_ACCEPTED",
          targetType: "VerificationOrganizationMember",
          targetId: member._id,
          afterState: { status: "ACTIVE", joinedAt: member.joinedAt },
        },
      ],
      { session },
    );

    return {
      success: true,
      message:
        "Kích hoạt tài khoản thành công. Bạn có thể đăng nhập ngay bây giờ.",
      email: user.email,
    };
  });
};

/**
 * Update member role (MANAGER <-> STAFF)
 * Last Manager Protection: Cannot demote the last ACTIVE MANAGER of an ACTIVE organization.
 */
const updateMemberRole = async (actorId, orgId, memberId, newRole) => {
  if (newRole === "STAFF") {
    throw new AppError(STAFF_RETIRED_MESSAGE, "VERIFIER_STAFF_RETIRED", 400);
  }
  if (newRole !== "MANAGER") {
    throw validationError("Vai trò nhân sự hợp lệ duy nhất là MANAGER");
  }

  const member = await VerificationOrganizationMember.findOne({
    _id: memberId,
    organizationId: orgId,
    isDeleted: { $ne: true },
  });

  if (!member) throw NOT_FOUND("Thành viên không tồn tại");
  if (member.memberRole === "STAFF") {
    throw new AppError(
      "Không cho phép tự động nâng tài khoản chuyên viên (STAFF) thành MANAGER. Vui lòng cấp hoặc thay thế bằng tài khoản MANAGER mới.",
      "STAFF_PROMOTION_DISABLED",
      400,
    );
  }
  return member;
};

/**
 * Suspend member
 * Last Manager Protection: Cannot suspend the last ACTIVE MANAGER of an ACTIVE organization.
 */
const suspendMember = async (actorId, orgId, memberId, reason) => {
  return runInOrgTransaction(orgId, async (session, org) => {
    const member = await VerificationOrganizationMember.findOne({
      _id: memberId,
      organizationId: orgId,
      isDeleted: { $ne: true },
    }).session(session);
    if (!member) throw NOT_FOUND("Thành viên không tồn tại");

    if (member.status !== "ACTIVE") {
      throw validationError(
        `Chỉ có thể tạm đình chỉ thành viên đang ACTIVE. Trạng thái hiện tại: ${member.status}`,
      );
    }
    if (member.memberRole === "MANAGER" && org.status === "ACTIVE") {
      const otherManager = await VerificationOrganizationMember.exists({
        _id: { $ne: member._id }, organizationId: orgId, memberRole: "MANAGER",
        status: "ACTIVE", isDeleted: { $ne: true },
      }).session(session);
      if (!otherManager) {
        throw new AppError(
          "Không thể tạm đình chỉ người quản lý duy nhất của tổ chức đang hoạt động.",
          "LAST_MANAGER_CANNOT_SUSPEND",
          400,
        );
      }
    }

    const now = new Date();
    member.status = "SUSPENDED";
    member.suspendedAt = now;
    member.suspendedBy = actorId;
    member.suspensionReason = reason?.trim() || null;
    await member.save({ session });
    await User.findByIdAndUpdate(member.userId, { $inc: { tokenVersion: 1 } }, { session });
    await RefreshToken.updateMany(
      { userId: member.userId, revokedAt: null },
      { $set: { revokedAt: now } },
      { session },
    );
    await audit({
      actorAdminId: actorId,
      actorType: "ADMIN",
      action: "VERIFICATION_MEMBER_SUSPENDED",
      targetType: "VerificationOrganizationMember",
      targetId: member._id,
      afterState: { status: member.status, suspensionReason: member.suspensionReason },
    }, session);
    return member;
  });
};

const reactivateMember = async (actorId, orgId, memberId) => {
  return runInOrgTransaction(orgId, async (session) => {
    const member = await VerificationOrganizationMember.findOne({
      _id: memberId,
      organizationId: orgId,
      isDeleted: { $ne: true },
    }).session(session);

    if (!member) throw NOT_FOUND("Thành viên không tồn tại");
    if (member.memberRole === "STAFF") {
      throw new AppError(STAFF_RETIRED_MESSAGE, "VERIFIER_STAFF_RETIRED", 403);
    }

    if (member.status !== "SUSPENDED") {
      throw validationError(
        `Chỉ có thể mở lại thành viên đang bị SUSPENDED. Trạng thái hiện tại: ${member.status}`,
      );
    }

    const otherActiveManager = await VerificationOrganizationMember.findOne({
      organizationId: orgId,
      _id: { $ne: member._id },
      memberRole: "MANAGER",
      status: "ACTIVE",
      isDeleted: { $ne: true },
    }).session(session);

    if (otherActiveManager) {
      throw new AppError(
        SINGLE_MANAGER_MESSAGE,
        "SINGLE_MANAGER_LIMIT_EXCEEDED",
        409,
      );
    }

    const otherActive = await VerificationOrganizationMember.findOne({
      userId: member.userId,
      _id: { $ne: member._id },
      status: { $in: ["ACTIVE", "INVITED"] },
      isDeleted: { $ne: true },
    })
      .populate("organizationId", "name code")
      .session(session);

    if (otherActive) {
      throw new AppError(
        `Không thể kích hoạt lại vì người dùng này đang có tư cách thành viên (${otherActive.status}) tại tổ chức "${otherActive.organizationId?.name || otherActive.organizationId}".`,
        "MEMBER_CONFLICTING_ACTIVE_MEMBERSHIP",
        400,
      );
    }

    member.status = "ACTIVE";
    member.reactivatedAt = new Date();
    member.reactivatedBy = actorId;
    await member.save({ session });

    await AuditLog.create(
      [
        {
          actorAdminId: actorId,
          actorType: "ADMIN",
          action: "VERIFICATION_MEMBER_REACTIVATED",
          targetType: "VerificationOrganizationMember",
          targetId: member._id,
          afterState: { status: "ACTIVE" },
        },
      ],
      { session },
    );

    return member;
  });
};

const revokeMember = async (actorId, orgId, memberId, reason) => {
  const member = await VerificationOrganizationMember.findOne({
    _id: memberId,
    organizationId: orgId,
    isDeleted: { $ne: true },
  });

  if (!member) throw NOT_FOUND("Thành viên không tồn tại");

  const org = await VerificationOrganization.findById(orgId);

  if (
    org &&
    org.status === "ACTIVE" &&
    member.memberRole === "MANAGER" &&
    member.status === "ACTIVE"
  ) {
    const activeManagersCount =
      await VerificationOrganizationMember.countDocuments({
        organizationId: org._id,
        memberRole: "MANAGER",
        status: "ACTIVE",
        isDeleted: { $ne: true },
      });

    if (activeManagersCount <= 1) {
      throw new AppError(
        "Không thể thu hồi quyền của Trưởng nhóm xác minh duy nhất của tổ chức đang hoạt động.",
        "LAST_MANAGER_CANNOT_REVOKE",
        400,
      );
    }
  }

  member.status = "REVOKED";
  member.revokedAt = new Date();
  member.revokedBy = actorId;
  member.revocationReason = reason?.trim() || null;
  await member.save();

  // Concurrency-safe post-check: Ensure at least 1 active manager remains in active org
  if (org && org.status === "ACTIVE" && member.memberRole === "MANAGER") {
    const remainingManagers =
      await VerificationOrganizationMember.countDocuments({
        organizationId: org._id,
        memberRole: "MANAGER",
        status: "ACTIVE",
        isDeleted: { $ne: true },
      });
    if (remainingManagers < 1) {
      member.status = "ACTIVE";
      member.revokedAt = null;
      member.revokedBy = null;
      member.revocationReason = null;
      await member.save();
      throw new AppError(
        "Không thể thu hồi quyền của Trưởng nhóm xác minh duy nhất của tổ chức đang hoạt động (Phát hiện xung đột đồng thời).",
        "LAST_MANAGER_CANNOT_REVOKE",
        400,
      );
    }
  }

  // Invalidate previous tokens
  await Promise.all([
    User.findByIdAndUpdate(member.userId, { $inc: { tokenVersion: 1 } }),
    RefreshToken.updateMany(
      { userId: member.userId, revokedAt: null },
      { $set: { revokedAt: new Date() } },
    ),
  ]);

  await audit({
    actorAdminId: actorId,
    actorType: "ADMIN",
    action: "VERIFICATION_MEMBER_REVOKED",
    targetType: "VerificationOrganizationMember",
    targetId: member._id,
    afterState: {
      status: "REVOKED",
      revocationReason: member.revocationReason,
    },
  });

  return member;
};

/**
 * 9. Verifier Self-Service APIs (Strict Data Isolation)
 */
const getVerifierMe = async (userId) => {
  const user = await User.findById(userId)
    .select("email role status verifierProfile")
    .lean();
  if (!user || user.role !== "VERIFIER") {
    throw FORBIDDEN("Chỉ người dùng có vai trò VERIFIER mới có thể truy cập");
  }

  const member = await VerificationOrganizationMember.findOne({
    userId: user._id,
    isDeleted: { $ne: true },
  })
    .sort({ createdAt: -1 })
    .lean();

  if (!member) {
    return {
      user,
      member: null,
      organization: null,
      isOrgActive: false,
      isOrgSuspended: false,
    };
  }

  if (member.memberRole === "STAFF") {
    throw new AppError(STAFF_RETIRED_MESSAGE, "VERIFIER_STAFF_RETIRED", 403);
  }

  const organization = await VerificationOrganization.findById(
    member.organizationId,
  ).lean();
  const isOrgActive = organization?.status === "ACTIVE";
  const isOrgSuspended = organization?.status === "SUSPENDED";

  // If organization or member is NOT active, do NOT return internal data!
  let safeOrgData = null;
  if (organization) {
    if (isOrgActive && member.status === "ACTIVE") {
      safeOrgData = {
        id: organization._id,
        code: organization.code,
        name: organization.name,
        shortName: organization.shortName,
        type: organization.type,
        status: organization.status,
        email: organization.email,
        phone: organization.phone,
        address: organization.address,
        provinceName: organization.provinceName,
        representative: organization.representative,
      };
    } else {
      // Minimal info for suspended or inactive banner (no internal details)
      safeOrgData = {
        id: organization._id,
        code: organization.code,
        name: organization.name,
        status: organization.status,
        suspensionReason: organization.suspensionReason || null,
      };
    }
  }

  return {
    user,
    member: {
      id: member._id,
      memberRole: member.memberRole,
      position: member.position,
      status: member.status,
      joinedAt: member.joinedAt,
      suspendedAt: member.suspendedAt,
      suspensionReason: member.suspensionReason,
      revokedAt: member.revokedAt,
      revocationReason: member.revocationReason,
    },
    organization: safeOrgData,
    isOrgActive,
    isOrgSuspended,
  };
};

const getVerifierOrganization = async (userId) => {
  const member = await VerificationOrganizationMember.findOne({
    userId,
    status: "ACTIVE",
    isDeleted: { $ne: true },
  });

  if (!member) {
    throw FORBIDDEN(
      "Bạn không thuộc bất kỳ tổ chức xác minh nào hoặc quyền truy cập chưa được kích hoạt",
    );
  }

  const org = await VerificationOrganization.findById(
    member.organizationId,
  ).lean();
  if (!org || org.isDeleted) {
    throw NOT_FOUND("Tổ chức xác minh không tồn tại");
  }

  if (org.status !== "ACTIVE") {
    throw new AppError(
      `Tổ chức xác minh đang ở trạng thái ${org.status}.${org.suspensionReason ? ` Lý do: ${org.suspensionReason}` : ""}`,
      "ORGANIZATION_NOT_ACTIVE",
      403,
    );
  }

  return org;
};

const getVerifierMembers = async (userId) => {
  const member = await VerificationOrganizationMember.findOne({
    userId,
    status: "ACTIVE",
    isDeleted: { $ne: true },
  });

  if (!member) {
    throw FORBIDDEN("Bạn không thuộc bất kỳ tổ chức xác minh nào");
  }

  if (member.memberRole !== "MANAGER") {
    throw FORBIDDEN(
      "Chỉ Trưởng nhóm xác minh (MANAGER) mới có quyền xem danh sách nhân sự đơn vị",
    );
  }

  const org = await VerificationOrganization.findById(member.organizationId);
  if (!org || org.isDeleted || org.status !== "ACTIVE") {
    throw new AppError(
      "Tổ chức xác minh không ở trạng thái hoạt động",
      "ORGANIZATION_NOT_ACTIVE",
      403,
    );
  }

  return listMembers(member.organizationId, { page: 1, limit: 100 });
};

const getVerifierScopes = async (userId) => {
  const org = await getVerifierOrganization(userId);
  return (org.scopes || []).filter((s) => s.status === "ACTIVE");
};

module.exports = {
  listOrganizations,
  getOrganization,
  createOrganization,
  updateOrganization,
  submitForVerification,
  verifyQualification,
  activateOrganization,
  suspendOrganization,
  reactivateOrganization,
  deactivateOrganization,
  addScope,
  updateScope,
  deactivateScope,
  removeScope,
  addDocument,
  verifyDocument,
  listMembers,
  inviteMember,
  replaceManager,
  resendInvitation,
  validateInvitationToken,
  acceptInvitation,
  updateMemberRole,
  suspendMember,
  reactivateMember,
  revokeMember,
  getVerifierMe,
  getVerifierOrganization,
  getVerifierMembers,
  getVerifierScopes,
};
