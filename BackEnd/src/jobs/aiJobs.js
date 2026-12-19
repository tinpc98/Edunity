const cron = require("node-cron");
const { runExclusive } = require("./jobLock");
const { runModeration, runParentDigest, runSponsorThanks } = require("../services/aiJobService");

// Each run checks its own on/off switch (Admin > AI), so the schedules can stay registered
const schedule = (expression, name, ttlMs, task) => cron.schedule(expression, () => {
  runExclusive(name, ttlMs, task, undefined, { heartbeatIntervalMs: 60 * 1000 })
    .catch((error) => console.error(`[${name}] failed:`, error.message));
}, { timezone: "Asia/Ho_Chi_Minh" });

const startAiJobs = () => {
  schedule("*/15 * * * *", "aiModeration", 10 * 60 * 1000, () => runModeration());
  schedule("*/30 * * * *", "aiSponsorThanks", 10 * 60 * 1000, () => runSponsorThanks());
  schedule("0 17-22 * * 0", "aiParentDigest", 50 * 60 * 1000, () => runParentDigest()); // Sunday evening, in hourly slices
  console.log("AI jobs scheduled (each runs only when switched on).");
};

module.exports = { startAiJobs };
