const express = require("express");
const paymentController = require("../controllers/paymentController");
const authMiddleware = require("../middlewares/authMiddleware");
const requireRole = require("../middlewares/requireRole");
const { requirePermission } = require("../services/rolePermissionService");

const router = express.Router();
const admin = [authMiddleware, requireRole("ADMIN")];

// The sandbox webhook confirms a payment for whoever calls it: strictly isolated to test/dev when sandbox is explicitly enabled
const sandboxOnly = (req, res, next) => {
  if (
    process.env.REAL_LOCAL_RUNTIME === "true" ||
    process.env.ENABLE_PAYMENT_SANDBOX !== "true" ||
    !["development", "test"].includes(process.env.NODE_ENV)
  ) {
    return res.status(403).json({
      success: false,
      code: "PAYMENT_PROVIDER_DISABLED",
      message: "Cổng thanh toán chưa được kích hoạt hoặc chế độ sandbox bị vô hiệu hóa.",
    });
  }
  next();
};

const parentPayment = requirePermission("parent.payment");
const privateResponse = (_req, res, next) => { res.set("Cache-Control", "private, no-store"); next(); };
router.post("/enrollments/:id/payments", authMiddleware, requireRole("STUDENT", "PARENT"),
  (req, res, next) => req.user.role === "PARENT" ? parentPayment(req, res, next) : next(),
  paymentController.createPaymentIntent);
router.get("/enrollments/:id/payments", privateResponse, authMiddleware, requireRole("PARENT"), parentPayment, paymentController.getPaymentHistory);

router.post("/payments/sandbox/webhook", sandboxOnly, paymentController.processWebhook);
router.post("/payments/webhook", paymentController.processGatewayWebhook);
router.post("/payments/webhooks/payos/tuition", paymentController.processPayosTuitionWebhook);
router.post("/payments/webhooks/payos/donation", paymentController.processPayosDonationWebhook);
router.post("/admin/payments/sync-provider/:orderCode", admin, paymentController.adminSyncProviderOrder);
router.get("/payments/:id", privateResponse, authMiddleware, paymentController.getPaymentById);

module.exports = router;
