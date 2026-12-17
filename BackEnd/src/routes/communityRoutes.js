const express = require("express");
const controller = require("../controllers/communityController");
const fileController = require("../controllers/fileController");
const authMiddleware = require("../middlewares/authMiddleware");
const requireRole = require("../middlewares/requireRole");
const { singleFile } = require("../middlewares/upload");
const rateLimit = require("../middlewares/rateLimit");
const { requirePermission } = require("../services/rolePermissionService");
const { requireVerifierOrg } = require("../middlewares/verifierOrgMiddleware");

const router = express.Router();
const admin = [authMiddleware, requireRole("ADMIN")];

// Files: private documents (signed URL only) and public images
router.post("/uploads/private", authMiddleware, rateLimit.uploads, singleFile, fileController.uploadPrivate);
router.post("/uploads/public", authMiddleware, rateLimit.uploads, singleFile, fileController.uploadPublic);
router.post("/files/signed-url", authMiddleware, fileController.createSignedUrl);
router.get("/files/download", fileController.download);

// Profile
router.get("/me/profile", authMiddleware, controller.getMyProfile);
router.patch("/me/profile", authMiddleware, controller.updateMyProfile);
router.post("/me/avatar", authMiddleware, rateLimit.uploads, singleFile, controller.updateMyAvatar);
router.post("/me/password", authMiddleware, rateLimit.changePassword, controller.changeMyPassword);

const parentMessaging = requirePermission("parent.messaging");
const schoolMessaging = requireVerifierOrg({ requireManager: true });
const messaging = [authMiddleware, (req, res, next) => {
  if (req.user.role === "PARENT") return parentMessaging(req, res, next);
  if (req.user.role === "VERIFIER") return schoolMessaging(req, res, next);
  return next();
}];
router.get("/messages/events", messaging, controller.streamMessageEvents);
router.get("/conversations/unread-summary", messaging, controller.getUnreadMessageSummary);
router.get("/conversations", messaging, controller.listMyConversations);
router.post("/conversations", messaging, controller.openConversation);
router.post("/conversations/school-support", messaging, requireRole("VERIFIER"), controller.openSchoolSupport);
router.post("/conversations/:id/read", messaging, controller.markConversationMessagesRead);
router.get("/conversations/:id", messaging, controller.getConversation);
router.get("/conversations/:id/messages", messaging, controller.listMessages);
router.post("/conversations/:id/messages", messaging, rateLimit.messages, controller.sendMessage);
router.delete("/messages/:id", messaging, controller.deleteMessage);

// Complaints
router.post("/reports", authMiddleware, requireRole("STUDENT", "TEACHER", "SPONSOR"), rateLimit.reports, controller.createReport);
router.get("/me/reports", authMiddleware, controller.getMyReports);
router.get("/admin/reports", admin, controller.adminListReports);
router.get("/admin/reports/:id", admin, controller.adminGetReport);
router.patch("/admin/reports/:id", admin, controller.adminUpdateReport);

// Admin — users and dashboard
router.get("/admin/dashboard", admin, controller.getDashboard);
router.get("/admin/users", admin, controller.listUsers);
router.get("/admin/users/summary", admin, controller.getUserSummary);
router.get("/admin/users/:id", admin, controller.getUser);
router.get("/admin/users/:id/status-history", admin, controller.getUserStatusHistory);
router.patch("/admin/users/:id/status", admin, controller.updateUserStatus);

module.exports = router;
