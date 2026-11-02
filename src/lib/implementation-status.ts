export type ImplState = "done" | "pending_integration" | "not_started";

export interface ImplItem {
  area: string;
  stage: number;
  state: ImplState;
  note: string;
}

/** Fonte única do que está pronto, do que depende de integração e do que não existe. */
export const IMPLEMENTATION_STATUS: ImplItem[] = [
  { area: "Interface, navegação e autenticação", stage: 1, state: "done", note: "Login por e-mail e Google; áreas protegidas." },
  { area: "Banco de dados (equipes, partidas, estatísticas, previsões)", stage: 1, state: "done", note: "Tabelas com origem, URL e data de coleta em cada registro." },
  { area: "Arquitetura de provedores", stage: 1, state: "done", note: "Contrato comum, registro, normalização e IDs entre fontes." },
  { area: "Cálculo de séries BO1/BO3/BO5 e métricas (Brier, Log Loss)", stage: 1, state: "done", note: "Funções testadas; aguardam dados reais para serem usadas." },
  { area: "Fonte primária de dados (PandaScore ou GRID)", stage: 2, state: "done", note: "PandaScore conectada ao banco para partidas e resultados básicos; estatísticas premium e licença de uso exigem atenção específica." },
  { area: "Firecrawl", stage: 2, state: "pending_integration", note: "Busca web manual implementada; exige FIRECRAWL_API_KEY. Importação de partidas ainda não existe." },
  { area: "HLTV.org", stage: 2, state: "pending_integration", note: "Bloqueado até haver autorização ou licença." },
  { area: "Importação de partidas, equipes e resultados", stage: 2, state: "done", note: "Sincronização de jogos agendados e recentes implementada; calendário no banco. Agendamento externo exige configuração." },
  { area: "Central de partida com transmissão e retrospecto", stage: 2, state: "done", note: "UI de partida pronta, player Twitch/YouTube/Kick sob demanda, mapas, elencos, forma e H2H quando existirem dados." },
  { area: "Comparações estatísticas entre equipes e jogadores", stage: 3, state: "not_started", note: "" },
  { area: "Modelo quantitativo de probabilidades", stage: 4, state: "not_started", note: "Nenhuma probabilidade é exibida até existir." },
  { area: "Análise por mapa e vetos", stage: 5, state: "not_started", note: "" },
  { area: "Detector de azarões", stage: 5, state: "not_started", note: "" },
  { area: "Histórico de previsões e backtest", stage: 6, state: "not_started", note: "Estrutura de banco pronta; sem previsões registradas." },
  { area: "Análise ao vivo", stage: 7, state: "not_started", note: "Placar da série e página ao vivo já disponíveis; rounds, kills e análise em tempo real ainda não implementados." },
  { area: "Rotinas agendadas de sincronização", stage: 2, state: "not_started", note: "" },
];
