const mongoose = require("mongoose");
const { Schema } = mongoose;

const MISSING_POLICIES = ["EXCLUDE_WITH_FLAG", "ZERO_AFTER_DEADLINE"];
const MULTIPLE_ATTEMPT_POLICIES = ["LATEST", "HIGHEST"];

const gradebookConfigSchema = new Schema(
  {
    classId: { type: Schema.Types.ObjectId, ref: "Class", required: true },
    teacherId: { type: Schema.Types.ObjectId, ref: "User", required: true },
    assignmentWeight: { type: Number, required: true, default: 40, min: 0, max: 100 },
    testWeight: { type: Number, required: true, default: 60, min: 0, max: 100 },
    attendanceWeight: { type: Number, required: true, default: 0, min: 0, max: 0 },
    scaleMax: { type: Number, required: true, default: 10 },
    roundingDecimals: { type: Number, default: 2, min: 1, max: 2 },
    missingPolicy: {
      type: String,
      enum: MISSING_POLICIES,
      default: "EXCLUDE_WITH_FLAG",
    },
    missingPolicyEffectiveFrom: { type: Date, default: null },
    multipleAttemptPolicy: {
      type: String,
      enum: MULTIPLE_ATTEMPT_POLICIES,
      default: "LATEST",
    },
    effectiveFrom: { type: Date, default: () => new Date() },
    postFinalizeEditWindowDays: { type: Number, default: 7, min: 1, max: 30 },
    // Fixed first-publication anchor for the 7-day edit window (OD-08: never extended on re-edit)
    firstFinalizedAt: { type: Date, default: null },
    editUnlockUntil: { type: Date, default: null },
    editUnlockReason: { type: String, trim: true, maxlength: 500, default: "" },
    editUnlockedBy: { type: Schema.Types.ObjectId, ref: "User", default: null },
    isFinalized: { type: Boolean, default: false },
    finalizedAt: { type: Date, default: null },
    finalizedBy: { type: Schema.Types.ObjectId, ref: "User", default: null },
    version: { type: Number, default: 1, min: 1 },
    updatedBy: { type: Schema.Types.ObjectId, ref: "User", default: null },
  },
  { timestamps: true }
);

gradebookConfigSchema.pre("validate", function validateWeights() {
  const sum = Number(this.assignmentWeight || 0) + Number(this.testWeight || 0);
  if (Math.abs(sum - 100) > 0.0001) {
    this.invalidate("assignmentWeight", "Tổng trọng số bài tập và kiểm tra phải bằng 100%.");
  }
  if (Number(this.attendanceWeight || 0) !== 0) {
    this.invalidate("attendanceWeight", "Chuyên cần không được đưa vào công thức tính điểm tổng hợp.");
  }
});

gradebookConfigSchema.index({ classId: 1 }, { unique: true });

gradebookConfigSchema.statics.MISSING_POLICIES = MISSING_POLICIES;
gradebookConfigSchema.statics.MULTIPLE_ATTEMPT_POLICIES = MULTIPLE_ATTEMPT_POLICIES;

module.exports = mongoose.model("GradebookConfig", gradebookConfigSchema);
