const { Schema, model } = require("mongoose");

const schema = new Schema({
  parentId: { type: Schema.Types.ObjectId, ref: "User", required: true },
  codeDigest: { type: String, required: true },
  codeReservedUntilExpiry: Boolean,
  tokenDigest: { type: String, required: true, unique: true },
  expiresAt: { type: Date, required: true, expires: 0 },
  consumed: { type: Boolean, default: false },
}, { timestamps: true });

// Older invitations could reuse a consumed PIN. Apply the new reservation to new invitations only.
schema.index({ codeDigest: 1 }, {
  name: "family_invite_reserved_code",
  unique: true,
  partialFilterExpression: { codeReservedUntilExpiry: true },
});
schema.index({ codeDigest: 1, expiresAt: 1 });

module.exports = model("FamilyInvite", schema);
