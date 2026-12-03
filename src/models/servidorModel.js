var database = require("../database/config");

var metricasMonitoradas = [
  { tipo: "CPU", nome: "Processador" },
  { tipo: "Memoria", nome: "Memória RAM" },
  { tipo: "Disco", nome: "Disco Principal" }
];

var limitesPadraoPorResponsabilidade = {
  Armazenamento: {
    CPU: [80, 90],
    Memoria: [80, 90],
    Disco: [85, 95]
  },
  "Processamento de IA": {
    CPU: [85, 95],
    Memoria: [90, 97],
    Disco: [80, 90]
  },
  NVR: {
    CPU: [80, 90],
    Memoria: [85, 95],
    Disco: [85, 95]
  },
  "Gateway de Streaming": {
    CPU: [75, 90],
    Memoria: [80, 90],
    Disco: [80, 90]
  }
};

function obterIdAlerta(transacao, criticidade) {
  return transacao.executar(`
    SELECT id
    FROM alerta
    WHERE nivel = ? AND status = 'ABERTO'
    ORDER BY id
    LIMIT 1
    FOR UPDATE;
  `, [criticidade]).then(function (alertas) {
    if (alertas.length) return alertas[0].id;
    return transacao.executar(
      "INSERT INTO alerta (nivel, status) VALUES (?, 'ABERTO');",
      [criticidade]
    ).then(function (resultado) {
      return resultado.insertId;
    });
  });
}

function inserirFaixasPadrao(transacao, idComponente, limites) {
  var inicioAlerta = limites[0];
  var inicioCritico = limites[1];
  var faixas = [
    { minimo: 0, maximo: inicioAlerta - 0.01, criticidade: "MEDIO" },
    { minimo: inicioAlerta, maximo: inicioCritico - 0.01, criticidade: "ALTO" },
    { minimo: inicioCritico, maximo: 100, criticidade: "CRITICO" }
  ];

  return faixas.reduce(function (promessa, faixa) {
    return promessa.then(function () {
      return obterIdAlerta(transacao, faixa.criticidade)
        .then(function (idAlerta) {
          return transacao.executar(`
            INSERT INTO parametro_limite
              (valor_minimo, valor_maximo, criticidade, id_componente, alertaId, ativo)
            VALUES (?, ?, ?, ?, ?, 1);
          `, [
            faixa.minimo,
            faixa.maximo,
            faixa.criticidade,
            idComponente,
            idAlerta
          ]);
        });
    });
  }, Promise.resolve());
}

function criarMonitoramentoPadrao(transacao, idServidor, responsabilidade) {
  var perfil = limitesPadraoPorResponsabilidade[responsabilidade];
  if (!perfil) {
    var erroResponsabilidade = new Error("Não há perfil padrão para esta responsabilidade.");
    erroResponsabilidade.code = "PERFIL_NAO_ENCONTRADO";
    return Promise.reject(erroResponsabilidade);
  }

  return metricasMonitoradas.reduce(function (promessa, metrica) {
    return promessa.then(function () {
      return transacao.executar(`
        INSERT INTO tipo_componente (nome)
        VALUES (?)
        ON DUPLICATE KEY UPDATE id = LAST_INSERT_ID(id);
      `, [metrica.tipo]).then(function (tipos) {
        return transacao.executar(`
          INSERT INTO componente
            (nome, unidade_medida, status, id_servidor, id_tipo)
          VALUES (?, '%', 'ATIVO', ?, ?);
        `, [metrica.nome, idServidor, tipos.insertId]).then(function (componente) {
          return inserirFaixasPadrao(
            transacao,
            componente.insertId,
            perfil[metrica.tipo]
          );
        });
      });
    });
  }, Promise.resolve());
}

function listar(empresa) {
  var instrucaoSql = `
        SELECT
          servidor.id,
          equipamento.numero_serie,
          servidor.hostname,
          servidor.ip,
          equipamento.mac_address,
          servidor.responsabilidade,
          servidor.id_modelo_servidor,
          modelo_servidor.fabricante AS modelo_fabricante,
          modelo_servidor.modelo AS modelo_nome,
          modelo_servidor.canais_video AS modelo_canais_video,
          servidor.sistema_operacional,
          servidor.versao_so,
          CASE
            WHEN servidor.status = 'MANUTENCAO' THEN 'MANUTENCAO'
            WHEN EXISTS (
              SELECT 1
              FROM componente componente_recente
              JOIN captura captura_recente
                ON captura_recente.id_componente = componente_recente.id
              WHERE componente_recente.id_servidor = servidor.id
                AND captura_recente.criado_em >= DATE_SUB(CURRENT_TIMESTAMP, INTERVAL 60 MINUTE)
              ) THEN 'ONLINE'
            WHEN servidor.criado_em <= DATE_SUB(CURRENT_TIMESTAMP, INTERVAL 60 MINUTE) THEN 'OFFLINE'
            ELSE servidor.status
          END AS stats,
          empresa.razao_social AS empresa_razao_social,
          CONCAT_WS(' - ',
            CONCAT_WS(', ', NULLIF(localidade.logradouro, ''), NULLIF(localidade.bairro, '')),
            CONCAT(localidade.cidade, '/', localidade.estado)
          ) AS localizacao
        FROM servidor
        JOIN equipamento ON servidor.id_equipamento = equipamento.id
        JOIN localidade ON servidor.id_local = localidade.id
        JOIN empresa ON equipamento.id_empresa = empresa.id
        LEFT JOIN modelo_servidor
          ON modelo_servidor.id = servidor.id_modelo_servidor
        WHERE empresa.razao_social = ?
        ORDER BY hostname;
        `;

  return database.executar(instrucaoSql, [empresa]);
}

function calcularMediana(valores) {
  var ordenados = valores.slice().sort(function (a, b) {
    return a - b;
  });
  var meio = Math.floor(ordenados.length / 2);

  if (ordenados.length % 2) return ordenados[meio];
  return (ordenados[meio - 1] + ordenados[meio]) / 2;
}

function agruparLatenciasPorPeriodo(linhas) {
  var valoresPorPeriodo = {};

  linhas.forEach(function (linha) {
    var valor = Number(linha.valor);
    if (!Number.isFinite(valor)) return;

    var periodo = linha.periodo;
    if (!valoresPorPeriodo[periodo]) valoresPorPeriodo[periodo] = [];
    valoresPorPeriodo[periodo].push(valor);
  });

  return Object.keys(valoresPorPeriodo).sort().map(function (periodo) {
    return {
      valor: calcularMediana(valoresPorPeriodo[periodo]),
      criado_em: periodo,
      unidade_medida: "ms"
    };
  });
}

function obterDadosRede(empresa, idServidor, intervaloMinutos) {
  var inicioJanela = `
    DATE_SUB(
      TIMESTAMP(DATE(CURRENT_TIMESTAMP))
        + INTERVAL (
          FLOOR(TIME_TO_SEC(TIME(CURRENT_TIMESTAMP)) / (? * 60)) * ?
        ) MINUTE,
      INTERVAL (? * 23) MINUTE
    )
  `;
  var instrucaoPicoJitter = `
    SELECT
      captura.valor AS pico_jitter,
      parametro_limite.criticidade AS criticidade_jitter,
      (
        SELECT MIN(limite_critico.valor_minimo)
        FROM parametro_limite limite_critico
        WHERE limite_critico.id_componente = componente.id
          AND limite_critico.criticidade = 'CRITICO'
          AND limite_critico.ativo = 1
      ) AS limite_critico_jitter
    FROM captura
    JOIN componente ON captura.id_componente = componente.id
    JOIN tipo_componente ON componente.id_tipo = tipo_componente.id
    JOIN servidor ON componente.id_servidor = servidor.id
    JOIN equipamento ON servidor.id_equipamento = equipamento.id
    JOIN empresa ON equipamento.id_empresa = empresa.id
    JOIN parametro_limite ON captura.parametroId = parametro_limite.id
    WHERE empresa.razao_social = ?
      AND servidor.id = ?
      AND componente.status = 'ATIVO'
      AND tipo_componente.nome = 'REDE'
      AND componente.nome = 'Jitter'
      AND captura.criado_em >= ${inicioJanela}
      AND captura.criado_em <= CURRENT_TIMESTAMP
    ORDER BY captura.valor DESC, captura.criado_em DESC, captura.id DESC
    LIMIT 1;
  `;
  var instrucaoLatencia = `
    SELECT
      captura.valor,
      DATE_FORMAT(
        TIMESTAMP(DATE(captura.criado_em))
          + INTERVAL (
            FLOOR(TIME_TO_SEC(TIME(captura.criado_em)) / (? * 60)) * ?
          ) MINUTE,
        '%Y-%m-%d %H:%i:00'
      ) AS periodo
    FROM captura
    JOIN componente ON captura.id_componente = componente.id
    JOIN tipo_componente ON componente.id_tipo = tipo_componente.id
    JOIN servidor ON componente.id_servidor = servidor.id
    JOIN equipamento ON servidor.id_equipamento = equipamento.id
    JOIN empresa ON equipamento.id_empresa = empresa.id
    WHERE empresa.razao_social = ?
      AND servidor.id = ?
      AND componente.status = 'ATIVO'
      AND tipo_componente.nome = 'REDE'
      AND componente.nome = 'Latência'
      AND captura.criado_em >= ${inicioJanela}
      AND captura.criado_em <= CURRENT_TIMESTAMP
    ORDER BY periodo, captura.criado_em, captura.id;
  `;
  var instrucaoHistoricoJitter = `
    SELECT
      captura.valor,
      DATE_FORMAT(captura.criado_em, '%Y-%m-%d %H:%i:%s') AS criado_em
    FROM captura
    JOIN componente ON captura.id_componente = componente.id
    JOIN tipo_componente ON componente.id_tipo = tipo_componente.id
    JOIN servidor ON componente.id_servidor = servidor.id
    JOIN equipamento ON servidor.id_equipamento = equipamento.id
    JOIN empresa ON equipamento.id_empresa = empresa.id
    WHERE empresa.razao_social = ?
      AND servidor.id = ?
      AND componente.status = 'ATIVO'
      AND tipo_componente.nome = 'REDE'
      AND componente.nome = 'Jitter'
      AND captura.criado_em >= DATE_SUB(CURRENT_TIMESTAMP, INTERVAL 48 HOUR)
      AND captura.criado_em <= CURRENT_TIMESTAMP
    ORDER BY captura.criado_em, captura.id;
  `;
  return Promise.all([
    database.executar(instrucaoPicoJitter, [
      empresa,
      idServidor,
      intervaloMinutos,
      intervaloMinutos,
      intervaloMinutos
    ]),
    database.executar(instrucaoLatencia, [
      intervaloMinutos,
      intervaloMinutos,
      empresa,
      idServidor,
      intervaloMinutos,
      intervaloMinutos,
      intervaloMinutos
    ]),
    database.executar(instrucaoHistoricoJitter, [empresa, idServidor])
  ]).then(function (resultados) {
    var pico = resultados[0][0] || null;
    return {
      pico_jitter: pico ? Number(pico.pico_jitter) : null,
      criticidade_jitter: pico ? pico.criticidade_jitter : null,
      limite_critico_jitter: !pico || pico.limite_critico_jitter === null
        ? null
        : Number(pico.limite_critico_jitter),
      historico_latencia: agruparLatenciasPorPeriodo(resultados[1]),
      historico_jitter: resultados[2].map(function (leitura) {
        var valor = Number(leitura.valor);
        return {
          valor: valor,
          pico_hora: valor,
          criado_em: leitura.criado_em,
          unidade_medida: "ms"
        };
      })
    };
  });
}

function listarModelos(responsabilidade) {
  var instrucaoSql = `
    SELECT id, fabricante, modelo, responsabilidade, canais_video,
      cpu_cores_total, ram_total_gb, armazenamento_total_tb,
      rede_rx_mbps, rede_tx_mbps, gpu_total_tflops,
      fonte_especificacao, url_fonte
    FROM modelo_servidor
    WHERE ativo = 1
      AND (? IS NULL OR responsabilidade = ?)
    ORDER BY fabricante, canais_video DESC, modelo;
  `;

  return database.executar(instrucaoSql, [responsabilidade || null, responsabilidade || null])
    .then(function (modelos) {
      return modelos.map(function (modelo) {
        [
          "id",
          "canais_video",
          "cpu_cores_total",
          "ram_total_gb",
          "armazenamento_total_tb",
          "rede_rx_mbps",
          "rede_tx_mbps",
          "gpu_total_tflops"
        ].forEach(function (campo) {
          modelo[campo] = modelo[campo] === null || modelo[campo] === undefined
            ? null
            : Number(modelo[campo]);
        });
        return modelo;
      });
    });
}

function obterModelo(idModelo) {
  return database.executar(`
    SELECT id, fabricante, modelo, responsabilidade, canais_video,
      cpu_cores_total, ram_total_gb, armazenamento_total_tb,
      rede_rx_mbps, rede_tx_mbps, gpu_total_tflops,
      fonte_especificacao, url_fonte
    FROM modelo_servidor
    WHERE id = ? AND ativo = 1;
  `, [idModelo]).then(function (modelos) {
    if (!modelos.length) return null;
    var modelo = modelos[0];
    [
      "id",
      "canais_video",
      "cpu_cores_total",
      "ram_total_gb",
      "armazenamento_total_tb",
      "rede_rx_mbps",
      "rede_tx_mbps",
      "gpu_total_tflops"
    ].forEach(function (campo) {
      modelo[campo] = modelo[campo] === null || modelo[campo] === undefined
        ? null
        : Number(modelo[campo]);
    });
    return modelo;
  });
}

function obterDadosDashboard(empresa, idServidor, tipoComponente, intervaloMinutos) {
  var instrucaoServidores = `
    SELECT
      servidor.id AS id_servidor,
      servidor.hostname,
      servidor.ip,
      servidor.responsabilidade,
      CASE
        WHEN servidor.status = 'MANUTENCAO' THEN 'MANUTENCAO'
        WHEN EXISTS (
          SELECT 1
          FROM componente componente_recente
          JOIN captura captura_recente
            ON captura_recente.id_componente = componente_recente.id
          WHERE componente_recente.id_servidor = servidor.id
            AND captura_recente.criado_em >= DATE_SUB(CURRENT_TIMESTAMP, INTERVAL 60 MINUTE)
        ) THEN 'ONLINE'
        WHEN servidor.criado_em <= DATE_SUB(CURRENT_TIMESTAMP, INTERVAL 60 MINUTE) THEN 'OFFLINE'
        ELSE servidor.status
      END AS status_servidor,
      servidor.ultima_comunicacao,
      CONCAT_WS(' - ', localidade.bairro, CONCAT(localidade.cidade, '/', localidade.estado)) AS localizacao,
      componente.id AS id_componente,
      componente.nome AS nome_componente,
      componente.unidade_medida,
      tipo_componente.nome AS tipo_componente,
      captura_atual.valor,
      DATE_FORMAT(captura_atual.criado_em, '%Y-%m-%d %H:%i:%s') AS captura_criada_em,
      parametro_limite.valor_minimo,
      parametro_limite.valor_maximo,
      parametro_limite.criticidade,
      (
        SELECT MIN(limite_critico.valor_minimo)
        FROM parametro_limite limite_critico
        WHERE limite_critico.id_componente = componente.id
          AND limite_critico.criticidade = 'CRITICO'
          AND limite_critico.ativo = 1
      ) AS limite_critico,
      alerta.nivel AS nivel_alerta,
      alerta.status AS status_alerta
    FROM servidor
    JOIN equipamento ON servidor.id_equipamento = equipamento.id
    JOIN empresa ON equipamento.id_empresa = empresa.id
    LEFT JOIN localidade ON servidor.id_local = localidade.id
    LEFT JOIN componente
      ON componente.id_servidor = servidor.id
      AND componente.status = 'ATIVO'
    LEFT JOIN tipo_componente ON componente.id_tipo = tipo_componente.id
    LEFT JOIN captura captura_atual
      ON captura_atual.id = (
        SELECT captura_recente.id
        FROM captura captura_recente
        WHERE captura_recente.id_componente = componente.id
        ORDER BY captura_recente.criado_em DESC, captura_recente.id DESC
        LIMIT 1
      )
    LEFT JOIN parametro_limite ON captura_atual.parametroId = parametro_limite.id
    LEFT JOIN alerta ON parametro_limite.alertaId = alerta.id
    WHERE empresa.razao_social = ?
    ORDER BY servidor.hostname, componente.id;
  `;

  return database.executar(instrucaoServidores, [empresa])
    .then(function (linhas) {
      var servidoresPorId = {};

      linhas.forEach(function (linha) {
        var chave = String(linha.id_servidor);
        if (!servidoresPorId[chave]) {
          servidoresPorId[chave] = {
            id: linha.id_servidor,
            hostname: linha.hostname,
            ip: linha.ip,
            responsabilidade: linha.responsabilidade,
            status: linha.status_servidor,
            ultima_comunicacao: linha.ultima_comunicacao,
            localizacao: linha.localizacao,
            metricas: []
          };
        }

        if (linha.id_componente === null) return;
        servidoresPorId[chave].metricas.push({
          id: linha.id_componente,
          nome: linha.nome_componente,
          tipo: linha.tipo_componente,
          unidade_medida: linha.unidade_medida,
          valor: linha.valor === null ? null : Number(linha.valor),
          criado_em: linha.captura_criada_em,
          valor_minimo: linha.valor_minimo === null ? null : Number(linha.valor_minimo),
          valor_maximo: linha.valor_maximo === null ? null : Number(linha.valor_maximo),
          limite_critico: linha.limite_critico === null ? null : Number(linha.limite_critico),
          criticidade: linha.criticidade,
          nivel_alerta: linha.nivel_alerta,
          status_alerta: linha.status_alerta
        });
      });

      var servidores = Object.keys(servidoresPorId).map(function (id) {
        return servidoresPorId[id];
      });
      if (!idServidor || !tipoComponente
        || !servidoresPorId[String(idServidor)]) {
        return { servidores: servidores, historico: [], rede: null };
      }

      if (tipoComponente === "REDE") {
        return obterDadosRede(empresa, idServidor, intervaloMinutos)
          .then(function (rede) {
            return {
              servidores: servidores,
              historico: rede.historico_jitter,
              rede: rede
            };
          });
      }

      var instrucaoHistorico = `
        SELECT
          AVG(captura.valor) AS valor,
          MAX(captura.valor) AS pico_hora,
          DATE_FORMAT(
            TIMESTAMP(DATE(MIN(captura.criado_em)))
              + INTERVAL (
                FLOOR(TIME_TO_SEC(TIME(MIN(captura.criado_em))) / (? * 60)) * ?
              ) MINUTE,
            '%Y-%m-%d %H:%i:%s'
          ) AS criado_em,
          componente.unidade_medida
        FROM captura
        JOIN componente ON captura.id_componente = componente.id
        JOIN tipo_componente ON componente.id_tipo = tipo_componente.id
        JOIN servidor ON componente.id_servidor = servidor.id
        JOIN equipamento ON servidor.id_equipamento = equipamento.id
        JOIN empresa ON equipamento.id_empresa = empresa.id
        WHERE empresa.razao_social = ?
          AND servidor.id = ?
          AND tipo_componente.nome = ?
          AND captura.criado_em >= DATE_SUB(CURRENT_TIMESTAMP, INTERVAL 48 HOUR)
        GROUP BY
          componente.id,
          DATE(captura.criado_em),
          FLOOR(TIME_TO_SEC(TIME(captura.criado_em)) / (? * 60))
        ORDER BY DATE(captura.criado_em) DESC, criado_em DESC;
      `;

      return database.executar(instrucaoHistorico, [
        intervaloMinutos,
        intervaloMinutos,
        empresa,
        idServidor,
        tipoComponente,
        intervaloMinutos
      ])
        .then(function (historico) {
          return {
            servidores: servidores,
            rede: null,
            historico: historico.map(function (leitura) {
              return {
                valor: Number(leitura.valor),
                pico_hora: Number(leitura.pico_hora),
                criado_em: leitura.criado_em,
                unidade_medida: leitura.unidade_medida
              };
            })
          };
        });
    });
}

function listarLocalidades(empresa) {
  var instrucaoSql = `
      SELECT id, nome
      FROM vwListarLocalidades
      WHERE empresa_razao_social = ?
      ORDER BY nome;
`;

  return database.executar(instrucaoSql, [empresa]);
}

function validarNumeroSerie(numeroSerie, empresa) {
 var instrucaoSql = `
    SELECT id_equipamento, numero_serie, mac_address
    FROM vwValidarNumeroSerie
    WHERE numero_serie = ?
    AND empresa_razao_social = ?
    LIMIT 1;
`;

  return database.executar(instrucaoSql, [numeroSerie, empresa])
    .then(function (resultado) {
      return resultado[0] || null;
    });
}

function cadastrar(dados) {
  var instrucaoSql = `
    INSERT INTO servidor
      (id_equipamento, hostname, ip, sistema_operacional,
       versao_so, responsabilidade, id_local, id_modelo_servidor)
    SELECT equipamento.id, ?, ?, ?, ?, ?, localidade.id, modelo_servidor.id
    FROM equipamento
    JOIN empresa ON equipamento.id_empresa = empresa.id
    JOIN localidade ON localidade.id = ? AND localidade.id = empresa.localidadeId
    LEFT JOIN modelo_servidor
      ON modelo_servidor.id = ?
      AND modelo_servidor.responsabilidade = ?
      AND modelo_servidor.ativo = 1
    WHERE equipamento.numero_serie = ?
      AND empresa.razao_social = ?
      AND NOT EXISTS (
        SELECT 1 FROM servidor
        WHERE servidor.id_equipamento = equipamento.id
      )
      AND (? <> 'NVR' OR modelo_servidor.id IS NOT NULL);`;

  return database.executarTransacao(function (transacao) {
    return transacao.executar(instrucaoSql, [
      dados.hostname,
      dados.ip,
      dados.sistemaOperacional,
      dados.versaoSo,
      dados.responsabilidade,
      dados.idLocal,
      dados.idModelo,
      dados.responsabilidade,
      dados.numeroSerie,
      dados.empresa,
      dados.responsabilidade
    ]).then(function (resultado) {
      if (resultado.affectedRows === 0) return resultado;
      return criarMonitoramentoPadrao(
        transacao,
        resultado.insertId,
        dados.responsabilidade
      ).then(function () {
        return resultado;
      });
    });
  });
}

function salvarModelo(empresa, idServidor, idModelo) {
  return database.executarTransacao(function (transacao) {
    return transacao.executar(`
      SELECT servidor.id
      FROM servidor
      JOIN equipamento ON servidor.id_equipamento = equipamento.id
      JOIN empresa ON equipamento.id_empresa = empresa.id
      WHERE servidor.id = ?
        AND servidor.responsabilidade = 'NVR'
        AND empresa.razao_social = ?
      FOR UPDATE;
    `, [idServidor, empresa]).then(function (servidores) {
      if (!servidores.length) {
        var erroServidor = new Error("Servidor NVR não encontrado nesta empresa.");
        erroServidor.code = "SERVIDOR_NAO_ENCONTRADO";
        throw erroServidor;
      }

      return transacao.executar(`
        UPDATE servidor
        SET id_modelo_servidor = ?
        WHERE id = ?;
      `, [idModelo, idServidor]);
    });
  });
}

function listarLimites(empresa, idServidor) {
  var instrucaoSql = `
    SELECT
      servidor.id AS id_servidor,
      servidor.hostname,
      tipo_componente.nome AS tipo,
      MAX(CASE WHEN parametro_limite.criticidade = 'ALTO'
        THEN parametro_limite.valor_minimo END) AS inicio_alerta,
      MAX(CASE WHEN parametro_limite.criticidade = 'CRITICO'
        THEN parametro_limite.valor_minimo END) AS inicio_critico
    FROM servidor
    JOIN equipamento ON servidor.id_equipamento = equipamento.id
    JOIN empresa ON equipamento.id_empresa = empresa.id
    LEFT JOIN componente
      ON componente.id_servidor = servidor.id
      AND componente.status = 'ATIVO'
    LEFT JOIN tipo_componente ON componente.id_tipo = tipo_componente.id
    LEFT JOIN parametro_limite
      ON parametro_limite.id_componente = componente.id
      AND parametro_limite.ativo = 1
    WHERE empresa.razao_social = ? AND servidor.id = ?
    GROUP BY servidor.id, servidor.hostname, componente.id, tipo_componente.nome
    ORDER BY FIELD(tipo_componente.nome, 'CPU', 'Memoria', 'Disco');
  `;

  return database.executar(instrucaoSql, [empresa, idServidor])
    .then(function (linhas) {
      if (!linhas.length) return null;
      return {
        id_servidor: linhas[0].id_servidor,
        hostname: linhas[0].hostname,
        metricas: linhas.filter(function (linha) {
          return linha.tipo !== null;
        }).map(function (linha) {
          return {
            tipo: linha.tipo,
            inicio_alerta: linha.inicio_alerta === null
              ? null
              : Number(linha.inicio_alerta),
            inicio_critico: linha.inicio_critico === null
              ? null
              : Number(linha.inicio_critico)
          };
        })
      };
    });
}

function salvarLimites(empresa, idServidor, limites) {
  return database.executarTransacao(function (transacao) {
    return transacao.executar(`
      SELECT servidor.id
      FROM servidor
      JOIN equipamento ON servidor.id_equipamento = equipamento.id
      JOIN empresa ON equipamento.id_empresa = empresa.id
      WHERE empresa.razao_social = ? AND servidor.id = ?
      FOR UPDATE;
    `, [empresa, idServidor]).then(function (servidores) {
      if (!servidores.length) {
        var erroServidor = new Error("Servidor não encontrado nesta empresa.");
        erroServidor.code = "SERVIDOR_NAO_ENCONTRADO";
        throw erroServidor;
      }

      return transacao.executar(`
        SELECT componente.id, tipo_componente.nome AS tipo
        FROM componente
        JOIN tipo_componente ON componente.id_tipo = tipo_componente.id
        WHERE componente.id_servidor = ?
          AND componente.status = 'ATIVO'
          AND tipo_componente.nome IN ('CPU', 'Memoria', 'Disco')
        FOR UPDATE;
      `, [idServidor]).then(function (componentes) {
        var componentesPorTipo = {};
        componentes.forEach(function (componente) {
          if (componentesPorTipo[componente.tipo]) {
            var erroDuplicado = new Error("Há componentes duplicados para " + componente.tipo + ".");
            erroDuplicado.code = "COMPONENTE_DUPLICADO";
            throw erroDuplicado;
          }
          componentesPorTipo[componente.tipo] = componente.id;
        });

        var faltantes = metricasMonitoradas.filter(function (metrica) {
          return !componentesPorTipo[metrica.tipo];
        });
        if (faltantes.length) {
          var erroComponente = new Error("Componentes de monitoramento ainda não foram configurados.");
          erroComponente.code = "COMPONENTES_NAO_CONFIGURADOS";
          throw erroComponente;
        }

        return limites.reduce(function (promessa, limite) {
          return promessa.then(function () {
            var idComponente = componentesPorTipo[limite.tipo];
            var faixas = [
              {
                minimo: 0,
                maximo: Number((limite.inicio_alerta - 0.01).toFixed(2)),
                criticidade: "MEDIO"
              },
              {
                minimo: limite.inicio_alerta,
                maximo: Number((limite.inicio_critico - 0.01).toFixed(2)),
                criticidade: "ALTO"
              },
              {
                minimo: limite.inicio_critico,
                maximo: 100,
                criticidade: "CRITICO"
              }
            ];

            return transacao.executar(`
              UPDATE parametro_limite
              SET ativo = 0
              WHERE id_componente = ? AND ativo = 1;
            `, [idComponente]).then(function () {
              return faixas.reduce(function (promessaFaixa, faixa) {
                return promessaFaixa.then(function () {
                  return obterIdAlerta(transacao, faixa.criticidade)
                    .then(function (idAlerta) {
                      return transacao.executar(`
                        INSERT INTO parametro_limite
                          (valor_minimo, valor_maximo, criticidade, id_componente, alertaId, ativo)
                        VALUES (?, ?, ?, ?, ?, 1);
                      `, [
                        faixa.minimo,
                        faixa.maximo,
                        faixa.criticidade,
                        idComponente,
                        idAlerta
                      ]);
                    });
                });
              }, Promise.resolve());
            });
          });
        }, Promise.resolve());
      });
    });
  });
}

function deletar(id, empresa) {
  var instrucaoSql = `
    DELETE servidor
    FROM servidor
    JOIN equipamento ON servidor.id_equipamento = equipamento.id
    JOIN empresa ON equipamento.id_empresa = empresa.id
    WHERE servidor.id = ? AND empresa.razao_social = ?;`;

  return database.executar(instrucaoSql, [id, empresa]);
}

var camposConfiguracaoCapacidade = [
  "cameras_base",
  "operadores_base",
  "percentual_operadores_ativos",
  "streams_por_operador",
  "cpu_cores_total",
  "cpu_cores_por_camera",
  "cpu_cores_por_operador",
  "ram_total_gb",
  "ram_gb_por_camera",
  "ram_gb_por_operador",
  "armazenamento_total_tb",
  "bitrate_mbps_por_camera",
  "retencao_dias",
  "rede_rx_mbps",
  "rede_tx_mbps",
  "overhead_rede_pct",
  "margem_seguranca_pct",
  "gpu_uso_atual_pct",
  "gpu_total_tflops",
  "gpu_tflops_por_camera",
  "gpu_tflops_por_operador",
  "ia_pessoas_por_minuto_atual",
  "ia_pessoas_por_minuto_capacidade",
  "ia_cpu_cores_por_100_pessoas_min",
  "ia_ram_gb_por_100_pessoas_min",
  "ia_armazenamento_gb_dia_por_100_pessoas_min",
  "ia_retencao_dias",
  "fonte_benchmark"
];

var camposCapacidadeFisica = [
  "cpu_cores_total",
  "ram_total_gb",
  "armazenamento_total_tb",
  "rede_rx_mbps",
  "rede_tx_mbps",
  "gpu_total_tflops"
];

function obterPerfilCapacidadeServidor(empresa, idServidor) {
  var camposSelecionados = camposConfiguracaoCapacidade.map(function (campo) {
    return camposCapacidadeFisica.includes(campo)
      ? "COALESCE(perfil." + campo + ", padrao." + campo + ", modelo." + campo + ") AS " + campo
      : "COALESCE(perfil." + campo + ", padrao." + campo + ") AS " + campo;
  });
  var instrucaoSql = `
    SELECT servidor.id AS id_servidor,
      servidor.hostname,
      servidor.responsabilidade,
      modelo.id AS id_modelo_servidor,
      modelo.fabricante,
      modelo.modelo,
      modelo.canais_video,
      modelo.fonte_especificacao,
      perfil.id_servidor AS id_configuracao,
      padrao.id_modelo_servidor AS id_padrao_modelo,
      ${camposSelecionados.join(", ")}
    FROM servidor
    JOIN equipamento ON equipamento.id = servidor.id_equipamento
    JOIN empresa ON empresa.razao_social = ?
    LEFT JOIN modelo_servidor modelo
      ON modelo.id = servidor.id_modelo_servidor
      AND modelo.ativo = 1
    LEFT JOIN simulador_perfil_capacidade_servidor perfil
      ON perfil.id_empresa = empresa.id
      AND perfil.id_servidor = servidor.id
    LEFT JOIN simulador_perfil_capacidade_padrao_modelo padrao
      ON padrao.id_modelo_servidor = modelo.id
    WHERE servidor.id = ?
      AND (
        servidor.responsabilidade = 'Processamento de IA'
        OR (
          servidor.responsabilidade = 'NVR'
          AND modelo.id IS NOT NULL
          AND modelo.responsabilidade = 'NVR'
        )
      )
      AND equipamento.id_empresa = empresa.id;
  `;

  return database.executar(instrucaoSql, [empresa, idServidor])
    .then(function (linhas) {
      if (!linhas.length) return null;

      var configuracao = {};
      camposConfiguracaoCapacidade.forEach(function (campo) {
        var valor = linhas[0][campo];
        configuracao[campo] = valor === null || valor === undefined
          ? null
          : campo === "fonte_benchmark"
            ? String(valor)
            : Number(valor);
      });

      return {
        id_servidor: Number(linhas[0].id_servidor),
        hostname: linhas[0].hostname,
        responsabilidade: linhas[0].responsabilidade,
        id_modelo_servidor: linhas[0].id_modelo_servidor === null
          ? null
          : Number(linhas[0].id_modelo_servidor),
        fabricante: linhas[0].fabricante,
        modelo: linhas[0].modelo,
        canais_video: linhas[0].canais_video === null
          ? null
          : Number(linhas[0].canais_video),
        perfil_configurado: linhas[0].id_configuracao !== null
          || linhas[0].id_padrao_modelo !== null,
        perfil_origem: linhas[0].id_configuracao !== null
          ? "servidor"
          : linhas[0].id_padrao_modelo !== null
            ? "modelo"
            : null,
        configuracao
      };
    });
}

function salvarPerfilCapacidadeServidor(empresa, idServidor, configuracao) {
  var colunas = ["id_empresa", "id_servidor"].concat(camposConfiguracaoCapacidade);
  var placeholders = colunas.map(function () { return "?"; }).join(", ");
  var atualizacoes = camposConfiguracaoCapacidade.map(function (campo) {
    return campo + " = VALUES(" + campo + ")";
  }).join(", ");

  return database.executarTransacao(function (transacao) {
    return transacao.executar(`
      SELECT empresa.id AS id_empresa, servidor.id AS id_servidor
      FROM servidor
      JOIN equipamento ON equipamento.id = servidor.id_equipamento
      JOIN empresa ON empresa.id = equipamento.id_empresa
      LEFT JOIN modelo_servidor modelo
        ON modelo.id = servidor.id_modelo_servidor
        AND modelo.ativo = 1
      WHERE servidor.id = ?
        AND (
          (
            servidor.responsabilidade = 'NVR'
            AND modelo.id IS NOT NULL
            AND modelo.responsabilidade = 'NVR'
          )
          OR (
            servidor.responsabilidade = 'Processamento de IA'
            AND (modelo.id IS NULL OR modelo.responsabilidade = 'Processamento de IA')
          )
        )
        AND empresa.razao_social = ?
      FOR UPDATE;
    `, [idServidor, empresa]).then(function (servidores) {
      if (!servidores.length) {
        var erro = new Error("Servidor não encontrado nesta empresa ou não elegível para o perfil de capacidade.");
        erro.code = "SERVIDOR_NAO_ENCONTRADO";
        throw erro;
      }

      var valores = [
        Number(servidores[0].id_empresa),
        Number(servidores[0].id_servidor)
      ].concat(camposConfiguracaoCapacidade.map(function (campo) {
        return configuracao[campo];
      }));

      return transacao.executar(`
        INSERT INTO simulador_perfil_capacidade_servidor (${colunas.join(", ")})
        VALUES (${placeholders})
        ON DUPLICATE KEY UPDATE ${atualizacoes};
      `, valores);
    });
  });
}



function listarVisaoGeral(empresa) {
  var instrucaoSql = `
    SELECT *
    FROM vwVisaoGeralOptikus
    WHERE empresa_razao_social = ?
    ORDER BY hostname, tipo_componente, componente;
  `;

  return database.executar(instrucaoSql, [empresa]);
}

function obterVisaoGeralServidor(empresa, idServidor) {
  var instrucaoSql = `
    SELECT *
    FROM vwVisaoGeralOptikus
    WHERE empresa_razao_social = ? AND id_servidor = ?
    ORDER BY tipo_componente, componente;
  `;

  return database.executar(instrucaoSql, [empresa, idServidor])
    .then(function (linhas) {
      if (!linhas.length) return null;

      var base = linhas[0];

      return {
        id_servidor: base.id_servidor,
        hostname: base.hostname,
        ip: base.ip,
        sistema_operacional: base.sistema_operacional,
        versao_so: base.versao_so,
        responsabilidade: base.responsabilidade,
        status_cadastrado: base.status_cadastrado,
        status_real: base.status_real,
        ultima_comunicacao: base.ultima_comunicacao,
        numero_serie: base.numero_serie,
        mac_address: base.mac_address,
        localizacao: base.localizacao,
        empresa: {
          id: base.id_empresa,
          razao_social: base.empresa_razao_social,
          cnpj: base.empresa_cnpj,
          status: base.empresa_status
        },
        componentes: linhas
          .filter(function (linha) {
            return linha.id_componente !== null;
          })
          .map(function (linha) {
            return {
              id_componente: linha.id_componente,
              componente: linha.componente,
              tipo: linha.tipo_componente,
              fabricante: linha.fabricante,
              modelo: linha.modelo,
              capacidade: linha.capacidade === null ? null : Number(linha.capacidade),
              unidade_medida: linha.unidade_medida,
              status: linha.componente_status,
              ultima_captura: {
                id: linha.id_captura,
                valor: linha.valor_ultima_captura === null
                  ? null
                  : Number(linha.valor_ultima_captura),
                data: linha.data_ultima_captura,
                criticidade: linha.criticidade,
                nivel_alerta: linha.nivel_alerta,
                status_alerta: linha.status_alerta
              },
              limites: {
                inicio_alto: linha.inicio_alto === null ? null : Number(linha.inicio_alto),
                inicio_critico: linha.inicio_critico === null ? null : Number(linha.inicio_critico)
              },
              ultimas_24h: {
                media: linha.media_24h === null ? null : Number(linha.media_24h),
                pico: linha.pico_24h === null ? null : Number(linha.pico_24h),
                minimo: linha.minimo_24h === null ? null : Number(linha.minimo_24h),
                qtd_capturas: Number(linha.qtd_capturas_24h),
                qtd_alto: Number(linha.qtd_alto_24h),
                qtd_critico: Number(linha.qtd_critico_24h)
              }
            };
          })
      };
    });
}


module.exports = {
  listar,
  listarModelos,
  obterModelo,
  obterDadosDashboard,
  listarLocalidades,
  validarNumeroSerie,
  listarLimites,
  salvarLimites,
  obterPerfilCapacidadeServidor,
  salvarPerfilCapacidadeServidor,
  cadastrar,
  salvarModelo,
  deletar,
  listarVisaoGera
};
