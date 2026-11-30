var database = require("../database/config");

function buscarKpis(idServidor, inicio, fim) {
    var instrucaoSql = `
        SELECT
            COUNT(ca.id) AS totalJanelas,
            COUNT(ca.id) * 60 AS tempoMonitorado,

            ROUND(
                (1 - SUM(ca.valor) / 
                NULLIF(COUNT(ca.id) * 60, 0)) * 100,
                2
            ) AS indiceContinuidade,

            SUM(ca.valor) AS tempoPerdido,
            MAX(ca.valor) AS maiorPerda

        FROM captura ca
        JOIN componente c ON c.id = ca.id_componente
        JOIN tipo_componente tc ON tc.id = c.id_tipo

        WHERE c.id_servidor = ?
        AND tc.nome = 'REDE'
        AND c.nome = 'Segundos Perdidos'
        AND ca.criado_em >= ?
        AND ca.criado_em < ?;
    `;

    return database.executar(instrucaoSql, [
        idServidor, inicio, fim
    ]);
}

function buscarEvolucao(idServidor, inicio, fim) {
    var instrucaoSql = `
        SELECT
            ca.criado_em AS horario,
            ca.valor AS segundosPerdidos

        FROM captura ca
        JOIN componente c ON c.id = ca.id_componente
        JOIN tipo_componente tc ON tc.id = c.id_tipo

        WHERE c.id_servidor = ?
        AND tc.nome = 'REDE'
        AND c.nome = 'Segundos Perdidos'
        AND ca.criado_em >= ?
        AND ca.criado_em < ?

        ORDER BY ca.criado_em ASC;
    `;

    return database.executar(instrucaoSql, [
        idServidor, inicio, fim
    ]);
}

function buscarDistribuicao(idServidor, inicio, fim) {
    var instrucaoSql = `
        SELECT
            pl.criticidade,
            COUNT(ca.id) AS quantidade

        FROM captura ca
        JOIN componente c ON c.id = ca.id_componente
        JOIN tipo_componente tc ON tc.id = c.id_tipo
        JOIN parametro_limite pl ON pl.id = ca.parametroId

        WHERE c.id_servidor = ?
        AND tc.nome = 'REDE'
        AND c.nome = 'Segundos Perdidos'
        AND ca.criado_em >= ?
        AND ca.criado_em < ?

        GROUP BY pl.criticidade

        ORDER BY FIELD(
            pl.criticidade,
            'BAIXO',
            'MEDIO',
            'ALTO',
            'CRITICO'
        );
    `;

    return database.executar(instrucaoSql, [
        idServidor, inicio, fim
    ]);
}

function buscarAlertas(idServidor, inicio, fim) {

    var instrucaoSql = `
        SELECT
            ca.id AS idCaptura,
            ca.valor AS segundosPerdidos,
            ca.criado_em AS horario,
            pl.criticidade,
            s.hostname

        FROM captura ca

        JOIN componente c
            ON c.id = ca.id_componente

        JOIN tipo_componente tc
            ON tc.id = c.id_tipo

        JOIN parametro_limite pl
            ON pl.id = ca.parametroId

        JOIN servidor s
            ON s.id = c.id_servidor

        WHERE c.id_servidor = ?
        AND tc.nome = 'REDE'
        AND c.nome = 'Segundos Perdidos'
        AND pl.criticidade IN ('ALTO', 'CRITICO')
        AND ca.criado_em >= ?
        AND ca.criado_em < ?

        ORDER BY ca.criado_em DESC, ca.id DESC

        LIMIT 10;
    `;

    return database.executar(instrucaoSql, [
        idServidor, inicio, fim
    ]);
}

module.exports = {
    buscarKpis,
    buscarEvolucao,
    buscarDistribuicao,
    buscarAlertas
};