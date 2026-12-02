var database = require("../database/config");

function normalizarTexto(texto) {
  return String(texto || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .trim()
    .toLowerCase();
}

function paraNumeroValido(valor) {
  if (valor === null || valor === undefined || valor === "") return null;
  var n = Number(valor);
  return Number.isFinite(n) ? n : null;
}

function arredondar(valor, casas) {
  if (!Number.isFinite(valor)) return null;
  var fator = Math.pow(10, casas || 1);
  return Math.round(valor * fator) / fator;
}

function parsearNucleosFabricante(fabricante) {
  var texto = String(fabricante || "").trim();
  var match = texto.match(/(\d+)\s*F\s*\/\s*(\d+)\s*L/i);
  if (!match) {
    return { nucleosFisicos: null, nucleosLogicos: null };
  }
  return {
    nucleosFisicos: Number(match[1]),
    nucleosLogicos: Number(match[2])
  };
}

function extrairIndiceNucleo(nomeComponente) {
  var norm = normalizarTexto(nomeComponente);
  var match = norm.match(/^nucleo\s+c(\d+)$/);
  return match ? Number(match[1]) : null;
}

function extrairIndiceTopProcesso(nomeComponente) {
  var norm = normalizarTexto(nomeComponente);
  var match = norm.match(/^top\s+processo\s+(\d+)$/);
  return match ? Number(match[1]) : null;
}

function formatarDataHoraMySql(valor) {
  if (!valor) return null;
  if (valor instanceof Date && Number.isFinite(valor.getTime())) {
    var ano = valor.getFullYear();
    var mes = String(valor.getMonth() + 1).padStart(2, "0");
    var dia = String(valor.getDate()).padStart(2, "0");
    var hh = String(valor.getHours()).padStart(2, "0");
    var mm = String(valor.getMinutes()).padStart(2, "0");
    var ss = String(valor.getSeconds()).padStart(2, "0");
    return `${ano}-${mes}-${dia} ${hh}:${mm}:${ss}`;
  }
  return String(valor).trim();
}

function parsearDataHoraMySql(valor) {
  if (valor instanceof Date && Number.isFinite(valor.getTime())) {
    return valor.getTime();
  }
  if (typeof valor === "number" && Number.isFinite(valor)) {
    return valor;
  }
  var texto = String(valor || "").trim();
  if (!texto) return null;
  var isoLocal = texto.includes("T") ? texto : texto.replace(" ", "T");
  var ms = Date.parse(isoLocal);
  return Number.isFinite(ms) ? ms : null;
}

function montarDescricaoProcessador(modeloCpu, nucleosFisicos, totalNucleos) {
  var partes = [];
  if (modeloCpu) {
    partes.push(modeloCpu);
  } else {
    partes.push("Processador não identificado");
  }

  var detalhesNucleos = [];
  if (Number.isFinite(nucleosFisicos) && nucleosFisicos > 0) {
    detalhesNucleos.push(`${nucleosFisicos} físicos`);
  }
  if (Number.isFinite(totalNucleos) && totalNucleos > 0) {
    detalhesNucleos.push(`${totalNucleos} lógicos`);
  }

  if (detalhesNucleos.length > 0) {
    partes.push(detalhesNucleos.join(" · "));
  }
  return partes.join(" / ");
}

function montarRespostaDashboardCpu(params) {
  var servidorRow = params.servidorRow;
  var componentesRows = Array.isArray(params.componentesRows) ? params.componentesRows : [];
  var limitesRows = Array.isArray(params.limitesRows) ? params.limitesRows : [];
  var capturasRows = Array.isArray(params.capturasRows) ? params.capturasRows : [];
  var alertasRows = Array.isArray(params.alertasRows) ? params.alertasRows : [];
  var ultimaCapturaGeral = params.ultimaCapturaGeral ? formatarDataHoraMySql(params.ultimaCapturaGeral) : null;
  var horas = Number(params.horas) || 1;

  var compProcessador = null;
  var compFreqCpu = null;
  var compUsoFreq = null;
  var compNucleosAlta = null;
  var compPctNucleosAlta = null;
  var compProcAtivos = null;
  var compProcPersist = null;
  var compLoad1m = null;
  var compsNucleos = [];
  var compsTopProcessos = [];
  var componentesDetalhada = [];
  var mapaComponentes = new Map();

  componentesRows.forEach(function (comp) {
    mapaComponentes.set(Number(comp.id), comp);
    var tipoNorm = normalizarTexto(comp.tipo_componente);
    var nomeNorm = normalizarTexto(comp.nome);

    if (tipoNorm === "cpu") {
      if (nomeNorm === "processador" || !compProcessador) {
        compProcessador = comp;
      }
      return;
    }

    if (tipoNorm === "cpu_detalhada") {
      componentesDetalhada.push(comp);
      if (nomeNorm === "frequencia cpu") {
        compFreqCpu = comp;
      } else if (nomeNorm === "uso de frequencia") {
        compUsoFreq = comp;
      } else if (nomeNorm === "nucleos em alta") {
        compNucleosAlta = comp;
      } else if (nomeNorm === "percentual nucleos em alta") {
        compPctNucleosAlta = comp;
      } else if (nomeNorm === "processos ativos") {
        compProcAtivos = comp;
      } else if (nomeNorm === "processos persistentes") {
        compProcPersist = comp;
      } else if (nomeNorm === "load 1m") {
        compLoad1m = comp;
      } else {
        var idxNucleo = extrairIndiceNucleo(comp.nome);
        if (idxNucleo !== null) {
          compsNucleos.push({ indice: idxNucleo, comp: comp });
          return;
        }
        var idxTop = extrairIndiceTopProcesso(comp.nome);
        if (idxTop !== null) {
          compsTopProcessos.push({ slot: idxTop, comp: comp });
        }
      }
    }
  });

  compsNucleos.sort(function (a, b) { return a.indice - b.indice; });
  compsTopProcessos.sort(function (a, b) { return a.slot - b.slot; });

  var modeloCpu = compProcessador && compProcessador.modelo ? String(compProcessador.modelo).trim() : null;
  var parsedFab = parsearNucleosFabricante(compProcessador ? compProcessador.fabricante : null);

  var capNucleosAlta = compNucleosAlta ? paraNumeroValido(compNucleosAlta.capacidade) : null;
  var totalNucleos = compsNucleos.length > 0
    ? compsNucleos.length
    : (capNucleosAlta !== null && capNucleosAlta > 0
      ? Math.round(capNucleosAlta)
      : parsedFab.nucleosLogicos);

  var capFreq = compFreqCpu ? paraNumeroValido(compFreqCpu.capacidade) : null;
  var capProc = compProcessador ? paraNumeroValido(compProcessador.capacidade) : null;
  var candidatosFreqMax = [capFreq, capProc].filter(function (v) { return v !== null && v > 0; });
  var freqMaxima = candidatosFreqMax.length > 0 ? arredondar(Math.max.apply(null, candidatosFreqMax), 2) : null;

  var processadorDescricao = montarDescricaoProcessador(modeloCpu, parsedFab.nucleosFisicos, totalNucleos);

  // Agrupar capturas por momento (criado_em)
  var ciclosMapa = new Map();
  capturasRows.forEach(function (row) {
    var chaveTempo = formatarDataHoraMySql(row.criado_em);
    if (!chaveTempo) return;

    var ciclo = ciclosMapa.get(chaveTempo);
    if (!ciclo) {
      ciclo = {
        criadoEm: chaveTempo,
        timestamp: parsearDataHoraMySql(chaveTempo),
        valoresPorComp: new Map()
      };
      ciclosMapa.set(chaveTempo, ciclo);
    }
    var valorNum = paraNumeroValido(row.valor);
    if (valorNum !== null) {
      ciclo.valoresPorComp.set(Number(row.id_componente), valorNum);
    }
  });

  var ciclosOrdenados = Array.from(ciclosMapa.values()).sort(function (a, b) {
    return (a.timestamp || 0) - (b.timestamp || 0);
  });

  var temAlgumaCapturaNucleos = false;
  var temAlgumaCapturaFreq = false;
  var temAlgumaCapturaLoad = false;

  var historicoBruto = [];
  ciclosOrdenados.forEach(function (ciclo) {
    if (!Number.isFinite(ciclo.timestamp)) return;
    var vals = ciclo.valoresPorComp;

    var usoNucleos = [];
    if (compsNucleos.length > 0) {
      compsNucleos.forEach(function (item) {
        var v = vals.get(Number(item.comp.id));
        if (v !== undefined && v !== null) {
          usoNucleos.push(arredondar(v, 1));
        }
      });
    }
    if (usoNucleos.length > 0) {
      temAlgumaCapturaNucleos = true;
    }

    var usoGeral = compProcessador ? vals.get(Number(compProcessador.id)) : undefined;
    if (usoGeral === undefined || usoGeral === null) {
      if (usoNucleos.length > 0) {
        var somaNuc = usoNucleos.reduce(function (acc, v) { return acc + v; }, 0);
        usoGeral = arredondar(somaNuc / usoNucleos.length, 1);
      } else {
        return; // Ciclo sem medição principal nem de núcleos
      }
    } else {
      usoGeral = arredondar(usoGeral, 1);
    }

    var freqAtualGhz = compFreqCpu && vals.has(Number(compFreqCpu.id))
      ? arredondar(vals.get(Number(compFreqCpu.id)), 2)
      : null;
    if (freqAtualGhz !== null) temAlgumaCapturaFreq = true;

    var freqRelativaPct = compUsoFreq && vals.has(Number(compUsoFreq.id))
      ? arredondar(vals.get(Number(compUsoFreq.id)), 1)
      : null;
    if (freqRelativaPct === null && freqAtualGhz !== null && freqMaxima !== null && freqMaxima > 0) {
      freqRelativaPct = arredondar((freqAtualGhz / freqMaxima) * 100, 1);
    }

    var qtdNucleosAcima80 = null;
    if (usoNucleos.length > 0) {
      qtdNucleosAcima80 = usoNucleos.filter(function (v) { return v >= 80; }).length;
    } else if (compNucleosAlta && vals.has(Number(compNucleosAlta.id))) {
      qtdNucleosAcima80 = Math.max(0, Math.round(vals.get(Number(compNucleosAlta.id))));
      temAlgumaCapturaNucleos = true;
    }

    var percentualNucleosAcima80 = null;
    if (compPctNucleosAlta && vals.has(Number(compPctNucleosAlta.id))) {
      percentualNucleosAcima80 = arredondar(vals.get(Number(compPctNucleosAlta.id)), 1);
    } else if (qtdNucleosAcima80 !== null && totalNucleos && totalNucleos > 0) {
      percentualNucleosAcima80 = arredondar((qtdNucleosAcima80 / totalNucleos) * 100, 1);
    }

    var load1m = compLoad1m && vals.has(Number(compLoad1m.id))
      ? arredondar(vals.get(Number(compLoad1m.id)), 2)
      : null;
    if (load1m !== null) temAlgumaCapturaLoad = true;

    var processosAtivos = compProcAtivos && vals.has(Number(compProcAtivos.id))
      ? Math.max(0, Math.round(vals.get(Number(compProcAtivos.id))))
      : null;

    var processosPersistentesColetor = compProcPersist && vals.has(Number(compProcPersist.id))
      ? Math.max(0, Math.round(vals.get(Number(compProcPersist.id))))
      : null;

    var topSlots = [];
    compsTopProcessos.forEach(function (item) {
      if (vals.has(Number(item.comp.id))) {
        topSlots.push({
          slot: item.slot,
          uso: arredondar(vals.get(Number(item.comp.id)), 1),
          comp: item.comp
        });
      }
    });
    topSlots.sort(function (a, b) { return b.uso - a.uso || a.slot - b.slot; });

    historicoBruto.push({
      timestamp: ciclo.timestamp,
      criadoEm: ciclo.criadoEm,
      usoGeral: usoGeral,
      freqAtualGhz: freqAtualGhz,
      freqMaxGhz: freqMaxima,
      freqRelativaPct: freqRelativaPct,
      usoNucleos: usoNucleos,
      totalNucleos: usoNucleos.length > 0 ? usoNucleos.length : (totalNucleos || 0),
      qtdNucleosAcima80: qtdNucleosAcima80,
      percentualNucleosAcima80: percentualNucleosAcima80,
      load1m: load1m,
      processosAtivos: processosAtivos,
      processosPersistentesColetor: processosPersistentesColetor,
      _topSlots: topSlots
    });
  });

  // Apenas o último ciclo que possui Top Processo 01..05 reflete com segurança o metadata atual de `componente`
  var ultimoIdxComTopProc = -1;
  for (var i = historicoBruto.length - 1; i >= 0; i--) {
    if (historicoBruto[i]._topSlots.length > 0) {
      ultimoIdxComTopProc = i;
      break;
    }
  }

  var processosAtuais = [];
  var historico = historicoBruto.map(function (item, idx) {
    var topSlots = item._topSlots;
    var processos = [];
    var processoLiderSlot = null;

    if (topSlots.length > 0) {
      if (idx === ultimoIdxComTopProc) {
        processos = topSlots
          .filter(function (s) {
            return s.comp && s.comp.modelo && String(s.comp.modelo).trim() !== "";
          })
          .map(function (s) {
            var pidNum = paraNumeroValido(s.comp.capacidade);
            return {
              nome: String(s.comp.modelo).trim(),
              uso: s.uso,
              nucleo: s.comp.fabricante ? String(s.comp.fabricante).trim() : "N/D",
              pid: pidNum !== null ? Math.round(pidNum) : null,
              slot: s.slot,
              origemNome: "banco_atual"
            };
          });
        processosAtuais = processos;
      } else {
        processoLiderSlot = {
          slot: topSlots[0].slot,
          uso: topSlots[0].uso,
          nomeDisponivel: false
        };
      }
    }

    return {
      timestamp: item.timestamp,
      criadoEm: item.criadoEm,
      usoGeral: item.usoGeral,
      freqAtualGhz: item.freqAtualGhz,
      freqMaxGhz: item.freqMaxGhz,
      freqRelativaPct: item.freqRelativaPct,
      usoNucleos: item.usoNucleos,
      totalNucleos: item.totalNucleos,
      qtdNucleosAcima80: item.qtdNucleosAcima80,
      percentualNucleosAcima80: item.percentualNucleosAcima80,
      load1m: item.load1m,
      processosAtivos: item.processosAtivos,
      processosPersistentesColetor: item.processosPersistentesColetor,
      processos: processos,
      processoLiderSlot: processoLiderSlot
    };
  });

  var limitesCpu = limitesRows.map(function (lim) {
    return {
      componente: lim.nome_componente,
      criticidade: lim.criticidade,
      valorMinimo: paraNumeroValido(lim.valor_minimo),
      valorMaximo: paraNumeroValido(lim.valor_maximo),
      nivelAlerta: lim.nivel_alerta || lim.criticidade,
      statusAlerta: lim.status_alerta || null
    };
  });

  var alertasRecentes = alertasRows.map(function (al) {
    return {
      idCaptura: Number(al.id_captura),
      dataCaptura: formatarDataHoraMySql(al.data_captura),
      timestamp: parsearDataHoraMySql(al.data_captura),
      componente: al.componente,
      valor: paraNumeroValido(al.valor),
      unidadeMedida: al.unidade_medida,
      criticidade: al.criticidade,
      nivelAlerta: al.nivel_alerta,
      statusAlerta: al.status_alerta
    };
  });

  var temCapturas = historico.length > 0;
  var temCpuDetalhada = componentesDetalhada.length > 0;
  var observacoes = [];

  if (!temCapturas) {
    if (ultimaCapturaGeral) {
      observacoes.push(`Nenhuma captura de CPU nas últimas ${horas}h. Última leitura no banco em ${ultimaCapturaGeral}.`);
    } else {
      observacoes.push("Nenhuma captura de CPU registrada para este servidor.");
    }
  }
  if (!temCpuDetalhada) {
    observacoes.push("Componentes CPU_DETALHADA não detectados; exibindo somente uso geral do processador.");
  } else {
    if (temCapturas && !temAlgumaCapturaNucleos) {
      observacoes.push("Nenhuma leitura individual por núcleo registrada na janela.");
    }
    if (temCapturas && !temAlgumaCapturaFreq) {
      observacoes.push("Leituras de frequência da CPU indisponíveis na janela.");
    }
    if (temCapturas && !temAlgumaCapturaLoad) {
      observacoes.push("Fila de execução (Load 1 min) não registrada para este host/janela.");
    }
    if (processosAtuais.length > 0) {
      observacoes.push("O schema atual armazena o nome apenas da leitura mais recente dos processos (Top Processo 01..05).");
    }
  }

  return {
    servidor: {
      id: Number(servidorRow.id),
      hostname: servidorRow.hostname,
      ip: servidorRow.ip,
      responsabilidade: servidorRow.responsabilidade,
      status: servidorRow.status,
      numeroSerie: servidorRow.numero_serie,
      sistemaOperacional: servidorRow.sistema_operacional,
      versaoSo: servidorRow.versao_so,
      localizacao: servidorRow.localizacao || null,
      empresa: servidorRow.empresa
    },
    hardware: {
      modeloCpu: modeloCpu,
      processador: processadorDescricao,
      nucleosFisicos: parsedFab.nucleosFisicos,
      nucleosLogicos: parsedFab.nucleosLogicos || totalNucleos || null,
      totalNucleos: totalNucleos || 0,
      freqMaxima: freqMaxima
    },
    janelaHoras: horas,
    historico: historico,
    processosAtuais: processosAtuais,
    limitesCpu: limitesCpu,
    alertasRecentes: alertasRecentes,
    disponibilidade: {
      temCapturas: temCapturas,
      temCpuDetalhada: temCpuDetalhada,
      temNucleos: temAlgumaCapturaNucleos,
      temFrequencia: temAlgumaCapturaFreq,
      temLoad1m: temAlgumaCapturaLoad,
      temProcessosAtuais: processosAtuais.length > 0,
      temHistoricoProcessosPorNome: false,
      ultimaCapturaGeral: ultimaCapturaGeral,
      observacoes: observacoes
    }
  };
}

function listarServidores(empresa) {
  var instrucao = `
    SELECT
      servidor.id,
      servidor.hostname,
      servidor.ip,
      servidor.responsabilidade,
      servidor.status,
      CONCAT_WS(' - ', localidade.bairro, CONCAT(localidade.cidade, '/', localidade.estado)) AS localizacao,
      comp_cpu.modelo AS modelo_cpu,
      comp_cpu.fabricante AS fabricante_cpu,
      comp_cpu.capacidade AS capacidade_cpu,
      (
        SELECT COUNT(*)
        FROM componente c_nuc
        JOIN tipo_componente tc_nuc ON tc_nuc.id = c_nuc.id_tipo
        WHERE c_nuc.id_servidor = servidor.id
          AND c_nuc.status = 'ATIVO'
          AND tc_nuc.nome = 'CPU_DETALHADA'
          AND c_nuc.nome LIKE 'Núcleo C%'
      ) AS qtd_nucleos_componentes,
      EXISTS (
        SELECT 1
        FROM componente c_det
        JOIN tipo_componente tc_det ON tc_det.id = c_det.id_tipo
        WHERE c_det.id_servidor = servidor.id
          AND c_det.status = 'ATIVO'
          AND tc_det.nome = 'CPU_DETALHADA'
      ) AS tem_cpu_detalhada,
      (
        SELECT DATE_FORMAT(MAX(cap.criado_em), '%Y-%m-%d %H:%i:%s')
        FROM captura cap
        JOIN componente c_cap ON c_cap.id = cap.id_componente
        JOIN tipo_componente tc_cap ON tc_cap.id = c_cap.id_tipo
        WHERE c_cap.id_servidor = servidor.id
          AND tc_cap.nome IN ('CPU', 'CPU_DETALHADA')
      ) AS ultima_captura_cpu
    FROM servidor
    JOIN equipamento ON servidor.id_equipamento = equipamento.id
    JOIN empresa ON equipamento.id_empresa = empresa.id
    LEFT JOIN localidade ON servidor.id_local = localidade.id
    LEFT JOIN componente comp_cpu
      ON comp_cpu.id = (
        SELECT c_proc.id
        FROM componente c_proc
        JOIN tipo_componente tc_proc ON tc_proc.id = c_proc.id_tipo
        WHERE c_proc.id_servidor = servidor.id
          AND c_proc.status = 'ATIVO'
          AND tc_proc.nome = 'CPU'
        ORDER BY CASE WHEN LOWER(c_proc.nome) = 'processador' THEN 0 ELSE 1 END, c_proc.id ASC
        LIMIT 1
      )
    WHERE empresa.razao_social = ?
    ORDER BY servidor.hostname ASC, servidor.id ASC;
  `;

  return database.executar(instrucao, [empresa]).then(function (linhas) {
    return (linhas || []).map(function (row) {
      var fab = parsearNucleosFabricante(row.fabricante_cpu);
      var qtdComp = Number(row.qtd_nucleos_componentes) || 0;
      var nucleosLogicos = qtdComp > 0 ? qtdComp : fab.nucleosLogicos;
      var freqMax = paraNumeroValido(row.capacidade_cpu);

      return {
        id: Number(row.id),
        hostname: row.hostname,
        ip: row.ip,
        responsabilidade: row.responsabilidade,
        status: row.status,
        localizacao: row.localizacao || null,
        modeloCpu: row.modelo_cpu ? String(row.modelo_cpu).trim() : null,
        nucleosFisicos: fab.nucleosFisicos,
        nucleosLogicos: nucleosLogicos || null,
        freqMaxima: freqMax !== null && freqMax > 0 ? arredondar(freqMax, 2) : null,
        temCpuDetalhada: Boolean(row.tem_cpu_detalhada),
        ultimaCapturaCpu: row.ultima_captura_cpu || null
      };
    });
  });
}

function obterDashboardCpu(empresa, idServidor, horas) {
  var horasJanela = Math.min(24, Math.max(1, Math.floor(Number(horas) || 1)));

  var sqlServidor = `
    SELECT
      servidor.id,
      servidor.hostname,
      servidor.ip,
      servidor.responsabilidade,
      servidor.status,
      servidor.sistema_operacional,
      servidor.versao_so,
      equipamento.numero_serie,
      empresa.razao_social AS empresa,
      CONCAT_WS(' - ', localidade.bairro, CONCAT(localidade.cidade, '/', localidade.estado)) AS localizacao
    FROM servidor
    JOIN equipamento ON servidor.id_equipamento = equipamento.id
    JOIN empresa ON equipamento.id_empresa = empresa.id
    LEFT JOIN localidade ON servidor.id_local = localidade.id
    WHERE empresa.razao_social = ?
      AND servidor.id = ?
    LIMIT 1;
  `;

  return database.executar(sqlServidor, [empresa, idServidor]).then(function (servidores) {
    var servidorRow = servidores && servidores[0];
    if (!servidorRow) return null;

    var sqlComponentes = `
      SELECT
        c.id,
        c.nome,
        c.fabricante,
        c.modelo,
        c.capacidade,
        c.unidade_medida,
        tc.nome AS tipo_componente
      FROM componente c
      JOIN tipo_componente tc ON tc.id = c.id_tipo
      WHERE c.id_servidor = ?
        AND c.status = 'ATIVO'
        AND tc.nome IN ('CPU', 'CPU_DETALHADA')
      ORDER BY c.id ASC;
    `;

    var sqlLimites = `
      SELECT
        c.nome AS nome_componente,
        pl.criticidade,
        pl.valor_minimo,
        pl.valor_maximo,
        a.nivel AS nivel_alerta,
        a.status AS status_alerta
      FROM parametro_limite pl
      JOIN componente c ON c.id = pl.id_componente
      JOIN tipo_componente tc ON tc.id = c.id_tipo
      LEFT JOIN alerta a ON a.id = pl.alertaId
      WHERE c.id_servidor = ?
        AND c.status = 'ATIVO'
        AND pl.ativo = 1
        AND tc.nome IN ('CPU', 'CPU_DETALHADA')
      ORDER BY c.id ASC, pl.valor_minimo ASC;
    `;

    var sqlCapturas = `
      SELECT
        cap.id,
        cap.id_componente,
        cap.valor,
        DATE_FORMAT(cap.criado_em, '%Y-%m-%d %H:%i:%s') AS criado_em
      FROM captura cap
      JOIN componente c ON c.id = cap.id_componente
      JOIN tipo_componente tc ON tc.id = c.id_tipo
      WHERE c.id_servidor = ?
        AND c.status = 'ATIVO'
        AND tc.nome IN ('CPU', 'CPU_DETALHADA')
        AND cap.criado_em >= DATE_SUB(CURRENT_TIMESTAMP, INTERVAL ? HOUR)
        AND cap.criado_em <= CURRENT_TIMESTAMP
      ORDER BY cap.criado_em ASC, cap.id ASC;
    `;

    var sqlAlertas = `
      SELECT
        v.id_captura,
        DATE_FORMAT(v.data_captura, '%Y-%m-%d %H:%i:%s') AS data_captura,
        v.componente,
        v.valor,
        v.unidade_medida,
        v.criticidade,
        v.nivel_alerta,
        v.status_alerta
      FROM vwCapturaAlerta v
      JOIN componente c ON c.id_servidor = v.id_servidor AND c.nome = v.componente
      JOIN tipo_componente tc ON tc.id = c.id_tipo
      WHERE v.id_servidor = ?
        AND tc.nome IN ('CPU', 'CPU_DETALHADA')
        AND v.criticidade IN ('MEDIO', 'ALTO', 'CRITICO')
        AND v.data_captura >= DATE_SUB(CURRENT_TIMESTAMP, INTERVAL ? HOUR)
      ORDER BY v.data_captura DESC, v.id_captura DESC
      LIMIT 30;
    `;

    var sqlUltimaCaptura = `
      SELECT
        DATE_FORMAT(MAX(cap.criado_em), '%Y-%m-%d %H:%i:%s') AS ultima_captura
      FROM captura cap
      JOIN componente c ON c.id = cap.id_componente
      JOIN tipo_componente tc ON tc.id = c.id_tipo
      WHERE c.id_servidor = ?
        AND c.status = 'ATIVO'
        AND tc.nome IN ('CPU', 'CPU_DETALHADA');
    `;

    return Promise.all([
      database.executar(sqlComponentes, [idServidor]),
      database.executar(sqlLimites, [idServidor]),
      database.executar(sqlCapturas, [idServidor, horasJanela]),
      database.executar(sqlAlertas, [idServidor, horasJanela]),
      database.executar(sqlUltimaCaptura, [idServidor])
    ]).then(function (resultados) {
      var ultimaRow = resultados[4] && resultados[4][0];
      return montarRespostaDashboardCpu({
        servidorRow: servidorRow,
        componentesRows: resultados[0],
        limitesRows: resultados[1],
        capturasRows: resultados[2],
        alertasRows: resultados[3],
        ultimaCapturaGeral: ultimaRow ? ultimaRow.ultima_captura : null,
        horas: horasJanela
      });
    });
  });
}

module.exports = {
  listarServidores,
  obterDashboardCpu,
  montarRespostaDashboardCpu,
  normalizarTexto,
  parsearNucleosFabricante,
  extrairIndiceNucleo,
  extrairIndiceTopProcesso,
  parsearDataHoraMySql
};
