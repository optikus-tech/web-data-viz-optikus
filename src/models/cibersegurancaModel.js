var database = require("../database/config");

// Janelas de análise aceitas pela tela (minutos).
var JANELAS_PERMITIDAS = [30, 60, 180];
// Servidor sem nenhuma captura nesse intervalo é tratado como sem comunicação
// (mesma regra de 60 minutos usada em servidorModel).
var MINUTOS_SEM_COMUNICACAO = 60;
var META_CONFORMIDADE = 70;
var MESES = ["Jan", "Fev", "Mar", "Abr", "Mai", "Jun", "Jul", "Ago", "Set", "Out", "Nov", "Dez"];

// ---------------------------------------------------------------------------
// Lista de servidores da empresa (abas da tela)
// ---------------------------------------------------------------------------
function listarServidores(empresa) {
  var instrucao = `
    SELECT
      servidor.id,
      servidor.hostname,
      servidor.ip,
      servidor.responsabilidade,
      servidor.status,
      DATE_FORMAT(MAX(captura.criado_em), '%Y-%m-%d %H:%i:%s') AS ultima_captura,
      MAX(captura.criado_em) >= DATE_SUB(CURRENT_TIMESTAMP, INTERVAL ? MINUTE) AS comunicando
    FROM servidor
    JOIN equipamento ON servidor.id_equipamento = equipamento.id
    JOIN empresa ON equipamento.id_empresa = empresa.id
    LEFT JOIN componente
      ON componente.id_servidor = servidor.id
      AND componente.status = 'ATIVO'
    LEFT JOIN captura ON captura.id_componente = componente.id
    WHERE empresa.razao_social = ?
    GROUP BY servidor.id, servidor.hostname, servidor.ip, servidor.responsabilidade, servidor.status
    ORDER BY servidor.hostname;
  `;

  return database.executar(instrucao, [MINUTOS_SEM_COMUNICACAO, empresa])
    .then(function (linhas) {
      return linhas.map(function (linha) {
        return {
          id: linha.id,
          hostname: linha.hostname,
          ip: linha.ip,
          responsabilidade: linha.responsabilidade,
          status: linha.status,
          ultima_captura: linha.ultima_captura,
          comunicando: Number(linha.comunicando) === 1
        };
      });
    });
}

// ---------------------------------------------------------------------------
// Limites de alerta e crítico de cada componente (tabela parametro_limite)
//
// CPU, Memória e Disco: a faixa MEDIO é a faixa normal, então o alerta começa
// em ALTO. Rede: a faixa BAIXO é a normal, então o alerta começa em MEDIO
// (ou em ALTO, quando o componente não tem MEDIO). O crítico é sempre CRITICO.
// Retorna null quando o componente não tem a faixa (ex.: Perda de Pacotes
// não tem faixa de alerta, só crítico).
// ---------------------------------------------------------------------------
function resolverLimites(tipo, minimosPorCriticidade) {
  var alerta = null;
  if (tipo === "REDE") {
    alerta = minimosPorCriticidade.MEDIO !== undefined
      ? minimosPorCriticidade.MEDIO
      : (minimosPorCriticidade.ALTO !== undefined ? minimosPorCriticidade.ALTO : null);
  } else if (minimosPorCriticidade.ALTO !== undefined) {
    alerta = minimosPorCriticidade.ALTO;
  }

  return {
    alerta: alerta,
    critico: minimosPorCriticidade.CRITICO !== undefined ? minimosPorCriticidade.CRITICO : null
  };
}

// ---------------------------------------------------------------------------
// Capturas reais do servidor na janela escolhida + limites de cada componente
// ---------------------------------------------------------------------------
function obterDashboard(empresa, idServidor, janelaMinutos) {
  var instrucaoServidor = `
    SELECT
      servidor.id,
      servidor.hostname,
      servidor.ip,
      servidor.responsabilidade,
      servidor.status,
      DATE_FORMAT(CURRENT_TIMESTAMP, '%Y-%m-%d %H:%i:%s') AS agora
    FROM servidor
    JOIN equipamento ON servidor.id_equipamento = equipamento.id
    JOIN empresa ON equipamento.id_empresa = empresa.id
    WHERE empresa.razao_social = ?
      AND servidor.id = ?;
  `;

  var instrucaoComponentes = `
    SELECT
      componente.id AS id_componente,
      componente.nome,
      componente.unidade_medida,
      tipo_componente.nome AS tipo
    FROM componente
    JOIN tipo_componente ON componente.id_tipo = tipo_componente.id
    WHERE componente.id_servidor = ?
      AND componente.status = 'ATIVO'
    ORDER BY componente.id;
  `;

  return database.executar(instrucaoServidor, [empresa, idServidor])
    .then(function (servidores) {
      var servidor = servidores[0];
      if (!servidor) return null;

      return database.executar(instrucaoComponentes, [idServidor])
        .then(function (componentes) {
          var ids = componentes.map(function (c) { return c.id_componente; });

          if (!ids.length) {
            return montarResposta(servidor, janelaMinutos, componentes, [], [], false);
          }

          var instrucaoLimites = `
            SELECT
              parametro_limite.id_componente,
              parametro_limite.criticidade,
              MIN(parametro_limite.valor_minimo) AS valor_minimo
            FROM parametro_limite
            WHERE parametro_limite.id_componente IN (?)
              AND parametro_limite.ativo = 1
            GROUP BY parametro_limite.id_componente, parametro_limite.criticidade;
          `;

          var instrucaoCapturas = `
            SELECT
              captura.id_componente,
              captura.valor,
              DATE_FORMAT(captura.criado_em, '%Y-%m-%d %H:%i:%s') AS criado_em
            FROM captura
            WHERE captura.id_componente IN (?)
              AND captura.criado_em >= DATE_SUB(CURRENT_TIMESTAMP, INTERVAL ? MINUTE)
              AND captura.criado_em <= CURRENT_TIMESTAMP
            ORDER BY captura.criado_em, captura.id;
          `;

          var instrucaoComunicacao = `
            SELECT COUNT(*) AS total
            FROM captura
            WHERE captura.id_componente IN (?)
              AND captura.criado_em >= DATE_SUB(CURRENT_TIMESTAMP, INTERVAL ? MINUTE);
          `;

          return Promise.all([
            database.executar(instrucaoLimites, [ids]),
            database.executar(instrucaoCapturas, [ids, janelaMinutos]),
            database.executar(instrucaoComunicacao, [ids, MINUTOS_SEM_COMUNICACAO])
          ]).then(function (resultados) {
            var comunicando = Number(resultados[2][0].total) > 0;
            return montarResposta(servidor, janelaMinutos, componentes, resultados[0], resultados[1], comunicando);
          });
        });
    });
}

function montarResposta(servidor, janelaMinutos, componentes, limites, capturas, comunicando) {
  var limitesPorComponente = {};
  limites.forEach(function (linha) {
    var chave = String(linha.id_componente);
    if (!limitesPorComponente[chave]) limitesPorComponente[chave] = {};
    limitesPorComponente[chave][linha.criticidade] = Number(linha.valor_minimo);
  });

  var capturasPorComponente = {};
  capturas.forEach(function (linha) {
    var chave = String(linha.id_componente);
    if (!capturasPorComponente[chave]) capturasPorComponente[chave] = [];
    capturasPorComponente[chave].push({ t: linha.criado_em, v: Number(linha.valor) });
  });

  return {
    servidor: {
      id: servidor.id,
      hostname: servidor.hostname,
      ip: servidor.ip,
      responsabilidade: servidor.responsabilidade,
      status: servidor.status,
      comunicando: comunicando
    },
    janela_min: janelaMinutos,
    consultado_em: servidor.agora,
    componentes: componentes.map(function (c) {
      var limite = resolverLimites(c.tipo, limitesPorComponente[String(c.id_componente)] || {});
      return {
        id: c.id_componente,
        nome: c.nome,
        tipo: c.tipo,
        unidade: c.unidade_medida,
        limite_alerta: limite.alerta,
        limite_critico: limite.critico,
        capturas: capturasPorComponente[String(c.id_componente)] || []
      };
    })
  };
}

// ---------------------------------------------------------------------------
// Análise de segurança: conformidade por domínio, vulnerabilidades abertas por
// mês e risco por zona de rede (tabelas ciber_* de script-ciberseguranca.sql)
// ---------------------------------------------------------------------------
function obterAnalise(empresa) {
  var instrucaoDominios = `
    SELECT ciber_dominio.nome, ciber_dominio.pontuacao
    FROM ciber_dominio
    JOIN empresa ON ciber_dominio.id_empresa = empresa.id
    WHERE empresa.razao_social = ?
    ORDER BY ciber_dominio.ordem;
  `;

  var instrucaoZonas = `
    SELECT ciber_zona_risco.nome, ciber_zona_risco.pontuacao
    FROM ciber_zona_risco
    JOIN empresa ON ciber_zona_risco.id_empresa = empresa.id
    WHERE empresa.razao_social = ?
    ORDER BY ciber_zona_risco.ordem;
  `;

  var instrucaoVulnerabilidades = `
    SELECT
      DATE_FORMAT(ciber_vulnerabilidade.mes, '%Y-%m') AS mes,
      ciber_vulnerabilidade.criticidade,
      ciber_vulnerabilidade.quantidade
    FROM ciber_vulnerabilidade
    JOIN empresa ON ciber_vulnerabilidade.id_empresa = empresa.id
    WHERE empresa.razao_social = ?
    ORDER BY ciber_vulnerabilidade.mes;
  `;

  return Promise.all([
    database.executar(instrucaoDominios, [empresa]),
    database.executar(instrucaoZonas, [empresa]),
    database.executar(instrucaoVulnerabilidades, [empresa])
  ]).then(function (resultados) {
    return {
      meta: META_CONFORMIDADE,
      dominios: resultados[0].map(function (d) { return [d.nome, Number(d.pontuacao)]; }),
      zonas: resultados[1].map(function (z) { return [z.nome, Number(z.pontuacao)]; }),
      vulnMeses: agruparVulnerabilidades(resultados[2])
    };
  });
}

// Pivota as linhas (mês, criticidade, quantidade) nos três vetores do gráfico,
// usando os 6 meses mais recentes que existem na tabela.
function agruparVulnerabilidades(linhas) {
  var meses = [];
  linhas.forEach(function (l) {
    if (meses.indexOf(l.mes) === -1) meses.push(l.mes);
  });
  meses = meses.slice(-6);

  function serie(criticidade) {
    return meses.map(function (mes) {
      var achada = linhas.find(function (l) {
        return l.mes === mes && l.criticidade === criticidade;
      });
      return achada ? Number(achada.quantidade) : 0;
    });
  }

  return {
    meses: meses.map(function (mes) { return MESES[Number(mes.slice(5, 7)) - 1]; }),
    criticas: serie("CRITICA"),
    altas: serie("ALTA"),
    medias: serie("MEDIA")
  };
}

module.exports = {
  JANELAS_PERMITIDAS,
  listarServidores,
  obterDashboard,
  obterAnalise,
  resolverLimites
};
