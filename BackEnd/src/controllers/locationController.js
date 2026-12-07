const locationService = require("../services/locationService");
const { NOT_FOUND } = require("../utils/errors");

exports.getProvinces = (req, res, next) => {
  try {
    const provinces = locationService.getProvinces();
    return res.status(200).json({
      success: true,
      data: provinces,
      metadata: locationService.getDatasetMetadata(),
    });
  } catch (err) {
    next(err);
  }
};

exports.getWards = (req, res, next) => {
  try {
    const { provinceCode } = req.params;
    const province = locationService.getProvinceByCode(provinceCode);
    if (!province) {
      throw NOT_FOUND(`Không tìm thấy tỉnh/thành phố với mã '${provinceCode}'`);
    }

    const wards = locationService.getWardsByProvince(provinceCode);
    return res.status(200).json({
      success: true,
      data: wards,
      province,
    });
  } catch (err) {
    next(err);
  }
};

exports.getMetadata = (req, res, next) => {
  try {
    return res.status(200).json({
      success: true,
      data: locationService.getDatasetMetadata(),
    });
  } catch (err) {
    next(err);
  }
};
