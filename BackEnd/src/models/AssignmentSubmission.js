const mongoose = require("mongoose");
const { Schema } = mongoose;

const SUBMISSION_WORK_STATUSES = [
  "DRAFT",
  "SUBMITTED",
  "RESUBMITTED",
  "RETURNED_FOR_REVISION",
  "GRADED",
  "PUBLISHED",
];

const submissionAttachmentSchema = new Schema(
  {
    storageKey: { type: String, required: true, trim: true },
    fileName: { type: String, required: true, trim: true, maxlength: 200 },
    mimeType: { type: String, default: "application/octet-stream", trim: true },
    size: { type: Number, default: null, min: 0 },
  },
  { _id: true }
);

const versionGradeSnapshotSchema = new Schema(
  {
    score: { type: Number, default: null, min: 0 },
    maxScoreSnapshot: { type: Number, default: null, min: 1 },
    normalizedScore10: { type: Number, default: null, min: 0, max: 10 },
    teacherFeedback: { type: String, default: "", maxlength: 4000 },
    gradedBy: { type: Schema.Types.ObjectId, ref: "User", default: null },
    gradedAt: { type: Date, default: null },
    publishedBy: { type: Schema.Types.ObjectId, ref: "User", default: null },
    publishedAt: { type: Date, default: null },
  },
  { _id: false }
);

const submissionVersionSchema = new Schema(
  {
    versionNumber: { type: Number, required: true, min: 1 },
    submittedAt: { type: Date, required: true },
    isLate: { type: Boolean, default: false },
    lateMinutes: { type: Number, default: 0, min: 0 },
    textContent: { type: String, default: "", maxlength: 20000 },
    attachments: { type: [submissionAttachmentSchema], default: [] },
    studentNote: { type: String, default: "", maxlength: 1000 },
    idempotencyKey: { type: String, default: null, maxlength: 128 },
    gradeSnapshot: { type: versionGradeSnapshotSchema, default: null },
  },
  { _id: false }
);

const draftWorkSchema = new Schema(
  {
    textContent: { type: String, default: "", maxlength: 20000 },
    studentNote: { type: String, default: "", maxlength: 1000 },
    attachments: { type: [submissionAttachmentSchema], default: [] },
    updatedAt: { type: Date, default: null },
  },
  { _id: false }
);

const assignmentSubmissionSchema = new Schema(
  {
    assignmentId: { type: Schema.Types.ObjectId, ref: "Assignment", required: true },
    classId: { type: Schema.Types.ObjectId, ref: "Class", required: true },
    studentId: { type: Schema.Types.ObjectId, ref: "User", required: true },
    enrollmentId: { type: Schema.Types.ObjectId, ref: "Enrollment", required: true },
    workStatus: {
      type: String,
      enum: SUBMISSION_WORK_STATUSES,
      required: true,
      default: "SUBMITTED",
    },
    draft: { type: draftWorkSchema, default: null },
    activeVersionNumber: { type: Number, required: true, min: 0, default: 0 },
    versions: { type: [submissionVersionSchema], default: [] },
    isLateLatest: { type: Boolean, default: false },
    lateMinutesLatest: { type: Number, default: 0, min: 0 },
    latestSubmittedAt: { type: Date, default: null },
    score: { type: Number, default: null, min: 0 },
    maxScoreSnapshot: { type: Number, required: true, min: 1 },
    normalizedScore10: { type: Number, default: null, min: 0, max: 10 },
    gradedVersionNumber: { type: Number, default: null, min: 1 },
    teacherFeedback: { type: String, default: "", maxlength: 4000 },
    returnReason: { type: String, default: "", maxlength: 1000 },
    resubmitDueAt: { type: Date, default: null },
    gradedBy: { type: Schema.Types.ObjectId, ref: "User", default: null },
    gradedAt: { type: Date, default: null },
    publishedBy: { type: Schema.Types.ObjectId, ref: "User", default: null },
    publishedAt: { type: Date, default: null },
    lastIdempotencyKey: { type: String, default: null, maxlength: 128 },
    version: { type: Number, default: 0, min: 0 },
    isDemo: { type: Boolean, default: false },
  },
  { timestamps: true }
);

assignmentSubmissionSchema.index({ assignmentId: 1, studentId: 1 }, { unique: true });
assignmentSubmissionSchema.index({ classId: 1, studentId: 1, workStatus: 1 });
assignmentSubmissionSchema.index({ assignmentId: 1, workStatus: 1, isLateLatest: 1 });

const AssignmentSubmission = mongoose.model("AssignmentSubmission", assignmentSubmissionSchema);
AssignmentSubmission.SUBMISSION_WORK_STATUSES = SUBMISSION_WORK_STATUSES;

module.exports = AssignmentSubmission;
