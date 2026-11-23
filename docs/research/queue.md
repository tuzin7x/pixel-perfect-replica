# Fila de pesquisa do 7x

O agente "Pesquisador semanal" pega o primeiro item com status `pendente`,
faz o estudo, grava o relatório em `docs/research/<slug>.md`, muda o status
para `feito` (com link do PR) e abre um PR. Nunca faz merge, nunca muda o
ledger nem os palpites gravados. Regras: leia `AGENTS.md` e
`src/lib/engine/AGENTS.md`; escolha na validação, leia o teste uma vez;
odds nunca entram no modelo; com amostra pequena, conclua "inconclusivo".

| # | Status | Estudo | Pergunta |
|---|---|---|---|
| 1 | concluído 2026-11-23 (sem vantagem; docs/research/ev-filter.md) | ev-filter | Filtrar palpites por valor (p × odd − 1 ≥ 0), por janela de odd (1,60–2,20) ou por tier S/A/B melhora o ROI com odd real? IC95 por bootstrap. |
| 2 | pendente | tier-threshold | Qual o limiar mínimo de probabilidade por tier (s/a/b/c/d) e formato que maximiza acerto calibrado? |
| 3 | pendente | clv-baseline | Com a série `polymarket_odds_ticks`, qual o CLV médio dos palpites e ele difere por tier/formato/modelo (basis)? |
| 4 | pendente | ensemble-v6v7-logreg | Média em log-odds de V6, V7 e ML logreg melhora o log loss prospectivo frente a cada um? (só com dados de shadow_forecasts) |
| 5 | feito 2026-11-06 (docs/research/map-model.md; em modo sombra) | map-level-model | Modelar mapas (força por mapa + veto) e derivar BO3 melhora o log loss frente ao Elo por série? |
| 6 | pendente (refazer com n ≥ 200 por modelo) | calibration | Os modelos estão calibrados? Curva de confiabilidade e ECE por faixa, com IC; decidir se entra uma camada de calibração (isotônica/Platt) treinada só com previsões prospectivas. Retrato inicial: docs/research/calibration-snapshot-2026-11-06.md |

## Adicionado na big update (2026-11-06)
7. Rating por jogador com elencos PandaScore por partida (o VRS mensal não melhorou; ver `series-lab.md`).
8. Veto real: `liquipedia_map_vetoes` está vazia, porque as páginas de torneio não trazem `{{MapVeto}}`. Avaliar as páginas de partida (`Match:`) dentro do limite de requisições.
9. Ajuste mensal (`tune-study.ts`): rodar todo início de mês; mudanças viram versão nova.

## Apostas de valor (decisão do dono, 2026-11-08)
10. parcial 2026-11-16 (cansaço e escala do preço **fechados**: sem vantagem em duas leituras independentes, β = 0 nas três variáveis; docs/research/fatigue-market.md com n = 105 e docs/research/fatigue-market-2026-11-16.md com n = 230; veto, forma Cito por mapa e LAN continuam bloqueados por falta de dado no banco): **Modelo contra o mercado.** Odd de fechamento da Polymarket como ponto de partida, corrigida por veto real (força nos mapas que sobram, quem escolhe o decisivo), forma dos 5 titulares até a data do jogo (stats por mapa da Cito, embargo de 24h), reservas e trocas recentes, LAN/online, cansaço. Métrica: log loss contra o fechamento e CLV/ROI simulado comprando no ask, em jogos de teste nunca vistos. Linha de base medida em 2026-11-08: nenhum modelo bate o mercado e misturar qualquer peso deles piora a previsão.
11. pronto, aguardando plano 2026-11-09 (coletor append-only construído atrás de `CITO_PRO_ENABLED`, migração 0100, `docs/integrations/cito-pro.md`; o vínculo de séries já roda 1x/dia no grátis; testes (a)/(b)/(c) pré-registrados no diário): **Cobertura Cito.** Rodar `engine/cito-link.ts` em todo o histórico de 2025-2026 e medir a fração dos nossos jogos com veto e stats por tier (amostra de 2026-11-05..08: 61/100 casadas só pelo nome).
12. pendente 2026-11-17 (pré-registro no diário, p13; **bloqueado desde 23/11**: 1 de 100 jogos marcados nos tiers S/1/2/3 e o bot pausado pela p14 não grava palpites novos, então a amostra não cresce): **Informação que o mercado ainda não usou.** Nos tiers S/1/2/3, quando o registro marca "Escalação mudou" (`inputs.redFlags`, R17, só avaliação), o fechamento R47 reage pouco? Métrica: média de (resultado − fechamento) do lado sem mudança, IC95 por bootstrap, leitura única aos 100 jogos marcados. Depois, o mesmo para o veto (coletor grátis da Cito, R50). Nunca vira entrada de modelo sem teste aprovado e decisão da dona.
    - **O que falta para coletar (Cientista Quantitativo, 2026-11-09 ~13h30 UTC, medido com 1 chamada a `/api/v1/health`):**
      - **Cota:** plano FREE, 500 requisições/mês, 421 usadas, 79 restantes, renova em 2026-12-02. O próprio app pausa chamadas automáticas abaixo de 100 restantes (`CITO_AUTOMATIC_RESERVE`, `citoQuota().automaticAllowed`), então um job hoje ficaria parado de saída. Um coletor útil gasta ~1 chamada de veto por série + ~1 de stats por mapa (~3–4 por BO3); ~100 jogos/dia dariam ~10 mil/mês.
      - **Plano:** veto, `lineup-stats`, stats por mapa e por jogador dependem da Cito Pro (compra prevista ~2026-11-11, `docs/agents/time-de-valor.md`).
      - **Licença:** `cito.server.ts` diz "não persistir nem redistribuir payloads da Cito até a licença permitir". Gravar tabela exige a confirmação do dono sobre os termos do plano Pro.
    - **Especificação para quando desbloquear (parâmetros declarados antes de qualquer dado):**
      - Tabelas só de inserção (trigger rejeita UPDATE/DELETE), migração nova a partir de 0066: `cito_series_vetoes` (`cito_match_id`, `match_id` via `engine/cito-link.ts` ou nulo, ordem de bans/picks, mapa decisivo, quem escolheu cada mapa, `source_id`, `source_url`, `fetched_at`, hash do payload) e `cito_map_player_stats` (`cito_map_id`, `cito_match_id`, mapa, início do mapa, jogador, time, kills, deaths, ADR, KAST, rating, `fetched_at`).
      - Só séries terminadas; nada de `lineup-stats` agregado (calculado na data da consulta).
      - Embargo as-of: uma linha só entra numa previsão gravada em `t` se `fetched_at <= t` (data de conhecimento) e o início da série + 24 h <= `t`. O veto do próprio jogo só existe minutos antes do início, então o modelo pré-jogo usa o veto histórico dos dois times (veto provável), nunca o veto da série prevista.
      - Job no `runScheduledResearch`, com lease e `citoQuota` acima da reserva, ordem: jogos das próximas 24 h primeiro (histórico dos 2 times), depois o resto.
      - Primeira medida (antes de qualquer modelo): cobertura por tier com `engine/cito-link.ts` sobre 2025-2026, como pede este item.

