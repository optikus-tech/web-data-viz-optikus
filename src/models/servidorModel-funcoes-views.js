// COLE estas funções no src/models/servidorModel.js (antes do module.exports)
// e acrescente os nomes no module.exports. Nada existente é alterado.

function listarUltimasCapturas(empresa, idServidor) {
  var instrucaoSql = `
    SELECT id_servidor, hostname, componente, tipo_componente,
           valor, unidade_medida, criticidade, data_captura
    FROM vwUltimaCapturaComponente
    WHERE empresa_razao_social = ? AND id_servidor = ?
    ORDER BY tipo_componente, componente;
  `;
  return database.executar(instrucaoSql, [empresa, idServidor]);
}

function listarStatusServidores(empresa) {
  var instrucaoSql = `
    SELECT id_servidor, hostname, responsabilidade, ultima_captura, status_real
    FROM vwStatusServidor
    WHERE empresa_razao_social = ?
    ORDER BY hostname;
  `;
  return database.executar(instrucaoSql, [empresa]);
}

function listarAlertasRecentes(empresa) {
  var instrucaoSql = `
    SELECT id_captura, data_captura, id_servidor, hostname,
           componente, tipo_componente, valor, unidade_medida, criticidade
    FROM vwAlertasRecentes
    WHERE empresa_razao_social = ?
    ORDER BY data_captura DESC
    LIMIT 50;
  `;
  return database.executar(instrucaoSql, [empresa]);
}

function resumirAlertasServidores(empresa) {
  var instrucaoSql = `
    SELECT id_servidor, hostname, qtd_baixo, qtd_medio, qtd_alto, qtd_critico, total_capturas
    FROM vwResumoAlertasServidor
    WHERE empresa_razao_social = ?
    ORDER BY qtd_critico DESC, qtd_alto DESC, hostname;
  `;
  return database.executar(instrucaoSql, [empresa]);
}

function listarMediaDiaria(empresa, idServidor, tipoComponente) {
  var instrucaoSql = `
    SELECT dia, media, pico, qtd_capturas
    FROM vwMediaDiariaComponente
    WHERE empresa_razao_social = ? AND id_servidor = ? AND tipo_componente = ?
    ORDER BY dia;
  `;
  return database.executar(instrucaoSql, [empresa, idServidor, tipoComponente]);
}

// No module.exports, acrescente:
//   listarUltimasCapturas,
//   listarStatusServidores,
//   listarAlertasRecentes,
//   resumirAlertasServidores,
//   listarMediaDiaria

