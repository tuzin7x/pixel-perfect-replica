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

## ROI fora da amostra com preços reais (segunda execução, run 42944502191, commit `e0bcf7d`)

Pré-registro: diário, "PRÉ-REGISTRO: ROI fora da amostra do ML com preços históricos reais". Preços: negócios executados na Polymarket, ligados aos nossos jogos (`docs/research/data/polymarket-linked-fixtures-2026-09-26_2026-11-09.csv`, 1 752 jogos ligados, 0 com vencedor divergente). Entram os 1 345 jogos que estão fora da amostra E têm pelo menos 3 negócios nos 60 min antes do início. Entrada = preço médio desses negócios; custo = taxa de 0,05 × p × (1 − p) por share + 1 centavo; aposta fixa de 1 unidade; IC95 por bootstrap (B = 20 000).

A segunda execução repetiu o walk-forward inteiro: Elo 0,63735; logreg -0,0177; lgbm -0,0188; logreg_v2 -0,0172; lgbm_v2 -0,0190 (o LightGBM varia na terceira casa entre execuções porque a busca tem limite de tempo; as conclusões são as mesmas).

### Qualidade das previsões nos 1 345 jogos com preço

| Quem | Acerto | Brier | Log loss |
|---|---|---|---|
| Mercado (preço 60 min antes) | 68,40% | 0,19794 | 0,57759 |
| Elo (modelo anterior) | 65,65% | 0,21493 | 0,61732 |
| logreg | 65,87% | 0,21071 | 0,60764 |
| lgbm | 65,28% | 0,20968 | 0,60508 |
| logreg_v2 | 65,43% | 0,21059 | 0,60726 |
| lgbm_v2 | 66,17% | 0,20915 | 0,60375 |

### ROI, regra principal: apostar quando o valor esperado líquido do modelo é >= 3%

| Modelo | Apostas | Acerto das apostas | ROI líquido | IC95 | ROI bruto |
|---|---|---|---|---|---|
| Elo | 1 010 | 37,5% | -10,35% | [-18,62%; -1,93%] | -4,98% |
| logreg | 957 | 40,2% | -9,27% | [-17,53%; -0,85%] | -5,45% |
| lgbm | 954 | 38,7% | -11,06% | [-19,64%; -2,43%] | -4,96% |
| logreg_v2 | 941 | 40,2% | -9,15% | [-17,47%; -0,65%] | -3,64% |
| lgbm_v2 | 957 | 39,3% | -9,02% | [-17,29%; -0,39%] | -5,15% |

### ROI, regra secundária: apostar no lado que o modelo dá >= 60%

| Modelo | Apostas | Acerto das apostas | ROI líquido | IC95 | ROI bruto |
|---|---|---|---|---|---|
| Elo | 796 | 70,6% | -0,26% | [-5,26%; +4,69%] | +2,85% |
| logreg | 889 | 72,2% | +2,08% | [-2,46%; +6,65%] | +5,26% |
| lgbm | 877 | 72,6% | +2,40% | [-2,19%; +7,03%] | +5,58% |
| logreg_v2 | 889 | 72,8% | +3,14% | [-1,56%; +7,71%] | +6,37% |
| lgbm_v2 | 871 | 72,8% | +2,42% | [-2,20%; +6,98%] | +5,58% |

Sensibilidade da regra de valor (não decide): limiar 0% de -8,9% a -10,1%; limiar 5% de -8,8% a -12,2%.

### Leitura

- **Hipótese rejeitada:** nenhuma família tem ROI líquido positivo na regra principal; todas perdem cerca de 9% a 11%, com o intervalo inteiro abaixo de zero.
- **Por quê:** o mercado é melhor que todos os modelos (68,4% de acerto, log loss 0,578 contra 0,604 a 0,617). Quando o modelo vê "valor", na maior parte das vezes é o modelo que está errado; as apostas de valor acertam só 38% a 40%.
- **Regra do palpite >= 60%:** o Elo fica em zero; as famílias de ML ficam entre +2,1% e +3,1% líquido, mas todos os intervalos incluem zero. É um sinal fraco, não uma prova; são 5 modelos e 2 regras olhados, e a entrada é um preço médio, não uma ordem executada.
- **Contra o modelo anterior:** o ML melhora o log loss (-0,010 a -0,014 nesses jogos; -0,018 no histórico inteiro) e o Brier, mas não o acerto nesses 1 345 jogos (65,3% a 66,2% contra 65,7%). No ROI do palpite a diferença contra o Elo é de +2,3 a +3,4 pontos, sem separação estatística medida.

### Limites

- Só jogos com mercado na Polymarket, de 26/09 a 09/11 (jogos maiores, 45 dias).
- O preço médio de 60 min não garante execução; em ordem real o preço pode ser pior.
- Comparações múltiplas (5 modelos, 2 regras, 2 limiares de sensibilidade): só a regra principal decide, e ela reprovou.
- Nada aqui autoriza aposta real nem promove modelo.
