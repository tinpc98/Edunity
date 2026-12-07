const express = require("express");
const router = express.Router();
const controller = require("../controllers/campaignTransparencyController");
const authMiddleware = require("../middlewares/authMiddleware");

const requireRole = (...roles) => (req, res, next) => {
  if (!req.user || !roles.includes(req.user.role)) {
    return res.status(403).json({
      success: false,
      code: "FORBIDDEN",
      message: "Bạn không có quyền thực hiện thao tác này",
    });
  }
  next();
};

const adminOnly = [authMiddleware, requireRole("ADMIN")];

// ======================== PUBLIC ENDPOINTS (NO AUTH REQUIRED) ========================
router.get("/public/campaigns/:id/transparency", controller.getPublicTransparency);
router.get("/public/campaigns/:id/results", controller.getPublicResults);

// ======================== ADMIN ENDPOINTS ========================
router.get("/admin/campaigns/:id/transparency", ...adminOnly, controller.getAdminTransparency);
router.put("/admin/campaigns/:id/transparency", ...adminOnly, controller.saveAdminTransparencyDraft);
router.post("/admin/campaigns/:id/transparency/publish", ...adminOnly, controller.publishTransparencyReport);
router.post("/admin/campaigns/:id/transparency/unpublish", ...adminOnly, controller.unpublishTransparencyReport);

module.exports = router;
