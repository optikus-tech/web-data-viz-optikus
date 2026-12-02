var database = require("../database/config");

// Intervalos permitidos (em minutos) — cobre 6h / 12h / 24h do front
var intervalosPermitidos = [360, 720, 1440];

function obterDadosDashboardRam(empresa, idServidor, intervaloMinutos) {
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
      captura_atual.valor,
      DATE_FORMAT(captura_atual.criado_em, '%Y-%m-%d %H:%i:%s') AS captura_criada_em,
      parametro_limite.criticidade,
      (
        SELECT MIN(limite_critico.valor_minimo)
        FROM parametro_limite limite_critico
        WHERE limite_critico.id_componente = componente.id
          AND limite_critico.criticidade = 'CRITICO'
          AND limite_critico.ativo = 1
      ) AS limite_critico,
      (
        SELECT MIN(limite_alerta.valor_minimo)
        FROM parametro_limite limite_alerta
        WHERE limite_alerta.id_componente = componente.id
          AND limite_alerta.criticidade = 'ALTO'
          AND limite_alerta.ativo = 1
      ) AS limite_alerta,
      (
        SELECT AVG(captura_media.valor)
        FROM captura captura_media
        WHERE captura_media.id_componente = componente.id
          AND captura_media.criado_em >= DATE_SUB(CURRENT_TIMESTAMP, INTERVAL ? MINUTE)
      ) AS valor_medio,
      (
        SELECT MAX(captura_maxima.valor)
        FROM captura captura_maxima
        WHERE captura_maxima.id_componente = componente.id
          AND captura_maxima.criado_em >= DATE_SUB(CURRENT_TIMESTAMP, INTERVAL ? MINUTE)
      ) AS pico_periodo,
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
      AND (tipo_componente.nome = 'Memoria' OR tipo_componente.nome IS NULL)
    ORDER BY servidor.hostname, componente.id;
  `;

  return database.executar(instrucaoServidores, [
    intervaloMinutos,
    intervaloMinutos,
    empresa
  ]).then(function (linhas) {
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
        tipo: "Memoria",
        unidade_medida: linha.unidade_medida,
        valor: linha.valor === null ? null : Number(linha.valor),
        criado_em: linha.captura_criada_em,
        valor_medio: linha.valor_medio === null ? null : Number(linha.valor_medio),
        pico_periodo: linha.pico_periodo === null ? null : Number(linha.pico_periodo),
        limite_alerta: linha.limite_alerta === null ? null : Number(linha.limite_alerta),
        limite_critico: linha.limite_critico === null ? null : Number(linha.limite_critico),
        criticidade: linha.criticidade,
        nivel_alerta: linha.nivel_alerta,
        status_alerta: linha.status_alerta
      });
    });

    var servidores = Object.keys(servidoresPorId).map(function (id) {
      return servidoresPorId[id];
    });

    if (!idServidor || !servidoresPorId[String(idServidor)]) {
      return { servidores: servidores, historico: [] };
    }

    // Tamanho de cada ponto do gráfico, em minutos, conforme o período escolhido
    var agrupamento = { 360: 15, 720: 30, 1440: 60 }[intervaloMinutos];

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
        AND tipo_componente.nome = 'Memoria'
        AND captura.criado_em >= DATE_SUB(CURRENT_TIMESTAMP, INTERVAL ? MINUTE)
      GROUP BY
        componente.id,
        DATE(captura.criado_em),
        FLOOR(TIME_TO_SEC(TIME(captura.criado_em)) / (? * 60))
      ORDER BY DATE(captura.criado_em) DESC, criado_em DESC;
    `;

    return database.executar(instrucaoHistorico, [
      agrupamento,
      agrupamento,
      empresa,
      idServidor,
      intervaloMinutos,
      agrupamento
    ]).then(function (historico) {
      return {
        servidores: servidores,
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

module.exports = {
  obterDadosDashboardRam,
  intervalosPermitidos
};