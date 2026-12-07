const crypto = require("crypto");

function canonicalize(obj) {
  if (obj === null || obj === undefined) return null;
  if (obj instanceof Date) return obj.toISOString();
  if (typeof obj !== "object") return obj;
  if (Array.isArray(obj)) return obj.map(canonicalize);

  // If Mongoose document or has toObject
  if (typeof obj.toObject === "function") {
    obj = obj.toObject();
  }

  const sortedKeys = Object.keys(obj).sort();
  const result = {};
  for (const key of sortedKeys) {
    if (key.startsWith("_") && key !== "_id") continue; // skip private Mongoose fields
    result[key] = canonicalize(obj[key]);
  }
  return result;
}

function computeSnapshotHash(snapshot) {
  const canonical = canonicalize(snapshot);
  const jsonStr = JSON.stringify(canonical);
  return crypto.createHash("sha256").update(jsonStr).digest("hex");
}

module.exports = {
  canonicalize,
  computeSnapshotHash,
};
