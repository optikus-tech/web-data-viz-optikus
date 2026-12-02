var express = require("express");
var router = express.Router();
var cpuController = require("../controllers/cpuController");

router.post("/servidores", cpuController.listarServidores);
router.post("/dashboard", cpuController.dashboard);

module.exports = router;
