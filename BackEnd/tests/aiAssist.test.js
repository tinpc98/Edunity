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
const { User, Category, Subject, Course, Class, Session, Enrollment, FamilyLink, Notification, Report, SyllabusVersion, CurriculumUnit } = require("../src/models");
const campaignTransparencyService = require("../src/services/campaignTransparencyService");
const { signAccessToken } = require("../src/utils/jwt");
const { hashPassword } = require("../src/utils/password");
const { connectDB, disconnectDB, clearDB, syncIndexes } = require("./helpers/db");

let users, tokens, cls, session;
const as = (name) => ({ Authorization: `Bearer ${tokens[name]}` });
const post = (name, url, body = {}) => request(app).post(url).set(as(name)).send(body);
const reply = (json, stop_reason = "end_turn") => Anthropic.replies.push({ stop_reason, content: [{ type: "text", text: JSON.stringify(json) }] });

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
  for (const [name, role] of [["admin", "ADMIN"], ["teacher", "TEACHER"], ["otherTeacher", "TEACHER"], ["student", "STUDENT"], ["parent", "PARENT"]]) {
    users[name] = await User.create({ email: `${name}@test.com`, passwordHash: hashPassword("password123"), role });
  }
  tokens = Object.fromEntries(Object.entries(users).map(([name, user]) => [name, signAccessToken(user)]));

  const category = await Category.create({ name: "Danh mục", slug: "danh-muc", createdBy: users.admin._id });
  const subject = await Subject.create({ categoryId: category._id, categoryName: category.name, name: "Toán", slug: "toan", createdBy: users.admin._id });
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

describe("teacher drafts", () => {
  test("a teacher gets a lesson plan draft for their own session only", async () => {
    const own = await post("teacher", `/api/teacher/sessions/${session._id}/ai/lesson-draft`);
    expect(own.status).toBe(200);
    expect(own.body.data).toEqual(expect.objectContaining({ mucTieu: expect.any(Array), hoatDong: expect.any(Array) }));

    expect((await post("otherTeacher", `/api/teacher/sessions/${session._id}/ai/lesson-draft`)).status).toBe(404);
    expect((await post("student", `/api/teacher/sessions/${session._id}/ai/lesson-draft`)).status).toBe(403);
  });

  test("lesson plan uses the selected unit on the class snapshot without sending the teacher's free-text draft", async () => {
    const version = await SyllabusVersion.create({ courseId: cls.courseId, versionNumber: 1, title: "Đề cương lớp", status: "PUBLISHED", createdBy: users.admin._id });
    const common = { courseId: cls.courseId, syllabusVersionId: version._id, createdBy: users.admin._id };
    await CurriculumUnit.create({ ...common, unitOrder: 1, title: "Chuyên đề theo thứ tự cũ" });
    const selected = await CurriculumUnit.create({ ...common, unitOrder: 2, chapter: "Chương đã chọn", title: "Chuyên đề đã gắn" });
    await Class.updateOne({ _id: cls._id }, { syllabusVersionId: version._id });
    await Session.updateOne({ _id: session._id }, { learningDraft: { curriculumUnitId: selected._id, content: "Lời ghi riêng của giáo viên" } });
    process.env.AI_ENABLED = "true";
    reply({ mucTieu: ["Mục tiêu"], hoatDong: [], cauHoi: [], baiTapVeNha: [] });
    await post("teacher", `/api/teacher/sessions/${session._id}/ai/lesson-draft`).expect(200);
    const prompt = JSON.stringify(Anthropic.requests[0].messages);
    expect(prompt).toContain("Chuyên đề đã gắn");
    expect(prompt).toContain("Chương đã chọn");
    expect(prompt).not.toContain("Chuyên đề theo thứ tự cũ");
    expect(prompt).not.toContain("Lời ghi riêng của giáo viên");
  });

  test("a summary is only drafted for a finished session", async () => {
    await Session.updateOne({ _id: session._id }, { status: "SCHEDULED" });
    expect((await post("teacher", `/api/teacher/sessions/${session._id}/ai/summary-draft`)).status).toBe(409);
    await Session.updateOne({ _id: session._id }, { status: "COMPLETED" });
    const res = await post("teacher", `/api/teacher/sessions/${session._id}/ai/summary-draft`, { notes: "Ôn hằng đẳng thức" });
    expect(res.status).toBe(200);
    expect(res.body.data.tomTat).toContain("Ôn hằng đẳng thức");
  });

  test("the approved summary reaches enrolled students and their parents, once", async () => {
    const url = `/api/teacher/sessions/${session._id}/summary`;
    expect((await post("teacher", url, { text: "" })).status).toBe(400);
    const sent = await post("teacher", url, { text: "Hôm nay lớp học phân tích đa thức." });
    expect(sent.status).toBe(200);
    expect(sent.body.data).toEqual({ sentTo: 1 });
    const recipients = (await Notification.find({ type: "SESSION_SUMMARY" }).lean()).map((n) => String(n.userId)).sort();
    expect(recipients).toEqual([String(users.student._id), String(users.parent._id)].sort());

    expect((await post("teacher", url, { text: "Gửi lại" })).status).toBe(409);
  });
});

describe("admin helpers", () => {
  test("only an admin may use them", async () => {
    expect((await post("teacher", `/api/admin/classes/${cls._id}/ai/quality-review`)).status).toBe(403);
    expect((await post("teacher", "/api/admin/reports/ai/triage")).status).toBe(403);
  });

  test("class quality review returns a flag level", async () => {
    const res = await post("admin", `/api/admin/classes/${cls._id}/ai/quality-review`);
    expect(res.status).toBe(200);
    expect(res.body.data).toEqual(expect.objectContaining({ mucDo: "ON_DINH", vanDe: [] }));
    expect((await post("admin", `/api/admin/classes/${new mongoose.Types.ObjectId()}/ai/quality-review`)).status).toBe(404);
  });

  test("triage keeps only ids that are really in the queue", async () => {
    expect((await post("admin", "/api/admin/reports/ai/triage")).body.data).toEqual({ items: [] });

    const report = await Report.create({ reporterId: users.student._id, classId: cls._id, type: "TEACHING_QUALITY", description: "Giáo viên nói lời khó nghe" });
    process.env.AI_ENABLED = "true";
    reply({ items: [
      { id: String(report._id), mucDoKhan: "CAO", nhom: "Ứng xử", lyDo: "Có thể là quấy rối" },
      { id: String(new mongoose.Types.ObjectId()), mucDoKhan: "THAP", nhom: "x", lyDo: "bịa" },
    ] });
    const res = await post("admin", "/api/admin/reports/ai/triage");
    expect(res.status).toBe(200);
    expect(res.body.data.items).toEqual([expect.objectContaining({
      id: String(report._id), mucDoKhan: "CAO", lyDo: "Có thể là quấy rối", type: "TEACHING_QUALITY", excerpt: "Giáo viên nói lời khó nghe",
    })]);
    expect(Anthropic.requests[0].output_config.format.type).toBe("json_schema");
  });

  test("the transparency draft never sends beneficiaries to the AI", async () => {
    jest.spyOn(campaignTransparencyService, "getAdminTransparency").mockResolvedValue({
      campaign: { id: "c1", title: "Học bổng 2026", status: "ACTIVE" },
      liveFinancial: { fundedAmount: 5000000, snapshotDate: new Date() },
      liveProgress: { totalApplications: 3 },
      schoolSummary: [{ schoolName: "THCS A", studentCount: 2 }],
      recipientPreview: [{ fullName: "Nguyễn Văn Bí Mật" }],
    });
    process.env.AI_ENABLED = "true";
    reply({ summaryContent: "Đã nhận 5.000.000 VNĐ", communityMessage: "Cảm ơn" });
    const res = await post("admin", "/api/admin/campaigns/c1/transparency/ai-draft");
    expect(res.status).toBe(200);
    expect(res.body.data.summaryContent).toBe("Đã nhận 5.000.000 VNĐ");
    expect(JSON.stringify(Anthropic.requests[0])).not.toContain("Bí Mật");
  });

  test("a refusal or a cut-off answer is reported, not returned as a draft", async () => {
    process.env.AI_ENABLED = "true";
    Anthropic.replies.push({ stop_reason: "refusal", content: [] });
    expect((await post("admin", `/api/admin/classes/${cls._id}/ai/quality-review`)).status).toBe(422);
    reply({ mucDo: "ON_DINH" }, "max_tokens");
    expect((await post("admin", `/api/admin/classes/${cls._id}/ai/quality-review`)).status).toBe(502);
  });

  test("through a compatible provider (DeepSeek) the schema goes in the prompt and fenced JSON is accepted", async () => {
    process.env.AI_ENABLED = "true";
    process.env.ANTHROPIC_BASE_URL = "https://api.deepseek.com/anthropic";
    try {
      const fenced = (text) => Anthropic.replies.push({ stop_reason: "end_turn", content: [{ type: "text", text }] });
      fenced('```json\n{"mucDo":"ON_DINH","tomTat":"Ổn","vanDe":[]}\n```');
      const res = await post("admin", `/api/admin/classes/${cls._id}/ai/quality-review`);
      expect(res.status).toBe(200);
      expect(res.body.data.mucDo).toBe("ON_DINH");
      const sent = Anthropic.requests[0];
      expect(sent.output_config).toEqual({ effort: "medium" });
      expect(sent.fallbacks).toBeUndefined();
      expect(sent.system).toContain("JSON Schema");

      fenced("Xin lỗi, tôi không chắc.");
      expect((await post("admin", `/api/admin/classes/${cls._id}/ai/quality-review`)).status).toBe(502);
      fenced('{"tomTat":"thiếu mucDo"}');
      expect((await post("admin", `/api/admin/classes/${cls._id}/ai/quality-review`)).status).toBe(502);
      fenced('{"mucDo":"on_dinh","tomTat":"enum sai","vanDe":[]}');
      expect((await post("admin", `/api/admin/classes/${cls._id}/ai/quality-review`)).status).toBe(502);
      fenced('{"mucDo":"ON_DINH","tomTat":"mục thiếu trường","vanDe":[{"vanDe":"x"}]}');
      expect((await post("admin", `/api/admin/classes/${cls._id}/ai/quality-review`)).status).toBe(502);
    } finally {
      delete process.env.ANTHROPIC_BASE_URL;
    }
  });
});
