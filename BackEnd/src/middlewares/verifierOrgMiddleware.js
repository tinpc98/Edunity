const { VerificationOrganizationMember, VerificationOrganization } = require("../models");
const { AppError, FORBIDDEN, NOT_FOUND } = require("../utils/errors");

/**
 * Middleware ensuring current user is a VERIFIER and active member of an ACTIVE VerificationOrganization.
 * Options:
 * - requireManager: boolean (requires memberRole === "MANAGER")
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
      });

      if (!member) {
        throw FORBIDDEN("Không tìm thấy thông tin thành viên đối tác xác minh");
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
        throw FORBIDDEN("Chỉ Trưởng nhóm xác minh (MANAGER) mới có quyền truy cập danh sách nhân sự");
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
};
