const os = require("node:os");
const path = require("node:path");
const { randomBytes } = require("node:crypto");
const fs = require("node:fs");

require("dotenv").config({ path: path.join(__dirname, "..", ".env") });

const mysql = require("mysql2/promise");
const servidorModel = require("../src/models/servidorModel");

const NOME_SERVIDOR_TESTE = "optikus-local-ciber-teste";
const QUANTIDADE_AMOSTRAS = 7;
const INTERVALO_MS = 10_000;

function aguardar(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function cpuPercentual() {
  const antes = os.cpus();
  await aguardar(1000);
  const depois = os.cpus();
  let total = 0;
  let ocioso = 0;

  depois.forEach((cpu, indice) => {
    const anterior = antes[indice];
    if (!anterior) return;
    for (const tipo of Object.keys(cpu.times)) {
      const delta = cpu.times[tipo] - anterior.times[tipo];
      total += delta;
      if (tipo === "idle") ocioso += delta;
    }
  });

  return total ? Number(((1 - ocioso / total) * 100).toFixed(2)) : 0;
}

function discoPercentual() {
  const drive = process.env.SystemDrive || "C:";
  const info = fs.statfsSync(`${drive}\\`);
  if (!info.blocks) throw new Error("Não foi possível ler o uso do disco local.");
  return Number(((1 - info.bfree / info.blocks) * 100).toFixed(2));
}

function memoriaPercentual() {
  return Number(((1 - os.freemem() / os.totalmem()) * 100).toFixed(2));
}

async function localizarOuCriarServidor(conexao) {
  const [empresas] = await conexao.query(
    "SELECT id, razao_social, localidadeId FROM empresa WHERE status = 'ATIVA' ORDER BY id"
  );

  const nomeEmpresa = process.env.OPTIKUS_EMPRESA;
  const empresa = nomeEmpresa
    ? empresas.find((item) => item.razao_social === nomeEmpresa)
    : empresas.length === 1 ? empresas[0] : null;

  if (!empresa) {
    throw new Error("Defina OPTIKUS_EMPRESA no .env para escolher a empresa local de teste.");
  }

  const [existentes] = await conexao.query(
    `SELECT servidor.id
       FROM servidor
       JOIN equipamento ON equipamento.id = servidor.id_equipamento
      WHERE equipamento.id_empresa = ? AND servidor.hostname = ?
      LIMIT 1`,
    [empresa.id, NOME_SERVIDOR_TESTE]
  );

  if (existentes.length) return { id: existentes[0].id, empresa: empresa.razao_social };

  const sufixo = randomBytes(4).toString("hex").toUpperCase();
  const serie = `LOCAL-CIBER-${sufixo}`;
  const mac = `02:00:${sufixo.slice(0, 2)}:${sufixo.slice(2, 4)}:${sufixo.slice(4, 6)}:${sufixo.slice(6, 8)}`;
  await conexao.query(
    "INSERT INTO equipamento (numero_serie, mac_address, id_empresa) VALUES (?, ?, ?)",
    [serie, mac, empresa.id]
  );

  const resultado = await servidorModel.cadastrar({
    hostname: NOME_SERVIDOR_TESTE,
    ip: "127.0.0.1",
    sistemaOperacional: `${os.type()} ${os.release()}`.slice(0, 80),
    versaoSo: os.release().slice(0, 50),
    responsabilidade: "Armazenamento",
    idLocal: empresa.localidadeId,
    numeroSerie: serie,
    empresa: empresa.razao_social
  });

  if (!resultado.affectedRows) throw new Error("Não foi possível cadastrar o servidor local de teste.");
  return { id: resultado.insertId, empresa: empresa.razao_social };
}

async function gravarAmostra(conexao, idServidor, metricas) {
  const [componentes] = await conexao.query(
    `SELECT componente.id, tipo_componente.nome AS tipo
       FROM componente
       JOIN tipo_componente ON tipo_componente.id = componente.id_tipo
      WHERE componente.id_servidor = ? AND componente.status = 'ATIVO'`,
    [idServidor]
  );

  const porTipo = new Map(componentes.map((item) => [item.tipo, item.id]));
  for (const [tipo, valor] of Object.entries(metricas)) {
    const idComponente = porTipo.get(tipo);
    if (!idComponente) throw new Error(`Componente ${tipo} não encontrado no servidor local de teste.`);

    const [parametros] = await conexao.query(
      `SELECT id FROM parametro_limite
        WHERE id_componente = ? AND ativo = 1
          AND valor_minimo <= ? AND valor_maximo >= ?
        ORDER BY valor_minimo DESC LIMIT 1`,
      [idComponente, valor, valor]
    );
    if (!parametros.length) throw new Error(`Nenhuma faixa ativa cobre o valor local de ${tipo}: ${valor}.`);

    await conexao.query(
      "INSERT INTO captura (valor, id_componente, parametroId, criado_em) VALUES (?, ?, ?, CURRENT_TIMESTAMP)",
      [valor, idComponente, parametros[0].id]
    );
  }
}

async function main() {
  if (process.platform !== "win32") {
    throw new Error("Este coletor local usa os contadores do Windows.");
  }

  const host = String(process.env.DB_HOST || "").toLowerCase();
  if (!["localhost", "127.0.0.1", "::1"].includes(host)) {
    throw new Error("Por segurança, a coleta local só grava quando DB_HOST é localhost ou 127.0.0.1.");
  }

  const conexao = await mysql.createConnection({
    host: process.env.DB_HOST,
    database: process.env.DB_DATABASE,
    user: process.env.DB_USER,
    password: process.env.DB_PASSWORD,
    port: Number(process.env.DB_PORT || 3306)
  });

  try {
    const servidor = await localizarOuCriarServidor(conexao);
    console.log(`Coletando métricas locais para ${NOME_SERVIDOR_TESTE} (servidor ${servidor.id}).`);
    console.log(`Empresa: ${servidor.empresa}. Serão gravadas ${QUANTIDADE_AMOSTRAS} amostras de CPU, memória e disco.`);

    for (let indice = 0; indice < QUANTIDADE_AMOSTRAS; indice += 1) {
      const metricas = {
        CPU: await cpuPercentual(),
        Memoria: memoriaPercentual(),
        Disco: discoPercentual()
      };

      await gravarAmostra(conexao, servidor.id, metricas);
      console.log(
        `Amostra ${indice + 1}/${QUANTIDADE_AMOSTRAS}: ` +
        `CPU ${metricas.CPU}% | RAM ${metricas.Memoria}% | Disco ${metricas.Disco}%`
      );

      if (indice < QUANTIDADE_AMOSTRAS - 1) await aguardar(INTERVALO_MS);
    }

    console.log("Coleta concluída. Atualize a tela Cibersegurança e gere o relatório PDF.");
  } finally {
    await conexao.end();
  }
}

main().catch((erro) => {
  console.error("Falha na coleta local:", erro.message || erro);
  process.exitCode = 1;
});
