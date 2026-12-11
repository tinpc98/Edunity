/**
 * Claude API port shared by every AI feature, same mode rule as ocrProvider:
 *  - AI_ENABLED=true -> Claude API (ANTHROPIC_API_KEY; model from AI_MODEL)
 *  - development/test otherwise -> SANDBOX: each feature supplies a canned answer, no network, no cost
 *  - production without AI_ENABLED -> 503
 * AI output is always a suggestion for a person to check: no caller may approve, pay or publish from it.
 */
const Anthropic = require("@anthropic-ai/sdk");
const { AppError } = require("../utils/errors");

const SANDBOX_ENVS = ["development", "test"];

const isRealEnabled = () => String(process.env.AI_ENABLED || "").trim().toLowerCase() === "true";
const getMode = () => (isRealEnabled() ? "CLAUDE" : SANDBOX_ENVS.includes(process.env.NODE_ENV) ? "SANDBOX" : null);
const model = () => process.env.AI_MODEL || "claude-opus-5-5";

let client = null;
const getClient = () => (client ||= new Anthropic()); // reads ANTHROPIC_API_KEY

// A declined request is retried server-side on the model Anthropic recommends for that category
const FALLBACK = { betas: ["server-side-fallback-2026-07-01"], fallbacks: "default" };

const assertAvailable = () => {
  if (!getMode()) throw new AppError("Trợ lý AI chưa được bật", "AI_UNAVAILABLE", 503);
};

/** One request whose answer is JSON in the shape of `schema` (structured outputs). */
const generateJson = async ({ system, prompt, schema, sandbox }) => {
  assertAvailable();
  if (getMode() === "SANDBOX") return sandbox();
  let message;
  try {
    message = await getClient().beta.messages.create({
      model: model(),
      max_tokens: 8000,
      ...FALLBACK,
      output_config: { effort: "medium", format: { type: "json_schema", schema } },
      system,
      messages: [{ role: "user", content: prompt }],
    });
  } catch (error) {
    if (!(error instanceof Anthropic.APIError)) throw error;
    console.error("AI request failed:", error.status, error.message);
    throw new AppError("Trợ lý AI tạm thời không phản hồi, vui lòng thử lại sau", "AI_UNAVAILABLE", 503);
  }
  if (message.stop_reason === "refusal") throw new AppError("AI từ chối xử lý nội dung này", "AI_REFUSED", 422);
  const text = message.content.filter((block) => block.type === "text").at(-1)?.text;
  if (message.stop_reason === "max_tokens" || !text) {
    throw new AppError("AI trả về kết quả chưa đầy đủ, vui lòng thử lại", "AI_INCOMPLETE", 502);
  }
  return JSON.parse(text);
};

module.exports = { FALLBACK, getMode, model, getClient, assertAvailable, generateJson };
