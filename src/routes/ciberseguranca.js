var express = require("express");
var router = express.Router();
var cibersegurancaController = require("../controllers/cibersegurancaController");

router.post("/listar", function (req, res) {
    cibersegurancaController.listar(req, res);
});

router.post("/dashboard", function (req, res) {
    cibersegurancaController.dashboard(req, res);
});

router.post("/analise", function (req, res) {
    cibersegurancaController.analise(req, res);
});

router.post("/relatorio", function (req, res) {
    cibersegurancaController.relatorio(req, res);
});

module.exports = router;
