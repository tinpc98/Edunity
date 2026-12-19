const reviews = require("../services/reviewService");
const verifications = require("../services/teacherVerificationService");
const notifications = require("../services/notificationService");
const platformSettings = require("../services/platformSettingService");
const { handle, parsePaging } = require("../utils/http");

const body = (req) => req.body || {};

// Reviews
exports.createReview = handle((req) => reviews.createReview(req.user.id, req.params.id, body(req), req.user.role), 201);
exports.getClassReviews = handle((req) => reviews.getClassReviews(req.params.id, parsePaging(req.query)));
exports.getTeacherReviews = handle((req) => reviews.getTeacherReviews(req.params.id, parsePaging(req.query), req.query));
exports.getMyReviews = handle((req) => reviews.getMyReviews(req.user.id, parsePaging(req.query), req.user.role));
exports.adminListReviews = handle((req) => reviews.adminListReviews(req.query, parsePaging(req.query)));
exports.adminGetReviewDetail = handle((req) => reviews.adminGetReviewDetail(req.params.id));
exports.hideReview = handle((req) => reviews.hideReview(req.user.id, req.params.id, body(req).reason));
exports.unhideReview = handle((req) => reviews.unhideReview(req.user.id, req.params.id));
exports.deleteReview = handle((req) => reviews.deleteReview(req.user.id, req.params.id, body(req).reason));
exports.restoreReview = handle((req) => reviews.restoreReview(req.user.id, req.params.id));

// Teacher verification
exports.submitVerification = handle((req) => verifications.submitVerification(req.user.id, body(req)), 201);
exports.updatePendingVerification = handle((req) => verifications.updatePendingVerification(req.user.id, body(req)));
exports.getMyVerification = handle((req) => verifications.getMyVerification(req.user.id));
exports.adminListVerifications = handle((req) => verifications.adminListVerifications(req.query, parsePaging(req.query)));
exports.adminGetVerification = handle((req) => verifications.adminViewVerification(req.user.id, req.params.teacherId));
exports.adminRevealIdentity = handle((req) => verifications.adminRevealIdentity(req.user.id, req.params.teacherId, body(req)));
exports.approveVerification = handle((req) => verifications.approveVerification(req.user.id, req.params.teacherId, body(req)));
exports.rejectVerification = handle((req) => verifications.rejectVerification(req.user.id, req.params.teacherId, body(req)));

// Notifications
exports.getMyNotifications = handle((req) =>
  notifications.getMyNotifications(req.user.id, parsePaging(req.query), req.query.unread === "true")
);
exports.markNotificationAsRead = handle((req) => notifications.markAsRead(req.user.id, req.params.id));
exports.markAllNotificationsAsRead = handle((req) => notifications.markAllAsRead(req.user.id));

// Admin Platform Settings (G0-05)
exports.adminListSettings = handle(() => platformSettings.listSettings());
exports.adminGetSetting = handle((req) =>
  platformSettings.getSettingHistory(req.params.key, parsePaging(req.query))
);
exports.adminUpdateSetting = handle((req) =>
  platformSettings.upsertSettingVersion(req.user.id, req.params.key, body(req))
);
exports.adminRollbackSetting = handle((req) =>
  platformSettings.rollbackSetting(req.user.id, req.params.key, body(req))
);
