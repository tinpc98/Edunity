const mongoose = require("mongoose");
const { Schema } = mongoose;
const { softDeletePlugin } = require("./plugins");

const QUESTION_TYPES = ["SINGLE_CHOICE", "TRUE_FALSE", "SHORT_ANSWER"];
const GRADING_MODES = ["AUTO", "MANUAL"];

const optionSchema = new Schema(
  {
    key: { type: String, required: true, trim: true, maxlength: 20 },
    text: { type: String, required: true, trim: true, maxlength: 2000 },
  },
  { _id: false }
);

const targetSkillSchema = new Schema(
  {
    skillId: { type: Schema.Types.ObjectId, required: true },
    name: { type: String, required: true, trim: true, maxlength: 120 },
  },
  { _id: false }
);

const assessmentQuestionSchema = new Schema(
  {
    assessmentId: { type: Schema.Types.ObjectId, ref: "Assessment", required: true },
    classId: { type: Schema.Types.ObjectId, ref: "Class", required: true },
    order: { type: Number, required: true, min: 1 },
    questionType: {
      type: String,
      enum: QUESTION_TYPES,
      required: true,
    },
    prompt: { type: String, required: true, trim: true, maxlength: 5000 },
    options: { type: [optionSchema], default: [] },
    // Hidden by default so student queries can never leak answer keys or solutions
    correctAnswerKey: { type: String, default: null, select: false },
    sampleAnswerGuide: { type: String, default: "", maxlength: 3000, select: false },
    explanation: { type: String, default: "", maxlength: 3000, select: false },
    points: { type: Number, required: true, min: 0.01, max: 100 },
    difficulty: {
      type: String,
      enum: ["EASY", "MEDIUM", "HARD"],
      default: "MEDIUM",
    },
    sourceBankQuestionId: { type: Schema.Types.ObjectId, ref: "TeacherQuestion", default: null },
    objectiveIds: { type: [Schema.Types.ObjectId], default: [] },
    targetSkills: { type: [targetSkillSchema], default: [] },
    gradingMode: {
      type: String,
      enum: GRADING_MODES,
      required: true,
    },
  },
  { timestamps: true }
);

assessmentQuestionSchema.plugin(softDeletePlugin);

assessmentQuestionSchema.index(
  { assessmentId: 1, order: 1 },
  { unique: true, partialFilterExpression: { isDeleted: false } }
);
assessmentQuestionSchema.index({ classId: 1, assessmentId: 1 });

const AssessmentQuestion = mongoose.model("AssessmentQuestion", assessmentQuestionSchema);
AssessmentQuestion.QUESTION_TYPES = QUESTION_TYPES;
AssessmentQuestion.GRADING_MODES = GRADING_MODES;

module.exports = AssessmentQuestion;
