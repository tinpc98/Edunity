const mongoose = require("mongoose");
const { Schema } = mongoose;
const { softDeletePlugin } = require("./plugins");

const ASSESSMENT_TYPES = [
  "DIAGNOSTIC_PRE",
  "MID_SESSION",
  "POST_SESSION",
  "UNIT_QUIZ",
  "FINAL_EXAM",
];

const ASSESSMENT_STATUSES = ["DRAFT", "PUBLISHED", "CLOSED", "ARCHIVED"];
const SCORING_METHODS = ["LATEST", "HIGHEST"];
const RESULT_POLICIES = ["AFTER_CLOSE", "AFTER_GRADE_PUBLISH", "IMMEDIATE_AFTER_SUBMIT"];
const ANSWER_POLICIES = ["AFTER_CLOSE", "AFTER_GRADE_PUBLISH", "NEVER"];

const targetSkillSchema = new Schema(
  {
    skillId: { type: Schema.Types.ObjectId, required: true },
    name: { type: String, required: true, trim: true, maxlength: 120 },
  },
  { _id: false }
);

const assessmentSchema = new Schema(
  {
    classId: { type: Schema.Types.ObjectId, ref: "Class", required: true },
    courseId: { type: Schema.Types.ObjectId, ref: "Course", required: true },
    teacherId: { type: Schema.Types.ObjectId, ref: "User", required: true },
    curriculumUnitId: { type: Schema.Types.ObjectId, ref: "CurriculumUnit", default: null },
    sessionId: { type: Schema.Types.ObjectId, ref: "Session", default: null },
    originalSessionId: { type: Schema.Types.ObjectId, ref: "Session", default: null },
    objectiveIds: { type: [Schema.Types.ObjectId], default: [] },
    targetSkills: { type: [targetSkillSchema], default: [] },
    assessmentType: {
      type: String,
      enum: ASSESSMENT_TYPES,
      required: true,
      default: "UNIT_QUIZ",
    },
    title: { type: String, required: true, trim: true, maxlength: 200 },
    description: { type: String, default: "", trim: true, maxlength: 5000 },
    instructions: { type: String, default: "", trim: true, maxlength: 5000 },
    openAt: { type: Date, required: true },
    closeAt: { type: Date, required: true },
    durationMinutes: { type: Number, required: true, min: 1, max: 180, default: 30 },
    maxAttempts: { type: Number, required: true, default: 1, min: 1, max: 3 },
    scoringMethod: {
      type: String,
      enum: SCORING_METHODS,
      required: true,
      default: "LATEST",
    },
    showResultPolicy: {
      type: String,
      enum: RESULT_POLICIES,
      required: true,
      default: "AFTER_CLOSE",
    },
    showAnswersPolicy: {
      type: String,
      enum: ANSWER_POLICIES,
      required: true,
      default: "AFTER_CLOSE",
    },
    totalPoints: { type: Number, required: true, default: 0, min: 0 },
    questionCount: { type: Number, required: true, default: 0, min: 0 },
    hasManualQuestions: { type: Boolean, default: false },
    status: {
      type: String,
      enum: ASSESSMENT_STATUSES,
      required: true,
      default: "DRAFT",
    },
    versionNumber: { type: Number, required: true, default: 1, min: 1 },
    clonedFromAssessmentId: { type: Schema.Types.ObjectId, ref: "Assessment", default: null },
    lockedForEditAt: { type: Date, default: null },
    publishedAt: { type: Date, default: null },
    closedAt: { type: Date, default: null },
    archivedAt: { type: Date, default: null },
    resultsPublishedAt: { type: Date, default: null },
    reopenedAt: { type: Date, default: null },
    reopenHistory: {
      type: [
        new Schema(
          {
            reopenedAt: { type: Date, required: true },
            reopenedBy: { type: Schema.Types.ObjectId, ref: "User", required: true },
            previousOpenAt: { type: Date, required: true },
            previousCloseAt: { type: Date, required: true },
            newOpenAt: { type: Date, required: true },
            newCloseAt: { type: Date, required: true },
            note: { type: String, default: "", maxlength: 1000 },
          },
          { _id: false }
        ),
      ],
      default: [],
    },
    requireExactTenPoints: { type: Boolean, default: false },
    autoDistributePoints: { type: Boolean, default: false },
    isDemo: { type: Boolean, default: false },
  },
  { timestamps: true }
);

assessmentSchema.plugin(softDeletePlugin);

assessmentSchema.index({ classId: 1, status: 1, openAt: 1 });
assessmentSchema.index({ status: 1, closeAt: 1 });
assessmentSchema.index({ sessionId: 1, isDeleted: 1 });
assessmentSchema.index({ isDemo: 1, isDeleted: 1 });

const Assessment = mongoose.model("Assessment", assessmentSchema);
Assessment.ASSESSMENT_TYPES = ASSESSMENT_TYPES;
Assessment.ASSESSMENT_STATUSES = ASSESSMENT_STATUSES;
Assessment.SCORING_METHODS = SCORING_METHODS;
Assessment.RESULT_POLICIES = RESULT_POLICIES;
Assessment.ANSWER_POLICIES = ANSWER_POLICIES;

module.exports = Assessment;
