const { Schema, model } = require("mongoose");

const schema = new Schema({
  sessionId: { type: Schema.Types.ObjectId, ref: "Session", required: true, unique: true },
  classId: { type: Schema.Types.ObjectId, ref: "Class", required: true },
  teacherId: { type: Schema.Types.ObjectId, ref: "User", required: true },
  teacherName: String,
  className: String,
  sessionTitle: String,
  source: { type: String, enum: ["TEACHER_MANUAL"], required: true },
  scheduledEndAt: { type: Date, required: true },
  actualEndAt: { type: Date, required: true },
  earlyByMs: { type: Number, required: true },
  reason: { type: String, maxlength: 500 },
  reasonRequired: Boolean,
  notifiedAt: Date,
  notifiedStudentCount: Number,
  notifiedAdminCount: Number,
  reviewStatus: { type: String, enum: ["NOT_REQUIRED", "PENDING", "REVIEWED"], required: true },
  reviewedBy: { type: Schema.Types.ObjectId, ref: "User" },
  reviewedAt: Date,
  reviewNote: { type: String, maxlength: 1000 },
}, { timestamps: true });

schema.index({ reviewStatus: 1, actualEndAt: -1 });
schema.index({ teacherId: 1, actualEndAt: -1 });
module.exports = model("SessionEarlyEnd", schema);
