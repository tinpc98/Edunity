const { Schema, model } = require("mongoose");

const recipientSchema = new Schema({
  studentId: { type: Schema.Types.ObjectId, ref: "User", required: true },
  confirmedAt: { type: Date, default: null },
}, { _id: false });

const schema = new Schema({
  sessionId: { type: Schema.Types.ObjectId, ref: "Session", required: true },
  openedBy: { type: Schema.Types.ObjectId, ref: "User", required: true },
  openedAt: { type: Date, required: true },
  closedAt: { type: Date, default: null },
  recipients: { type: [recipientSchema], required: true },
});

schema.index({ sessionId: 1, openedAt: -1, _id: -1 });
module.exports = model("SessionPresenceCheck", schema);
