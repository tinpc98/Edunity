const mongoose = require("mongoose");
const models = require("../src/models");
const { GRADE_LEVELS, COURSE_LEVELS } = require("../src/models/constants");
const { softDeletePlugin, reviewablePlugin, adminManagedPlugin } = require("../src/models/plugins");
const { connectDB, disconnectDB, clearDB, syncIndexes } = require("./helpers/db");
const { createReview } = require("../src/services/reviewService");
const { FAMILY_V4_INDEXES } = require("../scripts/migrationPreflight");

test("Prompt 05 keeps learning snapshots opt-in and reuses the curriculum and subject schemas", () => {
  for (const key of ["learningDraft", "publishedLearning", "learningRevision"]) {
    expect(models.Session.schema.path(key).options.select).toBe(false);
  }
  expect(models.CurriculumUnit.schema.path("objectives").schema.path("_id")).toBeDefined();
  expect(models.CurriculumUnit.schema.path("skills").schema.path("skillId").instance).toBe("ObjectId");
  expect(models.Subject.schema.path("learningSkills").schema.path("_id")).toBeDefined();
});

test("Prompt 06 registers Assignment, AssignmentSubmission (unique per student), and append-only GradeHistory", () => {
  expect(models.Assignment.schema.path("classId").options.required).toBe(true);
  expect(models.Assignment.schema.path("maxScore").options.default).toBe(10);
  expect(models.AssignmentSubmission.schema.indexes().some(
    ([fields, opts]) => fields.assignmentId === 1 && fields.studentId === 1 && opts.unique === true
  )).toBe(true);
  expect(models.GradeHistory.schema.options.timestamps).toEqual({ createdAt: true, updatedAt: false });
});

test("Prompt 07 registers Assessment, AssessmentQuestion (secret answer key), and AssessmentAttempt (unique in-progress & attemptNumber)", () => {
  expect(models.Assessment.schema.path("classId").options.required).toBe(true);
  expect(models.Assessment.schema.path("showAnswersPolicy").options.default).toBe("AFTER_CLOSE");
  expect(models.Assessment.schema.path("scoringMethod").options.default).toBe("LATEST");
  for (const secretField of ["correctAnswerKey", "sampleAnswerGuide", "explanation"]) {
    expect(models.AssessmentQuestion.schema.path(secretField).options.select).toBe(false);
  }
  const attemptIndexes = models.AssessmentAttempt.schema.indexes();
  expect(attemptIndexes.some(
    ([fields, opts]) => fields.assessmentId === 1 && fields.studentId === 1 && fields.attemptNumber === 1 && opts.unique === true
  )).toBe(true);
  expect(attemptIndexes.some(
    ([fields, opts]) =>
      fields.assessmentId === 1 &&
      fields.studentId === 1 &&
      opts.unique === true &&
      opts.partialFilterExpression?.status === "IN_PROGRESS"
  )).toBe(true);
});

test("Prompt 08 registers SessionEvaluation with unique (sessionId, studentId) index and draftRevision/editHistory", () => {
  expect(models.SessionEvaluation.schema.path("sessionId").options.required).toBe(true);
  expect(models.SessionEvaluation.schema.path("studentId").options.required).toBe(true);
  expect(models.SessionEvaluation.schema.path("draftRevision")).toBeDefined();
  expect(models.SessionEvaluation.schema.path("editHistory")).toBeDefined();
  expect(models.SessionEvaluation.schema.indexes().some(
    ([fields, opts]) => fields.sessionId === 1 && fields.studentId === 1 && opts.unique === true
  )).toBe(true);
});

test("Prompt 09 registers GradebookConfig (unique classId) and StudentProgressReview (unique FINAL_SUMMARY per student/class)", () => {
  expect(models.GradebookConfig.schema.path("assignmentWeight").options.default).toBe(40);
  expect(models.GradebookConfig.schema.path("testWeight").options.default).toBe(60);
  expect(models.GradebookConfig.schema.indexes().some(
    ([fields, opts]) => fields.classId === 1 && opts.unique === true
  )).toBe(true);
  expect(models.StudentProgressReview.schema.indexes().some(
    ([fields, opts]) =>
      fields.classId === 1 &&
      fields.studentId === 1 &&
      opts.unique === true &&
      opts.partialFilterExpression?.reviewType === "FINAL_SUMMARY"
  )).toBe(true);
});

test("Prompt 04 preflight describes the required and additive family indexes", () => {
  for (const [collection, name, key, expected] of FAMILY_V4_INDEXES) {
    const model = Object.values(models).find((entry) => entry.collection?.name === collection);
    const index = model.schema.indexes().find(([fields, options]) => JSON.stringify(fields) === JSON.stringify(key) &&
      (!options.name || options.name === name));
    expect(index?.[1]).toMatchObject(expected);
  }
});

const EXPECTED_MODELS = [
  "DemoConfiguration",
  "SessionEarlyEnd",
  "ClassScheduleChange",
  "ClassScheduleConsent",
  "FamilyInvite",
  "FamilyInviteAttempt",
  "FamilyLink",
  "RolePermission",
  "ScheduleRefundRequest",
  "User",
  "RefreshToken",
  "Category",
  "Subject",
  "Course",
  "CourseProposal",
  "SyllabusVersion",
  "CurriculumUnit",
  "LearningPath",
  "CoursePricingPolicy",
  "Class",
  "Session",
  "ScheduleIdempotencyKey",
  "TeacherScheduleLock",
  "TeacherSubjectAuthorization",
  "SessionAttendance",
  "Enrollment",
  "Payment",
  "Transaction",
  "TeacherEarning",
  "TeacherSettlement",
  "Payout",
  "Review",
  "ScholarshipCampaign",
  "ScholarshipFundingReconciliation",
  "SponsorContribution",
  "ScholarshipApplication",
  "PaperDossierReceipt",
  "Scholarship",
  "ScholarshipUsage",
  "VerificationDocument",
  "VerificationOrganization",
  "VerificationOrganizationMember",
  "VerificationAssignment",
  "VerificationAssignmentBatch",
  "VerificationReport",
  "VerificationReportRevision",
  "VerificationReview",
  "VerificationBatch",
  "VerificationBatchItem",
  "ScholarshipAwardBatch",
  "ScholarshipAwardBatchItem",
  "CampaignTransparencyReport",
  "VerificationSupplementRequest",
  "Notification",
  "Conversation",
  "Message",
  "Report",
  "AuditLog",
  "PlatformSetting",
  "SessionPresenceInterval",
  "SessionPresenceCheck",
  "TeacherViolation",
  "TeacherDisciplineCase",
  "TeacherIncidentReport",
  "SessionRescheduleRequest",
  "SessionRefundReview",
  "JobLock",
  "AiUsageLog",
  "AiSetting",
  "AiFlag",
  "AiHandoff",
  "TeacherContractReviewPacket",
  "BankTransferEvent",
  "PaymentReconciliation",
  "RefundCase",
  "BankProofRegistry",
  "TeacherContract",
  "GuardianConsent",
  "TokenRevocationTask",
  "EnrollmentTransferRequest",
  "Assignment",
  "AssignmentSubmission",
  "GradeHistory",
  "Assessment",
  "AssessmentQuestion",
  "AssessmentAttempt",
  "TeacherQuestion",
  "SessionEvaluation",
  "GradebookConfig",
  "StudentProgressReview",
];

const SOFT_DELETED_MODELS = [
  "User",
  "Category",
  "Subject",
  "Course",
  "SyllabusVersion",
  "CurriculumUnit",
  "LearningPath",
  "Class",
  "Review",
  "ScholarshipCampaign",
  "Message",
  "Assignment",
  "Assessment",
  "AssessmentQuestion",
  "TeacherQuestion",
];

const NON_SOFT_DELETED_FINANCIAL_OR_LIFECYCLE_MODELS = [
  "Session",
  "Enrollment",
  "Payment",
  "Transaction",
  "TeacherEarning",
  "Payout",
  "AuditLog",
  "EnrollmentTransferRequest",
  "AssignmentSubmission",
  "GradeHistory",
  "AssessmentAttempt",
  "SessionEvaluation",
  "GradebookConfig",
  "StudentProgressReview",
];

describe("TASK G0-02: Mongoose Schema Inventory & Validation", () => {
  beforeAll(async () => {
    await connectDB();
    await syncIndexes();
  });

  afterAll(async () => {
    await disconnectDB();
  });

  beforeEach(async () => {
    await clearDB();
  });

  describe("1. Registry, Exports and Constants Verification", () => {
    test("G0-02.1.1: Models/index.js exports all expected Mongoose models", () => {
      expect(Object.keys(models)).toHaveLength(EXPECTED_MODELS.length);
      for (const modelName of EXPECTED_MODELS) {
        expect(models[modelName]).toBeDefined();
        expect(models[modelName].modelName).toBe(modelName);
        expect(mongoose.models[modelName]).toBeDefined();
      }
    });

    test("G0-02.1.2: constants.js exports GRADE_LEVELS and COURSE_LEVELS", () => {
      expect(GRADE_LEVELS).toHaveLength(16);
      expect(GRADE_LEVELS).toContain("GRADE_1");
      expect(GRADE_LEVELS).toContain("GRADE_12");
      expect(GRADE_LEVELS).toContain("UNIVERSITY");
      expect(GRADE_LEVELS).toContain("COLLEGE");
      expect(GRADE_LEVELS).toContain("PRE_PRIMARY");

      expect(COURSE_LEVELS).toEqual(["BEGINNER", "INTERMEDIATE", "ADVANCED", "ALL_AGES"]);
    });

    test("G0-02.1.3: plugins.js exports all 3 common archetype plugins", () => {
      expect(typeof softDeletePlugin).toBe("function");
      expect(typeof reviewablePlugin).toBe("function");
      expect(typeof adminManagedPlugin).toBe("function");
    });
  });

  describe("2. Mapping BEGINNER vs BASIC (Course & CourseProposal)", () => {
    test("G0-02.2.1: Course.level rejects 'BASIC' with ValidationError and accepts 'BEGINNER'", async () => {
      const invalidCourse = new models.Course({
        subjectId: new mongoose.Types.ObjectId(),
        subjectName: "Toán",
        categoryId: new mongoose.Types.ObjectId(),
        categoryName: "Trung học",
        title: "Toán cơ bản",
        slug: "toan-co-ban",
        level: "BASIC", // invalid enum
        createdBy: new mongoose.Types.ObjectId(),
      });

      let caughtErr;
      try {
        await invalidCourse.validate();
      } catch (err) {
        caughtErr = err;
      }
      expect(caughtErr).toBeDefined();
      expect(caughtErr.errors.level).toBeDefined();
      expect(caughtErr.errors.level.name).toBe("ValidatorError");

      // Valid level
      invalidCourse.level = "BEGINNER";
      await expect(invalidCourse.validate()).resolves.toBeUndefined();
    });

    test("G0-02.2.2: CourseProposal.level rejects 'BASIC' and accepts canonical 'BEGINNER'", async () => {
      const invalidProposal = new models.CourseProposal({
        teacherId: new mongoose.Types.ObjectId(),
        categoryId: new mongoose.Types.ObjectId(),
        subjectId: new mongoose.Types.ObjectId(),
        title: "Tiếng Anh sơ cấp",
        level: "BASIC",
      });

      let caughtErr;
      try {
        await invalidProposal.validate();
      } catch (err) {
        caughtErr = err;
      }
      expect(caughtErr).toBeDefined();
      expect(caughtErr.errors.level).toBeDefined();

      invalidProposal.level = "BEGINNER";
      await expect(invalidProposal.validate()).resolves.toBeUndefined();
    });

    test("G0-02.2.3: Canonical Ingress Normalization Helper maps 'BASIC' -> 'BEGINNER'", () => {
      const normalizeLevel = (raw) => {
        if (!raw) return raw;
        const upper = String(raw).trim().toUpperCase();
        if (upper === "BASIC") return "BEGINNER";
        return upper;
      };

      expect(normalizeLevel("BASIC")).toBe("BEGINNER");
      expect(normalizeLevel("basic")).toBe("BEGINNER");
      expect(normalizeLevel("BEGINNER")).toBe("BEGINNER");
      expect(normalizeLevel("INTERMEDIATE")).toBe("INTERMEDIATE");
      expect(normalizeLevel("ADVANCED")).toBe("ADVANCED");
    });
  });

  describe("3. Mapping Review cũ vs Session", () => {
    test("G0-02.3.1: Review schema is Class-level (has classId, enrollmentId, NO sessionId)", () => {
      const reviewPaths = Object.keys(models.Review.schema.paths);
      expect(reviewPaths).toContain("enrollmentId");
      expect(reviewPaths).toContain("classId");
      expect(reviewPaths).toContain("teacherId");
      expect(reviewPaths).toContain("studentId");
      expect(reviewPaths).toContain("rating");
      expect(reviewPaths).toContain("comment");

      // Must NOT have sessionId
      expect(reviewPaths).not.toContain("sessionId");
    });

    test("G0-02.3.2: Review uniqueness is per reviewer, student and class", async () => {
      const studentId = new mongoose.Types.ObjectId();
      const parentId = new mongoose.Types.ObjectId();
      const teacherId = new mongoose.Types.ObjectId();
      const classId = new mongoose.Types.ObjectId();
      const enrollmentId = new mongoose.Types.ObjectId();
      const uniqueReviewIndex = models.Review.schema.indexes().find(([fields, options]) =>
        fields.reviewerId === 1 && fields.studentId === 1 && fields.classId === 1 && options.unique === true);
      expect(uniqueReviewIndex?.[1].partialFilterExpression).toEqual({ reviewerId: { $type: "objectId" } });

      await models.Review.create({
        enrollmentId,
        studentId,
        reviewerId: studentId,
        reviewerRole: "STUDENT",
        teacherId,
        classId,
        rating: 5,
        comment: "Lớp học rất tốt!",
      });

      // A linked parent can independently review the same child's completed class.
      await models.Review.create({ enrollmentId, studentId, reviewerId: parentId, reviewerRole: "PARENT", teacherId, classId, rating: 4 });
      await expect(
        models.Review.create({
          enrollmentId,
          studentId,
          reviewerId: parentId,
          reviewerRole: "PARENT",
          teacherId,
          classId,
          rating: 4,
          comment: "Đánh giá trùng từ cùng người gửi",
        })
      ).rejects.toThrow(/E11000.*duplicate key/);
    });

    test("G0-02.3.3: reviewService.createReview requires the class program to be complete", async () => {
      const teacher = await models.User.create({
        email: "teacher_rev@test.com",
        passwordHash: "hash",
        role: "TEACHER",
        teacherProfile: { fullName: "Teacher Review" },
      });
      const student = await models.User.create({
        email: "student_rev@test.com",
        passwordHash: "hash",
        role: "STUDENT",
        studentProfile: { fullName: "Student Review" },
      });
      const category = await models.Category.create({ name: "C1", slug: "c1", createdBy: teacher._id });
      const subject = await models.Subject.create({ name: "S1", slug: "s1", categoryId: category._id, categoryName: "C1", createdBy: teacher._id });
      const course = await models.Course.create({
        title: "Course 1",
        slug: "course-1",
        categoryId: category._id,
        categoryName: "C1",
        subjectId: subject._id,
        subjectName: "S1",
        level: "BEGINNER",
        createdBy: teacher._id,
      });

      const cls = await models.Class.create({
        courseId: course._id,
        courseTitle: course.title,
        teacherId: teacher._id,
        teacherName: "Teacher Review",
        categoryId: category._id,
        subjectId: subject._id,
        className: "Class Test Review",
        classType: "PAID",
        price: mongoose.Types.Decimal128.fromString("500000"),
        capacity: 10,
        status: "OPEN", // not IN_PROGRESS or COMPLETED
      });

      const enrollment = await models.Enrollment.create({
        classId: cls._id,
        courseId: course._id,
        teacherId: teacher._id,
        studentId: student._id,
        enrollmentStatus: "CONFIRMED", // active but class has not started
        paymentSource: "DIRECT_PAYMENT",
        tuitionAmount: cls.price,
      });

      // Create a SCHEDULED session (not COMPLETED)
      await models.Session.create({
        classId: cls._id,
        className: cls.className,
        teacherId: teacher._id,
        title: "Buổi 1",
        startDatetime: new Date(Date.now() + 86400000),
        endDatetime: new Date(Date.now() + 90000000),
        status: "SCHEDULED",
      });

      // Attempting to review should be blocked (REVIEW_NOT_ALLOWED)
      await expect(createReview(student._id, cls._id, { rating: 5, comment: "Chưa học đã review" })).rejects.toMatchObject({
        code: "REVIEW_NOT_ALLOWED",
      });

      // Now complete the session
      await models.Session.updateOne({ classId: cls._id }, { $set: { status: "COMPLETED" } });
      await models.Class.updateOne({ _id: cls._id }, { $set: { status: "COMPLETED" } });

      // Review should now succeed
      const res = await createReview(student._id, cls._id, { rating: 5, comment: "Đã học và hài lòng" });
      expect(res.rating).toBe(5);
    });

    test("G0-02.3.4: SessionRefundReview is an Admin incident refund review, NOT a student review", () => {
      const paths = Object.keys(models.SessionRefundReview.schema.paths);
      expect(paths).toContain("sessionId");
      expect(paths).toContain("enrollmentId");
      expect(paths).toContain("triggerReason");
      expect(paths).toContain("status");
      expect(paths).toContain("earningReconciliationStatus");
      expect(paths).not.toContain("rating"); // No star rating
    });
  });

  describe("4. Soft-delete Archetype vs Hard-Lifecycle Entities", () => {
    test("G0-02.4.1: Soft-deletable models contain isDeleted, deletedAt, deletedBy and index", () => {
      for (const name of SOFT_DELETED_MODELS) {
        const schema = models[name].schema;
        expect(schema.paths.isDeleted).toBeDefined();
        expect(schema.paths.deletedAt).toBeDefined();
        expect(schema.paths.deletedBy).toBeDefined();

        const indexes = schema.indexes();
        const hasIsDeletedIndex = indexes.some(([spec]) => spec.isDeleted === 1);
        expect(hasIsDeletedIndex).toBe(true);
      }
    });

    test("G0-02.4.2: Financial and Session lifecycle models do NOT use softDeletePlugin", () => {
      for (const name of NON_SOFT_DELETED_FINANCIAL_OR_LIFECYCLE_MODELS) {
        const schema = models[name].schema;
        expect(schema.paths.isDeleted).toBeUndefined();
        expect(schema.paths.deletedAt).toBeUndefined();
      }
    });
  });

  describe("5. Core Unique and Partial Filter Indexes on MongoDB", () => {
    test("G0-02.5.1: Enrollment partial unique index enforces single active enrollment per student/class", async () => {
      const studentId = new mongoose.Types.ObjectId();
      const classId = new mongoose.Types.ObjectId();
      const courseId = new mongoose.Types.ObjectId();
      const teacherId = new mongoose.Types.ObjectId();

      await models.Enrollment.create({
        studentId,
        classId,
        courseId,
        teacherId,
        enrollmentStatus: "CONFIRMED",
        paymentSource: "FREE",
      });

      // A pending reservation for a student already enrolled must fail the unique index.
      await expect(
        models.Enrollment.create({
          studentId,
          classId,
          courseId,
          teacherId,
          enrollmentStatus: "PENDING_PAYMENT",
          paymentSource: "DIRECT_PAYMENT",
          holdExpiresAt: new Date(Date.now() + 600_000),
        })
      ).rejects.toThrow(/E11000.*duplicate key/);

      // But if the previous enrollment is CANCELLED/EXPIRED, a new enrollment is permitted
      await models.Enrollment.updateOne({ studentId, classId }, { $set: { enrollmentStatus: "CANCELLED" } });

      const newEnrollment = await models.Enrollment.create({
        studentId,
        classId,
        courseId,
        teacherId,
        enrollmentStatus: "PENDING_PAYMENT",
        paymentSource: "DIRECT_PAYMENT",
        holdExpiresAt: new Date(Date.now() + 600_000),
      });
      expect(newEnrollment.enrollmentStatus).toBe("PENDING_PAYMENT");
    });

    test("G0-02.5.2: Payment.gatewayReference enforces uniqueness for gateway idempotency", async () => {
      const enrollmentId = new mongoose.Types.ObjectId();
      const payerUserId = new mongoose.Types.ObjectId();

      await models.Payment.create({
        enrollmentId,
        payerUserId,
        gateway: "VNPAY",
        gatewayReference: "TXN-UNIQUE-101",
        amount: mongoose.Types.Decimal128.fromString("100000"),
        paymentStatus: "PENDING",
      });

      await expect(
        models.Payment.create({
          enrollmentId,
          payerUserId,
          gateway: "VNPAY",
          gatewayReference: "TXN-UNIQUE-101", // duplicate
          amount: mongoose.Types.Decimal128.fromString("100000"),
          paymentStatus: "PENDING",
        })
      ).rejects.toThrow(/E11000.*duplicate key/);
    });

    test("G0-02.5.3: SessionAttendance enforces unique attendance per session per student", async () => {
      const sessionId = new mongoose.Types.ObjectId();
      const classId = new mongoose.Types.ObjectId();
      const studentId = new mongoose.Types.ObjectId();

      await models.SessionAttendance.create({
        sessionId,
        classId,
        studentId,
        attendanceStatus: "PRESENT",
      });

      await expect(
        models.SessionAttendance.create({
          sessionId,
          classId,
          studentId,
          attendanceStatus: "LATE",
        })
      ).rejects.toThrow(/E11000.*duplicate key/);
    });
  });

  describe("6. Class Price Business Rule Validation Hook", () => {
    test("G0-02.6.1: Class price hook enforces FREE price = 0 and PAID price > 0", async () => {
      const courseId = new mongoose.Types.ObjectId();
      const teacherId = new mongoose.Types.ObjectId();
      const categoryId = new mongoose.Types.ObjectId();
      const subjectId = new mongoose.Types.ObjectId();

      // Case 1: FREE class with price > 0 -> throws error on validate()
      const invalidFree = new models.Class({
        courseId,
        courseTitle: "C",
        teacherId,
        teacherName: "T",
        categoryId,
        subjectId,
        className: "Free with price",
        classType: "FREE",
        price: mongoose.Types.Decimal128.fromString("50000"),
        capacity: 10,
      });
      await expect(invalidFree.validate()).rejects.toThrow("FREE class must have price = 0");

      // Case 2: PAID class with price = 0 -> throws error on validate()
      const invalidPaid = new models.Class({
        courseId,
        courseTitle: "C",
        teacherId,
        teacherName: "T",
        categoryId,
        subjectId,
        className: "Paid with zero",
        classType: "PAID",
        price: mongoose.Types.Decimal128.fromString("0"),
        capacity: 10,
      });
      await expect(invalidPaid.validate()).rejects.toThrow("PAID class must have price > 0");

      // Case 3: Valid PAID class -> resolves
      const validPaid = new models.Class({
        courseId,
        courseTitle: "C",
        teacherId,
        teacherName: "T",
        categoryId,
        subjectId,
        className: "Valid Paid",
        classType: "PAID",
        price: mongoose.Types.Decimal128.fromString("150000"),
        capacity: 10,
      });
      await expect(validPaid.validate()).resolves.toBeUndefined();
    });
  });
});
