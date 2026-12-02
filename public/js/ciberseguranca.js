/* Dashboard de CIBERSEGURANÇA (gestor): indícios de ataque a partir de CPU, RAM, Disco e Rede.
   Dados reais do banco, pelas rotas POST /ciberseguranca/listar, /dashboard, /analise e /relatorio. */
(() => {
  const el = (id) => document.getElementById(id);
  const empresa = sessionStorage.getItem("empresa");

  const INTERVALO_MS = 10000;          // atualização das capturas
  const INTERVALO_ANALISE_MS = 60000;  // atualização da análise de segurança
  const MAX_PONTOS_RELATORIO = 120;    // pontos por série enviados ao PDF

  const COR = { normal: "#4aa8f0", alerta: "#fbbf24", critico: "#f87171", semdados: "#98a2b3" };
  const SEV = { critico: "Crítico", alerta: "Atenção" };

  // Séries analisadas. tipo/nome = tipo_componente e componente.nome no banco.
  // casas = casas decimais exibidas; salto = salto mínimo (só CPU/RAM/Disco: 10 p.p.).
  const SERIES = [
    { chave: "CPU",         rotulo: "CPU",               comp: "CPU",                tipo: "CPU",     nome: null,                un: "%",  casas: 1, pct: true },
    { chave: "RAM",         rotulo: "RAM",               comp: "RAM",                tipo: "Memoria", nome: null,                un: "%",  casas: 1, pct: true },
    { chave: "Disco",       rotulo: "Disco",             comp: "DISCO",              tipo: "Disco",   nome: null,                un: "%",  casas: 1, pct: true },
    { chave: "Latencia",    rotulo: "Latência",          comp: "REDE · Latência",    tipo: "REDE",    nome: "Latência",          un: "ms", casas: 1 },
    { chave: "Jitter",      rotulo: "Jitter",            comp: "REDE · Jitter",      tipo: "REDE",    nome: "Jitter",            un: "ms", casas: 1 },
    { chave: "Perda",       rotulo: "Perda de pacotes",  comp: "REDE · Perda",       tipo: "REDE",    nome: "Perda de Pacotes",  un: "%",  casas: 2 },
    { chave: "SegPerdidos", rotulo: "Segundos perdidos", comp: "REDE · Seg. perd.",  tipo: "REDE",    nome: "Segundos Perdidos", un: "s",  casas: 3 }
  ];

  // Cada série aponta para a hipótese de ataque mais comum.
  // "curto" precisa começar com as chaves de RECOMENDACOES em relatorio_ciber.py.
  const HIP = {
    CPU:         { curto: "Cryptojacking",       texto: "Possível cryptojacking ou processo malicioso" },
    RAM:         { curto: "Memória anômala",     texto: "Possível malware residente ou abuso de memória" },
    Disco:       { curto: "Gravação em massa",   texto: "Possível ransomware ou gravação em massa" },
    Latencia:    { curto: "Latência anômala",    texto: "Possível flood/DDoS ou saturação do link (latência elevada)" },
    Jitter:      { curto: "Jitter anômalo",      texto: "Possível congestionamento causado por flood/DDoS (jitter elevado)" },
    Perda:       { curto: "Perda de pacotes",    texto: "Possível DDoS saturando o link (perda de pacotes)" },
    SegPerdidos: { curto: "Interrupção de rede", texto: "Possível indisponibilidade induzida por ataque (segundos perdidos)" }
  };

  const estado = { servidor: null, janela: 60 };
  let servidores = [], dados = null, S = {}, SEG = null, snapshot = null, seqDashboard = 0;
  let gRede, gUso, gAmeacas, gRadar, gVuln, gZonas;

  Chart.defaults.font.family = "'Inter', sans-serif";
  Chart.defaults.color = "#475569";
  const grade = "#e2e8f0";

  // ---------- utilitários ----------
  const r1 = (x) => Math.round(x * 10) / 10;
  const media = (v) => v.reduce((a, b) => a + b, 0) / v.length;
  const desvio = (v) => { const m = media(v); return Math.sqrt(media(v.map((x) => (x - m) ** 2))); };
  const fmtN = (n, casas = 1) => n.toLocaleString("pt-BR", { maximumFractionDigits: casas });
  const hora = (d) => d.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" });
  const norm = (s) => String(s || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").trim().toLowerCase();
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const sufixo = (un) => (un === "%" ? "%" : " " + un);
  const fmtV = (v, s) => fmtN(v, s.def.casas) + sufixo(s.un);

  // O banco devolve "AAAA-MM-DD HH:MM:SS" (relógio do servidor): lemos sem converter fuso
  function parseData(str) {
    const m = /^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2}):(\d{2})/.exec(str);
    return m ? new Date(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +m[6]) : new Date(str);
  }

  function stats(pts) {
    const v = pts.map((p) => p.v), ord = [...v].sort((a, b) => a - b);
    return {
      atual: v[v.length - 1], media: media(v), min: ord[0], max: ord[ord.length - 1],
      p95: ord[Math.min(v.length - 1, Math.floor(0.95 * v.length))]
    };
  }

  function reduzir(pts, max) {
    if (pts.length <= max) return pts;
    const tam = Math.ceil(pts.length / max), out = [];
    for (let i = 0; i < pts.length; i += tam) out.push(pts.slice(i, i + tam).reduce((a, b) => (b.v > a.v ? b : a)));
    return out;
  }

  // ---------- aviso ----------
  function aviso(msg, tipo) {
    const box = el("avisoErro");
    if (!msg) { box.hidden = true; return; }
    el("avisoMensagem").textContent = msg;
    box.className = "cs-aviso" + (tipo === "info" ? " info" : "");
    box.hidden = false;
  }

  // ---------- rotas ----------
  async function post(url, corpo) {
    const r = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(corpo) });
    if (!r.ok) throw new Error((await r.text()) || "Erro " + r.status);
    return r;
  }

  // ---------- gráficos ----------
  function criarGraficos() {
    const base = { responsive: true, maintainAspectRatio: false, animation: { duration: 300 } };
    const tempo = {
      ...base, interaction: { intersect: false, mode: "nearest", axis: "x" },
      plugins: {
        legend: { position: "bottom", labels: { boxWidth: 12, boxHeight: 2, font: { size: 11 } } },
        tooltip: { callbacks: { title: (it) => hora(new Date(it[0].parsed.x)) } }
      },
      scales: {
        x: { type: "linear", grid: { display: false }, ticks: { maxTicksLimit: 8, maxRotation: 0, callback: (v) => hora(new Date(v)) } },
        y: { min: 0, grid: { color: grade }, border: { display: false } }
      }
    };
    const linha = {
      ...base, interaction: { intersect: false, mode: "index" },
      plugins: { legend: { position: "bottom", labels: { boxWidth: 12, boxHeight: 2, font: { size: 11 } } } },
      scales: { x: { grid: { color: grade } }, y: { beginAtZero: true, grid: { color: grade }, border: { display: false } } }
    };
    const clonar = (o) => ({ ...o, scales: { x: { ...o.scales.x }, y: { ...o.scales.y } } });

    const opRede = clonar(tempo);
    opRede.scales.y.title = { display: true, text: "ms" };
    opRede.scales.y1 = { position: "right", min: 0, grid: { drawOnChartArea: false }, border: { display: false }, title: { display: true, text: "% perda" } };
    gRede = new Chart(el("graficoRede"), { type: "line", data: { datasets: [] }, options: opRede });
    gUso = new Chart(el("graficoUso"), { type: "line", data: { datasets: [] }, options: clonar(tempo) });

    gRadar = new Chart(el("graficoRadar"), {
      type: "radar", data: { labels: [], datasets: [] },
      options: {
        ...base, plugins: { legend: { position: "top", labels: { boxWidth: 14, boxHeight: 3 } } },
        scales: { r: { min: 0, max: 100, grid: { color: grade }, angleLines: { color: grade }, ticks: { stepSize: 20, backdropColor: "transparent" }, pointLabels: { color: "#102b50", font: { size: 11, weight: "600" } } } }
      }
    });
    gVuln = new Chart(el("graficoVuln"), { type: "line", data: { labels: [], datasets: [] }, options: linha });
    gZonas = new Chart(el("graficoZonas"), {
      type: "bar", data: { labels: [], datasets: [{ data: [], backgroundColor: [], borderRadius: 6, maxBarThickness: 22 }] },
      options: {
        ...base, indexAxis: "y", plugins: { legend: { display: false } },
        scales: { x: { min: 0, max: 100, grid: { color: grade } }, y: { grid: { display: false }, ticks: { color: "#102b50", font: { size: 11, weight: "600" } } } }
      }
    });
    gAmeacas = new Chart(el("graficoAmeacas"), {
      type: "bar", data: { labels: [], datasets: [{ data: [], backgroundColor: [], borderRadius: 6, maxBarThickness: 24 }] },
      options: {
        ...base, indexAxis: "y", plugins: { legend: { display: false } },
        scales: {
          x: { min: 0, ticks: { precision: 0 }, grid: { color: grade } },
          y: { grid: { display: false }, ticks: { color: "#102b50", font: { size: 11, weight: "700" } } }
        }
      }
    });
  }

  // ---------- dados do servidor -> séries ----------
  function extrairSeries(d) {
    const out = {};
    SERIES.forEach((def) => {
      const c = d.componentes.find((x) => x.tipo === def.tipo && (!def.nome || norm(x.nome) === norm(def.nome)));
      out[def.chave] = c ? {
        def, un: c.unidade || def.un, alerta: c.limite_alerta, critico: c.limite_critico,
        pts: c.capturas.map((p) => ({ t: parseData(p.t), ts: p.t, v: p.v }))
      } : null;
    });
    return out;
  }

  const comDados = () => SERIES.map((d) => S[d.chave]).filter((s) => s && s.pts.length);

  function classificar(s, v) {
    if (s.critico !== null && v >= s.critico) return "critico";
    if (s.alerta !== null && v >= s.alerta) return "alerta";
    return "normal";
  }

  // Agrupa capturas consecutivas fora do normal em uma ocorrência
  function ocorrencias(s) {
    const out = []; let o = null;
    s.pts.forEach((p) => {
      const nv = classificar(s, p.v);
      if (nv !== "normal") {
        if (!o) o = { inicio: p.t, pico: p.v, nivel: nv, ativo: false };
        o.pico = Math.max(o.pico, p.v);
        if (nv === "critico") o.nivel = "critico";
      } else if (o) { out.push(o); o = null; }
    });
    if (o) { o.ativo = true; out.push(o); }
    return out;
  }

  function detectar() {
    const ev = [];
    comDados().forEach((s) => {
      const { chave, comp, pct } = s.def;

      // 1) acima dos limites cadastrados para o componente (parametro_limite)
      ocorrencias(s).forEach((o) => ev.push({
        t: o.inicio, sev: o.nivel, chave, comp, valor: fmtV(o.pico, s),
        ref: "limite " + fmtV(o.nivel === "critico" ? s.critico : s.alerta, s), ativo: o.ativo
      }));

      // 2) variações bruscas entre capturas (> 2 desvios das diferenças e salto relevante)
      if (s.pts.length < 4) return;
      const d = s.pts.slice(1).map((p, i) => p.v - s.pts[i].v), sd = desvio(d);
      const ref = s.alerta !== null ? s.alerta : s.critico;
      const minimo = pct ? 10 : (ref !== null ? 0.15 * ref : 0);
      d.forEach((x, i) => {
        if (sd > 0 && x > 2 * sd && x >= minimo) ev.push({
          t: s.pts[i + 1].t, sev: "alerta", chave, comp,
          valor: "+" + fmtN(x, s.def.casas) + (pct ? " p.p." : sufixo(s.un)), ref: "salto entre capturas", ativo: false
        });
      });
    });
    return ev.sort((a, b) => b.t - a.t || (b.sev === "critico") - (a.sev === "critico"));
  }

  function indiceRisco(ev) {
    const crit = ev.filter((e) => e.sev === "critico").length;
    const ale = ev.filter((e) => e.sev === "alerta").length;
    const ativos = ev.filter((e) => e.ativo).length;
    const indice = Math.min(100, crit * 20 + ale * 6 + ativos * 10);
    const nivel = indice < 20 ? ["Baixo", "normal"] : indice < 45 ? ["Moderado", "alerta"] : indice < 70 ? ["Alto", "critico"] : ["Crítico", "critico"];
    return { indice, nivel: nivel[0], classe: nivel[1], crit, ale };
  }

  const corZona = (v) => v >= 65 ? COR.critico : v >= 45 ? COR.alerta : "#4ade80";

  // ---------- análise de segurança ----------
  function renderSeguranca() {
    const nota = el("notaSeguranca");
    const D = SEG;
    const vazio = !D || !D.dominios.length || !D.zonas.length || !D.vulnMeses.meses.length;
    nota.hidden = !vazio;
    if (vazio) {
      nota.textContent = SEG === null
        ? "Análise de segurança indisponível: não foi possível consultar a rota /ciberseguranca/analise."
        : "Nenhum dado de análise cadastrado para esta empresa (execute src/database/script-ciberseguranca.sql).";
      gRadar.data.labels = []; gRadar.data.datasets = []; gRadar.update();
      gVuln.data.labels = []; gVuln.data.datasets = []; gVuln.update();
      gZonas.data.labels = []; gZonas.data.datasets = [{ data: [], backgroundColor: [] }]; gZonas.update();
      return;
    }
    const v = D.vulnMeses;
    gRadar.data.labels = D.dominios.map((d) => d[0]);
    gRadar.data.datasets = [
      { label: "Atual", data: D.dominios.map((d) => d[1]), borderColor: "#173e69", backgroundColor: "rgba(23,62,105,0.18)", borderWidth: 2, pointBackgroundColor: "#173e69" },
      { label: "Meta (" + D.meta + ")", data: D.dominios.map(() => D.meta), borderColor: "#4aa8f0", borderDash: [5, 5], pointRadius: 0, fill: false }
    ];
    gRadar.update();

    gVuln.data.labels = v.meses;
    gVuln.data.datasets = [
      { label: "Críticas", data: v.criticas, borderColor: COR.critico, tension: 0.3, borderWidth: 2 },
      { label: "Altas", data: v.altas, borderColor: COR.alerta, tension: 0.3, borderWidth: 2 },
      { label: "Médias", data: v.medias, borderColor: "#4aa8f0", tension: 0.3, borderWidth: 2 }
    ];
    gVuln.update();

    gZonas.data.labels = D.zonas.map((z) => z[0]);
    gZonas.data.datasets = [{ data: D.zonas.map((z) => z[1]), backgroundColor: D.zonas.map((z) => corZona(z[1])), borderRadius: 6, maxBarThickness: 22 }];
    gZonas.update();
  }

  // Resumo enviado ao relatório (mesmos dados dos três gráficos acima)
  function resumoSeguranca() {
    const D = SEG;
    if (!D || !D.dominios.length || !D.zonas.length || !D.vulnMeses.meses.length) return null;
    return {
      meta: D.meta,
      dominios: D.dominios,
      media_conformidade: Math.round(media(D.dominios.map((d) => d[1]))),
      dominios_abaixo_meta: D.dominios.filter((d) => d[1] < D.meta).map((d) => d[0]),
      vulnerabilidades: D.vulnMeses,
      zonas: D.zonas,
      zonas_risco_alto: D.zonas.filter((z) => z[1] >= 65).map((z) => z[0])
    };
  }

  // ---------- render principal ----------
  const linhaLimite = (rotulo, y, cor, x0, x1, eixo) => ({
    label: rotulo, data: [{ x: x0, y }, { x: x1, y }], borderColor: cor, borderDash: [6, 4], borderWidth: 1.2,
    pointRadius: 0, fill: false, ...(eixo ? { yAxisID: eixo } : {})
  });
  const serieLinha = (s, cor, extra) => ({
    label: s.def.rotulo + " (" + s.un + ")", data: s.pts.map((p) => ({ x: p.t.getTime(), y: p.v })),
    borderColor: cor, borderWidth: 2, pointRadius: 0, tension: 0.25, fill: false, ...extra
  });

  function render() {
    const srv = servidores.find((x) => x.id === estado.servidor) || dados.servidor;
    const ds = comDados(), temDados = ds.length > 0;
    const fim = parseData(dados.consultado_em).getTime(), ini = fim - estado.janela * 60000;

    const ev = temDados ? detectar() : [], risco = indiceRisco(ev);
    const cont = {};
    ev.forEach((e) => { cont[e.chave] = (cont[e.chave] || 0) + (e.sev === "critico" ? 3 : 1) + (e.ativo ? 2 : 0); });
    const topo = Object.keys(cont).sort((a, b) => cont[b] - cont[a])[0];
    const principal = !temDados ? "Sem capturas no período" : topo ? HIP[topo].texto : "Nenhum indício relevante";

    el("srvTitulo").textContent = srv.hostname + " · " + srv.responsabilidade + " · " + srv.ip + " · últimos " + estado.janela + " min · " + principal;
    el("badgeAtualizacao").textContent = "Atualizado às " + hora(new Date(fim));
    renderAbas();

    if (!temDados) aviso(dados.servidor.comunicando
      ? "Nenhuma captura neste período. Aumente o período ou aguarde a próxima coleta."
      : "Este servidor está sem comunicação (nenhuma captura na última hora).", "info");
    else aviso(null);

    // KPIs
    const cel = temDados
      ? [["Índice de risco", risco.indice + " / 100"], ["Nível de ameaça", risco.nivel], ["Eventos críticos", risco.crit], ["Eventos de atenção", risco.ale]]
      : [["Índice de risco", "—"], ["Nível de ameaça", "Sem dados"], ["Eventos críticos", "—"], ["Eventos de atenção", "—"]];
    el("stats").innerHTML = cel.map(([k, v]) => `<div><span>${k}</span><b>${v}</b></div>`).join("");

    // Gráfico de rede: latência e jitter (ms) + perda de pacotes (%, eixo direito)
    const lat = S.Latencia, jit = S.Jitter, perda = S.Perda;
    const dsRede = [];
    if (lat && lat.pts.length) dsRede.push(serieLinha(lat, "#4aa8f0", { backgroundColor: "rgba(74,168,240,0.14)", fill: true }));
    if (jit && jit.pts.length) dsRede.push(serieLinha(jit, "#a78bfa"));
    if (perda && perda.pts.length) dsRede.push(serieLinha(perda, "#d97706", { yAxisID: "y1" }));
    if (lat && lat.alerta !== null) dsRede.push(linhaLimite("Limite de alerta (latência)", lat.alerta, COR.alerta, ini, fim));
    if (lat && lat.critico !== null) dsRede.push(linhaLimite("Limite crítico (latência)", lat.critico, COR.critico, ini, fim));
    if (perda && perda.critico !== null) dsRede.push(linhaLimite("Limite crítico (perda)", perda.critico, COR.critico, ini, fim, "y1"));
    gRede.options.scales.x.min = ini; gRede.options.scales.x.max = fim;
    gRede.options.scales.y1.display = !!(perda && perda.pts.length);
    gRede.data.datasets = dsRede;
    gRede.update();

    // Gráfico de uso: CPU, RAM e Disco com o limite de alerta de cada um
    const cores = { CPU: "#173e69", RAM: "#4aa8f0", Disco: "#d97706" };
    const dsUso = [];
    ["CPU", "RAM", "Disco"].forEach((k) => { if (S[k] && S[k].pts.length) dsUso.push(serieLinha(S[k], cores[k])); });
    ["CPU", "RAM", "Disco"].forEach((k) => {
      if (S[k] && S[k].pts.length && S[k].alerta !== null) {
        dsUso.push({ ...linhaLimite("Limite " + S[k].def.rotulo, S[k].alerta, cores[k], ini, fim), borderWidth: 1, borderDash: [3, 4] });
      }
    });
    gUso.options.scales.x.min = ini; gUso.options.scales.x.max = fim;
    gUso.options.scales.y.max = 100;
    gUso.data.datasets = dsUso;
    gUso.update();

    // Indícios por tipo de ameaça
    const porTipo = SERIES.map((d) => ({
      k: d.chave, qtd: ev.filter((e) => e.chave === d.chave).length, crit: ev.some((e) => e.chave === d.chave && e.sev === "critico")
    }));
    gAmeacas.data.labels = porTipo.map((x) => HIP[x.k].curto);
    gAmeacas.data.datasets[0].data = porTipo.map((x) => x.qtd);
    gAmeacas.data.datasets[0].backgroundColor = porTipo.map((x) => x.crit ? COR.critico : x.qtd ? COR.alerta : "#cbd5e1");
    gAmeacas.update();

    // Tabela
    const top = ev.slice(0, 5);
    el("corpoEventos").innerHTML = top.length
      ? top.map((x) => `<tr><td>${hora(x.t)}</td><td><span class="ov-pill ${x.sev}">${SEV[x.sev]}</span></td><td>${esc(x.comp)}</td><td>${esc(x.valor)}</td><td>${esc(HIP[x.chave].texto)}</td><td>${x.ativo ? "Ativo" : "Encerrado"}</td></tr>`).join("")
      : `<tr><td colspan="6">${temDados ? "Nenhum indício de ataque no período." : "Sem capturas no período."}</td></tr>`;

    montarSnapshot(srv, ds, ev, risco, principal, porTipo, temDados);
  }

  // Snapshot enviado ao Python (o que está na tela agora)
  function montarSnapshot(srv, ds, ev, risco, principal, porTipo, temDados) {
    const btn = el("btnRelatorio");
    const msg = el("msgRelatorio");
    if (!temDados) {
      snapshot = null;
      btn.disabled = true;
      msg.textContent = "Sem capturas no perÃ­odo selecionado; o relatÃ³rio serÃ¡ habilitado quando houver dados.";
      return;
    }

    const limites = {}, series = {};
    ds.forEach((s) => {
      limites[s.def.chave] = { alerta: s.alerta, critico: s.critico };
      const p = reduzir(s.pts, MAX_PONTOS_RELATORIO);
      series[s.def.chave] = { t: p.map((x) => x.ts), y: p.map((x) => x.v) };
    });

    snapshot = {
      servidor: { id: srv.id, hostname: srv.hostname, ip: srv.ip, responsabilidade: srv.responsabilidade },
      janela_min: estado.janela,
      indice: risco.indice, nivel: risco.nivel, criticos: risco.crit, atencao: risco.ale,
      hipotese_principal: principal,
      limites,
      componentes: ds.map((s) => {
        const e = stats(s.pts);
        return { nome: s.def.rotulo, atual: e.atual, media: e.media, min: e.min, max: e.max, p95: e.p95, unidade: sufixo(s.un), casas: s.def.casas };
      }),
      eventos: ev.slice(0, 15).map((x) => ({
        hora: hora(x.t), severidade: SEV[x.sev], componente: x.comp, valor: x.valor,
        referencia: x.ref, ameaca: HIP[x.chave].texto, situacao: x.ativo ? "Ativo" : "Encerrado"
      })),
      por_tipo: porTipo.map((x) => ({ tipo: HIP[x.k].curto, qtd: x.qtd })),
      seguranca: resumoSeguranca(),
      series
    };
    btn.disabled = false;
    msg.textContent = "";
  }

  function renderAbas() {
    el("abasServidor").innerHTML = servidores.map((x) =>
      `<button type="button" class="ov-componente-btn${x.id === estado.servidor ? " ativo" : ""}" data-id="${x.id}"><i class="ov-dot ${x.comunicando ? "normal" : "semdados"}"></i>${esc(x.hostname)}</button>`).join("");
  }

  // ---------- carregamento ----------
  async function carregar() {
    if (!estado.servidor) return;
    const seq = ++seqDashboard;
    try {
      const r = await post("/ciberseguranca/dashboard", { empresa, id_servidor: estado.servidor, intervalo_minutos: estado.janela });
      const d = await r.json();
      if (seq !== seqDashboard) return; // resposta antiga: o usuário já trocou de servidor/período
      dados = d; S = extrairSeries(d);
      const s = servidores.find((x) => x.id === d.servidor.id);
      if (s) s.comunicando = d.servidor.comunicando;
      render();
    } catch (err) {
      if (seq !== seqDashboard) return;
      console.error("Erro ao carregar cibersegurança:", err);
      aviso("Falha ao carregar os dados: " + err.message);
    }
  }

  async function carregarAnalise() {
    try { SEG = await (await post("/ciberseguranca/analise", { empresa })).json(); }
    catch (err) { console.error("Erro ao carregar a análise de segurança:", err); SEG = null; }
    renderSeguranca();
    if (snapshot) snapshot.seguranca = resumoSeguranca();
  }

  async function iniciarServidores() {
    try {
      servidores = await (await post("/ciberseguranca/listar", { empresa })).json();
    } catch (err) {
      aviso("Falha ao listar os servidores: " + err.message);
      return false;
    }
    if (!servidores.length) { el("srvTitulo").textContent = "Nenhum servidor cadastrado."; aviso("Nenhum servidor cadastrado para esta empresa.", "info"); return false; }
    if (!servidores.some((s) => s.id === estado.servidor)) estado.servidor = servidores[0].id;
    renderAbas();
    return true;
  }

  async function gerarRelatorio() {
    const btn = el("btnRelatorio"), msg = el("msgRelatorio");
    if (!snapshot) return;
    btn.disabled = true; msg.textContent = "Gerando relatório...";
    try {
      const r = await post("/ciberseguranca/relatorio", snapshot);
      const url = URL.createObjectURL(await r.blob());
      const a = document.createElement("a");
      a.href = url;
      a.download = "relatorio-ciberseguranca-" + snapshot.servidor.hostname + ".pdf";
      a.style.display = "none";
      document.body.appendChild(a);
      a.click();
      setTimeout(() => { URL.revokeObjectURL(url); a.remove(); }, 1000);
      msg.textContent = "Relatório gerado.";
    } catch (e) {
      msg.textContent = "Falha: " + e.message;
    }
    btn.disabled = !snapshot;
  }

  async function iniciar() {
    if (!empresa) { window.location = "login.html"; return; }
    criarGraficos();

    el("abasServidor").addEventListener("click", (e) => {
      const b = e.target.closest("[data-id]");
      if (!b) return;
      estado.servidor = Number(b.dataset.id); renderAbas(); carregar();
    });
    el("periodo").addEventListener("change", (e) => { estado.janela = Number(e.target.value); carregar(); });
    el("btnRelatorio").addEventListener("click", gerarRelatorio);
    el("avisoRecarregar").addEventListener("click", async () => { if (await iniciarServidores()) { carregar(); carregarAnalise(); } });

    carregarAnalise();
    if (await iniciarServidores()) await carregar();
    setInterval(carregar, INTERVALO_MS);
    setInterval(carregarAnalise, INTERVALO_ANALISE_MS);
  }

  iniciar();
})();
