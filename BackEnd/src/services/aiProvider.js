/**
 * Claude API port shared by every AI feature, same mode rule as ocrProvider:
 *  - AI_ENABLED=true -> Claude API (ANTHROPIC_API_KEY; model from AI_MODEL). With ANTHROPIC_BASE_URL set, the same
 *    Messages API is served by a compatible provider (DeepSeek: https://api.deepseek.com/anthropic)
 *  - development/test otherwise -> SANDBOX: each feature supplies a canned answer, no network, no cost
 *  - production without AI_ENABLED -> 503
 * On top of the mode, an admin can switch each feature off (AiSetting). Every Claude request is logged
 * as feature + model + token counts (AiUsageLog), never its content.
 * AI output is always a suggestion for a person to check: no caller may approve, pay or publish from it.
 */
const Anthropic = require("@anthropic-ai/sdk");
const { AppError } = require("../utils/errors");
const AiSetting = require("../models/AiSetting");
const AiUsageLog = require("../models/AiUsageLog");

const SANDBOX_ENVS = ["development", "test"];

const isRealEnabled = () => String(process.env.AI_ENABLED || "").trim().toLowerCase() === "true";
const getMode = () => (isRealEnabled() ? "CLAUDE" : SANDBOX_ENVS.includes(process.env.NODE_ENV) ? "SANDBOX" : null);
const model = () => process.env.AI_MODEL || "claude-opus-5-5";

let client = null;
const getClient = () => (client ||= new Anthropic()); // reads ANTHROPIC_API_KEY

// DeepSeek's Claude-compatible endpoint has neither structured outputs nor server-side fallback
const isClaude = () => !process.env.ANTHROPIC_BASE_URL;

// A declined request is retried server-side on the model Anthropic recommends for that category
const fallbackParams = () => (isClaude() ? { betas: ["server-side-fallback-2026-07-01"], fallbacks: "default" } : {});

// scheduled: runs from a cron job and costs money without anyone clicking, so it starts switched off
const FEATURES = {
  chat: { label: "Trợ lý chat (học viên, phụ huynh, giáo viên, nhà tài trợ)", defaultOn: true },
  admin_chat: { label: "Trợ lý dữ liệu cho Admin", defaultOn: true },
  chat_handoff: { label: "Tóm tắt cuộc trò chuyện khi chuyển cho trung tâm", defaultOn: true },
  lesson_draft: { label: "Soạn giáo án nháp", defaultOn: true },
  session_summary: { label: "Tóm tắt buổi học", defaultOn: true },
  course_comment: { label: "Nhận xét cuối khóa", defaultOn: true },
  transparency_draft: { label: "Nháp báo cáo minh bạch", defaultOn: true },
  class_quality: { label: "Rà soát chất lượng lớp", defaultOn: true },
  report_triage: { label: "Phân loại khiếu nại", defaultOn: true },
  incident_reading: { label: "Đọc báo cáo sự cố giảng dạy", defaultOn: true },
  proposal_review: { label: "Rà soát đề xuất khóa học", defaultOn: true },
  csv_mapping: { label: "Ghép cột file CSV đề cử học bổng", defaultOn: true },
  question_generation: { label: "AI tạo câu hỏi kiểm tra", defaultOn: true },
  moderation: { label: "Gắn cờ tin nhắn/đánh giá cần xem (chạy định kỳ)", defaultOn: false, scheduled: true },
  parent_digest: { label: "Bản tin tuần cho phụ huynh (chạy định kỳ)", defaultOn: false, scheduled: true },
  sponsor_thanks: { label: "Lời cảm ơn nhà tài trợ (chạy định kỳ)", defaultOn: false, scheduled: true },
};

const loadSettings = () => AiSetting.findById("system").lean();

const isFeatureEnabled = async (feature, settings) => {
  const value = (settings === undefined ? await loadSettings() : settings)?.features?.[feature];
  return typeof value === "boolean" ? value : Boolean(FEATURES[feature]?.defaultOn);
};

/** Throws 503 when AI is off for this server, or when an admin switched `feature` off. */
const assertAvailable = async (feature) => {
  if (!getMode()) throw new AppError("Trợ lý AI chưa được bật", "AI_UNAVAILABLE", 503);
  if (feature && !(await isFeatureEnabled(feature))) {
    throw new AppError("Tính năng AI này đang tạm tắt", "AI_FEATURE_DISABLED", 503);
  }
};

/** Logs token counts of one Claude response; a logging failure never breaks the feature. */
const recordUsage = (feature, userId, message) => {
  const usage = message?.usage;
  if (!usage) return Promise.resolve();
  return AiUsageLog.create({
    feature,
    model: message.model || model(),
    userId: userId || null,
    inputTokens: usage.input_tokens || 0,
    outputTokens: usage.output_tokens || 0,
    cacheReadTokens: usage.cache_read_input_tokens || 0,
    cacheWriteTokens: usage.cache_creation_input_tokens || 0,
  }).catch((error) => console.error("AI usage log failed:", error.message));
};

/** Without structured outputs the reply is plain text: strip a ```json fence and check it against the schema. */
const parseJsonText = (text, schema) => {
  let value;
  try {
    value = JSON.parse(text.trim().replace(/^```(?:json)?\s*|\s*```$/g, ""));
  } catch {
    return null;
  }
  return matchesSchema(value, schema) ? value : null;
};

/** The JSON Schema subset the AI features use: type, enum, required, properties, items. Extra keys are allowed. */
const matchesSchema = (value, schema) => {
  if (schema.enum && !schema.enum.includes(value)) return false;
  switch (schema.type) {
    case "object":
      return value !== null && typeof value === "object" && !Array.isArray(value)
        && (schema.required || []).every((key) => value[key] !== undefined)
        && Object.entries(schema.properties || {}).every(([key, sub]) => value[key] === undefined || matchesSchema(value[key], sub));
    case "array": return Array.isArray(value) && (!schema.items || value.every((item) => matchesSchema(item, schema.items)));
    case "string": return typeof value === "string";
    case "integer": return Number.isInteger(value);
    case "number": return typeof value === "number";
    case "boolean": return typeof value === "boolean";
    default: return true;
  }
};

/** One request whose answer is JSON in the shape of `schema` (structured outputs on Claude, prompted elsewhere). */
const generateJson = async ({ feature, userId = null, system, prompt, schema, sandbox }) => {
  await assertAvailable(feature);
  if (getMode() === "SANDBOX") return sandbox();
  const native = isClaude();
  let message;
  try {
    message = await getClient().beta.messages.create({
      model: model(),
      max_tokens: 8000,
      ...fallbackParams(),
      output_config: native ? { effort: "medium", format: { type: "json_schema", schema } } : { effort: "medium" },
      system: native ? system : `${system}\n\nChỉ trả lời bằng đúng một đối tượng JSON hợp lệ, không kèm chữ nào khác, theo JSON Schema sau:\n${JSON.stringify(schema)}`,
      messages: [{ role: "user", content: prompt }],
    });
  } catch (error) {
    if (!(error instanceof Anthropic.APIError)) throw error;
    console.error("AI request failed:", error.status, error.message);
    throw new AppError("Trợ lý AI tạm thời không phản hồi, vui lòng thử lại sau", "AI_UNAVAILABLE", 503);
  }
  await recordUsage(feature, userId, message);
  if (message.stop_reason === "refusal") throw new AppError("AI từ chối xử lý nội dung này", "AI_REFUSED", 422);
  const text = message.content.filter((block) => block.type === "text").at(-1)?.text;
  if (message.stop_reason === "max_tokens" || !text) {
    throw new AppError("AI trả về kết quả chưa đầy đủ, vui lòng thử lại", "AI_INCOMPLETE", 502);
  }
  if (native) return JSON.parse(text);
  const value = parseJsonText(text, schema);
  if (!value) throw new AppError("AI trả về kết quả chưa đầy đủ, vui lòng thử lại", "AI_INCOMPLETE", 502);
  return value;
};

module.exports = {
  fallbackParams, FEATURES, getMode, model, getClient, loadSettings, isFeatureEnabled, assertAvailable, recordUsage, generateJson,
};
