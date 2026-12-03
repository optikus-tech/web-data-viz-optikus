USE optikus;

-- =====================================================================
-- VIEWS NOVAS (servidorModel) - não alteram tabelas, logins nem views já existentes
-- Todas expõem empresa_razao_social para filtrar por empresa, igual vwListarLocalidades
-- =====================================================================

-- 1. Última captura de cada componente (valor atual + faixa/criticidade em que caiu)
CREATE OR REPLACE VIEW vwUltimaCapturaComponente AS
SELECT
  id_servidor,
  hostname,
  id_componente,
  componente,
  tipo_componente,
  valor,
  unidade_medida,
  criticidade,
  data_captura,
  empresa_razao_social
FROM (
  SELECT
    s.id                AS id_servidor,
    s.hostname,
    c.id                AS id_componente,
    c.nome              AS componente,
    tc.nome             AS tipo_componente,
    ca.valor,
    c.unidade_medida,
    pl.criticidade,
    ca.criado_em        AS data_captura,
    emp.razao_social    AS empresa_razao_social,
    ROW_NUMBER() OVER (
      PARTITION BY c.id
      ORDER BY ca.criado_em DESC, ca.id DESC
    ) AS rn
  FROM captura ca
  JOIN componente c        ON c.id  = ca.id_componente
  JOIN tipo_componente tc  ON tc.id = c.id_tipo
  JOIN servidor s          ON s.id  = c.id_servidor
  JOIN equipamento e       ON e.id  = s.id_equipamento
  JOIN empresa emp         ON emp.id = e.id_empresa
  JOIN parametro_limite pl ON pl.id = ca.parametroId
) ultimas
WHERE rn = 1;

-- 2. Status real do servidor (ONLINE/OFFLINE/MANUTENCAO) + última comunicação
--    Mesma regra de 60 minutos usada em servidorModel.listar
CREATE OR REPLACE VIEW vwStatusServidor AS
SELECT
  s.id                AS id_servidor,
  s.hostname,
  s.responsabilidade,
  emp.razao_social    AS empresa_razao_social,
  MAX(ca.criado_em)   AS ultima_captura,
  CASE
    WHEN s.status = 'MANUTENCAO' THEN 'MANUTENCAO'
    WHEN MAX(ca.criado_em) >= DATE_SUB(CURRENT_TIMESTAMP, INTERVAL 60 MINUTE) THEN 'ONLINE'
    WHEN s.criado_em <= DATE_SUB(CURRENT_TIMESTAMP, INTERVAL 60 MINUTE) THEN 'OFFLINE'
    ELSE s.status
  END AS status_real
FROM servidor s
JOIN equipamento e   ON e.id = s.id_equipamento
JOIN empresa emp     ON emp.id = e.id_empresa
LEFT JOIN componente c ON c.id_servidor = s.id
LEFT JOIN captura ca   ON ca.id_componente = c.id
GROUP BY s.id, s.hostname, s.responsabilidade, s.status, s.criado_em, emp.razao_social;

-- 3. Alertas ALTO/CRITICO das últimas 24 horas (feed de alertas)
CREATE OR REPLACE VIEW vwAlertasRecentes AS
SELECT
  ca.id               AS id_captura,
  ca.criado_em        AS data_captura,
  s.id                AS id_servidor,
  s.hostname,
  c.nome              AS componente,
  tc.nome             AS tipo_componente,
  ca.valor,
  c.unidade_medida,
  pl.criticidade,
  emp.razao_social    AS empresa_razao_social
FROM captura ca
JOIN componente c        ON c.id  = ca.id_componente
JOIN tipo_componente tc  ON tc.id = c.id_tipo
JOIN servidor s          ON s.id  = c.id_servidor
JOIN equipamento e       ON e.id  = s.id_equipamento
JOIN empresa emp         ON emp.id = e.id_empresa
JOIN parametro_limite pl ON pl.id = ca.parametroId
WHERE pl.criticidade IN ('ALTO', 'CRITICO')
  AND ca.criado_em >= DATE_SUB(CURRENT_TIMESTAMP, INTERVAL 24 HOUR);

-- 4. Contagem de capturas por criticidade em cada servidor nas últimas 24h (KPIs/gráfico de pizza)
CREATE OR REPLACE VIEW vwResumoAlertasServidor AS
SELECT
  s.id                AS id_servidor,
  s.hostname,
  emp.razao_social    AS empresa_razao_social,
  SUM(pl.criticidade = 'BAIXO')   AS qtd_baixo,
  SUM(pl.criticidade = 'MEDIO')   AS qtd_medio,
  SUM(pl.criticidade = 'ALTO')    AS qtd_alto,
  SUM(pl.criticidade = 'CRITICO') AS qtd_critico,
  COUNT(ca.id)                    AS total_capturas
FROM captura ca
JOIN componente c        ON c.id  = ca.id_componente
JOIN servidor s          ON s.id  = c.id_servidor
JOIN equipamento e       ON e.id  = s.id_equipamento
JOIN empresa emp         ON emp.id = e.id_empresa
JOIN parametro_limite pl ON pl.id = ca.parametroId
WHERE ca.criado_em >= DATE_SUB(CURRENT_TIMESTAMP, INTERVAL 24 HOUR)
GROUP BY s.id, s.hostname, emp.razao_social;

-- 5. Média e pico diários por servidor e tipo de componente, últimos 7 dias (gráfico de tendência)
CREATE OR REPLACE VIEW vwMediaDiariaComponente AS
SELECT
  s.id                        AS id_servidor,
  s.hostname,
  tc.nome                     AS tipo_componente,
  DATE(ca.criado_em)          AS dia,
  ROUND(AVG(ca.valor), 2)     AS media,
  MAX(ca.valor)               AS pico,
  COUNT(ca.id)                AS qtd_capturas,
  emp.razao_social            AS empresa_razao_social
FROM captura ca
JOIN componente c        ON c.id  = ca.id_componente
JOIN tipo_componente tc  ON tc.id = c.id_tipo
JOIN servidor s          ON s.id  = c.id_servidor
JOIN equipamento e       ON e.id  = s.id_equipamento
JOIN empresa emp         ON emp.id = e.id_empresa
WHERE ca.criado_em >= DATE_SUB(CURDATE(), INTERVAL 6 DAY)
GROUP BY s.id, s.hostname, tc.nome, DATE(ca.criado_em), emp.razao_social;

-- Testes rápidos
-- SELECT * FROM vwUltimaCapturaComponente;
-- SELECT * FROM vwStatusServidor;
-- SELECT * FROM vwAlertasRecentes ORDER BY data_captura DESC;
-- SELECT * FROM vwResumoAlertasServidor;
-- SELECT * FROM vwMediaDiariaComponente ORDER BY dia, hostname;


CREATE OR REPLACE VIEW vwVisaoGeralOptikus AS
SELECT
  -- Empresa
  emp.id                       AS id_empresa,
  emp.razao_social             AS empresa_razao_social,
  emp.cnpj                     AS empresa_cnpj,
  emp.status                   AS empresa_status,

  -- Equipamento
  e.id                         AS id_equipamento,
  e.numero_serie,
  e.mac_address,

  -- Servidor
  s.id                         AS id_servidor,
  s.hostname,
  s.ip,
  s.sistema_operacional,
  s.versao_so,
  s.responsabilidade,
  s.status                     AS status_cadastrado,
  CASE
    WHEN s.status = 'MANUTENCAO' THEN 'MANUTENCAO'
    WHEN EXISTS (
      SELECT 1
      FROM componente cx
      JOIN captura cax ON cax.id_componente = cx.id
      WHERE cx.id_servidor = s.id
        AND cax.criado_em >= DATE_SUB(CURRENT_TIMESTAMP, INTERVAL 60 MINUTE)
    ) THEN 'ONLINE'
    WHEN s.criado_em <= DATE_SUB(CURRENT_TIMESTAMP, INTERVAL 60 MINUTE) THEN 'OFFLINE'
    ELSE s.status
  END                          AS status_real,
  s.ultima_comunicacao,
  s.criado_em                  AS servidor_criado_em,

  -- Localidade
  l.id                         AS id_localidade,
  l.cep,
  l.logradouro,
  l.bairro,
  l.cidade,
  l.estado,
  CONCAT_WS(' - ',
    CONCAT_WS(', ', NULLIF(l.logradouro, ''), NULLIF(l.bairro, '')),
    CONCAT(l.cidade, '/', l.estado)
  )                            AS localizacao,

  -- Componente
  c.id                         AS id_componente,
  c.nome                       AS componente,
  c.fabricante,
  c.modelo,
  c.capacidade,
  c.unidade_medida,
  c.status                     AS componente_status,
  tc.id                        AS id_tipo,
  tc.nome                      AS tipo_componente,

  -- Última captura
  ult.id_captura,
  ult.valor                    AS valor_ultima_captura,
  ult.criado_em                AS data_ultima_captura,

  -- Limite (faixa) e alerta em que a última captura caiu
  pl.id                        AS id_parametro,
  pl.valor_minimo,
  pl.valor_maximo,
  pl.criticidade,
  pl.ativo                     AS limite_ativo,
  a.id                         AS id_alerta,
  a.nivel                      AS nivel_alerta,
  a.status                     AS status_alerta,

  -- Limites configurados do componente
  (SELECT MIN(p.valor_minimo)
     FROM parametro_limite p
    WHERE p.id_componente = c.id AND p.criticidade = 'ALTO' AND p.ativo = 1)    AS inicio_alto,
  (SELECT MIN(p.valor_minimo)
     FROM parametro_limite p
    WHERE p.id_componente = c.id AND p.criticidade = 'CRITICO' AND p.ativo = 1) AS inicio_critico,

  -- Estatísticas das últimas 24h
  (SELECT ROUND(AVG(x.valor), 2)
     FROM captura x
    WHERE x.id_componente = c.id
      AND x.criado_em >= DATE_SUB(CURRENT_TIMESTAMP, INTERVAL 24 HOUR))         AS media_24h,
  (SELECT MAX(x.valor)
     FROM captura x
    WHERE x.id_componente = c.id
      AND x.criado_em >= DATE_SUB(CURRENT_TIMESTAMP, INTERVAL 24 HOUR))         AS pico_24h,
  (SELECT MIN(x.valor)
     FROM captura x
    WHERE x.id_componente = c.id
      AND x.criado_em >= DATE_SUB(CURRENT_TIMESTAMP, INTERVAL 24 HOUR))         AS minimo_24h,
  (SELECT COUNT(*)
     FROM captura x
    WHERE x.id_componente = c.id
      AND x.criado_em >= DATE_SUB(CURRENT_TIMESTAMP, INTERVAL 24 HOUR))         AS qtd_capturas_24h,
  (SELECT COUNT(*)
     FROM captura x
     JOIN parametro_limite px ON px.id = x.parametroId
    WHERE x.id_componente = c.id
      AND px.criticidade = 'ALTO'
      AND x.criado_em >= DATE_SUB(CURRENT_TIMESTAMP, INTERVAL 24 HOUR))         AS qtd_alto_24h,
  (SELECT COUNT(*)
     FROM captura x
     JOIN parametro_limite px ON px.id = x.parametroId
    WHERE x.id_componente = c.id
      AND px.criticidade = 'CRITICO'
      AND x.criado_em >= DATE_SUB(CURRENT_TIMESTAMP, INTERVAL 24 HOUR))         AS qtd_critico_24h

FROM servidor s
JOIN equipamento e        ON e.id  = s.id_equipamento
JOIN empresa emp          ON emp.id = e.id_empresa
JOIN localidade l         ON l.id  = s.id_local
LEFT JOIN componente c    ON c.id_servidor = s.id
LEFT JOIN tipo_componente tc ON tc.id = c.id_tipo
LEFT JOIN (
  SELECT
    ca.id          AS id_captura,
    ca.id_componente,
    ca.valor,
    ca.criado_em,
    ca.parametroId,
    ROW_NUMBER() OVER (
      PARTITION BY ca.id_componente
      ORDER BY ca.criado_em DESC, ca.id DESC
    ) AS rn
  FROM captura ca
) ult                     ON ult.id_componente = c.id AND ult.rn = 1
LEFT JOIN parametro_limite pl ON pl.id = ult.parametroId
LEFT JOIN alerta a            ON a.id  = pl.alertaId;

-- Teste
-- SELECT * FROM vwVisaoGeralOptikus WHERE empresa_razao_social = 'Nexus Tecnologia LTDA';