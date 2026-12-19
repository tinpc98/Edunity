const { Schema, model } = require("mongoose");

const schema = new Schema({
  classId: { type: Schema.Types.ObjectId, ref: "Class", required: true },
  enrollmentId: { type: Schema.Types.ObjectId, ref: "Enrollment", required: true },
  studentId: { type: Schema.Types.ObjectId, ref: "User", required: true },
  scheduleChangeId: { type: Schema.Types.ObjectId, ref: "ClassScheduleChange", required: true },
  version: { type: Number, required: true },
  respondBy: { type: Date, required: true },
  respondedAt: Date,
  status: { type: String, enum: ["PENDING", "PARENT_PENDING", "RETAINED", "ACCEPTED", "DECLINED", "EXPIRED", "CANCELLED"], default: "PENDING" },
}, { timestamps: true });

schema.index({ enrollmentId: 1, version: 1 }, { unique: true });
schema.index({ classId: 1, version: 1, status: 1 });
schema.index({ status: 1, respondBy: 1 });
schema.index({ studentId: 1, status: 1 });
module.exports = model("ClassScheduleConsent", schema);
