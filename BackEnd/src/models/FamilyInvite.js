const { Schema, model } = require("mongoose");

const schema = new Schema({
  initiatorRole: { type: String, enum: ["PARENT", "STUDENT"], default: "PARENT", required: true },
  parentId: { type: Schema.Types.ObjectId, ref: "User", required() { return this.initiatorRole === "PARENT"; } },
  studentId: { type: Schema.Types.ObjectId, ref: "User", required() { return this.initiatorRole === "STUDENT"; } },
  revokedAt: { type: Date, default: null },
  revokedBy: { type: Schema.Types.ObjectId, ref: "User", default: null },
  codeDigest: { type: String, required: true },
  codeReservedUntilExpiry: Boolean,
  tokenDigest: { type: String, required: true, unique: true },
  fixedStudentCode: Boolean,
  credentialCipher: { type: String, select: false, required() { return this.fixedStudentCode === true && !this.revokedAt; } },
  sourceInviteId: { type: Schema.Types.ObjectId, ref: "FamilyInvite" },
  expiresAt: { type: Date, required() { return this.fixedStudentCode !== true; }, expires: 0 },
  consumed: { type: Boolean, default: false },
}, { timestamps: true });

// Legacy reservations last until TTL cleanup. Fixed codes stay reserved after rotation.
schema.index({ codeDigest: 1 }, {
  name: "family_invite_reserved_code",
  unique: true,
  partialFilterExpression: { codeReservedUntilExpiry: true },
});
schema.index({ codeDigest: 1, expiresAt: 1 });
schema.index({ studentId: 1, consumed: 1, revokedAt: 1, expiresAt: 1 }, {
  name: "family_invite_student_active",
  partialFilterExpression: { initiatorRole: "STUDENT" },
});

module.exports = model("FamilyInvite", schema);
