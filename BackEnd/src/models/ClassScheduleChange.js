const { Schema, model } = require("mongoose");

const timeSlot = new Schema({
  sessionId: { type: Schema.Types.ObjectId, ref: "Session", required: true },
  title: String,
  previousStart: Date,
  previousEnd: Date,
  nextStart: Date,
  nextEnd: Date,
}, { _id: false });

const schema = new Schema({
  classId: { type: Schema.Types.ObjectId, ref: "Class", required: true },
  version: { type: Number, required: true },
  planId: { type: Schema.Types.ObjectId, required: true },
  reason: String,
  previousFirstSessionAt: Date,
  firstSessionAt: Date,
  previousEnrollmentEnd: Date,
  enrollmentEnd: Date,
  respondBy: Date,
  reviewedBy: { type: Schema.Types.ObjectId, ref: "User", required: true },
  reviewedAt: Date,
  reviewNote: String,
  sessions: [timeSlot],
}, { timestamps: true });

schema.index({ classId: 1, version: 1 }, { unique: true });
module.exports = model("ClassScheduleChange", schema);
