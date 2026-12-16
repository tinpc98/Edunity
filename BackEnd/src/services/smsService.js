const { connection } = require("mongoose");
const { AppError } = require("../utils/errors");

const LOCAL_OTP_DATABASE = "edunity_family_otp_demo";
let localDemoEnabled = false;
const canUseLocalDemo = () => process.env.NODE_ENV === "development" &&
  connection.readyState === 1 && connection.host === "127.0.0.1" && connection.name === LOCAL_OTP_DATABASE;
const workspaceSandboxEnabled = () => process.env.NODE_ENV === "development" && process.env.FAMILY_OTP_MODE === "sandbox";
const useSandboxDelivery = (sandbox) => sandbox ? workspaceSandboxEnabled() : localDemoEnabled && canUseLocalDemo();

function enableLocalOtpDemo() {
  if (!canUseLocalDemo()) throw new Error("Local OTP requires the isolated demo database on 127.0.0.1.");
  localDemoEnabled = true;
}

const assertConfiguration = (sandbox = false) => {
  if (useSandboxDelivery(sandbox)) return;
  if (sandbox) throw new AppError("OTP sandbox chỉ khả dụng ở local.", "SMS_CONFIGURATION_MISSING", 503);
  const missing = ["TWILIO_ACCOUNT_SID", "TWILIO_AUTH_TOKEN", "TWILIO_FROM_NUMBER"].filter((key) => !process.env[key]);
  if (missing.length) {
    throw new AppError(`Thiếu cấu hình gửi SMS: ${missing.join(", ")}.`, "SMS_CONFIGURATION_MISSING", 503);
  }
};

async function sendOtp(phone, code, sandbox = false) {
  assertConfiguration(sandbox);
  if (useSandboxDelivery(sandbox)) return { sent: true, demoCode: code };
  try {
    await sendText(phone, `Ma xac thuc Edunity: ${code}. Ma co hieu luc trong 5 phut.`, false);
  } catch {
    throw new AppError("Nhà cung cấp SMS không gửi được mã. Hãy thử lại sau.", "SMS_DELIVERY_FAILED", 502);
  }
  return { sent: true };
}

async function sendText(phone, body, requireReceipt = true) {
  const accountSid = process.env.TWILIO_ACCOUNT_SID;
  const authToken = process.env.TWILIO_AUTH_TOKEN;
  const form = new URLSearchParams({
    To: phone,
    From: process.env.TWILIO_FROM_NUMBER,
    Body: body,
  });
  let response;
  try {
    response = await fetch(`https://api.twilio.com/2010-04-01/Accounts/${accountSid}/Messages.json`, {
      method: "POST",
      signal: AbortSignal.timeout(10_000),
      headers: {
        Authorization: `Basic ${Buffer.from(`${accountSid}:${authToken}`).toString("base64")}`,
        "Content-Type": "application/x-www-form-urlencoded",
      },
      body: form,
    });
  } catch {
    throw new AppError("Chưa xác định được kết quả gửi SMS.", "SMS_DELIVERY_UNCERTAIN", 502);
  }
  if (!response.ok) {
    const code = response.status === 429 ? "SMS_PROVIDER_THROTTLED" :
      response.status >= 500 ? "SMS_DELIVERY_UNCERTAIN" : "SMS_DELIVERY_FAILED";
    throw new AppError("Nhà cung cấp SMS chưa gửi được tin nhắn.", code, 502);
  }
  if (!requireReceipt) return { sent: true };
  const receipt = await response.json().catch(() => null);
  if (!receipt?.sid) throw new AppError("Chưa xác định được kết quả gửi SMS.", "SMS_DELIVERY_UNCERTAIN", 502);
  return { messageId: receipt.sid };
}

module.exports = { assertConfiguration, sendOtp, sendText, enableLocalOtpDemo, workspaceSandboxEnabled, LOCAL_OTP_DATABASE };
