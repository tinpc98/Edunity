const mongoose = require("mongoose");
const { Class, Enrollment, Session, Subject, Course, Category, User } = require("../models");
const { AppError } = require("../utils/errors");
const { toPublic } = require("../utils/publicView");
const { escapeRegex } = require("../utils/http");
const { getPublicCourseFilter } = require("./courseCatalogService");
const recommendation = require("./classRecommendationService");
const { getBatchSeatMetrics, hasEnrollmentPolicy, enrollmentCutoff, policyFor } = require("../utils/classEnrollmentPolicy");

// Class chua duoc Admin duyet (DRAFT, PENDING_APPROVAL, REJECTED) khong duoc hien thi cong khai
const PUBLIC_CLASS_STATUSES = ["OPEN", "IN_PROGRESS", "COMPLETED", "CANCELLED"];
const NOT_DELETED = { isDeleted: { $ne: true } };
const MAX_SEARCH_LENGTH = 100;

// A repeated query parameter arrives as an array
const asList = (value) => [].concat(value).join(",").split(",").filter(Boolean);

// Public view of a Teacher: fields live in the embedded teacherProfile; review notes stay private
const toPublicTeacher = (teacher, reputation = null, completedClassCount = null) => {
  const profile = teacher.teacherProfile || {};
  const teaching = profile.teachingProfile || {};
  return {
    id: teacher._id.toString(),
    fullName: profile.fullName,
    avatarUrl: profile.avatarUrl || null,
    biography: profile.biography,
    qualificationSummary: profile.qualificationSummary,
    isVerified: profile.verificationStatus === "VERIFIED",
    experienceYears: Number.isFinite(teaching.yearsOfExperience) ? teaching.yearsOfExperience : null,
    subjects: Array.isArray(teaching.subjects) ? teaching.subjects : [],
    gradeLevels: Array.isArray(teaching.gradeLevels) ? teaching.gradeLevels : [],
    completedClassCount,
    ratingAverage: reputation ? Math.round(reputation.ratingAverage * 100) / 100 : (profile.ratingAverage || 0),
    ratingCount: reputation ? reputation.ratingCount : (profile.ratingCount || 0),
  };
};

const teacherReputationFor = async (teacherIds) => {
  try {
    return { available: true, stats: await recommendation.getTeacherRatingStats(teacherIds) };
  } catch {
    return { available: false, stats: new Map() };
  }
};

class CatalogService {
  async getCategories() {
    const [categories, subjects] = await Promise.all([
      Category.find({ status: "ACTIVE", ...NOT_DELETED }).lean(),
      Subject.find({ status: "ACTIVE", ...NOT_DELETED }).lean(),
    ]);

    return categories.map(cat => ({
      id: cat._id.toString(),
      name: cat.name,
      slug: cat.slug,
      subjects: subjects
        .filter(sub => sub.categoryId && sub.categoryId.toString() === cat._id.toString())
        .map(sub => ({
          id: sub._id.toString(),
          name: sub.name,
          slug: sub.slug,
          classCount: 0 // Simplification for now
        }))
    }));
  }

  async getFilters() {
    const courseFilter = await getPublicCourseFilter();
    const [subjects, courses] = await Promise.all([
      Subject.find({ status: "ACTIVE", ...NOT_DELETED }).select("name slug").lean(),
      Course.find(courseFilter).select("title slug subjectId").lean(),
    ]);
    
    // Simplification for counts and minMax
    return {
      subjects: subjects.map(s => ({ id: s._id.toString(), name: s.name, slug: s.slug, count: 0 })),
      grades: [],
      courses: courses.map(c => ({ id: c._id.toString(), name: c.title, count: 0 })),
      teachers: [],
      minPrice: 0,
      maxPrice: 5000000
    };
  }

  async getClasses(filters, page, pageSize) {
    const query = { ...NOT_DELETED };

    const search = [].concat(filters.search)[0];
    if (typeof search === "string" && search) {
      // Plain-text search: user input must never be interpreted as a regular expression
      const pattern = { $regex: escapeRegex(search.slice(0, MAX_SEARCH_LENGTH)), $options: "i" };
      query.$or = [{ className: pattern }, { courseTitle: pattern }, { teacherName: pattern }];
    }

    // BUG-CAT-03 Fix: Include categoryId filter
    if (filters.categoryId) {
      if (mongoose.isValidObjectId(filters.categoryId)) {
        query.categoryId = filters.categoryId;
      } else {
        query._id = null; // defensive fallback if called directly
      }
    }
    if (filters.subjectId) query.subjectId = filters.subjectId;
    if (filters.courseId) query.courseId = filters.courseId;
    if (filters.teacherId) query.teacherId = filters.teacherId;
    
    if (filters.statuses) {
      const allowed = asList(filters.statuses).filter(status => status === "OPEN");
      query.status = { $in: allowed };
    } else {
      query.status = "OPEN";
    }

    // Hide classes whose start day has already passed.
    // Classes starting today (startDate >= 00:00 today in Vietnam time UTC+7) remain visible so students can enroll on the start day before sessions begin.
    const upcomingCutoff = recommendation.upcomingStartCutoff(new Date());
    const upcomingCond = {
      $or: [
        { startDate: { $gte: upcomingCutoff } },
        { startDate: { $exists: false } },
        { startDate: null }
      ]
    };

    if (query.$or) {
      query.$and = [
        { $or: query.$or },
        upcomingCond
      ];
      delete query.$or;
    } else {
      query.$or = upcomingCond.$or;
    }

    // BUG-CAT-02 Fix: Unified price & classTypes filtering without overwrite
    let isFreeOnly = false;
    let isPaidOnly = false;
    if (filters.classTypes) {
      const types = asList(filters.classTypes);
      const hasFree = types.includes("FREE");
      const hasPaid = types.includes("PAID");
      if (hasFree && !hasPaid) isFreeOnly = true;
      if (hasPaid && !hasFree) isPaidOnly = true;
    }

    let minPriceNum = undefined;
    if (filters.minPrice !== undefined && filters.minPrice !== null && filters.minPrice !== "") {
      const parsed = Number(filters.minPrice);
      if (Number.isFinite(parsed)) {
        minPriceNum = Math.max(parsed, 0); // clamp negative to 0
      }
    }

    let maxPriceNum = undefined;
    if (filters.maxPrice !== undefined && filters.maxPrice !== null && filters.maxPrice !== "") {
      const parsed = Number(filters.maxPrice);
      if (Number.isFinite(parsed)) {
        maxPriceNum = parsed;
      }
    }

    if (isFreeOnly) {
      // FREE classes must have price = 0
      if ((minPriceNum !== undefined && minPriceNum > 0) || (maxPriceNum !== undefined && maxPriceNum < 0)) {
        query.price = -1; // impossible match since class price >= 0
      } else {
        query.price = 0;
      }
    } else if (isPaidOnly) {
      // PAID classes must have price > 0
      if (maxPriceNum !== undefined && maxPriceNum <= 0) {
        query.price = -1; // impossible match
      } else {
        const priceCond = { $gt: 0 };
        if (minPriceNum !== undefined && minPriceNum > 0) {
          priceCond.$gte = minPriceNum;
        }
        if (maxPriceNum !== undefined) {
          priceCond.$lte = maxPriceNum;
        }
        query.price = priceCond;
      }
    } else {
      const hasMin = minPriceNum !== undefined;
      const hasMax = maxPriceNum !== undefined;
      if (hasMin || hasMax) {
        const priceCond = {};
        if (hasMin) priceCond.$gte = minPriceNum;
        if (hasMax) priceCond.$lte = maxPriceNum;
        query.price = priceCond;
      }
    }

    // Stable sorting with unique tie-breaker (_id)
    // Default to upcoming classes (startDate: 1)
    let sort = {};
    switch (filters.sort) {
      case "price_asc": sort = { price: 1, _id: 1 }; break;
      case "price_desc": sort = { price: -1, _id: 1 }; break;
      case "upcoming": sort = { startDate: 1, _id: 1 }; break;
      case "newest": sort = { createdAt: -1, _id: -1 }; break;
      case "oldest": sort = { createdAt: 1, _id: 1 }; break;
      default: sort = { startDate: 1, _id: 1 }; break;
    }

    // BUG-CAT-04 Fix: Ensure safe positive page and pageSize
    const safePage = Number.isInteger(page) && page > 0 ? page : 1;
    const safePageSize = Number.isInteger(pageSize) && pageSize > 0 ? Math.min(pageSize, 100) : 12;

    const skip = (safePage - 1) * safePageSize;

    // P2-01D: Home ordering. Eligibility and scoring run on every match first, then the page is cut.
    if (filters.sort === "recommended") {
      const ranked = await recommendation.rankEligibleClasses(query, new Date(), { includeUpcomingEnrollment: true });
      return {
        items: ranked.slice(skip, skip + safePageSize).map(recommendation.toPublicRanked),
        total: ranked.length,
        page: safePage,
        pageSize: safePageSize,
        totalPages: Math.ceil(ranked.length / safePageSize)
      };
    }

    const items = await Class.find(query).sort(sort).skip(skip).limit(safePageSize).lean();
    const total = await Class.countDocuments(query);
    const [metricsMap, reputation] = await Promise.all([
      getBatchSeatMetrics(Enrollment, items),
      teacherReputationFor(items.map((cls) => cls.teacherId)),
    ]);

    return {
      items: items.map((cls) => {
        const teacherRating = reputation.stats.get(String(cls.teacherId)) || { ratingAverage: 0, ratingCount: 0 };
        return {
          ...toPublic(cls),
          ...(metricsMap.get(String(cls._id)) || {}),
          teacherRatingAverage: reputation.available ? Math.round(teacherRating.ratingAverage * 100) / 100 : null,
          teacherRatingCount: reputation.available ? teacherRating.ratingCount : null,
          teacherRatingAvailable: reputation.available,
        };
      }),
      total,
      page: safePage,
      pageSize: safePageSize,
      totalPages: Math.ceil(total / safePageSize)
    };
  }

  async getRecommendedClasses() {
    return recommendation.getRecommendedClasses();
  }

  async getClassById(classId) {
    const cls = await Class.findOne({ _id: classId, status: { $in: PUBLIC_CLASS_STATUSES }, ...NOT_DELETED }).lean();
    if (!cls) throw new AppError("Class not found", "CLASS_NOT_FOUND", 404);

    const plannedSessionFilter = { classId: cls._id, status: { $in: ["SCHEDULED", "WAITING"] }, lifecycleState: { $ne: "RESCHEDULED" } };
    const [teacher, metricsMap, reputation, firstSession, lastSession] = await Promise.all([
      User.findById(cls.teacherId).select("teacherProfile").lean(),
      getBatchSeatMetrics(Enrollment, [cls]),
      teacherReputationFor([cls.teacherId]),
      Session.findOne(plannedSessionFilter).sort({ startDatetime: 1 }).select("startDatetime").lean(),
      Session.findOne(plannedSessionFilter).sort({ endDatetime: -1 }).select("endDatetime").lean(),
    ]);
    const metrics = metricsMap.get(String(cls._id)) || {};
    const teacherRating = reputation.stats.get(String(cls.teacherId)) || { ratingAverage: 0, ratingCount: 0 };
    const actualKickoff = firstSession?.startDatetime;
    return {
      ...toPublic(cls),
      ...(actualKickoff && { startDate: actualKickoff }),
      ...(lastSession?.endDatetime && { endDate: lastSession.endDatetime }),
      ...(actualKickoff && (hasEnrollmentPolicy(cls) || cls.enrollmentPolicyVersion === "V4") && {
        enrollmentEnd: enrollmentCutoff(actualKickoff, policyFor(cls)),
      }),
      ...metrics,
      teacherRatingAverage: reputation.available ? Math.round(teacherRating.ratingAverage * 100) / 100 : null,
      teacherRatingCount: reputation.available ? teacherRating.ratingCount : null,
      teacherRatingAvailable: reputation.available,
      teacher: teacher ? toPublicTeacher(teacher, reputation.available ? teacherRating : null) : null
    };
  }

  async getClassSessions(classId) {
    const visible = await Class.exists({ _id: classId, status: { $in: PUBLIC_CLASS_STATUSES }, ...NOT_DELETED });
    if (!visible) throw new AppError("Class not found", "CLASS_NOT_FOUND", 404);
    // Public timetable. Joining and recording playback use separate authorized endpoints.
    return await Session.find({ classId })
      .select("_id classId className teacherId title description sessionNumber startDatetime endDatetime status")
      .sort({ startDatetime: 1 })
      .lean();
  }

  async getTeachers(featured, limit) {
    const query = { role: "TEACHER", status: "ACTIVE", "teacherProfile.verificationStatus": "VERIFIED", ...NOT_DELETED };
    if (!featured) {
      const teachers = await User.find(query).select("teacherProfile").sort({ createdAt: -1 }).limit(limit).lean();
      return teachers.map(toPublicTeacher);
    }
    // P2-01D: featured = highest Bayesian reputation from valid reviews, ranked over all public teachers before the limit
    const teachers = await User.find(query).select("teacherProfile").lean();
    const stats = await recommendation.getTeacherRatingStats(teachers.map((t) => t._id));
    return teachers
      .map((teacher) => ({ teacher, rep: recommendation.describeReputation(stats.get(teacher._id.toString())) }))
      .sort((a, b) => b.rep.reputationScore - a.rep.reputationScore || b.rep.ratingCount - a.rep.ratingCount ||
        a.teacher._id.toString().localeCompare(b.teacher._id.toString()))
      .slice(0, limit)
      .map(({ teacher, rep }) => ({ ...toPublicTeacher(teacher), ratingAverage: rep.ratingAverage, ratingCount: rep.ratingCount }));
  }

  async getTeacherById(teacherId) {
    const teacher = await User.findOne({ _id: teacherId, role: "TEACHER", status: "ACTIVE", "teacherProfile.verificationStatus": "VERIFIED", ...NOT_DELETED }).select("teacherProfile").lean();
    if (!teacher) throw new AppError("Teacher not found", "TEACHER_NOT_FOUND", 404);

    const [classes, completedClassCount, reputation] = await Promise.all([
      Class.find({ teacherId, status: "OPEN", ...NOT_DELETED }).lean(),
      Class.countDocuments({ teacherId, status: "COMPLETED", ...NOT_DELETED }),
      teacherReputationFor([teacher._id]),
    ]);
    const teacherStats = reputation.stats.get(String(teacher._id)) || { ratingAverage: 0, ratingCount: 0 };
    return {
      ...toPublicTeacher(teacher, reputation.available ? teacherStats : null, completedClassCount),
      ratingAvailable: reputation.available,
      classes: classes.map(toPublic)
    };
  }
}

module.exports = new CatalogService();
