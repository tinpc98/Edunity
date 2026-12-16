const mongoose = require("mongoose");
const fs = require("node:fs/promises");
const path = require("node:path");
const { randomBytes } = require("node:crypto");
const models = require("../src/models");
const links = require("../src/services/parentPhoneLinkService");
const auth = require("../src/services/parentPhoneAuthService");
const otp = require("../src/services/parentOtpService");
const { runOutbox } = require("../src/services/parentNotificationService");
const provider = require("../src/services/parentDeliveryProvider");
const { hashPasswordAsync, verifyPasswordAsync } = require("../src/utils/password");

const GROUP = "PARENT_PHONE_OTP_V1";
const cases = [
  { test: "offline", phone: "+84987000271", names: ["Demo Nhận Tin Qua Điện Thoại"], target: "ACTIVE" },
  { test: "otp", phone: "+84987000272", names: ["Demo Đăng Nhập OTP"], target: "ACTIVE", activate: true },
  { test: "password", phone: "+84987000273", names: ["Demo Hai Con Thứ Nhất", "Demo Hai Con Thứ Hai"], target: "ACTIVE", activate: true, password: true },
  { test: "pending", phone: "+84987000274", names: ["Demo Đang Chờ"], target: "PENDING_VERIFICATION" },
  { test: "rejected", phone: "+84987000275", names: ["Demo Đã Từ Chối"], target: "REJECTED" },
];
const emailFor = (scenario, index) => `parent-phone-${scenario.test}-${index + 1}@edunity.example`;

function config() {
  if (process.env.NODE_ENV !== "development") throw new Error("Demo requires NODE_ENV=development.");
  const uri = new URL(process.env.PARENT_PHONE_DEMO_URI || "invalid");
  const db = uri.pathname.slice(1);
  if (uri.protocol !== "mongodb:" || !["127.0.0.1", "localhost"].includes(uri.hostname) || !uri.port ||
      uri.username || uri.password || uri.search || !/^edunity_dev_parent_[a-z0-9_]+$/.test(db)) {
    throw new Error("Use a dedicated local database named edunity_dev_parent_<suffix>.");
  }
  uri.searchParams.set("directConnection", "true");
  const root = path.join(__dirname, "../storage/parent-phone-demo", db);
  return { uri: uri.toString(), db, root };
}

async function credential(root) {
  const file = path.join(root, "demo.password");
  await fs.mkdir(root, { recursive: true, mode: 0o700 });
  try { await fs.writeFile(file, randomBytes(24).toString("base64url"), { flag: "wx", mode: 0o600 }); }
  catch (error) { if (error.code !== "EEXIST") throw error; }
  return { password: (await fs.readFile(file, "utf8")).trim(), file };
}

async function localCode(phone, kind) {
  const files = await fs.readdir(provider.inboxDir());
  const rows = await Promise.all(files.filter((file) => file.endsWith(".json")).map(async (file) =>
    JSON.parse(await fs.readFile(path.join(provider.inboxDir(), file), "utf8"))));
  const result = rows.filter((row) => row.phone === phone && row.event === kind).sort((a, b) => b.sentAt.localeCompare(a.sentAt))[0];
  const code = result?.text.match(/\b\d{6}\b/)?.[0];
  if (!code) throw new Error("Demo sandbox did not deliver a code.");
  return code;
}

async function inspect(scenario) {
  const users = await models.User.find({ email: { $in: scenario.names.map((_, i) => emailFor(scenario, i)) } })
    .select("+demoGroup").lean();
  if (users.some((user) => user.role !== "STUDENT" || user.demoGroup !== GROUP)) throw new Error("A demo email is already in use.");
  const contact = await models.ParentContact.findOne({ phoneHash: otp.phoneHash(scenario.phone) }).select("+demoGroup").lean();
  const edges = contact ? await models.ParentPhoneLink.find({ contactId: contact._id }).select("+nonce +demoGroup").lean() : [];
  const ids = new Set(users.map(({ _id }) => String(_id)));
  if (edges.some((row) => !ids.has(String(row.studentId))) || (contact && !edges.length && contact.demoGroup !== GROUP)) {
    throw new Error("A demo phone is already in use.");
  }
  return { contact, edges, users };
}

async function provision(scenario, password) {
  const current = await inspect(scenario);
  const passwordHash = await hashPasswordAsync(password);
  for (const [index, name] of scenario.names.entries()) {
    const email = emailFor(scenario, index);
    const existing = current.users.find((user) => user.email === email);
    if (existing) {
      if (!await verifyPasswordAsync(password, existing.passwordHash)) throw new Error("Existing demo password differs.");
      continue;
    }
    await links.registerStudent({ email, role: "STUDENT", status: "ACTIVE", passwordHash, demoGroup: GROUP,
      studentProfile: { fullName: name } }, { schoolGrade: 8, dateOfBirth: "2012-01-01",
      parent: { phone: scenario.phone, relationship: "GUARDIAN" } }, password);
  }
  const { contact, edges } = await inspect(scenario);
  await models.ParentContact.updateOne({ _id: contact._id, demoGroup: { $exists: false } }, { $set: { demoGroup: GROUP } });
  await models.ParentPhoneLink.updateMany({ _id: { $in: edges.map(({ _id }) => _id) }, demoGroup: { $exists: false } }, { $set: { demoGroup: GROUP } });
  for (const row of edges) {
    if (row.status === scenario.target) continue;
    if (row.status !== "PENDING_VERIFICATION") throw new Error("A demo link has a different current state.");
    const token = links.invitationToken(row.nonce);
    const challenge = await links.requestInvitationOtp(token, "isolated-demo");
    const code = await localCode(scenario.phone, "PARENT_LINK_CONFIRMATION");
    const { proof } = await links.verifyInvitation(token, { challengeId: challenge.challengeId, code });
    await links.decideInvitation(token, { proof, notifications: true }, scenario.target === "ACTIVE");
  }
  const activatedParent = contact.parentUserId ? await models.User.findById(contact.parentUserId).lean() : null;
  if (scenario.activate && (!activatedParent || (scenario.password && !activatedParent.passwordHash))) {
    const challenge = await auth.requestLogin({ phone: scenario.phone }, "isolated-demo");
    const code = await localCode(scenario.phone, "PARENT_LOGIN");
    const { user, setupProof } = await auth.verifyLogin({ phone: scenario.phone, challengeId: challenge.challengeId, code });
    await models.User.updateOne({ _id: user._id, phoneContactId: contact._id }, { $set: { demoGroup: GROUP } });
    if (scenario.password) await auth.setupPassword(String(user._id), { proof: setupProof, password });
  }
}

async function report() {
  const out = [];
  for (const scenario of cases) {
    const { contact, edges } = await inspect(scenario);
    const user = contact?.parentUserId ? await models.User.findById(contact.parentUserId).select("passwordHash role").lean() : null;
    const verified = edges.length === scenario.names.length && edges.every(({ status }) => status === scenario.target) &&
      Boolean(user) === Boolean(scenario.activate) && Boolean(user?.passwordHash) === Boolean(scenario.password);
    out.push({ scenario: scenario.test, phone: scenario.phone, students: scenario.names.map((_, i) => emailFor(scenario, i)),
      account: contact?.accountStatus || null, links: edges.map(({ status }) => status), verified });
  }
  return out;
}

async function main() {
  const mode = process.argv[2] || "plan";
  if (!["plan", "seed", "verify"].includes(mode)) throw new Error("Use plan, seed or verify.");
  const { uri, db, root } = config();
  process.env.PARENT_NOTIFICATION_MODE = "local";
  process.env.PARENT_LOCAL_INBOX_DIR = path.join(root, "inbox");
  const origin = new URL(process.env.PARENT_PHONE_DEMO_ORIGIN || "http://127.0.0.1:4181");
  if (origin.protocol !== "http:" || origin.username || origin.password ||
      !["127.0.0.1", "localhost"].includes(origin.hostname) || origin.pathname !== "/" || origin.search || origin.hash) {
    throw new Error("The phone demo requires a loopback frontend origin.");
  }
  process.env.PARENT_INVITE_BASE_URL = origin.origin;
  await mongoose.connect(uri, { autoIndex: false, autoCreate: false, serverSelectionTimeoutMS: 5000 });
  try {
    if (mongoose.connection.name !== db) throw new Error("Unexpected demo database.");
    let passwordFile;
    if (mode === "seed") {
      provider.assertAvailable();
      const hello = await mongoose.connection.db.admin().command({ hello: 1 });
      if (!hello.setName) throw new Error("Parent demo activation requires a local MongoDB replica set.");
      for (const Model of [models.User, models.ParentContact, models.ParentPhoneLink, models.ParentOtp, models.ParentPhoneQuota,
        models.ParentNotificationOutbox, models.FamilyInvite, models.FamilyLink]) await Model.createIndexes();
      const saved = await credential(root);
      passwordFile = saved.file;
      for (const scenario of cases) await provision(scenario, saved.password);
      await runOutbox();
    }
    const scenarios = await report();
    console.log(JSON.stringify({ mode, database: db, group: GROUP, passwordFile, scenarios }, null, 2));
    if (mode !== "plan" && scenarios.some((row) => !row.verified)) process.exitCode = 1;
  } finally { await mongoose.disconnect(); }
}

main().catch((error) => {
  console.error(error.name.startsWith("Mongo") ? `MongoDB operation failed (${error.code || error.name}).` : error.message);
  process.exitCode = 1;
});
