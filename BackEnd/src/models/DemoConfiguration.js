const { Schema, model } = require("mongoose");

const schema = new Schema({
  _id: String,
  classId: { type: Schema.Types.ObjectId, ref: "Class", required: true },
  sessionId: { type: Schema.Types.ObjectId, ref: "Session", default: null },
  controllerIds: [{ type: Schema.Types.ObjectId, ref: "User" }],
  durationMinutes: { type: Number, min: 15, max: 180, required: true },
}, { timestamps: true });

module.exports = model("DemoConfiguration", schema);
