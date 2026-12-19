const crypto = require("node:crypto");
const fs = require("node:fs/promises");
const path = require("node:path");
const { pathToFileURL } = require("node:url");
const express = require("express");
const mongoose = require("mongoose");
const { MongoMemoryReplSet } = require("mongodb-memory-server");

const backend = path.resolve(__dirname, "..");
const frontend = path.resolve(backend, "../FrontEnd");
const demoRoot = path.join(backend, "storage");
const port = Number(process.argv[2] || 4188);
const host = "127.0.0.1";

async function seedDemo() {
  const { User } = require("../src/models");
  const { hashPassword } = require("../src/utils/password");
  const family = require("../src/services/familyLinkService");
  const verification = require("../src/services/familyRefundVerificationService");
  const storage = require("../src/services/storageService");
  const { seedGuardian, parentName, phone, identityImage } = require("../tests/helpers/familyVerificationFixtures");
  const password = "Demo-" + crypto.randomBytes(8).toString("hex");
  const passwordHash = hashPassword(password);
  const parent = await User.create({ role: "PARENT", email: "parent@otp.demo.test", passwordHash, parentProfile: { fullName: parentName } });
  const student = await User.create({ role: "STUDENT", email: "student@otp.demo.test", passwordHash,
    studentProfile: { fullName: "Học sinh Demo OTP" } });
  const admin = await User.create({ role: "ADMIN", email: "admin@otp.demo.test", passwordHash });
  const invite = await family.createInvite(parent.id);
  const link = await family.sendRequest(student.id, { code: invite.code, parentId: parent.id });
  await family.respond(parent.id, link.id, "LINKED");
  await seedGuardian(student.id);
  const front = await storage.savePrivateFile(parent.id, "FAMILY_REFUND_IDENTITY",
    { originalname: "mau-mat-truoc.png", mimetype: "image/png", buffer: identityImage });
  const back = await storage.savePrivateFile(parent.id, "FAMILY_REFUND_IDENTITY",
    { originalname: "mau-mat-sau.png", mimetype: "image/png", buffer: identityImage });
  const { revision } = await verification.parentStatus(parent.id, student.id);
  await verification.saveDraft(parent.id, student.id, {
    fullName: parentName, phone, relationship: "MOTHER", frontKey: front.storageKey, backKey: back.storageKey, revision,
  });
  return { parentEmail: parent.email, adminEmail: admin.email, password, studentId: student.id, linkId: String(link.id) };
}

async function main() {
  if (process.env.NODE_ENV === "production") throw new Error("Run this demo outside production.");
  if (!Number.isInteger(port) || port < 1024 || port > 65535) throw new Error("Choose a local port from 1024 to 65535.");
  await fs.mkdir(demoRoot, { recursive: true });
  const scratch = await fs.mkdtemp(path.join(demoRoot, "family-otp-demo-"));
  const site = path.join(scratch, "site");
  const dbPath = path.join(scratch, "mongo");
  const origin = `http://${host}:${port}`;
  let mongo;
  let server;
  const stop = () => server?.close();
  try {
    const vite = require.resolve("vite", { paths: [frontend] });
    const { build } = await import(pathToFileURL(vite).href);
    const originalDirectory = process.cwd();
    try {
      process.chdir(frontend);
      await build({ root: frontend, logLevel: "error", define: { "import.meta.env.VITE_API_BASE_URL": JSON.stringify("/api") },
        build: { outDir: site, emptyOutDir: true } });
    } finally {
      process.chdir(originalDirectory);
    }
    Object.assign(process.env, {
      NODE_ENV: "development", EDUNITY_RUNNING_SERVER: "true", STORAGE_DIR: path.join(scratch, "uploads"),
      PUBLIC_BASE_URL: origin, CORS_ORIGIN: origin, JWT_SECRET: crypto.randomBytes(32).toString("hex"),
      FILE_URL_SECRET: crypto.randomBytes(32).toString("hex"), PII_ENCRYPTION_KEY: crypto.randomBytes(32).toString("hex"),
    });
    const sms = require("../src/services/smsService");
    await fs.mkdir(dbPath);
    mongo = await MongoMemoryReplSet.create({
      replSet: { count: 1, ip: host, storageEngine: "wiredTiger" },
      instanceOpts: [{ ip: host, dbPath, tmpDir: scratch }],
      binary: { version: "7.0.14" },
    });
    await mongoose.connect(mongo.getUri(sms.LOCAL_OTP_DATABASE));
    sms.enableLocalOtpDemo();
    await require("../src/config/familyIndexes").initializeFamilyIndexes();
    const accounts = await seedDemo();
    const app = require("../src/app");
    const localApp = express();
    localApp.use((req, res, next) => req.path.startsWith("/api/") ? app(req, res, next) : next());
    localApp.use(express.static(site));
    localApp.get(/^(?!\/api\/).*/, (_req, res) => res.sendFile(path.join(site, "index.html")));
    await new Promise((resolve, reject) => {
      server = localApp.listen(port, host, resolve);
      server.once("error", reject);
    });
    process.once("SIGINT", stop);
    process.once("SIGTERM", stop);
    process.stdout.write(JSON.stringify({
      parent: `${origin}/login?redirect=/parent/children/${accounts.studentId}/refund-verification`,
      admin: `${origin}/login?redirect=/admin/family/${accounts.linkId}`,
      ...accounts,
    }) + "\n");
    await new Promise((resolve) => server.once("close", resolve));
  } finally {
    process.removeListener("SIGINT", stop);
    process.removeListener("SIGTERM", stop);
    if (server?.listening) await new Promise((resolve) => server.close(resolve));
    await mongoose.disconnect();
    if (mongo) await mongo.stop();
    if (path.dirname(scratch) === demoRoot && path.basename(scratch).startsWith("family-otp-demo-")) {
      await fs.rm(scratch, { recursive: true, force: true });
    }
  }
}

main().catch((error) => {
  process.stderr.write("Family OTP demo: " + error.message + "\n");
  process.exitCode = 1;
});
