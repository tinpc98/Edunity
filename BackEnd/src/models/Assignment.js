const mongoose = require("mongoose");
const { Schema } = mongoose;
const { softDeletePlugin } = require("./plugins");

const ASSIGNMENT_STATUSES = ["DRAFT", "PUBLISHED", "CLOSED", "ARCHIVED"];

const attachmentSchema = new Schema(
  {
    storageKey: { type: String, required: true, trim: true },
    fileName: { type: String, required: true, trim: true, maxlength: 200 },
    mimeType: { type: String, default: "application/octet-stream", trim: true },
    size: { type: Number, default: null, min: 0 },
  },
  { _id: true }
);

const targetSkillSchema = new Schema(
  {
    skillId: { type: Schema.Types.ObjectId, required: true },
    name: { type: String, required: true, trim: true, maxlength: 120 },
  },
  { _id: false }
);

const assignmentSchema = new Schema(
  {
    classId: { type: Schema.Types.ObjectId, ref: "Class", required: true },
    courseId: { type: Schema.Types.ObjectId, ref: "Course", required: true },
    teacherId: { type: Schema.Types.ObjectId, ref: "User", required: true },
    curriculumUnitId: { type: Schema.Types.ObjectId, ref: "CurriculumUnit", default: null },
    sessionId: { type: Schema.Types.ObjectId, ref: "Session", default: null },
    originalSessionId: { type: Schema.Types.ObjectId, ref: "Session", default: null },
    objectiveIds: { type: [Schema.Types.ObjectId], default: [] },
    targetSkills: { type: [targetSkillSchema], default: [] },
    title: { type: String, required: true, trim: true, maxlength: 200 },
    description: { type: String, required: true, trim: true, maxlength: 10000 },
    instructions: { type: String, default: "", trim: true, maxlength: 5000 },
    attachments: { type: [attachmentSchema], default: [] },
    maxScore: { type: Number, required: true, default: 10, min: 1, max: 1000 },
    publishAt: { type: Date, default: null },
    dueAt: { type: Date, required: true },
    allowLateSubmission: { type: Boolean, default: false },
    lateUntil: { type: Date, default: null },
    allowResubmission: { type: Boolean, default: true },
    maxAttempts: { type: Number, default: null, min: 1 },
    status: {
      type: String,
      enum: ASSIGNMENT_STATUSES,
      required: true,
      default: "DRAFT",
    },
    publishedAt: { type: Date, default: null },
    closedAt: { type: Date, default: null },
    archivedAt: { type: Date, default: null },
    contentRevision: { type: Number, default: 1, min: 1 },
    lockedForEditAt: { type: Date, default: null },
    isDemo: { type: Boolean, default: false },
  },
  { timestamps: true }
);

assignmentSchema.plugin(softDeletePlugin);

assignmentSchema.index({ classId: 1, status: 1, dueAt: 1 });
assignmentSchema.index({ sessionId: 1, isDeleted: 1 });
assignmentSchema.index({ teacherId: 1, status: 1 });
assignmentSchema.index({ isDemo: 1, isDeleted: 1 });

const Assignment = mongoose.model("Assignment", assignmentSchema);
Assignment.ASSIGNMENT_STATUSES = ASSIGNMENT_STATUSES;

module.exports = Assignment;
