import { HARDSHIP_CATEGORY_LABELS } from "../types/dossierVerification";
import { GRADE_LEVEL_LABELS } from "../types/verificationAssignment";

export const VN_PHONE_REGEX = /^0[1-9]\d{8,9}$/;
export const CCCD_12_REGEX = /^\d{12}$/;
export const PASSPORT_REGEX = /^[A-Z0-9]{6,12}$/i;
export const ALT_ID_REGEX = /^(?=.*[A-Za-z0-9])[A-Za-z0-9\/._-]{4,30}$/;
export const ACADEMIC_YEAR_REGEX = /^(\d{4})\s*[-–/]\s*(\d{4})$/;

const GROUP_REPLACEMENTS: Array<[RegExp, string]> = [
  [/trong cùng nhóm\s*\(\s*POVERTY_STATUS\s*\)/gi, "trong nhóm mức độ hộ gia đình khó khăn"],
  [/trong cùng nhóm\s*\(\s*POVERTY_TIER\s*\)/gi, "trong nhóm mức độ hộ gia đình khó khăn"],
  [/trong cùng nhóm\s*\(\s*GRADE_LEVEL_GROUP\s*\)/gi, "trong nhóm khối lớp"],
  [/trong cùng nhóm\s*\(\s*GRADE_GROUP\s*\)/gi, "trong nhóm khối lớp"],
  [/trong cùng nhóm\s*\(\s*ORPHAN_STATUS\s*\)/gi, "trong nhóm tình trạng mồ côi"],
  [/\bPOVERTY_STATUS\b/gi, "nhóm mức độ hộ gia đình khó khăn"],
  [/\bPOVERTY_TIER\b/gi, "nhóm mức độ hộ gia đình khó khăn"],
  [/\bGRADE_LEVEL_GROUP\b/gi, "nhóm khối lớp"],
  [/\bGRADE_GROUP\b/gi, "nhóm khối lớp"],
  [/\bORPHAN_STATUS\b/gi, "nhóm tình trạng mồ côi"],
  [/__implicit_orphan_group__/gi, "nhóm tình trạng mồ côi"],
];

/**
 * Humanize priority criterion descriptions/reasons so raw technical codes
 * like GRADE_12 or POVERTY_STATUS are never displayed to Verifier or Admin users.
 */
export function humanizePriorityText(text?: string | null): string {
  if (!text) return "";
  let out = String(text);

  Object.entries(GRADE_LEVEL_LABELS).forEach(([code, label]) => {
    out = out.replace(new RegExp(`\\b${code}\\b`, "gi"), label);
  });
  out = out.replace(/\bGRADE[_\s-]*(\d+)\b/gi, (_, num) => `Lớp ${num}`);

  Object.entries(HARDSHIP_CATEGORY_LABELS).forEach(([code, label]) => {
    out = out.replace(new RegExp(`\\b${code}\\b`, "g"), label);
  });

  for (const [pattern, replacement] of GROUP_REPLACEMENTS) {
    out = out.replace(pattern, replacement);
  }

  return out;
}

export function normalizeVnPhone(raw?: string | null): string {
  return String(raw || "").trim().replace(/[\s.-]+/g, "");
}

export function validateIdNumberFormat(idType: string | undefined, rawValue?: string | null): string | null {
  const value = String(rawValue || "").trim();
  const type = String(idType || "CCCD").toUpperCase();
  if (!value) return "Vui lòng nhập số CCCD hoặc giấy tờ định danh";
  if (type === "CCCD") {
    return CCCD_12_REGEX.test(value)
      ? null
      : "Số CCCD / Thẻ căn cước phải gồm đúng 12 chữ số";
  }
  if (type === "PERSONAL_ID") {
    return CCCD_12_REGEX.test(value)
      ? null
      : "Mã định danh cá nhân phải gồm đúng 12 chữ số";
  }
  if (type === "PASSPORT") {
    return PASSPORT_REGEX.test(value)
      ? null
      : "Số hộ chiếu phải gồm 6–12 ký tự chữ hoặc số";
  }
  return ALT_ID_REGEX.test(value)
    ? null
    : "Số giấy tờ định danh phải dài 4–30 ký tự hợp lệ";
}

export function validateAcademicYearFormat(rawValue?: string | null): string | null {
  const val = String(rawValue || "").trim();
  if (!val) return "Vui lòng nhập năm học (VD: 2026-2027)";
  const match = val.match(ACADEMIC_YEAR_REGEX);
  if (!match) return "Năm học phải theo định dạng YYYY-YYYY (VD: 2026-2027)";
  const start = Number(match[1]);
  const end = Number(match[2]);
  if (end !== start + 1 || start < 2015 || start > 2099) {
    return "Năm học không hợp lệ (hai năm phải liên tiếp, VD: 2026-2027)";
  }
  return null;
}

export function isMinorDob(dob?: any): boolean {
  if (!dob) return false;
  const d = typeof dob?.toDate === "function" ? dob.toDate() : new Date(dob);
  if (Number.isNaN(d.getTime())) return false;
  const eighteenth = new Date(d.getTime());
  eighteenth.setFullYear(eighteenth.getFullYear() + 18);
  return eighteenth > new Date();
}
