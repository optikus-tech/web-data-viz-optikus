const PDFDocument = require("pdfkit");
const fs = require("fs");
const path = require("path");

const AZUL = "#173E61";
const TEXTO = "#333333";
const FUNDO = "#EDF3F8";

function formatarData(data) {
    return new Date(data).toLocaleString("pt-BR", {
        timeZone: "America/Sao_Paulo"
    });
}

function numero(valor) {
    if (valor == null || !Number.isFinite(Number(valor))) {
        return "N/D";
    }
    return Number(valor).toFixed(2).replace(".", ",");
}

function temDados(item) {
    return item.totalJanelas > 0 &&
        item.icr != null && Number.isFinite(Number(item.icr));
}

function titulo(doc, texto, tamanho = 14) {
    doc.font("Helvetica-Bold")
        .fontSize(tamanho)
        .fillColor(AZUL)
        .text(texto);

    doc.moveDown(0.5);
}

function paragrafo(doc, texto) {
    doc.font("Helvetica")
        .fontSize(11)
        .fillColor(TEXTO)
        .text(texto, { align: "left" });
}

function verificarEspaco(doc, altura) {
    if (doc.y + altura > doc.page.height - 45) {
        doc.addPage();
    }
}

// TABELA COMPARATIVA

function desenharTabela(doc, servidores) {

    const larguras = [155, 65, 95, 95, 95];
    const cabecalho = [
        "Servidor", "ICR", "Perda total",
        "Maior perda", "Cobertura"
    ];

    const larguraTotal = 505;
    const altura = 32;

    function linha(valores, y, fundo, cor, negrito = false) {

        doc.rect(45, y, larguraTotal, altura).fill(fundo);

        let x = 45;

        valores.forEach((valor, i) => {
            doc.font(negrito ? "Helvetica-Bold" : "Helvetica")
                .fontSize(9)
                .fillColor(cor)
                .text(String(valor), x + 5, y + 10, {
                    width: larguras[i] - 10,
                    height: altura - 10,
                    ellipsis: true,
                    align: i === 0 ? "left" : "center"
                });

            x += larguras[i];
        });
    }

    function iniciarTabela() {
        titulo(doc, "Comparativo dos servidores");
        const y = doc.y;
        linha(cabecalho, y, AZUL, "#FFFFFF", true);
        return y + altura;
    }

    verificarEspaco(doc, 90);

    let y = iniciarTabela();

    servidores.forEach((item, i) => {

        if (y + altura > doc.page.height - 45) {
            doc.addPage();
            y = iniciarTabela();
        }

        const valido = temDados(item);

        linha([
            item.servidor.hostname,
            valido ? `${numero(item.icr)}%` : "N/D",
            valido ? `${numero(item.tempoPerdido)} s` : "N/D",
            valido ? `${numero(item.maiorPerda)} s` : "N/D",
            `${numero(item.cobertura)}%`
        ], y, i % 2 === 0 ? FUNDO : "#FFFFFF", TEXTO);

        y += altura;
    });

    doc.x = 45;
    doc.y = y + 20;
}

// ANALISE INDIVIDUAL

function analisarServidor(item) {

    if (!temDados(item)) {
        return "Não existem dados suficientes para avaliar a continuidade da rede.";
    }

    let analise;

    if (item.criticidades.CRITICO > 0) {
        analise = "Foram identificadas janelas críticas. Recomenda-se investigar a conectividade e os horários de maior perda.";
    } else if (item.criticidades.ALTO > 0) {
        analise = "Foram identificadas instabilidades de criticidade alta. Recomenda-se acompanhar a evolução das perdas.";
    } else if (item.tempoPerdido > 0) {
        analise = "Foram identificadas perdas estimadas, sem ocorrências altas ou críticas.";
    } else {
        analise = "Não foram identificadas perdas nas janelas monitoradas.";
    }

    if (item.cobertura < 100) {
        analise += " A cobertura das capturas está incompleta.";
    }

    return analise;
}

function escreverServidor(doc, item) {

    verificarEspaco(doc, 180);

    titulo(doc, item.servidor.hostname);

    paragrafo(doc, `Capturas: ${item.totalJanelas} de ${item.janelasEsperadas} esperadas.`);
    paragrafo(doc, `Cobertura: ${numero(item.cobertura)}%.`);

    if (temDados(item)) {
        paragrafo(doc, `Índice de Continuidade da Rede: ${numero(item.icr)}%.`);
        paragrafo(doc, `Tempo estimado perdido: ${numero(item.tempoPerdido)} segundos.`);
        paragrafo(doc, `Maior perda em uma janela: ${numero(item.maiorPerda)} segundos.`);

        const c = item.criticidades;

        paragrafo(doc, `Criticidades: ${c.BAIXO} baixas, ${c.MEDIO} médias, ${c.ALTO} altas e ${c.CRITICO} críticas.`);
    }

    doc.moveDown(0.5);
    paragrafo(doc, `Análise: ${analisarServidor(item)}`);
    doc.moveDown(1.5);
}

// ANALISE GERAL

function escreverComparativo(doc, dados) {

    verificarEspaco(doc, 180);
    titulo(doc, "Análise comparativa", 16);

    paragrafo(doc, `Foram registradas ${dados.totalAltos} janelas altas e ${dados.totalCriticos} janelas críticas.`);

    if (dados.menorContinuidade) {
        const s = dados.menorContinuidade;
        paragrafo(doc, `Menor continuidade observada: ${s.servidor.hostname}, com ICR de ${numero(s.icr)}%.`);
    }

    if (dados.maiorImpacto?.tempoPerdido > 0) {
        const s = dados.maiorImpacto;
        paragrafo(doc, `Maior impacto acumulado: ${s.servidor.hostname}, com ${numero(s.tempoPerdido)} segundos estimados de perda. Recomenda-se priorizar sua investigação.`);
    } else {
        paragrafo(doc, dados.menorContinuidade
            ? "Não foram identificadas perdas nas capturas disponíveis."
            : "Não existem dados suficientes para comparar os servidores.");
    }

    doc.moveDown();
    paragrafo(doc, "A comparação deve considerar a cobertura das capturas de cada servidor.");
}

// GERACAO DO PDF

async function gerarRelatorio(dados) {

    const pasta = path.join(__dirname, "relatorios");
    fs.mkdirSync(pasta, { recursive: true });

    const data = dados.fim.toISOString().replace(/[:.]/g, "-");
    const caminho = path.join(pasta, `Optikus_Rede_${data}.pdf`);

    return new Promise((resolve, reject) => {

        const doc = new PDFDocument({ size: "A4", margin: 45 });
        const arquivo = fs.createWriteStream(caminho);

        arquivo.on("finish", () => resolve(caminho));
        arquivo.on("error", reject);
        doc.on("error", reject);
        doc.pipe(arquivo);

        doc.font("Helvetica-Bold").fontSize(26).fillColor(AZUL)
            .text("OPTIKUS", { align: "center" });

        doc.fontSize(16)
            .text("Relatório de Monitoramento de Rede", { align: "center" });

        doc.moveDown();

        paragrafo(doc, `Empresa: ${dados.empresa}`);
        paragrafo(doc, `Gerado em: ${formatarData(new Date())}`);
        paragrafo(doc, `Início: ${formatarData(dados.inicio)}`);
        paragrafo(doc, `Fim: ${formatarData(dados.fim)}`);
        paragrafo(doc, `Servidores avaliados: ${dados.servidores.length}`);

        doc.moveDown(1.5);

        desenharTabela(doc, dados.servidores);

        verificarEspaco(doc, 210);
        titulo(doc, "Análise individual dos servidores", 16);

        dados.servidores.forEach(item => escreverServidor(doc, item));

        escreverComparativo(doc, dados);

        doc.moveDown(2);

        doc.font("Helvetica").fontSize(9).fillColor("#666666")
            .text("Os segundos perdidos representam uma estimativa do impacto da rede, não uma medição direta da perda de imagens de CFTV.");

        doc.moveDown();
        doc.text("Documento gerado automaticamente pelo Optikus Reports.", {
            align: "center"
        });

        doc.end();
    });
}

module.exports = { gerarRelatorio };