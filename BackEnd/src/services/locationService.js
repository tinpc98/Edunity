const data = require("../data/administrativeDivisions.json");
const { AppError } = require("../utils/errors");

/**
 * Service providing standard administrative divisions under QĐ 19/2025/QĐ-TTg.
 */
class LocationService {
  constructor() {
    this.datasetVersion = data.version;
    this.effectiveDate = data.effectiveDate;
    this.provinces = data.provinces || [];
    this.wards = data.wards || [];

    // Lookup maps for O(1) checks
    this.provinceMap = new Map();
    for (const p of this.provinces) {
      this.provinceMap.set(String(p.code), p);
    }

    this.wardMap = new Map();
    for (const w of this.wards) {
      const key = `${String(w.provinceCode)}_${String(w.code)}`;
      this.wardMap.set(key, w);
    }
  }

  getDatasetMetadata() {
    return {
      source: data.source,
      documentNumber: data.documentNumber,
      version: this.datasetVersion,
      effectiveDate: this.effectiveDate,
      updatedAt: data.updatedAt,
      totalProvinces: this.provinces.length,
      totalWards: this.wards.length,
      wardCountByProvince: data.wardCountByProvince || {},
    };
  }

  getProvinces() {
    return this.provinces.filter((p) => p.status === "ACTIVE");
  }

  getProvinceByCode(provinceCode) {
    if (!provinceCode) return null;
    const strCode = String(provinceCode).trim();
    const p = this.provinceMap.get(strCode);
    if (!p || p.status !== "ACTIVE") return null;
    return p;
  }

  getWardsByProvince(provinceCode) {
    if (!provinceCode) return [];
    const strCode = String(provinceCode).trim();
    const p = this.provinceMap.get(strCode);
    if (!p || p.status !== "ACTIVE") return [];
    return this.wards.filter((w) => String(w.provinceCode) === strCode && w.status === "ACTIVE");
  }

  getWardByCode(provinceCode, wardCode) {
    if (!provinceCode || !wardCode) return null;
    const pCode = String(provinceCode).trim();
    const wCode = String(wardCode).trim();
    const key = `${pCode}_${wCode}`;
    const w = this.wardMap.get(key);
    if (!w || w.status !== "ACTIVE") return null;
    return w;
  }

  validateLocation(provinceCode, wardCode, { requireWard = false } = {}) {
    if (!provinceCode) {
      return { valid: false, error: "Vui lòng chọn tỉnh/thành phố đang cư trú" };
    }
    const p = this.getProvinceByCode(provinceCode);
    if (!p) {
      return { valid: false, error: `Tỉnh/thành phố với mã '${provinceCode}' không tồn tại hoặc đã hết hiệu lực` };
    }

    if (requireWard && !wardCode) {
      return { valid: false, error: "Vui lòng chọn xã/phường đang cư trú" };
    }

    if (wardCode) {
      const w = this.getWardByCode(provinceCode, wardCode);
      if (!w) {
        return {
          valid: false,
          error: `Xã/phường với mã '${wardCode}' không tồn tại thuộc tỉnh '${p.name}' (${provinceCode})`,
        };
      }
      return { valid: true, province: p, ward: w };
    }

    return { valid: true, province: p, ward: null };
  }

  getSpecialAdministrativeUnits() {
    return this.wards.filter((w) => w.administrativeType === "DAC_KHU" && w.status === "ACTIVE");
  }

  assertValidLocation(provinceCode, wardCode, options = {}) {
    const res = this.validateLocation(provinceCode, wardCode, options);
    if (!res.valid) {
      throw new AppError(res.error, "INVALID_LOCATION", 400);
    }
    return res;
  }
}

const locationService = new LocationService();
module.exports = locationService;
