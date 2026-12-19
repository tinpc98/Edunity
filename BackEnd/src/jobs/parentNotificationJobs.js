const cron = require("node-cron");
const { runExclusive } = require("./jobLock");
const { collectRecent, queueWeekly, runOutbox } = require("../services/parentNotificationService");

function startParentNotificationJobs() {
  const options = { timezone: "Asia/Ho_Chi_Minh" };
  const wrap = (name, task) => () => runExclusive(name, 5 * 60_000, task, undefined, { heartbeatIntervalMs: 60_000 })
    .catch((error) => console.error(`[${name}] ${error.code || error.name}`));
  cron.schedule("* * * * *", wrap("parentPhoneOutbox", () => runOutbox()), options);
  if (process.env.PARENT_LEARNING_NOTIFICATIONS_ENABLED !== "true") return;
  cron.schedule("*/5 * * * *", wrap("parentPhoneLearningEvents", () => collectRecent()), options);
  const weekly = process.env.PARENT_WEEKLY_CRON || "0 20 * * 0";
  cron.schedule(cron.validate(weekly) ? weekly : "0 20 * * 0", wrap("parentPhoneWeeklyReport", () => queueWeekly()), options);
}

module.exports = { startParentNotificationJobs };
