const { GRADE_LEVELS } = require("../models/constants");
const { validationError } = require("./http");
const pii = require("./pii");

const GRADE_LEVEL_LABELS = {
  PRE_PRIMARY: "Mầm non",
  GRADE_1: "Lớp 1",
  GRADE_2: "Lớp 2",
  GRADE_3: "Lớp 3",
  GRADE_4: "Lớp 4",
  GRADE_5: "Lớp 5",
  GRADE_6: "Lớp 6",
  GRADE_7: "Lớp 7",
  GRADE_8: "Lớp 8",
  GRADE_9: "Lớp 9",
  GRADE_10: "Lớp 10",
  GRADE_11: "Lớp 11",
  GRADE_12: "Lớp 12",
  UNIVERSITY_EXAM_PREP: "Luyện thi Đại học",
  COLLEGE: "Cao đẳng",
  UNIVERSITY: "Đại học",
};

const VALID_GENDERS = ["MALE", "FEMALE", "OTHER"];
const VALID_ID_TYPES = ["CCCD", "PERSONAL_ID", "BIRTH_CERTIFICATE", "PASSPORT", "OTHER"];
const VALID_GUARDIAN_RELATIONSHIPS = [
  "FATHER",
  "MOTHER",
  "GRANDPARENT",
  "GRANDFATHER",
  "GRANDMOTHER",
  "SIBLING",
  "LEGAL_GUARDIAN",
  "OTHER",
];

// Vietnamese phone numbers: 10 digits starting with 0x (mobile) or 10-11 digits landline starting with 02x
const VN_PHONE_REGEX = /^0[1-9]\d{8,9}$/;
const CCCD_12_REGEX = /^\d{12}$/;
const PASSPORT_REGEX = /^[A-Z0-9]{6,12}$/i;
const ALT_ID_REGEX = /^(?=.*[A-Za-z0-9])[A-Za-z0-9\/._-]{4,30}$/;
const ACADEMIC_YEAR_REGEX = /^(\d{4})-(\d{4})$/;

const hasNonEmpty = (value) => value !== undefined && value !== null && String(value).trim() !== "";

const formatGradeLevelVN = (gradeLevel) => {
  if (!hasNonEmpty(gradeLevel)) return "Chưa cập nhật";
  const key = String(gradeLevel).trim().toUpperCase();
  if (GRADE_LEVEL_LABELS[key]) return GRADE_LEVEL_LABELS[key];
  const m = key.match(/^GRADE[_\s-]*(\d+)$/);
  if (m) return `Lớp ${m[1]}`;
  return String(gradeLevel);
};

const normalizePhoneInput = (rawPhone) => {
  if (!hasNonEmpty(rawPhone)) return "";
  return String(rawPhone).trim().replace(/[\s.-]+/g, "");
};

const isValidVnPhone = (rawPhone) => {
  const normalized = normalizePhoneInput(rawPhone);
  return VN_PHONE_REGEX.test(normalized);
};

const assertValidVnPhone = (rawPhone, fieldLabel = "Số điện thoại") => {
  const normalized = normalizePhoneInput(rawPhone);
  if (!VN_PHONE_REGEX.test(normalized)) {
    throw validationError(
      `${fieldLabel} không đúng định dạng Việt Nam (phải bắt đầu bằng số 0 và gồm 10–11 chữ số)`
    );
  }
  return normalized;
};

const validateIdNumberByType = (idType, plainId) => {
  const normalizedType = String(idType || "CCCD").trim().toUpperCase();
  const normalizedId = String(plainId || "").trim();

  if (!VALID_ID_TYPES.includes(normalizedType)) {
    return { valid: false, message: "Loại giấy tờ định danh không hợp lệ" };
  }
  if (!normalizedId) {
    return { valid: false, message: "Số giấy tờ định danh không được để trống" };
  }
  if (normalizedType === "CCCD") {
    if (!CCCD_12_REGEX.test(normalizedId)) {
      return {
        valid: false,
        message: "Số CCCD / Thẻ căn cước phải gồm đúng 12 chữ số (nếu học sinh chưa có CCCD, vui lòng chọn Giấy khai sinh hoặc Mã định danh cá nhân)",
      };
    }
    return { valid: true, normalized: normalizedId };
  }
  if (normalizedType === "PERSONAL_ID") {
    if (!CCCD_12_REGEX.test(normalizedId)) {
      return {
        valid: false,
        message: "Mã định danh cá nhân phải gồm đúng 12 chữ số",
      };
    }
    return { valid: true, normalized: normalizedId };
  }
  if (normalizedType === "PASSPORT") {
    if (!PASSPORT_REGEX.test(normalizedId)) {
      return {
        valid: false,
        message: "Số hộ chiếu phải gồm 6–12 ký tự chữ hoặc số",
      };
    }
    return { valid: true, normalized: normalizedId.toUpperCase() };
  }
  if (!ALT_ID_REGEX.test(normalizedId)) {
    return {
      valid: false,
      message: "Số giấy tờ định danh (Giấy khai sinh / Giấy tờ khác) phải từ 4–30 ký tự hợp lệ",
    };
  }
  return { valid: true, normalized: normalizedId };
};

const assertValidIdNumber = (idType, plainId) => {
  const res = validateIdNumberByType(idType, plainId);
  if (!res.valid) throw validationError(res.message);
  return res.normalized;
};

const assertValidDob = (rawDob) => {
  const d = rawDob instanceof Date ? rawDob : new Date(rawDob);
  if (Number.isNaN(d.getTime())) {
    throw validationError("Ngày sinh không hợp lệ");
  }
  const now = new Date();
  if (d > now) {
    throw validationError("Ngày sinh không được lớn hơn ngày hiện tại");
  }
  const year = d.getUTCFullYear();
  if (year < 1990 || year > now.getUTCFullYear() - 4) {
    throw validationError("Ngày sinh không phù hợp với độ tuổi học sinh/học viên");
  }
  return d;
};

const normalizeAndValidateAcademicYear = (rawYear) => {
  const cleaned = String(rawYear || "")
    .trim()
    .replace(/\s*[-–/]\s*/g, "-");
  const match = cleaned.match(ACADEMIC_YEAR_REGEX);
  if (!match) {
    throw validationError("Năm học phải theo định dạng YYYY-YYYY (ví dụ: 2026-2027)");
  }
  const start = Number(match[1]);
  const end = Number(match[2]);
  if (end !== start + 1 || start < 2015 || start > 2099) {
    throw validationError("Năm học không hợp lệ (hai năm phải liên tiếp, ví dụ: 2026-2027)");
  }
  return `${start}-${end}`;
};

const isValidAcademicYear = (rawYear) => {
  try {
    if (!hasNonEmpty(rawYear)) return false;
    normalizeAndValidateAcademicYear(rawYear);
    return true;
  } catch {
    return false;
  }
};

const isMinorStudent = (dob, asOf = new Date()) => {
  if (!dob) return false;
  const birth = dob instanceof Date ? dob : new Date(dob);
  if (Number.isNaN(birth.getTime())) return false;
  const eighteenth = new Date(birth.getTime());
  eighteenth.setUTCFullYear(eighteenth.getUTCFullYear() + 18);
  return eighteenth > asOf;
};

const resolveGuardianRequirement = (report = {}, application = null, campaign = null) => {
  const profile = report.verifiedProfile || {};
  const guardian = report.verifiedGuardian || {};
  const dob = profile.dob || application?.applicantInfo?.dob || null;
  const minor = isMinorStudent(dob);
  const policyRequired = Boolean(
    campaign?.dossierPolicy?.requireGuardianInfo ||
      campaign?.dossierPolicy?.requireGuardianConsentForMinor
  );
  const usingGuardianPhone = Boolean(profile.useGuardianPhone) || !hasNonEmpty(profile.phone);
  const hasPartialGuardian = Boolean(
    hasNonEmpty(guardian.fullName) ||
      hasNonEmpty(guardian.phone) ||
      hasNonEmpty(application?.guardianInfo?.fullName) ||
      hasNonEmpty(application?.guardianInfo?.phone)
  );
  const required = Boolean(minor || policyRequired || usingGuardianPhone || hasPartialGuardian);
  return {
    required,
    minor,
    policyRequired,
    usingGuardianPhone,
    hasPartialGuardian,
  };
};

const validateRequiredVerificationFields = (report = {}, application = null, campaign = null) => {
  const profile = report.verifiedProfile || {};
  const guardian = report.verifiedGuardian || {};
  const school = report.verifiedSchoolInfo || {};

  const missingProfileFields = [];
  if (!hasNonEmpty(profile.fullName) || String(profile.fullName).trim().length < 2) {
    missingProfileFields.push("Họ và tên");
  }
  if (!profile.dob || Number.isNaN(new Date(profile.dob).getTime())) {
    missingProfileFields.push("Ngày sinh");
  }
  if (!VALID_GENDERS.includes(String(profile.gender || "").toUpperCase())) {
    missingProfileFields.push("Giới tính");
  }
  if (!VALID_ID_TYPES.includes(String(profile.idType || "").toUpperCase())) {
    missingProfileFields.push("Loại giấy tờ định danh");
  }
  let hasValidStoredId = false;
  if (hasNonEmpty(profile.idNumberCipher)) {
    try {
      const decryptedId = pii.decrypt(profile.idNumberCipher);
      hasValidStoredId = validateIdNumberByType(profile.idType || "CCCD", decryptedId).valid;
    } catch {
      hasValidStoredId = false;
    }
  }
  if (!hasValidStoredId) {
    missingProfileFields.push("Số CCCD / giấy tờ định danh hợp lệ");
  }

  const hasValidOwnPhone = hasNonEmpty(profile.phone) && isValidVnPhone(profile.phone);
  const hasValidGuardianPhone = hasNonEmpty(guardian.phone) && isValidVnPhone(guardian.phone);
  const hasAnyValidContactPhone =
    hasValidOwnPhone || (Boolean(profile.useGuardianPhone || !hasNonEmpty(profile.phone)) && hasValidGuardianPhone);

  if (!hasAnyValidContactPhone) {
    missingProfileFields.push("Số điện thoại liên hệ (học sinh hoặc người giám hộ)");
  }

  if (!hasNonEmpty(profile.residenceProvinceCode)) {
    missingProfileFields.push("Tỉnh / Thành phố cư trú");
  }
  if (!hasNonEmpty(profile.residenceWardCode)) {
    missingProfileFields.push("Xã / Phường cư trú");
  }
  if (!hasNonEmpty(profile.residenceAddressDetail) || String(profile.residenceAddressDetail).trim().length < 3) {
    missingProfileFields.push("Địa chỉ chi tiết");
  }

  const guardianReq = resolveGuardianRequirement(report, application, campaign);
  const missingGuardianFields = [];
  if (guardianReq.required) {
    if (!hasNonEmpty(guardian.fullName) || String(guardian.fullName).trim().length < 2) {
      missingGuardianFields.push("Họ tên người giám hộ");
    }
    if (!VALID_GUARDIAN_RELATIONSHIPS.includes(String(guardian.relationship || "").toUpperCase())) {
      missingGuardianFields.push("Quan hệ với học sinh");
    }
    if (!hasNonEmpty(guardian.phone) || !isValidVnPhone(guardian.phone)) {
      missingGuardianFields.push("Số điện thoại người giám hộ");
    }
  }

  const missingSchoolFields = [];
  if (!hasNonEmpty(school.schoolName) || String(school.schoolName).trim().length < 2) {
    missingSchoolFields.push("Tên trường học");
  }
  if (!hasNonEmpty(school.gradeLevel) || !GRADE_LEVELS.includes(String(school.gradeLevel).trim())) {
    missingSchoolFields.push("Cấp lớp");
  }
  if (!hasNonEmpty(school.className)) {
    missingSchoolFields.push("Tên lớp");
  }
  if (!isValidAcademicYear(school.academicYear)) {
    missingSchoolFields.push("Năm học");
  }

  const allMissingFields = [
    ...missingProfileFields,
    ...missingGuardianFields,
    ...missingSchoolFields,
  ];

  return {
    isProfileComplete: missingProfileFields.length === 0,
    isGuardianRequired: guardianReq.required,
    isGuardianComplete: missingGuardianFields.length === 0,
    isSchoolComplete: missingSchoolFields.length === 0,
    missingProfileFields,
    missingGuardianFields,
    missingSchoolFields,
    allMissingFields,
  };
};

module.exports = {
  GRADE_LEVELS,
  GRADE_LEVEL_LABELS,
  VALID_GENDERS,
  VALID_ID_TYPES,
  VALID_GUARDIAN_RELATIONSHIPS,
  hasNonEmpty,
  formatGradeLevelVN,
  normalizePhoneInput,
  isValidVnPhone,
  assertValidVnPhone,
  validateIdNumberByType,
  assertValidIdNumber,
  assertValidDob,
  normalizeAndValidateAcademicYear,
  isValidAcademicYear,
  isMinorStudent,
  resolveGuardianRequirement,
  validateRequiredVerificationFields,
};
