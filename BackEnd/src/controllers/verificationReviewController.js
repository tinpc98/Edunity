const reviewService = require("../services/verificationReviewService");

class VerificationReviewController {
  async getReviews(req, res, next) {
    try {
      const result = await reviewService.getReviews(req.user.id, req.query);
      res.json({
        success: true,
        data: result,
      });
    } catch (err) {
      next(err);
    }
  }

  async getReviewDetail(req, res, next) {
    try {
      const result = await reviewService.getReviewDetail(req.user.id, req.params.reportId);
      res.json({
        success: true,
        data: result,
      });
    } catch (err) {
      next(err);
    }
  }

  async getRevisions(req, res, next) {
    try {
      const result = await reviewService.getRevisions(req.user.id, req.params.reportId);
      res.json({
        success: true,
        data: result,
      });
    } catch (err) {
      next(err);
    }
  }

  async requestRevision(req, res, next) {
    try {
      const result = await reviewService.requestRevision(req.user.id, req.params.reportId, req.body);
      res.json({
        success: true,
        message: "Đã gửi yêu cầu chỉnh sửa hồ sơ tới cán bộ phụ trách",
        data: result,
      });
    } catch (err) {
      next(err);
    }
  }

  async approveReport(req, res, next) {
    try {
      const result = await reviewService.approveReport(req.user.id, req.params.reportId, req.body);
      res.json({
        success: true,
        message: "Đã phê duyệt kết quả xác minh của hồ sơ",
        data: result,
      });
    } catch (err) {
      next(err);
    }
  }
}

module.exports = new VerificationReviewController();
