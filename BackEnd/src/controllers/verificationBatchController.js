const batchService = require("../services/verificationBatchService");

class VerificationBatchController {
  async getBatchSummary(req, res, next) {
    try {
      const result = await batchService.getBatchSummary(req.user.id, req.params.campaignId);
      res.json({
        success: true,
        data: result,
      });
    } catch (err) {
      next(err);
    }
  }

  async previewBatch(req, res, next) {
    try {
      const result = await batchService.previewBatch(req.user.id, req.params.campaignId);
      res.json({
        success: true,
        data: result,
      });
    } catch (err) {
      next(err);
    }
  }

  async createAndLockBatch(req, res, next) {
    try {
      const result = await batchService.createAndLockBatch(req.user.id, req.params.campaignId, req.body);
      res.status(201).json({
        success: true,
        message: "Đã chốt danh sách bàn giao kết quả xác minh",
        data: result,
      });
    } catch (err) {
      next(err);
    }
  }

  async submitBatch(req, res, next) {
    try {
      const result = await batchService.submitBatch(req.user.id, req.params.batchId, req.body);
      res.json({
        success: true,
        message: "Đã gửi danh sách kết quả xác minh chính thức về Admin Edunity",
        data: result,
      });
    } catch (err) {
      next(err);
    }
  }

  async getBatches(req, res, next) {
    try {
      const result = await batchService.getBatches(req.user.id, req.query);
      res.json({
        success: true,
        data: result,
      });
    } catch (err) {
      next(err);
    }
  }

  async getBatchDetail(req, res, next) {
    try {
      const result = await batchService.getBatchDetail(req.user.id, req.params.batchId);
      res.json({
        success: true,
        data: result,
      });
    } catch (err) {
      next(err);
    }
  }

  // ======================== ADMIN ENDPOINTS ========================

  async getCampaignVerificationResults(req, res, next) {
    try {
      const result = await batchService.getCampaignVerificationResults(req.params.campaignId, req.query);
      res.json({
        success: true,
        data: result,
      });
    } catch (err) {
      next(err);
    }
  }

  async acceptBatchItem(req, res, next) {
    try {
      const result = await batchService.acceptBatchItem(req.user.id, req.params.itemId);
      res.json({
        success: true,
        message: "Admin đã chấp nhận kết quả xác minh của hồ sơ",
        data: result,
      });
    } catch (err) {
      next(err);
    }
  }

  async requestRevisionItem(req, res, next) {
    try {
      const result = await batchService.requestRevisionItem(req.user.id, req.params.itemId, req.body);
      res.json({
        success: true,
        message: "Admin đã trả hồ sơ về đơn vị để yêu cầu điều chỉnh",
        data: result,
      });
    } catch (err) {
      next(err);
    }
  }

  async bulkAcceptBatch(req, res, next) {
    try {
      const result = await batchService.bulkAcceptBatch(req.user.id, req.params.batchId, req.body);
      res.json({
        success: true,
        message: `Đã xử lý chấp nhận ${result.successCount}/${result.totalRequested} hồ sơ`,
        data: result,
      });
    } catch (err) {
      next(err);
    }
  }

  async reviewNominationBatch(req, res, next) {
    try {
      const result = await batchService.reviewNominationBatch(req.user.id, req.params.batchId, req.body);
      res.json({ success: true, data: result });
    } catch (err) {
      next(err);
    }
  }

  async reopenVerificationResult(req, res, next) {
    try {
      const result = await batchService.reopenVerificationResult(req.user.id, req.params.id, req.body);
      res.json({
        success: true,
        message: "Đã mở lại kết quả xác minh để yêu cầu kiểm tra lại",
        data: result,
      });
    } catch (err) {
      next(err);
    }
  }

  async getVerificationReadiness(req, res, next) {
    try {
      const result = await batchService.getVerificationReadiness(req.params.campaignId);
      res.json({
        success: true,
        data: result,
      });
    } catch (err) {
      next(err);
    }
  }
}

module.exports = new VerificationBatchController();
