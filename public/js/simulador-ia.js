(() => {
  const metricDefinitions = [
    { key: "IA", label: "Processamento de IA" },
    { key: "CPU", label: "CPU" },
    { key: "Memoria", label: "Memória RAM" },
    { key: "Disco", label: "Armazenamento IA" }
  ];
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
  const statusColors = {
    ok: "#15945b",
    attention: "#c27a08",
    critical: "#c83e3e"
  };
  const statusClasses = {
    ok: "status-ok",
    attention: "status-attention",
    critical: "status-critical"
  };
  const elements = {
    equipmentCount: document.getElementById("equipment-count"),
    currentRate: document.getElementById("ai-current-rate"),
    addedRate: document.getElementById("ai-added-rate"),
    retentionDays: document.getElementById("ai-retention-days"),
    scenarioRate: document.getElementById("ai-scenario-rate"),
    scenarioEquipment: document.getElementById("ai-scenario-equipment"),
    scenarioBenchmarkLabel: document.getElementById("ai-scenario-benchmark-label"),
    scenarioBenchmark: document.getElementById("ai-scenario-benchmark"),
    scenarioStatus: document.getElementById("scenario-status"),
    overallStatus: document.getElementById("overall-status"),
    metricCards: document.getElementById("ai-metric-cards"),
    comparisonChart: document.getElementById("ai-comparison-chart"),
    riskIcon: document.getElementById("ai-risk-icon"),
    riskDiagnosis: document.getElementById("ai-risk-diagnosis"),
    riskCallout: document.getElementById("ai-risk-callout")
  };
  let aiProfile = null;
  let telemetry = null;
  let lastProjection = null;
  let requestNumber = 0;

  function notifyProjectionState() {
    document.dispatchEvent(new CustomEvent("simulador-ia:updated", {
      detail: { ready: Boolean(lastProjection) }
    }));
  }

  function formatNumber(value, maximumFractionDigits) {
    return new Intl.NumberFormat("pt-BR", {
      maximumFractionDigits: maximumFractionDigits === undefined ? 0 : maximumFractionDigits
    }).format(Number(value));
  }

  function readInteger(input, minimum, maximum) {
    if (input.value.trim() === "") return null;
    const value = Number(input.value);
    if (!Number.isFinite(value)) return null;
    return Math.max(minimum, Math.min(maximum, Math.floor(value)));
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

  function carregarTelemetria(dashboard, limites, serverId) {
    const servidor = dashboard && Array.isArray(dashboard.servidores)
      ? dashboard.servidores.find((item) => String(item.id) === String(serverId))
      : null;
    if (!servidor) {
      throw new Error("O servidor de IA não retornou capturas de monitoramento.");
    }
    if (!Array.isArray(servidor.metricas)) {
      throw new Error(`O servidor ${servidor.hostname} retornou métricas em formato inválido.`);
    }

    const valores = {};
    const limitesPorMetrica = {};
    const capturas = {};
    metricDefinitions.slice(1).forEach((definicao) => {
      const metrica = servidor.metricas.find((item) => item.tipo === definicao.key);
      const limite = limites && Array.isArray(limites.metricas)
        ? limites.metricas.find((item) => item.tipo === definicao.key)
        : null;
      const valor = metrica && metrica.valor !== null && metrica.valor !== undefined
        ? Number(metrica.valor)
        : NaN;
      const alerta = limite && limite.inicio_alerta !== null
        && limite.inicio_alerta !== undefined
        ? Number(limite.inicio_alerta)
        : NaN;
      const critico = limite && limite.inicio_critico !== null
        && limite.inicio_critico !== undefined
        ? Number(limite.inicio_critico)
        : NaN;

      if (!Number.isFinite(valor) || valor < 0 || valor > 100) {
        throw new Error(`Não há captura percentual válida de ${definicao.label} em ${servidor.hostname}.`);
      }
      if (!Number.isFinite(alerta) || !Number.isFinite(critico)
        || alerta < 0 || alerta >= critico || critico > 100) {
        throw new Error(`Os limites de ${definicao.label} não estão configurados em ${servidor.hostname}.`);
      }
      valores[definicao.key] = valor;
      limitesPorMetrica[definicao.key] = [alerta, critico];
      capturas[definicao.key] = metrica.criado_em || null;
    });

    return { valores, limites: limitesPorMetrica, capturas };
  }

  function setStatus(message, state, status) {
    elements.scenarioStatus.classList.remove(
      "is-error",
      "is-pending",
      "is-ai-ok",
      "is-ai-attention",
      "is-ai-critical",
      "is-ai-status-empty"
    );
    if (state) elements.scenarioStatus.classList.add(state);
    if (status) {
      elements.scenarioStatus.classList.add("is-ai-status-empty");
      elements.scenarioStatus.replaceChildren();
      elements.overallStatus.textContent = statusLabels[status];
      elements.overallStatus.className = `status-badge ${statusClasses[status]}`;
    } else {
      elements.scenarioStatus.textContent = message;
      elements.overallStatus.textContent = state === "is-error" ? "Indisponível" : "Carregando";
      elements.overallStatus.className = "status-badge status-unavailable";
    }
  }

  function updateProfileSummary(config) {
    const estimated = /estimativa/i.test(config.fonte_benchmark || "");
    const benchmarkRate = Number(config.ia_pessoas_por_minuto_capacidade);
    const hasBenchmark = config.ia_pessoas_por_minuto_capacidade !== null
      && config.ia_pessoas_por_minuto_capacidade !== undefined
      && Number.isFinite(benchmarkRate);
    const benchmarkLabel = estimated
      ? "Benchmark estimado"
      : "Benchmark cadastrado";
    const equipmentCount = readInteger(elements.equipmentCount, 1, 10000) || 1;
    elements.scenarioBenchmarkLabel.textContent = benchmarkLabel;
    elements.scenarioBenchmark.textContent = hasBenchmark
      ? `${formatNumber(benchmarkRate)} pessoas/min`
      : "— pessoas/min";
    elements.scenarioRate.textContent = "—";
    elements.scenarioEquipment.textContent =
      `por equipamento · ${formatNumber(equipmentCount)} `
      + `${equipmentCount === 1 ? "equipamento" : "equipamentos"}`;
  }

  function updateScenarioProjection(projection) {
    elements.scenarioRate.textContent = formatNumber(projection.projectedPeoplePerMinute);
    const equipmentCount = projection.equipmentCount;
    elements.scenarioEquipment.textContent =
      `por equipamento · ${formatNumber(equipmentCount)} `
      + `${equipmentCount === 1 ? "equipamento" : "equipamentos"}`;
  }

  function clearMetric(message, state, updateStatus, preserveProfile) {
    lastProjection = null;
    if (!preserveProfile) {
      elements.currentRate.value = "";
      elements.retentionDays.value = "";
      elements.scenarioBenchmarkLabel.textContent = "Benchmark estimado";
      elements.scenarioBenchmark.textContent = "— pessoas/min";
    }
    elements.scenarioRate.textContent = "—";
    elements.scenarioEquipment.textContent = "por equipamento · — equipamentos";
    elements.metricCards.replaceChildren();
    elements.comparisonChart.replaceChildren();
    elements.riskIcon.textContent = "i";
    elements.riskIcon.style.color = "#71849b";
    elements.riskDiagnosis.textContent = "";
    elements.riskCallout.textContent = "";
    if (message && updateStatus !== false) setStatus(message, state || "is-pending");
    notifyProjectionState();
  }

  function createMetricCard(metric, projection) {
    const card = document.createElement("article");
    card.className = "metric-card ai-metric-card";
    card.style.setProperty("--status-color", statusColors[metric.status]);
    const isThroughput = metric.key === "IA";
    const mainValue = isThroughput
      ? formatNumber(projection.projectedPeoplePerMinuteTotal)
      : `${formatNumber(metric.projected, 1)}%`;
    const mainLabel = isThroughput
      ? "pessoas/min no conjunto"
      : "uso projetado";
    const currentDescription = isThroughput
      ? `${formatNumber(projection.currentPeoplePerMinute)} atuais + `
        + `${formatNumber(projection.addedPeoplePerMinute)} adicionais por equipamento`
      : `Última captura: ${formatNumber(metric.current, 1)}%`;
    const metricCapacity = isThroughput
      ? `${formatNumber(projection.capacityPeoplePerMinute)} pessoas/min`
      : `${formatNumber(metric.capacity, 1)} pessoas/min`;
    const capacityLabel = isThroughput
      ? "Benchmark por equipamento"
      : "Capacidade operacional por equipamento";
    const progressValue = Math.max(0, Math.min(100, metric.projected));

    card.setAttribute(
      "aria-label",
      `${metric.label}: atual ${formatNumber(metric.current, 1)}%, `
      + `projetado ${formatNumber(metric.projected, 1)}%, `
      + `${statusLabels[metric.status]}`
    );
    card.innerHTML = `
      <div class="metric-card-top">
        <h3>${metric.label}</h3>
        <span class="metric-status">
          <i aria-hidden="true">${statusIcons[metric.status]}</i>
          ${statusLabels[metric.status]}
        </span>
      </div>
      <div class="metric-main">
        <strong>${mainValue}</strong>
        <small>${mainLabel}</small>
      </div>
      <div class="metric-values">
        <span class="metric-current-reading">
          ${currentDescription}
          <small>${metric.detail || `Projeção: ${formatNumber(metric.projected, 1)}%`}</small>
        </span>
      </div>
      <div class="metric-progress" role="progressbar"
        aria-label="${metric.label} projetada" aria-valuemin="0" aria-valuemax="100"
        aria-valuenow="${progressValue}">
        <span style="width: ${progressValue}%"></span>
      </div>
      <div class="metric-capacity">
        <span>${capacityLabel}</span>
        <strong>${metricCapacity}</strong>
      </div>
      <div class="metric-foot">
        <span>Alerta <strong>${formatNumber(metric.alertLimit, 1)}%</strong></span>
        <span>·</span>
        <span>Crítico <strong>${formatNumber(metric.criticalLimit, 1)}%</strong></span>
      </div>`;
    return card;
  }

  function createComparisonRow(metric) {
    const row = document.createElement("div");
    row.className = "comparison-row";
    row.setAttribute(
      "aria-label",
      `${metric.label}: atual ${formatNumber(metric.current, 1)}%, `
      + `projetado ${formatNumber(metric.projected, 1)}%, `
      + `alerta ${formatNumber(metric.alertLimit, 1)}%, `
      + `crítico ${formatNumber(metric.criticalLimit, 1)}%`
    );

    const label = document.createElement("span");
    label.className = "comparison-label";
    label.textContent = metric.key === "IA" ? "Benchmark IA" : metric.label;

    const bars = document.createElement("div");
    bars.className = "bar-area";
    bars.style.setProperty("--alert-position", `${Math.max(0, Math.min(100, metric.alertLimit))}%`);
    bars.style.setProperty("--critical-position", `${Math.max(0, Math.min(100, metric.criticalLimit))}%`);
    bars.style.setProperty("--status-color", statusColors[metric.status]);

    const currentTrack = document.createElement("div");
    currentTrack.className = "bar-track";
    const currentFill = document.createElement("div");
    currentFill.className = "bar-fill bar-fill-current";
    currentFill.style.width = `${Math.max(0, Math.min(100, metric.current))}%`;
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

  function renderRisk(projection) {
    elements.riskIcon.textContent = statusIcons[projection.status];
    elements.riskIcon.style.color = statusColors[projection.status];
    elements.riskDiagnosis.textContent = projection.status === "critical"
      ? `${projection.worstMetric.label} atinge ou ultrapassa o limite crítico projetado.`
      : projection.status === "attention"
        ? `${projection.worstMetric.label} alcança a faixa de atenção; planeje a expansão antes de elevar a carga.`
        : "CPU, RAM, disco de IA e vazão permanecem dentro das faixas operacionais estimadas.";

    const workload = `${formatNumber(projection.projectedPeoplePerMinuteTotal)} pessoas/min no conjunto`;
    if (projection.additionalEquipmentRequired === null) {
      elements.riskCallout.textContent =
        `Não foi possível estimar equipamentos para ${workload}: a capacidade operacional calculada é zero.`;
      return;
    }

    const expansion = projection.expansionNeeds.length
      ? ` Recursos adicionais estimados: ${projection.expansionNeeds
        .map((item) => `${item.key} +${formatNumber(item.additional, 2)} ${item.unit}`)
        .join(" · ")}.`
      : "";
    elements.riskCallout.textContent = projection.additionalEquipmentRequired > 0
      ? `Gargalo: ${projection.bottleneck}. Para suportar ${workload}, estime `
        + `${formatNumber(projection.equipmentRequired)} equipamentos no total `
        + `(${formatNumber(projection.additionalEquipmentRequired)} adicionais).${expansion}`
      : `Gargalo estimado: ${projection.bottleneck}. Folga operacional do conjunto: `
        + `${formatNumber(projection.remainingOperationalPeoplePerMinute, 1)} pessoas/min.${expansion}`;
  }

  function renderProjection() {
    if (!aiProfile) {
      clearMetric("Selecione um servidor de processamento de IA configurado no Admin.", "is-error");
      return;
    }
    const config = aiProfile.configuracao || {};
    updateProfileSummary(config);
    const currentRate = Number(config.ia_pessoas_por_minuto_atual);
    const benchmarkRate = Number(config.ia_pessoas_por_minuto_capacidade);
    const safetyMargin = Number(config.margem_seguranca_pct);
    const addedRate = readInteger(elements.addedRate, 0, 1000000000);
    const equipmentCount = readInteger(elements.equipmentCount, 1, 10000);
    const retentionDays = readInteger(elements.retentionDays, 1, 3650);
    const requiredFields = [
      "cpu_cores_total",
      "ram_total_gb",
      "armazenamento_total_tb",
      "ia_cpu_cores_por_100_pessoas_min",
      "ia_ram_gb_por_100_pessoas_min",
      "ia_armazenamento_gb_dia_por_100_pessoas_min",
      "ia_retencao_dias"
    ];
    const missingFields = requiredFields.filter((field) =>
      config[field] === null || config[field] === undefined
    );
    if (!Number.isFinite(currentRate) || currentRate < 0
      || config.ia_pessoas_por_minuto_atual === null
      || config.ia_pessoas_por_minuto_atual === undefined
      || !Number.isFinite(benchmarkRate) || benchmarkRate <= 0
      || config.ia_pessoas_por_minuto_capacidade === null
      || config.ia_pessoas_por_minuto_capacidade === undefined
      || !Number.isFinite(safetyMargin) || safetyMargin < 0 || safetyMargin >= 100
      || config.margem_seguranca_pct === null
      || config.margem_seguranca_pct === undefined
      || !String(config.fonte_benchmark || "").trim()
      || missingFields.length) {
      clearMetric(
        "O Admin precisa configurar benchmark, CPU, RAM, armazenamento de IA, coeficientes de carga, retenção, margem e fonte.",
        "is-error",
        true,
        true
      );
      return;
    }
    if (addedRate === null || equipmentCount === null || retentionDays === null) {
      clearMetric(
        "Informe processamento adicional, equipamentos e retenção válidos.",
        "is-error",
        true,
        true
      );
      return;
    }
    if (!telemetry) {
      clearMetric("A telemetria de CPU, RAM e disco ainda não está disponível.", "is-error", true, true);
      return;
    }

    elements.currentRate.value = String(currentRate);
    elements.retentionDays.value = String(retentionDays);
    const projection = SimuladorCapacidade.calculateAiCapacity({
      config,
      currentPeoplePerMinute: currentRate,
      addedPeoplePerMinute: addedRate,
      capacityPeoplePerMinute: benchmarkRate,
      equipmentCount,
      safetyMarginPct: safetyMargin,
      retentionDays,
      currentMetrics: telemetry.valores,
      limits: telemetry.limites
    });
    if (projection.missing.length) {
      clearMetric("Não foi possível calcular: " + projection.missing.join(", ") + ".", "is-error");
      return;
    }

    lastProjection = projection;
    updateScenarioProjection(projection);
    elements.metricCards.replaceChildren(
      ...projection.metrics.map((metric) => createMetricCard(metric, projection))
    );
    elements.comparisonChart.replaceChildren(
      ...projection.metrics.map(createComparisonRow)
    );
    renderRisk(projection);
    notifyProjectionState();

    if (projection.additionalEquipmentRequired > 0) {
      setStatus(
        null,
        "is-error",
        projection.status
      );
      return;
    }
    if (projection.status === "attention") {
      setStatus(
        null,
        null,
        projection.status
      );
      return;
    }
    if (projection.status === "critical") {
      setStatus(
        null,
        "is-error",
        projection.status
      );
      return;
    }
    setStatus(
      null,
      null,
      projection.status
    );
  }

  async function loadProfile(serverId) {
    const requestId = ++requestNumber;
    aiProfile = null;
    telemetry = null;
    clearMetric("Carregando perfil e telemetria do servidor...");
    try {
      const company = sessionStorage.getItem("empresa");
      if (!company) throw new Error("A empresa não está disponível na sessão. Entre novamente no Optikus.");
      const payload = { empresa: company, id_servidor: serverId };
      const [profile, dashboard, limits] = await Promise.all([
        requisitarJson("/servidores/simulador/perfil", payload),
        requisitarJson("/servidores/dashboard", payload),
        requisitarJson("/servidores/limites", payload)
      ]);
      if (requestId !== requestNumber) return false;
      if (!profile || !profile.configuracao) {
        throw new Error("O perfil técnico do servidor de IA está em formato inválido.");
      }
      if (profile.responsabilidade !== "Processamento de IA") {
        throw new Error("O servidor selecionado não está cadastrado para processamento de IA.");
      }
      telemetry = carregarTelemetria(dashboard, limits, serverId);
      aiProfile = profile;
      elements.currentRate.value = String(profile.configuracao.ia_pessoas_por_minuto_atual ?? "");
      elements.retentionDays.value = String(profile.configuracao.ia_retencao_dias ?? "");
      renderProjection();
      return true;
    } catch (error) {
      if (requestId !== requestNumber) return false;
      console.error("Erro ao carregar perfil e telemetria de IA:", error);
      clearMetric(error.message, "is-error");
      return false;
    }
  }

  function clear() {
    requestNumber += 1;
    aiProfile = null;
    telemetry = null;
    lastProjection = null;
    clearMetric(null, null, false);
  }

  function getConfiguration() {
    return aiProfile ? aiProfile.configuracao : null;
  }

  function getTelemetry() {
    return telemetry;
  }

  function getLatestProjection() {
    if (!lastProjection) return null;
    return {
      projection: lastProjection,
      config: aiProfile ? aiProfile.configuracao : null,
      telemetry
    };
  }

  elements.addedRate.addEventListener("input", renderProjection);
  elements.addedRate.addEventListener("change", () => {
    const rate = readInteger(elements.addedRate, 0, 1000000000);
    if (rate !== null) elements.addedRate.value = String(rate);
    renderProjection();
  });
  elements.retentionDays.addEventListener("input", renderProjection);
  elements.retentionDays.addEventListener("change", () => {
    const days = readInteger(elements.retentionDays, 1, 3650);
    if (days !== null) elements.retentionDays.value = String(days);
    renderProjection();
  });

  window.SimuladorIA = {
    clear,
    getConfiguration,
    getLatestProjection,
    getTelemetry,
    loadProfile,
    renderProjection
  };
})();
