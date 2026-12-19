const mongoose = require("mongoose");
const { createHash } = require("node:crypto");
const {
  Conversation,
  Message,
  User,
  Class,
  Enrollment,
  FamilyLink,
  VerificationOrganization,
  VerificationOrganizationMember,
} = require("../models");
const { AppError, FORBIDDEN } = require("../utils/errors");
const { assertId, paged, validationError, parseDate, isBlank } = require("../utils/http");
const { toUserSummary, getDisplayProfile, PROFILE_SELECT } = require("../utils/userProfile");
const { notify } = require("./notificationService");
const { assertPermission } = require("./rolePermissionService");
const messageRealtime = require("./messageRealtimeService");

const MAX_MESSAGE_LENGTH = 2000;
const PREVIEW_LENGTH = 100;
const RECALLED_PREVIEW = "Tin nhắn đã được thu hồi";

const NOT_DELETED = { isDeleted: { $ne: true } };
const LIVE_ENROLLMENT_STATUSES = ["CONFIRMED", "COMPLETED"];
const FAMILY_CLASS_STATUSES = ["OPEN", "IN_PROGRESS", "COMPLETED"];
const activeUser = { status: "ACTIVE", ...NOT_DELETED };

const toId = (val) => (val && val._id ? val._id.toString() : val ? String(val) : null);
const isValidIdValue = (val) =>
  (typeof val === "string" ||
    val instanceof mongoose.Types.ObjectId ||
    Boolean(val && typeof val === "object" && val._bsontype === "ObjectId")) &&
  mongoose.isValidObjectId(val);

const isPlainObjectOrArray = (val) => val !== null && typeof val === "object";

const assertOptionalQueryString = (val, field) => {
  if (val === undefined || val === null || val === "") return null;
  if (typeof val !== "string") {
    throw validationError(`${field} query parameter must be a string`);
  }
  const trimmed = val.trim();
  return trimmed ? trimmed : null;
};

const runInTx = async (work) => {
  const dbSession = await mongoose.startSession();
  try {
    return await dbSession.withTransaction(async () => work(dbSession));
  } finally {
    await dbSession.endSession();
  }
};

const conversationNotFound = () => new AppError("Conversation not found", "CONVERSATION_NOT_FOUND", 404);
const messageNotFound = () => new AppError("Message not found", "MESSAGE_NOT_FOUND", 404);
const familyContactUnavailable = () => new AppError(
  "Bạn chỉ có thể nhắn cho giáo viên của lớp con đã liên kết hoặc quản trị Edunity.", "MESSAGING_NOT_ALLOWED", 403
);

const assertParentTeacher = async (parentId, teacherId, studentId, classId, dbSession = null) => {
  const linkQuery = { parentId, studentId, status: "LINKED" };
  const link = dbSession
    ? await FamilyLink.findOneAndUpdate(linkQuery, { $inc: { revision: 1 } }, { session: dbSession }).select("_id")
    : await FamilyLink.exists(linkQuery);
  if (!link ||
    !await User.exists({ _id: studentId, role: "STUDENT", ...activeUser }).session(dbSession) ||
    !await Class.exists({ _id: classId, teacherId, status: { $in: FAMILY_CLASS_STATUSES }, ...NOT_DELETED }).session(dbSession) ||
    !await Enrollment.exists({ classId, studentId, enrollmentStatus: { $in: LIVE_ENROLLMENT_STATUSES } }).session(dbSession)) {
    throw familyContactUnavailable();
  }
};

const listParentContacts = async (parentId) => {
  const [links, admin] = await Promise.all([
    FamilyLink.find({ parentId, status: "LINKED" }).select("studentId")
      .populate({ path: "studentId", select: "studentProfile.fullName", match: { role: "STUDENT", ...activeUser } }).lean(),
    User.findOne({ role: "ADMIN", ...activeUser }).sort({ _id: 1 }).select("_id").lean(),
  ]);
  const children = new Map(links.filter(({ studentId }) => studentId)
    .map(({ studentId }) => [String(studentId._id), studentId]));
  const enrollments = await Enrollment.find({ studentId: { $in: [...children.keys()] },
    enrollmentStatus: { $in: LIVE_ENROLLMENT_STATUSES } }).select("classId studentId").lean();
  const classes = await Class.find({ _id: { $in: enrollments.map(({ classId }) => classId) },
    status: { $in: FAMILY_CLASS_STATUSES }, ...NOT_DELETED }).select("teacherId className")
    .populate({ path: "teacherId", select: "teacherProfile.fullName", match: { role: "TEACHER", ...activeUser } }).lean();
  const byClass = new Map(classes.filter(({ teacherId }) => teacherId).map((cls) => [String(cls._id), cls]));
  const teachers = enrollments.flatMap(({ classId, studentId }) => {
    const cls = byClass.get(String(classId));
    return cls ? [{ classId, studentId, participantId: cls.teacherId._id, name: cls.teacherId.teacherProfile?.fullName || "Giáo viên",
      className: cls.className, studentName: children.get(String(studentId)).studentProfile?.fullName || "Học viên" }] : [];
  });
  teachers.sort((a, b) => a.studentName.localeCompare(b.studentName, "vi") || a.className.localeCompare(b.className, "vi"));
  return { teachers, admin: admin ? { participantId: admin._id, name: "Quản trị Edunity" } : null };
};

// A Teacher writes to their own students, or answers one who wrote first
const assertTeacherMayContact = async (teacherId, studentId) => {
  const isOwnStudent = await Enrollment.exists({
    teacherId,
    studentId,
    enrollmentStatus: { $in: LIVE_ENROLLMENT_STATUSES },
  });
  const hasDirectConversation =
    isOwnStudent ||
    (await Conversation.exists({
      channelType: { $ne: "CLASS" },
      participantIds: { $all: [teacherId, studentId], $size: 2 },
    }));
  if (!hasDirectConversation) {
    throw new AppError("You can only message students of your own classes", "MESSAGING_NOT_ALLOWED", 403);
  }
};

const assertActiveAccountInTx = async (userId, dbSession) => {
  const user = await User.findOne({ _id: userId, status: "ACTIVE", ...NOT_DELETED })
    .select("role status")
    .session(dbSession)
    .lean();
  if (!user) {
    throw new AppError("Your account is not active", "ACCOUNT_NOT_ACTIVE", 403);
  }
  return user;
};

const getMyConversation = async (userId, conversationId, { dbSession = null } = {}) => {
  if (!isValidIdValue(conversationId)) throw conversationNotFound();
  const conversation = await Conversation.findById(conversationId).session(dbSession);
  if (!conversation) throw conversationNotFound();

  const isParticipant = conversation.participantIds.some((id) => toId(id) === toId(userId));
  if (!isParticipant) throw conversationNotFound();
  return conversation;
};

const getUnreadCounts = async (userId, conversationIds) => {
  if (!conversationIds.length) return new Map();
  const userObjectId = new mongoose.Types.ObjectId(toId(userId));
  const rows = await Message.aggregate([
    {
      $match: {
        conversationId: { $in: conversationIds },
        senderId: { $ne: userObjectId },
        readBy: { $ne: userObjectId },
        isDeleted: { $ne: true },
      },
    },
    { $group: { _id: "$conversationId", count: { $sum: 1 } } },
  ]);
  return new Map(rows.map((row) => [toId(row._id), row.count]));
};

const getUnreadSummary = async (userId) => {
  const conversations = await Conversation.find({
    participantIds: userId,
    channelType: { $ne: "CLASS" },
  }).select("_id").lean();
  const counts = await getUnreadCounts(userId, conversations.map((conversation) => conversation._id));
  const byConversation = Object.fromEntries([...counts.entries()]);
  return {
    total: Object.values(byConversation).reduce((sum, count) => sum + count, 0),
    conversations: byConversation,
  };
};

const present = async (conversations, userId) => {
  const directParticipantIds = conversations
    .flatMap((c) => c.participantIds.filter((id) => toId(id) !== toId(userId)));
  const classIds = conversations.map((c) => c.classId).filter(Boolean);
  const familyStudentIds = conversations.map((c) => c.familyStudentId).filter(Boolean);

  const [users, classes, students, unreadCounts] = await Promise.all([
    directParticipantIds.length
      ? User.find({ _id: { $in: directParticipantIds } }).select(PROFILE_SELECT).lean()
      : [],
    classIds.length
      ? Class.find({ _id: { $in: classIds } }).select("className status").lean()
      : [],
    familyStudentIds.length
      ? User.find({ _id: { $in: familyStudentIds } }).select("studentProfile.fullName").lean()
      : [],
    getUnreadCounts(userId, conversations.map((conversation) => conversation._id)),
  ]);

  const userMap = new Map(users.map((user) => [toId(user._id), user]));
  const classMap = new Map(classes.map((cls) => [toId(cls._id), cls]));
  const studentNames = new Map(students.map((student) => [toId(student._id), student.studentProfile?.fullName]));

  return conversations.map((conversation) => {
    const cls = conversation.classId ? classMap.get(toId(conversation.classId)) || null : null;
    const otherId = conversation.participantIds.find((id) => toId(id) !== toId(userId));

    return {
      id: toId(conversation._id),
      channelType: conversation.channelType || "DIRECT",
      classId: conversation.classId || null,
      className: cls ? cls.className : null,
      studentName: studentNames.get(toId(conversation.familyStudentId)) || null,
      classStatus: cls ? cls.status : null,
      title: conversation.title || null,
      status: conversation.status || "ACTIVE",
      participant: otherId ? toUserSummary(userMap.get(toId(otherId))) : null,
      lastMessagePreview: conversation.lastMessagePreview || null,
      lastMessageAt: conversation.lastMessageAt || null,
      unreadCount: unreadCounts.get(toId(conversation._id)) || 0,
      createdAt: conversation.createdAt,
    };
  });
};

const presentMessage = (message) => {
  const isRecalled = Boolean(message.isDeleted);
  return {
    id: toId(message._id),
    conversationId: message.conversationId,
    senderId: message.senderId,
    content: isRecalled ? null : message.content,
    isDeleted: isRecalled,
    createdAt: message.createdAt,
  };
};

const openFamilyConversation = async (user, other, { classId, studentId }) => {
  await assertPermission("parent.messaging", user.role);
  if (other.role === "TEACHER" && isValidIdValue(classId) && isValidIdValue(studentId)) {
    await assertParentTeacher(user.id, other._id, studentId, classId);
  } else if (other.role !== "ADMIN" || classId != null || studentId != null) {
    throw familyContactUnavailable();
  }
  const ids = [user.id, other._id, classId, studentId].map((id) => toId(id)?.toLowerCase() ?? "");
  const _id = createHash("sha256").update(`family:${ids.join(":")}`).digest("hex").slice(0, 24);
  const conversation = await Conversation.findOneAndUpdate({ _id }, { $setOnInsert: {
    channelType: "DIRECT", familyThread: true, participantIds: [user.id, other._id], classId: classId ?? null,
    familyStudentId: studentId ?? null,
  } }, { upsert: true, returnDocument: "after" }).lean();
  const [presented] = await present([conversation], user.id);
  return presented;
};

const openConversation = async (user, body = {}) => {
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    throw validationError("Request body must be an object");
  }
  const { participantId, classId } = body;
  if (!isValidIdValue(participantId)) throw validationError("participantId is required");
  if (toId(participantId) === toId(user.id)) throw validationError("You cannot start a conversation with yourself");

  const other = await User.findOne({ _id: participantId, status: "ACTIVE", ...NOT_DELETED }).select("role").lean();
  if (!other) throw new AppError("User not found", "USER_NOT_FOUND", 404);
  if (user.role === "PARENT") return openFamilyConversation(user, other, body);

  const roles = [user.role, other.role].sort().join("-");
  if (roles !== "STUDENT-TEACHER") {
    throw new AppError("Messaging is only available between a Student and a Teacher", "MESSAGING_NOT_ALLOWED", 403);
  }
  if (user.role === "TEACHER") await assertTeacherMayContact(user.id, other._id);

  let conversationClassId = null;
  if (classId !== undefined && classId !== null && classId !== "") {
    if (!isValidIdValue(classId)) {
      throw Array.isArray(classId) || isPlainObjectOrArray(classId)
        ? validationError("classId must be a valid ID")
        : new AppError("Class not found for this teacher", "CLASS_NOT_FOUND", 404);
    }
    const teacherId = user.role === "TEACHER" ? user.id : other._id;
    const cls = await Class.findOne({ _id: classId, teacherId }).select("_id").lean();
    if (!cls) throw new AppError("Class not found for this teacher", "CLASS_NOT_FOUND", 404);
    conversationClassId = cls._id;
  }

  const filter = {
    channelType: { $ne: "CLASS" },
    participantIds: { $all: [user.id, other._id], $size: 2 },
    classId: conversationClassId,
  };
  const conversation =
    (await Conversation.findOne(filter)) ||
    (await Conversation.create({
      channelType: "DIRECT",
      participantIds: [user.id, other._id],
      classId: conversationClassId,
    }));

  const [presented] = await present([conversation.toObject()], user.id);
  return presented;
};

const requireSchoolManager = async (userId, session) => {
  const membership = await VerificationOrganizationMember.findOne({
    userId, memberRole: "MANAGER", status: "ACTIVE", ...NOT_DELETED,
  }).select("organizationId").session(session).lean();
  if (!membership || !await VerificationOrganization.exists({
    _id: membership.organizationId, status: "ACTIVE", ...NOT_DELETED,
  }).session(session)) throw FORBIDDEN("Quyền liên hệ của nhà trường không còn hiệu lực");
  return membership;
};

const openSchoolSupport = async (userId) => runInTx(async (session) => {
  const membership = await requireSchoolManager(userId, session);
  await VerificationOrganizationMember.updateOne({ _id: membership._id }, { $inc: { __v: 1 } }, { session });
  const admin = await User.findOne({ role: "ADMIN", ...activeUser }).sort({ _id: 1 }).select("_id").session(session);
  if (!admin) throw new AppError("Chưa có quản trị viên sẵn sàng hỗ trợ", "SCHOOL_SUPPORT_UNAVAILABLE", 503);
  const existing = await Conversation.findOne({
    channelType: "DIRECT", classId: null, familyThread: { $ne: true },
    participantIds: { $all: [userId, admin._id], $size: 2 },
  }).session(session);
  const conversation = existing || (await Conversation.create([{
    channelType: "DIRECT", participantIds: [userId, admin._id],
  }], { session }))[0];
  const [item] = await present([conversation.toObject()], userId);
  return item;
});

const listMyConversations = async (userId, paging) => {
  const filter = {
    channelType: { $ne: "CLASS" },
    participantIds: userId,
  };

  const [items, total] = await Promise.all([
    Conversation.find(filter).sort({ lastMessageAt: -1, createdAt: -1 }).skip(paging.skip).limit(paging.pageSize).lean(),
    Conversation.countDocuments(filter),
  ]);
  return paged(await present(items, userId), total, paging);
};

const markConversationRead = async (userId, conversationId) => {
  if (!isValidIdValue(conversationId)) throw conversationNotFound();
  await runInTx(async (dbSession) => {
    const conversation = await getMyConversation(userId, conversationId, { dbSession });
    await Message.updateMany(
      {
        conversationId: conversation._id,
        senderId: { $ne: userId },
        readBy: { $ne: userId },
        isDeleted: { $ne: true },
      },
      { $addToSet: { readBy: userId } },
      { session: dbSession },
    );
  });
  const unreadSummary = await getUnreadSummary(userId);
  messageRealtime.publishToUser(userId, {
    type: "message:read",
    conversationId: toId(conversationId),
    unreadSummary,
  });
  return unreadSummary;
};

const detail = async (userId, conversationId) => {
  const conversation = await getMyConversation(userId, conversationId);
  if (conversation.channelType === "CLASS") throw conversationNotFound();
  const [item] = await present([conversation.toObject()], userId);
  return item;
};

// Newest page first via `before` (ISO date cursor); items are returned in chronological order
const listMessages = async (userId, conversationId, query = {}) => {
  const conversation = await getMyConversation(userId, conversationId);
  const rawLimit = assertOptionalQueryString(query.limit, "limit");
  let parsedLimit = 30;
  if (rawLimit !== null) {
    if (!/^\d+$/.test(rawLimit)) throw validationError("limit must be a positive integer");
    parsedLimit = Number(rawLimit);
  }
  const limit = Math.min(Math.max(parsedLimit || 30, 1), 100);
  const rawBefore = assertOptionalQueryString(query.before, "before");
  const filter = { conversationId: conversation._id };
  const before = parseDate(rawBefore, "before");
  if (before) filter.createdAt = { $lt: before };

  const rows = await Message.find(filter).sort({ createdAt: -1, _id: -1 }).limit(limit + 1).lean();
  const hasMore = rows.length > limit;
  const sliced = rows.slice(0, limit).reverse();

  const items = sliced.map((msg) => presentMessage(msg));
  return { items, hasMore, nextBefore: hasMore ? items[0].createdAt : null };
};

const validateMessageContent = (body = {}) => {
  if (isBlank(body.content)) throw validationError("content is required");
  const content = body.content.trim();
  if (content.length > MAX_MESSAGE_LENGTH) {
    throw validationError(`content must be at most ${MAX_MESSAGE_LENGTH} characters`);
  }
  return content;
};

const syncLatestConversationPreview = async (conversationId, dbSession) => {
  const latest = await Message.findOne({ conversationId })
    .sort({ createdAt: -1, _id: -1 })
    .session(dbSession)
    .lean();
  if (!latest) return;
  const preview = latest.isDeleted
    ? RECALLED_PREVIEW
    : String(latest.content || "").slice(0, PREVIEW_LENGTH);
  await Conversation.updateOne({ _id: conversationId }, { $set: { lastMessagePreview: preview } }, { session: dbSession });
};

const sendMessageInsideTx = async (user, conversationId, content, dbSession) => {
  const senderAccount = await assertActiveAccountInTx(user.id, dbSession);
  const conversation = await getMyConversation(user.id, conversationId, { dbSession });
  const recipientId = conversation.participantIds.find((id) => toId(id) !== toId(user.id));
  if (senderAccount.role === "ADMIN" || senderAccount.role === "VERIFIER") {
    const recipient = await User.findOne({ _id: recipientId, ...activeUser }).select("role").session(dbSession);
    if (senderAccount.role === "VERIFIER" || recipient?.role === "VERIFIER") {
      if (senderAccount.role === "VERIFIER" && recipient?.role !== "ADMIN") {
        throw FORBIDDEN("Nhà trường chỉ có thể liên hệ quản trị Edunity");
      }
      await requireSchoolManager(senderAccount.role === "VERIFIER" ? user.id : recipientId, dbSession);
    }
  }
  if (conversation.familyThread) {
    const recipient = await User.findOne({ _id: recipientId, ...activeUser }).select("role").session(dbSession).lean();
    if (!recipient) throw familyContactUnavailable();
    const fromParent = senderAccount.role === "PARENT";
    const parentId = fromParent ? user.id : recipient.role === "PARENT" ? recipientId : null;
    const counterpart = fromParent ? recipient : senderAccount;
    if (!parentId) throw familyContactUnavailable();
    await assertPermission("parent.messaging", "PARENT", dbSession);
    if (conversation.familyStudentId && counterpart.role === "TEACHER") {
      await assertParentTeacher(parentId, counterpart._id, conversation.familyStudentId, conversation.classId, dbSession);
    } else if (conversation.familyStudentId || counterpart.role !== "ADMIN") {
      throw familyContactUnavailable();
    }
  }

  const [message] = await Message.create(
    [{ conversationId: conversation._id, senderId: user.id, content }],
    { session: dbSession }
  );
  await Conversation.updateOne(
    { _id: conversation._id },
    {
      $set: {
        lastMessagePreview: content.slice(0, PREVIEW_LENGTH),
        lastMessageAt: message.createdAt,
      },
    },
    { session: dbSession }
  );

  const sender = recipientId ? await User.findById(user.id).select(PROFILE_SELECT).session(dbSession).lean() : null;
  return {
    presented: presentMessage(message.toObject()),
    postCommitNotify: recipientId
      ? {
          recipientId,
          senderName: getDisplayProfile(sender).fullName || "người dùng",
        }
      : null,
  };
};

const sendMessage = async (user, conversationId, body = {}) => {
  const content = validateMessageContent(body);
  if (!isValidIdValue(conversationId)) throw conversationNotFound();

  const txResult = await runInTx((dbSession) => sendMessageInsideTx(user, conversationId, content, dbSession));
  if (txResult.postCommitNotify && txResult.postCommitNotify.recipientId) {
    await notify(
      txResult.postCommitNotify.recipientId,
      `Tin nhắn mới từ ${txResult.postCommitNotify.senderName}`,
      content.slice(0, PREVIEW_LENGTH),
      "NEW_MESSAGE",
      { targetId: conversationId },
    );
    messageRealtime.publishToUser(txResult.postCommitNotify.recipientId, {
      type: "message:new",
      message: txResult.presented,
      senderName: txResult.postCommitNotify.senderName,
      preview: content.slice(0, PREVIEW_LENGTH),
    });
  }
  return txResult.presented;
};

// Thu hồi tin nhắn của chính mình (soft delete; không xóa dữ liệu lịch sử khỏi DB)
const deleteMessage = async (userId, messageId) => {
  if (!isValidIdValue(messageId)) throw messageNotFound();

  return runInTx(async (dbSession) => {
    const message = await Message.findById(messageId).session(dbSession);
    if (!message || message.isDeleted) throw messageNotFound();
    await getMyConversation(userId, message.conversationId, { dbSession });
    if (toId(message.senderId) !== toId(userId)) throw FORBIDDEN("You can only recall your own messages");

    const updated = await Message.findOneAndUpdate(
      { _id: messageId, isDeleted: { $ne: true } },
      { $set: { isDeleted: true, deletedAt: new Date(), deletedBy: userId } },
      { session: dbSession, returnDocument: "after" }
    );
    if (!updated) throw messageNotFound();

    await syncLatestConversationPreview(updated.conversationId, dbSession);
    return presentMessage(updated.toObject());
  });
};

module.exports = {
  openConversation,
  openSchoolSupport,
  listParentContacts,
  listMyConversations,
  getUnreadSummary,
  markConversationRead,
  detail,
  listMessages,
  sendMessage,
  deleteMessage,
  syncLatestConversationPreview,
};
