const express = require("express");
const controller = require("../controllers/accountController");
const authMiddleware = require("../middlewares/authMiddleware");
const requireRole = require("../middlewares/requireRole");

const router = express.Router();
const admin = [authMiddleware, requireRole("ADMIN")];
const teacher = [authMiddleware, requireRole("TEACHER")];
const student = [authMiddleware, requireRole("STUDENT")];
const reviewUser = [authMiddleware, requireRole("STUDENT", "PARENT")];
const studentReviewUser = [authMiddleware, requireRole("STUDENT")];

// Reviews (Class-level) & Moderation
router.post("/classes/:id/reviews", studentReviewUser, controller.createReview);
router.get("/classes/:id/reviews", controller.getClassReviews);
router.get("/teachers/:id/reviews", controller.getTeacherReviews);
router.get("/me/reviews", reviewUser, controller.getMyReviews);
router.get("/admin/reviews", admin, controller.adminListReviews);
router.get("/admin/reviews/:id", admin, controller.adminGetReviewDetail);
router.post("/admin/reviews/:id/hide", admin, controller.hideReview);
router.post("/admin/reviews/:id/unhide", admin, controller.unhideReview);
router.delete("/admin/reviews/:id", admin, controller.deleteReview);
router.post("/admin/reviews/:id/restore", admin, controller.restoreReview);

// Teacher verification (BR-01)
router.post("/teacher/verification", teacher, controller.submitVerification);
router.patch("/teacher/verification", teacher, controller.updatePendingVerification);
router.get("/teacher/verification", teacher, controller.getMyVerification);
router.get("/admin/teacher-verifications", admin, controller.adminListVerifications);
router.get("/admin/teacher-verifications/:teacherId", admin, controller.adminGetVerification);
router.post("/admin/teacher-verifications/:teacherId/identity/reveal", admin, controller.adminRevealIdentity);
router.post("/admin/teacher-verifications/:teacherId/approve", admin, controller.approveVerification);
router.post("/admin/teacher-verifications/:teacherId/reject", admin, controller.rejectVerification);

// Teacher contracts (TEA-12 / BAO-06..08 / Internal eContract)
const contractController = require("../controllers/contractController");
router.get("/teacher/contracts", teacher, contractController.listMyContracts);
router.get("/teacher/contracts/:id", teacher, contractController.getMyContractDetail);
router.get("/teacher/contracts/:id/pdf", teacher, contractController.getMyContractPdf);
router.post("/teacher/contracts/:id/sign", teacher, contractController.signMyContract);
router.post("/teacher/contracts/:id/reject", teacher, contractController.rejectMyContract);
router.post("/teacher/contracts/:id/sandbox-sign", teacher, contractController.sandboxSign);
router.get("/admin/contracts", admin, contractController.adminListAllContracts);
router.get("/admin/contracts/:id", admin, contractController.adminGetContractDetail);
router.get("/admin/contracts/:id/pdf", admin, contractController.adminGetContractPdf);
router.get("/admin/teachers/:teacherId/contracts", admin, contractController.adminListContracts);
router.post("/admin/teachers/:teacherId/contracts", admin, contractController.adminCreateContract);
router.post("/admin/teachers/:teacherId/contracts/retry", admin, contractController.adminRetryContract);
router.post("/admin/contracts/:id/end", admin, contractController.adminEndContract);
router.get("/contracts/verify/:code", contractController.verifyContractPublic);
router.post("/contracts/econtract-webhook", contractController.econtractWebhook);

// Teacher payout bank account (BAO-09)
const bankAccounts = require("../services/teacherBankAccountService");
const { handle, parsePaging } = require("../utils/http");
router.get("/teacher/bank-account", teacher, handle((req) => bankAccounts.getMyBankAccount(req.user.id)));
router.put("/teacher/bank-account", teacher, handle((req) => bankAccounts.submitBankAccount(req.user.id, req.body)));
router.get("/admin/teacher-bank-accounts", admin, handle((req) => bankAccounts.adminListBankAccounts(req.query, parsePaging(req.query))));
router.post("/admin/teacher-bank-accounts/:teacherId/approve", admin, handle((req) => bankAccounts.adminReviewBankAccount(req.user.id, req.params.teacherId, req.body, "VERIFIED")));
router.post("/admin/teacher-bank-accounts/:teacherId/reject", admin, handle((req) => bankAccounts.adminReviewBankAccount(req.user.id, req.params.teacherId, req.body, "REJECTED")));

// Notifications
router.get("/me/notifications", authMiddleware, controller.getMyNotifications);
router.post("/me/notifications/read-all", authMiddleware, controller.markAllNotificationsAsRead);
router.post("/me/notifications/:id/read", authMiddleware, controller.markNotificationAsRead);

// Admin Platform Settings (G0-05)
router.get("/admin/settings", admin, controller.adminListSettings);
router.get("/admin/settings/:key", admin, controller.adminGetSetting);
router.put("/admin/settings/:key", admin, controller.adminUpdateSetting);
router.post("/admin/settings/:key/rollback", admin, controller.adminRollbackSetting);

module.exports = router;
