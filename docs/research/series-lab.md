# Estudo: Glicko, rating por jogador e ensemble calibrado (series-lab)

**Pergunta:** algum destes modelos erra menos que o Elo por série de produção (K24)?
- **Glicko** (força + incerteza; a incerteza cresce com a inatividade e cai a cada jogo).
- **Rating por jogador:** força do time = 50% Elo do time + 50% média dos 5 jogadores do elenco Valve VRS datado.
- **Ensemble calibrado:** regressão logística sobre os logits dos modelos + contexto (descanso, jogos nas últimas 48h, tier do evento, BO1), reajustada só com séries anteriores.

**Dados:** 9.908 séries finalizadas de 2026 (PandaScore), elencos datados Valve VRS (28 edições). Script `scripts/research/series-lab-study.ts`.
**Método:** walk-forward; uma série só entra nos modelos quando o resultado já existiria (BO1 2h / BO3 5h / BO5 8h após o início). Cronológico 60/20/20, escolha **só na validação**, teste lido uma vez, IC95 por bootstrap pareado.

## Resultados (teste, n = 1.982)

| Modelo | Log loss | Acerto | Diferença vs Elo | IC95 |
|---|---|---|---|---|
| Elo K24 (produção) | 0,6506 | 61,3% | — | — |
| **Glicko** | **0,6291** | **64,8%** | **−0,0216** | **[−0,0333; −0,0143]** |
| Rating por jogador | 0,6537 | 61,4% | +0,0031 | [+0,0024; +0,0046] |
| Ensemble Elo+Glicko+jogador | 0,6318 | 63,9% | −0,0188 | [−0,0233; −0,0122] |
| **Ensemble Elo+Glicko+contexto (escolhido na validação)** | **0,6288** | **64,6%** | **−0,0219** | **[−0,0255; −0,0158]** |

Validação: Elo 0,6692 · Glicko 0,6542 · ensemble com contexto 0,6455 (melhor).
Pesos finais do ensemble: Glicko +0,72, Elo −0,24, descanso +0,34, carga 48h +0,25, tier S/A −0,11.
Calibração no teste (ensemble): 60–70% → 66,2% (n=662); 70–80% → 82,1% (n=274).

## Conclusão
- **Glicko e o ensemble com contexto erram claramente menos que o Elo** (IC95 inteiro abaixo de zero). Os dois entram como challengers sombra
  (`glicko-v1/c12-rd350`, `ensemble-v1/elo-glicko-ctx`), gravando de T-24h. Promoção só pelo resultado prospectivo (n ≥ 150, IC95 a favor), por decisão do dono.
- **Rating por jogador (VRS) não melhorou** e não foi registrado. Provável causa: o elenco VRS é mensal e só cobre times ranqueados. Fica na fila de pesquisa com elencos PandaScore por partida.
- Ressalva: o Elo aqui usa a disponibilidade por duração da série, não o embargo de 24h de produção.
