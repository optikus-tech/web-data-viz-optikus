var cibersegurancaModel = require("../models/cibersegurancaModel");

// Serviço Python que gera o PDF (relatorio-ciber/relatorio_ciber.py)
var RELATORIO_URL = process.env.RELATORIO_URL || "http://localhost:5000/relatorio";
var RELATORIO_TIMEOUT_MS = 120000;

function obterEmpresa(req) {
  return typeof req.body.empresa === "string" ? req.body.empresa.trim() : "";
}

function listar(req, res) {
  var empresa = obterEmpresa(req);
  if (!empresa) return res.status(400).send("Empresa não informada.");

  cibersegurancaModel.listarServidores(empresa)
    .then(function (servidores) {
      res.status(200).json(servidores);
    })
    .catch(function (erro) {
      console.error("Erro ao listar servidores da cibersegurança:", erro.sqlMessage || erro);
      res.status(500).send("Erro ao listar servidores.");
    });
}

function dashboard(req, res) {
  var empresa = obterEmpresa(req);
  var idServidor = Number(req.body.id_servidor);
  var janela = req.body.intervalo_minutos === undefined ? 60 : Number(req.body.intervalo_minutos);

  if (!empresa) return res.status(400).send("Empresa não informada.");
  if (!Number.isSafeInteger(idServidor) || idServidor <= 0) {
    return res.status(400).send("Informe um servidor válido.");
  }
  if (!cibersegurancaModel.JANELAS_PERMITIDAS.includes(janela)) {
    return res.status(400).send("Informe um período válido (30, 60 ou 180 minutos).");
  }

  cibersegurancaModel.obterDashboard(empresa, idServidor, janela)
    .then(function (dados) {
      if (!dados) return res.status(404).send("Servidor não encontrado nesta empresa.");
      res.status(200).json(dados);
    })
    .catch(function (erro) {
      console.error("Erro ao consultar dados de cibersegurança:", erro.sqlMessage || erro);
      res.status(500).send("Erro ao consultar os dados de cibersegurança.");
    });
}

function analise(req, res) {
  var empresa = obterEmpresa(req);
  if (!empresa) return res.status(400).send("Empresa não informada.");

  cibersegurancaModel.obterAnalise(empresa)
    .then(function (dados) {
      res.status(200).json(dados);
    })
    .catch(function (erro) {
      // ER_NO_SUCH_TABLE: o script-ciberseguranca.sql ainda não foi executado
      console.error("Erro ao consultar a análise de segurança:", erro.sqlMessage || erro);
      res.status(500).send("Erro ao consultar a análise de segurança.");
    });
}

// Repassa o snapshot da tela ao serviço Python e devolve o PDF ao navegador.
// Assim o front só conversa com esta aplicação (sem CORS e sem porta fixa).
function relatorio(req, res) {
  var snapshot = req.body;
  if (!snapshot || typeof snapshot !== "object" || !snapshot.servidor || !snapshot.janela_min) {
    return res.status(400).send("Snapshot da tela inválido.");
  }

  var controle = new AbortController();
  var limite = setTimeout(function () { controle.abort(); }, RELATORIO_TIMEOUT_MS);

  fetch(RELATORIO_URL, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(snapshot),
    signal: controle.signal
  })
    .then(function (resposta) {
      if (!resposta.ok) {
        return resposta.text().then(function (detalhe) {
          throw new Error("O serviço Python respondeu " + resposta.status + (detalhe ? ": " + detalhe : "."));
        });
      }
      return resposta.arrayBuffer();
    })
    .then(function (pdf) {
      res.set({
        "Content-Type": "application/pdf",
        "Content-Disposition": "attachment; filename=relatorio-ciberseguranca.pdf"
      });
      res.status(200).send(Buffer.from(pdf));
    })
    .catch(function (erro) {
      console.error("Erro ao gerar o relatório de cibersegurança:", erro.message || erro);
      res.status(502).send("Não foi possível gerar o relatório: " + (erro.message || "erro desconhecido"));
    })
    .finally(function () {
      clearTimeout(limite);
    });
}

module.exports = { listar, dashboard, analise, relatorio };
