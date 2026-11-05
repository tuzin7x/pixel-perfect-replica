# Etapa 12 — V6 (tier + atualização rápida) e comparação com o mercado

**Data:** 2026-11-04 · **Estado:** código pronto e testado; aguardando merge/publicação e a migração 0021.

## Diagnóstico de partida (números do próprio repositório)

O campeão em produção (`elo-series-v1`, K=24, embargo 24h) no teste retrospectivo da Etapa 10:

| Métrica | Elo | Moeda |
|---|---|---|
| Acerto | 57,4% (253/440) | 50% |
| Brier | 0,2387 | 0,250 |
| Log loss | 0,670 | 0,693 |

Seleção ≥60%: 62,6% em 139 jogos (cobertura 34,7%). V2–V5 tentaram Glicko, Elo por mapa, decaimento,
camada logística com forma/descanso/fase — tudo **inconclusivo**. O que nenhuma versão tentou:

1. **Tier do evento.** Toda equipe nova começava em 1500. Além disso, o normalizador do PandaScore gravava
   `tier: null` em todos os torneios — o dado nunca chegou ao banco. **Corrigido** (`providers/pandascore.ts`),
   e um payload sem tier não apaga mais um tier conhecido.
2. **Embargo de 24h.** No meio de um campeonato, o resultado de ontem não contava. Junto com o registro em T-24h,
   o bot chegava a ignorar até dois dias de informação do próprio evento.
3. **Comparação com o mercado.** Só 15 jogos do teste tinham odds; não havia como saber se o bot ganha das odds.

## O que foi feito

### V6 (`src/lib/engine/v6-lab.ts`)
- Elo por mapa (2-0 pesa mais que 2-1), uma força para BO1/BO3/BO5 via `seriesFromMap`.
- Rating inicial = 1500 + 50 × degrau do tier do primeiro evento (S +2, A +1, B 0, C −1, D −2; desconhecido 0).
- K provisório: K × (1 + 1,5/√(1+séries)) — equipe nova converge mais rápido.
- Disponibilidade por duração: um resultado conta após BO1 2h / BO3 5h / BO5 8h do início planejado; no backtest
  soma-se ainda 6h de antecedência, igual ao registro prospectivo.
- Com tudo desligado, o V6 é idêntico ao Elo por mapa do laboratório V4 (teste de âncora).
- Parâmetros prospectivos `V6_SHADOW_PARAMS` (k16 / tier50 / boost1.5 / duração) **pré-declarados** antes de
  qualquer execução com dados reais.

### Registro prospectivo
- `recordShadowV6Forecasts` grava o V6 em `shadow_forecasts` como segundo desafiante, de **6h até o início**,
  com o mesmo trigger (hora do servidor, imutável, liquidação só por placar oficial). Não exige migração.
- O placar prospectivo (Bot WinRate, só admins) agora mostra **Elo vs V5** e **Elo vs V6** separados; cada
  placar pareia o campeão apenas com a sua versão.

### Mercado (`engine/market-benchmark.ts`, `market-snapshots.server.ts`, migração `0021`)
- Uma cotação Polymarket (série) por jogo, capturada pelo servidor nos 30 min antes do início, em tabela
  só-admin e imutável. **Nunca entra em modelo algum.**
- Depois da liquidação: log loss modelo vs mercado (pareado, IC95 bootstrap) e ROI simulado apostando 1 unidade
  no lado do modelo só quando a probabilidade supera o preço de compra em ≥3 pontos, pagando o preço de compra.
- Sem a migração aplicada, o job ignora a etapa sem erro e o painel mostra "indisponível".

## Como validar

1. **Aplicar** `drizzle/migrations/0021_market_kickoff_snapshots.sql` no Supabase (SQL editor).
2. **Retrospectivo:** exportar as partidas finalizadas (SQL no cabeçalho de `scripts/research/v6-study.ts`) e rodar
   `bun scripts/research/v6-study.ts finished.json out.json`. Hoje quase todos os tiers estão vazios
   (`tierCoverage` no relatório); o efeito do tier só aparece depois que as sincronizações preencherem os torneios.
3. **Prospectivo (o que decide):** acompanhar o placar Elo vs V6 e a tabela "Modelos vs mercado". Nada é concluído
   antes de 30 jogos pareados por formato; promoção só com IC95 da diferença de log loss acima de zero.

## Parte 2 — histórico completo da era CS2 (a mudança grande)

O banco tinha ~2.500 séries finalizadas, quase todas de 2026; 31% dos jogos do teste tinham uma equipe com menos de
5 séries. Nenhum ajuste de modelo compensa falta de dados.

- Novo modo `history_cs2` (`providers/history-cs2.ts`, job `scheduled_history_cs2`): percorre o `/past` do PandaScore
  do mais novo ao mais antigo até o lançamento do CS2 (2023-09-27), 2 páginas a cada 15 min
  (`.github/workflows/cs2-sync.yml`), com checkpoint durável e a mesma regra de fronteira do arquivo de 2026.
- Ele reimporta 2026 de propósito: essas partidas foram gravadas quando o tier era descartado; a reimportação
  (idempotente) preenche `tournaments.tier`, que o V6 usa.
- `prediction-jobs.server.ts`: o Elo passa a ler até 25.000 partidas (antes 5.000, que cortaria o arquivo novo).
- A certificação BO3 (`certifyBo3Elo`) é recalculada a cada execução, então o holdout fica maior e mais confiável
  automaticamente — sem mudar as regras de publicação do pick.
- Estimativa de duração: algumas dezenas de horas de jobs até a fronteira (depende do volume do PandaScore e do plano).
  Se o plano não liberar o histórico antigo, o job registra o erro HTTP no log, sem inventar dados.

## O que NÃO foi feito (e por quê)
- Nenhum número de melhora é declarado: não há acesso ao banco de produção nesta sessão; o V6 não foi rodado em
  dados reais.
- Elo por jogador / ajuste por troca de elenco: `pandascore_roster_observations` tem 21 linhas e as escalações não
  têm data de entrada — não dá para saber, as-of, quem jogou cada partida.
- Ranking como baseline: não há snapshots históricos datados de ranking no banco.
- O pick visível (`pickDisplay`) e o WinRate não mudam: continuam vindo do modelo registrado e validado.
