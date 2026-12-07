const express = require("express");
const router = express.Router();
const locationController = require("../controllers/locationController");

router.get("/locations/provinces", locationController.getProvinces);
router.get("/locations/provinces/:provinceCode/wards", locationController.getWards);
router.get("/locations/metadata", locationController.getMetadata);

module.exports = router;
