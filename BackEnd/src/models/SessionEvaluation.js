const mongoose = require("mongoose");
const { Schema } = mongoose;

const EVALUATION_STATUSES = [
  "PENDING",
  "DRAFT",
  "PUBLISHED",
  "NOT_EVALUATED_ABSENT",
  "EXCUSED_TRANSFER_OUT",
];

const MASTERY_LEVELS = [
  "VERY_GOOD",
  "GOOD_UNDERSTANDING",
  "AVERAGE",
  "NEEDS_CONSOLIDATION",
  "NEEDS_SUPPORT",
  "NOT_EVALUATED",
  // Legacy levels preserved for historical evaluations
  "GOOD",
  "ACHIEVED",
  "PARTIAL",
  "NOT_ACHIEVED",
];

const ATTITUDE_LEVELS = [
  "VERY_ACTIVE",
  "ACTIVE",
  "MEETS_REQUIREMENTS",
  "NEEDS_IMPROVEMENT",
  "NEEDS_MORE_PRACTICE",
  "NOT_EVALUATED",
  // Legacy levels preserved for historical evaluations
  "GOOD",
  "ACHIEVED",
  "PARTIAL",
  "NOT_ACHIEVED",
];

const ATTENDANCE_SNAPSHOT_STATUSES = [
  "PRESENT",
  "LATE",
  "PARTIAL_ATTENDANCE",
  "ABSENT",
  "EXCUSED",
  "NOT_EVALUATED",
  "UNRECORDED",
];

const skillRefSchema = new Schema(
  {
    skillId: { type: Schema.Types.ObjectId, required: true },
    name: { type: String, required: true, trim: true, maxlength: 120 },
  },
  { _id: false }
);

const objectiveRatingSchema = new Schema(
  {
    objectiveId: { type: Schema.Types.ObjectId, required: true },
    title: { type: String, required: true, trim: true, maxlength: 200 },
    level: { type: String, enum: MASTERY_LEVELS, required: true },
  },
  { _id: false }
);

const skillRatingSchema = new Schema(
  {
    skillId: { type: Schema.Types.ObjectId, required: true },
    name: { type: String, required: true, trim: true, maxlength: 120 },
    level: { type: String, enum: MASTERY_LEVELS, required: true },
  },
  { _id: false }
);

const draftRevisionSchema = new Schema(
  {
    masteryLevel: { type: String, enum: [...MASTERY_LEVELS, null], default: null },
    objectiveCompletionLevel: { type: String, enum: [...MASTERY_LEVELS, null], default: null },
    attitudeLevel: { type: String, enum: [...ATTITUDE_LEVELS, null], default: null },
    notEvaluatedReason: { type: String, trim: true, maxlength: 500, default: "" },
    objectiveIds: { type: [Schema.Types.ObjectId], default: [] },
    skillsAchieved: { type: [skillRefSchema], default: [] },
    objectiveAssessments: { type: [objectiveRatingSchema], default: [] },
    skillAssessments: { type: [skillRatingSchema], default: [] },
    improvementAreas: { type: [String], default: [] },
    personalComment: { type: String, trim: true, maxlength: 2000, default: "" },
    nextPracticeContent: { type: String, trim: true, maxlength: 1000, default: "" },
    savedAt: { type: Date, default: null },
  },
  { _id: false }
);

const editHistoryEntrySchema = new Schema(
  {
    editedBy: { type: Schema.Types.ObjectId, ref: "User", required: true },
    editedAt: { type: Date, required: true },
    reason: { type: String, required: true, trim: true, maxlength: 500 },
    previousMasteryLevel: { type: String, default: null },
    newMasteryLevel: { type: String, default: null },
    previousComment: { type: String, default: "" },
    newComment: { type: String, default: "" },
    previousNextPractice: { type: String, default: "" },
    newNextPractice: { type: String, default: "" },
  },
  { _id: false }
);

const sessionEvaluationSchema = new Schema(
  {
    sessionId: { type: Schema.Types.ObjectId, ref: "Session", required: true },
    classId: { type: Schema.Types.ObjectId, ref: "Class", required: true },
    teacherId: { type: Schema.Types.ObjectId, ref: "User", required: true },
    studentId: { type: Schema.Types.ObjectId, ref: "User", required: true },
    enrollmentId: { type: Schema.Types.ObjectId, ref: "Enrollment", required: true },
    curriculumUnitId: { type: Schema.Types.ObjectId, ref: "CurriculumUnit", default: null },

    attendanceStatusSnapshot: {
      type: String,
      enum: ATTENDANCE_SNAPSHOT_STATUSES,
      required: true,
      default: "UNRECORDED",
    },
    attendanceDurationSeconds: { type: Number, default: null, min: 0 },
    attendancePercentageSnapshot: { type: Number, default: null, min: 0, max: 100 },

    status: {
      type: String,
      enum: EVALUATION_STATUSES,
      required: true,
      default: "PENDING",
    },

    masteryLevel: {
      type: String,
      enum: [...MASTERY_LEVELS, null],
      default: null,
    },
    objectiveCompletionLevel: {
      type: String,
      enum: [...MASTERY_LEVELS, null],
      default: null,
    },
    attitudeLevel: {
      type: String,
      enum: [...ATTITUDE_LEVELS, null],
      default: null,
    },
    notEvaluatedReason: { type: String, trim: true, maxlength: 500, default: "" },

    objectiveIds: { type: [Schema.Types.ObjectId], default: [] },
    skillsAchieved: { type: [skillRefSchema], default: [] },
    objectiveAssessments: { type: [objectiveRatingSchema], default: [] },
    skillAssessments: { type: [skillRatingSchema], default: [] },
    improvementAreas: { type: [String], default: [] },

    personalComment: { type: String, trim: true, maxlength: 2000, default: "" },
    nextPracticeContent: { type: String, trim: true, maxlength: 1000, default: "" },

    // Holds unpublished edits when a PUBLISHED evaluation is edited as draft
    draftRevision: { type: draftRevisionSchema, default: null },

    needsReview: { type: Boolean, default: false },
    needsReviewReason: { type: String, trim: true, maxlength: 500, default: "" },
    needsReviewFlaggedAt: { type: Date, default: null },

    draftSavedAt: { type: Date, default: null },
    publishedAt: { type: Date, default: null },
    publishedBy: { type: Schema.Types.ObjectId, ref: "User", default: null },
    editHistory: { type: [editHistoryEntrySchema], default: [] },
    version: { type: Number, default: 0, min: 0 },
    isDemo: { type: Boolean, default: false },
  },
  { timestamps: true }
);

sessionEvaluationSchema.index({ sessionId: 1, studentId: 1 }, { unique: true });
sessionEvaluationSchema.index({ classId: 1, studentId: 1, status: 1 });
sessionEvaluationSchema.index({ teacherId: 1, status: 1, sessionId: 1 });
sessionEvaluationSchema.index({ classId: 1, sessionId: 1, status: 1 });

sessionEvaluationSchema.statics.EVALUATION_STATUSES = EVALUATION_STATUSES;
sessionEvaluationSchema.statics.MASTERY_LEVELS = MASTERY_LEVELS;
sessionEvaluationSchema.statics.ATTITUDE_LEVELS = ATTITUDE_LEVELS;
sessionEvaluationSchema.statics.ATTENDANCE_SNAPSHOT_STATUSES = ATTENDANCE_SNAPSHOT_STATUSES;

module.exports = mongoose.model("SessionEvaluation", sessionEvaluationSchema);
