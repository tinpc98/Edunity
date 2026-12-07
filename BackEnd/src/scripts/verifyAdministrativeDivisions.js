/**
 * Data integrity verification script for Vietnam Administrative Divisions
 * under Prime Minister Decision No. 19/2025/QĐ-TTg.
 */
const data = require("../data/administrativeDivisions.json");

const EXPECTED_PROVINCES_COUNT = 34;
const EXPECTED_WARDS_COUNT = 3321;

const OFFICIAL_PROVINCE_WARD_COUNTS = {
  "01": 126, // Hà Nội
  "04": 56,  // Cao Bằng
  "08": 124, // Tuyên Quang
  "11": 45,  // Điện Biên
  "12": 38,  // Lai Châu
  "14": 75,  // Sơn La
  "15": 99,  // Lào Cai
  "19": 92,  // Thái Nguyên
  "20": 65,  // Lạng Sơn
  "22": 54,  // Quảng Ninh
  "24": 99,  // Bắc Ninh
  "25": 148, // Phú Thọ
  "31": 114, // Hải Phòng
  "33": 104, // Hưng Yên
  "37": 129, // Ninh Bình
  "38": 166, // Thanh Hóa
  "40": 130, // Nghệ An
  "42": 69,  // Hà Tĩnh
  "44": 78,  // Quảng Trị
  "46": 40,  // Huế
  "48": 94,  // Đà Nẵng
  "51": 96,  // Quảng Ngãi
  "52": 135, // Gia Lai
  "56": 65,  // Khánh Hòa
  "66": 102, // Đắk Lắk
  "68": 124, // Lâm Đồng
  "75": 95,  // Đồng Nai
  "79": 168, // TP. Hồ Chí Minh
  "80": 96,  // Tây Ninh
  "82": 102, // Đồng Tháp
  "86": 124, // Vĩnh Long
  "91": 102, // An Giang
  "92": 103, // Cần Thơ
  "96": 64,  // Cà Mau
};

function verifyIntegrity() {
  const errors = [];
  const warnings = [];

  // 1. Metadata check
  if (data.documentNumber !== "19/2025/QĐ-TTg") {
    errors.push(`Document number mismatch: got ${data.documentNumber}`);
  }
  if (data.effectiveDate !== "2025-07-01") {
    errors.push(`Effective date mismatch: got ${data.effectiveDate}`);
  }
  if (data.version !== "QĐ-19/2025") {
    errors.push(`Version mismatch: got ${data.version}`);
  }

  // 2. Counts check
  if (data.provinces.length !== EXPECTED_PROVINCES_COUNT) {
    errors.push(`Province count mismatch: expected ${EXPECTED_PROVINCES_COUNT}, got ${data.provinces.length}`);
  }
  if (data.wards.length !== EXPECTED_WARDS_COUNT) {
    errors.push(`Ward count mismatch: expected ${EXPECTED_WARDS_COUNT}, got ${data.wards.length}`);
  }

  // 3. Province codes check
  const provinceCodeSet = new Set();
  data.provinces.forEach((p, idx) => {
    if (typeof p.code !== "string" || !/^\d{2}$/.test(p.code)) {
      errors.push(`Invalid province code format at index ${idx}: '${p.code}' (must be 2-digit string)`);
    }
    if (provinceCodeSet.has(p.code)) {
      errors.push(`Duplicate province code detected: '${p.code}'`);
    }
    provinceCodeSet.add(p.code);

    if (!p.name || typeof p.name !== "string") {
      errors.push(`Missing province name for code '${p.code}'`);
    }
  });

  // 4. Ward codes and relationships check
  const wardCodeSet = new Set();
  const wardsPerProvince = {};

  data.wards.forEach((w, idx) => {
    if (typeof w.code !== "string" || !/^\d{5}$/.test(w.code)) {
      errors.push(`Invalid ward code format at index ${idx}: '${w.code}' (must be 5-digit string with leading zeros)`);
    }
    if (wardCodeSet.has(w.code)) {
      errors.push(`Duplicate ward code detected: '${w.code}'`);
    }
    wardCodeSet.add(w.code);

    if (!provinceCodeSet.has(w.provinceCode)) {
      errors.push(`Ward '${w.code}' references non-existent provinceCode '${w.provinceCode}'`);
    }

    wardsPerProvince[w.provinceCode] = (wardsPerProvince[w.provinceCode] || 0) + 1;
  });

  // 5. Per-province quota check against QĐ 19/2025 official document
  Object.entries(OFFICIAL_PROVINCE_WARD_COUNTS).forEach(([pCode, expectedQuota]) => {
    const actualCount = wardsPerProvince[pCode] || 0;
    if (actualCount !== expectedQuota) {
      errors.push(`Province ${pCode} ward quota mismatch: expected ${expectedQuota}, got ${actualCount}`);
    }
  });

  // 6. Check special administrative units (Đặc khu)
  const dacKhuList = data.wards.filter((w) => w.administrativeType === "DAC_KHU" || (w.name && w.name.includes("Đặc khu")));
  if (dacKhuList.length !== 13) {
    errors.push(`Expected 13 special administrative units (Đặc khu), got ${dacKhuList.length}`);
  }

  console.log("=== KẾT QUẢ KIỂM TRA TÍNH TOÀN VẸN DANH MỤC ĐỊA GIỚI (QĐ 19/2025/QĐ-TTg) ===");
  console.log(`- Nguồn dữ liệu: ${data.source}`);
  console.log(`- Số hiệu văn bản: ${data.documentNumber}`);
  console.log(`- Ngày hiệu lực: ${data.effectiveDate}`);
  console.log(`- Phiên bản: ${data.version}`);
  console.log(`- Tổng số tỉnh/thành: ${data.provinces.length} (Chuẩn: 34)`);
  console.log(`- Tổng số xã/phường/đặc khu: ${data.wards.length} (Chuẩn: 3321)`);
  console.log(`- Số đặc khu hành chính: ${dacKhuList.length} (Chuẩn: 13)`);

  if (errors.length > 0) {
    console.error(`\n❌ PHÁT HIỆN ${errors.length} LỖI TOÀN VẸN:`);
    errors.forEach((err, i) => console.error(`  ${i + 1}. ${err}`));
    process.exit(1);
  } else {
    console.log("\n✅ DỮ LIỆU ĐẠT 100% TIÊU CHUẨN TOÀN VẸN VÀ KHỚP VĂN BẢN CHÍNH THỨC.");
  }
}

if (require.main === module) {
  verifyIntegrity();
}

module.exports = { verifyIntegrity, OFFICIAL_PROVINCE_WARD_COUNTS };
