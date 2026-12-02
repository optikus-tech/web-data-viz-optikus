var dashboardRamModel = require("../models/ram_brunaModel");

function obterEmpresa(req) {
  return typeof req.body.empresa === "string" ? req.body.empresa.trim() : "";
}

function dashboard(req, res) {
  var empresa = obterEmpresa(req);
  var idServidor = req.body.id_servidor;
  var intervaloMinutos = req.body.intervalo_minutos === undefined
    ? 1440
    : req.body.intervalo_minutos;

  // --- validação de empresa ---
  if (!empresa) {
    return res.status(400).send("Empresa não informada.");
  }

  // --- validação de intervalo ---
  if (!Number.isInteger(intervaloMinutos)
    || !dashboardRamModel.intervalosPermitidos.includes(intervaloMinutos)) {
    return res.status(400).send("Informe um intervalo de histórico válido (360, 720 ou 1440 minutos).");
  }

  // --- validação de servidor (opcional) ---
  if (idServidor !== undefined && idServidor !== null && idServidor !== ""
    && (!Number.isSafeInteger(Number(idServidor)) || Number(idServidor) <= 0)) {
    return res.status(400).send("Informe um servidor válido.");
  }

  dashboardRamModel.obterDadosDashboardRam(
    empresa,
    idServidor ? Number(idServidor) : null,
    intervaloMinutos
  )
    .then(function (dados) {
      res.status(200).json(dados);
    })
    .catch(function (erro) {
      console.error("Erro ao consultar dados do dashboard de RAM:", erro.sqlMessage || erro);
      res.status(500).send("Erro ao consultar os dados do dashboard de RAM.");
    });
}

module.exports = {
  dashboard
};