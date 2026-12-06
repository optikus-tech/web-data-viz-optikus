const redeModel = require("../../src/models/redeModel");
const servidorModel = require("../../src/models/servidorModel");

async function analisarRede() {

    const periodo = Number(
        process.env.RELATORIO_PERIODO_MINUTOS || 240
    );

    const fim = new Date();

    const inicio = new Date(
        fim.getTime() - periodo * 60 * 1000
    );

    const empresa = process.env.OPTIKUS_EMPRESA;

    const servidores = await servidorModel.listar(empresa);

    if (!servidores.length) {
        throw new Error("Nenhum servidor encontrado.");
    }

    const resultados = [];

    for (const servidor of servidores) {

        const [kpis, evolucao, distribuicao, alertas] =
            await Promise.all([
                redeModel.buscarKpis(servidor.id, inicio, fim),
                redeModel.buscarEvolucao(servidor.id, inicio, fim),
                redeModel.buscarDistribuicao(servidor.id, inicio, fim),
                redeModel.buscarAlertas(servidor.id, inicio, fim)
            ]);

        const dados = kpis[0];

        const totalJanelas = Number(dados.totalJanelas || 0);

        const criticidades = {
            BAIXO: 0,
            MEDIO: 0,
            ALTO: 0,
            CRITICO: 0
        };

        distribuicao.forEach(item => {
            criticidades[item.criticidade] =
                Number(item.quantidade);
        });

        resultados.push({
            servidor,
            totalJanelas,
            janelasEsperadas: periodo,

            cobertura: totalJanelas / periodo * 100,

            icr: totalJanelas > 0
                ? Number(dados.indiceContinuidade)
                : null,

            tempoPerdido: Number(dados.tempoPerdido || 0),
            maiorPerda: Number(dados.maiorPerda || 0),

            criticidades,
            evolucao,
            alertas
        });
    }

    const monitorados = resultados.filter(
        item => item.totalJanelas > 0
    );

    const ranking = [...monitorados].sort(
        (a, b) => a.icr - b.icr
    );

    const totalCriticos = resultados.reduce(
        (total, item) =>
            total + item.criticidades.CRITICO,
        0
    );

    const totalAltos = resultados.reduce(
        (total, item) =>
            total + item.criticidades.ALTO,
        0
    );

    const maiorImpacto = [...monitorados].sort(
        (a, b) => b.tempoPerdido - a.tempoPerdido
    )[0];

    return {
        empresa,
        inicio,
        fim,
        periodo,
        servidores: resultados,
        totalCriticos,
        totalAltos,
        menorContinuidade: ranking[0] || null,
        maiorImpacto: maiorImpacto || null
    };
}

module.exports = {
    analisarRede
};