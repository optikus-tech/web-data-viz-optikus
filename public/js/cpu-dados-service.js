(function (global) {
  "use strict";

  const HORAS_HISTORICO_MAX = 24;
  const cacheProcessosSessao = new Map();

  function obterDisc() {
    return global.CpuDiscretizacao;
  }

  function obterConfig() {
    return global.CPU_CONFIG;
  }

  function obterEmpresaSessao() {
    try {
      if (global.sessionStorage && typeof global.sessionStorage.getItem === "function") {
        const empresa = global.sessionStorage.getItem("empresa");
        return typeof empresa === "string" ? empresa.trim() : "";
      }
    } catch (_err) {
      return "";
    }
    return "";
  }

  function registrarProcessosEmCache(idServidor, leituras) {
    if (!idServidor || !Array.isArray(leituras) || leituras.length === 0) return;

    const chaveSrv = String(idServidor);
    let mapa = cacheProcessosSessao.get(chaveSrv);
    if (!mapa) {
      mapa = new Map();
      cacheProcessosSessao.set(chaveSrv, mapa);
    }

    leituras.forEach((leitura) => {
      if (!leitura || !Number.isFinite(leitura.timestamp)) return;
      if (Array.isArray(leitura.processos) && leitura.processos.length > 0) {
        const copia = leitura.processos.map((p) => ({
          nome: p.nome,
          uso: p.uso,
          nucleo: p.nucleo || "N/D",
          pid: p.pid ?? null,
          origemNome: p.origemNome || "sessao_atual"
        }));
        mapa.set(leitura.timestamp, copia);
      }
    });

    const limite24h = Date.now() - HORAS_HISTORICO_MAX * 60 * 60 * 1000;
    mapa.forEach((_val, ts) => {
      if (ts < limite24h) {
        mapa.delete(ts);
      }
    });
  }

  function enriquecerComCacheSessao(idServidor, leituraBruta) {
    if (!idServidor || !leituraBruta) return leituraBruta;
    const temProcessos = Array.isArray(leituraBruta.processos) && leituraBruta.processos.length > 0;
    if (temProcessos) return leituraBruta;

    const ts = typeof leituraBruta.timestamp === "number"
      ? leituraBruta.timestamp
      : Date.parse(String(leituraBruta.timestamp || "").replace(" ", "T"));

    if (!Number.isFinite(ts)) return leituraBruta;

    const mapa = cacheProcessosSessao.get(String(idServidor));
    const emCache = mapa ? mapa.get(ts) : null;
    if (!emCache || emCache.length === 0) return leituraBruta;

    return {
      ...leituraBruta,
      processos: emCache
    };
  }

  function normalizarPayloadApi(payload) {
    const disc = obterDisc();
    const cfg = obterConfig();
    const dados = payload || {};
    const srv = dados.servidor && typeof dados.servidor === "object" ? dados.servidor : null;
    const hw = dados.hardware && typeof dados.hardware === "object" ? dados.hardware : {};

    const idServidor = srv ? srv.id : (dados.id ?? dados.id_servidor ?? null);
    const hostname = srv ? srv.hostname : (dados.hostname ?? (typeof dados.servidor === "string" ? dados.servidor : "Servidor"));

    const meta = {
      id: idServidor !== null && idServidor !== undefined ? idServidor : hostname,
      idServidor: idServidor !== null && idServidor !== undefined ? Number(idServidor) : null,
      hostname: hostname || "Servidor sem hostname",
      ip: srv ? srv.ip : (dados.ip || null),
      responsabilidade: srv ? srv.responsabilidade : (dados.responsabilidade || null),
      statusServidor: srv ? srv.status : (dados.status || null),
      localizacao: srv ? srv.localizacao : (dados.localizacao || null),
      processador: hw.processador || dados.processador || "Processador não identificado",
      modeloCpu: hw.modeloCpu || dados.modeloCpu || null,
      nucleosFisicos: hw.nucleosFisicos ?? dados.nucleosFisicos ?? dados.nucleos_fisicos ?? null,
      nucleosLogicos: hw.nucleosLogicos ?? hw.totalNucleos ?? dados.nucleosLogicos ?? dados.nucleos_logicos ?? null,
      freqMaxima: hw.freqMaxima ?? dados.freqMaxima ?? dados.freq_max_ghz ?? null,
      processosAtivos: dados.processosAtivos ?? dados.total_processos ?? null
    };

    const leiturasBrutas = Array.isArray(dados.historico) ? dados.historico : [];
    const historico = leiturasBrutas
      .map((item) => enriquecerComCacheSessao(meta.id, item))
      .map((item) => disc.normalizarLeituraCpu(item, meta, cfg))
      .sort((a, b) => a.timestamp - b.timestamp);

    registrarProcessosEmCache(meta.id, historico);

    const processosAtuais = Array.isArray(dados.processosAtuais) ? dados.processosAtuais : [];
    const limitesCpu = Array.isArray(dados.limitesCpu) ? dados.limitesCpu : [];
    const alertasRecentes = Array.isArray(dados.alertasRecentes) ? dados.alertasRecentes : [];
    const disponibilidade = dados.disponibilidade && typeof dados.disponibilidade === "object"
      ? dados.disponibilidade
      : {
          temCapturas: historico.length > 0,
          temCpuDetalhada: historico.some((l) => l.temDadosNucleos || l.freqAtualGhz !== null || l.processos.length > 0),
          temNucleos: historico.some((l) => l.usoNucleos && l.usoNucleos.length > 0),
          temFrequencia: historico.some((l) => l.freqAtualGhz !== null),
          temLoad1m: historico.some((l) => l.load1m !== null),
          temProcessosAtuais: processosAtuais.length > 0,
          temHistoricoProcessosPorNome: false,
          ultimaCapturaGeral: null,
          observacoes: []
        };

    return {
      ...meta,
      janelaHoras: Number(dados.janelaHoras) || 1,
      historico,
      processosAtuais,
      limitesCpu,
      alertasRecentes,
      disponibilidade
    };
  }

  function ehRespostaHtml(contentType, textoBruto) {
    const ct = String(contentType || "").toLowerCase();
    if (ct.includes("text/html")) return true;
    const texto = String(textoBruto || "");
    return /<!doctype|<html|<head|<body|<pre/i.test(texto);
  }

  async function requisitarPost(url, corpo) {
    if (typeof global.fetch !== "function") {
      const erro = new Error("Erro ao capturar os dados.");
      erro.code = "ERRO_CONEXAO";
      throw erro;
    }

    let resposta;
    try {
      resposta = await global.fetch(url, {
        method: "POST",
        headers: {
          "Content-Type": "application/json"
        },
        body: JSON.stringify(corpo)
      });
    } catch (_errRede) {
      const erro = new Error("Erro ao capturar os dados. Não foi possível conectar ao servidor.");
      erro.code = "ERRO_CONEXAO";
      throw erro;
    }

    if (!resposta.ok) {
      const contentType = resposta.headers && typeof resposta.headers.get === "function"
        ? (resposta.headers.get("content-type") || "")
        : "";
      const textoErro = await resposta.text().catch(() => "");
      const htmlDetectado = ehRespostaHtml(contentType, textoErro);

      const erro = new Error("Erro ao capturar os dados.");
      erro.status = resposta.status;

      if (resposta.status === 404 && (htmlDetectado || /Cannot\s+(POST|GET)\s+\/cpu\//i.test(textoErro))) {
        erro.code = "ROTA_NAO_CARREGADA";
        erro.message = "Erro ao capturar os dados. Reinicie o servidor Node (npm start) para carregar as rotas de CPU.";
      } else if (htmlDetectado || !textoErro.trim() || textoErro.trim().length > 180) {
        erro.code = "ERRO_API";
        erro.message = "Erro ao capturar os dados.";
      } else {
        erro.code = "ERRO_API";
        erro.message = textoErro.trim();
      }
      throw erro;
    }

    try {
      return await resposta.json();
    } catch (_errJson) {
      const erro = new Error("Erro ao capturar os dados.");
      erro.code = "ERRO_API";
      throw erro;
    }
  }

  async function listarServidores() {
    const empresa = obterEmpresaSessao();
    if (!empresa) {
      const erro = new Error("Sessão da empresa não encontrada. Faça login para visualizar os servidores reais.");
      erro.code = "SEM_SESSAO";
      throw erro;
    }

    const lista = await requisitarPost("/cpu/servidores", { empresa });
    return Array.isArray(lista) ? lista : [];
  }

  async function obterDashboardServidor(idServidor, horas = 1) {
    const empresa = obterEmpresaSessao();
    if (!empresa) {
      const erro = new Error("Sessão da empresa não encontrada. Faça login para visualizar os dados da CPU.");
      erro.code = "SEM_SESSAO";
      throw erro;
    }

    const idNum = Number(idServidor);
    if (!Number.isSafeInteger(idNum) || idNum <= 0) {
      const erro = new Error("Servidor selecionado inválido.");
      erro.code = "SERVIDOR_INVALIDO";
      throw erro;
    }

    const horasValidas = Math.min(24, Math.max(1, Math.floor(Number(horas) || 1)));
    const payload = await requisitarPost("/cpu/dashboard", {
      empresa,
      id_servidor: idNum,
      horas: horasValidas
    });

    return normalizarPayloadApi(payload);
  }

  global.CpuDadosService = Object.freeze({
    obterEmpresaSessao,
    listarServidores,
    obterDashboardServidor,
    normalizarPayloadApi
  });
})(typeof window !== "undefined" ? window : globalThis);
