# O Elo acrescenta algo ao fechamento da Polymarket? Não (n = 1.345)

Pré-registro: `docs/agents/diario-decisoes.md`, 2026-11-10 (~12h40 UTC), antes de ver qualquer número.
Script: `scripts/research/market-correction-history-study.ts`. Fechamentos: `docs/research/data/polymarket-cs2-closes-2026-09-26_2026-11-09.csv`. Jogos: exportação somente leitura de `matches` (36.200 terminados) e `teams`.

## Ligação mercado x jogo
| | n |
|---|---|
| mercados resolvidos | 1.862 |
| sem preço na janela (60 min, >= 3 negócios) | 434 |
| sem jogo nosso com os mesmos dois times a até 6 h | 70 |
| ligação ambígua (descartada) | 13 |
| vencedor da Polymarket diferente do nosso placar | 0 |
| **ligados** | **1.345** |

Zero divergência de vencedor em 1.345 jogos: o nosso placar e a resolução da Polymarket concordam em todos.

## Resultado (protocolo `market-correction-v1/beta-l2-noint`, 60/20/20)
- Validação: corrigido 0,6317 contra mercado 0,6278: não melhorou. lambda = 64, beta do treino = -0,086.
- beta refeito em treino + validação = 0,005, z = 0,06. **Gate: beta = 0.**
- Teste (269 jogos, lido uma vez):

| | log loss | delta contra o mercado | IC95 |
|---|---|---|---|
| mercado (fechamento) | 0,5755 | | |
| Elo de série K24 | 0,6314 | +0,0559 | [+0,0248; +0,0874] |
| mercado corrigido pelo Elo (beta sem gate) | 0,5756 | +0,0001 | [-0,0001; +0,0002] |

**Não passa.** O Elo de resultados não traz informação que o preço de fechamento já não tenha: o peso que os dados pedem para ele é zero.

## O que isso muda
- Confirma, com 15 vezes mais jogos, o que os ~90 jogos prospectivos já indicavam. Modelos feitos só de resultados passados (Elo, Glicko, variações) não vão bater o fechamento; ajustar parâmetros deles é esforço sem retorno contra o mercado.
- Vantagem, se existir, tem de vir de informação que o mercado demora a incorporar (escalação de última hora, veto, mapa a mapa) ou de entrar ANTES do fechamento (preço de abertura contra fechamento), não de um rating melhor.
- Nada muda nos palpites, gates ou bancas.

## Limitações
- Elo retrospectivo recalculado, não a previsão gravada na hora.
- Preço de negócio (média de 60 min), não o livro; ligação por nome perdeu 70 mercados.
