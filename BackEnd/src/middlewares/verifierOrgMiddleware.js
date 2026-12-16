const { VerificationOrganizationMember, VerificationOrganization } = require("../models");
const { AppError, FORBIDDEN, NOT_FOUND } = require("../utils/errors");

const STAFF_RETIRED_MESSAGE =
  "Vai trò chuyên viên không còn được sử dụng trong quy trình học bổng mới. Vui lòng liên hệ quản trị viên.";

/**
 * Middleware ensuring current user is a VERIFIER and active MANAGER of an ACTIVE VerificationOrganization.
 * Options:
 * - requireManager: boolean (kept for backward compatibility; STAFF is retired across all new scholarship flows)
 * - allowSuspendedOrg: boolean (default false. If true, allows minimal read-only access when org is SUSPENDED)
 */
const requireVerifierOrg = ({ requireManager = false, allowSuspendedOrg = false } = {}) => {
  return async (req, res, next) => {
    try {
      if (!req.user || req.user.role !== "VERIFIER") {
        throw FORBIDDEN("Chỉ người dùng có vai trò VERIFIER mới có quyền truy cập");
      }

      const member = await VerificationOrganizationMember.findOne({
        userId: req.user.id,
        isDeleted: { $ne: true },
      }).sort({ createdAt: -1 });

      if (!member) {
        throw FORBIDDEN("Không tìm thấy thông tin thành viên đối tác xác minh");
      }

      if (member.memberRole === "STAFF") {
        throw new AppError(STAFF_RETIRED_MESSAGE, "VERIFIER_STAFF_RETIRED", 403);
      }

      if (member.status === "REVOKED") {
        throw new AppError(
          `Tư cách thành viên tại tổ chức xác minh đã bị thu hồi.${member.revocationReason ? ` Lý do: ${member.revocationReason}` : ""}`,
          "MEMBER_REVOKED",
          403
        );
      }

      if (member.status === "SUSPENDED") {
        throw new AppError(
          `Tài khoản của bạn đang bị tạm đình chỉ tại đơn vị.${member.suspensionReason ? ` Lý do: ${member.suspensionReason}` : ""}`,
          "MEMBER_SUSPENDED",
          403
        );
      }

      if (member.status !== "ACTIVE") {
        throw FORBIDDEN("Tài khoản thành viên chưa được kích hoạt");
      }

      const organization = await VerificationOrganization.findById(member.organizationId);
      if (!organization || organization.isDeleted) {
        throw NOT_FOUND("Tổ chức xác minh không tồn tại");
      }

      if (organization.status === "INACTIVE") {
        throw FORBIDDEN("Tổ chức xác minh đã ngừng hợp tác");
      }

      if (organization.status !== "ACTIVE" && !allowSuspendedOrg) {
        throw new AppError(
          `Tổ chức xác minh đang ở trạng thái ${organization.status}.${organization.suspensionReason ? ` Lý do: ${organization.suspensionReason}` : ""}`,
          organization.status === "SUSPENDED" ? "ORGANIZATION_SUSPENDED" : "ORGANIZATION_NOT_ACTIVE",
          403
        );
      }

      if (requireManager && member.memberRole !== "MANAGER") {
        throw FORBIDDEN("Chỉ người quản lý đơn vị (MANAGER) mới có quyền thực hiện thao tác này");
      }

      req.verifierMember = member;
      req.verifierOrg = organization;
      next();
    } catch (err) {
      next(err);
    }
  };
};

module.exports = {
  requireVerifierOrg,
  STAFF_RETIRED_MESSAGE,
};
