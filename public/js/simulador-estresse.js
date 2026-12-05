(() => {
  const metricNames = ["CPU", "Memoria", "Disco"];
  const metricLabels = { CPU: "CPU", Memoria: "RAM", Disco: "Disco" };
  const requiredGpuFields = ["gpu_uso_atual_pct", "gpu_total_tflops", "gpu_tflops_por_camera"];
  const gpuFields = [...requiredGpuFields, "gpu_tflops_por_operador"];
  const statusLabels = {
    ok: "Dentro do limite",
    attention: "Atenção",
    critical: "Crítico"
  };
  const statusIcons = {
    ok: "✓",
    attention: "!",
    critical: "×"
  };
  let modelosDisponiveis = [];
  let servidoresDisponiveis = [];
  let dadosServidorSelecionado = null;
  let configuracaoCarregada = null;
  let ultimaProjecaoNvr = null;
  let enviandoRelatorioSlack = false;
  let requisicaoServidor = 0;
  let lastFocusedElement = null;

  const elements = {
    form: document.getElementById("scenario-form"),
    sendSlackReportButton: document.getElementById("send-slack-report-button"),
    slackReportFeedback: document.getElementById("slack-report-feedback"),
    serverSelect: document.getElementById("server-select"),
    equipmentCount: document.getElementById("equipment-count"),
    scenarioFormLayout: document.querySelector(".scenario-form-layout"),
    modelSummary: document.getElementById("model-capacity-summary"),
    aiTotalCard: document.getElementById("ai-total-card"),
    currentCameras: document.getElementById("current-load"),
    addedCameras: document.getElementById("added-cameras"),
    currentOperators: document.getElementById("current-operators"),
    addedOperators: document.getElementById("added-operators"),
    aiAddedRate: document.getElementById("ai-added-rate"),
    aiRetentionDays: document.getElementById("ai-retention-days"),
    estimatedTotal: document.getElementById("estimated-total"),
    estimatedGrowth: document.getElementById("estimated-growth"),
    nominalCapacity: document.getElementById("nominal-capacity"),
    remainingChannels: document.getElementById("remaining-channels"),
    capacityProgress: document.querySelector(".capacity-progress"),
    capacityProgressFill: document.getElementById("capacity-progress-fill"),
    scenarioPanel: document.getElementById("scenario-panel"),
    nvrScenarioInputs: document.getElementById("nvr-scenario-inputs"),
    aiScenarioInputs: document.getElementById("ai-scenario-inputs"),
    nvrTotalCard: document.getElementById("nvr-total-card"),
    nvrResults: document.getElementById("nvr-results"),
    aiResultsCard: document.getElementById("ai-results-card"),
    nvrMethodologyCopy: document.getElementById("nvr-methodology-copy"),
    aiMethodologyCopy: document.getElementById("ai-methodology-copy"),
    nvrRiskSummary: document.getElementById("nvr-risk-methodology-summary"),
    nvrRiskNote: document.getElementById("nvr-risk-methodology-note"),
    hideScenarioButton: document.getElementById("hide-scenario-button"),
    showScenarioButton: document.getElementById("show-scenario-button"),
    scenarioStatus: document.getElementById("scenario-status"),
    overallStatus: document.getElementById("overall-status"),
    metricCards: document.getElementById("metric-cards"),
    comparisonChart: document.getElementById("comparison-chart"),
    riskDiagnosis: document.getElementById("risk-diagnosis"),
    riskHeadingIcon: document.getElementById("risk-heading-icon"),
    riskCallout: document.getElementById("risk-callout"),
    resetButton: document.getElementById("reset-button"),
    modal: document.getElementById("methodology-modal"),
    modalContent: document.getElementById("methodology-description"),
    thresholdsNote: document.getElementById("server-thresholds-note"),
    benchmarkNote: document.getElementById("benchmark-source-note")
  };

  function getSelectedModel() {
    const server = getSelectedServer();
    return server
      ? modelosDisponiveis.find((model) =>
        Number(model.id) === Number(server.id_modelo_servidor)
      ) || null
      : null;
  }

  function getSelectedServer() {
    return servidoresDisponiveis.find((server) =>
      String(server.id) === elements.serverSelect.value
    ) || null;
  }

  function isAiServerSelected() {
    const server = getSelectedServer();
    return Boolean(server && server.responsabilidade === "Processamento de IA");
  }

  function readEquipmentCount() {
    const count = readCount(elements.equipmentCount);
    if (count === null || count < 1) return null;
    return Math.min(10000, count);
  }

  function setModelSummaryText(message) {
    elements.modelSummary.classList.remove("is-ai-summary");
    elements.modelSummary.textContent = message;
  }

  function renderAiCapacitySummary(config, estimated) {
    const items = [
      ["Processamento atual", config.ia_pessoas_por_minuto_atual, "pessoas/min", 0],
      [estimated ? "Benchmark estimado" : "Benchmark", config.ia_pessoas_por_minuto_capacidade, "pessoas/min", 0],
      ["CPU", config.cpu_cores_total, "núcleos", 0],
      ["Memória RAM", config.ram_total_gb, "GB", 0],
      ["Disco IA", config.armazenamento_total_tb, "TB", 2],
      ["Retenção", config.ia_retencao_dias, "dias", 0]
    ];
    const nodes = items.map(([label, value, unit, decimals]) => {
      const item = document.createElement("div");
      item.className = "summary-item";
      const itemLabel = document.createElement("span");
      itemLabel.textContent = label;
      const itemValue = document.createElement("strong");
      const numericValue = Number(value);
      itemValue.textContent = value === null || value === undefined || value === ""
        || !Number.isFinite(numericValue)
        ? "—"
        : `${formatNumber(numericValue, decimals)} ${unit}`;
      item.append(itemLabel, itemValue);
      return item;
    });
    elements.modelSummary.classList.add("is-ai-summary");
    elements.modelSummary.replaceChildren(...nodes);
  }

  function updateModelOverview() {
    const server = getSelectedServer();
    if (server && server.responsabilidade === "Processamento de IA") {
      const config = SimuladorIA.getConfiguration();
      if (!config) {
        setModelSummaryText(
          `Servidor de processamento de IA ${server.hostname}: carregando perfil de capacidade.`
        );
        elements.nominalCapacity.textContent = "Aguardando perfil de IA";
        elements.remainingChannels.textContent = "—";
        elements.capacityProgress.setAttribute("aria-valuenow", "0");
        elements.capacityProgressFill.style.width = "0%";
        return;
      }

      const estimated = /estimativa/i.test(config.fonte_benchmark || "");
      renderAiCapacitySummary(config, estimated);
      if (config.ia_pessoas_por_minuto_atual === null
        || config.ia_pessoas_por_minuto_atual === undefined
        || config.ia_pessoas_por_minuto_capacidade === null
        || config.ia_pessoas_por_minuto_capacidade === undefined) {
        elements.nominalCapacity.textContent = "Perfil de IA pendente";
        elements.remainingChannels.textContent = "—";
        elements.capacityProgress.setAttribute("aria-valuenow", "0");
        elements.capacityProgressFill.style.width = "0%";
        return;
      }

      const currentRate = Number(config.ia_pessoas_por_minuto_atual);
      const capacityRate = Number(config.ia_pessoas_por_minuto_capacidade);
      elements.nominalCapacity.textContent = `${formatNumber(capacityRate)} pessoas/min por equipamento`;
      elements.remainingChannels.textContent = `Base atual: ${formatNumber(currentRate)} pessoas/min`;
      const usage = capacityRate > 0 ? Math.min(100, currentRate / capacityRate * 100) : 0;
      elements.capacityProgress.setAttribute("aria-valuenow", String(Math.round(usage)));
      elements.capacityProgressFill.style.width = `${usage}%`;
      return;
    }

    const model = getSelectedModel();
    if (!model) {
      setModelSummaryText("Selecione um servidor para consultar o perfil técnico cadastrado.");
      elements.nominalCapacity.textContent = "Aguardando servidor";
      elements.remainingChannels.textContent = "—";
      elements.capacityProgress.setAttribute("aria-valuenow", "0");
      elements.capacityProgressFill.style.width = "0%";
      return;
    }

    const equipmentCount = readEquipmentCount();
    const channels = model.canais_video === null || model.canais_video === undefined
      ? null
      : Number(model.canais_video);
    const totalChannels = channels === null || equipmentCount === null
      ? null
      : channels * equipmentCount;
    const projectedCameras = ((readCount(elements.currentCameras) || 0)
      + (readCount(elements.addedCameras) || 0)) * (equipmentCount || 0);
    elements.nominalCapacity.textContent = totalChannels === null
      ? "Não informado"
      : `${formatCount(projectedCameras)} de ${formatCount(totalChannels)} canais IP`;
    elements.remainingChannels.textContent = totalChannels === null
      ? "Limite nominal não informado"
      : `${formatCount(Math.max(0, totalChannels - projectedCameras))} canais disponíveis`;
    const channelUsagePercent = totalChannels
      ? Math.min(100, projectedCameras / totalChannels * 100)
      : 0;
    elements.capacityProgress.setAttribute("aria-valuenow", String(Math.round(channelUsagePercent)));
    elements.capacityProgressFill.style.width = `${channelUsagePercent}%`;
    const config = configuracaoCarregada || {};
    const estimated = /estimativa/i.test(config.fonte_benchmark || "");
    const qualifier = estimated ? "estimativa " : "";
    function valueFor(field) {
      return config[field] !== null && config[field] !== undefined
        ? config[field]
        : model[field];
    }
    const details = [];
    if (valueFor("cpu_cores_total") !== null) {
      details.push(`CPU ${qualifier}${formatNumber(valueFor("cpu_cores_total"))} núcleos`);
    }
    if (valueFor("ram_total_gb") !== null) {
      details.push(`RAM ${qualifier}${formatNumber(valueFor("ram_total_gb"))} GB`);
    }
    const storage = valueFor("armazenamento_total_tb");
    const networkRx = valueFor("rede_rx_mbps");
    const networkTx = valueFor("rede_tx_mbps");
    const gpu = valueFor("gpu_total_tflops");
    elements.modelSummary.classList.remove("is-ai-summary");
    elements.modelSummary.replaceChildren();
    const eyebrow = document.createElement("span");
    eyebrow.className = "summary-eyebrow";
    eyebrow.textContent = "PERFIL TÉCNICO ASSOCIADO";
    const primary = document.createElement("span");
    primary.className = "summary-primary";
    primary.textContent = `${channels === null ? "Canais IP não informados" : `${formatCount(channels)} canais IP / equipamento`}`
      + (details.length ? ` · ${details.join(" · ")}` : "");
    const secondary = document.createElement("span");
    secondary.className = "summary-secondary";
    secondary.textContent = [
      `Armazenamento: ${storage === null || storage === undefined ? "pendente" : `${qualifier}${formatNumber(storage)} TB`}`,
      `Rede RX/TX: ${networkRx === null || networkRx === undefined || networkTx === null || networkTx === undefined
        ? "pendente"
        : `${qualifier}${formatNumber(networkRx)} / ${formatNumber(networkTx)} Mbps`}`,
      `GPU: ${gpu === null || gpu === undefined ? "pendente" : `${qualifier}${formatNumber(gpu)} TFLOPS`}`
    ].join(" · ");
    elements.modelSummary.append(eyebrow, primary, secondary);

    if (model.url_fonte) {
      const source = document.createElement("a");
      source.href = model.url_fonte;
      source.target = "_blank";
      source.rel = "noopener noreferrer";
      source.className = "summary-source";
      source.textContent = "Fonte oficial ↗";
      elements.modelSummary.append(" ", source);
    }
  }

  async function requisitarJson(url, payload) {
    const response = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload)
    });

    if (!response.ok) {
      const message = await response.text();
      throw new Error(message || `Falha ao consultar ${url} (HTTP ${response.status}).`);
    }

    return response.status === 204 ? null : response.json();
  }

  function optionalNumber(input) {
    if (!input || input.value.trim() === "") return null;
    const value = Number(input.value);
    return Number.isFinite(value) ? value : null;
  }

  function readCount(input) {
    const value = optionalNumber(input);
    if (value === null) return null;
    return Math.max(0, Math.min(1000000, Math.floor(value)));
  }

  function formatNumber(value, maximumFractionDigits) {
    if (value === null || value === undefined || !Number.isFinite(Number(value))) return "N/D";
    return new Intl.NumberFormat("pt-BR", {
      maximumFractionDigits: maximumFractionDigits === undefined ? 1 : maximumFractionDigits
    }).format(Number(value));
  }

  function formatPercent(value) {
    return value === null || value === undefined ? "Sem telemetria" : `${formatNumber(value)}%`;
  }

  function formatCount(value) {
    return value === null || value === undefined
      ? "N/D"
      : Math.max(0, Math.floor(value)).toLocaleString("pt-BR");
  }

  function statusClass(status) {
    return {
      ok: "status-ok",
      attention: "status-attention",
      critical: "status-critical"
    }[status] || "status-unavailable";
  }

  function statusIcon(status) {
    return statusIcons[status] || "—";
  }

  function statusColor(status) {
    return {
      ok: "#15945b",
      attention: "#c27a08",
      critical: "#c83e3e"
    }[status] || "#71849b";
  }

  function setSlackFeedback(message, state) {
    if (!elements.slackReportFeedback) return;
    elements.slackReportFeedback.classList.remove("is-pending", "is-success", "is-error");
    if (!message) {
      elements.slackReportFeedback.textContent = "";
      elements.slackReportFeedback.hidden = true;
      return;
    }
    if (state) elements.slackReportFeedback.classList.add(state);
    elements.slackReportFeedback.textContent = message;
    elements.slackReportFeedback.hidden = false;
  }

  function hasActiveProjection() {
    if (isAiServerSelected()) {
      return Boolean(window.SimuladorIA && SimuladorIA.getLatestProjection());
    }
    return Boolean(ultimaProjecaoNvr && dadosServidorSelecionado && configuracaoCarregada);
  }

  function updateSlackReportButtonState() {
    if (!elements.sendSlackReportButton) return;
    elements.sendSlackReportButton.disabled = enviandoRelatorioSlack || !hasActiveProjection();
    elements.sendSlackReportButton.setAttribute("aria-busy", enviandoRelatorioSlack ? "true" : "false");
  }

  function clearResults(message) {
    ultimaProjecaoNvr = null;
    updateSlackReportButtonState();
    elements.metricCards.replaceChildren();
    elements.comparisonChart.replaceChildren();
    elements.overallStatus.textContent = "Aguardando configuração";
    elements.overallStatus.className = "status-badge status-unavailable";
    elements.riskHeadingIcon.textContent = "i";
    elements.riskHeadingIcon.style.color = "#1683bd";
    elements.riskDiagnosis.textContent = message;
    elements.riskCallout.textContent = "";
  }

  function showUnavailable(message) {
    elements.scenarioStatus.textContent = message;
    elements.scenarioStatus.classList.add("is-error");
    clearResults(message);
  }

  function setCountInput(input, value) {
    input.value = value === null || value === undefined ? "" : String(value);
  }

  function setConfiguration(config) {
    configuracaoCarregada = config || null;
    setCountInput(elements.currentCameras, config && config.cameras_base);
    setCountInput(elements.currentOperators, config && config.operadores_base);
    updateMethodologyNotes();
    updateTotal();
  }

  function getMissingInputs() {
    const config = configuracaoCarregada || {};
    const missing = SimuladorCapacidade.getMissingConfiguration(config);
    if (config.cameras_base === null || config.cameras_base === undefined) {
      missing.unshift("câmeras atuais por equipamento");
    }
    if (config.operadores_base === null || config.operadores_base === undefined) {
      missing.unshift("operadores atuais");
    }

    if (gpuFields.some((key) => config[key] !== null && config[key] !== undefined)
      && requiredGpuFields.some((key) => config[key] === null || config[key] === undefined)) {
      missing.push("configuração completa da GPU (uso atual, TFLOPS total e TFLOPS por câmera)");
    }
    return Array.from(new Set(missing));
  }

  function updateReadiness() {
    elements.scenarioStatus.classList.remove("is-error", "is-pending");
    elements.scenarioStatus.textContent = "";
    if (isAiServerSelected()) return true;
    const model = getSelectedModel();
    if (!model) {
      showUnavailable("Selecione um servidor NVR para carregar seu perfil de capacidade.");
      return false;
    }

    const server = getSelectedServer();
    if (!server) {
      showUnavailable(
        "O servidor selecionado precisa estar associado a um modelo NVR cadastrado."
      );
      return false;
    }
    if (readEquipmentCount() === null) {
      showUnavailable("Informe uma quantidade de equipamentos entre 1 e 10.000.");
      return false;
    }
    if (!dadosServidorSelecionado) {
      showUnavailable("Aguardando as métricas reais do equipamento de referência.");
      return false;
    }

    const missing = getMissingInputs();
    if (missing.length) {
      showUnavailable(
        `O Admin precisa completar o perfil de ${server.hostname}: ${missing.join(", ")}.`
      );
      return false;
    }

    return true;
  }

  function updateTotal() {
    if (isAiServerSelected()) return;
    const currentCameras = readCount(elements.currentCameras);
    const addedCameras = readCount(elements.addedCameras) || 0;
    const currentOperators = readCount(elements.currentOperators);
    const addedOperators = readCount(elements.addedOperators) || 0;
    const equipmentCount = readEquipmentCount();

    if (currentCameras === null || currentOperators === null || equipmentCount === null) {
      elements.estimatedTotal.textContent = "Configure cenário e equipamentos";
      elements.estimatedGrowth.textContent = "câmeras e operadores por equipamento";
      updateModelOverview();
      return;
    }
    elements.estimatedTotal.textContent =
      `${formatCount((currentCameras + addedCameras) * equipmentCount)} câmeras`;
    elements.estimatedGrowth.textContent =
      `${formatCount((currentOperators + addedOperators) * equipmentCount)} operadores · `
      + `${formatCount(equipmentCount)} equipamentos`;
    updateModelOverview();
  }

  function updateMethodologyNotes() {
    const server = getSelectedServer();
    if (!server || !elements.thresholdsNote) return;
    if (server.responsabilidade === "Processamento de IA") {
      const config = SimuladorIA.getConfiguration();
      if (!config) {
        elements.thresholdsNote.textContent =
          "Os limites de processamento de IA serão exibidos após o carregamento do perfil.";
        if (elements.benchmarkNote) elements.benchmarkNote.textContent = "";
        return;
      }
      if (config.margem_seguranca_pct === null || config.margem_seguranca_pct === undefined) {
        elements.thresholdsNote.textContent =
          "O Admin precisa configurar a margem de segurança do servidor de IA para calcular os limites.";
        if (elements.benchmarkNote) {
          elements.benchmarkNote.textContent = config.fonte_benchmark
            ? `Origem da capacidade de processamento de IA: ${config.fonte_benchmark}.`
            : "";
        }
        return;
      }

      const alertLimit = 100 - Number(config.margem_seguranca_pct);
      const aiTelemetry = SimuladorIA.getTelemetry();
      const resourceLimits = aiTelemetry && aiTelemetry.limites;
      const resourceThresholds = resourceLimits
        ? [
          ["CPU", resourceLimits.CPU],
          ["RAM", resourceLimits.Memoria],
          ["Disco", resourceLimits.Disco]
        ].map(([label, limits]) => {
          const effectiveAlert = Math.min(Number(limits[0]), alertLimit);
          return `${label}: alerta efetivo ${formatNumber(effectiveAlert)}%`
            + ` (configurado ${formatNumber(limits[0])}%), crítico ${formatNumber(limits[1])}%`;
        }).join(" · ")
        : "CPU/RAM/disco: projeção indisponível sem capturas e limites válidos";
      elements.thresholdsNote.textContent =
        `Limites do processamento de IA para ${server.hostname}: benchmark alerta ${formatNumber(alertLimit)}%, crítico 100% · ${resourceThresholds}.`;
      if (elements.benchmarkNote) {
        elements.benchmarkNote.textContent = config.fonte_benchmark
          ? `Origem da capacidade de processamento de IA: ${config.fonte_benchmark}.`
          : "A origem do benchmark será exibida depois que o Admin configurar o perfil deste servidor.";
      }
      return;
    }

    if (!dadosServidorSelecionado) {
      elements.thresholdsNote.textContent =
        "Os limites ativos serão exibidos após o carregamento das métricas do equipamento de referência.";
      return;
    }

    const thresholds = metricNames.map((metric) =>
      `${metricLabels[metric]}: alerta ${dadosServidorSelecionado.limits[metric][0]}%, crítico ${dadosServidorSelecionado.limits[metric][1]}%`
    );
    elements.thresholdsNote.textContent =
      `Limites ativos do equipamento de referência ${server.hostname}: ${thresholds.join(" · ")}.`;

    if (elements.benchmarkNote) {
      const source = configuracaoCarregada && configuracaoCarregada.fonte_benchmark;
      elements.benchmarkNote.textContent = source
        ? `Origem dos valores de capacidade e coeficientes: ${source}.`
        : "A origem do benchmark será exibida depois que o Admin configurar o perfil deste servidor.";
    }
  }

  function setScenarioMode(server) {
    const aiMode = Boolean(server && server.responsabilidade === "Processamento de IA");
    elements.scenarioStatus.classList.remove(
      "is-ai-ok",
      "is-ai-attention",
      "is-ai-critical",
      "is-ai-status-empty"
    );
    elements.scenarioStatus.replaceChildren();
    elements.nvrScenarioInputs.hidden = aiMode;
    elements.aiScenarioInputs.hidden = !aiMode;
    elements.nvrTotalCard.hidden = aiMode;
    elements.aiTotalCard.hidden = !aiMode;
    elements.nvrResults.hidden = aiMode;
    elements.aiResultsCard.hidden = !aiMode;
    elements.scenarioFormLayout.classList.toggle("is-ai-mode", aiMode);
    elements.nvrMethodologyCopy.hidden = aiMode;
    elements.aiMethodologyCopy.hidden = !aiMode;
    elements.nvrRiskSummary.hidden = aiMode;
    elements.nvrRiskNote.hidden = aiMode;
    SimuladorIA.clear();
  }

  async function loadServerData() {
    const server = getSelectedServer();
    const requestId = ++requisicaoServidor;
    dadosServidorSelecionado = null;
    configuracaoCarregada = null;
    ultimaProjecaoNvr = null;
    setSlackFeedback(null);
    updateSlackReportButtonState();
    elements.scenarioStatus.classList.remove("is-error", "is-pending");
    setScenarioMode(server);
    clearResults("Carregando dados e perfil técnico do servidor...");

    if (!server) {
      showUnavailable("Selecione um servidor de referência cadastrado.");
      return;
    }

    if (server.responsabilidade === "Processamento de IA") {
      updateModelOverview();
      const profileLoaded = await SimuladorIA.loadProfile(server.id);
      if (requestId !== requisicaoServidor) return;
      if (profileLoaded) {
        updateModelOverview();
        updateMethodologyNotes();
      } else {
        setModelSummaryText(
          `Não foi possível carregar o perfil de processamento de IA para ${server.hostname}.`
        );
      }
      return;
    }

    const model = getSelectedModel();
    const company = sessionStorage.getItem("empresa");
    if (!model) {
      setConfiguration(null);
      showUnavailable("O servidor NVR selecionado precisa estar associado a um modelo ativo.");
      return;
    }
    if (!company) {
      showUnavailable("A empresa não está disponível na sessão. Entre novamente no Optikus.");
      return;
    }

    updateModelOverview();
    elements.scenarioStatus.textContent = `Carregando dados de ${server.hostname}...`;

    try {
      const [dashboard, thresholds, configResult] = await Promise.all([
        requisitarJson("/servidores/dashboard", {
          empresa: company,
          id_servidor: server.id
        }),
        requisitarJson("/servidores/limites", {
          empresa: company,
          id_servidor: server.id
        }),
        requisitarJson("/servidores/simulador/perfil", {
          empresa: company,
          id_servidor: server.id
        })
      ]);
      if (requestId !== requisicaoServidor) return;

      const serverDashboard = dashboard.servidores.find(
        (item) => String(item.id) === String(server.id)
      );
      if (!serverDashboard) {
        throw new Error(`O servidor ${server.hostname} não retornou dados de monitoramento.`);
      }

      const values = {};
      const limits = {};
      const captures = {};
      metricNames.forEach((metric) => {
        const metricData = serverDashboard.metricas.find((item) => item.tipo === metric);
        const thresholdData = thresholds && Array.isArray(thresholds.metricas)
          ? thresholds.metricas.find((item) => item.tipo === metric)
          : null;
        const value = metricData && metricData.valor !== null && metricData.valor !== undefined
          ? Number(metricData.valor)
          : NaN;
        const alertLimit = thresholdData
          && thresholdData.inicio_alerta !== null
          && thresholdData.inicio_alerta !== undefined
          ? Number(thresholdData.inicio_alerta)
          : NaN;
        const criticalLimit = thresholdData
          && thresholdData.inicio_critico !== null
          && thresholdData.inicio_critico !== undefined
          ? Number(thresholdData.inicio_critico)
          : NaN;

        if (!Number.isFinite(value)) {
          throw new Error(`${metricLabels[metric]} ainda não tem captura válida em ${server.hostname}.`);
        }
        if (!Number.isFinite(alertLimit)
          || !Number.isFinite(criticalLimit)
          || alertLimit < 0
          || alertLimit >= criticalLimit
          || criticalLimit > 100) {
          throw new Error(`Os limites ativos de ${metricLabels[metric]} não estão configurados em ${server.hostname}.`);
        }
        values[metric] = Math.max(0, Math.min(100, value));
        limits[metric] = [alertLimit, criticalLimit];
        captures[metric] = metricData.criado_em;
      });

      dadosServidorSelecionado = { values, limits, captures };
      setConfiguration(configResult && configResult.configuracao);
      updateMethodologyNotes();
      if (updateReadiness()) runSimulation();
    } catch (error) {
      if (requestId !== requisicaoServidor) return;
      console.error("Erro ao carregar dados do dimensionamento:", error);
      showUnavailable(error.message);
    }
  }

  async function loadServers() {
    const company = sessionStorage.getItem("empresa");
    if (!company) {
      showUnavailable("A empresa não está disponível na sessão. Entre novamente no Optikus.");
      return;
    }

    elements.serverSelect.disabled = true;
    elements.scenarioStatus.textContent = "Carregando servidores de referência cadastrados na empresa...";
    try {
      const [models, servers] = await Promise.all([
        requisitarJson("/servidores/modelos", { empresa: company, responsabilidade: "NVR" }),
        requisitarJson("/servidores/listar", { empresa: company })
      ]);
      if (!Array.isArray(models)) throw new Error("O catálogo de modelos está em formato inválido.");
      if (!Array.isArray(servers)) throw new Error("A lista de servidores está em formato inválido.");
      modelosDisponiveis = models.filter((model) =>
        model
        && Number.isSafeInteger(Number(model.id))
        && Number(model.id) > 0
        && typeof model.fabricante === "string"
        && typeof model.modelo === "string"
      );
      const servidoresNvr = servers.filter((server) =>
        server
        && server.responsabilidade === "NVR"
        && server.id_modelo_servidor !== null
        && Number.isSafeInteger(Number(server.id))
        && Number(server.id) > 0
        && typeof server.hostname === "string"
        && modelosDisponiveis.some((model) =>
          Number(model.id) === Number(server.id_modelo_servidor)
        )
      );
      const servidoresIa = servers.filter((server) =>
        server
        && server.responsabilidade === "Processamento de IA"
        && Number.isSafeInteger(Number(server.id))
        && Number(server.id) > 0
        && typeof server.hostname === "string"
      );
      servidoresDisponiveis = servidoresNvr.concat(servidoresIa);
      elements.serverSelect.replaceChildren();
      servidoresDisponiveis.forEach((server) => {
        const model = modelosDisponiveis.find((item) =>
          Number(item.id) === Number(server.id_modelo_servidor)
        );
        const option = document.createElement("option");
        option.value = String(server.id);
        option.textContent = server.responsabilidade === "Processamento de IA"
          ? `${server.hostname} · Processamento de IA`
          : `${server.hostname} · ${model.fabricante} ${model.modelo}`;
        elements.serverSelect.append(option);
      });
      if (!servidoresDisponiveis.length) {
        elements.serverSelect.append(new Option("Nenhum servidor elegível cadastrado", ""));
        elements.serverSelect.disabled = true;
        throw new Error(
          "Não há servidores NVR com modelo associado nem servidores de processamento de IA cadastrados."
        );
      }

      elements.serverSelect.disabled = false;
      elements.serverSelect.value = String(servidoresDisponiveis[0].id);
      updateTotal();
      await loadServerData();
    } catch (error) {
      console.error("Erro ao listar servidores para o dimensionamento:", error);
      showUnavailable(error.message);
    }
  }

  function getCapacityProjection() {
    const cameraBase = readCount(elements.currentCameras);
    const operatorBase = readCount(elements.currentOperators);
    const extraCameras = readCount(elements.addedCameras) || 0;
    const extraOperators = readCount(elements.addedOperators) || 0;
    const model = getSelectedModel();

    const projection = SimuladorCapacidade.calculate({
      config: configuracaoCarregada,
      currentMetrics: dadosServidorSelecionado.values,
      limits: dadosServidorSelecionado.limits,
      baselineCameras: cameraBase,
      projectedCameras: cameraBase + extraCameras,
      baselineOperators: operatorBase,
      projectedOperators: operatorBase + extraOperators
    });
    if (projection.missing.length) return projection;

    const equipmentCount = readEquipmentCount();
    projection.fleet = SimuladorCapacidade.aggregateEquipmentCapacity({
      equipmentCount,
      projectedCamerasPerEquipment: projection.projectedCameras,
      projectedOperatorsPerEquipment: projection.projectedOperators,
      resourceCameraCapacity: projection.cameraCapacity,
      channelsPerEquipment: model && model.canais_video,
      operatorCapacityPerEquipment: projection.operatorCapacity
    });
    if (projection.fleet.missing.length) {
      projection.missing = projection.fleet.missing;
      return projection;
    }
    const channelCapacity = model && model.canais_video !== null
      ? Number(model.canais_video)
      : null;
    projection.channelLimitReached = channelCapacity !== null
      && projection.projectedCameras >= channelCapacity;
    projection.channelLimitIsBottleneck = channelCapacity !== null
      && (projection.cameraCapacity === null || channelCapacity <= projection.cameraCapacity);
    if (projection.channelLimitIsBottleneck) {
      projection.bottleneck = "Canais IP do modelo";
    }
    if (projection.channelLimitReached && projection.channelLimitIsBottleneck) {
      projection.overall = "critical";
    }
    return projection;
  }

  function runSimulation() {
    if (isAiServerSelected()) {
      SimuladorIA.renderProjection();
      return;
    }
    if (!dadosServidorSelecionado || !configuracaoCarregada) {
      updateReadiness();
      return;
    }

    const projection = getCapacityProjection();
    if (projection.missing.length) {
      updateReadiness();
      return;
    }

    renderResults(projection);
  }

  function createMetricCard(metric) {
    const card = document.createElement("article");
    card.className = "metric-card";
    card.style.setProperty("--status-color", statusColor(metric.status));
    const currentText = metric.key === "Rede"
      ? "Sem telemetria de rede"
      : metric.key === "GPU"
        ? "Base configurada"
        : `Última captura ${formatPercent(metric.current)}`;
    const detail = metric.detail ? `<small class="metric-detail">${metric.detail}</small>` : "";
    card.setAttribute(
      "aria-label",
      `${metric.label}: projetado ${formatPercent(metric.projected)}, ${statusLabels[metric.status]}, capacidade estimada ${formatCount(metric.capacity)} câmeras por equipamento`
    );
    card.innerHTML = `
      <div class="metric-card-top">
        <h3>${metric.label}</h3>
        <span class="metric-status"><i aria-hidden="true">${statusIcon(metric.status)}</i> ${statusLabels[metric.status]}</span>
      </div>
      <div class="metric-main">
        <strong>${formatNumber(metric.projected)}%</strong>
        <small>projetado</small>
      </div>
      <div class="metric-values">
        <span class="metric-current-reading">${currentText}</span>
        ${detail}
      </div>
      <div class="metric-progress" role="progressbar"
        aria-label="${metric.label} projetada" aria-valuemin="0" aria-valuemax="100"
        aria-valuenow="${Math.max(0, Math.min(100, metric.projected))}">
        <span style="width: ${Math.max(0, Math.min(100, metric.projected))}%"></span>
      </div>
      <div class="metric-capacity">
        <span>Limite por recurso</span>
        <strong>${formatCount(metric.capacity)} câmeras</strong>
      </div>
      <div class="metric-foot">
        <span>Alerta <strong>${formatNumber(metric.alertLimit)}%</strong></span>
        <span>·</span>
        <span>Crítico <strong>${formatNumber(metric.criticalLimit)}%</strong></span>
      </div>`;
    return card;
  }

  function createComparisonRow(metric) {
    const currentDescription = metric.current === null
      ? "sem telemetria atual"
      : `atual ${formatPercent(metric.current)}`;
    const row = document.createElement("div");
    row.className = "comparison-row";
    row.setAttribute(
      "aria-label",
      `${metric.label}: ${currentDescription}, projetado ${formatPercent(metric.projected)}, alerta ${formatPercent(metric.alertLimit)}, crítico ${formatPercent(metric.criticalLimit)}`
    );

    const label = document.createElement("span");
    label.className = "comparison-label";
    label.textContent = metric.label;

    const bars = document.createElement("div");
    bars.className = "bar-area";
    bars.style.setProperty("--alert-position", `${Math.max(0, Math.min(100, metric.alertLimit))}%`);
    bars.style.setProperty("--critical-position", `${Math.max(0, Math.min(100, metric.criticalLimit))}%`);
    bars.style.setProperty("--status-color", statusColor(metric.status));

    const currentTrack = document.createElement("div");
    currentTrack.className = "bar-track";
    const currentFill = document.createElement("div");
    currentFill.className = "bar-fill bar-fill-current";
    currentFill.style.width = `${Math.max(0, Math.min(100, metric.current || 0))}%`;
    currentTrack.append(currentFill);

    const projectedTrack = document.createElement("div");
    projectedTrack.className = "bar-track";
    const projectedFill = document.createElement("div");
    projectedFill.className = "bar-fill bar-fill-projection";
    projectedFill.style.width = `${Math.max(0, Math.min(100, metric.projected))}%`;
    projectedTrack.append(projectedFill);

    const alertMarker = document.createElement("span");
    alertMarker.className = "limit-marker limit-marker-alert";
    const criticalMarker = document.createElement("span");
    criticalMarker.className = "limit-marker limit-marker-critical";
    bars.append(currentTrack, projectedTrack, alertMarker, criticalMarker);
    row.append(label, bars);
    return row;
  }

  function updateRiskCopy(projection) {
    const server = getSelectedServer();
    const model = getSelectedModel();
    const fleet = projection.fleet;
    const equipmentCount = readEquipmentCount();
    const serverCount = fleet.equipmentRequired;
    elements.riskHeadingIcon.textContent = statusIcon(projection.overall);
    elements.riskHeadingIcon.style.color = projection.overall === "ok"
      ? "#1683bd"
      : statusColor(projection.overall);
    if (projection.channelLimitReached && projection.channelLimitIsBottleneck) {
      elements.riskDiagnosis.textContent =
        `A operação atinge ou excede os ${formatCount(model.canais_video)} canais nominais de cada equipamento.`;
    } else if (projection.overall === "critical") {
      elements.riskDiagnosis.textContent =
        `${projection.worstMetric.label} ultrapassa o limite operacional projetado. `
        + `A capacidade estimada é de ${formatCount(fleet.cameraCapacityPerEquipment)} câmeras por equipamento.`;
    } else if (projection.overall === "attention") {
      elements.riskDiagnosis.textContent =
        `${projection.worstMetric.label} está na faixa de atenção. O gargalo é ${projection.bottleneck}.`;
    } else {
      elements.riskDiagnosis.textContent =
        "Os recursos projetados permanecem abaixo dos limites operacionais configurados para o equipamento de referência.";
    }

    const distribution = serverCount === null
      ? "Não foi possível calcular a quantidade de servidores."
      : serverCount > equipmentCount
        ? `A carga projetada exige cerca de ${formatCount(serverCount)} equipamentos; foram selecionados ${formatCount(equipmentCount)}.`
        : `A carga cabe nos ${formatCount(equipmentCount)} equipamentos selecionados, equivalentes ao servidor de referência ${server.hostname}.`;
    const remaining = fleet.remainingCameraCapacity === null
      ? "N/D"
      : formatCount(fleet.remainingCameraCapacity);
    const operatorCapacity = projection.operatorCapacity === null
      ? "N/D"
      : formatCount(projection.operatorCapacity * equipmentCount);
    const expansionLabels = {
      CPU: (value) => `${formatNumber(Math.ceil(value), 0)} núcleos de CPU`,
      RAM: (value) => `${formatNumber(Math.ceil(value), 0)} GB de RAM`,
      Armazenamento: (value) => `${formatNumber(value, 2)} TB de armazenamento`,
      "Rede RX": (value) => `${formatNumber(Math.ceil(value), 0)} Mbps de rede RX`,
      "Rede TX": (value) => `${formatNumber(Math.ceil(value), 0)} Mbps de rede TX`,
      GPU: (value) => `${formatNumber(value, 2)} TFLOPS de GPU`
    };
    const expansion = projection.expansionNeeds.length
      ? `Para suportar a carga por equipamento, estime ampliar ${projection.expansionNeeds
        .map((item) => expansionLabels[item.key](item.additional))
        .join(", ")}.`
      : "Não há expansão de hardware estimada para este cenário.";
    elements.riskCallout.replaceChildren();

    const distributionCopy = document.createElement("p");
    distributionCopy.className = "risk-distribution";
    distributionCopy.textContent = distribution;
    elements.riskCallout.append(distributionCopy);

    const capacityGrid = document.createElement("div");
    capacityGrid.className = "risk-capacity-grid";
    [
      { value: remaining, label: "de capacidade restante", suffix: " câmeras" },
      { value: operatorCapacity, label: "capacidade estimada no conjunto", suffix: " operadores" }
    ].forEach((item) => {
      const tile = document.createElement("div");
      tile.className = "risk-capacity-tile";
      const value = document.createElement("strong");
      value.textContent = item.value === "N/D" ? item.value : `${item.value}${item.suffix}`;
      const label = document.createElement("small");
      label.textContent = item.label;
      tile.append(value, label);
      capacityGrid.append(tile);
    });
    elements.riskCallout.append(capacityGrid);

    const expansionCopy = document.createElement("p");
    expansionCopy.className = projection.expansionNeeds.length
      ? "risk-expansion risk-expansion-needed"
      : "risk-expansion";
    expansionCopy.textContent = expansion;
    elements.riskCallout.append(expansionCopy);
  }

  function renderResults(projection) {
    ultimaProjecaoNvr = projection;
    elements.overallStatus.textContent = statusLabels[projection.overall];
    elements.overallStatus.className = `status-badge ${statusClass(projection.overall)}`;
    elements.metricCards.replaceChildren();
    elements.comparisonChart.replaceChildren();

    projection.metrics.forEach((metric) => {
      elements.metricCards.append(createMetricCard(metric));
      elements.comparisonChart.append(createComparisonRow(metric));
    });
    updateRiskCopy(projection);
    elements.scenarioStatus.classList.remove("is-error", "is-pending");
    updateSlackReportButtonState();
  }

  function buildSlackReportPayload() {
    const server = getSelectedServer();
    const company = sessionStorage.getItem("empresa") || "";
    if (!server || !company) return null;

    const solicitante = sessionStorage.getItem("nome")
      || sessionStorage.getItem("NOME_USUARIO")
      || sessionStorage.getItem("email")
      || sessionStorage.getItem("EMAIL_USUARIO")
      || null;

    if (isAiServerSelected()) {
      const aiState = window.SimuladorIA ? SimuladorIA.getLatestProjection() : null;
      if (!aiState || !aiState.projection) return null;
      const projection = aiState.projection;
      const config = aiState.config || {};
      const aiDiagnosisEl = document.getElementById("ai-risk-diagnosis");
      const aiCalloutEl = document.getElementById("ai-risk-callout");

      return {
        empresa: company,
        solicitante,
        gerado_em: new Date().toISOString(),
        modo: "IA",
        servidor: {
          id: server.id,
          hostname: server.hostname,
          responsabilidade: server.responsabilidade,
          modelo: null
        },
        cenario: {
          equipamentos: projection.equipmentCount,
          taxa_atual_pessoas_min: projection.currentPeoplePerMinute,
          taxa_adicional_pessoas_min: projection.addedPeoplePerMinute,
          taxa_projetada_pessoas_min: projection.projectedPeoplePerMinute,
          taxa_projetada_total_pessoas_min: projection.projectedPeoplePerMinuteTotal,
          benchmark_pessoas_min: projection.capacityPeoplePerMinute,
          benchmark_total_pessoas_min: projection.totalCapacityPeoplePerMinute,
          retencao_dias: projection.retentionDays,
          cpu_cores_total: config.cpu_cores_total ?? null,
          ram_total_gb: config.ram_total_gb ?? null,
          armazenamento_total_tb: config.armazenamento_total_tb ?? null,
          margem_seguranca_pct: config.margem_seguranca_pct ?? null,
          fonte_benchmark: config.fonte_benchmark || null
        },
        resultado: {
          status: projection.status,
          status_label: statusLabels[projection.status] || projection.status,
          gargalo: projection.bottleneck,
          diagnostico: aiDiagnosisEl ? aiDiagnosisEl.textContent : "",
          distribuicao: aiCalloutEl ? aiCalloutEl.textContent : "",
          equipamentos_necessarios: projection.equipmentRequired,
          folga_operacional_pessoas_min: projection.remainingOperationalPeoplePerMinute,
          expansoes: (projection.expansionNeeds || []).map((item) => ({
            recurso: item.key,
            adicional: item.additional,
            unidade: item.unit
          }))
        },
        metricas: (projection.metrics || []).map((metric) => ({
          chave: metric.key,
          rotulo: metric.label,
          atual: metric.current,
          projetado: metric.projected,
          limite_alerta: metric.alertLimit,
          limite_critico: metric.criticalLimit,
          capacidade: metric.capacity,
          unidade_capacidade: "pessoas/min",
          status: metric.status,
          status_label: statusLabels[metric.status] || metric.status,
          detalhe: metric.detail || null
        })),
        ultimas_capturas: aiState.telemetry ? aiState.telemetry.capturas : null
      };
    }

    if (!ultimaProjecaoNvr || !dadosServidorSelecionado || !configuracaoCarregada) {
      return null;
    }

    const model = getSelectedModel();
    const projection = ultimaProjecaoNvr;
    const fleet = projection.fleet || {};
    const config = configuracaoCarregada;
    const equipmentCount = fleet.equipmentCount || readEquipmentCount() || 1;
    const currentCameras = readCount(elements.currentCameras) || 0;
    const addedCameras = readCount(elements.addedCameras) || 0;
    const currentOperators = readCount(elements.currentOperators) || 0;
    const addedOperators = readCount(elements.addedOperators) || 0;
    const channelsPerEquipment = model && model.canais_video !== null && model.canais_video !== undefined
      ? Number(model.canais_video)
      : null;
    const totalChannels = channelsPerEquipment === null ? null : channelsPerEquipment * equipmentCount;
    const projectedTotalCameras = (currentCameras + addedCameras) * equipmentCount;
    const distributionEl = elements.riskCallout.querySelector(".risk-distribution");
    const expansionEl = elements.riskCallout.querySelector(".risk-expansion");

    return {
      empresa: company,
      solicitante,
      gerado_em: new Date().toISOString(),
      modo: "NVR",
      servidor: {
        id: server.id,
        hostname: server.hostname,
        responsabilidade: server.responsabilidade,
        modelo: model ? `${model.fabricante} ${model.modelo}` : null
      },
      cenario: {
        equipamentos: equipmentCount,
        cameras_atuais_por_equipamento: currentCameras,
        cameras_adicionais_por_equipamento: addedCameras,
        cameras_projetadas_por_equipamento: currentCameras + addedCameras,
        cameras_projetadas_totais: projectedTotalCameras,
        canais_nominais_por_equipamento: channelsPerEquipment,
        canais_nominais_totais: totalChannels,
        canais_disponiveis: totalChannels === null ? null : Math.max(0, totalChannels - projectedTotalCameras),
        operadores_atuais_por_equipamento: currentOperators,
        operadores_adicionais_por_equipamento: addedOperators,
        operadores_projetados_por_equipamento: currentOperators + addedOperators,
        operadores_projetados_totais: (currentOperators + addedOperators) * equipmentCount,
        cpu_cores_total: config.cpu_cores_total ?? null,
        ram_total_gb: config.ram_total_gb ?? null,
        armazenamento_total_tb: config.armazenamento_total_tb ?? null,
        rede_rx_mbps: config.rede_rx_mbps ?? null,
        rede_tx_mbps: config.rede_tx_mbps ?? null,
        retencao_dias: config.retencao_dias ?? null,
        margem_seguranca_pct: config.margem_seguranca_pct ?? null,
        fonte_benchmark: config.fonte_benchmark || null
      },
      resultado: {
        status: projection.overall,
        status_label: statusLabels[projection.overall] || projection.overall,
        gargalo: projection.bottleneck,
        diagnostico: elements.riskDiagnosis.textContent,
        distribuicao: distributionEl ? distributionEl.textContent : "",
        equipamentos_necessarios: fleet.equipmentRequired ?? projection.serversRequiredTotal ?? null,
        capacidade_restante_cameras: fleet.remainingCameraCapacity ?? null,
        capacidade_operadores_conjunto: projection.operatorCapacity !== null
          ? projection.operatorCapacity * equipmentCount
          : null,
        expansoes: (projection.expansionNeeds || []).map((item) => ({
          recurso: item.key,
          adicional: item.additional,
          unidade: item.unit
        })),
        resumo_expansao: expansionEl ? expansionEl.textContent : ""
      },
      metricas: (projection.metrics || []).map((metric) => ({
        chave: metric.key,
        rotulo: metric.label,
        atual: metric.current,
        projetado: metric.projected,
        limite_alerta: metric.alertLimit,
        limite_critico: metric.criticalLimit,
        capacidade: metric.capacity,
        unidade_capacidade: "câmeras",
        status: metric.status,
        status_label: statusLabels[metric.status] || metric.status,
        detalhe: metric.detail || null
      })),
      ultimas_capturas: dadosServidorSelecionado.captures || null
    };
  }

  async function enviarRelatorioSlack() {
    if (enviandoRelatorioSlack || !elements.sendSlackReportButton) return;
    const payload = buildSlackReportPayload();
    if (!payload) {
      setSlackFeedback(
        "Conclua uma simulação válida antes de enviar o relatório ao Slack.",
        "is-error"
      );
      updateSlackReportButtonState();
      return;
    }

    const originalContent = elements.sendSlackReportButton.innerHTML;
    enviandoRelatorioSlack = true;
    elements.sendSlackReportButton.textContent = "Enviando...";
    updateSlackReportButtonState();
    setSlackFeedback("Gerando PDF e acionando o bot do Slack (#relatorio-estresse)...", "is-pending");

    try {
      const resposta = await requisitarJson("/servidores/simulador/relatorio-slack", payload);
      const arquivoTxt = resposta && resposta.arquivo ? `: ${resposta.arquivo}` : ".";
      setSlackFeedback(
        `Relatório enviado ao Slack (#relatorio-estresse)${arquivoTxt}`,
        "is-success"
      );
    } catch (error) {
      console.error("Erro ao enviar relatório de estresse ao Slack:", error);
      setSlackFeedback(
        error && error.message
          ? error.message
          : "Não foi possível enviar o relatório ao Slack.",
        "is-error"
      );
    } finally {
      enviandoRelatorioSlack = false;
      elements.sendSlackReportButton.innerHTML = originalContent;
      updateSlackReportButtonState();
    }
  }

  function normalizeCountInputs() {
    [elements.currentCameras, elements.addedCameras, elements.currentOperators, elements.addedOperators]
      .forEach((input) => {
        const count = readCount(input);
        if (count !== null) input.value = String(count);
      });
    updateTotal();
  }

  function openMethodology() {
    lastFocusedElement = document.activeElement;
    updateMethodologyNotes();
    elements.modal.hidden = false;
    document.body.classList.add("modal-open");
    elements.modalContent.scrollTop = 0;
    elements.modal.querySelector(".modal-close").focus();
  }

  function closeMethodology() {
    elements.modal.hidden = true;
    document.body.classList.remove("modal-open");
    if (lastFocusedElement) lastFocusedElement.focus();
  }

  document.querySelectorAll(".stepper-button").forEach((button) => {
    button.addEventListener("click", () => {
      const input = document.getElementById(button.dataset.target);
      if (!input) return;
      const step = Number(button.dataset.step);
      const minimum = input === elements.equipmentCount ? 1 : 0;
      const maximum = input === elements.equipmentCount
        ? 10000
        : input === elements.aiAddedRate
          ? 1000000000
          : 1000000;
      const currentValue = input === elements.aiAddedRate
        ? Number(input.value)
        : readCount(input);
      const current = Number.isFinite(currentValue) ? Math.floor(currentValue) : minimum;
      input.value = String(Math.max(
        minimum,
        Math.min(maximum, current + step)
      ));
      if (isAiServerSelected()) {
        runSimulation();
        return;
      }
      updateTotal();
      if (input === elements.equipmentCount) {
        if (updateReadiness()) runSimulation();
        return;
      }
      if (updateReadiness()) runSimulation();
    });
  });

  [elements.addedCameras, elements.addedOperators].forEach((input) => {
    input.addEventListener("input", () => {
      updateTotal();
      if (updateReadiness()) runSimulation();
    });
    input.addEventListener("change", normalizeCountInputs);
  });

  elements.equipmentCount.addEventListener("input", () => {
    updateTotal();
    if (updateReadiness()) runSimulation();
  });
  elements.equipmentCount.addEventListener("change", () => {
    const count = readEquipmentCount();
    if (count !== null) elements.equipmentCount.value = String(count);
    updateTotal();
  });

  elements.serverSelect.addEventListener("change", () => {
    loadServerData();
  });
  elements.hideScenarioButton.addEventListener("click", () => {
    elements.scenarioPanel.hidden = true;
    elements.hideScenarioButton.setAttribute("aria-expanded", "false");
    elements.showScenarioButton.setAttribute("aria-expanded", "false");
    elements.showScenarioButton.hidden = false;
    elements.showScenarioButton.focus();
  });
  elements.showScenarioButton.addEventListener("click", () => {
    elements.scenarioPanel.hidden = false;
    elements.hideScenarioButton.setAttribute("aria-expanded", "true");
    elements.showScenarioButton.setAttribute("aria-expanded", "true");
    elements.showScenarioButton.hidden = true;
    elements.hideScenarioButton.focus();
  });
  elements.form.addEventListener("submit", (event) => {
    event.preventDefault();
    runSimulation();
  });
  elements.resetButton.addEventListener("click", () => {
    if (isAiServerSelected()) {
      elements.aiAddedRate.value = "0";
      const config = SimuladorIA.getConfiguration();
      elements.aiRetentionDays.value = config && config.ia_retencao_dias !== null
        && config.ia_retencao_dias !== undefined
        ? String(config.ia_retencao_dias)
        : "";
      runSimulation();
      return;
    }
    setCountInput(elements.currentCameras, configuracaoCarregada && configuracaoCarregada.cameras_base);
    setCountInput(elements.currentOperators, configuracaoCarregada && configuracaoCarregada.operadores_base);
    elements.addedCameras.value = "0";
    elements.addedOperators.value = "0";
    updateTotal();
    if (updateReadiness()) runSimulation();
  });
  document.querySelectorAll(".methodology-trigger").forEach((button) => {
    button.addEventListener("click", openMethodology);
  });
  elements.modal.querySelectorAll(".modal-close, .modal-close-button").forEach((button) => {
    button.addEventListener("click", closeMethodology);
  });
  elements.modal.addEventListener("click", (event) => {
    if (event.target === elements.modal) closeMethodology();
  });
  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape" && !elements.modal.hidden) closeMethodology();
  });
  document.addEventListener("simulador-ia:updated", updateSlackReportButtonState);
  if (elements.sendSlackReportButton) {
    elements.sendSlackReportButton.addEventListener("click", enviarRelatorioSlack);
  }

  elements.serverSelect.disabled = true;
  updateTotal();
  updateSlackReportButtonState();
  loadServers();
})();
