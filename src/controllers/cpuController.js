var cpuModel = require("../models/cpuModel");

function obterEmpresa(req) {
  return typeof req.body.empresa === "string" ? req.body.empresa.trim() : "";
}

function listarServidores(req, res) {
  var empresa = obterEmpresa(req);
  if (!empresa) {
    return res.status(400).send("Empresa não informada.");
  }

  return cpuModel.listarServidores(empresa)
    .then(function (servidores) {
      return res.status(200).json(servidores);
    })
    .catch(function (erro) {
      console.error("Erro ao listar servidores para análise de CPU:", erro.sqlMessage || erro);
      return res.status(500).send("Erro ao listar servidores.");
    });
}

function dashboard(req, res) {
  var empresa = obterEmpresa(req);
  var idServidor = Number(req.body.id_servidor);
  var horasBruto = req.body.horas === undefined || req.body.horas === null || req.body.horas === ""
    ? 1
    : Number(req.body.horas);

  if (!empresa) {
    return res.status(400).send("Empresa não informada.");
  }
  if (!Number.isSafeInteger(idServidor) || idServidor <= 0) {
    return res.status(400).send("Informe um servidor válido.");
  }
  if (!Number.isInteger(horasBruto) || horasBruto < 1 || horasBruto > 24) {
    return res.status(400).send("Informe uma janela de horas válida (1 a 24).");
  }

  return cpuModel.obterDashboardCpu(empresa, idServidor, horasBruto)
    .then(function (dados) {
      if (!dados) {
        return res.status(404).send("Servidor não encontrado nesta empresa.");
      }
      return res.status(200).json(dados);
    })
    .catch(function (erro) {
      console.error("Erro ao consultar dados da análise de CPU:", erro.sqlMessage || erro);
      return res.status(500).send("Erro ao consultar dados de CPU do servidor.");
    });
}

module.exports = {
  listarServidores,
  dashboard
};
