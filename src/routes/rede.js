var express = require("express");
var router = express.Router();

var redeController = require("../controllers/redeController");

router.post("/dashboard", function (req, res) {
    redeController.dashboard(req, res);
});

module.exports = router;