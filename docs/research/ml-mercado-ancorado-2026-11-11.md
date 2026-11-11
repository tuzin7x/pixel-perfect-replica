# Modelo ancorado no mercado: resultado (2026-11-11)

Pré-registro: `docs/agents/diario-decisoes.md`, 2026-11-11 (~12h10 UTC). Execução: run 43015087739 no runner da dona
(`cs2-ml.yml`, job `market`, 6 processos, 2,5 minutos). Código: `ml/cs2ml/market.py`. Parte trancada lida uma vez.

## Método

- Parte do preço pré-jogo da Polymarket (média dos negócios nos 60 min antes do início, >= 3 negócios) e aprende só a
  correção: logit(p) = a·logit(mercado) + Σ b·(logit(modelo) − logit(mercado)), sem intercepto.
- Previsões dos modelos fora da amostra (walk-forward de 6 blocos, embargo de 24 h).
- Jogos com preço de 2026-09-26 a 2026-11-09 em ordem cronológica: 60% iniciais escolhem a regularização; 40% finais
  trancados (497 jogos).

## Resultado na parte trancada

| | log loss | acerto | vs mercado (IC95) |
|---|---|---|---|
| mercado | 0,60890 | 63,9% | referência |
| elo | 0,62254 | 64,1% | +0,0136 [−0,0109; +0,0380] |
| lgbm | 0,62665 | 62,3% | +0,0178 [−0,0054; +0,0405] |
| logreg | 0,62928 | 63,5% | +0,0204 [−0,0021; +0,0429] |
| lgbm_v2 | 0,62732 | 63,1% | +0,0184 [−0,0042; +0,0412] |
| logreg_v2 | 0,64650 | 60,7% | +0,0376 [+0,0128; +0,0617] |
| mercado recalibrado | 0,61524 | 63,9% | +0,0063 [−0,0020; +0,0150] |
| mercado + lgbm | 0,61468 | 64,3% | +0,0058 [−0,0049; +0,0169] |
| mercado + todos | 0,61584 | 64,3% | +0,0069 [−0,0011; +0,0153] |

Limites corrigidos (alfa 0,025/3): +0,0170, +0,0194, +0,0172. **Nenhum candidato passa: hipótese rejeitada.**

Coeficientes: mercado recalibrado a = 1,27; mercado + lgbm a = 1,37 e b = 0,23. Na parte de busca o favorito ganhava
mais do que o preço dizia; na parte trancada isso não se repetiu, e a correção piorou a previsão.

## ROI na parte trancada (regra valor >= 3%, líquido de taxa e meio spread)

| | apostas | ROI (IC95) | favorito | underdog |
|---|---|---|---|---|
| mercado recalibrado | 184 | −4,9% [−12,9%; +3,0%] | 184: −4,9% | 0 |
| mercado + lgbm | 246 | −0,1% [−8,5%; +8,0%] | 238: −2,3% | 8: +67% [−8%; +130%] |
| mercado + todos | 148 | −6,3% [−17,3%; +4,4%] | 144: −5,1% | 4: −50% |

## Leitura

- Os dados que temos hoje não acrescentam nada ao preço: partir do mercado empata com ele (ou fica um pouco atrás), não ganha.
- Partir do mercado reduz o prejuízo da regra de valor de −9% a −15% (modelos sozinhos) para perto de zero, mas não vira lucro.
- Os números de underdog (8 e 4 apostas) são ruído.
- Limites: 45 dias de preços, 497 jogos trancados; um ganho real pequeno (menor que cerca de 0,01 de log loss) não apareceria.

## Decisão

Nada promovido, nada mudou no bot. Próximo passo é informação nova (histórico de mapas em coleta; estatística de jogador).
