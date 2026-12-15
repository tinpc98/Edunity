const { connection } = require("mongoose");
const RolePermission = require("../models/RolePermission");
const { audit } = require("./auditService");
const { AppError, FORBIDDEN, VALIDATION_ERROR } = require("../utils/errors");

const roles = ["ADMIN", "STUDENT", "PARENT", "TEACHER", "SPONSOR", "VERIFIER"];
const definitions = [
  ["student.schedule", "Phản hồi lịch học mới", "STUDENT"],
  ["student.link", "Mời phụ huynh và xác nhận liên kết gia đình", "STUDENT"],
  ["student.refund", "Xem yêu cầu hoàn tiền của mình", "STUDENT"],
  ["student.learning", "Xem nội dung và tài liệu học tập", "STUDENT"],
  ["parent.invite", "Kiểm tra mã và gửi yêu cầu liên kết", "PARENT"],
  ["parent.confirm", "Xác nhận yêu cầu liên kết theo luồng cũ", "PARENT"],
  ["parent.children", "Xem thông tin con đã liên kết", "PARENT"],
  ["parent.learning", "Xem lớp, lịch và tiến độ của con", "PARENT"],
  ["parent.refund", "Xác nhận yêu cầu hoàn tiền của con", "PARENT"],
  ["parent.payment", "Thanh toán và xem giao dịch học phí của con", "PARENT"],
  ["parent.messaging", "Trao đổi với giáo viên và quản trị", "PARENT"],
  ["teacher.schedule", "Đề nghị đổi lịch lớp mình dạy", "TEACHER"],
  ["teacher.evaluation", "Đánh giá học sinh trong lớp mình dạy", "TEACHER"],
  ["teacher.gradebook", "Quản lý bảng điểm và tổng kết lớp mình dạy", "TEACHER"],
  ["sponsor.contributions", "Xem khoản tài trợ của mình", "SPONSOR"],
  ["verifier.dossiers", "Xem và xử lý hồ sơ được phân công", "VERIFIER", "ADMIN"],
  ["admin.schedule", "Duyệt thay đổi lịch", "ADMIN"],
  ["admin.family", "Xác minh phụ huynh và hỗ trợ liên kết gia đình", "ADMIN"],
  ["admin.learning", "Giám sát học tập, kiểm toán và mở quyền sửa điểm", "ADMIN"],
  ["admin.refund", "Xử lý hồ sơ hoàn tiền", "ADMIN"],
  ["admin.permissions", "Quản lý phân quyền", "ADMIN", "ADMIN"],
];
const actions = definitions.map(([key, label, role, fixedRole]) => ({ key, label, role, fixedRoles: fixedRole ? [fixedRole] : [] }));
const configurable = actions.filter(({ key }) => key !== "admin.permissions");
const configId = "system";
const auditTarget = "000000000000000000000015";
const read = (session = null) => RolePermission.findById(configId).session(session).lean();
const enabled = (action, role, overrides) => action?.fixedRoles.includes(role) || (action?.role === role && overrides?.[action.key] !== false);

async function access(role) {
  const config = await read();
  return { version: config?.version ?? 0, permissions: actions.filter((a) => enabled(a, role, config?.overrides)).map(({ key }) => key) };
}

async function matrix() {
  const config = await read();
  const overrides = Object.fromEntries(configurable.filter(({ key }) => config?.overrides?.[key] === false).map(({ key }) => [key, false]));
  return { roles, actions, version: config?.version ?? 0, overrides };
}

async function assertPermission(key, role, session = null) {
  const action = actions.find((item) => item.key === key);
  const config = await read(session);
  if (!enabled(action, role, config?.overrides)) throw FORBIDDEN("Chức năng này chưa được cấp quyền cho tài khoản của bạn.");
}

function requirePermission(key) {
  return async (req, res, next) => {
    try {
      await assertPermission(key, req.user?.role);
      next();
    } catch (error) { next(error); }
  };
}

const conflict = () => new AppError("Cấu hình phân quyền đã thay đổi. Hãy tải lại trước khi lưu.", "PERMISSION_VERSION_CONFLICT", 409);

async function save(adminId, { version, overrides }) {
  if (!Number.isInteger(version) || version < 0 || !overrides || Array.isArray(overrides) || typeof overrides !== "object" ||
    Object.entries(overrides).some(([key, value]) => typeof value !== "boolean" || !configurable.some((item) => item.key === key))) {
    throw VALIDATION_ERROR("Cấu hình có quyền cố định hoặc giá trị không hợp lệ.");
  }
  const changes = Object.fromEntries(configurable.filter(({ key }) => overrides[key] === false).map(({ key }) => [key, false]));
  try {
    return await connection.transaction(async (session) => {
      const current = await read(session);
      if ((current?.version ?? 0) !== version) throw conflict();
      const next = { version: version + 1, overrides: changes };
      if (current) {
        const result = await RolePermission.updateOne({ _id: configId, version }, { $set: next }, { session });
        if (!result.matchedCount) throw conflict();
      } else {
        await RolePermission.create([{ _id: configId, ...next }], { session });
      }
      for (const { key, role } of configurable) {
        const before = current?.overrides?.[key] !== false;
        const after = changes[key] !== false;
        if (before !== after) await audit({ actorAdminId: adminId, action: "ROLE_PERMISSION_CHANGED", targetType: "RolePermission",
          targetId: auditTarget, beforeState: { role, action: key, enabled: before, version },
          afterState: { role, action: key, enabled: after, version: next.version } }, session);
      }
      return { roles, actions, ...next };
    });
  } catch (error) {
    if (error.code === 11000) throw conflict();
    throw error;
  }
}

module.exports = { access, matrix, assertPermission, requirePermission, save };
