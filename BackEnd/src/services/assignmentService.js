const mongoose = require("mongoose");
const {
  Assignment,
  AssignmentSubmission,
  Class,
  Course,
  CurriculumUnit,
  Enrollment,
  GradeHistory,
  Session,
  Subject,
  User,
} = require("../models");
const { AppError, FORBIDDEN, NOT_FOUND } = require("../utils/errors");
const { assertId, isBlank, paged, validationError } = require("../utils/http");
const clock = require("../utils/clock");
const storage = require("./storageService");
const { notify } = require("./notificationService");
const { notifyLinkedParents, assertLinkedChild } = require("./familyLinkService");
const { access: roleAccess, assertPermission } = require("./rolePermissionService");
const { getVerifiedTeacher } = require("./teacherClassService");
const { loadLearningClass, authorizeLearning, isClassTeacher, ACTIVE_ENROLLMENT } = require("./learningAccess");

const NOT_DELETED = { isDeleted: { $ne: true } };
const MAX_ATTACHMENTS = 5;
const MAX_SUBMISSION_VERSIONS = 10;
const EDITABLE_CLASS_STATUSES = ["DRAFT", "NEED_CHANGES", "PENDING_APPROVAL", "OPEN", "IN_PROGRESS"];
const SUBMITTABLE_CLASS_STATUSES = ["OPEN", "IN_PROGRESS"];

const round2 = (value) => Math.round(Number(value) * 100) / 100;

const normalizeScore10 = (score, maxScore) => {
  if (score === null || score === undefined || !Number.isFinite(Number(score))) return null;
  if (!Number.isFinite(Number(maxScore)) || Number(maxScore) <= 0) return null;
  return round2((Number(score) / Number(maxScore)) * 10);
};

const assignmentNotFound = () => NOT_FOUND("Không tìm thấy bài tập.");
const submissionNotFound = () => NOT_FOUND("Không tìm thấy bài nộp.");

const parseDate = (value, fieldName, { required = false } = {}) => {
  if (value === undefined || value === null || value === "") {
    if (required) throw validationError(`${fieldName} là bắt buộc.`);
    return null;
  }
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) throw validationError(`${fieldName} không hợp lệ.`);
  return date;
};

const sanitizeAttachments = async (ownerId, purpose, rawList) => {
  if (rawList === undefined) return undefined;
  if (!Array.isArray(rawList)) throw validationError("Danh sách tệp đính kèm không hợp lệ.");
  if (rawList.length > MAX_ATTACHMENTS) {
    throw validationError(`Tối đa ${MAX_ATTACHMENTS} tệp đính kèm.`);
  }
  const cleaned = [];
  const seenKeys = new Set();
  for (const item of rawList) {
    if (!item || typeof item !== "object" || isBlank(item.storageKey)) {
      throw validationError("Thiếu thông tin tệp đính kèm.");
    }
    const storageKey = String(item.storageKey).trim();
    if (seenKeys.has(storageKey)) continue;
    seenKeys.add(storageKey);

    const parsed = storage.parsePrivateKey(storageKey);
    if (!parsed || parsed.ownerId !== String(ownerId) || parsed.purpose !== purpose) {
      throw new AppError("Tệp đính kèm không hợp lệ hoặc không thuộc quyền sở hữu của bạn.", "FILE_OWNERSHIP_INVALID", 403);
    }
    if (!(await storage.privateFileExists(storageKey))) {
      throw new AppError("Tệp đính kèm không tồn tại trên hệ thống.", "FILE_NOT_FOUND", 404);
    }
    const fileName = isBlank(item.fileName) ? `tep-dinh-kem.${parsed.extension}` : String(item.fileName).trim().slice(0, 200);
    cleaned.push({
      storageKey,
      fileName,
      mimeType: storage.mimeTypeOf(storageKey) || "application/octet-stream",
      size: Number.isFinite(Number(item.size)) && Number(item.size) >= 0 ? Number(item.size) : null,
    });
  }
  return cleaned;
};

const loadOwnedClassForTeacher = async (teacherId, classId) => {
  await getVerifiedTeacher(teacherId);
  const cls = await loadLearningClass(classId);
  if (String(cls.teacherId) !== String(teacherId)) {
    throw FORBIDDEN("Bạn chỉ được quản lý bài tập trong lớp do mình phụ trách.");
  }
  return cls;
};

const loadAssignmentOrThrow = async (assignmentId, session = null) => {
  assertId(assignmentId, "Không tìm thấy bài tập.", "NOT_FOUND");
  const query = Assignment.findOne({ _id: assignmentId, ...NOT_DELETED });
  if (session) query.session(session);
  const assignment = await query;
  if (!assignment) throw assignmentNotFound();
  return assignment;
};

const validateAcademicLinks = async (cls, body) => {
  const result = {};

  if (body.sessionId !== undefined) {
    if (body.sessionId === null || body.sessionId === "") {
      result.sessionId = null;
    } else {
      assertId(body.sessionId, "Buổi học không hợp lệ.", "VALIDATION_ERROR");
      const lesson = await Session.findOne({ _id: body.sessionId, classId: cls._id }).select("_id status").lean();
      if (!lesson) throw validationError("Buổi học không thuộc lớp này.");
      if (lesson.status === "CANCELLED") throw validationError("Không thể gắn bài tập vào buổi học đã hủy.");
      result.sessionId = lesson._id;
    }
  }

  let selectedUnit = null;
  if (body.curriculumUnitId !== undefined) {
    if (body.curriculumUnitId === null || body.curriculumUnitId === "") {
      result.curriculumUnitId = null;
    } else {
      if (!cls.syllabusVersionId) {
        throw validationError("Lớp học chưa gắn phiên bản đề cương nên không thể chọn chuyên đề.");
      }
      assertId(body.curriculumUnitId, "Chuyên đề không hợp lệ.", "VALIDATION_ERROR");
      selectedUnit = await CurriculumUnit.findOne({
        _id: body.curriculumUnitId,
        syllabusVersionId: cls.syllabusVersionId,
        ...NOT_DELETED,
      })
        .select("_id objectives")
        .lean();
      if (!selectedUnit) throw validationError("Chuyên đề không thuộc phiên bản đề cương của lớp.");
      result.curriculumUnitId = selectedUnit._id;
    }
  }

  if (body.objectiveIds !== undefined) {
    if (!Array.isArray(body.objectiveIds) || body.objectiveIds.length > 20) {
      throw validationError("Danh sách mục tiêu kiến thức không hợp lệ.");
    }
    const uniqueObjIds = [...new Set(body.objectiveIds.map((id) => String(id).trim()).filter(Boolean))];
    if (uniqueObjIds.length === 0) {
      result.objectiveIds = [];
    } else {
      if (!cls.syllabusVersionId) {
        throw validationError("Lớp học chưa gắn phiên bản đề cương nên không thể chọn mục tiêu.");
      }
      let allowedObjectiveIds;
      if (selectedUnit) {
        allowedObjectiveIds = new Set((selectedUnit.objectives || []).map((o) => String(o._id)));
      } else {
        const unitFilter = { syllabusVersionId: cls.syllabusVersionId, ...NOT_DELETED };
        const units = await CurriculumUnit.find(unitFilter).select("objectives._id").lean();
        allowedObjectiveIds = new Set(units.flatMap((u) => (u.objectives || []).map((o) => String(o._id))));
      }
      for (const id of uniqueObjIds) {
        if (!mongoose.isValidObjectId(id) || !allowedObjectiveIds.has(id)) {
          throw validationError("Mục tiêu kiến thức phải thuộc đề cương của lớp.");
        }
      }
      result.objectiveIds = uniqueObjIds.map((id) => new mongoose.Types.ObjectId(id));
    }
  }

  if (body.skillIds !== undefined) {
    if (!Array.isArray(body.skillIds) || body.skillIds.length > 10) {
      throw validationError("Danh sách kỹ năng không hợp lệ (tối đa 10 kỹ năng).");
    }
    const uniqueSkillIds = [...new Set(body.skillIds.map((id) => String(id).trim()).filter(Boolean))];
    if (uniqueSkillIds.length === 0) {
      result.targetSkills = [];
    } else {
      const course = await Course.findOne({ _id: cls.courseId, ...NOT_DELETED }).select("subjectId").lean();
      const subject = course
        ? await Subject.findOne({ _id: course.subjectId, ...NOT_DELETED }).select("learningSkills").lean()
        : null;
      const byId = new Map((subject?.learningSkills || []).map((s) => [String(s._id), s]));
      result.targetSkills = uniqueSkillIds.map((id) => {
        const skill = byId.get(id);
        if (!skill) throw validationError("Kỹ năng phải thuộc môn học của lớp.");
        return { skillId: skill._id, name: skill.name };
      });
    }
  }

  return result;
};

const isAssignmentVisibleToLearners = (assignment, now = clock.getNow()) => {
  if (!assignment || assignment.isDeleted) return false;
  if (!["PUBLISHED", "CLOSED"].includes(assignment.status)) return false;
  if (assignment.publishAt && new Date(assignment.publishAt) > now) return false;
  return true;
};

const computeDisplayState = (assignment, submission, { viewerRole = "STUDENT", now = clock.getNow() } = {}) => {
  const dueAt = assignment?.dueAt ? new Date(assignment.dueAt) : null;
  const isTeacherOrAdmin = viewerRole === "TEACHER" || viewerRole === "ADMIN";
  const hasSubmitted = Boolean(submission && submission.activeVersionNumber > 0);

  if (!hasSubmitted) {
    const isOverdue = Boolean(dueAt && now > dueAt);
    return {
      code: isOverdue ? "OVERDUE" : "NOT_SUBMITTED",
      label: isOverdue ? "Quá hạn chưa nộp" : "Chưa nộp",
      isLate: false,
      lateMinutes: 0,
      isOverdue,
      hasDraft: Boolean(submission && submission.workStatus === "DRAFT" && submission.draft),
    };
  }

  const isLate = Boolean(submission.isLateLatest);
  const lateMinutes = Number(submission.lateMinutesLatest || 0);

  if (submission.workStatus === "PUBLISHED") {
    return {
      code: "PUBLISHED",
      label: "Đã trả bài",
      isLate,
      lateMinutes,
      isOverdue: false,
      hasDraft: false,
    };
  }

  if (submission.workStatus === "RETURNED_FOR_REVISION") {
    const resubmitOverdue = Boolean(submission.resubmitDueAt && now > new Date(submission.resubmitDueAt));
    return {
      code: "RETURNED_FOR_REVISION",
      label: "Yêu cầu làm lại",
      isLate,
      lateMinutes,
      isOverdue: resubmitOverdue,
      hasDraft: Boolean(submission.draft),
    };
  }

  if (submission.workStatus === "GRADED") {
    if (isTeacherOrAdmin) {
      return {
        code: "GRADED_DRAFT",
        label: "Đã chấm, chưa công bố",
        isLate,
        lateMinutes,
        isOverdue: false,
        hasDraft: false,
      };
    }
    return {
      code: "SUBMITTED_PENDING_GRADE",
      label: "Chờ chấm",
      isLate,
      lateMinutes,
      isOverdue: false,
      hasDraft: false,
    };
  }

  return {
    code: "SUBMITTED_PENDING_GRADE",
    label: isLate ? "Nộp muộn · Chờ chấm" : "Chờ chấm",
    isLate,
    lateMinutes,
    isOverdue: false,
    hasDraft: false,
  };
};

const presentAttachment = (attachment, downloadBase, studentId) => ({
  id: String(attachment._id),
  fileName: attachment.fileName,
  mimeType: attachment.mimeType,
  size: attachment.size ?? null,
  downloadPath: `${downloadBase}/${attachment._id}/download${studentId ? `?studentId=${encodeURIComponent(studentId)}` : ""}`,
});

const presentAssignment = (assignment, { studentId, unitMap, sessionMap } = {}) => {
  const id = String(assignment._id);
  const unit = assignment.curriculumUnitId && unitMap ? unitMap.get(String(assignment.curriculumUnitId)) : null;
  const lesson = assignment.sessionId && sessionMap ? sessionMap.get(String(assignment.sessionId)) : null;
  return {
    id,
    classId: String(assignment.classId),
    courseId: String(assignment.courseId),
    teacherId: String(assignment.teacherId),
    curriculumUnitId: assignment.curriculumUnitId ? String(assignment.curriculumUnitId) : null,
    curriculumUnitTitle: unit?.title || null,
    curriculumChapter: unit?.chapter || null,
    sessionId: assignment.sessionId ? String(assignment.sessionId) : null,
    originalSessionId: assignment.originalSessionId ? String(assignment.originalSessionId) : null,
    sessionTitle: lesson?.title || null,
    sessionNumber: lesson?.sessionNumber ?? null,
    objectiveIds: (assignment.objectiveIds || []).map(String),
    targetSkills: (assignment.targetSkills || []).map((s) => ({
      skillId: String(s.skillId),
      name: s.name,
    })),
    title: assignment.title,
    description: assignment.description,
    instructions: assignment.instructions || "",
    attachments: (assignment.attachments || []).map((att) =>
      presentAttachment(att, `/assignments/${id}/attachments`, studentId)
    ),
    maxScore: assignment.maxScore,
    publishAt: assignment.publishAt || null,
    dueAt: assignment.dueAt,
    allowLateSubmission: Boolean(assignment.allowLateSubmission),
    lateUntil: assignment.lateUntil || null,
    allowResubmission: Boolean(assignment.allowResubmission),
    maxAttempts: assignment.maxAttempts,
    status: assignment.status,
    publishedAt: assignment.publishedAt || null,
    closedAt: assignment.closedAt || null,
    archivedAt: assignment.archivedAt || null,
    contentRevision: assignment.contentRevision || 1,
    lockedForEdit: Boolean(assignment.lockedForEditAt),
    isDemo: Boolean(assignment.isDemo),
    createdAt: assignment.createdAt,
    updatedAt: assignment.updatedAt,
  };
};

const presentSubmission = (submission, assignment, { viewerRole = "STUDENT", studentId, now = clock.getNow() } = {}) => {
  const displayState = computeDisplayState(assignment, submission, { viewerRole, now });
  if (!submission) {
    return {
      submission: null,
      displayState,
    };
  }
  const isTeacherOrAdmin = viewerRole === "TEACHER" || viewerRole === "ADMIN";
  const canSeeGrade = isTeacherOrAdmin || submission.workStatus === "PUBLISHED";
  const subId = String(submission._id);

  const versions = (submission.versions || []).map((v) => ({
    versionNumber: v.versionNumber,
    submittedAt: v.submittedAt,
    isLate: Boolean(v.isLate),
    lateMinutes: Number(v.lateMinutes || 0),
    textContent: v.textContent || "",
    studentNote: v.studentNote || "",
    attachments: (v.attachments || []).map((att) =>
      presentAttachment(att, `/submissions/${subId}/attachments`, studentId)
    ),
    gradeSnapshot:
      v.gradeSnapshot && (isTeacherOrAdmin || v.gradeSnapshot.publishedAt)
        ? {
            score: v.gradeSnapshot.score,
            maxScoreSnapshot: v.gradeSnapshot.maxScoreSnapshot,
            normalizedScore10: v.gradeSnapshot.normalizedScore10,
            teacherFeedback: v.gradeSnapshot.teacherFeedback || "",
            gradedAt: v.gradeSnapshot.gradedAt || null,
            publishedAt: v.gradeSnapshot.publishedAt || null,
          }
        : null,
  }));

  return {
    submission: {
      id: subId,
      assignmentId: String(submission.assignmentId),
      classId: String(submission.classId),
      studentId: String(submission.studentId),
      enrollmentId: String(submission.enrollmentId),
      workStatus: isTeacherOrAdmin
        ? submission.workStatus
        : submission.workStatus === "GRADED"
          ? "SUBMITTED"
          : submission.workStatus,
      activeVersionNumber: submission.activeVersionNumber,
      submissionCount: versions.length,
      versions,
      draft:
        viewerRole === "STUDENT" && submission.draft
          ? {
              textContent: submission.draft.textContent || "",
              studentNote: submission.draft.studentNote || "",
              attachments: (submission.draft.attachments || []).map((att) =>
                presentAttachment(att, `/submissions/${subId}/attachments`, studentId)
              ),
              updatedAt: submission.draft.updatedAt || null,
            }
          : null,
      isLateLatest: Boolean(submission.isLateLatest),
      lateMinutesLatest: Number(submission.lateMinutesLatest || 0),
      latestSubmittedAt: submission.latestSubmittedAt || null,
      maxScoreSnapshot: submission.maxScoreSnapshot,
      score: canSeeGrade ? submission.score : null,
      normalizedScore10: canSeeGrade ? submission.normalizedScore10 : null,
      gradedVersionNumber: canSeeGrade ? submission.gradedVersionNumber : null,
      teacherFeedback: canSeeGrade ? submission.teacherFeedback || "" : "",
      returnReason: submission.returnReason || "",
      resubmitDueAt: submission.resubmitDueAt || null,
      gradedAt: canSeeGrade ? submission.gradedAt || null : null,
      publishedAt: submission.workStatus === "PUBLISHED" ? submission.publishedAt || null : null,
      version: submission.version || 0,
    },
    displayState,
  };
};

const canNotifyParentLearning = async () => {
  const { permissions } = await roleAccess("PARENT");
  return permissions.includes("parent.children") && permissions.includes("parent.learning");
};

const notifyStudentAndParents = async ({
  studentId,
  title,
  content,
  parentTitle,
  parentContent,
  type,
  eventId,
  targetId,
  classId,
}) => {
  await notify(studentId, title, content, type, {
    targetId,
    classId,
    dedupeKey: `${type}:STUDENT:${studentId}:${eventId}`,
  });
  if (await canNotifyParentLearning()) {
    await notifyLinkedParents(studentId, parentTitle || title, parentContent || content, type, eventId, {
      targetId: studentId,
      classId,
    });
  }
};

const notifyClassAssignmentPublished = async (cls, assignment) => {
  if (cls.isDemo || assignment.isDemo) return;
  const enrollments = await Enrollment.find({
    classId: cls._id,
    enrollmentStatus: "CONFIRMED",
  })
    .select("studentId")
    .lean();

  const dueLabel = new Date(assignment.dueAt).toLocaleString("vi-VN", { timeZone: "Asia/Ho_Chi_Minh" });
  for (const enr of enrollments) {
    await notifyStudentAndParents({
      studentId: enr.studentId,
      title: `Bài tập mới: ${assignment.title}`,
      content: `Giáo viên vừa giao bài tập mới trong lớp ${cls.className}. Hạn nộp: ${dueLabel}.`,
      parentTitle: `Con có bài tập mới ở lớp ${cls.className}`,
      parentContent: `Bài tập "${assignment.title}" đã được công bố. Hạn nộp: ${dueLabel}.`,
      type: "ASSIGNMENT_PUBLISHED",
      eventId: String(assignment._id),
      targetId: assignment._id,
      classId: cls._id,
    });
  }
};

// ============================================================================
// TEACHER / ADMIN: ASSIGNMENT MANAGEMENT
// ============================================================================

const createAssignment = async (teacherId, classId, body = {}) => {
  const cls = await loadOwnedClassForTeacher(teacherId, classId);
  if (!EDITABLE_CLASS_STATUSES.includes(cls.status)) {
    throw new AppError("Không thể tạo bài tập cho lớp đã kết thúc, đã hủy hoặc bị từ chối.", "CLASS_NOT_EDITABLE", 409);
  }
  if (isBlank(body.title)) throw validationError("Tiêu đề bài tập là bắt buộc.");
  if (isBlank(body.description)) throw validationError("Nội dung yêu cầu bài tập là bắt buộc.");

  const now = clock.getNow();
  const dueAt = parseDate(body.dueAt, "Hạn nộp", { required: true });
  const publishAt = parseDate(body.publishAt, "Thời điểm công bố");
  if (publishAt && dueAt <= publishAt) {
    throw validationError("Hạn nộp phải sau thời điểm công bố.");
  }

  const allowLateSubmission = Boolean(body.allowLateSubmission);
  const lateUntil = allowLateSubmission ? parseDate(body.lateUntil, "Hạn nộp muộn") : null;
  if (lateUntil && lateUntil <= dueAt) {
    throw validationError("Hạn nộp muộn phải sau hạn nộp chính.");
  }

  const maxScore = body.maxScore !== undefined ? Number(body.maxScore) : 10;
  if (!Number.isFinite(maxScore) || maxScore < 1 || maxScore > 1000) {
    throw validationError("Điểm tối đa phải nằm trong khoảng từ 1 đến 1000.");
  }

  const maxAttempts =
    body.maxAttempts !== undefined && body.maxAttempts !== null && body.maxAttempts !== ""
      ? Number(body.maxAttempts)
      : null;
  if (maxAttempts !== null && (!Number.isInteger(maxAttempts) || maxAttempts < 1)) {
    throw validationError("Số lần nộp tối đa phải là số nguyên dương hoặc để trống (không giới hạn).");
  }

  if (body.sessionId === undefined || body.sessionId === null || String(body.sessionId).trim() === "") {
    throw validationError("Vui lòng chọn buổi học (sessionId) khi tạo bài tập. Không hỗ trợ tạo bài tập toàn khóa.");
  }

  const links = await validateAcademicLinks(cls, body);
  const attachments = (await sanitizeAttachments(teacherId, "ASSIGNMENT_ATTACHMENT", body.attachments)) || [];

  const publishNow = Boolean(body.publishNow);
  if (publishNow && !["OPEN", "IN_PROGRESS"].includes(cls.status) && !cls.isDemo) {
    throw new AppError("Chỉ có thể công bố bài tập khi lớp đang mở tuyển sinh hoặc đang diễn ra.", "INVALID_CLASS_STATUS", 409);
  }
  if (publishNow && dueAt <= now) {
    throw validationError("Hạn nộp phải ở tương lai khi công bố bài tập.");
  }

  const created = await Assignment.create({
    classId: cls._id,
    courseId: cls.courseId,
    teacherId,
    curriculumUnitId: links.curriculumUnitId ?? null,
    sessionId: links.sessionId ?? null,
    originalSessionId: links.sessionId ?? null,
    objectiveIds: links.objectiveIds ?? [],
    targetSkills: links.targetSkills ?? [],
    title: String(body.title).trim(),
    description: String(body.description).trim(),
    instructions: body.instructions ? String(body.instructions).trim() : "",
    attachments,
    maxScore,
    publishAt: publishNow ? publishAt || now : publishAt,
    dueAt,
    allowLateSubmission,
    lateUntil,
    allowResubmission: body.allowResubmission !== undefined ? Boolean(body.allowResubmission) : true,
    maxAttempts,
    status: publishNow ? "PUBLISHED" : "DRAFT",
    publishedAt: publishNow ? now : null,
    isDemo: Boolean(cls.isDemo),
  });

  if (publishNow) {
    await notifyClassAssignmentPublished(cls, created);
  }

  return presentAssignment(created);
};

const updateAssignment = async (teacherId, assignmentId, body = {}) => {
  await getVerifiedTeacher(teacherId);
  const assignment = await loadAssignmentOrThrow(assignmentId);
  if (String(assignment.teacherId) !== String(teacherId)) {
    throw FORBIDDEN("Bạn chỉ được chỉnh sửa bài tập của mình.");
  }
  if (assignment.status === "ARCHIVED") {
    throw new AppError("Không thể chỉnh sửa bài tập đã lưu trữ.", "INVALID_ASSIGNMENT_STATUS", 409);
  }

  const cls = await loadLearningClass(assignment.classId);
  const hasSubmissions = Boolean(
    assignment.lockedForEditAt ||
      (await AssignmentSubmission.exists({ assignmentId: assignment._id, activeVersionNumber: { $gt: 0 } }))
  );

  if (body.maxScore !== undefined && Number(body.maxScore) !== Number(assignment.maxScore)) {
    if (hasSubmissions) {
      throw new AppError("Không thể thay đổi điểm tối đa khi bài tập đã có bài nộp.", "ASSIGNMENT_SCORE_LOCKED", 409);
    }
    const maxScore = Number(body.maxScore);
    if (!Number.isFinite(maxScore) || maxScore < 1 || maxScore > 1000) {
      throw validationError("Điểm tối đa phải nằm trong khoảng từ 1 đến 1000.");
    }
    assignment.maxScore = maxScore;
  }

  const contentFieldsTouched =
    body.title !== undefined ||
    body.description !== undefined ||
    body.instructions !== undefined ||
    body.attachments !== undefined ||
    body.objectiveIds !== undefined ||
    body.skillIds !== undefined;

  if (hasSubmissions && contentFieldsTouched) {
    throw new AppError(
      "Bài tập đã có học sinh nộp bài nên không thể thay đổi đề bài, tệp đề hoặc mục tiêu đánh giá.",
      "ASSIGNMENT_CONTENT_LOCKED",
      409
    );
  }

  if (body.title !== undefined) {
    if (isBlank(body.title)) throw validationError("Tiêu đề bài tập không được để trống.");
    assignment.title = String(body.title).trim();
  }
  if (body.description !== undefined) {
    if (isBlank(body.description)) throw validationError("Nội dung yêu cầu không được để trống.");
    assignment.description = String(body.description).trim();
  }
  if (body.instructions !== undefined) {
    assignment.instructions = String(body.instructions || "").trim();
  }
  if (body.attachments !== undefined) {
    assignment.attachments = await sanitizeAttachments(teacherId, "ASSIGNMENT_ATTACHMENT", body.attachments);
  }

  const links = await validateAcademicLinks(cls, body);
  if (links.sessionId !== undefined) {
    if (links.sessionId === null && assignment.sessionId) {
      throw validationError("Không thể gỡ buổi học của bài tập để chuyển thành bài tập toàn khóa.");
    }
    assignment.sessionId = links.sessionId;
    if (!assignment.originalSessionId && links.sessionId) assignment.originalSessionId = links.sessionId;
  }
  if (links.curriculumUnitId !== undefined) assignment.curriculumUnitId = links.curriculumUnitId;
  if (links.objectiveIds !== undefined) assignment.objectiveIds = links.objectiveIds;
  if (links.targetSkills !== undefined) assignment.targetSkills = links.targetSkills;

  const nextPublishAt = body.publishAt !== undefined ? parseDate(body.publishAt, "Thời điểm công bố") : assignment.publishAt;
  const nextDueAt = body.dueAt !== undefined ? parseDate(body.dueAt, "Hạn nộp", { required: true }) : assignment.dueAt;
  if (nextPublishAt && nextDueAt <= nextPublishAt) {
    throw validationError("Hạn nộp phải sau thời điểm công bố.");
  }
  assignment.publishAt = nextPublishAt;
  assignment.dueAt = nextDueAt;

  if (body.allowLateSubmission !== undefined) {
    assignment.allowLateSubmission = Boolean(body.allowLateSubmission);
    if (!assignment.allowLateSubmission) assignment.lateUntil = null;
  }
  if (body.lateUntil !== undefined) {
    const lateUntil = assignment.allowLateSubmission ? parseDate(body.lateUntil, "Hạn nộp muộn") : null;
    if (lateUntil && lateUntil <= assignment.dueAt) {
      throw validationError("Hạn nộp muộn phải sau hạn nộp chính.");
    }
    assignment.lateUntil = lateUntil;
  }
  if (body.allowResubmission !== undefined) {
    assignment.allowResubmission = Boolean(body.allowResubmission);
  }
  if (body.maxAttempts !== undefined) {
    if (body.maxAttempts === null || body.maxAttempts === "") {
      assignment.maxAttempts = null;
    } else {
      const maxAttempts = Number(body.maxAttempts);
      if (!Number.isInteger(maxAttempts) || maxAttempts < 1) {
        throw validationError("Số lần nộp tối đa phải là số nguyên dương hoặc để trống (không giới hạn).");
      }
      assignment.maxAttempts = maxAttempts;
    }
  }

  assignment.contentRevision = (assignment.contentRevision || 1) + 1;
  await assignment.save();
  return presentAssignment(assignment);
};

const deleteAssignment = async (teacherId, assignmentId) => {
  await getVerifiedTeacher(teacherId);
  const assignment = await loadAssignmentOrThrow(assignmentId);
  if (String(assignment.teacherId) !== String(teacherId)) {
    throw FORBIDDEN("Bạn chỉ được xóa bài tập của mình.");
  }
  const hasSubmissions = Boolean(
    assignment.lockedForEditAt ||
      (await AssignmentSubmission.exists({ assignmentId: assignment._id, activeVersionNumber: { $gt: 0 } }))
  );
  if (hasSubmissions) {
    throw new AppError("Không thể xóa bài tập đã có bài nộp. Hãy chuyển sang lưu trữ.", "ASSIGNMENT_HAS_SUBMISSIONS", 409);
  }
  assignment.isDeleted = true;
  assignment.deletedAt = clock.getNow();
  assignment.deletedBy = teacherId;
  assignment.deleteReason = "TEACHER_DELETED_DRAFT";
  await assignment.save();
  return { deleted: true, id: String(assignment._id) };
};

const transitionAssignmentStatus = async (teacherId, assignmentId, action) => {
  await getVerifiedTeacher(teacherId);
  const assignment = await loadAssignmentOrThrow(assignmentId);
  if (String(assignment.teacherId) !== String(teacherId)) {
    throw FORBIDDEN("Bạn chỉ được thao tác trên bài tập của mình.");
  }
  const cls = await loadLearningClass(assignment.classId);
  const now = clock.getNow();

  if (action === "PUBLISH") {
    if (!["DRAFT", "CLOSED"].includes(assignment.status)) {
      throw new AppError("Trạng thái hiện tại không cho phép công bố bài tập.", "INVALID_ASSIGNMENT_STATUS", 409);
    }
    if (!["OPEN", "IN_PROGRESS"].includes(cls.status) && !cls.isDemo) {
      throw new AppError("Chỉ có thể công bố bài tập khi lớp đang hoạt động.", "INVALID_CLASS_STATUS", 409);
    }
    const updated = await Assignment.findOneAndUpdate(
      { _id: assignment._id, status: assignment.status, ...NOT_DELETED },
      {
        $set: {
          status: "PUBLISHED",
          publishedAt: assignment.publishedAt || now,
          publishAt: assignment.publishAt || now,
          closedAt: null,
        },
      },
      { returnDocument: "after" }
    );
    if (!updated) throw new AppError("Trạng thái bài tập vừa thay đổi, vui lòng thử lại.", "INVALID_ASSIGNMENT_STATUS", 409);
    await notifyClassAssignmentPublished(cls, updated);
    return presentAssignment(updated);
  }

  if (action === "CLOSE") {
    if (assignment.status !== "PUBLISHED") {
      throw new AppError("Chỉ có thể đóng nhận bài đối với bài tập đang công bố.", "INVALID_ASSIGNMENT_STATUS", 409);
    }
    const updated = await Assignment.findOneAndUpdate(
      { _id: assignment._id, status: "PUBLISHED", ...NOT_DELETED },
      { $set: { status: "CLOSED", closedAt: now } },
      { returnDocument: "after" }
    );
    if (!updated) throw new AppError("Trạng thái bài tập vừa thay đổi.", "INVALID_ASSIGNMENT_STATUS", 409);
    return presentAssignment(updated);
  }

  if (action === "ARCHIVE") {
    if (assignment.status === "ARCHIVED") return presentAssignment(assignment);
    const updated = await Assignment.findOneAndUpdate(
      { _id: assignment._id, status: assignment.status, ...NOT_DELETED },
      { $set: { status: "ARCHIVED", archivedAt: now } },
      { returnDocument: "after" }
    );
    if (!updated) throw new AppError("Trạng thái bài tập vừa thay đổi.", "INVALID_ASSIGNMENT_STATUS", 409);
    return presentAssignment(updated);
  }

  throw validationError("Hành động không hợp lệ. Chỉ chấp nhận PUBLISH, CLOSE hoặc ARCHIVE.");
};

const loadUnitAndSessionMaps = async (cls, assignments) => {
  const unitIds = [...new Set(assignments.map((a) => a.curriculumUnitId).filter(Boolean).map(String))];
  const sessionIds = [...new Set(assignments.map((a) => a.sessionId).filter(Boolean).map(String))];
  const [units, sessions] = await Promise.all([
    unitIds.length
      ? CurriculumUnit.find({ _id: { $in: unitIds }, ...NOT_DELETED }).select("title chapter").lean()
      : [],
    sessionIds.length ? Session.find({ _id: { $in: sessionIds } }).select("title sessionNumber").lean() : [],
  ]);
  return {
    unitMap: new Map(units.map((u) => [String(u._id), u])),
    sessionMap: new Map(sessions.map((s) => [String(s._id), s])),
  };
};

const listClassAssignmentsForStaff = async (user, classId, query = {}, paging = { page: 1, pageSize: 20, skip: 0 }) => {
  const cls = await loadLearningClass(classId);
  if (user.role !== "ADMIN" && !isClassTeacher(user, cls)) {
    throw FORBIDDEN("Bạn không có quyền xem danh sách bài tập của lớp này.");
  }

  const filter = { classId: cls._id, ...NOT_DELETED };
  if (query.status && Assignment.ASSIGNMENT_STATUSES.includes(query.status)) {
    filter.status = query.status;
  }
  if (query.sessionId && !cls.isDemo) {
    assertId(query.sessionId, "Buổi học không hợp lệ.", "VALIDATION_ERROR");
    filter.sessionId = query.sessionId;
  }

  const [items, total, enrolledCount] = await Promise.all([
    Assignment.find(filter).sort({ dueAt: 1, createdAt: -1 }).skip(paging.skip).limit(paging.pageSize).lean(),
    Assignment.countDocuments(filter),
    Enrollment.countDocuments({ classId: cls._id, enrollmentStatus: { $in: ACTIVE_ENROLLMENT } }),
  ]);

  const assignmentIds = items.map((a) => a._id);
  const submissions = assignmentIds.length
    ? await AssignmentSubmission.find({ assignmentId: { $in: assignmentIds }, activeVersionNumber: { $gt: 0 } })
        .select("assignmentId workStatus isLateLatest")
        .lean()
    : [];

  const statsByAssignment = new Map();
  for (const sub of submissions) {
    const key = String(sub.assignmentId);
    const stat = statsByAssignment.get(key) || {
      submittedCount: 0,
      lateCount: 0,
      pendingGradeCount: 0,
      gradedDraftCount: 0,
      publishedCount: 0,
      returnedForRevisionCount: 0,
    };
    stat.submittedCount += 1;
    if (sub.isLateLatest) stat.lateCount += 1;
    if (sub.workStatus === "SUBMITTED" || sub.workStatus === "RESUBMITTED") stat.pendingGradeCount += 1;
    else if (sub.workStatus === "GRADED") stat.gradedDraftCount += 1;
    else if (sub.workStatus === "PUBLISHED") stat.publishedCount += 1;
    else if (sub.workStatus === "RETURNED_FOR_REVISION") stat.returnedForRevisionCount += 1;
    statsByAssignment.set(key, stat);
  }

  const maps = await loadUnitAndSessionMaps(cls, items);
  const rows = items.map((a) => {
    const stat = statsByAssignment.get(String(a._id)) || {
      submittedCount: 0,
      lateCount: 0,
      pendingGradeCount: 0,
      gradedDraftCount: 0,
      publishedCount: 0,
      returnedForRevisionCount: 0,
    };
    const totalStudents = Math.max(enrolledCount, stat.submittedCount);
    return {
      ...presentAssignment(a, maps),
      stats: {
        ...stat,
        totalStudents,
        missingCount: Math.max(0, totalStudents - stat.submittedCount),
      },
    };
  });

  const summary = {
    totalAssignments: total,
    publishedAssignments: rows.filter((r) => r.status === "PUBLISHED").length,
    draftAssignments: rows.filter((r) => r.status === "DRAFT").length,
    enrolledStudents: enrolledCount,
  };

  return { ...paged(rows, total, paging), summary };
};

const getAssignmentDetailForStaff = async (user, assignmentId) => {
  const assignment = await loadAssignmentOrThrow(assignmentId);
  const cls = await loadLearningClass(assignment.classId);
  if (user.role !== "ADMIN" && !isClassTeacher(user, cls)) {
    throw FORBIDDEN("Bạn không có quyền xem bài tập này.");
  }
  const maps = await loadUnitAndSessionMaps(cls, [assignment]);
  return presentAssignment(assignment, maps);
};

const getAssignmentSubmissionsRoster = async (user, assignmentId, query = {}) => {
  const assignment = await loadAssignmentOrThrow(assignmentId);
  const cls = await loadLearningClass(assignment.classId);
  if (user.role !== "ADMIN" && !isClassTeacher(user, cls)) {
    throw FORBIDDEN("Bạn không có quyền xem bài nộp của lớp này.");
  }

  const now = clock.getNow();
  const [enrollments, submissions] = await Promise.all([
    Enrollment.find({ classId: cls._id, enrollmentStatus: { $in: ACTIVE_ENROLLMENT } })
      .select("studentId enrollmentStatus enrolledAt")
      .lean(),
    AssignmentSubmission.find({ assignmentId: assignment._id }).lean(),
  ]);

  const submissionByStudent = new Map(submissions.map((s) => [String(s.studentId), s]));
  const enrollmentByStudent = new Map(enrollments.map((e) => [String(e.studentId), e]));

  // Include both currently active/completed enrollments AND any historical student who submitted
  const allStudentIds = [...new Set([...enrollmentByStudent.keys(), ...submissionByStudent.keys()])];
  const users = allStudentIds.length
    ? await User.find({ _id: { $in: allStudentIds } })
        .select("email studentProfile.fullName studentProfile.avatarUrl")
        .lean()
    : [];
  const userById = new Map(users.map((u) => [String(u._id), u]));

  let roster = allStudentIds.map((sid) => {
    const u = userById.get(sid);
    const enr = enrollmentByStudent.get(sid);
    const sub = submissionByStudent.get(sid) || null;
    const { submission, displayState } = presentSubmission(sub, assignment, { viewerRole: user.role, now });
    return {
      student: {
        id: sid,
        fullName: u?.studentProfile?.fullName || u?.email || "Học viên",
        email: u?.email || null,
        avatarUrl: u?.studentProfile?.avatarUrl || null,
      },
      enrollmentStatus: enr?.enrollmentStatus || "HISTORICAL",
      submission,
      displayState,
    };
  });

  roster.sort((a, b) => a.student.fullName.localeCompare(b.student.fullName, "vi"));

  const stats = {
    totalStudents: roster.length,
    submittedCount: roster.filter((r) => r.submission && r.submission.activeVersionNumber > 0).length,
    notSubmittedCount: roster.filter((r) => !r.submission || r.submission.activeVersionNumber === 0).length,
    lateCount: roster.filter((r) => r.displayState.isLate).length,
    pendingGradeCount: roster.filter((r) => r.displayState.code === "SUBMITTED_PENDING_GRADE").length,
    gradedDraftCount: roster.filter((r) => r.displayState.code === "GRADED_DRAFT").length,
    publishedCount: roster.filter((r) => r.displayState.code === "PUBLISHED").length,
    returnedForRevisionCount: roster.filter((r) => r.displayState.code === "RETURNED_FOR_REVISION").length,
  };

  const filter = query.filter || "ALL";
  if (filter === "SUBMITTED") {
    roster = roster.filter((r) => r.submission && r.submission.activeVersionNumber > 0);
  } else if (filter === "NOT_SUBMITTED") {
    roster = roster.filter((r) => !r.submission || r.submission.activeVersionNumber === 0);
  } else if (filter === "LATE") {
    roster = roster.filter((r) => r.displayState.isLate);
  } else if (filter === "PENDING_GRADE") {
    roster = roster.filter((r) => r.displayState.code === "SUBMITTED_PENDING_GRADE" || r.displayState.code === "GRADED_DRAFT");
  } else if (filter === "PUBLISHED") {
    roster = roster.filter((r) => r.displayState.code === "PUBLISHED");
  } else if (filter === "RETURNED_FOR_REVISION") {
    roster = roster.filter((r) => r.displayState.code === "RETURNED_FOR_REVISION");
  }

  const maps = await loadUnitAndSessionMaps(cls, [assignment]);
  return {
    assignment: presentAssignment(assignment, maps),
    stats,
    roster,
  };
};

// ============================================================================
// TEACHER: GRADING, RETURN FOR REVISION, BULK PUBLISH & GRADE HISTORY
// ============================================================================

const gradeSubmission = async (teacherId, submissionId, body = {}) => {
  await getVerifiedTeacher(teacherId);
  assertId(submissionId, "Không tìm thấy bài nộp.", "NOT_FOUND");
  const action = body.action;
  if (!["SAVE_DRAFT", "PUBLISH", "RETURN_FOR_REVISION"].includes(action)) {
    throw validationError("Hành động chấm bài phải là SAVE_DRAFT, PUBLISH hoặc RETURN_FOR_REVISION.");
  }

  const now = clock.getNow();
  let updatedDoc;
  let assignmentDoc;
  let clsDoc;
  let notifyKind = null;
  let gradeVersionEvent = 0;
  const { assertGradeEditAllowed, flagFinalSummaryNeedsUpdate } = require("./gradebookService");

  const dbSession = await mongoose.startSession();
  try {
    await dbSession.withTransaction(async () => {
      const submission = await AssignmentSubmission.findById(submissionId).session(dbSession);
      if (!submission) throw submissionNotFound();
      if (submission.activeVersionNumber < 1) {
        throw new AppError("Học sinh chưa nộp bài nên chưa thể chấm điểm.", "SUBMISSION_NOT_SUBMITTED", 409);
      }

      assignmentDoc = await loadAssignmentOrThrow(submission.assignmentId, dbSession);
      clsDoc = await Class.findOne({ _id: assignmentDoc.classId, ...NOT_DELETED }).session(dbSession).lean();
      if (!clsDoc || String(clsDoc.teacherId) !== String(teacherId)) {
        throw FORBIDDEN("Bạn chỉ được chấm bài trong lớp do mình phụ trách.");
      }
      await assertGradeEditAllowed(clsDoc._id, dbSession, submission.studentId);

      if (body.version !== undefined && Number(body.version) !== Number(submission.version || 0)) {
        throw new AppError("Bài nộp đã được cập nhật từ một thao tác khác. Vui lòng tải lại.", "GRADE_VERSION_CONFLICT", 409);
      }

      const activeIdx = submission.versions.findIndex((v) => v.versionNumber === submission.activeVersionNumber);
      const feedback = body.teacherFeedback !== undefined ? String(body.teacherFeedback || "").trim() : submission.teacherFeedback || "";

      if (action === "RETURN_FOR_REVISION") {
        if (isBlank(body.returnReason)) {
          throw validationError("Vui lòng nhập lý do yêu cầu học sinh làm lại.");
        }
        const resubmitDueAt = parseDate(body.resubmitDueAt, "Hạn nộp lại");
        if (resubmitDueAt && resubmitDueAt <= now) {
          throw validationError("Hạn nộp lại phải lớn hơn thời điểm hiện tại.");
        }
        // Preserve any prior grade snapshot on the active version before returning for revision
        if (activeIdx >= 0 && submission.score !== null && submission.score !== undefined) {
          submission.versions[activeIdx].gradeSnapshot = {
            score: submission.score,
            maxScoreSnapshot: submission.maxScoreSnapshot,
            normalizedScore10: submission.normalizedScore10,
            teacherFeedback: submission.teacherFeedback || "",
            gradedBy: submission.gradedBy,
            gradedAt: submission.gradedAt,
            publishedBy: submission.publishedBy,
            publishedAt: submission.publishedAt,
          };
        }
        submission.workStatus = "RETURNED_FOR_REVISION";
        submission.returnReason = String(body.returnReason).trim();
        submission.resubmitDueAt = resubmitDueAt;
        submission.teacherFeedback = feedback;
        submission.score = null;
        submission.normalizedScore10 = null;
        submission.gradedVersionNumber = null;
        submission.publishedBy = null;
        submission.publishedAt = null;
        submission.version = (submission.version || 0) + 1;
        await submission.save({ session: dbSession });
        await flagFinalSummaryNeedsUpdate(clsDoc._id, submission.studentId, submission.returnReason, dbSession);
        updatedDoc = submission.toObject();
        notifyKind = "RETURNED";
        gradeVersionEvent = updatedDoc.version;
        return;
      }

      // SAVE_DRAFT or PUBLISH
      const rawScore = body.score !== undefined ? body.score : submission.score;
      if (rawScore === undefined || rawScore === null || rawScore === "") {
        throw validationError("Vui lòng nhập điểm số.");
      }
      const numericScore = Number(rawScore);
      if (!Number.isFinite(numericScore) || numericScore < 0 || numericScore > submission.maxScoreSnapshot) {
        throw new AppError(
          `Điểm phải nằm trong khoảng từ 0 đến ${submission.maxScoreSnapshot}.`,
          "SCORE_OUT_OF_RANGE",
          400
        );
      }

      const wasPublished = submission.workStatus === "PUBLISHED";
      const prevScore = submission.score;
      const prevFeedback = submission.teacherFeedback || "";
      const prevNormalized = submission.normalizedScore10;

      if (action === "PUBLISH" && wasPublished) {
        if (isBlank(body.reason)) {
          throw validationError("Vui lòng nhập lý do khi chỉnh sửa điểm đã công bố.");
        }
      }

      const normalized10 = normalizeScore10(numericScore, submission.maxScoreSnapshot);
      submission.score = round2(numericScore);
      submission.normalizedScore10 = normalized10;
      submission.teacherFeedback = feedback;
      submission.gradedBy = teacherId;
      submission.gradedAt = now;
      submission.gradedVersionNumber = submission.activeVersionNumber;
      submission.returnReason = "";

      if (action === "SAVE_DRAFT") {
        if (wasPublished) {
          throw new AppError(
            "Bài đã công bố điểm không thể chuyển ngược về nháp. Hãy chọn cập nhật và công bố kèm lý do.",
            "INVALID_GRADE_TRANSITION",
            409
          );
        }
        submission.workStatus = "GRADED";
      } else {
        submission.workStatus = "PUBLISHED";
        submission.publishedBy = teacherId;
        submission.publishedAt = submission.publishedAt || now;
        if (activeIdx >= 0) {
          submission.versions[activeIdx].gradeSnapshot = {
            score: submission.score,
            maxScoreSnapshot: submission.maxScoreSnapshot,
            normalizedScore10: submission.normalizedScore10,
            teacherFeedback: submission.teacherFeedback,
            gradedBy: teacherId,
            gradedAt: now,
            publishedBy: teacherId,
            publishedAt: now,
          };
        }
        await GradeHistory.create(
          [
            {
              classId: submission.classId,
              studentId: submission.studentId,
              entityType: "ASSIGNMENT_SUBMISSION",
              entityId: submission._id,
              action: wasPublished ? "SCORE_UPDATED" : "INITIAL_PUBLISH",
              actorId: teacherId,
              actorRole: "TEACHER",
              previousValue: {
                score: prevScore,
                normalizedScore10: prevNormalized,
                teacherFeedback: prevFeedback,
                workStatus: wasPublished ? "PUBLISHED" : submission.workStatus,
              },
              newValue: {
                score: submission.score,
                maxScoreSnapshot: submission.maxScoreSnapshot,
                normalizedScore10: submission.normalizedScore10,
                teacherFeedback: submission.teacherFeedback,
                gradedVersionNumber: submission.gradedVersionNumber,
              },
              reason: wasPublished ? String(body.reason).trim() : String(body.reason || "Công bố điểm bài tập").trim(),
            },
          ],
          { session: dbSession }
        );
        notifyKind = wasPublished ? "UPDATED" : "PUBLISHED";
      }

      submission.version = (submission.version || 0) + 1;
      await submission.save({ session: dbSession });
      if (action === "PUBLISH" && (!wasPublished || prevScore !== submission.score)) {
        const reason = String(body.reason || "Công bố điểm bài tập").trim().slice(0, 500);
        await flagFinalSummaryNeedsUpdate(clsDoc._id, submission.studentId, reason, dbSession);
      }
      updatedDoc = submission.toObject();
      gradeVersionEvent = updatedDoc.version;
    });
  } finally {
    await dbSession.endSession();
  }

  if (notifyKind && !clsDoc.isDemo) {
    if (notifyKind === "RETURNED") {
      await notifyStudentAndParents({
        studentId: updatedDoc.studentId,
        title: `Yêu cầu làm lại bài tập: ${assignmentDoc.title}`,
        content: `Giáo viên yêu cầu làm lại bài tập "${assignmentDoc.title}". Lý do: ${updatedDoc.returnReason}`,
        parentTitle: `Giáo viên yêu cầu con làm lại bài tập`,
        parentContent: `Bài tập "${assignmentDoc.title}" ở lớp ${clsDoc.className} được yêu cầu nộp lại.`,
        type: "ASSIGNMENT_RETURNED",
        eventId: `${updatedDoc._id}:v${gradeVersionEvent}`,
        targetId: assignmentDoc._id,
        classId: clsDoc._id,
      });
    } else if (notifyKind === "PUBLISHED") {
      await notifyStudentAndParents({
        studentId: updatedDoc.studentId,
        title: `Đã trả bài: ${assignmentDoc.title}`,
        content: `Giáo viên đã chấm và công bố kết quả bài tập "${assignmentDoc.title}" (${updatedDoc.score}/${updatedDoc.maxScoreSnapshot}).`,
        parentTitle: `Con đã có kết quả bài tập ở lớp ${clsDoc.className}`,
        parentContent: `Bài tập "${assignmentDoc.title}" đã được công bố kết quả (${updatedDoc.score}/${updatedDoc.maxScoreSnapshot}).`,
        type: "ASSIGNMENT_GRADED",
        eventId: `${updatedDoc._id}:v${gradeVersionEvent}`,
        targetId: assignmentDoc._id,
        classId: clsDoc._id,
      });
    } else if (notifyKind === "UPDATED") {
      await notifyStudentAndParents({
        studentId: updatedDoc.studentId,
        title: `Điểm bài tập đã được cập nhật: ${assignmentDoc.title}`,
        content: `Giáo viên vừa điều chỉnh điểm bài tập "${assignmentDoc.title}" thành ${updatedDoc.score}/${updatedDoc.maxScoreSnapshot}.`,
        parentTitle: `Điểm bài tập của con đã được điều chỉnh`,
        parentContent: `Bài tập "${assignmentDoc.title}" ở lớp ${clsDoc.className} đã được cập nhật điểm (${updatedDoc.score}/${updatedDoc.maxScoreSnapshot}).`,
        type: "ASSIGNMENT_GRADE_UPDATED",
        eventId: `${updatedDoc._id}:v${gradeVersionEvent}`,
        targetId: assignmentDoc._id,
        classId: clsDoc._id,
      });
    }
  }

  return presentSubmission(updatedDoc, assignmentDoc, { viewerRole: "TEACHER", now });
};

const bulkPublishGrades = async (teacherId, assignmentId, body = {}) => {
  await getVerifiedTeacher(teacherId);
  const assignment = await loadAssignmentOrThrow(assignmentId);
  const cls = await loadLearningClass(assignment.classId);
  if (String(cls.teacherId) !== String(teacherId)) {
    throw FORBIDDEN("Bạn chỉ được công bố điểm trong lớp do mình phụ trách.");
  }

  const filter = {
    assignmentId: assignment._id,
    workStatus: "GRADED",
    score: { $ne: null },
  };
  if (Array.isArray(body.submissionIds) && body.submissionIds.length > 0) {
    const validIds = body.submissionIds.filter((id) => mongoose.isValidObjectId(id));
    filter._id = { $in: validIds };
  }

  const now = clock.getNow();
  const publishedSubs = [];
  const { assertGradeEditAllowed, flagFinalSummaryNeedsUpdate } = require("./gradebookService");
  const dbSession = await mongoose.startSession();
  try {
    await dbSession.withTransaction(async () => {
      publishedSubs.length = 0;
      const targets = await AssignmentSubmission.find(filter).session(dbSession);
      await assertGradeEditAllowed(cls._id, dbSession, targets.map((sub) => sub.studentId));
      for (const sub of targets) {
        sub.workStatus = "PUBLISHED";
        sub.publishedBy = teacherId;
        sub.publishedAt = now;
        sub.gradedVersionNumber = sub.gradedVersionNumber || sub.activeVersionNumber;
        const activeIdx = sub.versions.findIndex((v) => v.versionNumber === sub.activeVersionNumber);
        if (activeIdx >= 0) {
          sub.versions[activeIdx].gradeSnapshot = {
            score: sub.score,
            maxScoreSnapshot: sub.maxScoreSnapshot,
            normalizedScore10: sub.normalizedScore10,
            teacherFeedback: sub.teacherFeedback || "",
            gradedBy: sub.gradedBy || teacherId,
            gradedAt: sub.gradedAt || now,
            publishedBy: teacherId,
            publishedAt: now,
          };
        }
        sub.version = (sub.version || 0) + 1;
        await sub.save({ session: dbSession });

        await GradeHistory.create(
          [
            {
              classId: sub.classId,
              studentId: sub.studentId,
              entityType: "ASSIGNMENT_SUBMISSION",
              entityId: sub._id,
              action: "INITIAL_PUBLISH",
              actorId: teacherId,
              actorRole: "TEACHER",
              previousValue: { workStatus: "GRADED", score: sub.score },
              newValue: {
                workStatus: "PUBLISHED",
                score: sub.score,
                maxScoreSnapshot: sub.maxScoreSnapshot,
                normalizedScore10: sub.normalizedScore10,
                teacherFeedback: sub.teacherFeedback || "",
                gradedVersionNumber: sub.gradedVersionNumber,
              },
              reason: "Công bố điểm hàng loạt",
            },
          ],
          { session: dbSession }
        );
        await flagFinalSummaryNeedsUpdate(cls._id, sub.studentId, "Công bố điểm bài tập hàng loạt", dbSession);
        publishedSubs.push(sub.toObject());
      }
    });
  } finally {
    await dbSession.endSession();
  }

  if (!cls.isDemo) {
    for (const sub of publishedSubs) {
      await notifyStudentAndParents({
        studentId: sub.studentId,
        title: `Đã trả bài: ${assignment.title}`,
        content: `Giáo viên đã công bố kết quả bài tập "${assignment.title}" (${sub.score}/${sub.maxScoreSnapshot}).`,
        parentTitle: `Con đã có kết quả bài tập ở lớp ${cls.className}`,
        parentContent: `Bài tập "${assignment.title}" đã được công bố kết quả (${sub.score}/${sub.maxScoreSnapshot}).`,
        type: "ASSIGNMENT_GRADED",
        eventId: `${sub._id}:v${sub.version}`,
        targetId: assignment._id,
        classId: cls._id,
      });
    }
  }

  return { publishedCount: publishedSubs.length };
};

const getAssignmentGradeHistory = async (user, assignmentId) => {
  const assignment = await loadAssignmentOrThrow(assignmentId);
  const cls = await loadLearningClass(assignment.classId);
  if (user.role !== "ADMIN" && !isClassTeacher(user, cls)) {
    throw FORBIDDEN("Bạn không có quyền xem lịch sử sửa điểm của bài tập này.");
  }
  const submissionIds = (
    await AssignmentSubmission.find({ assignmentId: assignment._id }).select("_id").lean()
  ).map((s) => s._id);
  if (!submissionIds.length) return { items: [] };

  const rows = await GradeHistory.find({
    entityType: "ASSIGNMENT_SUBMISSION",
    entityId: { $in: submissionIds },
  })
    .sort({ createdAt: -1 })
    .populate("actorId", "email teacherProfile.fullName")
    .populate("studentId", "email studentProfile.fullName")
    .lean();

  return {
    items: rows.map((row) => ({
      id: String(row._id),
      submissionId: String(row.entityId),
      studentId: row.studentId ? String(row.studentId._id || row.studentId) : null,
      studentName: row.studentId?.studentProfile?.fullName || row.studentId?.email || null,
      action: row.action,
      actorId: row.actorId ? String(row.actorId._id || row.actorId) : null,
      actorName: row.actorId?.teacherProfile?.fullName || row.actorId?.email || null,
      actorRole: row.actorRole,
      previousValue: row.previousValue,
      newValue: row.newValue,
      reason: row.reason || "",
      createdAt: row.createdAt,
    })),
  };
};

// ============================================================================
// STUDENT: VIEW ASSIGNMENTS, SAVE DRAFT, SUBMIT / RESUBMIT
// ============================================================================

const listStudentAssignments = async (studentUser, query = {}, paging = { page: 1, pageSize: 20, skip: 0 }) => {
  await assertPermission("student.learning", studentUser.role);
  const now = clock.getNow();

  const enrollmentFilter = {
    studentId: studentUser.id,
    enrollmentStatus: { $in: ACTIVE_ENROLLMENT },
  };
  if (query.classId) {
    assertId(query.classId, "Lớp học không hợp lệ.", "VALIDATION_ERROR");
    enrollmentFilter.classId = query.classId;
  }

  const enrollments = await Enrollment.find(enrollmentFilter).select("classId enrollmentStatus").lean();
  const enrolledClassIds = enrollments.map((e) => e.classId);

  if (!enrolledClassIds.length) {
    return {
      ...paged([], 0, paging),
      summary: { total: 0, todo: 0, overdue: 0, pendingGrade: 0, published: 0, returnedForRevision: 0 },
    };
  }

  const classFilter = { _id: { $in: enrolledClassIds }, ...NOT_DELETED };
  if (query.classId) {
    classFilter.$or = [
      { status: { $in: ["OPEN", "IN_PROGRESS", "COMPLETED"] } },
      { isDemo: true },
    ];
  } else {
    classFilter.status = { $in: ["OPEN", "IN_PROGRESS", "COMPLETED"] };
  }
  // Global overview excludes demo classes; explicit classId view still respects demo if enrolled
  if (!query.classId) {
    classFilter.isDemo = { $ne: true };
  }

  const classes = await Class.find(classFilter).select("_id className courseTitle status isDemo").lean();
  const classMap = new Map(classes.map((c) => [String(c._id), c]));
  const demoClassScope = Boolean(query.classId && classes.some((c) => String(c._id) === String(query.classId) && c.isDemo));
  const validClassIds = classes.map((c) => c._id);
  if (!validClassIds.length) {
    return {
      ...paged([], 0, paging),
      summary: { total: 0, todo: 0, overdue: 0, pendingGrade: 0, published: 0, returnedForRevision: 0 },
    };
  }

  const assignmentFilter = {
    classId: { $in: validClassIds },
    status: { $in: ["PUBLISHED", "CLOSED"] },
    $or: [{ publishAt: null }, { publishAt: { $lte: now } }],
    ...NOT_DELETED,
  };
  if (query.sessionId && !demoClassScope) {
    assertId(query.sessionId, "Buổi học không hợp lệ.", "VALIDATION_ERROR");
    assignmentFilter.sessionId = query.sessionId;
  }

  const allAssignments = await Assignment.find(assignmentFilter).sort({ dueAt: 1, createdAt: -1 }).lean();
  const assignmentIds = allAssignments.map((a) => a._id);
  const submissions = assignmentIds.length
    ? await AssignmentSubmission.find({ assignmentId: { $in: assignmentIds }, studentId: studentUser.id }).lean()
    : [];
  const subByAssignment = new Map(submissions.map((s) => [String(s.assignmentId), s]));

  const maps = await loadUnitAndSessionMaps(classes[0] || {}, allAssignments);
  let items = allAssignments.map((a) => {
    const sub = subByAssignment.get(String(a._id)) || null;
    const { submission, displayState } = presentSubmission(sub, a, { viewerRole: "STUDENT", now });
    const cls = classMap.get(String(a.classId));
    return {
      assignment: {
        ...presentAssignment(a, maps),
        className: cls?.className || "",
        courseTitle: cls?.courseTitle || "",
        classStatus: cls?.status || "",
      },
      myDisplayState: displayState,
      myScoreIfPublished: submission && sub?.workStatus === "PUBLISHED" ? submission.score : null,
      myNormalizedScore10: submission && sub?.workStatus === "PUBLISHED" ? submission.normalizedScore10 : null,
      isLate: displayState.isLate,
      submissionSummary: submission
        ? {
            id: submission.id,
            activeVersionNumber: submission.activeVersionNumber,
            latestSubmittedAt: submission.latestSubmittedAt,
            returnReason: submission.returnReason,
            resubmitDueAt: submission.resubmitDueAt,
            publishedAt: submission.publishedAt,
          }
        : null,
    };
  });

  const summary = {
    total: items.length,
    todo: items.filter((i) => i.myDisplayState.code === "NOT_SUBMITTED" || i.myDisplayState.code === "RETURNED_FOR_REVISION").length,
    overdue: items.filter((i) => i.myDisplayState.code === "OVERDUE").length,
    pendingGrade: items.filter((i) => i.myDisplayState.code === "SUBMITTED_PENDING_GRADE").length,
    published: items.filter((i) => i.myDisplayState.code === "PUBLISHED").length,
    returnedForRevision: items.filter((i) => i.myDisplayState.code === "RETURNED_FOR_REVISION").length,
  };

  const statusFilter = query.statusFilter || "ALL";
  if (statusFilter === "TODO") {
    items = items.filter((i) => i.myDisplayState.code === "NOT_SUBMITTED" || i.myDisplayState.code === "RETURNED_FOR_REVISION");
  } else if (statusFilter === "OVERDUE") {
    items = items.filter((i) => i.myDisplayState.code === "OVERDUE");
  } else if (statusFilter === "PENDING_GRADE") {
    items = items.filter((i) => i.myDisplayState.code === "SUBMITTED_PENDING_GRADE");
  } else if (statusFilter === "PUBLISHED") {
    items = items.filter((i) => i.myDisplayState.code === "PUBLISHED");
  }

  const total = items.length;
  const pageItems = items.slice(paging.skip, paging.skip + paging.pageSize);
  return { ...paged(pageItems, total, paging), summary };
};

const listStudentClassAssignments = async (studentUser, classId, query = {}, paging = { page: 1, pageSize: 20, skip: 0 }) => {
  const cls = await loadLearningClass(classId);
  await authorizeLearning(studentUser, cls);
  return listStudentAssignments(studentUser, { ...query, classId: String(cls._id) }, paging);
};

const getStudentAssignmentDetail = async (studentUser, assignmentId) => {
  const assignment = await loadAssignmentOrThrow(assignmentId);
  const cls = await loadLearningClass(assignment.classId);
  await authorizeLearning(studentUser, cls);
  const now = clock.getNow();
  if (!isAssignmentVisibleToLearners(assignment, now)) {
    throw assignmentNotFound();
  }
  const sub = await AssignmentSubmission.findOne({ assignmentId: assignment._id, studentId: studentUser.id }).lean();
  const maps = await loadUnitAndSessionMaps(cls, [assignment]);
  const { submission, displayState } = presentSubmission(sub, assignment, { viewerRole: "STUDENT", now });
  return {
    assignment: {
      ...presentAssignment(assignment, maps),
      className: cls.className,
      courseTitle: cls.courseTitle,
      classStatus: cls.status,
    },
    submission,
    displayState,
  };
};

const saveStudentDraft = async (studentUser, assignmentId, body = {}) => {
  const assignment = await loadAssignmentOrThrow(assignmentId);
  const cls = await loadLearningClass(assignment.classId);
  const { enrollment } = await authorizeLearning(studentUser, cls);
  if (!cls.isDemo && !SUBMITTABLE_CLASS_STATUSES.includes(cls.status)) {
    throw new AppError("Lớp học không còn ở trạng thái nhận bài tập.", "CLASS_NOT_ACCEPTING_SUBMISSIONS", 409);
  }
  if (!enrollment) throw new AppError("Học sinh chưa có quyền tham gia lớp này.", "NOT_ENROLLED", 403);
  const fullEnrollment = await Enrollment.findOne({
    classId: cls._id,
    studentId: studentUser.id,
    enrollmentStatus: "CONFIRMED",
  })
    .select("_id")
    .lean();
  if (!fullEnrollment) {
    throw new AppError("Ghi danh của bạn không còn hiệu lực để làm bài tập.", "ENROLLMENT_NOT_ACTIVE", 403);
  }

  const now = clock.getNow();
  if (assignment.status !== "PUBLISHED" || (assignment.publishAt && new Date(assignment.publishAt) > now)) {
    throw new AppError("Bài tập hiện không mở nhận bài.", "ASSIGNMENT_NOT_OPEN", 409);
  }

  const textContent = typeof body.textContent === "string" ? body.textContent.slice(0, 20000) : "";
  const studentNote = typeof body.studentNote === "string" ? body.studentNote.slice(0, 1000) : "";
  const attachments = (await sanitizeAttachments(studentUser.id, "SUBMISSION_FILE", body.attachments)) || [];

  let sub = await AssignmentSubmission.findOne({ assignmentId: assignment._id, studentId: studentUser.id });
  if (sub && ["GRADED", "PUBLISHED"].includes(sub.workStatus)) {
    throw new AppError("Bài nộp đã được chấm, không thể chỉnh sửa bản nháp.", "SUBMISSION_LOCKED_FOR_GRADING", 409);
  }

  if (!sub) {
    sub = await AssignmentSubmission.create({
      assignmentId: assignment._id,
      classId: cls._id,
      studentId: studentUser.id,
      enrollmentId: fullEnrollment._id,
      workStatus: "DRAFT",
      activeVersionNumber: 0,
      versions: [],
      maxScoreSnapshot: assignment.maxScore,
      draft: { textContent, studentNote, attachments, updatedAt: now },
      isDemo: Boolean(cls.isDemo),
    });
  } else {
    sub.draft = { textContent, studentNote, attachments, updatedAt: now };
    await sub.save();
  }

  return presentSubmission(sub.toObject(), assignment, { viewerRole: "STUDENT", now });
};

const submitAssignment = async (studentUser, assignmentId, body = {}, { idempotencyKey = null } = {}) => {
  const preAssignment = await loadAssignmentOrThrow(assignmentId);
  const cls = await loadLearningClass(preAssignment.classId);
  await authorizeLearning(studentUser, cls);
  if (!cls.isDemo && !SUBMITTABLE_CLASS_STATUSES.includes(cls.status)) {
    throw new AppError("Lớp học đã kết thúc hoặc đã hủy, không thể nộp bài.", "CLASS_NOT_ACCEPTING_SUBMISSIONS", 409);
  }

  const activeEnrollment = await Enrollment.findOne({
    classId: cls._id,
    studentId: studentUser.id,
    enrollmentStatus: "CONFIRMED",
  })
    .select("_id")
    .lean();
  if (!activeEnrollment) {
    throw new AppError("Ghi danh của bạn không còn hiệu lực để nộp bài tập.", "ENROLLMENT_NOT_ACTIVE", 403);
  }

  const textContent = typeof body.textContent === "string" ? body.textContent.trim().slice(0, 20000) : "";
  const studentNote = typeof body.studentNote === "string" ? body.studentNote.trim().slice(0, 1000) : "";
  const attachments = (await sanitizeAttachments(studentUser.id, "SUBMISSION_FILE", body.attachments)) || [];

  if (!textContent && attachments.length === 0) {
    throw validationError("Vui lòng nhập nội dung bài làm hoặc đính kèm ít nhất một tệp hợp lệ.");
  }

  const cleanIdempotencyKey =
    idempotencyKey && !isBlank(idempotencyKey)
      ? String(idempotencyKey).trim().slice(0, 128)
      : body.idempotencyKey && !isBlank(body.idempotencyKey)
        ? String(body.idempotencyKey).trim().slice(0, 128)
        : null;

  const now = clock.getNow();
  let savedSubmission;
  let assignmentSnap;
  let deduplicated = false;

  const dbSession = await mongoose.startSession();
  try {
    await dbSession.withTransaction(async () => {
      const assignment = await loadAssignmentOrThrow(assignmentId, dbSession);
      if (assignment.status !== "PUBLISHED" || (assignment.publishAt && new Date(assignment.publishAt) > now)) {
        throw new AppError("Bài tập đã đóng hoặc chưa mở nhận bài.", "ASSIGNMENT_NOT_OPEN", 409);
      }

      const existing = await AssignmentSubmission.findOne({
        assignmentId: assignment._id,
        studentId: studentUser.id,
      }).session(dbSession);

      if (
        existing &&
        cleanIdempotencyKey &&
        (existing.lastIdempotencyKey === cleanIdempotencyKey ||
          (existing.versions || []).some((v) => v.idempotencyKey === cleanIdempotencyKey))
      ) {
        savedSubmission = existing.toObject();
        assignmentSnap = assignment.toObject();
        deduplicated = true;
        return;
      }

      if (existing && ["GRADED", "PUBLISHED"].includes(existing.workStatus)) {
        throw new AppError(
          "Bài nộp đã được giáo viên chấm điểm, không thể nộp ghi đè trừ khi được yêu cầu làm lại.",
          "SUBMISSION_LOCKED_FOR_GRADING",
          409
        );
      }

      const isRevisionResubmit = Boolean(existing && existing.workStatus === "RETURNED_FOR_REVISION");
      const dueAt = new Date(assignment.dueAt);
      const isPastMainDue = now > dueAt;

      if (isRevisionResubmit) {
        if (existing.resubmitDueAt && now > new Date(existing.resubmitDueAt)) {
          const lateAllowedForRevision =
            assignment.allowLateSubmission && (!assignment.lateUntil || now <= new Date(assignment.lateUntil));
          if (!lateAllowedForRevision) {
            throw new AppError("Đã quá hạn nộp lại bài tập.", "ASSIGNMENT_DEADLINE_PASSED", 409);
          }
        }
      } else if (isPastMainDue) {
        if (!assignment.allowLateSubmission) {
          throw new AppError("Bài tập đã quá hạn nộp.", "ASSIGNMENT_DEADLINE_PASSED", 409);
        }
        if (assignment.lateUntil && now > new Date(assignment.lateUntil)) {
          throw new AppError("Đã quá thời hạn nộp muộn cho phép.", "ASSIGNMENT_DEADLINE_PASSED", 409);
        }
      }

      if (existing && existing.activeVersionNumber > 0) {
        if (!isRevisionResubmit && !assignment.allowResubmission) {
          throw new AppError("Bài tập không cho phép nộp lại.", "RESUBMISSION_NOT_ALLOWED", 409);
        }
        if (assignment.maxAttempts !== null && assignment.maxAttempts !== undefined) {
          if (existing.versions.length >= assignment.maxAttempts) {
            throw new AppError("Bạn đã sử dụng hết số lần nộp bài cho phép.", "MAX_ATTEMPTS_REACHED", 409);
          }
        }
      }

      const isLate = isPastMainDue;
      const lateMinutes = isLate ? Math.max(1, Math.ceil((now.getTime() - dueAt.getTime()) / 60000)) : 0;

      if (!existing) {
        const versionEntry = {
          versionNumber: 1,
          submittedAt: now,
          isLate,
          lateMinutes,
          textContent,
          attachments,
          studentNote,
          idempotencyKey: cleanIdempotencyKey,
        };
        const [created] = await AssignmentSubmission.create(
          [
            {
              assignmentId: assignment._id,
              classId: cls._id,
              studentId: studentUser.id,
              enrollmentId: activeEnrollment._id,
              workStatus: "SUBMITTED",
              draft: null,
              activeVersionNumber: 1,
              versions: [versionEntry],
              isLateLatest: isLate,
              lateMinutesLatest: lateMinutes,
              latestSubmittedAt: now,
              maxScoreSnapshot: assignment.maxScore,
              lastIdempotencyKey: cleanIdempotencyKey,
              version: 1,
              isDemo: Boolean(cls.isDemo),
            },
          ],
          { session: dbSession }
        );
        savedSubmission = created.toObject();
      } else {
        const nextVersionNumber = (existing.versions?.length || 0) + 1;
        existing.versions.push({
          versionNumber: nextVersionNumber,
          submittedAt: now,
          isLate,
          lateMinutes,
          textContent,
          attachments,
          studentNote,
          idempotencyKey: cleanIdempotencyKey,
        });
        existing.activeVersionNumber = nextVersionNumber;
        existing.workStatus = nextVersionNumber > 1 ? "RESUBMITTED" : "SUBMITTED";
        existing.draft = null;
        existing.isLateLatest = isLate;
        existing.lateMinutesLatest = lateMinutes;
        existing.latestSubmittedAt = now;
        existing.lastIdempotencyKey = cleanIdempotencyKey;
        existing.returnReason = "";
        existing.resubmitDueAt = null;
        existing.version = (existing.version || 0) + 1;
        await existing.save({ session: dbSession });
        savedSubmission = existing.toObject();
      }

      if (!assignment.lockedForEditAt) {
        await Assignment.updateOne(
          { _id: assignment._id, lockedForEditAt: null },
          { $set: { lockedForEditAt: now } },
          { session: dbSession }
        );
      }
      assignmentSnap = assignment.toObject();
    });
  } finally {
    await dbSession.endSession();
  }

  if (!deduplicated && !cls.isDemo) {
    const student = await User.findById(studentUser.id).select("studentProfile.fullName email").lean();
    const studentName = student?.studentProfile?.fullName || student?.email || "Học viên";
    await notify(
      assignmentSnap.teacherId,
      `Bài nộp mới: ${assignmentSnap.title}`,
      `${studentName} vừa nộp phiên bản #${savedSubmission.activeVersionNumber} cho bài tập "${assignmentSnap.title}".`,
      "ASSIGNMENT_SUBMITTED",
      {
        targetId: assignmentSnap._id,
        classId: cls._id,
        dedupeKey: `ASSIGNMENT_SUBMITTED:${assignmentSnap._id}:${studentUser.id}:v${savedSubmission.activeVersionNumber}`,
      }
    );
  }

  return {
    ...presentSubmission(savedSubmission, assignmentSnap, { viewerRole: "STUDENT", now }),
    deduplicated,
  };
};

// ============================================================================
// PARENT: READ-ONLY MONITORING OF LINKED CHILD'S ASSIGNMENTS
// ============================================================================

const listParentChildAssignments = async (parentUser, studentId, query = {}, paging = { page: 1, pageSize: 20, skip: 0 }) => {
  await assertPermission("parent.children", parentUser.role);
  await assertPermission("parent.learning", parentUser.role);
  await assertLinkedChild(parentUser.id, studentId);
  if (query.sessionId) assertId(query.sessionId, "Buổi học không hợp lệ.", "VALIDATION_ERROR");

  const now = clock.getNow();
  const enrollmentFilter = {
    studentId,
    enrollmentStatus: { $in: ACTIVE_ENROLLMENT },
  };
  if (query.classId) {
    assertId(query.classId, "Lớp học không hợp lệ.", "VALIDATION_ERROR");
    enrollmentFilter.classId = query.classId;
  }

  const enrollments = await Enrollment.find(enrollmentFilter).select("classId enrollmentStatus").lean();
  const classIds = enrollments.map((e) => e.classId);
  if (!classIds.length) {
    return {
      ...paged([], 0, paging),
      summary: { total: 0, submitted: 0, notSubmitted: 0, overdue: 0, published: 0 },
    };
  }

  const classes = await Class.find({
    _id: { $in: classIds },
    status: { $in: ["OPEN", "IN_PROGRESS", "COMPLETED"] },
    isDemo: { $ne: true },
    ...NOT_DELETED,
  })
    .select("_id className courseTitle status")
    .lean();
  const classMap = new Map(classes.map((c) => [String(c._id), c]));
  const validClassIds = classes.map((c) => c._id);
  if (!validClassIds.length) {
    return {
      ...paged([], 0, paging),
      summary: { total: 0, submitted: 0, notSubmitted: 0, overdue: 0, published: 0 },
    };
  }

  const assignmentFilter = {
    classId: { $in: validClassIds },
    ...(query.sessionId && { sessionId: query.sessionId }),
    status: { $in: ["PUBLISHED", "CLOSED"] },
    $or: [{ publishAt: null }, { publishAt: { $lte: now } }],
    isDemo: { $ne: true },
    ...NOT_DELETED,
  };
  if (query.from || query.to) {
    assignmentFilter.dueAt = {};
    if (query.from) assignmentFilter.dueAt.$gte = parseDate(query.from, "from");
    if (query.to) assignmentFilter.dueAt.$lte = parseDate(query.to, "to");
  }

  const documents = Assignment.find(assignmentFilter).sort({ dueAt: -1 });
  if (query.compact === "true") documents.select("-description -instructions");
  const allAssignments = await documents.lean();
  const assignmentIds = allAssignments.map((a) => a._id);
  const submitted = AssignmentSubmission.find({ assignmentId: { $in: assignmentIds }, studentId, isDemo: { $ne: true } });
  if (query.compact === "true") submitted.select("-versions -draft");
  const submissions = assignmentIds.length ? await submitted.lean() : [];
  const subByAssignment = new Map(submissions.map((s) => [String(s.assignmentId), s]));

  const maps = await loadUnitAndSessionMaps(classes[0] || {}, allAssignments);
  let items = allAssignments.map((a) => {
    const sub = subByAssignment.get(String(a._id)) || null;
    const { submission, displayState } = presentSubmission(sub, a, { viewerRole: "PARENT", studentId, now });
    const cls = classMap.get(String(a.classId));
    return {
      assignment: {
        ...presentAssignment(a, { ...maps, studentId }),
        className: cls?.className || "",
        courseTitle: cls?.courseTitle || "",
      },
      displayState,
      submission,
    };
  });

  const summary = {
    total: items.length,
    submitted: items.filter((i) => i.submission && i.submission.activeVersionNumber > 0).length,
    notSubmitted: items.filter((i) => i.displayState.code === "NOT_SUBMITTED").length,
    overdue: items.filter((i) => i.displayState.code === "OVERDUE").length,
    published: items.filter((i) => i.displayState.code === "PUBLISHED").length,
  };

  if (query.status) {
    items = items.filter((i) => i.displayState.code === query.status);
  }

  const total = items.length;
  const pageItems = items.slice(paging.skip, paging.skip + paging.pageSize);
  return { ...paged(pageItems, total, paging), summary };
};

const getParentChildAssignmentDetail = async (parentUser, studentId, assignmentId) => {
  const assignment = await loadAssignmentOrThrow(assignmentId);
  const cls = await loadLearningClass(assignment.classId);
  if (cls.isDemo) throw assignmentNotFound();
  await authorizeLearning(parentUser, cls, { studentId });
  const now = clock.getNow();
  if (!isAssignmentVisibleToLearners(assignment, now)) throw assignmentNotFound();

  const sub = await AssignmentSubmission.findOne({ assignmentId: assignment._id, studentId }).lean();
  const maps = await loadUnitAndSessionMaps(cls, [assignment]);
  const { submission, displayState } = presentSubmission(sub, assignment, { viewerRole: "PARENT", studentId, now });
  return {
    assignment: {
      ...presentAssignment(assignment, { ...maps, studentId }),
      className: cls.className,
      courseTitle: cls.courseTitle,
    },
    submission,
    displayState,
  };
};

// ============================================================================
// PROTECTED FILE DOWNLOADS (NO SIGNED URL LEAKS)
// ============================================================================

const downloadAssignmentAttachment = async (user, assignmentId, attachmentId, studentId) => {
  const assignment = await loadAssignmentOrThrow(assignmentId);
  const cls = await loadLearningClass(assignment.classId);
  await authorizeLearning(user, cls, { studentId });
  const isStaff = user.role === "ADMIN" || isClassTeacher(user, cls);
  if (!isStaff && !isAssignmentVisibleToLearners(assignment, clock.getNow())) {
    throw assignmentNotFound();
  }
  const att = (assignment.attachments || []).find((entry) => String(entry._id) === String(attachmentId));
  if (!att) throw NOT_FOUND("Không tìm thấy tệp đính kèm.");
  const { buffer, mimeType } = await storage.readPrivateFile(att.storageKey);
  return { buffer, mimeType, fileName: att.fileName };
};

const downloadSubmissionAttachment = async (user, submissionId, attachmentId, studentId) => {
  assertId(submissionId, "Không tìm thấy bài nộp.", "NOT_FOUND");
  const submission = await AssignmentSubmission.findById(submissionId).lean();
  if (!submission) throw submissionNotFound();

  const cls = await loadLearningClass(submission.classId);
  const isStaff = user.role === "ADMIN" || isClassTeacher(user, cls);
  if (!isStaff) {
    if (user.role === "STUDENT") {
      await authorizeLearning(user, cls);
      if (String(submission.studentId) !== String(user.id)) {
        throw FORBIDDEN("Bạn không có quyền truy cập tệp bài nộp của học sinh khác.");
      }
    } else if (user.role === "PARENT") {
      if (!studentId || String(studentId) !== String(submission.studentId)) {
        throw FORBIDDEN("Bạn không có quyền truy cập tệp bài nộp này.");
      }
      await authorizeLearning(user, cls, { studentId });
    } else {
      throw FORBIDDEN("Bạn không có quyền truy cập tệp bài nộp này.");
    }
  }

  let found = null;
  for (const v of submission.versions || []) {
    found = (v.attachments || []).find((a) => String(a._id) === String(attachmentId));
    if (found) break;
  }
  if (!found && user.role === "STUDENT" && submission.draft) {
    found = (submission.draft.attachments || []).find((a) => String(a._id) === String(attachmentId));
  }
  if (!found) throw NOT_FOUND("Không tìm thấy tệp bài nộp.");
  const { buffer, mimeType } = await storage.readPrivateFile(found.storageKey);
  return { buffer, mimeType, fileName: found.fileName };
};

// ============================================================================
// GRADEBOOK FOUNDATION HELPER (FOR PROMPT 09) & MAINTENANCE REMINDERS
// ============================================================================

const getPublishedAssignmentScores = async (classId, { studentId = null } = {}) => {
  assertId(classId, "Không tìm thấy lớp học.", "CLASS_NOT_FOUND");
  const cls = await Class.findOne({ _id: classId, ...NOT_DELETED }).select("_id isDemo").lean();
  if (!cls || cls.isDemo) return [];

  const assignments = await Assignment.find({
    classId: cls._id,
    status: { $in: ["PUBLISHED", "CLOSED", "ARCHIVED"] },
    isDemo: { $ne: true },
    ...NOT_DELETED,
  })
    .select("_id title maxScore dueAt objectiveIds targetSkills curriculumUnitId")
    .lean();
  if (!assignments.length) return [];

  const assignmentMap = new Map(assignments.map((a) => [String(a._id), a]));
  const subFilter = {
    classId: cls._id,
    assignmentId: { $in: assignments.map((a) => a._id) },
    workStatus: "PUBLISHED",
    score: { $ne: null },
    isDemo: { $ne: true },
  };
  if (studentId) subFilter.studentId = studentId;

  const submissions = await AssignmentSubmission.find(subFilter)
    .select("assignmentId classId studentId enrollmentId gradedVersionNumber score maxScoreSnapshot normalizedScore10 publishedAt")
    .lean();

  return submissions.map((s) => {
    const a = assignmentMap.get(String(s.assignmentId));
    return {
      classId: String(s.classId),
      studentId: String(s.studentId),
      enrollmentId: String(s.enrollmentId),
      assignmentId: String(s.assignmentId),
      assignmentTitle: a?.title || "",
      versionNumber: s.gradedVersionNumber,
      score: s.score,
      maxScore: s.maxScoreSnapshot,
      normalizedScore10: s.normalizedScore10 ?? normalizeScore10(s.score, s.maxScoreSnapshot),
      published: true,
      publishedAt: s.publishedAt,
      objectiveIds: (a?.objectiveIds || []).map(String),
      targetSkills: (a?.targetSkills || []).map((sk) => ({ skillId: String(sk.skillId), name: sk.name })),
    };
  });
};

const sendAssignmentDeadlineReminders = async (now = clock.getNow()) => {
  const windowEnd = new Date(now.getTime() + 24 * 60 * 60 * 1000);
  const dueSoon = await Assignment.find({
    status: "PUBLISHED",
    isDemo: { $ne: true },
    dueAt: { $gt: now, $lte: windowEnd },
    $or: [{ publishAt: null }, { publishAt: { $lte: now } }],
    ...NOT_DELETED,
  })
    .select("_id classId title dueAt")
    .lean();

  let reminded = 0;
  for (const assignment of dueSoon) {
    const cls = await Class.findOne({ _id: assignment.classId, status: { $in: SUBMITTABLE_CLASS_STATUSES }, isDemo: { $ne: true }, ...NOT_DELETED })
      .select("_id className")
      .lean();
    if (!cls) continue;

    const [enrollments, submitted] = await Promise.all([
      Enrollment.find({ classId: cls._id, enrollmentStatus: "CONFIRMED" }).select("studentId").lean(),
      AssignmentSubmission.find({ assignmentId: assignment._id, activeVersionNumber: { $gt: 0 } })
        .select("studentId")
        .lean(),
    ]);
    const submittedSet = new Set(submitted.map((s) => String(s.studentId)));
    const dueLabel = new Date(assignment.dueAt).toLocaleString("vi-VN", { timeZone: "Asia/Ho_Chi_Minh" });

    for (const enr of enrollments) {
      if (submittedSet.has(String(enr.studentId))) continue;
      await notifyStudentAndParents({
        studentId: enr.studentId,
        title: `Bài tập sắp đến hạn: ${assignment.title}`,
        content: `Bài tập "${assignment.title}" của lớp ${cls.className} sẽ đến hạn vào ${dueLabel}.`,
        parentTitle: `Nhắc hạn bài tập của con ở lớp ${cls.className}`,
        parentContent: `Bài tập "${assignment.title}" sắp đến hạn nộp vào ${dueLabel}.`,
        type: "ASSIGNMENT_DUE_SOON",
        eventId: String(assignment._id),
        targetId: assignment._id,
        classId: cls._id,
      });
      reminded += 1;
    }
  }
  return { checked: dueSoon.length, reminded };
};

module.exports = {
  normalizeScore10,
  computeDisplayState,
  createAssignment,
  updateAssignment,
  deleteAssignment,
  transitionAssignmentStatus,
  listClassAssignmentsForStaff,
  getAssignmentDetailForStaff,
  getAssignmentSubmissionsRoster,
  gradeSubmission,
  bulkPublishGrades,
  getAssignmentGradeHistory,
  listStudentAssignments,
  listStudentClassAssignments,
  getStudentAssignmentDetail,
  saveStudentDraft,
  submitAssignment,
  listParentChildAssignments,
  getParentChildAssignmentDetail,
  downloadAssignmentAttachment,
  downloadSubmissionAttachment,
  getPublishedAssignmentScores,
  sendAssignmentDeadlineReminders,
};
