(function (global) {
  "use strict";

  function obterConfig(configCustom) {
    return configCustom || global.CPU_CONFIG;
  }

  function paraNumeroSeguro(valor, fallback = null) {
    if (valor === null || valor === undefined || valor === "") return fallback;
    const n = Number(valor);
    return Number.isFinite(n) ? n : fallback;
  }

  function limitar(valor, min, max) {
    return Math.min(max, Math.max(min, valor));
  }

  function arredondar(valor, casas = 1) {
    const fator = Math.pow(10, casas);
    return Math.round(valor * fator) / fator;
  }

  /**
   * Gera rótulos dinâmicos C00..C(N-1) para qualquer quantidade N de núcleos.
   */
  function gerarRotulosNucleos(totalNucleos) {
    const total = Math.max(0, Math.floor(paraNumeroSeguro(totalNucleos, 0)));
    const digitos = total >= 100 ? 3 : 2;
    const rotulos = [];
    for (let i = 0; i < total; i++) {
      rotulos.push("C" + String(i).padStart(digitos, "0"));
    }
    return rotulos;
  }

  /**
   * Normaliza com segurança uma leitura de CPU vinda de mock ou futura API/banco.
   * Lida defensivamente com ausência de load_1m, freq_max_ghz, processos ou array de núcleos variável.
   */
  function normalizarLeituraCpu(leituraBruta, metadadosServidor, configCustom) {
    const cfg = obterConfig(configCustom);
    const meta = metadadosServidor || {};
    const bruta = leituraBruta || {};

    const rawNucleos = Array.isArray(bruta.usoNucleos)
      ? bruta.usoNucleos
      : (Array.isArray(bruta.uso_nucleos) ? bruta.uso_nucleos : []);

    const usoNucleos = rawNucleos
      .map((v) => paraNumeroSeguro(v, null))
      .filter((v) => v !== null)
      .map((v) => limitar(arredondar(v, 1), 0, 100));

    const totalNucleosInformado = paraNumeroSeguro(
      bruta.totalNucleos ?? bruta.total_nucleos ?? meta.nucleosLogicos ?? meta.total_nucleos,
      0
    );
    const totalNucleos = usoNucleos.length > 0
      ? usoNucleos.length
      : Math.max(0, Math.floor(totalNucleosInformado));

    const indicesNucleosAcima80 = [];
    usoNucleos.forEach((uso, idx) => {
      if (uso >= cfg.LIMIAR_NUCLEO_ALTO_PCT) {
        indicesNucleosAcima80.push(idx);
      }
    });

    const qtdBrutaNucleosAlta = paraNumeroSeguro(
      bruta.qtdNucleosAcima80 ?? bruta.nucleos_alta,
      null
    );
    const pctBrutoNucleosAlta = paraNumeroSeguro(
      bruta.percentualNucleosAcima80 ?? bruta.percentual_nucleos_acima_80,
      null
    );

    let qtdNucleosAcima80 = null;
    let percentualNucleosAcima80 = null;
    let temDadosNucleos = false;

    if (usoNucleos.length > 0) {
      temDadosNucleos = true;
      qtdNucleosAcima80 = indicesNucleosAcima80.length;
      percentualNucleosAcima80 = totalNucleos > 0
        ? limitar(arredondar((qtdNucleosAcima80 / totalNucleos) * 100, 1), 0, 100)
        : 0;
    } else if (qtdBrutaNucleosAlta !== null || pctBrutoNucleosAlta !== null) {
      temDadosNucleos = true;
      qtdNucleosAcima80 = qtdBrutaNucleosAlta !== null
        ? Math.max(0, Math.floor(qtdBrutaNucleosAlta))
        : null;
      if (pctBrutoNucleosAlta !== null) {
        percentualNucleosAcima80 = limitar(arredondar(pctBrutoNucleosAlta, 1), 0, 100);
      } else if (qtdNucleosAcima80 !== null && totalNucleos > 0) {
        percentualNucleosAcima80 = limitar(arredondar((qtdNucleosAcima80 / totalNucleos) * 100, 1), 0, 100);
      }
    }

    let usoGeral = paraNumeroSeguro(bruta.usoGeral ?? bruta.cpu_geral ?? bruta.uso, null);
    if (usoGeral === null) {
      usoGeral = usoNucleos.length > 0
        ? usoNucleos.reduce((acc, v) => acc + v, 0) / usoNucleos.length
        : 0;
    }
    usoGeral = limitar(arredondar(usoGeral, 1), 0, 100);

    const freqAtualGhz = paraNumeroSeguro(bruta.freqAtualGhz ?? bruta.freq_atual_ghz ?? bruta.freq_ghz, null);
    const freqMaxGhz = paraNumeroSeguro(
      bruta.freqMaxGhz ?? bruta.freq_max_ghz ?? meta.freqMaxima ?? meta.freq_max_ghz,
      null
    );
    let freqRelativaPct = (freqAtualGhz !== null && freqMaxGhz !== null && freqMaxGhz > 0)
      ? limitar(arredondar((freqAtualGhz / freqMaxGhz) * 100, 1), 0, 120)
      : null;
    if (freqRelativaPct === null) {
      const freqRelBruta = paraNumeroSeguro(bruta.freqRelativaPct ?? bruta.freq_relativa_pct, null);
      if (freqRelBruta !== null) {
        freqRelativaPct = limitar(arredondar(freqRelBruta, 1), 0, 120);
      }
    }

    const load1m = paraNumeroSeguro(bruta.load1m ?? bruta.load_1m ?? bruta.fila_execucao, null);

    const processosRaw = Array.isArray(bruta.processos) ? bruta.processos : [];
    const processos = processosRaw
      .filter((p) => p && (p.nome || p.processo))
      .map((p) => ({
        nome: String(p.nome || p.processo).trim(),
        uso: limitar(arredondar(paraNumeroSeguro(p.uso ?? p.cpu_pct, 0), 1), 0, 100),
        nucleo: p.nucleo ? String(p.nucleo) : "N/D",
        pid: p.pid ?? null
      }))
      .sort((a, b) => b.uso - a.uso);

    const liderBruto = bruta.processoLider || bruta.processo_lider || null;
    const liderSlot = bruta.processoLiderSlot || null;
    let processoLider = null;

    if (processos.length > 0) {
      processoLider = {
        ...processos[0],
        nomeDisponivel: true
      };
    } else if (liderBruto && (liderBruto.nome || liderBruto.processo)) {
      processoLider = {
        nome: String(liderBruto.nome || liderBruto.processo).trim(),
        uso: limitar(arredondar(paraNumeroSeguro(liderBruto.uso ?? liderBruto.cpu_pct, 0), 1), 0, 100),
        nucleo: liderBruto.nucleo ? String(liderBruto.nucleo) : "N/D",
        nomeDisponivel: liderBruto.nomeDisponivel !== false
      };
    } else if (liderSlot && paraNumeroSeguro(liderSlot.uso, null) !== null) {
      processoLider = {
        nome: "Nome não persistido (Top 1 histórico)",
        uso: limitar(arredondar(paraNumeroSeguro(liderSlot.uso, 0), 1), 0, 100),
        nucleo: "N/D",
        nomeDisponivel: false
      };
    }

    const timestampMs = bruta.timestamp instanceof Date
      ? bruta.timestamp.getTime()
      : (typeof bruta.timestamp === "number" && Number.isFinite(bruta.timestamp)
        ? bruta.timestamp
        : (bruta.timestamp ? Date.parse(bruta.timestamp) : Date.now()));

    const rotulosNucleos = gerarRotulosNucleos(totalNucleos);
    const nucleoIsoladoRotulo = indicesNucleosAcima80.length === 1 && rotulosNucleos[indicesNucleosAcima80[0]]
      ? rotulosNucleos[indicesNucleosAcima80[0]]
      : null;

    const procAtivosBruto = paraNumeroSeguro(
      bruta.processosAtivos ?? bruta.total_processos ?? meta.processosAtivos,
      null
    );
    const processosAtivos = procAtivosBruto !== null
      ? Math.max(0, Math.floor(procAtivosBruto))
      : (processos.length > 0 ? processos.length : null);

    return {
      timestamp: Number.isFinite(timestampMs) ? timestampMs : Date.now(),
      usoGeral,
      freqAtualGhz,
      freqMaxGhz,
      freqRelativaPct,
      usoNucleos,
      totalNucleos,
      qtdNucleosAcima80,
      percentualNucleosAcima80,
      temDadosNucleos,
      indicesNucleosAcima80,
      nucleoIsoladoRotulo,
      load1m,
      processosAtivos,
      processos,
      processoLider,
      processoLiderSlot: liderSlot
    };
  }

  /**
   * Conta quantas leituras consecutivas no final da série satisfazem o predicado.
   */
  function contarConsecutivasFinais(leituras, predicado) {
    let contagem = 0;
    for (let i = leituras.length - 1; i >= 0; i--) {
      if (predicado(leituras[i])) {
        contagem++;
      } else {
        break;
      }
    }
    return contagem;
  }

  /**
   * Motor centralizado de discretização do estado da CPU (Normal, Alerta, Crítico / Investigar).
   * Recebe uma série histórica de leituras ordenadas cronologicamente.
   */
  function avaliarEstadoCpu(serieLeituras, metadadosServidor, configCustom) {
    const cfg = obterConfig(configCustom);
    const regras = cfg.CPU;

    const leituras = (Array.isArray(serieLeituras) ? serieLeituras : [])
      .map((l) => (l && typeof l.usoGeral === "number" && "temDadosNucleos" in l)
        ? l
        : normalizarLeituraCpu(l, metadadosServidor, cfg)
      );

    if (leituras.length === 0) {
      return {
        nivel: "normal",
        status: "Normal",
        tagPrincipal: "Aguardando leituras",
        resumoCurto: "Aguardando primeiras leituras do servidor.",
        descricao: "Nenhuma leitura disponível para avaliação.",
        tags: [],
        alertas: [],
        metricas: {
          U: null,
          F: null,
          N80: null,
          qtdNucleosAcima80: null,
          totalNucleos: 0,
          load1m: null
        },
        sequencias: {
          regraA: 0,
          freqBaixaSobCarga: 0,
          nucleoIsolado: 0,
          cargaElevada: 0
        }
      };
    }

    const formatarPt = (valor, casas = 1) => Number(valor).toFixed(casas).replace(".", ",");

    const atual = leituras[leituras.length - 1];
    const U = atual.usoGeral;
    const F = atual.freqRelativaPct;
    const N80 = atual.percentualNucleosAcima80;
    const load1m = atual.load1m;
    const totalNucleos = atual.totalNucleos;

    const usoTxt = formatarPt(U, 1);
    const freqTxt = F !== null ? formatarPt(F, 1) : "indisponível";
    const n80Txt = N80 !== null ? formatarPt(N80, 1) : null;
    const loadTxt = load1m !== null ? formatarPt(load1m, 1) : null;

    const ehRegraA = (l) => (
      l.usoGeral >= regras.REGRA_A_USO_MIN &&
      l.freqRelativaPct !== null &&
      l.freqRelativaPct >= regras.REGRA_A_FREQ_REL_MIN &&
      l.percentualNucleosAcima80 !== null &&
      l.percentualNucleosAcima80 >= regras.REGRA_A_NUCLEOS_80_MIN
    );

    const ehFreqBaixaSobCarga = (l) => (
      l.usoGeral >= regras.FREQ_BAIXA_USO_MIN &&
      l.freqRelativaPct !== null &&
      l.freqRelativaPct < regras.FREQ_BAIXA_REL_MAX
    );

    const ehNucleoIsolado = (l) => (
      l.qtdNucleosAcima80 !== null &&
      l.qtdNucleosAcima80 === regras.NUCLEO_ISOLADO_QTD
    );

    const ehCargaElevada = (l) => (
      (l.usoGeral >= regras.CARGA_ELEVADA_USO_MIN && l.usoGeral < regras.CARGA_ELEVADA_USO_MAX) ||
      (l.percentualNucleosAcima80 !== null &&
        l.percentualNucleosAcima80 >= regras.CARGA_ELEVADA_NUCLEOS_80_MIN &&
        l.percentualNucleosAcima80 < regras.CARGA_ELEVADA_NUCLEOS_80_MAX)
    );

    const ehUsoCriticoBasico = (l) => (
      l.usoGeral >= regras.REGRA_A_USO_MIN &&
      l.freqRelativaPct === null &&
      (l.percentualNucleosAcima80 === null || l.percentualNucleosAcima80 >= regras.REGRA_A_NUCLEOS_80_MIN)
    );

    const seqRegraA = contarConsecutivasFinais(leituras, ehRegraA);
    const seqFreqBaixa = contarConsecutivasFinais(leituras, ehFreqBaixaSobCarga);
    const seqNucleoIsolado = contarConsecutivasFinais(leituras, ehNucleoIsolado);
    const seqCargaElevada = contarConsecutivasFinais(leituras, ehCargaElevada);
    const seqUsoCriticoBasico = contarConsecutivasFinais(leituras, ehUsoCriticoBasico);

    const temGargaloFila = load1m !== null && totalNucleos > 0 && load1m > totalNucleos;

    const tags = [];
    const alertas = [];

    if (seqRegraA >= regras.REGRA_A_CONSECUTIVAS) {
      const textoTag = temGargaloFila
        ? "Possível gargalo de CPU"
        : "Alta demanda e saturação de núcleos";
      const resumo = temGargaloFila
        ? "Fila acima dos núcleos sob alta carga. Investigar gargalo."
        : "CPU alta, clock elevado e maioria dos núcleos saturados.";
      const detalhe = temGargaloFila
        ? `Uso geral em ${usoTxt}%, frequência em ${freqTxt}% do máximo, ${n80Txt}% dos núcleos acima de 80% e fila de execução (${loadTxt}) acima dos ${totalNucleos} núcleos por ${seqRegraA} leituras consecutivas.`
        : `Uso geral em ${usoTxt}%, frequência em ${freqTxt}% do máximo e ${n80Txt}% dos núcleos acima de 80% por ${seqRegraA} leituras consecutivas.`;
      tags.push({ nivel: "critico", texto: textoTag, regra: "REGRA_A", leituras: seqRegraA });
      alertas.push({ nivel: "critico", titulo: textoTag, resumo, detalhe, status: "Crítico / Investigar" });
    } else if (seqUsoCriticoBasico >= regras.REGRA_A_CONSECUTIVAS) {
      const textoTag = "Uso crítico de CPU";
      const resumo = "Consumo elevado sustentado. Coleta detalhada parcial.";
      const detalhe = n80Txt !== null
        ? `Uso geral em ${usoTxt}% e ${n80Txt}% dos núcleos acima de 80% por ${seqUsoCriticoBasico} leituras consecutivas (frequência indisponível).`
        : `Uso geral em ${usoTxt}% por ${seqUsoCriticoBasico} leituras consecutivas (métricas detalhadas indisponíveis).`;
      tags.push({ nivel: "critico", texto: textoTag, regra: "USO_CRITICO_BASICO", leituras: seqUsoCriticoBasico });
      alertas.push({ nivel: "critico", titulo: textoTag, resumo, detalhe, status: "Crítico / Investigar" });
    }

    if (seqFreqBaixa >= regras.FREQ_BAIXA_CONSECUTIVAS) {
      const textoTag = "CPU alta com frequência reduzida";
      const resumo = "Uso alto com clock reduzido. Checar temperatura ou energia.";
      const detalhe = `Uso geral em ${usoTxt}% com frequência reduzida (${freqTxt}% do máximo) por ${seqFreqBaixa} leituras consecutivas — possível aquecimento excessivo ou restrição de energia.`;
      tags.push({ nivel: "critico", texto: textoTag, regra: "FREQ_BAIXA_SOB_CARGA", leituras: seqFreqBaixa });
      alertas.push({ nivel: "critico", titulo: textoTag, resumo, detalhe, status: "Crítico / Investigar" });
    }

    if (seqNucleoIsolado >= regras.NUCLEO_ISOLADO_CONSECUTIVAS_X) {
      const textoTag = "Núcleo isolado em alta persistente";
      const nucleoRef = atual.nucleoIsoladoRotulo ? ` ${atual.nucleoIsoladoRotulo}` : "";
      const resumo = atual.nucleoIsoladoRotulo
        ? `Núcleo ${atual.nucleoIsoladoRotulo} travado em alta. Checar processo único.`
        : "1 núcleo travado em alta. Checar processo único.";
      const detalhe = `Apenas 1 núcleo${nucleoRef ? ` (${atual.nucleoIsoladoRotulo})` : ""} ficou acima de ${cfg.LIMIAR_NUCLEO_ALTO_PCT}% por ${seqNucleoIsolado} leituras consecutivas — verificar travamento de processo único ou atividade incomum.`;
      tags.push({ nivel: "alerta", texto: textoTag, regra: "NUCLEO_ISOLADO", leituras: seqNucleoIsolado, nucleo: atual.nucleoIsoladoRotulo });
      alertas.push({ nivel: "alerta", titulo: textoTag, resumo, detalhe, status: "Alerta" });
    }

    if (seqCargaElevada >= regras.CARGA_ELEVADA_CONSECUTIVAS) {
      const textoTag = "Carga elevada";
      const resumo = "Consumo elevado mantido por várias leituras. Monitorar.";
      const detalhe = n80Txt !== null
        ? `Uso geral em ${usoTxt}% ou ${n80Txt}% dos núcleos acima de ${cfg.LIMIAR_NUCLEO_ALTO_PCT}% por ${seqCargaElevada} leituras consecutivas.`
        : `Uso geral em ${usoTxt}% por ${seqCargaElevada} leituras consecutivas.`;
      tags.push({ nivel: "alerta", texto: textoTag, regra: "CARGA_ELEVADA", leituras: seqCargaElevada });
      alertas.push({ nivel: "alerta", titulo: textoTag, resumo, detalhe, status: "Alerta" });
    }

    let nivel = "normal";
    let status = "Normal";
    let tagPrincipal = "Operação normal";
    let resumoCurto = "Processador e núcleos operando dentro da faixa normal.";
    let descricao = n80Txt !== null
      ? `Uso geral em ${usoTxt}% e ${n80Txt}% dos núcleos acima de ${cfg.LIMIAR_NUCLEO_ALTO_PCT}%.`
      : `Uso geral em ${usoTxt}% (coleta por núcleo indisponível).`;

    const criticoAtivo = tags.find((t) => t.nivel === "critico");
    const alertaAtivo = tags.find((t) => t.nivel === "alerta");
    const normalPorUso = U < regras.NORMAL_USO_MAX;
    const normalPorNucleos = N80 === null || N80 < regras.NORMAL_NUCLEOS_80_MAX;

    if (criticoAtivo) {
      const alertaCritico = alertas.find((a) => a.nivel === "critico");
      nivel = "critico";
      status = "Crítico / Investigar";
      tagPrincipal = criticoAtivo.texto;
      resumoCurto = alertaCritico.resumo;
      descricao = alertaCritico.detalhe;
    } else if (alertaAtivo) {
      const alertaAtencao = alertas.find((a) => a.nivel === "alerta");
      nivel = "alerta";
      status = "Alerta";
      tagPrincipal = alertaAtivo.texto;
      resumoCurto = alertaAtencao.resumo;
      descricao = alertaAtencao.detalhe;
    } else if (normalPorUso && normalPorNucleos) {
      nivel = "normal";
      status = "Normal";
      if (F !== null && F >= regras.BOOST_SAUDAVEL_FREQ_REL_MIN) {
        tagPrincipal = "Boost pontual saudável";
        resumoCurto = "Carga baixa com aumento pontual de frequência. Saudável.";
        descricao = n80Txt !== null
          ? `Uso geral em ${usoTxt}% com frequência em ${freqTxt}% do máximo e apenas ${n80Txt}% dos núcleos acima de ${cfg.LIMIAR_NUCLEO_ALTO_PCT}%.`
          : `Uso geral em ${usoTxt}% com frequência em ${freqTxt}% do máximo.`;
      } else {
        tagPrincipal = "Operação normal";
        resumoCurto = n80Txt !== null
          ? "Processador e núcleos operando dentro da faixa normal."
          : "Processador operando dentro da faixa normal.";
        descricao = n80Txt !== null
          ? `Uso geral em ${usoTxt}% e ${n80Txt}% dos núcleos acima de ${cfg.LIMIAR_NUCLEO_ALTO_PCT}%.`
          : `Uso geral em ${usoTxt}% (coleta detalhada por núcleo indisponível).`;
      }
      tags.push({ nivel: "normal", texto: tagPrincipal, regra: "NORMAL", leituras: 1 });
    } else {
      nivel = "alerta";
      status = "Alerta";
      tagPrincipal = "Elevação pontual em observação";
      resumoCurto = "Pico pontual detectado. Aguardando confirmação.";
      descricao = n80Txt !== null
        ? `Leitura pontual com uso em ${usoTxt}% e ${n80Txt}% dos núcleos acima de ${cfg.LIMIAR_NUCLEO_ALTO_PCT}%. Aguardando ${regras.CARGA_ELEVADA_CONSECUTIVAS} leituras consecutivas para confirmar alerta.`
        : `Leitura pontual com uso em ${usoTxt}%. Aguardando ${regras.CARGA_ELEVADA_CONSECUTIVAS} leituras consecutivas para confirmar alerta.`;
      tags.push({ nivel: "alerta", texto: tagPrincipal, regra: "TRANSITORIO", leituras: 1 });
    }

    return {
      nivel,
      status,
      tagPrincipal,
      resumoCurto,
      descricao,
      tags,
      alertas,
      metricas: {
        U,
        F,
        N80,
        qtdNucleosAcima80: atual.qtdNucleosAcima80,
        totalNucleos: atual.totalNucleos,
        load1m
      },
      sequencias: {
        regraA: seqRegraA,
        freqBaixaSobCarga: seqFreqBaixa,
        nucleoIsolado: seqNucleoIsolado,
        cargaElevada: seqCargaElevada
      }
    };
  }

  /**
   * Filtra leituras por janela temporal ("atual", "1h", "3h", "6h", "12h", "24h" ou número de horas).
   */
  function filtrarLeiturasPorJanela(leituras, janela, referenciaAgoraMs) {
    const lista = Array.isArray(leituras) ? leituras : [];
    if (lista.length === 0) return [];

    const agora = Number.isFinite(referenciaAgoraMs)
      ? referenciaAgoraMs
      : lista[lista.length - 1].timestamp;

    if (janela === "atual" || janela === 0) {
      return [lista[lista.length - 1]];
    }

    let horas = 1;
    if (typeof janela === "number" && Number.isFinite(janela)) {
      horas = janela;
    } else if (typeof janela === "string") {
      const match = janela.match(/^(\d+(?:\.\d+)?)h$/i);
      horas = match ? Number(match[1]) : 1;
    }

    const limiteInicio = agora - horas * 60 * 60 * 1000;
    return lista.filter((l) => l.timestamp >= limiteInicio && l.timestamp <= agora);
  }

  /**
   * Calcula persistência de processos (>= X1% por >= Y1 capturas | >= X2% por >= Y2 capturas)
   * e agrega o ranking dentro da janela selecionada.
   */
  function analisarProcessos(leiturasJanela, leiturasHistoricoCompleto, modoAtual, configCustom) {
    const cfg = obterConfig(configCustom);
    const pCfg = cfg.PROCESSOS;

    const baseJanela = Array.isArray(leiturasJanela) ? leiturasJanela : [];
    const baseStreaks = (Array.isArray(leiturasHistoricoCompleto) && leiturasHistoricoCompleto.length > 0)
      ? leiturasHistoricoCompleto
      : baseJanela;

    if (baseJanela.length === 0) {
      return { ranking: [], persistentes: [], todos: [] };
    }

    const serieParaStreak = modoAtual ? baseStreaks : baseJanela;
    const mapaStreaks = new Map();

    const nomesConhecidos = new Set();
    serieParaStreak.forEach((l) => {
      (l.processos || []).forEach((p) => nomesConhecidos.add(p.nome));
    });

    nomesConhecidos.forEach((nome) => {
      let seqAtencaoAtual = 0;
      let seqAtencaoMax = 0;
      let seqCriticoAtual = 0;
      let seqCriticoMax = 0;

      for (let i = 0; i < serieParaStreak.length; i++) {
        const proc = (serieParaStreak[i].processos || []).find((p) => p.nome === nome);
        const uso = proc ? proc.uso : 0;

        if (uso >= pCfg.ATENCAO_USO_MIN_X1) {
          seqAtencaoAtual++;
          if (seqAtencaoAtual > seqAtencaoMax) seqAtencaoMax = seqAtencaoAtual;
        } else {
          seqAtencaoAtual = 0;
        }

        if (uso >= pCfg.CRITICO_USO_MIN_X2) {
          seqCriticoAtual++;
          if (seqCriticoAtual > seqCriticoMax) seqCriticoMax = seqCriticoAtual;
        } else {
          seqCriticoAtual = 0;
        }
      }

      const seqAtencaoEfetiva = modoAtual ? seqAtencaoAtual : seqAtencaoMax;
      const seqCriticoEfetiva = modoAtual ? seqCriticoAtual : seqCriticoMax;

      let nivel = "normal";
      let tag = null;
      let recomendacao = null;

      if (seqCriticoEfetiva >= pCfg.CRITICO_CONSECUTIVAS_Y2) {
        nivel = "critico";
        tag = "Processo crítico persistente";
        recomendacao = `Consumo >= ${pCfg.CRITICO_USO_MIN_X2}% mantido por ${seqCriticoEfetiva} leituras consecutivas — investigar possível anomalia ou gargalo.`;
      } else if (seqAtencaoEfetiva >= pCfg.ATENCAO_CONSECUTIVAS_Y1) {
        nivel = "alerta";
        tag = "Processo em uso elevado prolongado";
        recomendacao = `Consumo >= ${pCfg.ATENCAO_USO_MIN_X1}% mantido por ${seqAtencaoEfetiva} leituras consecutivas — verificar se o comportamento é esperado.`;
      }

      mapaStreaks.set(nome, {
        seqAtencaoAtual,
        seqAtencaoMax,
        seqCriticoAtual,
        seqCriticoMax,
        seqEfetiva: nivel === "critico" ? seqCriticoEfetiva : seqAtencaoEfetiva,
        nivel,
        tag,
        recomendacao
      });
    });

    const mapaAgregado = new Map();
    baseJanela.forEach((l) => {
      const porLeitura = new Map();
      (l.processos || []).forEach((proc) => {
        const atualLeitura = porLeitura.get(proc.nome);
        if (!atualLeitura || proc.uso > atualLeitura.uso) {
          porLeitura.set(proc.nome, proc);
        }
      });

      porLeitura.forEach((proc) => {
        let item = mapaAgregado.get(proc.nome);
        if (!item) {
          item = {
            nome: proc.nome,
            somaUso: 0,
            ocorrencias: 0,
            usoMaximo: 0,
            usoAtual: proc.uso,
            nucleosContagem: new Map(),
            ultimoNucleo: proc.nucleo
          };
          mapaAgregado.set(proc.nome, item);
        }
        item.somaUso += proc.uso;
        item.ocorrencias += 1;
        if (proc.uso > item.usoMaximo) item.usoMaximo = proc.uso;
        item.usoAtual = proc.uso;
        item.ultimoNucleo = proc.nucleo;
        item.nucleosContagem.set(proc.nucleo, (item.nucleosContagem.get(proc.nucleo) || 0) + 1);
      });
    });

    const listaCompleta = Array.from(mapaAgregado.values()).map((item) => {
      let nucleoPredominante = item.ultimoNucleo || "N/D";
      let maiorFreqNucleo = 0;
      item.nucleosContagem.forEach((qtd, nuc) => {
        if (qtd > maiorFreqNucleo) {
          maiorFreqNucleo = qtd;
          nucleoPredominante = nuc;
        }
      });

      const streak = mapaStreaks.get(item.nome) || {
        seqAtencaoAtual: 0,
        seqAtencaoMax: 0,
        seqCriticoAtual: 0,
        seqCriticoMax: 0,
        seqEfetiva: 0,
        nivel: "normal",
        tag: null,
        recomendacao: null
      };

      const usoMedio = arredondar(item.somaUso / Math.max(1, item.ocorrencias), 1);

      return {
        nome: item.nome,
        usoExibido: modoAtual ? item.usoAtual : usoMedio,
        usoAtual: item.usoAtual,
        usoMedio,
        usoMaximo: arredondar(item.usoMaximo, 1),
        ocorrencias: item.ocorrencias,
        nucleo: modoAtual ? item.ultimoNucleo : nucleoPredominante,
        nivel: streak.nivel,
        tag: streak.tag,
        recomendacao: streak.recomendacao,
        sequenciaConsecutiva: streak.seqEfetiva,
        seqAtencaoMax: streak.seqAtencaoMax,
        seqCriticoMax: streak.seqCriticoMax
      };
    });

    listaCompleta.sort((a, b) => b.usoExibido - a.usoExibido || b.usoMaximo - a.usoMaximo);

    const ranking = listaCompleta.slice(0, pCfg.LIMITE_RANKING);
    const persistentes = listaCompleta
      .filter((p) => p.tag !== null)
      .sort((a, b) => {
        const peso = { critico: 2, alerta: 1, normal: 0 };
        return (peso[b.nivel] - peso[a.nivel]) || (b.usoMaximo - a.usoMaximo);
      });

    return { ranking, persistentes, todos: listaCompleta };
  }

  /**
   * Extrai picos de CPU acima de LIMIAR_PICO_CPU_PCT (> 80%, inclusive 100%)
   * associados ao processo líder registrado naquele timestamp.
   */
  function extrairPicosCpu(leituras, configCustom) {
    const cfg = obterConfig(configCustom);
    const lista = Array.isArray(leituras) ? leituras : [];

    return lista
      .filter((l) => l && l.usoGeral > cfg.LIMIAR_PICO_CPU_PCT)
      .map((l) => {
        const lider = l.processoLider || (Array.isArray(l.processos) && l.processos[0]) || null;
        return {
          timestamp: l.timestamp,
          usoGeral: l.usoGeral,
          freqAtualGhz: l.freqAtualGhz,
          freqRelativaPct: l.freqRelativaPct,
          percentualNucleosAcima80: l.percentualNucleosAcima80,
          qtdNucleosAcima80: l.qtdNucleosAcima80,
          totalNucleos: l.totalNucleos,
          processoLider: lider
            ? {
                nome: lider.nome,
                uso: lider.uso,
                nucleo: lider.nucleo || "N/D",
                nomeDisponivel: lider.nomeDisponivel !== false
              }
            : { nome: "Indisponível", uso: null, nucleo: "N/D", nomeDisponivel: false }
        };
      });
  }

  global.CpuDiscretizacao = Object.freeze({
    gerarRotulosNucleos,
    normalizarLeituraCpu,
    avaliarEstadoCpu,
    filtrarLeiturasPorJanela,
    analisarProcessos,
    extrairPicosCpu
  });
})(typeof window !== "undefined" ? window : globalThis);
