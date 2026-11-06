# Calibração prospectiva — retrato de 2026-11-06

Fonte: `shadow_forecasts` liquidadas (previsões gravadas antes do jogo, última
por jogo e versão). "Disse" = confiança média no lado escolhido; "Acertou" =
taxa real de acerto. Faixas com n < 3 omitidas.

| Modelo | Faixa | n | Disse | Acertou |
|---|---|---|---|---|
| Elo de produção (elo-series-v1/k24) | 50–55% | 41 | 52,4% | 63,4% |
| | 55–60% | 26 | 57,5% | 61,5% |
| | 60–65% | 11 | 62,5% | 54,5% |
| V5 | 50–55% | 25 | 52,9% | 60,0% |
| | 55–60% | 31 | 57,6% | 74,2% |
| | 60–65% | 11 | 62,0% | 72,7% |
| | 65–70% | 6 | 67,4% | 33,3% |
| | 70%+ | 8 | 73,3% | 75,0% |
| V6 | 50–55% | 15 | 52,6% | 46,7% |
| | 55–60% | 8 | 57,5% | 62,5% |
| | 60–65% | 6 | 62,7% | 83,3% |
| | 65–70% | 5 | 68,2% | 40,0% |
| | 70%+ | 8 | 80,3% | 87,5% |
| V7 | 50–55% | 16 | 52,8% | 50,0% |
| | 55–60% | 15 | 57,6% | 53,3% |
| | 60–65% | 4 | 63,7% | 100% |
| | 65–70% | 5 | 66,9% | 80,0% |
| ML (logreg / LightGBM) | várias | 3–8 por faixa | — | oscila muito |

## Leitura honesta
- **Inconclusivo.** Com 4 a 41 jogos por faixa, a margem de erro de cada taxa é
  de ±10 a ±25 pontos. Nenhuma faixa permite concluir que um modelo está
  super ou subconfiante.
- O que vale anotar: o Elo de produção acertou **mais** do que dizia nas faixas
  baixas (50–60%) e **menos** na faixa 60–65% (n=11). Se isso se mantiver com
  mais dados, o corte de 60% do bot não está separando os melhores palpites.
- **Decisão:** não aplicar camada de calibração agora. Refazer este retrato
  quando cada modelo tiver ≥ 200 previsões liquidadas (fila de pesquisa, item 6).
