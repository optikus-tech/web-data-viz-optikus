var net = require("net");
var servidorModel = require("../models/servidorModel");

var RELATORIO_ESTRESSE_URL = process.env.RELATORIO_ESTRESSE_URL || "http://98.89.63.194:5051/relatorio-estresse";
var RELATORIO_ESTRESSE_TIMEOUT_MS = 60000;

var responsabilidadesPermitidas = [
  "Armazenamento",
  "Processamento de IA",
  "NVR",
  "Gateway de Streaming"
];
var tiposLimitePermitidos = ["CPU", "Memoria", "Disco"];
var intervalosHistoricoPermitidos = [5, 10, 30, 60];
var camposNumericosCapacidade = {
  cameras_base: { inteiro: true, minimo: 0, maximo: 1000000 },
  operadores_base: { inteiro: true, minimo: 0, maximo: 1000000 },
  percentual_operadores_ativos: { minimo: 0, maximo: 100 },
  streams_por_operador: { minimo: 0, maximo: 1000 },
  cpu_cores_total: { minimo: 0.01, maximo: 100000 },
  cpu_cores_por_camera: { minimo: 0.00000001, maximo: 100000 },
  cpu_cores_por_operador: { minimo: 0, maximo: 100000 },
  ram_total_gb: { minimo: 0.01, maximo: 1000000 },
  ram_gb_por_camera: { minimo: 0.00000001, maximo: 100000 },
  ram_gb_por_operador: { minimo: 0, maximo: 100000 },
  armazenamento_total_tb: { minimo: 0.000001, maximo: 1000000 },
  bitrate_mbps_por_camera: { minimo: 0.0001, maximo: 100000 },
  retencao_dias: { inteiro: true, minimo: 1, maximo: 3650 },
  rede_rx_mbps: { minimo: 0.01, maximo: 100000000 },
  rede_tx_mbps: { minimo: 0.01, maximo: 100000000 },
  overhead_rede_pct: { minimo: 0, maximo: 1000 },
  margem_seguranca_pct: { minimo: 0, maximo: 99 },
  gpu_uso_atual_pct: { minimo: 0, maximo: 100 },
  gpu_total_tflops: { minimo: 0.000001, maximo: 1000000 },
  gpu_tflops_por_camera: { minimo: 0.00000001, maximo: 100000 },
  gpu_tflops_por_operador: { minimo: 0, maximo: 100000 },
  ia_pessoas_por_minuto_atual: { minimo: 0, maximo: 1000000000 },
  ia_pessoas_por_minuto_capacidade: { minimo: 0.01, maximo: 1000000000 },
  ia_cpu_cores_por_100_pessoas_min: { minimo: 0.0001, maximo: 100000 },
  ia_ram_gb_por_100_pessoas_min: { minimo: 0.0001, maximo: 100000 },
  ia_armazenamento_gb_dia_por_100_pessoas_min: { minimo: 0.0001, maximo: 1000000 },
  ia_retencao_dias: { inteiro: true, minimo: 1, maximo: 3650 }
};

function validarInicioLimite(valor) {
  return typeof valor === "number"
    && Number.isFinite(valor)
    && Number(valor.toFixed(2)) === valor;
}

function validarLimites(limites) {
  if (!Array.isArray(limites) || limites.length !== tiposLimitePermitidos.length) {
    return null;
  }

  var tiposRecebidos = [];
  var validados = [];
  for (var i = 0; i < limites.length; i++) {
    var limite = limites[i];
    if (!limite
      || !tiposLimitePermitidos.includes(limite.tipo)
      || tiposRecebidos.includes(limite.tipo)
      || !validarInicioLimite(limite.inicio_alerta)
      || !validarInicioLimite(limite.inicio_critico)
      || limite.inicio_alerta <= 0
      || limite.inicio_alerta >= limite.inicio_critico
      || limite.inicio_critico > 100) {
      return null;
    }

    tiposRecebidos.push(limite.tipo);
    validados.push({
      tipo: limite.tipo,
      inicio_alerta: limite.inicio_alerta,
      inicio_critico: limite.inicio_critico
    });
  }

  if (tiposRecebidos.length !== tiposLimitePermitidos.length
    || !tiposLimitePermitidos.every(function (tipo) {
      return tiposRecebidos.includes(tipo);
    })) {
    return null;
  }
  return validados;
}

function validarConfiguracaoCapacidade(configuracao) {
  if (!configuracao || typeof configuracao !== "object" || Array.isArray(configuracao)) {
    return null;
  }

  var validados = {};
  var possuiValor = false;
  var campos = Object.keys(camposNumericosCapacidade);
  for (var i = 0; i < campos.length; i++) {
    var campo = campos[i];
    var regra = camposNumericosCapacidade[campo];
    var valorRecebido = configuracao[campo];
    if (valorRecebido === null || valorRecebido === undefined || valorRecebido === "") {
      validados[campo] = null;
      continue;
    }

    var valor = Number(valorRecebido);
    if (!Number.isFinite(valor)
      || (regra.inteiro && !Number.isSafeInteger(valor))
      || valor < regra.minimo
      || valor > regra.maximo) {
      return null;
    }
    validados[campo] = valor;
    possuiValor = true;
  }

  var fonte = configuracao.fonte_benchmark;
  if (fonte === null || fonte === undefined || fonte === "") {
    validados.fonte_benchmark = null;
  } else if (typeof fonte !== "string" || fonte.trim().length > 255) {
    return null;
  } else {
    validados.fonte_benchmark = fonte.trim();
    possuiValor = true;
  }

  var gpuCamposRequeridos = [
    "gpu_uso_atual_pct",
    "gpu_total_tflops",
    "gpu_tflops_por_camera"
  ];
  var gpuCampos = gpuCamposRequeridos.concat("gpu_tflops_por_operador");
  var gpuConfigurado = gpuCampos.some(function (campo) {
    return validados[campo] !== null;
  });
  if (gpuConfigurado && gpuCamposRequeridos.some(function (campo) {
    return validados[campo] === null;
  })) {
    return null;
  }

  var throughputIaCampos = [
    "ia_pessoas_por_minuto_atual",
    "ia_pessoas_por_minuto_capacidade"
  ];
  var throughputIaConfigurado = throughputIaCampos.some(function (campo) {
    return validados[campo] !== null;
  });
  var recursosIaObrigatorios = [
    "cpu_cores_total",
    "ram_total_gb",
    "armazenamento_total_tb",
    "ia_cpu_cores_por_100_pessoas_min",
    "ia_ram_gb_por_100_pessoas_min",
    "ia_armazenamento_gb_dia_por_100_pessoas_min",
    "ia_retencao_dias"
  ];
  if (throughputIaConfigurado
    && (throughputIaCampos.some(function (campo) {
      return validados[campo] === null;
    }) || recursosIaObrigatorios.some(function (campo) {
      return validados[campo] === null;
    }) || !validados.fonte_benchmark || validados.margem_seguranca_pct === null)) {
    return null;
  }

  return possuiValor ? validados : null;
}

function obterEmpresa(req) {
  return typeof req.body.empresa === "string" ? req.body.empresa.trim() : "";
}

function listar(req, res) {
  var empresa = obterEmpresa(req);
  if (!empresa) return res.status(400).send("Empresa não informada.");

  servidorModel.listar(empresa)
    .then(function (servidores) {
      res.status(200).json(servidores);
    })
    .catch(function (erro) {
      console.error("Erro ao listar servidores:", erro.sqlMessage || erro);
      res.status(500).send("Erro ao listar servidores.");
    });
}

function listarModelos(req, res) {
  var empresa = obterEmpresa(req);
  var responsabilidade = typeof req.body.responsabilidade === "string"
    ? req.body.responsabilidade.trim()
    : null;
  if (!empresa) return res.status(400).send("Empresa não informada.");
  if (responsabilidade && !responsabilidadesPermitidas.includes(responsabilidade)) {
    return res.status(400).send("Selecione uma responsabilidade válida.");
  }

  servidorModel.listarModelos(responsabilidade)
    .then(function (modelos) {
      return res.status(200).json(modelos);
    })
    .catch(function (erro) {
      console.error("Erro ao listar modelos de servidor:", erro.sqlMessage || erro);
      return res.status(500).send("Erro ao listar modelos de servidor.");
    });
}

function dashboard(req, res) {
  var empresa = obterEmpresa(req);
  var idServidor = req.body.id_servidor;
  var tipoComponente = typeof req.body.tipo_componente === "string"
    ? req.body.tipo_componente.trim()
    : "";
  var intervaloMinutos = req.body.intervalo_minutos === undefined
    ? 60
    : req.body.intervalo_minutos;

  if (!empresa) return res.status(400).send("Empresa não informada.");
  if (!Number.isInteger(intervaloMinutos)
    || !intervalosHistoricoPermitidos.includes(intervaloMinutos)) {
    return res.status(400).send("Informe um intervalo de histórico válido.");
  }
  if (idServidor !== undefined && idServidor !== null && idServidor !== ""
    && (!Number.isSafeInteger(Number(idServidor)) || Number(idServidor) <= 0)) {
    return res.status(400).send("Informe um servidor válido.");
  }
  if (tipoComponente.length > 50) {
    return res.status(400).send("Informe um tipo de componente válido.");
  }

  servidorModel.obterDadosDashboard(
    empresa,
    idServidor ? Number(idServidor) : null,
    tipoComponente,
    intervaloMinutos
  )
    .then(function (dados) {
      res.status(200).json(dados);
    })
    .catch(function (erro) {
      console.error("Erro ao consultar dados do dashboard:", erro.sqlMessage || erro);
      res.status(500).send("Erro ao consultar os dados do dashboard.");
    });
}

function listarLimites(req, res) {
  var empresa = obterEmpresa(req);
  var idServidor = Number(req.body.id_servidor);
  if (!empresa) return res.status(400).send("Empresa não informada.");
  if (!Number.isSafeInteger(idServidor) || idServidor <= 0) {
    return res.status(400).send("Informe um servidor válido.");
  }

  servidorModel.listarLimites(empresa, idServidor)
    .then(function (dados) {
      if (!dados) return res.status(404).send("Servidor não encontrado nesta empresa.");
      return res.status(200).json(dados);
    })
    .catch(function (erro) {
      console.error("Erro ao consultar limites do servidor:", erro.sqlMessage || erro);
      return res.status(500).send("Erro ao consultar os limites do servidor.");
    });
}

function salvarLimites(req, res) {
  var empresa = obterEmpresa(req);
  var idServidor = Number(req.body.id_servidor);
  var limites = validarLimites(req.body.limites);
  if (!empresa) return res.status(400).send("Empresa não informada.");
  if (!Number.isSafeInteger(idServidor) || idServidor <= 0) {
    return res.status(400).send("Informe um servidor válido.");
  }
  if (!limites) {
    return res.status(400).send("Informe os limites de alerta e crítico válidos para CPU, memória e disco.");
  }

  servidorModel.salvarLimites(empresa, idServidor, limites)
    .then(function () {
      return res.status(200).json({ mensagem: "Limites atualizados com sucesso." });
    })
    .catch(function (erro) {
      if (erro.code === "SERVIDOR_NAO_ENCONTRADO") {
        return res.status(404).send(erro.message);
      }
      if (erro.code === "COMPONENTES_NAO_CONFIGURADOS"
        || erro.code === "COMPONENTE_DUPLICADO") {
        return res.status(409).send(erro.message);
      }
      console.error("Erro ao salvar limites do servidor:", erro.sqlMessage || erro);
      return res.status(500).send("Erro ao salvar os limites do servidor.");
    });
}

function obterPerfilCapacidadeServidor(req, res) {
  var empresa = obterEmpresa(req);
  var idServidor = Number(req.body.id_servidor);
  if (!empresa) return res.status(400).send("Empresa não informada.");
  if (!Number.isSafeInteger(idServidor) || idServidor <= 0) {
    return res.status(400).send("Informe um servidor válido.");
  }

  servidorModel.obterPerfilCapacidadeServidor(empresa, idServidor)
    .then(function (dados) {
      if (!dados) return res.status(404).send("Servidor de NVR ou processamento de IA não encontrado nesta empresa.");
      return res.status(200).json(dados);
    })
    .catch(function (erro) {
      console.error("Erro ao consultar o perfil de capacidade do servidor:", erro.sqlMessage || erro);
      return res.status(500).send("Erro ao consultar o perfil de capacidade do servidor.");
    });
}

function salvarPerfilCapacidadeServidor(req, res) {
  var empresa = obterEmpresa(req);
  var idServidor = Number(req.body.id_servidor);
  var configuracao = validarConfiguracaoCapacidade(req.body.configuracao);
  if (!empresa) return res.status(400).send("Empresa não informada.");
  if (!Number.isSafeInteger(idServidor) || idServidor <= 0) {
    return res.status(400).send("Informe um servidor válido.");
  }
  if (!configuracao) {
    return res.status(400).send("Informe valores numéricos válidos para salvar a configuração.");
  }

  servidorModel.salvarPerfilCapacidadeServidor(empresa, idServidor, configuracao)
    .then(function () {
      return res.status(200).json({ mensagem: "Perfil técnico do servidor salvo." });
    })
    .catch(function (erro) {
      if (erro.code === "SERVIDOR_NAO_ENCONTRADO") {
        return res.status(404).send(erro.message);
      }
      console.error("Erro ao salvar o perfil de capacidade do servidor:", erro.sqlMessage || erro);
      return res.status(500).send("Erro ao salvar o perfil de capacidade do servidor.");
    });
}

function listarLocalidades(req, res) {
  var empresa = obterEmpresa(req);
  if (!empresa) return res.status(400).send("Empresa não informada.");

  servidorModel.listarLocalidades(empresa)
    .then(function (localidades) {
      res.status(200).json(localidades);
    })
    .catch(function (erro) {
      console.error("Erro ao listar localidades:", erro.sqlMessage || erro);
      res.status(500).send("Erro ao listar localidades.");
    });
}

function validarNumeroSerie(req, res) {
  var empresa = obterEmpresa(req);
  var numeroSerie = typeof req.body.numero_serie === "string" ? req.body.numero_serie.trim() : "";
  if (!empresa || !/^[A-Za-z0-9-]{4,64}$/.test(numeroSerie)) {
    return res.status(400).send("Informe uma empresa e um número de série válido.");
  }

  servidorModel.validarNumeroSerie(numeroSerie, empresa)
    .then(function (equipamento) {
      if (!equipamento) {
        return res.status(404).send("Número de série inválido, não provisionado ou já vinculado a um servidor.");
      }
      return res.status(200).json(equipamento);
    })
    .catch(function (erro) {
      console.error("Erro ao validar número de série:", erro.sqlMessage || erro);
      res.status(500).send("Erro ao validar o número de série.");
    });
}

function cadastrar(req, res) {
  var empresa = obterEmpresa(req);
  var dados = {
    empresa: empresa,
    numeroSerie: typeof req.body.numero_serie === "string" ? req.body.numero_serie.trim() : "",
    hostname: typeof req.body.hostname === "string" ? req.body.hostname.trim() : "",
    ip: typeof req.body.ip === "string" ? req.body.ip.trim() : "",
    sistemaOperacional: typeof req.body.sistema_operacional === "string" ? req.body.sistema_operacional.trim() : "",
    versaoSo: typeof req.body.versao_so === "string" ? req.body.versao_so.trim() : "",
    responsabilidade: typeof req.body.responsabilidade === "string" ? req.body.responsabilidade.trim() : "",
    idLocal: Number(req.body.id_local),
    idModelo: req.body.id_modelo_servidor === undefined
      || req.body.id_modelo_servidor === null
      || req.body.id_modelo_servidor === ""
      ? null
      : Number(req.body.id_modelo_servidor)
  };

  if (!dados.empresa || !/^[A-Za-z0-9-]{4,64}$/.test(dados.numeroSerie)) {
    return res.status(400).send("Valide um número de série provisionado antes de cadastrar o servidor.");
  }
  if (!/^[A-Za-z0-9][A-Za-z0-9.-]{0,98}$/.test(dados.hostname)) {
    return res.status(400).send("Informe um hostname válido.");
  }
  if (!net.isIP(dados.ip)) return res.status(400).send("Informe um endereço IP válido.");
  if (!dados.sistemaOperacional || dados.sistemaOperacional.length > 80) {
    return res.status(400).send("Informe um sistema operacional com até 80 caracteres.");
  }
  if (!dados.versaoSo || dados.versaoSo.length > 50) {
    return res.status(400).send("Informe uma versão do sistema operacional com até 50 caracteres.");
  }
  if (!responsabilidadesPermitidas.includes(dados.responsabilidade)) {
    return res.status(400).send("Selecione uma responsabilidade válida.");
  }
  if (!Number.isInteger(dados.idLocal) || dados.idLocal <= 0) {
    return res.status(400).send("Selecione uma unidade/local válido.");
  }
  if (dados.responsabilidade === "NVR"
    && (!Number.isSafeInteger(dados.idModelo) || dados.idModelo <= 0)) {
    return res.status(400).send("Selecione o modelo do servidor NVR.");
  }
  if (dados.responsabilidade !== "NVR" && dados.idModelo !== null) {
    return res.status(400).send("O modelo selecionado não corresponde à responsabilidade do servidor.");
  }

  var validarModelo = dados.idModelo === null
    ? Promise.resolve(null)
    : servidorModel.obterModelo(dados.idModelo);

  validarModelo.then(function (modelo) {
    if (dados.idModelo !== null
      && (!modelo || modelo.responsabilidade !== dados.responsabilidade)) {
      return res.status(400).send("Selecione um modelo ativo compatível com a responsabilidade.");
    }

    return servidorModel.cadastrar(dados)
      .then(function (resultado) {
        if (resultado.affectedRows === 0) {
          return res.status(409).send("O número de série ou a unidade/local não está mais disponível para cadastro.");
        }
        return res.status(201).json({ mensagem: "Servidor cadastrado com sucesso." });
      })
      .catch(function (erro) {
        console.error("Erro ao cadastrar servidor:", erro.sqlMessage || erro);
        if (erro.code === "ER_DUP_ENTRY") {
          return res.status(409).send("Esse número de série já está cadastrado.");
        }
        return res.status(500).send("Erro ao cadastrar servidor.");
      });
  }).catch(function (erro) {
    console.error("Erro ao validar o modelo do servidor:", erro.sqlMessage || erro);
    return res.status(500).send("Erro ao validar o modelo do servidor.");
  });
}

function salvarModelo(req, res) {
  var empresa = obterEmpresa(req);
  var idServidor = Number(req.body.id_servidor);
  var idModelo = Number(req.body.id_modelo_servidor);
  if (!empresa) return res.status(400).send("Empresa não informada.");
  if (!Number.isSafeInteger(idServidor) || idServidor <= 0) {
    return res.status(400).send("Informe um servidor válido.");
  }
  if (!Number.isSafeInteger(idModelo) || idModelo <= 0) {
    return res.status(400).send("Selecione um modelo NVR válido.");
  }

  servidorModel.obterModelo(idModelo)
    .then(function (modelo) {
      if (!modelo || modelo.responsabilidade !== "NVR") {
        return res.status(400).send("Selecione um modelo NVR ativo.");
      }
      return servidorModel.salvarModelo(empresa, idServidor, idModelo)
        .then(function () {
          return res.status(200).json({ mensagem: "Modelo do servidor atualizado com sucesso." });
        });
    })
    .catch(function (erro) {
      if (erro.code === "SERVIDOR_NAO_ENCONTRADO") {
        return res.status(404).send(erro.message);
      }
      console.error("Erro ao atualizar o modelo do servidor:", erro.sqlMessage || erro);
      return res.status(500).send("Erro ao atualizar o modelo do servidor.");
    });
}

function deletar(req, res) {
  var empresa = obterEmpresa(req);
  var id = Number(req.body.id);
  if (!empresa) return res.status(400).send("Empresa não informada.");
  if (!Number.isSafeInteger(id) || id <= 0) {
    return res.status(400).send("Informe um servidor válido para excluir.");
  }

  servidorModel.deletar(id, empresa)
    .then(function (resultado) {
      if (resultado.affectedRows === 0) {
        return res.status(404).send("Servidor não encontrado nesta empresa.");
      }
      return res.status(200).json({ mensagem: "Servidor excluído com sucesso." });
    })
    .catch(function (erro) {
      console.error("Erro ao excluir servidor:", erro.sqlMessage || erro);
      return res.status(500).send("Erro ao excluir servidor.");
    });
}

function enviarRelatorioSimuladorSlack(req, res) {
  var payload = req.body;
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
    return res.status(400).send("Dados do relatório inválidos.");
  }

  var empresa = typeof payload.empresa === "string" ? payload.empresa.trim() : "";
  var servidor = payload.servidor && typeof payload.servidor === "object" && !Array.isArray(payload.servidor)
    ? payload.servidor
    : null;
  var hostname = servidor && typeof servidor.hostname === "string" ? servidor.hostname.trim() : "";
  var modo = typeof payload.modo === "string" ? payload.modo.trim().toUpperCase() : "";

  if (!empresa) {
    return res.status(400).send("Empresa não informada.");
  }
  if (!hostname) {
    return res.status(400).send("Informe o servidor de referência da simulação.");
  }
  if (modo !== "NVR" && modo !== "IA") {
    return res.status(400).send("Modo de simulação inválido.");
  }
  if (!Array.isArray(payload.metricas) || payload.metricas.length === 0) {
    return res.status(400).send("Nenhuma métrica projetada disponível para envio.");
  }

  var controle = new AbortController();
  var limite = setTimeout(function () { controle.abort(); }, RELATORIO_ESTRESSE_TIMEOUT_MS);

  return fetch(RELATORIO_ESTRESSE_URL, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
    signal: controle.signal
  })
    .then(function (resposta) {
      return resposta.text().then(function (texto) {
        var corpoJson = null;
        if (texto) {
          try {
            corpoJson = JSON.parse(texto);
          } catch (e) {
            corpoJson = null;
          }
        }
        if (!resposta.ok) {
          var detalhe = (corpoJson && (corpoJson.erro || corpoJson.mensagem)) || texto || ("HTTP " + resposta.status);
          var statusErro = resposta.status === 400 ? 400 : 502;
          return res.status(statusErro).send(detalhe);
        }
        return res.status(200).json(corpoJson || {
          ok: true,
          mensagem: "Relatório enviado para o canal #relatorio-estresse no Slack."
        });
      });
    })
    .catch(function (erro) {
      console.error("Erro ao acionar o Coleta_metricas.py para enviar relatório ao Slack:", erro && erro.message ? erro.message : erro);
      if (erro && erro.name === "AbortError") {
        return res.status(502).send("Tempo limite excedido ao aguardar o envio do relatório pelo Coleta_metricas.py.");
      }
      return res.status(502).send(
        "Não foi possível conectar ao bot do Coleta_metricas.py (" + RELATORIO_ESTRESSE_URL + "). Verifique se o Coleta_metricas.py está em execução."
      );
    })
    .finally(function () {
      clearTimeout(limite);
    });
}

module.exports = {
  listar,
  listarModelos,
  dashboard,
  listarLimites,
  salvarLimites,
  obterPerfilCapacidadeServidor,
  salvarPerfilCapacidadeServidor,
  listarLocalidades,
  validarNumeroSerie,
  cadastrar,
  salvarModelo,
  deletar,
  enviarRelatorioSimuladorSlack
};
