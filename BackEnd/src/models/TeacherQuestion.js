const mongoose = require("mongoose");
const { Schema } = mongoose;
const { GRADE_LEVELS } = require("./constants");
const { softDeletePlugin } = require("./plugins");

const QUESTION_TYPES = ["SINGLE_CHOICE", "TRUE_FALSE", "SHORT_ANSWER"];
const DIFFICULTIES = ["EASY", "MEDIUM", "HARD"];

const optionSchema = new Schema(
  {
    key: { type: String, required: true, trim: true, maxlength: 20 },
    text: { type: String, required: true, trim: true, maxlength: 2000 },
  },
  { _id: false }
);

const attachmentMetaSchema = new Schema(
  {
    fileName: { type: String, required: true, trim: true, maxlength: 255 },
    storageKey: { type: String, default: "", trim: true, maxlength: 500 },
    mimeType: { type: String, default: "", trim: true, maxlength: 120 },
    size: { type: Number, default: 0, min: 0 },
  },
  { _id: false }
);

const teacherQuestionSchema = new Schema(
  {
    teacherId: { type: Schema.Types.ObjectId, ref: "User", required: true },
    gradeLevel: { type: String, enum: [...GRADE_LEVELS, null], default: null },
    subjectId: { type: Schema.Types.ObjectId, ref: "Subject", default: null },
    courseId: { type: Schema.Types.ObjectId, ref: "Course", default: null },
    questionType: {
      type: String,
      enum: QUESTION_TYPES,
      required: true,
      default: "SINGLE_CHOICE",
    },
    difficulty: {
      type: String,
      enum: DIFFICULTIES,
      required: true,
      default: "MEDIUM",
    },
    prompt: { type: String, required: true, trim: true, maxlength: 5000 },
    options: { type: [optionSchema], default: [] },
    correctAnswerKey: { type: String, default: null },
    sampleAnswerGuide: { type: String, default: "", trim: true, maxlength: 3000 },
    explanation: { type: String, default: "", trim: true, maxlength: 3000 },
    suggestedPoints: { type: Number, required: true, min: 0.25, max: 10, default: 1 },
    attachments: { type: [attachmentMetaSchema], default: [] },
    archivedAt: { type: Date, default: null },
  },
  { timestamps: true }
);

teacherQuestionSchema.plugin(softDeletePlugin);

teacherQuestionSchema.index({ teacherId: 1, isDeleted: 1, archivedAt: 1, difficulty: 1 });
teacherQuestionSchema.index({ teacherId: 1, isDeleted: 1, questionType: 1, subjectId: 1 });
teacherQuestionSchema.index({ teacherId: 1, isDeleted: 1, archivedAt: 1, gradeLevel: 1, subjectId: 1 });

const TeacherQuestion = mongoose.model("TeacherQuestion", teacherQuestionSchema);
TeacherQuestion.QUESTION_TYPES = QUESTION_TYPES;
TeacherQuestion.DIFFICULTIES = DIFFICULTIES;

module.exports = TeacherQuestion;
