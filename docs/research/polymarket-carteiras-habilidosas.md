# Seguir carteiras habilidosas da Polymarket dá vantagem? Não (pré-registrado)

Pré-registro: `docs/agents/diario-decisoes.md`, 2026-11-10 (~13h20 UTC), antes de ver qualquer número.
Scripts: `scripts/research/polymarket-close-history.py` (terceiro argumento grava os negócios pré-jogo com a carteira) e `polymarket-wallet-flow.py`.

## Dados
- 184.993 negócios pré-jogo (até 24 h antes do início, lado tomador) em 1.862 mercados resolvidos de CS2 (26/09 a 09/11/2026).
- Treino: primeiros 70% dos mercados; teste: últimos 30% (15 dias).
- 8.427 carteiras no treino; 1.148 com >= 15 mercados; **30 "habilidosas"** (lucro > 0 e t >= 2).

30 de 1.148 são 2,6%. Só por acaso, com t >= 2, o esperado é ~2,3%: o número de "habilidosas" é o que a sorte produz.

## Resultado
| | n | ganho médio (resultado - preço pago) | IC95 |
|---|---|---|---|
| **Primário:** habilidosas, fluxo >= US$ 50 | 125 | -0,011 | [-0,074; +0,057] |
| habilidosas, >= US$ 20 | 142 | +0,007 | [-0,050; +0,069] |
| habilidosas, >= US$ 200 | 110 | +0,011 | [-0,062; +0,086] |
| controle: todas as carteiras, >= US$ 50 | 275 | -0,025 | [-0,070; +0,018] |
| controle: todas as carteiras, >= US$ 500 | 163 | -0,001 | [-0,071; +0,067] |

Exigido: limite inferior > 0,0125. **Não passa.** Nada muda.

## Leitura
- Seguir quem acertou no passado não rende no período seguinte: o intervalo é largo e centrado perto de zero.
- O intervalo é largo (+-6 pontos) porque são só 125 mercados de teste; um efeito pequeno não seria visto. Mas também não há sinal de que exista.
- Limitação: o preço de entrada é a média dos negócios da última hora, não o ask.
