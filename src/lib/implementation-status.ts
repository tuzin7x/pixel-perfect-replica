export type ImplState = "done" | "pending_integration" | "not_started";

export interface ImplItem {
  area: string;
  stage: number;
  state: ImplState;
  note: string;
}

/** Única fonte de verdade da implementação. "Done" não implica licença comercial. */
export const IMPLEMENTATION_STATUS: ImplItem[] = [
  { area:"Interface, navegação, autenticação e PostgreSQL",stage:1,state:"done",
    note:"Painel, ficha compacta, login, banco com RLS, favoritos e fontes identificadas." },
  { area:"FACEIT Data API: pesquisa de jogadores e equipes",stage:3,state:"pending_integration",
    note:"Consulta autenticada por nickname exato, com dados e métricas reais no painel admin. Requer FACEIT_API_KEY e não faz vínculo automático com equipes profissionais nem altera probabilidades." },
  { area:"Awpy: processamento de demos de CS2",stage:3,state:"pending_integration",
    note:"Script Python offline exporta resultados de demo autorizada; painel admin importa JSON vinculado a partida concluída. Depende de arquivo .dem real e da migração 0005 no Supabase. Não alimenta o modelo até validação." },
  { area:"PandaScore: agenda, resultados e reconciliação",stage:2,state:"done",
    note:"Rotinas full/live via GitHub OIDC, status de jogos por ID e importação histórica incremental diária. Uso sujeito ao contrato da fonte." },
  { area:"Campeonatos e fases reais",stage:2,state:"done",
    note:"Separa league/serie de group/playoffs e faz backfill periódico de nomes antigos; nunca inventa competição." },
  { area:"CitoAPI: dados de partida ao vivo",stage:2,state:"done",
    note:"Mapa/rounds, scoreboard, jogadores, vetos e link da transmissão; usuários autenticados, cota e delay exibidos. Exibição sujeita à licença de testes." },
  { area:"Firecrawl: monitor de rankings",stage:2,state:"pending_integration",
    note:"Webhook com HMAC recebe eventos e registra comprovante de autenticação. Diffs HLTV não alimentam o ranking sem snapshot completo e autorização de uso." },
  { area:"HLTV: conteúdo automatizado",stage:2,state:"pending_integration",
    note:"Não habilitado. Necessário verificar autorização e termos de redistribuição do conteúdo." },
  { area:"Estatísticas de confrontos, forma e mapas",stage:3,state:"pending_integration",
    note:"Forma, retrospecto, equipes e comparação de mapas funcionam quando há registros reais; estatísticas premium podem estar indisponíveis." },
  { area:"Favoritos e avisos",stage:3,state:"done",
    note:"Favoritos de partidas/equipes e avisos pelo navegador com permissão explícita e site aberto; sem notificações push externas." },
  { area:"Probabilidades independentes de odds",stage:4,state:"done",
    note:"Elo de séries com embargo de 24h. Regressão logística Elo+forma só é ativada com amostra e validação cronológica aceitáveis; resumo pré-jogo mostra evidências e riscos." },
  { area:"Probabilidade por mapa e vetos",stage:5,state:"pending_integration",
    note:"Engine BO1/BO3/BO5 e projeção por mapas confirmados implementadas; só produz percentuais com histórico suficiente em cada mapa. Não estima vetos ausentes." },
  { area:"Detector de azarões",stage:5,state:"done",
    note:"Compara ranking oficial Valve com Elo independente de odds; destaca quando o modelo contraria a hierarquia oficial, só com amostra válida." },
  { area:"Previsões históricas imutáveis e backtest",stage:6,state:"done",
    note:"Snapshot pré-jogo, resolução por resultado, Brier/Log Loss, backtest cronológico e tabela de histórico; resultados aparecem após coleta de amostra real." },
  { area:"Inteligência ao vivo e vídeo",stage:7,state:"pending_integration",
    note:"Central de rounds/jogadores/vetos e player integrados. Probabilidades ajustadas a eventos ao vivo não são oferecidas sem modelo validado para essa finalidade." },
  { area:"Ranking mundial CitoAPI e Valve VRS com fonte oficial de reserva",stage:3,state:"done",
    note:"Ranking mundial via CitoAPI. VRS aceita elencos diferentes da mesma organização e usa, quando a CitoAPI falha, edição oficial datada da ValveSoftware com fonte e data explícitas. Sem scraping HLTV." },
  { area:"Sincronização 24/7",stage:2,state:"done",
    note:"GitHub Actions OIDC: live 5 min, agenda 15 min e histórico 1 página/dia. Pode atrasar por limites do GitHub/provedor." },
];
