const { Schema, model } = require("mongoose");

module.exports = model("RolePermission", new Schema({
  _id: String,
  version: { type: Number, required: true },
  overrides: { type: Schema.Types.Mixed, default: {} },
}, { timestamps: true }));
