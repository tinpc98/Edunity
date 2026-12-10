const { Schema, model } = require("mongoose");

module.exports = model("FamilyInviteAttempt", new Schema({
  _id: String,
  count: Number,
  expiresAt: { type: Date, expires: 0 },
}));
