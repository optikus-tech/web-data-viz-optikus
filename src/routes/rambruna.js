var express = require("express");
var router = express.Router();
var dashboardRamController = require("../controllers/ram_brunaController");

router.post("/dashboard", function (req, res) {
  dashboardRamController.dashboard(req, res);
});

module.exports = router;