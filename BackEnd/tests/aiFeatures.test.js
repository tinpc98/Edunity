// Scripted stand-in for the Claude API (only used by the tests that set AI_ENABLED)
jest.mock("@anthropic-ai/sdk", () => {
  const actual = jest.requireActual("@anthropic-ai/sdk");
  const replies = [];
  const requests = [];
  class FakeAnthropic {
    constructor() {
      this.beta = { messages: { create: async (body) => { requests.push(body); return replies.shift(); } } };
    }
  }
  return Object.assign(FakeAnthropic, { APIError: actual.APIError, RateLimitError: actual.RateLimitError, replies, requests });
});

const request = require("supertest");
const mongoose = require("mongoose");
const Anthropic = require("@anthropic-ai/sdk");
const app = require("../src/app");
const {
  User, Category, Subject, Course, Class, Session, Enrollment, FamilyLink, Notification, Message, Conversation, Review,
  SponsorContribution, TeacherIncidentReport, CourseProposal, AiFlag, AiSetting, AiUsageLog, AiHandoff,
} = require("../src/models");
const aiJobs = require("../src/services/aiJobService");
const aiAssist = require("../src/services/aiAssistService");
const aiChat = require("../src/services/aiChatService");
const adminService = require("../src/services/adminService");
const { signAccessToken } = require("../src/utils/jwt");
const { hashPassword } = require("../src/utils/password");
const { connectDB, disconnectDB, clearDB, syncIndexes } = require("./helpers/db");

let users, tokens, cls, session, category, subject;
const as = (name) => ({ Authorization: `Bearer ${tokens[name]}` });
const post = (name, url, body = {}) => request(app).post(url).set(as(name)).send(body);
const patch = (name, url, body = {}) => request(app).patch(url).set(as(name)).send(body);
const get = (name, url) => request(app).get(url).set(as(name));
const usage = { input_tokens: 120, output_tokens: 30, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 };
const reply = (json) => Anthropic.replies.push({ stop_reason: "end_turn", model: "claude-opus-5-5", usage, content: [{ type: "text", text: JSON.stringify(json) }] });
const lastPrompt = () => Anthropic.requests.at(-1).messages[0].content;
const switchOn = (...features) => AiSetting.updateOne({ _id: "system" }, { $set: Object.fromEntries(features.map((f) => [`features.${f}`, true])) }, { upsert: true });

beforeAll(async () => {
  await connectDB();
  await syncIndexes();
});

beforeEach(async () => {
  await clearDB();
  jest.restoreAllMocks();
  delete process.env.AI_ENABLED;
  Anthropic.replies.length = 0;
  Anthropic.requests.length = 0;
  users = {};
  for (const [name, role] of [["admin", "ADMIN"], ["teacher", "TEACHER"], ["otherTeacher", "TEACHER"], ["student", "STUDENT"], ["parent", "PARENT"], ["sponsor", "SPONSOR"]]) {
    users[name] = await User.create({ email: `${name}@test.com`, passwordHash: hashPassword("password123"), role,
      ...(role === "STUDENT" && { studentProfile: { fullName: "Bé Bí Mật" } }) });
  }
  tokens = Object.fromEntries(Object.entries(users).map(([name, user]) => [name, signAccessToken(user)]));

  category = await Category.create({ name: "Danh mục", slug: "danh-muc", createdBy: users.admin._id });
  subject = await Subject.create({ categoryId: category._id, categoryName: category.name, name: "Toán", slug: "toan", createdBy: users.admin._id });
  const course = await Course.create({ subjectId: subject._id, subjectName: subject.name, categoryId: category._id, categoryName: category.name, title: "Toán 8", slug: "toan-8", level: "BEGINNER", createdBy: users.admin._id });
  const start = new Date(Date.now() - 7 * 864e5);
  cls = await Class.create({
    courseId: course._id, courseTitle: course.title, categoryId: category._id, subjectId: subject._id, level: "BEGINNER",
    teacherId: users.teacher._id, teacherName: "GV", className: "Toán 8A", classType: "PAID", price: 200000,
    capacity: 10, enrollmentStart: start, enrollmentEnd: start, startDate: start, endDate: new Date(Date.now() + 30 * 864e5), status: "IN_PROGRESS",
  });
  session = await Session.create({
    classId: cls._id, className: cls.className, teacherId: users.teacher._id, title: "Phân tích đa thức", sessionNumber: 1,
    startDatetime: new Date(Date.now() - 2 * 36e5), endDatetime: new Date(Date.now() - 36e5), status: "COMPLETED",
  });
  await Enrollment.create({ classId: cls._id, courseId: course._id, teacherId: users.teacher._id, studentId: users.student._id,
    enrollmentStatus: "CONFIRMED", tuitionAmount: 200000, paymentSource: "DIRECT_PAYMENT" });
  await FamilyLink.create({ parentId: users.parent._id, studentId: users.student._id, status: "LINKED", inviteId: new mongoose.Types.ObjectId() });
});

afterAll(async () => {
  delete process.env.AI_ENABLED;
  await disconnectDB();
});

describe("switches and usage log", () => {
  test("an admin can switch a feature off; scheduled features start off", async () => {
    expect((await get("teacher", "/api/admin/ai/settings")).status).toBe(403);
    const settings = (await get("admin", "/api/admin/ai/settings")).body.data;
    expect(settings.mode).toBe("SANDBOX");
    expect(settings.features).toEqual(expect.arrayContaining([
      expect.objectContaining({ key: "lesson_draft", enabled: true }),
      expect.objectContaining({ key: "moderation", enabled: false, scheduled: true }),
    ]));

    expect((await patch("admin", "/api/admin/ai/features/lesson_draft", { enabled: false })).status).toBe(200);
    const res = await post("teacher", `/api/teacher/sessions/${session._id}/ai/lesson-draft`);
    expect(res.status).toBe(503);
    expect(res.body.error?.code || res.body.code).toBe("AI_FEATURE_DISABLED");
    expect((await patch("admin", "/api/admin/ai/features/nope", { enabled: false })).status).toBe(404);
    expect((await patch("admin", "/api/admin/ai/features/chat", { enabled: "no" })).status).toBe(400);
  });

  test("a Claude call is logged with tokens only, and usage adds up per feature", async () => {
    process.env.AI_ENABLED = "true";
    reply({ tomTat: "Nội dung riêng tư không được lưu" });
    expect((await post("teacher", `/api/teacher/sessions/${session._id}/ai/summary-draft`)).status).toBe(200);
    const logs = await AiUsageLog.find().lean();
    expect(logs).toEqual([expect.objectContaining({ feature: "session_summary", inputTokens: 120, outputTokens: 30, userId: users.teacher._id })]);
    expect(JSON.stringify(logs)).not.toContain("riêng tư");

    const report = (await get("admin", "/api/admin/ai/usage?days=7")).body.data;
    expect(report.items).toEqual([expect.objectContaining({ feature: "session_summary", calls: 1, inputTokens: 120 })]);
  });
});

describe("moderation job", () => {
  const seedContent = async () => {
    const conversation = await Conversation.create({ participantIds: [users.teacher._id, users.student._id] });
    const bad = await Message.create({ conversationId: conversation._id, senderId: users.teacher._id, content: "Cho thầy số điện thoại riêng nhé" });
    await Message.create({ conversationId: conversation._id, senderId: users.student._id, content: "Dạ bài 3 em chưa hiểu" });
    return bad;
  };

  test("does nothing while switched off, and never sends content from before it was switched on", async () => {
    process.env.AI_ENABLED = "true";
    await seedContent();
    expect(await aiJobs.runModeration()).toEqual({ skipped: true });
    await switchOn("moderation");
    expect(await aiJobs.runModeration()).toEqual({ scanned: 0, flagged: 0 });
    expect(Anthropic.requests).toHaveLength(0);
  });

  test("flags only the items the model points at, once, and an admin can hide the message", async () => {
    process.env.AI_ENABLED = "true";
    await switchOn("moderation");
    await AiSetting.updateOne({ _id: "system" }, { $set: { moderationCursor: { messages: new Date(0), reviews: new Date(0) } } });
    const bad = await seedContent();
    reply({ items: [
      { id: "m0", category: "KEO_RA_NGOAI_NEN_TANG", severity: "CAO", reason: "Xin số điện thoại riêng của học viên" },
      { id: "m99", category: "KHAC", severity: "THAP", reason: "bịa" },
    ] });
    expect(await aiJobs.runModeration()).toEqual({ scanned: 2, flagged: 1 });
    expect(lastPrompt()).not.toContain(String(bad._id));
    expect(lastPrompt()).toContain("TEACHER");

    reply({ items: [] });
    expect(await aiJobs.runModeration()).toEqual({ scanned: 0, flagged: 0 }); // cursor moved on

    const flags = (await get("admin", "/api/admin/ai/flags")).body.data;
    expect(flags.items).toEqual([expect.objectContaining({ sourceType: "MESSAGE", severity: "CAO", excerpt: "Cho thầy số điện thoại riêng nhé" })]);
    expect((await patch("admin", `/api/admin/ai/flags/${flags.items[0].id}`, { status: "RESOLVED", hide: true })).status).toBe(200);
    expect((await Message.findById(bad._id)).isDeleted).toBe(true);
    expect((await patch("admin", `/api/admin/ai/flags/${flags.items[0].id}`, { status: "DISMISSED" })).status).toBe(409);
  });

  test("a refused or malformed batch is skipped so the queue keeps moving", async () => {
    process.env.AI_ENABLED = "true";
    await switchOn("moderation");
    await AiSetting.updateOne({ _id: "system" }, { $set: { moderationCursor: { messages: new Date(0), reviews: new Date(0) } } });
    await seedContent();
    reply({ items: [{ id: "m0" }] }); // well-formed JSON, wrong shape
    Anthropic.replies[0].stop_reason = "max_tokens";
    expect(await aiJobs.runModeration()).toEqual({ scanned: 2, flagged: 0 });
    expect(await aiJobs.runModeration()).toEqual({ scanned: 0, flagged: 0 });
    expect(Anthropic.requests).toHaveLength(1);
  });

  test("a flagged review is hidden through the review service", async () => {
    const enrollment = await Enrollment.findOne({ studentId: users.student._id });
    const review = await Review.create({ enrollmentId: enrollment._id, studentId: users.student._id, teacherId: users.teacher._id, classId: cls._id, rating: 1, comment: "x" });
    const flag = await AiFlag.create({ sourceType: "REVIEW", sourceId: review._id, category: "NGON_TU_KHONG_PHU_HOP", severity: "TRUNG_BINH", reason: "r" });
    expect((await patch("admin", `/api/admin/ai/flags/${flag._id}`, { status: "RESOLVED", hide: true, note: "Lời lẽ xúc phạm" })).status).toBe(200);
    expect(await Review.findById(review._id).lean()).toMatchObject({ isHidden: true, hideReason: "Lời lẽ xúc phạm" });
  });
});

describe("parent digest and sponsor thanks", () => {
  test("a parent gets one digest per week and the child's name never reaches the AI", async () => {
    process.env.AI_ENABLED = "true";
    await switchOn("parent_digest");
    reply({ banTin: "Tuần này con học đều." });
    const now = new Date();
    expect(await aiJobs.runParentDigest(now)).toEqual({ sent: 1 });
    expect(lastPrompt()).not.toContain("Bí Mật");
    const digest = await Notification.findOne({ type: "AI_PARENT_DIGEST" }).lean();
    expect(digest).toMatchObject({ content: "Tuần này con học đều." });
    expect(String(digest.userId)).toBe(String(users.parent._id));
    expect(await aiJobs.runParentDigest(now)).toEqual({ sent: 0 });
  });

  test("a refused digest is skipped for this run and retried by the next one", async () => {
    process.env.AI_ENABLED = "true";
    await switchOn("parent_digest");
    Anthropic.replies.push({ stop_reason: "refusal", model: "claude-opus-5-5", usage, content: [] });
    const now = new Date();
    expect(await aiJobs.runParentDigest(now)).toEqual({ sent: 0 });
    reply({ banTin: "Tuần này con học đều." });
    expect(await aiJobs.runParentDigest(now)).toEqual({ sent: 1 });
  });

  test("a sponsor is thanked once per completed contribution", async () => {
    process.env.AI_ENABLED = "true";
    await switchOn("sponsor_thanks");
    const contribution = await SponsorContribution.create({ campaignId: new mongoose.Types.ObjectId(), sponsorId: users.sponsor._id,
      amount: mongoose.Types.Decimal128.fromString("500000"), contributionStatus: "COMPLETED", completedAt: new Date(), paymentReference: "ref-1" });
    await SponsorContribution.create({ campaignId: contribution.campaignId, sponsorId: null,
      amount: mongoose.Types.Decimal128.fromString("100000"), contributionStatus: "COMPLETED", completedAt: new Date(), paymentReference: "ref-2" });
    reply({ items: [{ id: "c0", loiCamOn: "Cảm ơn bạn đã ủng hộ 500.000 VNĐ." }, { id: "c7", loiCamOn: "bịa" }] });
    expect(await aiJobs.runSponsorThanks()).toEqual({ sent: 1 });
    expect(await Notification.countDocuments({ type: "AI_SPONSOR_THANKS", userId: users.sponsor._id })).toBe(1);
    expect(await aiJobs.runSponsorThanks()).toEqual({ sent: 0 });
    expect(Anthropic.requests).toHaveLength(1);
  });
});

describe("chat: admin tools and hand-off", () => {
  test("the admin overview tool leaves finance out", async () => {
    jest.spyOn(adminService, "getDashboard").mockResolvedValue({ users: { total: 3 }, pending: { reports: 7 }, training: {}, scholarship: {}, finance: { revenue: 999 } });
    const result = await aiChat.runTool({ id: users.admin.id, role: "ADMIN" }, { id: "t1", type: "tool_use", name: "xem_tong_quan_he_thong", input: {} });
    expect(result.content).toContain("\"reports\":7");
    expect(result.content).not.toContain("999");
  });

  test("a user reviews the summary, sends it, and gets the admin's reply", async () => {
    const history = [{ role: "user", content: "Tôi chuyển khoản rồi mà chưa vào lớp được" }, { role: "assistant", content: "Bạn liên hệ trung tâm nhé." }];
    const draft = await post("parent", "/api/ai/chat/handoff-draft", { messages: history });
    expect(draft.status).toBe(200);
    expect(draft.body.data.tomTat).toContain("chưa vào lớp");
    expect((await post("admin", "/api/ai/chat/handoff-draft", { messages: history })).status).toBe(403);

    expect((await post("parent", "/api/ai/chat/handoff", { summary: "" })).status).toBe(400);
    const sent = await post("parent", "/api/ai/chat/handoff", { summary: "Tôi đã chuyển khoản nhưng con chưa vào lớp được." });
    expect(sent.status).toBe(201);
    expect(await Notification.countDocuments({ type: "AI_HANDOFF", userId: users.admin._id })).toBe(1);

    const queue = (await get("admin", "/api/admin/ai/handoffs")).body.data;
    expect(queue.items).toEqual([expect.objectContaining({ userEmail: "parent@test.com", role: "PARENT", status: "OPEN" })]);
    expect((await patch("admin", `/api/admin/ai/handoffs/${sent.body.data.id}`, { reply: "Trung tâm đã kích hoạt lớp cho con." })).status).toBe(200);
    expect(await Notification.findOne({ type: "AI_HANDOFF_REPLY" }).lean()).toMatchObject({ content: "Trung tâm đã kích hoạt lớp cho con." });
    expect((await patch("admin", `/api/admin/ai/handoffs/${sent.body.data.id}`, { reply: "lần hai" })).status).toBe(404);
  });

  test("a user cannot pile up open hand-offs", async () => {
    for (let i = 0; i < 3; i++) await AiHandoff.create({ userId: users.student._id, role: "STUDENT", summary: `s${i}` });
    expect((await post("student", "/api/ai/chat/handoff", { summary: "thêm" })).status).toBe(429);
  });
});

describe("one-shot helpers", () => {
  test("course comment AI and direct send are blocked before the last session is completed", async () => {
    process.env.AI_ENABLED = "true";
    const scheduled = await Session.create({
      classId: cls._id, className: cls.className, teacherId: users.teacher._id, title: "Buổi tiếp theo", sessionNumber: 2,
      startDatetime: new Date(Date.now() + 86_400_000), endDatetime: new Date(Date.now() + 90_000_000), status: "SCHEDULED",
    });
    const url = (who) => `/api/teacher/classes/${cls._id}/students/${users.student._id}/${who}`;
    reply({ academicResult: "Đã hoàn thành nội dung được giao.", strengths: "", improvements: "", nextSteps: "" });
    const earlyDraft = await post("teacher", url("ai/comment-draft"), { notes: "chăm chỉ" });
    expect(earlyDraft.status).toBe(409);
    expect(earlyDraft.body.code).toBe("CLASS_PROGRAM_NOT_COMPLETE");
    expect(earlyDraft.body.details).toMatchObject({ completedCount: 1, totalCount: 2 });
    expect(Anthropic.requests).toHaveLength(0);
    const earlySend = await post("teacher", url("comment"), { text: "Nhận xét sớm" });
    expect(earlySend.status).toBe(409);
    expect(await Notification.countDocuments({ type: "COURSE_COMMENT" })).toBe(0);

    await Session.updateOne({ _id: scheduled._id }, { $set: { status: "COMPLETED", actualEndAt: new Date() } });
    const readyDraft = await post("teacher", url("ai/comment-draft"), { notes: "chăm chỉ" });
    expect(readyDraft.status).toBe(200);
    expect(Anthropic.requests).toHaveLength(1);
  });

  test("end-of-course comment: own class only, no student name sent, delivered once to student and parent", async () => {
    const url = (who) => `/api/teacher/classes/${cls._id}/students/${users.student._id}/${who}`;
    expect((await post("otherTeacher", url("ai/comment-draft"))).status).toBe(404);

    process.env.AI_ENABLED = "true";
    reply({ academicResult: "Đã hoàn thành nội dung được giao.", strengths: "", improvements: "", nextSteps: "" });
    const draft = await post("teacher", url("ai/comment-draft"), { notes: "chăm chỉ" });
    expect(draft.status).toBe(200);
    expect(lastPrompt()).not.toContain("Bí Mật");

    expect((await post("teacher", url("comment"), { text: "Em tiến bộ rõ." })).status).toBe(200);
    const recipients = (await Notification.find({ type: "COURSE_COMMENT" }).lean()).map((n) => String(n.userId)).sort();
    expect(recipients).toEqual([String(users.student._id), String(users.parent._id)].sort());
    expect((await post("teacher", url("comment"), { text: "lại" })).status).toBe(409);
  });

  test("incident reading and proposal review are admin-only and 404 on unknown ids", async () => {
    const incident = await TeacherIncidentReport.create({ sessionId: session._id, classId: cls._id, teacherId: users.teacher._id,
      incidentType: "INTERNET_FAILURE", description: "Mạng nhà bị mất lúc 19:10", requestedAction: "EXCUSE_INTERRUPTION",
      evidenceFiles: [{ storageKey: "secret/key.png" }] });
    expect((await post("teacher", `/api/admin/incident-reports/${incident._id}/ai/read`)).status).toBe(403);
    expect((await post("admin", `/api/admin/incident-reports/${new mongoose.Types.ObjectId()}/ai/read`)).status).toBe(404);
    process.env.AI_ENABLED = "true";
    reply({ tomTat: "t", phanLoai: "MANG", dongThoiGian: [], diemChuaKhop: [], canHoiThem: [] });
    const read = await post("admin", `/api/admin/incident-reports/${incident._id}/ai/read`);
    expect(read.status).toBe(200);
    expect(read.body.data.phanLoai).toBe("MANG");
    expect(lastPrompt()).not.toContain("secret/key.png");

    const proposal = await CourseProposal.create({ teacherId: users.teacher._id, categoryId: category._id, subjectId: subject._id, title: "Hình học 8",
      syllabusDraft: { summary: "s", units: [{ unitOrder: 1, title: "Tam giác" }] } });
    reply({ tomTat: "ok", tieuChi: [], gopYChoGiaoVien: [] });
    expect((await post("admin", `/api/admin/course-proposals/${proposal._id}/ai/review`)).status).toBe(200);
    expect(lastPrompt()).toContain("Tam giác");
  });

  test("CSV mapping sends headers only and keeps each column at most once", async () => {
    expect((await post("student", "/api/verifier/nominations/ai/csv-mapping", { headers: ["a"] })).status).toBe(403);
    await expect(aiAssist.mapNominationCsv(users.admin._id, [])).rejects.toMatchObject({ statusCode: 400 });

    process.env.AI_ENABLED = "true";
    reply({ items: [
      { header: "Họ và tên", column: "fullName" }, { header: "Tên HS", column: "fullName" }, { header: "Ghi chú", column: "BO_QUA" },
    ] });
    const result = await aiAssist.mapNominationCsv(users.admin._id, ["Họ và tên", "Tên HS", "Ghi chú", "SĐT"]);
    expect(result.items).toEqual([
      { header: "Họ và tên", column: "fullName" }, { header: "Tên HS", column: null }, { header: "Ghi chú", column: null }, { header: "SĐT", column: null },
    ]);
  });
});
