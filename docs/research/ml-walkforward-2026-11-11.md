# Validação pesada do ML (walk-forward), 2026-11-11

Pré-registro: `docs/agents/diario-decisoes.md`, entrada "PRÉ-REGISTRO: validação pesada do ML no PC da dona". Código: `ml/cs2ml/walkforward.py`. Execução: fluxo `cs2-ml.yml`, `job = walkforward`, run 42942264311, no runner próprio (notebook da dona), commit `7176be9`.

## Desenho

- Linhas pontuadas em ordem de tempo; a primeira metade só treina.
- A segunda metade (17 116 partidas) foi cortada em 10 blocos seguidos; cada bloco foi previsto por modelos que só viram o que veio antes, menos as últimas 24 h.
- Em cada treino: hiperparâmetros num corte interno 75/25 no tempo (60 tentativas para o LightGBM), calibrador fora da dobra, modelo final no treino inteiro.
- Diferença de log loss por partida contra o Elo do próprio pipeline de ML; bootstrap pareado, B = 20 000; limite superior unilateral corrigido para 4 famílias.
- Tempo: 400,8 s.

## Resultado

| Modelo | Log loss | Brier | Acerto | Diferença contra o Elo | IC95 | Limite corrigido | Blocos melhores |
|---|---|---|---|---|---|---|---|
| Elo (referência) | 0,63739 | 0,22352 | 63,32% | | | | |
| logreg | 0,61972 | 0,21568 | 65,23% | -0,017665 | [-0,020372; -0,014953] | -0,014210 | 10 de 10 |
| lgbm | 0,61910 | 0,21544 | 65,35% | -0,018290 | [-0,020814; -0,015746] | -0,015089 | 10 de 10 |
| logreg_v2 | 0,62028 | 0,21594 | 65,06% | -0,017111 | [-0,019935; -0,014268] | -0,013554 | 10 de 10 |
| lgbm_v2 | 0,61874 | 0,21528 | 65,11% | -0,018645 | [-0,021238; -0,016054] | -0,015368 | 10 de 10 |

## Leitura

- **A hipótese passou para as 4 famílias:** todas preveem melhor que o Elo fora da amostra, em todos os 10 blocos, com cerca de 2 pontos de acerto a mais.
- **As 4 famílias são quase iguais entre si:** a diferença entre a melhor (lgbm_v2) e a mais simples (logreg) é de 0,001 de log loss. O LightGBM com 60 tentativas não ganha da regressão logística, e as features v2 (mapas, mudanças de elenco) não acrescentam nada mensurável sobre as v1.
- **Consequência para o plano:** ajustar mais os mesmos modelos (fase 2) tem pouco a ganhar; o limite é a informação que entra, não o cálculo.
- **Régua do mercado:** no estudo de 10/11 o Elo ficou 0,056 de log loss pior que o fechamento da Polymarket (n = 1 345, outra população de jogos). O ganho de 0,018 fecha cerca de um terço dessa distância; não há evidência de que o ML bata o mercado.

## Limites

- A referência é o Elo calculado dentro do pipeline de ML (feature `elo_p`), não o campeão de produção `elo-series-v1/k24`. A comparação que decide promoção continua sendo a prospectiva, nas linhas de sombra (R27).
- Retrospectivo e lido uma vez. Não registra versão, não promove, não muda palpite.
- Parte do ganho pode ser calibração do Elo, não informação nova; o aumento de acerto (63,3% para 65,2%) indica que não é só isso.
- A comparação com o mercado é indireta (duas amostras diferentes).
