const mongoose = require("mongoose");
const { Schema } = mongoose;
const { GRADE_LEVELS, COURSE_LEVELS } = require("./constants");
const { softDeletePlugin, reviewablePlugin } = require("./plugins");

const scheduleEntrySchema = new Schema(
  {
    dayOfWeek: { type: Number, min: 0, max: 6, required: true }, // 0 = Sunday
    startTime: { type: String, required: true }, // "HH:mm"
    endTime: { type: String, required: true },
  },
  { _id: false }
);

const enrollmentPlanSchema = new Schema({
  action: { type: String, enum: ["CONTINUE", "CANCEL", "RESCHEDULE"], required: true },
  status: { type: String, enum: ["CHOSEN", "PENDING", "APPROVED", "REJECTED", "EXPIRED"], required: true },
  reason: String,
  delayDays: Number,
  proposedFirstSessionAt: Date,
  proposedEnrollmentEnd: Date,
  confirmedCount: Number,
  minimumEnrollment: Number,
  firstSessionAt: Date,
  requestedAt: Date,
  reviewedAt: Date,
  reviewNote: String,
}, { _id: true });

const pricingPolicySnapshotSchema = new Schema(
  {
    policyId: { type: Schema.Types.ObjectId, ref: "CoursePricingPolicy", default: null },
    policyKey: { type: String, trim: true, default: null },
    version: { type: Number, min: 1, default: null },
    scopeType: { type: String, default: null },
    classType: { type: String, default: null },
    allowFree: { type: Boolean, default: null },
    minPrice: { type: Schema.Types.Decimal128, default: null },
    maxPrice: { type: Schema.Types.Decimal128, default: null },
    minSessions: { type: Number, default: null },
    maxSessions: { type: Number, default: null },
    effectiveFrom: { type: Date, default: null },
    effectiveTo: { type: Date, default: null },
    capturedAt: { type: Date, default: null },
  },
  { _id: false }
);

const classSchema = new Schema(
  {
    courseId: { type: Schema.Types.ObjectId, ref: "Course", required: true },
    isDemo: { type: Boolean, default: false },
    demoArchived: Boolean,
    courseTitle: { type: String, required: true }, // denormalized
    teacherId: { type: Schema.Types.ObjectId, ref: "User", required: true }, // = createdBy, không cần field riêng
    teacherName: { type: String, required: true }, // denormalized
    categoryId: { type: Schema.Types.ObjectId, ref: "Category", required: true },
    subjectId: { type: Schema.Types.ObjectId, ref: "Subject", required: true },
    gradeLevel: { type: String, enum: GRADE_LEVELS, default: null },
    level: { type: String, enum: COURSE_LEVELS, default: null },

    className: { type: String, required: true, trim: true },
    description: String, // BR-52: mô tả tổng quan riêng của Class
    coverImage: String,
    classType: { type: String, enum: ["FREE", "PAID"], required: true }, // BR-08
    price: { type: Schema.Types.Decimal128, required: true, default: 0 }, // BR-09/BR-10
    capacity: {
      type: Number,
      required: true,
      min: 1,
      validate: {
        validator(value) {
          if (!Number.isInteger(value) || value < 1) return false;
          const isDoc = this && this.constructor && this.constructor.name === "model";
          if (!isDoc || this.isDemo || this.enrollmentPolicyVersion !== "V4") return true;
          const max = this.classType === "FREE" ? 35 : 20;
          return value >= 5 && value <= max;
        },
        message: "Sĩ số tối đa không hợp lệ theo quy định của loại lớp.",
      },
    },
    minimumEnrollment: {
      type: Number,
      min: 1,
      validate: {
        validator(value) {
          if (value !== null && !Number.isInteger(value)) return false;
          const isDoc = this && this.constructor && this.constructor.name === "model";
          if (!isDoc || this.isDemo || this.enrollmentPolicyVersion !== "V4") return true;
          return value === 5;
        },
        message: "Sĩ số tối thiểu phải cố định là 5 học sinh đối với lớp áp dụng chính sách mới.",
      },
      default: null,
    },
    enrollmentPolicyVersion: { type: String, enum: ["V3", "V4"], default: "V3" },
    approvedEnrollmentPolicy: {
      type: new Schema({
        cutoffHours: Number, reminderHours: [Number], maxReschedules: Number, maxDelayDays: Number, responseHours: Number,
        approvedAt: Date, minimumEnrollment: Number, capacity: Number, originalFirstSessionAt: Date,
        policyVersion: { type: String, enum: ["V3", "V4"] },
      }, { _id: false }),
      default: undefined,
    },
    scheduleVersion: { type: Number, default: 0 },
    enrollmentDecisionRevision: { type: Number, default: 0 },
    scheduleResponseUntil: Date,
    enrollmentPlan: { type: enrollmentPlanSchema, default: null },
    enrollmentCancellation: {
      reason: { type: String },
      cancelledAt: Date,
      confirmedCount: Number,
      requestedBy: { type: Schema.Types.ObjectId, ref: "User" },
      choiceWindowHours: { type: Number, default: null },
      choiceDeadlineAt: { type: Date, default: null },
      mode: { type: String, enum: ["IMMEDIATE_REFUND", "CHOICE_WINDOW"], default: null },
    },
    enrolledCount: { type: Number, default: 0, min: 0 }, // maintained counter, BR-11

    enrollmentStart: Date,
    enrollmentEnd: Date,
    startDate: Date,
    endDate: Date,
    completedAt: { type: Date, default: null },
    status: {
      type: String,
      enum: ["DRAFT", "PENDING_APPROVAL", "OPEN", "NEED_CHANGES", "REJECTED", "IN_PROGRESS", "COMPLETED", "CANCELLED"],
      default: "DRAFT",
    },
    settlementSyncStatus: {
      type: String,
      enum: ["NONE", "IN_PROGRESS", "SYNCED", "FAILED"],
      default: "NONE",
    },
    settlementSyncAttempts: { type: Number, default: 0, min: 0 },
    settlementSyncError: { type: String, default: null },
    settlementSyncLastAttemptAt: { type: Date, default: null },
    settlementSyncedAt: { type: Date, default: null },
    updatedBy: { type: Schema.Types.ObjectId, ref: "User", default: null }, // Teacher hoặc Admin chỉnh sửa gần nhất

    schedule: [scheduleEntrySchema],

    // CUR-09: Course SyllabusVersion & PricingPolicy snapshots captured before/at opening
    syllabusVersionId: { type: Schema.Types.ObjectId, ref: "SyllabusVersion", default: null },
    syllabusVersionNumber: { type: Number, min: 1, default: null },
    pricingPolicyId: { type: Schema.Types.ObjectId, ref: "CoursePricingPolicy", default: null },
    pricingPolicyKey: { type: String, trim: true, default: null },
    pricingPolicyVersion: { type: Number, min: 1, default: null },
    pricingPolicySnapshot: { type: pricingPolicySnapshotSchema, default: null },

    ratingAverage: { type: Number, default: 0 },
    ratingCount: { type: Number, default: 0 },
  },
  { timestamps: true }
);

classSchema.plugin(reviewablePlugin); // Admin duyệt Class ở trạng thái PENDING_APPROVAL
classSchema.plugin(softDeletePlugin);

classSchema.index({ courseId: 1 });
const demoIndexKeys = { isDemo: 1, demoArchived: 1 };
const demoIndexOptions = { name: "active_demo_class_unique", unique: true,
  partialFilterExpression: { isDemo: true, demoArchived: false } };
classSchema.index(demoIndexKeys, demoIndexOptions);

classSchema.statics.initializeDemoCourseSwitch = async function () {
  const indexes = await this.collection.indexes();
  const legacy = indexes.find((index) => index.name === "isDemo_1" && index.unique === true &&
    index.key.isDemo === 1 && index.partialFilterExpression?.isDemo === true);
  await this.collection.createIndex(demoIndexKeys, demoIndexOptions);
  await this.updateMany({ isDemo: true, demoArchived: { $exists: false } }, { $set: { demoArchived: false } });
  if (legacy) await this.collection.dropIndex(legacy.name);
};
classSchema.index({ teacherId: 1, status: 1 });
classSchema.index({ status: 1, enrollmentEnd: 1 });
classSchema.index({ categoryId: 1, subjectId: 1, gradeLevel: 1, classType: 1, status: 1 });
classSchema.index({ className: "text" });

// BR-09 / BR-10
classSchema.pre("validate", function classPriceRule() {
  const price = this.price ? Number(this.price.toString()) : 0;
  if (this.classType === "FREE" && price !== 0) {
    throw new Error("FREE class must have price = 0");
  }
  if (this.classType === "PAID" && price <= 0) {
    throw new Error("PAID class must have price > 0");
  }
});

classSchema.pre("validate", function defaultMinimumEnrollmentForNewClasses() {
  if (this.isDemo) return;
  if (this.isNew && (this.minimumEnrollment === null || this.minimumEnrollment === undefined)) {
    this.minimumEnrollment = 5;
  }
});

module.exports = mongoose.model("Class", classSchema);
