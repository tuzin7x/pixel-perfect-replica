# Roadmap e critérios de conclusão — CS2 Intelligence

Atualizado em 2026-11-02. Projeto privado de testes. "Implementado" significa código pronto,
não uma autorização de redistribuição comercial nem resultados estatísticos já validados.

## Funcionalidades concluídas em código

- [x] **Etapa 1**: interface dark mode, login, RLS, PostgreSQL, painel, fichas de partidas
- [x] **Etapa 2**: PandaScore para agenda e resultados, CitoAPI para dados ao vivo de usuários autenticados, liga/edição separada de grupo
- [x] **Etapa 2**: sincronização 24/7 GitHub OIDC sem secrets compartilhados: jogos a cada 5 minutos, agenda a cada 15 minutos
- [x] **Etapa 2**: histórico PandaScore incremental (1 página/dia), títulos antigos corrigidos por ID real
- [x] **Etapa 3**: retrospecto, forma, partidas da equipe, H2H, elenco confirmado pelo scoreboard, fotos quando fornecidas
- [x] **Etapa 3**: favoritos/avisos locais com consentimento; ranking VRS global publicado oficialmente pela Valve
- [x] **Etapa 4**: Elo independente de odds com embargo de 24 horas; modelo logístico treinável em dados históricos, bloqueado se holdout ruim ou insuficiente
- [x] **Etapa 5**: cálculo exato BO1/BO3/BO5 e análise de mapas/vetos confirmados; não inferir vetos não informados
- [x] **Etapa 5**: detector de azarões independente de odds, exige mínimo de amostra
- [x] **Etapa 6**: previsão pré-jogo imutável, resolução posterior pelo resultado, Brier, Log Loss e backtests cronológicos salvos
- [x] **Etapa 7**: rounds, mapa, bomba, economia, jogadores, score e transmissão via CitoAPI quando a fonte disponibiliza

- [x] **Painel**: "Começando em breve" (0–20 min), cronômetro T-minus, reagendamentos confirmados visíveis, jogos só-Polymarket na agenda, palpite antes do kickoff sem exigir mercado

- [x] **Bot WinRate**: liquidação automática em todos os caminhos de sincronização, jobs órfãos encerrados por tempo limite, separação picks/previsões/sinais/abstenções, filtros por modo e status

- [x] **Updates**: notas de versão curadas em pt-BR, status de publicação conferido, sem log de commits
- [x] **Motor v2**: matriz de cobertura, perfil 5/10/20, força dos adversários, snapshots versionados, painel no Admin
- [x] **Laboratório de modelos**: walk-forward com holdout; candidato não superou o Elo (docs/motor-v2-2026-11-03.md)
- [x] **Bot WinRate**: todos os palpites do Painel gravados antes do início e liquidados
- [x] **Odds CS2 (Etapa 5 do orquestrador)**: descoberta paginada, vínculo estrito, estados de preço, WebSocket com reserva REST, encerrados e não vinculados (docs/polymarket-cs2-odds.md)

## O que ainda depende de dados, licença ou execução real

- [ ] **FACEIT**: aprovar manualmente os 5 candidatos no Admin (bloqueio: revisão humana)
- [ ] **Publicação**: scanner ainda aponta leitura de dados competitivos por usuários logados como crítica (bloqueio: decisão do usuário)

- [ ] **Etapa 3/5**: estatísticas por mapa/round e jogadores em quantidade suficiente para alimentar o comparativo e prever mapas; não há licença premium PandaScore/GRID confirmada aqui
- [ ] **Etapa 4/6**: demonstrar amostra suficiente, confirmar ativação real do modelo treinado e conferir resultados de backtest fora da amostra no banco; ausência de amostra é mostrada como indisponível
- [ ] **Etapa 7**: modelo *in-play* validado para alterar probabilidades durante os rounds, diferente de simplesmente exibir estatísticas ao vivo
- [ ] **HLTV/Firecrawl**: automatizar scraping/importação apenas depois de documentar autorização de coleta e redistribuição; pesquisa Firecrawl manual permanece separada
- [ ] **Distribuição comercial**: revisar contratos/licenças antes de liberar conteúdo restrito publicamente ou vincular a produto de apostas
- [ ] **Alertas push reais com aplicativo fechado**: requer serviço de push/permissão e política de notificações, além dos avisos locais atuais

## Regras de qualidade

## Wallet Tracking — validação de 2026-11-22

- [x] Diagnosticar produção, cron, valores e deduplicação; conferir condição Gamma exata e contexto dos 26 vínculos por leitura.
- [x] Aplicar filtro por operação individual e melhorar evidência cronológica sem redesenhar as abas.
- [x] Executar testes, conferir compilação automática e documentar alterações sem publicar.
- [ ] Conferir visualmente os dados reais no Terminal com conta administrativa (bloqueio: a conta disponível tem apenas papel user; acesso recusado corretamente).
- [ ] Atestar vínculo de partida por ID compartilhado entre provedores (bloqueio: a Gamma consultada não forneceu esse ID; conferência contextual não o substitui).

1. Nenhum dado fictício: ausência de informação retorna estado indisponível.
2. Odds nunca entram nas entradas do modelo.
3. Previsões futuras são salvas antes da partida e permanecem imutáveis.
4. Nunca declarar uma partida finalizada apenas por idade; confirmação da fonte ou score vencedor.
5. Estatísticas só aparecem com origem e intervalo de amostra verificáveis.
6. CI GitHub: build, TypeScript e testes, antes de publicar.
