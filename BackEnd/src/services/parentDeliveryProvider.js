const fs = require("node:fs/promises");
const { openSync, writeSync, closeSync, constants } = require("node:fs");
const path = require("node:path");
const { randomUUID } = require("node:crypto");
const { connection } = require("mongoose");
const { AppError } = require("../utils/errors");
const { isParentDemoDatabase } = require("../config/env");
const sms = require("./smsService");
const { ParentPhoneQuota } = require("../models/parentRegistrationModels");

const mode = () => process.env.PARENT_NOTIFICATION_MODE || "off";
const local = () => process.env.NODE_ENV === "test"
  ? ["127.0.0.1", "localhost", "::1"].includes(connection.host)
  : process.env.NODE_ENV === "development" && isParentDemoDatabase(connection.host, connection.name);
const usesLocalDevelopmentInbox = () => process.env.NODE_ENV === "development" && mode() === "local" && local();
const usesLocalTerminal = () => process.env.NODE_ENV === "development" && process.stdout.isTTY === true;
const unavailable = () => new AppError("Dịch vụ tin nhắn chưa sẵn sàng. Vui lòng liên hệ Edunity.", "PARENT_DELIVERY_UNAVAILABLE", 503);
const inboxDir = () => path.resolve(process.env.PARENT_LOCAL_INBOX_DIR || path.join(__dirname, "../../storage/parent-phone-inbox"));

function assertAvailable() {
  if (mode() === "local" && local()) return;
  if (mode() === "twilio" && process.env.NODE_ENV !== "test" && process.env.PARENT_SMS_ENABLED === "true" &&
      /^AC[a-fA-F0-9]{32}$/.test(process.env.TWILIO_ACCOUNT_SID || "") &&
      process.env.TWILIO_AUTH_TOKEN && process.env.TWILIO_FROM_NUMBER) return;
  throw unavailable();
}

function sendTerminalLoginCode(phone, code) {
  if (!usesLocalTerminal()) throw unavailable();
  // Write to the interactive console device so the code is not captured in redirected application logs.
  const device = process.platform === "win32" ? "\\\\.\\CONOUT$" : "/dev/tty";
  const terminal = openSync(device, constants.O_WRONLY);
  try {
    writeSync(terminal, `\n[Edunity OTP · số cuối ${phone.slice(-4)}] ${code}\n`);
  } finally {
    closeSync(terminal);
  }
}

async function sendSms(phone, text, event) {
  assertAvailable();
  if (mode() === "twilio") {
    const window = Math.floor(Date.now() / 86_400_000);
    const expiresAt = new Date((window + 1) * 86_400_000);
    const configured = Number(process.env.PARENT_SMS_DAILY_LIMIT) || 250;
    const limit = Math.min(Math.max(Math.floor(configured), 1), 10_000);
    try {
      await ParentPhoneQuota.updateOne({ _id: `sms-budget:${window}`, count: { $lt: limit } },
        { $inc: { count: 1 }, $setOnInsert: { expiresAt } }, { upsert: true });
    } catch (error) {
      if (error.code === 11000) throw new AppError("Đã đến giới hạn tin nhắn trong ngày.", "PARENT_SMS_BUDGET_LIMIT", 429);
      throw error;
    }
    return sms.sendText(phone, text);
  }
  const messageId = randomUUID();
  await fs.mkdir(inboxDir(), { recursive: true, mode: 0o700 });
  await fs.writeFile(path.join(inboxDir(), `${messageId}.json`),
    JSON.stringify({ phone, text, event, sentAt: new Date() }), { mode: 0o600, flag: "wx" });
  return { messageId };
}

function webUrl(pathname, fragment) {
  let url;
  try { url = new URL(pathname, process.env.PARENT_INVITE_BASE_URL); } catch { throw unavailable(); }
  if (url.username || url.password || (url.protocol !== "https:" &&
      !(url.protocol === "http:" && local() && ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname)))) throw unavailable();
  if (fragment) url.hash = fragment;
  return url.toString();
}

module.exports = { assertAvailable, sendSms, webUrl, inboxDir, usesLocalDevelopmentInbox, usesLocalTerminal, sendTerminalLoginCode };
