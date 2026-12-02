-- =====================================================
-- CIBERSEGURANÇA: análise de segurança (Optikus)
-- Execute DEPOIS do script-tabelas.sql.
-- Alimenta os gráficos "Conformidade por domínio", "Vulnerabilidades abertas"
-- e "Risco por zona de rede" da tela ciberseguranca.html.
-- Os valores da carga inicial são EXEMPLOS de avaliação (não são medidos
-- pelo coletor); substitua pelos números reais da empresa.
-- =====================================================
USE optikus;

-- 1. Conformidade por domínio (pontuação de 0 a 100; meta mínima: 70)
CREATE TABLE IF NOT EXISTS ciber_dominio (
    id INT AUTO_INCREMENT PRIMARY KEY,
    id_empresa INT NOT NULL,
    nome VARCHAR(80) NOT NULL,
    pontuacao DECIMAL(5,2) NOT NULL,
    ordem TINYINT NOT NULL,
    criado_em DATETIME DEFAULT CURRENT_TIMESTAMP,
    atualizado_em DATETIME DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    FOREIGN KEY (id_empresa) REFERENCES empresa(id) ON DELETE CASCADE,
    CHECK (pontuacao BETWEEN 0 AND 100)
);

-- 2. Vulnerabilidades abertas (quantidade por mês e criticidade)
CREATE TABLE IF NOT EXISTS ciber_vulnerabilidade (
    id INT AUTO_INCREMENT PRIMARY KEY,
    id_empresa INT NOT NULL,
    mes DATE NOT NULL COMMENT 'sempre o dia 1 do mês',
    criticidade ENUM('CRITICA', 'ALTA', 'MEDIA') NOT NULL,
    quantidade INT NOT NULL,
    criado_em DATETIME DEFAULT CURRENT_TIMESTAMP,
    atualizado_em DATETIME DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    FOREIGN KEY (id_empresa) REFERENCES empresa(id) ON DELETE CASCADE,
    UNIQUE KEY uq_ciber_vuln (id_empresa, mes, criticidade)
);

-- 3. Risco por zona de rede (0 a 100; quanto maior, pior)
CREATE TABLE IF NOT EXISTS ciber_zona_risco (
    id INT AUTO_INCREMENT PRIMARY KEY,
    id_empresa INT NOT NULL,
    nome VARCHAR(80) NOT NULL,
    pontuacao DECIMAL(5,2) NOT NULL,
    ordem TINYINT NOT NULL,
    criado_em DATETIME DEFAULT CURRENT_TIMESTAMP,
    atualizado_em DATETIME DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    FOREIGN KEY (id_empresa) REFERENCES empresa(id) ON DELETE CASCADE,
    CHECK (pontuacao BETWEEN 0 AND 100)
);

-- =====================================================
-- CARGA INICIAL (exemplo) para as empresas que ainda não têm dados
-- =====================================================
INSERT INTO ciber_dominio (id_empresa, nome, pontuacao, ordem)
SELECT empresa.id, d.nome, d.pontuacao, d.ordem
FROM empresa
CROSS JOIN (
    SELECT 'Governança' AS nome, 80 AS pontuacao, 1 AS ordem
    UNION ALL SELECT 'Inventário', 72, 2
    UNION ALL SELECT 'Segmentação', 55, 3
    UNION ALL SELECT 'Identidades', 60, 4
    UNION ALL SELECT 'Hardening de câmeras', 48, 5
    UNION ALL SELECT 'Hardening de VMS/storage', 66, 6
    UNION ALL SELECT 'Criptografia e PKI', 52, 7
    UNION ALL SELECT 'Acesso remoto', 58, 8
    UNION ALL SELECT 'Logs e monitoramento', 45, 9
    UNION ALL SELECT 'Vulnerabilidades e mudanças', 50, 10
    UNION ALL SELECT 'Integridade e privacidade', 68, 11
    UNION ALL SELECT 'Incidentes e recuperação', 42, 12
) d
WHERE NOT EXISTS (SELECT 1 FROM ciber_dominio WHERE ciber_dominio.id_empresa = empresa.id);

INSERT INTO ciber_zona_risco (id_empresa, nome, pontuacao, ordem)
SELECT empresa.id, z.nome, z.pontuacao, z.ordem
FROM empresa
CROSS JOIN (
    SELECT 'Borda de vídeo' AS nome, 78 AS pontuacao, 1 AS ordem
    UNION ALL SELECT 'VMS e gravação', 45, 2
    UNION ALL SELECT 'Armazenamento', 52, 3
    UNION ALL SELECT 'Operação', 38, 4
    UNION ALL SELECT 'Administração', 60, 5
    UNION ALL SELECT 'Integrações', 55, 6
    UNION ALL SELECT 'Acesso remoto', 70, 7
    UNION ALL SELECT 'Backup', 48, 8
) z
WHERE NOT EXISTS (SELECT 1 FROM ciber_zona_risco WHERE ciber_zona_risco.id_empresa = empresa.id);

INSERT INTO ciber_vulnerabilidade (id_empresa, mes, criticidade, quantidade)
SELECT empresa.id, v.mes, v.criticidade, v.quantidade
FROM empresa
CROSS JOIN (
    SELECT '2026-06-01' AS mes, 'CRITICA' AS criticidade, 14 AS quantidade
    UNION ALL SELECT '2026-07-01', 'CRITICA', 12
    UNION ALL SELECT '2026-08-01', 'CRITICA', 11
    UNION ALL SELECT '2026-09-01', 'CRITICA', 9
    UNION ALL SELECT '2026-10-01', 'CRITICA', 8
    UNION ALL SELECT '2026-11-01', 'CRITICA', 6
    UNION ALL SELECT '2026-06-01', 'ALTA', 30
    UNION ALL SELECT '2026-07-01', 'ALTA', 28
    UNION ALL SELECT '2026-08-01', 'ALTA', 27
    UNION ALL SELECT '2026-09-01', 'ALTA', 22
    UNION ALL SELECT '2026-10-01', 'ALTA', 20
    UNION ALL SELECT '2026-11-01', 'ALTA', 17
    UNION ALL SELECT '2026-06-01', 'MEDIA', 41
    UNION ALL SELECT '2026-07-01', 'MEDIA', 40
    UNION ALL SELECT '2026-08-01', 'MEDIA', 38
    UNION ALL SELECT '2026-09-01', 'MEDIA', 35
    UNION ALL SELECT '2026-10-01', 'MEDIA', 33
    UNION ALL SELECT '2026-11-01', 'MEDIA', 30
) v
WHERE NOT EXISTS (SELECT 1 FROM ciber_vulnerabilidade WHERE ciber_vulnerabilidade.id_empresa = empresa.id);

-- Conferência
SELECT * FROM ciber_dominio ORDER BY id_empresa, ordem;
SELECT * FROM ciber_zona_risco ORDER BY id_empresa, ordem;
SELECT * FROM ciber_vulnerabilidade ORDER BY id_empresa, mes, criticidade;
