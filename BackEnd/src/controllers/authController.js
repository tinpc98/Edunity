const User = require("../models/User");
const { AppError } = require("../utils/errors");
const {
  MIN_PASSWORD_LENGTH,
  MAX_PASSWORD_LENGTH,
  verifyPassword,
  hashPasswordAsync,
  verifyPasswordAsync,
  burnPasswordCheck,
} = require("../utils/password");
const { isBlank } = require("../utils/http");
const authTokenService = require("../services/authTokenService");
const passwordReset = require("../services/passwordResetService");
const { getAccessTtl } = require("../utils/jwt");
const { parentName } = require("../utils/parentName");
const { getParentDisplayName } = require("../utils/userProfile");
const parentPhoneLinks = require("../services/parentPhoneLinkService");

// FR-STU-01, FR-TEA-01. Role SPONSOR retired from registration. ADMIN accounts are never self-registered.
const REGISTRABLE_ROLES = ["STUDENT", "TEACHER", "PARENT"];
const SPONSOR_TYPES = ["INDIVIDUAL", "ORGANIZATION"];

const buildProfile = (role, body) => {
  if (role === "TEACHER") {
    // A new Teacher starts UNVERIFIED and must go through Teacher Verification (BR-01)
    return { teacherProfile: { fullName: body.fullName } };
  }
  if (role === "SPONSOR") {
    const sponsorType = body.sponsorType || "INDIVIDUAL";
    if (!SPONSOR_TYPES.includes(sponsorType)) {
      throw new AppError("Invalid input", "VALIDATION_ERROR", 400);
    }
    return {
      sponsorProfile: {
        sponsorType,
        organizationName: body.organizationName,
        representativeName: body.fullName,
      },
    };
  }
  const key = role === "PARENT" ? "parentProfile" : "studentProfile";
  return { [key]: { fullName: role === "PARENT" ? parentName(body.fullName) : body.fullName } };
};

const getProfile = (user) => {
  const role = user.role;
  let fullName = "Admin";
  let avatarUrl = null;
  
  if (role === "STUDENT" && user.studentProfile) {
    fullName = user.studentProfile.fullName;
    avatarUrl = user.studentProfile.avatarUrl;
  } else if (role === "TEACHER" && user.teacherProfile) {
    fullName = user.teacherProfile.fullName;
    avatarUrl = user.teacherProfile.avatarUrl;
  } else if (role === "SPONSOR" && user.sponsorProfile) {
    fullName = user.sponsorProfile.representativeName;
    avatarUrl = user.sponsorProfile.avatarUrl;
  } else if (role === "VERIFIER" && user.verifierProfile) {
    fullName = user.verifierProfile.fullName || user.email;
    avatarUrl = user.verifierProfile.avatarUrl || null;
  } else if (role === "PARENT") {
    fullName = getParentDisplayName(user) || "Chưa cập nhật họ tên";
    avatarUrl = user.parentProfile?.avatarUrl || null;
  }

  return { fullName, avatarUrl };
};

const validateEmail = (email) => {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
};

exports.forgotPassword = async (req, res, next) => {
  try {
    await passwordReset.requestReset(req.body?.email);
    res.status(202).json({ success: true, data: { accepted: true } });
  } catch (error) {
    next(error);
  }
};

exports.resetPassword = async (req, res, next) => {
  try {
    await passwordReset.resetPassword(req.body || {});
    res.json({ success: true, data: { changed: true } });
  } catch (error) {
    next(error);
  }
};

exports.register = async (req, res, next) => {
  try {
    const { fullName, email, password, role } = req.body || {};
    if (role === "SPONSOR") {
      throw new AppError(
        "Hệ thống không còn hỗ trợ đăng ký tài khoản Nhà tài trợ. Bạn có thể ủng hộ trực tiếp tại trang Chiến dịch mà không cần tạo tài khoản.",
        "SPONSOR_REGISTRATION_RETIRED",
        400
      );
    }
    if (
      isBlank(fullName) ||
      isBlank(email) ||
      typeof password !== "string" ||
      password.length < MIN_PASSWORD_LENGTH ||
      password.length > MAX_PASSWORD_LENGTH ||
      !REGISTRABLE_ROLES.includes(role)
    ) {
      throw new AppError("Invalid input", "VALIDATION_ERROR", 400);
    }

    if (role === "PARENT" && !parentName(fullName)) {
      throw new AppError("Nhập họ tên thật của phụ huynh.", "VALIDATION_ERROR", 400);
    }
    const lowerEmail = email.trim().toLowerCase();
    if (!validateEmail(lowerEmail)) {
      throw new AppError("Invalid email format", "VALIDATION_ERROR", 400);
    }

    const existing = await User.findOne({ email: lowerEmail });
    if (existing && !(role === "STUDENT" && existing.role === "STUDENT" && existing.status === "PENDING")) {
      throw new AppError("Email already exists", "DUPLICATE_EMAIL", 409);
    }

    const fields = {
      email: lowerEmail,
      passwordHash: await hashPasswordAsync(password),
      role,
      status: "ACTIVE",
      ...buildProfile(role, req.body)
    };
    let user, parentInvitation;
    try {
      if (role === "STUDENT") {
        const result = await parentPhoneLinks.registerStudent(fields, req.body, password);
        user = result.user;
        if (result.link) {
          parentInvitation = { id: String(result.link._id), status: result.link.status, phoneMasked: result.phoneMasked };
        }
      } else user = await User.create(fields);
    } catch (err) {
      // Two simultaneous registrations pass the check above: the unique index decides
      if (err.code === 11000 && err.keyPattern?.email) throw new AppError("Email already exists", "DUPLICATE_EMAIL", 409);
      throw err;
    }

    const authSession = role === "STUDENT" ? await exports.issueSession(user, req) : null;
    if (authSession) res.set("Cache-Control", "private, no-store");

    res.status(201).json({
      success: true,
      data: {
        userId: user._id.toString(),
        status: user.status,
        email: user.email,
        fullName: getProfile(user).fullName,
        role: user.role,
        ...(authSession && { authSession }),
        ...(parentInvitation && { parentInvitation }),
      }
    });
  } catch (err) {
    next(err);
  }
};

const requestMeta = (req) => ({ userAgent: req.headers["user-agent"], ip: req.ip });

exports.issueSession = async (user, req) => {
  authTokenService.assertAccountUsable(user);
  const { token } = await authTokenService.issueRefreshToken(user._id, requestMeta(req), user.tokenVersion || 0);
  const profile = getProfile(user);
  return {
    accessToken: authTokenService.buildAccessToken(user), expiresIn: getAccessTtl(), refreshToken: token,
    user: { userId: String(user._id), fullName: profile.fullName, email: user.email || "", role: user.role,
      avatarUrl: profile.avatarUrl, mustChangePassword: Boolean(user.mustChangePassword) },
  };
};

// POST /api/auth/login — JWT access token + refresh token
exports.loginWithRefreshToken = async (req, res, next) => {
  try {
    const { email, password } = req.body || {};
    const unauthorized = () =>
      res.status(401).json({ success: false, error: "UNAUTHORIZED", message: "Invalid email or password" });

    if (typeof email !== "string" || typeof password !== "string" || !email || !password) {
      return unauthorized();
    }
    const user = await User.findOne({ email: email.trim().toLowerCase() });
    if (!user) {
      await burnPasswordCheck(password);
      return unauthorized();
    }
    if (!(await verifyPasswordAsync(password, user.passwordHash))) {
      return unauthorized();
    }
    res.status(200).json({
      success: true,
      data: await exports.issueSession(user, req),
    });
  } catch (err) {
    next(err);
  }
};

// POST /api/auth/refresh
exports.refresh = async (req, res, next) => {
  try {
    const { refreshToken } = req.body || {};
    const result = await authTokenService.refresh(refreshToken, requestMeta(req));

    res.status(200).json({
      success: true,
      data: { accessToken: result.accessToken, expiresIn: result.expiresIn, refreshToken: result.refreshToken }
    });
  } catch (err) {
    next(err);
  }
};

// POST /api/auth/logout
exports.logout = async (req, res, next) => {
  try {
    const { refreshToken } = req.body || {};
    const result = await authTokenService.logout(refreshToken);
    res.status(200).json({ success: true, data: result });
  } catch (err) {
    next(err);
  }
};

exports.login = async (req, res, next) => {
  try {
    const { email, password } = req.body;
    if (!email || !password) {
      return res.status(401).json({ success: false, error: "UNAUTHORIZED", message: "Invalid email or password" });
    }
    const lowerEmail = email.toLowerCase();
    const user = await User.findOne({ email: lowerEmail });
    if (!user) {
      return res.status(401).json({ success: false, error: "UNAUTHORIZED", message: "Invalid email or password" });
    }

    if (!verifyPassword(password, user.passwordHash)) {
      return res.status(401).json({ success: false, error: "UNAUTHORIZED", message: "Invalid email or password" });
    }

    const profile = getProfile(user);

    res.status(200).json({
      success: true,
      data: {
        accessToken: `dev-${user._id.toString()}`,
        user: {
          userId: user._id.toString(),
          fullName: profile.fullName,
          email: user.email,
          role: user.role,
          avatarUrl: profile.avatarUrl,
          mustChangePassword: Boolean(user.mustChangePassword),
        }
      }
    });
  } catch (err) {
    next(err);
  }
};

exports.getMe = async (req, res, next) => {
  try {
    const user = await User.findById(req.user.id);
    if (!user) {
      throw new AppError("User not found", "USER_NOT_FOUND", 404);
    }

    const profile = getProfile(user);

    res.status(200).json({
      success: true,
      data: {
        userId: user._id.toString(),
        fullName: profile.fullName,
        email: user.email || "",
        role: user.role,
        avatarUrl: profile.avatarUrl,
        mustChangePassword: Boolean(user.mustChangePassword),
      }
    });
  } catch (err) {
    next(err);
  }
};

// POST /api/auth/change-password — Authenticated user changes own password (e.g. first-login temporary password)
exports.changePassword = async (req, res, next) => {
  try {
    const { currentPassword, newPassword } = req.body || {};
    if (
      typeof currentPassword !== "string" ||
      !currentPassword ||
      typeof newPassword !== "string" ||
      newPassword.length < MIN_PASSWORD_LENGTH ||
      newPassword.length > MAX_PASSWORD_LENGTH
    ) {
      throw new AppError(
        `Mật khẩu mới phải có từ ${MIN_PASSWORD_LENGTH} đến ${MAX_PASSWORD_LENGTH} ký tự`,
        "VALIDATION_ERROR",
        400,
      );
    }
    if (currentPassword === newPassword) {
      throw new AppError(
        "Mật khẩu mới phải khác mật khẩu hiện tại",
        "VALIDATION_ERROR",
        400,
      );
    }

    const user = await User.findById(req.user.id);
    if (!user) {
      throw new AppError("User not found", "USER_NOT_FOUND", 404);
    }
    const valid = await verifyPasswordAsync(currentPassword, user.passwordHash);
    if (!valid) {
      throw new AppError(
        "Mật khẩu hiện tại không chính xác",
        "INVALID_CURRENT_PASSWORD",
        400,
      );
    }

    user.passwordHash = await hashPasswordAsync(newPassword);
    user.mustChangePassword = false;
    await user.save();

    const profile = getProfile(user);
    res.status(200).json({
      success: true,
      data: {
        changed: true,
        user: {
          userId: user._id.toString(),
          fullName: profile.fullName,
          email: user.email,
          role: user.role,
          avatarUrl: profile.avatarUrl,
          mustChangePassword: false,
        },
      },
    });
  } catch (err) {
    next(err);
  }
};
