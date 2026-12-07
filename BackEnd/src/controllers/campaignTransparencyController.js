const transparencyService = require("../services/campaignTransparencyService");
const { handle } = require("../utils/http");

class CampaignTransparencyController {
  /**
   * GET /api/public/campaigns/:id/transparency
   */
  getPublicTransparency = handle(async (req) => {
    return transparencyService.getPublicTransparency(req.params.id);
  });

  /**
   * GET /api/public/campaigns/:id/results
   */
  getPublicResults = handle(async (req) => {
    return transparencyService.getPublicResults(req.params.id, req.query);
  });

  /**
   * GET /api/admin/campaigns/:id/transparency
   */
  getAdminTransparency = handle(async (req) => {
    return transparencyService.getAdminTransparency(req.user.id, req.params.id);
  });

  /**
   * PUT /api/admin/campaigns/:id/transparency
   */
  saveAdminTransparencyDraft = handle(async (req) => {
    return transparencyService.saveAdminTransparencyDraft(req.user.id, req.params.id, req.body);
  });

  /**
   * POST /api/admin/campaigns/:id/transparency/publish
   */
  publishTransparencyReport = handle(async (req) => {
    return transparencyService.publishTransparencyReport(req.user.id, req.params.id, req.body);
  });

  /**
   * POST /api/admin/campaigns/:id/transparency/unpublish
   */
  unpublishTransparencyReport = handle(async (req) => {
    return transparencyService.unpublishTransparencyReport(req.user.id, req.params.id, req.body);
  });
}

module.exports = new CampaignTransparencyController();
