const cron = require("node-cron");
const { runExclusive } = require("./jobLock");
const { autoSubmitExpiredAttempts, autoPublishClosedAssessments } = require("../services/assessmentService");

let isRunning = false;

const runAssessmentAutoSubmitJob = async (now = new Date()) => {
  if (isRunning) return { skipped: true };
  isRunning = true;
  try {
    const submitted = await autoSubmitExpiredAttempts(now);
    const published = await autoPublishClosedAssessments(now);
    return { ...submitted, ...published };
  } finally {
    isRunning = false;
  }
};

const startAssessmentAutoSubmitJob = () => {
  // Run every minute to auto-submit expired IN_PROGRESS attempts under distributed JobLock
  cron.schedule("* * * * *", () => {
    runExclusive("assessment-auto-submit", 55_000, () => runAssessmentAutoSubmitJob());
  });
  console.log("Assessment Auto-Submit Job started.");
};

module.exports = {
  runAssessmentAutoSubmitJob,
  startAssessmentAutoSubmitJob,
};
