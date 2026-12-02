(function (global) {
  "use strict";

  function obterDisc() {
    return global.CpuDiscretizacao;
  }

  function obterConfig() {
    return global.CPU_CONFIG;
  }

  function formatarDecimal(valor, casas = 1) {
    if (valor === null || valor === undefined || !Number.isFinite(Number(valor))) return "N/D";
    return Number(valor).toFixed(casas).replace(".", ",");
  }

  function formatarHoraCompleta(ts) {
    return new Date(ts).toLocaleTimeString("pt-BR", {
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit"
    });
  }

  function formatarDataHora(ts) {
    return new Date(ts).toLocaleString("pt-BR", {
      day: "2-digit",
      month: "2-digit",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit"
    });
  }

  function escaparHtml(texto) {
    return String(texto ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  /**
   * Consolida os dados do Relatório do Analista considerando APENAS
   * a última 1 hora a partir do momento do clique do analista.
   */
  function gerarDadosRelatorio1h(estadoServidor, referenciaCliqueMs) {
    const cfg = obterConfig();
    const disc = obterDisc();
    const fimMs = Number.isFinite(referenciaCliqueMs) ? referenciaCliqueMs : Date.now();
    const horas = cfg.RELATORIO_ANALISTA_HORAS || 1;
    const inicioMs = fimMs - horas * 60 * 60 * 1000;

    const historicoCompleto = Array.isArray(estadoServidor && estadoServidor.historico)
      ? estadoServidor.historico
      : [];

    const leituras1h = disc.filtrarLeiturasPorJanela(historicoCompleto, horas, fimMs);
    const avaliacao = disc.avaliarEstadoCpu(leituras1h, estadoServidor, cfg);
    const picos = disc.extrairPicosCpu(leituras1h, cfg);
    const analiseProc = disc.analisarProcessos(leituras1h, leituras1h, false, cfg);

    // Estatísticas da última 1h
    const usos = leituras1h.map((l) => l.usoGeral).filter((u) => u !== null);
    const freqs = leituras1h.map((l) => l.freqAtualGhz).filter((f) => f !== null);
    const freqsRel = leituras1h.map((l) => l.freqRelativaPct).filter((f) => f !== null);
    const n80Lista = leituras1h.map((l) => l.percentualNucleosAcima80).filter((v) => v !== null);

    const media = (arr) => (arr.length ? arr.reduce((a, b) => a + b, 0) / arr.length : null);
    const maximo = (arr) => (arr.length ? Math.max(...arr) : null);

    // Distribuição de estados ao longo da última 1h (avaliada progressivamente)
    const distribuicaoEstados = { normal: 0, alerta: 0, critico: 0 };
    for (let i = 0; i < leituras1h.length; i++) {
      const avPasso = disc.avaliarEstadoCpu(leituras1h.slice(0, i + 1), estadoServidor, cfg);
      distribuicaoEstados[avPasso.nivel] = (distribuicaoEstados[avPasso.nivel] || 0) + 1;
    }

    const ultima = leituras1h.length > 0 ? leituras1h[leituras1h.length - 1] : null;
    const totalNucleos = ultima ? ultima.totalNucleos : (estadoServidor && estadoServidor.nucleosLogicos ? estadoServidor.nucleosLogicos : 0);
    const qtdNucleosAcima80Atual = ultima ? ultima.qtdNucleosAcima80 : null;
    const alertasBanco1h = Array.isArray(estadoServidor && estadoServidor.alertasRecentes)
      ? estadoServidor.alertasRecentes.filter((al) => {
          const ts = Number(al.timestamp);
          return !Number.isFinite(ts) || (ts >= inicioMs && ts <= fimMs);
        })
      : [];
    const observacoesDisponibilidade = estadoServidor
      && estadoServidor.disponibilidade
      && Array.isArray(estadoServidor.disponibilidade.observacoes)
      ? estadoServidor.disponibilidade.observacoes
      : [];

    const servidorNome = estadoServidor
      ? (estadoServidor.hostname || String(estadoServidor.id || "N/D"))
      : "N/D";

    return {
      servidor: servidorNome,
      idServidor: estadoServidor ? estadoServidor.id : null,
      processador: estadoServidor ? estadoServidor.processador : "N/D",
      janelaHoras: horas,
      inicioMs,
      fimMs,
      totalLeituras: leituras1h.length,
      totalNucleos,
      avaliacao,
      distribuicaoEstados,
      resumoMetricas: {
        usoAtualPct: ultima ? ultima.usoGeral : null,
        usoMedioPct: media(usos),
        usoPicoPct: maximo(usos),
        freqAtualGhz: ultima ? ultima.freqAtualGhz : null,
        freqMaxGhz: estadoServidor ? estadoServidor.freqMaxima : null,
        freqMediaGhz: media(freqs),
        freqRelativaAtualPct: ultima ? ultima.freqRelativaPct : null,
        freqRelativaMediaPct: media(freqsRel),
        nucleos80AtualPct: ultima ? ultima.percentualNucleosAcima80 : null,
        nucleos80PicoPct: maximo(n80Lista),
        qtdNucleosAcima80Atual,
        load1m: ultima ? ultima.load1m : null
      },
      picosAcima80: picos,
      processosPersistentes: analiseProc.persistentes,
      rankingProcessos1h: analiseProc.ranking,
      alertasBanco1h,
      observacoesDisponibilidade
    };
  }

  function renderizarTagHtml(nivel, texto) {
    const classeNivel = nivel === "critico" ? "obs-tag-critico" : (nivel === "alerta" ? "obs-tag-alerta" : "obs-tag-normal");
    return `<span class="obs-tag ${classeNivel}">${escaparHtml(texto)}</span>`;
  }

  function montarConteudoHtml(dados) {
    const m = dados.resumoMetricas;
    const av = dados.avaliacao;

    const tagsHtml = av.tags.length > 0
      ? av.tags.map((t) => renderizarTagHtml(t.nivel, t.texto)).join("")
      : renderizarTagHtml("normal", "Operação normal");

    const alertasHtml = av.alertas.length > 0
      ? av.alertas.map((a) => `
          <div class="relatorio-alerta-item relatorio-alerta-${escaparHtml(a.nivel)}">
            <strong>[${escaparHtml(a.status)}] ${escaparHtml(a.titulo)}</strong>
            <p>${escaparHtml(a.detalhe)}</p>
          </div>
        `).join("")
      : `<p class="relatorio-vazio">Nenhum alerta crítico ou de atenção ativo na última 1 hora.</p>`;

    const picosRows = dados.picosAcima80.length > 0
      ? dados.picosAcima80.map((p) => {
          const nomeLiderTexto = p.processoLider.nomeDisponivel === false
            ? (p.processoLider.uso !== null
              ? "Não persistido no schema (Top 1)"
              : "Indisponível")
            : p.processoLider.nome;
          const nucleosColTexto = p.percentualNucleosAcima80 !== null
            ? `${formatarDecimal(p.percentualNucleosAcima80, 1)}% (${p.qtdNucleosAcima80 ?? "N/D"}/${p.totalNucleos || "N/D"})`
            : "Indisponível";
          return `
            <tr>
              <td>${escaparHtml(formatarHoraCompleta(p.timestamp))}</td>
              <td><strong>${escaparHtml(formatarDecimal(p.usoGeral, 1))}%</strong></td>
              <td>${escaparHtml(nucleosColTexto)}</td>
              <td>${escaparHtml(nomeLiderTexto)}</td>
              <td>${p.processoLider.uso !== null ? escaparHtml(formatarDecimal(p.processoLider.uso, 1)) + "%" : "N/D"}</td>
              <td><span class="nucleo-pill">${escaparHtml(p.processoLider.nucleo)}</span></td>
            </tr>
          `;
        }).join("")
      : `<tr><td colspan="6" class="relatorio-celula-vazia">Nenhum pico acima de 80% registrado na última 1 hora.</td></tr>`;

    const persistentesRows = dados.processosPersistentes.length > 0
      ? dados.processosPersistentes.map((proc) => `
          <tr>
            <td><strong>${escaparHtml(proc.nome)}</strong></td>
            <td>${renderizarTagHtml(proc.nivel, proc.tag)}</td>
            <td>${escaparHtml(formatarDecimal(proc.usoMedio, 1))}%</td>
            <td>${escaparHtml(formatarDecimal(proc.usoMaximo, 1))}%</td>
            <td>${proc.sequenciaConsecutiva} leituras</td>
            <td><span class="nucleo-pill">${escaparHtml(proc.nucleo)}</span></td>
            <td>${escaparHtml(proc.recomendacao || "-")}</td>
          </tr>
        `).join("")
      : `<tr><td colspan="7" class="relatorio-celula-vazia">Nenhum processo ultrapassou os limiares de persistência na última 1 hora.</td></tr>`;

    const classeStatus = av.nivel === "critico" ? "obs-tag-critico" : (av.nivel === "alerta" ? "obs-tag-alerta" : "obs-tag-normal");
    const nucleosSubTexto = m.nucleos80AtualPct !== null
      ? `${m.qtdNucleosAcima80Atual ?? "N/D"} de ${dados.totalNucleos} núcleos · Pico: ${formatarDecimal(m.nucleos80PicoPct, 1)}%`
      : "Coleta por núcleo indisponível neste servidor";

    const observacoesHtml = dados.observacoesDisponibilidade && dados.observacoesDisponibilidade.length > 0
      ? `
        <div class="relatorio-observacoes-box">
          <strong>Observações de coleta e schema:</strong>
          <ul>
            ${dados.observacoesDisponibilidade.map((obs) => `<li>${escaparHtml(obs)}</li>`).join("")}
          </ul>
        </div>
      `
      : "";

    const alertasBancoRows = dados.alertasBanco1h && dados.alertasBanco1h.length > 0
      ? dados.alertasBanco1h.slice(0, 10).map((al) => `
          <tr>
            <td>${escaparHtml(al.dataCaptura ? al.dataCaptura.slice(11) : "N/D")}</td>
            <td>${escaparHtml(al.componente)}</td>
            <td><strong>${al.valor !== null ? escaparHtml(formatarDecimal(al.valor, 2)) + " " + escaparHtml(al.unidadeMedida || "") : "N/D"}</strong></td>
            <td>${escaparHtml(al.criticidade || "-")}</td>
            <td>${escaparHtml(al.statusAlerta || "-")}</td>
          </tr>
        `).join("")
      : `<tr><td colspan="5" class="relatorio-celula-vazia">Nenhum registro de alerta na tabela de alertas do banco na última 1 hora.</td></tr>`;

    return `
      <div class="relatorio-meta-faixa">
        <div>
          <strong>Servidor:</strong> ${escaparHtml(dados.servidor)}
          <span class="relatorio-sep">·</span>
          <span>${escaparHtml(dados.processador)}</span>
        </div>
        <div>
          <strong>Janela analisada (1h atrás):</strong>
          ${escaparHtml(formatarDataHora(dados.inicioMs))} até ${escaparHtml(formatarHoraCompleta(dados.fimMs))}
          <span class="relatorio-sep">·</span>
          <span>${dados.totalLeituras} leituras</span>
        </div>
      </div>

      ${observacoesHtml}

      <section class="relatorio-secao">
        <div class="relatorio-secao-topo">
          <h4>1. Diagnóstico e Discretização (Última 1 hora)</h4>
          <span class="obs-tag ${classeStatus}">${escaparHtml(av.status)}</span>
        </div>
        <div class="relatorio-tags-row">${tagsHtml}</div>
        <div class="relatorio-alertas-lista">${alertasHtml}</div>
        <div class="relatorio-distribuicao">
          <span>Leituras por estado na 1h:</span>
          <span><strong>Normal:</strong> ${dados.distribuicaoEstados.normal}</span>
          <span><strong>Alerta:</strong> ${dados.distribuicaoEstados.alerta}</span>
          <span><strong>Crítico / Investigar:</strong> ${dados.distribuicaoEstados.critico}</span>
        </div>
      </section>

      <section class="relatorio-secao">
        <h4>2. Resumo das Métricas Normalizadas (1 hora)</h4>
        <div class="relatorio-kpis-grid">
          <div class="relatorio-kpi-box">
            <span class="relatorio-kpi-label">Uso Geral da CPU</span>
            <strong class="relatorio-kpi-valor">${m.usoAtualPct !== null ? escaparHtml(formatarDecimal(m.usoAtualPct, 1)) + "%" : "N/D"}</strong>
            <span class="relatorio-kpi-sub">Média 1h: ${m.usoMedioPct !== null ? escaparHtml(formatarDecimal(m.usoMedioPct, 1)) + "%" : "N/D"} · Pico: ${m.usoPicoPct !== null ? escaparHtml(formatarDecimal(m.usoPicoPct, 1)) + "%" : "N/D"}</span>
          </div>
          <div class="relatorio-kpi-box">
            <span class="relatorio-kpi-label">Núcleos acima de 80%</span>
            <strong class="relatorio-kpi-valor">${m.nucleos80AtualPct !== null ? escaparHtml(formatarDecimal(m.nucleos80AtualPct, 1)) + "%" : "Indisponível"}</strong>
            <span class="relatorio-kpi-sub">${escaparHtml(nucleosSubTexto)}</span>
          </div>
          <div class="relatorio-kpi-box">
            <span class="relatorio-kpi-label">Frequência Relativa</span>
            <strong class="relatorio-kpi-valor">${m.freqRelativaAtualPct !== null ? escaparHtml(formatarDecimal(m.freqRelativaAtualPct, 1)) + "%" : "N/D"}</strong>
            <span class="relatorio-kpi-sub">${m.freqAtualGhz !== null ? escaparHtml(formatarDecimal(m.freqAtualGhz, 2)) + " GHz" : "N/D"} / Máx: ${m.freqMaxGhz !== null ? escaparHtml(formatarDecimal(m.freqMaxGhz, 2)) + " GHz" : "N/D"}</span>
          </div>
          <div class="relatorio-kpi-box">
            <span class="relatorio-kpi-label">Fila de Execução (1 min)</span>
            <strong class="relatorio-kpi-valor">${m.load1m !== null ? escaparHtml(formatarDecimal(m.load1m, 1)) : "Indisponível"}</strong>
            <span class="relatorio-kpi-sub">Capacidade lógica: ${dados.totalNucleos > 0 ? dados.totalNucleos + " núcleos" : "N/D"}</span>
          </div>
        </div>
      </section>

      <section class="relatorio-secao">
        <h4>3. Picos de CPU &gt; 80% e Processos Líderes (Última 1 hora)</h4>
        <div class="relatorio-tabela-wrap">
          <table class="relatorio-tabela">
            <thead>
              <tr>
                <th>Horário</th>
                <th>Uso CPU</th>
                <th>Núcleos &gt;= 80%</th>
                <th>Processo Líder</th>
                <th>Uso Líder</th>
                <th>Núcleo</th>
              </tr>
            </thead>
            <tbody>${picosRows}</tbody>
          </table>
        </div>
      </section>

      <section class="relatorio-secao">
        <h4>4. Processos Persistentes Detectados (Última 1 hora)</h4>
        <div class="relatorio-tabela-wrap">
          <table class="relatorio-tabela">
            <thead>
              <tr>
                <th>Processo</th>
                <th>Tag de Persistência</th>
                <th>Média 1h</th>
                <th>Pico 1h</th>
                <th>Consecutivas</th>
                <th>Núcleo</th>
                <th>Ação / Observação</th>
              </tr>
            </thead>
            <tbody>${persistentesRows}</tbody>
          </table>
        </div>
      </section>

      <section class="relatorio-secao">
        <h4>5. Alertas Registrados no Banco (Última 1 hora)</h4>
        <div class="relatorio-tabela-wrap">
          <table class="relatorio-tabela">
            <thead>
              <tr>
                <th>Horário</th>
                <th>Componente</th>
                <th>Valor</th>
                <th>Criticidade</th>
                <th>Status</th>
              </tr>
            </thead>
            <tbody>${alertasBancoRows}</tbody>
          </table>
        </div>
      </section>
    `;
  }

  let ultimoRelatorioGerado = null;
  let listenersLigados = false;

  function exportarJsonRelatorio() {
    if (!ultimoRelatorioGerado) return;
    const blob = new Blob([JSON.stringify(ultimoRelatorioGerado, null, 2)], { type: "application/json;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    const stamp = new Date(ultimoRelatorioGerado.fimMs).toISOString().replace(/[:.]/g, "-");
    link.href = url;
    link.download = `relatorio-cpu-1h-${ultimoRelatorioGerado.servidor}-${stamp}.json`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  }

  function fecharModalRelatorio() {
    const overlay = document.getElementById("modalRelatorioAnalista");
    if (overlay) {
      overlay.hidden = true;
      overlay.setAttribute("aria-hidden", "true");
    }
  }

  function garantirListenersModal() {
    if (listenersLigados) return;
    listenersLigados = true;

    const overlay = document.getElementById("modalRelatorioAnalista");
    const btnFechar = document.getElementById("btnFecharRelatorio");
    const btnFecharRodape = document.getElementById("btnFecharRelatorioRodape");
    const btnImprimir = document.getElementById("btnImprimirRelatorio");
    const btnExportarJson = document.getElementById("btnExportarRelatorioJson");

    if (btnFechar) btnFechar.addEventListener("click", fecharModalRelatorio);
    if (btnFecharRodape) btnFecharRodape.addEventListener("click", fecharModalRelatorio);
    if (btnImprimir) btnImprimir.addEventListener("click", () => global.print());
    if (btnExportarJson) btnExportarJson.addEventListener("click", exportarJsonRelatorio);

    if (overlay) {
      overlay.addEventListener("click", (e) => {
        if (e.target === overlay) fecharModalRelatorio();
      });
    }

    global.addEventListener("keydown", (e) => {
      if (e.key === "Escape") fecharModalRelatorio();
    });
  }

  function abrirModalRelatorio(estadoServidor, referenciaCliqueMs) {
    const overlay = document.getElementById("modalRelatorioAnalista");
    const corpo = document.getElementById("relatorioAnalistaCorpo");
    if (!overlay || !corpo) return null;

    garantirListenersModal();
    const dados = gerarDadosRelatorio1h(estadoServidor, referenciaCliqueMs || Date.now());
    ultimoRelatorioGerado = dados;
    corpo.innerHTML = montarConteudoHtml(dados);

    overlay.hidden = false;
    overlay.setAttribute("aria-hidden", "false");
    return dados;
  }

  global.CpuRelatorioAnalista = Object.freeze({
    gerarDadosRelatorio1h,
    abrirModalRelatorio,
    fecharModalRelatorio
  });
})(typeof window !== "undefined" ? window : globalThis);
