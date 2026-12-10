const { Schema, model } = require("mongoose");
const id = (ref) => ({ type: Schema.Types.ObjectId, ref });

const schema = new Schema({
  scope: { type: String, enum: ["CLASS", "SESSION"], required: true },
  eventId: { type: Schema.Types.ObjectId, required: true },
  studentId: id("User"),
  enrollmentId: id("Enrollment"),
  classId: id("Class"),
  scheduleVersion: Number,
  originalSessionId: id("Session"),
  refundSlotId: id("Session"),
  effectiveSessionId: id("Session"),
  oldStart: Date,
  oldEnd: Date,
  newStart: Date,
  newEnd: Date,
  scheduleReason: String,
  studentNote: String,
  studentRespondBy: Date,
  status: { type: String, enum: ["PENDING", "APPROVED", "DECLINED", "SUPERSEDED"], default: "PENDING" },
  decisionBy: id("User"),
  decisionAt: Date,
  familyLinkId: id("FamilyLink"),
  refundCaseId: id("RefundCase"),
}, { timestamps: true });

schema.index({ enrollmentId: 1, scope: 1, eventId: 1, scheduleVersion: 1 }, { unique: true });
schema.index({ studentId: 1, createdAt: -1 });
schema.index({ effectiveSessionId: 1, studentId: 1, status: 1 });
module.exports = model("ScheduleRefundRequest", schema);
