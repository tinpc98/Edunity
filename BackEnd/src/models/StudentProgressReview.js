const mongoose = require("mongoose");
const { Schema } = mongoose;

const REVIEW_TYPES = ["PERIODIC", "FINAL_SUMMARY"];
const REVIEW_STATUSES = ["DRAFT", "PUBLISHED", "REVISED"];

const metricsSnapshotSchema = new Schema(
  {
    assignmentAverage10: { type: Number, default: null },
    testAverage10: { type: Number, default: null },
    finalScore10: { type: Number, default: null },
    isProvisional: { type: Boolean, default: false },
    completedAssignments: { type: Number, default: 0 },
    totalAssignments: { type: Number, default: 0 },
    completedAssessments: { type: Number, default: 0 },
    totalAssessments: { type: Number, default: 0 },
    attendanceRate: { type: Number, default: null },
    sessionsCompleted: { type: Number, default: 0 },
    sessionsPresent: { type: Number, default: 0 },
    sessionsLate: { type: Number, default: 0 },
    sessionsPartial: { type: Number, default: 0 },
    sessionsAbsent: { type: Number, default: 0 },
    sessionsExcused: { type: Number, default: 0 },
    sessionsUnrecorded: { type: Number, default: 0 },
    weightsSnapshot: {
      assignmentWeight: { type: Number, default: 40 },
      testWeight: { type: Number, default: 60 },
      missingPolicy: { type: String, default: "EXCLUDE_WITH_FLAG" },
    },
    sourceItems: {
      type: [
        {
          kind: { type: String, enum: ["ASSIGNMENT", "ASSESSMENT"] },
          itemId: { type: Schema.Types.ObjectId },
          title: { type: String },
          score: { type: Number, default: null },
          maxScore: { type: Number, default: null },
          normalizedScore10: { type: Number, default: null },
          state: { type: String },
          policyZero: { type: Boolean, default: false },
        },
      ],
      default: [],
    },
  },
  { _id: false }
);

const revisionEntrySchema = new Schema(
  {
    version: { type: Number, required: true },
    publishedAt: { type: Date, required: true },
    publishedBy: { type: Schema.Types.ObjectId, ref: "User", required: true },
    reason: { type: String, trim: true, maxlength: 500, default: "" },
    metricsSnapshot: { type: metricsSnapshotSchema, default: null },
    teacherComment: { type: String, default: "" },
    academicKnowledge: { type: String, default: "" },
    taskCompletion: { type: String, default: "" },
    studyAttitude: { type: String, default: "" },
    progressSummary: { type: String, default: "" },
    strengths: { type: [String], default: [] },
    areasToImprove: { type: [String], default: [] },
    practicePlan: { type: String, default: "" },
  },
  { _id: false }
);

const studentProgressReviewSchema = new Schema(
  {
    classId: { type: Schema.Types.ObjectId, ref: "Class", required: true },
    studentId: { type: Schema.Types.ObjectId, ref: "User", required: true },
    enrollmentId: { type: Schema.Types.ObjectId, ref: "Enrollment", required: true },
    teacherId: { type: Schema.Types.ObjectId, ref: "User", required: true },
    reviewType: { type: String, enum: REVIEW_TYPES, required: true },
    periodLabel: { type: String, trim: true, maxlength: 100, default: "" },
    periodStart: { type: Date, default: null },
    periodEnd: { type: Date, default: null },
    status: { type: String, enum: REVIEW_STATUSES, required: true, default: "DRAFT" },

    metricsSnapshot: { type: metricsSnapshotSchema, default: null },

    academicKnowledge: { type: String, trim: true, maxlength: 1500, default: "" },
    taskCompletion: { type: String, trim: true, maxlength: 1500, default: "" },
    studyAttitude: { type: String, trim: true, maxlength: 1500, default: "" },
    progressSummary: { type: String, trim: true, maxlength: 1500, default: "" },
    teacherComment: { type: String, trim: true, maxlength: 3000, default: "" },
    strengths: { type: [String], default: [] },
    areasToImprove: { type: [String], default: [] },
    practicePlan: { type: String, trim: true, maxlength: 1500, default: "" },

    needsSupportFlag: { type: Boolean, default: false },
    needsSupportReasons: { type: [String], default: [] },

    // Flagged when source assignment/assessment grades change after final summary publication
    needsUpdate: { type: Boolean, default: false },
    needsUpdateReason: { type: String, trim: true, maxlength: 500, default: "" },

    // Holds unpublished draft edits on an already published review/summary
    draftRevision: { type: Schema.Types.Mixed, default: null },

    firstPublishedAt: { type: Date, default: null },
    publishedAt: { type: Date, default: null },
    publishedBy: { type: Schema.Types.ObjectId, ref: "User", default: null },
    isFinalized: { type: Boolean, default: false },
    finalizedAt: { type: Date, default: null },
    version: { type: Number, default: 1, min: 1 },
    revisionHistory: { type: [revisionEntrySchema], default: [] },
    isDemo: { type: Boolean, default: false },
  },
  { timestamps: true }
);

// Strictly at most ONE FINAL_SUMMARY per (classId, studentId)
studentProgressReviewSchema.index(
  { classId: 1, studentId: 1 },
  { unique: true, partialFilterExpression: { reviewType: "FINAL_SUMMARY" } }
);
studentProgressReviewSchema.index({ classId: 1, studentId: 1, reviewType: 1, createdAt: -1 });
studentProgressReviewSchema.index({ studentId: 1, status: 1, publishedAt: -1 });

studentProgressReviewSchema.statics.REVIEW_TYPES = REVIEW_TYPES;
studentProgressReviewSchema.statics.REVIEW_STATUSES = REVIEW_STATUSES;

module.exports = mongoose.model("StudentProgressReview", studentProgressReviewSchema);
