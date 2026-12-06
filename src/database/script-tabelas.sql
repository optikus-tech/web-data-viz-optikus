-- Força UTF-8 na sessão: sem isso, rodar o script por um cliente latin1
-- (ex.: mysql no terminal da instância) grava "Latência" como "LatÃªncia".
SET NAMES utf8mb4;

DROP DATABASE IF EXISTS optikus;
CREATE DATABASE IF NOT EXISTS optikus CHARACTER SET utf8mb4;
USE optikus;

-- 1. Localidade
CREATE TABLE IF NOT EXISTS localidade (
    id INT AUTO_INCREMENT PRIMARY KEY,
    cep CHAR(8),
    logradouro VARCHAR(150) NOT NULL,
    bairro VARCHAR(100) NOT NULL,
    cidade VARCHAR(100) NOT NULL,
    estado CHAR(2) NOT NULL,
    complemento VARCHAR(100),
    criado_em DATETIME DEFAULT CURRENT_TIMESTAMP,
    atualizado_em DATETIME DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
);

-- 2. Empresa
CREATE TABLE IF NOT EXISTS empresa (
    id INT AUTO_INCREMENT PRIMARY KEY,
    razao_social VARCHAR(150) NOT NULL UNIQUE,
    cnpj CHAR(14) NOT NULL UNIQUE,
    status ENUM('ATIVA', 'INATIVA') DEFAULT 'ATIVA',
    localidadeId INT NOT NULL,
    criado_em DATETIME DEFAULT CURRENT_TIMESTAMP,
    atualizado_em DATETIME DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    FOREIGN KEY (localidadeId) REFERENCES localidade(id)
);

-- 3. Equipamento (base de pré-autorização para validar MAC Address e Nº de Série)
CREATE TABLE IF NOT EXISTS equipamento (
    id INT AUTO_INCREMENT PRIMARY KEY,
    numero_serie VARCHAR(64) NOT NULL UNIQUE,
    mac_address VARCHAR(17) NOT NULL UNIQUE,
    id_empresa INT NOT NULL,
    criado_em DATETIME DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (id_empresa) REFERENCES empresa(id) ON DELETE CASCADE
);

-- 4. Tipo de Componente
CREATE TABLE IF NOT EXISTS tipo_componente (
    id INT AUTO_INCREMENT PRIMARY KEY,
    nome VARCHAR(50) NOT NULL UNIQUE,
    criado_em DATETIME DEFAULT CURRENT_TIMESTAMP,
    atualizado_em DATETIME DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
);

-- 5. Catálogo fixo de modelos de servidor
CREATE TABLE IF NOT EXISTS modelo_servidor (
    id INT AUTO_INCREMENT PRIMARY KEY,
    fabricante VARCHAR(80) NOT NULL,
    modelo VARCHAR(150) NOT NULL,
    responsabilidade VARCHAR(80) NOT NULL,
    canais_video INT UNSIGNED NULL,
    cpu_cores_total DECIMAL(8,2) NULL,
    ram_total_gb DECIMAL(12,2) NULL,
    armazenamento_total_tb DECIMAL(12,2) NULL,
    rede_rx_mbps DECIMAL(14,2) NULL,
    rede_tx_mbps DECIMAL(14,2) NULL,
    gpu_total_tflops DECIMAL(12,3) NULL,
    fonte_especificacao VARCHAR(255) NULL,
    url_fonte VARCHAR(500) NULL,
    ativo TINYINT(1) NOT NULL DEFAULT 1,
    criado_em DATETIME DEFAULT CURRENT_TIMESTAMP,
    atualizado_em DATETIME DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    UNIQUE KEY uk_modelo_servidor (fabricante, modelo)
);

-- 6. Cargo
CREATE TABLE IF NOT EXISTS cargo (
    id INT AUTO_INCREMENT PRIMARY KEY,
    nome VARCHAR(80) NOT NULL,
    descricao VARCHAR(255),
    nivel_acesso INT,
    EmpresaId INT NOT NULL,
    criado_em DATETIME DEFAULT CURRENT_TIMESTAMP,
    atualizado_em DATETIME DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    FOREIGN KEY (EmpresaId) REFERENCES empresa(id) ON DELETE CASCADE
);

-- 7. Servidor (sem colunas repetidas; herda MAC, Serial e Empresa via id_equipamento)
CREATE TABLE IF NOT EXISTS servidor (
    id INT AUTO_INCREMENT PRIMARY KEY,
    id_equipamento INT NOT NULL UNIQUE,
    hostname VARCHAR(100) NOT NULL,
    ip VARCHAR(45) NOT NULL,
    sistema_operacional VARCHAR(80),
    versao_so VARCHAR(50),
    responsabilidade VARCHAR(80) NOT NULL DEFAULT 'Não informada',
    id_modelo_servidor INT NULL,
    status ENUM('ONLINE', 'OFFLINE', 'MANUTENCAO') DEFAULT 'ONLINE',
    ultima_comunicacao DATETIME,
    id_local INT NOT NULL,
    criado_em DATETIME DEFAULT CURRENT_TIMESTAMP,
    atualizado_em DATETIME DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    FOREIGN KEY (id_equipamento) REFERENCES equipamento(id) ON DELETE CASCADE,
    FOREIGN KEY (id_local) REFERENCES localidade(id) ON DELETE CASCADE,
    FOREIGN KEY (id_modelo_servidor) REFERENCES modelo_servidor(id) ON DELETE RESTRICT
);

INSERT INTO modelo_servidor
    (fabricante, modelo, responsabilidade, canais_video, fonte_especificacao, url_fonte)
VALUES
    ('Intelbras', 'iNVU 7148 M2 IAX FT', 'NVR', 48,
     'Página oficial Intelbras; capacidade publicada de 48 canais IP.',
     'https://www.intelbras.com/pt-br/servidor-de-gravacao-e-inteligencia-de-video-de-48-canais-invu-7148-m2-iax-ft'),
    ('Intelbras', 'iNVU 7016 FT', 'NVR', 16,
     'Página oficial Intelbras; capacidade publicada de 16 canais IP.',
     'https://www.intelbras.com/pt-br/servidor-de-gravacao-e-inteligencia-de-video-de-16-canais-invu-7016-ft')
ON DUPLICATE KEY UPDATE
    responsabilidade = VALUES(responsabilidade),
    canais_video = VALUES(canais_video),
    fonte_especificacao = VALUES(fonte_especificacao),
    url_fonte = VALUES(url_fonte),
    ativo = 1;

-- Perfil técnico e benchmarks calibrados por empresa e servidor cadastrado
CREATE TABLE IF NOT EXISTS simulador_perfil_capacidade_servidor (
    id_empresa INT NOT NULL,
    id_servidor INT NOT NULL,
    cameras_base INT UNSIGNED NULL,
    operadores_base INT UNSIGNED NULL,
    percentual_operadores_ativos DECIMAL(5,2) NULL,
    streams_por_operador DECIMAL(7,2) NULL,
    cpu_cores_total DECIMAL(8,2) NULL,
    cpu_cores_por_camera DECIMAL(14,8) NULL,
    cpu_cores_por_operador DECIMAL(14,8) NULL,
    ram_total_gb DECIMAL(12,2) NULL,
    ram_gb_por_camera DECIMAL(14,8) NULL,
    ram_gb_por_operador DECIMAL(14,8) NULL,
    armazenamento_total_tb DECIMAL(12,2) NULL,
    bitrate_mbps_por_camera DECIMAL(10,4) NULL,
    retencao_dias INT UNSIGNED NULL,
    rede_rx_mbps DECIMAL(14,2) NULL,
    rede_tx_mbps DECIMAL(14,2) NULL,
    overhead_rede_pct DECIMAL(6,2) NULL,
    margem_seguranca_pct DECIMAL(5,2) NULL,
    gpu_uso_atual_pct DECIMAL(5,2) NULL,
    gpu_total_tflops DECIMAL(12,3) NULL,
    gpu_tflops_por_camera DECIMAL(14,8) NULL,
    gpu_tflops_por_operador DECIMAL(14,8) NULL,
    ia_pessoas_por_minuto_atual DECIMAL(14,2) NULL,
    ia_pessoas_por_minuto_capacidade DECIMAL(14,2) NULL,
    ia_cpu_cores_por_100_pessoas_min DECIMAL(14,4) NULL,
    ia_ram_gb_por_100_pessoas_min DECIMAL(14,4) NULL,
    ia_armazenamento_gb_dia_por_100_pessoas_min DECIMAL(14,4) NULL,
    ia_retencao_dias INT UNSIGNED NULL,
    fonte_benchmark VARCHAR(255) NULL,
    PRIMARY KEY (id_empresa, id_servidor),
    criado_em DATETIME DEFAULT CURRENT_TIMESTAMP,
    atualizado_em DATETIME DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    FOREIGN KEY (id_empresa) REFERENCES empresa(id) ON DELETE CASCADE,
    FOREIGN KEY (id_servidor) REFERENCES servidor(id) ON DELETE CASCADE
);

-- Estimativas iniciais editáveis para os dois modelos Intelbras do catálogo
CREATE TABLE IF NOT EXISTS simulador_perfil_capacidade_padrao_modelo (
    id_modelo_servidor INT PRIMARY KEY,
    cameras_base INT UNSIGNED NULL,
    operadores_base INT UNSIGNED NULL,
    percentual_operadores_ativos DECIMAL(5,2) NULL,
    streams_por_operador DECIMAL(7,2) NULL,
    cpu_cores_total DECIMAL(8,2) NULL,
    cpu_cores_por_camera DECIMAL(14,8) NULL,
    cpu_cores_por_operador DECIMAL(14,8) NULL,
    ram_total_gb DECIMAL(12,2) NULL,
    ram_gb_por_camera DECIMAL(14,8) NULL,
    ram_gb_por_operador DECIMAL(14,8) NULL,
    armazenamento_total_tb DECIMAL(12,2) NULL,
    bitrate_mbps_por_camera DECIMAL(10,4) NULL,
    retencao_dias INT UNSIGNED NULL,
    rede_rx_mbps DECIMAL(14,2) NULL,
    rede_tx_mbps DECIMAL(14,2) NULL,
    overhead_rede_pct DECIMAL(6,2) NULL,
    margem_seguranca_pct DECIMAL(5,2) NULL,
    gpu_uso_atual_pct DECIMAL(5,2) NULL,
    gpu_total_tflops DECIMAL(12,3) NULL,
    gpu_tflops_por_camera DECIMAL(14,8) NULL,
    gpu_tflops_por_operador DECIMAL(14,8) NULL,
    ia_pessoas_por_minuto_atual DECIMAL(14,2) NULL,
    ia_pessoas_por_minuto_capacidade DECIMAL(14,2) NULL,
    ia_cpu_cores_por_100_pessoas_min DECIMAL(14,4) NULL,
    ia_ram_gb_por_100_pessoas_min DECIMAL(14,4) NULL,
    ia_armazenamento_gb_dia_por_100_pessoas_min DECIMAL(14,4) NULL,
    ia_retencao_dias INT UNSIGNED NULL,
    fonte_benchmark VARCHAR(255) NULL,
    criado_em DATETIME DEFAULT CURRENT_TIMESTAMP,
    atualizado_em DATETIME DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    FOREIGN KEY (id_modelo_servidor) REFERENCES modelo_servidor(id) ON DELETE CASCADE
);

INSERT INTO simulador_perfil_capacidade_padrao_modelo (
    id_modelo_servidor, cameras_base, operadores_base,
    percentual_operadores_ativos, streams_por_operador,
    cpu_cores_total, cpu_cores_por_camera, cpu_cores_por_operador,
    ram_total_gb, ram_gb_por_camera, ram_gb_por_operador,
    armazenamento_total_tb, bitrate_mbps_por_camera, retencao_dias,
    rede_rx_mbps, rede_tx_mbps, overhead_rede_pct, margem_seguranca_pct,
    gpu_uso_atual_pct, gpu_total_tflops, gpu_tflops_por_camera,
    gpu_tflops_por_operador, fonte_benchmark
)
SELECT modelo.id,
    CASE modelo.modelo
        WHEN 'iNVU 7148 M2 IAX FT' THEN 24
        WHEN 'iNVU 7016 FT' THEN 8
    END,
    CASE modelo.modelo
        WHEN 'iNVU 7148 M2 IAX FT' THEN 4
        WHEN 'iNVU 7016 FT' THEN 2
    END,
    50, 4,
    CASE modelo.modelo
        WHEN 'iNVU 7148 M2 IAX FT' THEN 16
        WHEN 'iNVU 7016 FT' THEN 8
    END,
    0.02, 0.10,
    CASE modelo.modelo
        WHEN 'iNVU 7148 M2 IAX FT' THEN 64
        WHEN 'iNVU 7016 FT' THEN 32
    END,
    0.10, 0.25,
    CASE modelo.modelo
        WHEN 'iNVU 7148 M2 IAX FT' THEN 80
        WHEN 'iNVU 7016 FT' THEN 24
    END,
    4, 30,
    CASE modelo.modelo
        WHEN 'iNVU 7148 M2 IAX FT' THEN 10000
        WHEN 'iNVU 7016 FT' THEN 1000
    END,
    CASE modelo.modelo
        WHEN 'iNVU 7148 M2 IAX FT' THEN 10000
        WHEN 'iNVU 7016 FT' THEN 1000
    END,
    15, 20,
    NULL, NULL, NULL, NULL,
    'Estimativa inicial de planejamento; validar com telemetria, hardware instalado e benchmark do VMS.'
FROM modelo_servidor modelo
WHERE modelo.fabricante = 'Intelbras'
  AND modelo.modelo IN ('iNVU 7148 M2 IAX FT', 'iNVU 7016 FT')
ON DUPLICATE KEY UPDATE
    cameras_base = VALUES(cameras_base),
    operadores_base = VALUES(operadores_base),
    percentual_operadores_ativos = VALUES(percentual_operadores_ativos),
    streams_por_operador = VALUES(streams_por_operador),
    cpu_cores_total = VALUES(cpu_cores_total),
    cpu_cores_por_camera = VALUES(cpu_cores_por_camera),
    cpu_cores_por_operador = VALUES(cpu_cores_por_operador),
    ram_total_gb = VALUES(ram_total_gb),
    ram_gb_por_camera = VALUES(ram_gb_por_camera),
    ram_gb_por_operador = VALUES(ram_gb_por_operador),
    armazenamento_total_tb = VALUES(armazenamento_total_tb),
    bitrate_mbps_por_camera = VALUES(bitrate_mbps_por_camera),
    retencao_dias = VALUES(retencao_dias),
    rede_rx_mbps = VALUES(rede_rx_mbps),
    rede_tx_mbps = VALUES(rede_tx_mbps),
    overhead_rede_pct = VALUES(overhead_rede_pct),
    margem_seguranca_pct = VALUES(margem_seguranca_pct),
    gpu_uso_atual_pct = VALUES(gpu_uso_atual_pct),
    gpu_total_tflops = VALUES(gpu_total_tflops),
    gpu_tflops_por_camera = VALUES(gpu_tflops_por_camera),
    gpu_tflops_por_operador = VALUES(gpu_tflops_por_operador),
    fonte_benchmark = VALUES(fonte_benchmark);

-- 7. Usuário
CREATE TABLE IF NOT EXISTS usuario (
    id INT AUTO_INCREMENT PRIMARY KEY,
    nome VARCHAR(120) NOT NULL,
    cpf CHAR(11) NOT NULL UNIQUE,
    email VARCHAR(120) NOT NULL UNIQUE,
    telefone VARCHAR(20),
    senha VARCHAR(255) NOT NULL,
    status ENUM('ATIVO', 'INATIVO') DEFAULT 'ATIVO',
    id_empresa INT NOT NULL,
    id_cargo INT NOT NULL,
    criado_em DATETIME DEFAULT CURRENT_TIMESTAMP,
    atualizado_em DATETIME DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    FOREIGN KEY (id_empresa) REFERENCES empresa(id) ON DELETE CASCADE,
    FOREIGN KEY (id_cargo) REFERENCES cargo(id)
);

-- 8. Componente
CREATE TABLE IF NOT EXISTS componente (
    id INT AUTO_INCREMENT PRIMARY KEY,
    nome VARCHAR(100) NOT NULL,
    fabricante VARCHAR(80),
    modelo VARCHAR(80),
    capacidade DECIMAL(10,2),
    unidade_medida VARCHAR(10),
    status ENUM('ATIVO', 'INATIVO') DEFAULT 'ATIVO',
    id_servidor INT NOT NULL,
    id_tipo INT NOT NULL,
    criado_em DATETIME DEFAULT CURRENT_TIMESTAMP,
    atualizado_em DATETIME DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    FOREIGN KEY (id_servidor) REFERENCES servidor(id) ON DELETE CASCADE,
    FOREIGN KEY (id_tipo) REFERENCES tipo_componente(id)
);

-- 9. Alerta
CREATE TABLE IF NOT EXISTS alerta (
    id INT AUTO_INCREMENT PRIMARY KEY,
    nivel ENUM('BAIXO', 'MEDIO', 'ALTO', 'CRITICO') NOT NULL,
    status ENUM('ABERTO', 'RESOLVIDO') DEFAULT 'ABERTO',
    criado_em DATETIME DEFAULT CURRENT_TIMESTAMP,
    atualizado_em DATETIME DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
);

-- 10. Parâmetro de Limite
CREATE TABLE IF NOT EXISTS parametro_limite (
    id INT AUTO_INCREMENT PRIMARY KEY,
    valor_minimo DECIMAL(10,2) NOT NULL,
    valor_maximo DECIMAL(10,2) NOT NULL,
    criticidade ENUM('BAIXO', 'MEDIO', 'ALTO', 'CRITICO'),
    id_componente INT NOT NULL,
    ativo TINYINT(1) NOT NULL DEFAULT 1,
    criado_em DATETIME DEFAULT CURRENT_TIMESTAMP,
    atualizado_em DATETIME DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    alertaId INT NOT NULL,
    FOREIGN KEY (id_componente) REFERENCES componente(id) ON DELETE CASCADE,
    FOREIGN KEY (alertaId) REFERENCES alerta(id)
);

-- 11. Captura
CREATE TABLE IF NOT EXISTS captura (
    id BIGINT AUTO_INCREMENT PRIMARY KEY,
    valor DECIMAL(12,2) NOT NULL,
    id_componente INT NOT NULL,
    criado_em DATETIME DEFAULT CURRENT_TIMESTAMP,
    parametroId INT NOT NULL,
    FOREIGN KEY (id_componente) REFERENCES componente(id) ON DELETE CASCADE,
    FOREIGN KEY (parametroId) REFERENCES parametro_limite(id)
);

-- =====================================================
-- CARGA INICIAL (SEED)
-- =====================================================

INSERT INTO localidade (cep, logradouro, bairro, cidade, estado)
VALUES ('01414001', 'Rua Haddock Lobo, 595', 'Cerqueira César', 'São Paulo', 'SP');

INSERT INTO empresa (razao_social, cnpj, status, localidadeId)
VALUES ('Nexus Tecnologia LTDA', '12345678000199', 'ATIVA', 1);

-- Equipamentos autorizados na base
INSERT INTO equipamento (numero_serie, mac_address, id_empresa)
VALUES 
('LEGADO-SRV-1', '00:1A:2B:3C:4D:5A', 1),
('LEGADO-SRV-2', '00:1A:2B:3C:4D:5B', 1),
('LEGADO-SRV-3', '00:1A:2B:3C:4D:5C', 1),
('LEGADO-SRV-4', '00:1A:2B:3C:4D:6D', 1),
('LEGADO-SRV-5', '00:1A:2B:3C:4D:6E', 1),
('LEGADO-SRV-6', '00:1A:2B:3C:4D:6F', 1);

INSERT INTO cargo (nome, descricao, nivel_acesso, EmpresaId)
VALUES
('Admin', 'Acesso completo ao sistema', 3, 1),
('Gestor', 'Gerenciamento de usuarios e operacoes', 2, 1),
('Analista', 'Visualizacao e analise de dados', 1, 1);

INSERT INTO usuario
(nome, cpf, email, telefone, senha, status, id_empresa, id_cargo, criado_em, atualizado_em)
VALUES
('Lucas Martins', '12345678901', 'lucas@exemplo.com', '11987654321', 'Teste123', 'ATIVO', 1, 1, '2026-01-10 08:30:00', '2026-10-16 09:15:00'),
('Mariana Costa', '23456789012', 'mariana@exemplo.com', '11987654322', 'Teste123', 'ATIVO', 1, 2, '2026-02-15 10:20:00', '2026-10-15 14:40:00'),
('Pedro Almeida', '34567890123', 'pedro@exemplo.com', '11987654323', 'Teste123', 'ATIVO', 1, 3, '2026-03-05 13:45:00', '2026-10-14 16:10:00'),
('Ana Souza', '45678901234', 'ana@exemplo.com', '11987654324', 'Teste123', 'INATIVO', 1, 3, '2026-03-20 09:00:00', '2026-09-30 11:25:00'),
('Gabriel Santos', '56789012345', 'gabriel@exemplo.com', '11987654325', 'Teste123', 'ATIVO', 1, 2, '2026-04-12 15:30:00', '2026-10-13 08:50:00'),
('Julia Oliveira', '67890123456', 'julia@exemplo.com', '11987654326', 'Teste123', 'ATIVO', 1, 3, '2026-05-08 11:15:00', '2026-10-12 17:30:00'),
('Rafael Lima', '78901234567', 'rafael@exemplo.com', '11987654327', 'Teste123', 'INATIVO', 1, 3, '2026-06-18 14:00:00', '2026-08-25 10:00:00'),
('Beatriz Ferreira', '89012345678', 'beatriz@exemplo.com', '11987654328', 'Teste123', 'ATIVO', 1, 1, '2026-07-02 07:45:00', '2026-10-16 12:20:00'),
('Matheus Rodrigues', '90123456789', 'matheus@exemplo.com', '11987654329', 'Teste123', 'ATIVO', 1, 2, '2026-08-21 16:50:00', '2026-10-11 13:35:00'),
('Camila Pereira', '01234567890', 'camila@exemplo.com', '11987654330', 'Teste123', 'ATIVO', 1, 3, '2026-10-01 09:10:00', '2026-10-16 15:45:00');

-- Servidores iniciais para os quatro cenários de uso
INSERT INTO servidor
(id_equipamento, hostname, ip, sistema_operacional, responsabilidade, id_local)
VALUES
(1, 'srv-optikus-storage-01', '192.168.0.10', 'Windows 11', 'Armazenamento', 1),
(2, 'srv-optikus-ia-01', '192.168.0.11', 'Ubuntu Server', 'Processamento de IA', 1),
(3, 'srv-optikus-nvr-01', '192.168.0.12', 'Windows Server', 'NVR', 1),
(4, 'srv-optikus-stream-01', '192.168.0.13', 'Ubuntu Server', 'Gateway de Streaming', 1),
(5, 'srv-optikus-ia-02', '192.168.0.14', 'Ubuntu Server', 'Processamento de IA', 1),
(6, 'srv-optikus-nvr-02', '192.168.0.15', 'Ubuntu Server', 'NVR', 1);

UPDATE servidor 
JOIN modelo_servidor 
  ON modelo_servidor.fabricante = 'Intelbras' 
  AND modelo_servidor.modelo = 'iNVU 7148 M2 IAX FT' 
SET servidor.id_modelo_servidor = modelo_servidor.id 
WHERE servidor.id IN (
    SELECT id FROM (
        SELECT id FROM servidor 
        WHERE hostname = 'srv-optikus-nvr-01' 
        AND responsabilidade = 'NVR'
    ) AS tmp
);

-- Estimativa inicial ilustrativa para habilitar o cenário de processamento de IA
INSERT INTO simulador_perfil_capacidade_servidor (
    id_empresa,
    id_servidor,
    cpu_cores_total,
    ram_total_gb,
    armazenamento_total_tb,
    ia_pessoas_por_minuto_atual,
    ia_pessoas_por_minuto_capacidade,
    ia_cpu_cores_por_100_pessoas_min,
    ia_ram_gb_por_100_pessoas_min,
    ia_armazenamento_gb_dia_por_100_pessoas_min,
    ia_retencao_dias,
    margem_seguranca_pct,
    fonte_benchmark
)
SELECT empresa.id,
       servidor.id,
       16.00,
       64.00,
       2.00,
       30.00,
       60.00,
       8.00,
       16.00,
       0.50,
       30,
       20.00,
       'Estimativa ilustrativa: 16 CPU cores, 64 GB RAM, 2 TB; 30 pessoas/min atuais, 60 benchmark, CPU/RAM/disco por taxa e retenção de 30 dias. Validar em teste de carga.'
FROM servidor
JOIN equipamento ON equipamento.id = servidor.id_equipamento
JOIN empresa ON empresa.id = equipamento.id_empresa
WHERE servidor.hostname = 'srv-optikus-ia-01'
  AND servidor.responsabilidade = 'Processamento de IA'
  AND empresa.razao_social = 'Nexus Tecnologia LTDA'
ON DUPLICATE KEY UPDATE
    ia_pessoas_por_minuto_atual = VALUES(ia_pessoas_por_minuto_atual),
    ia_pessoas_por_minuto_capacidade = VALUES(ia_pessoas_por_minuto_capacidade),
    cpu_cores_total = VALUES(cpu_cores_total),
    ram_total_gb = VALUES(ram_total_gb),
    armazenamento_total_tb = VALUES(armazenamento_total_tb),
    ia_cpu_cores_por_100_pessoas_min = VALUES(ia_cpu_cores_por_100_pessoas_min),
    ia_ram_gb_por_100_pessoas_min = VALUES(ia_ram_gb_por_100_pessoas_min),
    ia_armazenamento_gb_dia_por_100_pessoas_min = VALUES(ia_armazenamento_gb_dia_por_100_pessoas_min),
    ia_retencao_dias = VALUES(ia_retencao_dias),
    margem_seguranca_pct = VALUES(margem_seguranca_pct),
    fonte_benchmark = VALUES(fonte_benchmark);

INSERT INTO tipo_componente (nome) 
VALUES 
('CPU'), 
('Memoria'), 
('Disco'), 
('REDE');

-- Componentes monitorados nos quatro servidores
INSERT INTO componente
(nome, fabricante, modelo, capacidade, unidade_medida, status, id_servidor, id_tipo)
SELECT 'Processador', NULL, NULL, NULL, '%', 'ATIVO', s.id, tc.id
FROM servidor s
JOIN tipo_componente tc ON tc.nome = 'CPU'
WHERE s.responsabilidade IN ('Armazenamento', 'Processamento de IA', 'NVR', 'Gateway de Streaming');

INSERT INTO componente
(nome, fabricante, modelo, capacidade, unidade_medida, status, id_servidor, id_tipo)
SELECT 'Memória RAM', NULL, NULL, NULL, '%', 'ATIVO', s.id, tc.id
FROM servidor s
JOIN tipo_componente tc ON tc.nome = 'Memoria'
WHERE s.responsabilidade IN ('Armazenamento', 'Processamento de IA', 'NVR', 'Gateway de Streaming');

INSERT INTO componente
(nome, fabricante, modelo, capacidade, unidade_medida, status, id_servidor, id_tipo)
SELECT 'Disco Principal', NULL, NULL, NULL, '%', 'ATIVO', s.id, tc.id
FROM servidor s
JOIN tipo_componente tc ON tc.nome = 'Disco'
WHERE s.responsabilidade IN ('Armazenamento', 'Processamento de IA', 'NVR', 'Gateway de Streaming');

INSERT INTO alerta (nivel, status)
VALUES
('BAIXO', 'ABERTO'),
('MEDIO', 'ABERTO'),
('ALTO', 'ABERTO'),
('CRITICO', 'ABERTO');

-- Limites de 1: Armazenamento de Vídeo
INSERT INTO parametro_limite
(valor_minimo, valor_maximo, criticidade, id_componente, alertaId)
SELECT faixas.minimo, faixas.maximo, faixas.criticidade,
       c.id,
       (SELECT a.id FROM alerta a WHERE a.nivel = faixas.criticidade LIMIT 1)
FROM componente c
JOIN tipo_componente tc ON tc.id = c.id_tipo
JOIN servidor s ON s.id = c.id_servidor
JOIN (
    SELECT 'CPU' AS tipo, 0.00 AS minimo, 79.99 AS maximo, 'MEDIO' AS criticidade
    UNION ALL SELECT 'CPU', 80.00, 89.99, 'ALTO'
    UNION ALL SELECT 'CPU', 90.00, 100.00, 'CRITICO'
    UNION ALL SELECT 'Memoria', 0.00, 79.99, 'MEDIO'
    UNION ALL SELECT 'Memoria', 80.00, 89.99, 'ALTO'
    UNION ALL SELECT 'Memoria', 90.00, 100.00, 'CRITICO'
    UNION ALL SELECT 'Disco', 0.00, 84.99, 'MEDIO'
    UNION ALL SELECT 'Disco', 85.00, 94.99, 'ALTO'
    UNION ALL SELECT 'Disco', 95.00, 100.00, 'CRITICO'
) faixas ON faixas.tipo = tc.nome
WHERE s.responsabilidade = 'Armazenamento';

-- Limites de 2: Processamento de IA
INSERT INTO parametro_limite
(valor_minimo, valor_maximo, criticidade, id_componente, alertaId)
SELECT faixas.minimo, faixas.maximo, faixas.criticidade,
       c.id,
       (SELECT a.id FROM alerta a WHERE a.nivel = faixas.criticidade LIMIT 1)
FROM componente c
JOIN tipo_componente tc ON tc.id = c.id_tipo
JOIN servidor s ON s.id = c.id_servidor
JOIN (
    SELECT 'CPU' AS tipo, 0.00 AS minimo, 84.99 AS maximo, 'MEDIO' AS criticidade
    UNION ALL SELECT 'CPU', 85.00, 94.99, 'ALTO'
    UNION ALL SELECT 'CPU', 95.00, 100.00, 'CRITICO'
    UNION ALL SELECT 'Memoria', 0.00, 89.99, 'MEDIO'
    UNION ALL SELECT 'Memoria', 90.00, 96.99, 'ALTO'
    UNION ALL SELECT 'Memoria', 97.00, 100.00, 'CRITICO'
    UNION ALL SELECT 'Disco', 0.00, 79.99, 'MEDIO'
    UNION ALL SELECT 'Disco', 80.00, 89.99, 'ALTO'
    UNION ALL SELECT 'Disco', 90.00, 100.00, 'CRITICO'
) faixas ON faixas.tipo = tc.nome
WHERE s.responsabilidade = 'Processamento de IA';

-- Limites de 3: Gravação NVR
INSERT INTO parametro_limite
(valor_minimo, valor_maximo, criticidade, id_componente, alertaId)
SELECT faixas.minimo, faixas.maximo, faixas.criticidade,
       c.id,
       (SELECT a.id FROM alerta a WHERE a.nivel = faixas.criticidade LIMIT 1)
FROM componente c
JOIN tipo_componente tc ON tc.id = c.id_tipo
JOIN servidor s ON s.id = c.id_servidor
JOIN (
    SELECT 'CPU' AS tipo, 0.00 AS minimo, 79.99 AS maximo, 'MEDIO' AS criticidade
    UNION ALL SELECT 'CPU', 80.00, 89.99, 'ALTO'
    UNION ALL SELECT 'CPU', 90.00, 100.00, 'CRITICO'
    UNION ALL SELECT 'Memoria', 0.00, 84.99, 'MEDIO'
    UNION ALL SELECT 'Memoria', 85.00, 94.99, 'ALTO'
    UNION ALL SELECT 'Memoria', 95.00, 100.00, 'CRITICO'
    UNION ALL SELECT 'Disco', 0.00, 84.99, 'MEDIO'
    UNION ALL SELECT 'Disco', 85.00, 94.99, 'ALTO'
    UNION ALL SELECT 'Disco', 95.00, 100.00, 'CRITICO'
) faixas ON faixas.tipo = tc.nome
WHERE s.responsabilidade = 'NVR';

-- Limites de 4: Gateway de Streaming
INSERT INTO parametro_limite
(valor_minimo, valor_maximo, criticidade, id_componente, alertaId)
SELECT faixas.minimo, faixas.maximo, faixas.criticidade,
       c.id,
       (SELECT a.id FROM alerta a WHERE a.nivel = faixas.criticidade LIMIT 1)
FROM componente c
JOIN tipo_componente tc ON tc.id = c.id_tipo
JOIN servidor s ON s.id = c.id_servidor
JOIN (
    SELECT 'CPU' AS tipo, 0.00 AS minimo, 74.99 AS maximo, 'MEDIO' AS criticidade
    UNION ALL SELECT 'CPU', 75.00, 89.99, 'ALTO'
    UNION ALL SELECT 'CPU', 90.00, 100.00, 'CRITICO'
    UNION ALL SELECT 'Memoria', 0.00, 79.99, 'MEDIO'
    UNION ALL SELECT 'Memoria', 80.00, 89.99, 'ALTO'
    UNION ALL SELECT 'Memoria', 90.00, 100.00, 'CRITICO'
    UNION ALL SELECT 'Disco', 0.00, 79.99, 'MEDIO'
    UNION ALL SELECT 'Disco', 80.00, 89.99, 'ALTO'
    UNION ALL SELECT 'Disco', 90.00, 100.00, 'CRITICO'
) faixas ON faixas.tipo = tc.nome
WHERE s.responsabilidade = 'Gateway de Streaming';

-- Leituras fictícias somente para testar a comparação de hoje com o dia anterior
-- Em produção, essas capturas serão inseridas pelo coletor Python/Java.
INSERT INTO captura (valor, id_componente, parametroId, criado_em)
SELECT leituras.valor, c.id, pl.id, leituras.criado_em
FROM (
    SELECT valores.responsabilidade, valores.tipo,
           CASE WHEN periodo.dia = 'ONTEM' THEN valores.valor_ontem ELSE valores.valor_hoje END AS valor,
           periodo.criado_em
    FROM (
        SELECT 'Armazenamento' AS responsabilidade, 'CPU' AS tipo, 38.00 AS valor_ontem, 42.00 AS valor_hoje
        UNION ALL SELECT 'Armazenamento', 'Memoria', 72.00, 76.00
        UNION ALL SELECT 'Armazenamento', 'Disco', 84.00, 88.00
        UNION ALL SELECT 'Processamento de IA', 'CPU', 76.00, 82.00
        UNION ALL SELECT 'Processamento de IA', 'Memoria', 88.00, 94.00
        UNION ALL SELECT 'Processamento de IA', 'Disco', 68.00, 72.00
        UNION ALL SELECT 'NVR', 'CPU', 62.00, 68.00
        UNION ALL SELECT 'NVR', 'Memoria', 82.00, 88.00
        UNION ALL SELECT 'NVR', 'Disco', 88.00, 92.00
        UNION ALL SELECT 'Gateway de Streaming', 'CPU', 76.00, 82.00
        UNION ALL SELECT 'Gateway de Streaming', 'Memoria', 71.00, 77.00
        UNION ALL SELECT 'Gateway de Streaming', 'Disco', 63.00, 69.00
    ) valores
    CROSS JOIN (
        SELECT 'ONTEM' AS dia, DATE_SUB(CURRENT_TIMESTAMP, INTERVAL 1 DAY) AS criado_em
        UNION ALL SELECT 'HOJE', CURRENT_TIMESTAMP
    ) periodo
) leituras
JOIN servidor s ON s.responsabilidade = leituras.responsabilidade
JOIN componente c ON c.id_servidor = s.id AND c.status = 'ATIVO'
JOIN tipo_componente tc ON tc.id = c.id_tipo AND tc.nome = leituras.tipo
JOIN parametro_limite pl
  ON pl.id_componente = c.id
  AND leituras.valor BETWEEN pl.valor_minimo AND pl.valor_maximo
WHERE NOT EXISTS (
    SELECT 1
    FROM captura existente
    WHERE existente.id_componente = c.id
      AND existente.criado_em >= DATE_FORMAT(leituras.criado_em, '%Y-%m-%d %H:00:00')
      AND existente.criado_em < DATE_ADD(
          DATE_FORMAT(leituras.criado_em, '%Y-%m-%d %H:00:00'),
          INTERVAL 1 HOUR
      )
);

-- =====================================================
-- CONSULTAS DE VALIDAÇÃO ÚTEIS
-- =====================================================

-- 1. Validar se o MAC Address existe na base e se já está vinculado a um servidor:
SELECT 
    e.id AS id_equipamento,
    e.numero_serie,
    e.mac_address,
    e.id_empresa,
    s.id AS id_servidor,
    CASE 
        WHEN s.id IS NOT NULL THEN 'JA_CADASTRADO'
        ELSE 'AUTORIZADO_PARA_CADASTRO'
    END AS situacao
FROM equipamento e
LEFT JOIN servidor s ON s.id_equipamento = e.id
WHERE e.mac_address = '00:1A:2B:3C:4D:5G';

-- 2. Consultar servidores ativos com seus dados de equipamento e empresa:
SELECT 
    s.id,
    e.numero_serie,
    e.mac_address,
    s.hostname,
    s.ip,
    s.status,
    emp.razao_social AS empresa
FROM servidor s
JOIN equipamento e ON s.id_equipamento = e.id
JOIN empresa emp ON e.id_empresa = emp.id;

SELECT * FROM captura;
SELECT * FROM componente;
SELECT * FROM tipo_componente;
SELECT * FROM equipamento;
SELECT * FROM alerta;
SELECT * FROM parametro_limite;

SELECT c.nome, ca.valor, c.unidade_medida, tc.nome, pl.criticidade, a.nivel, a.status
  FROM componente c
  JOIN captura ca ON ca.id_componente = c.id 
  JOIN parametro_limite pl ON ca.parametroId = pl.id
  JOIN alerta a ON pl.alertaId = a.id
  JOIN tipo_componente tc ON c.id_tipo = tc.id;
  
  
	CREATE OR REPLACE VIEW vwListarServidor AS
SELECT
  servidor.id,
  equipamento.numero_serie,
  servidor.hostname,
  servidor.ip,
  equipamento.mac_address,
  servidor.responsabilidade,
  servidor.sistema_operacional,
  servidor.versao_so,
  servidor.status AS stats,
  empresa.razao_social AS empresa_razao_social,
  CONCAT_WS(' - ',
    CONCAT_WS(', ', NULLIF(localidade.logradouro, ''), NULLIF(localidade.bairro, '')),
    CONCAT(localidade.cidade, '/', localidade.estado)
  ) AS localizacao
FROM servidor
JOIN equipamento ON servidor.id_equipamento = equipamento.id
JOIN localidade ON servidor.id_local = localidade.id
JOIN empresa ON equipamento.id_empresa = empresa.id;
    
SELECT * FROM vwListarServidor;


    
    CREATE OR REPLACE VIEW vwListarLocalidades AS
SELECT
  localidade.id,
  CONCAT_WS(' - ',
    CONCAT_WS(', ', NULLIF(localidade.logradouro, ''), NULLIF(localidade.bairro, '')),
    CONCAT(localidade.cidade, '/', localidade.estado)
  ) AS nome,
  empresa.razao_social AS empresa_razao_social
FROM localidade
JOIN empresa ON empresa.localidadeId = localidade.id;

CREATE OR REPLACE VIEW vwValidarNumeroSerie AS
SELECT
  equipamento.id AS id_equipamento,
  equipamento.numero_serie,
  equipamento.mac_address,
  empresa.razao_social AS empresa_razao_social
FROM equipamento
JOIN empresa ON equipamento.id_empresa = empresa.id
WHERE NOT EXISTS (
  SELECT 1
  FROM servidor
  WHERE servidor.id_equipamento = equipamento.id
);
    
    SELECT * FROM vwListarLocalidades;
    
    SELECT * FROM vwValidarNumeroSerie;
    

-- 1. Precisão de 3 casas. Sem isso, 0.035 s é gravado como 0.04
ALTER TABLE captura MODIFY valor DECIMAL(12,3) NOT NULL;
ALTER TABLE parametro_limite
  MODIFY valor_minimo DECIMAL(12,3) NOT NULL,
  MODIFY valor_maximo DECIMAL(12,3) NOT NULL;

-- 2. Servidores que já existem (os 4 do seed): cria os componentes de rede
INSERT INTO componente (nome, unidade_medida, status, id_servidor, id_tipo)
SELECT n.nome, n.unidade, 'ATIVO', s.id, tc.id
FROM servidor s
CROSS JOIN (
    SELECT 'Latência' AS nome, 'ms' AS unidade
    UNION ALL SELECT 'Jitter', 'ms'
    UNION ALL SELECT 'Perda de Pacotes', '%'
    UNION ALL SELECT 'Segundos Perdidos', 's'
) n
JOIN tipo_componente tc ON tc.nome = 'REDE'
WHERE NOT EXISTS (
  SELECT 1 FROM componente c
  WHERE c.id_servidor = s.id AND c.nome = n.nome
);

-- 3. ...e os limites desses componentes
INSERT INTO parametro_limite (valor_minimo, valor_maximo, criticidade, id_componente, alertaId)
SELECT f.minimo, f.maximo, f.crit, c.id, a.id
FROM componente c
JOIN (
    SELECT 'Latência' AS nome, 0.000 AS minimo, 150.000 AS maximo, 'BAIXO' AS crit
    UNION ALL SELECT 'Latência', 150.001, 300.000, 'MEDIO'
    UNION ALL SELECT 'Latência', 300.001, 99999.000, 'CRITICO'
    UNION ALL SELECT 'Jitter', 0.000, 10.000, 'BAIXO'
    UNION ALL SELECT 'Jitter', 10.001, 30.000, 'MEDIO'
    UNION ALL SELECT 'Jitter', 30.001, 99999.000, 'CRITICO'
    UNION ALL SELECT 'Perda de Pacotes', 0.000, 1.000, 'BAIXO'
    UNION ALL SELECT 'Perda de Pacotes', 1.001, 100.000, 'CRITICO'
    UNION ALL SELECT 'Segundos Perdidos', 0.000, 0.035, 'BAIXO'
    UNION ALL SELECT 'Segundos Perdidos', 0.036, 0.500, 'MEDIO'
    UNION ALL SELECT 'Segundos Perdidos', 0.501, 1.000, 'ALTO'
    UNION ALL SELECT 'Segundos Perdidos', 1.001, 99999.000, 'CRITICO'
) f ON f.nome = c.nome
JOIN alerta a ON a.nivel = f.crit
WHERE NOT EXISTS (SELECT 1 FROM parametro_limite p WHERE p.id_componente = c.id);

-- 3b. Leituras iniciais de rede (Latência, Jitter, Perda de Pacotes, Segundos Perdidos)
-- para os servidores do seed; em produção, o coletor insere novas capturas.
INSERT INTO captura (valor, id_componente, parametroId, criado_em)
SELECT leituras.valor, c.id, pl.id, leituras.criado_em
FROM (
    SELECT
        base.hostname,
        base.componente,
        ROUND(GREATEST(0.001, base.valor_base * periodo.fator), 3) AS valor,
        periodo.criado_em
    FROM (
        SELECT 'srv-optikus-storage-01' AS hostname, 'Latência' AS componente, 24.500 AS valor_base
        UNION ALL SELECT 'srv-optikus-storage-01', 'Jitter', 3.200
        UNION ALL SELECT 'srv-optikus-storage-01', 'Perda de Pacotes', 0.050
        UNION ALL SELECT 'srv-optikus-storage-01', 'Segundos Perdidos', 0.010
        UNION ALL SELECT 'srv-optikus-ia-01', 'Latência', 42.800
        UNION ALL SELECT 'srv-optikus-ia-01', 'Jitter', 5.400
        UNION ALL SELECT 'srv-optikus-ia-01', 'Perda de Pacotes', 0.100
        UNION ALL SELECT 'srv-optikus-ia-01', 'Segundos Perdidos', 0.020
        UNION ALL SELECT 'srv-optikus-nvr-01', 'Latência', 185.000
        UNION ALL SELECT 'srv-optikus-nvr-01', 'Jitter', 14.500
        UNION ALL SELECT 'srv-optikus-nvr-01', 'Perda de Pacotes', 0.400
        UNION ALL SELECT 'srv-optikus-nvr-01', 'Segundos Perdidos', 0.180
        UNION ALL SELECT 'srv-optikus-stream-01', 'Latência', 68.300
        UNION ALL SELECT 'srv-optikus-stream-01', 'Jitter', 7.800
        UNION ALL SELECT 'srv-optikus-stream-01', 'Perda de Pacotes', 0.200
        UNION ALL SELECT 'srv-optikus-stream-01', 'Segundos Perdidos', 0.030
        UNION ALL SELECT 'srv-optikus-ia-02', 'Latência', 51.200
        UNION ALL SELECT 'srv-optikus-ia-02', 'Jitter', 6.100
        UNION ALL SELECT 'srv-optikus-ia-02', 'Perda de Pacotes', 0.120
        UNION ALL SELECT 'srv-optikus-ia-02', 'Segundos Perdidos', 0.025
        UNION ALL SELECT 'srv-optikus-nvr-02', 'Latência', 320.000
        UNION ALL SELECT 'srv-optikus-nvr-02', 'Jitter', 35.000
        UNION ALL SELECT 'srv-optikus-nvr-02', 'Perda de Pacotes', 1.500
        UNION ALL SELECT 'srv-optikus-nvr-02', 'Segundos Perdidos', 1.200
    ) base
    CROSS JOIN (
        SELECT 0.90 AS fator, DATE_SUB(CURRENT_TIMESTAMP, INTERVAL 1 DAY) AS criado_em
        UNION ALL SELECT 0.85, DATE_SUB(CURRENT_TIMESTAMP, INTERVAL 5 HOUR)
        UNION ALL SELECT 0.92, DATE_SUB(CURRENT_TIMESTAMP, INTERVAL 4 HOUR)
        UNION ALL SELECT 1.05, DATE_SUB(CURRENT_TIMESTAMP, INTERVAL 3 HOUR)
        UNION ALL SELECT 0.96, DATE_SUB(CURRENT_TIMESTAMP, INTERVAL 2 HOUR)
        UNION ALL SELECT 1.08, DATE_SUB(CURRENT_TIMESTAMP, INTERVAL 1 HOUR)
        UNION ALL SELECT 1.00, CURRENT_TIMESTAMP
    ) periodo
) leituras
JOIN servidor s ON s.hostname = leituras.hostname
JOIN componente c ON c.id_servidor = s.id AND c.status = 'ATIVO' AND c.nome = leituras.componente
JOIN tipo_componente tc ON tc.id = c.id_tipo AND tc.nome = 'REDE'
JOIN parametro_limite pl
  ON pl.id_componente = c.id
  AND pl.ativo = 1
  AND leituras.valor BETWEEN pl.valor_minimo AND pl.valor_maximo
WHERE NOT EXISTS (
    SELECT 1
    FROM captura existente
    WHERE existente.id_componente = c.id
      AND existente.criado_em >= DATE_FORMAT(leituras.criado_em, '%Y-%m-%d %H:00:00')
      AND existente.criado_em < DATE_ADD(
          DATE_FORMAT(leituras.criado_em, '%Y-%m-%d %H:00:00'),
          INTERVAL 1 HOUR
      )
);

-- 4. Servidores novos: já nascem com os 4 componentes e os limites
DROP TRIGGER IF EXISTS trg_servidor_componentes_rede;
DELIMITER $$
CREATE TRIGGER trg_servidor_componentes_rede
AFTER INSERT ON servidor
FOR EACH ROW
BEGIN
  DECLARE v_tipo INT;

  SELECT id INTO v_tipo FROM tipo_componente WHERE nome = 'REDE' LIMIT 1;

  IF v_tipo IS NOT NULL THEN
    INSERT INTO componente (nome, unidade_medida, status, id_servidor, id_tipo)
    SELECT n.nome, n.unidade, 'ATIVO', NEW.id, v_tipo
    FROM (
        SELECT 'Latência' AS nome, 'ms' AS unidade
        UNION ALL SELECT 'Jitter', 'ms'
        UNION ALL SELECT 'Perda de Pacotes', '%'
        UNION ALL SELECT 'Segundos Perdidos', 's'
    ) n;

    INSERT INTO parametro_limite (valor_minimo, valor_maximo, criticidade, id_componente, alertaId)
    SELECT f.minimo, f.maximo, f.crit, c.id, a.id
    FROM componente c
    JOIN (
        SELECT 'Latência' AS nome, 0.000 AS minimo, 150.000 AS maximo, 'BAIXO' AS crit
        UNION ALL SELECT 'Latência', 150.001, 300.000, 'MEDIO'
        UNION ALL SELECT 'Latência', 300.001, 99999.000, 'CRITICO'
        UNION ALL SELECT 'Jitter', 0.000, 10.000, 'BAIXO'
        UNION ALL SELECT 'Jitter', 10.001, 30.000, 'MEDIO'
        UNION ALL SELECT 'Jitter', 30.001, 99999.000, 'CRITICO'
        UNION ALL SELECT 'Perda de Pacotes', 0.000, 1.000, 'BAIXO'
        UNION ALL SELECT 'Perda de Pacotes', 1.001, 100.000, 'CRITICO'
        UNION ALL SELECT 'Segundos Perdidos', 0.000, 0.035, 'BAIXO'
        UNION ALL SELECT 'Segundos Perdidos', 0.036, 0.500, 'MEDIO'
        UNION ALL SELECT 'Segundos Perdidos', 0.501, 1.000, 'ALTO'
        UNION ALL SELECT 'Segundos Perdidos', 1.001, 99999.000, 'CRITICO'
    ) f ON f.nome = c.nome
    JOIN alerta a ON a.nivel = f.crit
    WHERE c.id_servidor = NEW.id
      AND c.id_tipo = v_tipo;
  END IF;
END$$
DELIMITER ;

-- 5. (Opcional) View para ver qual captura caiu em qual limite e alerta
CREATE OR REPLACE VIEW vwCapturaAlerta AS
SELECT
  ca.id AS id_captura,
  ca.criado_em AS data_captura,
  s.id AS id_servidor,
  s.hostname,
  c.nome AS componente,
  ca.valor,
  c.unidade_medida,
  pl.id AS id_parametro,
  pl.valor_minimo,
  pl.valor_maximo,
  pl.criticidade,
  a.id AS id_alerta,
  a.nivel AS nivel_alerta,
  a.status AS status_alerta
FROM captura ca
JOIN componente c ON c.id = ca.id_componente
JOIN servidor s ON s.id = c.id_servidor
JOIN parametro_limite pl ON pl.id = ca.parametroId
JOIN alerta a ON a.id = pl.alertaId;

SELECT * FROM vwCapturaAlerta;

SELECT servidor, componente, tipo_componente, valor_captura, unidade_medida,
       criticidade, nivel_alerta, status_alerta, data_captura
FROM (
    SELECT
        s.hostname        AS servidor,
        c.nome            AS componente,
        tc.nome           AS tipo_componente,
        ca.valor          AS valor_captura,
        c.unidade_medida  AS unidade_medida,
        pl.criticidade    AS criticidade,
        a.nivel           AS nivel_alerta,
        a.status          AS status_alerta,
        ca.criado_em      AS data_captura,
        ROW_NUMBER() OVER (PARTITION BY c.id ORDER BY ca.criado_em DESC, ca.id DESC) AS rn
    FROM captura ca
    JOIN componente c        ON c.id  = ca.id_componente
    JOIN tipo_componente tc  ON tc.id = c.id_tipo
    JOIN servidor s          ON s.id  = c.id_servidor
    JOIN parametro_limite pl ON pl.id = ca.parametroId
    JOIN alerta a            ON a.id  = pl.alertaId
    WHERE tc.nome = 'REDE'
) t
WHERE rn = 1
ORDER BY servidor, componente;

SELECT
    s.hostname        AS servidor,
    c.nome            AS componente,
    tc.nome           AS tipo_componente,
    ca.valor          AS valor_captura,
    c.unidade_medida  AS unidade_medida,
    pl.criticidade    AS criticidade,
    a.nivel           AS nivel_alerta,
    a.status          AS status_alerta,
    ca.criado_em      AS data_captura
FROM captura ca
JOIN componente c        ON c.id  = ca.id_componente
JOIN tipo_componente tc  ON tc.id = c.id_tipo
JOIN servidor s          ON s.id  = c.id_servidor
JOIN parametro_limite pl ON pl.id = ca.parametroId
JOIN alerta a            ON a.id  = pl.alertaId
WHERE pl.criticidade IN ('ALTO', 'CRITICO')
AND ca.criado_em >= NOW() - INTERVAL 1 HOUR
ORDER BY ca.criado_em DESC;

-- =====================================================
-- CIBERSEGURANÇA: análise de segurança (Optikus)
-- Integrado ao banco principal Optikus.
-- Depende da tabela empresa, criada no script principal.
-- Os valores da carga inicial são EXEMPLOS de avaliação
-- (não são medidos pelo coletor); substitua pelos números reais.
-- =====================================================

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
-- CARGA INICIAL (EXEMPLO) PARA EMPRESAS SEM DADOS
-- =====================================================

INSERT INTO ciber_dominio (id_empresa, nome, pontuacao, ordem)
SELECT emp.id, d.nome, d.pontuacao, d.ordem
FROM empresa emp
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
WHERE NOT EXISTS (
    SELECT 1
    FROM ciber_dominio cd
    WHERE cd.id_empresa = emp.id
);

INSERT INTO ciber_zona_risco (id_empresa, nome, pontuacao, ordem)
SELECT emp.id, z.nome, z.pontuacao, z.ordem
FROM empresa emp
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
WHERE NOT EXISTS (
    SELECT 1
    FROM ciber_zona_risco cz
    WHERE cz.id_empresa = emp.id
);

INSERT INTO ciber_vulnerabilidade (id_empresa, mes, criticidade, quantidade)
SELECT emp.id, v.mes, v.criticidade, v.quantidade
FROM empresa emp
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
WHERE NOT EXISTS (
    SELECT 1
    FROM ciber_vulnerabilidade cv
    WHERE cv.id_empresa = emp.id
      AND cv.mes = v.mes
      AND cv.criticidade = v.criticidade
);

-- =====================================================
-- CONFERÊNCIA DOS DADOS DE CIBERSEGURANÇA
-- =====================================================
SELECT * FROM ciber_dominio ORDER BY id_empresa, ordem;
SELECT * FROM ciber_zona_risco ORDER BY id_empresa, ordem;
SELECT * FROM ciber_vulnerabilidade ORDER BY id_empresa, mes, criticidade;
