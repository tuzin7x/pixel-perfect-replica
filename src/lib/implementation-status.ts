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
  { area:"Prediction Arena: perfis e patentes",stage:9,state:"pending_integration",
    note:"Perfil próprio (apelido validado, avatar do sistema, privacidade) e 10 patentes originais nas regras arena-ranks-v1. Todos começam em Bronze com 0 XP; XP, ranking e chat ainda não existem." },
  { area:"Prediction Arena: palpites, Coins, XP e ranks",stage:9,state:"pending_integration",
    note:"Palpite pré-jogo com Coins virtuais (50 iniciais, +5 por dia), odd Polymarket gravada pelo servidor no registro (sem odd: regra fixa 2,00×), XP = 20 × odd no acerto e 5 no erro, níveis +25 XP e ranks por nível a partir do 1º palpite liquidado. Liquidação automática pelo placar oficial. Sem ranking público, compra de Coins ou dinheiro real; licença comercial das odds pendente." },
  { area:"FACEIT: identidade verificada e snapshots",stage:3,state:"pending_integration",
    note:"Chave autenticada e descoberta de candidatos a cada 4 h, mas 0 identidades verificadas: o PandaScore não expõe SteamID64 nos perfis, então o vínculo forte automático é impossível e apelido+país fica só como candidato. Vínculo só por revisão manual com fonte. Sem snapshots; treinamento enriquecido pendente." },
  { area:"FACEIT: webhook de organizador",stage:3,state:"pending_integration",
    note:"Endpoint pronto com token em cabeçalho, deduplicação e reconsulta oficial de resultados. Aguarda FACEIT_WEBHOOK_TOKEN no backend, publicação e assinatura no FACEIT App Studio. Eventos ficam isolados das partidas profissionais." },
  { area:"Awpy: demos e estatísticas verificadas",stage:3,state:"pending_integration",
    note:"Parser offline extrai JSON de demos autorizadas; admin atribui SteamIDs às equipes da partida concluída, armazenando data do atestado. Migrações 0005 e 0007 e demos reais necessárias. Alimenta challenger só após amostra/validação." },
  { area:"7x Bot V5: avaliação prospectiva em sombra",stage:4,state:"pending_integration",
    note:"Elo (produção) e V5 (sombra) gravam uma previsão imutável cada antes do início (T-24h, hora do servidor) e são liquidados só por placar oficial. O placar prospectivo no Bot WinRate (só admins) começa em n=0. Os jobs agendados só executam este código depois de publicado; o V5 só seria promovido com IC95 positivo prospectivo." },
  { area:"Bot único AI V2: treinamento por FACEIT/Awpy",stage:4,state:"pending_integration",
    note:"Três filtros aposentados e histórico preservado. Challenger com snapshots as-of T-24h, treino/holdout cronológicos e gate estatístico; segue Elo ou logit até haver evidência externa suficiente. Agentes agendados de 4 em 4h, não contínuos." },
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
  { area:"Motor AI V4 (pesquisa, não aprovado)",stage:7,state:"pending_integration",
    note:"Elo por mapa com séries BO1/BO3/BO5 agrupadas, Glicko e ensemble testados só em pesquisa (docs/etapa-7-ai-v4-2026-11-03.md). Nenhum superou o Elo atual com IC95% positivo no teste lacrado; meta de 65% por formato não atingida; nada promovido." },
  { area:"Probabilidades independentes de odds",stage:4,state:"done",
    note:"Elo de séries com embargo de 24h. Regressão logística Elo+forma só é ativada com amostra e validação cronológica aceitáveis; resumo pré-jogo mostra evidências e riscos. Indicador de 3 barras usa rubrica determinística de evidência (engine/evidence-level.ts), separada da probabilidade; 3 barras só com modelo validado em holdout." },
  { area:"Odds CS2 (Polymarket, somente leitura)",stage:5,state:"done",
    note:"Mercados de vencedor da série vinculados a jogos oficiais por equipes, BO e horário; ambíguos e não vinculados separados. Preço CLOB com ASK/BID/spread, idade e estado; WebSocket com reconexão e REST de reserva. Sem histórico de preços armazenado (sem gráfico); direitos de redistribuição comercial não confirmados." },
  { area:"Probabilidade por mapa e vetos",stage:5,state:"pending_integration",
    note:"Engine BO1/BO3/BO5 e projeção por mapas confirmados implementadas; só produz percentuais com histórico suficiente em cada mapa. Não estima vetos ausentes." },
  { area:"Contexto de azarões no bot único",stage:5,state:"done",
    note:"Compara ranking oficial Valve com Elo independente de odds; destaca quando o modelo contraria a hierarquia oficial, só com amostra válida." },
  { area:"Monitoramento de rotinas, fontes e liquidação",stage:6,state:"done",
    note:"Aba Pós-jogo e saúde: rotinas agendadas, partidas sem atualização, liquidação atrasada, FACEIT e catálogo Polymarket, com último sucesso, falhas e próxima tentativa. Retentativas espaçadas após 3 falhas (máx. 30 min). Só reflete o site publicado depois de publicar." },
  { area:"Avaliação pós-jogo e calibração",stage:6,state:"done",
    note:"Acertos/erros por BO1/BO3/BO5 com IC 95%, Brier/log loss só de previsões com probabilidade, calibração e revisões derivadas da evidência gravada antes do jogo. Escalações datadas por jogo só contam se observadas antes do início; mapas/vetos sem fonte." },
  { area:"Previsões históricas imutáveis e backtest",stage:6,state:"done",
    note:"Snapshot pré-jogo, resolução por resultado, Brier/Log Loss, backtest cronológico e tabela de histórico; resultados aparecem após coleta de amostra real." },
  { area:"Inteligência ao vivo e vídeo",stage:7,state:"pending_integration",
    note:"Central de rounds/jogadores/vetos e player integrados. Probabilidades ajustadas a eventos ao vivo não são oferecidas sem modelo validado para essa finalidade." },
  { area:"Ranking mundial CitoAPI e Valve VRS com fonte oficial de reserva",stage:3,state:"done",
    note:"Ranking mundial via CitoAPI. VRS aceita elencos diferentes da mesma organização e usa, quando a CitoAPI falha, edição oficial datada da ValveSoftware com fonte e data explícitas. Sem scraping HLTV." },
  { area:"Sincronização 24/7",stage:2,state:"done",
    note:"GitHub Actions OIDC: live 5 min, agenda 15 min e histórico 1 página/dia. Pode atrasar por limites do GitHub/provedor." },
];
