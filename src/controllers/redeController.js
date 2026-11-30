var redeModel = require("../models/redeModel");
var servidorModel = require("../models/servidorModel");

async function dashboard(req, res) {

    var idServidor = Number(req.body.id_servidor);
    var empresa = req.body.empresa;
    var intervaloMinutos = Number(req.body.intervalo_minutos || 60);

    if (!Number.isSafeInteger(idServidor) || idServidor <= 0) {
        return res.status(400).send("Informe um servidor válido.");
    }

    if (typeof empresa !== "string" || !empresa.trim()) {
        return res.status(400).send("Empresa não informada.");
    }

    if (![60, 360, 1440].includes(intervaloMinutos)) {
        return res.status(400).send("Intervalo inválido.");
    }

    try {

        var servidores = await servidorModel.listar(empresa.trim());

        var servidor = servidores.find(function (item) {
            return Number(item.id) === idServidor;
        });

        if (!servidor) {
            return res.status(404).send(
                "Servidor não encontrado nesta empresa."
            );
        }

        var fim = new Date();

        var inicio = new Date(
            fim.getTime() - intervaloMinutos * 60 * 1000
        );

        var resultados = await Promise.all([
    redeModel.buscarKpis(idServidor, inicio, fim),
    redeModel.buscarEvolucao(idServidor, inicio, fim),
    redeModel.buscarDistribuicao(idServidor, inicio, fim),
    redeModel.buscarAlertas(idServidor, inicio, fim)
]);

        var kpis = resultados[0][0];
        var evolucao = resultados[1];
        var distribuicao = resultados[2];
        var alertas = resultados[3];

        var niveis = ["BAIXO", "MEDIO", "ALTO", "CRITICO"];

        var distribuicaoCompleta = niveis.map(function (nivel) {

            var registro = distribuicao.find(function (item) {
                return item.criticidade === nivel;
            });

            return {
                criticidade: nivel,
                quantidade: registro ? Number(registro.quantidade) : 0
            };
        });

       return res.status(200).json({
    servidor: servidor,
    componente: "REDE",
    intervaloMinutos: intervaloMinutos,
    kpis: kpis,
    evolucao: evolucao,
    distribuicao: distribuicaoCompleta,
    alertas: alertas
});

    } catch (erro) {

        console.error(
            "Erro ao consultar dashboard de rede:",
            erro.sqlMessage || erro
        );

        return res.status(500).send(
            "Erro ao consultar os dados de rede."
        );
    }
}

module.exports = {
    dashboard
};