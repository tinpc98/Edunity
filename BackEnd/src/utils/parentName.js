const { normalizePersonName } = require("./pii");

function parentName(value) {
  const name = typeof value === "string" ? value.normalize("NFC").trim().replace(/\s+/g, " ") : "";
  if (name.length > 120 || !/^\p{L}[\p{L}\p{M} .’'-]*$/u.test(name)) return null;
  if (/^(PHU HUYNH(?: CUA\b.*)?|PARENT|CHUA CAP NHAT(?: HO TEN)?)$/.test(normalizePersonName(name))) return null;
  return name;
}

module.exports = { parentName };
