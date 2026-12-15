const mongoose = require("mongoose");
const { Schema } = mongoose;

const ATTEMPT_STATUSES = [
  "IN_PROGRESS",
  "SUBMITTED",
  "AUTO_SUBMITTED",
  "PENDING_MANUAL_GRADE",
  "GRADED",
  "PUBLISHED",
];

const optionSnapshotSchema = new Schema(
  {
    key: { type: String, required: true },
    text: { type: String, required: true },
  },
  { _id: false }
);

const targetSkillSnapshotSchema = new Schema(
  {
    skillId: { type: Schema.Types.ObjectId, required: true },
    name: { type: String, required: true },
  },
  { _id: false }
);

// Snapshot NEVER contains correctAnswerKey or explanation
const questionSnapshotSchema = new Schema(
  {
    questionId: { type: Schema.Types.ObjectId, required: true },
    order: { type: Number, required: true },
    questionType: { type: String, required: true },
    prompt: { type: String, required: true },
    options: { type: [optionSnapshotSchema], default: [] },
    points: { type: Number, required: true },
    objectiveIds: { type: [Schema.Types.ObjectId], default: [] },
    targetSkills: { type: [targetSkillSnapshotSchema], default: [] },
    gradingMode: { type: String, required: true },
  },
  { _id: false }
);

const answerSchema = new Schema(
  {
    questionId: { type: Schema.Types.ObjectId, required: true },
    selectedKey: { type: String, default: null, maxlength: 20 },
    textAnswer: { type: String, default: "", maxlength: 10000 },
    flaggedForReview: { type: Boolean, default: false },
    autoScore: { type: Number, default: null, min: 0 },
    manualScore: { type: Number, default: null, min: 0 },
    manualGraded: { type: Boolean, default: false },
    teacherComment: { type: String, default: "", maxlength: 2000 },
    isCorrect: { type: Boolean, default: null },
    savedAt: { type: Date, default: null },
  },
  { _id: false }
);

const assessmentAttemptSchema = new Schema(
  {
    assessmentId: { type: Schema.Types.ObjectId, ref: "Assessment", required: true },
    classId: { type: Schema.Types.ObjectId, ref: "Class", required: true },
    studentId: { type: Schema.Types.ObjectId, ref: "User", required: true },
    enrollmentId: { type: Schema.Types.ObjectId, ref: "Enrollment", required: true },
    attemptNumber: { type: Number, required: true, min: 1 },
    questionSnapshot: { type: [questionSnapshotSchema], default: [] },
    answers: { type: [answerSchema], default: [] },
    startedAt: { type: Date, required: true },
    serverExpiresAt: { type: Date, required: true },
    submittedAt: { type: Date, default: null },
    autoSubmitted: { type: Boolean, default: false },
    status: {
      type: String,
      enum: ATTEMPT_STATUSES,
      required: true,
      default: "IN_PROGRESS",
    },
    autoScore: { type: Number, default: 0, min: 0 },
    manualScore: { type: Number, default: 0, min: 0 },
    totalScore: { type: Number, default: null, min: 0 },
    maxScoreSnapshot: { type: Number, required: true, min: 0.25 },
    normalizedScore10: { type: Number, default: null, min: 0, max: 10 },
    teacherFeedback: { type: String, default: "", maxlength: 4000 },
    gradedBy: { type: Schema.Types.ObjectId, ref: "User", default: null },
    gradedAt: { type: Date, default: null },
    publishedBy: { type: Schema.Types.ObjectId, ref: "User", default: null },
    publishedAt: { type: Date, default: null },
    startIdempotencyKey: { type: String, default: null, maxlength: 128 },
    submitIdempotencyKey: { type: String, default: null, maxlength: 128 },
    tabSwitchCount: { type: Number, default: 0, min: 0 },
    fullscreenExitCount: { type: Number, default: 0, min: 0 },
    violations: {
      type: [
        new Schema(
          {
            type: {
              type: String,
              enum: ["TAB_SWITCH", "WINDOW_HIDDEN", "FULLSCREEN_EXIT", "PAGE_LEAVE"],
              required: true,
            },
            occurredAt: { type: Date, required: true },
          },
          { _id: false }
        ),
      ],
      default: [],
    },
    version: { type: Number, default: 0, min: 0 },
    isDemo: { type: Boolean, default: false },
  },
  { timestamps: true }
);

assessmentAttemptSchema.index({ assessmentId: 1, studentId: 1, attemptNumber: 1 }, { unique: true });
assessmentAttemptSchema.index(
  { assessmentId: 1, studentId: 1 },
  { unique: true, partialFilterExpression: { status: "IN_PROGRESS" } }
);
assessmentAttemptSchema.index({ status: 1, serverExpiresAt: 1 });
assessmentAttemptSchema.index({ classId: 1, studentId: 1, status: 1 });

const AssessmentAttempt = mongoose.model("AssessmentAttempt", assessmentAttemptSchema);
AssessmentAttempt.ATTEMPT_STATUSES = ATTEMPT_STATUSES;

module.exports = AssessmentAttempt;
