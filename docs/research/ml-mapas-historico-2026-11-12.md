# Teste de mapas com o histórico da Liquipedia (2026-11-12)

Pré-registro: diário, 2026-11-11 "teste de mapas com o histórico completo". Run 43191162980
(`cs2-ml.yml`, modo `walkforward`, dataset com `maps:"history"`), 281 s no runner da dona.

- Conjunto: 17 018 partidas fora da amostra, 10 blocos, 60 tentativas, embargo de 24 h;
  81 255 mapas desde 2024-08-01 (coleta ainda sem a categoria C anterior a out/2024).

| família | log loss | Brier | acerto | vs Elo |
|---|---|---|---|---|
| elo | 0,63724 | 0,22341 | 63,4% | — |
| logreg | 0,61973 | 0,21567 | 65,2% | −0,0175 |
| lgbm | 0,61932 | 0,21549 | 65,2% | −0,0179 |
| logreg_v2 | 0,61898 | 0,21533 | 65,2% | −0,0183 |
| lgbm_v2 | 0,61819 | 0,21499 | 65,3% | −0,0190 |

Leitura pré-registrada (pareada, limite corrigido):

- `lgbm_v2` vs `lgbm`: −0,001122 [IC95 −0,001898; −0,000354], limite −0,000242 — passa.
- `logreg_v2` vs `logreg`: −0,000752 [IC95 −0,001134; −0,000362], limite −0,000309 — passa.

Contra o mercado (1 240 jogos com preço real da Polymarket): mercado 0,57887; lgbm_v2 0,60337;
lgbm 0,60444; logreg 0,60610; logreg_v2 0,60710; elo 0,61662. Valor >= 3%: ROI líquido de −6,8% a
−10,3% em todas as famílias (não passa). Palpite >= 60%: lgbm_v2 +3,47% [−1,29%; +8,16%] (intervalo
inclui zero).

Conclusão: mapas e elenco melhoram o modelo de forma pequena e estatisticamente firme; não fecham
a distância para o mercado. Sem troca de produção (R27). Desvio: rodado antes da coleta concluir, a
pedido da dona.

## Conferência com a coleta concluída (17:51 UTC)

Run 43272299871, 90 938 mapas, 16 745 partidas. `logreg_v2` vs `logreg` −0,000762 (passa);
`lgbm_v2` vs `lgbm` −0,000825 [IC95 −0,001714; +0,000049] (não passa). O ganho de mapas é real
mas pequeno e frágil no LightGBM. Mercado 0,5756 contra 0,5969 do melhor modelo (934 jogos).
