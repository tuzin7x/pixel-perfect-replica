# Etapa 11 — V5 shadow prospectivo automático (2026-11-03)

**Status:** código pronto e testado; **não publicado**. Elo continua em produção, V5 em sombra. Nenhum palpite, odd, stake,
Arena/My Bets, secret ou política existente foi alterado. Base inicial: `89698d6`.

## O que foi feito
| Peça | Arquivo |
|---|---|
| Tabela append-only `shadow_forecasts` + trigger `guard_shadow_forecast` | `drizzle/migrations/0019_shadow_forecasts_prospective.sql` |
| Regras puras (elegibilidade, construção, liquidação, placar) | `src/lib/engine/shadow-forecast.ts` |
| `forecastOnly` (alvo previsto, resultado-placeholder nunca aplicado nem treinado) | `src/lib/engine/ai-v4-lab.ts`, `src/lib/engine/v5-lab.ts` |
| Registro e liquidação no banco | `src/lib/shadow-forecasts.server.ts` |
| Ganchos nos jobs existentes | `src/lib/settlement.server.ts` (`settleOfficialRecords` → registro; `settlePendingLedgers` → liquidação) |
| Leitura admin + painel | `src/lib/shadow-forecasts.functions.ts`, `src/components/shadow-prospective-panel.tsx` (Bot WinRate) |
| Testes | `src/lib/engine/shadow-forecast.test.ts` (19) + ajustes em `settlement.server.test.ts`, `admin-only-tables.test.ts` |

## Política de registro
- Elegível: `upcoming`, duas equipes distintas, BO1/BO3/BO5, início em (agora+1 min, agora+24 h].
- Uma previsão por **(partida, versão)**: `elo-series-v1/k24` (campeão) e `v5-shadow-2026-11-03/hl30-l30` (challenger, config congelada da Etapa 10).
- Ambas calculadas do **mesmo snapshot** de histórico (`finished` com início < agora), resultados com embargo de 24 h; `data_cutoff_at` = agora − 24 h.
- Colunas: match ID, `scheduled_at` (início UTC), `created_at` (relógio do servidor, imposto pelo trigger), versão/papel, `team1_prob`,
  `chosen_team_id` (nulo em 50% = abstenção), `feature_hash` SHA-256, `coverage` (ausências, nº de séries, ajuste ou fallback, motivos), `inputs` (oddsUsed:false).
- Trigger: rejeita partida não-upcoming, início ≤ now(), equipes/formato/horário diferentes da partida, cutoff no futuro e lado fora da partida;
  congela tudo menos o resultado (preenchido uma vez); proíbe DELETE.
- Sem odds o registro acontece normalmente; odds nunca são lidas.

## Liquidação
Mesmas regras de todos os ledgers (`pickSettlementDecision`): placar oficial completo e coerente com o formato → `settled`;
cancelada / horário trocado além da tolerância de 3 h para frente / equipe trocada → `void`; adiada, sem placar ou placar inconsistente → espera.
Defesa extra: registro com `created_at ≥ scheduled_at` → `void recorded_after_kickoff`. Update condicionado a `outcome='pending'` (concorrência).
Etapas isoladas: falha ou timeout vira `issue` no log do job (`partial`), sem bloquear os ledgers visíveis.

## Placar (Bot WinRate, só admins)
Só conta partidas com **as duas** previsões liquidadas (pareadas). Por formato: n, acerto com Wilson 95%, Brier, log loss e
Δ log loss pareado com bootstrap por dia. Menos de 30 pares → "amostra insuficiente"; 0 → "aguardando partidas".
Pendentes, anuladas (por motivo) e sem par são exibidas. O quadro retrospectivo da Etapa 10 agora tem o rótulo "Retrospectivo".

## Evidência real (03/11 ~20:50 UTC)
- Teste do trigger em bloco revertido (nada persistiu): duplicata rejeitada; finished→`shadow_match_not_upcoming`; equipes trocadas,
  horário divergente e cutoff futuro rejeitados; edição de probabilidade, resultado incoerente, re-liquidação e DELETE rejeitados;
  conta não-admin vê 0 linhas e não insere; anon sem acesso.
- Execução real do job de registro: **48 previsões** (24 jogos × 2 modelos), todas antes do início; 2ª execução: 0 novas (idempotente).
  Liquidação: 0 (nenhum desses jogos terminou ainda). Duração ~0,4–0,9 s.
- Painel em 1440 px e 390 px: "aguardando partidas", n=0, 48 pendentes, sem erros nem overflow.
- Suíte: 93 arquivos, 692 testes OK; typecheck OK.

## Automação — o que está e o que não está ativo
- Agendamentos existentes ativos: `cs2-sync-full` (:07/:22/:37/:52 → registro), `cs2-sync-live` (3 min) e `cs2-settle-ledgers` (5 min → liquidação).
- **Eles chamam o site publicado**, que ainda roda o código antigo. Enquanto não houver publicação, o registro/liquidação automáticos **não** rodam
  pelo cron; só rodam quando a prévia aberta dispara a sincronização do navegador ou por execução manual. Não alego automação ativa em produção.
- Nenhum cron novo foi criado.

## Como verificar após publicar
1. `select model_role,count(*),bool_and(created_at<scheduled_at) from shadow_forecasts group by 1;` cresce a cada ~15 min.
2. `data_sync_logs.details->'settlement'` mostra `shadowRecorded` / `shadowSettled`.
3. Bot WinRate → "Placar prospectivo": pendentes caem e n sobe conforme os jogos terminam.

## Riscos e limites
- Descanso/carga do V5 usam horários conhecidos de outros jogos; no histórico só jogos encerrados entram — pequena diferença de definição, sem vazamento de resultado.
- O histórico é relido a cada execução com jogos novos (~2,3 mil linhas, paginado), dentro do orçamento atual.
- BO5 deve continuar sem conclusão por muito tempo. Nenhuma meta (62%/65%) é declarada.
- CI do GitHub e SHA final não verificáveis daqui.
