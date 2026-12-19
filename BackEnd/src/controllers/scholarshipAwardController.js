const awardService = require("../services/scholarshipAwardService");

class ScholarshipAwardController {
  async getNominationAwardReadiness(req, res, next) {
    try {
      const data = await awardService.getNominationAwardReadiness(req.params.campaignId);
      res.json({ success: true, data });
    } catch (err) {
      next(err);
    }
  }

  async createAndLockNominationAwardBatch(req, res, next) {
    try {
      const data = await awardService.createAndLockNominationAwardBatch(req.user.id, req.params.campaignId);
      res.status(201).json({ success: true, message: "Đã chốt danh sách đề cử toàn chiến dịch và khóa ngân sách.", data });
    } catch (err) {
      next(err);
    }
  }

  async revokeCompletedNominationAwardBatch(req, res, next) {
    try {
      const data = await awardService.revokeCompletedNominationAwardBatch(
        req.user.id,
        req.params.campaignId,
        req.params.batchId,
        req.body
      );
      res.json({ success: true, message: "Đã thu hồi học bổng và đưa chiến dịch về trạng thái chờ cấp.", data });
    } catch (err) {
      next(err);
    }
  }

  async getSelectionReadiness(req, res, next) {
    try {
      const data = await awardService.getSelectionReadiness(req.params.campaignId);
      res.json({ success: true, data });
    } catch (err) {
      next(err);
    }
  }

  async getCandidatesAndRanking(req, res, next) {
    try {
      const data = await awardService.getCandidatesAndRanking(req.params.campaignId, req.query);
      res.json({ success: true, data });
    } catch (err) {
      next(err);
    }
  }

  async previewAwardBatch(req, res, next) {
    try {
      const data = await awardService.previewAwardBatch(req.user.id, req.params.campaignId, req.body);
      res.json({ success: true, data });
    } catch (err) {
      next(err);
    }
  }

  async adjustCandidateSelection(req, res, next) {
    try {
      const data = await awardService.adjustCandidateSelection(req.user.id, req.params.campaignId, req.body);
      res.json({
        success: true,
        message: data.message || "Đã cập nhật danh sách xét chọn",
        data,
      });
    } catch (err) {
      next(err);
    }
  }

  async getStudentScholarshipHistory(req, res, next) {
    try {
      const data = await awardService.getStudentScholarshipHistory(req.params.studentId, req.params.campaignId);
      res.json({ success: true, data });
    } catch (err) {
      next(err);
    }
  }

  async createAndLockAwardBatch(req, res, next) {
    try {
      const data = await awardService.createAndLockAwardBatch(req.user.id, req.params.campaignId, req.body);
      res.status(201).json({
        success: true,
        message: "Đã chốt danh sách xét chọn và khóa ngân sách học bổng",
        data,
      });
    } catch (err) {
      next(err);
    }
  }

  async listCampaignAwardBatches(req, res, next) {
    try {
      const data = await awardService.listCampaignAwardBatches(req.params.campaignId);
      res.json({ success: true, data });
    } catch (err) {
      next(err);
    }
  }

  async getAwardBatchDetail(req, res, next) {
    try {
      const data = await awardService.getAwardBatchDetail(req.params.batchId);
      res.json({ success: true, data });
    } catch (err) {
      next(err);
    }
  }

  async scheduleDisbursement(req, res, next) {
    try {
      const data = await awardService.scheduleDisbursement(req.user.id, req.params.batchId, req.body);
      res.json({
        success: true,
        message: "Đã lên lịch ngày trao học bổng",
        data,
      });
    } catch (err) {
      next(err);
    }
  }

  async executeBulkDisbursement(req, res, next) {
    try {
      const data = await awardService.executeBulkDisbursement(req.user.id, req.params.batchId, req.body);
      res.json({
        success: true,
        message: "Đã thực hiện giải ngân học bổng đồng loạt",
        data,
      });
    } catch (err) {
      next(err);
    }
  }

  async unlockOrCancelAwardBatch(req, res, next) {
    try {
      const data = await awardService.unlockOrCancelAwardBatch(req.user.id, req.params.batchId, req.body);
      res.json({
        success: true,
        message: "Đã mở khóa và hoàn lại ngân sách đợt",
        data,
      });
    } catch (err) {
      next(err);
    }
  }

  async retryFailedDisbursement(req, res, next) {
    try {
      const data = await awardService.retryFailedDisbursement(req.user.id, req.params.batchId, req.body);
      res.json({
        success: true,
        message: "Đã chạy lại giải ngân cho các hồ sơ chưa thành công",
        data,
      });
    } catch (err) {
      next(err);
    }
  }

  async recoverStalledProcessingBatch(req, res, next) {
    try {
      const data = await awardService.recoverStalledProcessingBatch(req.user.id, req.params.batchId, req.body);
      res.json({
        success: true,
        message: data.message,
        data,
      });
    } catch (err) {
      next(err);
    }
  }
}

module.exports = new ScholarshipAwardController();
