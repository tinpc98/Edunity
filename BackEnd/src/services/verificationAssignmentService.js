const mongoose = require("mongoose");
const {
  VerificationAssignment,
  VerificationAssignmentBatch,
  VerificationOrganization,
  VerificationOrganizationMember,
  VerificationReport,
  ScholarshipApplication,
  ScholarshipCampaign,
  User,
} = require("../models");
const locationService = require("./locationService");
const { audit } = require("./auditService");
const { notify } = require("./notificationService");
const { AppError, FORBIDDEN, NOT_FOUND } = require("../utils/errors");
const { validationError, paged } = require("../utils/http");

class VerificationAssignmentService {
  /**
   * Generates atomic batch code in format VAB-YYYYMM-XXXX
   */
  async generateBatchCode() {
    const now = new Date();
    const yyyy = now.getFullYear();
    const mm = String(now.getMonth() + 1).padStart(2, "0");
    const prefix = `VAB-${yyyy}${mm}-`;
    const rand = Math.floor(1000 + Math.random() * 9000);
    return `${prefix}${rand}`;
  }

  /**
   * FIX 07: Validate required future deadlineAt when assigning verification dossiers
   */
  validateRequiredFutureDeadline(deadlineAt) {
    if (!deadlineAt) {
      throw validationError("Vui lòng chọn hạn hoàn thành thẩm định");
    }
    const parsed = new Date(deadlineAt);
    if (Number.isNaN(parsed.getTime())) {
      throw validationError("Hạn hoàn thành thẩm định không hợp lệ");
    }
    if (parsed.getTime() <= Date.now()) {
      throw validationError("Hạn hoàn thành thẩm định phải là thời gian trong tương lai");
    }
    return parsed;
  }

  /**
   * Checks whether an organization has at least one active MANAGER whose User account is also ACTIVE.
   */
  async hasActiveManager(organizationId) {
    const managers = await VerificationOrganizationMember.find({
      organizationId,
      memberRole: "MANAGER",
      status: "ACTIVE",
      isDeleted: false,
    }).select("userId").lean();

    if (!managers || managers.length === 0) return false;
    const userIds = managers.map((m) => m.userId);
    return Boolean(
      await User.exists({
        _id: { $in: userIds },
        status: "ACTIVE",
        isDeleted: { $ne: true },
      })
    );
  }

  /**
   * Returns set of organization IDs that have an active manager with an ACTIVE User account.
   */
  async getActiveManagerOrgIds(orgIds) {
    if (!Array.isArray(orgIds) || orgIds.length === 0) return new Set();
    const managers = await VerificationOrganizationMember.find({
      organizationId: { $in: orgIds },
      memberRole: "MANAGER",
      status: "ACTIVE",
      isDeleted: false,
    }).select("organizationId userId").lean();

    if (!managers || managers.length === 0) return new Set();
    const userIds = managers.map((m) => m.userId);
    const activeUsers = await User.find({
      _id: { $in: userIds },
      status: "ACTIVE",
      isDeleted: { $ne: true },
    }).select("_id").lean();

    const activeUserSet = new Set(activeUsers.map((u) => String(u._id)));
    const eligibleOrgIds = new Set();
    for (const m of managers) {
      if (activeUserSet.has(String(m.userId))) {
        eligibleOrgIds.add(String(m.organizationId));
      }
    }
    return eligibleOrgIds;
  }

  /**
   * Get assignment overview summary for a campaign.
   */
  async getAssignmentSummary(campaignId) {
    if (!mongoose.isValidObjectId(campaignId)) {
      throw validationError("campaignId không hợp lệ");
    }
    const campaign = await ScholarshipCampaign.findById(campaignId).select("title").lean();
    if (!campaign) throw NOT_FOUND("Chiến dịch không tồn tại");

    const [
      activeApplications,
      currentAssignments,
      unnormalizedCount,
      reports,
    ] = await Promise.all([
      ScholarshipApplication.find({ campaignId, status: { $nin: ["DRAFT", "WITHDRAWN"] } })
        .select("_id")
        .lean(),
      VerificationAssignment.find({ campaignId, isCurrent: true, isDeleted: false })
        .populate("organizationId", "name status")
        .lean(),
      ScholarshipApplication.countDocuments({
        campaignId,
        status: { $nin: ["DRAFT", "WITHDRAWN"] },
        $or: [
          { "applicantInfo.residenceProvinceCode": { $in: [null, ""] } },
          { "applicantInfo.residenceWardCode": { $in: [null, ""] } },
        ],
      }),
      VerificationReport.find({ campaignId, isCurrent: true, isDeleted: false })
        .select("applicationId handoverStatus")
        .lean(),
    ]);

    const totalRegistered = activeApplications.length;
    const coveredAppIds = new Set([
      ...currentAssignments.map((a) => String(a.applicationId)),
      ...reports
        .filter((r) => ["SUBMITTED_TO_ADMIN", "ADMIN_ACCEPTED", "ADMIN_REVISION_REQUIRED"].includes(r.handoverStatus))
        .map((r) => String(r.applicationId)),
    ]);
    const assignedCount = currentAssignments.length;
    const unassignedCount = activeApplications.filter((a) => !coveredAppIds.has(String(a._id))).length;

    let receivedByOrgCount = 0;
    let assignedToStaffCount = 0;
    let receivedByStaffCount = 0;
    let needsReallocationCount = 0;

    for (const a of currentAssignments) {
      if (a.status === "RECEIVED_BY_ORGANIZATION") receivedByOrgCount++;
      if (a.status === "ASSIGNED_TO_STAFF") assignedToStaffCount++;
      if (a.status === "RECEIVED_BY_STAFF") receivedByStaffCount++;

      // If assigned unit is SUSPENDED or INACTIVE, flag as needing reallocation
      if (!a.organizationId || a.organizationId.status === "SUSPENDED" || a.organizationId.status === "INACTIVE") {
        needsReallocationCount++;
      }
    }

    return {
      campaignId,
      campaignTitle: campaign.title,
      totalRegistered,
      unassignedCount,
      assignedCount,
      unnormalizedCount,
      receivedByOrgCount,
      assignedToStaffCount,
      receivedByStaffCount,
      needsReallocationCount,
    };
  }

  /**
   * Groups campaign applications by residence location (Province & Ward).
   */
  async getAssignmentGroups(campaignId) {
    if (!mongoose.isValidObjectId(campaignId)) {
      throw validationError("campaignId không hợp lệ");
    }

    // Fetch all active applications in campaign
    const applications = await ScholarshipApplication.find({
      campaignId,
      status: { $ne: "WITHDRAWN" },
    })
      .select("_id applicationCode applicantInfo schoolInfo status submittedAt")
      .lean();

    // Fetch all active current assignments
    const currentAssignments = await VerificationAssignment.find({
      campaignId,
      isCurrent: true,
      isDeleted: false,
    })
      .populate("organizationId", "name code")
      .lean();

    const assignmentByAppId = new Map();
    for (const a of currentAssignments) {
      assignmentByAppId.set(String(a.applicationId), a);
    }

    // Fetch active qualified organizations with active managers whose User account is ACTIVE
    const activeOrgs = await VerificationOrganization.find({
      status: "ACTIVE",
      qualificationVerified: true,
      isDeleted: false,
    }).lean();

    const orgIds = activeOrgs.map((o) => o._id);
    const eligibleOrgIdsSet = await this.getActiveManagerOrgIds(orgIds);
    const eligibleOrgs = activeOrgs.filter((o) => eligibleOrgIdsSet.has(String(o._id)));

    // Grouping map: key = `${pCode}_${wCode}`
    const groupMap = new Map();
    const unnormalizedApps = [];

    for (const app of applications) {
      const pCode = app.applicantInfo?.residenceProvinceCode;
      const wCode = app.applicantInfo?.residenceWardCode;
      const assignment = assignmentByAppId.get(String(app._id));

      if (!pCode || !wCode) {
        unnormalizedApps.push({
          ...app,
          assignment: assignment || null,
        });
        continue;
      }

      const key = `${pCode}_${wCode}`;
      if (!groupMap.has(key)) {
        groupMap.set(key, {
          provinceCode: pCode,
          provinceName: app.applicantInfo?.residenceProvinceName || pCode,
          wardCode: wCode,
          wardName: app.applicantInfo?.residenceWardName || wCode,
          applications: [],
          totalCount: 0,
          unassignedCount: 0,
          assignedCount: 0,
          assignedOrganizations: new Map(),
        });
      }

      const g = groupMap.get(key);
      g.applications.push({
        ...app,
        assignment: assignment || null,
      });
      g.totalCount++;
      if (assignment) {
        g.assignedCount++;
        const orgIdStr = String(assignment.organizationId._id || assignment.organizationId);
        const orgName = assignment.organizationId.name || "Đơn vị";
        g.assignedOrganizations.set(orgIdStr, orgName);
      } else {
        g.unassignedCount++;
      }
    }

    // Convert map to list and attach partner suggestions
    const groups = [];
    for (const [key, g] of groupMap.entries()) {
      // Find matching partners: RESIDENCE scope with exact province and (ENTIRE_PROVINCE or ward match)
      const matchedPartners = eligibleOrgs.filter((org) => {
        return (org.scopes || []).some((scope) => {
          if (scope.status !== "ACTIVE") return false;
          if (scope.isManualAssignmentOnly) return false;
          if (scope.scopeType !== "RESIDENCE") return false;
          if (scope.provinceCode !== g.provinceCode) return false;
          if (scope.coverage === "ENTIRE_PROVINCE") return true;
          return Boolean(g.wardCode && Array.isArray(scope.wardCodes) && scope.wardCodes.includes(g.wardCode));
        });
      }).map((o) => ({
        id: o._id,
        name: o.name,
        code: o.code,
        type: o.type,
      }));

      groups.push({
        groupKey: key,
        provinceCode: g.provinceCode,
        provinceName: g.provinceName,
        wardCode: g.wardCode,
        wardName: g.wardName,
        totalCount: g.totalCount,
        unassignedCount: g.unassignedCount,
        assignedCount: g.assignedCount,
        assignedOrganizations: Array.from(g.assignedOrganizations.entries()).map(([id, name]) => ({ id, name })),
        suitablePartners: matchedPartners,
        applicationIds: g.applications.map((a) => a._id),
      });
    }

    // Unnormalized group
    let unnormalizedGroup = null;
    if (unnormalizedApps.length > 0) {
      const assignedUnnorm = unnormalizedApps.filter((a) => Boolean(a.assignment)).length;
      unnormalizedGroup = {
        groupKey: "UNNORMALIZED",
        provinceCode: null,
        provinceName: "Chưa xác định",
        wardCode: null,
        wardName: "Chưa xác định",
        isUnnormalized: true,
        totalCount: unnormalizedApps.length,
        unassignedCount: unnormalizedApps.length - assignedUnnorm,
        assignedCount: assignedUnnorm,
        suitablePartners: [],
        applicationIds: unnormalizedApps.map((a) => a._id),
      };
    }

    return {
      groups,
      unnormalizedGroup,
      totalGroups: groups.length + (unnormalizedGroup ? 1 : 0),
    };
  }

  /**
   * Get suggestions for specific applications or location
   */
  async getAssignmentSuggestions(campaignId, { applicationIds = [], provinceCode, wardCode } = {}) {
    if (!mongoose.isValidObjectId(campaignId)) {
      throw validationError("campaignId không hợp lệ");
    }

    let targetProvince = provinceCode;
    let targetWard = wardCode;
    let targetSchoolName = null;

    if (applicationIds.length > 0) {
      const firstApp = await ScholarshipApplication.findById(applicationIds[0])
        .select("applicantInfo schoolInfo")
        .lean();
      if (firstApp?.applicantInfo) {
        if (!targetProvince) targetProvince = firstApp.applicantInfo.residenceProvinceCode;
        if (!targetWard) targetWard = firstApp.applicantInfo.residenceWardCode;
      }
      if (firstApp?.schoolInfo?.schoolName) {
        targetSchoolName = String(firstApp.schoolInfo.schoolName).trim();
      }
    }

    const normalizeText = (s) =>
      String(s || "")
        .normalize("NFD")
        .replace(/[\u0300-\u036f]/g, "")
        .toLowerCase()
        .replace(/\s+/g, " ")
        .trim();
    const normalizedSchool = targetSchoolName ? normalizeText(targetSchoolName) : "";

    const allOrgs = await VerificationOrganization.find({
      isDeleted: { $ne: true },
    }).lean();

    const allOrgIds = allOrgs.map((o) => o._id);
    const eligibleOrgIdsSet = await this.getActiveManagerOrgIds(allOrgIds);

    const activeOrgs = allOrgs.filter(
      (o) => o.status === "ACTIVE" && o.qualificationVerified === true,
    );
    const eligibleOrgs = activeOrgs.filter((o) => eligibleOrgIdsSet.has(String(o._id)));

    // Load active assignments count per org for load balancing suggestion
    const activeCounts = await VerificationAssignment.aggregate([
      { $match: { isCurrent: true, isDeleted: false, organizationId: { $in: eligibleOrgs.map((o) => o._id) } } },
      { $group: { _id: "$organizationId", count: { $sum: 1 } } },
    ]);
    const loadMap = new Map(activeCounts.map((c) => [String(c._id), c.count]));

    const findMatchingScope = (org) =>
      (org.scopes || []).find((s) => {
        if (s.status !== "ACTIVE" || s.isManualAssignmentOnly) return false;
        if (s.scopeType === "RESIDENCE" && targetProvince) {
          if (s.provinceCode !== targetProvince) return false;
          if (s.coverage === "ENTIRE_PROVINCE") return true;
          return Boolean(targetWard && Array.isArray(s.wardCodes) && s.wardCodes.includes(targetWard));
        }
        if (s.scopeType === "SCHOOL" && normalizedSchool) {
          const names = Array.isArray(s.schoolNames) ? s.schoolNames : [];
          return names.some((n) => {
            const norm = normalizeText(n);
            return norm && (norm === normalizedSchool || norm.includes(normalizedSchool) || normalizedSchool.includes(norm));
          });
        }
        return false;
      });

    const matches = [];
    for (const org of eligibleOrgs) {
      const matchingScope = findMatchingScope(org);
      if (matchingScope) {
        const reason =
          matchingScope.scopeType === "SCHOOL"
            ? `Phụ trách trường học (${targetSchoolName})`
            : matchingScope.coverage === "ENTIRE_PROVINCE"
            ? `Phụ trách toàn tỉnh (${matchingScope.provinceName || targetProvince})`
            : `Phụ trách địa bàn (${matchingScope.provinceName || targetProvince}${targetWard ? ` - mã xã/phường ${targetWard}` : ""})`;
        matches.push({
          id: org._id,
          name: org.name,
          code: org.code,
          type: org.type,
          matchedScopeId: matchingScope._id,
          scopeType: matchingScope.scopeType,
          coverage: matchingScope.coverage,
          activeAssignmentsCount: loadMap.get(String(org._id)) || 0,
          reason,
        });
      }
    }

    // Build exact reasons for ineligible / non-matching orgs so Admin knows why they cannot be selected
    const matchedIds = new Set(matches.map((m) => String(m.id)));
    const ORG_STATUS_VN = {
      DRAFT: "Bản nháp (chưa kích hoạt)",
      PENDING_VERIFICATION: "Chờ kích hoạt",
      SUSPENDED: "Đang tạm đình chỉ",
      INACTIVE: "Đã ngừng hoạt động",
    };
    const ineligibleReasons = allOrgs
      .filter((o) => !matchedIds.has(String(o._id)))
      .map((org) => {
        const reasons = [];
        if (org.status !== "ACTIVE") {
          reasons.push(`Trạng thái đơn vị: ${ORG_STATUS_VN[org.status] || org.status}`);
        }
        if (!org.qualificationVerified) {
          reasons.push("Chưa được Admin xác nhận chấp thuận hoạt động");
        }
        if (!eligibleOrgIdsSet.has(String(org._id))) {
          reasons.push("Chưa có tài khoản người phụ trách (MANAGER) đang hoạt động");
        }
        if (!findMatchingScope(org)) {
          reasons.push("Phạm vi phụ trách chưa bao gồm địa phương cư trú hoặc trường học của học sinh");
        }
        return {
          id: org._id,
          name: org.name,
          code: org.code,
          status: org.status,
          reasons,
        };
      })
      .slice(0, 10);

    // Sort by active workload ascending
    matches.sort((a, b) => a.activeAssignmentsCount - b.activeAssignmentsCount);

    return {
      targetProvince,
      targetWard,
      targetSchoolName,
      matches,
      ineligibleReasons,
      totalMatches: matches.length,
      hasMatch: matches.length > 0,
    };
  }

  /**
   * Preview bulk assignment before execution.
   */
  async previewBulkAssignment(campaignId, { applicationIds = [], organizationId, deadlineAt } = {}) {
    if (!mongoose.isValidObjectId(campaignId)) throw validationError("campaignId không hợp lệ");
    if (!mongoose.isValidObjectId(organizationId)) throw validationError("organizationId không hợp lệ");
    if (!Array.isArray(applicationIds) || applicationIds.length === 0) {
      throw validationError("Vui lòng chọn ít nhất 1 hồ sơ để phân công");
    }
    const validatedDeadline = this.validateRequiredFutureDeadline(deadlineAt);

    const org = await VerificationOrganization.findById(organizationId).lean();
    if (!org || org.isDeleted) throw NOT_FOUND("Tổ chức không tồn tại");
    if (org.status !== "ACTIVE") {
      throw validationError(`Tổ chức đang ở trạng thái '${org.status}', không thể tiếp nhận hồ sơ`);
    }
    if (!org.qualificationVerified) {
      throw validationError("Tư cách pháp lý của tổ chức chưa được Admin xác nhận (chưa đạt điều kiện tiếp nhận hồ sơ)");
    }

    const managerActive = await this.hasActiveManager(organizationId);
    if (!managerActive) {
      throw validationError("Tổ chức không có Trưởng nhóm (MANAGER) với tài khoản người dùng đang hoạt động để tiếp nhận phân công");
    }

    // Load applications
    const apps = await ScholarshipApplication.find({
      _id: { $in: applicationIds },
      campaignId,
    }).select("_id applicationCode applicantInfo schoolInfo status").lean();

    const existingCurrentAssignments = await VerificationAssignment.find({
      applicationId: { $in: applicationIds },
      isCurrent: true,
      isDeleted: false,
    }).populate("organizationId", "name code").lean();

    const currentMap = new Map(existingCurrentAssignments.map((a) => [String(a.applicationId), a]));

    const previewItems = [];
    let validCount = 0;
    let alreadyAssignedCount = 0;
    let invalidCount = 0;

    for (const app of apps) {
      const existing = currentMap.get(String(app._id));
      if (existing) {
        alreadyAssignedCount++;
        previewItems.push({
          applicationId: app._id,
          applicationCode: app.applicationCode,
          studentName: app.applicantInfo?.fullName || "Chưa cập nhật",
          status: "ALREADY_ASSIGNED",
          currentOrganization: existing.organizationId?.name || "Đơn vị khác",
          canAssign: false,
        });
      } else if (app.status === "WITHDRAWN" || app.status === "REJECTED") {
        invalidCount++;
        previewItems.push({
          applicationId: app._id,
          applicationCode: app.applicationCode,
          studentName: app.applicantInfo?.fullName || "Chưa cập nhật",
          status: "INVALID_STATUS",
          reason: `Hồ sơ đang ở trạng thái ${app.status}`,
          canAssign: false,
        });
      } else {
        validCount++;
        previewItems.push({
          applicationId: app._id,
          applicationCode: app.applicationCode,
          studentName: app.applicantInfo?.fullName || "Chưa cập nhật",
          status: "VALID",
          canAssign: true,
        });
      }
    }

    return {
      organization: {
        id: org._id,
        name: org.name,
        code: org.code,
        type: org.type,
      },
      deadlineAt: validatedDeadline,
      requestedCount: applicationIds.length,
      validCount,
      alreadyAssignedCount,
      invalidCount,
      previewItems,
    };
  }

  /**
   * Execute bulk assignment with full concurrency & idempotency protection.
   */
  async executeBulkAssignment(adminId, campaignId, {
    applicationIds = [],
    organizationId,
    deadlineAt,
    assignmentMethod = "BULK_SELECTION",
    idempotencyKey,
  } = {}) {
    if (!mongoose.isValidObjectId(campaignId)) throw validationError("campaignId không hợp lệ");
    const targetCampaign = await ScholarshipCampaign.findById(campaignId).select("verificationWorkflow").lean();
    if (targetCampaign && (targetCampaign.verificationWorkflow || "ORGANIZATION_BASED") === "ORGANIZATION_BASED") {
      throw new AppError(
        "Chiến dịch này áp dụng hình thức nhà trường đề cử. Không phân công hồ sơ tự ứng tuyển theo quy trình cũ.",
        "LEGACY_ASSIGNMENT_DISABLED",
        403
      );
    }
    if (!mongoose.isValidObjectId(organizationId)) throw validationError("organizationId không hợp lệ");
    if (!Array.isArray(applicationIds) || applicationIds.length === 0) {
      throw validationError("Vui lòng chọn ít nhất 1 hồ sơ để phân công");
    }
    const validatedDeadline = this.validateRequiredFutureDeadline(deadlineAt);

    // Idempotency check: if key already executed, return cached batch or reject conflict
    if (idempotencyKey) {
      const existingBatch = await VerificationAssignmentBatch.findOne({ idempotencyKey }).lean();
      if (existingBatch) {
        const sameOrg = String(existingBatch.organizationId) === String(organizationId);
        const sameCampaign = String(existingBatch.campaignId) === String(campaignId);
        const existingAppIds = (existingBatch.results || []).map((r) => String(r.applicationId)).sort();
        const incomingAppIds = [...applicationIds].map((id) => String(id)).sort();
        const sameApps =
          existingAppIds.length === incomingAppIds.length &&
          existingAppIds.every((id, idx) => id === incomingAppIds[idx]);

        if (!sameOrg || !sameCampaign || !sameApps) {
          throw new AppError(
            "Idempotency conflict: key already used with different payload or context",
            "IDEMPOTENCY_CONFLICT",
            409
          );
        }
        if (existingBatch.status === "PROCESSING") {
          throw new AppError("Yêu cầu phân công đang được xử lý", "IDEMPOTENCY_PROCESSING", 409);
        }
        return existingBatch;
      }
    }

    const org = await VerificationOrganization.findById(organizationId);
    if (!org || org.isDeleted) throw NOT_FOUND("Tổ chức không tồn tại");
    if (org.status !== "ACTIVE") {
      throw validationError(`Tổ chức đang ở trạng thái '${org.status}', không thể tiếp nhận hồ sơ`);
    }
    if (!org.qualificationVerified) {
      throw validationError("Tư cách pháp lý của tổ chức chưa được Admin xác nhận");
    }

    const managerActive = await this.hasActiveManager(organizationId);
    if (!managerActive) {
      throw validationError("Tổ chức không có Trưởng nhóm (MANAGER) với tài khoản người dùng đang hoạt động để tiếp nhận phân công");
    }

    const campaign = await ScholarshipCampaign.findById(campaignId);
    if (!campaign || campaign.isDeleted) throw NOT_FOUND("Chiến dịch không tồn tại");

    const batchCode = await this.generateBatchCode();

    const session = await mongoose.startSession();
    let batch;
    try {
      await session.withTransaction(async () => {
        // Double check org active under session
        const liveOrg = await VerificationOrganization.findById(organizationId).session(session);
        if (!liveOrg || liveOrg.status !== "ACTIVE") {
          throw validationError("Tổ chức xác minh không ở trạng thái ACTIVE tại thời điểm ghi dữ liệu");
        }

        const validApps = await ScholarshipApplication.find({
          _id: { $in: applicationIds },
          campaignId,
          status: { $ne: "WITHDRAWN" },
        }).session(session);

        const results = [];
        let succeededCount = 0;
        let skippedCount = 0;
        let failedCount = 0;

        const assignmentsToCreate = [];

        for (const app of validApps) {
          // Check if application already has active current assignment
          const activeCurrent = await VerificationAssignment.findOne({
            applicationId: app._id,
            isCurrent: true,
            isDeleted: false,
          }).session(session);

          if (activeCurrent) {
            skippedCount++;
            results.push({
              applicationId: app._id,
              status: "SKIPPED",
              reason: "Hồ sơ đã được phân công cho đơn vị khác",
              assignmentId: activeCurrent._id,
            });
            continue;
          }

          // Match scope if available (RESIDENCE or SCHOOL)
          let matchedScopeId = null;
          let scopeSnapshot = null;
          const pCode = app.applicantInfo?.residenceProvinceCode;
          const wCode = app.applicantInfo?.residenceWardCode;
          const sName = String(app.schoolInfo?.schoolName || "")
            .normalize("NFD")
            .replace(/[\u0300-\u036f]/g, "")
            .toLowerCase()
            .replace(/\s+/g, " ")
            .trim();

          const scope = (liveOrg.scopes || []).find((s) => {
            if (s.status !== "ACTIVE" || s.isManualAssignmentOnly) return false;
            if (s.scopeType === "RESIDENCE" && pCode && s.provinceCode === pCode) {
              if (s.coverage === "ENTIRE_PROVINCE") return true;
              return Boolean(wCode && Array.isArray(s.wardCodes) && s.wardCodes.includes(wCode));
            }
            if (s.scopeType === "SCHOOL" && sName) {
              return (s.schoolNames || []).some((n) => {
                const norm = String(n || "")
                  .normalize("NFD")
                  .replace(/[\u0300-\u036f]/g, "")
                  .toLowerCase()
                  .replace(/\s+/g, " ")
                  .trim();
                return norm && (norm === sName || norm.includes(sName) || sName.includes(norm));
              });
            }
            return false;
          });
          if (scope) {
            matchedScopeId = scope._id;
            scopeSnapshot = {
              scopeType: scope.scopeType,
              coverage: scope.coverage,
              provinceCode: scope.provinceCode,
              wardCodes: scope.wardCodes,
              schoolNames: scope.schoolNames,
            };
          }

          assignmentsToCreate.push({
            campaignId,
            applicationId: app._id,
            organizationId,
            assignedByUserId: adminId,
            assignedAt: new Date(),
            deadlineAt: validatedDeadline,
            status: "ASSIGNED_TO_ORGANIZATION",
            isCurrent: true,
            assignmentMethod,
            matchedScopeId,
            scopeSnapshot,
          });
        }

        // Insert assignments
        let insertedAssignments = [];
        if (assignmentsToCreate.length > 0) {
          insertedAssignments = await VerificationAssignment.insertMany(assignmentsToCreate, { session });
          succeededCount = insertedAssignments.length;

          insertedAssignments.forEach((created) => {
            results.push({
              applicationId: created.applicationId,
              status: "SUCCESS",
              assignmentId: created._id,
            });
          });
        }

        // Account for any applicationIds not found in DB
        const foundAppIds = new Set(validApps.map((a) => String(a._id)));
        for (const reqId of applicationIds) {
          if (!foundAppIds.has(String(reqId))) {
            failedCount++;
            results.push({
              applicationId: reqId,
              status: "FAILED",
              reason: "Không tìm thấy hồ sơ hoặc hồ sơ đã bị rút",
            });
          }
        }

        const overallStatus =
          succeededCount === applicationIds.length
            ? "COMPLETED"
            : succeededCount > 0
            ? "PARTIAL"
            : "FAILED";

        [batch] = await VerificationAssignmentBatch.create(
          [
            {
              batchCode,
              campaignId,
              organizationId,
              assignedBy: adminId,
              assignedAt: new Date(),
              assignmentMethod,
              requestedCount: applicationIds.length,
              succeededCount,
              skippedCount,
              failedCount,
              deadlineAt: validatedDeadline,
              status: overallStatus,
              idempotencyKey: idempotencyKey || null,
              results,
            },
          ],
          { session }
        );

        // Update batchId reference on inserted assignments
        if (insertedAssignments.length > 0) {
          const ids = insertedAssignments.map((a) => a._id);
          await VerificationAssignment.updateMany(
            { _id: { $in: ids } },
            { $set: { assignmentBatchId: batch._id } },
            { session }
          );
        }

        await audit({
          actorAdminId: adminId,
          actorType: "ADMIN",
          action: "VERIFICATION_ASSIGNMENT_BULK_EXECUTED",
          targetType: "VerificationAssignmentBatch",
          targetId: batch._id,
          afterState: {
            batchCode,
            campaignId,
            organizationId,
            succeededCount,
            skippedCount,
            failedCount,
          },
        });
      });
    } finally {
      await session.endSession();
    }

    // Failsafe notifications for bulk assignment
    try {
      if (batch && batch.succeededCount > 0) {
        const managers = await VerificationOrganizationMember.find({
          organizationId,
          memberRole: "MANAGER",
          status: "ACTIVE",
          isDeleted: false,
        }).select("userId").lean();
        for (const mgr of managers) {
          await notify(
            mgr.userId,
            "Đợt phân công hồ sơ mới",
            `Đơn vị của bạn vừa tiếp nhận đợt phân công ${batch.batchCode} gồm ${batch.succeededCount} hồ sơ thẩm định.`,
            "VERIFICATION_ASSIGNMENT_RECEIVED",
            { dedupeKey: `assign_batch_${batch._id}_${mgr.userId}` }
          );
        }
      }
    } catch {
      // Failsafe notification error does not break bulk assignment
    }

    return batch.toObject();
  }

  /**
   * Transfer assignment from current organization to another.
   */
  async transferAssignment(adminId, assignmentId, { newOrganizationId, transferReason } = {}) {
    if (!mongoose.isValidObjectId(assignmentId)) throw validationError("assignmentId không hợp lệ");
    if (!mongoose.isValidObjectId(newOrganizationId)) throw validationError("newOrganizationId không hợp lệ");
    if (!transferReason || typeof transferReason !== "string" || transferReason.trim().length === 0) {
      throw validationError("Lý do điều chuyển (transferReason) là bắt buộc");
    }

    const currentAssignment = await VerificationAssignment.findById(assignmentId);
    if (!currentAssignment || currentAssignment.isDeleted) throw NOT_FOUND("Phân công không tồn tại");
    if (!currentAssignment.isCurrent) {
      throw validationError("Phân công này đã bị đóng hoặc đã được điều chuyển trước đó");
    }

    // Check if application is part of an active locked/completed award batch
    const activeBatches = await mongoose.model("ScholarshipAwardBatch").find({
      status: { $in: ["LOCKED", "READY_FOR_DISBURSEMENT", "PROCESSING", "COMPLETED", "PARTIALLY_COMPLETED"] },
      isDeleted: false,
    }).select("_id batchCode status").lean();

    if (activeBatches.length > 0) {
      const activeBatchIds = activeBatches.map((b) => b._id);
      const activeBatchItem = await mongoose.model("ScholarshipAwardBatchItem").findOne({
        applicationId: currentAssignment.applicationId,
        batchId: { $in: activeBatchIds },
      });
      if (activeBatchItem) {
        const batch = activeBatches.find((b) => b._id.toString() === activeBatchItem.batchId.toString());
        throw validationError(
          `Hồ sơ này đã được chốt trong đợt xét chọn ${batch?.batchCode || ""} (${batch?.status || ""}). Không thể điều chuyển phân công.`
        );
      }
    }

    if (String(currentAssignment.organizationId) === String(newOrganizationId)) {
      throw validationError("Không thể điều chuyển về chính tổ chức đang phụ trách hiện tại");
    }

    const newOrg = await VerificationOrganization.findById(newOrganizationId);
    if (!newOrg || newOrg.isDeleted) throw NOT_FOUND("Tổ chức mới không tồn tại");
    if (newOrg.status !== "ACTIVE") {
      throw validationError(`Tổ chức mới đang ở trạng thái '${newOrg.status}', không thể tiếp nhận`);
    }
    if (!newOrg.qualificationVerified) {
      throw validationError("Tư cách pháp lý của tổ chức mới chưa được Admin xác nhận");
    }

    const managerActive = await this.hasActiveManager(newOrganizationId);
    if (!managerActive) {
      throw validationError("Tổ chức mới không có Trưởng nhóm (MANAGER) với tài khoản người dùng đang hoạt động");
    }

    const session = await mongoose.startSession();
    let newAssignment;
    try {
      await session.withTransaction(async () => {
        // Mark old assignment as TRANSFERRED and isCurrent = false
        currentAssignment.isCurrent = false;
        currentAssignment.status = "TRANSFERRED";
        currentAssignment.transferReason = transferReason.trim();
        await currentAssignment.save({ session });

        // Create new active current assignment
        [newAssignment] = await VerificationAssignment.create(
          [
            {
              campaignId: currentAssignment.campaignId,
              applicationId: currentAssignment.applicationId,
              organizationId: newOrganizationId,
              assignedByUserId: adminId,
              assignedAt: new Date(),
              deadlineAt: currentAssignment.deadlineAt,
              status: "ASSIGNED_TO_ORGANIZATION",
              isCurrent: true,
              assignmentMethod: "MANUAL",
              assignmentReason: `Điều chuyển từ đơn vị cũ: ${transferReason.trim()}`,
              previousAssignmentId: currentAssignment._id,
            },
          ],
          { session }
        );

        await audit({
          actorAdminId: adminId,
          actorType: "ADMIN",
          action: "VERIFICATION_ASSIGNMENT_TRANSFERRED",
          targetType: "VerificationAssignment",
          targetId: newAssignment._id,
          afterState: {
            oldAssignmentId: currentAssignment._id,
            oldOrgId: currentAssignment.organizationId,
            newOrgId: newOrganizationId,
            transferReason,
          },
        });
      });
    } finally {
      await session.endSession();
    }

    // Failsafe notifications for transfer
    try {
      const managers = await VerificationOrganizationMember.find({
        organizationId: newOrganizationId,
        memberRole: "MANAGER",
        status: "ACTIVE",
        isDeleted: false,
      }).select("userId").lean();
      for (const mgr of managers) {
        await notify(
          mgr.userId,
          "Hồ sơ điều chuyển mới",
          `Đơn vị của bạn vừa được tiếp nhận hồ sơ thẩm định được điều chuyển từ đơn vị khác.`,
          "VERIFICATION_ASSIGNMENT_TRANSFERRED",
          { dedupeKey: `transfer_newmgr_${newAssignment._id}_${mgr.userId}` }
        );
      }
    } catch {
      // Failsafe
    }

    return newAssignment.toObject();
  }

  /**
   * Revoke an active assignment, returning dossier to unassigned queue.
   */
  async revokeAssignment(adminId, assignmentId, { revocationReason } = {}) {
    if (!mongoose.isValidObjectId(assignmentId)) throw validationError("assignmentId không hợp lệ");
    if (!revocationReason || typeof revocationReason !== "string" || revocationReason.trim().length === 0) {
      throw validationError("Lý do thu hồi (revocationReason) là bắt buộc");
    }

    const assignment = await VerificationAssignment.findById(assignmentId);
    if (!assignment || assignment.isDeleted) throw NOT_FOUND("Phân công không tồn tại");
    if (!assignment.isCurrent) {
      throw validationError("Phân công này đã bị đóng hoặc đã bị thu hồi trước đó");
    }

    // Check if application is part of an active locked/completed award batch
    const activeBatches = await mongoose.model("ScholarshipAwardBatch").find({
      status: { $in: ["LOCKED", "READY_FOR_DISBURSEMENT", "PROCESSING", "COMPLETED", "PARTIALLY_COMPLETED"] },
      isDeleted: false,
    }).select("_id batchCode status").lean();

    if (activeBatches.length > 0) {
      const activeBatchIds = activeBatches.map((b) => b._id);
      const activeBatchItem = await mongoose.model("ScholarshipAwardBatchItem").findOne({
        applicationId: assignment.applicationId,
        batchId: { $in: activeBatchIds },
      });
      if (activeBatchItem) {
        const batch = activeBatches.find((b) => b._id.toString() === activeBatchItem.batchId.toString());
        throw validationError(
          `Hồ sơ này đã được chốt trong đợt xét chọn ${batch?.batchCode || ""} (${batch?.status || ""}). Không thể thu hồi phân công.`
        );
      }
    }

    const session = await mongoose.startSession();
    try {
      await session.withTransaction(async () => {
        assignment.isCurrent = false;
        assignment.status = "REVOKED";
        assignment.revocationReason = revocationReason.trim();
        assignment.revokedBy = adminId;
        assignment.revokedAt = new Date();
        await assignment.save({ session });

        await audit({
          actorAdminId: adminId,
          actorType: "ADMIN",
          action: "VERIFICATION_ASSIGNMENT_REVOKED",
          targetType: "VerificationAssignment",
          targetId: assignment._id,
          afterState: {
            organizationId: assignment.organizationId,
            applicationId: assignment.applicationId,
            revocationReason,
          },
        });
      });
    } finally {
      await session.endSession();
    }

    // Failsafe notification
    try {
      const managers = await VerificationOrganizationMember.find({
        organizationId: assignment.organizationId,
        memberRole: "MANAGER",
        status: "ACTIVE",
        isDeleted: false,
      }).select("userId").lean();
      for (const mgr of managers) {
        await notify(
          mgr.userId,
          "Hồ sơ đã bị thu hồi",
          `Hồ sơ thẩm định tại đơn vị của bạn đã bị thu hồi bởi Admin. Lý do: ${revocationReason.trim()}`,
          "VERIFICATION_ASSIGNMENT_REVOKED",
          { dedupeKey: `revoke_mgr_${assignment._id}_${mgr.userId}` }
        );
      }
    } catch {
      // Failsafe
    }

    return assignment.toObject();
  }

  /**
   * Admin lists assignments for a campaign with pagination and filters.
   */
  async adminListAssignments(campaignId, query = {}, paging = { skip: 0, pageSize: 20 }) {
    if (!mongoose.isValidObjectId(campaignId)) throw validationError("campaignId không hợp lệ");
    const filter = { campaignId, isDeleted: false };

    if (query.isCurrent !== undefined) {
      filter.isCurrent = query.isCurrent === "true" || query.isCurrent === true;
    } else {
      filter.isCurrent = true;
    }

    if (query.organizationId && mongoose.isValidObjectId(query.organizationId)) {
      filter.organizationId = query.organizationId;
    }

    if (query.status) {
      filter.status = query.status;
    }

    const [items, total] = await Promise.all([
      VerificationAssignment.find(filter)
        .sort({ assignedAt: -1 })
        .skip(paging.skip)
        .limit(paging.pageSize)
        .populate("organizationId", "name code type")
        .populate({
          path: "assignedMembershipId",
          select: "memberRole userId",
          populate: { path: "userId", select: "fullName verifierProfile.fullName email" },
        })
        .populate({
          path: "applicationId",
          select: "applicationCode applicantInfo schoolInfo status submittedAt",
        })
        .lean(),
      VerificationAssignment.countDocuments(filter),
    ]);

    const itemIds = items.map((i) => i._id);
    const reports = itemIds.length > 0
      ? await VerificationReport.find({
          assignmentId: { $in: itemIds },
          isCurrent: true,
          isDeleted: false,
        })
          .select("assignmentId verificationStatus handoverStatus approvedConclusion approvedPriorityScore approvedAt")
          .lean()
      : [];
    const reportByAssignment = new Map(reports.map((r) => [String(r.assignmentId), r]));

    const nowMs = Date.now();
    const enrichedItems = items.map((item) => {
      const app = item.applicationId || {};
      const rep = reportByAssignment.get(String(item._id)) || null;
      const staffUser = item.assignedMembershipId?.userId;
      const isOverdue = Boolean(
        item.deadlineAt &&
          rep?.verificationStatus !== "MANAGER_APPROVED" &&
          new Date(item.deadlineAt).getTime() < nowMs
      );
      return {
        ...item,
        applicationCode: app.applicationCode || null,
        studentName: app.applicantInfo?.fullName || "Chưa cập nhật",
        gradeLevel: app.schoolInfo?.gradeLevel || null,
        schoolName: app.schoolInfo?.schoolName || null,
        residenceProvinceName: app.applicantInfo?.residenceProvinceName || null,
        residenceWardName: app.applicantInfo?.residenceWardName || null,
        assignedStaff: item.assignedMembershipId
          ? {
              membershipId: item.assignedMembershipId._id,
              fullName: staffUser?.verifierProfile?.fullName || staffUser?.fullName || "Nhân sự",
            }
          : null,
        verificationStatus: rep?.verificationStatus || "NOT_STARTED",
        handoverStatus: rep?.handoverStatus || "NOT_SUBMITTED",
        approvedConclusion: rep?.approvedConclusion || null,
        approvedPriorityScore: rep?.approvedPriorityScore ?? null,
        isOverdue,
      };
    });

    return paged(enrichedItems, total, paging);
  }

  // ======================== VERIFIER OPERATIONS ========================

  /**
   * Verifier platform queries assignments strictly isolated to their unit and role.
   */
  async verifierGetAssignments(verifierUser, member, query = {}, paging = { skip: 0, pageSize: 20 }) {
    const filter = {
      organizationId: member.organizationId,
      isCurrent: true,
      isDeleted: false,
    };

    // STRICT ISOLATION: STAFF can ONLY view assignments assigned to their personal membership!
    if (member.memberRole === "STAFF") {
      filter.assignedMembershipId = member._id;
    } else if (member.memberRole === "MANAGER") {
      // Manager can filter by assignedMembershipId if requested
      if (query.staffMembershipId && mongoose.isValidObjectId(query.staffMembershipId)) {
        filter.assignedMembershipId = query.staffMembershipId;
      }
    }

    if (query.status) {
      filter.status = query.status;
    }

    if (query.campaignId && mongoose.isValidObjectId(query.campaignId)) {
      filter.campaignId = query.campaignId;
    }

    const [items, total] = await Promise.all([
      VerificationAssignment.find(filter)
        .sort({ assignedAt: -1 })
        .skip(paging.skip)
        .limit(paging.pageSize)
        .populate("campaignId", "title")
        .populate({
          path: "assignedMembershipId",
          select: "memberRole userId",
          populate: { path: "userId", select: "verifierProfile.fullName email" },
        })
        .populate({
          path: "applicationId",
          select: "applicationCode applicantInfo.fullName applicantInfo.residenceProvinceName applicantInfo.residenceWardName schoolInfo.schoolName schoolInfo.gradeLevel status submittedAt",
        })
        .lean(),
      VerificationAssignment.countDocuments(filter),
    ]);

    const assignmentIds = items.map((i) => i._id);
    const reports = assignmentIds.length > 0
      ? await VerificationReport.find({
          assignmentId: { $in: assignmentIds },
          isCurrent: true,
          isDeleted: false,
        })
          .select("assignmentId verificationStatus handoverStatus proposedConclusion approvedConclusion approvedPriorityScore priorityAssessment.proposedTotalScore approvedAt adminRevisionReason")
          .lean()
      : [];
    const reportByAssignment = new Map(reports.map((r) => [String(r.assignmentId), r]));
    const nowMs = Date.now();

    const sanitizedItems = items.map((item) => {
      const app = item.applicationId || {};
      const staffMember = item.assignedMembershipId;
      const rep = reportByAssignment.get(String(item._id)) || null;
      const verificationStatus = rep?.verificationStatus || "NOT_STARTED";
      const handoverStatus = rep?.handoverStatus || "NOT_SUBMITTED";
      const isOverdue = Boolean(
        item.deadlineAt &&
          verificationStatus !== "MANAGER_APPROVED" &&
          new Date(item.deadlineAt).getTime() < nowMs
      );
      const isCompleted = verificationStatus === "MANAGER_APPROVED";
      const isHandedOver = ["LOCKED_IN_BATCH", "SUBMITTED_TO_ADMIN", "ADMIN_REVIEWING", "ADMIN_ACCEPTED"].includes(
        handoverStatus
      );
      return {
        _id: item._id,
        applicationId: app._id || null,
        applicationCode: app.applicationCode || null,
        studentName: app.applicantInfo?.fullName || "Chưa cập nhật",
        gradeLevel: app.schoolInfo?.gradeLevel || null,
        schoolName: app.schoolInfo?.schoolName || null,
        residenceProvinceName: app.applicantInfo?.residenceProvinceName || null,
        residenceWardName: app.applicantInfo?.residenceWardName || null,
        campaignId: item.campaignId?._id || item.campaignId,
        campaignTitle: item.campaignId?.title || "",
        assignedAt: item.assignedAt,
        deadlineAt: item.deadlineAt,
        isOverdue,
        status: item.status,
        verificationStatus,
        handoverStatus,
        isCompleted,
        isHandedOver,
        proposedConclusion: rep?.proposedConclusion || null,
        approvedConclusion: rep?.approvedConclusion || null,
        approvedPriorityScore: rep?.approvedPriorityScore ?? rep?.priorityAssessment?.proposedTotalScore ?? null,
        adminRevisionReason: rep?.adminRevisionReason || null,
        assignedStaff: staffMember
          ? {
              membershipId: staffMember._id,
              fullName: staffMember.userId?.verifierProfile?.fullName || "Nhân sự",
            }
          : null,
      };
    });

    return paged(sanitizedItems, total, paging);
  }

  /**
   * Verifier gets assignment detail with strict resource-based auth.
   */
  async verifierGetAssignmentDetail(verifierUser, member, assignmentId) {
    if (!mongoose.isValidObjectId(assignmentId)) throw validationError("assignmentId không hợp lệ");

    const assignment = await VerificationAssignment.findById(assignmentId)
      .populate("campaignId", "title awardAmountPerStudent")
      .populate({
        path: "assignedMembershipId",
        select: "memberRole userId",
        populate: { path: "userId", select: "verifierProfile.fullName email" },
      })
      .populate("applicationId")
      .lean();

    if (!assignment || assignment.isDeleted) throw NOT_FOUND("Hồ sơ phân công không tồn tại");

    // Must belong to current verifier's organization
    if (String(assignment.organizationId) !== String(member.organizationId)) {
      throw FORBIDDEN("Bạn không có quyền truy cập hồ sơ này (thuộc tổ chức khác)");
    }

    if (!assignment.isCurrent) {
      throw FORBIDDEN("Hồ sơ này đã được điều chuyển hoặc thu hồi khỏi đơn vị");
    }

    // STAFF can ONLY view their assigned dossiers
    if (member.memberRole === "STAFF") {
      if (!assignment.assignedMembershipId || String(assignment.assignedMembershipId._id || assignment.assignedMembershipId) !== String(member._id)) {
        throw FORBIDDEN("Bạn chỉ được xem những hồ sơ được giao trực tiếp cho tài khoản của mình");
      }
    }

    const app = assignment.applicationId || {};
    const rep = await VerificationReport.findOne({
      assignmentId: assignment._id,
      isCurrent: true,
      isDeleted: false,
    })
      .select("verificationStatus handoverStatus approvedConclusion approvedPriorityScore")
      .lean();
    const isOverdue = Boolean(
      assignment.deadlineAt &&
        rep?.verificationStatus !== "MANAGER_APPROVED" &&
        new Date(assignment.deadlineAt).getTime() < Date.now()
    );

    // Return sanitized safe information for verifier view
    return {
      _id: assignment._id,
      status: assignment.status,
      verificationStatus: rep?.verificationStatus || "NOT_STARTED",
      handoverStatus: rep?.handoverStatus || "NOT_SUBMITTED",
      isOverdue,
      assignedAt: assignment.assignedAt,
      receivedAt: assignment.receivedAt,
      deadlineAt: assignment.deadlineAt,
      campaign: {
        id: assignment.campaignId?._id,
        title: assignment.campaignId?.title,
      },
      assignedStaff: assignment.assignedMembershipId
        ? {
            membershipId: assignment.assignedMembershipId._id,
            fullName: assignment.assignedMembershipId.userId?.verifierProfile?.fullName || "Nhân sự",
          }
        : null,
      application: {
        id: app._id,
        applicationCode: app.applicationCode,
        applicantInfo: {
          fullName: app.applicantInfo?.fullName,
          phone: app.applicantInfo?.phone,
          email: app.applicantInfo?.email,
          residenceProvinceName: app.applicantInfo?.residenceProvinceName,
          residenceWardName: app.applicantInfo?.residenceWardName,
        },
        schoolInfo: {
          schoolName: app.schoolInfo?.schoolName,
          gradeLevel: app.schoolInfo?.gradeLevel,
        },
        guardianInfo: app.guardianInfo
          ? {
              fullName: app.guardianInfo.fullName,
              phone: app.guardianInfo.phone,
              relationship: app.guardianInfo.relationship,
            }
          : null,
        statement: app.statement || "",
        submittedAt: app.submittedAt,
      },
    };
  }

  /**
   * Verifier dashboard statistics for MANAGER or STAFF.
   */
  async verifierGetSummary(verifierUser, member) {
    if (member.memberRole === "MANAGER") {
      const orgFilter = {
        organizationId: member.organizationId,
        isCurrent: true,
        isDeleted: false,
      };

      const [
        totalUnitAssignments,
        unreceivedCount,
        receivedCount,
        unassignedToStaffCount,
        assignedToStaffCount,
      ] = await Promise.all([
        VerificationAssignment.countDocuments(orgFilter),
        VerificationAssignment.countDocuments({ ...orgFilter, status: "ASSIGNED_TO_ORGANIZATION" }),
        VerificationAssignment.countDocuments({
          ...orgFilter,
          status: { $in: ["RECEIVED_BY_ORGANIZATION", "ASSIGNED_TO_STAFF", "RECEIVED_BY_STAFF"] },
        }),
        VerificationAssignment.countDocuments({ ...orgFilter, assignedMembershipId: null }),
        VerificationAssignment.countDocuments({ ...orgFilter, assignedMembershipId: { $ne: null } }),
      ]);

      return {
        role: "MANAGER",
        totalDossiers: totalUnitAssignments,
        unreceivedCount,
        receivedCount,
        unassignedToStaffCount,
        assignedToStaffCount,
      };
    } else {
      // STAFF view
      const staffFilter = {
        organizationId: member.organizationId,
        assignedMembershipId: member._id,
        isCurrent: true,
        isDeleted: false,
      };

      const now = new Date();
      const in3Days = new Date(now.getTime() + 3 * 24 * 60 * 60 * 1000);

      const [
        totalAssigned,
        unreceivedCount,
        receivedCount,
        approachingDeadlineCount,
      ] = await Promise.all([
        VerificationAssignment.countDocuments(staffFilter),
        VerificationAssignment.countDocuments({ ...staffFilter, status: "ASSIGNED_TO_STAFF" }),
        VerificationAssignment.countDocuments({ ...staffFilter, status: "RECEIVED_BY_STAFF" }),
        VerificationAssignment.countDocuments({
          ...staffFilter,
          deadlineAt: { $gte: now, $lte: in3Days },
        }),
      ]);

      return {
        role: "STAFF",
        totalDossiers: totalAssigned,
        unreceivedCount,
        receivedCount,
        approachingDeadlineCount,
      };
    }
  }

  /**
   * Manager or Staff receives an assignment.
   */
  async verifierReceiveAssignment(verifierUser, member, assignmentId) {
    if (!mongoose.isValidObjectId(assignmentId)) throw validationError("assignmentId không hợp lệ");

    const assignment = await VerificationAssignment.findById(assignmentId);
    if (!assignment || assignment.isDeleted) throw NOT_FOUND("Hồ sơ phân công không tồn tại");

    if (String(assignment.organizationId) !== String(member.organizationId)) {
      throw FORBIDDEN("Hồ sơ không thuộc tổ chức của bạn");
    }
    if (!assignment.isCurrent) {
      throw FORBIDDEN("Hồ sơ đã bị điều chuyển hoặc thu hồi");
    }

    if (member.memberRole === "MANAGER") {
      if (assignment.status === "ASSIGNED_TO_ORGANIZATION") {
        assignment.status = "RECEIVED_BY_ORGANIZATION";
        assignment.receivedByMembershipId = member._id;
        assignment.receivedAt = new Date();
        await assignment.save();
      }
    } else if (member.memberRole === "STAFF") {
      if (String(assignment.assignedMembershipId) !== String(member._id)) {
        throw FORBIDDEN("Hồ sơ này không được giao cho tài khoản của bạn");
      }
      if (assignment.status === "ASSIGNED_TO_STAFF") {
        assignment.status = "RECEIVED_BY_STAFF";
        assignment.receivedAt = new Date();
        await assignment.save();
      }
    }

    return assignment.toObject();
  }

  /**
   * Bulk receive assignments for MANAGER.
   */
  async verifierBulkReceive(verifierUser, member, assignmentIds = []) {
    if (!Array.isArray(assignmentIds) || assignmentIds.length === 0) {
      throw validationError("Vui lòng chọn ít nhất 1 hồ sơ");
    }

    const filter = {
      _id: { $in: assignmentIds },
      organizationId: member.organizationId,
      isCurrent: true,
      isDeleted: false,
    };

    if (member.memberRole === "STAFF") {
      filter.assignedMembershipId = member._id;
      filter.status = "ASSIGNED_TO_STAFF";
      const res = await VerificationAssignment.updateMany(filter, {
        $set: {
          status: "RECEIVED_BY_STAFF",
          receivedAt: new Date(),
        },
      });
      return { updatedCount: res.modifiedCount };
    } else {
      filter.status = "ASSIGNED_TO_ORGANIZATION";
      const res = await VerificationAssignment.updateMany(filter, {
        $set: {
          status: "RECEIVED_BY_ORGANIZATION",
          receivedByMembershipId: member._id,
          receivedAt: new Date(),
        },
      });
      return { updatedCount: res.modifiedCount };
    }
  }

  /**
   * MANAGER assigns dossiers to an internal STAFF member.
   */
  async verifierBulkAssignStaff(verifierUser, member, { assignmentIds = [], staffMembershipId, deadlineAt } = {}) {
    if (member.memberRole !== "MANAGER") {
      throw FORBIDDEN("Chỉ Trưởng nhóm (MANAGER) mới có quyền phân công hồ sơ cho nhân sự");
    }
    if (!Array.isArray(assignmentIds) || assignmentIds.length === 0) {
      throw validationError("Vui lòng chọn ít nhất 1 hồ sơ");
    }
    if (!mongoose.isValidObjectId(staffMembershipId)) {
      throw validationError("staffMembershipId không hợp lệ");
    }

    // Target staff member MUST belong to the SAME organization and be ACTIVE
    const targetStaff = await VerificationOrganizationMember.findById(staffMembershipId);
    if (!targetStaff || targetStaff.isDeleted) throw NOT_FOUND("Nhân sự không tồn tại");
    if (String(targetStaff.organizationId) !== String(member.organizationId)) {
      throw FORBIDDEN("Không thể giao hồ sơ cho nhân sự thuộc đơn vị khác");
    }
    if (targetStaff.status !== "ACTIVE") {
      throw validationError(`Nhân sự đang ở trạng thái '${targetStaff.status}', không thể nhận hồ sơ`);
    }

    const staffUserActive = await User.exists({
      _id: targetStaff.userId,
      status: "ACTIVE",
      isDeleted: { $ne: true },
    });
    if (!staffUserActive) {
      throw validationError("Tài khoản người dùng của nhân sự này không ở trạng thái hoạt động");
    }

    const filter = {
      _id: { $in: assignmentIds },
      organizationId: member.organizationId,
      isCurrent: true,
      isDeleted: false,
    };

    const updateFields = {
      assignedMembershipId: targetStaff._id,
      status: "ASSIGNED_TO_STAFF",
    };
    if (deadlineAt) {
      updateFields.deadlineAt = new Date(deadlineAt);
    }

    const res = await VerificationAssignment.updateMany(filter, {
      $set: updateFields,
    });

    try {
      await notify(
        targetStaff.userId,
        "Phân công hồ sơ thẩm định",
        `Bạn vừa được giao phụ trách ${res.modifiedCount} hồ sơ thẩm định mới.`,
        "VERIFICATION_STAFF_ASSIGNED",
        { dedupeKey: `staff_bulk_assigned_${Date.now()}_${targetStaff._id}` }
      );
    } catch {
      // Failsafe
    }

    return {
      updatedCount: res.modifiedCount,
      staffMembershipId: targetStaff._id,
    };
  }

  /**
   * MANAGER reassigns / transfers staff internally from Staff 1 to Staff 2.
   */
  async verifierReassignStaff(verifierUser, member, assignmentId, { newStaffMembershipId, reason } = {}) {
    if (member.memberRole !== "MANAGER") {
      throw FORBIDDEN("Chỉ Trưởng nhóm (MANAGER) mới có quyền điều chuyển nhân sự phụ trách");
    }
    if (!mongoose.isValidObjectId(assignmentId)) throw validationError("assignmentId không hợp lệ");
    if (!mongoose.isValidObjectId(newStaffMembershipId)) throw validationError("newStaffMembershipId không hợp lệ");

    const assignment = await VerificationAssignment.findById(assignmentId);
    if (!assignment || assignment.isDeleted) throw NOT_FOUND("Hồ sơ phân công không tồn tại");
    if (String(assignment.organizationId) !== String(member.organizationId)) {
      throw FORBIDDEN("Hồ sơ không thuộc đơn vị của bạn");
    }
    if (!assignment.isCurrent) {
      throw FORBIDDEN("Hồ sơ đã bị điều chuyển hoặc thu hồi");
    }

    const newStaff = await VerificationOrganizationMember.findById(newStaffMembershipId);
    if (!newStaff || newStaff.isDeleted) throw NOT_FOUND("Nhân sự mới không tồn tại");
    if (String(newStaff.organizationId) !== String(member.organizationId)) {
      throw FORBIDDEN("Không thể giao hồ sơ cho nhân sự thuộc đơn vị khác");
    }
    if (newStaff.status !== "ACTIVE") {
      throw validationError(`Nhân sự mới đang ở trạng thái '${newStaff.status}', không thể nhận hồ sơ`);
    }

    const newStaffUserActive = await User.exists({
      _id: newStaff.userId,
      status: "ACTIVE",
      isDeleted: { $ne: true },
    });
    if (!newStaffUserActive) {
      throw validationError("Tài khoản người dùng của nhân sự mới không ở trạng thái hoạt động");
    }

    assignment.assignedMembershipId = newStaff._id;
    assignment.status = "ASSIGNED_TO_STAFF";
    assignment.receivedAt = null;
    await assignment.save();

    try {
      await notify(
        newStaff.userId,
        "Điều chuyển hồ sơ thẩm định",
        `Bạn vừa được chuyển giao phụ trách một hồ sơ thẩm định.`,
        "VERIFICATION_STAFF_ASSIGNED",
        { dedupeKey: `staff_reassign_${assignment._id}_${newStaff._id}` }
      );
    } catch {
      // Failsafe
    }

    return assignment.toObject();
  }
}

const verificationAssignmentService = new VerificationAssignmentService();
module.exports = verificationAssignmentService;
