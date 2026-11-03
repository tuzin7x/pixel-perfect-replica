# Auditoria de segurança — 03/11/2026

## Correções aplicadas (migração `0009_least_privilege_grants`)
- `anon`: removidos todos os acessos diretos às 33 tabelas públicas (antes tinha SELECT em todas, inclusive `user_roles`, `profiles`, `faceit_webhook_events`). Teste REST: 401/42501.
- `authenticated`: removidos INSERT/UPDATE/DELETE/TRUNCATE genéricos de todas as tabelas. Mantidos só `profiles` UPDATE (próprio, RLS) e `odds_comparisons` INSERT/DELETE (próprio, RLS). Teste REST: PATCH em `matches` e POST em `faceit_webhook_events` → 403.
- `awpy_demo_reports`: coluna `uploaded_by` (ID de conta) não é mais legível por usuários (403); demais colunas seguem (200).
- `pregame_analyses`: leitura apenas para admin (era de qualquer usuário logado; único consumidor é o painel Admin).
- Funções de gatilho: EXECUTE revogado de PUBLIC/anon/authenticated (exceto `set_updated_at`, usado em edição de perfil). `bot_winrate_metrics` sem acesso anon.
- Verificação de interface após a mudança: Painel, Bot WinRate, Histórico, Odds CS2, Rankings, Partidas anteriores, ficha da partida, Admin, Updates, Configurações (desktop) e Painel/Bot WinRate/ficha (mobile) carregaram sem erros de console nem respostas de erro do banco.

## Matriz dos 15 achados críticos (leitura total por usuário logado)
Todos seguem a regra do produto "dados competitivos: usuários logados leem". Nenhum contém PII; nenhuma tabela tem coluna de usuário.

| Tabela | Conteúdo | Quem consome como usuário | Decisão |
|---|---|---|---|
| matches, teams, players, tournaments, rosters, match_maps, map_pool_periods | dados competitivos públicos da PandaScore | Painel, ficha, realtime | mantido, intencional |
| team_statistics, player_statistics | estatísticas de fontes públicas | ficha da partida | mantido, intencional |
| predictions, model_versions, backtest_results | previsões e métricas do modelo (transparência é requisito) | ficha, Histórico e backtest | mantido, intencional |
| bot_picks, pregame_opinions | histórico imutável de palpites | Bot WinRate | mantido, intencional |
| external_ids | IDs públicos de provedores (PandaScore/FACEIT) | ficha (contexto ao vivo) | mantido, intencional |

Nenhum achado foi marcado como ignorado. Marcar como "intencional" requer aprovação do dono do projeto.

## Pendências
- Qualquer pessoa pode criar conta, então "logado" equivale a público na prática. Se o produto precisar restringir, é decisão de negócio (convite/assinatura), não de banco.
- CI do GitHub não pôde ser lido: o repositório é privado e não há conexão GitHub disponível.

## Etapa 2 (03/11/2026 ~05:30 UTC) — migração `0010_restrict_internal_reads`
Scanner antes: 15 críticos + 5 avisos. Depois: 12 críticos + 5 avisos.

Corrigidos (leitura passou a ser só de administrador; código do servidor usa acesso próprio):
- `external_ids` (3.900 vínculos internos de IDs de provedores). Leitores de usuário eram só ferramentas de admin.
- `map_pool_periods` (vazia, nenhuma tela lê).
- `player_statistics` (vazia; só a contagem entra na cobertura e agora é lida pelo servidor).

Testes reais (REST): visitante 401 em todas as tabelas; admin 200; PATCH em matches/bot_picks/pregame_opinions/user_roles e POST em faceit_webhook_events → 403 mesmo com token de admin; `awpy_demo_reports.uploaded_by` → 403.
Limite: só existe uma conta (admin). O comportamento de um membro comum foi conferido pela regra `has_role` e não com um token real de membro comum.

Mantidos por exigirem decisão do dono (conteúdo exibido a todo membro): matches, match_maps, teams, players, tournaments, rosters, team_statistics, predictions, model_versions, backtest_results, bot_picks, pregame_opinions; avisos: maps, data_sources, bot_pick_reviews, bot_catalog_signals, awpy_demo_reports. Nenhum contém dado pessoal, token ou segredo (`data_sources.last_error` vazio hoje).
