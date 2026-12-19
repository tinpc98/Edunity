const mongoose = require("mongoose");
const { Schema } = mongoose;

const GRADE_HISTORY_ENTITY_TYPES = [
  "ASSIGNMENT_SUBMISSION",
  "ASSESSMENT_ATTEMPT",
  "GRADEBOOK_CONFIG",
  "PROGRESS_REVIEW",
];

const GRADE_HISTORY_ACTIONS = [
  "INITIAL_PUBLISH",
  "SCORE_UPDATED",
  "WEIGHT_CHANGED",
  "FINAL_SUMMARY_ADJUSTED",
  "PERIODIC_REVIEW_REVISED",
  "ADMIN_EDIT_UNLOCKED",
];

const gradeHistorySchema = new Schema(
  {
    classId: { type: Schema.Types.ObjectId, ref: "Class", required: true },
    studentId: { type: Schema.Types.ObjectId, ref: "User", default: null },
    entityType: {
      type: String,
      enum: GRADE_HISTORY_ENTITY_TYPES,
      required: true,
    },
    entityId: { type: Schema.Types.ObjectId, required: true },
    action: {
      type: String,
      enum: GRADE_HISTORY_ACTIONS,
      required: true,
    },
    actorId: { type: Schema.Types.ObjectId, ref: "User", required: true },
    actorRole: {
      type: String,
      enum: ["TEACHER", "ADMIN"],
      required: true,
    },
    previousValue: { type: Schema.Types.Mixed, required: true },
    newValue: { type: Schema.Types.Mixed, required: true },
    reason: { type: String, trim: true, maxlength: 500, default: "" },
  },
  { timestamps: { createdAt: true, updatedAt: false } }
);

gradeHistorySchema.index({ classId: 1, createdAt: -1 });
gradeHistorySchema.index({ classId: 1, studentId: 1, createdAt: -1 });
gradeHistorySchema.index({ entityType: 1, entityId: 1, createdAt: -1 });

const GradeHistory = mongoose.model("GradeHistory", gradeHistorySchema);
GradeHistory.GRADE_HISTORY_ENTITY_TYPES = GRADE_HISTORY_ENTITY_TYPES;
GradeHistory.GRADE_HISTORY_ACTIONS = GRADE_HISTORY_ACTIONS;

module.exports = GradeHistory;
