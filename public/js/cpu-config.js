(function (global) {
  "use strict";

  /**
   * Configurações e limiares centralizados do módulo de observabilidade de CPU.
   * Todos os parâmetros podem ser ajustados aqui sem alterar a lógica de cálculo.
   */
  const CPU_CONFIG = Object.freeze({
    LIMIAR_NUCLEO_ALTO_PCT: 80,
    LIMIAR_PICO_CPU_PCT: 80,

    CPU: Object.freeze({
      // Regra "A": Crítico / Investigar (alta utilização + alta frequência + múltiplos núcleos)
      REGRA_A_USO_MIN: 85,
      REGRA_A_FREQ_REL_MIN: 80,
      REGRA_A_NUCLEOS_80_MIN: 50,
      REGRA_A_CONSECUTIVAS: 2,

      // Crítico / Investigar — Frequência baixa sob carga
      FREQ_BAIXA_USO_MIN: 80,
      FREQ_BAIXA_REL_MAX: 60,
      FREQ_BAIXA_CONSECUTIVAS: 2,

      // Alerta — 1 núcleo isolado persistente (X capturas consecutivas)
      NUCLEO_ISOLADO_QTD: 1,
      NUCLEO_ISOLADO_CONSECUTIVAS_X: 3,

      // Alerta — Carga elevada geral
      CARGA_ELEVADA_USO_MIN: 70,
      CARGA_ELEVADA_USO_MAX: 85,
      CARGA_ELEVADA_NUCLEOS_80_MIN: 25,
      CARGA_ELEVADA_NUCLEOS_80_MAX: 50,
      CARGA_ELEVADA_CONSECUTIVAS: 2,

      // Normal
      NORMAL_USO_MAX: 70,
      NORMAL_NUCLEOS_80_MAX: 25,
      BOOST_SAUDAVEL_FREQ_REL_MIN: 80
    }),

    PROCESSOS: Object.freeze({
      ATENCAO_USO_MIN_X1: 15,
      ATENCAO_CONSECUTIVAS_Y1: 3,

      CRITICO_USO_MIN_X2: 40,
      CRITICO_CONSECUTIVAS_Y2: 5,

      LIMITE_RANKING: 5
    }),

    JANELAS_PROCESSOS: Object.freeze([
      { valor: "atual", rotulo: "Atual (última leitura)", horas: 0 },
      { valor: "1h", rotulo: "Última 1 hora", horas: 1 },
      { valor: "3h", rotulo: "Últimas 3 horas", horas: 3 },
      { valor: "6h", rotulo: "Últimas 6 horas", horas: 6 },
      { valor: "12h", rotulo: "Últimas 12 horas", horas: 12 },
      { valor: "24h", rotulo: "Últimas 24 horas", horas: 24 }
    ]),

    // Relatório do analista no front-end: janela fixa de 1 hora atrás a partir do clique
    RELATORIO_ANALISTA_HORAS: 1,

    GRAFICO_NUCLEOS: Object.freeze({
      LIMITE_ROTULOS_TODOS: 16,
      LARGURA_MIN_BARRA_SCROLL_PX: 28
    }),

    INTERVALO_ATUALIZACAO_MS: 10000
  });

  global.CPU_CONFIG = CPU_CONFIG;
})(typeof window !== "undefined" ? window : globalThis);
