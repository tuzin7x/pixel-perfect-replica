# Estudo: filtro de concordância (ensemble confirma o palpite do Elo)

**Pergunta:** qual regra de seleção aumenta o acerto dos palpites oficiais?
**Dados:** as mesmas 9.908 séries de 2026 do `series-lab.md` (walk-forward, resultado só entra quando já existiria), script `scripts/research/series-lab-study.ts` (seção "Pick-policy study").
**Método:** cronológico 60/20/20; a regra é escolhida na **validação**; o teste foi lido uma vez.

| Regra | Validação: palpites · acerto | Teste: palpites · acerto (IC95 inf.) |
|---|---|---|
| Elo ≥ 58% (regra antiga do "Validado") | 790 · 65,2% | 948 · 69,2% (66,2%) |
| Elo ≥ 60% | 586 · 66,4% | 749 · 70,6% (67,3%) |
| **Elo ≥ 58% + ensemble concorda ≥ 55%** | **585 · 70,8%** | **742 · 74,3% (71,0%)** |
| Elo ≥ 58% + Glicko concorda ≥ 55% | 756 · 66,3% | 888 · 70,4% (67,3%) |
| Ensemble ≥ 60% | 878 · 70,6% | 1.002 · 71,9% (69,0%) |
| Elo ≥ 60% + ensemble ≥ 60% mesmo lado | 373 · 75,1% | 517 · 77,8% (74,0%) |

**Decisão (2026-11-06, pedido do dono):** aplicar o filtro de concordância aos palpites baseados no Elo
(Validado, Moderado e Alta confiança). O palpite só sai se o ensemble calibrado, gravado antes do jogo, der o
mesmo lado com ≥ 55%. Ganho no teste: +5,1 pontos de acerto, com cerca de 20% menos palpites. O filtro **só remove** palpites; nunca cria nem
inverte um. Palpites de ML não passam pelo filtro, porque o estudo não os cobre. Painel e registro usam a mesma regra
(`engine/agreement-gate.ts`). O registro espera o ensemble até T-1h; sem ele, segue sem o filtro.
Ressalva: é retrospectivo; o efeito real aparece no painel "Regras atuais (desde 06/11)".
