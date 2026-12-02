document.addEventListener("DOMContentLoaded", function () {
  const empresa = sessionStorage.getItem("empresa");
  const tabela = document.getElementById("tabela-servidores-body");
  const busca = document.getElementById("search-input");
  const mensagemLista = document.getElementById("mensagem-lista-servidores");
  const modalCadastro = document.getElementById("modal-servidor");
  const formCadastro = document.getElementById("form-servidor");
  const modalPerfilModelo = document.getElementById("modal-perfil-modelo");
  const selectPerfilModelo = document.getElementById("select-perfil-modelo");
  const resumoEspecificacaoModelo = document.getElementById("resumo-especificacao-modelo");
  const descricaoPerfilModelo = document.getElementById("descricao-perfil-modelo");
  const mensagemPerfilModelo = document.getElementById("mensagem-perfil-modelo");
  const formPerfilModelo = document.getElementById("form-perfil-modelo");
  const botaoSalvarPerfilModelo = document.getElementById("btn-salvar-perfil-modelo");
  const camposPerfilModelo = Array.from(document.querySelectorAll("[data-model-profile-field]"));
  const gruposPerfilModelo = Array.from(document.querySelectorAll("[data-profile-responsibility]"));
  const botaoAbrirPerfilModelo = document.getElementById("btn-abrir-perfil-modelo");
  const numeroSerie = document.getElementById("numero-serie");
  const botaoValidarSerie = document.getElementById("btn-validar-serie");
  const camposServidor = document.getElementById("campos-servidor");
  const macAddress = document.getElementById("mac-address");
  const mensagemValidacao = document.getElementById("mensagem-validacao-serie");
  const mensagemCadastro = document.getElementById("mensagem-cadastro-servidor");
  const editorModeloServidor = document.getElementById("editor-modelo-servidor");
  const selectModeloServidorExistente = document.getElementById("modelo-servidor-existente");
  const mensagemModeloServidor = document.getElementById("mensagem-modelo-servidor");
  const botaoSalvarModeloServidor = document.getElementById("btn-salvar-modelo-servidor");
  const localidades = document.getElementById("id-local");
  const responsabilidade = document.getElementById("responsabilidade");
  const grupoModeloServidor = document.getElementById("grupo-modelo-servidor");
  const modeloServidor = document.getElementById("id-modelo-servidor");
  const modalFiltro = document.getElementById("modal-filtro-servidor");
  const modalDetalhes = document.getElementById("modal-detalhes-servidor");
  const modalLimites = document.getElementById("modal-limites-servidor");
  const formLimites = document.getElementById("form-limites-servidor");
  const camposLimites = document.getElementById("campos-limites-servidor");
  const contextoLimites = document.getElementById("contexto-limites-servidor");
  const mensagemLimites = document.getElementById("mensagem-limites-servidor");
  const botaoSalvarLimites = document.getElementById("btn-salvar-limites-servidor");
  const modalConfirmacaoExclusao = document.getElementById("modal-confirmar-exclusao-servidor");
  const textoConfirmacaoExclusao = document.getElementById("texto-confirmar-exclusao-servidor");
  const mensagemExclusao = document.getElementById("mensagem-exclusao-servidor");
  const botaoConfirmarExclusao = document.getElementById("btn-confirmar-exclusao-servidor");
  const botaoCancelarExclusao = document.getElementById("btn-cancelar-exclusao-servidor");
  const botaoFecharConfirmacaoExclusao = document.getElementById("btn-fechar-confirmacao-exclusao-servidor");
  let servidoresCache = [];
  let requisicaoPerfilModelo = 0;
  let numeroSerieValidado = "";
  let filtrosAtivos = {};
  let servidorParaExcluir = null;
  let servidorConfigurandoLimites = null;
  let servidorEditandoModelo = null;
  let exclusaoEmAndamento = false;
  const metricasConfiguraveis = [
    { tipo: "CPU", nome: "CPU" },
    { tipo: "Memoria", nome: "Memória (RAM)" },
    { tipo: "Disco", nome: "Disco" }
  ];

  function requisicao(url, dados) {
    return fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(dados)
    }).then(async function (resposta) {
      if (!resposta.ok) {
        const erro = await resposta.text();
        throw new Error(erro || "Não foi possível concluir a operação.");
      }
      return resposta.status === 204 ? null : resposta.json();
    });
  }

  function formatarPercentual(valor) {
    return Number(valor).toLocaleString("pt-BR", {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2
    });
  }

  function atualizarPreviaLimite(cartao, entradaAlerta, entradaCritico) {
    const previa = cartao.querySelector(".limit-preview");
    const alerta = Number(entradaAlerta.value);
    const critico = Number(entradaCritico.value);
    if (!entradaAlerta.value || !entradaCritico.value
      || !Number.isFinite(alerta) || !Number.isFinite(critico)
      || alerta <= 0 || alerta >= critico || critico > 100) {
      previa.textContent = "Informe um alerta menor que o limite crítico.";
      return;
    }

    previa.textContent = "Normal: 0–" + formatarPercentual(alerta - 0.01)
      + "% · Alerta: " + formatarPercentual(alerta)
      + "–" + formatarPercentual(critico - 0.01)
      + "% · Crítico: " + formatarPercentual(critico) + "–100%";
  }

  function renderizarCamposLimites(metricas) {
    const porTipo = {};
    metricas.forEach(function (metrica) {
      porTipo[metrica.tipo] = metrica;
    });
    camposLimites.replaceChildren();

    metricasConfiguraveis.forEach(function (metrica) {
      const atual = porTipo[metrica.tipo] || {};
      const cartao = document.createElement("fieldset");
      cartao.className = "limit-metric-card";
      const legenda = document.createElement("legend");
      legenda.textContent = metrica.nome;

      const campos = document.createElement("div");
      campos.className = "limit-threshold-fields";
      const grupoAlerta = document.createElement("div");
      grupoAlerta.className = "form-group";
      const rotuloAlerta = document.createElement("label");
      rotuloAlerta.textContent = "Início do alerta (%)";
      rotuloAlerta.htmlFor = "limite-alerta-" + metrica.tipo;
      const entradaAlerta = document.createElement("input");
      entradaAlerta.className = "form-control";
      entradaAlerta.id = rotuloAlerta.htmlFor;
      entradaAlerta.name = "inicio_alerta_" + metrica.tipo;
      entradaAlerta.type = "number";
      entradaAlerta.min = "0.01";
      entradaAlerta.max = "99.99";
      entradaAlerta.step = "0.01";
      entradaAlerta.required = true;
      entradaAlerta.value = atual.inicio_alerta === null || atual.inicio_alerta === undefined
        ? ""
        : atual.inicio_alerta;
      grupoAlerta.append(rotuloAlerta, entradaAlerta);

      const grupoCritico = document.createElement("div");
      grupoCritico.className = "form-group";
      const rotuloCritico = document.createElement("label");
      rotuloCritico.textContent = "Início do crítico (%)";
      rotuloCritico.htmlFor = "limite-critico-" + metrica.tipo;
      const entradaCritico = document.createElement("input");
      entradaCritico.className = "form-control";
      entradaCritico.id = rotuloCritico.htmlFor;
      entradaCritico.name = "inicio_critico_" + metrica.tipo;
      entradaCritico.type = "number";
      entradaCritico.min = "0.02";
      entradaCritico.max = "100";
      entradaCritico.step = "0.01";
      entradaCritico.required = true;
      entradaCritico.value = atual.inicio_critico === null || atual.inicio_critico === undefined
        ? ""
        : atual.inicio_critico;
      grupoCritico.append(rotuloCritico, entradaCritico);
      campos.append(grupoAlerta, grupoCritico);

      const previa = document.createElement("p");
      previa.className = "limit-preview";
      cartao.append(legenda, campos, previa);
      camposLimites.appendChild(cartao);

      entradaAlerta.addEventListener("input", function () {
        atualizarPreviaLimite(cartao, entradaAlerta, entradaCritico);
      });
      entradaCritico.addEventListener("input", function () {
        atualizarPreviaLimite(cartao, entradaAlerta, entradaCritico);
      });
      atualizarPreviaLimite(cartao, entradaAlerta, entradaCritico);
    });
  }

  function abrirConfiguracaoLimites(servidor) {
    servidorConfigurandoLimites = servidor;
    contextoLimites.textContent = servidor.hostname + " · " + servidor.responsabilidade;
    mensagemLimites.hidden = true;
    mensagemLimites.textContent = "";
    mensagemLimites.classList.remove("feedback-success");
    botaoSalvarLimites.disabled = true;
    mensagemLimites.textContent = "Carregando os limites deste servidor...";
    mensagemLimites.hidden = false;
    renderizarCamposLimites([]);
    mostrarModal(modalLimites, document.getElementById("btn-fechar-limites-servidor"));

    requisicao("/servidores/limites", {
      empresa: empresa,
      id_servidor: servidor.id
    }).then(function (dados) {
      mensagemLimites.hidden = true;
      mensagemLimites.textContent = "";
      renderizarCamposLimites(dados.metricas);
      const tiposDisponiveis = dados.metricas.map(function (metrica) {
        return metrica.tipo;
      });
      const temMetricas = metricasConfiguraveis.every(function (metrica) {
        return tiposDisponiveis.includes(metrica.tipo);
      });
      botaoSalvarLimites.disabled = !temMetricas;
      if (!temMetricas) {
        mensagemLimites.textContent =
          "Este servidor ainda não tem CPU, memória e disco configurados para monitoramento.";
        mensagemLimites.hidden = false;
      }
    }).catch(function (erro) {
      mensagemLimites.textContent = erro.message;
      mensagemLimites.hidden = false;
    });
  }

  function salvarConfiguracaoLimites(event) {
    event.preventDefault();
    if (!servidorConfigurandoLimites || !formLimites.reportValidity()) return;

    const limites = metricasConfiguraveis.map(function (metrica) {
      return {
        tipo: metrica.tipo,
        inicio_alerta: Number(formLimites.elements["inicio_alerta_" + metrica.tipo].value),
        inicio_critico: Number(formLimites.elements["inicio_critico_" + metrica.tipo].value)
      };
    });

    botaoSalvarLimites.disabled = true;
    mensagemLimites.hidden = true;
    mensagemLimites.classList.remove("feedback-success");
    requisicao("/servidores/limites/salvar", {
      empresa: empresa,
      id_servidor: servidorConfigurandoLimites.id,
      limites: limites
    }).then(function (resultado) {
      mensagemLimites.textContent = resultado.mensagem;
      mensagemLimites.classList.add("feedback-success");
      mensagemLimites.hidden = false;
    }).catch(function (erro) {
      mensagemLimites.textContent = erro.message;
      mensagemLimites.hidden = false;
    }).finally(function () {
      botaoSalvarLimites.disabled = false;
    });
  }

  function exibirErroLista(erro) {
    mensagemLista.textContent = erro.message;
    mensagemLista.hidden = false;
  }

  function carregarServidores() {
    mensagemLista.hidden = true;
    return requisicao("/servidores/listar", { empresa: empresa })
      .then(function (servidores) {
        servidoresCache = servidores;
        renderizarServidores();
      })
      .catch(function (erro) {
        tabela.innerHTML = "";
        adicionarMensagemTabela(erro.message);
        exibirErroLista(erro);
        throw erro;
      });
  }

  function limparConfirmacaoExclusao() {
    servidorParaExcluir = null;
    exclusaoEmAndamento = false;
    mensagemExclusao.hidden = true;
    mensagemExclusao.textContent = "";
    botaoConfirmarExclusao.disabled = false;
    botaoCancelarExclusao.disabled = false;
    botaoFecharConfirmacaoExclusao.disabled = false;
  }

  function abrirConfirmacaoExclusao(servidor) {
    servidorParaExcluir = servidor;
    textoConfirmacaoExclusao.textContent = "Tem certeza de que deseja excluir o servidor " + servidor.hostname + "?";
    mensagemExclusao.hidden = true;
    mensagemExclusao.textContent = "";
    botaoConfirmarExclusao.disabled = false;
    mostrarModal(modalConfirmacaoExclusao, document.getElementById("btn-cancelar-exclusao-servidor"));
  }

  function fecharConfirmacaoExclusao() {
    if (exclusaoEmAndamento) return;
    const botaoDeletar = modalDetalhes.querySelector(".btn-tertiary");
    limparConfirmacaoExclusao();
    fecharModal(modalConfirmacaoExclusao, botaoDeletar);
  }

  function deletarServidor() {
    if (!servidorParaExcluir || exclusaoEmAndamento) return;

    exclusaoEmAndamento = true;
    botaoConfirmarExclusao.disabled = true;
    botaoCancelarExclusao.disabled = true;
    botaoFecharConfirmacaoExclusao.disabled = true;
    mensagemExclusao.hidden = true;
    requisicao("/servidores/deletar", { id: servidorParaExcluir.id, empresa: empresa })
      .then(function () {
        limparConfirmacaoExclusao();
        fecharModal(modalConfirmacaoExclusao);
        fecharDetalhes();
        busca.focus();
        return carregarServidores().catch(function (erro) {
          console.error("Erro ao atualizar a lista após excluir servidor:", erro);
        });
      })
      .catch(function (erro) {
        exclusaoEmAndamento = false;
        mensagemExclusao.textContent = erro.message;
        mensagemExclusao.hidden = false;
        botaoConfirmarExclusao.disabled = false;
        botaoCancelarExclusao.disabled = false;
        botaoFecharConfirmacaoExclusao.disabled = false;
      });
  }

  function carregarLocalidades() {
    return requisicao("/servidores/localidades", { empresa: empresa })
      .then(function (opcoes) {
        localidades.replaceChildren(new Option("Selecione o local de instalação...", ""));
        opcoes.forEach(function (localidade) {
          localidades.add(new Option(localidade.nome, localidade.id));
        });
        if (opcoes.length === 0) {
          localidades.replaceChildren(new Option("Nenhuma unidade/local cadastrada", ""));
        }
      });
  }

  function adicionarMensagemTabela(texto) {
    const linha = document.createElement("tr");
    const celula = document.createElement("td");
    celula.colSpan = 5;
    celula.textContent = texto;
    linha.appendChild(celula);
    tabela.appendChild(linha);
  }

  function statusLegivel(status) {
    return {
      ONLINE: "Online",
      OFFLINE: "Offline",
      MANUTENCAO: "Manutenção"
    }[status] || status || "Desconhecido";
  }

  function renderizarServidores() {
    const termo = busca.value.trim().toLocaleLowerCase("pt-BR");
    const servidores = servidoresCache.filter(function (servidor) {
      const texto = [
        servidor.hostname,
        servidor.ip,
        servidor.mac_address,
        servidor.responsabilidade,
        servidor.local
      ].join(" ").toLocaleLowerCase("pt-BR");
      return texto.includes(termo)
        && (!filtrosAtivos.responsabilidade || servidor.responsabilidade === filtrosAtivos.responsabilidade)
        && (!filtrosAtivos.status || servidor.stats === filtrosAtivos.status);
    });

    tabela.replaceChildren();
    if (servidores.length === 0) {
      adicionarMensagemTabela(servidoresCache.length ? "Nenhum servidor corresponde aos filtros." : "Nenhum servidor cadastrado.");
      return;
    }

    servidores.forEach(function (servidor) {
      const linha = document.createElement("tr");
      const servidorCell = document.createElement("td");
      const dadosServidor = document.createElement("div");
      dadosServidor.className = "user-details server-name-cell";
      const hostname = document.createElement("span");
      hostname.className = "user-name";
      hostname.textContent = servidor.hostname;
      const ip = document.createElement("span");
      ip.className = "user-email";
      ip.textContent = servidor.ip;
      dadosServidor.append(hostname, ip);
      servidorCell.appendChild(dadosServidor);

      const responsabilidade = document.createElement("td");
      responsabilidade.className = "user-funcao text-dark";
      responsabilidade.textContent = servidor.responsabilidade;
      const local = document.createElement("td");
      local.className = "text-dark";
      local.textContent = servidor.local;

      const status = document.createElement("td");
      status.className = "status-servidor-cell";
      const statusContainer = document.createElement("span");
      const statusText = String(servidor.stats || "").toUpperCase();
      statusContainer.className = "status-container status-servidor " + ({
        ONLINE: "badge-active",
        OFFLINE: "badge-inactive",
        MANUTENCAO: "badge-pending"
      }[statusText] || "badge-pending");
      const dot = document.createElement("span");
      dot.className = "dot";
      const label = document.createElement("span");
      label.className = "status-text";
      label.textContent = statusLegivel(statusText);
      statusContainer.append(dot, label);
      status.appendChild(statusContainer);

      const acoes = document.createElement("td");
      const botaoDetalhes = document.createElement("button");
      botaoDetalhes.className = "action-btn";
      botaoDetalhes.type = "button";
      botaoDetalhes.setAttribute("aria-label", "Visualizar informações de " + servidor.hostname);
      botaoDetalhes.dataset.serverId = servidor.id;
      botaoDetalhes.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="1"></circle><circle cx="12" cy="5" r="1"></circle><circle cx="12" cy="19" r="1"></circle></svg>';
      acoes.appendChild(botaoDetalhes);
      linha.append(servidorCell, responsabilidade, local, status, acoes);
      tabela.appendChild(linha);
    });
  }

  function mostrarModal(modal, foco) {
    modal.classList.add("active");
    modal.setAttribute("aria-hidden", "false");
    if (foco) foco.focus();
  }

  function fecharModal(modal, foco) {
    modal.classList.remove("active");
    modal.setAttribute("aria-hidden", "true");
    if (foco) foco.focus();
  }

  function redefinirValidacaoSerie() {
    numeroSerieValidado = "";
    camposServidor.disabled = true;
    macAddress.value = "";
    mensagemValidacao.hidden = true;
    mensagemValidacao.textContent = "";
    mensagemValidacao.classList.remove("feedback-success");
  }

  function resetarCadastro() {
    formCadastro.reset();
    camposServidor.disabled = true;
    grupoModeloServidor.hidden = true;
    modeloServidor.disabled = true;
    modeloServidor.required = false;
    modeloServidor.replaceChildren(new Option("Selecione um modelo...", ""));
    numeroSerieValidado = "";
    macAddress.value = "";
    mensagemValidacao.hidden = true;
    mensagemValidacao.textContent = "";
    mensagemValidacao.classList.remove("feedback-success");
    mensagemCadastro.hidden = true;
    mensagemCadastro.textContent = "";
  }

  function carregarModelosServidor() {
    modeloServidor.replaceChildren(new Option("Carregando modelos...", ""));
    modeloServidor.disabled = true;
    requisicao("/servidores/modelos", {
      empresa: empresa,
      responsabilidade: "NVR"
    }).then(function (modelos) {
      modeloServidor.replaceChildren(new Option("Selecione um modelo...", ""));
      modelos.forEach(function (modelo) {
        const option = new Option(
          modelo.fabricante + " " + modelo.modelo
            + (modelo.canais_video ? " · " + modelo.canais_video + " canais" : ""),
          String(modelo.id)
        );
        modeloServidor.appendChild(option);
      });
      modeloServidor.disabled = camposServidor.disabled || responsabilidade.value !== "NVR";
      if (!modelos.length) {
        modeloServidor.replaceChildren(new Option("Nenhum modelo NVR cadastrado", ""));
      }
    }).catch(function (erro) {
      modeloServidor.replaceChildren(new Option("Não foi possível carregar modelos", ""));
      mensagemCadastro.textContent = erro.message;
      mensagemCadastro.hidden = false;
    });
  }

  function carregarModelosServidorExistente(servidor) {
    servidorEditandoModelo = servidor;
    mensagemModeloServidor.hidden = true;
    mensagemModeloServidor.textContent = "";
    selectModeloServidorExistente.disabled = true;
    selectModeloServidorExistente.replaceChildren(new Option("Carregando modelos...", ""));

    requisicao("/servidores/modelos", {
      empresa: empresa,
      responsabilidade: "NVR"
    }).then(function (modelos) {
      if (!servidorEditandoModelo || servidorEditandoModelo.id !== servidor.id) return;
      selectModeloServidorExistente.replaceChildren(new Option("Selecione um modelo...", ""));
      modelos.forEach(function (modelo) {
        selectModeloServidorExistente.add(new Option(
          modelo.fabricante + " " + modelo.modelo
            + (modelo.canais_video ? " · " + modelo.canais_video + " canais" : ""),
          String(modelo.id)
        ));
      });
      selectModeloServidorExistente.value = servidor.id_modelo_servidor
        ? String(servidor.id_modelo_servidor)
        : "";
      selectModeloServidorExistente.disabled = modelos.length === 0;
      if (!modelos.length) {
        selectModeloServidorExistente.replaceChildren(new Option("Nenhum modelo NVR cadastrado", ""));
      }
    }).catch(function (erro) {
      if (!servidorEditandoModelo || servidorEditandoModelo.id !== servidor.id) return;
      selectModeloServidorExistente.replaceChildren(new Option("Não foi possível carregar modelos", ""));
      mensagemModeloServidor.textContent = erro.message;
      mensagemModeloServidor.hidden = false;
    });
  }

  function preencherResumoModelo(servidor) {
    if (!servidor) {
      resumoEspecificacaoModelo.textContent = "";
      return;
    }

    if (servidor.responsabilidade === "Processamento de IA") {
      resumoEspecificacaoModelo.textContent = `${servidor.hostname} · Processamento de IA`
        + (servidor.perfil_origem === "servidor"
          ? " · perfil personalizado deste servidor"
          : " · configure o benchmark deste servidor");
      return;
    }

    const nome = `${servidor.hostname} · ${servidor.fabricante} ${servidor.modelo}`;
    const canais = servidor.canais_video === null || servidor.canais_video === undefined
      ? "canais não informados"
      : servidor.canais_video + " canais IP";
    resumoEspecificacaoModelo.textContent = `${nome} · ${canais}`
      + (servidor.perfil_origem === "modelo"
        ? " · valores padrão estimados do modelo; ajustes serão salvos para este servidor"
        : servidor.perfil_origem === "servidor"
          ? " · perfil personalizado deste servidor"
          : "")
      + (servidor.fonte_especificacao ? ` · ${servidor.fonte_especificacao}` : "");
  }

  function carregarPerfilServidor(idServidor) {
    const requestId = ++requisicaoPerfilModelo;
    const responsabilidadePerfil = selectPerfilModelo.selectedOptions[0]
      ? selectPerfilModelo.selectedOptions[0].dataset.responsabilidade
      : "";
    const perfilIa = responsabilidadePerfil === "Processamento de IA";
    gruposPerfilModelo.forEach(function (grupo) {
      grupo.hidden = grupo.dataset.profileResponsibility !== responsabilidadePerfil;
    });
    descricaoPerfilModelo.textContent = perfilIa
      ? "O perfil de IA é independente do NVR. Configure CPU, RAM, armazenamento de artefatos, retenção e o custo incremental por carga de inferência; valide as estimativas com teste de carga."
      : "Os valores iniciais são estimativas de planejamento, não especificações oficiais do fabricante. Valide-os com o hardware instalado e os benchmarks do VMS; ao salvar, os ajustes valem para este servidor NVR.";
    const camposObrigatoriosIa = new Set([
      "cpu_cores_total",
      "ram_total_gb",
      "armazenamento_total_tb",
      "ia_pessoas_por_minuto_atual",
      "ia_pessoas_por_minuto_capacidade",
      "ia_cpu_cores_por_100_pessoas_min",
      "ia_ram_gb_por_100_pessoas_min",
      "ia_armazenamento_gb_dia_por_100_pessoas_min",
      "ia_retencao_dias",
      "margem_seguranca_pct",
      "fonte_benchmark"
    ]);
    camposPerfilModelo.forEach(function (campo) {
      const campoPerfil = campo.dataset.modelProfileField;
      campo.required = perfilIa && camposObrigatoriosIa.has(campoPerfil);
    });
    mensagemPerfilModelo.hidden = true;
    mensagemPerfilModelo.classList.remove("feedback-success");
    mensagemPerfilModelo.textContent = "";
    resumoEspecificacaoModelo.textContent = "Carregando perfil do servidor...";
    camposPerfilModelo.forEach(function (campo) {
      campo.value = "";
    });
    botaoSalvarPerfilModelo.disabled = true;

    return requisicao("/servidores/simulador/perfil", {
      empresa: empresa,
      id_servidor: idServidor
    }).then(function (dados) {
      if (requestId !== requisicaoPerfilModelo) return;
      preencherResumoModelo(dados);
      camposPerfilModelo.forEach(function (campo) {
        const valor = dados.configuracao[campo.dataset.modelProfileField];
        campo.value = valor === null || valor === undefined ? "" : String(valor);
      });
      botaoSalvarPerfilModelo.disabled = false;
    }).catch(function (erro) {
      if (requestId !== requisicaoPerfilModelo) return;
      resumoEspecificacaoModelo.textContent = "";
      mensagemPerfilModelo.textContent = erro.message;
      mensagemPerfilModelo.hidden = false;
    });
  }

  function abrirPerfilServidor() {
    mensagemPerfilModelo.hidden = true;
    mensagemPerfilModelo.classList.remove("feedback-success");
    mensagemPerfilModelo.textContent = "";
    selectPerfilModelo.disabled = true;
    selectPerfilModelo.replaceChildren(new Option("Carregando servidores...", ""));
    mostrarModal(modalPerfilModelo, selectPerfilModelo);

    requisicao("/servidores/listar", {
      empresa: empresa
    }).then(function (servidores) {
      if (!Array.isArray(servidores)) {
        throw new Error("A lista de servidores está em formato inválido.");
      }
      const servidoresSimulador = servidores.filter(function (servidor) {
        return servidor.responsabilidade === "Processamento de IA"
          || (servidor.responsabilidade === "NVR"
            && Number.isSafeInteger(Number(servidor.id_modelo_servidor))
            && Number(servidor.id_modelo_servidor) > 0);
      });
      selectPerfilModelo.replaceChildren(new Option("Selecione um servidor...", ""));
      servidoresSimulador.forEach(function (servidor) {
        const modelo = servidor.modelo_fabricante && servidor.modelo_nome
          ? ` · ${servidor.modelo_fabricante} ${servidor.modelo_nome}`
          : "";
        const option = new Option(
          `${servidor.hostname} · ${servidor.responsabilidade}${modelo}`,
          String(servidor.id)
        );
        option.dataset.responsabilidade = servidor.responsabilidade;
        selectPerfilModelo.add(option);
      });
      selectPerfilModelo.disabled = servidoresSimulador.length === 0;
      if (!servidoresSimulador.length) {
        selectPerfilModelo.replaceChildren(new Option("Nenhum servidor elegível cadastrado", ""));
        resumoEspecificacaoModelo.textContent = "";
        mensagemPerfilModelo.textContent =
          "Cadastre um servidor NVR com modelo associado ou um servidor de Processamento de IA antes de configurar o perfil.";
        mensagemPerfilModelo.hidden = false;
        return;
      }

      selectPerfilModelo.value = String(servidoresSimulador[0].id);
      carregarPerfilServidor(servidoresSimulador[0].id);
    }).catch(function (erro) {
      selectPerfilModelo.replaceChildren(new Option("Não foi possível carregar servidores", ""));
      resumoEspecificacaoModelo.textContent = "";
      mensagemPerfilModelo.textContent = erro.message;
      mensagemPerfilModelo.hidden = false;
    });
  }

  function salvarPerfilServidor(event) {
    event.preventDefault();
    const idServidor = Number(selectPerfilModelo.value);
    if (!Number.isSafeInteger(idServidor) || idServidor <= 0) {
      mensagemPerfilModelo.textContent = "Selecione um servidor elegível para o simulador.";
      mensagemPerfilModelo.hidden = false;
      return;
    }
    if (!formPerfilModelo.reportValidity()) return;

    const configuracao = {};
    camposPerfilModelo.forEach(function (campo) {
      const chave = campo.dataset.modelProfileField;
      configuracao[chave] = chave === "fonte_benchmark"
        ? (campo.value.trim() || null)
        : campo.value.trim() === ""
          ? null
          : Number(campo.value);
    });

    botaoSalvarPerfilModelo.disabled = true;
    mensagemPerfilModelo.hidden = true;
    requisicao("/servidores/simulador/perfil/salvar", {
      empresa: empresa,
      id_servidor: idServidor,
      configuracao: configuracao
    }).then(function (resposta) {
      mensagemPerfilModelo.textContent = resposta.mensagem || "Perfil técnico do servidor salvo.";
      mensagemPerfilModelo.classList.add("feedback-success");
      mensagemPerfilModelo.hidden = false;
    }).catch(function (erro) {
      mensagemPerfilModelo.textContent = erro.message;
      mensagemPerfilModelo.classList.remove("feedback-success");
      mensagemPerfilModelo.hidden = false;
    }).finally(function () {
      botaoSalvarPerfilModelo.disabled = false;
    });
  }

  function salvarModeloServidorExistente() {
    if (!servidorEditandoModelo) return;
    const idModelo = Number(selectModeloServidorExistente.value);
    if (!Number.isSafeInteger(idModelo) || idModelo <= 0) {
      mensagemModeloServidor.textContent = "Selecione um modelo NVR.";
      mensagemModeloServidor.hidden = false;
      return;
    }

    botaoSalvarModeloServidor.disabled = true;
    selectModeloServidorExistente.disabled = true;
    mensagemModeloServidor.hidden = true;
    requisicao("/servidores/modelo/salvar", {
      empresa: empresa,
      id_servidor: servidorEditandoModelo.id,
      id_modelo_servidor: idModelo
    }).then(function () {
      const modelo = Array.from(selectModeloServidorExistente.options)
        .find(function (opcao) { return Number(opcao.value) === idModelo; });
      const partesModelo = modelo ? modelo.textContent.split(" · ")[0].split(" ") : [];
      servidorEditandoModelo.id_modelo_servidor = idModelo;
      servidorEditandoModelo.modelo_fabricante = partesModelo.shift() || "";
      servidorEditandoModelo.modelo_nome = partesModelo.join(" ");
      const linhaModelo = Array.from(document.querySelectorAll("#detalhes-servidor .form-group"))
        .find(function (grupo) {
          const rotulo = grupo.querySelector("strong");
          return rotulo && rotulo.textContent === "Modelo";
        });
      if (linhaModelo) {
        linhaModelo.querySelector("span").textContent =
          `${servidorEditandoModelo.modelo_fabricante} ${servidorEditandoModelo.modelo_nome}`;
      }
      mensagemModeloServidor.textContent = "Modelo associado ao servidor.";
      mensagemModeloServidor.classList.add("feedback-success");
      mensagemModeloServidor.hidden = false;
      return carregarServidores().catch(function (erro) {
        console.error("Modelo salvo, mas a lista de servidores não foi atualizada:", erro);
        mensagemModeloServidor.textContent =
          "Modelo salvo, mas a lista não foi atualizada: " + erro.message;
        mensagemModeloServidor.classList.remove("feedback-success");
        mensagemModeloServidor.hidden = false;
      });
    }).catch(function (erro) {
      mensagemModeloServidor.textContent = erro.message;
      mensagemModeloServidor.classList.remove("feedback-success");
      mensagemModeloServidor.hidden = false;
    }).finally(function () {
      botaoSalvarModeloServidor.disabled = false;
      selectModeloServidorExistente.disabled = false;
    });
  }

  function atualizarCampoModelo() {
    const precisaModelo = responsabilidade.value === "NVR";
    grupoModeloServidor.hidden = !precisaModelo;
    modeloServidor.required = precisaModelo;
    modeloServidor.disabled = !precisaModelo || camposServidor.disabled;
    if (precisaModelo) {
      carregarModelosServidor();
    } else {
      modeloServidor.value = "";
    }
  }

  document.getElementById("btn-abrir-cadastro").addEventListener("click", function () {
    resetarCadastro();
    mostrarModal(modalCadastro, numeroSerie);
  });
  document.getElementById("btn-fechar-servidor").addEventListener("click", function () {
    fecharModal(modalCadastro, document.getElementById("btn-abrir-cadastro"));
    resetarCadastro();
  });
  document.getElementById("btn-cancelar-servidor").addEventListener("click", function () {
    fecharModal(modalCadastro, document.getElementById("btn-abrir-cadastro"));
    resetarCadastro();
  });

  numeroSerie.addEventListener("input", redefinirValidacaoSerie);
  responsabilidade.addEventListener("change", atualizarCampoModelo);
  botaoSalvarModeloServidor.addEventListener("click", salvarModeloServidorExistente);

  botaoValidarSerie.addEventListener("click", function () {
    const serieInformada = numeroSerie.value.trim();
    mensagemValidacao.hidden = true;
    mensagemValidacao.textContent = "";
    mensagemValidacao.classList.remove("feedback-success");
    if (!/^[A-Za-z0-9-]{4,64}$/.test(serieInformada)) {
      mensagemValidacao.textContent = "Informe um número de série válido.";
      mensagemValidacao.hidden = false;
      numeroSerie.focus();
      return;
    }

    botaoValidarSerie.disabled = true;
    botaoValidarSerie.textContent = "Validando...";
    requisicao("/servidores/validar-numero-serie", {
      empresa: empresa,
      numero_serie: serieInformada
    }).then(function (equipamento) {
      if (numeroSerie.value.trim() !== serieInformada) return;
      numeroSerieValidado = serieInformada;
      macAddress.value = equipamento.mac_address;
      camposServidor.disabled = false;
      atualizarCampoModelo();
      mensagemValidacao.textContent = "Número de série identificado. O cadastro está liberado.";
      mensagemValidacao.classList.add("feedback-success");
      mensagemValidacao.hidden = false;
      document.getElementById("responsabilidade").focus();
    }).catch(function (erro) {
      if (numeroSerie.value.trim() !== serieInformada) return;
      redefinirValidacaoSerie();
      mensagemValidacao.textContent = erro.message;
      mensagemValidacao.hidden = false;
    }).finally(function () {
      botaoValidarSerie.disabled = false;
      botaoValidarSerie.textContent = "Validar";
    });
  });

  formCadastro.addEventListener("submit", function (event) {
    event.preventDefault();
    if (!formCadastro.reportValidity()) return;
    if (!numeroSerieValidado || numeroSerie.value.trim() !== numeroSerieValidado) {
      mensagemCadastro.textContent = "Valide o número de série antes de salvar o servidor.";
      mensagemCadastro.hidden = false;
      return;
    }

    const botaoSalvar = formCadastro.querySelector('button[type="submit"]');
    botaoSalvar.disabled = true;
    mensagemCadastro.hidden = true;
    requisicao("/servidores/cadastrar", {
      ...Object.fromEntries(new FormData(formCadastro)),
      empresa: empresa
    }).then(function () {
      fecharModal(modalCadastro, document.getElementById("btn-abrir-cadastro"));
      resetarCadastro();
      busca.value = "";
      filtrosAtivos = {};
      document.getElementById("form-filtro-servidor").reset();
      return carregarServidores();
    }).catch(function (erro) {
      mensagemCadastro.textContent = erro.message;
      mensagemCadastro.hidden = false;
    }).finally(function () {
      botaoSalvar.disabled = false;
    });
  });

  const botaoAbrirFiltro = document.getElementById("btn-abrir-filtro");
  const formularioFiltro = document.getElementById("form-filtro-servidor");
  function fecharPerfilModelo() {
    requisicaoPerfilModelo += 1;
    fecharModal(modalPerfilModelo, botaoAbrirPerfilModelo);
  }
  botaoAbrirPerfilModelo.addEventListener("click", abrirPerfilServidor);
  document.getElementById("btn-fechar-perfil-modelo").addEventListener("click", fecharPerfilModelo);
  document.getElementById("btn-cancelar-perfil-modelo").addEventListener("click", fecharPerfilModelo);
  selectPerfilModelo.addEventListener("change", function () {
    if (selectPerfilModelo.value) carregarPerfilServidor(Number(selectPerfilModelo.value));
  });
  formPerfilModelo.addEventListener("submit", salvarPerfilServidor);

  function fecharFiltro() {
    fecharModal(modalFiltro, botaoAbrirFiltro);
  }
  botaoAbrirFiltro.addEventListener("click", function () {
    mostrarModal(modalFiltro, document.getElementById("filtro-responsabilidade"));
  });
  document.getElementById("btn-fechar-filtro").addEventListener("click", fecharFiltro);
  document.getElementById("btn-limpar-filtro").addEventListener("click", function () {
    formularioFiltro.reset();
    filtrosAtivos = {};
    renderizarServidores();
  });
  formularioFiltro.addEventListener("submit", function (event) {
    event.preventDefault();
    filtrosAtivos = Object.fromEntries(new FormData(formularioFiltro));
    renderizarServidores();
    fecharFiltro();
  });
  busca.addEventListener("input", renderizarServidores);

  function fecharDetalhes() {
    fecharModal(modalDetalhes);
  }

  function fecharModalLimites() {
    const servidor = servidorConfigurandoLimites;
    servidorConfigurandoLimites = null;
    formLimites.reset();
    camposLimites.replaceChildren();
    mensagemLimites.hidden = true;
    mensagemLimites.textContent = "";
    mensagemLimites.classList.remove("feedback-success");
    botaoSalvarLimites.disabled = true;
    const acionador = servidor
      ? tabela.querySelector('[data-server-id="' + servidor.id + '"]')
      : null;
    fecharModal(modalLimites, acionador);
  }

  document.getElementById("btn-fechar-detalhes").addEventListener("click", fecharDetalhes);
  document.getElementById("btn-fechar-limites-servidor").addEventListener("click", fecharModalLimites);
  document.getElementById("btn-cancelar-limites-servidor").addEventListener("click", fecharModalLimites);
  formLimites.addEventListener("submit", salvarConfiguracaoLimites);
  tabela.addEventListener("click", function (event) {
    const botao = event.target.closest("[data-server-id]");
    if (!botao) return;
    const servidor = servidoresCache.find(function (item) {
      return String(item.id) === botao.dataset.serverId;
    });
    if (!servidor) return;
    editorModeloServidor.hidden = servidor.responsabilidade !== "NVR";
    if (servidor.responsabilidade === "NVR") {
      carregarModelosServidorExistente(servidor);
    } else {
      servidorEditandoModelo = null;
      mensagemModeloServidor.hidden = true;
      mensagemModeloServidor.classList.remove("feedback-success");
    }

    const container = document.getElementById("detalhes-servidor");
    container.replaceChildren();
    [
      ["Hostname", servidor.hostname],
      ["Endereço IP", servidor.ip],
      ["Número de Série", servidor.numero_serie],
      ["MAC Address", servidor.mac_address],
      ["Responsabilidade", servidor.responsabilidade],
      ["Modelo", servidor.modelo_fabricante && servidor.modelo_nome
        ? servidor.modelo_fabricante + " " + servidor.modelo_nome
        : "—"],
      ["Unidade / Local", servidor.local],
      ["Sistema Operacional", servidor.sistema_operacional],
      ["Versão do SO", servidor.versao_so],
      ["Status", statusLegivel(String(servidor.stats || "").toUpperCase())]
    ].forEach(function (item) {
      const grupo = document.createElement("div");
      grupo.className = "form-group";
      const rotulo = document.createElement("strong");
      rotulo.textContent = item[0];
      const valor = document.createElement("span");
      valor.textContent = item[1] || "—";
      grupo.append(rotulo, valor);
      container.appendChild(grupo);
    });

    const footer = modalDetalhes.querySelector(".modal-footer");
    const botaoConfigurarLimites = document.createElement("button");
    botaoConfigurarLimites.className = "btn-secondary";
    botaoConfigurarLimites.type = "button";
    botaoConfigurarLimites.textContent = "Configurar limites";
    botaoConfigurarLimites.addEventListener("click", function () {
      fecharDetalhes();
      abrirConfiguracaoLimites(servidor);
    });

    const botaoDeletar = document.createElement("button");
    botaoDeletar.className = "btn-tertiary";
    botaoDeletar.type = "button";
    botaoDeletar.textContent = "Deletar";
    botaoDeletar.addEventListener("click", function () {
      abrirConfirmacaoExclusao(servidor);
    });
    footer.replaceChildren(botaoConfigurarLimites, botaoDeletar);

    mostrarModal(modalDetalhes, document.getElementById("btn-fechar-detalhes"));
  });

  botaoFecharConfirmacaoExclusao.addEventListener("click", fecharConfirmacaoExclusao);
  botaoCancelarExclusao.addEventListener("click", fecharConfirmacaoExclusao);
  botaoConfirmarExclusao.addEventListener("click", deletarServidor);

  document.querySelectorAll(".modal-overlay").forEach(function (modal) {
    modal.addEventListener("click", function (event) {
      if (event.target !== modal) return;
      if (modal === modalCadastro) {
        fecharModal(modal, document.getElementById("btn-abrir-cadastro"));
        resetarCadastro();
      } else if (modal === modalFiltro) {
        fecharFiltro();
      } else if (modal === modalLimites) {
        fecharModalLimites();
      } else if (modal === modalDetalhes) {
        fecharDetalhes();
      } else if (modal === modalConfirmacaoExclusao) {
        fecharConfirmacaoExclusao();
      } else if (modal === modalPerfilModelo) {
        fecharPerfilModelo();
      }
    });
  });
  document.addEventListener("keydown", function (event) {
    if (event.key !== "Escape") return;
    if (modalCadastro.classList.contains("active")) {
      fecharModal(modalCadastro, document.getElementById("btn-abrir-cadastro"));
      resetarCadastro();
    } else if (modalFiltro.classList.contains("active")) {
      fecharFiltro();
    } else if (modalLimites.classList.contains("active")) {
      fecharModalLimites();
    } else if (modalConfirmacaoExclusao.classList.contains("active")) {
      fecharConfirmacaoExclusao();
    } else if (modalPerfilModelo.classList.contains("active")) {
      fecharPerfilModelo();
    } else if (modalDetalhes.classList.contains("active")) {
      fecharDetalhes();
    }
  });

  if (!empresa) {
    const erro = new Error("Empresa não encontrada na sessão. Faça login novamente.");
    tabela.replaceChildren();
    adicionarMensagemTabela(erro.message);
    exibirErroLista(erro);
    return;
  }

  carregarServidores().catch(function (erro) {
    console.error("Erro ao carregar servidores:", erro);
  });
  carregarLocalidades().catch(function (erro) {
    console.error("Erro ao carregar localidades:", erro);
    localidades.replaceChildren(new Option("Não foi possível carregar as unidades/locais", ""));
    exibirErroLista(erro);
  });
});

