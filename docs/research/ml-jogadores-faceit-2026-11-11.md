# Forma dos jogadores (FACEIT, ESEA Advanced / ECL): resultado (2026-11-11)

Pré-registro: `docs/agents/diario-decisoes.md`, 2026-11-11 (~14h30 UTC). Coleta e análise no runner da dona
(`cs2-ml.yml`, job `players`; relatório final no run 43108359362). Código: `ml/cs2ml/players.py`. Parte trancada lida uma vez.

## Coleta

- 138 competições (qualificatórias, temporadas regulares e playoffs da Advanced, copas da ECL), de 2024-03-25 a 2026-11-11.
- 14 833 jogos; 11 232 com estatística por jogador (13 865 mapas, 8 497 jogadores). 17 823 pedidos, 1 por segundo, cerca de 6 h.
- As competições da liga não aparecem na lista do organizador: foram descobertas no histórico de 600 jogadores.

## Vínculo com os nossos jogos

- 4 864 jogos nossos ligados a um jogo da FACEIT (mesmos dois times, início a até 24 h, sem ambiguidade).
- 3 795 com forma calculada para os dois times (>= 60% da escalação com >= 5 mapas anteriores, embargo de 24 h).
- Jogos ligados antes de o modelo ter 2 000 jogos de histórico ficaram fora do teste.

## Teste na parte trancada (1 121 jogos, 30% finais)

| Base | log loss da base | com jogadores | diferença (IC95) | limite corrigido | resultado |
|---|---|---|---|---|---|
| lgbm v1 (hipótese principal) | 0,62695 (acerto 64,9%) | 0,62057 (65,2%) | −0,0064 [−0,0157; +0,0029] | +0,0043 | **não passa** |
| Elo | 0,65173 (60,7%) | 0,63846 (61,5%) | −0,0133 [−0,0231; −0,0033] | −0,0020 | passa |

Contribuição dos jogadores além da simples recalibração da base: lgbm −0,0078 [−0,0167; +0,0012]; Elo −0,0133 [−0,0231; −0,0033].
Coeficientes (lgbm): base 0,72; (abates − mortes)/round +0,25; ADR +0,17; abates/round −0,10; experiência +0,17.

## Leitura

- **Hipótese principal rejeitada:** contra o ML v1 a melhora (−0,006) não se distingue de zero no nível pré-registrado.
- A forma dos jogadores carrega informação real: melhora o Elo com folga. O ML v1 já captura parte dela por outras variáveis.
- A direção é favorável nas duas bases e os coeficientes têm sinal coerente; com mais jogos o efeito contra o ML pode ou não se confirmar.
- Não foi medido contra o mercado: poucos jogos da ESEA têm preço na Polymarket.
- Limites: só ESEA/ECL; a escalação usada é a do próprio jogo na FACEIT; times com nome diferente entre as fontes ficaram sem vínculo.

## Decisão

Nada promovido, nada mudou no bot. Os dados ficam no disco do runner (`~/7x-faceit/v1`) para um teste futuro.

## Segundo teste: forma dos jogadores como variável do LightGBM v1 (run 43110080341)

Pré-registro: diário, 2026-11-11 (~22h40 UTC). Mesmos hiperparâmetros e mesmos jogos para os dois modelos, walk-forward de 8 blocos, 30 s de cálculo.

| Conjunto | n | LightGBM v1 | com jogadores | diferença (IC95) | limite corrigido |
|---|---|---|---|---|---|
| Trancado (30% finais, decide) | 953 | 0,62560 (acerto 64,7%) | 0,61664 (65,4%) | −0,0090 [−0,0190; +0,0012] | +0,0027 |
| Todos fora da amostra (secundário) | 3 174 | 0,65126 (61,7%) | 0,64257 (63,3%) | −0,0087 [−0,0138; −0,0035] | −0,0027 |

**Hipótese pré-registrada: não passa** (o limite corrigido da parte trancada fica acima de zero). A leitura secundária, com três vezes mais jogos, é favorável e exclui zero; o tamanho do efeito é o mesmo nas duas (cerca de −0,009), o que sugere efeito real com amostra trancada pequena demais para confirmar no critério dobrado.

Decisão: nada promovido. Próximo teste só com jogos novos (prospectivo), não com outra releitura deste período.

## Emenda (2026-11-14, revisão da r6; antes de qualquer leitura prospectiva)
A sombra `lgbm-players-v1` e sua base são calculadas no runner a partir do dataset do ML. Até a correção de 14/11 (PR #221), esse dataset guardava só as 40 000 partidas finalizadas mais antigas. As 31 linhas gravadas até 17:59Z de 14/11 (30 delas sem `inputs.run`) usaram esse histórico truncado nos **dois** braços.

- **A leitura dos 300 pares conta só a coorte pós-correção, nos dois braços:** `inputs.run.runId` ≥ 43631415070 e `created_at` ≥ 2026-11-14T19:18:38Z.
  - Ferramentas: `pairPlayersWithBase` em `src/lib/engine/post-fix-cohort.ts` e consulta 3 de `scripts/research/coorte-pos-correcao.sql`.
- **As linhas anteriores ficam no banco, sem regravação.** Os jogos já gravados não voltam a ser gravados.
- **Nada mais muda:** critério, α, B e uma única leitura continuam os do pré-registro de 11/11.

