// Production no longer exposes student self-apply (schools/agencies nominate instead). Older suites still use
// these routes to build applications and to cover the unchanged dossier service, so they are re-mounted here only.
const express = require("express");
const app = require("../../src/app");
const controller = require("../../src/controllers/scholarshipController");
const authMiddleware = require("../../src/middlewares/authMiddleware");
const requireRole = require("../../src/middlewares/requireRole");

const student = [authMiddleware, requireRole("STUDENT")];
const legacy = express();
legacy.use(express.json());
legacy.post("/api/campaigns/:id/applications", student, controller.applyForScholarship);
legacy.post("/api/campaigns/:id/dossiers", student, controller.createDossier);
legacy.patch("/api/me/scholarship-dossiers/:id", student, controller.updateDossier);
legacy.post("/api/me/scholarship-dossiers/:id/submit", student, controller.submitDossier);
legacy.post("/api/me/scholarship-applications/:id/resubmit", student, controller.resubmitApplication);
legacy.use(app);
// Same error envelope as the real app
legacy.use(app.router.stack.findLast((layer) => layer.handle.length === 4).handle);

module.exports = legacy;
