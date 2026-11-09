# Fila de pesquisa do 7x

O agente "Pesquisador semanal" pega o primeiro item com status `pendente`,
faz o estudo, grava o relatório em `docs/research/<slug>.md`, muda o status
para `feito` (com link do PR) e abre um PR. Nunca faz merge, nunca muda o
ledger nem os palpites gravados. Regras: leia `AGENTS.md` e
`src/lib/engine/AGENTS.md`; escolha na validação, leia o teste uma vez;
odds nunca entram no modelo; com amostra pequena, conclua "inconclusivo".

| # | Status | Estudo | Pergunta |
|---|---|---|---|
| 1 | pendente | ev-filter | Filtrar palpites por valor (p × odd − 1 ≥ 0), por janela de odd (1,60–2,20) ou por tier S/A/B melhora o ROI com odd real? IC95 por bootstrap. |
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
10. parcial 2026-11-09 (docs/research/fatigue-market.md: cansaço e escala do preço, sem vantagem, β = 0; veto, forma Cito por mapa e LAN bloqueados por falta de dado no banco; refazer `fatigue-market-study.ts` sem mudar parâmetros com ≥ 150 jogos após 09/11 09:06 UTC): **Modelo contra o mercado.** Odd de fechamento da Polymarket como ponto de partida, corrigida por veto real (força nos mapas que sobram, quem escolhe o decisivo), forma dos 5 titulares até a data do jogo (stats por mapa da Cito, embargo de 24h), reservas e trocas recentes, LAN/online, cansaço. Métrica: log loss contra o fechamento e CLV/ROI simulado comprando no ask, em jogos de teste nunca vistos. Linha de base medida em 2026-11-08: nenhum modelo bate o mercado e misturar qualquer peso deles piora a previsão.
11. pendente: **Cobertura Cito.** Rodar `engine/cito-link.ts` em todo o histórico de 2025-2026 e medir a fração dos nossos jogos com veto e stats por tier (amostra de 2026-11-05..08: 61/100 casadas só pelo nome).
