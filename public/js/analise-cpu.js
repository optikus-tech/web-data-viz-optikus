(function (global) {
  "use strict";

  const cfg = global.CPU_CONFIG;
  const disc = global.CpuDiscretizacao;
  const dadosService = global.CpuDadosService;
  const relatorioService = global.CpuRelatorioAnalista;

  let servidorSelecionado = null;
  let estadoServidor = null;
  let janelaProcessos = "atual";
  let carregandoDashboard = false;
  let pollingTimer = null;

  let graficoUso = null;
  let graficoCPU = null;
  let graficoFrequencia = null;

  function formatarDecimalPt(valor, casas = 1) {
    if (valor === null || valor === undefined || !Number.isFinite(Number(valor))) return "N/D";
    return Number(valor).toFixed(casas).replace(".", ",");
  }

  function formatarHorarioCurto(ts) {
    return new Date(ts).toLocaleTimeString("pt-BR", {
      hour: "2-digit",
      minute: "2-digit"
    });
  }

  function formatarHorarioCompleto(ts) {
    return new Date(ts).toLocaleTimeString("pt-BR", {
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

  function classeNivelTag(nivel) {
    if (nivel === "critico") return "obs-tag-critico";
    if (nivel === "alerta") return "obs-tag-alerta";
    return "obs-tag-normal";
  }

  function classeNivelKpi(nivel) {
    if (nivel === "critico") return "critico";
    if (nivel === "alerta") return "alerta";
    return "normal";
  }

  function obterHorasRequisicaoPorJanela(janela) {
    if (!janela || janela === "atual") return 1;
    const match = String(janela).match(/^(\d+)h$/i);
    const h = match ? Number(match[1]) : 1;
    return Math.min(24, Math.max(1, h));
  }

  function atualizarBannerStatus(tipo, mensagemHtml) {
    const banner = document.getElementById("cpuStatusBanner");
    if (!banner) return;
    if (!mensagemHtml) {
      banner.hidden = true;
      banner.innerHTML = "";
      banner.className = "cpu-status-banner";
      return;
    }
    banner.hidden = false;
    banner.className = `cpu-status-banner cpu-status-banner-${tipo || "info"}`;
    banner.innerHTML = mensagemHtml;
  }

  function atualizarNotaStatusColeta(texto) {
    const nota = document.getElementById("notaStatusColeta");
    if (nota) nota.textContent = texto;
  }

  function atualizarHorarioHeader(horaStr) {
    let elementoHora = document.getElementById("ultimaAtualizacao");
    if (!elementoHora) {
      const topBarActions = document.querySelector(".top-bar-actions");
      if (topBarActions) {
        const statusContainer = document.createElement("div");
        statusContainer.className = "top-bar-update-status";
        statusContainer.innerHTML = `
          <span class="indicador-dot"></span>
          <span>Última atualização às <strong id="ultimaAtualizacao">${escaparHtml(horaStr)}</strong></span>
        `;
        topBarActions.prepend(statusContainer);
      }
    } else {
      elementoHora.textContent = horaStr;
    }
  }

  function obterCoresNucleos(valores) {
    if (!Array.isArray(valores) || valores.length === 0) return [];
    const maior = Math.max(...valores);
    return valores.map((v) => {
      if (v === maior) return "#153F65";
      if (v >= cfg.LIMIAR_NUCLEO_ALTO_PCT) return "#d97706";
      return "#6e8ca8";
    });
  }

  const rotuloPercentualBarras = {
    id: "rotuloPercentualBarras",
    afterDatasetsDraw(chart) {
      if (chart.config.type !== "bar") return;
      const dados = chart.data.datasets[0].data || [];
      if (dados.length === 0) return;

      const { ctx } = chart;
      const meta = chart.getDatasetMeta(0);
      const mostrarTodos = dados.length <= cfg.GRAFICO_NUCLEOS.LIMITE_ROTULOS_TODOS;
      const maiorValor = Math.max(...dados);

      ctx.save();
      ctx.font = "600 9px Inter, sans-serif";
      ctx.textAlign = "center";
      ctx.textBaseline = "bottom";

      meta.data.forEach((barra, i) => {
        const valor = dados[i];
        if (!mostrarTodos && valor < cfg.LIMIAR_NUCLEO_ALTO_PCT && valor !== maiorValor) {
          return;
        }
        ctx.fillStyle = valor >= cfg.LIMIAR_NUCLEO_ALTO_PCT ? "#92400e" : "#475569";
        ctx.fillText(Math.round(valor) + "%", barra.x, barra.y - 3);
      });
      ctx.restore();
    }
  };

  function inicializarGraficos() {
    graficoUso = new global.Chart(document.getElementById("graficoUso"), {
      type: "line",
      data: {
        labels: [],
        datasets: [
          {
            label: "Uso geral",
            data: [],
            borderColor: "#153F65",
            backgroundColor: "rgba(21, 63, 101, 0.09)",
            fill: true,
            tension: 0.12,
            borderWidth: 2,
            pointRadius: [],
            pointHoverRadius: [],
            pointBackgroundColor: [],
            pointBorderColor: [],
            pointBorderWidth: 1.5
          }
        ]
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        animation: { duration: 280 },
        interaction: { intersect: false, mode: "index" },
        plugins: {
          legend: { display: false },
          tooltip: {
            callbacks: {
              label: (context) => "Uso geral: " + formatarDecimalPt(context.parsed.y, 1) + "%",
              afterLabel: (context) => {
                const leituras = context.chart.$leiturasVisiveis || [];
                const leitura = leituras[context.dataIndex];
                if (!leitura || leitura.usoGeral <= cfg.LIMIAR_PICO_CPU_PCT) return "";
                const lider = leitura.processoLider;
                if (!lider) return "Pico > 80% registrado";
                if (lider.nomeDisponivel === false) {
                  return lider.uso !== null
                    ? `Pico > 80% · Top 1 histórico: ${formatarDecimalPt(lider.uso, 1)}% (nome não persistido no schema)`
                    : "Pico > 80% registrado";
                }
                return `Pico > 80% · Líder: ${lider.nome} (${formatarDecimalPt(lider.uso, 1)}%) [${lider.nucleo}]`;
              }
            }
          }
        },
        scales: {
          x: {
            grid: { display: false },
            ticks: { color: "#64748b", font: { size: 10 }, maxTicksLimit: 8 }
          },
          y: {
            min: 0,
            max: 100,
            title: { display: true, text: "Uso (%)", color: "#64748b", font: { size: 10 } },
            ticks: {
              stepSize: 25,
              color: "#64748b",
              font: { size: 10 },
              callback: (valor) => valor + "%"
            },
            grid: { color: "#eef2f6" }
          }
        }
      }
    });

    graficoCPU = new global.Chart(document.getElementById("graficoCPU"), {
      type: "bar",
      data: {
        labels: [],
        datasets: [
          {
            label: "Uso do núcleo",
            data: [],
            backgroundColor: [],
            borderRadius: 4,
            barPercentage: 0.76,
            categoryPercentage: 0.84
          }
        ]
      },
      plugins: [rotuloPercentualBarras],
      options: {
        responsive: true,
        maintainAspectRatio: false,
        animation: { duration: 280 },
        layout: { padding: { top: 16 } },
        plugins: {
          legend: { display: false },
          tooltip: {
            callbacks: {
              label: (context) => context.label + ": " + formatarDecimalPt(context.parsed.y, 1) + "%"
            }
          }
        },
        scales: {
          x: {
            grid: { display: false },
            ticks: { color: "#64748b", font: { size: 10 }, autoSkip: false }
          },
          y: {
            min: 0,
            max: 100,
            title: { display: true, text: "Uso (%)", color: "#64748b", font: { size: 10 } },
            ticks: {
              stepSize: 25,
              color: "#64748b",
              font: { size: 10 },
              callback: (valor) => valor + "%"
            },
            grid: { color: "#eef2f6" }
          }
        }
      }
    });

    graficoFrequencia = new global.Chart(document.getElementById("graficoFrequencia"), {
      type: "line",
      data: {
        labels: [],
        datasets: [
          {
            label: "Frequência",
            data: [],
            borderColor: "#153F65",
            backgroundColor: "rgba(21, 63, 101, 0.09)",
            fill: true,
            tension: 0.12,
            pointRadius: 2.5,
            pointHoverRadius: 5,
            pointBackgroundColor: "#153F65",
            borderWidth: 2
          }
        ]
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        animation: { duration: 280 },
        interaction: { intersect: false, mode: "index" },
        plugins: {
          legend: { display: false },
          tooltip: {
            callbacks: {
              label: (context) => context.parsed.y !== null
                ? "Frequência: " + formatarDecimalPt(context.parsed.y, 2) + " GHz"
                : "Frequência: N/D"
            }
          }
        },
        scales: {
          x: {
            grid: { display: false },
            ticks: { color: "#64748b", font: { size: 10 }, maxTicksLimit: 8 }
          },
          y: {
            min: 0,
            max: 5.0,
            title: { display: true, text: "GHz", color: "#64748b", font: { size: 10 } },
            ticks: {
              stepSize: 1.25,
              color: "#64748b",
              font: { size: 10 },
              callback: (valor) => formatarDecimalPt(valor, 1)
            },
            grid: { color: "#eef2f6" }
          }
        }
      }
    });
  }

  function definirEstadoGrafico(idOverlay, mensagem, tipo) {
    const el = document.getElementById(idOverlay);
    if (!el) return;
    if (!mensagem || !tipo) {
      el.hidden = true;
      el.textContent = "";
      el.className = "grafico-estado-overlay";
      return;
    }
    el.hidden = false;
    el.textContent = mensagem;
    el.className = `grafico-estado-overlay ${tipo === "erro" ? "erro" : "aguardando"}`;
  }

  function definirEstadoTodosGraficos(mensagem, tipo) {
    definirEstadoGrafico("estadoGraficoUso", mensagem, tipo);
    definirEstadoGrafico("estadoGraficoCPU", mensagem, tipo);
    definirEstadoGrafico("estadoGraficoFreq", mensagem, tipo);
  }

  function limparGraficos() {
    if (graficoUso) {
      graficoUso.$leiturasVisiveis = [];
      graficoUso.data.labels = [];
      graficoUso.data.datasets[0].data = [];
      graficoUso.data.datasets[0].pointBackgroundColor = [];
      graficoUso.data.datasets[0].pointBorderColor = [];
      graficoUso.data.datasets[0].pointRadius = [];
      graficoUso.data.datasets[0].pointHoverRadius = [];
      graficoUso.update();
    }
    if (graficoCPU) {
      graficoCPU.data.labels = [];
      graficoCPU.data.datasets[0].data = [];
      graficoCPU.data.datasets[0].backgroundColor = [];
      graficoCPU.update();
    }
    if (graficoFrequencia) {
      graficoFrequencia.data.labels = [];
      graficoFrequencia.data.datasets[0].data = [];
      graficoFrequencia.update();
    }
  }

  function renderizarEstadoVazio(titulo, subtitulo, opcoes = {}) {
    const tipo = opcoes.tipo || "aguardando";
    const mensagemGrafico = opcoes.mensagemGrafico
      || (tipo === "erro" ? "Erro ao capturar os dados" : "Aguardando dados");
    const tituloCondicao = opcoes.tituloCondicao
      || (tipo === "erro" ? "Erro ao capturar os dados" : "Aguardando dados");
    const mensagemProcessos = opcoes.mensagemProcessos || mensagemGrafico;

    const infoProc = document.getElementById("infoProcessador");
    if (infoProc) infoProc.textContent = titulo;

    ["valor1", "valor2", "valor3", "valor5"].forEach((id) => {
      const el = document.getElementById(id);
      if (el) el.textContent = "N/D";
    });
    ["status1", "status2", "status5", "statusCondicao"].forEach((id) => {
      const el = document.getElementById(id);
      if (el) el.textContent = tipo === "erro" ? "Erro" : "Sem dados";
    });
    ["kpi1", "kpi2", "kpi5", "kpiCondicao"].forEach((id) => {
      const el = document.getElementById(id);
      if (el) {
        el.classList.remove("normal", "alerta", "critico");
        el.classList.add(tipo === "erro" ? "critico" : "normal");
      }
    });

    const tagCpuPrincipal = document.getElementById("tagCpuPrincipal");
    if (tagCpuPrincipal) {
      tagCpuPrincipal.textContent = tipo === "erro" ? "Erro na coleta" : "Aguardando dados";
      tagCpuPrincipal.className = `obs-tag obs-tag-kpi1 ${tipo === "erro" ? "obs-tag-critico" : "obs-tag-normal"}`;
    }
    const subtextoNucleos = document.getElementById("subtextoNucleos");
    if (subtextoNucleos) {
      subtextoNucleos.textContent = tipo === "erro" ? "Erro ao capturar os dados" : "Aguardando dados por núcleo";
    }
    const tagNucleosAlerta = document.getElementById("tagNucleosAlerta");
    if (tagNucleosAlerta) tagNucleosAlerta.hidden = true;
    const tagProcessosPersistentes = document.getElementById("tagProcessosPersistentes");
    if (tagProcessosPersistentes) tagProcessosPersistentes.hidden = true;

    const kpiFreqMaxInfo = document.getElementById("kpiFreqMaxInfo");
    if (kpiFreqMaxInfo) {
      kpiFreqMaxInfo.textContent = estadoServidor && estadoServidor.freqMaxima
        ? `Máxima: ${formatarDecimalPt(estadoServidor.freqMaxima, 2)} GHz`
        : "Máxima: — GHz";
    }
    const freqUsoPercentual = document.getElementById("freqUsoPercentual");
    if (freqUsoPercentual) freqUsoPercentual.textContent = "N/D";
    const freqUsoBarra = document.getElementById("freqUsoBarra");
    if (freqUsoBarra) freqUsoBarra.style.width = "0%";

    const valorCondicao = document.getElementById("valorCondicao");
    if (valorCondicao) valorCondicao.textContent = tituloCondicao;
    const subtextoCondicao = document.getElementById("subtextoCondicao");
    if (subtextoCondicao) subtextoCondicao.textContent = subtitulo;
    const listaTagsCondicao = document.getElementById("listaTagsCondicao");
    if (listaTagsCondicao) {
      listaTagsCondicao.hidden = true;
      listaTagsCondicao.innerHTML = "";
    }

    const valorAtualGrafico = document.getElementById("valorAtualGrafico");
    if (valorAtualGrafico) valorAtualGrafico.textContent = "N/D";
    const badgePicoGraficoUso = document.getElementById("badgePicoGraficoUso");
    if (badgePicoGraficoUso) badgePicoGraficoUso.hidden = true;
    const subtituloNucleos = document.getElementById("subtituloNucleos");
    if (subtituloNucleos) {
      subtituloNucleos.textContent = tipo === "erro" ? "Erro ao capturar os dados" : "Aguardando dados";
    }
    const badgePicoNucleo = document.getElementById("badgePicoNucleo");
    if (badgePicoNucleo) badgePicoNucleo.textContent = tipo === "erro" ? "Erro na coleta" : "Sem dados de núcleos";
    const badgeAlertaNucleoIsolado = document.getElementById("badgeAlertaNucleoIsolado");
    if (badgeAlertaNucleoIsolado) badgeAlertaNucleoIsolado.hidden = true;
    const valorAtualFreqGrafico = document.getElementById("valorAtualFreqGrafico");
    if (valorAtualFreqGrafico) valorAtualFreqGrafico.textContent = "N/D";
    const badgeAlertaFreq = document.getElementById("badgeAlertaFreq");
    if (badgeAlertaFreq) badgeAlertaFreq.hidden = true;

    const badgeTotal = document.getElementById("badgeTotalProcessos");
    if (badgeTotal) badgeTotal.textContent = "0 / 0";
    const containerProc = document.getElementById("listaProcessosMaiorUso");
    if (containerProc) {
      const cabecalho = containerProc.querySelector(".processos-cabecalho");
      containerProc.innerHTML = "";
      if (cabecalho) containerProc.appendChild(cabecalho);
      const vazio = document.createElement("div");
      vazio.className = "processos-vazio";
      vazio.textContent = mensagemProcessos;
      containerProc.appendChild(vazio);
    }

    limparGraficos();
    definirEstadoTodosGraficos(mensagemGrafico, tipo);
  }

  function atualizarKPIs(leituraAtual, avaliacao, analiseProcessosJanela) {
    const m = avaliacao.metricas;

    // Cabeçalho
    const infoProc = document.getElementById("infoProcessador");
    if (infoProc) {
      const loadTexto = m.load1m !== null ? ` · Fila (1 min): ${formatarDecimalPt(m.load1m, 1)}` : "";
      const hostTexto = estadoServidor.hostname ? `${estadoServidor.hostname} · ` : "";
      infoProc.textContent = `${hostTexto}${estadoServidor.processador}${loadTexto}`;
    }

    // KPI 1: Uso geral da CPU
    const kpi1 = document.getElementById("kpi1");
    const status1 = document.getElementById("status1");
    const valor1 = document.getElementById("valor1");
    const tagCpuPrincipal = document.getElementById("tagCpuPrincipal");

    if (valor1) valor1.textContent = formatarDecimalPt(m.U, 1);
    if (kpi1 && status1) {
      kpi1.classList.remove("normal", "alerta", "critico");
      kpi1.classList.add(classeNivelKpi(avaliacao.nivel));
      status1.textContent = avaliacao.status;
    }
    if (tagCpuPrincipal) {
      tagCpuPrincipal.textContent = avaliacao.tagPrincipal;
      tagCpuPrincipal.className = "obs-tag obs-tag-kpi1 " + classeNivelTag(avaliacao.nivel);
    }

    // KPI 2: Núcleos com Alta Utilização — PRINCIPAL em % (N80) + contagem absoluta complementar
    const kpi2 = document.getElementById("kpi2");
    const status2 = document.getElementById("status2");
    const valor2 = document.getElementById("valor2");
    const subtextoNucleos = document.getElementById("subtextoNucleos");
    const tagNucleosAlerta = document.getElementById("tagNucleosAlerta");

    const temDadosNucleos = m.N80 !== null && m.totalNucleos > 0;
    if (valor2) valor2.textContent = temDadosNucleos ? formatarDecimalPt(m.N80, 1) : "N/D";
    if (subtextoNucleos) {
      subtextoNucleos.textContent = temDadosNucleos
        ? `${m.qtdNucleosAcima80 ?? 0} de ${m.totalNucleos} núcleos acima de ${cfg.LIMIAR_NUCLEO_ALTO_PCT}%`
        : "Coleta por núcleo indisponível";
    }

    let nivelNucleos = "normal";
    let statusNucleosTxt = temDadosNucleos ? "Normal" : "Indisponível";
    const tagNucleoIsolado = avaliacao.tags.find((t) => t.regra === "NUCLEO_ISOLADO");
    if (temDadosNucleos) {
      if (m.N80 >= cfg.CPU.REGRA_A_NUCLEOS_80_MIN) {
        nivelNucleos = "critico";
        statusNucleosTxt = "Crítico";
      } else if (m.N80 >= cfg.CPU.CARGA_ELEVADA_NUCLEOS_80_MIN || tagNucleoIsolado) {
        nivelNucleos = "alerta";
        statusNucleosTxt = "Alerta";
      }
    }

    if (kpi2 && status2) {
      kpi2.classList.remove("normal", "alerta", "critico");
      kpi2.classList.add(nivelNucleos);
      status2.textContent = statusNucleosTxt;
    }
    if (tagNucleosAlerta) {
      if (temDadosNucleos && tagNucleoIsolado) {
        tagNucleosAlerta.hidden = false;
        tagNucleosAlerta.textContent = tagNucleoIsolado.texto + (tagNucleoIsolado.nucleo ? ` (${tagNucleoIsolado.nucleo})` : "");
        tagNucleosAlerta.className = "obs-tag obs-tag-alerta";
      } else if (temDadosNucleos && m.N80 >= cfg.CPU.REGRA_A_NUCLEOS_80_MIN) {
        tagNucleosAlerta.hidden = false;
        tagNucleosAlerta.textContent = "Saturação multi-núcleo";
        tagNucleosAlerta.className = "obs-tag obs-tag-critico";
      } else {
        tagNucleosAlerta.hidden = true;
      }
    }

    // KPI 3: Frequência Atual + Máxima + barra azul
    const valor3 = document.getElementById("valor3");
    const kpiFreqMaxInfo = document.getElementById("kpiFreqMaxInfo");
    const freqUsoPercentual = document.getElementById("freqUsoPercentual");
    const freqUsoBarra = document.getElementById("freqUsoBarra");

    if (valor3) {
      valor3.textContent = leituraAtual.freqAtualGhz !== null ? formatarDecimalPt(leituraAtual.freqAtualGhz, 2) : "N/D";
    }
    if (kpiFreqMaxInfo) {
      kpiFreqMaxInfo.textContent = leituraAtual.freqMaxGhz !== null
        ? `Máxima: ${formatarDecimalPt(leituraAtual.freqMaxGhz, 2)} GHz`
        : "Máxima: Indisponível";
    }
    if (freqUsoPercentual) {
      freqUsoPercentual.textContent = m.F !== null ? formatarDecimalPt(m.F, 1) + "%" : "N/D";
    }
    if (freqUsoBarra) {
      const largura = m.F !== null ? Math.min(100, m.F).toFixed(1) : "0";
      freqUsoBarra.style.width = largura + "%";
    }

    // KPI 4: Processos ativos + tag de persistência
    const kpi5 = document.getElementById("kpi5");
    const status5 = document.getElementById("status5");
    const valor5 = document.getElementById("valor5");
    const tagProcessosPersistentes = document.getElementById("tagProcessosPersistentes");

    const temProcAtivos = leituraAtual.processosAtivos !== null && leituraAtual.processosAtivos !== undefined;
    if (valor5) valor5.textContent = temProcAtivos ? String(leituraAtual.processosAtivos) : "N/D";

    const persistentes = analiseProcessosJanela.persistentes || [];
    const temProcCritico = persistentes.some((p) => p.nivel === "critico");
    const temProcAlerta = persistentes.some((p) => p.nivel === "alerta");
    const nivelProc = temProcCritico ? "critico" : (temProcAlerta ? "alerta" : "normal");

    if (kpi5 && status5) {
      kpi5.classList.remove("normal", "alerta", "critico");
      kpi5.classList.add(nivelProc);
      status5.textContent = !temProcAtivos && persistentes.length === 0
        ? "Indisponível"
        : (temProcCritico ? "Crítico" : (temProcAlerta ? "Atenção" : "Normal"));
    }
    if (tagProcessosPersistentes) {
      if (persistentes.length > 0) {
        const maisSevero = persistentes[0];
        tagProcessosPersistentes.hidden = false;
        tagProcessosPersistentes.textContent = `${persistentes.length} persistente(s): ${maisSevero.nome}`;
        tagProcessosPersistentes.className = "obs-tag " + classeNivelTag(maisSevero.nivel);
      } else {
        tagProcessosPersistentes.hidden = true;
      }
    }

    // KPI 5: Condição de Desempenho de CPU
    const kpiCondicao = document.getElementById("kpiCondicao");
    const statusCondicao = document.getElementById("statusCondicao");
    const valorCondicao = document.getElementById("valorCondicao");
    const subtextoCondicao = document.getElementById("subtextoCondicao");
    const listaTagsCondicao = document.getElementById("listaTagsCondicao");

    if (kpiCondicao && statusCondicao) {
      kpiCondicao.classList.remove("normal", "alerta", "critico");
      kpiCondicao.classList.add(classeNivelKpi(avaliacao.nivel));
      statusCondicao.textContent = avaliacao.status;
    }
    if (valorCondicao) {
      valorCondicao.textContent = avaliacao.tagPrincipal;
      valorCondicao.title = avaliacao.descricao;
    }
    if (subtextoCondicao) {
      subtextoCondicao.textContent = avaliacao.resumoCurto || avaliacao.descricao;
      subtextoCondicao.title = avaliacao.descricao;
    }
    if (listaTagsCondicao) {
      const tagsAdicionais = (avaliacao.tags || []).filter((t) => t.texto !== avaliacao.tagPrincipal);
      if (tagsAdicionais.length > 0) {
        listaTagsCondicao.hidden = false;
        listaTagsCondicao.innerHTML = tagsAdicionais
          .slice(0, 2)
          .map((t) => `<span class="obs-tag ${classeNivelTag(t.nivel)}">${escaparHtml(t.texto)}</span>`)
          .join("");
      } else {
        listaTagsCondicao.hidden = true;
        listaTagsCondicao.innerHTML = "";
      }
    }
  }

  function atualizarGraficos(leituras1h, leituraAtual, avaliacao) {
    // 1. Histórico de utilização geral (destaque em picos > 80%)
    const labels1h = leituras1h.map((l) => formatarHorarioCurto(l.timestamp));
    const valoresUso = leituras1h.map((l) => l.usoGeral);
    const coresPontos = leituras1h.map((l) => (l.usoGeral > cfg.LIMIAR_PICO_CPU_PCT ? "#dc2626" : "#153F65"));
    const bordasPontos = leituras1h.map((l) => (l.usoGeral > cfg.LIMIAR_PICO_CPU_PCT ? "#ffffff" : "#153F65"));
    const raiosPontos = leituras1h.map((l) => (l.usoGeral > cfg.LIMIAR_PICO_CPU_PCT ? 5 : 2.5));
    const raiosHover = leituras1h.map((l) => (l.usoGeral > cfg.LIMIAR_PICO_CPU_PCT ? 7 : 4.5));

    graficoUso.$leiturasVisiveis = leituras1h;
    graficoUso.data.labels = labels1h;
    graficoUso.data.datasets[0].data = valoresUso;
    graficoUso.data.datasets[0].pointBackgroundColor = coresPontos;
    graficoUso.data.datasets[0].pointBorderColor = bordasPontos;
    graficoUso.data.datasets[0].pointRadius = raiosPontos;
    graficoUso.data.datasets[0].pointHoverRadius = raiosHover;
    graficoUso.update();
    definirEstadoGrafico("estadoGraficoUso", null, null);

    const valorAtualGrafico = document.getElementById("valorAtualGrafico");
    if (valorAtualGrafico) {
      valorAtualGrafico.textContent = formatarDecimalPt(leituraAtual.usoGeral, 1) + "%";
    }

    const picos1h = disc.extrairPicosCpu(leituras1h, cfg);
    const badgePicoGraficoUso = document.getElementById("badgePicoGraficoUso");
    if (badgePicoGraficoUso) {
      if (picos1h.length > 0) {
        const maiorPico = picos1h.reduce((acc, p) => (p.usoGeral >= acc.usoGeral ? p : acc), picos1h[0]);
        badgePicoGraficoUso.hidden = false;
        if (maiorPico.processoLider && maiorPico.processoLider.nomeDisponivel && maiorPico.processoLider.uso !== null) {
          badgePicoGraficoUso.textContent = `Pico ${formatarDecimalPt(maiorPico.usoGeral, 1)}% · ${maiorPico.processoLider.nome} (${formatarDecimalPt(maiorPico.processoLider.uso, 1)}%)`;
        } else if (maiorPico.processoLider && maiorPico.processoLider.uso !== null) {
          badgePicoGraficoUso.textContent = `Pico ${formatarDecimalPt(maiorPico.usoGeral, 1)}% · Top 1: ${formatarDecimalPt(maiorPico.processoLider.uso, 1)}%`;
        } else {
          badgePicoGraficoUso.textContent = `Pico ${formatarDecimalPt(maiorPico.usoGeral, 1)}% na janela`;
        }
      } else {
        badgePicoGraficoUso.hidden = true;
      }
    }

    // 2. Utilização por núcleo (N dinâmico)
    const valoresNucleos = leituraAtual.usoNucleos || [];
    const totalNucleos = valoresNucleos.length;
    const rotulosNucleos = disc.gerarRotulosNucleos(totalNucleos);

    const innerNucleos = document.getElementById("graficoNucleosInner");
    if (innerNucleos) {
      if (totalNucleos > cfg.GRAFICO_NUCLEOS.LIMITE_ROTULOS_TODOS) {
        innerNucleos.style.width = `${totalNucleos * cfg.GRAFICO_NUCLEOS.LARGURA_MIN_BARRA_SCROLL_PX}px`;
      } else {
        innerNucleos.style.width = "100%";
      }
    }

    graficoCPU.data.labels = rotulosNucleos;
    graficoCPU.data.datasets[0].data = [...valoresNucleos];
    graficoCPU.data.datasets[0].backgroundColor = obterCoresNucleos(valoresNucleos);
    graficoCPU.update();
    graficoCPU.resize();
    if (totalNucleos > 0) {
      definirEstadoGrafico("estadoGraficoCPU", null, null);
    } else {
      definirEstadoGrafico("estadoGraficoCPU", "Aguardando dados", "aguardando");
    }

    const subtituloNucleos = document.getElementById("subtituloNucleos");
    if (subtituloNucleos) {
      if (totalNucleos > 0) {
        subtituloNucleos.textContent = `${totalNucleos} núcleos lógicos · ${avaliacao.metricas.qtdNucleosAcima80 ?? 0} acima de ${cfg.LIMIAR_NUCLEO_ALTO_PCT}% (${formatarDecimalPt(avaliacao.metricas.N80, 1)}%)`;
      } else {
        subtituloNucleos.textContent = "Coleta detalhada por núcleo indisponível neste servidor";
      }
    }

    const badgePicoNucleo = document.getElementById("badgePicoNucleo");
    if (badgePicoNucleo) {
      if (totalNucleos > 0) {
        let idxPico = 0;
        for (let i = 1; i < totalNucleos; i++) {
          if (valoresNucleos[i] > valoresNucleos[idxPico]) idxPico = i;
        }
        badgePicoNucleo.textContent = `Pico: ${rotulosNucleos[idxPico]} · ${Math.round(valoresNucleos[idxPico])}%`;
      } else {
        badgePicoNucleo.textContent = "Sem dados de núcleos";
      }
    }

    const badgeAlertaNucleoIsolado = document.getElementById("badgeAlertaNucleoIsolado");
    const tagIsolado = avaliacao.tags.find((t) => t.regra === "NUCLEO_ISOLADO");
    if (badgeAlertaNucleoIsolado) {
      if (tagIsolado) {
        badgeAlertaNucleoIsolado.hidden = false;
        badgeAlertaNucleoIsolado.textContent = tagIsolado.texto + (tagIsolado.nucleo ? ` (${tagIsolado.nucleo})` : "");
      } else {
        badgeAlertaNucleoIsolado.hidden = true;
      }
    }

    // 3. Histórico de frequência
    const valoresFreq = leituras1h.map((l) => l.freqAtualGhz);
    const temFrequencia = valoresFreq.some((v) => v !== null);
    graficoFrequencia.data.labels = temFrequencia ? labels1h : [];
    graficoFrequencia.data.datasets[0].data = temFrequencia ? valoresFreq : [];
    if (estadoServidor.freqMaxima) {
      graficoFrequencia.options.scales.y.max = Number(Math.max(1, estadoServidor.freqMaxima).toFixed(1));
    }
    graficoFrequencia.update();
    if (temFrequencia) {
      definirEstadoGrafico("estadoGraficoFreq", null, null);
    } else {
      definirEstadoGrafico("estadoGraficoFreq", "Aguardando dados", "aguardando");
    }

    const valorAtualFreqGrafico = document.getElementById("valorAtualFreqGrafico");
    if (valorAtualFreqGrafico) {
      valorAtualFreqGrafico.textContent = leituraAtual.freqAtualGhz !== null
        ? formatarDecimalPt(leituraAtual.freqAtualGhz, 2) + " GHz"
        : "N/D";
    }

    const badgeAlertaFreq = document.getElementById("badgeAlertaFreq");
    const tagFreqBaixa = avaliacao.tags.find((t) => t.regra === "FREQ_BAIXA_SOB_CARGA");
    if (badgeAlertaFreq) {
      if (tagFreqBaixa) {
        badgeAlertaFreq.hidden = false;
        badgeAlertaFreq.textContent = tagFreqBaixa.texto;
      } else {
        badgeAlertaFreq.hidden = true;
      }
    }
  }

  function atualizarListaProcessos(analiseProc, leituraAtual) {
    const container = document.getElementById("listaProcessosMaiorUso");
    const badgeTotal = document.getElementById("badgeTotalProcessos");
    if (!container) return;

    const procAtivosDisplay = leituraAtual.processosAtivos !== null && leituraAtual.processosAtivos !== undefined
      ? leituraAtual.processosAtivos
      : "N/D";

    if (badgeTotal) {
      badgeTotal.textContent = `${analiseProc.ranking.length} / ${procAtivosDisplay}`;
    }

    const cabecalho = container.querySelector(".processos-cabecalho");
    container.innerHTML = "";
    if (cabecalho) container.appendChild(cabecalho);

    const ranking = analiseProc.ranking || [];
    const modoAtual = janelaProcessos === "atual";

    if (!modoAtual && estadoServidor && estadoServidor.disponibilidade && !estadoServidor.disponibilidade.temHistoricoProcessosPorNome) {
      const notaSchema = document.createElement("div");
      notaSchema.className = "processos-nota-schema";
      notaSchema.textContent = "Nota do banco: o schema atual persiste o nome apenas da leitura mais recente; janelas anteriores exibem leituras capturadas nesta sessão.";
      container.appendChild(notaSchema);
    }

    if (ranking.length === 0) {
      const vazio = document.createElement("div");
      vazio.className = "processos-vazio";
      if (!estadoServidor || !estadoServidor.disponibilidade || !estadoServidor.disponibilidade.temCpuDetalhada) {
        vazio.textContent = "Coleta de processos indisponível (componentes CPU_DETALHADA não detectados).";
      } else if (!modoAtual) {
        vazio.textContent = "Ainda não há histórico nomeado de processos acumulado nesta sessão para esta janela. Selecione 'Atual (última leitura)' para ver o Top 5 atual do banco.";
      } else {
        vazio.textContent = "Nenhum processo registrado na última captura do banco.";
      }
      container.appendChild(vazio);
      return;
    }

    const escalaBarraMax = Math.max(25, ranking[0].usoExibido * 1.15);

    ranking.forEach((proc, index) => {
      const linha = document.createElement("div");
      linha.className = "processo-linha";
      linha.setAttribute("role", "row");

      const larguraBarra = Math.min(100, (proc.usoExibido / escalaBarraMax) * 100).toFixed(1);
      const ordem = String(index + 1).padStart(2, "0");
      const detalheUso = modoAtual
        ? `${formatarDecimalPt(proc.usoExibido, 1)}%`
        : `méd. ${formatarDecimalPt(proc.usoExibido, 1)}% · pico ${formatarDecimalPt(proc.usoMaximo, 1)}%`;

      const tagHtml = proc.tag
        ? `<span class="obs-tag processo-tag ${classeNivelTag(proc.nivel)}" title="${escaparHtml(proc.recomendacao || proc.tag)}">${escaparHtml(proc.tag)}</span>`
        : "";

      linha.innerHTML = `
        <div class="processo-nome-col" role="cell">
          <span class="processo-ordem">${ordem}</span>
          <div class="processo-nome-meta">
            <span class="processo-nome" title="${escaparHtml(proc.nome)}">${escaparHtml(proc.nome)}</span>
            ${tagHtml}
          </div>
        </div>
        <div class="processo-uso-col" role="cell">
          <span class="processo-uso-valor">${escaparHtml(detalheUso)}</span>
          <div class="processo-barra-trilha" aria-hidden="true">
            <div class="processo-barra-preenchimento" style="width: ${larguraBarra}%;"></div>
          </div>
        </div>
        <div class="processo-nucleo-col" role="cell">
          <span class="nucleo-pill">${escaparHtml(proc.nucleo)}</span>
        </div>
      `;
      container.appendChild(linha);
    });
  }

  function renderizarDashboard() {
    if (!estadoServidor) return;

    const disp = estadoServidor.disponibilidade || {};
    const leituras = Array.isArray(estadoServidor.historico) ? estadoServidor.historico : [];

    if (leituras.length === 0) {
      const titulo = `${estadoServidor.hostname || "Servidor"} · ${estadoServidor.processador || "CPU"}`;
      const ultima = disp.ultimaCapturaGeral
        ? `Nenhuma captura nas últimas ${estadoServidor.janelaHoras || 1}h (último registro no banco em ${disp.ultimaCapturaGeral}).`
        : "Nenhuma captura de CPU registrada no banco de dados para este servidor.";
      atualizarBannerStatus("alerta", `<strong>Sem capturas na janela:</strong> ${escaparHtml(ultima)}`);
      atualizarNotaStatusColeta("Dados reais · MySQL optikus · aguardando dados");
      renderizarEstadoVazio(titulo, ultima, {
        tipo: "aguardando",
        mensagemGrafico: "Aguardando dados",
        tituloCondicao: "Aguardando dados",
        mensagemProcessos: ultima
      });
      return;
    }

    const leituraAtual = leituras[leituras.length - 1];
    const referenciaAgora = leituraAtual.timestamp;

    const leituras1h = disc.filtrarLeiturasPorJanela(leituras, 1, referenciaAgora);
    const avaliacao = disc.avaliarEstadoCpu(leituras1h.length > 0 ? leituras1h : leituras, estadoServidor, cfg);

    const modoAtual = janelaProcessos === "atual";
    const leiturasJanelaProc = disc.filtrarLeiturasPorJanela(leituras, janelaProcessos, referenciaAgora);
    const analiseProc = disc.analisarProcessos(leiturasJanelaProc, leituras1h, modoAtual, cfg);

    if (!disp.temCpuDetalhada) {
      atualizarBannerStatus(
        "info",
        "<strong>Coleta básica de CPU:</strong> este servidor possui apenas o componente <em>Processador</em> (<code>CPU_DETALHADA</code> ausente)."
      );
      atualizarNotaStatusColeta("Dados reais · MySQL optikus · coleta básica");
    } else {
      atualizarBannerStatus(null, "");
      atualizarNotaStatusColeta("Observabilidade em tempo real · MySQL optikus");
    }

    atualizarKPIs(leituraAtual, avaliacao, analiseProc);
    atualizarGraficos(leituras1h, leituraAtual, avaliacao);
    atualizarListaProcessos(analiseProc, leituraAtual);
    atualizarHorarioHeader(formatarHorarioCompleto(referenciaAgora));
  }

  async function carregarDashboardServidor(idServidor, silencioso = false) {
    if (!idServidor || carregandoDashboard) return;
    carregandoDashboard = true;

    const horasNecessarias = obterHorasRequisicaoPorJanela(janelaProcessos);
    try {
      const novoEstado = await dadosService.obterDashboardServidor(idServidor, horasNecessarias);
      estadoServidor = novoEstado;
      renderizarDashboard();
    } catch (erro) {
      console.error("Erro ao carregar dashboard de CPU:", erro);
      if (!silencioso || !estadoServidor) {
        renderizarEstadoVazio(
          "Erro ao capturar os dados",
          "Verifique a conexão com a API e o banco de dados.",
          {
            tipo: "erro",
            mensagemGrafico: "Erro ao capturar os dados",
            tituloCondicao: "Erro ao capturar os dados",
            mensagemProcessos: "Erro ao capturar os dados"
          }
        );
      }
      atualizarBannerStatus(
        "erro",
        `<strong>Erro ao capturar os dados:</strong> ${escaparHtml(erro.message || "Falha ao consultar o banco de dados.")}`
      );
      atualizarNotaStatusColeta("Erro ao capturar os dados");
    } finally {
      carregandoDashboard = false;
    }
  }

  function preencherSelectServidores(servidores) {
    const selectServidor = document.getElementById("selectServidor");
    if (!selectServidor) return null;

    selectServidor.innerHTML = "";
    if (!Array.isArray(servidores) || servidores.length === 0) {
      const opt = document.createElement("option");
      opt.value = "";
      opt.textContent = "Nenhum servidor encontrado";
      selectServidor.appendChild(opt);
      selectServidor.disabled = true;
      return null;
    }

    selectServidor.disabled = false;
    servidores.forEach((srv) => {
      const opt = document.createElement("option");
      opt.value = String(srv.id);
      const sufixoNucleos = srv.nucleosLogicos ? ` (${srv.nucleosLogicos} núcleos)` : "";
      opt.textContent = `${srv.hostname}${sufixoNucleos}`;
      selectServidor.appendChild(opt);
    });

    const primeiroComDetalhada = servidores.find((s) => s.temCpuDetalhada);
    const escolhido = primeiroComDetalhada || servidores[0];
    selectServidor.value = String(escolhido.id);
    return Number(escolhido.id);
  }

  function iniciarEventos() {
    const selectServidor = document.getElementById("selectServidor");
    if (selectServidor) {
      selectServidor.addEventListener("change", function () {
        const idNum = Number(this.value);
        if (!Number.isSafeInteger(idNum) || idNum <= 0) return;
        servidorSelecionado = idNum;
        carregarDashboardServidor(servidorSelecionado, false);
      });
    }

    const filtroJanela = document.getElementById("filtroJanelaProcessos");
    if (filtroJanela) {
      janelaProcessos = filtroJanela.value || "atual";
      filtroJanela.addEventListener("change", function () {
        janelaProcessos = this.value || "atual";
        const horasNecessarias = obterHorasRequisicaoPorJanela(janelaProcessos);
        if (estadoServidor && horasNecessarias > (estadoServidor.janelaHoras || 1)) {
          carregarDashboardServidor(servidorSelecionado, false);
        } else {
          renderizarDashboard();
        }
      });
    }

    const btnRelatorio = document.getElementById("btnRelatorioAnalista");
    if (btnRelatorio) {
      btnRelatorio.addEventListener("click", function () {
        relatorioService.abrirModalRelatorio(estadoServidor, Date.now());
      });
    }
  }

  async function boot() {
    inicializarGraficos();
    iniciarEventos();
    renderizarEstadoVazio(
      "Carregando especificações da CPU...",
      "Aguardando resposta do banco de dados.",
      {
        tipo: "aguardando",
        mensagemGrafico: "Aguardando dados",
        tituloCondicao: "Aguardando dados",
        mensagemProcessos: "Aguardando dados"
      }
    );

    const empresa = dadosService.obterEmpresaSessao();
    if (!empresa) {
      const selectServidor = document.getElementById("selectServidor");
      if (selectServidor) {
        selectServidor.innerHTML = '<option value="">Sessão não iniciada</option>';
        selectServidor.disabled = true;
      }
      atualizarNotaStatusColeta("Sessão da empresa ausente");
      atualizarBannerStatus(
        "erro",
        '<strong>Sessão não encontrada:</strong> faça login em <a href="./login.html">login.html</a> para carregar os servidores da sua empresa.'
      );
      renderizarEstadoVazio(
        "Sessão não iniciada",
        "Nenhuma empresa informada na sessão do navegador.",
        {
          tipo: "aguardando",
          mensagemGrafico: "Aguardando dados",
          tituloCondicao: "Aguardando dados",
          mensagemProcessos: "Aguardando dados"
        }
      );
      return;
    }

    try {
      const servidores = await dadosService.listarServidores();
      servidorSelecionado = preencherSelectServidores(servidores);

      if (!servidorSelecionado) {
        atualizarNotaStatusColeta(`Empresa ${empresa} · sem servidores cadastrados`);
        atualizarBannerStatus(
          "alerta",
          `<strong>Nenhum servidor cadastrado:</strong> a empresa <em>${escaparHtml(empresa)}</em> não possui servidores no banco.`
        );
        renderizarEstadoVazio(
          "Nenhum servidor encontrado",
          "Cadastre um servidor vinculado à sua empresa para iniciar a análise de CPU.",
          {
            tipo: "aguardando",
            mensagemGrafico: "Aguardando dados",
            tituloCondicao: "Aguardando dados",
            mensagemProcessos: "Aguardando dados"
          }
        );
        return;
      }

      await carregarDashboardServidor(servidorSelecionado, false);

      if (pollingTimer) global.clearInterval(pollingTimer);
      pollingTimer = global.setInterval(() => {
        if (servidorSelecionado) {
          carregarDashboardServidor(servidorSelecionado, true);
        }
      }, cfg.INTERVALO_ATUALIZACAO_MS);
    } catch (erro) {
      console.error("Erro ao inicializar análise de CPU:", erro);
      atualizarNotaStatusColeta("Erro ao capturar os dados");
      atualizarBannerStatus(
        "erro",
        `<strong>Erro ao capturar os dados:</strong> ${escaparHtml(erro.message || "Verifique se o servidor Node está atualizado e conectado ao MySQL.")}`
      );
      renderizarEstadoVazio(
        "Erro ao capturar os dados",
        "Verifique a conexão com a API e o banco de dados.",
        {
          tipo: "erro",
          mensagemGrafico: "Erro ao capturar os dados",
          tituloCondicao: "Erro ao capturar os dados",
          mensagemProcessos: "Erro ao capturar os dados"
        }
      );
    }
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", boot);
  } else {
    boot();
  }
})(window);
