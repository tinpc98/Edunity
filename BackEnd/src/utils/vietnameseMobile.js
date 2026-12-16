function normalizeVietnameseMobile(value) {
  if (typeof value !== "string" || value.length > 40 || !/^\+?[0-9 .()-]+$/.test(value.trim())) return null;
  const digits = value.replace(/\D/g, "");
  if (/^0[35789]\d{8}$/.test(digits)) return "+84" + digits.slice(1);
  return /^84[35789]\d{8}$/.test(digits) ? "+" + digits : null;
}

const legacyPhoneProfiles = ["studentProfile", "parentProfile", "teacherProfile", "sponsorProfile", "verifierProfile"];
const legacyPhonePaths = ["phone", ...legacyPhoneProfiles.map((name) => `${name}.phone`)];

module.exports = { normalizeVietnameseMobile, legacyPhoneProfiles, legacyPhonePaths };
