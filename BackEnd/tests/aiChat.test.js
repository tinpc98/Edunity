// Scripted stand-in for the Claude API: each stream() call plays the next scripted turn
jest.mock("@anthropic-ai/sdk", () => {
  const actual = jest.requireActual("@anthropic-ai/sdk");
  const script = [];
  const requests = [];
  class FakeAnthropic {
    constructor() {
      this.beta = { messages: { stream: (body) => {
        requests.push(JSON.parse(JSON.stringify(body)));
        const turn = script.shift();
        return { on: (event, callback) => { if (event === "text" && turn.text) callback(turn.text); }, finalMessage: async () => turn.message };
      } } };
    }
  }
  return Object.assign(FakeAnthropic, { APIError: actual.APIError, RateLimitError: actual.RateLimitError, script, requests });
});

const request = require("supertest");
const Anthropic = require("@anthropic-ai/sdk");
const app = require("../src/app");
const { User } = require("../src/models");
const { signAccessToken } = require("../src/utils/jwt");
const { hashPassword } = require("../src/utils/password");
const ai = require("../src/services/aiChatService");
const { connectDB, disconnectDB, clearDB, syncIndexes } = require("./helpers/db");

const users = {};
const tokens = {};
const chat = (name, messages) => request(app).post("/api/ai/chat").set("Authorization", `Bearer ${tokens[name]}`).send({ messages });
const events = (res) => res.text.split("\n\n").filter(Boolean).map((chunk) => JSON.parse(chunk.replace(/^data: /, "")));
const toolUse = (id, name, input = {}) => ({ type: "tool_use", id, name, input });

beforeAll(async () => {
  await connectDB();
  await syncIndexes();
});

beforeEach(async () => {
  await clearDB();
  delete process.env.AI_ENABLED;
  Anthropic.script.length = 0;
  Anthropic.requests.length = 0;
  for (const role of ["STUDENT", "PARENT", "ADMIN", "VERIFIER"]) {
    const name = role.toLowerCase();
    users[name] = await User.create({ email: `${name}@test.com`, passwordHash: hashPassword("password123"), role });
    tokens[name] = signAccessToken(users[name]);
  }
});

afterAll(async () => {
  delete process.env.AI_ENABLED;
  await disconnectDB();
});

describe("POST /api/ai/chat", () => {
  test("sandbox mode streams a canned reply without calling the API", async () => {
    const res = await chat("student", [{ role: "user", content: "Lịch học tuần này?" }]);
    expect(res.status).toBe(200);
    expect(res.headers["content-type"]).toMatch(/text\/event-stream/);
    const list = events(res);
    expect(list[0]).toMatchObject({ type: "text" });
    expect(list[0].text).toContain("[SANDBOX]");
    expect(list.at(-1)).toEqual({ type: "done" });
    expect(Anthropic.requests).toHaveLength(0);
  });

  test("rejects roles without a chat box and malformed history", async () => {
    expect((await chat("verifier", [{ role: "user", content: "hi" }])).status).toBe(403);
    expect((await chat("student", [])).status).toBe(400);
    expect((await chat("student", [{ role: "assistant", content: "hi" }])).status).toBe(400);
    expect((await chat("student", [{ role: "user", content: "a" }, { role: "assistant", content: "b" }])).status).toBe(400);
    expect((await chat("student", [{ role: "user", content: "x".repeat(2001) }])).status).toBe(400);
  });

  test("is unavailable in production unless AI_ENABLED", async () => {
    const env = process.env.NODE_ENV;
    process.env.NODE_ENV = "production";
    try {
      await expect(ai.assertAvailable()).rejects.toMatchObject({ statusCode: 503 });
    } finally {
      process.env.NODE_ENV = env;
    }
  });
});

describe("tools only read the signed-in user's own data", () => {
  test("a parent cannot read the schedule of a child that is not linked", async () => {
    const result = await ai.runTool({ id: users.parent.id, role: "PARENT" },
      toolUse("t1", "xem_lich_hoc_cua_con", { studentId: users.student.id }));
    expect(result).toMatchObject({ tool_use_id: "t1", is_error: true });
  });

  test("a tool from another role is refused", async () => {
    const result = await ai.runTool({ id: users.student.id, role: "STUDENT" }, toolUse("t2", "xem_danh_sach_con"));
    expect(result.is_error).toBe(true);
  });

  test("the class finder returns open classes from the existing ranking, readable and without internal scores", async () => {
    jest.spyOn(require("../src/services/classRecommendationService"), "rankEligibleClasses").mockResolvedValue([{
      cls: { _id: "c1", className: "Toán 8A", courseTitle: "Toán 8", gradeLevel: "GRADE_8", teacherName: "Cô Lan", classType: "PAID",
        price: 300000, capacity: 10, schedule: [{ dayOfWeek: 1, startTime: "19:00", endTime: "20:30" }] },
      reputation: { ratingAverage: 4.6, ratingCount: 12 }, confirmedCount: 7, recommendationScore: 88,
    }]);
    const result = await ai.runTool({ id: users.parent.id, role: "PARENT" }, toolUse("t4", "tim_lop_phu_hop"));
    const [item] = JSON.parse(result.content);
    expect(item).toMatchObject({ classId: "c1", hocPhiVND: 300000, lich: ["Thứ hai 19:00-20:30"], conCho: 3, danhGiaGiaoVien: "4.6/5 (12 lượt)" });
    expect(result.content).not.toContain("recommendationScore");
    jest.restoreAllMocks();
  });

  test("a student's enrollments come back as plain data", async () => {
    const result = await ai.runTool({ id: users.student.id, role: "STUDENT" }, toolUse("t3", "xem_lop_da_dang_ky"));
    expect(result.is_error).toBeUndefined();
    expect(JSON.parse(result.content)).toEqual({ total: 0, items: [] });
  });
});

describe("Claude mode tool loop", () => {
  beforeEach(() => { process.env.AI_ENABLED = "true"; });

  test("runs the requested tool, sends its result back and streams the answer", async () => {
    Anthropic.script.push(
      { message: { stop_reason: "tool_use", content: [{ type: "thinking", thinking: "", signature: "s" }, toolUse("call-1", "xem_lop_da_dang_ky")] } },
      { text: "Bạn chưa đăng ký lớp nào.", message: { stop_reason: "end_turn", content: [{ type: "text", text: "Bạn chưa đăng ký lớp nào." }] } },
    );
    const list = events(await chat("student", [{ role: "user", content: "Mình học lớp nào?" }]));

    expect(list).toEqual([
      { type: "tool", name: "xem_lop_da_dang_ky" },
      { type: "text", text: "Bạn chưa đăng ký lớp nào." },
      { type: "done" },
    ]);
    const [first, second] = Anthropic.requests;
    expect(first.tools.map((tool) => tool.name)).toEqual(["tim_lop_phu_hop", "xem_lop_da_dang_ky", "xem_lich_hoc_sap_toi"]);
    expect(first.fallbacks).toBe("default");
    expect(second.messages[1]).toMatchObject({ role: "assistant" });
    expect(second.messages[1].content[0].type).toBe("thinking"); // thinking blocks are replayed unchanged
    expect(second.messages[2].content).toEqual([{ type: "tool_result", tool_use_id: "call-1", content: JSON.stringify({ total: 0, items: [] }) }]);
  });

  test("after a server-side fallback, tool calls the declined model made are dropped, not run", async () => {
    Anthropic.script.push(
      { message: { stop_reason: "tool_use", content: [
        toolUse("declined", "xem_lich_hoc_sap_toi"),
        { type: "fallback", from: { model: "a" }, to: { model: "b" } },
        toolUse("kept", "xem_lop_da_dang_ky"),
      ] } },
      { message: { stop_reason: "end_turn", content: [{ type: "text", text: "Xong" }] } },
    );
    const list = events(await chat("student", [{ role: "user", content: "?" }]));

    expect(list.filter((event) => event.type === "tool")).toEqual([{ type: "tool", name: "xem_lop_da_dang_ky" }]);
    const replayed = Anthropic.requests[1].messages[1].content;
    expect(replayed.map((block) => block.id || block.type)).toEqual(["fallback", "kept"]);
  });

  test("a refusal ends the turn without running tools", async () => {
    Anthropic.script.push({ message: { stop_reason: "refusal", content: [toolUse("x", "xem_lop_da_dang_ky")] } });
    const list = events(await chat("student", [{ role: "user", content: "?" }]));
    expect(list).toEqual([{ type: "refusal" }, { type: "done" }]);
    expect(Anthropic.requests).toHaveLength(1);
  });

  test("a failure mid-turn becomes an error event, not a crash", async () => {
    Anthropic.script.push({}); // no message: the loop throws while reading it
    jest.spyOn(console, "error").mockImplementation(() => {});
    const list = events(await chat("student", [{ role: "user", content: "?" }]));
    expect(list).toEqual([expect.objectContaining({ type: "error" }), { type: "done" }]);
  });

  test("blocks student AI chat while an AssessmentAttempt is IN_PROGRESS", async () => {
    const mongoose = require("mongoose");
    const { AssessmentAttempt } = require("../src/models");
    const attempt = await AssessmentAttempt.create({
      assessmentId: new mongoose.Types.ObjectId(),
      classId: new mongoose.Types.ObjectId(),
      studentId: users.student._id,
      enrollmentId: new mongoose.Types.ObjectId(),
      attemptNumber: 1,
      startedAt: new Date(),
      serverExpiresAt: new Date(Date.now() + 600_000),
      maxScoreSnapshot: 10,
      status: "IN_PROGRESS",
    });
    const res = await chat("student", [{ role: "user", content: "Giải giúp câu 1" }]);
    expect(res.status).toBe(403);
    expect(res.body.code).toBe("AI_BLOCKED_DURING_ASSESSMENT");
    await AssessmentAttempt.deleteOne({ _id: attempt._id });
  });
});
