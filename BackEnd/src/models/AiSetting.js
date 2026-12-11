const mongoose = require("mongoose");
const { Schema } = mongoose;

/** Single document (_id "system"): admin on/off switch per AI feature, plus scheduled-job cursors. */
const aiSettingSchema = new Schema(
  {
    _id: { type: String, default: "system" },
    features: { type: Map, of: Boolean, default: {} }, // missing key = feature's default
    moderationCursor: {
      messages: { type: Date, default: null },
      reviews: { type: Date, default: null },
    },
    updatedBy: { type: Schema.Types.ObjectId, ref: "User", default: null },
  },
  { timestamps: true }
);

module.exports = mongoose.model("AiSetting", aiSettingSchema);
