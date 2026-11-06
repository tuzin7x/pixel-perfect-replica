# Estudo: modelo por mapa v2 (map-v2)

**Pergunta:** três mudanças no map-v1 reduzem o erro na previsão da série?
1. **Margem de rounds:** um 13-3 move mais o rating que um 13-11 (multiplicador de margem com correção de autocorrelação, limitado a 0,4–1,8).
2. **Veto simulado:** banir/escolher na ordem real do CS2 (BO3: ban ban pick pick ban ban decider), com preferência de cada time = conforto (quanto joga o mapa) + vantagem modelada.
3. **Pool ativo pelos dados:** mapas com ≥3% dos mapas recentes, para acompanhar mudanças de pool da Valve.

**Dados:** 5.164 mapas da Liquipedia (tiers S/A/B), 2.525 séries com vencedor. Script `scripts/research/map-v2-study.ts`.
**Método:** walk-forward (cada série prevista só com mapas anteriores), cronológico 60/20/20, 12 variantes (margem 0/1 × conforto 0/1 × vantagem 0/0,5/1) escolhidas **só na validação**; teste lido uma vez; IC95 por bootstrap pareado.

## Resultados (teste, n = 505)

| Modelo | Log loss | Acerto |
|---|---|---|
| **map-v2 (margem, veto uniforme, pool pelos dados)** | **0,6707** | 56,6% |
| map-v1 (produção sombra) | 0,6741 | 56,6% |
| Elo por série K24 | 0,6799 | 54,3% |

- v2 − v1: −0,0034, **IC95 [−0,0097; −0,0013]** (melhora real); BO3: −0,0039, IC95 [−0,0082; −0,0004].
- v2 − Elo: −0,0091, IC95 [−0,0212; +0,0009].
- Calibração do v2 no teste: 60–70% → 62,1% de acerto (n=132); 70–80% → 72,6% (n=62).

## Conclusão
A **margem de rounds** é o ganho (validação 0,6621 vs 0,6690). As preferências de **veto simulado não trouxeram ganho mensurável**
(variantes com conforto/vantagem empatam ou pioram 0,0001–0,0002), então o veto fica uniforme sobre o pool ativo; a estrutura de veto
continua útil para o placar exato (2-0, 2-1…) e para a chance por mapa. Entrou como challenger sombra
`map-v2/k20-km16-s8-mov1-uniform` (T-24h, embargo 24h, ≥6 mapas por time em 120 dias). Promoção só por resultado prospectivo.
