const path = require("path");
const dotenv = require("dotenv");

// Carrega as configuracoes do bot de relatorios
dotenv.config({
    path: path.join(__dirname, ".env"),
    override: true
});

// Reaproveita as configuracoes do banco do projeto
dotenv.config({
    path: path.join(
        __dirname,
        "..",
        process.env.ARQUIVO_ENV_BANCO || ".env"
    )
});

const { analisarRede } = require("./rede/analisarRede");
const { gerarRelatorio } = require("./rede/gerarRelatorio");
const { enviarRelatorio } = require("./servicos/enviarSlack");

const intervaloMinutos = Number(
    process.env.RELATORIO_INTERVALO_MINUTOS || 240
);

const intervalo = intervaloMinutos * 60 * 1000;

let gerando = false;

async function executarRelatorio() {

    if (gerando) {
        return;
    }

    gerando = true;

    try {

        console.log("Consultando dados de rede...");

        const dados = await analisarRede();

        console.log("Gerando relatório...");

        const caminhoArquivo = await gerarRelatorio(dados);

        console.log("PDF gerado em:", caminhoArquivo);

        console.log("Enviando relatório ao Slack...");

        await enviarRelatorio(
            caminhoArquivo,
            "Optikus - Relatório de Rede",
            "*Relatório de monitoramento de rede*\n\n" +
            `Período analisado: ${dados.periodo} minutos\n` +
            `Servidores avaliados: ${dados.servidores.length}\n` +
            `Janelas altas: ${dados.totalAltos}\n` +
            `Janelas críticas: ${dados.totalCriticos}\n\n` +
            "Consulte o PDF para visualizar os indicadores " +
            "e a análise comparativa."
        );

        console.log("Relatório enviado com sucesso!");

    } catch (erro) {

        console.error(
            "Erro ao gerar relatório:",
            erro.message
        );

    } finally {

        gerando = false;

    }
}

async function iniciar() {

    console.log("Optikus Reports iniciado!");

    console.log(
        `Intervalo de envio: ${intervaloMinutos} minutos.`
    );

    // Gera imediatamente apenas quando solicitado para teste
    if (process.argv.includes("--teste")) {

        await executarRelatorio();
        return;

    }

    setInterval(executarRelatorio, intervalo);
}

iniciar();