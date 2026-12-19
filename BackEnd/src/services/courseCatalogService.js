const mongoose = require("mongoose");
const { Category, Subject, Course, Class, Enrollment } = require("../models");
const { getBatchSeatMetrics } = require("../utils/classEnrollmentPolicy");
const { GRADE_LEVELS, COURSE_LEVELS } = require("../models/constants");
const { AppError } = require("../utils/errors");
const { toPublic } = require("../utils/publicView");
const { assertId, paged, validationError, escapeRegex, isBlank } = require("../utils/http");
const { slugify, uniqueSlug } = require("../utils/slug");
const { LANGUAGE_CATEGORY_SLUG, allowedGradeLevelsForCategory, requireGradeLevel } = require("../utils/gradeLevel");

const NOT_DELETED = { isDeleted: { $ne: true } };
const STATUSES = ["ACTIVE", "INACTIVE"];
const COURSE_TEXT_FIELDS = ["description", "learningObjectives", "syllabus", "prerequisites", "curriculumReference"];
const SCHOOL_AND_LANGUAGE_SCOPE = "school-and-languages";
const SCHOOL_CATEGORY_SLUGS = ["trung-hoc-co-so", "trung-hoc-pho-thong"];
const SCHOOL_SUBJECT_SLUGS = [
  "toan-thcs", "ly-thcs", "hoa-thcs", "sinh-thcs", "su-thcs", "dia-thcs", "van-thcs", "anh-thcs",
  "toan-thpt", "ly-thpt", "hoa-thpt", "sinh-thpt", "su-thpt", "dia-thpt", "van-thpt", "anh-thpt",
];
const SCHOOL_GRADES = ["GRADE_6", "GRADE_7", "GRADE_8", "GRADE_9", "GRADE_10", "GRADE_11", "GRADE_12"];

const isDuplicateKeyError = (err) =>
  Boolean(err && (err.code === 11000 || (err.cause && err.cause.code === 11000)));

const presentCategory = (category) => ({
  ...category,
  allowedGradeLevels: allowedGradeLevelsForCategory(category), // BR-45: null = không giới hạn theo khối
});

const findByName = (Model, field, name, extra = {}) =>
  Model.findOne({ ...NOT_DELETED, ...extra, [field]: { $regex: `^${escapeRegex(name.trim())}$`, $options: "i" } });

const resolveSlug = async (Model, body, fallbackText) => {
  if (isBlank(body.slug)) return uniqueSlug(Model, fallbackText);
  const slug = slugify(body.slug);
  if (!slug) throw validationError("slug is invalid");
  if (await Model.exists({ slug })) throw new AppError("Slug already exists", "DUPLICATE_SLUG", 409);
  return slug;
};

const resolveStatus = (status) => {
  if (!STATUSES.includes(status)) throw validationError("status must be ACTIVE or INACTIVE");
  return status;
};

const normalizeLevel = (rawLevel) => {
  if (rawLevel === undefined || rawLevel === null || rawLevel === "") return undefined;
  const upper = String(rawLevel).trim().toUpperCase();
  if (upper === "BASIC") return "BEGINNER";
  return upper;
};

const resolveLevel = (level) => {
  const normalized = normalizeLevel(level);
  if (normalized === undefined) return undefined;
  if (!COURSE_LEVELS.includes(normalized)) throw validationError(`level must be one of ${COURSE_LEVELS.join(", ")}`);
  return normalized;
};

const getCategoryOrThrow = async (categoryId) => {
  assertId(categoryId, "Category not found", "CATEGORY_NOT_FOUND");
  const category = await Category.findOne({ _id: categoryId, ...NOT_DELETED });
  if (!category) throw new AppError("Category not found", "CATEGORY_NOT_FOUND", 404);
  return category;
};

const getSubjectOrThrow = async (subjectId) => {
  assertId(subjectId, "Subject not found", "SUBJECT_NOT_FOUND");
  const subject = await Subject.findOne({ _id: subjectId, ...NOT_DELETED });
  if (!subject) throw new AppError("Subject not found", "SUBJECT_NOT_FOUND", 404);
  return subject;
};

const getCourseOrThrow = async (courseId) => {
  assertId(courseId, "Course not found", "COURSE_NOT_FOUND");
  const course = await Course.findOne({ _id: courseId, ...NOT_DELETED });
  if (!course) throw new AppError("Course not found", "COURSE_NOT_FOUND", 404);
  return course;
};

// ---------- Categories ----------

const listCategories = async ({ includeInactive = false } = {}) => {
  const filter = includeInactive ? NOT_DELETED : { ...NOT_DELETED, status: "ACTIVE" };
  const categories = await Category.find(filter).sort({ name: 1 }).lean();
  return categories.map(presentCategory).map(toPublic);
};

const createCategory = async (adminId, body) => {
  if (isBlank(body.name)) throw validationError("name is required");
  if (await findByName(Category, "name", body.name)) {
    throw new AppError("Category already exists", "DUPLICATE_CATEGORY", 409);
  }

  let category;
  try {
    category = await Category.create({
      name: body.name,
      slug: await resolveSlug(Category, body, body.name),
      description: body.description,
      status: body.status === undefined ? "ACTIVE" : resolveStatus(body.status),
      createdBy: adminId,
    });
  } catch (err) {
    if (isDuplicateKeyError(err)) throw new AppError("Slug already exists", "DUPLICATE_SLUG", 409);
    throw err;
  }
  return presentCategory(category.toObject());
};

const updateCategory = async (adminId, categoryId, body) => {
  const category = await getCategoryOrThrow(categoryId);
  const renamed = typeof body.name === "string" && body.name.trim() !== category.name;

  if (body.name !== undefined) {
    if (isBlank(body.name)) throw validationError("name must not be empty");
    const duplicate = await findByName(Category, "name", body.name, { _id: { $ne: category._id } });
    if (duplicate) throw new AppError("Category already exists", "DUPLICATE_CATEGORY", 409);
    category.name = body.name;
  }
  if (body.description !== undefined) category.description = body.description;
  if (body.status !== undefined) category.status = resolveStatus(body.status);
  category.updatedBy = adminId;
  await category.save();

  if (renamed) {
    // categoryName is denormalized in Subject and Course
    await Subject.updateMany({ categoryId: category._id }, { $set: { categoryName: category.name } });
    await Course.updateMany({ categoryId: category._id }, { $set: { categoryName: category.name } });
  }
  return presentCategory(category.toObject());
};

const deleteCategory = async (adminId, categoryId, reason = null) => {
  assertId(categoryId, "Category not found", "CATEGORY_NOT_FOUND");

  if (typeof mongoose.startSession !== "function") {
    throw new AppError(
      "Database session is unavailable; category deletion requires transaction support",
      "DATABASE_TRANSACTION_UNAVAILABLE",
      503
    );
  }

  let session;
  try {
    session = await mongoose.startSession();
  } catch (sessionErr) {
    throw new AppError(
      "Failed to start database transaction session for category deletion",
      "DATABASE_TRANSACTION_UNAVAILABLE",
      503,
      { originalError: sessionErr.message }
    );
  }

  try {
    if (!session || typeof session.withTransaction !== "function") {
      throw new AppError(
        "Database session is unavailable; category deletion requires transaction support",
        "DATABASE_TRANSACTION_UNAVAILABLE",
        503
      );
    }

    let result;
    await session.withTransaction(async () => {
      // 1. Verify existence and non-deleted
      const category = await Category.findOne({ _id: categoryId, ...NOT_DELETED }).session(session);
      if (!category) {
        throw new AppError("Category not found", "CATEGORY_NOT_FOUND", 404);
      }

      const originalStatus = category.status;
      const beforeState = { name: category.name, status: originalStatus, slug: category.slug };

      // 2. Dependency check: Subject
      const subjectCount = await Subject.countDocuments(
        { categoryId: category._id, ...NOT_DELETED },
        { session }
      );
      if (subjectCount > 0) {
        throw new AppError(
          `Cannot delete category: ${subjectCount} subject(s) exist. Deactivate the category by setting status to INACTIVE instead.`,
          "CATEGORY_HAS_SUBJECTS",
          409,
          { subjectCount, recommendedAction: "SET_INACTIVE" }
        );
      }

      // 3. Dependency check: Course
      const courseCount = await Course.countDocuments(
        { categoryId: category._id, ...NOT_DELETED },
        { session }
      );
      if (courseCount > 0) {
        throw new AppError(
          `Cannot delete category: ${courseCount} course(s) exist. Deactivate the category by setting status to INACTIVE instead.`,
          "CATEGORY_HAS_COURSES",
          409,
          { courseCount, recommendedAction: "SET_INACTIVE" }
        );
      }

      // 4. Dependency check: Class
      const classCount = await Class.countDocuments(
        { categoryId: category._id, ...NOT_DELETED },
        { session }
      );
      if (classCount > 0) {
        throw new AppError(
          `Cannot delete category: ${classCount} class(es) exist. Deactivate the category by setting status to INACTIVE instead.`,
          "CATEGORY_HAS_CLASSES",
          409,
          { classCount, recommendedAction: "SET_INACTIVE" }
        );
      }

      // 5. Dependency check: LearningPath
      const { LearningPath } = require("../models");
      const learningPathCount = await LearningPath.countDocuments(
        { categoryId: category._id, ...NOT_DELETED },
        { session }
      );
      if (learningPathCount > 0) {
        throw new AppError(
          `Cannot delete category: referenced in ${learningPathCount} learning path(s). Deactivate the category by setting status to INACTIVE instead.`,
          "CATEGORY_IN_LEARNING_PATH",
          409,
          { learningPathCount, recommendedAction: "SET_INACTIVE" }
        );
      }

      // 6. Perform soft delete conditionally
      const updated = await Category.findOneAndUpdate(
        { _id: category._id, ...NOT_DELETED },
        {
          $set: {
            isDeleted: true,
            deletedAt: new Date(),
            deletedBy: adminId,
            deleteReason: reason || null,
            status: "INACTIVE",
            updatedBy: adminId,
          },
        },
        { session, returnDocument: "after" }
      );

      if (!updated) {
        throw new AppError("Category not found", "CATEGORY_NOT_FOUND", 404);
      }

      const { audit } = require("./auditService");
      await audit(
        {
          actorAdminId: adminId,
          action: "CATEGORY_SOFT_DELETED",
          targetType: "Category",
          targetId: category._id,
          beforeState,
          afterState: { isDeleted: true, status: "INACTIVE", deleteReason: reason || null },
        },
        session
      );

      result = { success: true, message: "Category soft-deleted successfully", categoryId: category._id };
    });

    return result;
  } finally {
    if (session && typeof session.endSession === "function") {
      await session.endSession();
    }
  }
};

const restoreCategory = async (adminId, categoryId) => {
  assertId(categoryId, "Category not found", "CATEGORY_NOT_FOUND");
  const category = await Category.findById(categoryId);
  if (!category) throw new AppError("Category not found", "CATEGORY_NOT_FOUND", 404);
  if (!category.isDeleted) return presentCategory(category.toObject());

  // Slug conflict check with active categories
  const conflict = await Category.findOne({
    slug: category.slug,
    _id: { $ne: category._id },
    ...NOT_DELETED,
  });
  if (conflict) {
    throw new AppError(
      `Cannot restore category: slug '${category.slug}' conflicts with an active category.`,
      "RESTORE_CONFLICT",
      409,
      { slug: category.slug, conflictingId: conflict._id }
    );
  }

  category.isDeleted = false;
  category.deletedAt = null;
  category.deletedBy = null;
  category.deleteReason = null;
  category.status = "INACTIVE";
  category.updatedBy = adminId;
  await category.save();

  const { audit } = require("./auditService");
  await audit({
    actorAdminId: adminId,
    action: "CATEGORY_RESTORED",
    targetType: "Category",
    targetId: category._id,
    beforeState: { isDeleted: true },
    afterState: { isDeleted: false, status: "INACTIVE" },
  });

  return presentCategory(category.toObject());
};

// ---------- Subjects ----------

const listSubjectsByCategory = async (categoryId) => {
  const category = await getCategoryOrThrow(categoryId);
  const subjects = await Subject.find({ categoryId: category._id, status: "ACTIVE", ...NOT_DELETED }).sort({ name: 1 }).lean();
  return subjects.map(toPublic);
};

const schoolAndLanguageSubjects = async () => {
  const categories = await Category.find({
    ...NOT_DELETED,
    slug: { $in: [...SCHOOL_CATEGORY_SLUGS, LANGUAGE_CATEGORY_SLUG] },
  }).select("_id slug").lean();
  const languageCategoryIds = categories.filter(({ slug }) => slug === LANGUAGE_CATEGORY_SLUG).map(({ _id }) => _id);
  const schoolCategoryIds = categories.filter(({ slug }) => SCHOOL_CATEGORY_SLUGS.includes(slug)).map(({ _id }) => _id);
  const subjects = await Subject.find({
    ...NOT_DELETED,
    $or: [
      { categoryId: { $in: languageCategoryIds } },
      { categoryId: { $in: schoolCategoryIds }, slug: { $in: SCHOOL_SUBJECT_SLUGS } },
    ],
  }).sort({ name: 1, _id: 1 }).lean();
  return { subjects, languageCategoryIds, schoolCategoryIds };
};

const adminListSubjects = async (scope) => {
  if (scope === SCHOOL_AND_LANGUAGE_SCOPE) {
    const { subjects } = await schoolAndLanguageSubjects();
    return subjects.map(toPublic);
  }
  const subjects = await Subject.find(NOT_DELETED).sort({ name: 1, _id: 1 }).lean();
  return subjects.map(toPublic);
};

const getSubject = async (subjectId, { admin = false } = {}) => {
  const subject = await getSubjectOrThrow(subjectId);
  if (!admin && subject.status !== "ACTIVE") {
    throw new AppError("Subject not found", "SUBJECT_NOT_FOUND", 404);
  }
  const filter = admin ? { status: "ACTIVE", ...NOT_DELETED } : await getPublicCourseFilter();
  const courses = await Course.find({ ...filter, subjectId: subject._id })
    .select("title slug level gradeLevel")
    .sort({ title: 1 })
    .lean();
  return { ...toPublic(subject.toObject()), courses };
};

const createSubject = async (adminId, body) => {
  if (isBlank(body.name)) throw validationError("name is required");
  if (!body.categoryId) throw validationError("categoryId is required");
  const category = await getCategoryOrThrow(body.categoryId); // BR-02

  if (await findByName(Subject, "name", body.name, { categoryId: category._id })) {
    throw new AppError("Subject already exists in this category", "DUPLICATE_SUBJECT", 409);
  }

  let subject;
  try {
    subject = await Subject.create({
      categoryId: category._id,
      categoryName: category.name,
      name: body.name,
      slug: await resolveSlug(Subject, body, body.name),
      description: body.description,
      status: body.status === undefined ? "ACTIVE" : resolveStatus(body.status),
      createdBy: adminId,
    });
  } catch (err) {
    if (isDuplicateKeyError(err)) throw new AppError("Slug already exists", "DUPLICATE_SLUG", 409);
    throw err;
  }
  return subject.toObject();
};

const updateSubject = async (adminId, subjectId, body) => {
  const subject = await getSubjectOrThrow(subjectId);
  if (body.addLearningSkill !== undefined) {
    const name = typeof body.addLearningSkill === "string" ? body.addLearningSkill.trim() : "";
    if (!name || name.length > 120) throw validationError("Tên kỹ năng phải có từ 1 đến 120 ký tự.");
    if (subject.learningSkills?.some((skill) => skill.name.toLowerCase() === name.toLowerCase())) {
      throw new AppError("Kỹ năng đã có trong môn học.", "LEARNING_SKILL_EXISTS", 409);
    }
    if ((subject.learningSkills?.length || 0) >= 100) throw validationError("Mỗi môn học hỗ trợ tối đa 100 kỹ năng.");
    if (!subject.learningSkills) subject.learningSkills = [];
    subject.learningSkills.push({ name });
  }
  const renamed = typeof body.name === "string" && body.name.trim() !== subject.name;

  if (body.name !== undefined) {
    if (isBlank(body.name)) throw validationError("name must not be empty");
    const duplicate = await findByName(Subject, "name", body.name, {
      categoryId: subject.categoryId,
      _id: { $ne: subject._id },
    });
    if (duplicate) throw new AppError("Subject already exists in this category", "DUPLICATE_SUBJECT", 409);
    subject.name = body.name;
  }
  if (body.description !== undefined) subject.description = body.description;
  if (body.status !== undefined) subject.status = resolveStatus(body.status);
  subject.updatedBy = adminId;
  await subject.save();

  if (renamed) {
    await Course.updateMany({ subjectId: subject._id }, { $set: { subjectName: subject.name } });
  }
  return subject.toObject();
};

const deleteSubject = async (adminId, subjectId, reason = null) => {
  assertId(subjectId, "Subject not found", "SUBJECT_NOT_FOUND");

  if (typeof mongoose.startSession !== "function") {
    throw new AppError(
      "Database session is unavailable; subject deletion requires transaction support",
      "DATABASE_TRANSACTION_UNAVAILABLE",
      503
    );
  }

  let session;
  try {
    session = await mongoose.startSession();
  } catch (sessionErr) {
    throw new AppError(
      "Failed to start database transaction session for subject deletion",
      "DATABASE_TRANSACTION_UNAVAILABLE",
      503,
      { originalError: sessionErr.message }
    );
  }

  try {
    if (!session || typeof session.withTransaction !== "function") {
      throw new AppError(
        "Database session is unavailable; subject deletion requires transaction support",
        "DATABASE_TRANSACTION_UNAVAILABLE",
        503
      );
    }

    let result;
    await session.withTransaction(async () => {
      const subject = await Subject.findOne({ _id: subjectId, ...NOT_DELETED }).session(session);
      if (!subject) throw new AppError("Subject not found", "SUBJECT_NOT_FOUND", 404);

      const beforeState = { name: subject.name, status: subject.status, slug: subject.slug };

      // 1. Dependency check: Courses
      const activeCourseCount = await Course.countDocuments(
        { subjectId: subject._id, ...NOT_DELETED },
        { session }
      );
      if (activeCourseCount > 0) {
        throw new AppError(
          `Cannot delete subject: ${activeCourseCount} active course(s) exist.`,
          "SUBJECT_HAS_COURSES",
          409,
          { activeCourseCount, recommendedAction: "DELETE_OR_MOVE_COURSES" }
        );
      }

      // 2. Dependency check: Classes
      const { Class, TeacherSubjectAuthorization } = require("../models");
      const activeClassCount = await Class.countDocuments(
        { subjectId: subject._id, ...NOT_DELETED },
        { session }
      );
      if (activeClassCount > 0) {
        throw new AppError(
          `Cannot delete subject: ${activeClassCount} active class(es) exist.`,
          "SUBJECT_HAS_CLASSES",
          409,
          { activeClassCount, recommendedAction: "CANCEL_OR_DELETE_CLASSES" }
        );
      }

      // 3. Dependency check: TeacherSubjectAuthorization
      const authCount = await TeacherSubjectAuthorization.countDocuments(
        { subjectId: subject._id, ...NOT_DELETED },
        { session }
      );
      if (authCount > 0) {
        throw new AppError(
          `Cannot delete subject: ${authCount} teacher authorization(s) exist.`,
          "SUBJECT_HAS_TEACHER_AUTHORIZATIONS",
          409,
          { authCount, recommendedAction: "REVOKE_AUTHORIZATIONS" }
        );
      }

      const updated = await Subject.findOneAndUpdate(
        { _id: subject._id, ...NOT_DELETED },
        {
          $set: {
            isDeleted: true,
            deletedAt: new Date(),
            deletedBy: adminId,
            deleteReason: reason || null,
            status: "INACTIVE",
            updatedBy: adminId,
          },
        },
        { session, returnDocument: "after" }
      );

      if (!updated) {
        throw new AppError("Subject not found", "SUBJECT_NOT_FOUND", 404);
      }

      const { audit } = require("./auditService");
      await audit(
        {
          actorAdminId: adminId,
          action: "SUBJECT_SOFT_DELETED",
          targetType: "Subject",
          targetId: subject._id,
          beforeState,
          afterState: { isDeleted: true, status: "INACTIVE", deleteReason: reason || null },
        },
        session
      );

      result = { success: true, message: "Subject soft-deleted successfully", subjectId: subject._id };
    });

    return result;
  } finally {
    if (session && typeof session.endSession === "function") {
      await session.endSession();
    }
  }
};

const restoreSubject = async (adminId, subjectId) => {
  assertId(subjectId, "Subject not found", "SUBJECT_NOT_FOUND");
  const subject = await Subject.findById(subjectId);
  if (!subject) throw new AppError("Subject not found", "SUBJECT_NOT_FOUND", 404);
  if (!subject.isDeleted) return subject.toObject();

  // 1. Parent Category check
  const parentCategory = await Category.findOne({
    _id: subject.categoryId,
    ...NOT_DELETED,
  });
  if (!parentCategory) {
    throw new AppError(
      "Cannot restore subject: parent category is deleted or inactive. Restore category first.",
      "RESTORE_CONFLICT",
      409,
      { categoryId: subject.categoryId }
    );
  }

  // 2. Slug conflict check with active subjects
  const conflict = await Subject.findOne({
    slug: subject.slug,
    _id: { $ne: subject._id },
    ...NOT_DELETED,
  });
  if (conflict) {
    throw new AppError(
      `Cannot restore subject: slug '${subject.slug}' conflicts with an active subject.`,
      "RESTORE_CONFLICT",
      409,
      { slug: subject.slug, conflictingId: conflict._id }
    );
  }

  subject.isDeleted = false;
  subject.deletedAt = null;
  subject.deletedBy = null;
  subject.deleteReason = null;
  subject.status = "INACTIVE";
  subject.updatedBy = adminId;
  await subject.save();

  const { audit } = require("./auditService");
  await audit({
    actorAdminId: adminId,
    action: "SUBJECT_RESTORED",
    targetType: "Subject",
    targetId: subject._id,
    beforeState: { isDeleted: true },
    afterState: { isDeleted: false, status: "INACTIVE" },
  });

  return subject.toObject();
};

// ---------- Courses ----------

const getPublicCourseFilter = async () => ({
  status: "ACTIVE",
  ...NOT_DELETED,
  categoryId: { $in: await Category.distinct("_id", { status: "ACTIVE", ...NOT_DELETED }) },
  subjectId: { $in: await Subject.distinct("_id", { status: "ACTIVE", ...NOT_DELETED }) },
});

const searchCourses = async (query, paging) => {
  const filter = await getPublicCourseFilter();

  if (query.search) {
    const pattern = { $regex: escapeRegex(query.search), $options: "i" };
    filter.$or = [{ title: pattern }, { description: pattern }, { curriculumReference: pattern }];
  }
  for (const field of ["categoryId", "subjectId"]) {
    if (query[field]) {
      if (!mongoose.isValidObjectId(query[field])) throw validationError(`${field} is invalid`);
      if (field === "categoryId") filter.$and = [{ categoryId: query.categoryId }];
      else filter.subjectId = { $in: filter.subjectId.$in, $eq: query.subjectId };
    }
  }
  if (query.gradeLevel) {
    // FR-STU-29 / BR-43
    if (!GRADE_LEVELS.includes(query.gradeLevel)) {
      throw new AppError("gradeLevel is not a standard grade level", "INVALID_GRADE_LEVEL", 400);
    }
    filter.gradeLevel = query.gradeLevel;
  }
  if (query.level) filter.level = resolveLevel(query.level);
  if (query.curriculumReference) {
    filter.curriculumReference = { $regex: escapeRegex(query.curriculumReference.trim()), $options: "i" };
  }

  const [items, total] = await Promise.all([
    Course.find(filter).sort({ createdAt: -1 }).skip(paging.skip).limit(paging.pageSize).lean(),
    Course.countDocuments(filter),
  ]);
  return paged(items.map(toPublic), total, paging);
};

const getPublicCourseOrThrow = async (courseId) => {
  const course = await getCourseOrThrow(courseId);
  if (course.status !== "ACTIVE" ||
      !await Category.exists({ _id: course.categoryId, status: "ACTIVE", ...NOT_DELETED })) {
    throw new AppError("Course not found", "COURSE_NOT_FOUND", 404);
  }
  return course;
};

const getCourse = async (courseId) => {
  const course = await getPublicCourseOrThrow(courseId);
  const openClassCount = await Class.countDocuments({ courseId: course._id, status: "OPEN", ...NOT_DELETED });
  return { ...toPublic(course.toObject()), openClassCount };
};

// FR-STU-11: only classes approved by Admin and OPEN are available to students
const getCourseClasses = async (courseId, paging) => {
  const course = await getPublicCourseOrThrow(courseId);
  const filter = { courseId: course._id, status: "OPEN", ...NOT_DELETED };
  const [items, total] = await Promise.all([
    Class.find(filter).sort({ startDate: 1, createdAt: -1 }).skip(paging.skip).limit(paging.pageSize).lean(),
    Class.countDocuments(filter),
  ]);
  const metricsMap = await getBatchSeatMetrics(Enrollment, items);
  return paged(
    items.map((cls) => ({ ...toPublic(cls), ...(metricsMap.get(String(cls._id)) || {}) })),
    total,
    paging
  );
};

const assertCourseTitleAvailable = async (subjectId, title, excludeId) => {
  const extra = { subjectId };
  if (excludeId) extra._id = { $ne: excludeId };
  if (await findByName(Course, "title", title, extra)) {
    throw new AppError("A course with this title already exists in this subject", "DUPLICATE_COURSE", 409);
  }
};

/**
 * Creates a Course in the catalog. Shared by Admin "Create Course" and Course Proposal approval,
 * so both paths apply the same Subject/Category and gradeLevel rules (BR-03, BR-42..46).
 */
const insertCourse = async ({ adminId, subject, category, data, sourceProposalId = null, session }) => {
  if (isBlank(data.title)) throw validationError("title is required");
  await assertCourseTitleAvailable(subject._id, data.title);

  const doc = {
    subjectId: subject._id,
    subjectName: subject.name,
    categoryId: category._id,
    categoryName: category.name,
    title: data.title,
    slug: await uniqueSlug(Course, data.title),
    level: resolveLevel(data.level),
    gradeLevel: requireGradeLevel(category, data.gradeLevel),
    status: "ACTIVE",
    sourceProposalId,
    createdBy: adminId,
  };
  for (const field of COURSE_TEXT_FIELDS) {
    if (data[field] !== undefined) doc[field] = data[field];
  }

  try {
    const [course] = await Course.create([doc], { session });
    return course;
  } catch (err) {
    if (isDuplicateKeyError(err)) throw new AppError("Slug already exists", "DUPLICATE_SLUG", 409);
    throw err;
  }
};

const createCourse = async (adminId, body) => {
  if (!body.subjectId) throw validationError("subjectId is required");
  const subject = await getSubjectOrThrow(body.subjectId);
  const category = await getCategoryOrThrow(subject.categoryId);
  const course = await insertCourse({ adminId, subject, category, data: body });
  return course.toObject();
};

const updateCourse = async (adminId, courseId, body) => {
  const course = await getCourseOrThrow(courseId);
  const category = await getCategoryOrThrow(course.categoryId);

  if (body.syllabus !== undefined && course.publishedSyllabusVersionId && body.syllabus !== course.syllabus) {
    throw new AppError(
      "Course syllabus is governed by an immutable published SyllabusVersion; create a new DRAFT SyllabusVersion instead",
      "SYLLABUS_VERSION_IMMUTABLE",
      409
    );
  }

  const prevTitle = course.title;
  const prevStatus = course.status;

  if (body.title !== undefined) {
    if (isBlank(body.title)) throw validationError("title must not be empty");
    await assertCourseTitleAvailable(course.subjectId, body.title, course._id);
    course.title = body.title;
  }
  for (const field of COURSE_TEXT_FIELDS) {
    if (body[field] !== undefined) course[field] = body[field];
  }
  const levelUpdated = body.level !== undefined;
  if (levelUpdated) course.level = resolveLevel(body.level);
  // FR-ADM-22. An older grade may stay, only a new one has to be offered
  if (body.gradeLevel !== undefined && (body.gradeLevel || null) !== (course.gradeLevel || null)) {
    course.gradeLevel = requireGradeLevel(category, body.gradeLevel);
  }

  if (body.status !== undefined) {
    const nextStatus = resolveStatus(body.status);
    if (nextStatus === "ACTIVE" && course.status !== "ACTIVE") {
      // Reactivation gate: ensure Subject and Category are active
      const subject = await Subject.findOne({ _id: course.subjectId, ...NOT_DELETED });
      if (!subject) throw new AppError("Subject not found or deleted", "SUBJECT_NOT_FOUND", 400);
      if (subject.status !== "ACTIVE") {
        throw new AppError("Cannot activate course under an inactive subject", "SUBJECT_INACTIVE", 400);
      }
    }
    course.status = nextStatus;
  }

  course.updatedBy = adminId;
  await course.save();

  try {
    const { audit } = require("./auditService");
    await audit({
      actorAdminId: adminId,
      action: "COURSE_UPDATED",
      targetType: "Course",
      targetId: course._id,
      beforeState: { title: prevTitle, status: prevStatus },
      afterState: { title: course.title, status: course.status },
    });
  } catch (err) {
    // Non-blocking audit log
  }

  // courseTitle and gradeLevel are denormalized in Class
  await Class.updateMany({ courseId: course._id }, { $set: { courseTitle: course.title, gradeLevel: course.gradeLevel } });
  if (levelUpdated && course.level) {
    await Class.updateMany(
      { courseId: course._id, status: { $in: ["DRAFT", "REJECTED"] } },
      { $set: { level: course.level } }
    );
  }
  return course.toObject();
};

const adminListCourses = async (query, paging) => {
  const filter = { ...NOT_DELETED };

  if (query.status && query.status !== "ALL") {
    filter.status = resolveStatus(query.status);
  }

  if (query.search) {
    const pattern = { $regex: escapeRegex(query.search.trim()), $options: "i" };
    filter.$or = [
      { title: pattern },
      { slug: pattern },
      { description: pattern },
      { curriculumReference: pattern },
    ];
  }

  for (const field of ["categoryId", "subjectId"]) {
    if (query[field]) {
      if (!mongoose.isValidObjectId(query[field])) throw validationError(`${field} is invalid`);
      filter[field] = query[field];
    }
  }

  if (query.gradeLevel) {
    if (!GRADE_LEVELS.includes(query.gradeLevel)) {
      throw new AppError("gradeLevel is not a standard grade level", "INVALID_GRADE_LEVEL", 400);
    }
    filter.gradeLevel = query.gradeLevel;
  }

  if (query.level) filter.level = resolveLevel(query.level);
  if (query.curriculumReference) {
    filter.curriculumReference = { $regex: escapeRegex(query.curriculumReference.trim()), $options: "i" };
  }

  if (query.scope === SCHOOL_AND_LANGUAGE_SCOPE) {
    const { subjects, languageCategoryIds, schoolCategoryIds } = await schoolAndLanguageSubjects();
    const languageIds = new Set(languageCategoryIds.map(String));
    const languageSubjectIds = subjects.filter(({ categoryId }) => languageIds.has(String(categoryId))).map(({ _id }) => _id);
    const schoolSubjectIds = subjects.filter(({ categoryId }) => !languageIds.has(String(categoryId))).map(({ _id }) => _id);
    filter.$and = [{
      $or: [
        { categoryId: { $in: schoolCategoryIds }, subjectId: { $in: schoolSubjectIds }, gradeLevel: { $in: SCHOOL_GRADES } },
        { categoryId: { $in: languageCategoryIds }, subjectId: { $in: languageSubjectIds } },
      ],
    }];
  }

  // Stable sort: default createdAt: -1, _id: -1
  let sort = { createdAt: -1, _id: -1 };
  if (query.sortBy) {
    const validSortFields = ["title", "createdAt", "updatedAt", "status"];
    const sortField = validSortFields.includes(query.sortBy) ? query.sortBy : "createdAt";
    const sortOrder = query.sortOrder === "asc" || query.sortOrder === "1" ? 1 : -1;
    sort = { [sortField]: sortOrder, _id: sortOrder };
  }

  const [items, total] = await Promise.all([
    Course.find(filter).sort(sort).skip(paging.skip).limit(paging.pageSize).lean(),
    Course.countDocuments(filter),
  ]);

  return paged(items, total, paging);
};

const adminGetCourse = async (courseId) => {
  const course = await getCourseOrThrow(courseId);
  // Admin detail returns Course regardless of status (ACTIVE or INACTIVE)
  const [openClassCount, totalClassCount] = await Promise.all([
    Class.countDocuments({ courseId: course._id, status: "OPEN", ...NOT_DELETED }),
    Class.countDocuments({ courseId: course._id, ...NOT_DELETED }),
  ]);
  return { ...course.toObject(), openClassCount, totalClassCount };
};

const deleteCourse = async (adminId, courseId, reason = null) => {
  assertId(courseId, "Course not found", "COURSE_NOT_FOUND");

  if (typeof mongoose.startSession !== "function") {
    throw new AppError(
      "Database session is unavailable; course deletion requires transaction support",
      "DATABASE_TRANSACTION_UNAVAILABLE",
      503
    );
  }

  let session;
  try {
    session = await mongoose.startSession();
  } catch (sessionErr) {
    throw new AppError(
      "Failed to start database transaction session for course deletion",
      "DATABASE_TRANSACTION_UNAVAILABLE",
      503,
      { originalError: sessionErr.message }
    );
  }

  try {
    if (!session || typeof session.withTransaction !== "function") {
      throw new AppError(
        "Database session is unavailable; course deletion requires transaction support",
        "DATABASE_TRANSACTION_UNAVAILABLE",
        503
      );
    }

    let result;
    await session.withTransaction(async () => {
      // 1. Concurrency guard & exclusive write lock on Course document:
      // Atomically verify course exists and is ACTIVE/not deleted, while acquiring exclusive write lock
      const course = await Course.findOneAndUpdate(
        { _id: courseId, ...NOT_DELETED },
        { $inc: { lockVersion: 1 } },
        { session, returnDocument: "after" }
      );
      if (!course) throw new AppError("Course not found", "COURSE_NOT_FOUND", 404);

      const originalStatus = course.status;
      const beforeState = { title: course.title, status: originalStatus };

      // 2. Dependency check: Class (any existing class)
      const classCount = await Class.countDocuments({ courseId: course._id }, { session });
      if (classCount > 0) {
        throw new AppError(
          `Cannot delete course: ${classCount} class(es) exist. Deactivate the course by setting status to INACTIVE instead.`,
          "COURSE_HAS_CLASSES",
          409,
          { classCount, recommendedAction: "SET_INACTIVE" }
        );
      }

      // 3. Dependency check: Enrollment
      const { Enrollment } = require("../models");
      const enrollmentCount = await Enrollment.countDocuments({ courseId: course._id }, { session });
      if (enrollmentCount > 0) {
        throw new AppError(
          `Cannot delete course: ${enrollmentCount} enrollment(s) exist. Deactivate the course by setting status to INACTIVE instead.`,
          "COURSE_HAS_ENROLLMENTS",
          409,
          { enrollmentCount, recommendedAction: "SET_INACTIVE" }
        );
      }

      // 4. Dependency check: SessionRefundReview (financial dispute / refund history)
      const { SessionRefundReview } = require("../models");
      const refundReviewCount = await SessionRefundReview.countDocuments({ courseId: course._id }, { session });
      if (refundReviewCount > 0) {
        throw new AppError(
          `Cannot delete course: ${refundReviewCount} financial refund review record(s) exist. Deactivate the course by setting status to INACTIVE instead.`,
          "COURSE_HAS_REFUND_REVIEWS",
          409,
          { refundReviewCount, recommendedAction: "SET_INACTIVE" }
        );
      }

      // 5. Dependency check: ScholarshipCampaign
      const { ScholarshipCampaign } = require("../models");
      const scholarshipCount = await ScholarshipCampaign.countDocuments(
        {
          "scope.courseIds": course._id,
          // A CLOSED campaign takes no new students; a DRAFT can still be published with this scope
          status: { $ne: "CLOSED" },
          ...NOT_DELETED,
        },
        { session }
      );
      if (scholarshipCount > 0) {
        throw new AppError(
          `Cannot delete course: referenced in ${scholarshipCount} draft or open scholarship campaign(s). Deactivate the course by setting status to INACTIVE instead.`,
          "COURSE_IN_SCHOLARSHIP_CAMPAIGN",
          409,
          { scholarshipCount, recommendedAction: "SET_INACTIVE" }
        );
      }

      // 6. Dependency check: LearningPath
      const { LearningPath } = require("../models");
      const learningPathCount = await LearningPath.countDocuments(
        {
          $or: [{ "steps.courseId": course._id }, { prerequisiteCourseIds: course._id }],
          ...NOT_DELETED,
        },
        { session }
      );
      if (learningPathCount > 0) {
        throw new AppError(
          `Cannot delete course: referenced in ${learningPathCount} learning path(s). Deactivate the course by setting status to INACTIVE instead.`,
          "COURSE_IN_LEARNING_PATH",
          409,
          { learningPathCount, recommendedAction: "SET_INACTIVE" }
        );
      }

      // 7. Dependency check: CoursePricingPolicy
      const { CoursePricingPolicy } = require("../models");
      const activePolicyCount = await CoursePricingPolicy.countDocuments(
        {
          courseId: course._id,
          status: "ACTIVE",
          ...NOT_DELETED,
        },
        { session }
      );
      if (activePolicyCount > 0) {
        throw new AppError(
          `Cannot delete course: active pricing policy exists. Deactivate the course by setting status to INACTIVE instead.`,
          "COURSE_HAS_ACTIVE_PRICING_POLICY",
          409,
          { activePolicyCount, recommendedAction: "SET_INACTIVE" }
        );
      }

      // 8. All dependency checks passed: apply soft-delete
      course.isDeleted = true;
      course.deletedAt = new Date();
      course.deletedBy = adminId;
      course.deleteReason = reason || null;
      course.status = "INACTIVE";
      await course.save({ session });

      // Soft delete associated draft/published syllabus versions and curriculum units atomically
      const { SyllabusVersion, CurriculumUnit } = require("../models");
      await Promise.all([
        SyllabusVersion.updateMany(
          { courseId: course._id, ...NOT_DELETED },
          { $set: { isDeleted: true, deletedAt: new Date(), deletedBy: adminId, deleteReason: reason || null } },
          { session }
        ),
        CurriculumUnit.updateMany(
          { courseId: course._id, ...NOT_DELETED },
          { $set: { isDeleted: true, deletedAt: new Date(), deletedBy: adminId, deleteReason: reason || null } },
          { session }
        ),
      ]);

      // 9. AuditLog: Included directly in transaction session, NO silent swallowing!
      const { audit } = require("./auditService");
      await audit(
        {
          actorAdminId: adminId,
          action: "COURSE_SOFT_DELETED",
          targetType: "Course",
          targetId: course._id,
          beforeState,
          afterState: { isDeleted: true, status: "INACTIVE", deleteReason: reason || null },
        },
        session
      );

      result = {
        success: true,
        message: "Course soft-deleted successfully",
        courseId: course._id,
      };
    });

    return result;
  } finally {
    if (session && typeof session.endSession === "function") {
      await session.endSession();
    }
  }
};

const restoreCourse = async (adminId, courseId) => {
  assertId(courseId, "Course not found", "COURSE_NOT_FOUND");
  const course = await Course.findById(courseId);
  if (!course) throw new AppError("Course not found", "COURSE_NOT_FOUND", 404);
  if (!course.isDeleted) return presentCourse(course.toObject());

  // 1. Parent Category & Subject existence check
  const parentCategory = await Category.findOne({ _id: course.categoryId, ...NOT_DELETED });
  if (!parentCategory) {
    throw new AppError(
      "Cannot restore course: parent category is deleted or inactive. Restore category first.",
      "RESTORE_CONFLICT",
      409,
      { categoryId: course.categoryId }
    );
  }

  const parentSubject = await Subject.findOne({ _id: course.subjectId, ...NOT_DELETED });
  if (!parentSubject) {
    throw new AppError(
      "Cannot restore course: parent subject is deleted or inactive. Restore subject first.",
      "RESTORE_CONFLICT",
      409,
      { subjectId: course.subjectId }
    );
  }

  // 2. Slug conflict check with active courses
  const conflict = await Course.findOne({
    slug: course.slug,
    _id: { $ne: course._id },
    ...NOT_DELETED,
  });
  if (conflict) {
    throw new AppError(
      `Cannot restore course: slug '${course.slug}' conflicts with an active course.`,
      "RESTORE_CONFLICT",
      409,
      { slug: course.slug, conflictingId: conflict._id }
    );
  }

  course.isDeleted = false;
  course.deletedAt = null;
  course.deletedBy = null;
  course.deleteReason = null;
  course.status = "INACTIVE"; // Admin reviews before activating
  course.updatedBy = adminId;
  await course.save();

  // Atomically restore associated syllabus versions and curriculum units
  const { SyllabusVersion, CurriculumUnit } = require("../models");
  await Promise.all([
    SyllabusVersion.updateMany(
      { courseId: course._id, isDeleted: true },
      { $set: { isDeleted: false, deletedAt: null, deletedBy: null, deleteReason: null } }
    ),
    CurriculumUnit.updateMany(
      { courseId: course._id, isDeleted: true },
      { $set: { isDeleted: false, deletedAt: null, deletedBy: null, deleteReason: null } }
    ),
  ]);

  const { audit } = require("./auditService");
  await audit({
    actorAdminId: adminId,
    action: "COURSE_RESTORED",
    targetType: "Course",
    targetId: course._id,
    beforeState: { isDeleted: true },
    afterState: { isDeleted: false, status: "INACTIVE" },
  });

  return presentCourse(course.toObject());
};

module.exports = {
  getCategoryOrThrow,
  getSubjectOrThrow,
  getCourseOrThrow,
  listCategories,
  createCategory,
  updateCategory,
  deleteCategory,
  restoreCategory,
  listSubjectsByCategory,
  adminListSubjects,
  getSubject,
  createSubject,
  updateSubject,
  deleteSubject,
  restoreSubject,
  searchCourses,
  getPublicCourseFilter,
  getPublicCourseOrThrow,
  getCourse,
  getCourseClasses,
  insertCourse,
  createCourse,
  updateCourse,
  adminListCourses,
  adminGetCourse,
  deleteCourse,
  restoreCourse,
  normalizeLevel,
  resolveLevel,
};
