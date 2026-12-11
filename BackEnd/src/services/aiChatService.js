/**
 * Edunity assistant (AI chat). Mode (Claude / SANDBOX / off) comes from aiProvider.
 * The assistant only reads: every tool calls an existing service with the signed-in user's own id,
 * so what it can see is decided by the same checks as the REST endpoints, never by the model.
 */
const Anthropic = require("@anthropic-ai/sdk");
const { AppError } = require("../utils/errors");
const { validationError, parsePaging } = require("../utils/http");
const { RULES, POLICY, ROLE_GUIDES } = require("./aiChatKnowledge");
const { FALLBACK, getMode, model, getClient, assertAvailable } = require("./aiProvider");
const { assertPermission } = require("./rolePermissionService");
const studentService = require("./studentService");
const enrollmentService = require("./enrollmentService");
const familyLinkService = require("./familyLinkService");
const teacherClassService = require("./teacherClassService");
const contributionService = require("./contributionService");
const classRecommendationService = require("./classRecommendationService");

const CHAT_ROLES = ["STUDENT", "PARENT", "TEACHER", "SPONSOR"];
const MAX_MESSAGES = 20;
const MAX_MESSAGE_CHARS = 2000;
const MAX_TOOL_ROUNDS = 4;
const MAX_CLASS_CANDIDATES = 40;
const TIMEZONE = "Asia/Ho_Chi_Minh";

/** History comes from the browser: plain text turns only, user first and last, alternating. */
const validateMessages = (messages) => {
  if (!Array.isArray(messages) || !messages.length || messages.length > MAX_MESSAGES) {
    throw validationError(`messages must hold 1 to ${MAX_MESSAGES} turns`);
  }
  if (messages.length % 2 === 0) throw validationError("the last message must be from the user");
  return messages.map((item, index) => {
    const role = index % 2 === 0 ? "user" : "assistant";
    if (!item || item.role !== role) throw validationError("messages must alternate user/assistant, starting with user");
    if (typeof item.content !== "string" || !item.content.trim() || item.content.length > MAX_MESSAGE_CHARS) {
      throw validationError(`each message must be 1 to ${MAX_MESSAGE_CHARS} characters`);
    }
    return { role, content: item.content };
  });
};

// ---------- Tools (phase 2): read-only, scoped to the signed-in user ----------

const vnTime = (value) => (value ? new Date(value).toLocaleString("vi-VN", {
  timeZone: TIMEZONE, weekday: "long", day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit",
}) : null);
const vnDate = (value) => (value ? new Date(value).toLocaleDateString("vi-VN", { timeZone: TIMEZONE }) : null);
const money = (value) => (value == null ? null : Number(String(value)));
const NO_INPUT = { type: "object", properties: {}, additionalProperties: false };
const WEEKDAYS = ["Chủ nhật", "Thứ hai", "Thứ ba", "Thứ tư", "Thứ năm", "Thứ sáu", "Thứ bảy"];

// Open classes anyone may enroll in, in the existing ranking order; the model only picks among them and explains
const findClassesTool = {
  name: "tim_lop_phu_hop",
  description: "Danh sách các lớp đang mở tuyển sinh (đã xếp theo mức đề xuất của Edunity). Dùng khi người dùng muốn tìm lớp; chọn vài lớp hợp nhất với nhu cầu và giải thích vì sao.",
  input_schema: NO_INPUT,
  run: async () => {
    const ranked = await classRecommendationService.rankEligibleClasses({});
    return ranked.slice(0, MAX_CLASS_CANDIDATES).map(({ cls, reputation, confirmedCount }) => ({
      classId: String(cls._id),
      lop: cls.className,
      khoaHoc: cls.courseTitle,
      khoi: cls.gradeLevel ?? null,
      trinhDo: cls.level ?? null,
      giaoVien: cls.teacherName,
      danhGiaGiaoVien: reputation.ratingCount ? `${reputation.ratingAverage}/5 (${reputation.ratingCount} lượt)` : "chưa có",
      hocPhiVND: cls.classType === "FREE" ? 0 : money(cls.price),
      lich: (cls.schedule || []).map((slot) => `${WEEKDAYS[slot.dayOfWeek]} ${slot.startTime}-${slot.endTime}`),
      khaiGiang: vnDate(cls.startDate),
      hanDangKy: vnDate(cls.enrollmentEnd),
      conCho: confirmedCount == null ? null : Math.max(0, cls.capacity - confirmedCount),
    }));
  },
};

const TOOLS = {
  STUDENT: [
    findClassesTool,
    {
      name: "xem_lop_da_dang_ky",
      description: "Danh sách lớp học viên đã đăng ký, kèm trạng thái đăng ký và buổi học kế tiếp.",
      input_schema: NO_INPUT,
      run: async (user) => {
        const { items, total } = await enrollmentService.getMyEnrollments(user.id, 1, 20, true);
        return {
          total,
          items: items.map((item) => ({
            classId: item.class?.id ?? null,
            lop: item.class?.className ?? null,
            khoaHoc: item.class?.courseTitle ?? null,
            giaoVien: item.class?.teacherName ?? null,
            trangThaiDangKy: item.enrollmentStatus,
            trangThaiLop: item.class?.status ?? null,
            batDau: vnDate(item.class?.startDate),
            ketThuc: vnDate(item.class?.endDate),
            buoiKeTiep: vnTime(item.nextSession?.startDatetime),
          })),
        };
      },
    },
    {
      name: "xem_lich_hoc_sap_toi",
      description: "Các buổi học trong 14 ngày tới của học viên (chỉ các lớp đã xác nhận đăng ký). Dùng xem_lop_da_dang_ky để biết tên lớp theo classId.",
      input_schema: NO_INPUT,
      run: async (user) => {
        const sessions = await studentService.getMySessions(user.id);
        return sessions.slice(0, 30).map((s) => ({
          classId: String(s.classId),
          buoi: s.sessionNumber ?? null,
          tieuDe: s.title ?? null,
          batDau: vnTime(s.startDatetime),
          ketThuc: vnTime(s.endDatetime),
          trangThai: s.status,
          coTheVaoLop: Boolean(s.canJoin),
        }));
      },
    },
  ],
  PARENT: [
    findClassesTool,
    {
      name: "xem_danh_sach_con",
      description: "Danh sách con đã liên kết (hoặc đang chờ liên kết) với tài khoản phụ huynh, kèm mã học viên.",
      input_schema: NO_INPUT,
      run: async (user) => {
        const links = await familyLinkService.list({ id: user.id, role: "PARENT" });
        return links.map((link) => ({
          studentId: link.student?.id ? String(link.student.id) : null,
          hoTen: link.student?.fullName || null,
          trangThaiLienKet: link.status,
        }));
      },
    },
    {
      name: "xem_lich_hoc_cua_con",
      description: "Các buổi học sắp tới của một người con đã liên kết. studentId lấy từ xem_danh_sach_con.",
      input_schema: {
        type: "object",
        properties: { studentId: { type: "string", description: "Mã học viên của con, lấy từ xem_danh_sach_con" } },
        required: ["studentId"],
        additionalProperties: false,
      },
      run: async (user, input) => {
        await assertPermission("parent.children", user.role); // same gate as GET /parent/children/:id/schedule
        if (typeof input?.studentId !== "string") throw validationError("studentId is required");
        const { student, items, total } = await familyLinkService.childSchedule(user.id, input.studentId, parsePaging({ pageSize: 30 }));
        return {
          hoTen: student?.fullName || null,
          total,
          items: items.map((s) => ({
            lop: s.className, khoaHoc: s.courseTitle, buoi: s.sessionNumber ?? null, tieuDe: s.title ?? null,
            batDau: vnTime(s.startDatetime), ketThuc: vnTime(s.endDatetime), trangThai: s.status,
          })),
        };
      },
    },
  ],
  TEACHER: [
    {
      name: "xem_lop_dang_day",
      description: "Danh sách lớp do giáo viên phụ trách, kèm trạng thái, thời gian và sĩ số.",
      input_schema: NO_INPUT,
      run: async (user) => {
        const { items, total } = await teacherClassService.listMyClasses(user.id, {}, parsePaging({ pageSize: 50 }));
        return {
          total,
          items: items.map((c) => ({
            lop: c.className, khoaHoc: c.courseTitle ?? null, trangThai: c.status,
            batDau: vnDate(c.startDate), ketThuc: vnDate(c.endDate), siSo: c.enrolledCount ?? null, toiDa: c.capacity ?? null,
          })),
        };
      },
    },
  ],
  SPONSOR: [
    {
      name: "xem_dong_gop_cua_toi",
      description: "Lịch sử đóng góp gần đây của nhà tài trợ và tổng số tiền đã đóng góp thành công.",
      input_schema: NO_INPUT,
      run: async (user) => {
        await assertPermission("sponsor.contributions", user.role); // same gate as GET /sponsor/contributions
        const result = await contributionService.getMyContributions(user.id, {}, parsePaging({ pageSize: 30 }));
        return {
          tongDaDongGopVND: money(result.totalContributed),
          items: result.items.map((c) => ({
            chuongTrinh: c.campaignTitle, soTienVND: money(c.amount), trangThai: c.contributionStatus, thoiGian: vnTime(c.contributedAt),
          })),
        };
      },
    },
  ],
};

/** Runs one tool call for `user`; always returns a tool_result block, never throws. */
const runTool = async (user, call) => {
  const tool = (TOOLS[user.role] || []).find((item) => item.name === call.name);
  const result = (content, isError = false) => ({
    type: "tool_result", tool_use_id: call.id, content: typeof content === "string" ? content : JSON.stringify(content),
    ...(isError && { is_error: true }),
  });
  if (!tool) return result(`Công cụ ${call.name} không dùng được cho vai trò này`, true);
  try {
    return result(await tool.run(user, call.input || {}));
  } catch (error) {
    if (error instanceof AppError) return result(error.rawMessage || error.message, true);
    console.error("AI chat tool failed:", call.name, error.message);
    return result("Không tra cứu được dữ liệu lúc này", true);
  }
};

// ---------- Conversation ----------

const systemPrompt = (role) => [
  { type: "text", text: `${RULES}\n\n${POLICY}` },
  { type: "text", text: `${ROLE_GUIDES[role]}\nHôm nay là ${new Date().toLocaleDateString("vi-VN", { timeZone: TIMEZONE, weekday: "long", day: "2-digit", month: "2-digit", year: "numeric" })}.` },
];

// After a mid-output server-side fallback, the declined model's thinking/tool calls before the boundary are not replayed
const REPLAY_BEFORE_FALLBACK = ["thinking", "redacted_thinking", "tool_use", "server_tool_use"];
const replayable = (content) => {
  const boundary = content.map((block) => block.type).lastIndexOf("fallback");
  return content.filter((block, index) => index > boundary || !REPLAY_BEFORE_FALLBACK.includes(block.type));
};

const sandboxReply = (user, messages, send) => {
  const tools = (TOOLS[user.role] || []).map((tool) => tool.name).join(", ");
  send({ type: "text", text: `[SANDBOX] Trợ lý AI đang chạy chế độ thử nghiệm (chưa bật AI_ENABLED). Bạn vừa hỏi: "${messages.at(-1).content.slice(0, 200)}". Công cụ của vai trò ${user.role}: ${tools}.` });
};

/**
 * Streams one assistant turn to `send` ({type:"text"|"tool"|"refusal"|"error"}). Never throws:
 * the HTTP response is already a stream, so failures become an "error" event.
 */
const streamChat = async (user, messages, send, signal) => {
  try {
    if (getMode() === "SANDBOX") return sandboxReply(user, messages, send);
    const tools = TOOLS[user.role] || [];
    const conversation = [...messages];
    for (let round = 0; ; round++) {
      const stream = getClient().beta.messages.stream({
        model: model(),
        max_tokens: 4096,
        ...FALLBACK,
        output_config: { effort: "low" }, // short support answers, not hard reasoning
        cache_control: { type: "ephemeral" },
        system: systemPrompt(user.role),
        tools: tools.map(({ run, ...definition }) => definition),
        messages: conversation,
      }, { signal });
      stream.on("text", (text) => send({ type: "text", text }));
      const message = await stream.finalMessage();

      if (message.stop_reason === "refusal") return send({ type: "refusal" });
      const content = replayable(message.content);
      const calls = content.filter((block) => block.type === "tool_use");
      // end_turn, or max_tokens (a cut-off tool input must never run)
      if (message.stop_reason !== "tool_use" || !calls.length) return;
      if (round >= MAX_TOOL_ROUNDS) return send({ type: "text", text: "\n\nMình chưa tra cứu xong, bạn hỏi cụ thể hơn giúp mình nhé." });

      conversation.push({ role: "assistant", content });
      const results = [];
      for (const call of calls) {
        send({ type: "tool", name: call.name });
        results.push(await runTool(user, call));
      }
      conversation.push({ role: "user", content: results });
    }
  } catch (error) {
    if (signal?.aborted) return; // the browser closed the chat
    if (error instanceof Anthropic.RateLimitError) {
      send({ type: "error", message: "Trợ lý AI đang quá tải, bạn thử lại sau ít phút nhé." });
    } else {
      console.error("AI chat failed:", error instanceof Anthropic.APIError ? `${error.status} ${error.message}` : error.message);
      send({ type: "error", message: "Trợ lý AI tạm thời không trả lời được, bạn thử lại sau nhé." });
    }
  }
};

module.exports = { CHAT_ROLES, getMode, assertAvailable, validateMessages, streamChat, runTool, TOOLS };
